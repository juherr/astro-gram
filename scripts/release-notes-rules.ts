// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// The notes of the GitHub release that release.yml creates for a `vX.Y.Z`
// tag (#85), built by scripts/release-notes.ts in the `build` job. Pure
// functions on strings, so test/unit/release-notes.test.ts needs no file or
// network. Node builtins only: nothing here may need a dependency.
//
// The notes are the `## [X.Y.Z] - YYYY-MM-DD` section of CHANGELOG.md, as
// written, followed by a *Package* section that ties the release to what npm
// received: the tarball name and SHA-256, the commit and the workflow run.

/** A release heading of CHANGELOG.md (Common Changelog): `## [1.2.3] - 2026-12-19`; group 2 is what follows the version. */
const HEADING = /^## \[([^\]]+)\](.*)$/;
const DATED = /^ - \d{4}-\d{2}-\d{2}\s*$/;
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const SHA256 = /^[0-9a-f]{64}$/;
const TARBALL = /^[a-z0-9][a-z0-9._-]*\.tgz$/;

export class ReleaseNotesError extends Error {}

/**
 * The body of the `## [version] - date` section of a changelog, without its
 * heading and trimmed. Throws when the section is missing, has no date (a
 * release is dated before it is tagged) or is empty.
 */
export function changelogSection(changelog: string, version: string): string {
  if (!SEMVER.test(version)) throw new ReleaseNotesError(`Not a release version: ${JSON.stringify(version)}`);
  const lines = changelog.split(/\r?\n/);
  const start = lines.findIndex((line) => HEADING.exec(line)?.[1] === version);
  if (start === -1) throw new ReleaseNotesError(`CHANGELOG.md has no "## [${version}]" section`);
  if (!DATED.test(HEADING.exec(lines[start] ?? '')?.[2] ?? '')) {
    throw new ReleaseNotesError(
      `The "## [${version}]" section of CHANGELOG.md is not dated ("## [${version}] - YYYY-MM-DD")`,
    );
  }
  const rest = lines.slice(start + 1);
  // The section ends at the next level-2 heading, or at the link definitions
  // that close a Common Changelog file.
  const end = rest.findIndex((line) => line.startsWith('## ') || /^\[[^\]]+\]: \S/.test(line));
  const body = (end === -1 ? rest : rest.slice(0, end)).join('\n').trim();
  if (body === '') throw new ReleaseNotesError(`The "## [${version}]" section of CHANGELOG.md is empty`);
  return body;
}

export interface PackageFacts {
  /** `name` of package.json. */
  name: string;
  /** `version` of package.json. */
  version: string;
  /** The `npm pack` file name, as uploaded. */
  tarball: string;
  /** SHA-256 of that tarball, lowercase hex. */
  sha256: string;
  /** The commit built and tagged. */
  commit: string;
  /** URL of the workflow run that packed and published it. */
  runUrl: string;
}

/** The `<tarball>.sha256` asset, in `sha256sum` format so `sha256sum -c` checks it. */
export function sha256File(facts: Pick<PackageFacts, 'tarball' | 'sha256'>): string {
  checkTarball(facts.tarball);
  checkSha256(facts.sha256);
  return `${facts.sha256}  ${facts.tarball}\n`;
}

/** The release notes: the changelog section, then the package facts. */
export function releaseNotes(changelog: string, facts: PackageFacts): string {
  checkTarball(facts.tarball);
  checkSha256(facts.sha256);
  if (!SHA.test(facts.commit)) throw new ReleaseNotesError(`Not a commit SHA: ${JSON.stringify(facts.commit)}`);
  if (!/^https:\/\/\S+$/.test(facts.runUrl))
    throw new ReleaseNotesError(`Not an https URL: ${JSON.stringify(facts.runUrl)}`);
  const npmUrl = `https://www.npmjs.com/package/${facts.name}/v/${facts.version}`;
  return [
    changelogSection(changelog, facts.version),
    '',
    '### Package',
    '',
    `Published on npm with provenance: ${npmUrl}. The attached \`${facts.tarball}\` is the exact tarball the release run packed and sent to npm.`,
    '',
    `- SHA-256: \`${facts.sha256}\` (\`${facts.tarball}.sha256\`, for \`sha256sum -c\`)`,
    `- Source commit: \`${facts.commit}\``,
    `- Release run: ${facts.runUrl}`,
    '',
  ].join('\n');
}

function checkTarball(tarball: string): void {
  if (!TARBALL.test(tarball)) throw new ReleaseNotesError(`Not a tarball file name: ${JSON.stringify(tarball)}`);
}

function checkSha256(sha256: string): void {
  if (!SHA256.test(sha256)) throw new ReleaseNotesError(`Not a SHA-256: ${JSON.stringify(sha256)}`);
}
