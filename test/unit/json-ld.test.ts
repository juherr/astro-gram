// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { join } from 'node:path';
import { formatUsageQuantity } from '@gram-lang/renderer';
import { describe, expect, it } from 'vitest';
import { compileGramFile, type GramRecipeData } from '../../src/compile.ts';
import {
  dateIssues,
  durationIssues,
  recipeToJsonLd,
  richResultGaps,
  serializeJsonLd,
  type RecipeJsonLdOptions,
} from '../../src/json-ld.ts';
import { ingredientGroups, localeLowerCase, rendererStrings, resolveLang } from '../../src/view.ts';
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
    const sections = jsonLd.recipeInstructions as {
      '@type': string;
      name: string;
      itemListElement: { text: string }[];
    }[];

    expect(sections.map((s) => [s['@type'], s.name])).toEqual([
      ['HowToSection', 'Pâte à brownie'],
      ['HowToSection', 'Pâte à cookie'],
      ['HowToSection', 'Montage'],
      ['HowToSection', 'Cuisson'],
    ]);
    expect(sections[0]?.itemListElement[0]).toEqual({
      '@type': 'HowToStep',
      text: 'Fondre chocolat noir avec beurre.',
    });
    expect(sections[2]?.itemListElement[0]?.text).toBe('Préchauffer Le four à 180 °C.');
    expect(sections[3]?.itemListElement.map((s) => s.text)).toEqual([
      "Cuire 25 min, jusqu'à ce que le dessus soit doré.",
      'Refroidir 1 h avant de découper.',
    ]);
  });

  it('writes an alternative in a step as its options joined with the localized or, never as "alternative" (#74)', async () => {
    const steps = (recipe: GramRecipeData) => JSON.stringify(recipeToJsonLd(recipe).recipeInstructions);
    const kitchenSink = await load(join(fixturesDir, 'components'), 'kitchen-sink.gram');
    const french = await load(join(fixturesDir, 'alternatives'), 'alternatives-fr.gram');
    const cookware = await load(join(fixturesDir, 'alternatives'), 'cookware.gram');

    expect(steps(kitchenSink)).toContain('Knead butter or margarine into the bowl');
    expect(steps(french)).toContain('beurre ou margarine');
    expect(steps(cookware)).toContain('Heat oil in a pan or pot.');
    expect(steps(kitchenSink) + steps(french) + steps(cookware)).not.toMatch(/\balternative\b/);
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

describe('recipeToJsonLd publication options', () => {
  it('publishes the description and author the site supplies over the frontmatter', async () => {
    const jsonLd = recipeToJsonLd(await load(recipesDir, 'brookie.gram'), {
      description: 'Le brookie du blog.',
      author: 'Sugar Baby',
    });

    expect(jsonLd.description).toBe('Le brookie du blog.');
    expect(jsonLd.author).toEqual([{ '@type': 'Person', name: 'Sugar Baby' }]);
  });

  it('publishes several authors in order, and leaves out an empty description or author', async () => {
    const recipe = await load(recipesDir, 'brookie.gram');

    expect(recipeToJsonLd(recipe, { author: ['Ana', 'Ben'] }).author).toEqual([
      { '@type': 'Person', name: 'Ana' },
      { '@type': 'Person', name: 'Ben' },
    ]);
    const empty = recipeToJsonLd(recipe, { description: '', author: [] });
    expect(empty).not.toHaveProperty('description');
    expect(empty).not.toHaveProperty('author');
    expect(recipeToJsonLd(recipe, { author: '' })).not.toHaveProperty('author');
  });

  it('links every step to its GramSteps id, counted across sections, given the page url and idPrefix', async () => {
    const jsonLd = recipeToJsonLd(await load(recipesDir, 'brookie.gram'), {
      url: 'https://example.com/brookie/#top',
      stepIdPrefix: 'brookie',
    });
    const sections = jsonLd.recipeInstructions as { itemListElement: { url: string }[] }[];
    const urls = sections.flatMap((section) => section.itemListElement.map((step) => step.url));

    expect(urls.length).toBeGreaterThan(4);
    expect(urls).toEqual(urls.map((_, i) => `https://example.com/brookie/#brookie-step-${i + 1}`));
  });

  it('builds step urls with the URL API: the page fragment replaced, the path and query kept, encoded', async () => {
    const recipe = await load(recipesDir, 'salade-minute.gram');
    const first = (url: string) =>
      (recipeToJsonLd(recipe, { url, stepIdPrefix: 'salade_1' }).recipeInstructions as { url: string }[])[0]?.url;

    expect(first('https://example.com/salade/?v=1#top')).toBe('https://example.com/salade/?v=1#salade_1-step-1');
    expect(first('https://example.com/caf%C3%A9 au lait/')).toBe(
      'https://example.com/caf%C3%A9%20au%20lait/#salade_1-step-1',
    );
    expect(first('https://example.com/crème/')).toBe('https://example.com/cr%C3%A8me/#salade_1-step-1');
  });

  it.each([
    ['a percent sign', 'r%20'],
    ['a space', 'r 1'],
    ['a hash', 'r#1'],
    ['a quote', 'r"1'],
    ['a leading digit', '1r'],
    ['an empty string', ''],
    ['a non-ASCII letter', 'crème'],
  ])('refuses a stepIdPrefix with %s', async (_, stepIdPrefix) => {
    const recipe = await load(recipesDir, 'salade-minute.gram');

    expect(() => recipeToJsonLd(recipe, { url: 'https://example.com/salade/', stepIdPrefix })).toThrow(
      /^ASTRO_GRAM_INVALID_STEP_URL: stepIdPrefix/,
    );
  });

  it.each([
    ['a relative url', '/salade/'],
    ['a url without a scheme', 'example.com/salade/'],
    ['a javascript url', 'javascript:alert(1)'],
    ['a file url', 'file:///salade/'],
    ['an https url without a host', 'https://'],
  ])('refuses step urls on %s', async (_, url) => {
    const recipe = await load(recipesDir, 'salade-minute.gram');

    expect(() => recipeToJsonLd(recipe, { url, stepIdPrefix: 'salade' })).toThrow(/^ASTRO_GRAM_INVALID_STEP_URL: url/);
  });

  it('gives steps no url without both the page url and the idPrefix', async () => {
    const recipe = await load(recipesDir, 'salade-minute.gram');
    const stepUrls = (options: RecipeJsonLdOptions) =>
      JSON.stringify(recipeToJsonLd(recipe, options).recipeInstructions).includes('"url"');

    expect(stepUrls({ url: 'https://example.com/salade/' })).toBe(false);
    expect(stepUrls({ stepIdPrefix: 'salade' })).toBe(false);
    expect(stepUrls({ url: 'https://example.com/salade/', stepIdPrefix: 'salade' })).toBe(true);
  });
});

describe('recipeToJsonLd optional ingredients', () => {
  const dir = join(fixturesDir, 'optional');

  it('marks an optional ingredient with the localized label, as GramIngredients does', async () => {
    // A mention marked `@?` in every one of its mentions, a bare one, one in
    // two sections, one in incompatible units (two shopping entries).
    expect(recipeToJsonLd(await load(dir, 'options.gram')).recipeIngredient).toEqual([
      '100 g sucre',
      '1 gousse vanille (optionnel)',
      'sel (optionnel)',
      '30 g beurre',
      '60 g farine (optionnel)',
      '1 c. à s. farine (optionnel)',
      '2 c. à c. zeste (optionnel)',
    ]);
  });

  it('keeps an ingredient required when one of its mentions is, a module included', async () => {
    // `sugar` is optional in the recipe and required in the imported module;
    // `zest` is optional in both. A compound amount keeps the units the page
    // shows (#70).
    expect(recipeToJsonLd(await load(dir, 'extras.gram')).recipeIngredient).toEqual([
      '2 tsp zest (optional)',
      '15 g sugar',
      '200 g flour',
      '50-75 g nuts (optional)',
      '1 cup + 2 tbsp butter (optional)',
    ]);
  });

  it('marks preparations, composites and alternatives as GramIngredients does', async () => {
    // `flour` is required sifted and optional toasted; the composite `lemon` is required once.
    expect(recipeToJsonLd(await load(dir, 'preparations.gram')).recipeIngredient).toEqual([
      '170 g flour',
      '30 g nuts (optional)',
      '2 lemon',
      '10 g butter (optional) or 10 g margarine (optional)',
    ]);
  });

  it('buys the parent of an optional composite as GramIngredients does, without a marker', async () => {
    expect(recipeToJsonLd(await load(dir, 'composite.gram')).recipeIngredient).toEqual(['50 g sugar', '3 lemon']);
  });

  it("labels in the loader's default language a recipe without a language of its own", async () => {
    const recipe = await load(dir, 'untagged.gram');

    expect(recipeToJsonLd(recipe).recipeIngredient).toEqual(['salt (optional)', 'pepper']);
    expect(recipeToJsonLd({ ...recipe, astroGram: { lang: 'fr' } }).recipeIngredient).toEqual([
      'salt (optionnel)',
      'pepper',
    ]);
  });
});

describe('recipeToJsonLd ingredient alternatives', () => {
  const dir = join(fixturesDir, 'alternatives');

  it('publishes an alternative as one entry, as GramIngredients shows it, never as "alternative"', async () => {
    const recipeIngredient = recipeToJsonLd(
      await load(join(fixturesDir, 'components'), 'kitchen-sink.gram'),
    ).recipeIngredient;

    expect(recipeIngredient).toEqual([
      '600 g flour',
      '1 tsp salt (optional)',
      '300 ml water',
      '3 eggs',
      '7 g yeast',
      '20 g butter or 20 g margarine',
    ]);
    expect(recipeIngredient).not.toContain('alternative');
  });

  it('keeps each option with its own quantity, unit and marker, in shopping-list order', async () => {
    // `@butter{10 g}` alone is a standard entry; the two butter|margarine
    // groups stay two entries; options without quantity get none.
    expect(recipeToJsonLd(await load(dir, 'alternatives.gram')).recipeIngredient).toEqual([
      '200 g flour',
      '10 g butter',
      '20 g butter or 20 g margarine',
      '250 ml milk or 200 ml soy milk',
      '50 g sugar or 2 tbsp honey',
      'salt or pepper',
      '100 ml cream or 150 g yogurt or 120 ml buttermilk (optional)',
      '30 g nuts (optional) or 20 g seeds (optional)',
      '5 g butter or 5 g margarine',
    ]);
  });

  it("joins the options with Gram's localized or, in the language of the optional marker", async () => {
    const recipe = await load(dir, 'alternatives-fr.gram');

    expect(recipeToJsonLd(recipe).recipeIngredient).toEqual([
      '200 g farine',
      '20 g beurre ou 20 g margarine',
      '30 g noix (optionnel) ou 20 g graines',
    ]);
  });

  it('publishes an alternative written in an imported @use module', async () => {
    expect(recipeToJsonLd(await load(dir, 'modular.gram')).recipeIngredient).toEqual([
      '200 g flour',
      '30 g honey or 30 g maple syrup',
    ]);
  });

  it('reads like the recipe-wide GramIngredients alternative, options in order', async () => {
    // Plain JSON-LD entries and the component may legitimately differ on
    // compound amounts (#70: JSON-LD keeps the author's units, the component
    // formats for buying); these fixtures use simple amounts, where both
    // sides must read the same.
    for (const [file, fixtureDir] of [
      ['alternatives.gram', dir],
      ['alternatives-fr.gram', dir],
      ['modular.gram', dir],
      ['kitchen-sink.gram', join(fixturesDir, 'components')],
    ] as const) {
      const recipe = await load(fixtureDir, file);
      const lang = resolveLang(recipe);
      const { or, optional } = rendererStrings(lang);
      const marker = `(${localeLowerCase(optional, lang)})`;
      const shown = ingredientGroups(recipe, { group: 'recipe', lang })
        .flatMap((group) => group.items)
        .filter((item) => item.kind === 'alternative')
        .map((item) =>
          (item.options ?? [])
            .map((o) => [o.quantity, o.name, o.optional && marker].filter(Boolean).join(' '))
            .join(` ${or} `),
        );
      const published = (recipeToJsonLd(recipe).recipeIngredient as string[]).slice(-shown.length);

      expect(shown.length, file).toBeGreaterThan(0);
      expect(published, file).toEqual(shown);
    }
  });
});

describe('recipeToJsonLd names that Object.prototype also holds (#112)', () => {
  const dir = join(fixturesDir, 'prototype-names');
  const steps = (jsonLd: ReturnType<typeof recipeToJsonLd>) =>
    (jsonLd.recipeInstructions as { '@type': string; text?: string; itemListElement?: { text: string }[] }[]).flatMap(
      (entry) => (entry.itemListElement ?? [entry]).map((step) => step.text),
    );

  it('names tools called `constructor`, `toString`, `__proto__` or `hasOwnProperty` as written', async () => {
    const jsonLd = recipeToJsonLd(await load(dir, 'cookware.gram'));

    expect(steps(jsonLd)).toEqual([
      'Put flour in the constructor, the toString, the __proto__, the hasOwnProperty and the bowl.',
    ]);
    expect(jsonLd.recipeIngredient).toEqual(['100 g flour']);
  });

  it('publishes ingredients called like Object.prototype properties as written', async () => {
    const jsonLd = recipeToJsonLd(await load(dir, 'ingredients.gram'));

    expect(steps(jsonLd)).toEqual(['Mix constructor, toString, __proto__, hasOwnProperty and flour in the bowl.']);
    expect(jsonLd.recipeIngredient).toEqual([
      '1 g constructor',
      '2 g toString',
      '3 g __proto__',
      '4 g hasOwnProperty',
      '100 g flour',
    ]);
  });

  it('falls back on the token itself when the registry has no own entry', () => {
    const recipe = {
      meta: {},
      registry: { ingredients: {}, cookware: {} },
      sections: [
        {
          title: null,
          ingredients: [],
          cookware: [],
          steps: [{ type: 'step', content: ['Use ', { id: 'constructor' }] }],
        },
      ],
      shopping_list: [],
    } as unknown as GramRecipeData;

    expect(steps(recipeToJsonLd(recipe))).toEqual(['Use constructor']);
  });
});

describe('recipeToJsonLd failures', () => {
  it('names a recipe without a title by its slug, else "untitled"', () => {
    const broken = (extra: Record<string, unknown>) =>
      ({
        ...extra,
        meta: {},
        registry: { ingredients: {}, cookware: {} },
        sections: [{ title: null, ingredients: [], steps: [{ type: 'step', content: [{ id: 'pan' }] }] }],
        shopping_list: [],
      }) as unknown as GramRecipeData;

    expect(() => recipeToJsonLd(broken({ slug: 'broken-slug' }))).toThrow(/on recipe "broken-slug"/);
    expect(() => recipeToJsonLd(broken({}))).toThrow(/on recipe "untitled"/);
  });

  it('lets an error that is not about an option through unchanged', () => {
    const boom = new Error('boom');
    const recipe = {
      get meta() {
        throw boom;
      },
    } as unknown as GramRecipeData;

    expect(() => recipeToJsonLd(recipe)).toThrow(boom);
  });

  it('fails with a GramRenderError when a Gram helper cannot read the model', () => {
    // A section without its `cookware` list: Gram's `tokenKind` throws on it.
    const recipe = {
      title: 'Broken',
      meta: {},
      registry: { ingredients: {}, cookware: {} },
      sections: [{ title: null, ingredients: [], steps: [{ type: 'step', content: ['Use ', { id: 'pan' }] }] }],
      shopping_list: [],
    } as unknown as GramRecipeData;

    expect(() => recipeToJsonLd(recipe)).toThrow(
      expect.objectContaining({
        code: 'ASTRO_GRAM_RENDER_ERROR',
        message: expect.stringMatching(/^ASTRO_GRAM_RENDER_ERROR: exportSchemaOrgRecipe failed on recipe "Broken"/),
      }),
    );
  });
});

describe('recipeToJsonLd mention aliases (#114)', () => {
  const dir = join(fixturesDir, 'mention-aliases');
  const steps = (jsonLd: ReturnType<typeof recipeToJsonLd>) =>
    (jsonLd.recipeInstructions as { text: string }[]).map((step) => step.text);

  it('shows an aliased ingredient by its alias, as GramSteps does, in a definition and a reference', async () => {
    const jsonLd = recipeToJsonLd(await load(dir, 'alias.gram'));

    expect(steps(jsonLd)).toEqual(['Beat the egg.', 'Brush with the beaten egg.']);
    expect(jsonLd.recipeIngredient).toEqual(['1 eggs']);
  });

  it('shows each mention by its own alias, cookware, alternatives and optional mentions included', async () => {
    const jsonLd = recipeToJsonLd(await load(dir, 'mixed.gram'));

    expect(steps(jsonLd)).toEqual([
      'Crack eggs and add the flour.',
      'Whisk one egg, then the other yolk.',
      'Heat the skillet and melt beurre or margarine.',
      'Add the parsley if you like, and bake 10 min.',
    ]);
    expect(jsonLd.recipeIngredient).toEqual([
      '2 eggs',
      '100 g flour',
      '1 tbsp herbs (optional)',
      '10 g butter or 10 g margarine',
    ]);
  });

  it('falls back on the registry name when the alias is empty', () => {
    const recipe = {
      meta: {},
      registry: { ingredients: { eggs: { name: 'eggs' } }, cookware: {} },
      sections: [
        {
          title: null,
          ingredients: [],
          cookware: [],
          steps: [{ type: 'step', content: ['Beat the ', { id: 'eggs', alias: '' }] }],
        },
      ],
      shopping_list: [],
    } as unknown as GramRecipeData;

    expect(steps(recipeToJsonLd(recipe))).toEqual(['Beat the eggs']);
  });
});

describe('recipeToJsonLd quantity language', () => {
  const dir = join(fixturesDir, 'json-ld-locale');
  const french = [
    '1,5 dl cream (optionnel)',
    '3/4 l milk',
    '1/2 cup sugar',
    '50-75 g nuts (optionnel)',
    '20 g butter ou 1,5 dl margarine',
  ];
  const english = [
    '1.5 dl cream (optional)',
    '3/4 l milk',
    '1/2 cup sugar',
    '50-75 g nuts (optional)',
    '20 g butter or 1.5 dl margarine',
  ];

  it("formats the quantities of a recipe without a language in the loader's default language", async () => {
    const jsonLd = recipeToJsonLd({ ...(await load(dir, 'untagged.gram')), astroGram: { lang: 'fr' } });

    expect(jsonLd.recipeIngredient).toEqual(french);
    expect(jsonLd).not.toHaveProperty('inLanguage');
  });

  it("formats the quantities in the recipe's own language over the loader's default", async () => {
    const en = recipeToJsonLd({ ...(await load(dir, 'en.gram')), astroGram: { lang: 'fr' } });
    const fr = recipeToJsonLd({ ...(await load(dir, 'fr.gram')), astroGram: { lang: 'en' } });

    expect(en.recipeIngredient).toEqual(english);
    expect(en.inLanguage).toBe('en');
    expect(fr.recipeIngredient).toEqual(french);
    expect(fr.inLanguage).toBe('fr');
  });

  it('formats in English the quantities of a recipe with neither a language nor a loader default', async () => {
    const jsonLd = recipeToJsonLd(await load(dir, 'untagged.gram'));

    expect(jsonLd.recipeIngredient).toEqual(english);
    expect(jsonLd).not.toHaveProperty('inLanguage');
  });

  it('formats a raw compiled recipe in English exactly as Gram does without a language', async () => {
    // A recipe compiled outside the loader has no `astroGram`: its quantities,
    // once formatted without a language, are now formatted in `en`. Decimals,
    // fractions, ranges, compound amounts and units must read the same.
    const cases = [
      [dir, 'untagged.gram'],
      [join(fixturesDir, 'optional'), 'extras.gram'],
      [join(fixturesDir, 'optional'), 'units.gram'],
      [join(fixturesDir, 'alternatives'), 'alternatives.gram'],
      [join(fixturesDir, 'components'), 'kitchen-sink.gram'],
    ] as const;
    let compared = 0;
    for (const [fixtureDir, file] of cases) {
      const recipe = await load(fixtureDir, file);
      for (const item of recipe.shopping_list) {
        const options = 'options' in item && Array.isArray(item.options) ? item.options : [item];
        for (const option of options as unknown as Record<string, unknown>[]) {
          expect(formatUsageQuantity(option, { lang: 'en' }), file).toBe(formatUsageQuantity(option));
          compared += 1;
        }
      }
    }
    expect(compared).toBeGreaterThan(20);
  });

  it('keeps French spoon amounts in spoons, added up as the shopping list buys them', async () => {
    // Totals are formatted for buying, like the recipe-wide GramIngredients:
    // since Gram 1.6.4 they stay within the recipe language's units, so
    // `4 c. à s.` is not converted to cups.
    expect(recipeToJsonLd(await load(dir, 'cuilleres.gram')).recipeIngredient).toEqual([
      '4 c. à s. huile',
      '3 c. à s. sucre',
      '1 c. à c. sel',
    ]);
  });

  it('adds up mixed units for buying, as the recipe-wide shopping list does', async () => {
    // Written amounts would read `1/2 kg + 100 g` and `1 cup + 2 tbsp`: the
    // buying format adds them up, so this fails if `buying: true` is dropped,
    // unlike the English `extras.gram` with Gram 1.7.0 (#70). A French recipe
    // totals the compound amount in tablespoons, as its recipe-wide list does.
    expect(recipeToJsonLd(await load(dir, 'beurre.gram')).recipeIngredient).toEqual(['600 g farine', '18 tbsp beurre']);
  });

  it('reads like the recipe-wide GramIngredients, in the language the component resolves', async () => {
    for (const [file, lang] of [
      ['beurre.gram', undefined],
      ['cuilleres.gram', undefined],
      ['untagged.gram', 'fr'],
      ['untagged.gram', undefined],
      ['en.gram', 'fr'],
      ['fr.gram', 'en'],
    ] as const) {
      const compiled = await load(dir, file);
      const recipe = lang ? { ...compiled, astroGram: { lang } } : compiled;
      const ui = resolveLang(recipe);
      const { or, optional } = rendererStrings(ui);
      const marker = `(${localeLowerCase(optional, ui)})`;
      const entry = (item: { quantity: string; name: string; optional: boolean }) =>
        [item.quantity, item.name, item.optional && marker].filter(Boolean).join(' ');
      const shown = ingredientGroups(recipe, { group: 'recipe', lang: ui })
        .flatMap((group) => group.items)
        .map((item) => (item.kind === 'alternative' ? (item.options ?? []).map(entry).join(` ${or} `) : entry(item)));

      expect(recipeToJsonLd(recipe).recipeIngredient, `${file} under ${lang}`).toEqual(shown);
    }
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
    const seconds = recipeToJsonLd(await withMeta({ total_time: '5\'30"' }));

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

describe('recipeToJsonLd vocabulary', () => {
  /**
   * Every Schema.org property recipeToJsonLd can emit. A new one needs a
   * deliberate edit here, checked against https://schema.org/Recipe.
   */
  const VOCABULARY = [
    '@context',
    '@type',
    'name',
    'description',
    'image',
    'url',
    'inLanguage',
    'author',
    'datePublished',
    'dateModified',
    'keywords',
    'recipeCategory',
    'recipeCuisine',
    'isBasedOn',
    'recipeYield',
    'prepTime',
    'cookTime',
    'totalTime',
    'recipeIngredient',
    'recipeInstructions',
  ].sort();

  it('emits every known property for a recipe and options that fill them all', async () => {
    const recipe = await load(recipesDir, 'brookie.gram');
    const full = {
      ...recipe,
      meta: {
        ...recipe.meta,
        cuisine: 'française',
        source: 'https://example.com/source',
        prep_time: '20 min',
        cook_time: '25 min',
        total_time: '2 h',
      },
    };

    const jsonLd = recipeToJsonLd(full, {
      url: 'https://example.com/recettes/brookie/',
      image: 'https://example.com/brookie.jpg',
      datePublished: '2026-12-06',
      dateModified: new Date(Date.UTC(2026, 11, 7)),
      durations: 'computed',
    });

    expect(Object.keys(jsonLd).sort()).toEqual(VOCABULARY);
  });

  it('emits only known properties for a sparse recipe', async () => {
    const keys = Object.keys(recipeToJsonLd(await load(recipesDir, 'salade-minute.gram')));

    expect(keys.filter((key) => !VOCABULARY.includes(key))).toEqual([]);
  });
});

describe('recipeToJsonLd dates', () => {
  const salade = () => load(recipesDir, 'salade-minute.gram');

  it.each([
    ['a calendar date', '2026-12-06'],
    ['a date-time with seconds and a fraction', '2026-12-06T08:30:15.250Z'],
    ['a UTC date-time', '2026-12-06T08:30:00Z'],
    ['a date-time with an offset', '2026-12-06T08:30:00+01:00'],
    ['a leap day', '2024-02-29'],
  ])('publishes %s as written', async (_, date) => {
    const jsonLd = recipeToJsonLd(await salade(), { datePublished: date, dateModified: date });

    expect(jsonLd).toMatchObject({ datePublished: date, dateModified: date });
  });

  it('publishes a Date as an ISO 8601 date-time', async () => {
    const jsonLd = recipeToJsonLd(await salade(), {
      datePublished: new Date(Date.UTC(2026, 11, 6, 8, 30)),
      dateModified: new Date('2026-12-07T10:00:00+01:00'),
    });

    expect(jsonLd).toMatchObject({
      datePublished: '2026-12-06T08:30:00.000Z',
      dateModified: '2026-12-07T09:00:00.000Z',
    });
  });

  it('leaves an empty date out, like any empty option', async () => {
    const jsonLd = recipeToJsonLd(await salade(), { datePublished: '', dateModified: '' });

    expect(jsonLd).not.toHaveProperty('datePublished');
    expect(jsonLd).not.toHaveProperty('dateModified');
  });

  const dated = async (meta: Record<string, string>) => {
    const recipe = await salade();
    return { ...recipe, meta: { ...recipe.meta, ...meta } };
  };

  it('publishes the frontmatter `published` and `updated` dates by default', async () => {
    const jsonLd = recipeToJsonLd(await dated({ published: '2026-12-06T08:30:00Z', updated: '2026-12-07' }));

    expect(jsonLd).toMatchObject({ datePublished: '2026-12-06T08:30:00Z', dateModified: '2026-12-07' });
  });

  it('prefers the options to the frontmatter dates', async () => {
    const jsonLd = recipeToJsonLd(await dated({ published: '2026-12-06', updated: '2026-12-07' }), {
      datePublished: '2026-01-01',
      dateModified: new Date(Date.UTC(2026, 0, 2)),
    });

    expect(jsonLd).toMatchObject({ datePublished: '2026-01-01', dateModified: '2026-01-02T00:00:00.000Z' });
  });

  it('leaves the frontmatter dates out when an option is an empty string', async () => {
    const jsonLd = recipeToJsonLd(await dated({ published: '2026-12-06', updated: '2026-12-07' }), {
      datePublished: '',
      dateModified: '',
    });

    expect(jsonLd).not.toHaveProperty('datePublished');
    expect(jsonLd).not.toHaveProperty('dateModified');
  });

  it('leaves out, without throwing, frontmatter date-times without a zone, and lists them in dateIssues (#220)', async () => {
    const recipe = await dated({ published: '2026-12-06T08:30:00', updated: '2026-12-07T10:00' });

    expect(recipeToJsonLd(recipe)).not.toHaveProperty('datePublished');
    expect(recipeToJsonLd(recipe)).not.toHaveProperty('dateModified');
    expect(dateIssues(recipe)).toEqual([
      { key: 'published', value: '2026-12-06T08:30:00', reason: 'noTimeZone' },
      { key: 'updated', value: '2026-12-07T10:00', reason: 'noTimeZone' },
    ]);
  });

  it('lists an offset outside -12:00 to +14:00 apart from a missing zone', async () => {
    const recipe = await dated({ published: '2026-12-06T08:30:00-13:00', updated: '2026-12-07T10:00:00+14:30' });

    expect(recipeToJsonLd(recipe)).not.toHaveProperty('datePublished');
    expect(dateIssues(recipe)).toEqual([
      { key: 'published', value: '2026-12-06T08:30:00-13:00', reason: 'offsetOutOfRange' },
      { key: 'updated', value: '2026-12-07T10:00:00+14:30', reason: 'offsetOutOfRange' },
    ]);
  });

  it('lists no dateIssues for dates, zoned date-times or dates that are not ISO 8601', async () => {
    expect(dateIssues(await dated({ published: '2026-12-06', updated: '2026-12-07T10:00:00+01:00' }))).toEqual([]);
    expect(dateIssues(await dated({ published: '2026-12-06T08:30:00Z', updated: '6 décembre 2026' }))).toEqual([]);
  });

  it('leaves out, without throwing, frontmatter dates that are not ISO 8601', async () => {
    const jsonLd = recipeToJsonLd(await dated({ published: '6 décembre 2026', updated: '2026-02-30' }));

    expect(jsonLd).not.toHaveProperty('datePublished');
    expect(jsonLd).not.toHaveProperty('dateModified');
  });

  it.each([
    ['a written-out date', 'Dec 6 2026'],
    ['slashes', '2026/12/06'],
    ['a day-first date', '06-12-2026'],
    ['a date that does not exist', '2026-02-30'],
    ['a non-leap February 29', '2025-02-29'],
    ['month 13', '2026-13-01'],
    ['day zero', '2026-12-00'],
    ['hour 24', '2026-12-06T24:00'],
    ['minute 60', '2026-12-06T08:60'],
    ['an offset without a colon', '2026-12-06T08:30+0100'],
    ['an offset beyond 23 hours', '2026-12-06T08:30+24:00'],
    ['a time without a date', 'T08:30'],
    ['surrounding spaces', ' 2026-12-06'],
    // A date-time names an instant only with its zone (#220).
    ['a date-time without a zone', '2026-12-06T08:30'],
    ['a date-time with seconds and no zone', '2026-12-06T08:30:15.250'],
  ])('refuses %s', async (_, date) => {
    const recipe = await salade();
    const quoted = date.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    expect(() => recipeToJsonLd(recipe, { datePublished: date })).toThrow(
      new RegExp(`ASTRO_GRAM_INVALID_DATE: datePublished "${quoted}" is not an ISO 8601 date`),
    );
    expect(() => recipeToJsonLd(recipe, { dateModified: date })).toThrow(/dateModified "/);
  });

  it('refuses an invalid Date', async () => {
    const recipe = await salade();

    expect(() => recipeToJsonLd(recipe, { dateModified: new Date('not a date') })).toThrow(
      /ASTRO_GRAM_INVALID_DATE: dateModified "Invalid Date" is not a valid date/,
    );
  });

  it('gives the error the ASTRO_GRAM_INVALID_DATE code', async () => {
    const recipe = await salade();

    expect(() => recipeToJsonLd(recipe, { datePublished: '2026/12/06' })).toThrow(
      expect.objectContaining({ code: 'ASTRO_GRAM_INVALID_DATE' }),
    );
  });
});

describe('durationIssues', () => {
  it('lists the authored durations left out of the structured data', async () => {
    const recipe = await load(recipesDir, 'salade-minute.gram');

    expect(durationIssues(recipe)).toEqual([]);
    expect(durationIssues({ ...recipe, meta: { prep_time: '20 min', total_time: '1h75', portions: 'x' } })).toEqual([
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

describe('recipeToJsonLd intermediate preparation declarations', () => {
  it('leaves a declaration out of the step text, with no trailing or doubled space', async () => {
    const jsonLd = recipeToJsonLd(await load(join(fixturesDir, 'declarations'), 'declarations.gram'));

    expect((jsonLd.recipeInstructions as { text: string }[]).map((step) => step.text)).toEqual([
      'Cuire à blanc 25 min à 180 °C.',
      'Étaler pâte puis réserver.',
    ]);
  });
});
