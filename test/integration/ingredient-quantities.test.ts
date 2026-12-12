// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { build } from 'astro';
import { JSDOM } from 'jsdom';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { compileGramFile, type GramRecipeData } from '../../src/compile.ts';
import { localeLowerCase, rendererStrings, resolveLang } from '../../src/view.ts';
import { fixturesDir } from '../helpers.ts';
import {
  jsonLdIngredients,
  readAmounts,
  sourceAlternatives,
  sourceAmounts,
  sourceOptional,
  sourceOptionalEntries,
  visibleAlternatives,
  visibleOptional,
  visibleOptionalEntries,
  visibleQuantities,
  withoutCounts,
  type AlternativeGroup,
  type Amounts,
  type ListKind,
} from '../ingredient-quantities.ts';

/**
 * A site of its own, so that the edge cases stay out of the public demo
 * (`examples/basic`): `recettes/` shows `<GramRecipe>` with its structured
 * data, `natif/` shows `GramIngredients` per section (`.by-section`) and as
 * the recipe's shopping list (`.by-recipe`).
 *
 * - `mesures` (fr): two sections and a `@use` module adding to an ingredient
 *   of the recipe (`farine`), a fraction, a mixed number, a Unicode fraction,
 *   a decimal comma and point, a range without unit, an optional ingredient,
 *   a quantity written as text, and ingredients without quantity.
 * - `measures` (en): one section, a decimal comma shown with a point, a range
 *   with a unit, and a compound amount (`1 cup + 2 tbsp`).
 * - `unites` (fr): two steps, an ingredient in incompatible units (`60 g`
 *   and `1 c. à s.`, Gram's `multiUnit` shopping entries), an optional one
 *   in two units too (`cacao`), and one mentioned with and without a
 *   preparation.
 * - `optional` (en): ingredients both optional and required (#75): `sugar` in
 *   one unit (one required entry), `flour` optional in `g` and required in
 *   `cup`, and `oats` with three mentions (`60 g` optional and `40 g`
 *   required add up to a required entry, `1 cup` optional).
 * - `alternatives` (en): alternatives (#74) with identical and different
 *   quantities, different units, no quantity, three options, an optional
 *   option, every option optional, one from a `@use` module, `butter` used
 *   alone and in an alternative, and a name holding the conjunction
 *   (`salt or pepper flakes`, next to `salt|pepper`).
 * - `variantes` (fr): alternatives in two sections, with a decimal comma and
 *   fractions in options, an optional option, an option without quantity, and
 *   a name holding `ou` (`lait d'avoine ou de soja`).
 */
const root = join(fixturesDir, 'quantities-site');
const recipesDir = join(root, 'src/content/recipes');
const dist = join(root, 'dist');
const recipeIds = ['mesures', 'measures', 'unites', 'optional', 'alternatives', 'variantes'];

const page = (path: string) => readFile(join(dist, path, 'index.html'), 'utf-8');
const jsonLdOf = (html: string) => {
  const script = new JSDOM(html).window.document.querySelector('script[type="application/ld+json"]');
  return JSON.parse(script?.textContent ?? '{}') as { recipeIngredient?: string[] };
};
const compiled = async (id: string) =>
  (await compileGramFile(join(recipesDir, `${id}.gram`), { root: recipesDir })).recipe;
/** The marker `GramIngredients` writes after an optional ingredient, from Gram's own UI strings. */
const optionalMarker = (lang: string) => `(${localeLowerCase(rendererStrings(lang).optional, lang)})`;
/**
 * The structured data of a recipe read against its model: ordinary entries by
 * the model's ingredient names, alternatives by the option names of each of
 * the model's groups, joined with Gram's localized `or`.
 */
const readJsonLd = (recipe: GramRecipeData, recipeIngredient: readonly string[]) => {
  const lang = resolveLang(recipe);
  const groups = sourceAlternatives(recipe).map((group) => group.options.map((option) => option.name));
  return jsonLdIngredients(
    recipeIngredient,
    Object.keys(sourceAmounts(recipe)),
    optionalMarker(lang),
    groups,
    rendererStrings(lang).or,
  );
};
const withoutMarkers = (groups: AlternativeGroup[]): AlternativeGroup[] =>
  groups.map((group) => ({ options: group.options.map((option) => ({ ...option, optional: false })) }));

