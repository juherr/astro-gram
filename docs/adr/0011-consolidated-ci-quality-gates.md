---
title: "Consolidate the mandatory CI checks into one aggregate gate per workflow"
description: "A quality-gate job in CI and a security-gate job in Security, each needing every other job of its workflow and failing closed, are the two required checks; Codecov's statuses join once seen on fork and Dependabot PRs; CODEOWNERS stays advisory and a prepared ruleset waits for the public switch."
type: adr
category: tooling
tags:
  - ci
  - quality
  - security
  - governance
status: accepted
created: 2026-12-07
updated: 2026-12-12
author: Julien Herr
project: astro-gram
technologies:
  - github-actions
  - codecov
  - zizmor
  - mise
audience:
  - contributors
  - maintainers
related:
  - 0006-isolated-npm-publication-with-provenance.md
  - 0007-astro-specific-quality-toolchain.md
  - 0008-security-scanning-toolchain.md
---

# ADR-0011: Consolidate the mandatory CI checks into one aggregate gate per workflow

## Status

Accepted

## Context

### Background and Problem Statement

By #117, a pull request ran eleven jobs over two workflows (`CI`: `verify`, `e2e`, `reuse`,
`adr`, `engines-floor`, `dependencies-floor`; `Security`: `workflows`, `dependencies`,
`secrets`, `sast`, `self-test`), plus the Pages build and three external apps (Codecov,
GitGuardian, CodeRabbit). None was required: nothing stated which checks block a merge, and
`bun run verify` did not run what CI's `verify` job ran (no coverage floor, no package check).
Issue #93 asks for one explicit set of mandatory gates, enforced the same way locally and in CI.

### Current Limitations

1. **A list of required checks drifts**: each new job must be added to the branch rules by
   hand, and a renamed job silently stops being required.
2. **A skipped job passes**: GitHub's documentation states that "A job that is skipped will
   report its status as "Success". It will not prevent a pull request from merging, even if it
   is a required check." (github/docs, `skipped-job-status-checks-passing.md`).
3. **Protection is unavailable**: the repository is private without GitHub Pro; the rulesets and
   branch protection APIs answer 403.
4. **zizmor findings could be silenced**: unlike Gitleaks and Semgrep, zizmor honoured inline
   `# zizmor: ignore[…]` comments and a configuration file (audit of ADR-0008).

## Decision Drivers

### Primary Decision Drivers

1. **Fail closed**: a failure, a cancellation, an unexpected skip, a missing job or malformed
   input must never produce a passing required check.
2. **One contract**: a short, stable list of required check names, checked against the
   workflows by tests.
3. **Least privilege**: no job gains a permission to compute the verdict.

### Secondary Decision Drivers

1. **Local parity**: `bun run verify` runs the tests CI's `verify` job runs, coverage floor
   included, without running a test twice.
2. **Sole maintainer**: approvals cannot be required of the only reviewer.

## Considered Options

### Option 1: One aggregate job per workflow

**Description**: `quality-gate` in `ci.yml` and `security-gate` in `security.yml`, each with
`needs:` on every other job of its workflow and `if: always()`, run `scripts/quality-gate.ts`,
which reads `toJSON(needs)` from the environment and passes only when every declared job
concluded `success`.

**Technical Characteristics**:
- Pure rules in `scripts/quality-gate-rules.ts`, unit-tested on fixtures (success, failure,
  cancelled, unexpected skip, missing job, undeclared job, conditional rules, malformed input).
- `test/unit/quality-gate-workflows.test.ts` pins the YAML: `if: always()`, `needs:` equal to
  every other job and to the rules, `contents: read`, no `${{ }}` in `run:`, no `name:`, no
  `paths:` filter, and no `continue-on-error` on any job or step of any workflow.
- `contents: read`, checkout without persisted credentials; Node from mise.

**Advantages**:
- Two required names cover eleven jobs; adding a job means adding it to `needs:` and the rules,
  which the drift test enforces.
- A cancelled run still runs the gate, which then fails.

**Disadvantages**:
- Two required checks rather than one, as the workflows stay separate.
- The gate's own rules can be changed by the pull request it judges; review is the control.

