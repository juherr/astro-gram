// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later
//
// See LICENSE-EXCEPTIONS.md for the additional permissions
// granted under Section 7 of the GPLv3.

import { isAbsolute, relative, sep } from 'node:path';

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
