---
title: "Ship TypeScript and Astro sources without a build step"
description: "The npm package exports its TypeScript and .astro sources as they are, like Starlight, and lets the consumer's Astro and Vite compile them; astro-gram has no build step."
type: adr
category: distribution
tags:
  - packaging
  - npm
  - typescript
status: accepted
created: 2026-12-05
updated: 2026-12-07
author: Julien Herr
project: astro-gram
technologies:
  - typescript
  - astro
  - vite
  - npm
audience:
  - developers
  - contributors
related:
  - 0001-astro-content-layer-loader.md
  - 0006-isolated-npm-publication-with-provenance.md
---

# ADR-0004: Ship TypeScript and Astro sources without a build step

## Status

Accepted

## Context

### Background and Problem Statement

astro-gram's code is TypeScript (`src/*.ts`) and Astro components (`src/components/*.astro`). A
package for Astro sites either compiles them before publishing or ships them for the site's own
toolchain to compile.

### Current Limitations

Not recorded in the repository.

## Decision Drivers

### Primary Decision Drivers

1. **Astro and Vite compile the sources**: "Sources shipped as TypeScript and `.astro`, like
   Starlight: Astro and Vite compile them, so there is no build step" (README *Architecture*).

### Secondary Decision Drivers

Not recorded in the repository.

## Considered Options

### Option 1: Export the sources as they are

**Description**: `package.json` `exports` point at `src/*.ts`, `src/components/index.ts` and the
stylesheets; `files` ships `src`.

**Technical Characteristics**:
- Relative imports carry the `.ts` extension (`allowImportingTsExtensions`, since the scaffold
  `123a860`).
- `tsc` does not see `.astro` files (`src/env.d.ts`); `bun run typecheck` runs `astro check` on
  `src/` and on the example site.

**Advantages**:
- No build output to produce, version or keep in sync with the sources.

**Disadvantages**:
- "The loader therefore only runs inside Astro (or Vite)" (README *Architecture*).

**Risk Assessment**:
- Not recorded in the repository.

No other option (publishing compiled JavaScript) is recorded in the repository as evaluated.

## Decision

astro-gram is shipped as TypeScript and `.astro` sources through npm, without a build step.

## Consequences

### Positive

1. **What is tested is what ships**: `test/integration/packaged-build.test.ts` installs the
   `npm pack` tarball into a temporary consumer site (npm, Bun, pnpm) and builds it.

### Negative

1. **Astro or Vite required**: the modules cannot be imported from plain Node.

### Neutral

1. **Consumer toolchain floor**: the declared `astro` peer range and Node `engines` floor are
   tested in CI (`engines-floor`, `dependencies-floor` jobs).

## Decision Outcome

In place since the scaffold `123a860` (2026-12-05) and recorded in the README (*Architecture*)
and `CLAUDE.md` (*Constraints to keep*) from `b638671` and `df70cc1`.

## Related Decisions

- [ADR-0001: Ship an Astro Content Layer loader](0001-astro-content-layer-loader.md) - the loader is one of the shipped sources.
- [ADR-0006: Publish to npm with provenance from an isolated job](0006-isolated-npm-publication-with-provenance.md) - publishes the packed sources.

## Links

- [README *Architecture*](../../README.md#architecture) - the decision as stated.
- [`package.json`](../../package.json) - `exports` and `files`.

## More Information

- **Date:** 2026-12-05 (commit `123a860`, "chore: scaffold TypeScript package with Astro 7 and
  Vitest").
- **Source:** `package.json`, `tsconfig.json`, README *Architecture*, `CLAUDE.md`.
- **Related ADRs:** ADR-0001, ADR-0006.

## Audit

### 2026-12-07

**Status:** Compliant

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| `exports` point at sources, no build script | `package.json` | `exports`, `scripts` | compliant |

**Summary:** Checked the package manifest against the decision.

**Action Required:** None