describe('ingredient quantities of a built site', () => {
  beforeAll(async () => {
    await rm(dist, { recursive: true, force: true });
    await build({ root, logLevel: 'error' });
  });

  afterAll(async () => {
    await rm(dist, { recursive: true, force: true });
    await rm(join(root, '.astro'), { recursive: true, force: true });
  });

  it('compiles the authored amounts into the shopping list both sides are checked against', async () => {
    // Hand-written from mesures.gram and _parts/sauce.gram: 1/2 kg + 80 g + 20 g
    // (the module) of farine, ½ sachet, 0,75 l, 1.5 dl, a range of eggs.
    const expected: Amounts = {
      beurre: [{ unit: 'g', min: 30, max: 30 }],
      farine: [{ unit: 'g', min: 600, max: 600 }],
      sucre: [{ unit: 'tasse', min: 1.5, max: 1.5 }],
      levure: [{ unit: 'sachet', min: 0.5, max: 0.5 }],
      lait: [{ unit: 'l', min: 0.75, max: 0.75 }],
      œufs: [{ unit: null, min: 2, max: 3 }],
      vanille: [{ unit: 'gousse', min: 1, max: 1 }],
      muscade: [{ text: 'une pointe' }],
      sel: [],
      eau: [],
      crème: [{ unit: 'dl', min: 1.5, max: 1.5 }],
      poivre: [],
    };

    expect(sourceAmounts(await compiled('mesures'))).toEqual(expected);
  });

  it('publishes the authored quantities as written for a French reader', async () => {
    expect(jsonLdOf(await page('recettes/mesures')).recipeIngredient).toEqual([
      '30 g beurre',
      '600 g farine',
      '1 1/2 tasse sucre',
      '1/2 sachet levure',
      '3/4 l lait',
      '2-3 œufs',
      '1 gousse vanille (optionnel)',
      'une pointe muscade',
      'sel',
      'eau',
      '1,5 dl crème',
      'poivre',
    ]);
  });

  it('shows the same quantities in the native shopping list', async () => {
    const document = new JSDOM(await page('natif/mesures')).window.document;
    const rows = [...document.querySelectorAll('.by-recipe .astro-gram-ingredient')].map((row) =>
      row.textContent!.replace(/\s+/g, ' ').trim(),
    );

    expect(rows).toEqual([
      '30 g beurre',
      '600 g farine',
      '1 1/2 tasse sucre',
      '1/2 sachet levure',
      '3/4 l lait',
      '2-3 œufs',
      '1 gousse vanille (optionnel)',
      'une pointe muscade',
      'sel',
      'eau',
      '1,5 dl crème',
      'poivre',
    ]);
  });

  it('groups mixed units and preparations differently on the page and in the structured data', async () => {
    // Same amounts, other rows: the per-section list joins the incompatible
    // units of beurre in one row and keeps chocolat's preparations apart, while
    // the structured data follows the shopping list (one `multiUnit` entry per
    // unit of beurre and of cacao, chocolat added up). The parity test reads both
    // by value; each entry of cacao keeps the optional marker.
    const document = new JSDOM(await page('natif/unites')).window.document;
    const rows = [...document.querySelectorAll('.by-section .astro-gram-ingredient')].map((row) =>
      row.textContent!.replace(/\s+/g, ' ').trim(),
    );

    expect(rows).toEqual([
      '60 g + 1 c. à s. beurre',
      '20 g chocolat, râpé',
      '10 g chocolat',
      '10 g + 1 c. à c. cacao (optionnel)',
    ]);
    expect(jsonLdOf(await page('recettes/unites')).recipeIngredient).toEqual([
      '60 g beurre',
      '1 c. à s. beurre',
      '30 g chocolat',
      '10 g cacao (optionnel)',
      '1 c. à c. cacao (optionnel)',
    ]);
  });

  // Only `recettes/` publishes structured data; `natif/` shows the same recipe
  // without it, so the parity test below reads the JSON-LD of `recettes/`.
  it('publishes structured data on the recettes/ pages only', async () => {
    const pages = recipeIds.flatMap((id) => [`recettes/${id}`, `natif/${id}`]);
    const counts = await Promise.all(
      pages.map(
        async (path) =>
          new JSDOM(await page(path)).window.document.querySelectorAll('script[type="application/ld+json"]').length,
      ),
    );

    expect(Object.fromEntries(pages.map((path, i) => [path, counts[i]]))).toEqual(
      Object.fromEntries(pages.map((path) => [path, path.startsWith('recettes/') ? 1 : 0])),
    );
  });

  describe.each(recipeIds)('structured data of %s', (id) => {
    const lists: [string, string, ListKind, string][] = [
      ['the renderer shopping list', `recettes/${id}`, 'renderer', ''],
      ['the native per-section lists', `natif/${id}`, 'native', '.by-section'],
      ['the native shopping list', `natif/${id}`, 'native', '.by-recipe'],
    ];

    it.each(lists)(
      'publishes the quantities and units the compiled recipe gives, as shown on %s',
      async (_, path, kind, scope) => {
        const recipe = await compiled(id);
        const source = sourceAmounts(recipe);
        const ingredients = jsonLdOf(await page(`recettes/${id}`)).recipeIngredient ?? [];
        const { quantities } = readJsonLd(recipe, ingredients);
        const published = readAmounts(quantities);
        const shown = readAmounts(visibleQuantities(await page(path), kind, scope));

        expect(published).toEqual(source);
        expect(shown).toEqual(kind === 'renderer' ? withoutCounts(source) : source);
      },
    );

    // Alternatives are never added up: each authored group is one shopping
    // entry, in the order of the shopping list, which the per-section lists
    // follow too (module sections first). The renderer shows no optional
    // marker on the options of an alternative, so only names and amounts are
    // compared there.
    it.each(lists)(
      'publishes each alternative as one entry with its options, as shown on %s',
      async (_, path, kind, scope) => {
        const recipe = await compiled(id);
        const source = sourceAlternatives(recipe);
        const ingredients = jsonLdOf(await page(`recettes/${id}`)).recipeIngredient ?? [];
        const { alternatives } = readJsonLd(recipe, ingredients);
        const shown = visibleAlternatives(await page(path), kind, scope);

        expect(alternatives).toEqual(source);
        expect(shown).toEqual(kind === 'renderer' ? withoutMarkers(source) : source);
      },
    );

    it('publishes one entry per shopping entry, an alternative included', async () => {
      const recipe = await compiled(id);
      const ingredients = jsonLdOf(await page(`recettes/${id}`)).recipeIngredient ?? [];
      const { quantities, alternatives } = readJsonLd(recipe, ingredients);

      expect(ingredients).toHaveLength(recipe.shopping_list.length);
      expect(alternatives).toHaveLength(sourceAlternatives(recipe).length);
      expect(Object.keys(quantities).sort()).toEqual(Object.keys(sourceAmounts(recipe)).sort());
    });
  });

  describe.each(recipeIds)('optional ingredients of %s', (id) => {
    // The structured data and the recipe-wide native list follow the shopping
    // list: each entry is compared by name and amounts, so a marker moving
    // from one entry of an ingredient to another (`60 g flour` to
    // `1 cup flour`) fails. The per-section lists group a section's mentions
    // by ingredient and preparation instead, so they are compared by name.
    it('marks optional in the structured data exactly the shopping entries the model does', async () => {
      const recipe = await compiled(id);
      const ingredients = jsonLdOf(await page(`recettes/${id}`)).recipeIngredient ?? [];
      const { optional } = readJsonLd(recipe, ingredients);

      expect(optional).toEqual(sourceOptionalEntries(recipe));
    });

    it('marks optional in the native shopping list exactly the shopping entries the model does', async () => {
      const recipe = await compiled(id);

      expect(visibleOptionalEntries(await page(`natif/${id}`), '.by-recipe')).toEqual(sourceOptionalEntries(recipe));
    });

    // Since Gram 1.6.4 (#75 fixed upstream), the renderer marks a shopping
    // entry optional only when every mention it adds up is.
    it('marks optional in the renderer shopping list exactly the shopping entries the model does', async () => {
      const recipe = await compiled(id);

      expect(visibleOptionalEntries(await page(`recettes/${id}`), '', 'renderer')).toEqual(
        sourceOptionalEntries(recipe),
      );
    });

    it('marks optional in the native per-section lists exactly the ingredients the model does', async () => {
      const recipe = await compiled(id);

      expect(visibleOptional(await page(`natif/${id}`), '.by-section')).toEqual(sourceOptional(recipe));
    });
  });

  it('has optional ingredients to compare in French and in English', async () => {
    const grams = (min: number) => ({ unit: 'g', min, max: min });

    expect(sourceOptional(await compiled('mesures'))).toEqual(['vanille']);
    expect(sourceOptionalEntries(await compiled('mesures'))).toEqual([
      { name: 'vanille', amounts: [{ unit: 'gousse', min: 1, max: 1 }] },
    ]);
    expect(sourceOptional(await compiled('measures'))).toEqual(['nuts']);
    expect(sourceOptionalEntries(await compiled('measures'))).toEqual([
      { name: 'nuts', amounts: [{ unit: 'g', min: 50, max: 75 }] },
    ]);
    // Two shopping entries (`10 g`, `1 c. à c.`): a marker missing on one of them
    // shows in the per-entry comparison.
    expect(sourceOptional(await compiled('unites'))).toEqual(['cacao']);
    expect(sourceOptionalEntries(await compiled('unites'))).toEqual([
      { name: 'cacao', amounts: [{ unit: 'c. à c.', min: 1, max: 1 }] },
      { name: 'cacao', amounts: [grams(10)] },
    ]);
    // Hand-written from optional.gram: `sugar` adds up to one required entry,
    // `flour` keeps its marker on `60 g` only, and `oats` on `1 cup` only
    // (`60 g` optional and `40 g` required add up to a required `100 g`). Each
    // per-section row joins a required mention, so none is optional there.
    expect(sourceOptional(await compiled('optional'))).toEqual([]);
    expect(sourceOptionalEntries(await compiled('optional'))).toEqual([
      { name: 'flour', amounts: [grams(60)] },
      { name: 'oats', amounts: [{ unit: 'cup', min: 1, max: 1 }] },
    ]);
  });

  it('marks optional only the entries of optional.gram whose every mention is optional', async () => {
    const document = new JSDOM(await page('natif/optional')).window.document;
    const rows = [...document.querySelectorAll('.by-recipe .astro-gram-ingredient')].map((row) =>
      row.textContent!.replace(/\s+/g, ' ').trim(),
    );

    expect(rows).toEqual(['50 g sugar', '60 g flour (optional)', '1 cup flour', '100 g oats', '1 cup oats (optional)']);
    expect(jsonLdOf(await page('recettes/optional')).recipeIngredient).toEqual([
      '50 g sugar',
      '60 g flour (optional)',
      '1 cup flour',
      '100 g oats',
      '1 cup oats (optional)',
    ]);
  });

  it('compiles the authored alternatives into the groups every side is checked against', async () => {
    // Hand-written from alternatives.gram, _parts/glaze.gram and variantes.gram.
    const amount = (min: number, unit: string | null) => [{ unit, min, max: min }];
    const option = (name: string, amounts: AlternativeGroup['options'][number]['amounts'], optional = false) => ({
      name,
      amounts,
      optional,
    });

    // `butter` alone adds up 10 g and the module's 5 g, never the 20 g of its alternative.
    expect(sourceAmounts(await compiled('alternatives'))).toEqual({ butter: amount(15, 'g'), flour: amount(200, 'g') });
    expect(sourceAlternatives(await compiled('alternatives'))).toEqual([
      { options: [option('icing sugar', amount(60, 'g')), option('maple syrup', amount(3, 'tbsp'))] },
      { options: [option('butter', amount(20, 'g')), option('margarine', amount(20, 'g'))] },
      { options: [option('milk', amount(250, 'ml')), option('soy milk', amount(200, 'ml'))] },
      { options: [option('sugar', amount(50, 'g')), option('honey', amount(2, 'tbsp'))] },
      { options: [option('salt', []), option('pepper', [])] },
      {
        options: [
          option('cream', amount(100, 'ml')),
          option('yogurt', amount(150, 'g')),
          option('buttermilk', amount(120, 'ml'), true),
        ],
      },
      { options: [option('nuts', amount(30, 'g'), true), option('seeds', amount(20, 'g'), true)] },
      { options: [option('salt or pepper flakes', amount(1, 'pinch')), option('chives', amount(1, 'tbsp'))] },
    ]);
    expect(sourceAmounts(await compiled('variantes'))).toEqual({ farine: amount(200, 'g') });
    expect(sourceAlternatives(await compiled('variantes'))).toEqual([
      { options: [option('beurre', amount(20, 'g')), option('margarine', amount(20, 'g'))] },
      { options: [option('lait', amount(0.25, 'l')), option("lait d'avoine ou de soja", amount(1.5, 'tasse'))] },
      { options: [option('noix', amount(30, 'g'), true), option('graines', amount(20, 'g'))] },
      { options: [option('sucre', amount(0.5, 'c. à s.')), option('miel', [])] },
    ]);
  });

  it('publishes and shows each alternative as one entry, options in order', async () => {
    const rows = async (path: string) =>
      [
        ...new JSDOM(await page(path)).window.document.querySelectorAll(
          '.by-recipe .astro-gram-ingredient-alternative',
        ),
      ].map((row) => row.textContent!.replace(/\s+/g, ' ').trim());
    const alternatives = [
      '60 g icing sugar or 3 tbsp maple syrup',
      '20 g butter or 20 g margarine',
      '250 ml milk or 200 ml soy milk',
      '50 g sugar or 2 tbsp honey',
      'salt or pepper',
      '100 ml cream or 150 g yogurt or 120 ml buttermilk (optional)',
      '30 g nuts (optional) or 20 g seeds (optional)',
      '1 pinch salt or pepper flakes or 1 tbsp chives',
    ];
    const variantes = [
      '20 g beurre ou 20 g margarine',
      "1/4 l lait ou 1 1/2 tasse lait d'avoine ou de soja",
      '30 g noix (optionnel) ou 20 g graines',
      '1/2 c. à s. sucre ou miel',
    ];

    expect(jsonLdOf(await page('recettes/alternatives')).recipeIngredient).toEqual([
      '15 g butter',
      '200 g flour',
      ...alternatives,
    ]);
    expect(await rows('natif/alternatives')).toEqual(alternatives);
    expect(jsonLdOf(await page('recettes/variantes')).recipeIngredient).toEqual(['200 g farine', ...variantes]);
    expect(await rows('natif/variantes')).toEqual(variantes);
  });

  it('does not read a flattened alternative as the group of the model', async () => {
    // The options of `20 g butter or 20 g margarine` published as two entries
    // would read as two ingredients, one of them unknown to the model, and
    // the group would be missing: the parity tests above fail on it.
    const recipe = await compiled('alternatives');
    const ingredients = (jsonLdOf(await page('recettes/alternatives')).recipeIngredient ?? []).flatMap((entry) =>
      entry === '20 g butter or 20 g margarine' ? ['20 g butter', '20 g margarine'] : [entry],
    );
    const { quantities, alternatives } = readJsonLd(recipe, ingredients);

    expect(alternatives).toHaveLength(sourceAlternatives(recipe).length - 1);
    expect(alternatives).not.toEqual(sourceAlternatives(recipe));
    expect(quantities).toMatchObject({ butter: ['15 g ', '20 g '], '20 g margarine': [] });
    expect(readAmounts(quantities)).not.toEqual(sourceAmounts(recipe));
  });

  // #70: the structured data formats the shopping list for buying, as the
  // recipe-wide list of the page does, so a compound amount keeps the units
  // the page shows (`1 cup + 2 tbsp`) instead of being worked out into one
  // (`18 tbsp butter`). Since Gram 1.6.4 that recomposition stays within the
  // recipe language's units (a French `4 c. à s.` is not turned into cups).
  it('publishes a compound amount in the units the page shows', async () => {
    const published = jsonLdOf(await page('recettes/measures')).recipeIngredient ?? [];
    const shown = visibleQuantities(await page('natif/measures'), 'native', '.by-recipe');

    expect(shown.butter).toEqual(['1 cup + 2 tbsp']);
    expect(published).toContain('1 cup + 2 tbsp butter');
  });
});
