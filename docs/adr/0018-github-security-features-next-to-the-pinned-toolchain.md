---
title: "Add GitHub's security features next to the pinned toolchain, CodeQL as an advisory scan"
description: "Once public, secret scanning, push protection and private vulnerability reporting are on; CodeQL default setup runs as an advisory scan outside security-gate; Gitleaks stays a CI gate. ADR-0008's gates are unchanged."
type: adr
category: security
tags:
  - security
  - ci
  - secrets
  - sast
status: accepted
created: 2026-12-20
updated: 2026-12-20
author: Julien Herr
project: astro-gram
technologies:
  - github-actions
  - codeql
  - gitleaks
  - semgrep
audience:
  - developers
  - maintainers
related:
  - 0008-security-scanning-toolchain.md
  - 0011-consolidated-ci-quality-gates.md
---

# ADR-0018: Add GitHub's security features next to the pinned toolchain, CodeQL as an advisory scan

## Status

Accepted by the maintainer on 2026-12-20 (#110, merged as proposed in #215, then CodeQL default
setup enabled and the evaluation findings reviewed one by one: Audit below). It extends ADR-0008, whose gates and rules stay as they are, and supersedes
nothing: ADR-0008 deferred CodeQL, secret scanning and push protection to the public release
(its Decision and Links), and this record settles them.

## Context

### Background and Problem Statement

