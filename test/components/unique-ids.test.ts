// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GramIngredients, GramMetrics, GramSteps } from '../../src/components/index.ts';
import { compileGramFile, type GramRecipeData } from '../../src/compile.ts';
import { fixturesDir } from '../helpers.ts';
import { render } from './render.ts';

const root = join(fixturesDir, 'components');

/** A stored entry's `data`: the compiled kitchen sink, under the entry id `id`. */
async function entry(id: string): Promise<GramRecipeData> {
  const recipe = structuredClone((await compileGramFile(join(root, 'kitchen-sink.gram'), { root })).recipe);
  recipe.meta = { ...recipe.meta, prep_time: '20 min' } as GramRecipeData['meta'];
  return { ...recipe, astroGram: { lang: 'en', id } };
}

/** The three native components of `recipe`, in one page render (`locals`). */
async function components(
  recipe: GramRecipeData,
  locals: object,
  props: Record<string, unknown> = {},
): Promise<string> {
  const parts = await Promise.all(
    [GramMetrics, GramIngredients, GramSteps].map((component) => render(component, { recipe, ...props }, { locals })),
  );
  return parts.join('\n');
}

function ids(html: string): string[] {
  return [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1] ?? '');
}

function duplicates(values: readonly string[]): string[] {
  return values.filter((value, index) => values.indexOf(value) !== index);
}

describe('default ids of the native components', () => {
  it('start with the entry id, shared by the three components of one recipe', async () => {
    const html = await components(await entry('desserts/kitchen-sink'), {});

    expect(ids(html)).toContain('astro-gram-desserts-kitchen-sink-metrics');
    expect(ids(html)).toContain('astro-gram-desserts-kitchen-sink-ingredients');
    expect(ids(html)).toContain('astro-gram-desserts-kitchen-sink-steps');
    expect(ids(html).every((id) => id.startsWith('astro-gram-desserts-kitchen-sink-'))).toBe(true);
  });

  it('do not collide for two entries with the same Gram slug', async () => {
    const locals = {};
    const [first, second] = [await entry('pain'), await entry('mon-pain')];
    expect(first.slug).toBe(second.slug);

    const html = `${await components(first, locals)}\n${await components(second, locals)}`;

    expect(ids(html).length).toBeGreaterThan(0);
    expect(duplicates(ids(html))).toEqual([]);
  });

  it('do not collide for the same entry rendered twice on one page, and keep the first unchanged', async () => {
    const locals = {};
    const recipe = await entry('kitchen-sink');

    const first = await components(recipe, locals);
    const second = await components(recipe, locals);

    expect(first).toBe(await components(recipe, {}));
    expect(duplicates(ids(`${first}\n${second}`))).toEqual([]);
    expect(ids(second)).toContain('astro-gram-kitchen-sink-2-steps');
    // Fragment links point into their own instance.
    const fragments = [...second.matchAll(/href="#([^"]+)"/g)].map((match) => match[1] ?? '');
    expect(fragments.length).toBeGreaterThan(0);
    expect(fragments.every((id) => ids(second).includes(id))).toBe(true);
  });

  it('do not collide when an entry id matches another entry suffixed prefix', async () => {
    const locals = {};
    const [brookie, brookie2] = [await entry('brookie'), await entry('brookie-2')];

    const html = [
      await components(brookie, locals),
      await components(brookie, locals),
      await components(brookie2, locals),
    ].join('\n');

    expect(ids(html).length).toBeGreaterThan(0);
    expect(duplicates(ids(html))).toEqual([]);
  });

  it('keep an explicit idPrefix as given, even when it repeats', async () => {
    const locals = {};
    const recipe = await entry('kitchen-sink');

    await render(GramSteps, { recipe, idPrefix: 'ks' }, { locals });
    const again = await render(GramSteps, { recipe, idPrefix: 'ks' }, { locals });

    expect(ids(again)).toContain('ks-steps');
  });
});

describe('ids of the native components shown one section at a time', () => {
  /** Ingredients then steps of each section of `recipe`, in one page render, each linking to the others. */
  async function bySection(recipe: GramRecipeData, locals: object): Promise<string[]> {
    const html: string[] = [];
    const all = [...recipe.sections.keys()];
    for (const section of all) {
      html.push(await render(GramIngredients, { recipe, section }, { locals }));
      html.push(await render(GramSteps, { recipe, section, linkedSections: all }, { locals }));
    }
    return html;
  }

  it('do not collide, and keep the step ids of the whole recipe', async () => {
    const recipe = await entry('kitchen-sink');
    const whole = await render(GramSteps, { recipe }, { locals: {} });

    const html = (await bySection(recipe, {})).join('\n');

    expect(duplicates(ids(html))).toEqual([]);
    const stepIds = (text: string) => ids(text).filter((id) => /-step-\d+$/.test(id));
    expect(stepIds(html)).toEqual(stepIds(whole));
  });

  it('do not collide between two entries whose ids give the same prefix', async () => {
    const locals = {};

    // Section 0 of one recipe, then section 1 of another: their steps would share a prefix.
    const first = await render(GramSteps, { recipe: await entry('pain/blanc'), section: 0 }, { locals });
    const second = await render(GramSteps, { recipe: await entry('pain blanc'), section: 1 }, { locals });

    expect(ids(first).every((id) => /^astro-gram-pain-blanc-(?!2-)/.test(id))).toBe(true);
    expect(ids(second).every((id) => id.startsWith('astro-gram-pain-blanc-2-'))).toBe(true);
    expect(duplicates([...ids(first), ...ids(second)])).toEqual([]);
  });

  it('point a reference and a note at an element of the same page', async () => {
    const recipe = await entry('kitchen-sink');

    const html = (await bySection(recipe, {})).join('\n');

    const fragments = [...html.matchAll(/href="#([^"]+)"/g)].map((match) => match[1] ?? '');
    expect(fragments).toContain('astro-gram-kitchen-sink-steps-0');
    expect(fragments.filter((id) => !ids(html).includes(id))).toEqual([]);
  });
});
