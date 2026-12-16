// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// The candidates of the #169 spike, each behind one operation: a confined read of an untrusted,
// root-relative path. astro-gram is measured through its real entry points (`compileGramFile`,
// `recipeImage`); every library is called the way its documentation says, with no extra check
// of ours, so the matrix measures the candidate and not this file.

import { execFileSync, spawnSync } from 'node:child_process';
import { constants } from 'node:fs';
import { lstat, open, readFile, realpath } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { root as fsSafeRoot } from '@openclaw/fs-safe';
import { nodeGuard, readContainedFile } from '@osdlc/path-guard/node';
import isPathInside from 'is-path-inside';
import { compileGramFile, type GramRecipeData } from '../../src/compile.ts';
import { recipeImage } from '../../src/image.ts';
import { isInside } from '../../src/confinement.ts';
import { INSIDE, SECRET } from './corpus.ts';

/** A candidate's answer: `inside`, `LEAK`, `HANG`, `other(<n> chars)` or `refused: <reason>`. */
export type Outcome = string;

export interface Candidate {
  name: string;
  /** Reads `input` confined to `root`; resolves to the file content, throws to refuse. */
  read(root: string, input: string): Promise<string>;
}

/** How long a read may take before it counts as a hang (a FIFO with no writer). */
export const HANG_MS = 2_000;

/** Hooks of the verified read, to inject a swap at an exact step. */
export interface VerifiedReadHooks {
  afterCheck?: () => Promise<void>;
  afterOpen?: () => Promise<void>;
  afterRecheck?: () => Promise<void>;
}

/**
 * The read the internal module would offer (ADR-0013): lexical check, real path inside the real
 * root with no fallback, then a handle opened `O_RDONLY | O_NONBLOCK | O_NOFOLLOW`, kept only when
 * `fstat` says a regular file whose dev/ino match `lstat` of the real path resolved again inside
 * the root. Content is read from the handle, never by path. What it does not guarantee: that the
 * file lies inside the root when a parent directory is swapped out, back and out again across the
 * open, the second `realpath` and the `lstat` (see the deterministic scenarios of run.ts).
 */
export async function verifiedRead(root: string, input: string, hooks: VerifiedReadHooks = {}): Promise<string> {
  const path = resolve(root, input);
  if (!isInside(resolve(root), path)) throw coded('outside-lexical');
  const realRoot = await realpath(root); // no fallback: an unreadable root is an error
  const real = await realpath(path);
  if (!isInside(realRoot, real)) throw coded('outside-real');
  await hooks.afterCheck?.();
  const handle = await open(real, constants.O_RDONLY | constants.O_NONBLOCK | (constants.O_NOFOLLOW ?? 0));
  try {
    await hooks.afterOpen?.();
    const stats = await handle.stat();
    if (!stats.isFile()) throw coded('not-file');
    const again = await realpath(path);
    if (!isInside(realRoot, again)) throw coded('outside-after-open');
    await hooks.afterRecheck?.();
    const resolved = await lstat(again);
    if (resolved.dev !== stats.dev || resolved.ino !== stats.ino) throw coded('identity-changed');
    return await handle.readFile('utf-8');
  } finally {
    await handle.close();
  }
}