ADR-0008 chose a pinned, locally reproducible toolchain (actionlint, zizmor, OSV-Scanner,
Gitleaks, Semgrep CE) because the private repository had no code scanning (403 "not enabled")
and the CodeQL CLI licence forbids analysing a codebase that is not open source. The repository
became public on 2026-12-19 (#149): GitHub's secret scanning, push protection, private
vulnerability reporting and CodeQL code scanning are now free. #110 asks to enable the first
three, to evaluate CodeQL next to Semgrep CE, and to decide whether Gitleaks stays a CI gate
once push protection is on.

### Current Limitations

1. **CodeQL is not pinned**: default setup picks the CodeQL version and query packs GitHub
   ships, and the CLI cannot reproduce that run byte for byte; ADR-0008's first driver is the
   same gate locally and in CI.
2. **`.astro` files stay opaque**: CodeQL's JavaScript extractor has no `.astro` extension
   (ADR-0008 Current Limitations 3); the 2026-12-20 run below read 106 JavaScript and TypeScript
   files and no component.
3. **Push protection only sees pushes**: it blocks a push holding a secret of a supported
   provider pattern, can be bypassed by the pusher with a reason, and does not rescan the
   history nor the non-provider patterns Gitleaks' default rules cover.

## Decision Drivers

### Primary Decision Drivers

1. **Same gate locally and in CI** (ADR-0008): a required check must be runnable, pinned, on a
   contributor's machine.
2. **Fail closed on secrets**: a secret must stop a pull request, on every trigger and over the
   full history (ADR-0008 Positive 2).

### Secondary Decision Drivers

1. **A second opinion on the shipped code** at no maintenance cost, where its findings are
   worth reading.
2. **A private channel for vulnerabilities**: `SECURITY.md` relies on private vulnerability
   reporting (#110 comment of 2026-12-07).

## Considered Options

### Option 1: GitHub features on, CodeQL default setup as an advisory scan, Gitleaks kept as a gate

**Description**: secret scanning, push protection and private vulnerability reporting enabled;
CodeQL default setup (JavaScript/TypeScript and GitHub Actions) enabled, its alerts in the
Security tab, not a required check nor part of `security-gate`; Gitleaks unchanged.

**Technical Characteristics**:
- No workflow change: default setup runs from GitHub's own workflow, outside `ci.yml` and
  `security.yml`, so ADR-0011's two aggregate gates are untouched.
- CodeQL CLI 2.27.7 on `main` at `0ef2db7`, default code-scanning suites, 2026-12-20: database
  in 10 s, JavaScript analysis 18 s (87 queries), Actions 5 s (17 queries). 0 results in `src/`,
  `scripts/` and `.github/workflows/`; 8 results, all in tests (6
  `js/incomplete-multi-character-sanitization` and 1 `js/bad-tag-filter` on assertions that
  look for `<script` in rendered HTML, 1 `js/incomplete-sanitization` and 1
  `js/incomplete-hostname-regexp` in test helpers).

**Advantages**:
- A second analyser on `src/` and the workflows, with GitHub's data-flow queries Semgrep CE does
  not have, at no cost to merging.
- Push protection stops most provider secrets before they reach the history; Gitleaks still
  catches the rest, on every trigger.

**Disadvantages**:
- CodeQL alerts live in the Security tab and must be triaged there, outside the pull request
  checks.
- Every alert needs triage, tests included (8 today, all in tests).

**Risk Assessment**:
- **Technical Risk**: Low. Nothing required changes.
- **Schedule Risk**: Low. Settings only.
- **Ecosystem Risk**: Low. Default setup can be turned off at any time.

### Option 2: CodeQL as a required check, in `security-gate`

**Description**: an explicit CodeQL workflow job, pinned to a bundle version, aggregated by
`security-gate`.

**Technical Characteristics**:
- The CodeQL bundle is about 560 MB, and its analysis needs `security-events: write` to upload
  SARIF; `security.yml` runs with `contents: read` and no secret today.

**Advantages**:
- A CodeQL finding blocks the pull request.

**Disadvantages**:
- Breaks ADR-0008's local parity (no `mise.security.toml` pin for the bundle and packs), adds a
  write permission to the security workflow, and blocks on queries that only flag tests today.

**Disqualifying Factor**: against ADR-0008's first driver, without a finding that would have
justified it.

**Risk Assessment**:
- **Technical Risk**: Medium. Permissions and a large download in every security run.

### Option 3: No CodeQL; drop Gitleaks from CI in favour of push protection

**Description**: the GitHub features on, CodeQL not enabled, Gitleaks kept local only.

**Technical Characteristics**:
- Push protection would be the only secret check on pushes.

**Advantages**:
- One less CI job.

**Disadvantages**:
- Secrets outside provider patterns, bypassed pushes and the history would go unchecked in CI.

**Disqualifying Factor**: against the second primary driver.

**Risk Assessment**:
- **Technical Risk**: Medium. A secret could reach `main` unchecked.

## Decision

Adopt Option 1:

1. Secret scanning, push protection and private vulnerability reporting stay enabled (they were
   switched on with the visibility change, 2026-12-19).
2. CodeQL default setup is enabled for JavaScript/TypeScript and GitHub Actions, as an advisory
   scan: never a required check, never aggregated by `security-gate`. Every CodeQL alert is
   triaged, in shipped code (`src/`, `scripts/`, workflows) and in tests alike: an actionable
   finding is fixed in the code (in a test, a loose assertion is a defect too); an alert is
   dismissed in the Security tab only once it is shown to be a false positive, with that
   rationale recorded.
3. Gitleaks stays a CI gate of `security-gate` and the local check, unchanged (ADR-0008).
4. Semgrep CE stays the SAST gate, with its `.astro` rules (ADR-0008).

## Consequences

### Positive

1. **Two analysers on the shipped code**: CodeQL's data-flow queries next to Semgrep's rules.
2. **Two layers on secrets**: push protection before the push, Gitleaks on every trigger and
   over the history.

### Negative

1. **A second place to watch**: CodeQL alerts are read in the Security tab; mitigation: GitHub's
   notifications to the maintainer.
2. **Triage of every alert, tests included**: 8 at the evaluation, all in tests, three of them
   actionable (#216); mitigation: fix what is actionable, dismiss only an established false
   positive, with its rationale recorded.

### Neutral

1. **ADR-0008 and ADR-0011 unchanged**: the required checks stay `quality-gate` and
   `security-gate`.

## Decision Outcome

Default setup reports on `main` without failing a pull request, and the settings of #110 are on.
Measured: `gh api repos/juherr/astro-gram --jq .security_and_analysis` shows
`secret_scanning` and `secret_scanning_push_protection` `enabled`, and
`repos/juherr/astro-gram/private-vulnerability-reporting` answers `{"enabled":true}`
(2026-12-20); `code-scanning/default-setup` answered `not-configured` the same day, before this
decision, then `configured` (default query suite, updated 2026-12-20T00:50:41Z), and its
dynamic "Push on main" runs pass on `main` (1ce1807, 6ea455d), outside `security-gate`.

## Related Decisions

- [ADR-0008: Adopt a pinned, locally reproducible security scanning toolchain](0008-security-scanning-toolchain.md) - the gates this record keeps, and its deferral of #110
- [ADR-0011: Consolidate the mandatory CI checks into one aggregate gate per workflow](0011-consolidated-ci-quality-gates.md) - CodeQL stays outside `security-gate`

## Links

- [Issue #110](https://github.com/juherr/astro-gram/issues/110) - GitHub code scanning, secret scanning and push protection once public
- [Issue #149](https://github.com/juherr/astro-gram/issues/149) - public release and OSS activation
- [CodeQL CLI license](https://github.com/github/codeql-cli-binaries/blob/main/LICENSE.md) - analysis of open-source codebases
- [About push protection](https://docs.github.com/en/code-security/secret-scanning/introduction/about-push-protection) - provider patterns and bypass

## More Information

- **Date:** 2026-12-20
- **Source:** issue #110, the CodeQL CLI 2.27.7 run of 2026-12-20 on `0ef2db7` (default
  code-scanning suites), the repository's security settings read through the API that day
- **Related ADRs:** 0008, 0011

## Audit

### 2026-12-20

**Status:** Pending

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| Secret scanning, push protection and private vulnerability reporting enabled | repository settings | - | compliant |
| CodeQL default setup not configured yet | repository settings | - | pending |
| `security-gate` aggregates the ADR-0008 jobs only | .github/workflows/security.yml | - | compliant |

**Summary:** Proposed for #110, with the CodeQL evaluation.

**Action Required:** The maintainer approves, then enables CodeQL default setup (Settings >
Code security > CodeQL analysis > Default) and dismisses the test findings; then accept.

### 2026-12-20

**Status:** Compliant

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| Accepted by the maintainer; index and `AGENTS.md` updated | docs/adr/README.md, AGENTS.md | - | compliant |
| CodeQL default setup configured (JavaScript/TypeScript, Actions, default suite), not a required check | repository settings; .github/rulesets/main.json | - | compliant |
| `js/bad-tag-filter`: the no-client-script assertion missed upper-case tags; now case-insensitive (#216) | test/integration/example-build.test.ts | 429-435 | compliant |
| `js/incomplete-sanitization`: the expected-error label did not escape every metacharacter; now `escapeRegExp()` (#216) | test/unit/loader.test.ts | 1547 | compliant |
| `js/incomplete-hostname-regexp`: the site URL went unescaped into a regex; now `escapeRegExp()` (#216) | test/integration/pages-build.test.ts | 100 | compliant |
| `js/incomplete-multi-character-sanitization` (2): tag stripping to compare text; never rendered nor reinjected; dismissed as false positive | test/components/gram-ingredients.test.ts | 22, 77 | compliant |
| `js/incomplete-multi-character-sanitization` (2): same, `<dt>`/`<dd>` text | test/components/gram-metrics.test.ts | 25, 26 | compliant |
| `js/incomplete-multi-character-sanitization` (1): same, step text | test/components/gram-steps.test.ts | 22 | compliant |
| No CodeQL result in shipped code (`src/`, `scripts/`, workflows) | src/, scripts/, .github/workflows/ | - | compliant |

**Summary:** Accepted. Of the eight evaluation findings, all in tests, three pointed at
assertions looser than intended and were tightened (#216, CodeQL CLI 2.27.7 then reports five);
the five left extract text from rendered HTML for comparisons and are dismissed in the Security
tab as false positives. Gitleaks stays a gate; nothing in ADR-0008 or ADR-0011 changed.

**Evidence limitation:** the five dismissals are reported by the maintainer; their state could not
be retrieved independently, as the code-scanning alerts API answers 403 to this audit's token.
The five results themselves were reproduced with the CodeQL CLI 2.27.7 on `main` after #216.

**Action Required:** None. Every new CodeQL alert, in shipped code or in a test, is triaged: fixed
when actionable, dismissed only as an established false positive with its rationale recorded.
