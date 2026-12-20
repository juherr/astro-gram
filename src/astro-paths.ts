// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later
//
// See LICENSE-EXCEPTIONS.md for the additional permissions
// granted under Section 7 of the GPLv3.

// The Astro-aware path library of ADR-0017: how Astro and Vite turn a string found in a content
// entry into a file, and the rules that keep that file under the directories a site trusts.
// Plain functions a content loader calls, on the confinement core (`confinement.ts`): no Astro
// lifecycle hook, no Gram import, no `ASTRO_GRAM_*` code and no message text. The caller supplies
// the directories, owns their lifecycle (one set per load) and maps each refusal to its own
// diagnostics; astro-gram does so in `image.ts` and `loader.ts`.
//
// Its limits are the core's (ADR-0017, *Threat model and limitations*): every check holds at the
// time it runs, never atomically; a hard link is the file it links to; a process changing the
// tree meanwhile is outside the threat model; Vite reads an accepted image again by path later,
// outside these checks. This is a confinement check, not a sandbox.

import { access, lstat } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openRoot, RootUnavailableError, type Located, type Refusal } from './confinement.ts';
import { hasHttpScheme, isHttpUrl } from './url.ts';

/** Absolute paths of the directories an entry's files may lead into. */
export interface AstroDirectories {
  /** The loader's base directory: relative and bare local files stay inside it. */
  base: string;
  /** The Astro project root (`config.root`): `/…` files stay inside it. */
  root: string;
  /** The Astro public directory (`config.publicDir`), whose files `/…` may name first. */
  publicDir: string;
}

/** The directories of a site, from the `file:` URLs of Astro's config and the loader's base. */
export function astroDirectories(config: { root: URL; publicDir: URL }, base: string): AstroDirectories {
  return { base, root: fileURLToPath(config.root), publicDir: fileURLToPath(config.publicDir) };
}

/** Why an image value was refused. */
export type ImageRefusalReason =
  /** Not an http(s) URL, a public path or a relative path: another scheme, a network path, a control character, a malformed http(s) URL. */
  | 'unsupported-url'
  /** A character a local or public path may not carry (`?`, `#`, `%`, `\`…). */
  | 'unsupported-character'
  /** A `..` segment, whatever its form. */
  | 'parent-segment'
  /** A `/…` value whose first segment starts with `@`, Vite's own namespace (`/@fs/`, `/@id/`…). */
  | 'vite-namespace'
  /** A relative or bare value leading outside `base`, links resolved. */
  | 'outside-base'
  /** A `/…` value leading outside the public directory and the project. */
  | 'outside-project'
  /** Nothing there. */
  | 'not-found'
  /** Something there, but not a regular file. */
  | 'not-file'
  /** The place could not be checked (a link loop, a permission refused): refused, never taken for missing. */
  | 'unreadable';

/** How an image value was written, which a caller's message may tell apart. */
export type ImageForm = 'remote' | 'public' | 'relative' | 'bare';

export type ImageResolution =
  /** An http(s) URL, left to Astro. */
  | { kind: 'remote'; src: string }
  /** A local file inside the trusted directories, and the value Astro's `image()` must import it by. */
  | { kind: 'local'; form: 'public' | 'relative' | 'bare'; src: string; file: string }
  | {
      kind: 'refused';
      reason: ImageRefusalReason;
      form?: ImageForm;
      /**
       * The file a caller should watch, when the value leads inside `base`: a missing, unreadable
       * or non-regular file there may become a valid image later. Never set for a place outside.
       */
      file?: string;
      /** The system error code behind an `unreadable` refusal, never its message (which names absolute paths). */
      code?: string;
    };

/**
 * Resolves the image value of an entry the way Astro's `image()` helper reads it, and refuses it
 * where Vite would import a file outside the trusted directories. An http(s) URL is left to
 * Astro; any other scheme, a network path (`//host`) or a control character is refused. A local
 * value keeps to `LOCAL_IMAGE`'s characters and carries no `..` segment. A `/…` value names a file
 * of the public directory, else of the project root, never one of Vite's `/@…` namespace. Any
 * other value is relative to the entry file (a bare value becomes `./value`, never an alias or a
 * package specifier) and must lie inside `base`, symbolic links resolved. Every accepted local
 * value names an existing regular file, checked without opening it, so a FIFO cannot block the
 * build. A directory that cannot be resolved throws a `RootUnavailableError` for `base`, and is a
 * refusal for the public directory and the root.
 *
 * @param src The value as written in the entry.
 * @param entry Absolute path of the entry file.
 */
