# Contributing to astro-gram

Thank you for helping. astro-gram has a single maintainer, [juherr](https://github.com/juherr),
who reviews and merges every change. Everyone taking part follows the
[Code of Conduct](CODE_OF_CONDUCT.md). Security problems are never reported in public: see
[SECURITY.md](SECURITY.md).

Coding agents read [`AGENTS.md`](AGENTS.md) (architecture, commands, constraints, the rules they
follow); this file holds the contribution policies and does not repeat it.

## Before you start

- **Open an issue first for anything non-trivial**: a new feature or option, a change of
  behaviour, output or public API, a new dependency, a change to CI or to the release process.
  Search the existing issues first. Typos, small documentation fixes and obvious bug fixes can go
  straight to a pull request.
- Use the issue forms: a bug report needs the versions involved and a minimal reproduction. Do
  not paste private recipe content, credentials or tokens.
- A change that goes against an accepted ADR needs a new ADR first (see *Architectural
  decisions* below).

## Pull requests and review

1. Fork the repository (or branch, if you have write access) and work on a topic branch, named
   after the change (`fix/…`, `feat/…`, `docs/…`).
2. Keep a pull request to one change, with the tests that cover it, the documentation it changes
   (README, `CHANGELOG.md` for a user-facing change) and green checks
   (`mise exec -- bun run verify:full`, see *Quality gates*).
3. Open it against `main`, link its issue (`Closes #<n>`) and fill in the checklist of the
   template.

The maintainer reviews every pull request; nothing is merged without that review, and no
reviewer, team or governance body exists beside it. Review happens on a best-effort basis, with
no guaranteed delay. Expect questions and change requests; a pull request may be declined when
it falls outside the project's scope (see the accepted ADRs) or would weaken a quality or
security gate. Pull requests are usually squash-merged, so the pull request title becomes the
commit subject on `main`.

### Commit messages

Commits follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/), as the
history of `main` shows: `type(scope): subject`, in English, in the imperative mood, with no
final period, and the pull request number appended on squash (`fix(json-ld): preserve
ingredient alternatives (#83)`). Types in use are `feat`, `fix`, `docs`, `test`, `build`, `ci`
and `chore`; scopes name the area (`loader`, `components`, `json-ld`, `release`, `adr`…). Wrap
the body at 72 columns and say why the change is made. No commit-message linter runs: review
checks it.

## Compatibility and deprecation

The public API of astro-gram is what its `package.json` `exports` expose: `astro-gram/loader`,
`astro-gram/components`, `astro-gram/json-ld`, `astro-gram/meta`, `astro-gram/styles.css` and
`astro-gram/components.css`, with what the README documents of them: options, props, exported
types, `ASTRO_GRAM_*` error codes and frontmatter conventions. Files reached by any other path
are internal and may change in any release.

