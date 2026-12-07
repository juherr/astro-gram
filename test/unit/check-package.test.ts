// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// The argument handling of scripts/check-package.ts: given a tarball path, it
// checks that tarball (the release build passes the one it uploads) instead
// of packing its own.

import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { repoRoot } from '../helpers.ts';

// Type stripping landed unflagged in Node 22.18; the engines floor is above it.
const [major = 0, minor = 0] = process.versions.node.split('.').map(Number);
const stripsTypes = major > 22 || (major === 22 && minor >= 18);

describe.skipIf(!stripsTypes)('scripts/check-package.ts', () => {
  const cli = join(repoRoot, 'scripts/check-package.ts');
  let workDir = '';

  beforeAll(async () => {
    workDir = await mkdtemp(join(tmpdir(), 'astro-gram-check-package-test-'));
  });
  afterAll(async () => {
    await rm(workDir, { recursive: true, force: true });
  });

  /** Runs the CLI on Node; returns its exit code and both outputs. */
  function run(args: string[], cwd = repoRoot): { status: number; stdout: string; stderr: string } {
    try {
      const stdout = execFileSync(process.execPath, [cli, ...args], {
        cwd,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      return { status: 0, stdout, stderr: '' };
    } catch (error) {
      const { status, stdout, stderr } = error as { status: number; stdout: string; stderr: string };
      return { status, stdout, stderr };
    }
  }

  /** A tarball laid out as npm packs one, holding only a manifest without exports. */
  async function fakeTarball(name: string): Promise<string> {
    const source = join(workDir, `${name}-src`);
    await mkdir(join(source, 'package'), { recursive: true });
    await writeFile(join(source, 'package', 'package.json'), JSON.stringify({ name: 'fake-package' }));
    const tarball = join(workDir, name);
    execFileSync('tar', ['-czf', tarball, '-C', source, 'package']);
    return tarball;
  }

  it('checks the tarball it is given instead of packing its own', async () => {
    const tarball = await fakeTarball('fake-package-0.0.0.tgz');
    const { status, stderr } = run([tarball]);
    expect(status).toBe(1);
    expect(stderr).toContain('problem(s) in fake-package-0.0.0.tgz');
    expect(stderr).toContain('exports');
  });

  it('resolves a relative tarball path against the working directory', async () => {
    await fakeTarball('relative-0.0.0.tgz');
    const { status, stderr } = run(['relative-0.0.0.tgz'], workDir);
    expect(status).toBe(1);
    expect(stderr).toContain('problem(s) in relative-0.0.0.tgz');
  });

  it('exits 2 when the tarball does not exist', () => {
    const { status, stderr } = run([join(workDir, 'missing.tgz')]);
    expect(status).toBe(2);
    expect(stderr).toContain('missing.tgz');
  });

  it('exits 2 when given more than one argument', () => {
    const { status, stderr } = run(['a.tgz', 'b.tgz']);
    expect(status).toBe(2);
    expect(stderr).toContain('usage');
  });
});
