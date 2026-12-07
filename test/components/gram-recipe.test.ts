// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import GramRecipe from '../../src/components/GramRecipe.astro';
import { compileGramFile } from '../../src/compile.ts';
import { activeContent } from '../active-content.ts';
import { fixturesDir, recipesDir } from '../helpers.ts';
import { render } from './render.ts';

describe('GramRecipe', () => {
  it('renders the official HTML of a recipe, in its language', async () => {
    const { recipe } = await compileGramFile(join(recipesDir, 'crepes.gram'), { root: recipesDir });

    const html = await render(GramRecipe, { recipe });

    expect(html).toContain('<article class="gram-recipe">');
    expect(html).toContain('Temps total');
  });

  it('leaves astro-gram frontmatter conventions out of the byline, without changing the recipe', async () => {
    const root = join(fixturesDir, 'conventions');
    const { recipe } = await compileGramFile(join(root, 'gratin.gram'), { root });
    const meta = structuredClone(recipe.meta);

    const html = await render(GramRecipe, { recipe });

    const labels = [...html.matchAll(/<span class="label">([^<]*):<\/span>/g)].map((m) => m[1]);
    expect(labels).toEqual(['difficulty']);
    expect(recipe.meta).toEqual(meta);
  });

  // `set:html` is a sink Semgrep cannot follow into the renderer: this pins its escaping.
  it('renders markup written in recipe metadata as inert text', async () => {
    const root = join(fixturesDir, 'xss');
    const { recipe } = await compileGramFile(join(root, 'injection.gram'), { root });

    const html = await render(GramRecipe, { recipe });

    expect(activeContent(html)).toEqual([]);
    expect(html).toContain('Évasion &lt;/script&gt;');
  });

  it('renders in the first language of a list-valued `language`, like the loader', async () => {
    const root = join(fixturesDir, 'language-list');
    const { recipe } = await compileGramFile(join(root, 'salade.gram'), { root });

    const html = await render(GramRecipe, { recipe });

    expect(html).toContain('Temps total');
  });
});
