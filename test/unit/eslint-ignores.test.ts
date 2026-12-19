// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';
import { repoRoot } from '../helpers.ts';

// `bun run lint` runs `eslint .`, which does not read .gitignore by itself:
// eslint.config.js imports it. Three sets of paths are told apart here: the
// tracked project files ESLint lints, the tracked fixtures it leaves alone on
// purpose, and the local files and folders .gitignore lists.
function gitLsFiles(): string {
  try {
    return execFileSync('git', ['ls-files', '-z'], { cwd: repoRoot, encoding: 'utf8' });
  } catch (error) {
    throw new Error(
      'test/unit/eslint-ignores.test.ts lists the tracked files with `git ls-files`: run it in a Git checkout.',
      {
        cause: error,
      },
    );
  }
}

describe('eslint.config.js', () => {
  const patterns = readFileSync(join(repoRoot, '.gitignore'), 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
  // A concrete path each pattern stands for: `*` replaced by a name.
  const probe = (pattern: string) => pattern.replaceAll('*', 'probe');
  const folders = patterns.filter((pattern) => pattern.endsWith('/'));
  const files = patterns.filter((pattern) => !pattern.endsWith('/'));

  const eslint = new ESLint({ cwd: repoRoot });
  const ignored = (path: string) => eslint.isPathIgnored(join(repoRoot, path));
  // ESLint also skips a file no configuration matches (a `.log`, `.DS_Store`):
  // configuring those names leaves only the ignore patterns to decide.
  const everyFile = new ESLint({
    cwd: repoRoot,
    overrideConfig: { files: [...files.map((pattern) => `**/${probe(pattern)}`), '**/probe.txt'], rules: {} },
  });
  const ignoredAnyFile = (path: string) => everyFile.isPathIgnored(join(repoRoot, path));

  // The probes stand for the patterns only within this subset of the
  // gitignore grammar: no negation (`!`), escape, character class, `?` or
  // `**`. A pattern outside it fails here, so the probes are extended with it.
  it('keeps .gitignore within the grammar its probes cover', () => {
    expect(files.length).toBeGreaterThan(0);
    expect(patterns.filter((pattern) => /^!|[\\[\]?]|\*\*/.test(pattern))).toEqual([]);
  });

  it.each(folders)('ignores the gitignored folder %s', async (folder) => {
    expect(await ignored(join(probe(folder), 'probe.ts'))).toBe(true);
  });

  it.each(files)('ignores the gitignored file pattern %s, at the root and below', async (pattern) => {
    expect(await ignoredAnyFile(probe(pattern))).toBe(true);
    if (!pattern.includes('/')) expect(await ignoredAnyFile(join('src', probe(pattern)))).toBe(true);
  });

  it('matches any file outside the ignore patterns once its name is configured', async () => {
    expect(await ignoredAnyFile('src/probe.txt')).toBe(false);
  });

  it('ignores the agent worktrees under .claude/', async () => {
    expect(await ignored('.claude/worktrees/agent-x/src/view.ts')).toBe(true);
  });

  // The files ESLint is configured for (eslint.config.js): scripts, TypeScript and Astro.
  // Tracked files come from Git, the only list that leaves out local folders:
  // these tests need a Git checkout, as CI and every clone have.
  const tracked = gitLsFiles()
    .split('\0')
    .filter((path) => /\.(?:[cm]?js|[cm]?ts|astro)$/.test(path));
  const fixtures = tracked.filter((path) => path.startsWith('test/fixtures/'));
  const project = tracked.filter((path) => !path.startsWith('test/fixtures/'));

  it('lints every tracked file outside the fixtures', async () => {
    expect(project).toContain('src/view.ts');
    const skipped: string[] = [];
    for (const path of project) if (await ignored(path)) skipped.push(path);
    expect(skipped).toEqual([]);
  });

  it('leaves every tracked fixture alone', async () => {
    expect(fixtures.length).toBeGreaterThan(0);
    const linted: string[] = [];
    for (const path of fixtures) if (!(await ignored(path))) linted.push(path);
    expect(linted).toEqual([]);
  });
});
