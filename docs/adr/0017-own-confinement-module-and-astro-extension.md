---
title: "Build our own confinement module and its Astro extension on astro-gram's primitives"
description: "ADR-0013's confinement adapter stays astro-gram's own core, and ADR-0012's Astro and Vite rules become an Astro-aware library on it, both without a dependency on osdlc; the switch to @osdlc/path-guard is dropped, collaboration is not, and extraction keeps ADR-0015's evidence bar."
type: adr
category: security
tags:
  - security
  - loader
  - images
  - filesystem
status: accepted
created: 2026-12-19
updated: 2026-12-19
author: Julien Herr
project: astro-gram
technologies:
  - node
  - astro
  - vite
audience:
  - developers
  - maintainers
related:
  - 0014-astro-integration-on-path-guard-proposed-upstream.md
  - 0013-internal-confinement-adapter-and-path-guard.md
  - 0012-confine-local-files-to-the-loader-base.md
  - 0015-upstream-first-modular-recipe-views.md
---

# ADR-0017: Build our own confinement module and its Astro extension on astro-gram's primitives

## Status

Accepted. Supersedes ADR-0014. What each earlier record becomes:

| Record | Kept | Replaced | Abandoned |
|---|---|---|---|
| ADR-0012 | the image grammar, `/@`, `publicDir` then `root`, the alias and package specifier refusal, `astroFindsFilePath`, the non-following discovery, the watcher paths, its build and dev regression tests | `..` accepted in a `.`-prefixed image (by ADR-0013 decision 5) | - |
| ADR-0013 | the four guarantees and their limits, the adapter's contract, no `realpath(root)` fallback, the `..` refusal, the pending cross-platform contract tests | decision 6 (by ADR-0014, then by decision 2 below) | the switch to `@osdlc/path-guard` as a dependency (its decision 3) |
| ADR-0014 | the three layers, *never optional*, rules tested without Gram | the integration in osdlc on path-guard, by an Astro-aware library of ours | waiting for osdlc/osdlc#1330 before shaping the API |

## Context

### Background and Problem Statement

