// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later
//
// See LICENSE-EXCEPTIONS.md for the additional permissions
// granted under Section 7 of the GPLv3.

import { readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** The scope of the official Gram packages. */
const GRAM_SCOPE = '@gram-lang/';

/** The scope of gram-convert, whose JSON-LD exporter depends on `@gram-lang/*` too (ADR-0019). */
const GRAM_CONVERT_SCOPE = '@gram-convert/';

/** The Vite environments that render pages in a build: static pages, then on-demand ones. */
const PAGE_ENVIRONMENTS = ['prerender', 'ssr'] as const;

export interface FoundPackage {
  /** Real path of the package directory. */
  dir: string;
  version: string;
}

interface Manifest {
  version?: unknown;
  dependencies?: Record<string, string>;
}

/** The manifest of the package in `pkgDir`; a missing file is `undefined`, any other failure throws. */
function readManifest(pkgDir: string): Manifest | undefined {
  try {
    return JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf-8')) as Manifest;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

/**
 * The package `name` as Node's lookup finds it from the directory `from`: the
 * nearest `node_modules/<name>` up the tree, through symbolic links. It reads
 * the manifest directly, as not every `@gram-lang/*` package exports it, and
 * throws when the manifest cannot be read or carries no version.
 */
export function findPackage(from: string, name: string): FoundPackage | undefined {
  for (let dir = from; ; dir = dirname(dir)) {
    let pkgDir: string | undefined;
    try {
      pkgDir = realpathSync(join(dir, 'node_modules', name));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    const manifest = pkgDir === undefined ? undefined : readManifest(pkgDir);
    if (pkgDir !== undefined && manifest !== undefined) {
      if (typeof manifest.version !== 'string') throw new Error(`${join(pkgDir, 'package.json')} has no version`);
      return { dir: pkgDir, version: manifest.version };
    }
    if (dirname(dir) === dir) return undefined;
  }
}

/**
 * Every `@gram-lang/*` package in astro-gram's dependency tree, with each copy
 * it uses: the walk starts from the manifest of the package holding `ownDir`
 * and resolves each dependency from its dependent's directory, as Node does.
 * It follows `@gram-lang/*` dependencies and the `@gram-convert/*` packages
 * (the JSON-LD exporter and its core, which carry their own `@gram-lang/*`
 * dependencies), since no other package depends on Gram; only `@gram-lang/*`
 * copies are listed. It throws on a dependency it cannot resolve or read.
 */
export function astroGramGramPackages(ownDir: string): Map<string, FoundPackage[]> {
  let root = ownDir;
  let manifest = readManifest(root);
  while (manifest === undefined) {
    if (dirname(root) === root) throw new Error(`no package.json holds ${ownDir}`);
    root = dirname(root);
    manifest = readManifest(root);
  }
  const found = new Map<string, FoundPackage[]>();
  const pending: [string, Manifest][] = [[root, manifest]];
  const visited = new Set<string>();
  for (let next = pending.pop(); next; next = pending.pop()) {
    const [dependent, { dependencies = {} }] = next;
    const followed = Object.keys(dependencies).filter(
      (dependency) => dependency.startsWith(GRAM_SCOPE) || dependency.startsWith(GRAM_CONVERT_SCOPE),
    );
    for (const name of followed) {
      const pkg = findPackage(dependent, name);
      if (!pkg) throw new Error(`astro-gram cannot resolve ${name} from ${dependent}`);
      if (visited.has(pkg.dir)) continue;
      visited.add(pkg.dir);
      if (name.startsWith(GRAM_SCOPE)) found.set(name, [...(found.get(name) ?? []), pkg]);
      pending.push([pkg.dir, readManifest(pkg.dir)!]);
    }
  }
  return found;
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

interface ExternalOptions {
  external?: unknown;
  noExternal?: unknown;
}

interface ViteOptions {
  resolve?: ExternalOptions;
  ssr?: ExternalOptions;
  environments?: Record<string, { resolve?: ExternalOptions }>;
}

/**
 * The `external` entries of the site's `vite` config that name `name` or one
 * of its subpaths, each prefixed with the option that holds it. Vite 8.4
 * spreads `resolve` into every environment and merges `ssr.external` into the
 * `ssr` one; counting it for `prerender` too fails closed. Its
 * `createIsConfiguredAsExternal` returns external for an id or package an
 * `external` list names before it reads `noExternal`, even `true`; `external:
 * true` names nothing and leaves a matching `noExternal` bundled.
 */
function externalEntries(vite: ViteOptions | undefined, name: string): string[] {
  const options: [string, unknown][] = [
    ['vite.resolve.external', vite?.resolve?.external],
    ['vite.ssr.external', vite?.ssr?.external],
    ...PAGE_ENVIRONMENTS.map((environment): [string, unknown] => [
      `vite.environments.${environment}.resolve.external`,
      vite?.environments?.[environment]?.resolve?.external,
    ]),
  ];
  return options.flatMap(([option, external]) =>
    (Array.isArray(external) ? external : [external])
      .filter((entry): entry is string => typeof entry === 'string')
      .filter((entry) => entry === name || entry.startsWith(`${name}/`))
      .map((entry) => `${option} '${entry}'`),
  );
}

/**
 * Whether the site's `vite` config bundles `name` in every environment that
 * renders pages (`environments.prerender` and `environments.ssr`,
 * `resolve.noExternal`), and no `external` entry names it: Vite then resolves
 * it from astro-gram's sources.
 */
export function bundlesPackage(vite: unknown, name: string): boolean {
  if (externalEntries(vite as ViteOptions | undefined, name).length > 0) return false;
  const environments = (vite as ViteOptions | undefined)?.environments;
  return PAGE_ENVIRONMENTS.every((environment) => {
    const noExternal = environments?.[environment]?.resolve?.noExternal;
    if (noExternal === true) return true;
    return (Array.isArray(noExternal) ? noExternal : [noExternal]).some((entry) => matchesEntry(entry, name));
  });
}

/** One `@gram-lang/*` package the site root resolves at another version than astro-gram's copies. */
export interface GramVersionMismatch {
  name: string;
  /** The version the site root resolves. */
  site: string;
  /** The versions of astro-gram's copies that differ from it. */
  astroGram: readonly string[];
  /** The `vite` external entries that keep it external over a `noExternal` option, with where they are. */
  external?: readonly string[];
}

/**
 * The `@gram-lang/*` packages of astro-gram's dependency tree (from `ownDir`)
 * that the site root (`root`) resolves at another version, unless the site's
 * `vite` config bundles them. In a build, Vite bundles astro-gram's sources
 * into the site's server chunks and leaves a bare import external whenever
 * the site root resolves it, so Node then loads the site's copy, whether
 * astro-gram's sources import it or a Gram package bundled with them (#153).
 */
export function gramVersionMismatches(root: string, ownDir: string, vite: unknown): GramVersionMismatch[] {
  return [...astroGramGramPackages(ownDir)]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .flatMap(([name, copies]) => {
      const site = findPackage(root, name);
      if (!site || bundlesPackage(vite, name)) return [];
      const differing = copies.filter((own) => own.dir !== site.dir && own.version !== site.version);
      const astroGram = [...new Set(differing.map((own) => own.version))].sort();
      if (astroGram.length === 0) return [];
      const external = externalEntries(vite as ViteOptions | undefined, name);
      return [{ name, site: site.version, astroGram, ...(external.length > 0 && { external }) }];
    });
}

/**
 * Thrown by the loader outside `astro dev` when the site resolves Gram packages
 * at other versions than astro-gram: built pages would format quantities and
 * strings with the site's copies while the loader used astro-gram's.
 */
export class GramVersionMismatchError extends Error {
  readonly code = 'ASTRO_GRAM_GRAM_VERSION_MISMATCH';
  readonly mismatches: readonly GramVersionMismatch[];

  constructor(mismatches: readonly GramVersionMismatch[]) {
    super(
      'ASTRO_GRAM_GRAM_VERSION_MISMATCH: the site resolves @gram-lang/* packages at other versions ' +
        'than astro-gram, and built pages would load the site copies:\n' +
        mismatches
          .map(
            (m) =>
              `  ${m.name}: the site ${m.site}, astro-gram ${m.astroGram.join(', ')}\n` +
              (m.external ?? []).map((entry) => `    kept external by ${entry}\n`).join(''),
          )
          .join('') +
        "Declare these packages at astro-gram's versions, or " +
        (mismatches.some((m) => m.external)
          ? 'remove the external entries above (an external entry overrides noExternal) and '
          : '') +
        'bundle @gram-lang/* in ' +
        'vite.environments.prerender and vite.environments.ssr (resolve.noExternal), as the README shows.',
    );
    this.name = 'GramVersionMismatchError';
    this.mismatches = mismatches;
  }
}
