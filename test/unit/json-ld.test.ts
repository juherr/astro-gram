import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileGramFile } from '../../src/compile.ts';
import { durationIssues, recipeToJsonLd, richResultGaps, serializeJsonLd } from '../../src/json-ld.ts';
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

  it("does not publish the loader's default language as the recipe's", async () => {
    const recipe = await load(recipesDir, 'salade-minute.gram');
    const jsonLd = recipeToJsonLd({ ...recipe, astroGram: { lang: 'fr' } });

    expect(jsonLd).not.toHaveProperty('inLanguage');
  });

  it('does not publish Gram estimated durations by default', async () => {
    const recipe = await load(recipesDir, 'crepes.gram');
    expect(recipe.schedule.totalTime).toBeGreaterThan(0);

    const jsonLd = recipeToJsonLd(recipe);

    expect(jsonLd).not.toHaveProperty('prepTime');
    expect(jsonLd).not.toHaveProperty('cookTime');
    expect(jsonLd).not.toHaveProperty('totalTime');
  });
});

describe('recipeToJsonLd durations', () => {
  const withMeta = async (meta: Record<string, string>) => {
    const recipe = await load(recipesDir, 'salade-minute.gram');
    return { ...recipe, meta: { ...recipe.meta, ...meta } };
  };

  it('publishes authored durations as ISO 8601', async () => {
    const jsonLd = recipeToJsonLd(await withMeta({ prep_time: '20 min', cook_time: '1h30', total_time: '2 h' }));

    expect(jsonLd).toMatchObject({ prepTime: 'PT20M', cookTime: 'PT1H30M', totalTime: 'PT2H' });
  });

  it('writes seconds, and days as hours', async () => {
    const jsonLd = recipeToJsonLd(await withMeta({ total_time: '2 j 1 h 5 min 30 s' }));
    const seconds = recipeToJsonLd(await withMeta({ total_time: "5'30\"" }));

    expect(jsonLd.totalTime).toBe('PT49H5M30S');
    expect(seconds.totalTime).toBe('PT5M30S');
  });

  it('publishes prepTime and cookTime only together', async () => {
    const prepOnly = recipeToJsonLd(await withMeta({ prep_time: '20 min', total_time: '1 h' }));
    const cookOnly = recipeToJsonLd(await withMeta({ cook_time: '20 min' }));

    expect(prepOnly).not.toHaveProperty('prepTime');
    expect(prepOnly.totalTime).toBe('PT1H');
    expect(cookOnly).not.toHaveProperty('cookTime');
  });

  it('publishes the computed total only on request, never prep or cook', async () => {
    const recipe = await load(recipesDir, 'brookie.gram');
    const jsonLd = recipeToJsonLd(recipe, { durations: 'computed' });

    expect(recipe.schedule.totalTime).toBe(115);
    expect(jsonLd.totalTime).toBe('PT1H55M');
    expect(jsonLd).not.toHaveProperty('prepTime');
    expect(jsonLd).not.toHaveProperty('cookTime');
  });

  it('prefers the authored total over the computed one', async () => {
    const jsonLd = recipeToJsonLd(await withMeta({ total_time: '45 min' }), { durations: 'computed' });

    expect(jsonLd.totalTime).toBe('PT45M');
  });

  it('falls back on the computed total when the authored one is unreadable', async () => {
    const recipe = await withMeta({ total_time: 'about an hour' });

    expect(recipeToJsonLd(recipe).totalTime).toBeUndefined();
    expect(recipeToJsonLd(recipe, { durations: 'computed' }).totalTime).toBe(`PT${recipe.schedule.totalTime}M`);
  });
});

describe('durationIssues', () => {
  it('lists the authored durations left out of the structured data', async () => {
    const recipe = await load(recipesDir, 'salade-minute.gram');

    expect(durationIssues(recipe)).toEqual([]);
    expect(
      durationIssues({ ...recipe, meta: { prep_time: '20 min', total_time: '1h75', portions: 'x' } }),
    ).toEqual([
      { key: 'total_time', value: '1h75', reason: 'overflow60' },
      { key: 'prep_time', value: '20 min', reason: 'unpaired' },
    ]);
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
