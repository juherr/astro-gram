// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { join } from 'node:path';
import { toHTML } from '@gram-lang/renderer';
import { describe, expect, it } from 'vitest';
import { GramIngredients } from '../../src/components/index.ts';
import { compileGramFile, type GramRecipeData } from '../../src/compile.ts';
import { fixturesDir } from '../helpers.ts';
import { render } from './render.ts';

const root = join(fixturesDir, 'components');

async function compile(file: string): Promise<GramRecipeData> {
  return (await compileGramFile(join(root, file), { root })).recipe;
}

/** The text of every element carrying `className`, tags stripped. */
function texts(html: string, className: string): string[] {
  const pattern = new RegExp(`<(\\w+)[^>]*class="${className}"[^>]*>([\\s\\S]*?)</\\1>`, 'g');
  return [...html.matchAll(pattern)].map((m) => (m[2] ?? '').replace(/<[^>]+>/g, '').trim());
}

describe('GramIngredients', () => {
  it('lists each section with a heading under a localized block heading, with no script', async () => {
    const html = await render(GramIngredients, { recipe: await compile('kitchen-sink.gram'), idPrefix: 'ks' });

    expect(html).toMatch(/<section class="astro-gram-ingredients">/);
    expect(html).toMatch(/<h2 id="ks-ingredients" class="astro-gram-ingredients-title">Ingredients<\/h2>/);
    expect(texts(html, 'astro-gram-ingredients-group-title')).toEqual(['Dough', 'Bake']);
    expect(texts(html, 'astro-gram-ingredient-name')).toEqual([
      'flour',
      'salt',
      'water',
      'butter',
      'margarine',
      'eggs',
      'yeast',
      'dough',
    ]);
    expect(texts(html, 'astro-gram-ingredient-preparation')).toEqual(['sifted', 'lukewarm']);
    expect(texts(html, 'astro-gram-ingredient-optional')).toEqual(['(optional)']);
    expect(html).toContain('<span class="astro-gram-ingredient-or">or</span>');
    expect(html).not.toContain('<script');
  });

  it('marks an optional composite in each section list, and not its parent in the shopping list', async () => {
    const recipe = (
      await compileGramFile(join(fixturesDir, 'optional/composite.gram'), { root: join(fixturesDir, 'optional') })
    ).recipe;

    const bySection = await render(GramIngredients, { recipe });
    const byRecipe = await render(GramIngredients, { recipe, group: 'recipe' });

    expect(texts(bySection, 'astro-gram-ingredient-optional')).toHaveLength(3);
    expect(texts(byRecipe, 'astro-gram-ingredient-optional')).toEqual([]);
    expect(texts(byRecipe, 'astro-gram-ingredient-name')).toEqual(['sugar', 'lemon']);
  });

  it('lists one section without its title, under a block heading that names the section by id', async () => {
    const recipe = await compile('kitchen-sink.gram');

    const html = await render(GramIngredients, { recipe, idPrefix: 'ks', section: 1 });

    expect(html).toMatch(/<h2 id="ks-ingredients-1" class="astro-gram-ingredients-title">Ingredients<\/h2>/);
    expect(texts(html, 'astro-gram-ingredients-group-title')).toEqual([]);
    expect(texts(html, 'astro-gram-ingredient-name')).toEqual(['dough']);
  });

  it('prints the quantities the official renderer prints in its section lists', async () => {
    const recipe = await compile('kitchen-sink.gram');
    const sections = toHTML(recipe, { lang: 'en' }).match(/<div class="section-ingredients">[\s\S]*?<\/div>/g) ?? [];
    const official = sections
      .flatMap((block) => block.match(/<li class="kit-[a-z]+">[\s\S]*?<\/li>/g) ?? [])
      .map((li) => li.split('<span class="kit-qty">')[1] ?? '')
      .map((qty) => qty.replace(/<[^>]+>/g, '').trim());

    const html = await render(GramIngredients, { recipe });
    const quantities = texts(html, 'astro-gram-ingredient-quantity');

    // The renderer prints no quantity for a unitless count (eggs) and one for
    // an alternative as a whole; this list keeps the count and each option's.
    expect(official.filter(Boolean)).toEqual(['500 g + 100 g', '1 tsp', '300 ml', '20 g', '7 g']);
    expect(quantities).toEqual(['500 g + 100 g', '1 tsp', '300 ml', '20 g', '20 g', '3', '7 g']);
  });

  it('reads as plain text without styles', async () => {
    const html = await render(GramIngredients, { recipe: await compile('kitchen-sink.gram') });

    expect(texts(html, 'astro-gram-ingredient astro-gram-ingredient-[a-z]+')).toEqual([
      '500 g + 100 g flour, sifted',
      '1 tsp salt (optional)',
      '300 ml water, lukewarm',
      '20 g butter or 20 g margarine',
      '3 eggs',
      '7 g yeast',
      'dough',
    ]);
  });

  it('shows the module a composed section comes from', async () => {
    const html = await render(GramIngredients, { recipe: await compile('modular.gram') });

    expect(texts(html, 'astro-gram-ingredients-group-title')).toEqual(['Sauce (Tomato sauce)', 'Pasta']);
    expect(texts(html, 'astro-gram-ingredients-origin')).toEqual(['(Tomato sauce)']);
  });

  it('follows the requested heading level and language', async () => {
    const html = await render(GramIngredients, {
      recipe: await compile('kitchen-sink.gram'),
      lang: 'fr',
      headingLevel: 3,
    });

    expect(html).toMatch(/<h3 [^>]*class="astro-gram-ingredients-title">Ingrédients<\/h3>/);
    expect(html).toMatch(/<h4 [^>]*class="astro-gram-ingredients-group-title">Dough<\/h4>/);
    expect(texts(html, 'astro-gram-ingredient-optional')).toEqual(['(optionnel)']);
  });

  it('escapes the recipe text it prints', async () => {
    const recipe = structuredClone(await compile('kitchen-sink.gram'));
    const flour = recipe.registry.ingredients.flour;
    if (flour) flour.name = '<script>alert(1)</script>';
    const [section] = recipe.sections;
    if (section) section.title = '<img src=x onerror=alert(2)>';
    const html = await render(GramIngredients, { recipe });

    expect(html).not.toContain('<script');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('&lt;img src=x onerror=alert(2)&gt;');
  });

  it('keeps group headings one level below, up to h6', async () => {
    const recipe = await compile('kitchen-sink.gram');
    const at5 = await render(GramIngredients, { recipe, headingLevel: 5 });
    const at6 = await render(GramIngredients, { recipe, headingLevel: 6 });

    expect(at5).toMatch(/<h5 [^>]*class="astro-gram-ingredients-title">/);
    expect(at5).toMatch(/<h6 [^>]*class="astro-gram-ingredients-group-title">Dough<\/h6>/);
    expect(at6).toMatch(/<h6 [^>]*class="astro-gram-ingredients-title">/);
    expect(at6).toMatch(/<h6 [^>]*class="astro-gram-ingredients-group-title">Dough<\/h6>/);
  });

  it('renders with an invalid language tag, from the recipe or the prop', async () => {
    const recipe = structuredClone(await compile('kitchen-sink.gram'));
    recipe.meta = { ...recipe.meta, language: 'fr_FR' } as GramRecipeData['meta'];

    expect(texts(await render(GramIngredients, { recipe }), 'astro-gram-ingredient-optional')).toHaveLength(1);
    expect(texts(await render(GramIngredients, { recipe, lang: '' }), 'astro-gram-ingredient-optional')).toHaveLength(
      1,
    );
  });

  it('lists the recipe-wide shopping list without section headings', async () => {
    const html = await render(GramIngredients, { recipe: await compile('kitchen-sink.gram'), group: 'recipe' });

    expect(texts(html, 'astro-gram-ingredients-group-title')).toEqual([]);
    expect(texts(html, 'astro-gram-ingredient-quantity')).toContain('600 g');
  });

  it('marks a recipe-wide entry optional only when every mention it adds up is, in English and French (#75)', async () => {
    const optionalRoot = join(fixturesDir, 'optional');
    const compileOptional = async (file: string) =>
      (await compileGramFile(join(optionalRoot, file), { root: optionalRoot })).recipe;
    const rowsOf = (html: string) => texts(html, 'astro-gram-ingredient astro-gram-ingredient-[a-z]+');

    expect(
      rowsOf(await render(GramIngredients, { recipe: await compileOptional('mixed.gram'), group: 'recipe' })),
    ).toEqual(['30 g sugar', '75 ml cream (optional)']);
    const fr = rowsOf(
      await render(GramIngredients, { recipe: await compileOptional('options.gram'), group: 'recipe' }),
    );
    expect(fr).toContain('30 g beurre');
    expect(fr).toContain('1 gousse vanille (optionnel)');
  });
});