ADR-0014 (accepted 2026-12-16) moves ADR-0012's Astro and Vite rules to an Astro integration
built on `@osdlc/path-guard`, proposed to osdlc in
[osdlc/osdlc#1330](https://github.com/osdlc/osdlc/issues/1330), and keeps them in one internal
module until then. On 2026-12-19 the maintainer decided to build our own module and its Astro
extension on astro-gram's own primitives (the adapter of #173).

osdlc/osdlc#1330 has no answer yet (2026-12-15 to 2026-12-19). That is not evidence that the
collaboration failed, and it is not the reason for this decision: the reasons are the technical
fit of the primitives we already have and the ownership of the security contract.

### Threat model and limitations, carried forward

ADR-0013's limits hold unchanged, for the core and for the extension:

1. **No atomic confinement** (guarantee 4): Node has no per-component no-follow open. A parent
   directory swapped out, back and out again across the open, the second `realpath` and the
   `lstat` passes every check.
2. **A concurrent hostile writer is outside the supported threat model**
   (`spikes/fs-confinement/README.md`).
3. **Hard links are not excluded**: a hard link is the outside file itself; no path check sees it.
4. **Vite reads by path later**: an accepted image is reopened by Vite, outside the adapter.
5. **Protections depend on the platform**: `O_NOFOLLOW` is used where Node defines it; on Windows
   it is absent and the read says so (`ReadResult.noFollow` is false).
6. **`openRoot` resolves and validates a canonical root once**; it keeps no operating-system
   directory handle, and later operations resolve paths again against that canonical path.

This is a confinement check, not a filesystem sandbox, and is never presented as one.

### Current Limitations

1. **ADR-0014 ties the Astro layer's API to an upstream package** that does not exist yet.
2. **path-guard does not fit the adapter today**: its guard resolves with `realpathSync`
   (blocking in `astro dev`), it opens without `O_NOFOLLOW`, it has no root opened once, and its
   0.x minors remove APIs without deprecation (`@osdlc/path-guard` 0.3.0 CHANGELOG). The adapter
   (`src/confinement.ts`) already provides guarantees 1 to 3 asynchronously, with a root resolved
   once (`openRoot`) and `O_NOFOLLOW` where the platform defines it.
3. **The Astro and Vite rules are still mixed with Gram code**: `src/image.ts` imports the Gram
   model and diagnostics; `astroFindsFilePath` sits in `src/paths.ts`; the non-following
   discovery and the watcher paths sit in `src/loader.ts`.

## Decision Drivers

### Primary Decision Drivers

1. **Ownership of the security contract**: astro-gram states and tests what it guarantees; the
   primitives behind it are ours to fix at our pace.
2. **Technical fit**: the adapter already offers what ADR-0013 asked path-guard to add.
3. **No weaker protection at any step**: every rule applies throughout; nothing becomes optional
   for a site (ADR-0014).
4. **Contracts, not layout**: the adapter's contract tests (`test/confinement-contract.ts`) and
   ADR-0012's real `astro build` and `astro dev` regression tests
   (`test/integration/image-escape-build.test.ts`, `image-escape-dev.test.ts`, the watcher tests)
   keep passing unchanged; files may move.

### Secondary Decision Drivers

1. **Reusable by any content loader**: the Astro rules should not need Gram, nor an Astro
   integration's lifecycle, to be called.
2. **One release line until #149**, and extraction only on ADR-0015's evidence.

## Considered Options

### Option 1: Our own core and an Astro-aware library, inside astro-gram

**Description**: three layers, all ours.

```
astro-gram       Gram rules: @use and .gram/config.yaml; ASTRO_GRAM_* diagnostics
  Astro library  image grammar with the `..` refusal, /@, publicDir then root, aliases and
                 package specifiers, the filePath round trip, non-following discovery,
                 watcher paths
    core         ADR-0013's adapter contract: openRoot, locate, readFile, link policies, refusals
      Node.js filesystem
```

**Technical Characteristics**:
- **Core**: ADR-0013's contract and security behaviour, as `src/confinement.ts` implements it
  today; the implementation and file may change if the contract tests pass unchanged.
- **Astro-aware library, not an Astro integration**: plain functions a loader calls; no
  `astro:config:*` or other lifecycle hook, so another loader can call it directly. A hook is
  added only if one is shown to be necessary, by a new decision.
- **Inputs**: the caller supplies the directories as absolute paths taken from Astro's config
  (`root` and `publicDir` from `context.config`, converted from `file:` URLs; `srcDir` only if a
  rule needs it, none does today since `/src/…` resolves under `root`) and the loader's `base`.
  The library opens each through the core's `openRoot`, which fails with a
  `RootUnavailableError` rather than comparing a path as written.
- **Lifecycle**: owned by the caller. The loader opens the roots at the start of each load and
  passes them to every call of that load; the library keeps no state between loads.
- **Results**: structured values (`inside`, or a refusal with its kind and the path as resolved),
  never thrown, except `RootUnavailableError`; no `ASTRO_GRAM_*` code and no message text.
- **Diagnostics**: astro-gram maps the refusals to its `ASTRO_GRAM_*` codes in its own Gram-side
  modules (today `src/image.ts` and `src/loader.ts`), so codes and messages do not change for
  sites.
- **Boundaries enforced by a test** on the dependency graph, transitive imports included: the
  core reaches only `node:` modules; the library reaches the core, `node:` modules and Astro
  types, never Gram nor astro-gram's diagnostics. The test names modules by role, not by a frozen
  file layout.
- **Contract tests** for the library runnable without Gram, as `test/confinement-contract.ts` is
  for the core.

**Advantages**:
- The async API, the root resolved once and `O_NOFOLLOW` are already ours.
- The rules leave the Gram code and can serve another loader.

**Disadvantages**:
- We maintain the generic primitives alone, without the shared corpus of a Rust twin.

**Risk Assessment**:
- **Technical Risk**: Low. Same rules and code; the same tests pin them.
- **Schedule Risk**: Low. No external dependency.
- **Ecosystem Risk**: Low. No new dependency.

### Option 2: Build the module on `@osdlc/path-guard`

**Description**: wrap path-guard 0.3.1 and add what it lacks (an async guard, a root resolved
once, `O_NOFOLLOW`).

**Advantages**:
- Shares primitives with osdlc and its Rust twin.

**Disadvantages**:
- Re-adds what the adapter already does, around a synchronous guard; follows breaking minors
  without deprecation.

**Disqualifying Factor** (if applicable): worse technical fit than the adapter we have.

**Risk Assessment**:
- **Ecosystem Risk**: Medium.

### Option 3: Publish two packages now

**Description**: extract the core and the Astro library as packages before #149.

**Advantages**:
- Reusable at once.

**Disadvantages**:
- Two more packages to release and audit before the first public release, without the evidence
  ADR-0015 requires (several maintained consumers, a stable generic contract).

**Disqualifying Factor** (if applicable): fails ADR-0015's extraction criteria today.

**Risk Assessment**:
- **Schedule Risk**: Medium.

### Option 4: Keep ADR-0014 and shape the API around an osdlc package

**Description**: leave the internal module shaped for an integration in osdlc on path-guard.

**Advantages**:
- Keeps the door open to shared maintenance of the Astro layer.

**Disadvantages**:
- Binds our API to a package that does not exist and to primitives that fit less well.

**Disqualifying Factor** (if applicable): the security contract would depend on another
project's design choices; collaboration stays possible without it (Decision 5).

**Risk Assessment**:
- **Schedule Risk**: High.

## Decision

Option 1:

1. The core keeps ADR-0013's contract and guarantees 1 to 3, never guarantee 4, with the limits
   of *Threat model and limitations*. The planned switch to `@osdlc/path-guard` as a dependency
   is dropped.
2. ADR-0012's Astro and Vite rules move into one Astro-aware library on the core, without Gram,
   with the inputs, lifecycle and results above and its own contract tests; astro-gram keeps only
   its Gram rules and maps the library's refusals to `ASTRO_GRAM_*` diagnostics.
3. A test enforces the dependency boundaries of both, transitive imports included.
4. Both stay in astro-gram and are never optional. Publishing them needs a new ADR that meets
   ADR-0015's evidence (several maintained consumers, a stable generic contract); a request from
   the maintainer or another project may prompt that review, not replace it.
5. Collaboration is not ruled out: generic tests and improvements may still be offered to
   `@osdlc/path-guard` or others, under ADR-0013's constraints (the repository's disclosure
   review under #149, the licence decided per contribution by the maintainer). Answering on
   osdlc/osdlc#1330 is the maintainer's.
6. Any public documentation of the core or the library keeps the limits above, subject to #149's
   disclosure review.

## Consequences

### Positive

- The confinement layer depends on no one else's roadmap, and its limits stay stated.
- The Astro and Vite rules are reusable by any loader and tested without Gram.

### Negative

- No shared maintenance of the primitives; a defect another project finds may not reach us.
- One more boundary test to maintain.

### Neutral

- No behaviour change for sites: diagnostics, codes and accepted values stay the same.

## Decision Outcome

Accepted by the maintainer on 2026-12-19 (final review of PR #200, on `ff0af42`), after his
decision and a first review that amended it. This accepts the architecture, not the extraction
or security behaviour still to implement. Follow-ups:

- P1: the Astro-aware library (from `src/image.ts`, `src/paths.ts`, `src/url.ts` and the
  discovery and watcher parts of `src/loader.ts`), its contract tests, and the boundary test.
- P1: ADR-0014 marked superseded, the ADR index, `AGENTS.md` and the README updated (done in
  PR #200).
- P2: the core's and the library's contract tests on Linux, macOS and Windows (ADR-0013's
  pending follow-up), with each platform-specific capability and skip documented (no
  `O_NOFOLLOW` and no `mkfifo` on Windows).
- P3: after #149, review extraction against ADR-0015.

## Related Decisions

- [ADR-0014: Move the Astro and Vite path rules to an Astro integration on @osdlc/path-guard, proposed upstream](0014-astro-integration-on-path-guard-proposed-upstream.md) -
  superseded by this one (see the table under *Status*).
- [ADR-0013: Confine files through an internal adapter, aiming at @osdlc/path-guard, and refuse `..` in images](0013-internal-confinement-adapter-and-path-guard.md) -
  the guarantees, their limits and the adapter's contract.
- [ADR-0012: Confine the image files and the recipe discovery to the loader base](0012-confine-local-files-to-the-loader-base.md) -
  the rules the library carries.
- [ADR-0015: Keep Gram upstream first and compose modular recipe views in one package](0015-upstream-first-modular-recipe-views.md) -
  the evidence a primitive needs before it is extracted.

## Links

- [osdlc/osdlc#1330](https://github.com/osdlc/osdlc/issues/1330) - the upstream proposal.
- [Issue #149](https://github.com/juherr/astro-gram/issues/149) - the public release and its disclosure review.
- [PR #200](https://github.com/juherr/astro-gram/pull/200) - this record and the maintainer's review.
- `src/confinement.ts`, `test/confinement-contract.ts` - the core and its contract tests (#173).

## More Information

- **Date:** 2026-12-19
- **Source:** the maintainer's decision of 2026-12-19 in the project thread, and his review of PR #200
- **Related ADRs:** ADR-0012, ADR-0013, ADR-0014, ADR-0015

## Audit

### 2026-12-19

**Status:** Pending

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| Core in place: async, root resolved once, `O_NOFOLLOW` where defined | src/confinement.ts | - | compliant |
| Astro and Vite rules in one library without Gram | src/image.ts, src/paths.ts, src/url.ts, src/loader.ts | - | pending |
| Dependency boundaries enforced by a test | test/ | - | pending |
| Contract tests on macOS and Windows | test/confinement-contract.ts | - | pending |

**Summary:** Proposed, then amended after the maintainer's review of PR #200 (rationale,
threat model carried forward, the library's contract, contracts over layout, portability,
extraction criteria).

**Action Required:** Approve or amend; on approval, mark ADR-0014 superseded and open the
implementation issue.

### 2026-12-19

**Status:** Partial

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| Accepted by the maintainer; ADR-0014 marked superseded | docs/adr/ | - | compliant |
| Index, `AGENTS.md` and README updated | docs/adr/README.md, AGENTS.md, README.md | - | compliant |
| Astro and Vite rules in one library without Gram | src/image.ts, src/paths.ts, src/url.ts, src/loader.ts | - | pending |
| Dependency boundaries enforced by a test | test/ | - | pending |
| Contract tests on macOS and Windows | test/confinement-contract.ts | - | pending |

**Summary:** Accepted by the maintainer on 2026-12-19 in his final review of PR #200. The core is
in place (#173); the library, the boundary test and the cross-platform runs are pending.

**Action Required:** Implement the follow-ups through the implementation issue; re-run CI once
GitHub Actions is available.
