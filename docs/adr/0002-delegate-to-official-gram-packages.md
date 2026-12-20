---
title: "Delegate Gram processing to the official packages"
description: "Parsing, composition, compilation and rendering of Gram recipes stay in the official @gram-lang/* packages, called as the Gram CLI calls them; astro-gram keeps no domain logic or recipe model of its own."
type: adr
category: architecture
tags:
  - gram
  - domain-model
  - upstream
status: accepted
created: 2026-12-05
updated: 2026-12-12
author: Julien Herr
project: astro-gram
technologies:
  - gram
  - typescript
audience:
  - developers
  - contributors
related:
  - 0001-astro-content-layer-loader.md
  - 0003-official-renderer-and-native-components.md
  - 0005-gpl-with-output-exception-and-mit-stylesheets.md
---

# ADR-0002: Delegate Gram processing to the official packages

## Status

Accepted

## Context

### Background and Problem Statement

Gram publishes its parser, module loader, compiler, renderer and helpers as ESM packages
(`@gram-lang/parser`, `modules`, `kitchen`, `renderer`, `i18n`), which run in Node without
native dependencies (`docs/research.md` §1). astro-gram has to turn `.gram` files into data and
HTML at build time.

### Current Limitations

Not recorded in the repository.

## Decision Drivers

### Primary Decision Drivers

1. **Same results as Gram**: `compileGramFile()` calls the packages exactly as the Gram CLI does
   (`modules` to load and compose `@use` imports, `kitchen` to compile), README *Architecture*.

### Secondary Decision Drivers

1. **Upstream fixes over local workarounds**: gaps found in the packages are proposed upstream
   (`docs/roadmap.md`, *Upstream proposals (Gram)*; `docs/research.md` §5.3).

## Considered Options

### Option 1: Use the official pipeline and model as the only domain layer

**Description**: astro-gram stores the official compiled model and formats with Gram's own
helpers; it adds Astro wiring, diagnostics, structured data and markup.

**Technical Characteristics**:
- `src/compile.ts`: `loadModuleGraph`, `composeRecipe`, `finalizeComposed`, then `compile`.
- `src/loader.ts`: `rendered.html` from `@gram-lang/renderer`.
- `src/view.ts`: projects the compiled model; formatting stays in the `@gram-lang/*` helpers.

**Advantages**:
- No parser, scheduler or intermediate representation to maintain (`docs/research.md` §5.1).
- A Gram upgrade re-renders unchanged recipes, since the compiler and renderer versions are part
  of the input digest (`83621ab`).

**Disadvantages**:
- Upstream gaps surface in astro-gram until Gram fixes them, e.g. compound amounts in
  `recipeIngredient` (#70) and the proposals listed in `docs/roadmap.md`.

**Risk Assessment**:
- Not recorded in the repository.

No other option (a parser or model of astro-gram's own) is recorded in the repository as
evaluated. On licensing, `docs/research.md` §4 states that "the official compiler and renderer
are not replaced solely for licensing reasons".

## Decision

Parsing, composition, compilation and rendering stay in the official `@gram-lang/*` packages.
astro-gram keeps no domain logic and no intermediate recipe model of its own.

## Consequences

### Positive

1. **Fidelity**: a recipe compiles in astro-gram as with the Gram CLI.

### Negative

1. **Upstream dependency**: astro-gram's output depends on the published `@gram-lang/*`
   versions (floor `^1.6.2` in `package.json`) and their defects, tracked in #8 and the roadmap.

### Neutral

1. **Production dependencies are GPL**: the `@gram-lang/*` packages are GPL-3.0-or-later, which
   shapes astro-gram's license (ADR-0005).

## Decision Outcome

In place since the first loader commit `b40c307` (2026-12-05) and stated as a constraint in
`CLAUDE.md` (*Constraints to keep*) and the README (*Architecture*).

## Related Decisions

- [ADR-0001: Ship an Astro Content Layer loader](0001-astro-content-layer-loader.md) - the loader runs this pipeline.
- [ADR-0003: Offer the official renderer HTML and native components](0003-official-renderer-and-native-components.md) - both views read the official model.
- [ADR-0005: License under GPL-3.0-or-later with an output exception and MIT stylesheets](0005-gpl-with-output-exception-and-mit-stylesheets.md) - follows from these dependencies.

## Links

- [README *Architecture*](../../README.md#architecture) - the pipeline and its decisions.
- [docs/research.md §1 and §5](../research.md#5-recommendations) - upstream packages and recommendation 1.
- [docs/roadmap.md *Upstream proposals (Gram)*](../roadmap.md#upstream-proposals-gram) - gaps reported upstream.

## More Information

- **Date:** 2026-12-05 (commit `b40c307`, "feat: add the Gram content loader": "Compile each
  .gram file with the official pipeline").
- **Source:** `src/compile.ts`, `src/loader.ts`, `src/view.ts`, `docs/research.md` §5.1.
- **Related ADRs:** ADR-0001, ADR-0003, ADR-0005.

## Audit

### 2026-12-07

**Status:** Pending

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| No systematic audit of `src/` for local domain logic yet | `src/` | - | pending |

**Summary:** ADR recorded from existing documentation and commits; compliance of the whole
source tree not audited.

**Action Required:** Audit `src/` against the decision at the next review.

### 2026-12-12

**Status:** Pending

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| `@gram-lang/*` floor (*Consequences*: `^1.6.2`) | `package.json` | - | superseded: the floor is `^1.6.4`, the first Gram release whose packages ship their license files |
| No systematic audit of `src/` for local domain logic yet | `src/` | - | pending |

**Summary:** The floor named in *Consequences* is now `^1.6.4`; the decision is unchanged. The
source tree audit is still open.

**Action Required:** Audit `src/` against the decision at the next review.
