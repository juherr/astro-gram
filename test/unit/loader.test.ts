// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { appendFile, chmod, cp, mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { LoaderContext } from 'astro/loaders';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'astro/zod';
import { toHTML } from '@gram-lang/renderer';
import { gramLoader, GramLoadError, gramSchema, type GramLoaderOptions } from '../../src/loader.ts';
import type { GramRecipeData } from '../../src/compile.ts';
import { activeContent } from '../active-content.ts';
import { escapeRegExp, exampleRoot, fixturesDir, recipesDir, repoRoot } from '../helpers.ts';

/** Counts the renderings of the official HTML view, the expensive step a cache hit skips. */
vi.mock('@gram-lang/renderer', async (importOriginal) => {
  const original = await importOriginal<typeof import('@gram-lang/renderer')>();
  return { ...original, toHTML: vi.fn(original.toHTML) };
});
const renders = () => vi.mocked(toHTML).mock.calls.length;

interface StoredEntry {
  id: string;
  data: GramRecipeData;
  filePath?: string;
  digest?: string | number;
  rendered?: { html: string; metadata?: Record<string, unknown> };
}

function createContext(root: string) {
  const entries = new Map<string, StoredEntry>();
  const logs: { level: string; message: string }[] = [];
  let writes = 0;
  /** The inputs of the loader's own digest (one per compiled recipe), not of the stored one. */
  const digestInputs: unknown[] = [];
  const log = (level: string) => (message: string) => logs.push({ level, message });
  const context = {
    collection: 'recipes',
    // Astro's `config.root` ends with a slash (astro/dist/core/config/schemas/relative.js, `resolveDirAsUrl`).
    config: { root: pathToFileURL(join(root, '/')), publicDir: pathToFileURL(join(root, 'public')) },
    logger: { info: log('info'), warn: log('warn'), error: log('error'), debug: log('debug') },
    generateDigest: (data: unknown) => {
      if (typeof data === 'object' && data !== null && 'version' in data) digestInputs.push(data);
      return createHash('sha1')
        .update(typeof data === 'string' ? data : JSON.stringify(data))
        .digest('hex');
    },
    parseData: async ({ data }: { data: unknown }) => data,
    store: {
      get: (id: string) => entries.get(id),
      // Like Astro's store (astro/dist/content/mutable-data-store.js, `scopedStore().set`),
      // an entry whose digest and filePath are unchanged is not written.
      set: (entry: StoredEntry) => {
        const existing = entries.get(entry.id);
        if (entry.digest && existing?.digest === entry.digest && existing.filePath === entry.filePath) return false;
        writes += 1;
        entries.set(entry.id, entry);
        return true;
      },
      delete: (id: string) => entries.delete(id),
      keys: () => [...entries.keys()],
      has: (id: string) => entries.has(id),
    },
  };
  return { context: context as unknown as LoaderContext, entries, logs, digestInputs, writes: () => writes };
}

