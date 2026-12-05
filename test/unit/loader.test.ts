import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import type { LoaderContext } from 'astro/loaders';
import { describe, expect, it } from 'vitest';
import { gramLoader } from '../../src/loader.ts';
import type { GramRecipeData } from '../../src/compile.ts';
import { exampleRoot, fixturesDir, repoRoot } from '../helpers.ts';

interface StoredEntry {
  id: string;
  data: GramRecipeData;
  filePath?: string;
  digest?: string | number;
  rendered?: { html: string };
}

function createContext(root: string) {
  const entries = new Map<string, StoredEntry>();
  const logs: { level: string; message: string }[] = [];
  let writes = 0;
  const digestInputs: unknown[] = [];
  const log = (level: string) => (message: string) => logs.push({ level, message });
  const context = {
    collection: 'recipes',
    config: { root: pathToFileURL(root) },
    logger: { info: log('info'), warn: log('warn'), error: log('error'), debug: log('debug') },
    generateDigest: (data: unknown) => {
      digestInputs.push(data);
      return createHash('sha1').update(typeof data === 'string' ? data : JSON.stringify(data)).digest('hex');
    },
    parseData: async ({ data }: { data: unknown }) => data,
    store: {
      get: (id: string) => entries.get(id),
      set: (entry: StoredEntry) => {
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

  it('does not rewrite entries whose sources did not change', async () => {
    const { context, writes } = createContext(exampleRoot);
    const loader = gramLoader({ base: './src/content/recipes' });

    await loader.load(context);
    const afterFirstLoad = writes();
    await loader.load(context);

    expect(afterFirstLoad).toBe(4);
    expect(writes()).toBe(4);
  });

  it('removes entries whose file is gone', async () => {
    const { context, entries } = createContext(exampleRoot);
    entries.set('deleted-recipe', { id: 'deleted-recipe', data: {} as GramRecipeData });

    await gramLoader({ base: './src/content/recipes' }).load(context);

    expect(entries.has('deleted-recipe')).toBe(false);
  });

  it('fails with the path, line and column of every invalid recipe', async () => {
    const { context, entries } = createContext(repoRoot);

    const loading = gramLoader({ base: './test/fixtures/invalid' }).load(context);

    await expect(loading).rejects.toThrow(/test\/fixtures\/invalid\/broken\.gram:6:19 error MODULE_PARSE_ERROR: .*Unclosed quantity/);
    expect(entries.size).toBe(0);
  });

  it('logs warnings with their location without failing', async () => {
    const { context, entries, logs } = createContext(repoRoot);

    await gramLoader({ base: './test/fixtures/frontmatter-comment' }).load(context);

    expect(entries.has('commented')).toBe(true);
    expect(logs).toContainEqual({
      level: 'warn',
      message: expect.stringMatching(/^test\/fixtures\/frontmatter-comment\/commented\.gram:1:1 warning ASTRO_GRAM_FRONTMATTER_IGNORED/),
    });
  });

  it('accepts a custom glob pattern', async () => {
    const { context, entries } = createContext(exampleRoot);

    await gramLoader({ base: './src/content/recipes', pattern: '_preparations/*.gram' }).load(context);

    expect([...entries.keys()].sort()).toEqual(['_preparations/brownie', '_preparations/cookie']);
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
});

describe('gramLoader rendered HTML', () => {
  it('escapes markup written in recipe metadata', async () => {
    const { context, entries } = createContext(fixturesDir);

    await gramLoader({ base: './xss' }).load(context);

    const html = entries.get('injection')?.rendered?.html ?? '';
    expect(html).toContain('Évasion &lt;/script&gt;');
    expect(html).not.toMatch(/<script|<img/i);
  });
});
