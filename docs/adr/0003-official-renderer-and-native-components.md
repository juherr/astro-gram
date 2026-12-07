---
title: "Offer the official renderer HTML and native components"
description: "astro-gram ships two views: the official @gram-lang/renderer HTML (rendered.html, GramRecipe) and native Astro components that build their own markup from the compiled model."
type: adr
category: architecture
tags:
  - components
  - rendering
  - astro
status: accepted
created: 2026-12-05
updated: 2026-12-07
author: Julien Herr
project: astro-gram
technologies:
  - astro
  - gram
audience:
  - developers
  - contributors
related:
  - 0002-delegate-to-official-gram-packages.md
  - 0005-gpl-with-output-exception-and-mit-stylesheets.md
---

# ADR-0003: Offer the official renderer HTML and native components

## Status

Accepted

## Context

### Background and Problem Statement

`@gram-lang/renderer` turns a compiled recipe into complete HTML, styled by `gram.css`. A site may
also want to lay a recipe out and style it itself. The research recommended to "treat the
official HTML renderer as the M0 view, and grow native Astro components (M2) only where
customization, accessibility or a license constraint calls for them" (`docs/research.md` §5.2).

### Current Limitations

1. **Renderer markup**: its accessibility findings (heading levels, nested interactive content,
   tooltips) are upstream proposals (`docs/roadmap.md`, *Upstream proposals (Gram)*).
2. **Copied assets**: its markup templates, icons and `gram.css` are copied into every built site
   that uses it (`docs/research.md` §4).

## Decision Drivers

### Primary Decision Drivers

1. **Customization**: a site lays the recipe out and styles it itself (README *Native
   components*).
2. **Accessibility**: the default view's known findings are the renderer's (README *Known findings
   of the default view*).
3. **License constraint**: a page built only with native components carries none of the
   renderer's markup templates, icons or `gram.css` (`docs/research.md` §4).

### Secondary Decision Drivers

Not recorded in the repository.

## Considered Options

### Option 1: Official renderer HTML only

**Description**: store `toHTML` output as `rendered.html` and show it with `GramRecipe` or
`render(entry)`.

**Technical Characteristics**:
- `GramRecipe` inserts the renderer's HTML with `set:html` (README *Trust boundary*).

**Advantages**:
- The official view, with no markup of astro-gram's own.

**Disadvantages**:
- Customization, accessibility and copied assets as described above.

**Risk Assessment**:
- Not recorded in the repository.

### Option 2: astro-gram's own components and CSS, depending only on the compiler packages

**Description**: one of the three licensing options listed in `docs/research.md` §4.

**Technical Characteristics**:
- `GramMetrics`, `GramIngredients` and `GramSteps` project the compiled model through
  `src/view.ts`; Gram's helpers format the text, astro-gram writes the markup (no `set:html`).

**Advantages**:
- Markup, styling and accessibility under astro-gram's control; no renderer assets on the page.

**Disadvantages**:
- Still imports GPL packages at build time; only what is copied into built sites shrinks
  (`docs/research.md` §4).

**Risk Assessment**:
- Not recorded in the repository.

## Decision

astro-gram offers both views. The loader stores the official HTML (`rendered.html`), shown by
`GramRecipe` and `render(entry)`; the native components `GramMetrics`, `GramIngredients` and
`GramSteps` build their own static markup from the compiled model, unstyled unless the site imports
`astro-gram/components.css`. Both views read the same official model (ADR-0002).

## Consequences

### Positive

1. **Choice per page**: `gram.css` reaches only the pages that import `astro-gram/styles.css`
   (#57, `docs/research.md` §4).

### Negative

1. **Two views to keep consistent**: one theming API bridges both (`--astro-gram-*` properties,
   README *Theming*), and each view has its own print rules (roadmap M2).

### Neutral

1. **Accessibility audits cover both**: axe-core and html-validate run on each native component
   and on every built example page, with the renderer's known findings allow-listed (roadmap M2,
   #13).

## Decision Outcome

`GramRecipe` landed in `71692ed` (2026-12-05), the research recommendation in `b638671`
(2026-12-05), and the native components in `60ba0fe`, `4066e6a` (2026-12-05) and the M2 work
of #12.

## Related Decisions

- [ADR-0002: Delegate Gram processing to the official packages](0002-delegate-to-official-gram-packages.md) - both views read the official model and helpers.
- [ADR-0005: License under GPL-3.0-or-later with an output exception and MIT stylesheets](0005-gpl-with-output-exception-and-mit-stylesheets.md) - what each view copies into a site.

## Links

- [README *Native components* and *Accessibility*](../../README.md#native-components) - usage and audits.
- [docs/research.md §4 and §5](../research.md#4-licensing-assessment) - options and recommendation 2.
- [Issue #12](https://github.com/juherr/astro-gram/issues/12) - native components.

## More Information

- **Date:** 2026-12-05 (commits `71692ed`, `b638671`, `60ba0fe`).
- **Source:** `src/components/`, `src/view.ts`, `src/loader.ts`, `docs/research.md` §4-§5.
- **Related ADRs:** ADR-0002, ADR-0005.

## Audit

### 2026-12-07

**Status:** Pending

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| Not audited beyond the existing component and accessibility tests | `test/components/` | - | pending |

**Summary:** ADR recorded from existing documentation and commits.

**Action Required:** Audit at the next review of the components.
