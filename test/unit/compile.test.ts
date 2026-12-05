import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileGramFile } from '../../src/compile.ts';
import { fixturesDir, recipesDir, repoRoot } from '../helpers.ts';

describe('compileGramFile', () => {
  it('compiles a simple recipe with its frontmatter', async () => {
    const result = await compileGramFile(join(recipesDir, 'crepes.gram'), { root: recipesDir });

    expect(result.diagnostics).toEqual([]);
    expect(result.recipe.title).toBe('Crêpes du dimanche');
    expect(result.recipe.meta).toMatchObject({ portions: '4', language: 'fr', tags: ['dessert', 'goûter'] });
    expect(result.recipe.sections.map((s) => s.title)).toEqual(['Pâte', 'Cuisson']);
  });

  it('resolves `@use` aliases with the given `paths`', async () => {
    const root = join(fixturesDir, 'aliases');

    const result = await compileGramFile(join(root, 'tarte.gram'), { root, paths: { bases: './_shared/bases' } });

    expect(result.diagnostics).toEqual([]);
    expect(result.dependencies.map((d) => d.path)).toEqual(['_shared/bases/pate.gram', 'tarte.gram']);
  });

  it('reports an undeclared `@use` alias', async () => {
    const root = join(fixturesDir, 'aliases');

    const result = await compileGramFile(join(root, 'tarte.gram'), { root });

    expect(result.diagnostics).toContainEqual(expect.objectContaining({ severity: 'error', file: 'tarte.gram' }));
  });

  it('composes modular recipes and reports their dependencies', async () => {
    const result = await compileGramFile(join(recipesDir, 'brookie.gram'), { root: recipesDir });

    expect(result.diagnostics).toEqual([]);
    expect(result.recipe.sections.map((s) => s.title)).toEqual(['Pâte à brownie', 'Pâte à cookie', 'Montage', 'Cuisson']);
    expect(result.dependencies.map((d) => d.path)).toEqual([
      '_preparations/brownie.gram',
      '_preparations/cookie.gram',
      'brookie.gram',
    ]);
    expect(result.missing).toEqual([]);
  });

  it('reports the imports it could not read', async () => {
    const root = await mkdtemp(join(tmpdir(), 'astro-gram-missing-'));
    try {
      await cp(join(recipesDir, 'brookie.gram'), join(root, 'brookie.gram'));
      await cp(join(recipesDir, '_preparations/brownie.gram'), join(root, '_preparations/brownie.gram'), { recursive: true });

      const result = await compileGramFile(join(root, 'brookie.gram'), { root });

      expect(result.diagnostics.some((d) => d.severity === 'error')).toBe(true);
      expect(result.missing).toEqual(['_preparations/cookie.gram']);
      expect(result.dependencies.map((d) => d.path)).toEqual(['_preparations/brownie.gram', 'brookie.gram']);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('never leaks absolute build paths into the compiled model', async () => {
    const result = await compileGramFile(join(recipesDir, 'brookie.gram'), { root: recipesDir });

    expect(JSON.stringify(result.recipe)).not.toContain(repoRoot);
    expect(result.recipe.modules?.map((m) => m.uri)).toEqual(['_preparations/brownie.gram', '_preparations/cookie.gram']);
  });

  it('turns a syntax error into a located, actionable diagnostic', async () => {
    const root = join(fixturesDir, 'invalid');
    const result = await compileGramFile(join(root, 'broken.gram'), { root });

    expect(result.diagnostics).toHaveLength(1);
    expect(result.diagnostics[0]).toMatchObject({
      severity: 'error',
      code: 'MODULE_PARSE_ERROR',
      file: 'broken.gram',
      line: 6,
      column: 19,
    });
    expect(result.diagnostics[0]?.message).toContain("Unclosed quantity");
  });

  it('warns when a frontmatter block was ignored by Gram', async () => {
    const root = join(fixturesDir, 'frontmatter-comment');
    const result = await compileGramFile(join(root, 'commented.gram'), { root });

    expect(result.diagnostics).toEqual([
      expect.objectContaining({ severity: 'warning', code: 'ASTRO_GRAM_FRONTMATTER_IGNORED', file: 'commented.gram', line: 1 }),
    ]);
  });

  it('reports a circular import, located at the `@use`, without absolute paths', async () => {
    const root = join(fixturesDir, 'cycle');

    const result = await compileGramFile(join(root, 'a.gram'), { root });

    const cycle = result.diagnostics.find((d) => d.code === 'MODULE_CYCLE');
    expect(cycle).toMatchObject({ severity: 'error', file: 'b.gram', line: 4, column: 1 });
    expect(cycle?.message).toBe('Circular module import detected: a.gram → b.gram → a.gram.');
  });

  it('keeps absolute paths out of an outside-root alias message', async () => {
    const root = join(fixturesDir, 'aliases');

    const result = await compileGramFile(join(root, 'tarte.gram'), { root, paths: { bases: '../..' } });

    expect(result.diagnostics).toContainEqual(expect.objectContaining({ severity: 'error', file: 'tarte.gram' }));
    expect(result.diagnostics.map((d) => d.message).join('\n')).not.toContain(root);
  });
});
