// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later
//
// See LICENSE-EXCEPTIONS.md for the additional permissions
// granted under Section 7 of the GPLv3.

import { readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { errorDiagnostic, type GramDiagnostic } from './diagnostics.ts';

/**
 * The `@gram-lang/*` packages whose functions the components and the
 * `json-ld` and `meta` helpers call when a page renders. In a build, Vite
 * bundles astro-gram's sources into the site's server chunks but leaves these
 * imports external whenever the site root resolves them, so Node then loads
 * the site's copy, not astro-gram's (#153).
 */
export const PAGE_GRAM_PACKAGES: readonly string[] = ['@gram-lang/i18n', '@gram-lang/kitchen', '@gram-lang/renderer'];

/** The Vite environments that render pages in a build: static pages, then on-demand ones. */
const PAGE_ENVIRONMENTS = ['prerender', 'ssr'] as const;

export interface FoundPackage {
  /** Real path of the package directory. */
  dir: string;
  version: string;
}

/**
 * The package `name` as Node's lookup finds it from the directory `from`: the
 * nearest `node_modules/<name>` up the tree, through symbolic links. It reads
 * the manifest directly, as not every `@gram-lang/*` package exports it.
 */
export function findPackage(from: string, name: string): FoundPackage | undefined {
  for (let dir = from; ; dir = dirname(dir)) {
    try {
      const pkgDir = realpathSync(join(dir, 'node_modules', name));
      const { version } = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf-8')) as { version: string };
      return { dir: pkgDir, version };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    if (dirname(dir) === dir) return undefined;
  }
}

/** Whether one Vite `noExternal` entry (a package name, a `*` glob or a RegExp) names `name`. */
function matchesEntry(entry: unknown, name: string): boolean {
  if (entry instanceof RegExp) return new RegExp(entry.source, entry.flags.replace('g', '')).test(name);
  if (typeof entry !== 'string') return false;
  const glob = entry
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*?/g, (star) => (star === '**' ? '.*' : '[^/]*'));
  return new RegExp(`^${glob}$`).test(name);
}

/**
 * Whether the site's `vite` config bundles `name` in every environment that
 * renders pages (`environments.prerender` and `environments.ssr`,
 * `resolve.noExternal`): Vite then resolves it from astro-gram's sources.
 */
export function bundlesPackage(vite: unknown, name: string): boolean {
  const environments = (vite as { environments?: Record<string, { resolve?: { noExternal?: unknown } }> } | undefined)
    ?.environments;
  return PAGE_ENVIRONMENTS.every((environment) => {
    const noExternal = environments?.[environment]?.resolve?.noExternal;
    if (noExternal === true) return true;
    return (Array.isArray(noExternal) ? noExternal : [noExternal]).some((entry) => matchesEntry(entry, name));
  });
}

/**
 * One `ASTRO_GRAM_GRAM_VERSION_MISMATCH` diagnostic per page-time
 * `@gram-lang/*` package that the site root (`root`) resolves at another
 * version than astro-gram's sources (`ownDir`), unless the site's `vite`
 * config bundles it. Rendered pages would otherwise format quantities and
 * strings with the site's copy while the loader used astro-gram's.
 */
export function gramVersionMismatches(root: string, ownDir: string, vite: unknown): GramDiagnostic[] {
  return PAGE_GRAM_PACKAGES.flatMap((name) => {
    const own = findPackage(ownDir, name);
    const site = findPackage(root, name);
    if (!own || !site || site.dir === own.dir || site.version === own.version || bundlesPackage(vite, name)) return [];
    return [
      errorDiagnostic(
        'ASTRO_GRAM_GRAM_VERSION_MISMATCH',
        `the site resolves ${name}@${site.version}, astro-gram ${name}@${own.version}: built pages would ` +
          `use the site's copy. Declare ${name} at ${own.version}, or bundle @gram-lang/* in ` +
          `vite.environments.prerender and vite.environments.ssr (resolve.noExternal), as the README shows.`,
        { file: 'package.json' },
      ),
    ];
  });
}
