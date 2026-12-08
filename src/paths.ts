// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later
//
// See LICENSE-EXCEPTIONS.md for the additional permissions
// granted under Section 7 of the GPLv3.

import { isAbsolute, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The POSIX path of `to` relative to `from`, as stored in entries and shown in diagnostics. */
export function toPosixRelative(from: string, to: string): string {
  return relative(from, to).split(sep).join('/');
}

/** Orders POSIX paths by code unit, the order of `Array.prototype.sort()` on strings. */
export function comparePaths(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Whether `path` is `root` or lies under it. Both must be real (symbolic links resolved) paths. */
export function isInside(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/**
 * Whether Astro finds the file at `absolute` again from `filePath`, the entry's path relative to
 * the project `root`. Astro rebuilds a content image's importer as
 * `fileURLToPath(new URL(filePath, root))` (astro/dist/content/vite-plugin-content-assets.js),
 * where URL parsing reads a `%2e%2e` folder as `..`, a `?` as a query and a `#` as a fragment:
 * Vite would then resolve the image relative to another file.
 */
export function astroFindsFilePath(root: URL, filePath: string, absolute: string): boolean {
  try {
    return fileURLToPath(new URL(filePath, root)) === absolute;
  } catch {
    // `fileURLToPath` refuses an encoded `/` (`%2F`).
    return false;
  }
}
