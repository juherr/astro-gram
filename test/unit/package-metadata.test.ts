// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from '../helpers.ts';

interface Manifest {
  version?: string;
  private?: boolean;
  repository?: { type?: string; url?: string };
  homepage?: string;
  bugs?: { url?: string };
  author?: string;
  publishConfig?: { access?: string; provenance?: boolean };
  files?: string[];
}

const manifest = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf-8')) as Manifest;

describe('package.json metadata', () => {
  it('stays private until the licensing boxes of the first release are ticked', () => {
    expect(manifest.private).toBe(true);
  });

  it('points at the GitHub repository with the exact URL npm provenance checks', () => {
    expect(manifest.repository).toEqual({ type: 'git', url: 'git+https://github.com/juherr/astro-gram.git' });
    expect(manifest.homepage).toBe('https://github.com/juherr/astro-gram#readme');
    expect(manifest.bugs).toEqual({ url: 'https://github.com/juherr/astro-gram/issues' });
  });

  it('names the author without an email address', () => {
    expect(manifest.author).toBe('Julien Herr');
  });

  it('publishes publicly with provenance', () => {
    expect(manifest.publishConfig).toEqual({ access: 'public', provenance: true });
  });

  it('ships the changelog', () => {
    expect(manifest.files).toContain('CHANGELOG.md');
  });

  it('carries the version of the latest changelog heading, which the release tag must match', () => {
    const changelog = readFileSync(join(repoRoot, 'CHANGELOG.md'), 'utf-8');
    const latest = /^## \[(\d+\.\d+\.\d+)\]/m.exec(changelog)?.[1];

    expect(latest).toBeDefined();
    expect(manifest.version).toBe(latest);
  });
});