- **Versioning** follows [Semantic Versioning](https://semver.org/). Before 1.0, a minor release
  may contain breaking changes; each one is listed in `CHANGELOG.md` under its release, marked
  as breaking, with what to change. Patch releases do not break the public API.
- **Deprecation**: where feasible, a feature is deprecated before it is removed. The deprecation
  ships with a `CHANGELOG.md` entry and a documented replacement, at least one minor release
  before the removal. A security fix, or a change forced by Astro or Gram, may skip that step;
  the changelog then says why.
- **Supported dependency ranges** are the `engines` and `peerDependencies` of `package.json`
  (Node.js, Astro) and its `@gram-lang/*` dependency ranges. CI tests the lowest declared
  versions too. Raising a floor is a user-facing change and goes in the changelog.

## Supported versions and maintenance scope

Only the latest released minor version receives fixes, security fixes included
([SECURITY.md](SECURITY.md)); no older line is maintained. Nothing has been released yet
(#11). The project's scope is set by its accepted ADRs: an Astro content loader and components
for Gram recipes that delegate parsing, compilation and rendering to the official `@gram-lang/*`
packages. Changes to the Gram language or its compiler belong upstream, in
[Gram's repository](https://git.gram-lang.org/gram-lang/gram).

## Workflow

Set up the tools and run the checks CI runs before opening a pull request:

```bash
mise install && bun install
bun run check                     # fast loop: lint, format check, unit and component tests
bun run verify                    # what CI's `verify` job runs
mise exec -- bun run verify:full  # before review: verify, REUSE, ADRs, security, browser tests
```

*Quality gates* below says what each tier covers and what only CI can check.

Code is formatted by Prettier and linted by ESLint. Run `bun run format` and `bun run lint:fix`
before committing; an exception to a lint rule carries a comment saying why.

The other commands (browser tests, the example site, a single test) are listed in the README's
*Development* section and in `AGENTS.md`.

## Quality gates

A pull request merges when two checks pass: `quality-gate`, the last job of the `CI` workflow,
and `security-gate`, the last job of the `Security` workflow. Each one needs every other job of
its workflow and runs `scripts/quality-gate.ts`, which passes only when all of them concluded
`success`. Why one aggregate job per workflow, and the alternatives set aside, are in
[ADR-0011](docs/adr/0011-consolidated-ci-quality-gates.md); the repository settings that make
the two checks required are in [`docs/branch-protection.md`](docs/branch-protection.md).

### Check matrix

| Check | Source | Class | What it guarantees |
|---|---|---|---|
| `verify` | CI | Mandatory, through `quality-gate` | typecheck, lint, format, `check:package`, coverage floor, coverage report present, Codecov upload, integration tests |
| `e2e` | CI | Mandatory, through `quality-gate` | Playwright on the built example site |
| `reuse` | CI | Mandatory, through `quality-gate` | REUSE 3.3: every file states its copyright and license |
| `adr` | CI | Mandatory, through `quality-gate` | the ADRs pass the Structured MADR validator |
| `engines-floor` | CI | Mandatory, through `quality-gate` | the tests on Node 22.23.4, the `engines` floor |
| `dependencies-floor` | CI | Mandatory, through `quality-gate` | a packed consumer on the lowest declared `astro` and `@gram-lang/*` |
| **`quality-gate`** | CI | **Required check** | every CI job above succeeded |
| `workflows` | Security | Mandatory, through `security-gate` | actionlint, shellcheck, zizmor |
| `dependencies` | Security | Mandatory, through `security-gate` | OSV-Scanner over `bun.lock` |
| `secrets` | Security | Mandatory, through `security-gate` | Gitleaks over the full history |
| `sast` | Security | Mandatory, through `security-gate` | Semgrep CE |
| `self-test` | Security | Mandatory, through `security-gate` | each gate rejects an input written to fail it |
| **`security-gate`** | Security | **Required check** | every Security job above succeeded |
| `codecov/patch`, `codecov/project` | Codecov app | Required on `main` since Dependabot pull requests were seen reporting them; the first fork pull request confirms the fork path (see `docs/branch-protection.md`) | the `codecov.yml` thresholds, which no job can read |
| Security jobs, weekly and on demand | Security | Scheduled | new advisories and registry rules on `main`; no merge waits on them |
| `build` | Pages | Advisory | the example site built under its `/astro-gram/` base path; pull requests to `main` only |
| `deploy` | Pages | Conditional | runs on a manual dispatch from `main`, so it reports `skipped` on every pull request |
| `build`, `rehearse`, `publish` | Release | Release-specific | tags and manual runs only, never on a pull request |
| `GitGuardian Security Checks` | GitGuardian app | Advisory | a second secret scanner, on pull requests only |
| `CodeRabbit` | CodeRabbit app | Advisory | an automated review; it may skip, so it is never required |

- **Job ids are the check names.** No job has a `name:`, so a check is named after its job id,
  and `quality-gate` and `security-gate` are the CI checks the ruleset requires (next to the two
  Codecov statuses). Renaming either is a
  change of the required-check contract; the other jobs can be renamed, as long as the gate's
  `needs:` and `scripts/quality-gate-rules.ts` follow, which
  `test/unit/quality-gate-workflows.test.ts` checks.
- **Fail closed.** A job that failed, was cancelled, was skipped or is missing from `needs:`
  fails the gate, and so does malformed input. The gate jobs run with `if: always()`: a gate
  that was skipped would report a pass, and one that runs after a cancellation reports a
  failure. No job is declared conditional today; a future one would come with a rule tied to an
  explicit input (the event name), and an input missing at runtime fails the gate.
- **No `continue-on-error`.** The gates trust each job's conclusion, and a job or step allowed
  to fail turns a failed control into a `success` job. No job or step of any workflow carries
  `continue-on-error`, whatever its value; `test/unit/quality-gate-workflows.test.ts` rejects it.
- **External checks are not aggregated.** Codecov, GitGuardian and CodeRabbit report through
  their own apps; a job could only read them through the API, with more permissions. Codecov's
  statuses are required on their own instead; the other two stay advisory.
- Both workflows run on every pull request, whatever its base, and on every push to `main`,
  with no `paths:` filter, so the required checks always report.

### Local tiers

| Tier | Command | Time (measured) | Covers |
|---|---|---|---|
| Fast loop | `bun run check` | ~8 s | lint, format check, unit and component tests |
| Pre-merge | `bun run verify` | ~40 s | CI's `verify` job, without the Codecov upload: typecheck, lint, format check, `check:package`, unit and component tests with the coverage floor, integration tests |
| Pre-merge, full | `mise exec -- bun run verify:full` | minutes | `verify`, then `uvx reuse lint`, `scripts/validate-adrs.sh`, `security:self-test` and `test:e2e` |
| Compatibility | the two floor commands below | 1-2 min each | CI's `engines-floor` and `dependencies-floor` |
| Release | the release workflow's `build` job | | the gate evidence (the tagged commit is on `main` and passed `quality-gate` and `security-gate` there), `verify`, REUSE and ADR validation, the publication lock and `npm pack` |

No test runs twice in a tier: `verify` splits the tests of `bun run test` into the measured
unit and component projects and the unmeasured integration project, and `verify:full` runs
`security:self-test` rather than `security:check`, since the self-test already runs every
scanner on the repository after its negative cases. `verify:full` needs, once,
`MISE_ENV=security mise install` (its REUSE and security steps use the tools of
`mise.security.toml`) and `bunx playwright install chromium`.

The floors are left out of `verify:full` for time; they run locally as well:

```bash
MISE_NODE_VERSION=22.23.4 mise exec -- bun run test
ASTRO_GRAM_FLOOR=1 MISE_NODE_VERSION=22.23.4 mise exec -- bunx vitest run test/integration/packaged-build.test.ts
```

Some controls need the network or only exist on GitHub:

- **Network**: the OSV database, Semgrep's registry packs, the first `uvx` and REUSE download,
  the Structured MADR validator (cached under `~/.cache/astro-gram/`), the Playwright browser
  download and the floor installs from the npm registry.
- **`GH_TOKEN`**: zizmor's online audits; without it, `security:workflows` says so and runs
  offline.
- **GitHub only**: the Codecov upload and statuses, GitGuardian, CodeRabbit, Dependabot, the
  ruleset and CODEOWNERS, and the aggregate gates themselves, whose logic
  `test/unit/quality-gate.test.ts` covers.

### Review of sensitive paths

[`.github/CODEOWNERS`](.github/CODEOWNERS) assigns the maintainer the paths that decide what CI
and the release check, and how: the workflows, the rulesets, the tool versions, the scanner
rules and their exception files, the coverage gates, `scripts/`, the gate and license tests,
`package.json`, `bun.lock`, the licensing files and `docs/adr/`. A pull request that touches one
requests the maintainer's review.

CODEOWNERS enforces nothing on its own. It only requests a review; nothing blocks the merge
until a ruleset requires code-owner review, and the prepared one does not, since a sole
maintainer cannot approve their own pull request (`docs/branch-protection.md`). The gate cannot
protect itself either: a pull request can change `scripts/quality-gate.ts`, the gate's `needs:`
or a threshold, and its own run then judges it by the changed rules. Review is the control for
these paths; the drift and ruleset tests make such a change visible in the diff.

### Exceptions and gate changes

- An exception to a security check is made only as
  [ADR-0008](docs/adr/0008-security-scanning-toolchain.md) and *Triage and exceptions* below
  allow, in a pull request the maintainer reviews. No other exception mechanism exists.
- Removing a job from a gate, declaring a job conditional, lowering a threshold
  (`codecov.yml`, the floor in `vitest.config.ts`), adding a `paths:` filter, a `continue-on-error`
  or an `if:` that skips a mandatory job, or changing a scanner's flags weakens a gate. It needs
  a new or superseding ADR and the maintainer's approval.
- **Agents may not weaken a gate.** A coding agent (Claude Code, Codex, Copilot, CodeRabbit's
  suggestions…) fixes the code until the gate passes; it never edits a gate, a threshold, a
  scanner rule or an exception file to make a failure go away. When it believes a gate is wrong,
  it stops and says so in the pull request.

## Coverage

`bun run test:coverage` runs the unit and component tests with coverage of `src/` and writes
`coverage/` (open `coverage/index.html`). CI uploads `coverage/lcov.info` to Codecov, whose
gates live in [`codecov.yml`](codecov.yml): changed lines must be 90 % covered, and the project
may not drop more than one point. `test:coverage` itself fails below a floor set in
`vitest.config.ts` (the baseline minus one point), so a drop also shows locally; `bun run verify`
runs it, and CI's `verify` job then fails when `coverage/lcov.info` is missing or empty, before
the upload. Add the tests with the change; do not write tests only to
raise a figure. The integration tests are not measured: V8 coverage does not see the code their
Astro builds run.

## Package validation

astro-gram ships its TypeScript and `.astro` sources as they are, without a build step
([ADR-0004](docs/adr/0004-ship-sources-without-build-step.md)): the consumer site's Astro and
Vite compile them. There is no build output to check, so the package is validated where it is
used: in the real `npm pack` tarball and in sites that install it
([ADR-0009](docs/adr/0009-package-validation-by-consumer-builds.md)).

```bash
bun run check:package
mise exec -- bunx vitest run test/integration/packaged-build.test.ts
ASTRO_GRAM_FLOOR=1 mise exec -- bunx vitest run test/integration/packaged-build.test.ts
```

- `bun run check:package` packs the package with `npm pack` into a temporary folder and runs
  `test/package-check.ts` on the tarball: every `exports` target (nested conditions included) is
  packed; the manifest, README, changelog and licenses are there; no test, fixture, example,
  dotfile, config file, lockfile, credential or local absolute path is; and every import reachable
  from an export resolves to a packed file or a declared dependency, type-only imports included.
  CI runs it in the `verify` job and in the release workflow's `build` job. Given a path
  (`bun run check:package dist/astro-gram-0.2.0.tgz`), it checks that tarball instead of packing
  one: the release `build` job checks the exact tarball it uploads and `publish` sends to npm.
- The packaged-build test installs the tarball into a temporary Astro site with npm, Bun and pnpm.
  For each, it checks that astro-gram and its dependencies resolve inside the site's own
  `node_modules`, builds the site with every component, helper and stylesheet, and runs
  `astro check` on a typed file that uses each public export and misuses it under
  `@ts-expect-error`. With npm, it also breaks a type import of the installed package and expects
  `astro check` to fail.
- `ASTRO_GRAM_FLOOR=1` installs the lowest declared `astro` and `@gram-lang/*` versions, with npm
  only (CI `dependencies-floor` job, on Node 22.23.4).

The packaged-build test runs Astro, so it needs Node ≥ 22.23.4: run it through `mise exec --`
when the shell's Node is older.

### Why publint and arethetypeswrong are not gates

Both were run on the tarball (`publint` 0.3.25, `@arethetypeswrong/cli` 0.18.5) and against
deliberately broken tarballs; neither is a dependency or a CI step.

- **publint** reports no problem on the real tarball. What it caught in the broken ones (an
  `exports` target missing from the tarball) is what `check:package` already checks. It misses a
  dropped `.astro` file and a broken internal import, which `check:package` and the consumer build
  catch. Its other rules target built JavaScript, CommonJS and dual packages.
- **arethetypeswrong** fails on the real tarball, on analyzer assumptions rather than defects:
  `node10` resolution ignores `exports`, `require` is not a supported consumer (ESM only), it does
  not look at CSS exports, and plain TypeScript cannot resolve the `.astro` modules that
  `astro-gram/components` re-exports (an Astro limitation that a site's own `.astro` imports share).
  Narrowed to pass, it leaves `astro-gram/components` unchecked and runs its own bundled
  TypeScript, not the project's.
- **`astro check` and `astro build` alone miss broken types.** `astro check` does not report
  errors located in `node_modules`, and a build erases type-only imports: a public type that
  silently becomes `any` passes both. That is why the consumer's typed file misuses each export
  under `@ts-expect-error`, and why `check:package` follows type-only imports.

### Public export compatibility

The entry points of `package.json` `exports` are astro-gram's public API: `./loader`,
`./components`, `./json-ld`, `./meta`, `./styles.css`, `./components.css` and `./package.json`.
Removing or renaming one is a breaking change. Every
other file of the package, though shipped, is internal and may change in any release. A new
entry point is added to `exports`, to the packaged-build test's consumer pages and typed file,
and to the README.

## Security checks

The security tools are pinned in [`mise.security.toml`](mise.security.toml), loaded only with
`MISE_ENV=security`, so the other jobs never install them. Install them once, then run what the
CI `Security` workflow runs:

```bash
MISE_ENV=security mise install
bun run security:check       # every security gate below
bun run security:self-test   # each gate must reject an input written to fail it
```

- `bun run lint:workflows`: [actionlint](https://github.com/rhysd/actionlint) checks every
  workflow (syntax, `needs:`, expressions, action inputs) and runs
  [shellcheck](https://www.shellcheck.net/) on their `run:` scripts; shellcheck also checks
  `scripts/*.sh`, which CI runs. Silence a finding only line by line
  (`# shellcheck disable=SCxxxx`) with a comment saying why.
- `bun run security:workflows`: [zizmor](https://docs.zizmor.sh/) audits the workflows for
  security issues (template injection, unpinned actions, persisted credentials, excessive
  permissions…) with its default persona, which keeps false positives out of the gate. It runs
  with `--no-ignores --no-config`: `# zizmor: ignore[…]` comments have no effect, and no
  `zizmor.yml` is read, so none can ignore or disable an audit. With
  `GH_TOKEN` set it also runs the online audits (impostor commits, known-vulnerable actions);
  without it, it says so and runs offline. CI runs it online with the read-only job token.
- `bun run security:dependencies`: [OSV-Scanner](https://google.github.io/osv-scanner/) checks
  every package of `bun.lock` (dev and transitive included; that lockfile only, never a recursive
  walk) against the OSV advisory database, which needs network access. Exceptions live in
  [`osv-scanner.toml`](osv-scanner.toml): one `[[IgnoredVulns]]` entry per advisory, with a
  `reason` that carries a `Ref:` to its issue or pull request and an `effectiveUntil` date at
  most 90 days ahead, which `scripts/check-osv-exceptions.mjs` enforces before the scan. CI also
  runs it weekly.
- `bun run security:secrets`: [Gitleaks](https://github.com/gitleaks/gitleaks) scans the whole Git
  history for secrets, redacted in its output. It refuses a shallow clone, and reads only what Git
  tracks, never ignored scratch files. Inline `gitleaks:allow` comments are ignored, and only the
  repository's own `.gitleaksignore` is read: `scripts/check-gitleaks-exceptions.mjs` checks it
  and `.gitleaks.toml` against the policy below before the scan.
- `bun run security:sast`: [Semgrep CE](https://semgrep.dev/docs/) runs the registry packs
  `p/typescript`, `p/javascript` and `p/xss` (downloaded at each run, so it needs network access)
  and the local rules of [`.semgrep/`](.semgrep/) over `src/`, `scripts/` and
  `examples/basic/src/`. The registry rules cannot parse `.astro` files: the local rules flag any
  `set:html` there except the two reviewed sinks. Inline `nosemgrep` comments are disabled. A
  partial analysis fails: the scan runs with `--strict`, and the script also fails on any entry
  of the report's `errors` (a file that does not parse, for one) and on any tracked `.ts`, `.tsx`,
  `.mts`, `.cts`, `.js`, `.jsx`, `.mjs`, `.cjs` or `.astro` file of those directories missing
  from the scanned paths.
- `scripts/security-self-test.sh` writes its insecure inputs to a temporary directory at runtime:
  none is committed.

`zizmor --persona=auditor .github/workflows` also reports findings accepted as they are:
`secrets-outside-env` (`CODECOV_TOKEN` is an upload token, used in one step of the `verify` job;
a deployment environment would add an approval gate for no gain), `concurrency-limits` (`CI` has
no concurrency group: every push is checked to the end), `undocumented-permissions` (`pages: write`
and `id-token: write` in `pages.yml` are the grants `actions/deploy-pages` documents) and
`anonymous-definition` (jobs are named by their key, as everywhere in this repository: the job
id is the check name, which the required `quality-gate` and `security-gate` checks rely on).

Why these tools, and the alternatives set aside, are in
[ADR-0008](docs/adr/0008-security-scanning-toolchain.md).

### Triage and exceptions

- **Any known advisory in `bun.lock` fails**, in development dependencies as in runtime ones: the
  development tools run in CI and on contributors' machines. Upgrade first (the dependency, or
  the parent that pins it, with an `overrides` entry as a last resort).
- **When no fixed version exists**, or the vulnerable code is unreachable, add a time-boxed
  exception to `osv-scanner.toml`: the advisory `id`, an `effectiveUntil` at most 90 days ahead,
  and a `reason` that names the affected package, why it is not exploitable here or what is
  awaited, and the scope (dev or runtime), followed by `Ref:` and the issue or pull request that
  tracks it (`#<n>`, or its GitHub URL, `/issues/<n>` or `/pull/<n>`), as in
  `reason = "The vulnerable code is unreachable in this project. Ref: #123"`. It is reviewed in
  its pull request like code; at
  expiry the scan fails again, and the entry is renewed with a new reason or removed.
- **A secret or SAST false positive** is excepted in the one place its tool has, in a reviewed
  pull request. Every exception gives a reason, the smallest scope that silences the finding, an
  issue or review reference, and a review date, or says why it is permanent:
  - **Gitleaks**: a fingerprint in `.gitleaksignore`, `<commit>:<file>:<rule>:<line>`, one
    finding of one commit, never a whole file or a rule. The comment block above it gives
    `# reason:`, `# ref:` (`#<n>`, or a GitHub issue or pull request URL) and `# review:` (a
    `YYYY-MM-DD` date, today or at most 90 days ahead, or `permanent`, the reason then saying
    why); consecutive fingerprints share the block above them, and a blank line ends it.
    `.gitleaks.toml`, if added, must keep the default rules (`[extend] useDefault = true`) and
    holds no exception: no allowlist at all, whatever its keys (`paths`, `regexes`,
    `stopwords`, `commits`…), global (`[allowlist]`, `[[allowlists]]`) or per rule
    (`[rules.allowlist]`, `[[rules.allowlists]]`); no `disabledRules`; no `[extend] path` or
    `url`. A rule it adds has an id starting with `astro-gram-`: a rule with the id of a
    default rule (`github-pat`) replaces that rule. `scripts/check-gitleaks-exceptions.mjs`
    enforces all of this before the scan.
  - **Semgrep**: a reviewed change of the rules in `.semgrep/`, scoped to the path and rule
    (as the two `set:html` sinks of `.semgrep/astro.yml`), with a comment giving the reason, the
    reference and the review date or permanent justification. Review enforces it; no script
    does.
  - **OSV-Scanner**: an `osv-scanner.toml` entry, as in the item above: the advisory `id` is its
    scope, `effectiveUntil` its review date (never permanent) and the `Ref:` of its `reason` its
    reference, which `scripts/check-osv-exceptions.mjs` enforces.
  - **zizmor**: none. A finding is fixed in the workflow; changing zizmor's persona or flags
    needs an ADR that supersedes ADR-0008.

  Inline exceptions are banned for Gitleaks, Semgrep and zizmor: `gitleaks:allow`, `nosemgrep`
  and `# zizmor: ignore[…]` comments have no effect, and zizmor reads no configuration file
  (`--no-config`), so a `zizmor.yml` can neither ignore nor disable an audit.
  `scripts/security-self-test.sh` checks all three. A justified line-level `eslint-disable` or
  `shellcheck disable`, with a comment saying why, stays acceptable.
- **A real secret** that reached a commit is revoked first; rewriting history does not
  un-publish it.

### In CI

The `Security` workflow runs one job per gate, plus `self-test`, on every pull request, on
pushes to `main`, weekly (advisories and Semgrep's registry rules change without a commit here)
and on demand. It uses no secret and only `contents: read`, so Dependabot and fork pull requests
get the same checks. Its last job, `security-gate`, is the required check (*Quality gates*).

### Known limitations

- Semgrep's TypeScript rules do not parse `.astro` files: the local rules only see `set:html`,
  and the escaping of what reaches the reviewed sinks is pinned by tests
  (`test/active-content.ts`).
- The registry packs are not versioned, and Semgrep is installed from PyPI by version, without
  hashes.
- `security:dependencies` and `security:sast` need network access (OSV database, Semgrep
  registry).

### External configuration

GitGuardian's GitHub App checks every pull request for secrets, as a second scanner. GitHub
secret scanning, push protection and code scanning with CodeQL are not available on this
private repository; they are to be enabled at the public release (#110).

## Licensing

astro-gram is licensed under GPL-3.0-or-later (see the README's *Licensing* section and
[ADR-0005](docs/adr/0005-gpl-with-output-exception-and-mit-stylesheets.md)).

- **Inbound = outbound**: by contributing, you agree that your contribution is licensed under the
  license of the file it goes into: GPL-3.0-or-later with the GPLv3 Section 7 output exception of
  [LICENSE-EXCEPTIONS.md](LICENSE-EXCEPTIONS.md) for the code, MIT for `src/styles.css` and
  `src/components.css`, CC0-1.0 for example recipes, their images and test fixtures. A new file
  takes the license of its kind, below.
- **No CLA and no DCO sign-off** are required
  ([ADR-0010](docs/adr/0010-inbound-outbound-contributions-without-cla-or-dco.md)). You keep the copyright of your contribution; add
  your name to the copyright line of a file you create (`SPDX-FileCopyrightText`).
- **No relicensing**: the project does not relicense contributions. Changing the license of
  existing code would need the agreement of its copyright holders.
- Contribute only what you have the right to: your own work, or third-party code and assets
  under a license compatible with GPL-3.0-or-later, with their notices kept and their license
  added to `LICENSES/`.

The repository follows the [REUSE specification 3.3](https://reuse.software/spec-3.3/): every
file states its copyright and license.

- **New source files** (TypeScript, JavaScript, CSS, YAML, configuration) get an SPDX header:

  ```bash
  uvx reuse annotate --copyright "<your name>" --license GPL-3.0-or-later --year <year> <files>
  ```

- **`.astro` files** are skipped by `reuse annotate`. Write the header by hand, as two `//` lines
  right after the opening `---`:

  <!-- REUSE-IgnoreStart -->

  ```astro
  ---
  // SPDX-FileCopyrightText: <year> <your name>
  // SPDX-License-Identifier: GPL-3.0-or-later
  ```

  <!-- REUSE-IgnoreEnd -->

- **`.ts` and `.astro` files under `src/`** carry the additional permissions of
  [LICENSE-EXCEPTIONS.md](LICENSE-EXCEPTIONS.md), and GPLv3 Section 7 asks them to say where to
  find those terms. End their header with these lines (`test/unit/license-headers.test.ts`
  checks them):

  ```ts
  //
  // See LICENSE-EXCEPTIONS.md for the additional permissions
  // granted under Section 7 of the GPLv3.
  ```

- **`src/styles.css` and `src/components.css`** are MIT (see
  [LICENSE-EXCEPTIONS.md](LICENSE-EXCEPTIONS.md)), so sites may bundle them with their own CSS.
  Their header is a `/*! … */` comment, which CSS minifiers keep in the built stylesheet; keep it
  first in the file, in this form:

  <!-- REUSE-IgnoreStart -->

  ```css
  /*!
   * SPDX-FileCopyrightText: <year> <your name>
   * SPDX-License-Identifier: MIT
   * astro-gram/styles.css
   */
  ```

  <!-- REUSE-IgnoreEnd -->

- **Files without a header** (`.gram` recipes, images, JSON, Markdown) are covered by
  [`REUSE.toml`](REUSE.toml). Add an entry there for a new kind of headerless file.
- **Example recipes, their images and test fixtures** (`examples/basic/src/content/`,
  `test/fixtures/`) are CC0-1.0. Only contribute recipes and photos you may release under CC0.

Run `uvx reuse lint` before opening a pull request; the CI `reuse` job runs the same check.

## Architectural decisions

Architectural decisions live in [`docs/adr/`](docs/adr/README.md) as
[Structured MADR](https://smadr.dev/) records. A change that goes against an `accepted` ADR needs
a new ADR that supersedes it. To add one, copy `docs/adr/template.md` to the next
`NNNN-kebab-title.md`, record only what the repository shows (cite commits, issues and files),
leave it `proposed` until the maintainer approves it, and validate it as the CI `adr` job does:

```bash
mise exec -- scripts/validate-adrs.sh
```

`docs/adr/README.md` covers the statuses, superseding a decision and what the validator checks.
