import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileGramFile } from '../../src/compile.ts';
import { recipeToJsonLd, richResultGaps, serializeJsonLd } from '../../src/json-ld.ts';
import { fixturesDir, recipesDir } from '../helpers.ts';

const load = async (dir: string, file: string) => (await compileGramFile(join(dir, file), { root: dir })).recipe;

describe('recipeToJsonLd', () => {
  it('maps native Gram metadata to Schema.org Recipe', async () => {
    const jsonLd = recipeToJsonLd(await load(recipesDir, 'brookie.gram'), {
      url: 'https://example.com/recettes/brookie/',
      image: 'https://example.com/brookie.jpg',
    });

    expect(jsonLd).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'Recipe',
      name: 'Brookie',
      description: "Un brownie surmonté d'une pâte à cookie, cuits ensemble.",
      author: [{ '@type': 'Person', name: 'Équipe astro-gram' }],
      keywords: 'dessert, chocolat',
      recipeCategory: 'Dessert',
      recipeYield: ['12', 'un moule de 20x30 cm'],
      inLanguage: 'fr',
      url: 'https://example.com/recettes/brookie/',
      image: ['https://example.com/brookie.jpg'],
    });
    expect(jsonLd.recipeIngredient).toContain('200 g chocolat noir');
    expect(jsonLd.recipeIngredient).toContain('3 œufs');
  });

  it('groups instructions by section, in order, as plain text', async () => {
    const jsonLd = recipeToJsonLd(await load(recipesDir, 'brookie.gram'));
    const sections = jsonLd.recipeInstructions as { '@type': string; name: string; itemListElement: { text: string }[] }[];

    expect(sections.map((s) => [s['@type'], s.name])).toEqual([
      ['HowToSection', 'Pâte à brownie'],
      ['HowToSection', 'Pâte à cookie'],
      ['HowToSection', 'Montage'],
      ['HowToSection', 'Cuisson'],
    ]);
    expect(sections[0]?.itemListElement[0]).toEqual({ '@type': 'HowToStep', text: 'Fondre chocolat noir avec beurre.' });
    expect(sections[2]?.itemListElement[0]?.text).toBe('Préchauffer Le four à 180 °C.');
    expect(sections[3]?.itemListElement.map((s) => s.text)).toEqual([
      "Cuire 25 min, jusqu'à ce que le dessus soit doré.",
      'Refroidir 1 h avant de découper.',
    ]);
  });

  it('uses a flat step list for a recipe without sections', async () => {
    const jsonLd = recipeToJsonLd(await load(recipesDir, 'salade-minute.gram'));

    expect(jsonLd.recipeInstructions).toEqual([
      { '@type': 'HowToStep', text: "Mélanger tomates, concombre et huile d'olive." },
    ]);
  });

  it('publishes portions and makes as written in recipeYield', async () => {
    const recipe = await load(recipesDir, 'salade-minute.gram');
    const jsonLd = recipeToJsonLd({ ...recipe, meta: { ...recipe.meta, portions: '2-3', makes: ' 1 saladier ' } });

    expect(jsonLd.recipeYield).toEqual(['2-3', '1 saladier']);
  });

  it('never invents missing data', async () => {
    const jsonLd = recipeToJsonLd(await load(recipesDir, 'salade-minute.gram'));

    expect(Object.keys(jsonLd).sort()).toEqual(
      ['@context', '@type', 'name', 'recipeIngredient', 'recipeInstructions'].sort(),
    );
  });

  it('does not publish Gram estimated durations by default', async () => {
    const jsonLd = recipeToJsonLd(await load(recipesDir, 'quiche-petits-pois.gram'));

    expect(jsonLd).not.toHaveProperty('prepTime');
    expect(jsonLd).not.toHaveProperty('cookTime');
    expect(jsonLd).not.toHaveProperty('totalTime');
  });
});

describe('richResultGaps', () => {
  it('reports the properties Google requires for recipe rich results', async () => {
    const recipe = await load(recipesDir, 'salade-minute.gram');

    expect(richResultGaps(recipeToJsonLd(recipe))).toEqual(['image']);
    expect(richResultGaps(recipeToJsonLd(recipe, { image: 'https://example.com/s.jpg' }))).toEqual([]);
  });
});

describe('serializeJsonLd', () => {
  it('cannot close the script element or inject markup', async () => {
    const jsonLd = recipeToJsonLd(await load(join(fixturesDir, 'xss'), 'injection.gram'));

    const serialized = serializeJsonLd(jsonLd);

    expect(serialized).not.toMatch(/[<>]/);
    expect(serialized).not.toContain(' ');
    expect(JSON.parse(serialized)).toEqual(jsonLd);
    expect(JSON.parse(serialized).name).toBe('Évasion </script><script>alert(1)</script>');
  });

  it('escapes ampersands and JavaScript line separators', () => {
    const jsonLd = { name: `a & b${String.fromCharCode(0x2028)}c${String.fromCharCode(0x2029)}` };

    const serialized = serializeJsonLd(jsonLd);

    expect(serialized).toBe('{"name":"a \\u0026 b\\u2028c\\u2029"}');
    expect(JSON.parse(serialized)).toEqual(jsonLd);
  });
});
