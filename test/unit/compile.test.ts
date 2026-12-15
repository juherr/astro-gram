// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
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

  it('reports an alias named like an Object.prototype property as undeclared (#112)', async () => {
    const root = await mkdtemp(join(tmpdir(), 'astro-gram-proto-alias-'));
    try {
      await writeFile(join(root, 'tarte.gram'), '@use "@toString/pate.gram" as &pate\n\nBake &pate{}.\n');

      const result = await compileGramFile(join(root, 'tarte.gram'), { root, paths: { bases: './bases' } });

      expect(result.diagnostics).toContainEqual(
        expect.objectContaining({ severity: 'error', file: 'tarte.gram', line: 1, code: 'MODULE_SPECIFIER_INVALID' }),
      );
      expect(result.diagnostics[0]?.message).toContain('"@toString/" is not declared');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('composes modular recipes and reports their dependencies', async () => {
    const result = await compileGramFile(join(recipesDir, 'brookie.gram'), { root: recipesDir });

    expect(result.diagnostics).toEqual([]);
    expect(result.recipe.sections.map((s) => s.title)).toEqual([
      'Pâte à brownie',
      'Pâte à cookie',
      'Montage',
      'Cuisson',
    ]);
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
      await cp(join(recipesDir, '_preparations/brownie.gram'), join(root, '_preparations/brownie.gram'), {
        recursive: true,
      });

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
    expect(result.recipe.modules?.map((m) => m.uri)).toEqual([
      '_preparations/brownie.gram',
      '_preparations/cookie.gram',
    ]);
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
    expect(result.diagnostics[0]?.message).toContain('Unclosed quantity');
  });

  it('warns when a frontmatter block was ignored by Gram', async () => {
    const root = join(fixturesDir, 'frontmatter-comment');
    const result = await compileGramFile(join(root, 'commented.gram'), { root });

    expect(result.diagnostics).toEqual([
      expect.objectContaining({
        severity: 'warning',
        code: 'ASTRO_GRAM_FRONTMATTER_IGNORED',
        file: 'commented.gram',
        line: 1,
      }),
    ]);
  });

  describe('a frontmatter block after blank lines or comments', () => {
    const root = join(fixturesDir, 'frontmatter-misplaced');
    const compileMisplaced = (file: string) => compileGramFile(join(root, file), { root });

    it.each([
      ['a blank line', 'blank-before.gram', 2],
      ['a `//` comment and a blank line', 'comment-before.gram', 3],
      ['a block comment over two lines', 'block-comment-before.gram', 3],
    ])('warns at the line of the block when it follows %s', async (_label, file, line) => {
      const result = await compileMisplaced(file);

      expect(result.recipe.meta ?? {}).toEqual({});
      expect(result.diagnostics).toEqual([
        expect.objectContaining({ severity: 'warning', code: 'ASTRO_GRAM_FRONTMATTER_IGNORED', file, line, column: 1 }),
      ]);
      expect(result.diagnostics[0]?.message).toContain('start of the file');
    });

    describe('whose lines are those of a block Gram reads', () => {
      const step = '[Mélanger] @sucre{10g}.';
      let dir = '';
      beforeEach(async () => {
        dir = await mkdtemp(join(tmpdir(), 'astro-gram-frontmatter-'));
      });
      afterEach(async () => {
        await rm(dir, { recursive: true, force: true });
      });
      const compileSource = async (source: string) => {
        await writeFile(join(dir, 'recipe.gram'), source);
        return compileGramFile(join(dir, 'recipe.gram'), { root: dir });
      };
      const codes = (result: Awaited<ReturnType<typeof compileSource>>) => result.diagnostics.map((d) => d.code);

      it('warns about a block with CRLF line breaks, at its line', async () => {
        const result = await compileSource(`\r\n---\r\ntitle: Crlf\r\n---\r\n${step}\r\n`);

        expect(result.diagnostics).toEqual([
          expect.objectContaining({ code: 'ASTRO_GRAM_FRONTMATTER_IGNORED', line: 2 }),
        ]);
      });

      it('warns about a block whose `---` lines end with blanks', async () => {
        const result = await compileSource(`\n---  \ntitle: Blancs\n--- \t\n${step}\n`);

        expect(codes(result)).toEqual(['ASTRO_GRAM_FRONTMATTER_IGNORED']);
      });

      // Gram's grammar: `Frontmatter = "---" nl KeyValue* "---" (nl | end)`.
      it.each([
        ['`----`', '----'],
        ['`--- text`', '--- texte'],
      ])('does not warn about an opening line %s', async (_label, opener) => {
        expect(codes(await compileSource(`\n${opener}\ntitle: Tirets\n---\n${step}\n`))).toEqual([]);
      });

      it('does not warn about a block without its closing `---` line', async () => {
        expect(codes(await compileSource(`\n---\ntitle: Ouvert\n${step}\n`))).toEqual([]);
      });

      it.each([
        ['an opening line `----`', `----\ntitle: Tirets\n---\n${step}\n`],
        ['an opening line `--- text`', `--- texte\ntitle: Tirets\n---\n${step}\n`],
        ['a block without its closing `---` line', `---\ntitle: Ouvert\n${step}\n`],
      ])('does not warn at the start of the file about %s', async (_label, source) => {
        expect(codes(await compileSource(source))).toEqual([]);
      });
    });

    it('does not warn about a `---` block after step text', async () => {
      expect((await compileMisplaced('after-step.gram')).diagnostics).toEqual([]);
    });

    it('does not warn about a recipe without frontmatter', async () => {
      expect((await compileMisplaced('no-frontmatter.gram')).diagnostics).toEqual([]);
    });

    it('does not warn about a frontmatter block that Gram read', async () => {
      const result = await compileMisplaced('read.gram');

      expect(result.recipe.meta).toMatchObject({ title: 'Bien placé' });
      expect(result.diagnostics).toEqual([]);
    });
  });

  // Gram's grammar: `Recipe = bom? Frontmatter? …`. The fixtures open with U+FEFF.
  describe('a file opening with a byte order mark', () => {
    const root = join(fixturesDir, 'frontmatter-bom');
    const compileBom = (file: string) => compileGramFile(join(root, file), { root });

    it('warns at the line of a frontmatter block after a blank line', async () => {
      const result = await compileBom('blank-before.gram');

      expect(result.recipe.meta ?? {}).toEqual({});
      expect(result.diagnostics).toEqual([
        expect.objectContaining({
          severity: 'warning',
          code: 'ASTRO_GRAM_FRONTMATTER_IGNORED',
          file: 'blank-before.gram',
          line: 2,
          column: 1,
        }),
      ]);
      expect(result.diagnostics[0]?.message).toContain('start of the file');
    });

    it('warns about a frontmatter block holding a comment', async () => {
      const result = await compileBom('commented.gram');

      expect(result.recipe.meta ?? {}).toEqual({});
      expect(result.diagnostics).toEqual([
        expect.objectContaining({
          severity: 'warning',
          code: 'ASTRO_GRAM_FRONTMATTER_IGNORED',
          file: 'commented.gram',
          line: 1,
        }),
      ]);
      expect(result.diagnostics[0]?.message).toContain('flat `key: value` lines');
    });

    it('does not warn about a frontmatter block that Gram read', async () => {
      const result = await compileBom('read.gram');

      expect(result.recipe.meta).toMatchObject({ title: 'BOM bien placé' });
      expect(result.diagnostics).toEqual([]);
    });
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

describe('compileGramFile path confinement', () => {
  const recipe = (body: string) => `---\ntitle: T\n---\n${body}\n`;
  let dir: string;
  let base: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'astro-gram-confine-'));
    base = join(dir, 'base');
    await mkdir(join(dir, 'outside'), { recursive: true });
    await mkdir(base);
    await writeFile(join(dir, 'outside/secret.gram'), recipe('Add @salt{1 g}.'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('refuses a module reached through a symlink pointing outside the base directory', async () => {
    await symlink(join(dir, 'outside/secret.gram'), join(base, '_link.gram'));
    await writeFile(join(base, 'uses-link.gram'), recipe('@use "./_link.gram" as &s\n\nMix @flour{100 g} with &s{}.'));

    const result = await compileGramFile(join(base, 'uses-link.gram'), { root: base });

    expect(result.diagnostics).toContainEqual({
      severity: 'error',
      code: 'ASTRO_GRAM_PATH_OUTSIDE_ROOT',
      message: expect.stringContaining('_link.gram'),
      file: 'uses-link.gram',
      line: 4,
      column: 1,
    });
    expect(result.diagnostics.map((d) => d.code)).not.toContain('MODULE_NOT_FOUND');
    expect(result.dependencies.map((d) => d.path)).toEqual(['uses-link.gram']);
    expect(JSON.stringify(result)).not.toContain('Add @salt');
    expect(JSON.stringify(result.diagnostics)).not.toContain(dir);
  });

  it('refuses a module reached through a `paths:` alias whose folder is a symlink pointing outside', async () => {
    await symlink(join(dir, 'outside'), join(base, '_linked'));
    await writeFile(
      join(base, 'uses-alias.gram'),
      recipe('@use "@sec/secret.gram" as &s\n\nMix @flour{100 g} with &s{}.'),
    );

    const result = await compileGramFile(join(base, 'uses-alias.gram'), { root: base, paths: { sec: './_linked' } });

    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        severity: 'error',
        code: 'ASTRO_GRAM_PATH_OUTSIDE_ROOT',
        file: 'uses-alias.gram',
        line: 4,
      }),
    );
    expect(result.dependencies.map((d) => d.path)).toEqual(['uses-alias.gram']);
    expect(JSON.stringify(result)).not.toContain('Add @salt');
  });

  it('refuses a recipe file that is a symlink pointing outside the base directory', async () => {
    await symlink(join(dir, 'outside/secret.gram'), join(base, 'leak.gram'));

    const result = await compileGramFile(join(base, 'leak.gram'), { root: base });

    expect(result.diagnostics).toEqual([
      expect.objectContaining({ severity: 'error', code: 'ASTRO_GRAM_PATH_OUTSIDE_ROOT', file: 'leak.gram' }),
    ]);
    expect(result.source).toBeUndefined();
    expect(JSON.stringify(result)).not.toContain('Add @salt');
    expect(JSON.stringify(result.diagnostics)).not.toContain(dir);
  });

  it('refuses a recipe reached through a symlinked directory pointing outside', async () => {
    await symlink(join(dir, 'outside'), join(base, 'linked'));

    const result = await compileGramFile(join(base, 'linked/secret.gram'), { root: base });

    expect(result.diagnostics).toEqual([
      expect.objectContaining({ severity: 'error', code: 'ASTRO_GRAM_PATH_OUTSIDE_ROOT', file: 'linked/secret.gram' }),
    ]);
  });

  it('follows a symlink that stays inside the base directory', async () => {
    await writeFile(join(base, '_inner.gram'), recipe('Add @salt{1 g}.'));
    await symlink(join(base, '_inner.gram'), join(base, '_alias.gram'));
    await writeFile(
      join(base, 'uses-alias.gram'),
      recipe('@use "./_alias.gram" as &s\n\nMix @flour{100 g} with &s{}.'),
    );

    const result = await compileGramFile(join(base, 'uses-alias.gram'), { root: base });

    expect(result.diagnostics).toEqual([]);
    expect(result.dependencies.map((d) => d.path)).toEqual(['_alias.gram', 'uses-alias.gram']);
  });

  it('refuses a module that is a FIFO instead of hanging on it', async () => {
    execFileSync('mkfifo', [join(base, '_fifo.gram')]);
    await writeFile(join(base, 'uses-fifo.gram'), recipe('@use "./_fifo.gram" as &s\n\nMix @flour{100 g} with &s{}.'));

    const result = await compileGramFile(join(base, 'uses-fifo.gram'), { root: base });

    expect(result.diagnostics).toContainEqual({
      severity: 'error',
      code: 'ASTRO_GRAM_PATH_NOT_FILE',
      message: expect.stringContaining('"_fifo.gram" is not a regular file'),
      file: 'uses-fifo.gram',
      line: 4,
      column: 1,
    });
    expect(result.diagnostics.map((d) => d.code)).not.toContain('MODULE_NOT_FOUND');
    expect(result.dependencies.map((d) => d.path)).toEqual(['uses-fifo.gram']);
    expect(result.missing).toEqual(['_fifo.gram']);
  });

  it('refuses a module that is a directory', async () => {
    await mkdir(join(base, '_dir.gram'));
    await writeFile(join(base, 'uses-dir.gram'), recipe('@use "./_dir.gram" as &s\n\nMix @flour{100 g} with &s{}.'));

    const result = await compileGramFile(join(base, 'uses-dir.gram'), { root: base });

    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({ severity: 'error', code: 'ASTRO_GRAM_PATH_NOT_FILE', file: 'uses-dir.gram', line: 4 }),
    );
  });

  it('refuses a module it cannot check (a link loop) without naming an absolute path', async () => {
    await symlink('_loop2.gram', join(base, '_loop1.gram'));
    await symlink('_loop1.gram', join(base, '_loop2.gram'));
    await writeFile(join(base, 'uses-loop.gram'), recipe('@use "./_loop1.gram" as &s\n\nMix @flour{100 g} with &s{}.'));

    const result = await compileGramFile(join(base, 'uses-loop.gram'), { root: base });

    expect(result.diagnostics).toEqual([
      {
        severity: 'error',
        code: 'ASTRO_GRAM_PATH_UNREADABLE',
        message: expect.stringContaining('"_loop1.gram" could not be checked (ELOOP)'),
        file: 'uses-loop.gram',
        line: 4,
        column: 1,
      },
    ]);
    expect(JSON.stringify(result.diagnostics)).not.toContain(dir);
  });

  it('fails on a base directory that cannot be resolved instead of comparing it as written', async () => {
    const missing = join(dir, 'no-such-base');

    await expect(compileGramFile(join(missing, 'a.gram'), { root: missing })).rejects.toMatchObject({
      kind: 'root-unavailable',
      reason: 'missing',
    });
  });

  it('accepts a base directory that is itself a symlink', async () => {
    await writeFile(join(base, '_inner.gram'), recipe('Add @salt{1 g}.'));
    await writeFile(
      join(base, 'uses-inner.gram'),
      recipe('@use "./_inner.gram" as &s\n\nMix @flour{100 g} with &s{}.'),
    );
    await symlink(base, join(dir, 'base-link'));
    const root = join(dir, 'base-link');

    const result = await compileGramFile(join(root, 'uses-inner.gram'), { root });

    expect(result.diagnostics).toEqual([]);
    expect(result.dependencies.map((d) => d.path)).toEqual(['_inner.gram', 'uses-inner.gram']);
  });
});
