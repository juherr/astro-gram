---
title: "Ship an Astro Content Layer loader"
description: "astro-gram integrates with Astro as a Content Layer loader (gramLoader), used in a site's content collections, rather than as an Astro integration."
type: adr
category: architecture
tags:
  - astro
  - content-layer
  - loader
status: accepted
created: 2026-12-05
updated: 2026-12-07
author: Julien Herr
project: astro-gram
technologies:
  - astro
  - typescript
audience:
  - developers
  - contributors
related:
  - 0002-delegate-to-official-gram-packages.md
  - 0004-ship-sources-without-build-step.md
---

# ADR-0001: Ship an Astro Content Layer loader

## Status

Accepted

## Context

### Background and Problem Statement

astro-gram brings Gram recipes (`.gram` files) into Astro sites. Astro offers content
collections fed by loaders: an object loader receives `store`, `meta`, `logger`, `config`,
`parseData`, `generateDigest`, `renderMarkdown` and, in dev, `watcher`, and may store
`rendered: { html, metadata }` so that `render(entry)` works as for Markdown
(`docs/research.md` §2). No Astro content loader or component for Gram existed upstream
(`docs/research.md` §1, *Existing integrations*).

### Current Limitations

Not recorded in the repository.

## Decision Drivers

### Primary Decision Drivers

1. **Recipes as content collection entries**: the loader stores the compiled model as entry data
   and the official HTML as rendered content, so `render(entry)` works as for Markdown
   (`b40c307`, CHANGELOG 0.1.0 *Added*).

### Secondary Decision Drivers

1. **Astro's own loader as reference**: the built-in `glob()` loader was the reference for
   digests, `filePath`, deletion of stale entries and watcher handling (`docs/research.md` §2).

## Considered Options

### Option 1: An object loader for content collections (`gramLoader()`)

**Description**: `astro-gram/loader` exports `gramLoader()`, which a site passes to
`defineCollection()` in `content.config.ts` (README *Usage*).

**Technical Characteristics**:
- Globs recipes under `base`, compiles them, stores data, rendered HTML and a digest
  (`src/loader.ts`, README *Architecture*).
- In `astro dev`, uses `context.watcher` to recompile only affected recipes.

**Advantages**:
- Entries are ordinary collection entries: typed by a collection schema (`gramSchema`), cached by
  digest, rendered with `render(entry)`.

**Disadvantages**:
- Only `.gram` files on disk under `base` are a source (README *Limitations*).

**Risk Assessment**:
- Not recorded in the repository.

No other option (an Astro integration registered in `astro.config`, for instance) is recorded in
the repository; issue #92 names "loader versus integration" as a choice to document, not an
evaluation.

## Decision

astro-gram is an Astro Content Layer loader, `gramLoader()` from `astro-gram/loader`, plus
components and helpers a site imports. It registers no Astro integration.

## Consequences

### Positive

1. **Standard collection API**: sites query and render recipes with Astro's collection API, and
   Astro's content store caches unchanged entries.

### Negative

1. **One source**: recipes come only from `.gram` files on disk; another source would need a
   source interface (roadmap M4, #19).

### Neutral

1. **Site wiring stays explicit**: the site declares the collection itself in
   `content.config.ts`, and imports the stylesheets and components it uses.

## Decision Outcome

Implemented since `b40c307` (2026-12-05); the example site (`examples/basic`) and the
integration tests build through it, and `test/integration/packaged-build.test.ts` builds a
consumer site against the packed tarball.

## Related Decisions

- [ADR-0002: Delegate Gram processing to the official packages](0002-delegate-to-official-gram-packages.md) - what the loader runs.
- [ADR-0004: Ship TypeScript and Astro sources without a build step](0004-ship-sources-without-build-step.md) - the loader runs only inside Astro (or Vite).

## Links

- [README *Usage* and *Architecture*](../../README.md#architecture) - configuration and pipeline.
- [docs/research.md §2](../research.md#2-astro) - the Astro loader API.
- [Issue #92](https://github.com/juherr/astro-gram/issues/92) - this record.

## More Information

- **Date:** 2026-12-05 (commit `b40c307`, "feat: add the Gram content loader").
- **Source:** `src/loader.ts`, `package.json` `exports["./loader"]`, `docs/research.md` §2.
- **Related ADRs:** ADR-0002, ADR-0004.

## Audit

### 2026-12-07

**Status:** Compliant

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| `gramLoader()` is the loader entry point | `package.json`, `src/loader.ts` | `exports["./loader"]` | compliant |
| No Astro integration is exported | `package.json` | `exports` | compliant |

**Summary:** Checked the package entry points against the decision.

**Action Required:** None