**Risk Assessment**:
- **Technical Risk**: Low. The logic is small and unit-tested; the YAML is pinned by tests.
- **Schedule Risk**: Low. Implemented in the #93 pull request.
- **Ecosystem Risk**: Low. Relies on documented `needs` and `always()` semantics.

### Option 2: Require every job by name

**Description**: list the eleven job names as required checks in the ruleset.

**Technical Characteristics**:
- No aggregation code.

**Advantages**:
- Nothing to maintain in the workflows.

**Disadvantages**:
- The list drifts from the workflows; a skipped job reports success.

**Disqualifying Factor** (if applicable): it does not fail closed on a skip or a rename.

**Risk Assessment**:
- **Technical Risk**: Medium. Silent loss of a required check.

### Option 3: One cross-workflow aggregator

**Description**: a single job that waits for both workflows and the external statuses through
the API.

**Technical Characteristics**:
- Polls the checks API for the head SHA.

**Advantages**:
- One required check, external statuses included.

**Disadvantages**:
- Needs `checks: read` or `statuses: read`, polling and timeouts; its own failure modes
  (rate limits, a check that never appears) need handling.

**Disqualifying Factor** (if applicable): elevated permissions and polling, set aside by the
maintainer on #93.

**Risk Assessment**:
- **Technical Risk**: Medium. More moving parts than the checks it aggregates.

## Decision

Option 1. The required checks are `quality-gate` and `security-gate`, plus Codecov's
`codecov/patch` and `codecov/project` as separate required statuses, added to the ruleset only
after a fork and a Dependabot pull request have been seen reporting them once the repository is
public (`docs/branch-protection.md`). GitGuardian, CodeRabbit and
the Pages `build` stay advisory. Alongside:

