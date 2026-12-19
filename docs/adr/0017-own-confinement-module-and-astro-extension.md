---
title: "Build our own confinement module and its Astro extension on astro-gram's primitives"
description: "The generic confinement adapter of ADR-0013 becomes astro-gram's own module, and ADR-0012's Astro and Vite rules its Astro extension, both without osdlc; @osdlc/path-guard is no longer the target, and publishing them waits for #149."
type: adr
category: security
tags:
  - security
  - loader
  - images
  - filesystem
status: proposed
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

Proposed. Supersedes ADR-0014 once accepted: ADR-0014's layering (Gram rules, Astro and Vite
rules, generic primitives) and its *never optional* rule stay; its upstream target
(`@osdlc/path-guard` and an integration in osdlc) goes. ADR-0013's four guarantees, the
adapter's contract and the `..` refusal stay as ADR-0014 carried them.

## Context

### Background and Problem Statement

ADR-0014 (accepted 2026-12-16) moves ADR-0012's Astro and Vite rules to an Astro integration
built on `@osdlc/path-guard`, proposed to osdlc in
[osdlc/osdlc#1330](https://github.com/osdlc/osdlc/issues/1330), and keeps them in one internal
module until then. Its fallback (decision 5) keeps the internal module if osdlc declines, and
reconsiders a package of our own only with a second consumer and after #149.

Four days after it was opened (2026-12-15 to 2026-12-19), osdlc/osdlc#1330 has no comment and
no label. On 2026-12-19 the maintainer decided to build our own module with its Astro extension,
and chose to build it on astro-gram's own primitives (the adapter of #173), not on
`@osdlc/path-guard`.

### Current Limitations

1. **The target does not answer**: ADR-0014 ties the Astro layer's API to an upstream package
   that may never exist.
2. **path-guard does not fit the adapter**: its guard resolves with `realpathSync` (blocking in
   `astro dev`), it opens without `O_NOFOLLOW`, it has no root opened once, and its 0.x minors
   remove APIs without deprecation (`@osdlc/path-guard` 0.3.0 CHANGELOG). `src/confinement.ts`
   already provides guarantees 1 to 3 asynchronously, with a root opened once (`openRoot`) and
   `O_NOFOLLOW` where the platform defines it.
3. **The Astro and Vite rules are still mixed with Gram code**: `src/image.ts` imports the Gram
   model and diagnostics; `astroFindsFilePath` sits in `src/paths.ts`; the non-following
   discovery and the watcher paths sit in `src/loader.ts`.

## Decision Drivers

### Primary Decision Drivers

1. **The maintainer's decision** (2026-12-19): our own module and its Astro extension, on our
   primitives.
2. **No weaker protection at any step**: every rule applies throughout; nothing becomes optional
   for a site (ADR-0014).
3. **ADR-0012's real `astro build` and `astro dev` regression tests**
   (`test/integration/image-escape-build.test.ts`, `image-escape-dev.test.ts`, the watcher
   tests) and the adapter's contract tests (`test/confinement-contract.ts`) keep running
   unchanged.

### Secondary Decision Drivers

1. **Extractable later**: the boundaries are drawn now so that publishing the two modules is a
   move, not a rewrite.
2. **One release line until #149**: no second package to release, audit and maintain before the
   first public release (ADR-0014, Option 3).

## Considered Options

### Option 1: Our own core and Astro extension, inside astro-gram until #149

**Description**: three layers, all ours.

```
astro-gram        Gram rules: @use and .gram/config.yaml (compile.ts, config.ts, loader.ts)
  Astro extension  image grammar with the `..` refusal, /@, publicDir then root, aliases and
                   package specifiers, the filePath round trip, non-following discovery,
                   watcher paths
    core           ADR-0013's adapter: openRoot, locate, readFile, link policies, refusals
      Node.js filesystem
```

**Technical Characteristics**:
- **Core**: `src/confinement.ts` as it is (ADR-0013's contract): imports only `node:` modules.
- **Astro extension**: one module holding the Astro and Vite rules, importing only the core,
  `node:` modules and Astro types; no Gram import, no `ASTRO_GRAM_*` code. It returns structured
  results that astro-gram maps to its diagnostics, so codes and messages do not change for sites.
- **Boundaries enforced by a test**: the import graph of both modules is checked, so a Gram
  import in the extension, or an Astro import in the core, fails `bun run check`.
- **Contract tests runnable without Gram** for the extension, as `test/confinement-contract.ts`
  is for the core.
- Neither is a workspace package or a repository of its own until #149; then a new ADR decides
  names, licences and repository, if a second consumer or the maintainer asks for it.

**Advantages**:
- No dependence on an upstream answer; the async API, the root opened once and `O_NOFOLLOW` are
  already ours.
- The rules leave the Gram code, so another loader could reuse them once published.

**Disadvantages**:
- We maintain the generic primitives alone, without the shared corpus of a Rust twin.

**Risk Assessment**:
- **Technical Risk**: Low. Same rules and code; the same tests pin them.
- **Schedule Risk**: Low. No external dependency.
- **Ecosystem Risk**: Low. No new dependency.

### Option 2: Build the module on `@osdlc/path-guard`

**Description**: wrap path-guard 0.3.1 and add what it lacks (an async guard, a root opened
once, `O_NOFOLLOW`).

**Advantages**:
- Shares primitives with osdlc and its Rust twin.

**Disadvantages**:
- Re-adds what the adapter already does, around a synchronous guard; follows breaking minors
  without deprecation.

**Disqualifying Factor** (if applicable): the maintainer chose our primitives (2026-12-19).

**Risk Assessment**:
- **Ecosystem Risk**: Medium.

### Option 3: Publish two packages now

**Description**: extract the core and the Astro extension as packages before #149.

**Advantages**:
- Reusable at once.

**Disadvantages**:
- Two more packages to release and audit before the first public release; no second consumer
  has asked.

**Disqualifying Factor** (if applicable): premature before #149.

**Risk Assessment**:
- **Schedule Risk**: Medium.

### Option 4: Keep ADR-0014 and wait for osdlc

**Description**: leave the internal module shaped for an osdlc API and wait for
osdlc/osdlc#1330.

**Advantages**:
- Keeps the door open to shared maintenance.

**Disadvantages**:
- The module's API stays tied to a package that may not exist.

**Disqualifying Factor** (if applicable): not the direction the maintainer set on 2026-12-19.

**Risk Assessment**:
- **Schedule Risk**: High.

## Decision

Option 1, proposed:

1. The core is `src/confinement.ts`, astro-gram's own, with ADR-0013's guarantees 1 to 3 and
   never guarantee 4. `@osdlc/path-guard` is no longer a target; ADR-0013's upstream
   contributions and its switch to path-guard are dropped.
2. ADR-0012's Astro and Vite rules move into one Astro extension module on the core, without
   Gram, with its own contract tests; astro-gram keeps only its Gram rules and maps the
   extension's results to `ASTRO_GRAM_*` diagnostics.
3. A test enforces both modules' import boundaries.
4. Both stay in astro-gram, never optional, until #149; publishing them needs a new ADR that
   meets ADR-0015's extraction criteria (several maintained consumers, a stable generic contract).
5. osdlc/osdlc#1330 is left to the maintainer: a comment there saying we build our own module
   is his to post.

## Consequences

### Positive

- The confinement layer depends on no one else's roadmap.
- The Astro and Vite rules are reusable by design, and tested without Gram.

### Negative

- No shared maintenance of the primitives; a defect another project finds will not reach us.
- One more boundary test to maintain.

### Neutral

- No behaviour change for sites: diagnostics, codes and accepted values stay the same.

## Decision Outcome

Proposed on 2026-12-19 after the maintainer's decision. Follow-ups, once accepted:

- P1: the Astro extension module (from `src/image.ts`, `src/paths.ts`, `src/url.ts` and the
  discovery and watcher parts of `src/loader.ts`), its contract tests, and the boundary test.
- P1: ADR-0014 marked superseded; `AGENTS.md` and the README's *Architecture* updated.
- P3: after #149, decide whether to publish the core and the extension.

## Related Decisions

- [ADR-0014: Move the Astro and Vite path rules to an Astro integration on @osdlc/path-guard, proposed upstream](0014-astro-integration-on-path-guard-proposed-upstream.md) -
  superseded once this one is accepted; its layering and *never optional* rule carry over.
- [ADR-0013: Confine files through an internal adapter, aiming at @osdlc/path-guard, and refuse `..` in images](0013-internal-confinement-adapter-and-path-guard.md) -
  the guarantees and the adapter's contract.
- [ADR-0012: Confine the image files and the recipe discovery to the loader base](0012-confine-local-files-to-the-loader-base.md) -
  the rules the extension carries.
- [ADR-0015: Keep Gram upstream first and compose modular recipe views in one package](0015-upstream-first-modular-recipe-views.md) -
  the evidence a primitive needs before it is extracted.

## Links

- [osdlc/osdlc#1330](https://github.com/osdlc/osdlc/issues/1330) - the unanswered upstream proposal.
- [Issue #149](https://github.com/juherr/astro-gram/issues/149) - the public release.
- `src/confinement.ts`, `test/confinement-contract.ts` - the core and its contract tests (#173).

## More Information

- **Date:** 2026-12-19
- **Source:** the maintainer's decision of 2026-12-19 in the project thread
- **Related ADRs:** ADR-0012, ADR-0013, ADR-0014, ADR-0015

## Audit

### 2026-12-19

**Status:** Pending

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| Core in place, async, root opened once, `O_NOFOLLOW` | src/confinement.ts | - | compliant |
| Astro and Vite rules in one module without Gram | src/image.ts, src/paths.ts, src/url.ts, src/loader.ts | - | pending |
| Import boundaries enforced by a test | test/ | - | pending |

**Summary:** Proposed after osdlc/osdlc#1330 stayed unanswered and the maintainer chose our own
primitives.

**Action Required:** Approve or amend; on approval, mark ADR-0014 superseded and open the
implementation issue.
