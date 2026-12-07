// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { build } from 'astro';
import { JSDOM } from 'jsdom';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { compileGramFile } from '../../src/compile.ts';
import { localeLowerCase, rendererStrings, resolveLang } from '../../src/view.ts';
import { fixturesDir } from '../helpers.ts';
import {
  jsonLdIngredients,
  readAmounts,
  sourceAmounts,
  sourceOptional,
  sourceOptionalEntries,
  visibleOptional,
  visibleOptionalEntries,
  visibleQuantities,
  withoutCounts,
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
 */
const root = join(fixturesDir, 'quantities-site');
const recipesDir = join(root, 'src/content/recipes');
const dist = join(root, 'dist');
const recipeIds = ['mesures', 'measures', 'unites', 'optional'];

const page = (path: string) => readFile(join(dist, path, 'index.html'), 'utf-8');
const jsonLdOf = (html: string) => {
  const script = new JSDOM(html).window.document.querySelector('script[type="application/ld+json"]');
  return JSON.parse(script?.textContent ?? '{}') as { recipeIngredient?: string[] };
};
const compiled = async (id: string) => (await compileGramFile(join(recipesDir, `${id}.gram`), { root: recipesDir })).recipe;
/** The marker `GramIngredients` writes after an optional ingredient, from Gram's own UI strings. */
const optionalMarker = (lang: string) => `(${localeLowerCase(rendererStrings(lang).optional, lang)})`;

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
      pages.map(async (path) => new JSDOM(await page(path)).window.document.querySelectorAll('script[type="application/ld+json"]').length),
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

    it.each(lists)('publishes the quantities and units the compiled recipe gives, as shown on %s', async (_, path, kind, scope) => {
      const recipe = await compiled(id);
      const source = sourceAmounts(recipe);
      const ingredients = jsonLdOf(await page(`recettes/${id}`)).recipeIngredient ?? [];
      const { quantities } = jsonLdIngredients(ingredients, Object.keys(source), optionalMarker(resolveLang(recipe)));
      const published = readAmounts(quantities);
      const shown = readAmounts(visibleQuantities(await page(path), kind, scope));

      expect(published).toEqual(source);
      expect(shown).toEqual(kind === 'renderer' ? withoutCounts(source) : source);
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
      const { optional } = jsonLdIngredients(ingredients, Object.keys(sourceAmounts(recipe)), optionalMarker(resolveLang(recipe)));

      expect(optional).toEqual(sourceOptionalEntries(recipe));
    });

    it('marks optional in the native shopping list exactly the shopping entries the model does', async () => {
      const recipe = await compiled(id);

      expect(visibleOptionalEntries(await page(`natif/${id}`), '.by-recipe')).toEqual(sourceOptionalEntries(recipe));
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
    expect(sourceOptionalEntries(await compiled('measures'))).toEqual([{ name: 'nuts', amounts: [{ unit: 'g', min: 50, max: 75 }] }]);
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

  // A production mismatch, kept failing on purpose until #70: the structured data
  // formats the shopping list without `buying: true`, so a compound amount is
  // worked out into one unit (`18 tbsp butter`), while every list on the page
  // keeps the form the author wrote (`1 cup + 2 tbsp`). The value is the same,
  // which the parity test above accepts; the authored units are lost.
  // Blocked upstream: a shopping entry keeps no authored terms, and
  // `buying: true` only recomposes the total, which also turns a French
  // `4 cuillères à soupe` into `1/4 cup`.
  it.fails('publishes a compound amount in the units the page shows', async () => {
    const published = jsonLdOf(await page('recettes/measures')).recipeIngredient ?? [];
    const shown = visibleQuantities(await page('natif/measures'), 'native', '.by-recipe');

    expect(shown.butter).toEqual(['1 cup + 2 tbsp']);
    expect(published).toContain('1 cup + 2 tbsp butter');
  });
});
