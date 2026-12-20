// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later
//
// See LICENSE-EXCEPTIONS.md for the additional permissions
// granted under Section 7 of the GPLv3.

// The internal confinement adapter of ADR-0013: where an untrusted path leads under a trusted
// root, and the bytes of a regular file read from a verified handle. Its contract is
// astro-gram's and knows nothing of Astro, Vite or Gram; the callers (compile.ts, config.ts,
// image.ts) map its refusals to `ASTRO_GRAM_*` diagnostics. It is implemented with `node:`
// modules; `test/confinement-contract.ts` holds the contract tests any implementation behind it
// must pass unchanged.
//
// What it guarantees (ADR-0013, guarantees 1 to 3): lexical validation of the path, confinement of
// its canonical path at the time of the check, and a read from a handle opened without following
// a final link and without blocking, which is a regular file and the one found at a path inside
// the root when checked again. What it does not: atomic confinement (guarantee 4). A parent
// directory swapped out, back and out again across the open, the second `realpath` and the
// `lstat` passes every check, and a hard link is the outside file itself. A concurrent hostile
// writer is outside the threat model (`spikes/fs-confinement/README.md`).

import { constants } from 'node:fs';
import { lstat, open, realpath, stat } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';

/**
 * What a call does with symbolic links below the root: `follow-inside` resolves them and accepts
 * a path whose canonical path stays inside the root; `refuse` refuses any path that goes through
 * one. A link to the root itself, above it, is the trusted root's business and always resolved.
 */
export type LinkPolicy = 'follow-inside' | 'refuse';

/** Why a path was refused. */
export type RefusalKind =
  /** The path, `..` folded, leaves the root: refused before any filesystem call. */
  | 'outside-lexical'
  /** Its canonical path (symbolic links resolved) lies outside the canonical root. */
  | 'outside-real'
  /** Its canonical path left the root between the check and the read. */
  | 'outside-after-open'
  /** Nothing is there, a dangling link included. */
  | 'missing'
  /** Something is there, but not a regular file (a directory, a FIFO, a device, a socket). */
  | 'not-file'
  /** The file opened is not the one the path leads to when checked again. */
  | 'identity-changed'
  /** The path goes through a symbolic link under the `refuse` policy. */
  | 'link-refused'
  /** Too many symbolic links (a loop). */
  | 'loop'
  /** Not a path the filesystem takes (a NUL byte). */
  | 'invalid'
  /** The filesystem refused to resolve or read it (permissions…): `cause` says why. */
  | 'unreadable';

export interface Refusal {
  kind: RefusalKind;
  /** The path as resolved against the root, before symbolic links. */
  path: string;
  /** The filesystem error behind the refusal, when one raised it. */
  cause?: unknown;
}

export interface Located {
  kind: 'inside';
  /** The path as resolved against the root, before symbolic links. */
  path: string;
  /** Its canonical path, inside the canonical root. */
  realPath: string;
}

export interface ReadResult {
  kind: 'read';
  /** The canonical path of the file read. */
  realPath: string;
  bytes: Uint8Array;
  /**
   * Whether the handle was opened with `O_NOFOLLOW`. False where the platform does not define it
   * (Windows): a final link swapped in after the check is then not refused at the open.
   */
  noFollow: boolean;
}

export interface ConfinedRoot {
  /** The trusted root, absolute, as given. */
  readonly root: string;
  /** Its canonical path, resolved once when the root was opened. */
  readonly realRoot: string;
  /**
   * Guarantees 1 and 2: where an untrusted path (relative to the root, or absolute) leads, without
   * reading it. Whatever lies there, a directory included, is `inside` when its canonical path is.
   */
  locate(path: string, links: LinkPolicy): Promise<Located | Refusal>;
  /** Guarantee 3: the bytes of a regular file, read from a verified handle, never by path. */
  readFile(path: string, links: LinkPolicy): Promise<ReadResult | Refusal>;
}

/** Why a root could not be opened. */
export type RootUnavailableReason = 'missing' | 'not-directory' | 'unreadable';

/** A trusted root that cannot be resolved: an error, never compared as written. */
export class RootUnavailableError extends Error {
  readonly kind = 'root-unavailable';
  override readonly name = 'RootUnavailableError';

  readonly root: string;
  readonly reason: RootUnavailableReason;

  constructor(root: string, reason: RootUnavailableReason, options?: { cause?: unknown }) {
    // Without the path, which `root` holds: a message may reach a log or a diagnostic, which never
    // show absolute paths. The cause keeps the system error, its code shown here.
    const code = (options?.cause as NodeJS.ErrnoException | undefined)?.code;
    super(
      reason === 'not-directory'
        ? 'The root is not a directory'
        : reason === 'missing'
          ? 'The root does not exist'
          : `The root cannot be resolved${code === undefined ? '' : ` (${code})`}`,
      options,
    );
    this.root = root;
    this.reason = reason;
  }
}

