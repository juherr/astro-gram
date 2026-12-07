// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// `bun run check:package [tarball]`: lists and extracts a package tarball and
// runs the checks of test/package-check.ts on it. Without an argument it packs
// the package with `npm pack` into a temporary folder first; with one, it
// checks that tarball as is (the release build passes the one it uploads).
// Exits 1 with one line per problem, 2 on a usage error.

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPackage, type PackageManifest } from '../test/package-check.ts';

const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);

if (args.length > 1) {
  console.error('check:package: usage: check-package.ts [tarball]');
  process.exit(2);
}
const given = args[0] === undefined ? undefined : resolve(args[0]);
if (given !== undefined && !existsSync(given)) {
  console.error(`check:package: no tarball at ${given}`);
  process.exit(2);
}

const workDir = await mkdtemp(join(tmpdir(), 'astro-gram-check-package-'));

try {
  let tarball = given;
  if (tarball === undefined) {
    const packed = JSON.parse(
      execFileSync('npm', ['pack', '--pack-destination', workDir, '--json'], { cwd: repoRoot, encoding: 'utf-8' }),
    ) as { filename: string }[];
    tarball = join(workDir, packed[0]?.filename ?? '');
  }
  const filename = basename(tarball);

  // npm puts every file under `package/`.
  const paths = execFileSync('tar', ['-tzf', tarball], { encoding: 'utf-8' })
    .split('\n')
    .filter((entry) => entry !== '' && !entry.endsWith('/'))
    .map((entry) => entry.replace(/^package\//, ''));
  const extracted = join(workDir, 'x');
  await mkdir(extracted);
  execFileSync('tar', ['-xzf', tarball, '-C', extracted]);

  const files: Record<string, string> = {};
  for (const path of paths) files[path] = await readFile(join(extracted, 'package', path), 'utf-8');
  const manifest = JSON.parse(files['package.json'] ?? '{}') as PackageManifest;

  const problems = checkPackage(manifest, files);
  if (problems.length > 0) {
    console.error(`check:package: ${problems.length} problem(s) in ${filename}:`);
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exitCode = 1;
  } else {
    console.log(`check:package: ${filename}, ${paths.length} files, all checks passed`);
  }
} finally {
  await rm(workDir, { recursive: true, force: true });
}