- **Local tiers**: `bun run check` (fast loop), `bun run verify` (CI's `verify` job), and
  `bun run verify:full` (verify, REUSE, ADR validation, security self-test, browser tests).
- **No `continue-on-error`**: the gates trust each job's conclusion, and a job or step allowed to
  fail would turn a failed control into a `success` job; no workflow carries it, whatever its
  value, which `test/unit/quality-gate-workflows.test.ts` checks.
- **zizmor exceptions banned**: `security:workflows` runs with `--no-ignores --no-config`, and
  the security self-test proves inline ignores and a configuration file have no effect.
- **Release build**: the release `build` job also checks REUSE and the ADRs, as CI does.
- **Review**: `.github/CODEOWNERS` owns the sensitive paths, advisory while no rule requires
  code-owner review; `.github/rulesets/main.json` is prepared (pull request required, no force
  push or deletion, the two gates on a branch up to date with `main`, admin bypass in
  `pull_request` mode) and imported at the public switch.
- **Weakening a gate** (removing a job, lowering a threshold, a skip, a scanner flag) needs a
  superseding ADR and the maintainer's approval; agents may not do it.

## Consequences

### Positive

1. **Fail closed**: no cancellation, skip or missing job turns a gate green; an unstarted job
   (Actions stopped by billing) concludes `failure`, so the gate does not pass either.
2. **Stable contract**: two check names, kept in step with the workflows by tests.
3. **Local parity**: `bun run verify` is the command CI's `verify` job runs.

### Negative

1. **Nothing is enforced yet**: until the repository is public, no rule requires the checks;
   the maintainer checks them by hand.
2. **Self-judging gate**: a pull request can change the gate's rules; CODEOWNERS only requests
   review.
3. **Codecov coupling**: a Codecov outage blocks merges, through `fail_ci_if_error` and the
   required statuses; the admin bypass is the escape hatch.
4. **Up-to-date branches**: the ruleset requires a pull request to be up to date with `main`, so
   each merge into `main` waits for a branch update and a new CI run. Only `main` is targeted, so
   pull requests stacked on another branch are unaffected. A merge queue would remove the wait
   once the repository is owned by an organization, the only owners GitHub offers it to.

### Neutral

1. **Release workflow**: it does not check that the tagged commit passed both gates on `main`;
   the floors, browser tests and security scans are not re-run at release.

## Decision Outcome

Implemented on the #93 branch: `scripts/quality-gate-rules.ts`, `scripts/quality-gate.ts` and
their tests, the two gate jobs, the `check`, `verify` and `verify:full` scripts, the zizmor
flags and self-test cases, the release `build` steps, `.github/rulesets/main.json` with its test,
`.github/CODEOWNERS`, and the documentation. CI evidence is pending: GitHub Actions is stopped
by billing on the repository, so the gate behaviour is shown by local runs and unit tests.

## Related Decisions

- [ADR-0006: Publish to npm with provenance from an isolated job](0006-isolated-npm-publication-with-provenance.md) - the release `build` job gains the REUSE and ADR checks; publication is unchanged.
- [ADR-0007: Adopt an Astro-specific quality toolchain](0007-astro-specific-quality-toolchain.md) - the checks `quality-gate` aggregates.
- [ADR-0008: Adopt a pinned, locally reproducible security scanning toolchain](0008-security-scanning-toolchain.md) - the checks `security-gate` aggregates, and the only exception mechanisms.

## Links

- [CONTRIBUTING *Quality gates*](../../CONTRIBUTING.md#quality-gates) - check matrix, local tiers, review and exception policy.
- [Branch protection](../branch-protection.md) - repository state, prepared ruleset, activation procedure.
- [`scripts/quality-gate-rules.ts`](../../scripts/quality-gate-rules.ts) - the gate rules.
- [`.github/rulesets/main.json`](../../.github/rulesets/main.json) - the prepared ruleset.

## More Information

- **Date:** 2026-12-07
- **Source:** issue #93 and its comments; the pull request that closes it, whose commits add
  the gate script and its tests (`scripts/quality-gate*.ts`, `test/unit/quality-gate*.test.ts`),
  the `quality-gate` and `security-gate` jobs, the zizmor exception ban, the local check tiers
  (`package.json`), the release build checks (`.github/workflows/release.yml`), the ruleset
  (`.github/rulesets/main.json`) and `.github/CODEOWNERS`.
- **Related ADRs:** ADR-0006, ADR-0007, ADR-0008.

## Audit

### 2026-12-07

**Status:** Compliant

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| Aggregate gate rules and script | `scripts/quality-gate-rules.ts`, `scripts/quality-gate.ts` | - | compliant |
| One gate job per workflow | `.github/workflows/ci.yml`, `.github/workflows/security.yml` | job `quality-gate`, job `security-gate` | compliant |
| Local check tiers | `package.json` | `scripts.check`, `scripts.verify`, `scripts.verify:full` | compliant |
| Prepared ruleset and advisory owners | `.github/rulesets/main.json`, `.github/CODEOWNERS` | - | compliant |

**Summary:** Accepted by the maintainer on 2026-12-07, with its implementation on the #93 branch;
checked the scripts, workflows and ruleset against the decision. CI evidence is still pending
(see *Decision Outcome*).

**Action Required:** None

### 2026-12-12

**Status:** Compliant

**Findings:**

Neutral consequence 1 no longer holds in its first half: the release workflow now checks that
the tagged commit passed both gates on `main` (#126). The decision is unchanged: the gates and
their check names stay the contract, and the release reads them instead of re-running them.

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| The release `build` job requires, before installing anything, the tagged commit to be on `main` and the latest `push` run of `main` for it, in its latest attempt, to hold exactly one successful `quality-gate` (ci.yml) and `security-gate` (security.yml) job; it fails closed | `scripts/release-gate-evidence-rules.ts`, `scripts/release-gate-evidence.ts`, `.github/workflows/release.yml` | step `gate-evidence` of job `build` | compliant: unit tests in `test/unit/release-gate-evidence.test.ts`; the gate names come from `GATES` |
| `publish` starts only on `gate-evidence=pass`, which a dry run never writes | `.github/workflows/release.yml`, `test/unit/release-workflow.test.ts` | first step of job `publish` | compliant |

**Summary:** The release gains the evidence check that Neutral consequence 1 recorded as
missing; the floors, browser tests and security scans are still not re-run at release. No
passing evidence exists yet: a read-only run of the script on `main` at `da5c871` (2026-12-12)
found its CI and Security push runs and their `quality-gate` and `security-gate` jobs, all
concluded `failure` while Actions is stopped by billing, and refused (exit 1; exit 0 as a dry
run, which reported them).

**Action Required:** None
