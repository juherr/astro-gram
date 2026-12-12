// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bundlesPackage, findPackage, gramVersionMismatches, PAGE_GRAM_PACKAGES } from '../../src/gram-resolution.ts';
import { repoRoot } from '../helpers.ts';

let dir = '';

beforeEach(async () => {
  dir = await realpath(await mkdtemp(join(tmpdir(), 'astro-gram-resolution-')));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function installAt(parent: string, name: string, version: string): Promise<string> {
  const pkgDir = join(parent, 'node_modules', name);
  await mkdir(pkgDir, { recursive: true });
  await writeFile(join(pkgDir, 'package.json'), JSON.stringify({ name, version }));
  return pkgDir;
}

/** A site whose root resolves `siteVersion` and whose astro-gram resolves `ownVersion` of each package. */
async function skewedSite(siteVersion: string, ownVersion: string): Promise<{ root: string; ownDir: string }> {
  const root = join(dir, 'site');
  const astroGram = join(root, 'node_modules/astro-gram');
  for (const name of PAGE_GRAM_PACKAGES) {
    await installAt(root, name, siteVersion);
    await installAt(astroGram, name, ownVersion);
  }
  const ownDir = join(astroGram, 'src');
  await mkdir(ownDir, { recursive: true });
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
});

describe('gramVersionMismatches', () => {
  it('reports each page-time package the site root resolves at another version', async () => {
    const { root, ownDir } = await skewedSite('1.6.2', '1.7.0');

    const diagnostics = gramVersionMismatches(root, ownDir, undefined);

    expect(diagnostics.map((d) => [d.code, d.severity, d.file])).toEqual(
      PAGE_GRAM_PACKAGES.map(() => ['ASTRO_GRAM_GRAM_VERSION_MISMATCH', 'error', 'package.json']),
    );
    expect(diagnostics.at(-1)?.message).toContain(
      'the site resolves @gram-lang/renderer@1.6.2, astro-gram @gram-lang/renderer@1.7.0',
    );
    expect(diagnostics.at(-1)?.message).toContain('vite.environments.prerender and vite.environments.ssr');
  });

  it('accepts another copy at the same version', async () => {
    const { root, ownDir } = await skewedSite('1.7.0', '1.7.0');

    expect(gramVersionMismatches(root, ownDir, undefined)).toEqual([]);
  });

  it('accepts a site that bundles @gram-lang/* in both page environments', async () => {
    const { root, ownDir } = await skewedSite('1.6.2', '1.7.0');

    expect(gramVersionMismatches(root, ownDir, bundled([/^@gram-lang\//]))).toEqual([]);
  });

  it('accepts a site root that does not resolve the packages (Vite then bundles them)', async () => {
    const astroGram = join(dir, 'site/node_modules/astro-gram');
    for (const name of PAGE_GRAM_PACKAGES) await installAt(astroGram, name, '1.7.0');

    expect(gramVersionMismatches(join(dir, 'site'), join(astroGram, 'src'), undefined)).toEqual([]);
  });

  it('accepts the repository itself, where the site and astro-gram share one copy', () => {
    expect(gramVersionMismatches(repoRoot, join(repoRoot, 'src'), undefined)).toEqual([]);
  });

  // A page-time import missing from the list would reopen #153 for that package, unnoticed.
  it('lists every @gram-lang/* package a page-time source imports a value from', async () => {
    const contentOnly = new Set(['compile.ts', 'config.ts', 'loader.ts', 'gram-resolution.ts']);
    const files = (await readdir(join(repoRoot, 'src'), { recursive: true })).filter(
      (file) => /\.(ts|astro)$/.test(file) && !contentOnly.has(file),
    );
    const imported = new Set<string>();
    for (const file of files) {
      const source = await readFile(join(repoRoot, 'src', file), 'utf-8');
      for (const [, name] of source.matchAll(/^import (?!type )[^;]*?from '(@gram-lang\/[\w-]+)[^']*';/gms)) {
        imported.add(name!);
      }
    }

    expect([...imported].sort()).toEqual([...PAGE_GRAM_PACKAGES]);
  });
});
