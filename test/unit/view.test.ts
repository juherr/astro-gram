// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { join } from 'node:path';
import { formatDuration } from '@gram-lang/renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { compileGramFile, type GramRecipeData } from '../../src/compile.ts';
import { GramRenderError } from '../../src/diagnostics.ts';
import {
  componentIdPrefix,
  domId,
  ingredientGroups,
  localeLowerCase,
  metricLabels,
  metricsView,
  moduleLabel,
  resolveLang,
  stepOrdinal,
  stepOrdinals,
  stepSections,
} from '../../src/view.ts';
import { fixturesDir } from '../helpers.ts';

/** When set, the official `formatUsageQuantity` throws this error, as an incompatible Gram release could. */
const gramFailure = vi.hoisted(() => ({ error: undefined as Error | undefined }));

vi.mock('@gram-lang/renderer', async (importOriginal) => {
  const original = await importOriginal<typeof import('@gram-lang/renderer')>();
  return {
    ...original,
    formatUsageQuantity: (...args: Parameters<typeof original.formatUsageQuantity>) => {
      if (gramFailure.error) throw gramFailure.error;
      return original.formatUsageQuantity(...args);
    },
  };
});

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

  it("falls back on the loader's default language after the recipe language", () => {
    const stored = (language?: string) =>
      ({ meta: { language }, astroGram: { lang: 'fr' } }) as unknown as GramRecipeData;

    expect(resolveLang(stored())).toBe('fr');
    expect(resolveLang(stored('de'))).toBe('de');
    expect(resolveLang(stored(), 'it')).toBe('it');
  });

  it('treats an empty prop as absent', () => {
    expect(resolveLang(recipe('fr'), '')).toBe('fr');
    expect(resolveLang(recipe(), '')).toBe('en');
  });
});

describe('metricLabels', () => {
  it('labels the metrics Gram has no string for, in English or French', () => {
    expect(metricLabels('en')).toEqual({ cookTime: 'Cook time', makes: 'Makes' });
    expect(metricLabels('fr')).toEqual({ cookTime: 'Temps de cuisson', makes: 'Quantité' });
  });

  it('reads the first subtag and falls back to English, as Gram picks its dictionary', () => {
    expect(metricLabels('FR-ca')).toEqual(metricLabels('fr'));
    expect(metricLabels('de')).toEqual(metricLabels('en'));
    expect(metricLabels('')).toEqual(metricLabels('en'));
  });
});

