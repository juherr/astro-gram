// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { join } from 'node:path';
import { getDictionary } from '@gram-lang/i18n';
import { formatDuration } from '@gram-lang/renderer';
import { describe, expect, it } from 'vitest';
import { GramMetrics, type MetricName } from '../../src/components/index.ts';
import { compileGramFile, type GramRecipeData } from '../../src/compile.ts';
import { fixturesDir } from '../helpers.ts';
import { render } from './render.ts';

const root = join(fixturesDir, 'components');

async function withMeta(meta: Record<string, string>): Promise<GramRecipeData> {
  const recipe = structuredClone((await compileGramFile(join(root, 'kitchen-sink.gram'), { root })).recipe);
  recipe.meta = { ...meta } as GramRecipeData['meta'];
  return recipe;
}

/** Each `<dt>` with its `<dd>`, tags stripped. */
function pairs(html: string): [string, string][] {
  return [...html.matchAll(/<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/g)].map((m) => [
    (m[1] ?? '').replace(/<[^>]+>/g, '').trim(),
    (m[2] ?? '').replace(/<[^>]+>/g, '').trim(),
  ]);
}

describe('GramMetrics', () => {
  it('lists the portions and the authored durations as a description list, with no script', async () => {
    const recipe = await withMeta({ portions: '4', prep_time: '20 min', total_time: '1 h' });
    const html = await render(GramMetrics, { recipe, idPrefix: 'ks' });

    expect(html).toMatch(/^<dl id="ks-metrics" class="astro-gram-metrics">/);
    expect(pairs(html)).toEqual([
      ['Portions', '4'],
      ['Prep time', '20 min'],
      ['Total time', '1 h'],
    ]);
    expect(html).toContain('<dd class="astro-gram-metric-value"><time datetime="PT20M">20 min</time></dd>');
    expect(html).not.toContain('<script');
  });

  it('labels Gram schedule times as estimates on opt-in, in the reader language', async () => {
    const recipe = await withMeta({});
    const fr = getDictionary('fr').renderer;
    const { totalTime, activeTime, preparationTime, idleTime } = recipe.schedule;
    const html = await render(GramMetrics, { recipe, lang: 'fr', durations: 'computed' });

    expect(pairs(html)).toEqual([
      [`${fr.totalTime} ${fr.est}`, formatDuration(totalTime, 'fr')],
      [`${fr.activeTime} ${fr.est}`, formatDuration(activeTime, 'fr')],
      [`${fr.prepTime} ${fr.est}`, formatDuration(preparationTime, 'fr')],
      [`${fr.idleTime} ${fr.est}`, formatDuration(idleTime, 'fr')],
    ]);
    expect(html).toMatch(/<div class="astro-gram-metric astro-gram-metric-total-time astro-gram-metric-estimate">/);
  });

  it("labels the values Gram has no string for with astro-gram's own, in English or French", async () => {
    const recipe = await withMeta({ makes: '12 cookies', cook_time: '10 min', prep_time: '5 min' });

    expect(pairs(await render(GramMetrics, { recipe }))).toEqual([
      ['Makes', '12 cookies'],
      ['Prep time', formatDuration(5, 'en')],
      ['Cook time', formatDuration(10, 'en')],
    ]);
    expect(pairs(await render(GramMetrics, { recipe, lang: 'fr' }))).toEqual([
      ['Quantité', '12 cookies'],
      [getDictionary('fr').renderer.prepTime, formatDuration(5, 'fr')],
      ['Temps de cuisson', formatDuration(10, 'fr')],
    ]);
    expect(pairs(await render(GramMetrics, { recipe, lang: 'de-AT' }))).toEqual([
      ['Makes', '12 cookies'],
      ['Prep time', formatDuration(5, 'de-AT')],
      ['Cook time', formatDuration(10, 'de-AT')],
    ]);
  });

  it("prefers the site's labels for the values Gram has no string for", async () => {
    const recipe = await withMeta({ makes: '12 cookies', cook_time: '10 min', prep_time: '5 min' });
    // Typed with the public `MetricName`, as a site writing its labels would.
    const labels: Partial<Record<MetricName, string>> = { cookTime: 'Cuisson', makes: 'Pour' };
    const html = await render(GramMetrics, { recipe, lang: 'fr', labels });

    expect(pairs(html)).toEqual([
      ['Pour', '12 cookies'],
      [getDictionary('fr').renderer.prepTime, formatDuration(5, 'fr')],
      ['Cuisson', formatDuration(10, 'fr')],
    ]);
    expect(html).toContain(
      `<dd class="astro-gram-metric-value"><time datetime="PT10M">${formatDuration(10, 'fr')}</time></dd>`,
    );
  });

  it('lets the site override a Gram label, and still marks an estimate', async () => {
    const labels = { prepTime: 'Mise en place', totalTime: 'In all' };
    const recipe = await withMeta({});
    const html = await render(GramMetrics, { recipe, durations: 'computed', labels });
    const { est } = getDictionary('en').renderer;

    expect(pairs(html)).toContainEqual([`In all ${est}`, formatDuration(recipe.schedule.totalTime, 'en')]);
    expect(pairs(html)).toContainEqual([`Mise en place ${est}`, formatDuration(recipe.schedule.preparationTime, 'en')]);
    const authored = await render(GramMetrics, {
      recipe: await withMeta({ prep_time: '5 min' }),
      durations: 'computed',
      labels,
    });
    expect(pairs(authored).filter(([label]) => label.startsWith('Mise en place'))).toEqual([
      ['Mise en place', formatDuration(5, 'en')],
    ]);
  });

  it('escapes the frontmatter value and the label it prints', async () => {
    const recipe = await withMeta({ makes: '<script>alert(1)</script>' });
    const html = await render(GramMetrics, { recipe, labels: { makes: '<img src=x onerror=alert(2)>' } });

    expect(html).not.toContain('<script');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('&lt;img src=x onerror=alert(2)&gt;');
  });

  it('renders nothing when there is nothing to show', async () => {
    const html = await render(GramMetrics, { recipe: await withMeta({ portions: 'a few' }) });

    expect(html.trim()).toBe('');
  });
});