describe('gramLoader', () => {
  it('loads every recipe of the base directory, skipping underscore-prefixed partials', async () => {
    const { context, entries } = createContext(exampleRoot);

    await gramLoader({ base: './src/content/recipes' }).load(context);

    expect([...entries.keys()].sort()).toEqual(['brookie', 'crepes', 'quiche-petits-pois', 'salade-minute']);
    const brookie = entries.get('brookie');
    expect(brookie?.filePath).toBe('src/content/recipes/brookie.gram');
    expect(brookie?.data.title).toBe('Brookie');
    expect(brookie?.data.sections).toHaveLength(4);
  });

  it('stores the official HTML rendering, in the recipe language', async () => {
    const { context, entries } = createContext(exampleRoot);

    await gramLoader({ base: './src/content/recipes', locale: 'en' }).load(context);

    const html = entries.get('crepes')?.rendered?.html ?? '';
    expect(html).toContain('<article class="gram-recipe">');
    expect(html).toContain('Crêpes du dimanche');
    expect(html).toContain('Temps total');
    expect(html).not.toContain(repoRoot);
  });

  it('falls back to the configured locale when a recipe declares no language', async () => {
    const { context, entries } = createContext(exampleRoot);

    await gramLoader({ base: './src/content/recipes', locale: 'fr' }).load(context);

    expect(entries.get('salade-minute')?.rendered?.html).toContain('Temps total');
  });

  it('stores the configured locale as the default language of the components', async () => {
    const { context, entries } = createContext(exampleRoot);

    await gramLoader({ base: './src/content/recipes', locale: 'fr' }).load(context);

    // A recipe with no `language` and one with its own: the stored default is the loader's.
    expect(entries.get('salade-minute')?.data.astroGram).toMatchObject({ lang: 'fr' });
    expect(entries.get('brookie')?.data.astroGram).toMatchObject({ lang: 'fr' });
  });

  it('stores the entry id, for the default ids of the components', async () => {
    const { context, entries } = createContext(repoRoot);

    await gramLoader({ base: './test/fixtures', pattern: 'slug/*.gram' }).load(context);

    // A nested file keeps its relative POSIX path; a `slug` replaces it.
    expect([...entries.keys()].sort()).toEqual(['mon-pain', 'slug/brioche']);
    expect(entries.get('slug/brioche')?.data.astroGram).toEqual({ lang: 'en', id: 'slug/brioche' });
    expect(entries.get('mon-pain')?.data.astroGram).toEqual({ lang: 'en', id: 'mon-pain' });
  });

  it('stores English as the default language without a configured locale', async () => {
    const { context, entries } = createContext(exampleRoot);

    await gramLoader({ base: './src/content/recipes' }).load(context);

    expect(entries.get('salade-minute')?.data.astroGram).toMatchObject({ lang: 'en' });
    expect(entries.get('salade-minute')?.rendered?.html).toContain('Total time');
  });

  it('renders in the first language of a list-valued `language`, like recipeMetadata()', async () => {
    const { context, entries } = createContext(repoRoot);

    await gramLoader({ base: './test/fixtures/language-list', locale: 'en' }).load(context);

    expect(entries.get('salade')?.data.meta).toMatchObject({ language: ['fr', 'en'] });
    expect(entries.get('salade')?.rendered?.html).toContain('Temps total');
  });

  it('does not rewrite entries whose sources did not change', async () => {
    const { context, writes } = createContext(exampleRoot);
    const loader = gramLoader({ base: './src/content/recipes' });

    await loader.load(context);
    const afterFirstLoad = writes();
    await loader.load(context);

    expect(afterFirstLoad).toBe(4);
    expect(writes()).toBe(4);
  });

  it('does not re-render recipes whose sources did not change', async () => {
    const { context } = createContext(exampleRoot);
    const loader = gramLoader({ base: './src/content/recipes' });

    await loader.load(context);
    const afterFirstLoad = renders();
    await loader.load(context);

    expect(renders()).toBe(afterFirstLoad);
  });

  it('re-applies a changed collection schema to recipes whose sources did not change', async () => {
    // Astro keeps the store when the schema changes outside `content.config.ts`'s text:
    // an imported schema, or an astro-gram upgrade changing `gramSchema`.
    const { context, entries, writes } = createContext(exampleRoot);
    const loader = gramLoader({ base: './src/content/recipes' });
    await loader.load(context);
    const html = entries.get('crepes')?.rendered?.html;
    const rendersBefore = renders();

    (context as { parseData: unknown }).parseData = async ({ data }: { data: object }) => ({ ...data, schema: 2 });
    await loader.load(context);

    expect(entries.get('crepes')?.data).toMatchObject({ title: 'Crêpes du dimanche', schema: 2 });
    expect(entries.get('crepes')?.rendered?.html).toBe(html);
    expect(writes()).toBe(8);
    expect(renders()).toBe(rendersBefore);
  });

  it('re-renders a recipe whose source changed', async () => {
    const root = await mkdtemp(join(tmpdir(), 'astro-gram-rerender-'));
    try {
      await cp(join(fixturesDir, 'slug'), root, { recursive: true });
      const { context, entries } = createContext(root);
      const loader = gramLoader({ base: '.' });
      await loader.load(context);
      const rendersBefore = renders();

      const file = join(root, 'pain.gram');
      await writeFile(file, (await readFile(file, 'utf8')).replace(/\n*$/, '\n\nA new last step.\n'));
      await loader.load(context);

      expect(renders() - rendersBefore).toBe(1);
      expect(entries.get('mon-pain')?.rendered?.html).toContain('A new last step.');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('removes entries whose file is gone', async () => {
    const { context, entries } = createContext(exampleRoot);
    entries.set('deleted-recipe', { id: 'deleted-recipe', data: {} as GramRecipeData });

    await gramLoader({ base: './src/content/recipes' }).load(context);

    expect(entries.has('deleted-recipe')).toBe(false);
  });

  it('fails on a base directory that does not exist instead of loading nothing', async () => {
    const { context, entries } = createContext(repoRoot);

    const loading = gramLoader({ base: './test/fixtures/no-such-base' }).load(context);

    await expect(loading).rejects.toThrow(
      'test/fixtures/no-such-base/. error ASTRO_GRAM_BASE_UNAVAILABLE: The base directory does not exist.',
    );
    await expect(loading).rejects.not.toThrow(repoRoot);
    expect(entries.size).toBe(0);
  });

  it('fails on a base path that is a file, before any discovery or compilation', async () => {
    const { context, entries, digestInputs } = createContext(repoRoot);
    entries.set('stale', { id: 'stale', data: {} as GramRecipeData, filePath: 'package.json/stale.gram' });

    const loading = gramLoader({ base: './package.json' }).load(context);

    await expect(loading).rejects.toThrow(
      'package.json/. error ASTRO_GRAM_BASE_UNAVAILABLE: The base directory is not a directory.',
    );
    expect(digestInputs).toHaveLength(0);
    expect(entries.size).toBe(0);
  });

  it('fails with the path, line and column of every invalid recipe', async () => {
    const { context, entries } = createContext(repoRoot);

    const loading = gramLoader({ base: './test/fixtures/invalid' }).load(context);

    await expect(loading).rejects.toThrow(
      /test\/fixtures\/invalid\/broken\.gram:6:19 error MODULE_PARSE_ERROR: .*Unclosed quantity/,
    );
    expect(entries.size).toBe(0);
  });

  it('fails on a circular import with its location and root-relative paths', async () => {
    const { context, entries } = createContext(repoRoot);

    const loading = gramLoader({ base: './test/fixtures/cycle' }).load(context);

    await expect(loading).rejects.toThrow(
      'test/fixtures/cycle/b.gram:4:1 error MODULE_CYCLE: Circular module import detected: a.gram → b.gram → a.gram.',
    );
    await expect(loading).rejects.not.toThrow(repoRoot);
    expect(entries.size).toBe(0);
  });

  it('logs warnings with their location without failing', async () => {
    const { context, entries, logs } = createContext(repoRoot);

    await gramLoader({ base: './test/fixtures/frontmatter-comment' }).load(context);

    expect(entries.has('commented')).toBe(true);
    expect(logs).toContainEqual({
      level: 'warn',
      message: expect.stringMatching(
        /^test\/fixtures\/frontmatter-comment\/commented\.gram:1:1 warning ASTRO_GRAM_FRONTMATTER_IGNORED/,
      ),
    });
  });

  it('fails on warnings when failOnWarning is set, like `gram check --strict`', async () => {
    const { context, entries } = createContext(repoRoot);

    const loading = gramLoader({ base: './test/fixtures/frontmatter-comment', failOnWarning: true }).load(context);

    await expect(loading).rejects.toThrow(
      /test\/fixtures\/frontmatter-comment\/commented\.gram:1:1 error ASTRO_GRAM_FRONTMATTER_IGNORED/,
    );
    expect(entries.size).toBe(0);
  });

  it('uses the `slug` frontmatter key as the entry id, like Astro’s glob loader', async () => {
    const { context, entries } = createContext(repoRoot);

    await gramLoader({ base: './test/fixtures/slug' }).load(context);

    expect([...entries.keys()].sort()).toEqual(['brioche', 'mon-pain']);
    expect(entries.get('mon-pain')?.filePath).toBe('test/fixtures/slug/pain.gram');
  });

  it('keeps entries stored under a slug on the next load', async () => {
    const { context, entries, writes } = createContext(repoRoot);
    const loader = gramLoader({ base: './test/fixtures/slug' });

    await loader.load(context);
    await loader.load(context);

    expect(entries.has('mon-pain')).toBe(true);
    expect(writes()).toBe(2);
  });

  it('fails when two recipes resolve to the same id, naming both files', async () => {
    const { context, entries } = createContext(repoRoot);

    const loading = gramLoader({ base: './test/fixtures/duplicate-id' }).load(context);

    await expect(loading).rejects.toThrow(
      /test\/fixtures\/duplicate-id\/complet\.gram error ASTRO_GRAM_DUPLICATE_ID: .*"pain".*test\/fixtures\/duplicate-id\/blanc\.gram/,
    );
    expect(entries.get('pain')?.filePath).toBe('test/fixtures/duplicate-id/blanc.gram');
  });

  it('resolves `@use` aliases declared in `.gram/config.yaml` of the base directory', async () => {
    const { context, entries } = createContext(repoRoot);

    await gramLoader({ base: './test/fixtures/aliases' }).load(context);

    expect([...entries.keys()]).toEqual(['tarte']);
    expect(entries.get('tarte')?.data.sections.map((s) => s.title)).toContain('Pâte brisée');
  });

  it('fails on an invalid `.gram/config.yaml`', async () => {
    const { context } = createContext(repoRoot);

    const loading = gramLoader({ base: './test/fixtures/invalid-config' }).load(context);

    await expect(loading).rejects.toThrow(
      /test\/fixtures\/invalid-config\/\.gram\/config\.yaml error ASTRO_GRAM_CONFIG_INVALID/,
    );
  });

  it('fails on a `language` that is not a BCP 47 tag, at the line of the key', async () => {
    const { context, entries } = createContext(repoRoot);

    const loading = gramLoader({ base: './test/fixtures/invalid-language' }).load(context);

    await expect(loading).rejects.toBeInstanceOf(GramLoadError);
    await expect(loading).rejects.toMatchObject({
      diagnostics: [{ code: 'ASTRO_GRAM_INVALID_LANGUAGE', file: 'tarte.gram', line: 3, column: 1 }],
    });
    await expect(loading).rejects.toThrow(
      /test\/fixtures\/invalid-language\/tarte\.gram:3:1 error ASTRO_GRAM_INVALID_LANGUAGE: .*"fr_FR".*BCP 47.*`fr-FR`/,
    );
    await expect(loading).rejects.not.toThrow(repoRoot);
    expect(entries.size).toBe(0);
  });

  it('fails once on a `locale` option that is not a BCP 47 tag', async () => {
    const { context } = createContext(exampleRoot);

    const loading = gramLoader({ base: './src/content/recipes', locale: 'fr_FR' }).load(context);

    // One recipe falls back to the locale, three declare their own `language`: one diagnostic, about the option.
    await expect(loading).rejects.toMatchObject({
      diagnostics: [{ code: 'ASTRO_GRAM_INVALID_LANGUAGE', message: expect.stringMatching(/`locale` option "fr_FR"/) }],
    });
  });

  it('accepts BCP 47 tags with a region, as `language` and as `locale`', async () => {
    const root = await mkdtemp(join(tmpdir(), 'astro-gram-lang-'));
    try {
      await cp(recipesDir, join(root, 'recipes'), { recursive: true });
      const source = await readFile(join(recipesDir, 'crepes.gram'), 'utf-8');
      await writeFile(join(root, 'recipes/crepes.gram'), source.replace(/^language: fr$/m, 'language: fr-FR'));
      const { context, entries } = createContext(root);

      await gramLoader({ base: './recipes', locale: 'fr-FR' }).load(context);

      expect(entries.get('crepes')?.rendered?.html).toContain('Temps total');
      expect(entries.get('salade-minute')?.data.astroGram).toMatchObject({ lang: 'fr-FR' });
      expect(entries.get('salade-minute')?.rendered?.html).toContain('Temps total');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('accepts a custom glob pattern', async () => {
    const { context, entries } = createContext(exampleRoot);

    await gramLoader({ base: './src/content/recipes', pattern: '_preparations/*.gram' }).load(context);

    expect([...entries.keys()].sort()).toEqual(['_preparations/brownie', '_preparations/cookie']);
  });
});

class FakeWatcher extends EventEmitter {
  readonly watched: string[] = [];
  add(path: string): this {
    this.watched.push(path);
    return this;
  }
}

describe('gramLoader in dev', () => {
  let root: string;
  let recipes: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'astro-gram-dev-'));
    recipes = join(root, 'recipes');
    await cp(recipesDir, recipes, { recursive: true });
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  async function startDev(options: Omit<GramLoaderOptions, 'base'> = {}) {
    const watcher = new FakeWatcher();
    const fake = createContext(root);
    (fake.context as { watcher?: unknown }).watcher = watcher;
    await gramLoader({ base: './recipes', ...options }).load(fake.context);
    let reloads = 0;
    /** Emits a watcher event and resolves once the loader has processed it. */
    const emit = async (event: 'add' | 'change' | 'unlink', file: string) => {
      reloads += 1;
      const expected = reloads;
      watcher.emit(event, join(recipes, file));
      await vi.waitFor(() => {
        expect(fake.logs.filter((l) => / after a change to /.test(l.message))).toHaveLength(expected);
      });
    };
    return { ...fake, watcher, emit, compiles: () => fake.digestInputs.length };
  }

  it('does not fail on an invalid recipe at startup and loads the others', async () => {
    await cp(join(fixturesDir, 'invalid/broken.gram'), join(recipes, 'broken.gram'));

    const { entries, logs, watcher } = await startDev();

    expect([...entries.keys()].sort()).toEqual(['brookie', 'crepes', 'quiche-petits-pois', 'salade-minute']);
    expect(logs).toContainEqual({
      level: 'error',
      message: expect.stringMatching(/^recipes\/broken\.gram:6:19 error MODULE_PARSE_ERROR/),
    });
    expect(watcher.watched).toEqual([recipes]);
  });

  it('recompiles only the recipes that depend on a changed partial', async () => {
    const { compiles, emit, entries } = await startDev();
    const before = compiles();
    const brookie = entries.get('brookie');

    await appendFile(join(recipes, '_preparations/cookie.gram'), '\n');
    await emit('change', '_preparations/cookie.gram');

    expect(compiles() - before).toBe(1);
    expect(entries.get('brookie')?.digest).not.toBe(brookie?.digest);
  });

  it('recompiles only a changed recipe', async () => {
    const { compiles, emit } = await startDev();
    const before = compiles();

    await appendFile(join(recipes, 'crepes.gram'), '\n');
    await emit('change', 'crepes.gram');

    expect(compiles() - before).toBe(1);
  });

  it('compiles only an added recipe', async () => {
    const { compiles, emit, entries } = await startDev();
    const before = compiles();

    await cp(join(recipes, 'crepes.gram'), join(recipes, 'galette.gram'));
    await emit('add', 'galette.gram');

    expect(compiles() - before).toBe(1);
    expect(entries.get('galette')?.filePath).toBe('recipes/galette.gram');
  });

  it('deletes the entry of an unlinked recipe without recompiling the others', async () => {
    const { compiles, emit, entries } = await startDev();
    const before = compiles();

    await rm(join(recipes, 'crepes.gram'));
    await emit('unlink', 'crepes.gram');

    expect(entries.has('crepes')).toBe(false);
    expect(entries.size).toBe(3);
    expect(compiles() - before).toBe(0);
  });

  it('reports the dependents of an unlinked partial without failing, and recompiles them once it is back', async () => {
    const { compiles, emit, entries, logs } = await startDev();
    const partial = join(recipes, '_preparations/cookie.gram');
    const source = await readFile(partial, 'utf-8');
    const before = compiles();

    await rm(partial);
    await emit('unlink', '_preparations/cookie.gram');

    expect(logs).toContainEqual({ level: 'error', message: expect.stringMatching(/^recipes\/brookie\.gram.* error /) });
    expect(compiles() - before).toBe(0);
    // Like Astro's glob loader, a failed reload keeps the last valid version.
    expect(entries.has('brookie')).toBe(true);

    await writeFile(partial, source);
    await emit('add', '_preparations/cookie.gram');

    expect(compiles() - before).toBe(1);
  });

  it('keeps the last valid version of a recipe that becomes invalid, and logs the error', async () => {
    const { emit, entries, logs } = await startDev();
    const crepes = entries.get('crepes');

    await cp(join(fixturesDir, 'invalid/broken.gram'), join(recipes, 'crepes.gram'));
    await emit('change', 'crepes.gram');

    expect(logs).toContainEqual({
      level: 'error',
      message: expect.stringMatching(/^recipes\/crepes\.gram:6:19 error MODULE_PARSE_ERROR/),
    });
    expect(entries.get('crepes')).toBe(crepes);
  });

  it('handles a rename as an unlink followed by an add', async () => {
    const { emit, entries } = await startDev();

    await rename(join(recipes, 'crepes.gram'), join(recipes, 'crepes-sucrees.gram'));
    await emit('unlink', 'crepes.gram');
    await emit('add', 'crepes-sucrees.gram');

    expect(entries.has('crepes')).toBe(false);
    expect(entries.get('crepes-sucrees')?.filePath).toBe('recipes/crepes-sucrees.gram');
  });

  it('logs warnings as errors with failOnWarning, without failing, and skips the recipe', async () => {
    await cp(join(fixturesDir, 'frontmatter-comment/commented.gram'), join(recipes, 'commented.gram'));

    const { entries, logs } = await startDev({ failOnWarning: true });

    expect(entries.has('commented')).toBe(false);
    expect(entries.has('crepes')).toBe(true);
    expect(logs).toContainEqual({
      level: 'error',
      message: expect.stringMatching(/^recipes\/commented\.gram:1:1 error ASTRO_GRAM_FRONTMATTER_IGNORED/),
    });
  });

  it('logs a `language` that is not a BCP 47 tag and loads the recipes compiled after it', async () => {
    // Sorted first: the recipes compiled after it must still load.
    await cp(join(fixturesDir, 'invalid-language/tarte.gram'), join(recipes, 'aaa.gram'));

    const { entries, logs } = await startDev();

    expect([...entries.keys()].sort()).toEqual(['brookie', 'crepes', 'quiche-petits-pois', 'salade-minute']);
    expect(logs).toContainEqual({
      level: 'error',
      message: expect.stringMatching(/^recipes\/aaa\.gram:3:1 error ASTRO_GRAM_INVALID_LANGUAGE/),
    });
  });

  it('keeps the last valid version of a recipe whose `language` becomes invalid, and reloads the others', async () => {
    // Both recipes use the cookie partial, so a change to it recompiles both, `aaa` first.
    const brookieSource = await readFile(join(recipes, 'brookie.gram'), 'utf-8');
    await writeFile(join(recipes, 'aaa.gram'), brookieSource);
    const { emit, entries, logs } = await startDev();
    const aaa = entries.get('aaa');
    expect(aaa).toBeDefined();

    // A new slug too: the refused recipe must not leave its stored id either.
    await writeFile(
      join(recipes, 'aaa.gram'),
      brookieSource.replace(/^language: fr$/m, 'language: fr_FR\nslug: aaa-bis'),
    );
    await writeFile(
      join(recipes, 'brookie.gram'),
      brookieSource.replace("title: 'Brookie'", "title: 'Brookie maison'"),
    );
    await emit('change', '_preparations/cookie.gram');

    expect(logs).toContainEqual({
      level: 'error',
      message: expect.stringMatching(/^recipes\/aaa\.gram:9:1 error ASTRO_GRAM_INVALID_LANGUAGE/),
    });
    expect(entries.get('aaa')).toBe(aaa);
    expect(entries.has('aaa-bis')).toBe(false);
    expect(entries.get('brookie')?.data.title).toBe('Brookie maison');
  });

  it('logs a `locale` option that is not a BCP 47 tag once, and loads the recipes with their own language', async () => {
    const { entries, logs } = await startDev({ locale: 'fr_FR' });

    const errors = logs.filter((l) => l.level === 'error');
    expect(errors).toHaveLength(1);
    expect(errors[0]?.message).toMatch(/ error ASTRO_GRAM_INVALID_LANGUAGE: The `locale` option "fr_FR"/);
    // `salade-minute` declares no language: it would render in the invalid locale.
    expect([...entries.keys()].sort()).toEqual(['brookie', 'crepes', 'quiche-petits-pois']);
  });

  it('does not report a duplicate id for a recipe skipped for an invalid `locale` option', async () => {
    // Sorted after `crepes.gram`, which declares its own language and keeps the id.
    await setSlug('salade-minute.gram', 'crepes', 'zzz.gram');

    const { entries, logs } = await startDev({ locale: 'fr_FR' });

    const errors = logs.filter((l) => l.level === 'error');
    expect(errors).toHaveLength(1);
    expect(errors[0]?.message).toMatch(/ error ASTRO_GRAM_INVALID_LANGUAGE: The `locale` option "fr_FR"/);
    expect(entries.get('crepes')?.filePath).toMatch(/crepes\.gram$/);
  });

  /** Rewrites a recipe of the temporary base directory with a `slug` frontmatter key. */
  async function setSlug(file: string, slug: string, target = file) {
    const source = await readFile(join(recipes, file), 'utf-8');
    await writeFile(join(recipes, target), source.replace(/^---\n/, `---\nslug: ${slug}\n`));
  }

  it('moves an entry to its new id when its slug changes', async () => {
    const { emit, entries } = await startDev();

    await setSlug('crepes.gram', 'crepes-sucrees');
    await emit('change', 'crepes.gram');

    expect(entries.has('crepes')).toBe(false);
    expect(entries.get('crepes-sucrees')?.filePath).toBe('recipes/crepes.gram');
  });

  it('deletes the entry of an unlinked recipe that has a slug', async () => {
    await setSlug('crepes.gram', 'crepes-sucrees');
    const { emit, entries } = await startDev();
    expect(entries.has('crepes-sucrees')).toBe(true);

    await rm(join(recipes, 'crepes.gram'));
    await emit('unlink', 'crepes.gram');

    expect(entries.has('crepes-sucrees')).toBe(false);
    expect(entries.size).toBe(3);
  });

  it('keeps the slug id of a renamed recipe', async () => {
    await setSlug('crepes.gram', 'crepes-sucrees');
    const { emit, entries } = await startDev();

    await rename(join(recipes, 'crepes.gram'), join(recipes, 'crepes-du-dimanche.gram'));
    await emit('unlink', 'crepes.gram');
    await emit('add', 'crepes-du-dimanche.gram');

    expect(entries.get('crepes-sucrees')?.filePath).toBe('recipes/crepes-du-dimanche.gram');
    expect(entries.has('crepes-du-dimanche')).toBe(false);
  });

  it('logs a duplicate id without failing, and loads the recipe once the other one is gone', async () => {
    const { emit, entries, logs } = await startDev();

    await setSlug('salade-minute.gram', 'crepes', 'galette.gram');
    await emit('add', 'galette.gram');

    expect(logs).toContainEqual({
      level: 'error',
      message: expect.stringMatching(
        /^recipes\/galette\.gram error ASTRO_GRAM_DUPLICATE_ID: .*"crepes".*recipes\/crepes\.gram/,
      ),
    });
    expect(entries.get('crepes')?.filePath).toBe('recipes/crepes.gram');

    await rm(join(recipes, 'crepes.gram'));
    await emit('unlink', 'crepes.gram');

    expect(entries.get('crepes')?.filePath).toBe('recipes/galette.gram');
  });

  it('recompiles every recipe after a change to `.gram/config.yaml`', async () => {
    const source = await readFile(join(recipes, 'brookie.gram'), 'utf-8');
    await writeFile(join(recipes, 'brookie.gram'), source.replaceAll('"./_preparations/', '"@prep/'));
    const { compiles, emit, entries, logs } = await startDev();
    expect(entries.has('brookie')).toBe(false);
    expect(logs).toContainEqual({ level: 'error', message: expect.stringMatching(/^recipes\/brookie\.gram.* error /) });
    const before = compiles();

    await mkdir(join(recipes, '.gram'));
    await writeFile(join(recipes, '.gram/config.yaml'), 'paths:\n  prep: ./_preparations\n');
    await emit('add', '.gram/config.yaml');

    expect(compiles() - before).toBe(4);
    expect(entries.get('brookie')?.filePath).toBe('recipes/brookie.gram');
  });

  it('reads a `.gram/config.yaml` added before any recipe, for the recipes added after it', async () => {
    await rm(recipes, { recursive: true });
    await mkdir(recipes);
    await cp(join(recipesDir, '_preparations'), join(recipes, '_preparations'), { recursive: true });
    const { emit, entries } = await startDev();
    expect(entries.size).toBe(0);

    await mkdir(join(recipes, '.gram'));
    await writeFile(join(recipes, '.gram/config.yaml'), 'paths:\n  prep: ./_preparations\n');
    await emit('add', '.gram/config.yaml');
    const source = await readFile(join(recipesDir, 'brookie.gram'), 'utf-8');
    await writeFile(join(recipes, 'brookie.gram'), source.replaceAll('"./_preparations/', '"@prep/'));
    await emit('add', 'brookie.gram');

    expect(entries.get('brookie')?.filePath).toBe('recipes/brookie.gram');
  });

  it('logs an invalid `.gram/config.yaml` at startup without failing', async () => {
    await mkdir(join(recipes, '.gram'));
    await writeFile(join(recipes, '.gram/config.yaml'), 'paths: [unclosed\n');

    const { entries, logs } = await startDev();

    expect(entries.size).toBe(4);
    expect(logs).toContainEqual({
      level: 'error',
      message: expect.stringMatching(/^recipes\/\.gram\/config\.yaml:\d+:\d+ error ASTRO_GRAM_CONFIG_INVALID/),
    });
  });

  it('recompiles only the recipes whose image changed', async () => {
    const { compiles, emit, logs } = await startDev();
    const before = compiles();

    await emit('change', 'crepes.jpg');

    expect(compiles() - before).toBe(1);
    expect(logs).toContainEqual({
      level: 'info',
      message: 'Reloaded Gram recipes after a change to recipes/crepes.jpg',
    });
  });

  it('logs a missing image without failing, and loads the recipe once the image is added', async () => {
    await writeFile(
      join(recipes, 'galette.gram'),
      "---\ntitle: 'Galette'\nimage: ./photos/galette.jpg\n---\n[Mélanger] @farine{250g}.\n",
    );

    const { entries, emit, logs } = await startDev();

    expect(entries.has('galette')).toBe(false);
    expect(logs).toContainEqual({
      level: 'error',
      message: expect.stringMatching(/^recipes\/galette\.gram:3:1 error ASTRO_GRAM_IMAGE_NOT_FOUND/),
    });

    await mkdir(join(recipes, 'photos'));
    await cp(join(fixturesDir, 'images/photo.jpg'), join(recipes, 'photos/galette.jpg'));
    await emit('add', 'photos/galette.jpg');

    expect((entries.get('galette')?.data as { image?: unknown }).image).toBe('./photos/galette.jpg');
  });

  it('logs an image climbing with `..` without failing, and does not watch it', async () => {
    await writeFile(
      join(recipes, 'galette.gram'),
      "---\ntitle: 'Galette'\nimage: ../photos/galette.jpg\n---\n[Mélanger] @farine{250g}.\n",
    );

    const { entries, compiles, watcher, logs } = await startDev();
    const before = compiles();

    expect(entries.has('galette')).toBe(false);
    expect(logs).toContainEqual({
      level: 'error',
      message: expect.stringMatching(/^recipes\/galette\.gram:3:1 error ASTRO_GRAM_IMAGE_UNSUPPORTED_URL/),
    });

    watcher.emit('add', join(root, 'photos/galette.jpg'));
    await new Promise((resolve) => setImmediate(resolve));

    expect(compiles() - before).toBe(0);
  });

  /** Replaces the accepted `crepes.jpg` by a symbolic link to a copy outside the base. */
  async function linkCrepesImageOutside(): Promise<void> {
    await mkdir(join(root, 'outside'));
    await cp(join(fixturesDir, 'images/photo.jpg'), join(root, 'outside/crepes.jpg'));
    await rm(join(recipes, 'crepes.jpg'));
    await symlink(join(root, 'outside/crepes.jpg'), join(recipes, 'crepes.jpg'));
  }

  it('removes the entry of a recipe whose image becomes a link leading outside the base', async () => {
    const { emit, entries, logs } = await startDev();
    expect(entries.has('crepes')).toBe(true);

    await linkCrepesImageOutside();
    await emit('change', 'crepes.jpg');

    expect(logs).toContainEqual({
      level: 'error',
      message: expect.stringMatching(/^recipes\/crepes\.gram:\d+:1 error ASTRO_GRAM_IMAGE_OUTSIDE_BASE/),
    });
    // The kept entry would make Vite import `./crepes.jpg`, following the link.
    expect(entries.has('crepes')).toBe(false);
    expect(entries.has('brookie')).toBe(true);
  });

  it('removes the entry of a recipe whose image folder becomes a link leading outside the base', async () => {
    await writeFile(
      join(recipes, 'galette.gram'),
      "---\ntitle: 'Galette'\nimage: ./photos/galette.jpg\n---\n[Mélanger] @farine{250g}.\n",
    );
    await mkdir(join(recipes, 'photos'));
    await cp(join(fixturesDir, 'images/photo.jpg'), join(recipes, 'photos/galette.jpg'));
    const { emit, entries, logs } = await startDev();
    expect(entries.has('galette')).toBe(true);

    await mkdir(join(root, 'outside/photos'), { recursive: true });
    await cp(join(fixturesDir, 'images/photo.jpg'), join(root, 'outside/photos/galette.jpg'));
    await rm(join(recipes, 'photos'), { recursive: true });
    await symlink(join(root, 'outside/photos'), join(recipes, 'photos'));
    // A watcher that follows links reports the file under the old folder as unlinked, then the one
    // under the link as added. Only the unlink reaches the loader: the refused image is no longer
    // watched, so the add is ignored.
    await emit('unlink', 'photos/galette.jpg');

    expect(logs).toContainEqual({
      level: 'error',
      message: expect.stringMatching(/^recipes\/galette\.gram:3:1 error ASTRO_GRAM_IMAGE_OUTSIDE_BASE/),
    });
    expect(entries.has('galette')).toBe(false);
  });

  it.each([
    ['a Gram parse error', async (source: string) => `${source}\n[Mélanger] @farine{200g et @eau{.\n`],
    // The recipe no longer names the image, so its reload reports nothing about it.
    [
      'a recipe replaced by one with a parse error and no image',
      async () => readFile(join(fixturesDir, 'invalid/broken.gram'), 'utf-8'),
    ],
    ['a duplicate id', async (source: string) => source.replace('---\n', '---\nslug: brookie\n')],
  ])(
    'removes the entry of a recipe whose image leads outside the base, even when its reload also fails on %s',
    async (_, breakRecipe) => {
      const { emit, entries } = await startDev();
      const recipe = join(recipes, 'crepes.gram');

      await linkCrepesImageOutside();
      await writeFile(recipe, await breakRecipe(await readFile(recipe, 'utf-8')));
      await emit('change', 'crepes.gram');

      expect(entries.has('crepes')).toBe(false);
      expect(entries.has('brookie')).toBe(true);
    },
  );

  it('removes the entry of a recipe whose removed image comes back as a link leading outside the base', async () => {
    const { emit, entries } = await startDev();

    // A swap seen as two reloads: the first fails on a missing image and keeps the entry…
    await rm(join(recipes, 'crepes.jpg'));
    await emit('unlink', 'crepes.jpg');
    expect(entries.has('crepes')).toBe(true);
    // …so the second must still know which image that kept entry names.
    await mkdir(join(root, 'outside'));
    await cp(join(fixturesDir, 'images/photo.jpg'), join(root, 'outside/crepes.jpg'));
    await symlink(join(root, 'outside/crepes.jpg'), join(recipes, 'crepes.jpg'));
    await emit('add', 'crepes.jpg');

    expect(entries.has('crepes')).toBe(false);
  });

  describe('with a base directory that is unavailable', () => {
    it('logs it, compiles nothing, and loads every recipe once the directory is created', async () => {
      await rm(recipes, { recursive: true });
      const { entries, logs, compiles, watcher } = await startDev();
      expect(logs).toContainEqual({
        level: 'error',
        message: 'recipes/. error ASTRO_GRAM_BASE_UNAVAILABLE: The base directory does not exist.',
      });
      expect(compiles()).toBe(0);
      expect(entries.size).toBe(0);

      // Restored as a checkout would: the directory, then its files, each reported as added.
      await cp(recipesDir, recipes, { recursive: true });
      watcher.emit('add', join(recipes, 'crepes.jpg'));

      await vi.waitFor(() => expect(entries.has('crepes')).toBe(true));
      expect(entries.has('brookie')).toBe(true);
    });

    it('drops every entry when the directory disappears, and reloads them when it comes back', async () => {
      const { entries, emit } = await startDev();
      expect(entries.has('crepes')).toBe(true);

      await rm(recipes, { recursive: true });
      await emit('unlink', 'crepes.gram');
      expect(entries.size).toBe(0);

      await cp(recipesDir, recipes, { recursive: true });
      await emit('add', 'crepes.gram');
      expect(entries.has('crepes')).toBe(true);
      expect(entries.has('brookie')).toBe(true);
    });

    // Root ignores permissions: only an unprivileged run (CI's) can make a directory unlistable;
    // loader-base-unreadable.test.ts covers the same path with a mocked `opendir` everywhere.
    it.skipIf(process.getuid?.() === 0)('treats a directory it may not list (mode 0111) as unavailable', async () => {
      await chmod(recipes, 0o111);
      try {
        const { entries, logs, compiles } = await startDev();

        expect(logs).toContainEqual({
          level: 'error',
          message: 'recipes/. error ASTRO_GRAM_BASE_UNAVAILABLE: The base directory cannot be listed (EACCES).',
        });
        expect(compiles()).toBe(0);
        expect(entries.size).toBe(0);
      } finally {
        await chmod(recipes, 0o755);
      }
    });

    it('treats a file in place of the directory as unavailable', async () => {
      await rm(recipes, { recursive: true });
      await writeFile(recipes, 'not a directory');

      const { entries, logs } = await startDev();

      expect(logs).toContainEqual({
        level: 'error',
        message: 'recipes/. error ASTRO_GRAM_BASE_UNAVAILABLE: The base directory is not a directory.',
      });
      expect(entries.size).toBe(0);
    });
  });

  it.each([
    ['a FIFO', 'ASTRO_GRAM_IMAGE_NOT_FILE', (path: string) => execFileSync('mkfifo', [path])],
    [
      'a link loop',
      'ASTRO_GRAM_IMAGE_UNREADABLE',
      async (path: string) => {
        await symlink('crepes-loop.jpg', path);
        await symlink('crepes.jpg', join(dirname(path), 'crepes-loop.jpg'));
      },
    ],
  ])(
    'removes the entry of a broken recipe whose image becomes %s (%s), unlike a missing one',
    async (_, _code, make) => {
      const { emit, entries } = await startDev();

      await cp(join(fixturesDir, 'invalid/broken.gram'), join(recipes, 'crepes.gram'));
      await emit('change', 'crepes.gram');
      expect(entries.has('crepes')).toBe(true);

      await rm(join(recipes, 'crepes.jpg'));
      await make(join(recipes, 'crepes.jpg'));
      await emit('change', 'crepes.jpg');

      expect(entries.has('crepes')).toBe(false);
    },
  );

  /** Runs a second loader, as `astro dev` restarts, over the entries the first one stored. */
  async function restartDev(fake: ReturnType<typeof createContext>) {
    const watcher = new FakeWatcher();
    (fake.context as { watcher?: unknown }).watcher = watcher;
    await gramLoader({ base: './recipes' }).load(fake.context);
    return watcher;
  }

  it('removes a persisted entry whose image led outside the base while dev was stopped', async () => {
    const first = await startDev();
    expect(first.entries.has('crepes')).toBe(true);

    await linkCrepesImageOutside();
    await restartDev(first);

    expect(first.logs).toContainEqual({
      level: 'error',
      message: expect.stringMatching(/^recipes\/crepes\.gram:\d+:1 error ASTRO_GRAM_IMAGE_OUTSIDE_BASE/),
    });
    expect(first.entries.has('crepes')).toBe(false);
    expect(first.entries.has('brookie')).toBe(true);
  });

  it('removes a persisted entry whose image led outside the base, even when the recipe no longer names it', async () => {
    const first = await startDev();

    await linkCrepesImageOutside();
    await cp(join(fixturesDir, 'invalid/broken.gram'), join(recipes, 'crepes.gram'));
    await restartDev(first);

    expect(first.entries.has('crepes')).toBe(false);
  });

  it('keeps a persisted entry whose recipe broke while dev was stopped, and removes it once its image leads outside', async () => {
    const first = await startDev();
    const crepes = first.entries.get('crepes');

    await cp(join(fixturesDir, 'invalid/broken.gram'), join(recipes, 'crepes.gram'));
    const watcher = await restartDev(first);
    expect(first.entries.get('crepes')).toBe(crepes);

    // The broken recipe no longer names its image, which stays watched for the kept entry.
    await linkCrepesImageOutside();
    watcher.emit('change', join(recipes, 'crepes.jpg'));

    await vi.waitFor(() => expect(first.entries.has('crepes')).toBe(false));
  });

  it('keeps watching the image of a kept entry whose broken recipe no longer names it', async () => {
    const { emit, entries } = await startDev();

    await cp(join(fixturesDir, 'invalid/broken.gram'), join(recipes, 'crepes.gram'));
    await emit('change', 'crepes.gram');
    expect(entries.has('crepes')).toBe(true);

    await linkCrepesImageOutside();
    await emit('change', 'crepes.jpg');

    expect(entries.has('crepes')).toBe(false);
  });

  it('does not watch a kept entry’s `/…` image outside the base', async () => {
    await mkdir(join(root, 'public'));
    await cp(join(fixturesDir, 'images/photo.jpg'), join(root, 'public/galette.jpg'));
    await writeFile(
      join(recipes, 'galette.gram'),
      "---\ntitle: 'Galette'\nimage: /galette.jpg\n---\n[Mélanger] @farine{250g}.\n",
    );
    const { compiles, emit, logs, watcher } = await startDev();
    await cp(join(fixturesDir, 'invalid/broken.gram'), join(recipes, 'galette.gram'));
    await emit('change', 'galette.gram');
    const before = compiles();

    watcher.emit('change', join(root, 'public/galette.jpg'));
    // Reloads are queued: once this one is done, one for the public file would be too.
    await emit('change', 'crepes.gram');

    expect(compiles() - before).toBe(1);
    expect(logs.filter((l) => / after a change to /.test(l.message))).toHaveLength(2);
  });

  it('keeps a persisted entry whose image went missing while dev was stopped', async () => {
    const first = await startDev();
    const crepes = first.entries.get('crepes');

    await rm(join(recipes, 'crepes.jpg'));
    await restartDev(first);

    expect(first.entries.get('crepes')).toBe(crepes);
  });

  it('keeps the last valid version of a recipe whose image is removed, and logs the error', async () => {
    const { emit, entries, logs } = await startDev();
    const crepes = entries.get('crepes');

    await rm(join(recipes, 'crepes.jpg'));
    await emit('unlink', 'crepes.jpg');

    expect(logs).toContainEqual({
      level: 'error',
      message: expect.stringMatching(/^recipes\/crepes\.gram:\d+:1 error ASTRO_GRAM_IMAGE_NOT_FOUND/),
    });
    // A missing image leads nowhere: there is nothing for Vite to serve.
    expect(entries.get('crepes')).toBe(crepes);
  });

  describe('with a `/…` image', () => {
    /** A folder outside the Astro project, where the swapped-in links lead. */
    let elsewhere: string;
    const photo = join(fixturesDir, 'images/photo.jpg');

    async function writeGalette(image: string): Promise<void> {
      await writeFile(
        join(recipes, 'galette.gram'),
        `---\ntitle: 'Galette'\nimage: ${image}\n---\n[Mélanger] @farine{250g}.\n`,
      );
    }

    beforeEach(async () => {
      elsewhere = await mkdtemp(join(tmpdir(), 'astro-gram-elsewhere-'));
      await mkdir(join(elsewhere, 'photos'));
      await cp(photo, join(elsewhere, 'photos/galette.jpg'));
      await mkdir(join(recipes, 'photos'));
      await cp(photo, join(recipes, 'photos/galette.jpg'));
      await writeGalette('/recipes/photos/galette.jpg');
    });

    afterEach(async () => {
      await rm(elsewhere, { recursive: true, force: true });
    });

    async function linkGaletteImageOutside(): Promise<void> {
      await rm(join(recipes, 'photos/galette.jpg'));
      await symlink(join(elsewhere, 'photos/galette.jpg'), join(recipes, 'photos/galette.jpg'));
    }

    it('removes the entry when its file inside the base becomes a link leading outside the project', async () => {
      const { entries, logs, watcher } = await startDev();
      expect((entries.get('galette')?.data as { image?: unknown }).image).toBe('/recipes/photos/galette.jpg');

      await linkGaletteImageOutside();
      watcher.emit('change', join(recipes, 'photos/galette.jpg'));

      await vi.waitFor(() => expect(entries.has('galette')).toBe(false));
      expect(logs).toContainEqual({
        level: 'error',
        message: expect.stringMatching(/^recipes\/galette\.gram:3:1 error ASTRO_GRAM_IMAGE_OUTSIDE_PROJECT/),
      });
    });

    it('removes the entry when its folder inside the base becomes a link leading outside the project', async () => {
      const { entries, watcher } = await startDev();
      expect(entries.has('galette')).toBe(true);

      await rm(join(recipes, 'photos'), { recursive: true });
      await symlink(join(elsewhere, 'photos'), join(recipes, 'photos'));
      // Only the unlink reaches the loader; the add that follows is ignored once the image is refused.
      watcher.emit('unlink', join(recipes, 'photos/galette.jpg'));

      await vi.waitFor(() => expect(entries.has('galette')).toBe(false));
    });

    it('removes the entry when its file becomes a link leading outside the project and the recipe breaks', async () => {
      const { emit, entries } = await startDev();

      await linkGaletteImageOutside();
      await cp(join(fixturesDir, 'invalid/broken.gram'), join(recipes, 'galette.gram'));
      await emit('change', 'galette.gram');

      expect(entries.has('galette')).toBe(false);
    });

    it('removes the entry when its public file becomes a link leading outside the project and the recipe breaks', async () => {
      await mkdir(join(root, 'public'));
      await cp(photo, join(root, 'public/galette.jpg'));
      await writeGalette('/galette.jpg');
      const { emit, entries } = await startDev();
      expect((entries.get('galette')?.data as { image?: unknown }).image).toBe('/galette.jpg');

      await rm(join(root, 'public/galette.jpg'));
      await symlink(join(elsewhere, 'photos/galette.jpg'), join(root, 'public/galette.jpg'));
      await cp(join(fixturesDir, 'invalid/broken.gram'), join(recipes, 'galette.gram'));
      await emit('change', 'galette.gram');

      expect(entries.has('galette')).toBe(false);
    });

    it('removes the entry when a public file leading outside the project now shadows its project file and the recipe breaks', async () => {
      // Vite serves a public file first (image.ts, `projectImage`): the file accepted last time
      // is no longer the one it would import.
      const { emit, entries } = await startDev();
      expect(entries.has('galette')).toBe(true);

      await mkdir(join(root, 'public/recipes/photos'), { recursive: true });
      await symlink(join(elsewhere, 'photos/galette.jpg'), join(root, 'public/recipes/photos/galette.jpg'));
      await cp(join(fixturesDir, 'invalid/broken.gram'), join(recipes, 'galette.gram'));
      await emit('change', 'galette.gram');

      expect(entries.has('galette')).toBe(false);
    });

    it('removes the entry when its image is removed, like a persisted one at startup', async () => {
      // A missing `/…` value names no file whose later swap the loader could check (#138, R1).
      const { emit, entries } = await startDev();
      expect(entries.has('galette')).toBe(true);

      await rm(join(recipes, 'photos/galette.jpg'));
      await emit('unlink', 'photos/galette.jpg');

      expect(entries.has('galette')).toBe(false);
    });

    it('does not watch a public file, which lies outside the base', async () => {
      await mkdir(join(root, 'public'));
      await cp(photo, join(root, 'public/galette.jpg'));
      await writeGalette('/galette.jpg');
      const { compiles, emit, entries, logs, watcher } = await startDev();
      expect(entries.has('galette')).toBe(true);
      const before = compiles();

      watcher.emit('change', join(root, 'public/galette.jpg'));
      // Reloads are queued: once this one is done, one for the public file would be too.
      await emit('change', 'crepes.gram');

      expect(compiles() - before).toBe(1);
      expect(logs.filter((l) => / after a change to /.test(l.message))).toHaveLength(1);
    });

    it('removes a persisted entry whose image went missing while dev was stopped', async () => {
      // Unlike a missing relative image, a missing `/…` value names no file whose later swap the
      // loader could check: the entry is not kept.
      const first = await startDev();
      expect(first.entries.has('galette')).toBe(true);

      await rm(join(recipes, 'photos/galette.jpg'));
      await restartDev(first);

      expect(first.logs).toContainEqual({
        level: 'error',
        message: expect.stringMatching(/^recipes\/galette\.gram:3:1 error ASTRO_GRAM_IMAGE_NOT_FOUND/),
      });
      expect(first.entries.has('galette')).toBe(false);
    });

    it('keeps the last valid version when the recipe breaks and its image stays in the project', async () => {
      const { emit, entries } = await startDev();
      const galette = entries.get('galette');

      await cp(join(fixturesDir, 'invalid/broken.gram'), join(recipes, 'galette.gram'));
      await emit('change', 'galette.gram');

      expect(entries.get('galette')).toBe(galette);
    });
  });

  it('neither publishes nor checks the `image` of an imported module', async () => {
    const module = join(recipes, '_preparations/cookie.gram');
    await writeFile(module, (await readFile(module, 'utf-8')).replace('---\n', '---\nimage: ../../../outside.png\n'));

    const { entries, logs } = await startDev();

    const brookie = entries.get('brookie')?.data as GramRecipeData & { image?: unknown };
    expect(brookie.image).toBeUndefined();
    expect(brookie.meta?.image).toBeUndefined();
    // The value reaches the model unvalidated, which is why it must never be passed to `<Image>`.
    expect(brookie.modules?.map((m) => m.meta?.image)).toContain('../../../outside.png');
    expect(logs.filter((log) => /IMAGE/.test(log.message))).toEqual([]);
  });

  it('neither reads nor stores a recipe added under a symbolic link leading outside the base', async () => {
    await mkdir(join(root, 'outside'));
    await symlink(join(root, 'outside'), join(recipes, 'linked'));
    const { compiles, emit, entries, logs } = await startDev();
    const before = compiles();

    // Invalid, so reading it would log its errors.
    await cp(join(fixturesDir, 'invalid/broken.gram'), join(root, 'outside/new.gram'));
    await emit('add', 'linked/new.gram');

    expect(compiles() - before).toBe(0);
    expect([...entries.keys()].filter((id) => id.startsWith('linked'))).toEqual([]);
    expect(logs.filter((log) => log.level === 'error')).toEqual([]);
  });

  it('ignores files outside the base directory or that are not Gram files', async () => {
    const { compiles, watcher, logs } = await startDev();
    const before = compiles();

    watcher.emit('change', join(root, 'elsewhere.gram'));
    watcher.emit('change', join(recipes, 'notes.md'));
    await new Promise((resolve) => setImmediate(resolve));

    expect(compiles() - before).toBe(0);
    expect(logs.filter((l) => / after a change to /.test(l.message))).toHaveLength(0);
  });
});

describe('gramLoader digests', () => {
  it('depend on the Gram compiler and renderer versions', async () => {
    const { context, digestInputs } = createContext(exampleRoot);

    await gramLoader({ base: './src/content/recipes', pattern: 'crepes.gram' }).load(context);

    expect(digestInputs).toEqual([
      expect.objectContaining({
        compiler: expect.stringMatching(/^@gram-lang\/kitchen@\d+\.\d+\.\d+/),
        renderer_version: expect.stringMatching(/^\d+\.\d+\.\d+/),
      }),
    ]);
  });

  it('depend on the configured locale, even for a recipe that declares its language', async () => {
    const { context, digestInputs } = createContext(exampleRoot);

    await gramLoader({ base: './src/content/recipes', pattern: 'crepes.gram', locale: 'de' }).load(context);

    expect(digestInputs).toEqual([expect.objectContaining({ lang: 'fr', locale: 'de' })]);
  });

  it('depend on the frontmatter keys left out of the rendered HTML', async () => {
    const { context, digestInputs } = createContext(exampleRoot);

    await gramLoader({ base: './src/content/recipes', pattern: 'crepes.gram' }).load(context);

    expect(digestInputs).toEqual([
      expect.objectContaining({ hidden_keys: 'image,image_alt,prep_time,cook_time,total_time,slug,published,updated' }),
    ]);
  });

  it('change when a `.gram/config.yaml` alias is retargeted, even to an identical module', async () => {
    const root = await mkdtemp(join(tmpdir(), 'astro-gram-aliases-'));
    try {
      await cp(join(fixturesDir, 'aliases'), root, { recursive: true });
      const { context, entries, writes } = createContext(root);
      await gramLoader({ base: '.' }).load(context);
      const before = entries.get('tarte')?.digest;

      await cp(join(root, '_shared/bases'), join(root, '_shared/other'), { recursive: true });
      await writeFile(join(root, '.gram/config.yaml'), 'paths:\n  bases: ./_shared/other\n');
      await gramLoader({ base: '.' }).load(context);

      expect(entries.get('tarte')?.digest).not.toBe(before);
      expect(writes()).toBe(2);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe('gramLoader images', () => {
  async function loadImages() {
    const fake = createContext(repoRoot);
    await gramLoader({ base: './test/fixtures/images' }).load(fake.context);
    return fake;
  }

  it('copies the `image` frontmatter key to `data.image`, leaving `meta` as Gram wrote it', async () => {
    const { entries } = await loadImages();

    const data = entries.get('relative')?.data as GramRecipeData & { image?: unknown };
    expect(data.image).toBe('./photo.jpg');
    expect(data.meta?.image).toBe('./photo.jpg');
    expect(entries.get('relative')?.filePath).toBe('test/fixtures/images/relative.gram');
  });

  it('makes a bare file name that exists next to the recipe relative, as Astro’s `image()` does', async () => {
    const { entries } = await loadImages();

    expect((entries.get('bare')?.data as { image?: unknown }).image).toBe('./photo.jpg');
  });

  it('passes remote URLs through unchanged', async () => {
    const { entries } = await loadImages();

    expect((entries.get('remote')?.data as { image?: unknown }).image).toBe('https://example.com/images/galette.jpg');
  });

  it('fails with the location of an `image` naming a Vite alias, which recipes may not use', async () => {
    const { context, entries } = createContext(repoRoot);

    const loading = gramLoader({ base: './test/fixtures/image-alias' }).load(context);

    await expect(loading).rejects.toThrow(
      /test\/fixtures\/image-alias\/alias\.gram:3:1 error ASTRO_GRAM_IMAGE_NOT_FOUND: .*~\/assets\/galette\.jpg.*aliases/,
    );
    expect(entries.size).toBe(0);
  });

  it('adds no `image` to recipes without one', async () => {
    const { context, entries } = createContext(exampleRoot);

    await gramLoader({ base: './src/content/recipes' }).load(context);

    expect(entries.get('brookie')?.data).not.toHaveProperty('image');
  });

  it('fails with the location of an `image` whose file is missing', async () => {
    const { context, entries } = createContext(repoRoot);

    const loading = gramLoader({ base: './test/fixtures/image-missing' }).load(context);

    await expect(loading).rejects.toThrow(
      /test\/fixtures\/image-missing\/missing\.gram:4:1 error ASTRO_GRAM_IMAGE_NOT_FOUND: .*\.\/absente\.jpg/,
    );
    expect(entries.size).toBe(0);
  });

  it('fails with the location of an `image` whose URL scheme is not http(s)', async () => {
    const { context, entries } = createContext(repoRoot);

    const loading = gramLoader({ base: './test/fixtures/image-unsupported' }).load(context);

    await expect(loading).rejects.toThrow(
      /test\/fixtures\/image-unsupported\/script\.gram:4:1 error ASTRO_GRAM_IMAGE_UNSUPPORTED_URL: /,
    );
    expect(entries.size).toBe(0);
  });

  it('puts the image in the digest', async () => {
    const { digestInputs } = await loadImages();

    expect(digestInputs).toContainEqual(expect.objectContaining({ image: './photo.jpg' }));
  });
});

describe('gramSchema', () => {
  const image = () => z.string().transform((src) => `resolved:${src}`);

  it('resolves `data.image` with the `image()` helper and keeps every Gram field', async () => {
    const { context, entries } = createContext(repoRoot);
    await gramLoader({ base: './test/fixtures/images' }).load(context);
    const data = entries.get('relative')?.data as GramRecipeData;

    const parsed = await gramSchema({ image }).parseAsync(data);

    expect(parsed).toEqual({ ...data, image: 'resolved:./photo.jpg' });
  });

  it('leaves recipes without an image unchanged', async () => {
    const { context, entries } = createContext(exampleRoot);
    await gramLoader({ base: './src/content/recipes' }).load(context);
    const data = entries.get('brookie')?.data as GramRecipeData;

    const parsed = await gramSchema({ image }).parseAsync(data);

    expect(parsed).toEqual(data);
    expect(parsed).not.toHaveProperty('image');
  });

  it("keeps the loader's default language", async () => {
    const { context, entries } = createContext(exampleRoot);
    await gramLoader({ base: './src/content/recipes', locale: 'fr' }).load(context);
    const data = entries.get('salade-minute')?.data as GramRecipeData;

    const parsed = await gramSchema({ image }).parseAsync(data);

    expect(parsed.astroGram).toEqual({ lang: 'fr', id: 'salade-minute' });
  });
});

describe('gramLoader rendered HTML', () => {
  it('escapes markup written in recipe metadata', async () => {
    const { context, entries } = createContext(fixturesDir);

    await gramLoader({ base: './xss' }).load(context);

    const html = entries.get('injection')?.rendered?.html ?? '';
    expect(activeContent(html)).toEqual([]);
    expect(html).toContain('Évasion &lt;/script&gt;');
    expect(html).not.toMatch(/<script|<img/i);
  });

  it('leaves astro-gram frontmatter conventions out of the byline, and in `meta`', async () => {
    const { context, entries } = createContext(fixturesDir);

    await gramLoader({ base: './conventions' }).load(context);

    const entry = entries.get('gratin-dauphinois');
    const labels = [...(entry?.rendered?.html ?? '').matchAll(/<span class="label">([^<]*):<\/span>/g)].map(
      (m) => m[1],
    );
    expect(labels).toEqual(['difficulty']);
    expect(entry?.data.meta).toMatchObject({
      slug: 'gratin-dauphinois',
      image: 'https://example.com/images/gratin.jpg',
      image_alt: 'Un gratin doré',
      prep_time: '20 min',
      cook_time: '1 h',
      total_time: '1 h 20 min',
    });
  });
});

describe('gramLoader path confinement', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'astro-gram-confine-'));
    await mkdir(join(root, 'outside'));
    await writeFile(join(root, 'outside/secret.gram'), '---\ntitle: Secret\n---\nAdd @salt{1 g}.\n');
    await mkdir(join(root, 'recipes'));
    await writeFile(join(root, 'recipes/crepes.gram'), '---\ntitle: Crêpes\n---\nMix @flour{250 g}.\n');
    await symlink(join(root, 'outside'), join(root, 'recipes/linked'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('does not walk a symlinked directory pointing outside the base, in build and in dev', async () => {
    for (const dev of [false, true]) {
      const { context, entries, logs } = createContext(root);
      if (dev) (context as { watcher?: unknown }).watcher = new FakeWatcher();

      await gramLoader({ base: './recipes' }).load(context);

      expect([...entries.keys()]).toEqual(['crepes']);
      expect(logs.filter((log) => log.level !== 'debug' && log.message.includes('linked'))).toEqual([]);
    }
  });

  it('does not list recipes through symbolic links, even ones resolving inside the base', async () => {
    await mkdir(join(root, 'recipes/desserts'));
    await writeFile(join(root, 'recipes/desserts/flan.gram'), '---\ntitle: Flan\n---\nMix @milk{1 l}.\n');
    await symlink(join(root, 'recipes/desserts'), join(root, 'recipes/desserts-link'));
    await symlink(join(root, 'recipes/crepes.gram'), join(root, 'recipes/crepes-link.gram'));
    const { context, entries } = createContext(root);

    await gramLoader({ base: './recipes' }).load(context);

    expect([...entries.keys()].sort()).toEqual(['crepes', 'desserts/flan']);
  });

  it('fails the build on an image that climbs with `..`, even to a file that exists', async () => {
    await writeFile(join(root, 'outside/secret.png'), 'not really a png');
    await writeFile(
      join(root, 'recipes/galette.gram'),
      '---\ntitle: Galette\nimage: ../outside/secret.png\n---\nMix @flour{250 g}.\n',
    );
    const { context } = createContext(root);

    const loading = gramLoader({ base: './recipes' }).load(context);

    await expect(loading).rejects.toThrow(/recipes\/galette\.gram:3:1 error ASTRO_GRAM_IMAGE_UNSUPPORTED_URL: /);
  });

  it('fails the build on an image whose symbolic link leaves the base directory', async () => {
    await writeFile(join(root, 'outside/secret.png'), 'not really a png');
    await symlink(join(root, 'outside/secret.png'), join(root, 'recipes/leak.png'));
    await writeFile(
      join(root, 'recipes/galette.gram'),
      '---\ntitle: Galette\nimage: ./leak.png\n---\nMix @flour{250 g}.\n',
    );
    const { context } = createContext(root);

    const loading = gramLoader({ base: './recipes' }).load(context);

    await expect(loading).rejects.toThrow(/recipes\/galette\.gram:3:1 error ASTRO_GRAM_IMAGE_OUTSIDE_BASE: /);
  });
});

describe('gramLoader recipe paths Astro cannot represent', () => {
  let root: string;
  const recipe = (title: string) => `---\ntitle: ${title}\nimage: './photo.png'\n---\nMix @flour{250 g}.\n`;

  async function addRecipe(file: string, title: string): Promise<void> {
    await mkdir(join(root, 'recipes', file, '..'), { recursive: true });
    await writeFile(join(root, 'recipes', file), recipe(title));
    await writeFile(join(root, 'recipes', file, '../photo.png'), 'not really a png');
  }

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'astro-gram-recipe-path-'));
    await addRecipe('crepes.gram', 'Crêpes');
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  // Astro rebuilds a content image's importer as `new URL(filePath, root)`: these
  // folder names would make it a file elsewhere, from which Vite resolves `./photo.png`.
  it.each([
    ['`%2e%2e` folders, read as `..`', '%2e%2e/%2e%2e/%2e%2e/recipe.gram'],
    ['a `?` in a folder name, read as a query', 'a?b/recipe.gram'],
    ['a `#` in a folder name, read as a fragment', 'c#d/recipe.gram'],
    ['a `%2F` folder, which `fileURLToPath` refuses', '%2F/recipe.gram'],
  ])('fails the build on a recipe under %s', async (_, file) => {
    await addRecipe(file, 'Escape');
    const { context, entries } = createContext(root);

    const loading = gramLoader({ base: './recipes' }).load(context);

    const label = escapeRegExp(`recipes/${file}`);
    await expect(loading).rejects.toThrow(new RegExp(`${label} error ASTRO_GRAM_RECIPE_PATH_UNSUPPORTED: `));
    expect([...entries.keys()]).toEqual(['crepes']);
  });

  it('logs the refused recipe in dev and loads the others', async () => {
    await addRecipe('%2e%2e/recipe.gram', 'Escape');
    const { context, entries, logs } = createContext(root);
    (context as { watcher?: unknown }).watcher = new FakeWatcher();

    await gramLoader({ base: './recipes' }).load(context);

    expect([...entries.keys()]).toEqual(['crepes']);
    expect(logs).toContainEqual({
      level: 'error',
      message: expect.stringMatching(/^recipes\/%2e%2e\/recipe\.gram error ASTRO_GRAM_RECIPE_PATH_UNSUPPORTED: /),
    });
  });

  describe('over a store written before these paths were refused', () => {
    /**
     * Seeds the store with the entry an earlier astro-gram (623c3a8^, before #134) stored for a
     * recipe, as Astro restores it when `astro dev` starts: neither an astro-gram upgrade nor a
     * changed loader version clears it (astro/dist/content/content-layer.js, `clearAll`).
     */
    function seedEarlierEntry(entries: Map<string, StoredEntry>, file: string, image: string): void {
      const id = file.replace(/\.gram$/, '');
      const meta = { title: 'Escape', image };
      entries.set(id, {
        id,
        data: { meta, image } as unknown as GramRecipeData,
        filePath: `recipes/${file}`,
        digest: 'stored-before-134',
      });
    }

    async function startDevOver(seed: (entries: Map<string, StoredEntry>) => void) {
      const fake = createContext(root);
      seed(fake.entries);
      (fake.context as { watcher?: unknown }).watcher = new FakeWatcher();
      await gramLoader({ base: './recipes' }).load(fake.context);
      return fake;
    }

    it('removes the entry of a recipe whose path Astro reads as another file', async () => {
      await addRecipe('%2e%2e/recipe.gram', 'Escape');

      const { entries, logs } = await startDevOver((stored) =>
        seedEarlierEntry(stored, '%2e%2e/recipe.gram', './photo.png'),
      );

      expect(logs).toContainEqual({
        level: 'error',
        message: expect.stringMatching(/^recipes\/%2e%2e\/recipe\.gram error ASTRO_GRAM_RECIPE_PATH_UNSUPPORTED: /),
      });
      expect([...entries.keys()]).toEqual(['crepes']);
    });

    it('removes the entry whose stored image is a bare value left to Vite, now refused as missing', async () => {
      // Before #134, a bare value naming no file beside the recipe was stored as written, and
      // Vite resolved it as an alias or a package. It now names a missing file inside the base.
      await writeFile(join(root, 'recipes/alias.gram'), recipe('Alias').replace("'./photo.png'", 'shared/photo.png'));

      const { entries, logs } = await startDevOver((stored) =>
        seedEarlierEntry(stored, 'alias.gram', 'shared/photo.png'),
      );

      expect(logs).toContainEqual({
        level: 'error',
        message: expect.stringMatching(/^recipes\/alias\.gram:\d+:1 error ASTRO_GRAM_IMAGE_NOT_FOUND/),
      });
      expect([...entries.keys()]).toEqual(['crepes']);
    });

    it('keeps the entry whose stored relative image went missing', async () => {
      // The control: an entry the current rules would store is still kept (#138).
      await writeFile(join(root, 'recipes/kept.gram'), recipe('Kept').replace('./photo.png', './gone.png'));

      const { entries } = await startDevOver((stored) => seedEarlierEntry(stored, 'kept.gram', './gone.png'));

      expect([...entries.keys()].sort()).toEqual(['crepes', 'kept']);
    });
  });

  it('accepts nested folders and names with spaces, accents and apostrophes', async () => {
    await addRecipe('desserts/tartes/flan.gram', 'Flan');
    await addRecipe("plats d'été/crème brûlée.gram", 'Crème brûlée');
    const { context, entries } = createContext(root);

    await gramLoader({ base: './recipes' }).load(context);

    expect([...entries.keys()].sort()).toEqual(['crepes', 'desserts/tartes/flan', "plats d'été/crème brûlée"]);
  });
});

describe('gramLoader slug validation', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'astro-gram-slug-'));
    await mkdir(join(root, 'recipes'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  async function loadWithSlug(slug: string, dev = false) {
    await writeFile(join(root, 'recipes/crepes.gram'), `---\ntitle: Crêpes\nslug: ${slug}\n---\nMix @flour{250 g}.\n`);
    const loaded = createContext(root);
    if (dev) (loaded.context as { watcher?: unknown }).watcher = new FakeWatcher();
    return { ...loaded, loading: gramLoader({ base: './recipes' }).load(loaded.context) };
  }

  it.each([
    ['a sub-path', 'desserts/crepes', 'desserts/crepes'],
    ['unicode', 'crêpes-sucrées', 'crêpes-sucrées'],
    ['a number, which Gram keeps as text', '2024', '2024'],
    ['dots inside a segment', 'crepes.v2/..final', 'crepes.v2/..final'],
  ])('accepts %s', async (_, slug, id) => {
    const { entries, loading } = await loadWithSlug(slug);

    await loading;

    expect([...entries.keys()]).toEqual([id]);
  });

  it.each([
    ['a list', '[crepes, galettes]'],
    ['an empty string', "''"],
    ['a blank string', "'   '"],
    ['an empty segment', 'desserts//crepes'],
    ['a `.` segment', 'desserts/./crepes'],
    ['a `..` segment', '../crepes'],
    ['a trailing `..` segment', 'desserts/..'],
    ['a leading slash', '/crepes'],
    ['a trailing slash', 'crepes/'],
    ['a backslash', 'desserts\\crepes'],
    ['a control character', "'crepes\u0007'"],
    ['a percent-encoded `..` segment', "'%2e%2e/crepes'"],
    ['a query string', "'crepes?foo=bar'"],
    ['a fragment', "'crepes#section'"],
  ])('fails the build on %s, located at the `slug` key', async (_, slug) => {
    const { entries, loading } = await loadWithSlug(slug);

    await expect(loading).rejects.toThrow(/recipes\/crepes\.gram:3:1 error ASTRO_GRAM_INVALID_SLUG: /);
    expect(entries.size).toBe(0);
  });

  it('logs an invalid slug in dev and skips the recipe', async () => {
    const { entries, loading, logs } = await loadWithSlug('../crepes', true);

    await loading;

    expect(entries.size).toBe(0);
    expect(logs).toContainEqual({
      level: 'error',
      message: expect.stringMatching(/^recipes\/crepes\.gram:3:1 error ASTRO_GRAM_INVALID_SLUG: /),
    });
  });
});

describe('gramLoader generateId', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'astro-gram-generate-id-'));
    await mkdir(join(root, 'recipes/crepes'), { recursive: true });
    await mkdir(join(root, 'recipes/galettes'), { recursive: true });
    await writeFile(join(root, 'recipes/crepes/recipe.gram'), `---\ntitle: Crêpes\n---\nMix @flour{250 g}.\n`);
    await writeFile(
      join(root, 'recipes/galettes/recipe.gram'),
      `---\ntitle: Galettes\nslug: from-slug\n---\nMix @buckwheat{250 g}.\n`,
    );
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  const folderName: GramLoaderOptions['generateId'] = ({ entry }) => entry.replace(/\/recipe\.gram$/, '');

  it('takes the entry id from generateId, ignoring `slug` like Astro’s glob loader', async () => {
    const { context, entries } = createContext(root);

    await gramLoader({ base: './recipes', generateId: folderName }).load(context);

    expect([...entries.keys()].sort()).toEqual(['crepes', 'galettes']);
    expect(entries.get('galettes')?.data.astroGram).toEqual({ lang: 'en', id: 'galettes' });
    expect(entries.get('galettes')?.filePath).toBe('recipes/galettes/recipe.gram');
  });

  it('passes generateId the POSIX entry path, the base directory URL and the frontmatter', async () => {
    const { context } = createContext(root);
    const generateId = vi.fn(folderName);

    await gramLoader({ base: './recipes', generateId }).load(context);

    expect(generateId).toHaveBeenCalledWith({
      entry: 'galettes/recipe.gram',
      base: pathToFileURL(join(root, 'recipes/')),
      data: { title: 'Galettes', slug: 'from-slug' },
    });
  });

  it('fails the build on an id from generateId that the slug rules refuse', async () => {
    const { context, entries } = createContext(root);

    const loading = gramLoader({ base: './recipes', generateId: ({ entry }) => `../${entry}` }).load(context);

    await expect(loading).rejects.toThrow(
      /recipes\/crepes\/recipe\.gram error ASTRO_GRAM_INVALID_SLUG: .*`generateId`/,
    );
    expect(entries.size).toBe(0);
  });

  it('fails when generateId gives two recipes the same id', async () => {
    const { context } = createContext(root);

    const loading = gramLoader({ base: './recipes', generateId: () => 'same' }).load(context);

    await expect(loading).rejects.toThrow(/error ASTRO_GRAM_DUPLICATE_ID: .*"same".*`generateId`/);
  });

  it('drops the entries stored under the ids of a previous generateId on a new load', async () => {
    const { context, entries } = createContext(root);
    await gramLoader({ base: './recipes', generateId: folderName }).load(context);

    await gramLoader({ base: './recipes', generateId: (options) => `recipe-${folderName(options)}` }).load(context);

    expect([...entries.keys()].sort()).toEqual(['recipe-crepes', 'recipe-galettes']);
  });

  describe('in dev', () => {
    /** The `key` frontmatter value, else the folder: an id that follows the recipe's content. */
    const fromKey: NonNullable<GramLoaderOptions['generateId']> = (options) =>
      String(options.data.key ?? folderName(options));

    async function startDev() {
      const watcher = new FakeWatcher();
      const fake = createContext(root);
      (fake.context as { watcher?: unknown }).watcher = watcher;
      await gramLoader({ base: './recipes', generateId: fromKey }).load(fake.context);
      let reloads = 0;
      /** Emits a watcher event and resolves once the loader has processed it. */
      const emit = async (event: 'add' | 'change' | 'unlink', file: string) => {
        reloads += 1;
        const expected = reloads;
        watcher.emit(event, join(root, 'recipes', file));
        await vi.waitFor(() => {
          expect(fake.logs.filter((l) => / after a change to /.test(l.message))).toHaveLength(expected);
        });
      };
      return { ...fake, emit };
    }

    /** Writes a recipe of the temporary base directory, with a `key` frontmatter value. */
    async function writeRecipe(folder: string, key: string) {
      await mkdir(join(root, 'recipes', folder), { recursive: true });
      await writeFile(
        join(root, 'recipes', folder, 'recipe.gram'),
        `---\ntitle: ${folder}\nkey: ${key}\n---\nMix @flour{250 g}.\n`,
      );
    }

    it('moves an entry to its new id when a frontmatter change changes the generated id', async () => {
      const { emit, entries } = await startDev();

      await writeRecipe('crepes', 'crepes-sucrees');
      await emit('change', 'crepes/recipe.gram');

      expect(entries.has('crepes')).toBe(false);
      expect(entries.get('crepes-sucrees')?.filePath).toBe('recipes/crepes/recipe.gram');
    });

    it('logs a duplicate generated id without failing, and loads the recipe once the other one is gone', async () => {
      const { emit, entries, logs } = await startDev();

      await writeRecipe('blinis', 'crepes');
      await emit('add', 'blinis/recipe.gram');

      expect(logs).toContainEqual({
        level: 'error',
        message: expect.stringMatching(
          /^recipes\/blinis\/recipe\.gram error ASTRO_GRAM_DUPLICATE_ID: .*"crepes".*recipes\/crepes\/recipe\.gram/,
        ),
      });
      expect(entries.get('crepes')?.filePath).toBe('recipes/crepes/recipe.gram');

      await rm(join(root, 'recipes/crepes'), { recursive: true });
      await emit('unlink', 'crepes/recipe.gram');

      expect(entries.get('crepes')?.filePath).toBe('recipes/blinis/recipe.gram');
    });
  });
});

// #153: built pages import `@gram-lang/*` from the site root, the loader from astro-gram.
describe('gramLoader with a site that resolves another @gram-lang/renderer', () => {
  let root = '';

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'astro-gram-skew-'));
    await cp(recipesDir, join(root, 'recipes'), { recursive: true });
    const renderer = join(root, 'node_modules/@gram-lang/renderer');
    await mkdir(renderer, { recursive: true });
    await writeFile(join(renderer, 'package.json'), JSON.stringify({ name: '@gram-lang/renderer', version: '0.0.1' }));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('fails a build with ASTRO_GRAM_GRAM_VERSION_MISMATCH, before storing anything', async () => {
    const { context, entries } = createContext(root);

    const loading = gramLoader({ base: './recipes' }).load(context);

    const error = (await loading.catch((e: unknown) => e)) as Error & { code?: string };
    const { version } = JSON.parse(
      await readFile(join(repoRoot, 'node_modules/@gram-lang/renderer/package.json'), 'utf-8'),
    ) as { version: string };
    expect(error.code).toBe('ASTRO_GRAM_GRAM_VERSION_MISMATCH');
    expect(error.message.split('\n').slice(0, 2)).toEqual([
      'ASTRO_GRAM_GRAM_VERSION_MISMATCH: the site resolves @gram-lang/* packages at other versions ' +
        'than astro-gram, and built pages would load the site copies:',
      `  @gram-lang/renderer: the site 0.0.1, astro-gram ${version}`,
    ]);
    expect(entries.size).toBe(0);
  });

  it('builds when the site bundles @gram-lang/* in both page environments', async () => {
    const { context, entries } = createContext(root);
    const noExternal = { resolve: { noExternal: [/^@gram-lang\//] } };
    (context.config as { vite?: unknown }).vite = { environments: { prerender: noExternal, ssr: noExternal } };

    await gramLoader({ base: './recipes' }).load(context);

    expect(entries.size).toBeGreaterThan(0);
  });

  // `astro dev` resolves an external import from the module importing it, so dev pages use astro-gram's copy.
  it('does not check in dev', async () => {
    const { context, entries } = createContext(root);
    (context as { watcher?: unknown }).watcher = new FakeWatcher();

    await gramLoader({ base: './recipes' }).load(context);

    expect(entries.size).toBeGreaterThan(0);
  });
});
