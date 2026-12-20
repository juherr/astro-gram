// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// Writes the CycloneDX SBOM of a packed tarball (rules and scope in
// scripts/release-sbom-rules.ts):
//
//   node scripts/release-sbom.ts [--npm] <tarball> <out-dir>
//
// `--npm` states that the tarball is the one published on npm (the release
// workflow passes it): the root then names the registry's tarball URL as its
// distribution. Without it, no distribution reference is written.
//
// Unpacks the tarball into a temporary folder, drops its dev and peer
// dependencies, locks the rest with `npm install --package-lock-only
// --ignore-scripts` (registry metadata only: no package is installed and no
// script runs), then runs `npm sbom --package-lock-only --sbom-format
// cyclonedx --sbom-type library` and ties the result to the tarball. Writes
// `<out-dir>/<name>-<version>.cdx.json`. Needs npm >= 10 and tar on PATH.

import { type ExecFileSyncOptionsWithStringEncoding, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { completeSbom, consumerManifest, type Manifest, sbomFileName } from './release-sbom-rules.ts';

const args = process.argv.slice(2);
const npmDistribution = args[0] === '--npm';
const [tarballArg, outDir, extra] = npmDistribution ? args.slice(1) : args;
if (tarballArg === undefined || outDir === undefined || extra !== undefined || tarballArg.startsWith('-')) {
  console.error('Usage: node scripts/release-sbom.ts [--npm] <tarball> <out-dir>');
  process.exit(2);
}

const tarballPath = resolve(tarballArg);
const work = mkdtempSync(join(tmpdir(), 'astro-gram-sbom-'));
try {
  const bytes = readFileSync(tarballPath);
  const pkgDir = join(work, 'package');
  mkdirSync(pkgDir);
  execFileSync('tar', ['-xzf', tarballPath, '-C', pkgDir, '--strip-components=1'], { stdio: 'inherit' });
  const manifest = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')) as Manifest;
  writeFileSync(join(pkgDir, 'package.json'), `${JSON.stringify(consumerManifest(manifest), null, 2)}\n`);
  const npm: ExecFileSyncOptionsWithStringEncoding = {
    cwd: pkgDir,
    stdio: ['ignore', 'pipe', 'inherit'],
    encoding: 'utf8',
  };
  execFileSync('npm', ['install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund'], npm);
  const raw = execFileSync(
    'npm',
    ['sbom', '--package-lock-only', '--sbom-format', 'cyclonedx', '--sbom-type', 'library'],
    { ...npm, maxBuffer: 64 * 1024 * 1024 },
  );
  const sbom = completeSbom(JSON.parse(raw), {
    manifest,
    tarball: basename(tarballPath),
    sha256: createHash('sha256').update(bytes).digest('hex'),
    sha512: createHash('sha512').update(bytes).digest('hex'),
    npmDistribution,
  });
  mkdirSync(outDir, { recursive: true });
  const file = join(outDir, sbomFileName(manifest));
  writeFileSync(file, `${JSON.stringify(sbom, null, 2)}\n`);
  const count = Array.isArray(sbom.components) ? sbom.components.length : 0;
  console.log(`SBOM of ${manifest.name}@${manifest.version}: ${count} components, ${file}`);
} catch (error) {
  console.error(`::error::${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  rmSync(work, { recursive: true, force: true });
}
