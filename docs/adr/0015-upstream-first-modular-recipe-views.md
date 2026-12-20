---
title: "Keep Gram upstream first and compose modular recipe views in one package"
description: "Gram owns the recipe semantics and their formatting, astro-gram stays the Astro adapter with independent entry points in one package, nothing is extracted without evidence of a shared need, identities are kept distinct, and client code is split by whether it runs Gram in the browser."
type: adr
category: architecture
tags:
  - components
  - rendering
  - views
  - upstream
status: accepted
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

Accepted by the maintainer on 2026-12-17 (#143, after the review of PR #186). It refines
ADR-0002 and ADR-0003 and supersedes neither.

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
| A clean, typed JSON contract | format 2 (gram#535): `kind` on every token, ids for sections, steps and mentions, names once in the registry, whitespace as written | proposed (RFC): 1.8 opt-in, 2.0 default |

### Current Limitations

1. **Hand-written projections**: `src/view.ts` classifies tokens, resolves names and rebuilds
   spacing from Gram's model; gram-quarto and Amstram do the same with their own rules. The
   spike found one real gap in astro-gram (an ingredient sharing its id with a piece of
   cookware is shown as cookware), fixed by `tokenKind` from 1.7.0, and more in the other two.
2. **Format 1 may change**: Gram's RFC gram#535 proposes a format 2 (1.8 opt-in, 2.0 default),
   which would provide kinds, ids and names as data. It is an anticipated upstream evolution,
   not a delivered schedule, and it is a factor in this record, not a prerequisite.
3. **Client code that runs Gram has no cleared path**: an isolated build of one Gram formatting
   or scaling function is about 50 KiB gzip (three together 69.2 KiB, `results/bundle.md`), and
   the output exceptions of Gram and astro-gram cover what they produce, not their JavaScript.
   Client code that only enhances Gram's build-time output has neither constraint.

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
- **Ecosystem Risk**: Low. Format 2 would shrink the adapter if it ships; nothing waits on it.

### Option 2: Extract a framework-neutral presentation package now

**Description**: move `stepSections`, `ingredientGroups`, `metricsView` and their helpers into a
package that Astro, Quarto and Amstram would all import.

**Advantages**:
- one projection for three consumers.

**Disadvantages**:
- no evidenced need from several maintained consumers: neither third-party consumer depends
  on astro-gram, and both differ by layout choices (action columns, run sheet lines) more than
  by primitives;
- most candidates belong in Gram, which already ships several of them (spike dispositions);
- a second package to publish, against ADR-0004's single package.

**Disqualifying Factor**: premature: the extraction criteria of Decision 3 are not met.

**Risk Assessment**:
- **Technical Risk**: Medium. A model of our own between Gram and the views.
- **Schedule Risk**: Medium. Its contract would follow Gram's model as it evolves.
- **Ecosystem Risk**: High. No committed second consumer.

### Option 3: Propose a structured step-parts API to Gram now

**Description**: ask the renderer for a data version of `formatElement`.

**Advantages**:
- the projection would leave astro-gram.

**Disadvantages**:
- gram#535 proposes step content as that data; a parallel API would compete with it.

**Disqualifying Factor**: an open upstream RFC covers it; feedback goes to gram#535 instead.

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
- about 50 KiB gzip for one function family built alone, 69.2 KiB for scaling, amounts and timers together (`results/bundle.md`; signals, not page increments);
- conveys GPL-3.0-or-later JavaScript to every reader, which the output exceptions do not
  cover.

**Disqualifying Factor**: not before the conditions of Decision 4 for Gram runtime code are met.
Controllers that do not import Gram are not concerned (Decision 4).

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
   come, are separate opt-in entry points that enhance the static markup, with no framework and
   no global store; their state is #145's. A primitive is extracted into a package of its own
   only on concrete evidence of all of these:

   - an evidenced need from several maintained consumers;
   - a well-defined, generic responsibility with a sufficiently stable contract;
   - a primitive that does not belong in Gram, or that Gram has declined.

   Gram's format 2 is a relevant factor in that assessment (it may provide the primitive, or
   change its inputs), not a prerequisite of it. Nothing is extracted by this record.

4. **Client code, by what it runs.** Three cases, decided separately:

   | Case | Examples | Condition before it ships |
   |---|---|---|
   | Static HTML and structured data computed by Gram at build time | the native components, `GramJsonLd`, static serving variants | none beyond today's rules; a static variant names the serving choices it supports |
   | Generic opt-in controllers over that output, with no Gram import | copying a rendered list, checkboxes, step navigation and progress, a countdown over a duration Gram computed | an ADR on their license: a permissive license can be evaluated for independently written code where the project holds the rights |
   | Code that runs Gram in the browser | dynamic scaling, replanning | the upstream terms and the obligations of conveying a combined work, recorded in a licensing ADR |

   A controller never becomes a second culinary model or a duplicated scaler: a timer keeps
   Gram's durations and their ambiguity (ranges, estimates) as Gram computed them, and only the
   controls are the controller's. The licensing ADR records the notices and source obligations
   that apply and a validated dependency boundary; it tells a combined work (GPLv3 section 5)
   from separate works on one page or in one aggregate, and does not assume that loading a GPL
   bundle puts a whole site under the GPL. This is not a legal opinion. A controller's bundle
   is measured as it would ship, against a static Astro baseline (and a data-only variant where
   one exists); the isolated figures of `spikes/presentation-primitives/results/bundle.md` are
   signals, not budgets, and set no gate.

5. **Temporary adapters and their removal criteria.**

   | Adapter | Removed when |
   |---|---|
   | `kindOf` in `src/view.ts` | the floor reaches 1.7.0: `tokenKind(token, section)` (fixes the `@pan` / `#pan` case) |
   | `src/optional.ts` | #151: Gram's `modifiers`, which agree on every fixture at 1.6.4 and 1.7.x |
   | `trimBeforeComments`, `hasSpaceAfter` | Gram keeps whitespace as written (proposed by format 2 for 2.0), or fixes gram#436 |
   | `fallbackMetricLabels.makes` | gram#407 ships a `makes` label (`cookTime` stays: `cook_time` is astro-gram's key) |
   | `recipeToJsonLd`'s Recipe building | #178, once gram#7 ships |
   | `stepSections` on format 1 | Gram offers format 2 (or another typed step content): reconsider the projection's inputs then |

6. **Identities.** Four identities stay distinct:

   | Identity | What it is | Today |
   |---|---|---|
   | Recipe | which recipe, at which revision | the entry id (`astroGram.id`); the revision is #145's to define |
   | Interaction session | the portions, checked items, active step and timers a reader has (#145) | none; views may share one on purpose, independent recipes and instances never do |
   | Component instance | the HTML ids of one rendered component | `componentIdPrefix`: per component type and page render, suffixed in render order; an explicit `idPrefix` is used as given and its uniqueness is the site's |
   | Canonical steps instance | the `GramSteps` that `HowToStep.url` points to | the one whose `idPrefix` the site passes to `GramJsonLd` as `stepIdPrefix`, with the page `url` |

   Sharing a session never means sharing DOM ids: two views of one session keep their own
   prefixes. One numbering of steps (`stepOrdinals`) is shared by `GramSteps` and the structured
   data, but shared ordinals alone guarantee neither unique ids on a page nor that the JSON-LD
   points to the intended instance: that rests on the explicit `stepIdPrefix`, which stays the
   contract. A preset (#144) renders no Recipe JSON-LD of its own, so a page has one per recipe.
   Every view takes the recipe and `lang` explicitly (`resolveLang`). The implementation issues
   (#15 to #17, #20, #22, #144, #145) scope their regression tests (rendered id uniqueness on
   multi-view and multi-recipe pages, the JSON-LD's target instance, isolation between
   instances), reusing the existing component and integration tests where they fit; none of it
   is a gate of 0.1.0.

## Consequences

### Positive

1. **No model of our own grows**: the adapter shrinks as Gram ships, with a criterion per piece.
2. **Static output stays the default**, and the roadmap views have a place to go before code.
3. **Third-party evidence is reusable**: the spike's fixtures feed upstream reports and #8.

### Negative

1. **Interactive features wait for their license decision**: #16, #17 and #22's controllers on a
   permissive-license ADR, dynamic scaling (#15) on the Gram runtime one; static variants can
   start before either.
2. **Format 2 may slip or change**: the adapter keeps format 1, already tested; nothing in this
   record waits on it.

### Neutral

1. **gram-quarto and Amstram** are not changed; their gaps (spike findings 6 and 7) may be
   reported to them by the maintainer.

## Decision Outcome

Measured by the spike, within its tested scope (three fixtures, one fixed prefix, entries
compared by position; its README lists what it leaves out): step numbers and anchors match
Gram's numbering and the structured data, the optional flags agree at the floor and the latest
Gram, and the one kind mismatch has an upstream fix. Each later feature names its row of the
matrix, its case of Decision 4 and its entry point before it is built.

Follow-up order, after this record is accepted through #143:

1. raise the Gram floor to 1.7.0 (with the floor and latest validation and the release checks),
   replace `kindOf` with `tokenKind`, with a failing-then-passing regression test of the
   ingredient and cookware sharing one id;
2. #151: drop `optional.ts` once `GramIngredients` and `GramJsonLd` are checked at the floor and
   the latest Gram (mixed mentions, alternatives, composites, modules, distinct preparations),
   compared by identity where it applies, with targeted regression tests first;
3. static presets (#144), the smallest state contract (#145), then the licensing ADRs of
   Decision 4 before any interactive delivery. 0.1.0 gets no new gate.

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

**Summary:** Proposed for #143 with the evidence of #180; amended after the maintainer's review
of PR #186 (extraction criteria, identities, scope of the evidence, three cases of client code,
bundle figures as signals).

**Action Required:** Approve or amend; then scope #15 to #17, #20, #22, #144 and #145 against it.

### 2026-12-17

**Status:** Partial

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| Decision 3: one package, no extraction | package.json, src/view.ts | - | compliant |
| Decision 4: no client code ships | src/components/ | - | compliant |
| Decision 5: `kindOf` and `optional.ts` still in place | src/view.ts, src/optional.ts | - | pending |

**Summary:** Accepted by the maintainer on 2026-12-17 after the amendments of PR #186. The
follow-up order of the Decision Outcome starts with the Gram floor at 1.7.0 and `tokenKind`.

**Action Required:** Raise the floor to 1.7.0 and replace `kindOf`; then #151 and #144.

### 2026-12-17

**Status:** Partial

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| Gram floor raised to `^1.7.0`; `kindOf` reads `tokenKind()` | package.json, src/view.ts | - | compliant |
| `@pan{1}` beside `#pan` covered by failing-then-passing tests | test/unit/view.test.ts, test/components/gram-steps.test.ts | - | compliant |
| `optional.ts` still in place | src/optional.ts | - | pending (#151) |

**Summary:** First step of the follow-up order done.

**Action Required:** #151, then #144.

### 2026-12-17

**Status:** Partial

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| `GramIngredients` and `recipeIngredient` read Gram's `optional` modifier; the recomputation from the mentions is removed | src/optional.ts, src/view.ts, src/json-ld.ts | - | compliant |
| Measured optional mention beside an unmeasured required one covered by a failing-then-passing test | test/unit/view.test.ts | - | compliant |
| `test/ingredient-quantities.ts` keeps an independent oracle from the mentions, on `usageId`/`usageIds` | test/ingredient-quantities.ts | - | compliant |

**Summary:** Second step of the follow-up order done (#151). Decision 5 has no temporary adapter
left for token kinds or optional markers.

**Action Required:** #144.