/** `O_NOFOLLOW` where the platform defines it: Node leaves it undefined on Windows. */
const NO_FOLLOW: number | undefined = constants.O_NOFOLLOW;
// Opening a FIFO without `O_NONBLOCK` blocks until a writer appears, and the process cannot exit.
const READ_FLAGS = constants.O_RDONLY | (constants.O_NONBLOCK ?? 0) | (NO_FOLLOW ?? 0);

/**
 * Opens a trusted root: its canonical path is resolved once, and must be a directory. Fails with
 * a `RootUnavailableError`, never falls back to the path as written.
 */
export async function openRoot(root: string): Promise<ConfinedRoot> {
  const absolute = resolve(root);
  let realRoot: string;
  try {
    realRoot = await realpath(absolute);
    if (!(await stat(realRoot)).isDirectory()) throw new RootUnavailableError(absolute, 'not-directory');
  } catch (error) {
    if (error instanceof RootUnavailableError) throw error;
    const code = errorCode(error);
    if (code === 'ENOENT') throw new RootUnavailableError(absolute, 'missing', { cause: error });
    if (code === 'ENOTDIR') throw new RootUnavailableError(absolute, 'not-directory', { cause: error });
    throw new RootUnavailableError(absolute, 'unreadable', { cause: error });
  }

  const locate = async (input: string, links: LinkPolicy): Promise<Located | Refusal> => {
    const path = resolve(absolute, input);
    if (!isInside(absolute, path)) return { kind: 'outside-lexical', path };
    let real: string;
    try {
      real = await realpath(path);
    } catch (error) {
      return failure(path, error);
    }
    if (!isInside(realRoot, real)) return { kind: 'outside-real', path };
    // Without a link below the root, the canonical path spells the same as the lexical one.
    if (links === 'refuse' && relative(realRoot, real) !== relative(absolute, path)) {
      return { kind: 'link-refused', path };
    }
    return { kind: 'inside', path, realPath: real };
  };

  const readFile = async (input: string, links: LinkPolicy): Promise<ReadResult | Refusal> => {
    const located = await locate(input, links);
    if (located.kind !== 'inside') return located;
    const { path, realPath } = located;
    let handle;
    try {
      // The canonical path holds no link: one there now was swapped in after the check.
      handle = await open(realPath, READ_FLAGS);
    } catch (error) {
      return errorCode(error) === 'ELOOP' ? { kind: 'identity-changed', path } : failure(path, error);
    }
    try {
      // As BigInt: a large inode number would lose precision as a `number`, and two files compare equal.
      const stats = await handle.stat({ bigint: true });
      if (!stats.isFile()) return { kind: 'not-file', path };
      // The path checked again: still inside, and still leading to the file opened.
      const again = await locate(input, links);
      if (again.kind !== 'inside') {
        return again.kind === 'outside-real' ? { kind: 'outside-after-open', path } : again;
      }
      const resolved = await lstat(again.realPath, { bigint: true });
      if (resolved.dev !== stats.dev || resolved.ino !== stats.ino) return { kind: 'identity-changed', path };
      const bytes = new Uint8Array(await handle.readFile());
      return { kind: 'read', realPath: again.realPath, bytes, noFollow: NO_FOLLOW !== undefined };
    } catch (error) {
      return failure(path, error);
    } finally {
      await handle.close();
    }
  };

  return { root: absolute, realRoot, locate, readFile };
}

/** Decodes UTF-8 bytes as `readFile(path, 'utf-8')` does: a byte order mark is kept. */
export function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
}

/** Whether `path` is `root` or lies under it, as text. Both must be absolute and normalized. */
export function isInside(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

function failure(path: string, error: unknown): Refusal {
  const code = errorCode(error);
  // `a.txt/x`: a file where a directory is expected leads nowhere.
  if (code === 'ENOENT' || code === 'ENOTDIR') return { kind: 'missing', path, cause: error };
  if (code === 'ELOOP') return { kind: 'loop', path, cause: error };
  // A directory where the platform refuses to open one, a socket.
  if (code === 'EISDIR' || code === 'ENXIO') return { kind: 'not-file', path, cause: error };
  // A NUL byte: Node refuses the path before any system call.
  if (code === 'ERR_INVALID_ARG_VALUE' || code === 'ERR_INVALID_ARG_TYPE')
    return { kind: 'invalid', path, cause: error };
  return { kind: 'unreadable', path, cause: error };
}

function errorCode(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException | undefined)?.code;
}
