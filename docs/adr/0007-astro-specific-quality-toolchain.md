---
title: "Adopt an Astro-specific quality toolchain"
description: "Proposed: lint and format with ESLint and Prettier and their Astro plugins (#86), and measure Vitest coverage with Codecov gates (#87), while Vite+ (#101) and TypeScript 7 (#58) are evaluated without displacing them."
type: adr
category: tooling
tags:
  - quality
  - linting
  - formatting
  - coverage
status: proposed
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

Proposed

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

**Advantages**:
- Not recorded in the repository.

**Disadvantages**:
- Not recorded in the repository.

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

Proposed: adopt Option 1 as the repository's quality toolchain once #86 and #87 are merged.
Vite+ (#101) and TypeScript 7 (#58) are evaluated against it, and replace a control only through
a new ADR that supersedes this one.

## Consequences

### Positive

Not recorded in the repository.

### Negative

Not recorded in the repository.

### Neutral

1. **Status follows the pull requests**: this ADR becomes `accepted` in a follow-up once #86 and
   #87 are merged, with their evidence.

## Decision Outcome

Pending: requires the maintainer's approval and the merge of #86 and #87.

## Related Decisions

- [ADR-0004: Ship TypeScript and Astro sources without a build step](0004-ship-sources-without-build-step.md) - the `.astro` and TypeScript sources the toolchain checks.

## Links

- [Issue #86](https://github.com/juherr/astro-gram/issues/86) - Astro and TypeScript linting and formatting.
- [Issue #87](https://github.com/juherr/astro-gram/issues/87) - Vitest coverage and Codecov quality gates.
- [Issue #101](https://github.com/juherr/astro-gram/issues/101) - Vite+ compatibility with Astro tooling.
- [PR #58](https://github.com/juherr/astro-gram/pull/58) - TypeScript 7.0.2.

## More Information

- **Date:** 2026-12-07 (issues #86, #87 and #101 opened; no commit implements the decision yet).
- **Source:** issues #86, #87, #101 and PR #58.
- **Related ADRs:** ADR-0004.

## Audit

### 2026-12-07

**Status:** Pending

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| Awaiting implementation | - | - | pending |

**Summary:** ADR proposed, awaiting approval and implementation.

**Action Required:** Accept or revise once #86 and #87 are merged.
