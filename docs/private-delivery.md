# Private delivery (0.1.0)

0.1.0 is a private release: `package.json` keeps `"private": true`, nothing is published to a
registry, and a site installs the package from a tarball built from a known commit. Publication
on npm is future work, tracked in the *Public release & OSS activation* milestone ([#149]).

0.1.0 stays a release candidate until both exist: it is released once a commit on `main` dates its
`CHANGELOG.md` heading and a tarball packed from that commit (or a later one on `main`) has
passed the checks below, with its SHA-256, commit and lockfile recorded.

## Delivery options

| Option | Status for 0.1.0 | Notes |
|---|---|---|
| Tarball built locally with `npm pack` | **Recommended** | Installs exactly the published file set (`files` of `package.json`), with npm, Bun and pnpm alike. `bun.lock` is not in the tarball. Packing the same tree twice with npm 11.20.0 gave the same SHA-256; other npm versions were not compared. |
| Private GitHub Actions artifact | Not usable now | The `npm-package` artifact of `release.yml` needs a workflow run, and Actions jobs do not start on this repository at the moment. Downloading it also needs repository access. |
| Private registry (GitHub Packages, Verdaccio…) | None exists | Not provisioned for 0.1.0. |
| Git dependency pinned to a commit (`git+ssh://…#<sha>`) | Works, not recommended | Needs read access to the repository on every machine that installs. Probed with a `git+file://` URL: npm and pnpm pack the clone and install only the `files` set; Bun installs the whole repository tree (tests, fixtures, workflows). `"private": true` blocks none of them (it only refuses `npm publish`). Authentication over `git+ssh` was not probed. |

## Building the tarball

The release commit is a commit on `main`, taken once the release pull requests have merged,
never a temporary integration or merge branch: its SHA is recorded with the tarball (below), so
anyone can check out what was packed.

Before packing, date the 0.1.0 heading of `CHANGELOG.md` in a commit on `main`: replace the
"Not released yet; the date is set at release." line with the date, as `## [0.1.0] - YYYY-MM-DD`
(Common Changelog). That commit, or a later one on `main`, is the release commit.

From a clean checkout of the release commit, with `mise` installed:

```bash
git clone git@github.com:juherr/astro-gram.git astro-gram-release
cd astro-gram-release
git checkout --detach <release commit>
git status --porcelain                      # must print nothing
mise install && MISE_ENV=security mise install
bun install --frozen-lockfile
bunx playwright install chromium            # once, for test:e2e
mise exec -- bun run verify:full
GH_TOKEN=$(gh auth token) mise exec -- bun run security:check

mkdir -p ../astro-gram-dist
npm pack --pack-destination ../astro-gram-dist
bun run check:package ../astro-gram-dist/astro-gram-0.1.0.tgz
(cd ../astro-gram-dist && shasum -a 256 astro-gram-0.1.0.tgz > astro-gram-0.1.0.tgz.sha256)
```

`check:package <tarball>` checks that tarball as is: the `exports` targets, the required and
forbidden files and the import closure (ADR-0009).

Record next to the tarball:

- the commit on `main`: `git rev-parse HEAD`;
- the lockfile: `shasum -a 256 bun.lock`;
- the Gram versions the lockfile resolves: `bun pm ls | grep @gram-lang`. A site resolves the
  `^1.6.4` ranges itself, so also record what the consumer installed (below);
- the SHA-256 of the tarball, in `astro-gram-0.1.0.tgz.sha256`.

## Installing in a site

Copy the tarball and its `.sha256` file into the site (for example `vendor/`), check the
checksum, then install it by path:

```bash
(cd vendor && shasum -a 256 -c astro-gram-0.1.0.tgz.sha256)

# Then one of these, with the site's package manager:
npm install ./vendor/astro-gram-0.1.0.tgz   # npm
bun add ./vendor/astro-gram-0.1.0.tgz       # Bun
pnpm add ./vendor/astro-gram-0.1.0.tgz      # pnpm
```

The three install commands are alternatives: run the one of the site's package manager. Each
writes a `file:` dependency on the tarball path in `package.json`, which can also be
written by hand (`"astro-gram": "file:./vendor/astro-gram-0.1.0.tgz"`). npm also records the
tarball's `integrity` (SHA-512) in `package-lock.json`. `astro` stays a peer dependency (`^7.4`). Check what the site resolved with
`npm ls astro astro-gram '@gram-lang/kitchen' '@gram-lang/renderer'` (or the Bun and pnpm
equivalents), then run `astro check` and `astro build`. When the site root resolves any
`@gram-lang/*` package of astro-gram's dependency tree at another version than astro-gram's,
`astro build`, `astro sync` and `astro check` fail with `ASTRO_GRAM_GRAM_VERSION_MISMATCH`
(`GramVersionMismatchError`), naming each package and both versions. A site that only shows
`render(entry)` is refused as well when it declares another `@gram-lang/renderer`. Align those
versions, or add the `noExternal` option shown in the README (*Installation*), in both
`vite.environments.prerender` and `vite.environments.ssr`. That way out does not hold for a
package that an `external` entry names (the package or one of its subpaths, in
`vite.resolve.external`, `vite.ssr.external` or either environment's `resolve.external`): Vite
keeps it external despite `noExternal`, so the loader still refuses it, and the error names that
entry and where it is set; remove the entry. A custom `resolve.alias` or `resolve.dedupe`, and
Vite plugins or Astro integrations that change how `@gram-lang/*` resolves, are outside what the
check guarantees.

Before deploying, audit the lockfile the site actually has (`npm audit`, `bun audit`,
`pnpm audit`, or `osv-scanner scan source --lockfile <lockfile>`). astro-gram's root `overrides`,
such as its `css-what` override ([#155]), apply only when astro-gram is the root project, not in a
site that installs the tarball, so the site may still resolve the vulnerable css-what 7.0.0
through its own Astro tree. Add a root override in the site only if the audit reports it, until
upstream is fixed, and deploy once the check is clean or with an explicitly documented exception.
The README (*Installation*) gives the commands and where each package manager reads the override.

## SBOM

No dependency is needed to produce one: in a site that installed the tarball with npm,
`npm sbom --sbom-format cyclonedx --sbom-type application` writes a CycloneDX SBOM of the whole
site, Astro included, with the tarball's SHA-512 as astro-gram's hash. The site's
`package.json` needs a `version`: without one, npm fails with `EINVALIDPURLTYPE`. It is not an SBOM of astro-gram alone: `npm sbom --omit peer` also drops
astro-gram's own dependencies that Astro shares (`yaml`, `tinyglobby` and theirs), and Bun has
no SBOM command. An SBOM tied to the released tarball, covering only what it distributes, is
left to [#99].

[#99]: https://github.com/juherr/astro-gram/issues/99
[#149]: https://github.com/juherr/astro-gram/issues/149
[#155]: https://github.com/juherr/astro-gram/pull/155
