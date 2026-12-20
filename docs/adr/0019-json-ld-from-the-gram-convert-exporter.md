---
title: "Build the JSON-LD with gram-convert's Schema.org exporter"
description: "recipeToJsonLd delegates the Schema.org mapping to @gram-convert/export-schema-org; astro-gram keeps its API, error codes, serialization and Astro context. A zoneless frontmatter date-time leaves the JSON-LD, with a build warning."
type: adr
category: architecture
tags:
  - json-ld
  - dependencies
  - licensing
status: accepted
created: 2026-12-20
updated: 2026-12-20
author: Julien Herr
project: astro-gram
technologies:
  - schema-org
  - npm
audience:
  - developers
  - maintainers
related:
  - 0002-delegate-to-official-gram-packages.md
  - 0005-gpl-with-output-exception-and-mit-stylesheets.md
  - 0015-upstream-first-modular-recipe-views.md
---

# ADR-0019: Build the JSON-LD with gram-convert's Schema.org exporter

## Status

Accepted by the maintainer on 2026-12-20, in the review of #221 (#220).

## Context

### Background and Problem Statement

`src/json-ld.ts` held a Schema.org `Recipe` mapping of the compiled Gram model: ingredients,
instructions, sections, durations, dates and metadata precedence. The same mapping was ported to
gram-convert (`@gram-convert/export-schema-org`, from astro-gram 567f1d7) so that a tool outside
Astro can publish it, and gram-convert's #110 measured its parity with astro-gram at a15b8b6 on 51
recipes in six option modes (`docs/schema-org-parity.md` in gram-convert). The package was
published on npm as `0.1.0-next.0`, with provenance (gram-convert #112). Keeping both copies means
fixing every mapping bug twice.

### Current Limitations

1. **Two copies of one mapping**: astro-gram and gram-convert map the same compiled model to the
   same Schema.org output, by code that can drift.
2. **Two differences measured**: a cookware item sharing an id with an ingredient is named from the
   ingredient registry by astro-gram's JSON-LD (`pan`), from the cookware registry by the exporter
   and by astro-gram's own `GramSteps` (`Pan`); a frontmatter date-time without `Z` or an offset is
   published by astro-gram and left out, as a loss, by the exporter.

## Decision Drivers

### Primary Decision Drivers

1. **One mapping**: a Schema.org fix lands once, where a non-Astro tool also uses it.
2. **Unchanged public API**: `recipeToJsonLd`, `serializeJsonLd`, `richResultGaps`,
   `durationIssues`, their options and their `ASTRO_GRAM_*` error codes stay (#220).

### Secondary Decision Drivers

1. **Astro context stays local**: the step anchors of `GramSteps` (`stepIdPrefix`), the images
   Astro resolves and the loader's default language are astro-gram's, not the exporter's.

## Considered Options

### Option 1: Delegate the mapping to `@gram-convert/export-schema-org`

**Description**: `recipeToJsonLd` builds the exporter's options from its own, calls
`exportSchemaOrgRecipe` and maps its errors to astro-gram's.

**Technical Characteristics**:
- A runtime dependency, `^0.1.0-next.0` until gram-convert #114 releases `0.1.0`, installed from
  npm (no workspace link).
- `stepIdPrefix` and `url` become the exporter's `stepUrl` (same anchors as `GramSteps`); the
  loader's `astroGram.lang` becomes its `locale`; `durations: 'computed'` its
  `computedDurations`.
- `SchemaOrgOptionError` is rethrown as `ASTRO_GRAM_INVALID_DATE` or
  `ASTRO_GRAM_INVALID_STEP_URL`, same message prefixes; a `failed` export (a Gram helper that
  threw on the model) as a `GramRenderError` naming `exportSchemaOrgRecipe`.

**Advantages**:
- One mapping, whose parity with astro-gram's is measured and kept by gram-convert's tests.

**Disadvantages**:
- A pre-release dependency, and a second project in the release path of the JSON-LD.

**Risk Assessment**:
- **Technical Risk**: Low. Parity measured on 51 recipes; the existing contract, component and
  integration tests run unchanged but for the two reviewed differences.
- **Schedule Risk**: Low. A fix needs a gram-convert release first.
- **Ecosystem Risk**: Low. Same maintainer, same Gram floor (`^1.7.1`), provenance on npm.

### Option 2: Keep astro-gram's own mapping

**Description**: Leave `src/json-ld.ts` as it is; gram-convert keeps its port.

**Advantages**:
- No new dependency.

**Disadvantages**:
- Two copies to keep in step, which M6 of gram-convert set out to remove.

**Risk Assessment**:
- **Technical Risk**: Medium. The copies drift (two differences already).

## Decision

Option 1. astro-gram builds its JSON-LD with `@gram-convert/export-schema-org` and keeps local:
`serializeJsonLd`, `richResultGaps`, `durationIssues` (on astro-gram's `meta.ts`), the
`stepIdPrefix` bridge, image resolution in `GramJsonLd` and the error codes.

The two differences are taken from the exporter:

- A cookware item sharing an id with an ingredient is named from the cookware registry, as
  `GramSteps` shows it.
- A frontmatter `published` or `updated` date-time without `Z` or an offset names no instant and
  leaves the JSON-LD (maintainer's decision on #220, 2026-12-20). `dateIssues()` lists such
  dates, `GramJsonLd` warns about each at build with the entry id, and the changelog states it. A
  date option without a zone throws `ASTRO_GRAM_INVALID_DATE`, as any other invalid date option.

Output terms: the exporter is GPL-3.0-or-later with no output exception (gram-convert ADR-0002).
What it writes, besides the recipe's own content, is Schema.org vocabulary, separators and Gram's
labels and quantities; it copies no text of its own, and gram-convert claims no rights over that
output (its ADR-0002, *Generated output*). ADR-0005's exception covers what astro-gram itself
copies; `LICENSE-EXCEPTIONS.md` states that the JSON-LD's other parts come from Gram and from the
exporter, under their own terms.

## Consequences

### Positive

1. **One Schema.org mapping**: fixes land in gram-convert and reach astro-gram through a release.

### Negative

1. **Zoneless date-times leave the JSON-LD**: a site with such dates loses `datePublished` or
   `dateModified` until it adds a zone; the build warning names each recipe.
2. **Pre-release dependency**: `^0.1.0-next.0` until gram-convert #114; switching to `^0.1.0` is a
   follow-up of #220.

### Neutral

1. **`meta.ts` unchanged**: `recipeMetadata()` still reads a zoneless date-time as `published`;
   only the JSON-LD leaves it out.

## Decision Outcome

`src/json-ld.ts` no longer reads the compiled model's ingredients, steps or durations itself. The
existing JSON-LD tests pass with the two reviewed differences; a fixture site
(`test/fixtures/dates-site/`) checks the dates on built pages.

## Related Decisions

- [ADR-0002: Delegate Gram processing to the official packages](0002-delegate-to-official-gram-packages.md) - the exporter calls the same `@gram-lang/*` packages.
- [ADR-0005: GPL-3.0-or-later with a Section 7 output exception and MIT stylesheets](0005-gpl-with-output-exception-and-mit-stylesheets.md) - its exception covers astro-gram's own copied text only.
- [ADR-0015: Keep Gram upstream first and compose modular recipe views in one package](0015-upstream-first-modular-recipe-views.md) - astro-gram stays the Astro adapter.

## Links

- [astro-gram #220](https://github.com/juherr/astro-gram/issues/220) - the switch and the date decision.
- [gram-convert docs/schema-org-parity.md](https://github.com/juherr/gram-convert/blob/main/docs/schema-org-parity.md) - the parity audit.
- [@gram-convert/export-schema-org on npm](https://www.npmjs.com/package/@gram-convert/export-schema-org) - the published package.

## More Information

- **Date:** 2026-12-20
- **Source:** #220
- **Related ADRs:** 0002, 0005, 0015

## Audit

### 2026-12-20

**Status:** Compliant

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| The mapping is the exporter's, the Astro context and error codes stay local | `src/json-ld.ts` | `recipeToJsonLd` | compliant |
| Zoneless frontmatter dates listed and warned about | `src/json-ld.ts`, `src/components/GramJsonLd.astro` | `dateIssues`, warning loop | compliant |
| Dates on built pages | `test/integration/json-ld-dates.test.ts` | all | compliant |

**Summary:** Implemented in #221 and accepted in its review. The move to the stable exporter (`^0.1.0`) stays open in #220.

**Action Required:** Switch to `^0.1.0` once gram-convert #114 is released.
