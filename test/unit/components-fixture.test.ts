// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileGramFile } from '../../src/compile.ts';
import { fixturesDir } from '../helpers.ts';

const root = join(fixturesDir, 'components');

/** Each token of every step, flattened, with the alternatives' options. */
function tokens(sections: { steps: unknown[] }[]): Record<string, unknown>[] {
  return sections
    .flatMap((section) => section.steps as { type: string; content?: unknown[] }[])
    .flatMap((step) => (step.type === 'step' ? (step.content ?? []) : [step]))
    .filter((token): token is Record<string, unknown> => typeof token === 'object' && token !== null);
}

describe('components fixture', () => {
  it('kitchen-sink.gram yields every step token type', async () => {
    const { recipe, diagnostics } = await compileGramFile(join(root, 'kitchen-sink.gram'), { root });
    const all = tokens(recipe.sections);

    expect(diagnostics).toEqual([]);
    expect(recipe.sections[0]?.intermediate_preparation).toBe('dough');
    // Ingredients and cookware carry no `type`; the registry tells them apart.
    expect(all).toContainEqual(expect.objectContaining({ id: 'flour', qty: 500, unit: 'g', preparation: 'sifted' }));
    expect(all).toContainEqual(expect.objectContaining({ id: 'salt', modifiers: ['optional'] }));
    expect(all).toContainEqual(expect.objectContaining({ id: 'eggs', qty: 3 }));
    expect(recipe.registry.cookware).toHaveProperty('bowl');
    expect(all).toContainEqual(expect.objectContaining({ type: 'alternative', options: expect.any(Array) }));
    expect(all).toContainEqual(expect.objectContaining({ type: 'timer', unit: 'min', minutes: 10 }));
    expect(all).toContainEqual(
      expect.objectContaining({ type: 'timer', quantity: expect.objectContaining({ type: 'range' }) }),
    );
    expect(all).toContainEqual(expect.objectContaining({ type: 'timer', isPassive: true }));
    expect(all).toContainEqual(expect.objectContaining({ type: 'temperature', unit: '°C' }));
    expect(all).toContainEqual(expect.objectContaining({ type: 'checkpoint', state: 'golden' }));
    expect(all).toContainEqual(expect.objectContaining({ type: 'reference', id: 'dough' }));
    expect(all).toContainEqual(expect.objectContaining({ type: 'declaration', name: 'dough' }));
    expect(all).toContainEqual({ type: 'comment', value: 'an inline note', kind: 'line' });
    expect(recipe.sections[0]?.steps[0]).toEqual({
      type: 'comment',
      value: 'A standalone comment before the first step.',
      kind: 'line',
    });
  });

  it('details.gram yields a named timer, a timer ratio and a composite ingredient', async () => {
    const { recipe, diagnostics } = await compileGramFile(join(root, 'details.gram'), { root });
    const all = tokens(recipe.sections);

    expect(diagnostics).toEqual([]);
    expect(all).toContainEqual(expect.objectContaining({ type: 'timer', name: 'eggs', minutes: 3 }));
    expect(all).toContainEqual(
      expect.objectContaining({ type: 'timer', minutes: 30, ratio: expect.objectContaining({ target: 'roast' }) }),
    );
    expect(all).toContainEqual(expect.objectContaining({ id: 'zest', composite: { parent: 'lemon', quantity: 2 } }));
  });

  it('modular.gram composes a module section with its origin', async () => {
    const { recipe, diagnostics } = await compileGramFile(join(root, 'modular.gram'), { root });

    expect(diagnostics).toEqual([]);
    expect(recipe.sections.map((s) => [s.title, s.module?.binding])).toEqual([
      ['Sauce', 'sauce'],
      ['Pasta', undefined],
    ]);
    expect(recipe.sections[0]?.module).toMatchObject({ title: 'Tomato sauce', uri: '_parts/sauce.gram' });
    expect(tokens(recipe.sections)).toContainEqual(expect.objectContaining({ type: 'reference', id: 'sauce' }));
  });
});
