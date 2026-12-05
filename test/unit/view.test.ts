import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileGramFile, type GramRecipeData } from '../../src/compile.ts';
import { domId, ingredientGroups, moduleLabel, resolveLang } from '../../src/view.ts';
import { fixturesDir } from '../helpers.ts';

const root = join(fixturesDir, 'components');

async function compile(file: string): Promise<GramRecipeData> {
  return (await compileGramFile(join(root, file), { root })).recipe;
}

describe('resolveLang', () => {
  const recipe = (language?: string | string[]) => ({ meta: { language } }) as unknown as GramRecipeData;

  it('prefers the prop, then the recipe language, then English', () => {
    expect(resolveLang(recipe('fr'), 'de')).toBe('de');
    expect(resolveLang(recipe('fr'))).toBe('fr');
    expect(resolveLang(recipe(['fr', 'en']))).toBe('fr');
    expect(resolveLang(recipe())).toBe('en');
  });
});

describe('moduleLabel', () => {
  it('is the module title, else its binding', () => {
    expect(moduleLabel({ binding: 'sauce', title: 'Tomato sauce' })).toBe('Tomato sauce');
    expect(moduleLabel({ binding: 'sauce', title: null })).toBe('sauce');
    expect(moduleLabel(undefined)).toBeUndefined();
  });
});

describe('domId', () => {
  it('joins the prefix and the parts, with no whitespace', () => {
    expect(domId('crepes', 'ingredients', 0)).toBe('crepes-ingredients-0');
    expect(domId('my recipe', 'ingredients')).toBe('my-recipe-ingredients');
  });
});

describe('ingredientGroups', () => {
  it('lists the ingredients of each section, aggregated by Gram, with registry names', async () => {
    const recipe = await compile('kitchen-sink.gram');

    const groups = ingredientGroups(recipe, { group: 'section', lang: 'en' });

    expect(groups.map((g) => g.title)).toEqual(['Dough', 'Bake']);
    expect(groups[0]?.items).toEqual([
      { kind: 'ingredient', name: 'flour', quantity: '500 g + 100 g', preparation: 'sifted', optional: false },
      { kind: 'ingredient', name: 'salt', quantity: '1 tsp', optional: true },
      { kind: 'ingredient', name: 'water', quantity: '300 ml', preparation: 'lukewarm', optional: false },
      {
        kind: 'alternative',
        name: 'butter or margarine',
        quantity: '',
        optional: false,
        options: [
          { kind: 'ingredient', name: 'butter', quantity: '20 g', optional: false },
          { kind: 'ingredient', name: 'margarine', quantity: '20 g', optional: false },
        ],
      },
      // A unitless count keeps its number, unlike the renderer's kit list.
      { kind: 'ingredient', name: 'eggs', quantity: '3', optional: false },
      { kind: 'ingredient', name: 'yeast', quantity: '7 g', optional: false },
    ]);
    expect(groups[1]?.items).toEqual([{ kind: 'reference', name: 'dough', quantity: '', optional: false }]);
  });

  it('labels a composed section with its module origin', async () => {
    const recipe = await compile('modular.gram');

    const groups = ingredientGroups(recipe, { group: 'section', lang: 'en' });

    expect(groups.map((g) => [g.title, g.origin])).toEqual([
      ['Sauce', 'Tomato sauce'],
      ['Pasta', undefined],
    ]);
  });

  it('lists the recipe-wide shopping list as one untitled group, in buying amounts', async () => {
    const recipe = await compile('kitchen-sink.gram');

    const [group, ...rest] = ingredientGroups(recipe, { group: 'recipe', lang: 'en' });

    expect(rest).toEqual([]);
    expect(group?.title).toBeUndefined();
    expect(group?.items).toContainEqual({ kind: 'ingredient', name: 'flour', quantity: '600 g', optional: false });
    expect(group?.items).toContainEqual({ kind: 'ingredient', name: 'salt', quantity: '1 tsp', optional: true });
    expect(group?.items.find((item) => item.kind === 'alternative')?.options?.map((o) => o.name)).toEqual([
      'butter',
      'margarine',
    ]);
  });

  it('omits sections without ingredients', async () => {
    const recipe = await compile('kitchen-sink.gram');
    const bare = { ...recipe, sections: [{ ...recipe.sections[1]!, ingredients: [] }, recipe.sections[0]!] };

    expect(ingredientGroups(bare, { group: 'section', lang: 'en' }).map((g) => g.title)).toEqual(['Dough']);
  });

  it('falls back to plain text on shapes it does not know, without throwing', () => {
    const recipe = {
      meta: {},
      registry: { ingredients: {}, cookware: {} },
      shopping_list: [{ id: 'mystery', qty: { weird: true } }, { type: 'unknown' }, null],
      sections: [{ title: null, ingredients: [{ id: 'ghost', qty: 2, unit: 'g' }], steps: [] }],
    } as unknown as GramRecipeData;

    expect(ingredientGroups(recipe, { group: 'section', lang: 'en' })).toEqual([
      { items: [{ kind: 'ingredient', name: 'ghost', quantity: '2 g', optional: false }] },
    ]);
    expect(() => ingredientGroups(recipe, { group: 'recipe', lang: 'en' })).not.toThrow();
    expect(ingredientGroups(recipe, { group: 'recipe', lang: 'en' })[0]?.items[0]?.name).toBe('mystery');
  });
});
