---
title: "Define the cooking session contract as pure, serializable state outside Astro and the DOM"
description: "A cooking session is serializable state changed by pure transitions, keyed by recipe and revision, with an injected clock and opt-in persistence through adapters; no framework, global store, new export or Gram in the browser before the prototypes."
type: adr
category: architecture
tags:
  - components
  - interactivity
  - state
  - timers
  - scaling
status: proposed
created: 2026-12-19
updated: 2026-12-19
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
  - 0005-gpl-with-output-exception-and-mit-stylesheets.md
  - 0015-upstream-first-modular-recipe-views.md
---

# ADR-0016: Define the cooking session contract as pure, serializable state outside Astro and the DOM

## Status

Proposed for #145. It applies ADR-0015 (Decisions 3, 4 and 6) and supersedes nothing. It ships
no code: the contract is validated by the prototypes of #181 (servings) and #182 (state
machine) before any feature (#15, #16, #17, #22) or public export uses it.

## Context

### Background and Problem Statement

ADR-0015 left the interactive features of the roadmap (serving adjustment #15, checklists #16,
timers #17, cooking mode #22) waiting on one shared state, #145's: the portions, checked
ingredients, active step and timers a reader has while cooking. It fixed what this state must
not be (a second culinary model, a global store, a client framework, a mix of DOM ids and
recipe identity) and split client code into three cases by what it runs (Decision 4). It did
not say what the state is, how its parts are identified, how it survives a reload or a recipe
edit, nor how time is measured.

The maintainer's principles for #145 (thread of 2026-12-19): complete independence from Astro
and the DOM; recipe, session and display instance kept distinct; Gram's official APIs for
quantities; serializable state with optional persistence; an injectable clock for timers; no
imposed client framework; no new public export before the prototypes validate it; no regression
of the static rendering without JavaScript. This record turns them into a contract that #181
and #182 can challenge before any browser JavaScript is written or licensed.

What Gram 1.7.0 (the floor, `package.json`) gives to identify the parts of a session, read on
the compiled model of `spikes/presentation-primitives/fixtures/en/sampler.gram` (sections, a
`@use` module, alternatives, named, ranged and passive timers):

| Part | Identity in Gram's model | Stable across |
|---|---|---|
| Ingredient, cookware or reference mention | `usageId`, a per-compilation counter (`nextUsageId`: `"1"`, `"2"`…), on each mention and its copies (`mentionCopies`); 18 unique ids on the fixture, module included | one compilation: `applyScale(recipe, 2)` keeps the 18 ids unchanged and in order (`applyScale` is pure, via `structuredClone`); an edit of the source renumbers them |
| Alternative group | none (`id: "alternative"`); each option has its own `usageId` | as above |
| Shopping list entry | `usageIds`, every mention it gathers | as above |
| Step | none in format 1; its position, which `stepOrdinals` (`src/view.ts`) already numbers as Gram's `sectionSteps` does (ADR-0015, spike finding 1) | one compilation |
| Timer | none; its position in its step's `content`, with `raw`, `quantity` (a range keeps `min`, `max` and its middle as `value`), `minutes`, `name`, `isPassive`, `ratio` | one compilation |
| Servings | `resolveScaleFactor(compiled, request)` with a `ScaleRequest` (`factor`, or `target` amount of one ingredient), then `applyScale` on the original compilation | — |

Format 2 (gram#535, proposed for 1.8 opt-in and 2.0 by default) would give ids to sections,
steps and mentions. It is a factor here, not a prerequisite (ADR-0015).

### Current Limitations

1. **No session today**: astro-gram renders static markup only; each feature ticket would
   otherwise invent its own state and storage.
2. **Identities are positional**: within one compilation every part of a session can be
   named, but none of those names survives an edit of the recipe. Amstram's progress store
   (`src/store.ts` at 7df7d8b, the comparison #182 names) keys progress by recipe path only, so
   progress saved before an edit attaches to whatever now holds the same ids.
3. **Gram in the browser has no cleared path** (ADR-0015, Decision 4): scaling at run time
   needs the licensing ADR of case 3; a controller without Gram needs the one of case 2.

## Decision Drivers

### Primary Decision Drivers

1. **Never invent culinary semantics** (ADR-0002, ADR-0015): quantities, durations and their
   ranges stay Gram's; the session holds a reader's choices and progress, not recipe data.
2. **Static first**: every page stays complete and usable without JavaScript (#143, #145).
3. **Isolation**: several recipes and instances on a page never share state unless a site
   asks for it; views of one session never share DOM ids (ADR-0015, Decision 6).
4. **Portability**: one contract for Astro pages, a plain Node test and any other consumer,
   testable without a browser (#182).

### Secondary Decision Drivers

1. **No framework, no global store, no new export** before the prototypes (#145, #182).
2. **Licensing**: the contract must be implementable without Gram at run time, so that case 2
   of ADR-0015's Decision 4 can cover it.
3. **Reliable time**: timers measured by timestamps, not tick counts, so a suspended tab or a
   reload does not drift (#145).

## Considered Options

### Option 1: A pure, serializable session state with a build-time recipe outline and adapters

**Description**: the session is a plain JSON value changed by pure transitions; what a session
may refer to (mention ids, steps, timers, servings choices) is an outline computed at build
time from Gram's compiled model; clock, persistence, DOM and notifications are adapters.

**Technical Characteristics**:
- no Astro, DOM, Gram or storage import in the contract itself;
- the browser needs only the outline and the state, not the compiler.

**Advantages**:
- testable in Node with an injected clock; the same state behind every view;
- persistence and sharing are explicit and opt-in.

**Disadvantages**:
- a build-time outline to define and keep in step with the compiled model;
- runtime scaling still waits on Gram in the browser (case 3).

**Risk Assessment**:
- **Technical Risk**: Low. Small surface, all of it unit-testable.
- **Schedule Risk**: Low. #181 and #182 are prototypes, not features.
- **Ecosystem Risk**: Low. Format 2 ids would replace positional keys behind the same contract.

### Option 2: Local state per feature, like Amstram's progress store

**Description**: each controller keeps its own state in `localStorage`, keyed by recipe.

**Advantages**:
- smallest code per feature.

**Disadvantages**:
- views of one recipe do not share progress; switching views loses it;
- no revision: progress attaches to the wrong items after an edit.

**Disqualifying Factor**: fails #145's criteria on view switching and stale revisions.

**Risk Assessment**:
- **Technical Risk**: Medium. Silent misattribution of progress.
- **Schedule Risk**: Low.
- **Ecosystem Risk**: Low.

### Option 3: A client store or framework (signals, nanostores, a UI framework)

**Description**: keep the session in a reactive client library shared by the controllers.

**Advantages**:
- reactivity and subscriptions for free.

**Disadvantages**:
- imposes a dependency, its bundle and its license on every site;
- a page-global store, against isolation by default.

**Disqualifying Factor**: #145 and ADR-0015 exclude a mandatory framework and a global store.

**Risk Assessment**:
- **Technical Risk**: Low.
- **Schedule Risk**: Low.
- **Ecosystem Risk**: High. A third-party contract under the package's.

### Option 4: Derive the session from the compiled model in the browser

**Description**: ship the compiled recipe and Gram's kitchen to the client, and key the state on
the live model.

**Advantages**:
- runtime scaling at any serving count.

**Disadvantages**:
- about 50 KiB gzip for one Gram function family built alone (`results/bundle.md`);
- case 3 of ADR-0015's Decision 4, not cleared.

**Disqualifying Factor**: not before the licensing ADR of case 3; the contract must not depend
on it.

**Risk Assessment**:
- **Technical Risk**: Low.
- **Schedule Risk**: Medium. Waits on the licensing ADR.
- **Ecosystem Risk**: High. GPL JavaScript conveyed to every reader.

### Option 5: Wait for Gram's format 2 ids

**Description**: define nothing until steps and mentions carry ids upstream.

**Advantages**:
- no positional keys.

**Disadvantages**:
- an RFC, not a schedule; blocks #15 to #22.

**Disqualifying Factor**: ADR-0015 makes format 2 a factor, never a prerequisite.

**Risk Assessment**:
- **Technical Risk**: Low.
- **Schedule Risk**: High.
- **Ecosystem Risk**: Medium.

## Decision

Option 1. The contract below is proposed for validation by #181 and #182; names are
descriptive, not an API.

1. **Three identities, never mixed.**

   | Identity | Key | Owned by |
   |---|---|---|
   | Recipe | `{ id, revision }`: the entry id (`astroGram.id`) and a revision digest (Decision 6) | the loader, at build time |
   | Session | `{ recipe, name }`: a recipe plus a session name; by default each display instance has its own anonymous session | the page, explicitly |
   | Display instance | `componentIdPrefix` and its DOM ids (ADR-0015, Decision 6) | each component |

   Two views share a session only when the site gives them the same session name for the same
   recipe; they keep their own DOM prefixes. Two recipes never share a session. No part of the
   state is keyed by a DOM id, and no DOM id is derived from the session.

2. **The recipe outline: what a session may refer to.** Computed at build time from the
   compiled model by Gram's own functions, serialized with the page, read-only:

   - `mentions`: every `usageId` of the recipe (ingredients, cookware, references, and each
     option of an alternative), with its section;
   - `shopping`: each shopping list entry as the set of its `usageIds`;
   - `steps`: each step as `section:number`, numbered as `stepOrdinals` and `sectionSteps` do;
   - `timers`: each timer as `section:number:index` (its position among its step's timers),
     with its duration as Gram computed it: `minutes`, and for a range its bounds in minutes;
     none for a proportional timer whose amount is unknown;
   - `servings`: the recipe's declared portions, if any, and the serving choices the page
     offers (static variants, Decision 5).

   The outline holds identities and Gram's own figures only; it adds no quantity, duration or
   name of its own, and the browser needs no compiler to read it.

3. **The state: a plain, versioned JSON value.**

   ```text
   { format: 1,
     recipe: { id, revision }, session,
     servings: ScaleRequest | null,            // null: as written
     checked: { ingredients: usageId[], shopping: usageId[][], steps: stepKey[] },
     activeStep: stepKey | null,
     timers: { [timerKey]: { startedAt: epochMs | null, elapsedMs: number } },
     updatedAt: epochMs }
   ```

   Servings are stored as the reader's request (`ScaleRequest`: a factor or a target amount),
   never as scaled quantities, so a request applied to the original compilation never drifts.
   A timer stores when it last started and the time accumulated before; whether it is running,
   paused or past its duration is derived, never stored. Every key must exist in the outline of
   the same revision.

4. **Pure transitions with an injected clock.** `next = transition(state, event, outline)`,
   with no side effect, no timer and no I/O. Events: set or reset servings; check, uncheck or
   clear a checklist; set the active step; start, pause, resume or reset a timer, each carrying
   `now` from the clock; reset the session. A derived reading, `timerView(state, key, outline,
   now)`, gives elapsed and remaining time against Gram's duration, and for a range against
   both bounds without choosing one. An event naming a key absent from the outline, or an
   invalid servings request, leaves the state unchanged and returns a reason; it never picks
   another item, quantity or preset. Several timers may run at once; checked items and timers
   survive a servings change, since `applyScale` keeps every `usageId`.

5. **Quantities stay Gram's.** A servings request is resolved by `resolveScaleFactor` and
   applied by `applyScale` to the original compilation, always from 1×. At build time this
   gives static variants (case 1 of ADR-0015's Decision 4) for the serving choices a page
   offers; a request outside them is reported unavailable, never rounded to the nearest one.
   Runtime scaling (case 3) waits on its licensing ADR and uses the same request.

6. **Revision and stale state.** The revision digests what decides the outline's keys: the
   recipe source and its resolved dependencies, and the Gram compiler version
   (`recipe.generator`); not the locale nor the renderer options, so a change of language or
   layout keeps the session. A state restored with another revision, another recipe, an unknown
   `format` or a key absent from the outline is discarded as a whole and reported (`stale` or
   `invalid`); it is never remapped onto the new recipe. Migration covers only the state's own
   `format`, by explicit code per version. Remapping across revisions waits for upstream ids
   (format 2) and its own decision.

7. **Adapters, outside the contract.** The clock (`now(): epochMs`), persistence (`load`,
   `save`, `remove` by session key, errors never fatal, in memory by default), the binding of a
   session to the markup of one or more views, live announcements, notifications, sound and
   Wake Lock are adapters. Persistence is opt-in per site, local to the reader's browser, and
   holds only the state above; reset clears it.

8. **Static first, no new export.** The static markup stays complete without JavaScript:
   quantities as compiled, durations as `<time>`, native controls only where they work
   unenhanced. Controllers enhance it and never replace it. Until #181 and #182 validate the
   contract, nothing of it enters `exports` or `files`: the prototypes live under `spikes/`,
   like #180's. A browser controller then needs the licensing ADR of its case (ADR-0015,
   Decision 4), a measured bundle and its accessibility tests.

## Consequences

### Positive

1. **One state for every view**: switching or combining views keeps progress and timers, by
   explicit sharing.
2. **No silent misattribution**: progress is tied to a revision and discarded when it changes.
3. **Testable without a browser**: pure transitions and an injected clock give deterministic
   tests of reload, suspension and expiry.
4. **Licensing stays open**: the contract needs no Gram code in the browser, so case 2 can
   cover its controllers.

### Negative

1. **Progress is lost on every recipe edit or Gram upgrade** that changes the revision, even
   when the steps did not move. Mitigation: the reader is told (`stale`), and format 2 ids may
   allow a narrower revision later.
2. **Servings are limited to the variants a page builds** until runtime scaling is licensed.
3. **A build-time outline to maintain**: it follows the compiled model, so #182 checks it
   against Gram at the floor and the latest version.

### Neutral

1. **Positional keys** (`section:number`, timer index) are internal to one revision and could
   switch to format 2 ids without changing the state's shape.

## Decision Outcome

Accepted once #181 and #182 show, without Astro, DOM, global state or browser storage:

- 1× → 2× → ½× → 1× from the original compilation without drift, on fixed amounts, fractions,
  composed recipes and references in steps, with unavailable presets reported (#181);
- two views sharing a session and two instances of one recipe isolated; identities stable
  across sections, scaling and view changes (#182);
- restore after elapsed time, expiry while suspended, pause and resume, reset, invalid
  snapshots and revision changes, through an in-memory adapter and a JSON round trip (#182);
- the static pages unchanged without JavaScript.

Findings that change the contract amend this record before it is accepted.

## Related Decisions

- [ADR-0002: Delegate Gram processing to the official packages](0002-delegate-to-official-gram-packages.md) - quantities and durations stay Gram's
- [ADR-0005: License under GPL-3.0-or-later with an output exception and MIT stylesheets](0005-gpl-with-output-exception-and-mit-stylesheets.md) - what browser code needs
- [ADR-0015: Keep Gram upstream first and compose modular recipe views in one package](0015-upstream-first-modular-recipe-views.md) - identities, client code cases, this record's place in the follow-up order

## Links

- [#145](https://github.com/juherr/astro-gram/issues/145) - shared recipe interaction state
- [#181](https://github.com/juherr/astro-gram/issues/181) - serving-scale controller prototype
- [#182](https://github.com/juherr/astro-gram/issues/182) - state machine prototype
- [Amstram `src/store.ts` at 7df7d8b](https://github.com/almarzn/amstram/blob/7df7d8b/src/store.ts) - progress keyed by path only
- [gram#535](https://git.gram-lang.org/gram-lang/gram/issues/535) - format 2 RFC (ids for sections, steps, mentions)

## More Information

- **Date:** 2026-12-19
- **Source:** issue #145, the maintainer's principles for #145 (2026-12-19), ADR-0015, `@gram-lang/kitchen` 1.7.0 declarations (`usageId`, `mentionCopies`, `applyScale`, `resolveScaleFactor`, `ProcessedTimer`), the compiled model of `spikes/presentation-primitives/fixtures/en/sampler.gram`
- **Related ADRs:** 0002, 0005, 0015

## Audit

### 2026-12-19

**Status:** Pending

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| `usageId` unique on the sampler fixture (18 of 18, module included) and unchanged by `applyScale(…, 2)` | spikes/presentation-primitives/fixtures/en/sampler.gram | - | pending |
| Steps and timers have no id in format 1 | node_modules/@gram-lang/kitchen/dist/index.d.ts | - | pending |
| No session code, no new export | package.json | - | compliant |

**Summary:** Proposed for #145, without implementation.

**Action Required:** Validate through #181 and #182; amend, then accept.