export async function resolveImageValue(src: string, entry: string, dirs: AstroDirectories): Promise<ImageResolution> {
  if (!isSupportedImage(src)) return { kind: 'refused', reason: 'unsupported-url' };
  if (isHttpUrl(src)) return { kind: 'remote', src };
  // Checked before any resolution or probe: these checks and Vite must read the same path.
  if (!LOCAL_IMAGE.test(src)) return { kind: 'refused', reason: 'unsupported-character' };
  // No image climbs (ADR-0013), whatever its form: refused before any probe, even when it would
  // lead back inside, so that every accepted value names a path at or below where it starts.
  if (src.split('/').includes('..')) return { kind: 'refused', reason: 'parent-segment' };
  if (src.startsWith('/')) return publicImage(src, dirs);

  const form = src.startsWith('.') ? 'relative' : 'bare';
  const path = resolve(dirname(entry), src);
  // The core refuses a path leaving the base before any probe, so nothing outside it is read
  // or watched; symbolic links are resolved against the canonical base. A base that cannot be
  // resolved throws a `RootUnavailableError`.
  const place = await imageFile(await (await openRoot(dirs.base)).locate(path, 'follow-inside'));
  if (place.kind === 'outside-lexical' || place.kind === 'outside-real') {
    return { kind: 'refused', reason: 'outside-base', form };
  }
  // With its file, so that the entry reloads once the path holds a regular file again.
  if (place.kind === 'not-file') return { kind: 'refused', reason: 'not-file', form, file: path };
  if (place.kind === 'missing') return { kind: 'refused', reason: 'not-found', form, file: path };
  if (place.kind !== 'inside') {
    return { kind: 'refused', reason: 'unreadable', form, file: path, ...errnoCodeOf(place.cause) };
  }
  return { kind: 'local', form, src: form === 'relative' ? src : `./${src}`, file: path };
}

/**
 * Where a `/…` value leads, in the order Vite resolves it (vite 8.4.1, through Astro 7.4.14's
 * `vite-plugin-content-assets`): a file of the public directory, then a file under the project
 * root, then an absolute filesystem path. A public asset inside the real public directory, or a
 * file inside the real project root, is accepted; a public link leading out of the public
 * directory, a value climbing out of the root, a link leading out of it or an existing absolute
 * path is `outside-project`; anything else is `not-found`, refused rather than left to Astro,
 * which fails the build on a missing image anyway.
 */
async function publicImage(src: string, { root, publicDir }: AstroDirectories): Promise<ImageResolution> {
  // Vite reserves this namespace (`/@fs/`, `/@id/`, `/@vite/`…) and resolves `/@fs/<path>` as that
  // filesystem path, whatever file the project holds at that name: refused before any probe.
  if (src.split('/')[1]?.startsWith('@')) return { kind: 'refused', reason: 'vite-namespace', form: 'public' };
  // Vite serves the public file first, so a link there decides on its own. Only a missing public
  // file falls back to the root: one that cannot be checked is refused, not looked up elsewhere.
  // A project without a public directory has no public file, so its absence falls back to the
  // root too; a public directory that cannot be resolved otherwise is refused (`locateUnder`).
  const publicFile = await imageFile(await locateUnder(publicDir, `.${src}`));
  if (publicFile.kind !== 'missing') return projectPlace(src, publicFile);
  // Refused before any probe, like a relative path leaving the base.
  const rootFile = await imageFile(await locateUnder(root, `.${src}`));
  if (rootFile.kind !== 'missing') return projectPlace(src, rootFile);
  return { kind: 'refused', reason: (await exists(src)) ? 'outside-project' : 'not-found', form: 'public' };
}

function projectPlace(src: string, located: Located | Refusal): ImageResolution {
  if (located.kind === 'inside') return { kind: 'local', form: 'public', src, file: located.path };
  if (located.kind === 'outside-lexical' || located.kind === 'outside-real') {
    return { kind: 'refused', reason: 'outside-project', form: 'public' };
  }
  if (located.kind === 'not-file') return { kind: 'refused', reason: 'not-file', form: 'public' };
  return { kind: 'refused', reason: 'unreadable', form: 'public', ...errnoCodeOf(located.cause) };
}

