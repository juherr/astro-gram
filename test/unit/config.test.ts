// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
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

  it('reads the `paths` aliases', async () => {
    await writeConfig('language: fr\npaths:\n  bases: ./shared/bases\n');

    expect(await readGramConfig(root)).toEqual({ paths: { bases: './shared/bases' }, diagnostics: [] });
  });

  it('accepts a file without `paths`', async () => {
    await writeConfig('language: fr\n');

    expect(await readGramConfig(root)).toEqual({ diagnostics: [] });
  });

  it('reports a YAML syntax error with its location', async () => {
    await writeConfig('paths:\n  bases: [unclosed\n');

    const config = await readGramConfig(root);

    expect(config.paths).toBeUndefined();
    expect(config.diagnostics).toEqual([
      expect.objectContaining({
        severity: 'error',
        code: 'ASTRO_GRAM_CONFIG_INVALID',
        file: '.gram/config.yaml',
        line: expect.any(Number),
      }),
    ]);
  });

  it('reports `paths` that are not a map of strings', async () => {
    await writeConfig('paths:\n  bases: [a, b]\n');

    const config = await readGramConfig(root);

    expect(config.paths).toBeUndefined();
    expect(config.diagnostics).toEqual([
      expect.objectContaining({
        severity: 'error',
        code: 'ASTRO_GRAM_CONFIG_INVALID',
        file: '.gram/config.yaml',
        message: expect.stringMatching(/paths/),
      }),
    ]);
  });
});

describe('readGramConfig confinement', () => {
  let dir: string;
  let project: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'astro-gram-config-confine-'));
    project = join(dir, 'project');
    await mkdir(join(project, '.gram'), { recursive: true });
    await mkdir(join(dir, 'outside'));
    await writeFile(join(dir, 'outside/config.yaml'), 'paths:\n  bases: ./secret\n');
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const outsideError = {
    severity: 'error',
    code: 'ASTRO_GRAM_PATH_OUTSIDE_ROOT',
    file: '.gram/config.yaml',
    message: expect.stringMatching(/outside the base directory/),
  };

  it('refuses a config file that is a symlink pointing outside the base directory', async () => {
    await symlink(join(dir, 'outside/config.yaml'), join(project, '.gram/config.yaml'));

    const config = await readGramConfig(project);

    expect(config.paths).toBeUndefined();
    expect(config.diagnostics).toEqual([expect.objectContaining(outsideError)]);
    expect(config.diagnostics[0]?.message).not.toContain(dir);
  });

  it('refuses a config file reached through a symlinked `.gram` directory pointing outside', async () => {
    await rm(join(project, '.gram'), { recursive: true });
    await symlink(join(dir, 'outside'), join(project, '.gram'));

    const config = await readGramConfig(project);

    expect(config.paths).toBeUndefined();
    expect(config.diagnostics).toEqual([expect.objectContaining(outsideError)]);
  });

  it('follows a symlink that stays inside the base directory', async () => {
    await writeFile(join(project, 'gram.yaml'), 'paths:\n  bases: ./shared/bases\n');
    await symlink(join(project, 'gram.yaml'), join(project, '.gram/config.yaml'));

    expect(await readGramConfig(project)).toEqual({ paths: { bases: './shared/bases' }, diagnostics: [] });
  });

  it('reads the config of a base directory reached through a symlink', async () => {
    await writeFile(join(project, '.gram/config.yaml'), 'paths:\n  bases: ./shared/bases\n');
    await symlink(project, join(dir, 'linked-project'));

    expect(await readGramConfig(join(dir, 'linked-project'))).toEqual({
      paths: { bases: './shared/bases' },
      diagnostics: [],
    });
  });

  it('refuses a config file that is a FIFO instead of hanging on it', async () => {
    execFileSync('mkfifo', [join(project, '.gram/config.yaml')]);

    expect(await readGramConfig(project)).toEqual({
      diagnostics: [
        {
          severity: 'error',
          code: 'ASTRO_GRAM_CONFIG_INVALID',
          file: '.gram/config.yaml',
          message: 'The file is not a regular file (a directory, a FIFO or a device).',
        },
      ],
    });
  });

  it('reports a config file caught in a link loop as unreadable', async () => {
    await symlink('config.yaml', join(project, '.gram/config.yaml'));

    expect((await readGramConfig(project)).diagnostics).toEqual([
      expect.objectContaining({
        code: 'ASTRO_GRAM_CONFIG_INVALID',
        message: expect.stringMatching(/could not be read: ELOOP/),
      }),
    ]);
  });

  it('refuses a config path that is a directory', async () => {
    await mkdir(join(project, '.gram/config.yaml'));

    expect((await readGramConfig(project)).diagnostics).toEqual([
      expect.objectContaining({
        code: 'ASTRO_GRAM_CONFIG_INVALID',
        message: expect.stringMatching(/not a regular file/),
      }),
    ]);
  });

  it.each([
    ['is missing', 'no-such-project', 'The base directory does not exist.'],
    ['is a file', 'outside/config.yaml', 'The base directory is not a directory.'],
  ])('reports a base directory that %s instead of comparing it as written', async (_, path, message) => {
    const config = await readGramConfig(join(dir, path));

    expect(config).toEqual({
      diagnostics: [{ severity: 'error', code: 'ASTRO_GRAM_BASE_UNAVAILABLE', file: '.', message }],
    });
    expect(JSON.stringify(config)).not.toContain(dir);
  });

  it('reads nothing when the config file is a dangling symlink', async () => {
    await symlink(join(dir, 'outside/missing.yaml'), join(project, '.gram/config.yaml'));

    expect(await readGramConfig(project)).toEqual({ diagnostics: [] });
  });
});
