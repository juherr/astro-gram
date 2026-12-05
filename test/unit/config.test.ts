import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readGramConfig } from '../../src/config.ts';

describe('readGramConfig', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'astro-gram-config-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  async function writeConfig(contents: string) {
    await mkdir(join(root, '.gram'), { recursive: true });
    await writeFile(join(root, '.gram', 'config.yaml'), contents);
  }

  it('reads nothing when the project has no `.gram/config.yaml`', async () => {
    expect(await readGramConfig(root)).toEqual({ diagnostics: [] });
  });

  it('reads the `paths` aliases and keeps the file contents', async () => {
    const contents = 'language: fr\npaths:\n  bases: ./shared/bases\n';
    await writeConfig(contents);

    expect(await readGramConfig(root)).toEqual({ paths: { bases: './shared/bases' }, contents, diagnostics: [] });
  });

  it('accepts a file without `paths`', async () => {
    await writeConfig('language: fr\n');

    expect(await readGramConfig(root)).toEqual({ contents: 'language: fr\n', diagnostics: [] });
  });

  it('reports a YAML syntax error with its location', async () => {
    await writeConfig('paths:\n  bases: [unclosed\n');

    const config = await readGramConfig(root);

    expect(config.paths).toBeUndefined();
    expect(config.diagnostics).toEqual([
      expect.objectContaining({ severity: 'error', code: 'ASTRO_GRAM_CONFIG_INVALID', file: '.gram/config.yaml', line: expect.any(Number) }),
    ]);
  });

  it('reports `paths` that are not a map of strings', async () => {
    await writeConfig('paths:\n  bases: [a, b]\n');

    const config = await readGramConfig(root);

    expect(config.paths).toBeUndefined();
    expect(config.diagnostics).toEqual([
      expect.objectContaining({ severity: 'error', code: 'ASTRO_GRAM_CONFIG_INVALID', file: '.gram/config.yaml', message: expect.stringMatching(/paths/) }),
    ]);
  });
});
