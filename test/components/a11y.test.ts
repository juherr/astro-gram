// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { GramIngredients, GramMetrics, GramSteps } from '../../src/components/index.ts';
import { compileGramFile, type GramRecipeData } from '../../src/compile.ts';
import { a11yFindings, page } from '../a11y.ts';
import { fixturesDir } from '../helpers.ts';
import { render } from './render.ts';

const root = join(fixturesDir, 'components');
const fixtures = ['kitchen-sink', 'details', 'modular'] as const;
const langs = ['en', 'fr'] as const;

const recipes = new Map<string, GramRecipeData>();

beforeAll(async () => {
  for (const name of fixtures) {
    recipes.set(name, (await compileGramFile(join(root, `${name}.gram`), { root })).recipe);
  }
});

function recipe(name: string): GramRecipeData {
  const found = recipes.get(name);
  if (!found) throw new Error(`fixture ${name} not compiled`);
  return found;
}

const components = {
  GramIngredients: (r: GramRecipeData, lang: string) => render(GramIngredients, { recipe: r, lang }),
  'GramIngredients (shopping list)': (r: GramRecipeData, lang: string) =>
    render(GramIngredients, { recipe: r, lang, group: 'recipe' }),
  GramSteps: (r: GramRecipeData, lang: string) => render(GramSteps, { recipe: r, lang }),
  'GramSteps (step text alone)': (r: GramRecipeData, lang: string) =>
    render(GramSteps, { recipe: r, lang, quantities: 'none', timerKind: false }),
  GramMetrics: (r: GramRecipeData, lang: string) => render(GramMetrics, { recipe: r, lang, durations: 'computed' }),
};

describe('accessibility of the native components', () => {
  for (const [component, renderIt] of Object.entries(components)) {
    for (const fixture of fixtures) {
      for (const lang of langs) {
        it(`${component} on ${fixture} (${lang}) has no axe or html-validate finding`, async () => {
          const html = page(await renderIt(recipe(fixture), lang), { lang });

          expect(await a11yFindings(html)).toEqual([]);
        });
      }
    }
  }

  for (const fixture of fixtures) {
    it(`the three components of ${fixture} composed on one page have no finding`, async () => {
      const props = { recipe: recipe(fixture), idPrefix: fixture };
      const html = [
        await render(GramMetrics, { ...props, durations: 'computed' }),
        await render(GramIngredients, props),
        await render(GramSteps, props),
      ].join('\n');

      expect(await a11yFindings(page(html, { title: recipe(fixture).title ?? fixture }))).toEqual([]);
    });
  }

  for (const lang of langs) {
    it(`the three components of every fixture composed on one page (${lang}) have no finding`, async () => {
      const articles = await Promise.all(
        fixtures.map(async (fixture) => {
          const props = { recipe: recipe(fixture), lang, idPrefix: fixture, headingLevel: 3 };
          const titleId = `${fixture}-title`;
          return `<article aria-labelledby="${titleId}">
<h2 id="${titleId}">${recipe(fixture).title ?? fixture}</h2>
${await render(GramMetrics, { recipe: props.recipe, lang, idPrefix: fixture, durations: 'computed' })}
${await render(GramIngredients, props)}
${await render(GramSteps, props)}
</article>`;
        }),
      );

      expect(await a11yFindings(page(articles.join('\n'), { lang }))).toEqual([]);
    });
  }

  for (const fixture of fixtures) {
    it(`${fixture} shown one section at a time, each titled by the page, has no finding`, async () => {
      const r = recipe(fixture);
      const sections = await Promise.all(
        r.sections.map(async (section, index) => {
          const props = { recipe: r, section: index, headingLevel: 3 } as const;
          return `<section>
<h2>${section.title ?? `${fixture} ${index + 1}`}</h2>
${await render(GramIngredients, props)}
${await render(GramSteps, props)}
</section>`;
        }),
      );

      expect(await a11yFindings(page(sections.join('\n'), { title: r.title ?? fixture }))).toEqual([]);
    });
  }
});
