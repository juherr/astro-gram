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
| Shopping list entry | none unique: `id` repeats (`sucre` twice in `fr/assortiment.gram`, so does `id` + `preparation`); `usageIds` lists the mentions it gathers, absent on an alternative entry, whose `options` carry theirs | as above |
| Step | none in format 1; its position: `stepOrdinals` (`src/view.ts`) numbers steps from 1 across sections, `sectionSteps` from 1 in each section, both skipping comments (ADR-0015, spike finding 1) | one compilation |
| Timer | none; its position in its step's `content`, with `raw`, `quantity` (a range keeps `min`, `max` and its middle as `value`), `minutes` (the middle of a range), `name`, `isPassive`, `ratio`; kitchen's `quantityToMinutesRange` gives a duration's bounds in minutes | one compilation |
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
   | Recipe | `{ id, revision }`: the entry id (`astroGram.id`) and a revision digest (Decision 7) | the loader, at build time |
   | Session | an opaque handle in memory; a persisted session also has `{ recipe id, name }` | the page, explicitly |
   | Display instance | `componentIdPrefix` and its DOM ids (ADR-0015, Decision 6) | each component |

   No part of the state is keyed by a DOM id, and no DOM id is derived from a session.

2. **Session lifetime and binding.** A session is created from a recipe outline
   (`createSession(outline, { name? })`) and returns a handle; views bind to a handle, never to
   each other's markup. Two cases only:

   - **Anonymous** (the default): one handle per enhanced view, created when the controller
     enhances it and dropped with the document or with that markup (an Astro view transition
     that replaces it). It is never persisted, so it cannot collide with another instance.
   - **Named**: the site gives a name, written in the markup as a plain attribute next to the
     recipe id (a name of the site's choosing, never a DOM id). Every view of the same recipe
     id and name in one document binds to one handle; two recipes never share one, even with
     the same name. Only a named session can be persisted, under the key `{ recipe id, name }`;
     after a reload or a navigation it is restored from storage (Decision 8), or starts empty.

   Rendering a view again binds it to the handle it named; an anonymous view rendered again is
   a new session. Views naming one session must carry the same outline (revision and serving
   offer); a view whose outline differs is not bound to it, and the mismatch is reported.

3. **The recipe outline: what a session may refer to.** Computed at build time from the
   composed compiled model, serialized with the page, read-only. Every key is a string, unique
   in its kind, and valid for one revision only:

   | Kind | Key | Holds | Rule |
   |---|---|---|---|
   | Mention | its `usageId` | its section index and its kind (`tokenKind`) | ingredients, cookware, references, and each option of an alternative (an alternative group has no `usageId`) |
   | Shopping entry | `s<i>`: its index in `shopping_list`, from 0 | the `usageId`s it gathers (its options' for an alternative) | neither `id` nor `id` + `preparation` is unique (`sucre` twice in `fr/assortiment.gram`), and an alternative entry has no `usageIds`; on the three spike fixtures the sets are disjoint, none empty once options count, which #182 checks on every fixture |
   | Step | `t<n>`: its ordinal from `stepOrdinals`, from 1 across sections | its section index (from 0, `recipe.sections`) and its number in the section as `sectionSteps` gives it | comments are not steps; the same ordinal as the DOM ids and `HowToStep.url` of ADR-0015 |
   | Timer | `t<n>.<k>`: its step's key and its rank among that step's `timer` tokens, from 0, in content order | `name` if any, `isPassive`, and its duration as Gram gives it (below) | every timer token counts, named or not, ranged, passive, proportional or refused, so ranks never shift |
   | Servings | — | the recipe's declared portions, if any, and the serving choices the page offers, each a `ScaleRequest` in canonical form | Decision 6 |

   A timer's duration is `{ min, max }` in minutes as Gram computes them (`quantityToMinutesRange`
   or its equivalent on the processed timer, which #182 settles; equal bounds for a single value), or `null` when Gram has none: a refused duration (only `raw`), or a
   proportional timer whose amount is unknown. The outline adds no quantity, duration or name
   of its own, and the browser needs no compiler to read it.

4. **The state: a plain, versioned JSON value.**

   ```text
   { format: 1,
     recipe: { id, revision }, session: name | null,
     servings: ScaleRequest | null,                 // null: as written
     checked: { ingredients: usageId[], shopping: shoppingKey[], steps: stepKey[] },
     activeStep: stepKey | null,
     timers: { [timerKey]: { startedAt: epochMs | null, elapsedMs: number } },
     updatedAt: epochMs }
   ```

   Only ingredient mentions are keys of `checked.ingredients`; cookware and reference mentions
   are not. The ingredient checklist (measured, ready) and the shopping checklist (bought) are
   independent: checking one never checks the other. Servings are stored as the reader's
   request, never as scaled quantities. Invariants: every key exists in the outline of the same
   revision; lists hold no duplicate and are kept in outline order; `elapsedMs` and timestamps
   are finite, nonnegative integers; a timer is **idle** (`startedAt: null`, `elapsedMs: 0`, or
   absent), **paused** (`startedAt: null`, `elapsedMs > 0`) or **running** (`startedAt` set).
   Nothing else is stored: whether a duration is reached is derived.

5. **Pure transitions with an outcome.**

   ```text
   transition(state, event, outline) →
     { accepted: true, state } | { accepted: false, state /* unchanged */, reason }
   ```

   No side effect, no timer, no I/O; every event carries `now`. Events: set or reset servings;
   check, uncheck or clear a checklist; set or clear the active step; start, pause or reset a
   timer; reset the session. Rules:

   - an unknown key, or a servings request outside `outline.servings` (Decision 6), is refused
     with a reason (`unknown-key`, `unavailable`); nothing picks another item, quantity or preset;
   - checking a checked item, or unchecking an unchecked one, is accepted and changes nothing;
   - `start` runs an idle or paused timer; on a running one it is refused (`already-running`),
     so starting twice never restarts it; `pause` on a timer that is not running is refused
     (`not-running`); `reset` makes any timer idle;
   - several timers may run at once; checked items and timers survive a servings change, since
     `applyScale` keeps every `usageId`.

6. **Servings: what the page offers, validated by the outline.** A servings request is
   resolved by `resolveScaleFactor` and applied by `applyScale` to the original compilation,
   always from 1×. At build time this gives one static variant per choice the page offers
   (case 1 of ADR-0015's Decision 4); `outline.servings` lists exactly those choices, so
   `transition` accepts only one of them or `null`, compared in canonical form (a `factor`, or
   a `target` with its ingredient id, amount and unit). A choice Gram refuses for this recipe
   (fixed or relative target, unit mismatch) is left out of the outline at build time and
   reported to the site, never replaced by a nearby one. The offer is the site's, not the
   recipe's, so it stays out of the revision: a restored request the outline no longer offers
   is dropped back to `null` and reported (Decision 8), and the rest of the session is kept,
   since no other key depends on servings. Runtime scaling (case 3) waits on its licensing ADR;
   it would widen the offer, not change the state.

7. **Revision: a digest of the compiled recipe.** The revision is the SHA-256 of the composed
   compiled model as the loader stores it (paths relativized, POSIX), serialized as JSON with
   object keys sorted at every level and UTF-8 encoded,
   arrays kept in their order; `astroGram` (the loader's `lang` and `id`) and any other
   loader-only field are left out. The model already carries the compiler
   version (`generator`), its sections and steps, and everything `@use` dependencies, aliases
   and `.gram/config.yaml` contribute, so a transitive dependency edit or an alias that resolves
   elsewhere changes it, and an alias change that compiles to the same recipe does not. The
   locale and renderer options are outside the compiled model, so a change of language or
   layout keeps the session. Two compilations of the same inputs gave the same JSON on the
   three spike fixtures. The digest is conservative: an edit of the frontmatter alone also
   changes it.

8. **Restoration.** `restore(json, { outline, name }, now)` takes the session it restores into
   (recipe id and revision from the outline, the expected name) and returns one status:

   | Status | When | Result |
   |---|---|---|
   | `empty` | nothing stored | a new session |
   | `ok` | valid, same recipe and revision | the state, with `adjusted: ["servings"]` when Decision 6 dropped a request |
   | `stale` | another revision of the same recipe | a new session; the stored one is discarded |
   | `invalid` | not JSON, unknown `format`, another recipe id, another session name (an anonymous snapshot included), a missing or extra property, a malformed `ScaleRequest`, a non-finite, negative or non-integer number, a duplicate in a list, a key absent from the outline, a timer violating Decision 4's states | a new session; the stored one is discarded |

   A snapshot is accepted or discarded as a whole: it is never partly restored, apart from the
   servings case, and never remapped onto another revision. Migration covers only the state's
   own `format`, by explicit code per version. Remapping across revisions waits for upstream ids
   (format 2) and its own decision.

9. **Time.** Elapsed time is derived, never ticked:
   `elapsed = elapsedMs + (startedAt === null ? 0 : max(0, now − startedAt))`, then held to
   never fall below the elapsed time the last accepted event saw (`updatedAt`). So:

   - an event with `now` earlier than `updatedAt` (a clock set back) is applied at `updatedAt`:
     elapsed never goes negative, and never falls below what the last accepted event saw;
   - within a page, the clock adapter derives `now` from a monotonic source
     (`performance.timeOrigin + performance.now()`, rounded to an integer by the adapter), so a manual or NTP change of the system
     clock while a timer runs does not move it;
   - across a reload or a suspended device only the wall clock persists: a forward jump then
     counts as elapsed time, a backward jump as none. This limit is the reader's device clock;
     it is stated, not hidden;
   - the floor is the last *accepted event*, not the last reading: a `timerView` after a clock
     set back may show less than an earlier reading did, and so may a reload. Every accepted
     event advances `updatedAt` to `max(updatedAt, now)`, a no-op included.

   `timerView(state, key, outline, now)` gives the elapsed time and, against `{ min, max }`, a
   phase: `before` (under `min`), `within` (between `min` and `max`, ranges only) or `after`
   (at or over `max`; at `min` = `max` for a single duration). The controller announces both
   bounds of a range and never picks its middle, even though Gram's `minutes` is that middle
   for scheduling. A timer with no duration counts up only, with no phase and no alarm.

10. **Adapters, outside the contract.** The clock, persistence (`load`, `save`, `remove` by
    `{ recipe id, name }`; storage errors never fatal; in memory by default), the binding of a
    handle to the markup of one or more views, live announcements, notifications, sound and
    Wake Lock are adapters. Persistence is opt-in per site, local to the reader's browser, and
    holds only the state above; reset clears it.

11. **Static first, no new export.** The static markup stays complete without JavaScript:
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

1. **Progress is lost on every recipe edit (frontmatter included) or Gram upgrade** that changes the revision, even
   when the steps did not move. Mitigation: the reader is told (`stale`), and format 2 ids may
   allow a narrower revision later.
2. **Servings are limited to the variants a page builds** until runtime scaling is licensed.
3. **A build-time outline to maintain**: it follows the compiled model, so #182 checks it
   against Gram at the floor and the latest version.

### Neutral

1. **Positional keys** (step ordinal, shopping index, timer rank) are internal to one revision and could
   switch to format 2 ids without changing the state's shape.

## Decision Outcome

Accepted once #181 and #182 show, without Astro, DOM, global state or browser storage, and
against Gram's output at the floor and the latest version:

- **Servings** (#181): 1× → 2× → ½× → 1× from the original compilation without drift, on fixed
  amounts, fractions, composed recipes and references in steps; switching offered choices;
  a choice removed from the offer without a recipe change; refused and unavailable targets.
- **Identities** (#182): two anonymous instances of one recipe isolated; two views of one named
  session sharing state with their own DOM ids; two recipes with the same session name never
  colliding; the outline's keys checked against `stepOrdinals`, `sectionSteps`, `mentionCopies`
  and `shopping_list` on every fixture (shopping sets disjoint and non-empty), stable across
  sections, scaling and view changes.
- **Checklists** (#182): grouped and repeated mentions in the shopping list; the ingredient and
  shopping checklists independent.
- **Snapshots** (#182): a JSON round trip through an in-memory adapter; every `invalid` case of
  Decision 8 (non-finite and negative numbers, unknown and duplicate keys, extra properties,
  bad `format`); another recipe id; a stale revision after a source edit, a transitive `@use`
  dependency edit and an alias change.
- **Timers** (#182): start, pause, start again, reset, start twice; several at once; restore
  after elapsed time and expiry while suspended; the clock set back and forward; ranged,
  passive, unnamed, proportional and refused timers.
- **Static output**: the pages unchanged without JavaScript.
- **After the maintainer's second review** (PR #196): restore into another session name,
  an anonymous snapshot into a named session, and two views naming one session with different
  outlines; outlines compared across serving choices (shopping order and keys, and proportional
  timers whose duration follows servings: which duration a running timer keeps is decided from
  that measure, without rescaling outside Gram); fractional clock values; restore after a later
  reading and a clock set back; the revision with `astroGram.lang` changed and at the floor and
  latest Gram; cookware and reference keys refused by the ingredient checklist; a malformed
  `ScaleRequest` (`invalid`) told apart from a well-formed one no longer offered (`adjusted`).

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

### 2026-12-19

**Status:** Pending

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| Shopping `id` and `id` + `preparation` not unique; alternative entries have no `usageIds`; `usageIds` sets disjoint | spikes/presentation-primitives/fixtures/fr/assortiment.gram | - | pending |
| Compiling the same inputs twice gives the same JSON | spikes/presentation-primitives/fixtures/ | - | pending |

**Summary:** Amended after the maintainer's first review of PR #196: session lifetime and binding,
shopping entry keys, servings offer and its validation, transition outcome, restoration statuses
and validation, clock arithmetic and range phases, revision digest over the compiled model,
exact step and timer keys, acceptance tests.

**Action Required:** Validate through #181 and #182; amend, then accept.

### 2026-12-19

**Status:** Pending

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| Second review: merge as proposed; points left to the prototypes | docs/adr/0016-cooking-session-contract.md | - | pending |

**Summary:** Restoration checks the expected session name; views of one session share one
outline; integer clock values, the floor of elapsed time stated precisely; `astroGram` out of
the revision; ingredient keys only in the ingredient checklist; the review's other points added
to the Decision Outcome for #181 and #182.

**Action Required:** Validate through #181 and #182; amend, then accept.
