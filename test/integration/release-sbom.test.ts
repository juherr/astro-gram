// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// scripts/release-sbom.ts on a real `npm pack` tarball of the repository, as
// release.yml runs it (#99): the SBOM lists exactly the packages the tarball's
// `dependencies` bring, never Astro (a peer) nor a dev dependency, and
// carries the tarball's digests. Resolves registry metadata, like a consumer.

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { repoRoot } from '../helpers.ts';

const run = promisify(execFile);
const pkg = JSON.parse(await readFile(join(repoRoot, 'package.json'), 'utf8')) as {
  name: string;
  version: string;
  dependencies: Record<string, string>;
  peerDependencies: Record<string, string>;
};

interface Component {
  name: string;
  version: string;
  scope?: string;
  hashes?: { alg: string; content: string }[];
  licenses?: unknown[];
}
interface Sbom {
  bomFormat: string;
  metadata: { component: Component & { purl: string; properties: { name: string; value: string }[] } };
  components: Component[];
  dependencies: { ref: string; dependsOn?: string[] }[];
}

let dir: string;
let tarball: string;
let sbom: Sbom;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'astro-gram-release-sbom-'));
  await run('npm', ['pack', '--pack-destination', dir], { cwd: repoRoot });
  const [file] = (await readdir(dir)).filter((name) => name.endsWith('.tgz'));
  if (file === undefined) throw new Error('npm pack wrote no tarball');
  tarball = join(dir, file);
  await run(process.execPath, [join(repoRoot, 'scripts/release-sbom.ts'), tarball, join(dir, 'out')], {
    cwd: repoRoot,
  });
  sbom = JSON.parse(await readFile(join(dir, 'out', `${pkg.name}-${pkg.version}.cdx.json`), 'utf8')) as Sbom;
}, 120_000);

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('the release SBOM of the packed tarball', () => {
  it('has the package as root, with the tarball digests', async () => {
    const bytes = await readFile(tarball);
    expect(sbom.bomFormat).toBe('CycloneDX');
    expect(sbom.metadata.component.name).toBe(pkg.name);
    expect(sbom.metadata.component.purl).toBe(`pkg:npm/${pkg.name}@${pkg.version}`);
    expect(sbom.metadata.component.hashes).toEqual([
      { alg: 'SHA-256', content: createHash('sha256').update(bytes).digest('hex') },
      { alg: 'SHA-512', content: createHash('sha512').update(bytes).digest('hex') },
    ]);
  });

  it('depends directly on exactly the declared dependencies', () => {
    const root = sbom.dependencies.find((entry) => entry.ref === `${pkg.name}@${pkg.version}`);
    const direct = (root?.dependsOn ?? []).map((ref) => ref.slice(0, ref.lastIndexOf('@'))).sort();
    expect(direct).toEqual(Object.keys(pkg.dependencies).sort());
  });

  it('lists no peer dependency nor any excluded (dev) component, and versions and licenses every component', () => {
    const names = new Set(sbom.components.map((component) => component.name));
    for (const peer of Object.keys(pkg.peerDependencies)) expect(names.has(peer)).toBe(false);
    for (const component of sbom.components) {
      expect(component.version, component.name).toMatch(/^\d+\.\d+\.\d+/);
      expect(component.scope, component.name).not.toBe('excluded');
      expect(component.licenses?.length ?? 0, component.name).toBeGreaterThan(0);
    }
    expect(sbom.metadata.component.properties).toContainEqual({
      name: 'astro-gram:peerDependency',
      value: `astro@${pkg.peerDependencies.astro}`,
    });
  });
});
