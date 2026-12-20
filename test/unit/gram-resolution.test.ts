// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  astroGramGramPackages,
  bundlesPackage,
  findPackage,
  GramVersionMismatchError,
  gramVersionMismatches,
} from '../../src/gram-resolution.ts';
import { repoRoot } from '../helpers.ts';

let dir = '';

beforeEach(async () => {
  dir = await realpath(await mkdtemp(join(tmpdir(), 'astro-gram-resolution-')));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function installAt(
  parent: string,
  name: string,
  version: string,
  dependencies: Record<string, string> = {},
): Promise<string> {
  const pkgDir = join(parent, 'node_modules', name);
  await mkdir(pkgDir, { recursive: true });
  await writeFile(join(pkgDir, 'package.json'), JSON.stringify({ name, version, dependencies }));
  return pkgDir;
}

/** astro-gram installed under `root`, declaring `dependencies`; returns its sources directory. */
async function astroGramAt(root: string, dependencies: Record<string, string>): Promise<string> {
  const astroGram = await installAt(root, 'astro-gram', '0.0.0', dependencies);
  const ownDir = join(astroGram, 'src');
  await mkdir(ownDir, { recursive: true });
  return ownDir;
}

const DIRECT = ['@gram-lang/i18n', '@gram-lang/kitchen', '@gram-lang/renderer'];

/** A site whose root resolves `siteVersion` and whose astro-gram resolves `ownVersion` of each package. */
async function skewedSite(siteVersion: string, ownVersion: string): Promise<{ root: string; ownDir: string }> {
  const root = join(dir, 'site');
  const ownDir = await astroGramAt(root, Object.fromEntries(DIRECT.map((name) => [name, ownVersion])));
  for (const name of DIRECT) {
    await installAt(root, name, siteVersion);
    await installAt(join(root, 'node_modules/astro-gram'), name, ownVersion);
  }
  return { root, ownDir };
}

const bundled = (noExternal: unknown) => ({
  environments: { prerender: { resolve: { noExternal } }, ssr: { resolve: { noExternal } } },
});

describe('findPackage', () => {
  it('finds the nearest node_modules copy up the tree', async () => {
    const outer = await installAt(dir, '@gram-lang/renderer', '1.0.0');
    const inner = await installAt(join(dir, 'a'), '@gram-lang/renderer', '2.0.0');
    await mkdir(join(dir, 'a/b/c'), { recursive: true });
    await mkdir(join(dir, 'z'), { recursive: true });

    expect(findPackage(join(dir, 'a/b/c'), '@gram-lang/renderer')).toEqual({ dir: inner, version: '2.0.0' });
    expect(findPackage(join(dir, 'z'), '@gram-lang/renderer')).toEqual({ dir: outer, version: '1.0.0' });
  });

  it('reads a symbolic link (an isolated layout) as its real directory', async () => {
    const store = await installAt(join(dir, 'store'), '@gram-lang/i18n', '1.7.0');
    await mkdir(join(dir, 'site/node_modules/@gram-lang'), { recursive: true });
    await symlink(store, join(dir, 'site/node_modules/@gram-lang/i18n'));

    expect(findPackage(join(dir, 'site'), '@gram-lang/i18n')).toEqual({ dir: store, version: '1.7.0' });
  });

  it('returns undefined when no directory up the tree holds the package', () => {
    expect(findPackage(dir, '@gram-lang/not-a-package-astro-gram-ships')).toBeUndefined();
  });
});

describe('bundlesPackage', () => {
  it.each([
    ['a RegExp', /^@gram-lang\//],
    ['a global RegExp', /^@gram-lang\//g],
    ['a list holding a RegExp', ['other', /^@gram-lang\//]],
    ['a scope glob', '@gram-lang/*'],
    ['a deep glob', '@gram-lang/**'],
    ['the exact name', '@gram-lang/renderer'],
    ['true', true],
  ])('accepts %s in both page environments', (_label, noExternal) => {
    expect(bundlesPackage(bundled(noExternal), '@gram-lang/renderer')).toBe(true);
  });

  it.each([
    ['no vite config', undefined],
    ['no environments', {}],
    ['another package', bundled(['@gram-lang/kitchen'])],
    ['a prefix that is not a glob', bundled('@gram-lang')],
    ['false', bundled(false)],
    ['prerender only', { environments: { prerender: { resolve: { noExternal: /^@gram-lang\// } } } }],
    ['ssr only', { environments: { ssr: { resolve: { noExternal: /^@gram-lang\// } } } }],
  ])('refuses %s', (_label, vite) => {
    expect(bundlesPackage(vite, '@gram-lang/renderer')).toBe(false);
  });

  // Vite 8 (`createIsConfiguredAsExternal`) keeps a package an `external`
  // string list names external before it reads `noExternal`, even `true`.
  const withEnvironmentExternal = (noExternal: unknown, external: unknown) => ({
    environments: {
      prerender: { resolve: { noExternal, external } },
      ssr: { resolve: { noExternal, external } },
    },
  });
  it.each([
    ['an environment external list', withEnvironmentExternal([/^@gram-lang\//], ['@gram-lang/renderer'])],
    ['a subpath external entry', withEnvironmentExternal([/^@gram-lang\//], ['@gram-lang/renderer/sub'])],
    ['noExternal true with an external list', withEnvironmentExternal(true, ['@gram-lang/renderer'])],
    ['a top-level resolve.external', { ...bundled([/^@gram-lang\//]), resolve: { external: ['@gram-lang/renderer'] } }],
    ['a top-level ssr.external', { ...bundled([/^@gram-lang\//]), ssr: { external: ['@gram-lang/renderer'] } }],
  ])('refuses the exemption under %s', (_label, vite) => {
    expect(bundlesPackage(vite, '@gram-lang/renderer')).toBe(false);
  });

  it.each([
    ['external true', withEnvironmentExternal([/^@gram-lang\//], true)],
    ['an external list naming another package', withEnvironmentExternal([/^@gram-lang\//], ['@gram-lang/rendererx'])],
  ])('keeps the exemption under %s', (_label, vite) => {
    expect(bundlesPackage(vite, '@gram-lang/renderer')).toBe(true);
  });
});

describe('astroGramGramPackages', () => {
  it('walks astro-gram dependencies transitively, resolving each from its dependent as Node does', async () => {
    const root = join(dir, 'site');
    const ownDir = await astroGramAt(root, { '@gram-lang/kitchen': '1.6.4', yaml: '2.0.0' });
    const astroGram = join(root, 'node_modules/astro-gram');
    const kitchen = await installAt(astroGram, '@gram-lang/kitchen', '1.6.4', { '@gram-lang/parser': '1.6.4' });
    const nested = await installAt(kitchen, '@gram-lang/parser', '1.6.4', { 'ohm-js': '17.0.0' });
    await installAt(root, '@gram-lang/parser', '1.6.2');

    expect(astroGramGramPackages(ownDir)).toEqual(
      new Map([
        ['@gram-lang/kitchen', [{ dir: kitchen, version: '1.6.4' }]],
        ['@gram-lang/parser', [{ dir: nested, version: '1.6.4' }]],
      ]),
    );
  });

  it("follows the gram-convert exporter to its own @gram-lang copies, listing only Gram's (ADR-0019)", async () => {
    const root = join(dir, 'site');
    const ownDir = await astroGramAt(root, {
      '@gram-lang/kitchen': '1.7.1',
      '@gram-convert/export-schema-org': '0.1.0-next.0',
    });
    const astroGram = join(root, 'node_modules/astro-gram');
    const kitchen = await installAt(astroGram, '@gram-lang/kitchen', '1.7.1');
    const exporter = await installAt(root, '@gram-convert/export-schema-org', '0.1.0-next.0', {
      '@gram-lang/kitchen': '^1.7.1',
      '@gram-convert/core': '0.1.0-next.0',
    });
    const exporterKitchen = await installAt(exporter, '@gram-lang/kitchen', '1.7.2');
    const core = await installAt(root, '@gram-convert/core', '0.1.0-next.0', { '@gram-lang/modules': '^1.7.1' });
    const modules = await installAt(core, '@gram-lang/modules', '1.7.1');

    expect(astroGramGramPackages(ownDir)).toEqual(
      new Map([
        [
          '@gram-lang/kitchen',
          [
            { dir: kitchen, version: '1.7.1' },
            { dir: exporterKitchen, version: '1.7.2' },
          ],
        ],
        ['@gram-lang/modules', [{ dir: modules, version: '1.7.1' }]],
      ]),
    );
  });

  it('fails closed on a dependency it cannot resolve', async () => {
    const ownDir = await astroGramAt(join(dir, 'site'), { '@gram-lang/parser': '1.6.4' });

    expect(() => astroGramGramPackages(ownDir)).toThrow(/cannot resolve @gram-lang\/parser from /);
  });

  it('fails closed on an unreadable manifest', async () => {
    const root = join(dir, 'site');
    const ownDir = await astroGramAt(root, { '@gram-lang/parser': '1.6.4' });
    const parser = await installAt(join(root, 'node_modules/astro-gram'), '@gram-lang/parser', '1.6.4');
    await writeFile(join(parser, 'package.json'), '{ not json');

    expect(() => astroGramGramPackages(ownDir)).toThrow(SyntaxError);
  });

  it('fails closed on a manifest without a version', async () => {
    const root = join(dir, 'site');
    const ownDir = await astroGramAt(root, { '@gram-lang/parser': '1.6.4' });
    const parser = await installAt(join(root, 'node_modules/astro-gram'), '@gram-lang/parser', '1.6.4');
    await writeFile(join(parser, 'package.json'), JSON.stringify({ name: '@gram-lang/parser' }));

    expect(() => astroGramGramPackages(ownDir)).toThrow(/has no version/);
  });

  it('finds the transitive Gram packages of the repository itself', () => {
    expect([...astroGramGramPackages(join(repoRoot, 'src')).keys()]).toEqual(
      expect.arrayContaining(['@gram-lang/analyzer', '@gram-lang/parser', '@gram-lang/scheduler']),
    );
  });
});

describe('gramVersionMismatches', () => {
  it('reports each package the site root resolves at another version', async () => {
    const { root, ownDir } = await skewedSite('1.6.2', '1.7.0');

    expect(gramVersionMismatches(root, ownDir, undefined)).toEqual(
      DIRECT.map((name) => ({ name, site: '1.6.2', astroGram: ['1.7.0'] })),
    );
  });

  // pnpm or Bun isolated: the site root resolves parser, not kitchen, so Vite bundles
  // astro-gram's kitchen and leaves its parser import to Node, which loads the site's.
  it('reports a transitive package the site root resolves at another version', async () => {
    const root = join(dir, 'site');
    const ownDir = await astroGramAt(root, { '@gram-lang/kitchen': '1.6.4' });
    const astroGram = join(root, 'node_modules/astro-gram');
    await installAt(astroGram, '@gram-lang/kitchen', '1.6.4', { '@gram-lang/parser': '1.6.4' });
    await installAt(astroGram, '@gram-lang/parser', '1.6.4');
    await installAt(root, '@gram-lang/parser', '1.6.2');

    expect(gramVersionMismatches(root, ownDir, undefined)).toEqual([
      { name: '@gram-lang/parser', site: '1.6.2', astroGram: ['1.6.4'] },
    ]);
  });

  it('accepts another copy at the same version', async () => {
    const { root, ownDir } = await skewedSite('1.7.0', '1.7.0');

    expect(gramVersionMismatches(root, ownDir, undefined)).toEqual([]);
  });

  it('accepts a site that bundles @gram-lang/* in both page environments', async () => {
    const { root, ownDir } = await skewedSite('1.6.2', '1.7.0');

    expect(gramVersionMismatches(root, ownDir, bundled([/^@gram-lang\//]))).toEqual([]);
  });

  it('reports where an external entry keeps a package out of the bundle', async () => {
    const { root, ownDir } = await skewedSite('1.6.2', '1.7.0');
    const vite = {
      ssr: { external: ['@gram-lang/renderer/sub'] },
      environments: {
        prerender: { resolve: { noExternal: [/^@gram-lang\//], external: ['@gram-lang/renderer'] } },
        ssr: { resolve: { noExternal: [/^@gram-lang\//] } },
      },
    };

    expect(gramVersionMismatches(root, ownDir, vite)).toEqual([
      {
        name: '@gram-lang/renderer',
        site: '1.6.2',
        astroGram: ['1.7.0'],
        external: [
          "vite.ssr.external '@gram-lang/renderer/sub'",
          "vite.environments.prerender.resolve.external '@gram-lang/renderer'",
        ],
      },
    ]);
  });

  it('accepts a site that bundles only the mismatched package', async () => {
    const { root, ownDir } = await skewedSite('1.6.2', '1.7.0');

    expect(gramVersionMismatches(root, ownDir, bundled(DIRECT))).toEqual([]);
  });

  it('accepts a site root that does not resolve the packages (Vite then bundles them)', async () => {
    const root = join(dir, 'site');
    const ownDir = await astroGramAt(root, Object.fromEntries(DIRECT.map((name) => [name, '1.7.0'])));
    for (const name of DIRECT) await installAt(join(root, 'node_modules/astro-gram'), name, '1.7.0');

    expect(gramVersionMismatches(root, ownDir, undefined)).toEqual([]);
  });

  it('accepts the repository itself, where the site and astro-gram share one copy', () => {
    expect(gramVersionMismatches(repoRoot, join(repoRoot, 'src'), undefined)).toEqual([]);
  });
});

describe('GramVersionMismatchError', () => {
  it('states the mismatch, one line per package, and the two ways out', () => {
    const error = new GramVersionMismatchError([
      { name: '@gram-lang/parser', site: '1.6.2', astroGram: ['1.6.4'] },
      { name: '@gram-lang/renderer', site: '1.6.2', astroGram: ['1.6.4', '1.7.0'] },
    ]);

    expect(error.code).toBe('ASTRO_GRAM_GRAM_VERSION_MISMATCH');
    expect(error.message).toBe(
      'ASTRO_GRAM_GRAM_VERSION_MISMATCH: the site resolves @gram-lang/* packages at other versions ' +
        'than astro-gram, and built pages would load the site copies:\n' +
        '  @gram-lang/parser: the site 1.6.2, astro-gram 1.6.4\n' +
        '  @gram-lang/renderer: the site 1.6.2, astro-gram 1.6.4, 1.7.0\n' +
        "Declare these packages at astro-gram's versions, or bundle @gram-lang/* in " +
        'vite.environments.prerender and vite.environments.ssr (resolve.noExternal), as the README shows.',
    );
  });

  // Advising noExternal alone would loop: the external entry wins over it.
  it('names the external entries that void noExternal, and asks to remove them', () => {
    const error = new GramVersionMismatchError([
      {
        name: '@gram-lang/renderer',
        site: '1.6.2',
        astroGram: ['1.7.0'],
        external: ["vite.environments.ssr.resolve.external '@gram-lang/renderer'"],
      },
    ]);

    expect(error.message).toBe(
      'ASTRO_GRAM_GRAM_VERSION_MISMATCH: the site resolves @gram-lang/* packages at other versions ' +
        'than astro-gram, and built pages would load the site copies:\n' +
        '  @gram-lang/renderer: the site 1.6.2, astro-gram 1.7.0\n' +
        "    kept external by vite.environments.ssr.resolve.external '@gram-lang/renderer'\n" +
        "Declare these packages at astro-gram's versions, or remove the external entries above " +
        '(an external entry overrides noExternal) and bundle @gram-lang/* in ' +
        'vite.environments.prerender and vite.environments.ssr (resolve.noExternal), as the README shows.',
    );
  });
});

// The walk starts from astro-gram's manifest: a source importing a package it does
// not declare would load whatever copy happens to resolve, outside the check (#153).
describe('astro-gram sources', () => {
  it('import only @gram-lang/* packages that package.json declares', async () => {
    const files = (await readdir(join(repoRoot, 'src'), { recursive: true })).filter((file) =>
      /\.(ts|astro)$/.test(file),
    );
    const imported = new Set<string>();
    for (const file of files) {
      const source = await readFile(join(repoRoot, 'src', file), 'utf-8');
      for (const [, name] of source.matchAll(/^import (?!type )[^;]*?from '(@gram-lang\/[\w-]+)[^']*';/gms)) {
        imported.add(name!);
      }
    }
    const { dependencies } = JSON.parse(await readFile(join(repoRoot, 'package.json'), 'utf-8')) as {
      dependencies: Record<string, string>;
    };

    expect(imported.size).toBeGreaterThan(0);
    expect([...imported].filter((name) => !(name in dependencies))).toEqual([]);
  });
});
