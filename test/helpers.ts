// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { mkdir, mkdtemp } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const repoRoot = fileURLToPath(new URL('../', import.meta.url));
export const exampleRoot = fileURLToPath(new URL('../examples/basic/', import.meta.url));
export const recipesDir = fileURLToPath(new URL('../examples/basic/src/content/recipes/', import.meta.url));
/** `text` with every regular expression metacharacter escaped (`RegExp.escape` needs Node 24). */
export function escapeRegExp(text: string): string {
  return text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
}

export const fixturesDir = fileURLToPath(new URL('./fixtures/', import.meta.url));

/**
 * A new, empty folder for a test build's `outDir`, inside the repository.
 *
 * Astro puts a static build's prerender bundle in `<outDir>/.prerender/`, but
 * only when `outDir` lies inside `process.cwd()`: otherwise it falls back to
 * `<cwd>/.astro/.prerender/` (`getOutDirWithinCwd()`), which builds running
 * in parallel then share and overwrite. A unique folder under the ignored
 * `node_modules/.cache/` keeps each build's bundle its own. The caller removes it.
 */
export async function makeBuildOutDir(prefix: string): Promise<string> {
  const parent = join(repoRoot, 'node_modules/.cache/astro-gram-tests');
  await mkdir(parent, { recursive: true });
  return mkdtemp(join(parent, prefix));
}
