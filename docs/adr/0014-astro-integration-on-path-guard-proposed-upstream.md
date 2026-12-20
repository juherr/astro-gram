---
title: "Move the Astro and Vite path rules to an Astro integration on @osdlc/path-guard, proposed upstream"
description: "The Astro and Vite path rules of ADR-0012 move out of astro-gram's business code into an Astro integration built on @osdlc/path-guard, proposed to osdlc and reused by astro-gram, never optional; the rest of ADR-0013 holds."
type: adr
category: security
tags:
  - security
  - loader
  - images
  - filesystem
status: superseded
x-superseded-by: 0017-own-confinement-module-and-astro-extension.md
created: 2026-12-16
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
  - 0013-internal-confinement-adapter-and-path-guard.md
  - 0012-confine-local-files-to-the-loader-base.md
---

# ADR-0014: Move the Astro and Vite path rules to an Astro integration on @osdlc/path-guard, proposed upstream

## Status

Superseded by ADR-0017

## Context

### Background and Problem Statement

ADR-0013 (2026-12-15) keeps ADR-0012's Astro and Vite rules (the image grammar, `/@`,
`publicDir` then `root`, the alias refusal, `astroFindsFilePath`, the watcher paths) in
astro-gram, above the internal adapter (its decision 6), and rejects an external package for
them for lack of a second consumer (its Option 2). The same day, the maintainer set the goal of
the upstream collaboration: propose to osdlc an Astro integration that carries those rules on top
of `@osdlc/path-guard`, and have astro-gram reuse it. He opened that proposal himself as
[osdlc/osdlc#1330](https://github.com/osdlc/osdlc/issues/1330), which awaits the upstream
maintainer's answer. ADR-0013 records the opposite, so it needs superseding.

None of these rules is about Gram. They follow from how Astro and Vite turn a frontmatter
string into a file, and any Astro loader that reads paths from its entries faces them.

### Current Limitations

1. **Rules mixed with Gram code**: the Astro and Vite rules live in `src/image.ts`,
   `src/paths.ts` and `src/loader.ts`, beside Gram-specific code, so no other loader can reuse
   them and nothing marks where they stop.
2. **One consumer**: astro-gram alone runs and tests them; a defect found elsewhere never
   reaches it.
3. **ADR-0013's objection to an external package still stands**: an *optional* module would
   leave sites without it exposed to the escapes ADR-0012 closed.

## Decision Drivers

### Primary Decision Drivers

1. **The maintainer's goal**: the Astro layer is the upstream proposal; the path-guard core
   asks are secondary.
2. **No weaker protection at any step**: astro-gram applies every rule whether the integration
   exists upstream or not; nothing becomes optional for a site.
3. **ADR-0012's real `astro build` and `astro dev` regression tests**
   (`test/integration/image-escape-build.test.ts`, `image-escape-dev.test.ts`, the watcher
   tests) keep running unchanged, whatever implements the rules.

### Secondary Decision Drivers

1. **A second consumer exists**: `@osdlc/markdown-vault-astro` (0.9.5, an Astro loader that
   resolves vault-relative embed targets and frontmatter assets such as `cover`, with no
   path-guard dependency) faces the same rules, inside osdlc itself. That answers ADR-0013's
   *premature* objection.
2. **The repository is private until #149**: nothing sent upstream links to it, to the spike, or
   to the findings of #149 and #171.
3. **Licensing per contribution**: astro-gram and the spike are GPL-3.0-or-later; osdlc is MIT OR
   Apache-2.0. Contributing code under osdlc's licenses is the maintainer's decision, made per
   contribution, as in ADR-0013.

## Considered Options

### Option 1: An Astro integration in osdlc on path-guard, reused by astro-gram

**Description**: four layers instead of ADR-0013's three. astro-gram keeps only its Gram rules;
the Astro and Vite rules move to an Astro integration built on `@osdlc/path-guard`, proposed to
osdlc (a name such as `@osdlc/path-guard-astro`), with `astro` as a peer dependency.

```
astro-gram           Gram rules: @use and .gram/config.yaml (compile.ts, config.ts, loader.ts)
  Astro integration  Astro and Vite rules: image grammar, /@, publicDir then root, aliases,
                     the filePath round trip, non-following discovery, watcher paths
    path-guard core  generic security primitives (ADR-0013's contributions)
      Node.js filesystem
```

**Technical Characteristics**:
- Until the integration exists upstream and meets the criteria, its rules live in astro-gram as
  one internal module with the integration's intended API: no import of Gram, built on the
  internal adapter of ADR-0013, contract tests runnable without Gram. Extracting it is then a
  move, not a rewrite.
- astro-gram depends on the integration, never makes it optional, and maps its structured
  results to `ASTRO_GRAM_*` diagnostics; codes and messages do not change for sites.
- Adoption follows ADR-0013's integration criteria, plus: the integration passes astro-gram's
  contract tests and ADR-0012's build and dev regression tests unchanged.

**Advantages**:
- Matches the maintainer's goal; the rules gain a second consumer and a home next to the
  primitives they rely on.
- astro-gram keeps the same protection at every step; extraction stays mechanical.

**Disadvantages**:
- Depends on the upstream maintainer accepting an Astro-specific package in osdlc.
- One more package to audit before adoption.

**Risk Assessment**:
- **Technical Risk**: Low. Same rules; the same tests pin them.
- **Schedule Risk**: Medium. The upstream answer and review set the pace.
- **Ecosystem Risk**: Medium. An integration upstream moves at osdlc's pace; the internal
  module stays the fallback.

### Option 2: Keep ADR-0013's decision 6

**Description**: the Astro and Vite rules stay in astro-gram's business code, above the adapter.

**Advantages**:
- No upstream dependency for the Astro layer.

**Disadvantages**:
- Contradicts the maintainer's goal and osdlc/osdlc#1330; the rules keep one consumer.

**Disqualifying Factor** (if applicable): not the direction the maintainer set.

**Risk Assessment**:
- **Ecosystem Risk**: Low.

### Option 3: Our own Astro integration package, published by astro-gram

**Description**: extract the rules into a package astro-gram publishes itself, on path-guard.

**Advantages**:
- No dependence on the upstream maintainer's answer.

**Disadvantages**:
- A second package to release, audit and maintain alone, before the first public release (#149);
  the rules stay away from the primitives and from osdlc's second consumer.

**Disqualifying Factor** (if applicable): premature while osdlc/osdlc#1330 is unanswered; it
stays the path if osdlc declines and a second consumer appears.

**Risk Assessment**:
- **Schedule Risk**: Medium.

### Option 4: Propose the rules to Astro itself

**Description**: ask Astro to apply them in its `image()` helper and its content layer.

**Advantages**:
- Every site and loader would benefit, with no package to add.

**Disadvantages**:
- Astro decides on its own roadmap; the related Astro report is pending under #149 and cannot be
  discussed in public yet.

**Disqualifying Factor** (if applicable): not reachable before #149; it can follow later.

**Risk Assessment**:
- **Schedule Risk**: High.

## Decision

Option 1:

1. ADR-0013 holds, except its decision 6: the Astro and Vite rules of ADR-0012 (the image
   grammar with the `..` refusal, `/@`, `publicDir` then `root`, the alias and package specifier
   refusal, `astroFindsFilePath`, the non-following discovery, the watcher paths) belong to an
   Astro integration built on `@osdlc/path-guard`, not to astro-gram's business code.
2. **Short term**: they are gathered in astro-gram as one internal module with the
   integration's intended API, without Gram, on ADR-0013's internal adapter, with contract
   tests runnable without Gram.
3. **Upstream**: the integration is proposed to osdlc (osdlc/osdlc#1330); the path-guard core
   contributions of ADR-0013 come after it, as it needs them.
4. **Adoption**: astro-gram switches to the upstream integration when it meets ADR-0013's
   criteria and passes the contract tests and ADR-0012's build and dev regression tests
   unchanged; it is a dependency, never optional.
5. **Fallback**: if osdlc declines, the internal module stays; Option 3 is reconsidered only
   with a second consumer and after #149.

## Consequences

### Positive

- The direction of the upstream work is recorded where agents and contributors read it.
- ADR-0013's objection (an optional module leaves sites exposed) is met: the rules are never
  optional.

### Negative

- The Astro layer's future depends on another project's maintainer.
- The internal module has to keep an API we do not yet know osdlc will take.

### Neutral

- No behaviour changes for sites: diagnostics, codes and accepted values stay the same.

## Decision Outcome

Accepted by the maintainer on 2026-12-16; osdlc's answer on osdlc/osdlc#1330 is pending.
ADR-0013's internal adapter shipped in #173. Follow-ups:

- P1: the Astro and Vite rules moved into one internal module without Gram, on the adapter,
  with its contract tests.
- P1: the integration's API agreed with osdlc, then contributed.
- P2: the path-guard core contributions of ADR-0013, as the integration needs them.

## Related Decisions

- [ADR-0013: Confine files through an internal adapter, aiming at @osdlc/path-guard, and refuse `..` in images](0013-internal-confinement-adapter-and-path-guard.md) -
  superseded once this one is accepted; everything but its decision 6 and its Option 2
  rejection carries over.
- [ADR-0012: Confine the image files and the recipe discovery to the loader base](0012-confine-local-files-to-the-loader-base.md) -
  the rules the integration carries.

## Links

- [osdlc/osdlc#1330](https://github.com/osdlc/osdlc/issues/1330) - the upstream proposal.
- [Issue #169](https://github.com/juherr/astro-gram/issues/169) - the spike and the maintainer's review.
- [@osdlc/path-guard](https://www.npmjs.com/package/@osdlc/path-guard) - the primitives.
- [@osdlc/markdown-vault-astro](https://www.npmjs.com/package/@osdlc/markdown-vault-astro) - the
  second consumer.

## More Information

- **Date:** 2026-12-16
- **Source:** the maintainer's goal for the upstream collaboration (2026-12-15), osdlc/osdlc#1330
- **Related ADRs:** ADR-0012, ADR-0013

## Audit

### 2026-12-16

**Status:** Pending

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| Upstream proposal opened | osdlc/osdlc#1330 | - | pending |
| Astro and Vite rules gathered in one internal module without Gram | src/image.ts, src/paths.ts, src/loader.ts | - | pending |

**Summary:** Proposed after the maintainer set the upstream goal on 2026-12-15, which
contradicts ADR-0013's decision 6.

**Action Required:** Approve or amend; on approval, mark ADR-0013 superseded.

### 2026-12-16

**Status:** Partial

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| Accepted by the maintainer; ADR-0013 marked superseded | docs/adr/ | - | compliant |
| ADR-0013's internal adapter, on which the integration module builds | src/confinement.ts | - | compliant |
| Astro and Vite rules gathered in one internal module without Gram | src/image.ts, src/paths.ts, src/loader.ts | - | pending |
| Upstream proposal answered by osdlc | osdlc/osdlc#1330 | - | pending |

**Summary:** Accepted by the maintainer on 2026-12-16. The adapter is in place (#173); the
integration module and the upstream answer are pending.

**Action Required:** Gather the Astro and Vite rules into one internal module without Gram;
follow osdlc/osdlc#1330.

### 2026-12-16

**Status:** Partial

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| The Astro report of #149 answered (not a vulnerability) and #171 settled as documented behaviour | docs/adr/0012-confine-local-files-to-the-loader-base.md, docs/adr/0013-internal-confinement-adapter-and-path-guard.md | - | compliant |

**Summary:** Neither finding needs to stay private: decision 2 now only means that nothing sent
upstream links to the repository while it is private, and Option 4 is no longer blocked by a
pending report (Astro will fix the URL parsing as a regular bug). The rest of this record holds.

### 2026-12-19

**Status:** Compliant

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| Superseded by ADR-0017; its layers, *never optional* and Gram-free tests carry over, the osdlc integration on path-guard does not | docs/adr/0017-own-confinement-module-and-astro-extension.md | - | compliant |

**Summary:** Superseded by [ADR-0017](0017-own-confinement-module-and-astro-extension.md) on
2026-12-19, accepted by the maintainer: the Astro and Vite rules become an Astro-aware library
of ours on astro-gram's own core, without osdlc. The rest of this record is left as it was.