describe('localeLowerCase', () => {
  it('lowercases with the locale rules', () => {
    expect(localeLowerCase('ITALIC', 'tr')).toBe('ıtalıc');
    expect(localeLowerCase('Optionnel', 'fr')).toBe('optionnel');
  });

  it('falls back to the default rules on a tag the runtime rejects', () => {
    expect(localeLowerCase('Optional', 'fr_FR')).toBe('optional');
    expect(localeLowerCase('Optional', '')).toBe('optional');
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

describe('componentIdPrefix', () => {
  const recipe = (id?: string, slug?: string) =>
    ({ slug, ...(id === undefined ? {} : { astroGram: { lang: 'en', id } }) }) as unknown as GramRecipeData;

  it('prefers the entry id over the Gram slug', () => {
    expect(componentIdPrefix(recipe('pain', 'pain-de-campagne'), { component: 'steps', locals: {} })).toBe(
      'astro-gram-pain',
    );
  });

  it('falls back to the Gram slug, then to `recipe`, without an entry id', () => {
    expect(componentIdPrefix(recipe(undefined, 'brioche'), { component: 'steps', locals: {} })).toBe(
      'astro-gram-brioche',
    );
    expect(componentIdPrefix(recipe(), { component: 'steps', locals: {} })).toBe('astro-gram-recipe');
  });

  it('makes a nested entry id safe for an HTML id and a fragment', () => {
    expect(componentIdPrefix(recipe('desserts/tarte aux pommes.v2'), { component: 'steps', locals: {} })).toBe(
      'astro-gram-desserts-tarte-aux-pommes-v2',
    );
  });

  it('suffixes the later instances of a component with the same prefix in one page render', () => {
    const locals = {};
    const prefixes = [1, 2, 3].map(() => componentIdPrefix(recipe('pain'), { component: 'steps', locals }));

    expect(prefixes).toEqual(['astro-gram-pain', 'astro-gram-pain-2', 'astro-gram-pain-3']);
  });

  it('counts per page render, per component type and per prefix', () => {
    const locals = {};
    componentIdPrefix(recipe('pain'), { component: 'steps', locals });

    expect(componentIdPrefix(recipe('pain'), { component: 'steps', locals: {} })).toBe('astro-gram-pain');
    expect(componentIdPrefix(recipe('pain'), { component: 'ingredients', locals })).toBe('astro-gram-pain');
    expect(componentIdPrefix(recipe('brioche'), { component: 'steps', locals })).toBe('astro-gram-brioche');
  });

  it('shares a prefix between the instances of different sections of one recipe', () => {
    const locals = {};
    const steps = (section?: number) => componentIdPrefix(recipe('pain'), { component: 'steps', locals, section });

    expect([steps(0), steps(1)]).toEqual(['astro-gram-pain', 'astro-gram-pain']);
    // A second copy of a section, or the whole recipe after a section, gets the next prefix.
    expect(steps(0)).toBe('astro-gram-pain-2');
    expect(steps()).toBe('astro-gram-pain-3');
  });

  it('never shares a prefix between sections of different recipes whose ids give the same prefix', () => {
    const locals = {};
    const first = componentIdPrefix(recipe('pain/blanc'), { component: 'steps', locals, section: 0 });
    const second = componentIdPrefix(recipe('pain blanc'), { component: 'steps', locals, section: 1 });
    const third = componentIdPrefix(recipe('pain/blanc'), { component: 'steps', locals, section: 1 });

    expect([first, second, third]).toEqual([
      'astro-gram-pain-blanc',
      'astro-gram-pain-blanc-2',
      'astro-gram-pain-blanc',
    ]);
  });

  it('tells recipes without an entry id apart by their object', () => {
    const locals = {};
    const a = recipe(undefined, 'pain');
    const b = recipe(undefined, 'pain');

    expect(componentIdPrefix(a, { component: 'steps', locals, section: 0 })).toBe('astro-gram-pain');
    expect(componentIdPrefix(b, { component: 'steps', locals, section: 1 })).toBe('astro-gram-pain-2');
    expect(componentIdPrefix(a, { component: 'steps', locals, section: 1 })).toBe('astro-gram-pain');
  });

  it('suffixes a section shown after the whole recipe', () => {
    const locals = {};
    const steps = (section?: number) => componentIdPrefix(recipe('pain'), { component: 'steps', locals, section });

    expect([steps(), steps(1)]).toEqual(['astro-gram-pain', 'astro-gram-pain-2']);
  });

  it('gives a composition one prefix free for every component type it names', () => {
    const locals = {};
    componentIdPrefix(recipe('pain'), { component: 'steps', locals, section: 0 });
    componentIdPrefix(recipe('pain'), { component: 'ingredients', locals });

    expect(componentIdPrefix(recipe('pain'), { component: ['metrics', 'ingredients', 'steps'], locals })).toBe(
      'astro-gram-pain-2',
    );
    expect(componentIdPrefix(recipe('pain'), { component: 'metrics', locals })).toBe('astro-gram-pain');
    expect(componentIdPrefix(recipe('pain'), { component: 'steps', locals })).toBe('astro-gram-pain-3');
  });

  it('keeps an explicit idPrefix as given, never suffixed', () => {
    const locals = {};
    const first = componentIdPrefix(recipe('pain'), { component: 'steps', locals, idPrefix: 'mon/pain' });
    const second = componentIdPrefix(recipe('pain'), { component: 'steps', locals, idPrefix: 'mon/pain' });

    expect([first, second]).toEqual(['mon/pain', 'mon/pain']);
    expect(componentIdPrefix(recipe('pain'), { component: 'steps', locals })).toBe('astro-gram-pain');
  });

  it('never hands out a suffixed prefix that another entry has as its default', () => {
    const locals = {};
    const prefixes = ['brookie', 'brookie', 'brookie-2'].map((id) =>
      componentIdPrefix(recipe(id), { component: 'steps', locals }),
    );

    expect(new Set(prefixes).size).toBe(3);
    expect(prefixes.slice(0, 2)).toEqual(['astro-gram-brookie', 'astro-gram-brookie-2']);
  });

  it('suffixes a later instance past a prefix another entry already took', () => {
    const locals = {};
    const prefixes = ['brookie-2', 'brookie', 'brookie'].map((id) =>
      componentIdPrefix(recipe(id), { component: 'steps', locals }),
    );

    expect(new Set(prefixes).size).toBe(3);
    expect(prefixes[0]).toBe('astro-gram-brookie-2');
  });

  it('keeps entries whose ids sanitise to the same prefix apart', () => {
    const locals = {};
    const prefixes = ['desserts/pain', 'desserts-pain'].map((id) =>
      componentIdPrefix(recipe(id), { component: 'steps', locals }),
    );

    expect(prefixes).toEqual(['astro-gram-desserts-pain', 'astro-gram-desserts-pain-2']);
  });

  it('gives a default prefix that an explicit idPrefix already took a suffix', () => {
    const locals = {};
    componentIdPrefix(recipe('pain'), { component: 'steps', locals, idPrefix: 'astro-gram-pain' });

    expect(componentIdPrefix(recipe('pain'), { component: 'steps', locals })).toBe('astro-gram-pain-2');
  });

  it('does not write to the page locals', () => {
    const locals = {};
    componentIdPrefix(recipe('pain'), { component: 'steps', locals });

    expect(Reflect.ownKeys(locals)).toEqual([]);
  });
});

describe('ingredientGroups', () => {
  describe('of one section', () => {
    it('lists only that section, matched by its index in the recipe', async () => {
      const recipe = await compile('kitchen-sink.gram');

      const groups = ingredientGroups(recipe, { group: 'section', lang: 'en', section: 1 });

      expect(groups).toEqual([
        { title: 'Bake', items: [{ kind: 'reference', name: 'dough', quantity: '', optional: false }] },
      ]);
    });

    it('counts a composed section among the sections', async () => {
      const recipe = await compile('modular.gram');

      expect(ingredientGroups(recipe, { group: 'section', lang: 'en', section: 0 }).map((g) => g.title)).toEqual([
        'Sauce',
      ]);
      expect(ingredientGroups(recipe, { group: 'section', lang: 'en', section: 1 }).map((g) => g.title)).toEqual([
        'Pasta',
      ]);
    });

    it('refuses an index outside the recipe and a section of the shopping list', async () => {
      const recipe = await compile('kitchen-sink.gram');

      expect(() => ingredientGroups(recipe, { group: 'section', lang: 'en', section: 2 })).toThrow(
        /section 2.*2 sections/,
      );
      expect(() => ingredientGroups(recipe, { group: 'section', lang: 'en', section: -1 })).toThrow(/section -1/);
      expect(() => ingredientGroups(recipe, { group: 'recipe', lang: 'en', section: 0 })).toThrow(/group "section"/);
    });
  });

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

describe('ingredientGroups optionality (#75)', () => {
  const optionalRoot = join(fixturesDir, 'optional');

  async function compileOptional(file: string): Promise<GramRecipeData> {
    return (await compileGramFile(join(optionalRoot, file), { root: optionalRoot })).recipe;
  }

  /** `[name, quantity, optional]` per item of each group; an alternative lists its options. */
  function rows(recipe: GramRecipeData, group: 'recipe' | 'section', lang = 'en') {
    return ingredientGroups(recipe, { group, lang }).map((g) =>
      g.items.map((item) =>
        item.kind === 'alternative'
          ? (item.options ?? []).map((o) => [o.name, o.quantity, o.optional])
          : [item.name, item.quantity, item.optional],
      ),
    );
  }

  it('marks a recipe-wide entry optional only when every mention it adds up is', async () => {
    const recipe = await compileOptional('mixed.gram');

    expect(rows(recipe, 'recipe')).toEqual([
      [
        ['sugar', '30 g', false],
        ['cream', '75 ml', true],
      ],
    ]);
  });

  it('keeps the marker on an optional ingredient without quantity and on repeated optional mentions', async () => {
    const recipe = await compileOptional('options.gram');

    expect(rows(recipe, 'recipe', 'fr')).toEqual([
      [
        ['sucre', '100 g', false],
        ['vanille', '1 gousse', true],
        ['sel', '', true],
        ['beurre', '30 g', false],
        ['farine', '60 g', true],
        ['farine', '1 c. à s.', true],
        ['zeste', '2 c. à c.', true],
      ],
    ]);
  });

  it('adds up mentions across imported modules', async () => {
    const recipe = await compileOptional('extras.gram');

    expect(rows(recipe, 'recipe')).toEqual([
      [
        ['zest', '2 tsp', true],
        ['sugar', '15 g', false],
        ['flour', '200 g', false],
        ['nuts', '50-75 g', true],
        ['butter', '1 cup + 2 tbsp', true],
      ],
    ]);
  });

  it('adds up mentions across sections', async () => {
    const recipe = await compileOptional('sections.gram');

    expect(rows(recipe, 'recipe')).toEqual([
      [
        ['sugar', '30 g', false],
        ['milk', '150 ml', true],
      ],
    ]);
  });

  it('reads each entry of an ingredient in incompatible units from its own mentions', async () => {
    const recipe = await compileOptional('units.gram');

    expect(rows(recipe, 'recipe')).toEqual([
      [
        ['flour', '60 g', true],
        ['flour', '1 cup', false],
        ['oats', '100 g', false],
        ['oats', '1 cup', true],
        [
          ['butter', '20 g', true],
          ['margarine', '20 g', false],
        ],
      ],
    ]);
  });

  it("reads the marker from Gram's entry, not from the mentions", async () => {
    // astro-gram no longer works the flag out from the mentions (#151): what Gram says is shown.
    const recipe = structuredClone(await compileOptional('mixed.gram'));
    const cream = recipe.shopping_list.find((item) => item.id === 'cream');
    if (!cream || !('modifiers' in cream)) throw new Error('cream has no modifiers');
    cream.modifiers = [];

    expect(rows(recipe, 'recipe')[0]).toContainEqual(['cream', '75 ml', false]);
  });

  it('marks an entry by its own mentions: preparations, composites, alternatives and an unmeasured repeat', async () => {
    const recipe = await compileOptional('preparations.gram');

    expect(rows(recipe, 'recipe')).toEqual([
      [
        ['flour', '170 g', false],
        ['nuts', '30 g', true],
        ['lemon', '2', false],
        [
          ['butter', '10 g', true],
          ['margarine', '10 g', true],
        ],
      ],
    ]);
    // `@?zest{1 tsp}` and `@zest{}` stay two entries (measured, unmeasured): each is read from its own mention.
    expect(rows(recipe, 'section')).toEqual([
      [
        ['flour', '100 g', false],
        ['flour', '50 g + 20 g', true],
        ['zest', '1 tsp', true],
        [
          ['butter', '10 g', true],
          ['margarine', '10 g', true],
        ],
        ['zest', '', false],
        ['nuts', '30 g', true],
      ],
    ]);
  });

  it('marks a composite optional in every section where each of its mentions is, and buys its parent', async () => {
    const recipe = await compileOptional('composite.gram');

    // Each section lists the zest it takes from the lemon, optional as written,
    // the unmeasured `@?zest{}` as an entry of its own.
    expect(rows(recipe, 'section')).toEqual([
      [
        ['zest', '1 tsp', true],
        ['sugar', '50 g', false],
      ],
      [
        ['zest', '2 tsp', true],
        ['zest', '', true],
      ],
    ]);
    // The shopping list buys the parent, once per composite mention. Gram keeps
    // no marker on a parent (its `<@lemon{1}` takes no `?`), so the lemon is required.
    expect(rows(recipe, 'recipe')).toEqual([
      [
        ['sugar', '50 g', false],
        ['lemon', '3', false],
      ],
    ]);
  });

  it('keeps the per-section lists as they were', async () => {
    expect(rows(await compileOptional('sections.gram'), 'section')).toEqual([
      [
        ['sugar', '10 g', true],
        ['milk', '100 ml', true],
      ],
      [
        ['sugar', '20 g', false],
        ['milk', '50 ml', true],
      ],
    ]);
    expect(rows(await compileOptional('options.gram'), 'section', 'fr')).toEqual([
      [
        ['sucre', '100 g', false],
        ['vanille', '1 gousse', true],
        ['sel', '', true],
        ['beurre', '10 g', true],
        ['farine', '60 g', true],
      ],
      [
        ['beurre', '20 g', false],
        ['farine', '1 c. à s.', true],
        ['zeste', '1 c. à c. + 1 c. à c.', true],
      ],
    ]);
  });
});

describe('stepSections', () => {
  it('tells an ingredient from a piece of cookware that shares its id, as Gram does', async () => {
    // `@pan{1}` (bread) beside `#pan` (the tin): the registry cannot tell them apart, the section can.
    const view = stepSections(await compile('same-id.gram'), { lang: 'en' });
    const parts = view.sections[0]?.blocks.flatMap((block) => (block.kind === 'steps' ? block.steps : []))[0]?.parts;
    const kinds = (parts ?? [])
      .filter((part) => part.kind !== 'text')
      .map((part) =>
        part.kind === 'alternative'
          ? `alternative(${part.options.map((option) => option.kind).join(', ')})`
          : part.kind,
      );

    expect(kinds).toEqual([
      'cookware',
      'ingredient',
      'alternative(cookware, cookware)',
      'alternative(ingredient, ingredient)',
    ]);
    expect(parts).toContainEqual(expect.objectContaining({ kind: 'ingredient', name: 'pan', quantity: '1' }));
  });

  it('splits each section into steps and standalone comments, numbered as the renderer numbers them', async () => {
    const view = stepSections(await compile('kitchen-sink.gram'), { lang: 'en' });

    expect(view.sections.map((s) => [s.title, s.output])).toEqual([
      ['Dough', 'dough'],
      ['Bake', undefined],
    ]);
    const [dough, bake] = view.sections;
    expect(dough?.blocks.map((b) => (b.kind === 'comment' ? b.text : b.steps.map((s) => s.number)))).toEqual([
      'A standalone comment before the first step.',
      [1, 2, 3],
    ]);
    expect(bake?.blocks).toMatchObject([
      { kind: 'steps', start: 1, steps: [{ number: 1, action: 'Bake' }, { number: 2 }] },
    ]);
    expect(view.notes).toEqual(['an inline note']);
  });

  it('reads each token with the registry and the official formatters, spaced by joinStepTokens', async () => {
    const view = stepSections(await compile('kitchen-sink.gram'), { lang: 'en' });
    const steps = view.sections.flatMap((s) => s.blocks.flatMap((b) => (b.kind === 'steps' ? b.steps : [])));

    expect(steps[0]?.parts).toEqual([
      { kind: 'ingredient', name: 'flour', quantity: '500 g', preparation: 'sifted', optional: false, space: true },
      { kind: 'text', text: 'with ', space: false },
      { kind: 'ingredient', name: 'salt', quantity: '1 tsp', optional: true, space: true },
      { kind: 'text', text: 'and ', space: false },
      { kind: 'ingredient', name: 'water', quantity: '300 ml', preparation: 'lukewarm', optional: false, space: false },
      { kind: 'note', index: 1, space: false },
    ]);
    expect(steps[1]?.parts[0]).toEqual({
      kind: 'alternative',
      options: [
        { kind: 'ingredient', name: 'butter', quantity: '20 g', optional: false, space: false },
        { kind: 'ingredient', name: 'margarine', quantity: '20 g', optional: false, space: false },
      ],
      space: true,
    });
    expect(steps[1]?.parts[2]).toEqual({ kind: 'cookware', name: 'bowl', space: true });
    expect(steps[1]?.parts[4]).toEqual({
      kind: 'timer',
      text: '10\u00a0min',
      passive: false,
      duration: 'PT10M',
      space: false,
    });
    expect(steps[2]?.results).toEqual(['dough']);
    expect(steps[2]?.parts.at(-1)).toMatchObject({ kind: 'ingredient', name: 'yeast', space: false });
    expect(steps[3]?.parts).toEqual([
      { kind: 'reference', name: 'dough', quantity: '', target: 0, space: true },
      { kind: 'text', text: 'at ', space: false },
      { kind: 'temperature', text: '180 °C', space: true },
      { kind: 'text', text: 'for ', space: false },
      // A range has no single duration: `minutes` is its midpoint.
      { kind: 'timer', text: '25–30\u00a0min', passive: false, space: false },
      { kind: 'text', text: ', until ', space: false },
      { kind: 'checkpoint', state: 'golden', space: false },
      { kind: 'text', text: '.', space: false },
    ]);
    expect(steps[4]?.parts[1]).toEqual({
      kind: 'timer',
      text: '1\u00a0h',
      passive: true,
      duration: 'PT1H',
      space: true,
    });
  });

  it('labels a composed section with its module origin and output', async () => {
    const view = stepSections(await compile('modular.gram'), { lang: 'en' });

    expect(view.sections.map((s) => [s.title, s.origin, s.output])).toEqual([
      ['Sauce', 'Tomato sauce', 'sauce'],
      ['Pasta', undefined, undefined],
    ]);
  });

  it('writes an HTML duration only for a single timer, in whole seconds', () => {
    const recipe = synthetic([
      { type: 'timer', quantity: { type: 'single', value: 1.5, text: '1.5' }, unit: 'min', minutes: 1.5 },
      { type: 'timer', quantity: { type: 'single', value: 26.5, text: '26.5' }, unit: 'h', minutes: 1590 },
    ]);
    const parts = stepSections(recipe, { lang: 'en' }).sections[0]?.blocks[0];

    expect(parts?.kind === 'steps' && parts.steps[0]?.parts.map((p) => p.kind === 'timer' && p.duration)).toEqual([
      'PT1M30S',
      'PT26H30M',
    ]);
  });

  it('falls back to plain text on shapes it does not know, without throwing', () => {
    const recipe = synthetic([
      null,
      { type: 'mystery', value: 'x' },
      { type: 'alternative' },
      { type: 'timer' },
      { id: 'ghost', qty: { weird: true } },
      { type: 'reference' },
      'end',
    ]);

    const view = stepSections(recipe, { lang: 'en' });
    const block = view.sections[0]?.blocks[0];
    const parts = block?.kind === 'steps' ? block.steps[0]?.parts : undefined;

    expect(parts?.map((p) => p.kind)).toEqual(['text', 'text', 'timer', 'ingredient', 'reference', 'text']);
    expect(parts?.[0]).toMatchObject({ kind: 'text', text: 'x' });
    expect(parts?.[3]).toMatchObject({ name: 'ghost' });
    expect(view.sections[0]?.blocks).toHaveLength(1);
  });
});

describe('names that Object.prototype also holds (#112)', () => {
  const prototypeRoot = join(fixturesDir, 'prototype-names');
  const load = async (file: string) =>
    (await compileGramFile(join(prototypeRoot, file), { root: prototypeRoot })).recipe;
  const parts = (recipe: GramRecipeData) =>
    stepSections(recipe, { lang: 'en' }).sections.flatMap((section) =>
      section.blocks.flatMap((block) => (block.kind === 'steps' ? block.steps.flatMap((step) => step.parts) : [])),
    );
  const tokens = (recipe: GramRecipeData) =>
    parts(recipe)
      .filter((part) => part.kind !== 'text')
      .map((part) => ({ kind: part.kind, name: 'name' in part ? part.name : undefined }));

  it('keeps an ingredient named `constructor` an ingredient, by its own name', async () => {
    const recipe = await load('ingredients.gram');

    expect(tokens(recipe)).toEqual([
      { kind: 'ingredient', name: 'constructor' },
      { kind: 'ingredient', name: 'toString' },
      { kind: 'ingredient', name: '__proto__' },
      { kind: 'ingredient', name: 'hasOwnProperty' },
      { kind: 'ingredient', name: 'flour' },
      { kind: 'cookware', name: 'bowl' },
    ]);
    expect(parts(recipe)[1]).toMatchObject({ kind: 'ingredient', name: 'constructor', quantity: '1 g' });
    const entries = ingredientGroups(recipe, { group: 'recipe', lang: 'en' }).flatMap((group) => group.items);
    expect(entries.map((item) => item.name)).toEqual([
      'constructor',
      'toString',
      '__proto__',
      'hasOwnProperty',
      'flour',
    ]);
  });

  it('names cookware called `constructor` by its own registry entry', async () => {
    const recipe = await load('cookware.gram');

    expect(tokens(recipe)).toEqual([
      { kind: 'ingredient', name: 'flour' },
      { kind: 'cookware', name: 'constructor' },
      { kind: 'cookware', name: 'toString' },
      { kind: 'cookware', name: '__proto__' },
      { kind: 'cookware', name: 'hasOwnProperty' },
      { kind: 'cookware', name: 'bowl' },
    ]);
  });

  it('names a section output and its reference called `constructor`', async () => {
    const view = stepSections(await load('intermediate.gram'), { lang: 'en' });

    expect(view.sections[0]?.output).toBe('constructor');
    expect(tokens(await load('intermediate.gram'))).toContainEqual({ kind: 'reference', name: 'constructor' });
  });

  it('falls back on the token itself when the registry has no own entry', () => {
    const view = stepSections(synthetic([{ id: 'constructor', qty: 1 }, ' and ', { id: 'toString' }]), { lang: 'en' });
    const block = view.sections[0]?.blocks[0];
    const stepParts = block?.kind === 'steps' ? block.steps[0]?.parts : undefined;

    expect(stepParts?.filter((part) => part.kind !== 'text')).toMatchObject([
      { kind: 'ingredient', name: 'constructor' },
      { kind: 'ingredient', name: 'toString' },
    ]);
  });

  describe('a token whose id is `constructor`, with an empty registry', () => {
    const step = (content: unknown[]) => {
      const block = stepSections(synthetic(content), { lang: 'en' }).sections[0]?.blocks[0];
      return block?.kind === 'steps' ? block.steps[0] : undefined;
    };

    it('names cookware by its id', () => {
      expect(step([{ type: 'cookware', id: 'constructor' }])?.parts[0]).toMatchObject({
        kind: 'cookware',
        name: 'constructor',
      });
    });

    it('names a reference by its id', () => {
      expect(step([{ type: 'reference', id: 'constructor' }])?.parts[0]).toMatchObject({
        kind: 'reference',
        name: 'constructor',
      });
    });

    it('names the parent of a composite by its id', () => {
      const composite = { parent: 'constructor', quantity: 1, unit: 'g' };

      expect(step([{ id: 'flour', composite }])?.parts[0]).toMatchObject({
        kind: 'ingredient',
        parent: '1 g constructor',
      });
    });

    it('names a declared result by its id', () => {
      expect(step(['Mix', { type: 'declaration', id: 'constructor' }])?.results).toEqual(['constructor']);
    });
  });
});

/** A recipe of one untitled section whose single step holds `content`, plus an unknown block. */
function synthetic(content: unknown[]): GramRecipeData {
  return {
    meta: {},
    registry: { ingredients: {}, cookware: {} },
    sections: [{ title: null, ingredients: [], steps: [{ type: 'step', content }, { type: 'future-block' }, null] }],
  } as unknown as GramRecipeData;
}

describe('a Gram function that throws', () => {
  const cause = new TypeError('unsupported quantity shape');
  const recipe = () => ({ ...synthetic([{ id: 'flour', qty: 500, unit: 'g' }]), title: 'Bread' }) as GramRecipeData;

  afterEach(() => {
    gramFailure.error = undefined;
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('fails the build with an error naming the recipe and the function, the original as its cause', () => {
    vi.stubEnv('DEV', false);
    gramFailure.error = cause;

    const thrown = (() => {
      try {
        stepSections(recipe(), { lang: 'en' });
      } catch (error) {
        return error;
      }
      return undefined;
    })();

    expect(thrown).toBeInstanceOf(GramRenderError);
    expect(thrown).toMatchObject({
      code: 'ASTRO_GRAM_RENDER_ERROR',
      recipe: 'Bread',
      gramFunction: 'formatUsageQuantity',
      cause,
    });
    expect((thrown as Error).message).toContain('Bread');
    expect((thrown as Error).message).toContain('formatUsageQuantity');
    expect((thrown as Error).message).toContain('unsupported quantity shape');
  });

  it('fails the build from the ingredient list too', () => {
    vi.stubEnv('DEV', false);
    gramFailure.error = cause;
    const withIngredient = {
      ...recipe(),
      shopping_list: [{ id: 'flour', qty: 500, unit: 'g' }],
    } as unknown as GramRecipeData;

    expect(() => ingredientGroups(withIngredient, { group: 'recipe', lang: 'en' })).toThrow(GramRenderError);
  });

  it('warns in dev, naming the recipe and the function, and shows the fallback', () => {
    vi.stubEnv('DEV', true);
    gramFailure.error = cause;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const block = stepSections(recipe(), { lang: 'en' }).sections[0]?.blocks[0];

    expect(block?.kind === 'steps' && block.steps[0]?.parts[0]).toMatchObject({
      kind: 'ingredient',
      name: 'flour',
      quantity: '',
    });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toMatch(/Bread.*formatUsageQuantity|formatUsageQuantity.*Bread/);
  });
});

describe('stepSections of one section', () => {
  it('keeps the recipe-wide ordinals and the section-local numbers', async () => {
    const recipe = await compile('kitchen-sink.gram');
    const all = stepSections(recipe, { lang: 'en' });

    const { sections } = stepSections(recipe, { lang: 'en', section: 1 });

    expect(sections).toEqual([all.sections[1]]);
    const block = sections[0]?.blocks.find((b) => b.kind === 'steps');
    expect(block?.kind === 'steps' && block.steps.map((step) => [step.number, step.ordinal])).toEqual([
      [1, 4],
      [2, 5],
    ]);
  });

  it('collects the notes of that section only', async () => {
    const recipe = await compile('kitchen-sink.gram');

    expect(stepSections(recipe, { lang: 'en', section: 0 }).notes).toEqual(['an inline note']);
    expect(stepSections(recipe, { lang: 'en', section: 1 }).notes).toEqual([]);
  });

  it('refuses an index outside the recipe', async () => {
    const recipe = await compile('kitchen-sink.gram');

    expect(() => stepSections(recipe, { lang: 'en', section: 2 })).toThrow(/section 2.*2 sections/);
    expect(() => stepSections(recipe, { lang: 'en', section: 0.5 })).toThrow(/section 0.5/);
  });
});

describe('tokenKind failing on a malformed section', () => {
  // Gram's `tokenKind` (1.7.0 and 1.7.1) throws `items is not iterable` on a cookware alternative without options.
  const recipe = () => {
    const data = { ...synthetic([{ id: 'flour', qty: 500, unit: 'g' }]), title: 'Bread' } as GramRecipeData;
    (data.sections[0] as unknown as { cookware: unknown[] }).cookware = [{ type: 'alternative', id: 'pan' }];
    return data;
  };

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('fails the build with a GramRenderError naming tokenKind', () => {
    vi.stubEnv('DEV', false);

    expect(() => stepSections(recipe(), { lang: 'en' })).toThrow(
      expect.objectContaining({ code: 'ASTRO_GRAM_RENDER_ERROR', recipe: 'Bread', gramFunction: 'tokenKind' }),
    );
  });

  it('warns in dev and shows the token as text', () => {
    vi.stubEnv('DEV', true);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const block = stepSections(recipe(), { lang: 'en' }).sections[0]?.blocks[0];

    expect(block?.kind === 'steps' && block.steps[0]?.parts[0]?.kind).toBe('text');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toMatch(/tokenKind.*Bread/);
  });
});

describe('metricsView', () => {
  async function withMeta(meta: Record<string, string>): Promise<GramRecipeData> {
    const recipe = structuredClone(await compile('kitchen-sink.gram'));
    recipe.meta = { ...meta } as GramRecipeData['meta'];
    return recipe;
  }

  it('reads the portions, makes and authored durations of the frontmatter, in the reader language', async () => {
    const recipe = await withMeta({
      portions: '1.5',
      makes: '12 cookies',
      prep_time: '20 min',
      cook_time: '1h30',
      total_time: '2 h',
    });

    expect(metricsView(recipe, { lang: 'fr' })).toEqual([
      { name: 'portions', value: '1,5', estimate: false },
      { name: 'makes', value: '12 cookies', estimate: false },
      { name: 'prepTime', value: '20 min', duration: 'PT20M', estimate: false },
      { name: 'cookTime', value: '1 h 30 min', duration: 'PT1H30M', estimate: false },
      { name: 'totalTime', value: '2 h', duration: 'PT2H', estimate: false },
    ]);
  });

  it('shows an unpaired prep time, which only the structured data leaves out', async () => {
    const recipe = await withMeta({ prep_time: '20 min' });

    expect(metricsView(recipe, { lang: 'en' })).toEqual([
      { name: 'prepTime', value: '20 min', duration: 'PT20M', estimate: false },
    ]);
  });

  it('leaves out what recipeMetadata cannot read, and shows nothing of Gram by default', async () => {
    const recipe = await withMeta({ portions: 'a few', total_time: 'long' });

    expect(metricsView(recipe, { lang: 'en' })).toEqual([]);
    expect(metricsView(await withMeta({}), { lang: 'en', durations: 'authored' })).toEqual([]);
  });

  it('adds the times of Gram schedule as estimates on opt-in, the authored total first', async () => {
    const recipe = await withMeta({});
    const { totalTime, activeTime, preparationTime } = recipe.schedule;
    const estimate = (name: string, minutes: number) =>
      expect.objectContaining({ name, value: formatDuration(minutes, 'en'), estimate: true });

    expect(recipe.schedule.idleTime).toBeGreaterThan(0);
    expect(metricsView(recipe, { lang: 'en', durations: 'computed' })).toEqual([
      estimate('totalTime', totalTime),
      estimate('activeTime', activeTime),
      estimate('prepTime', preparationTime),
      estimate('idleTime', recipe.schedule.idleTime),
    ]);
    const authored = metricsView(await withMeta({ total_time: '3 h' }), { lang: 'en', durations: 'computed' });
    expect(authored.filter((metric) => metric.name === 'totalTime')).toEqual([
      { name: 'totalTime', value: '3 h', duration: 'PT3H', estimate: false },
    ]);
  });

  it("adds Gram's preparation time only when no prep time is authored, as the total", async () => {
    const recipe = await withMeta({ prep_time: '20 min' });
    const computed = (r: GramRecipeData) =>
      metricsView(r, { lang: 'en', durations: 'computed' }).filter((metric) => metric.name === 'prepTime');

    expect(computed(recipe)).toEqual([
      { name: 'prepTime', value: formatDuration(20, 'en'), duration: 'PT20M', estimate: false },
    ]);
    expect(computed(await withMeta({}))).toEqual([
      expect.objectContaining({
        name: 'prepTime',
        value: formatDuration(recipe.schedule.preparationTime, 'en'),
        estimate: true,
      }),
    ]);
  });

  it('never reads the deprecated metrics, and skips empty or missing schedule times', async () => {
    const recipe = await withMeta({});
    recipe.schedule = { ...recipe.schedule, activeTime: 0, idleTime: Number.NaN };
    recipe.metrics = { ...recipe.metrics, activeTime: 99, idleTime: 99 };

    expect(metricsView(recipe, { lang: 'en', durations: 'computed' }).map((metric) => metric.name)).toEqual([
      'totalTime',
      'prepTime',
    ]);
    delete (recipe as Partial<GramRecipeData>).schedule;
    expect(metricsView(recipe, { lang: 'en', durations: 'computed' })).toEqual([]);
  });
});

describe('stepOrdinals', () => {
  it('numbers the steps across sections from 1, comments left out', async () => {
    const recipe = await compile('kitchen-sink.gram');
    const steps = recipe.sections.flatMap((section) => section.steps.filter((step) => step.type === 'step'));

    expect([...stepOrdinals(recipe).values()]).toEqual(steps.map((_, i) => i + 1));
    expect(steps.map((step) => stepOrdinals(recipe).get(step))).toEqual(steps.map((_, i) => i + 1));
  });

  it('recomputes from the recipe as it is on every call, with no cache', async () => {
    const recipe = await compile('kitchen-sink.gram');
    const before = stepOrdinals(recipe).size;
    const first = recipe.sections[0]?.steps.find((step) => step.type === 'step');
    recipe.sections[0]?.steps.unshift({ ...first } as (typeof recipe.sections)[number]['steps'][number]);

    expect(stepOrdinals(recipe).size).toBe(before + 1);
    expect(stepOrdinals(recipe).get(first)).toBe(2);
  });

  it('throws for a step it did not number instead of returning a silent 0', async () => {
    const recipe = await compile('kitchen-sink.gram');

    expect(() => stepOrdinal(stepOrdinals(recipe), { type: 'step' })).toThrow(/has no ordinal/);
  });
});
