import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileGramFile } from '../../src/compile.ts';
import { recipeMetadata } from '../../src/meta.ts';
import type { GramRecipeData } from '../../src/compile.ts';
import { recipesDir } from '../helpers.ts';

const load = async (file: string) => (await compileGramFile(join(recipesDir, file), { root: recipesDir })).recipe;
const withMeta = (meta: Record<string, string | string[]>) => ({ meta }) as unknown as GramRecipeData;

describe('recipeMetadata', () => {
  it('normalises the frontmatter of a compiled recipe', async () => {
    const recipe = await load('brookie.gram');
    const before = structuredClone(recipe.meta);

    const metadata = recipeMetadata(recipe);

    expect(metadata).toMatchObject({
      title: 'Brookie',
      description: "Un brownie surmonté d'une pâte à cookie, cuits ensemble.",
      author: ['Équipe astro-gram'],
      tags: ['dessert', 'chocolat'],
      category: 'Dessert',
      portions: 12,
      makes: 'un moule de 20x30 cm',
      yield: ['12', 'un moule de 20x30 cm'],
      language: 'fr',
    });
    expect(recipe.meta).toEqual(before);
  });

  it('reads single values as one-item lists, without splitting them', () => {
    const metadata = recipeMetadata(withMeta({ author: 'Alice, Bob', tags: 'a, b', source: 'https://example.com/x' }));

    expect(metadata.author).toEqual(['Alice, Bob']);
    expect(metadata.tags).toEqual(['a, b']);
    expect(metadata.source).toEqual(['https://example.com/x']);
  });

  it('reads the first item of a list where Gram expects text', () => {
    expect(recipeMetadata(withMeta({ cuisine: ['française', 'bretonne'] })).cuisine).toBe('française');
  });

  it('leaves out blank values', () => {
    const metadata = recipeMetadata(withMeta({ description: '  ', author: ['', ' '], portions: '' }));

    expect(metadata).not.toHaveProperty('description');
    expect(metadata).not.toHaveProperty('author');
    expect(metadata).not.toHaveProperty('portions');
  });

  it('reads portions as a number only when the whole value is one', () => {
    expect(recipeMetadata(withMeta({ portions: '4' })).portions).toBe(4);
    expect(recipeMetadata(withMeta({ portions: '1.5' })).portions).toBe(1.5);

    const range = recipeMetadata(withMeta({ portions: '2-3' }));
    expect(range).not.toHaveProperty('portions');
    expect(range.yield).toEqual(['2-3']);
    expect(range.issues).toEqual([{ key: 'portions', value: '2-3', reason: 'notANumber' }]);
  });
});
