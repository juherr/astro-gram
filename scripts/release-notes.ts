// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// Writes the GitHub release notes and the tarball's `.sha256` for release.yml
// (rules in scripts/release-notes-rules.ts):
//
//   node scripts/release-notes.ts <tarball> <out-dir>
//
// Reads package.json and CHANGELOG.md of the current directory, and
// GITHUB_SHA, GITHUB_SERVER_URL, GITHUB_REPOSITORY and GITHUB_RUN_ID, which
// GitHub Actions sets. Writes `<out-dir>/notes.md` and
// `<out-dir>/assets/<tarball>.sha256`. Exits 1 on any problem: a release
// without its changelog section is not created.

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { releaseNotes, sha256File } from './release-notes-rules.ts';

const [tarballPath, outDir] = process.argv.slice(2);
if (tarballPath === undefined || outDir === undefined) {
  console.error('Usage: node scripts/release-notes.ts <tarball> <out-dir>');
  process.exit(2);
}

const env = (name: string): string => {
  const value = process.env[name];
  if (value === undefined || value === '') throw new Error(`${name} is not set`);
  return value;
};

try {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { name: string; version: string };
  const tarball = basename(tarballPath);
  const sha256 = createHash('sha256').update(readFileSync(tarballPath)).digest('hex');
  const facts = {
    name: pkg.name,
    version: pkg.version,
    tarball,
    sha256,
    commit: env('GITHUB_SHA'),
    runUrl: `${env('GITHUB_SERVER_URL')}/${env('GITHUB_REPOSITORY')}/actions/runs/${env('GITHUB_RUN_ID')}`,
  };
  const notes = releaseNotes(readFileSync('CHANGELOG.md', 'utf8'), facts);
  mkdirSync(join(outDir, 'assets'), { recursive: true });
  writeFileSync(join(outDir, 'notes.md'), notes);
  writeFileSync(join(outDir, 'assets', `${tarball}.sha256`), sha256File(facts));
  console.log(`Release notes for ${pkg.name} ${pkg.version}: ${tarball} ${sha256}`);
} catch (error) {
  console.error(`::error::${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
