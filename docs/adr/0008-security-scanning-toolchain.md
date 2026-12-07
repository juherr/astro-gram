---
title: "Adopt a pinned, locally reproducible security scanning toolchain"
description: "Gate workflows with actionlint and zizmor (#89), dependencies with OSV-Scanner, secrets with Gitleaks next to GitGuardian, and code with Semgrep CE (#88); CodeQL and GitHub secret scanning are deferred to the public release (#110)."
type: adr
category: security
tags:
  - security
  - ci
  - sast
  - dependencies
  - secrets
status: accepted
created: 2026-12-07
updated: 2026-12-07
author: Julien Herr
project: astro-gram
technologies:
  - actionlint
  - zizmor
  - osv-scanner
  - gitleaks
  - semgrep
  - mise
audience:
  - contributors
  - maintainers
related:
  - 0007-astro-specific-quality-toolchain.md
---

# ADR-0008: Adopt a pinned, locally reproducible security scanning toolchain

## Status

Accepted

## Context

### Background and Problem Statement

astro-gram is a private repository heading for a public npm release (#11). Its CI checks types,
lint, formatting, tests and coverage (ADR-0007), but nothing checked the GitHub Actions
workflows, the dependency graph of `bun.lock`, the Git history for secrets, or the code for
injection sinks. Issues #89 and #88 asked for those gates, runnable locally as in CI.

### Current Limitations

1. **Code scanning is not available**: on this private repository the code scanning API answers
   403 "not enabled", so no SARIF upload and no GitHub-hosted CodeQL.
2. **GitGuardian checks pull requests only**: its GitHub App posts a check run on pull request
   heads (never on pushes to `main`, verified on #58, #105 and #109), and its Free plan skips
   forks and large pull requests.
3. **`.astro` files are opaque to JavaScript analysers**: Semgrep's TypeScript rules do not parse
   them, and CodeQL's JavaScript extractor has no `.astro` extension.

## Decision Drivers

### Primary Decision Drivers

1. **Same gate locally and in CI**: every tool pinned in `mise.security.toml` and run through a
   `bun run security:*` script, with no account, token or service to reach the result.
2. **No silent pass**: each gate fails when it scanned nothing (workflows, packages, commits,
   targets) and has a negative case in `scripts/security-self-test.sh`.
3. **No secret, no write permission**: the workflow behaves the same for Dependabot and fork pull
   requests.

### Secondary Decision Drivers

1. **Exceptions are reviewed files, not inline comments**: `osv-scanner.toml` (time-boxed),
   `.gitleaksignore` fingerprints (documented and time-boxed, with a `.gitleaks.toml` that keeps
   the default rules and holds no allowlist nor rule override), `.semgrep/`.
2. **Licences that allow a private codebase today**.

## Considered Options

### Option 1: actionlint and zizmor, OSV-Scanner, Gitleaks with GitGuardian kept, Semgrep CE

**Description**: one open-source tool per concern, all installed by mise and run by
`bun run security:check`; GitGuardian stays as the pull request check it already is.

**Technical Characteristics**:
- actionlint 1.7.12 (with shellcheck, also over `scripts/*.sh`) and zizmor 1.33.1 over the
  workflows; zizmor runs online with the read-only job token.
- OSV-Scanner 2.7.1 reads `bun.lock` natively: 518 packages extracted (dev and transitive),
  in 18 ms.
- Gitleaks 8.30.1 scans the full history (260 commits in 0.6 s), git-scoped, redacted,
  `gitleaks:allow` comments ignored.
- Semgrep CE 1.188.0, packs `p/typescript`, `p/javascript`, `p/xss`, plus local rules that flag
  any `set:html` in `.astro` files outside the two reviewed sinks. It exits 0 with `--error`
  alone when a file does not parse, so the gate runs with `--strict` and also fails on any entry
  of the report's `errors` and on a tracked target missing from the scanned paths.

**Advantages**:
- Every gate reproduces offline from the lockfile and the pinned tools, except the OSV database
  and the Semgrep registry packs.
- Covers pushes to `main`, forks and the weekly schedule, which GitGuardian does not.

**Disadvantages**:
- Four tools to keep pinned; Semgrep's registry packs are not versioned.

**Risk Assessment**:
- **Technical Risk**: Low. Each gate is pinned by a negative case.
- **Schedule Risk**: Low. Already implemented in #89 and #88.
- **Ecosystem Risk**: Medium. Semgrep CE's registry and licensing may change.

### Option 2: Trivy for dependencies

**Description**: Trivy's filesystem scan instead of OSV-Scanner.

**Advantages**:
- One tool could also scan container images and IaC, which this repository has none of.

**Disadvantages**:
- Adds nothing here: OSV-Scanner already reads every package of `bun.lock`.

**Disqualifying Factor**: no need it meets that OSV-Scanner does not.

**Risk Assessment**:
- **Technical Risk**: Low.

### Option 3: Dependabot alerts alone

**Description**: rely on GitHub's dependency alerts and Dependabot pull requests.

**Advantages**:
- No tool to maintain.

**Disadvantages**:
- Alerts are notifications, not a check that fails a pull request, and they cannot be run
  locally.

**Disqualifying Factor**: not a gate.

**Risk Assessment**:
- **Technical Risk**: Medium. A vulnerable version can merge unnoticed.

### Option 4: ggshield instead of Gitleaks

**Description**: GitGuardian's CLI as the local and CI secret scanner.

**Advantages**:
- Same detectors as the GitGuardian check already on pull requests.

**Disadvantages**:
- Needs a GitGuardian API key: no offline local use, and a secret in the workflow.

**Disqualifying Factor**: breaks the no-secret and same-gate-locally drivers.

**Risk Assessment**:
- **Technical Risk**: Low.

### Option 5: CodeQL now

**Description**: CodeQL as the SAST tool, through code scanning or the CLI.

**Advantages**:
- Deeper data-flow analysis than Semgrep CE.

**Disadvantages**:
- Code scanning on a private repository needs a paid GitHub Code Security licence, and the
  CodeQL CLI licence forbids analysing a codebase that is not open source ("e.g., code in a
  private repo in GitHub").
- Its JavaScript extractor does not read `.astro` files either.

**Disqualifying Factor**: not licensed for this repository while it is private. Code scanning
is free and on by default for public repositories: deferred to #110.

**Risk Assessment**:
- **Technical Risk**: Low.

### Option 6: Semgrep CE and CodeQL together

**Description**: run both SAST tools.

**Advantages**:
- Two rule sets.

**Disadvantages**:
- CodeQL is not available yet (Option 5); whether both are worth their noise is a question for
  #110, once CodeQL can run.

**Disqualifying Factor**: premature.

**Risk Assessment**:
- **Technical Risk**: Low.

## Decision

Adopt Option 1. The `Security` workflow (`.github/workflows/security.yml`) runs one job per gate
(`workflows`, `dependencies`, `secrets`, `sast`) plus `self-test`, on pull requests, pushes to
`main`, a weekly schedule and on demand, with `contents: read` and no secret. Any known advisory
in `bun.lock` fails, dev and production dependencies alike; an exception is an `osv-scanner.toml`
entry with a reason and an `effectiveUntil` at most 90 days ahead. GitGuardian stays enabled.
CodeQL, GitHub secret scanning and push protection are evaluated at the public release (#110).

## Consequences

### Positive

1. **Reproducible gates**: `bun run security:check` locally runs what CI runs.
2. **History and forks covered**: Gitleaks scans every commit on every trigger.
3. **The `set:html` sinks are inventoried**: a new one fails `security:sast`.

### Negative

1. **Registry packs are unversioned**: a Semgrep rule change can fail a build with no change
   here; the weekly run surfaces it outside pull requests.
2. **Semgrep is not hash-pinned**: mise installs it from PyPI through uv by version, without
   hashes of the package and its dependencies.
3. **The `.astro` gap remains**: the local rules inventory the `set:html` sinks; they do not
   prove what flows into `html` or `json`. Tests pin that: `test/active-content.ts` on the
   renderer's output (used by `test/components/gram-recipe.test.ts` and
   `test/unit/loader.test.ts`) and the `serializeJsonLd` tests of `test/unit/json-ld.test.ts` on
   the JSON-LD escaping. The two allowed sinks are permanent reviewed exceptions on that ground.
4. **Network needed**: OSV-Scanner queries the OSV database and Semgrep downloads the registry
   packs at each run.

### Neutral

1. **Two secret scanners**: GitGuardian on pull requests, Gitleaks everywhere.
2. **Status**: proposed with the implementation of #89 and #88 (#117), accepted by the maintainer
   on 2026-12-07 during the review of #117.

## Decision Outcome

Each gate passes on the repository and rejects its negative cases in
`bun run security:self-test`; the counts it scanned are printed in the CI logs.

## Related Decisions

- [ADR-0007: Adopt an Astro-specific quality toolchain](0007-astro-specific-quality-toolchain.md) - the quality gates these security gates sit next to.

## Links

- [Issue #89](https://github.com/juherr/astro-gram/issues/89) - GitHub Actions workflow security.
- [Issue #88](https://github.com/juherr/astro-gram/issues/88) - dependency, secret and static scanning.
- [Issue #110](https://github.com/juherr/astro-gram/issues/110) - code scanning, CodeQL, secret scanning and push protection once public.
- [Issue #111](https://github.com/juherr/astro-gram/issues/111) - image path and glob symlink confinement.
- [Issue #119](https://github.com/juherr/astro-gram/issues/119) - mise tool pin updates.
- [Issue #120](https://github.com/juherr/astro-gram/issues/120) - Semgrep rule pinning.
- [CodeQL CLI license](https://github.com/github/codeql-cli-binaries/blob/main/LICENSE.md) - analysis of open-source codebases only.

## More Information

- **Date:** 2026-12-07.
- **Source:** issues #89 and #88; tool measurements of 2026-12-07 on `main` (`90deee9`).
- **Related ADRs:** ADR-0007.

## Audit

### 2026-12-07

**Status:** Pending

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| Implementation not yet audited | - | - | pending |

**Summary:** Decision accepted by the maintainer; the implementation of #89 and #88 (#117) is
not audited against it here.

**Action Required:** Audit the `Security` workflow and its scripts against the decision once #117
is merged.

### 2026-12-07

**Status:** Compliant

**Findings:**

Audited commit: `f8f82dd53d653f4d2364d36c5a39980cc3e5ee3a` (`main` after #115, #116 and #117).
Evidence: CI run [47905323170](https://github.com/juherr/astro-gram/actions/runs/47905323170)
(`verify`, `e2e`, `reuse`, `adr`, `engines-floor`, `dependencies-floor`: success), Security run
[47905322816](https://github.com/juherr/astro-gram/actions/runs/47905322816) (`workflows`,
`dependencies`, `secrets`, `sast`, `self-test`: success), Pages run
[47905323114](https://github.com/juherr/astro-gram/actions/runs/47905323114) (success), and a local
`bun run security:self-test` on that commit (57 cases ok, 0 failed, exit 0, 35.7 s). Line numbers
are those of the audited commit.

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| Tools pinned in `mise.security.toml`, loaded only with `MISE_ENV=security` and reached through `bun run security:*` | `mise.security.toml`; `package.json`; `.github/workflows/security.yml` | 10-26; 69-75; 47-50, 66-69, 81-84, 96-99, 111-116 | compliant: implemented and verified by the Security run (each job installs only its pinned tools) |
| actionlint with ShellCheck over the workflows' `run:` scripts and `scripts/*.sh` | `package.json`; `.github/workflows/security.yml`; `scripts/security-self-test.sh` | 69; 41-51; 80-149, 196-199 | compliant: implemented and verified by the `workflows` job and self-test cases `actionlint-invalid-syntax`, `actionlint-broken-references`, `actionlint-shellcheck`, `actionlint-no-workflow`, `lint:workflows-shellcheck-script` |
| zizmor online with the read-only job token, offline without `GH_TOKEN` | `package.json`; `.github/workflows/security.yml`; `scripts/security-self-test.sh` | 70; 52-56; 166-199 | compliant: online verified by the `workflows` job; offline verified by self-test cases `zizmor-insecure-workflow`, `zizmor-no-workflow` and by the `self-test` job, which runs `security:workflows` on the repository without `GH_TOKEN` |
| OSV-Scanner over the real Bun dependency graph: `bun.lock` only, every dependency type, fails when nothing is extracted | `scripts/security-dependencies.sh`; `.github/workflows/security.yml`; `scripts/security-self-test.sh` | 23-43; 58-70; 231-268 | compliant: verified by the `dependencies` job, self-test cases `osv-known-advisory`, `osv-no-package`, and a local run on the audited commit: 525 packages scanned, the 525 entries of `bun.lock`'s `packages` (dev and transitive), no issue found |
| OSV exceptions advisory-specific, with reason, `Ref:` and an `effectiveUntil` at most 90 days ahead; no `PackageOverrides` | `scripts/check-osv-exceptions.mjs`; `scripts/exception-reference.mjs`; `osv-scanner.toml`; `scripts/security-self-test.sh` | 25-77; 10-12; 5-17; 241-334 | compliant: verified by twelve self-test cases (applied, removed, expired, no expiry, no or invalid `Ref:`, over 90 days, package override, valid forms); `osv-scanner.toml` holds no exception today |
| Gitleaks over the full history, redacted, refusing a shallow clone or an empty scan | `scripts/security-secrets.sh`; `.github/workflows/security.yml`; `scripts/security-self-test.sh` | 30-52; 72-85, 104-110; 344-388 | compliant: verified by the `secrets` job (`fetch-depth: 0`) and self-test cases `gitleaks-committed-token` (with the redaction check, 356-361), `gitleaks-no-commit`, `gitleaks-shallow-clone` |
| Gitleaks exceptions are documented, time-boxed fingerprints naming their commit, read only from the scanned repository | `scripts/check-gitleaks-exceptions.mjs`; `scripts/security-secrets.sh`; `scripts/security-self-test.sh` | 102-150; 35, 40; 407-443, 486-489 | compliant: verified by self-test cases `gitleaks-exception-documented`, `-without-reason`, `-review-past`, `-without-commit`, `gitleaks-ignore-outside-repository`, `gitleaks-exception-issue-url`; the repository has no `.gitleaksignore`, so no exception today |
| Gitleaks default rules preserved: a `.gitleaks.toml` must keep `useDefault`, and holds no allowlist, `disabledRules`, `[extend] path`/`url` nor rule override | `scripts/check-gitleaks-exceptions.mjs`; `scripts/security-self-test.sh` | 56-100; 445-484 | compliant: verified by thirteen self-test cases (`gitleaks-config-*`); the repository has no `.gitleaks.toml`, so Gitleaks runs its default rules |
| Inline scanner suppressions banned: `gitleaks:allow` and `nosemgrep` have no effect | `scripts/security-secrets.sh`; `scripts/security-sast.sh`; `scripts/security-self-test.sh`; `CONTRIBUTING.md` | 40; 43; 363-371, 521-532; 121-123 | compliant: verified by self-test cases `gitleaks-inline-allow-ignored` and `semgrep-registry-eval`; the ban covers Gitleaks and Semgrep, as decided; zizmor ignore comments are not banned, and no workflow holds one |
| Semgrep with `--strict`, failing on any entry of the report's `errors` (partial analysis) | `scripts/security-sast.sh`; `scripts/security-self-test.sh` | 41-48, 66-74; 534-542 | compliant: verified by the `sast` job and self-test case `semgrep-unparsable-file` |
| Every tracked SAST target (`.ts`, `.js` and `.astro` families under `src/`, `scripts/`, `examples/basic/src/`) is in the scanned paths | `scripts/security-sast.sh`; `scripts/security-self-test.sh` | 36, 50-87; 544-556 | compliant: verified by self-test cases `semgrep-target-left-out` and `semgrep-no-target` |
| Astro `set:html` sinks inventoried: any new sink fails, the two reviewed ones are pinned to their exact expression | `.semgrep/astro.yml`; `src/components/GramRecipe.astro`; `src/components/GramJsonLd.astro`; `scripts/security-self-test.sh` | 20-64; 30; 48; 507-519 | compliant: verified by self-test cases `semgrep-astro-new-sink` and `semgrep-astro-second-sink` |
| XSS regression tests on what reaches the two sinks: renderer output and JSON-LD escaping | `test/active-content.ts`; `test/components/gram-recipe.test.ts`; `test/unit/loader.test.ts`; `test/unit/json-ld.test.ts` | 13-27; 35-44; 891-901; 487-507 | compliant: implemented and verified by the CI `verify` job |
| Least-privilege workflows: `Security` has `contents: read`, no secret, no job-level grant; write grants elsewhere are scoped to the job that needs them | `.github/workflows/security.yml`; `.github/workflows/ci.yml`; `.github/workflows/pages.yml`; `.github/workflows/release.yml` | 17-18, 29-36; 12-13, 70-71; 23-24, 57-59; 36-37, 51-52, 115-116, 154-156 | compliant: implemented; checked by zizmor in the `workflows` job (`excessive-permissions`); the only token `security.yml` reads is `github.token` (56) |
| Weekly scheduled scan and manual trigger | `.github/workflows/security.yml` | 13-15 | implemented only: no scheduled run exists yet on the audited commit (`gh run list --event schedule` empty) |
| Negative and positive self-tests of each gate, then every gate on the repository | `scripts/security-self-test.sh`; `.github/workflows/security.yml` | 23-69, 559-583; 102-117 | compliant: verified by the `self-test` job and the local run (57 cases, 0 failed) |
| GitGuardian kept as the pull request secret check | GitHub App (no file) | - | implemented: success on the #117 head `efd356c`; it does not run on pushes to `main`, so it did not run on the audited commit, as Current Limitations 2 records |
| Limitations and follow-ups documented | this ADR; `CONTRIBUTING.md` | 46-54, 204-216; 134-148 | compliant: unversioned Semgrep registry packs (#120), no automated tool updates (#119) and CodeQL, GitHub secret scanning and push protection at the public release (#110) are open issues and accepted limitations, not gaps; Semgrep's missing hash pin is the accepted Negative 2 |

**Summary:** Every control of the decision is implemented on `f8f82dd`, and all but the weekly
schedule are verified by a CI job or a self-test case. The remaining gaps are the limitations
the decision accepts (#110, #119, #120) and the first scheduled run, which no change can bring
forward. The package count measured in *Technical Characteristics* (518, on `90deee9`) is 525
on the audited commit; the gate reads the count at each run.

**Action Required:** None for compliance. Check the first scheduled `Security` run, and audit again
when #110, #119 or #120 changes a gate.
