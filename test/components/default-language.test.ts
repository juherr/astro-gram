// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { join } from 'node:path';
import { getDictionary } from '@gram-lang/i18n';
import { describe, expect, it } from 'vitest';
import { GramIngredients, GramMetrics, GramRecipe, GramSteps } from '../../src/components/index.ts';
import { compileGramFile, type GramRecipeData } from '../../src/compile.ts';
import { fixturesDir } from '../helpers.ts';
import { render } from './render.ts';

const root = join(fixturesDir, 'components');
const fr = getDictionary('fr').renderer;
const en = getDictionary('en').renderer;

/** A stored entry's `data`: the compiled recipe, with the loader's default language. */
async function stored(language?: string): Promise<GramRecipeData> {
  const recipe = structuredClone((await compileGramFile(join(root, 'kitchen-sink.gram'), { root })).recipe);
  recipe.meta = { prep_time: '20 min', ...(language ? { language } : {}) } as GramRecipeData['meta'];
  return { ...recipe, astroGram: { lang: 'fr' } };
}

/** Each component with the UI string that tells its language apart. */
const components = {
  GramRecipe: { component: GramRecipe, label: (s: typeof fr) => `>${s.prepTime}<` },
  GramIngredients: { component: GramIngredients, label: (s: typeof fr) => `>${s.ingredients}<` },
  GramSteps: { component: GramSteps, label: (s: typeof fr) => `>${s.instructions}<` },
  GramMetrics: { component: GramMetrics, label: (s: typeof fr) => `>${s.prepTime}<` },
};

describe("the components' default language", () => {
  for (const [name, { component, label }] of Object.entries(components)) {
    it(`${name} uses the loader's default language when the recipe declares none`, async () => {
      const html = await render(component, { recipe: await stored() });

      expect(html).toContain(label(fr));
      expect(html).not.toContain(label(en));
    });

    it(`${name} still prefers the lang prop, then the recipe language`, async () => {
      expect(await render(component, { recipe: await stored(), lang: 'en' })).toContain(label(en));
      expect(await render(component, { recipe: await stored('en') })).toContain(label(en));
    });
  }
});
