---
title: "License under GPL-3.0-or-later with an output exception and MIT stylesheets"
description: "astro-gram is GPL-3.0-or-later like Gram, with a GPLv3 Section 7 exception for the output it produces from recipes and the MIT License for its two stylesheets, following REUSE 3.3."
type: adr
category: licensing
tags:
  - license
  - gpl
  - reuse
status: accepted
created: 2026-12-06
updated: 2026-12-12
author: Julien Herr
project: astro-gram
technologies:
  - gram
  - reuse
audience:
  - developers
  - contributors
  - site-authors
related:
  - 0002-delegate-to-official-gram-packages.md
  - 0003-official-renderer-and-native-components.md
  - 0006-isolated-npm-publication-with-provenance.md
---

# ADR-0005: License under GPL-3.0-or-later with an output exception and MIT stylesheets

## Status

Accepted

## Context

### Background and Problem Statement

astro-gram imports the GPL-3.0-or-later `@gram-lang/*` packages at build time (ADR-0002). Under
the FSF's reading this forms a combined work, so astro-gram must be distributed under a
GPL-compatible license; sites built with it may also copy the renderer's markup and `gram.css`
(`docs/research.md` §4, which is not legal advice).

### Current Limitations

1. **Upstream exception not yet on npm**: Gram's own output exception and MIT stylesheets
   (Gram PR #416) apply from the release after 1.6.3; up to 1.6.3 the renderer's output and
   `gram.css` fall under the GPL alone (README *Third-party licenses and what a site
   redistributes*).

## Decision Drivers

### Primary Decision Drivers

1. **Consistency with Gram**: "consistent with its direct dependencies on the official Gram
   packages" (`docs/research.md` §4, *Decision (2026-12-06)*).
2. **Free use of generated sites and recipes**: "keep Gram's copyleft while letting generated
   sites and recipe content be distributed under terms their authors choose, commercial and
   proprietary included" (same paragraph).

### Secondary Decision Drivers

1. **Stylesheets bundled with a site's CSS**: the MIT stylesheets let sites serve, bundle or
   minify them without GPL obligations on the rest of the site (`LICENSE-EXCEPTIONS.md`).

## Considered Options

The options below are those listed in `docs/research.md` §4.

### Option 1: GPL-3.0-or-later (or AGPL-3.0) for astro-gram

**Description**: a GPL-compatible license for the combined work.

**Technical Characteristics**:
- `package.json` `"license": "GPL-3.0-or-later"`, root `LICENSE`, REUSE headers.

**Advantages**:
- Matches the license of the dependencies it imports.

**Disadvantages**:
- Without more, the renderer's markup and `gram.css` copied into built sites are GPL material.

**Risk Assessment**:
- Not recorded in the repository.

### Option 2: Ask upstream for a permissive license or an output exception

**Description**: proposed to Gram as [gram#413](https://git.gram-lang.org/gram-lang/gram/issues/413),
answered by Gram PR #416 (output exception, MIT stylesheets, no linking exception).

**Technical Characteristics**:
- Upstream terms; astro-gram's own code still needs its own license.

**Advantages**:
- Covers the renderer's output for the whole Gram ecosystem.

**Disadvantages**:
- Only effective from the Gram release after 1.6.3.

**Risk Assessment**:
- Not recorded in the repository.

### Option 3: Own components and CSS, depending only on the compiler packages

**Description**: listed in `docs/research.md` §4; the native components take this path for the
markup (ADR-0003).

**Technical Characteristics**:
- Still imports the GPL packages at build time.

**Advantages**:
- Less GPL material copied into built pages.

**Disadvantages**:
- "the combined-work analysis above is unchanged" (`docs/research.md` §4).

**Risk Assessment**:
- Not recorded in the repository.

## Decision

astro-gram is licensed GPL-3.0-or-later and follows REUSE 3.3 (SPDX headers, `REUSE.toml`,
`LICENSES/`; example recipes and test fixtures CC0-1.0). Following the model of Gram PR #416,
`LICENSE-EXCEPTIONS.md` adds a GPLv3 Section 7 exception for the output astro-gram produces from
`.gram` recipes (component and loader HTML, JSON-LD, stored entry data), and licenses
`src/styles.css` and `src/components.css` under MIT, with `/*! … */` notices the build keeps. The
package keeps `"license": "GPL-3.0-or-later"` and ships `LICENSE-EXCEPTIONS.md` and `LICENSE-MIT`.

This ADR records the policy as it stands; it does not change it.

## Consequences

### Positive

1. **Recipes and sites stay their authors'**: astro-gram claims no rights over them (README
   *Licensing*).

### Negative

1. **GPL dependencies remain**: the combined-work analysis is unchanged, and `@gram-lang/i18n` is
   not among the packages Gram's exception names (README, `docs/research.md` §4 *Addendum*).

### Neutral

1. **Release gate**: the package stays `"private": true` until the licensing checklist of #11 is
   ticked; that gate belongs to the release, not to this decision (ADR-0006).

## Decision Outcome

GPL-3.0-or-later and REUSE landed in `45b2c54` (#46, 2026-12-06, refs #1); the output exception
and MIT stylesheets in `5519664` (#52, 2026-12-06). CI checks REUSE compliance (`reuse` job),
and tests check the license headers and the shipped notices.

Open point, for the maintainer: the licensing checklist of #11 (Gram release carrying the
exception, dependency floor, package notices, scope of the `@gram-lang/i18n` exception) is still
open; this ADR does not decide it.

## Related Decisions

- [ADR-0002: Delegate Gram processing to the official packages](0002-delegate-to-official-gram-packages.md) - the GPL dependencies.
- [ADR-0003: Offer the official renderer HTML and native components](0003-official-renderer-and-native-components.md) - what each view copies into a site.
- [ADR-0006: Publish to npm with provenance from an isolated job](0006-isolated-npm-publication-with-provenance.md) - the publication lock tied to #11.

## Links

- [README *Licensing*](../../README.md#licensing) - license, exception and redistribution.
- [LICENSE-EXCEPTIONS.md](../../LICENSE-EXCEPTIONS.md) - the exception and the MIT stylesheets.
- [docs/research.md §4](../research.md#4-licensing-assessment) - assessment, decision and addendum.
- [Issue #1](https://github.com/juherr/astro-gram/issues/1) and [#11](https://github.com/juherr/astro-gram/issues/11) - decision and release gate.

## More Information

- **Date:** 2026-12-06 (commit `45b2c54`, "chore: license astro-gram under GPL-3.0-or-later and
  adopt REUSE (#46)"; then `5519664`, #52).
- **Source:** `docs/research.md` §4, `LICENSE-EXCEPTIONS.md`, `REUSE.toml`, `CONTRIBUTING.md`.
- **Related ADRs:** ADR-0002, ADR-0003, ADR-0006.

## Audit

### 2026-12-07

**Status:** Pending

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| REUSE compliance | all files | - | `uvx reuse lint` passes |
| #11 licensing checklist | - | - | open |

**Summary:** The repository follows the recorded policy; the release licensing checklist is open.

**Action Required:** Tick the #11 licensing checklist before the first public release.

### 2026-12-12

**Status:** Pending

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| Upstream exception on npm (*Current Limitations* 1) | `package.json` | - | resolved: Gram 1.6.4 ships `LICENSE`, `LICENSE-EXCEPTIONS.md` (naming `@gram-lang/i18n` too) and the renderer's `LICENSE-MIT`; the `@gram-lang/*` floor is `^1.6.4` |
| #11 licensing checklist | - | - | open |

**Summary:** The limitation that the upstream exception was not yet published no longer holds:
every `@gram-lang/*` version astro-gram accepts carries it. The release checklist is still open.

**Action Required:** Tick the #11 licensing checklist before the first public release.
