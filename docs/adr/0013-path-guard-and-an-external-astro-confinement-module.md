---
title: "Confine files with path-guard, refuse .. in images, externalise the Astro image policy"
description: "The generic confinement comes from @osdlc/path-guard; an image value may no longer carry a `..` segment; the Astro- and Vite-specific rules of ADR 0012 move to a separate, optional package meant to be proposed upstream to Astro."
type: adr
category: security
tags:
  - security
  - loader
  - images
  - filesystem
  - dependencies
status: proposed
created: 2026-12-15
updated: 2026-12-15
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
  - 0012-confine-local-files-to-the-loader-base.md
  - 0002-delegate-to-official-gram-packages.md
  - 0005-gpl-with-output-exception-and-mit-stylesheets.md
---

# ADR-0013: Confine files with path-guard, refuse .. in images, externalise the Astro image policy

## Status

Proposed. Once accepted, it supersedes ADR-0012: the rules of ADR-0012 stay in force as written,
except the `..` rule below, and its image rules move to the external module.

## Context

### Background and Problem Statement

ADR 0012 (#111, #138) confines every file the loader reads or hands to Astro. Issue #169 asked
whether the generic part should come from an existing library, and whether the Astro-specific
part could become reusable. The spike (`spikes/fs-confinement/`, its README and
`results/linux-x64.md`) compared astro-gram's code with `is-path-inside` 4.0.0,
`@osdlc/path-guard` 0.3.1, `@openclaw/fs-safe` 0.29.0, Node's permission model and Go 1.24's
`os.Root` on 27 synthetic cases, a concurrent-mutation scenario and discovery, on Linux.

The maintainer decided (#169, 2026-12-15): a library that works is preferred to our own code,
whatever its age; `..` may be refused if the one known corpus is unaffected; and the Astro
module should be optional and external, so that it can be proposed upstream.

### Current Limitations

1. **The generic part is ours and repeated**: `isInside` and one real-path pattern, written four
   times (`compile.ts`, `config.ts`, twice in `image.ts`).
2. **A non-regular file hangs the build**: `readFile` on a FIFO (a `@use`d module or
   `.gram/config.yaml`) blocks forever, and the process cannot exit.
3. **Check, then read by path**: a leaf or parent swapped between `realpath` and `readFile`
   escapes (433 times in 10 000 racing reads; outside the threat model).
4. **`..` in images**: ADR 0012 accepts `../` in a `.`-prefixed image that stays inside `base`,
   which needs its own lexical branch and keeps `@osdlc/path-guard`'s `resolve` (which refuses
   every `..` segment) from being used for images.
5. **The Astro rules help only astro-gram's users**: the same `image()` and importer behaviour
   (ADR 0012, *Recipe paths Astro cannot represent*) affects Astro's own `glob()` loader.

## Decision Drivers

### Primary Decision Drivers

1. **Evidence over READMEs**: in the matrix, `@osdlc/path-guard` leaks nothing but the hard link
   (which Git cannot commit), never hangs on a FIFO, and leaks 9 times in 10 000 racing reads
   against 433 for astro-gram's code.
2. **The known corpus keeps building**: Carnet de saveurs (`main` at `ecb3c8f`, read-only scan,
   2026-12-15) has 229 recipes, 225 `image` values, all bare `images/<file>`, none with `..`, `./`,
   `/` or a scheme; no `@use`, no symbolic link and no `.gram/config.yaml` under `recipes/`.
3. **ADR 0012's escapes stay closed**: moving rules elsewhere must not reopen any of them.

### Secondary Decision Drivers

1. **Upstream**: a module with no Gram dependency is something Astro can review and adopt.
2. **Licensing**: astro-gram is GPL-3.0-or-later (ADR 0005); `@osdlc/path-guard` is
   MIT OR Apache-2.0, both compatible with it. A module offered to Astro would need Astro's MIT.

## Considered Options

### Option 1: path-guard, no `..`, an optional external Astro module

**Description**: three changes, one per limitation group.

**Technical Characteristics**:
- **Generic reads** (`compile.ts`, `config.ts`): `realPathInside` and `readContainedFile` from
  `@osdlc/path-guard/node`, which take the absolute paths Gram resolves; one helper replaces the
  four copies, and the `ASTRO_GRAM_PATH_OUTSIDE_ROOT` diagnostics stay.
- **`..` refused in every non-http image value** (bare, `./…`, `/…`), unprobed, with
  `ASTRO_GRAM_IMAGE_UNSUPPORTED_URL`. A leading `./` is dropped and a leading `/` is read against
  `publicDir` then `root`, so every local value becomes a root-relative path that
  `nodeGuard.resolve` checks; `existingPathInside` checks the file once it exists.
- **The external module** holds ADR 0012's image grammar, the `/@` namespace, the `publicDir`
  then `root` order, the alias and package refusal, and the `astroFindsFilePath` round trip,
  with their tests and the `image-escape-build` builds. It depends on Astro and
  `@osdlc/path-guard`, not on Gram; astro-gram calls it through one function
  (`(value, importer, { base, root, publicDir }) => result`).
- **Discovery** keeps tinyglobby with `followSymbolicLinks: false`: path-guard has no walk.

**Advantages**:
- Closes limitations 1 to 5; the confinement code left in astro-gram is glue.
- The module can be offered to Astro for every content loader.

**Disadvantages**:
- `nodeGuard.resolve` is synchronous (`realpathSync`): it blocks the event loop per image.
- A recipe whose image climbs (`../shared/x.jpg`) now fails; none in the known corpus.
- Two packages to release instead of one; what astro-gram does without the module is an open
  question (see Decision).

**Risk Assessment**:
- **Technical Risk**: Low. Same rules, the matrix and ADR 0012's tests move with them.
- **Schedule Risk**: Medium. A package to set up, then the upstream discussion.
- **Ecosystem Risk**: Medium. `@osdlc/path-guard` is young (first release 2026-10-18, one
  author, breaking minors); the maintainer accepts that. Pin it exactly and re-run the spike
  matrix on each upgrade.

### Option 2: Keep everything in astro-gram, consolidated

**Description**: one internal module with a verified read; no dependency, no extraction.

**Advantages**:
- No new package or dependency.

**Disadvantages**:
- Our code instead of a library that passes the same matrix; nothing reusable upstream.

**Disqualifying Factor** (if applicable): the maintainer prefers a working library and wants the
Astro part reusable.

**Risk Assessment**:
- **Technical Risk**: Low.

### Option 3: `@openclaw/fs-safe`

**Description**: a capability root for reads and walks.

**Advantages**:
- No static leak (it refuses hard links); a walk API.

**Disadvantages**:
- 4.2 MB, 670 files, 11 optional native addons and a Windows executable for a read-only need;
  4 to 16 leaks per 10 000 racing reads with its addon required, against its README's Linux claim.

**Disqualifying Factor** (if applicable): native supply chain out of proportion, and its
headline guarantee did not hold in the matrix.

**Risk Assessment**:
- **Technical Risk**: Medium.
- **Ecosystem Risk**: High.

### Option 4: Node's permission model

**Description**: run the build with `--permission --allow-fs-read`.

**Advantages**:
- Built into Node.

**Disadvantages**:
- Follows symbolic links out of the granted tree (5 leaks); the build needs far more than `base`.

**Disqualifying Factor** (if applicable): it does not provide the property.

**Risk Assessment**:
- **Technical Risk**: High.

## Decision

Option 1, proposed:

1. `@osdlc/path-guard` (exact pin) provides the generic checks and the verified read.
2. An image value may not carry a `..` segment, whatever its form; the rest of ADR 0012's
   resolution table is unchanged.
3. ADR 0012's Astro and Vite rules move to a separate, optional package with no Gram
   dependency, to be proposed upstream to Astro; its name and license (MIT to fit Astro) are
   decided when it is created.

Open, for the maintainer: what astro-gram does with a local image when the module is not
installed, either refuse it (fail closed) or hand it to Astro unchecked as `glob()` does.

## Consequences

### Positive

1. **A FIFO or a directory no longer hangs or crashes a read**, and a leaf swap is refused.
2. **Less of our own security code**: path-guard for the primitives, the module for Astro.
3. **One rule for `..`**: refused, instead of allowed under conditions.

### Negative

1. **Compatibility break**: a climbing image fails with `ASTRO_GRAM_IMAGE_UNSUPPORTED_URL`.
   Mitigation: move the file under the recipe folder, or into `src/assets/` and write `/src/…`.
2. **A young dependency at a security boundary**. Mitigation: exact pin, the spike matrix re-run
   on every upgrade.
3. **Races remain** (9 in 10 000): Node has no per-component no-follow open. Out of the threat
   model.

### Neutral

1. **Platforms**: Linux only in the matrix; macOS and Windows untested, as before.

## Decision Outcome

The spike's acceptance criteria are met by the spike README (threat model, inventory,
candidates, API and boundary, untested platforms), the reproducible matrix and this record.
Follow-up issues, once this ADR is accepted: adopt path-guard in `compile.ts` and `config.ts`;
refuse `..` in images; create the external module and move the image rules and their tests;
then the upstream proposal to Astro.

