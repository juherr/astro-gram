// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// The release SBOM rules (scripts/release-sbom-rules.ts), on handwritten
// `npm sbom` output: no network. test/integration/release-sbom.test.ts runs
// the script on a real `npm pack` tarball.

import { describe, expect, it } from 'vitest';
import { completeSbom, consumerManifest, SbomError, sbomFileName } from '../../scripts/release-sbom-rules.ts';

const manifest = {
  name: 'astro-gram',
  version: '1.0.0',
  dependencies: { yaml: '^2.9.1' },
  devDependencies: { vitest: '^4.0.0' },
  peerDependencies: { astro: '^7.4.0' },
  peerDependenciesMeta: { astro: { optional: false } },
};

const npmSbom = () => ({
  bomFormat: 'CycloneDX',
  specVersion: '1.5',
  metadata: {
    component: {
      'bom-ref': 'astro-gram@1.0.0',
      type: 'library',
      name: 'package',
      version: '1.0.0',
      purl: 'pkg:npm/astro-gram@1.0.0',
      properties: [{ name: 'cdx:npm:package:path', value: '' }],
      externalReferences: [{ type: 'vcs', url: 'git+https://github.com/juherr/astro-gram.git' }],
    },
  },
  components: [{ name: 'yaml', version: '2.9.1', scope: 'required', purl: 'pkg:npm/yaml@2.9.1' }],
  dependencies: [{ ref: 'astro-gram@1.0.0', dependsOn: ['yaml@2.9.1'] }],
});

const facts = { manifest, tarball: 'astro-gram-1.0.0.tgz', sha256: 'a'.repeat(64), sha512: 'b'.repeat(128) };

describe('consumerManifest', () => {
  it('drops the dev and peer dependencies, and keeps the rest', () => {
    expect(consumerManifest(manifest)).toEqual({
      name: 'astro-gram',
      version: '1.0.0',
      dependencies: { yaml: '^2.9.1' },
    });
    expect(manifest.devDependencies).toBeDefined();
  });
});

describe('completeSbom', () => {
  it('ties the root component to the tarball', () => {
    const sbom = completeSbom(npmSbom(), facts) as { metadata: { component: Record<string, unknown> } };
    const root = sbom.metadata.component;
    expect(root.name).toBe('astro-gram');
    expect(root.hashes).toEqual([
      { alg: 'SHA-256', content: 'a'.repeat(64) },
      { alg: 'SHA-512', content: 'b'.repeat(128) },
    ]);
    expect(root.externalReferences).toEqual([{ type: 'vcs', url: 'git+https://github.com/juherr/astro-gram.git' }]);
    expect(root.properties).toEqual([
      { name: 'astro-gram:tarball', value: 'astro-gram-1.0.0.tgz' },
      { name: 'astro-gram:peerDependency', value: 'astro@^7.4.0' },
    ]);
  });

  it('names the npm registry as distribution only when the tarball is published there', () => {
    const published = completeSbom(npmSbom(), { ...facts, npmDistribution: true }) as {
      metadata: { component: Record<string, unknown> };
    };
    expect(published.metadata.component.externalReferences).toEqual([
      { type: 'vcs', url: 'git+https://github.com/juherr/astro-gram.git' },
      { type: 'distribution', url: 'https://registry.npmjs.org/astro-gram/-/astro-gram-1.0.0.tgz' },
    ]);
    const local = completeSbom(npmSbom(), facts) as { metadata: { component: Record<string, unknown> } };
    expect(JSON.stringify(local)).not.toContain('registry.npmjs.org');
  });

  it('keeps the components and dependency graph as npm wrote them', () => {
    const sbom = completeSbom(npmSbom(), facts);
    expect(sbom.components).toEqual(npmSbom().components);
    expect(sbom.dependencies).toEqual(npmSbom().dependencies);
  });

  it('refuses an SBOM of another package or version', () => {
    const other = npmSbom();
    other.metadata.component.purl = 'pkg:npm/astro-gram@0.9.0';
    expect(() => completeSbom(other, facts)).toThrow(/not pkg:npm\/astro-gram@1\.0\.0/);
    expect(() => completeSbom({ bomFormat: 'SPDX' }, facts)).toThrow(SbomError);
  });

  it('refuses a dev dependency, a peer dependency or an unversioned component', () => {
    const dev = npmSbom();
    dev.components.push({ name: 'vitest', version: '4.0.0', scope: 'excluded', purl: 'pkg:npm/vitest@4.0.0' });
    expect(() => completeSbom(dev, facts)).toThrow(/vitest@4\.0\.0 is a dev dependency/);
    const peer = npmSbom();
    peer.components.push({ name: 'astro', version: '7.5.2', scope: 'required', purl: 'pkg:npm/astro@7.5.2' });
    expect(() => completeSbom(peer, facts)).toThrow(/astro is a peer dependency/);
    const bare = npmSbom() as { components: unknown[] };
    bare.components.push({ name: 'x' });
    expect(() => completeSbom(bare, facts)).toThrow(/no name or version/);
  });

  it('refuses digests that are not hex', () => {
    expect(() => completeSbom(npmSbom(), { ...facts, sha256: 'x' })).toThrow(/SHA-256/);
    expect(() => completeSbom(npmSbom(), { ...facts, sha512: 'A'.repeat(128) })).toThrow(/SHA-512/);
  });
});

describe('sbomFileName', () => {
  it('names the asset after the package and version', () => {
    expect(sbomFileName(manifest)).toBe('astro-gram-1.0.0.cdx.json');
    expect(sbomFileName({ name: '@scope/pkg', version: '2.0.0' })).toBe('scope-pkg-2.0.0.cdx.json');
  });
});
