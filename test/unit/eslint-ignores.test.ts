// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';
import { repoRoot } from '../helpers.ts';

// `bun run lint` runs `eslint .`, which does not read .gitignore: untracked
// local folders (agent worktrees, tooling state) must not reach it.
describe('eslint.config.js', () => {
  const eslint = new ESLint({ cwd: repoRoot });

  const gitignored = readFileSync(join(repoRoot, '.gitignore'), 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#') && line.endsWith('/'));

  it.each(gitignored)('ignores the gitignored folder %s', async (folder) => {
    expect(await eslint.isPathIgnored(join(repoRoot, folder, 'probe.ts'))).toBe(true);
  });

  it('ignores the agent worktrees under .claude/', async () => {
    expect(await eslint.isPathIgnored(join(repoRoot, '.claude/worktrees/agent-x/src/view.ts'))).toBe(true);
  });

  it('still lints the sources', async () => {
    expect(await eslint.isPathIgnored(join(repoRoot, 'src/view.ts'))).toBe(false);
  });
});
