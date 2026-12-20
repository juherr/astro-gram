// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// The GitHub release notes of release.yml (scripts/release-notes-rules.ts),
// on handwritten changelogs, and on the repository's own CHANGELOG.md.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from '../helpers.ts';
import {
  changelogSection,
  type PackageFacts,
  ReleaseNotesError,
  releaseNotes,
  sha256File,
} from '../../scripts/release-notes-rules.ts';

const changelog = `# Changelog

Intro.

## [1.1.0] - Not released yet

### Added

- Something next

## [1.0.0] - 2026-12-19

1.0.0 is the first release.

### Added

- Add a thing (#1)

## [0.9.0] - 2026-12-01

### Fixed

- Fix a bug

[0.9.0]: https://example.com/0.9.0
`;

const facts: PackageFacts = {
  name: 'astro-gram',
  version: '1.0.0',
  tarball: 'astro-gram-1.0.0.tgz',
  sha256: 'e'.repeat(64),
  commit: 'a'.repeat(40),
  runUrl: 'https://github.com/juherr/astro-gram/actions/runs/1',
};

describe('changelogSection', () => {
  it('returns the body of a dated section, up to the next heading', () => {
    expect(changelogSection(changelog, '1.0.0')).toBe('1.0.0 is the first release.\n\n### Added\n\n- Add a thing (#1)');
  });

  it('stops the last section at the link definitions', () => {
    expect(changelogSection(changelog, '0.9.0')).toBe('### Fixed\n\n- Fix a bug');
  });

  it('refuses a missing, undated or empty section', () => {
    expect(() => changelogSection(changelog, '2.0.0')).toThrow(/no "## \[2\.0\.0\]" section/);
    expect(() => changelogSection(changelog, '1.1.0')).toThrow(/not dated/);
    expect(() => changelogSection('## [1.0.0] - 2026-12-19\n\n## [0.9.0] - 2026-12-01\n- x\n', '1.0.0')).toThrow(
      /empty/,
    );
  });

  it('refuses a version that is not one', () => {
    expect(() => changelogSection(changelog, '1.0')).toThrow(ReleaseNotesError);
    expect(() => changelogSection(changelog, '1.0.0]')).toThrow(ReleaseNotesError);
  });

  it('finds the section of the version of package.json in CHANGELOG.md', () => {
    const { version } = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')) as { version: string };
    const section = changelogSection(readFileSync(join(repoRoot, 'CHANGELOG.md'), 'utf8'), version);
    expect(section).not.toMatch(/^## /m);
    expect(section.length).toBeGreaterThan(0);
  });
});

describe('releaseNotes', () => {
  it('appends the package facts to the changelog section', () => {
    const notes = releaseNotes(changelog, facts);
    expect(notes.startsWith('1.0.0 is the first release.\n')).toBe(true);
    expect(notes).toContain('### Package');
    expect(notes).toContain('https://www.npmjs.com/package/astro-gram/v/1.0.0');
    expect(notes).toContain(`- SHA-256: \`${'e'.repeat(64)}\``);
    expect(notes).toContain(`- Source commit: \`${'a'.repeat(40)}\``);
    expect(notes).toContain('- Release run: https://github.com/juherr/astro-gram/actions/runs/1');
    expect(notes.endsWith('\n')).toBe(true);
  });

  it('refuses facts it cannot vouch for', () => {
    expect(() => releaseNotes(changelog, { ...facts, sha256: 'E'.repeat(64) })).toThrow(/SHA-256/);
    expect(() => releaseNotes(changelog, { ...facts, commit: 'main' })).toThrow(/commit/);
    expect(() => releaseNotes(changelog, { ...facts, runUrl: 'http://x' })).toThrow(/https/);
    expect(() => releaseNotes(changelog, { ...facts, tarball: '../x.tgz' })).toThrow(/tarball/);
  });
});

describe('sha256File', () => {
  it('writes the sha256sum format', () => {
    expect(sha256File(facts)).toBe(`${'e'.repeat(64)}  astro-gram-1.0.0.tgz\n`);
  });
});

describe('scripts/release-notes.ts', () => {
  it('writes notes.md and the .sha256 that sha256sum -c accepts', () => {
    const dir = mkdtempSync(join(tmpdir(), 'astro-gram-release-notes-'));
    try {
      const { version } = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')) as { version: string };
      const tarball = join(dir, `astro-gram-${version}.tgz`);
      writeFileSync(tarball, 'not really a tarball');
      execFileSync(process.execPath, [join(repoRoot, 'scripts/release-notes.ts'), tarball, join(dir, 'out')], {
        cwd: repoRoot,
        env: {
          ...process.env,
          GITHUB_SHA: 'a'.repeat(40),
          GITHUB_SERVER_URL: 'https://github.com',
          GITHUB_REPOSITORY: 'juherr/astro-gram',
          GITHUB_RUN_ID: '42',
        },
        stdio: 'pipe',
      });
      expect(readFileSync(join(dir, 'out/notes.md'), 'utf8')).toContain('/actions/runs/42');
      writeFileSync(join(dir, 'out/assets', `astro-gram-${version}.tgz`), 'not really a tarball');
      const check = execFileSync('sha256sum', ['-c', `astro-gram-${version}.tgz.sha256`], {
        cwd: join(dir, 'out/assets'),
        encoding: 'utf8',
      });
      expect(check).toContain(': OK');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('fails without the run facts', () => {
    const dir = mkdtempSync(join(tmpdir(), 'astro-gram-release-notes-'));
    try {
      const tarball = join(dir, 'astro-gram-0.0.0.tgz');
      writeFileSync(tarball, 'x');
      const env = { ...process.env };
      delete env.GITHUB_SHA;
      expect(() =>
        execFileSync(process.execPath, [join(repoRoot, 'scripts/release-notes.ts'), tarball, join(dir, 'out')], {
          cwd: repoRoot,
          env,
          stdio: 'pipe',
        }),
      ).toThrow(/GITHUB_SHA is not set/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
