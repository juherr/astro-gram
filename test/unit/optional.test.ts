// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileGramFile, type GramRecipeData } from '../../src/compile.ts';
import { entryMentions, everyMentionOptional, usagesById } from '../../src/optional.ts';
import { fixturesDir } from '../helpers.ts';

const root = join(fixturesDir, 'optional');

async function compile(file: string): Promise<GramRecipeData> {
  return (await compileGramFile(join(root, file), { root })).recipe;
}

const optional = { modifiers: ['optional'] };
const required = { modifiers: [] };

describe('everyMentionOptional', () => {
  it('is true when every mention is marked optional', () => {
    expect(everyMentionOptional([optional, { modifiers: ['optional', 'other'] }])).toBe(true);
  });

  it('is false when one mention is required', () => {
    expect(everyMentionOptional([optional, required])).toBe(false);
    expect(everyMentionOptional([optional, {}])).toBe(false);
  });

  it('is false on an empty list', () => {
    expect(everyMentionOptional([])).toBe(false);
  });

  it('is false when a mention could not be resolved', () => {
    expect(everyMentionOptional([optional, undefined])).toBe(false);
  });
});

describe('entryMentions', () => {
  it("resolves a shopping entry's mentions through its usage ids, across modules", async () => {
    const recipe = await compile('extras.gram');
    const usages = usagesById(recipe);
    const sugar = recipe.shopping_list.find((item) => item.id === 'sugar')!;

    // The imported module's `@sugar{10 g}` first, then the recipe's `@?sugar{5 g}`.
    expect(entryMentions(sugar, usages).map((usage) => [usage?.id, usage?.modifiers ?? []])).toEqual([
      ['sugar', []],
      ['sugar', ['optional']],
    ]);
  });

  it('maps an unknown usage id to undefined', async () => {
    const recipe = structuredClone(await compile('mixed.gram'));
    const [sugar] = recipe.shopping_list;
    if (sugar && '_usageIds' in sugar) sugar._usageIds = ['1', 'unknown'];

    expect(entryMentions(sugar!, usagesById(recipe))).toEqual([expect.objectContaining({ id: 'sugar' }), undefined]);
  });

  it('is empty for an entry without usage ids', async () => {
    const recipe = structuredClone(await compile('mixed.gram'));
    const [sugar] = recipe.shopping_list;
    if (sugar && '_usageIds' in sugar) delete sugar._usageIds;

    expect(entryMentions(sugar!, usagesById(recipe))).toEqual([]);
  });
});
