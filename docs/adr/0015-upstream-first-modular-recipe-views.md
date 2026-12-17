---
title: "Keep Gram upstream first and compose modular recipe views in one package"
description: "Gram owns the recipe semantics and their formatting, astro-gram stays the Astro adapter with independent entry points in one package, the step projection stays in the adapter until Gram's format 2, and no client code ships until bundle and licensing conditions are met."
type: adr
category: architecture
tags:
  - components
  - rendering
  - views
  - upstream
status: proposed
created: 2026-12-17
updated: 2026-12-17
author: Julien Herr
project: astro-gram
technologies:
  - astro
  - gram
audience:
  - developers
  - maintainers
related:
  - 0002-delegate-to-official-gram-packages.md
  - 0003-official-renderer-and-native-components.md
  - 0004-ship-sources-without-build-step.md
  - 0005-gpl-with-output-exception-and-mit-stylesheets.md
---

# ADR-0015: Keep Gram upstream first and compose modular recipe views in one package

## Status

Proposed. Needs the maintainer's approval (#143). It refines ADR-0002 and ADR-0003 and
supersedes neither.

## Context

### Background and Problem Statement

The roadmap plans views from reading to cooking and planning: view presets (#144), serving
adjustment (#15), shopping list copy and checklists (#16), timers (#17), timeline and run sheet
(#20), cooking mode and aggregated shopping lists (#22), with a shared interaction state
(#145). The agreed direction, recorded in #143, is Gram upstream first, astro-gram as a modular
Astro integration, and Carnet de Saveurs as the real-world showcase. Before any of these views is
built, #143 asks who owns what, which boundaries the package keeps, and what client code may
ship; #180 asked for cross-consumer evidence first, recorded in
`spikes/presentation-primitives/` (its README holds the matrix, the dispositions and the
recorded runs at Gram 1.6.4, 1.7.0 and 1.7.1).

Gram's packages already cover most of the planned semantics. The inventory against the
declared range (`^1.6.4`, lockfile 1.7.0, latest 1.7.1):

| Capability | Gram API | Since |
|---|---|---|
| Compilation, composition of `@use` | `kitchen.compile`, `modules.loadModuleGraph`, `composeRecipe` | ≤ 1.6.4 |
| Default view HTML, Markdown, text, print | `renderer.toHTML`, `toMarkdown`, `toText`, `toPrintHTML`, `prepareViews` + `render('recipe' \| 'runSheet')` | ≤ 1.6.4 |
| Formatting of amounts, times, temperatures | `formatUsageQuantity`, `formatTimerDuration`, `formatDuration`, `formatTemperature`, `joinStepTokens`, `formatElement` | ≤ 1.6.4 |
| Token kinds | `kitchen.tokenKind`, `isUsage` | 1.7.0 |
| Stable mention ids | `usageId`, `usageIds` (`_usageId*` deprecated, removed in 2.0) | 1.7.0 |
| Scaling | `kitchen.resolveScaleFactor`, `applyScale`, `scaleAst` | ≤ 1.6.4 |
| Schedule, run sheet, timeline | `scheduler.runSheet`, `layout`, `renderer.runSheetToHTML`, `toGanttHTML`, `attachGanttInteractivity` | ≤ 1.6.4 |
| Mise en place, what to take out | `kitchen.computeMiseEnPlace`, `renderer.visitKit`, `sectionSteps`, `sectionProgram` | ≤ 1.6.4 |
| Shopping list, section aggregation | `shopping_list`, `aggregateSectionIngredients` (optional only when every mention is) | ≤ 1.6.4 |
| UI strings | `i18n.getDictionary` (no `makes` label: gram#407) | ≤ 1.6.4 |
| Schema.org `Recipe` | none yet (gram#7, planned in the renderer; astro-gram #178) | — |
| A clean, typed JSON contract | format 2 (gram#535): `kind` on every token, ids for sections, steps and mentions, names once in the registry, whitespace as written | 1.8 opt-in, 2.0 default |

### Current Limitations

1. **Hand-written projections**: `src/view.ts` classifies tokens, resolves names and rebuilds
   spacing from Gram's model; gram-quarto and Amstram do the same with their own rules. The
   spike found one real gap in astro-gram (an ingredient sharing its id with a piece of
   cookware is shown as cookware), fixed by `tokenKind` from 1.7.0, and more in the other two.
2. **Format 1 is moving**: Gram's own RFC (gram#535) replaces the inputs these projections are
   built on, so a shared projection written today would be rewritten within two minor releases.
3. **Client code has no cleared path**: one Gram formatting or scaling function weighs about
   50 KiB gzip in a browser bundle (`results/bundle.md`), and the output exceptions of Gram
   and astro-gram cover what they produce, not their JavaScript shipped to a browser.

## Decision Drivers

### Primary Decision Drivers

1. **ADR-0002**: Gram processing stays in the official packages; no parallel parser, scaler,
   scheduler or recipe model.
2. **Static first**: every default works without JavaScript; options never impose a client
   framework (#143).
3. **Several recipes and instances per page**, accessible and localized output (#143, #145).
4. **Ecosystem libraries over hand-written generic code** (the maintainer's standing
   preference): a primitive Gram has, or will have, is not rewritten here.

### Secondary Decision Drivers

1. **ADR-0004**: one package shipped as sources, no build step, no workspace to publish.
2. **No new gate for 0.1.0** (#143, #11).
3. **Licensing (ADR-0005)**: what reaches a reader's browser must be licensed for it.

## Considered Options

### Option 1: Upstream first, one package with independent entry points, projection kept in the adapter

**Description**: Gram owns the semantics and their formatting; astro-gram keeps its pure
projections in `src/view.ts`, composes views from its components, and adds client controllers
only as opt-in entry points once their conditions hold.

**Technical Characteristics**:
- the projection is already portable: no DOM, no Astro, only `@gram-lang/*` at run time
  (spike, finding 8);
- temporary adapters are listed with their removal criteria (Decision 5).

**Advantages**:
- follows ADR-0002; nothing to rewrite when format 2 lands, beyond the adapter itself;
- one package, one release, one license.

**Disadvantages**:
- gram-quarto and Amstram get no shared code from astro-gram; they get upstream fixes instead.

**Risk Assessment**:
- **Technical Risk**: Low. The projection is tested and matches Gram's numbering and text.
- **Schedule Risk**: Low. No extraction work before the views.
- **Ecosystem Risk**: Medium. Depends on Gram's format 2 schedule (1.8 to 2.0).

### Option 2: Extract a framework-neutral presentation package now

**Description**: move `stepSections`, `ingredientGroups`, `metricsView` and their helpers into a
package that Astro, Quarto and Amstram would all import.

**Advantages**:
- one projection for three consumers.

**Disadvantages**:
- its inputs are format 1, which gram#535 replaces; the package would follow Gram's churn;
- neither third-party consumer depends on astro-gram, and both differ by layout choices
  (action columns, run sheet lines) more than by primitives;
- a second package to publish, against ADR-0004's single package.

**Disqualifying Factor**: premature: the primitives belong in Gram, and Gram is shipping them.

**Risk Assessment**:
- **Technical Risk**: Medium. A model of our own between Gram and the views.
- **Schedule Risk**: High. Rewritten for format 2.
- **Ecosystem Risk**: High. No committed second consumer.

### Option 3: Propose a structured step-parts API to Gram now

**Description**: ask the renderer for a data version of `formatElement`.

**Advantages**:
- the projection would leave astro-gram.

**Disadvantages**:
- gram#535 already makes step content that data; a parallel API would compete with it.

**Disqualifying Factor**: superseded upstream by format 2; feedback goes to gram#535 instead.

**Risk Assessment**:
- **Technical Risk**: Low.
- **Schedule Risk**: Medium.
- **Ecosystem Risk**: Medium. Duplicates an open RFC.

### Option 4: Client controllers that run Gram's functions in the browser

**Description**: #15 and #17 import `applyScale`, `formatUsageQuantity` and
`formatTimerDuration` client-side.

**Advantages**:
- exact Gram semantics at any serving count.

**Disadvantages**:
- about 50 KiB gzip per function family (`results/bundle.md`);
- conveys GPL-3.0-or-later JavaScript to every reader, which the output exceptions do not
  cover.

**Disqualifying Factor**: not before the licensing and bundle conditions of Decision 4 are met.

**Risk Assessment**:
- **Technical Risk**: Low.
- **Schedule Risk**: Low.
- **Ecosystem Risk**: High. Licensing obligations on the sites that use it.

## Decision

1. **Ownership.**

   | Layer | Owns |
   |---|---|
   | Gram (`@gram-lang/*`) | the recipe's semantics and their formatting: compilation, composition, scaling, schedule, mise en place, aggregation, token kinds, UI strings, the default and run sheet views, and the Schema.org `Recipe` once gram#7 ships (#178) |
   | astro-gram | the Astro adapter: the loader and resource resolution (images, confinement, ADR-0014), instance ids and anchors (`componentIdPrefix`, `stepOrdinals`, `stepDomId`), the native components' markup, optional CSS, view compositions (#144) and, later, opt-in client controllers |
   | the site | editorial and publication data, which views a page shows and how it lays them out |

2. **Capability matrix.** Each roadmap feature is classified before it is built:

   | Feature | Already available in Gram | Upstream gap | Astro integration | Consumer composition |
   |---|---|---|---|---|
   | View presets (#144) | components' inputs | — | compositions of `GramIngredients`, `GramSteps`, `GramMetrics`, slots, labels | which preset a page uses |
   | Serving adjustment (#15) | `resolveScaleFactor`, `applyScale`, `formatUsageQuantity` | a browser-sized entry point, or a license for client use | build-time variants on static markup; a controller only under Decision 4 | the serving choices offered |
   | Copy and checklists (#16) | `shopping_list`, `aggregateSectionIngredients` | gram#402 (copy button) | static checklist markup; state under #145 | persistence |
   | Timers (#17) | timer tokens (`minutes`, `isPassive`, `name`), `formatTimerDuration` | — | static `<time>` markup; a controller under Decision 4 | — |
   | Timeline and run sheet (#20) | `runSheet`, `runSheetToHTML`, `toGanttHTML` | gram#406 (estimated durations) | the run sheet's HTML or a native view of `RunSheetModel` | serving time |
   | Cooking mode, aggregated lists (#22) | `sectionSteps`, `visitKit`, `shopping_list` | multi-recipe aggregation (gram#13) | step-by-step markup; state under #145 | meal planning stays out (#22) |
   | Structured data | — | gram#7 | `GramJsonLd`, anchors, image URLs | publication data |

   A gap is filed upstream only after checking Gram's existing issues, tracked through #8.

3. **One package, independent entry points.** astro-gram stays one package (ADR-0004). Static
   primitives stay in `src/view.ts`, pure: no DOM, no Astro type at run time, only
   `@gram-lang/*` and astro-gram's own modules. View compositions are Astro components over the
   same projection and the same compiled input, with no second data model. Styles stay optional
   CSS in `@layer astro-gram`, themed through `--astro-gram-*`. Client controllers, when they
   come, are separate opt-in entry points that enhance the static markup through data
   attributes, with no framework and no global store; their state is #145's. A separate
   package is extracted only when all of these hold: Gram's format 2 is frozen (2.0), a second
   maintained consumer commits to depend on it, and Gram has declined the primitive.

4. **Client code.** None ships until the maintainer records, in a new ADR, (a) the license of
   astro-gram's own client code (the output exception of ADR-0005 does not cover it) and
   (b) how Gram's JavaScript may reach a browser: Gram's answer to an upstream question,
   build-time precomputation that ships only Gram's output, or the sites accepting
   GPL-3.0-or-later client bundles. A controller's bundle cost is measured with
   `spikes/presentation-primitives/bundle.ts` before it ships.

5. **Temporary adapters and their removal criteria.**

   | Adapter | Removed when |
   |---|---|
   | `kindOf` in `src/view.ts` | the floor reaches 1.7.0: `tokenKind(token, section)` (fixes the `@pan` / `#pan` case) |
   | `src/optional.ts` | #151: Gram's `modifiers`, which agree on every fixture at 1.6.4 and 1.7.x |
   | `trimBeforeComments`, `hasSpaceAfter` | format 2 keeps whitespace as written (2.0); gram#436 meanwhile |
   | `fallbackMetricLabels.makes` | gram#407 ships a `makes` label (`cookTime` stays: `cook_time` is astro-gram's key) |
   | `recipeToJsonLd`'s Recipe building | #178, once gram#7 ships |
   | `stepSections` on format 1 | the renderer reads format 2 (1.9): rebase the projection on it |

6. **Contracts.** Every view takes the recipe and `lang` explicitly (`resolveLang`), gets its
   ids from `componentIdPrefix` per page render, and keeps one numbering of steps
   (`stepOrdinals`) shared with the structured data, so several recipes and instances never
   collide. The implementation issues (#15 to #17, #20, #22, #144, #145) are scoped against
   this record; none of it is a gate of 0.1.0.

## Consequences

### Positive

1. **No model of our own grows**: the adapter shrinks as Gram ships, with a criterion per piece.
2. **Static output stays the default**, and the roadmap views have a place to go before code.
3. **Third-party evidence is reusable**: the spike's fixtures feed upstream reports and #8.

### Negative

1. **#15 and #17 wait** for the client-code decision, or start as build-time variants. The
   decision is the maintainer's; Decision 4 lists the choices.
2. **Format 2 may slip**: the adapter then keeps format 1 longer, already tested.

### Neutral

1. **gram-quarto and Amstram** are not changed; their gaps (spike findings 6 and 7) may be
   reported to them by the maintainer.

## Decision Outcome

Measured by the spike: step numbers and anchors match Gram's and the structured data on every
fixture, the optional flags agree at the floor and the latest Gram, and the one kind mismatch
has an upstream fix. Each later feature names its row of the matrix and its entry point before
it is built.

## Related Decisions

- [ADR-0002: Delegate Gram processing to the official packages](0002-delegate-to-official-gram-packages.md) - this record applies it to views
- [ADR-0003: Offer the official renderer HTML and native components](0003-official-renderer-and-native-components.md) - the two views this record composes
- [ADR-0004: Ship TypeScript and Astro sources without a build step](0004-ship-sources-without-build-step.md) - why one package
- [ADR-0005: License under GPL-3.0-or-later with an output exception and MIT stylesheets](0005-gpl-with-output-exception-and-mit-stylesheets.md) - what client code would need

## Links

- [#143](https://github.com/juherr/astro-gram/issues/143) - the architecture decision
- [#180](https://github.com/juherr/astro-gram/issues/180) - the spike
- [gram#535](https://git.gram-lang.org/gram-lang/gram/issues/535) - format 2 RFC
- [gram#7](https://git.gram-lang.org/gram-lang/gram/issues/7) - Schema.org export
- [gram#407](https://git.gram-lang.org/gram-lang/gram/issues/407) - `makes` label
- [gram#436](https://git.gram-lang.org/gram-lang/gram/issues/436) - spacing after elements

## More Information

- **Date:** 2026-12-17
- **Source:** `spikes/presentation-primitives/` (README, `results/`), issues #143 and #180
- **Related ADRs:** 0002, 0003, 0004, 0005

## Audit

### 2026-12-17

**Status:** Pending

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| Spike recorded at Gram 1.6.4, 1.7.0, 1.7.1 | spikes/presentation-primitives/results/ | - | pending |
| `kindOf` shows `@pan{1}` beside `#pan` as cookware | src/view.ts | - | pending |

**Summary:** Proposed for #143 with the evidence of #180.

**Action Required:** Approve or amend; then scope #15 to #17, #20, #22, #144 and #145 against it.
