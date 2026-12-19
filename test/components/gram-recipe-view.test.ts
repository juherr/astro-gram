// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GramIngredients, GramJsonLd, GramRecipeView, GramSteps } from '../../src/components/index.ts';
import { compileGramFile, type GramRecipeData } from '../../src/compile.ts';
import { a11yFindings, page } from '../a11y.ts';
import { fixturesDir } from '../helpers.ts';
import { render } from './render.ts';

const root = join(fixturesDir, 'components');
const layouts = ['classic', 'compact', 'inline', 'preparations'] as const;
const fixtures = ['kitchen-sink', 'details', 'modular'] as const;

async function compile(file: string): Promise<GramRecipeData> {
  return (await compileGramFile(join(root, `${file}.gram`), { root })).recipe;
}

function ids(html: string): string[] {
  return [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1] ?? '');
}

function duplicates(values: string[]): string[] {
  return values.filter((value, i) => values.indexOf(value) !== i);
}

function plain(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#0?39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The text of each step (`<li class="astro-gram-step">`), in order. */
function stepTexts(html: string): string[] {
  return [...html.matchAll(/<li id="[^"]+" class="astro-gram-step">([\s\S]*?)<\/li>/g)].map((m) => plain(m[1] ?? ''));
}

/** The text of each ingredient line, in order. */
function ingredientLines(html: string): string[] {
  return [...html.matchAll(/<li class="astro-gram-ingredient [^"]*">([\s\S]*?)<\/li>/g)].map((m) => plain(m[1] ?? ''));
}

describe('GramRecipeView', () => {
  it('composes the classic view from the shopping list and the steps without amounts', async () => {
    const recipe = await compile('kitchen-sink');

    const html = await render(GramRecipeView, { recipe });

    expect(html).toMatch(/^<div class="astro-gram-view astro-gram-view-classic">/);
    expect(ingredientLines(html)).toEqual(ingredientLines(await render(GramIngredients, { recipe, group: 'recipe' })));
    expect(stepTexts(html)).toEqual(stepTexts(await render(GramSteps, { recipe, quantities: 'none' })));
    expect(html).toContain('class="astro-gram-metrics"');
    expect(html).not.toContain('<script');
  });

  it('sets the shopping list beside the steps in the compact view', async () => {
    const html = await render(GramRecipeView, { recipe: await compile('kitchen-sink'), layout: 'compact' });

    expect(html).toMatch(
      /<div class="astro-gram-view-columns">\s*<div class="astro-gram-view-side">\s*<section class="astro-gram-ingredients">/,
    );
    expect(html).toMatch(/<div class="astro-gram-view-main">\s*<section class="astro-gram-steps">/);
  });

  it('prints the amounts in the steps and no list in the inline view', async () => {
    const recipe = await compile('kitchen-sink');

    const html = await render(GramRecipeView, { recipe, layout: 'inline' });

    expect(html).not.toContain('astro-gram-ingredients');
    expect(stepTexts(html)).toEqual(stepTexts(await render(GramSteps, { recipe })));
    expect(html).toContain('class="astro-gram-step-quantity"');
  });

  it('shows each section with its title, its ingredients and its steps in the preparations view', async () => {
    const recipe = await compile('kitchen-sink');

    const html = await render(GramRecipeView, { recipe, layout: 'preparations' });

    const sections = html.split('<section class="astro-gram-view-preparation">').slice(1);
    expect(
      sections.map((part) => part.match(/<h2 id="[^"]+" class="astro-gram-view-preparation-title">([^<]*)/)?.[1]),
    ).toEqual(['Dough', 'Bake']);
    expect(sections.map((part) => ingredientLines(part).length)).toEqual([6, 1]);
    // Same steps, same text and same ids as the whole recipe.
    const whole = await render(GramSteps, { recipe, quantities: 'none' });
    expect(stepTexts(html)).toEqual(stepTexts(whole));
    expect(ids(html).filter((id) => /-step-\d+$/.test(id))).toEqual(ids(whole).filter((id) => /-step-\d+$/.test(id)));
  });

  it('links a reference to another section in the preparations view, to an element of the page', async () => {
    const html = await render(GramRecipeView, {
      recipe: await compile('kitchen-sink'),
      layout: 'preparations',
      idPrefix: 'ks',
    });
    const fragments = [...html.matchAll(/href="#([^"]+)"/g)].map((match) => match[1] ?? '');

    expect(html).toContain('<a class="astro-gram-step-reference" href="#ks-steps-0">dough</a>');
    expect(fragments.filter((id) => !ids(html).includes(id))).toEqual([]);
    // The link leads to the start of the preparation, its title, ahead of its ingredients.
    expect(html).toMatch(/<h2 id="ks-steps-0" class="astro-gram-view-preparation-title">Dough/);
    expect(html).toMatch(/<h3 class="astro-gram-steps-title">/);
    expect(duplicates(ids(html))).toEqual([]);
  });

  it('keeps the module a composed section comes from in its title', async () => {
    const html = await render(GramRecipeView, { recipe: await compile('modular'), layout: 'preparations' });

    expect(html).toContain('<span class="astro-gram-view-preparation-origin">(Tomato sauce)</span>');
  });

  it('shows the same steps, amounts aside, and the same ingredient names in every view', async () => {
    const recipe = await compile('kitchen-sink');
    const views = await Promise.all(
      layouts.map((layout) => render(GramRecipeView, { recipe, layout, steps: { quantities: 'none' } })),
    );

    for (const html of views) expect(stepTexts(html)).toEqual(stepTexts(views[0] ?? ''));
  });

  it('fills the header, aside and footer slots in place', async () => {
    const recipe = await compile('kitchen-sink');
    const slots = { header: '<p id="h">H</p>', aside: '<p id="a">A</p>', footer: '<p id="f">F</p>' };

    for (const layout of layouts) {
      const html = await render(GramRecipeView, { recipe, layout }, { slots });
      const at = (id: string) => html.indexOf(`<p id="${id}">`);
      expect(
        [at('h'), at('a'), at('f')].every((i) => i >= 0),
        layout,
      ).toBe(true);
      expect(at('h')).toBeLessThan(html.indexOf('astro-gram-steps'));
      expect(at('f')).toBeGreaterThan(html.lastIndexOf('astro-gram-step'));
    }
  });

  it('leaves the metrics out on request and passes their options on', async () => {
    const recipe = await compile('kitchen-sink');

    expect(await render(GramRecipeView, { recipe, metrics: false })).not.toContain('astro-gram-metrics');
    expect(await render(GramRecipeView, { recipe, metrics: { labels: { portions: 'Parts' } } })).toContain('Parts');
  });

  it('emits no structured data, so a page with GramJsonLd has one Recipe', async () => {
    const recipe = await compile('kitchen-sink');
    const locals = {};

    for (const layout of layouts) {
      const html =
        (await render(GramRecipeView, { recipe, layout }, { locals })) + (await render(GramJsonLd, { recipe }));
      expect(html.match(/"@type":"Recipe"/g), layout).toHaveLength(1);
    }
  });

  it('gives two views of one recipe on one page distinct ids, each view one prefix', async () => {
    const recipe = { ...(await compile('kitchen-sink')), astroGram: { lang: 'en', id: 'ks' } } as GramRecipeData;
    const locals = {};

    const html = [
      await render(GramRecipeView, { recipe, layout: 'preparations' }, { locals }),
      await render(GramRecipeView, { recipe, layout: 'classic' }, { locals }),
    ];

    const all = html.flatMap(ids);
    expect(all.filter((id, i) => all.indexOf(id) !== i)).toEqual([]);
    expect(ids(html[0] ?? '').every((id) => /^astro-gram-ks-(?!2-)/.test(id))).toBe(true);
    expect(ids(html[1] ?? '').every((id) => id.startsWith('astro-gram-ks-2-'))).toBe(true);
  });

  it('uses a given idPrefix for every component, so GramJsonLd links each step to it', async () => {
    const recipe = await compile('kitchen-sink');

    for (const layout of layouts) {
      const html = await render(GramRecipeView, { recipe, layout, idPrefix: 'dish' });
      const json = await render(GramJsonLd, { recipe, url: 'https://example.org/r/', stepIdPrefix: 'dish' });
      const urls = [...json.matchAll(/"url":"https:\/\/example\.org\/r\/#([^"]+)"/g)].map((m) => m[1]);

      expect(
        ids(html).every((id) => id.startsWith('dish-')),
        layout,
      ).toBe(true);
      expect(urls.length, layout).toBeGreaterThan(0);
      expect(
        urls.filter((id) => !ids(html).includes(id ?? '')),
        layout,
      ).toEqual([]);
    }
  });

  it('takes one prefix free for all its components, after a standalone component of the recipe', async () => {
    const recipe = { ...(await compile('kitchen-sink')), astroGram: { lang: 'en', id: 'ks' } } as GramRecipeData;
    const locals = {};

    const steps = await render(GramSteps, { recipe, section: 0 }, { locals });
    const view = await render(GramRecipeView, { recipe, layout: 'preparations' }, { locals });
    const json = await render(GramJsonLd, { recipe, url: 'https://example.org/r/', stepIdPrefix: 'astro-gram-ks-2' });
    const urls = [...json.matchAll(/"url":"https:\/\/example\.org\/r\/#([^"]+)"/g)].map((m) => m[1] ?? '');

    expect(ids(steps).every((id) => /^astro-gram-ks-(?!2-)/.test(id))).toBe(true);
    expect(ids(view).every((id) => id.startsWith('astro-gram-ks-2-'))).toBe(true);
    expect(urls.filter((id) => !ids(view).includes(id))).toEqual([]);
  });

  for (const layout of layouts) {
    for (const fixture of fixtures) {
      it(`${layout} on ${fixture} has no axe or html-validate finding`, async () => {
        const recipe = await compile(fixture);
        const html = await render(GramRecipeView, { recipe, layout });

        expect(await a11yFindings(page(html, { title: recipe.title ?? fixture }))).toEqual([]);
      });
    }
  }
});
