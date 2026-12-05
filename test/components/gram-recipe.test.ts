import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import GramRecipe from '../../src/components/GramRecipe.astro';
import { compileGramFile } from '../../src/compile.ts';
import { recipesDir } from '../helpers.ts';
import { render } from './render.ts';

describe('GramRecipe', () => {
  it('renders the official HTML of a recipe, in its language', async () => {
    const { recipe } = await compileGramFile(join(recipesDir, 'crepes.gram'), { root: recipesDir });

    const html = await render(GramRecipe, { recipe });

    expect(html).toContain('<article class="gram-recipe">');
    expect(html).toContain('Temps total');
  });
});
