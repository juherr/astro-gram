---
title: "Adopt an Astro-specific quality toolchain"
description: "Lint and format with ESLint and Prettier and their Astro plugins (#86), and measure Vitest V8 coverage with Codecov gates and a local floor (#87); Vite+ (#101) and TypeScript 7 (#58) are evaluated against this toolchain."
type: adr
category: tooling
tags:
  - quality
  - linting
  - formatting
  - coverage
status: accepted
created: 2026-12-07
updated: 2026-12-07
author: Julien Herr
project: astro-gram
technologies:
  - eslint
  - prettier
  - vitest
  - codecov
  - typescript
audience:
  - contributors
  - maintainers
related:
  - 0004-ship-sources-without-build-step.md
---

# ADR-0007: Adopt an Astro-specific quality toolchain

## Status

Accepted

## Context

### Background and Problem Statement

The repository has no linter or formatter configured (`CLAUDE.md`, *Commands*) and measures no
test coverage. A quality audit (L2 integration profile) opened issues #86 (linting and
formatting), #87 (coverage), #101 (Vite+) and #92 (this record) on 2026-12-07. Dependabot PR #58
bumps `typescript` from 6.0.3 to 7.0.2.

### Current Limitations

1. **No lint or format gate**: `bun run verify` runs type checks and tests only (`package.json`).
2. **No coverage measure**: no coverage report or threshold exists.

## Decision Drivers

### Primary Decision Drivers

1. **Astro sources**: the checks must cover `.astro` components as well as TypeScript
   (ADR-0004), as #86 asks with `eslint-plugin-astro` and `prettier-plugin-astro`.
2. **Single owner per control**: #101 asks to "preserve a single owner per control".

### Secondary Decision Drivers

1. **Measured thresholds**: #87 asks for project and patch thresholds "from a measured baseline".

## Considered Options

### Option 1: ESLint, Prettier and Vitest coverage with their Astro support

**Description**: the scope of #86 and #87.

**Technical Characteristics**:
- ESLint with `eslint-plugin-astro` and `typescript-eslint`, Prettier with `prettier-plugin-astro`,
  covering sources, tests and examples, excluding generated output and intentional Gram fixtures;
  local check and fix commands and CI gates (#86).
- Vitest coverage of the unit and component tests, integration coverage evaluated separately,
  LCOV uploaded to Codecov, failing on missing reports or regressions when supported (#87).

As merged (`e1cfd6f`, #103; `c6da6f6`, #104):

- `eslint.config.js`: `@eslint/js` recommended, `typescript-eslint` recommended without type
  information, `eslint-plugin-astro` recommended and its `jsx-a11y-recommended` config (backed by
  `eslint-plugin-jsx-a11y-x`, as `eslint-plugin-jsx-a11y` accepts ESLint 9 at most), and
  `eslint-config-prettier`. `prettier.config.js` with `prettier-plugin-astro`. `bun run verify`
  and the CI `verify` job run `lint` and `format:check`.
- `vitest.config.ts`: V8 coverage of `src/**/*.ts` and `src/**/*.astro`, with a local floor
  (`coverage.thresholds`: lines 98, branches 90, functions 97, statements 97). `bun run
  test:coverage` runs the unit and component projects; CI checks that `coverage/lcov.info`
  covers `src/` and uploads it with `codecov/codecov-action`, `fail_ci_if_error: true`.
- `codecov.yml`: patch target 90 %, project target `auto` with a 1 % threshold.

**Advantages**:
- Not recorded in the repository.

**Disadvantages**:
- `typescript-eslint` accepts `typescript >=4.8.4 <6.1.0`, so `typescript` is declared `~6.0.3`
  and TypeScript 7 (#58) cannot land as a plain bump; typed linting is left out (#106).
- The integration tests are not measured: V8 coverage does not see the code their Astro builds
  run (`CONTRIBUTING.md`, *Coverage*).
- `bun run verify` does not run coverage, while the CI `verify` job does (#93).

**Risk Assessment**:
- Not recorded in the repository.

### Option 2: Vite+ as the toolchain

**Description**: #101 asks for a pilot "without replacing working Astro/Vitest configuration
prematurely", comparing `.astro` lint, format and type checks, container tests, build and CI
timings, and documenting compatibility with TypeScript 7 (#58).

**Technical Characteristics**:
- Not evaluated yet.

**Advantages**:
- Not recorded in the repository.

**Disadvantages**:
- Not recorded in the repository.

**Risk Assessment**:
- Not recorded in the repository.

## Decision

Adopt Option 1 as the repository's quality toolchain, as merged by #103 (#86) and #104 (#87).
Vite+ (#101) and TypeScript 7 (#58) are evaluated against it, and replace a control only through
a new ADR that supersedes this one.

## Consequences

### Positive

Not recorded in the repository.

### Negative

1. **TypeScript 7 waits on `typescript-eslint`**: see *Disadvantages* of Option 1, #58 and #106.

### Neutral

1. **Status follows the pull requests**: this ADR was proposed with #105 and accepted once #103
   and #104 were merged (#107).

## Decision Outcome

Implemented by `e1cfd6f` (#103, 2026-12-07) and `c6da6f6` (#104, 2026-12-07). The CI `verify`
job runs `lint`, `format:check`, `test:coverage` and `test:integration` and uploads the coverage
report to Codecov, which reports `codecov/patch` and `codecov/project` on pull requests.

## Related Decisions

- [ADR-0004: Ship TypeScript and Astro sources without a build step](0004-ship-sources-without-build-step.md) - the `.astro` and TypeScript sources the toolchain checks.

## Links

- [Issue #86](https://github.com/juherr/astro-gram/issues/86) - Astro and TypeScript linting and formatting.
- [Issue #87](https://github.com/juherr/astro-gram/issues/87) - Vitest coverage and Codecov quality gates.
- [Issue #101](https://github.com/juherr/astro-gram/issues/101) - Vite+ compatibility with Astro tooling.
- [PR #58](https://github.com/juherr/astro-gram/pull/58) - TypeScript 7.0.2.
- [PR #103](https://github.com/juherr/astro-gram/pull/103) - ESLint and Prettier, merged as `e1cfd6f`.
- [PR #104](https://github.com/juherr/astro-gram/pull/104) - Vitest coverage and Codecov, merged as `c6da6f6`.
- [Issue #106](https://github.com/juherr/astro-gram/issues/106) - typed linting once TypeScript 7 is supported.

## More Information

- **Date:** 2026-12-07 (issues #86, #87 and #101 opened; #103 and #104 merged the same day).
- **Source:** issues #86, #87, #101, PR #58, `e1cfd6f`, `c6da6f6`.
- **Related ADRs:** ADR-0004.

## Audit

### 2026-12-07

**Status:** Compliant

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| Lint and format gates in `verify` and CI | `package.json`, `.github/workflows/ci.yml` | `scripts.verify`, job `verify` | compliant |
| V8 coverage with a local floor | `vitest.config.ts` | `coverage` | compliant |
| Codecov gates | `codecov.yml`, `.github/workflows/ci.yml` | `coverage.status`, job `verify` | compliant |

**Summary:** Accepted after #103 and #104 were merged; checked the configuration files against the decision.

**Action Required:** None
