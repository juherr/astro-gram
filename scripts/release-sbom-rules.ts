// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// The rules of the release SBOM (#99), built by scripts/release-sbom.ts in
// the `build` job of release.yml and attached to the GitHub release. Pure
// functions on parsed JSON, so test/unit/release-sbom.test.ts needs no file
// or network. Node builtins only.
//
// What the SBOM covers: the packed tarball (its SHA-256 and SHA-512 on the
// root component) and the dependencies it distributes, `dependencies` of its
// own package.json, as npm resolves them at release time. `npm sbom` reads a
// lockfile, so scripts/release-sbom.ts locks the tarball's package.json
// without its `devDependencies` (never installed by a consumer) and its
// `peerDependencies` (Astro, which the consuming site provides and which
// astro-gram does not distribute); `npm sbom --omit peer` cannot do that
// alone, since it also drops the dependencies astro-gram shares with Astro.
// The peer ranges are kept as properties of the root component.

export class SbomError extends Error {}

const SHA256 = /^[0-9a-f]{64}$/;
const SHA512 = /^[0-9a-f]{128}$/;

type Json = Record<string, unknown>;

const isRecord = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export interface Manifest {
  name: string;
  version: string;
  peerDependencies?: Record<string, string>;
  [key: string]: unknown;
}

/** The tarball's package.json as a consumer installs it: no dev or peer dependencies. */
export function consumerManifest(manifest: Manifest): Manifest {
  const { devDependencies, peerDependencies, peerDependenciesMeta, ...rest } = manifest;
  void devDependencies;
  void peerDependencies;
  void peerDependenciesMeta;
  return rest as Manifest;
}

export interface TarballFacts {
  /** `name` and `version` of the tarball's package.json. */
  manifest: Manifest;
  /** The `npm pack` file name. */
  tarball: string;
  /** Lowercase hex digests of the tarball. */
  sha256: string;
  sha512: string;
  /**
   * Whether this tarball is the one published on the npm registry: only then
   * does the root name the registry's tarball URL as its distribution. A
   * private or local tarball gets no distribution reference.
   */
  npmDistribution?: boolean;
}

/**
 * Ties an `npm sbom --sbom-format cyclonedx` document to the tarball: checks
 * that its root component is that package and version, that every component
 * is versioned and none is a dev or peer dependency, then records the
 * tarball's digests, its registry URL (published tarballs only) and the peer ranges on the root.
 * Returns a new document.
 */
export function completeSbom(sbom: unknown, facts: TarballFacts): Json {
  if (!isRecord(sbom) || sbom.bomFormat !== 'CycloneDX') throw new SbomError('Not a CycloneDX document');
  if (!SHA256.test(facts.sha256)) throw new SbomError(`Not a SHA-256: ${JSON.stringify(facts.sha256)}`);
  if (!SHA512.test(facts.sha512)) throw new SbomError(`Not a SHA-512: ${JSON.stringify(facts.sha512)}`);
  const { name, version } = facts.manifest;
  const metadata = sbom.metadata;
  if (!isRecord(metadata) || !isRecord(metadata.component)) throw new SbomError('The SBOM has no root component');
  const root = metadata.component;
  const purl = `pkg:npm/${name.startsWith('@') ? `%40${name.slice(1)}` : name}@${version}`;
  if (root.version !== version || root.purl !== purl) {
    throw new SbomError(`The root component is ${String(root.purl)}, not ${purl}`);
  }
  const components = sbom.components;
  if (!Array.isArray(components)) throw new SbomError('The SBOM has no components list');
  const peers = Object.keys(facts.manifest.peerDependencies ?? {});
  for (const component of components) {
    if (!isRecord(component) || typeof component.name !== 'string' || typeof component.version !== 'string') {
      throw new SbomError(`A component has no name or version: ${JSON.stringify(component)}`);
    }
    if (component.scope === 'excluded') {
      // npm marks dev dependencies `excluded`; a consumer install has none.
      throw new SbomError(`${component.name}@${component.version} is a dev dependency (scope excluded)`);
    }
    if (peers.includes(component.name)) {
      throw new SbomError(`${component.name} is a peer dependency, which astro-gram does not distribute`);
    }
  }
  const unscoped = name.startsWith('@') ? name.slice(name.indexOf('/') + 1) : name;
  const references = Array.isArray(root.externalReferences) ? root.externalReferences : [];
  const distribution = facts.npmDistribution
    ? [{ type: 'distribution', url: `https://registry.npmjs.org/${name}/-/${unscoped}-${version}.tgz` }]
    : [];
  const externalReferences = [...references, ...distribution];
  const properties = Array.isArray(root.properties) ? root.properties : [];
  return {
    ...sbom,
    metadata: {
      ...metadata,
      component: {
        ...root,
        name,
        hashes: [
          { alg: 'SHA-256', content: facts.sha256 },
          { alg: 'SHA-512', content: facts.sha512 },
        ],
        ...(externalReferences.length > 0 ? { externalReferences } : {}),
        properties: [
          ...properties.filter((property) => !(isRecord(property) && property.name === 'cdx:npm:package:path')),
          { name: 'astro-gram:tarball', value: facts.tarball },
          ...Object.entries(facts.manifest.peerDependencies ?? {}).map(([peer, range]) => ({
            name: 'astro-gram:peerDependency',
            value: `${peer}@${range}`,
          })),
        ],
      },
    },
  };
}

/** The file name of the SBOM asset: `<name>-<version>.cdx.json`, without a scope. */
export function sbomFileName(manifest: Pick<Manifest, 'name' | 'version'>): string {
  const base = manifest.name.startsWith('@') ? manifest.name.slice(1).replace('/', '-') : manifest.name;
  return `${base}-${manifest.version}.cdx.json`;
}