## Related Decisions

- [ADR-0012: Confine the image files and the recipe discovery to the loader base](0012-confine-local-files-to-the-loader-base.md) -
  superseded once this one is accepted; its rules carry over except `..`.
- [ADR-0002: Delegate Gram processing to the official packages](0002-delegate-to-official-gram-packages.md) -
  Gram's lexical `@use` confinement, which the real-path check completes.
- [ADR-0005: GPL-3.0-or-later with an output exception and MIT stylesheets](0005-gpl-with-output-exception-and-mit-stylesheets.md) -
  the license the external module's own may differ from.

## Links

- [Issue #169](https://github.com/juherr/astro-gram/issues/169) - the spike and the maintainer's decision.
- `spikes/fs-confinement/README.md` - threat model, inventory, findings, candidates, API sketch.
- `spikes/fs-confinement/results/linux-x64.md` - the recorded matrix.
- [@osdlc/path-guard](https://www.npmjs.com/package/@osdlc/path-guard) 0.3.1, read in its
  published tarball.
- [Go `os.Root`](https://pkg.go.dev/os#Root) - the API reference.

## More Information

- **Date:** 2026-12-15
- **Source:** issue #169
- **Related ADRs:** ADR-0002, ADR-0005, ADR-0012

## Audit

### 2026-12-15

**Status:** Pending

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| Spike evidence recorded | spikes/fs-confinement/ | - | compliant |
| Known corpus unaffected by the `..` refusal | carnet-de-saveurs recipes/ | - | compliant |
| path-guard adoption, `..` refusal, external module | src/compile.ts, src/config.ts, src/image.ts | - | pending |

**Summary:** Proposed with the spike's evidence; awaiting the maintainer's approval and the
answer on the module's absence.

**Action Required:** Approve or amend, then open the implementation issues.
