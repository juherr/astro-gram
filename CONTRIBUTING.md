# Contributing to astro-gram

## Workflow

Set up the tools and run the checks CI runs before opening a pull request:

```bash
mise install && bun install
bun run verify      # typecheck, lint, format check and all tests
uvx reuse lint      # licensing metadata
```

Code is formatted by Prettier and linted by ESLint. Run `bun run format` and `bun run lint:fix`
before committing; an exception to a lint rule carries a comment saying why.

The other commands (browser tests, the example site, a single test) are listed in the README's
*Development* section and in `CLAUDE.md`.

## Coverage

`bun run test:coverage` runs the unit and component tests with coverage of `src/` and writes
`coverage/` (open `coverage/index.html`). CI uploads `coverage/lcov.info` to Codecov, whose
gates live in [`codecov.yml`](codecov.yml): changed lines must be 90 % covered, and the project
may not drop more than one point. `test:coverage` itself fails below a floor set in
`vitest.config.ts` (the baseline minus one point), so a drop also shows locally. Add the tests with the change; do not write tests only to
raise a figure. The integration tests are not measured: V8 coverage does not see the code their
Astro builds run.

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
  permissions…) with its default persona, which keeps false positives out of the gate. With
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
`anonymous-definition` (jobs are named by their key, as everywhere in this repository).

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

  Inline exceptions are banned for Gitleaks and Semgrep only: `gitleaks:allow` and `nosemgrep`
  comments have no effect. A justified line-level `eslint-disable` or `shellcheck disable`, with
  a comment saying why, stays acceptable.
- **A real secret** that reached a commit is revoked first; rewriting history does not
  un-publish it.

### In CI

The `Security` workflow runs one job per gate, plus `self-test`, on every pull request, on
pushes to `main`, weekly (advisories and Semgrep's registry rules change without a commit here)
and on demand. It uses no secret and only `contents: read`, so Dependabot and fork pull requests
get the same checks.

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

astro-gram is licensed under GPL-3.0-or-later (see the README's *Licensing* section). By
contributing, you agree that your contribution is licensed under the same terms (inbound =
outbound).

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
