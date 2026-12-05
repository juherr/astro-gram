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
  'GramIngredients (shopping list)': (r: GramRecipeData, lang: string) => render(GramIngredients, { recipe: r, lang, group: 'recipe' }),
  GramSteps: (r: GramRecipeData, lang: string) => render(GramSteps, { recipe: r, lang }),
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
});