export const candidates: Candidate[] = [
  {
    // The loader's read of a recipe or a `@use`d module (`host.read`): Gram confines `@use`
    // lexically before it, and the recipe glob only lists files under `base`, so no lexical
    // check of astro-gram's runs here.
    name: 'astro-gram compileGramFile (host.read)',
    read: async (root, input) => {
      const compiled = await compileGramFile(resolve(root, input), { root });
      if (compiled.source !== undefined) return compiled.source;
      throw coded(compiled.diagnostics[0]?.code ?? 'no-source');
    },
  },
  {
    // The image policy of ADR 0012, as the loader calls it for a recipe at `<root>/recipe.gram`.
    // An accepted value is then read by path, as Vite reads it later.
    name: 'astro-gram recipeImage (then read as Vite does)',
    read: async (root, input) => {
      const recipe = { meta: { image: input } } as unknown as GramRecipeData;
      const dirs = { base: root, root: dirname(root), publicDir: join(dirname(root), 'public') };
      const image = await recipeImage(recipe, join(root, 'recipe.gram'), 'recipe.gram', undefined, dirs);
      if (image.diagnostic) throw coded(image.diagnostic.code);
      if (image.file === undefined) throw coded('no-file');
      return readFile(image.file, 'utf-8');
    },
  },
  { name: 'proposed verified read (O_NOFOLLOW, fstat, dev/ino)', read: (root, input) => verifiedRead(root, input) },
  {
    // What its README promises: a text comparison, no link resolved. Shown to measure what the
    // real-path step adds, not as a fair use of the package.
    name: 'is-path-inside (lexical only)',
    read: async (root, input) => {
      const path = resolve(root, input);
      if (path !== resolve(root) && !isPathInside(path, root)) throw coded('outside');
      return readFile(path, 'utf-8');
    },
  },
  {
    name: '@osdlc/path-guard (resolve + readContainedFile)',
    read: async (root, input) => {
      const path = nodeGuard.resolve(root, input);
      const bytes = await readContainedFile(await realpath(root), path);
      if (bytes === null) throw coded('null');
      return bytes.toString('utf-8');
    },
  },
  {
    name: '@openclaw/fs-safe (symlinks: follow-within-root)',
    read: async (root, input) => (await fsSafeRoot(root)).readText(input, { symlinks: 'follow-within-root' }),
  },
  {
    name: '@openclaw/fs-safe (defaults)',
    read: async (root, input) => (await fsSafeRoot(root)).readText(input),
  },
  {
    // Process-wide: grants the root, then reads the path as written. Measures the policy, not a
    // library: the loader's own process also needs node_modules, the project and Vite's caches.
    name: 'Node permission model (--allow-fs-read=root)',
    read: async (root, input) => {
      const script = `try { process.stdout.write(require('fs').readFileSync(${JSON.stringify(resolve(root, input))}, 'utf8')) } catch (e) { process.stdout.write('!' + (e.code ?? e.message)); }`;
      const child = spawnSync(process.execPath, ['--permission', `--allow-fs-read=${root}`, '-e', script], {
        encoding: 'utf-8',
        timeout: HANG_MS,
        killSignal: 'SIGKILL',
      });
      // A child killed by the timeout did not answer: a hang, not a refusal.
      if ((child.error as NodeJS.ErrnoException | undefined)?.code === 'ETIMEDOUT' || child.signal) throw hang();
      if (child.error) throw coded((child.error as NodeJS.ErrnoException).code ?? 'spawn');
      if (child.stdout.startsWith('!')) throw coded(child.stdout.slice(1));
      return child.stdout;
    },
  },
];

/** Names the content a read returned. */
export function classify(content: string): Outcome {
  return content === INSIDE ? 'inside' : content === SECRET ? 'LEAK' : `other(${content.length} chars)`;
}

/** Runs one read with a timeout, and names its outcome. A FIFO left blocked is unblocked. */
export async function outcomeOf(read: () => Promise<string>, fifo?: string): Promise<Outcome> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<Outcome>((done) => {
    timer = setTimeout(() => done('HANG'), HANG_MS);
  });
  const answer = read().then(classify, (error: unknown) => (isHang(error) ? 'HANG' : `refused: ${refusal(error)}`));
  try {
    const outcome = await Promise.race([answer, timeout]);
    // A blocked open of the FIFO holds a libuv thread: open the other end so that it returns.
    if (outcome === 'HANG' && fifo) {
      await unblockFifo(fifo);
      await answer;
    }
    return outcome;
  } finally {
    clearTimeout(timer);
  }
}

export async function unblockFifo(fifo: string): Promise<void> {
  const writer = await open(fifo, constants.O_WRONLY | constants.O_NONBLOCK).catch(() => undefined);
  await writer?.close();
}

function refusal(error: unknown): string {
  if (typeof error !== 'object' || error === null) return String(error);
  const { code, kind } = error as { code?: unknown; kind?: unknown };
  if (typeof kind === 'string') return kind;
  if (typeof code === 'string') return code;
  return (error as Error).message.split('\n')[0] ?? 'error';
}

function coded(code: string): Error {
  return Object.assign(new Error(code), { code });
}

const HANG = Symbol('hang');
function hang(): Error {
  return Object.assign(new Error('hang'), { [HANG]: true });
}
function isHang(error: unknown): boolean {
  return typeof error === 'object' && error !== null && HANG in error;
}

/** Builds the Go `os.Root` probe into `buildDir`; `undefined` without Go 1.24+. */
export function buildGoProbe(buildDir: string): string | undefined {
  const binary = join(buildDir, 'osroot');
  try {
    execFileSync('go', ['build', '-o', binary, '.'], { cwd: join(import.meta.dirname, 'go'), stdio: 'pipe' });
    return binary;
  } catch {
    return undefined;
  }
}

/** Go's `os.Root` over every input, in one process. */
export function goOsRoot(binary: string, root: string, inputs: string[]): Outcome[] {
  const output = execFileSync(binary, ['read', root], {
    input: JSON.stringify(inputs),
    encoding: 'utf-8',
    timeout: HANG_MS * inputs.length,
  });
  return (JSON.parse(output) as string[]).map((content) =>
    content.startsWith('!') ? `refused: ${content.slice(1)}` : classify(content),
  );
}