/**
 * Where `path` leads under the trusted directory `dir`. A directory that does not exist holds no
 * file (`missing`); one that cannot be resolved otherwise makes the image unreadable, a refusal
 * rather than a throw.
 */
async function locateUnder(dir: string, path: string): Promise<Located | Refusal> {
  try {
    return await (await openRoot(dir)).locate(path, 'follow-inside');
  } catch (error) {
    if (!(error instanceof RootUnavailableError)) throw error;
    const kind = error.reason === 'missing' ? 'missing' : 'unreadable';
    return { kind, path, cause: error.cause ?? error };
  }
}

/**
 * Image policy above the core: a located path must hold a regular file, which Vite will read.
 * `locate()` accepts a directory or a FIFO inside the root; an image refuses them, from an
 * `lstat` of the canonical path (no link left to follow), without opening it, so a FIFO cannot
 * block the build here or later in Vite.
 */
async function imageFile(located: Located | Refusal): Promise<Located | Refusal> {
  if (located.kind !== 'inside') return located;
  try {
    return (await lstat(located.realPath)).isFile() ? located : { kind: 'not-file', path: located.path };
  } catch (error) {
    // Gone since it was located: missing, as `locate()` would say now.
    return errnoCode(error) === 'ENOENT'
      ? { kind: 'missing', path: located.path, cause: error }
      : { kind: 'unreadable', path: located.path, cause: error };
  }
}

/**
 * Whether Astro finds the file at `absolute` again from `filePath`, the entry's path relative to
 * the project `root`. Astro rebuilds a content image's importer as
 * `fileURLToPath(new URL(filePath, root))` (astro/dist/content/vite-plugin-content-assets.js),
 * where URL parsing reads a `%2e%2e` folder as `..`, a `?` as a query and a `#` as a fragment:
 * Vite would then resolve the image relative to another file. An entry whose path fails this
 * must be refused, or its image would be imported from anywhere, past every check above.
 */
export function astroFindsFilePath(root: URL, filePath: string, absolute: string): boolean {
  try {
    return fileURLToPath(new URL(filePath, root)) === absolute;
  } catch {
    // `fileURLToPath` refuses an encoded `/` (`%2F`).
    return false;
  }
}

/**
 * How entries are discovered under `base`, as options of tinyglobby's `glob()`: symbolic links
 * are not followed, to files or directories alike, so a link to a folder outside `base` (or to
 * `/`, or a cycle) lists nothing.
 */
export const DISCOVERY_OPTIONS = { expandDirectories: false, followSymbolicLinks: false } as const;

/**
 * The path of a watcher event relative to `base` (POSIX), or `undefined` when it does not lie
 * strictly below `base`: only those may name an entry, an import or an image the caller watches.
 */
export function watchedPathInside(base: string, path: string): string | undefined {
  const file = relative(base, path).split(sep).join('/');
  return file === '' || file === '..' || file.startsWith('../') || isAbsolute(file) ? undefined : file;
}

const URL_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
// The characters a local path or a public path may carry. Vite reads some others
// differently from these checks: it drops what follows `?` and turns `\` into `/`. `%` is refused as
// defence in depth: no build has shown Vite decoding it, but nothing guarantees it never will.
const LOCAL_IMAGE = /^[\p{L}\p{M}\p{N} ._~+\-,()&@/]+$/u;
// A browser reads `//host`, `/\host` and `\\host` as protocol-relative URLs.
const NETWORK_PATH = /^\\|^\/[\\/]/;
// Browsers drop them from URLs, which would hide a scheme (`java\tscript:`).
// eslint-disable-next-line no-control-regex -- matching control characters is the point
const CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/;

/**
 * Whether an image value is one the pages may load: an http(s) URL, a public path or a relative
 * path. Any other scheme (`data:`, `javascript:`, `file:`…) and network paths are refused.
 */
function isSupportedImage(src: string): boolean {
  if (CONTROL_CHARACTER.test(src)) return false;
  // A malformed http(s) URL (`https://`, a space in the host) is refused, not left to Astro.
  if (hasHttpScheme(src)) return isHttpUrl(src);
  return !URL_SCHEME.test(src) && !NETWORK_PATH.test(src);
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function errnoCode(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException | undefined)?.code;
}

function errnoCodeOf(error: unknown): { code?: string } {
  const code = errnoCode(error);
  return code === undefined ? {} : { code };
}
