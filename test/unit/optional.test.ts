// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { join } from 'node:path';
import { aggregateSectionIngredients } from '@gram-lang/kitchen';
import { describe, expect, it } from 'vitest';
import { compileGramFile, type GramRecipeData } from '../../src/compile.ts';
import { isOptional } from '../../src/optional.ts';
import { fixturesDir } from '../helpers.ts';

const root = join(fixturesDir, 'optional');

async function compile(file: string): Promise<GramRecipeData> {
  return (await compileGramFile(join(root, file), { root })).recipe;
}

describe('isOptional', () => {
  it("reads Gram's own `optional` modifier", () => {
    expect(isOptional({ modifiers: ['optional'] })).toBe(true);
    expect(isOptional({ modifiers: ['optional', 'other'] })).toBe(true);
  });

  it('is false without it, and on shapes it does not know', () => {
    expect(isOptional({ modifiers: [] })).toBe(false);
    expect(isOptional({})).toBe(false);
    expect(isOptional({ modifiers: 'optional' })).toBe(false);
    expect(isOptional(null)).toBe(false);
    expect(isOptional('optional')).toBe(false);
  });

  it('follows Gram: an entry is optional only when every mention it gathers is', async () => {
    const recipe = await compile('mixed.gram');
    const byId = Object.fromEntries(recipe.shopping_list.map((item) => [item.id, isOptional(item)]));
    const [section] = recipe.sections;

    // `@?sugar{10 g}` and `@sugar{20 g}`; `@?cream{50 ml}` and `@?cream{25 ml}`.
    expect(byId).toEqual({ sugar: false, cream: true });
    // The section lists both mentions of each in one entry, with Gram's flag.
    expect(aggregateSectionIngredients(section?.ingredients ?? []).map((agg) => [agg.id, isOptional(agg)])).toEqual([
      ['sugar', false],
      ['cream', true],
    ]);
  });
});
