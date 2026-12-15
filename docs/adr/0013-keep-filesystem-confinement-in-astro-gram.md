---
title: "Keep filesystem confinement in astro-gram, without a library of its own or a dependency"
description: "The #169 spike found the generic part of the confinement too small to extract and no candidate worth depending on yet: consolidate it in one internal module, close the non-regular-file and check-then-read gaps, and revisit @osdlc/path-guard against explicit criteria."
type: adr
category: security
tags:
  - security
  - loader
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
---

# ADR-0013: Keep filesystem confinement in astro-gram, without a library of its own or a dependency

## Status

Proposed

## Context

### Background and Problem Statement

ADR 0012 (#111, #138) confines every file the loader reads or hands to Astro: recipes, `@use`
modules, `.gram/config.yaml`, local images, and the recipe glob. Issue #169 asks whether the
generic part should come from an existing library, go upstream, or become a standalone package
(`fs-confinement`), keeping the Astro and Vite policies here.

The spike (`spikes/fs-confinement/`, its README and `results/linux-x64.md`) inventoried the checks,
wrote the threat model, and ran 27 synthetic cases, a concurrent-mutation scenario, a discovery
scenario and two boundary tables against astro-gram's code, `is-path-inside` 4.0.0,
`@osdlc/path-guard` 0.3.1, `@openclaw/fs-safe` 0.29.0, Node's permission model and Go 1.24's
`os.Root`, on Linux.

### Current Limitations

1. **The generic part is small and repeated**: `isInside` (`src/paths.ts`, four lines) and one
   pattern, real path inside the real root then read the real path, written four times
   (`compile.ts`, `config.ts`, twice in `image.ts`). The rest of ADR 0012 (the `image` grammar,
   the `/@` namespace, `publicDir` before `root`, the `astroFindsFilePath` URL round trip, watcher
   paths, diagnostics) is about how Astro and Vite read a value.
2. **A non-regular file hangs the build**: `readFile` on a FIFO (a `@use`d module or
   `.gram/config.yaml`) blocks forever, and the process cannot exit. Git cannot commit a FIFO,
   so a contributed recipe cannot plant one.
3. **Check, then read by path**: a parent directory swapped between `realpath` and `readFile`
   escapes (shown deterministically, and 433 times in 10 000 racing reads). A concurrent hostile
   writer is outside the threat model, but a verified read narrows the window at no cost.
4. **Hard links** pass every path check; Git cannot commit them.

## Decision Drivers

### Primary Decision Drivers

1. **Evidence over READMEs**: a candidate is judged by the matrix, not its claims.
2. **Supply chain of a security boundary**: a dependency there is trusted with the property the
   loader promises; its size, native code, age and maintainers are part of the risk.
3. **ADR 0012 stays as it is**: no change to accepted input or to the release gates.

### Secondary Decision Drivers

1. **Ecosystem libraries are preferred over hand-written generic code** (the maintainer's stated
   preference), when one fits and adds something.
2. **Licensing**: astro-gram is GPL-3.0-or-later; an extracted package would need its own license
   decision, and contributions keep their authors' copyright (ADR 0010).

## Considered Options

### Option 1: No extraction, no dependency; consolidate internally

**Description**: one internal module (`src/paths.ts` or a new `src/confine.ts`) holds the
lexical check, the real-path check with `missing` as a result, and a verified read of regular
files; `compile.ts`, `config.ts` and `image.ts` call it. The adapters stay where they are.

**Technical Characteristics**:
- Read through a handle opened `O_RDONLY | O_NONBLOCK`, refused unless `fstat` says a regular
  file whose `dev`/`ino` match `lstat` of the real path (the `@osdlc/path-guard` technique).
- `realpath(root)` resolved once per load instead of per call.

**Advantages**:
- Closes limitations 2 and 3 (leaf swap; the parent window shrinks), with tests from the corpus.
- No new code to publish, no new dependency, no license question.

**Disadvantages**:
- The verified read stays our code; a defect there is ours to find.

**Risk Assessment**:
- **Technical Risk**: Low. Same checks, one place; the corpus and the ADR 0012 tests pin them.
- **Schedule Risk**: Low. One pull request.
- **Ecosystem Risk**: Low. None added.

### Option 2: Depend on `@osdlc/path-guard`

**Description**: use `realPathInside` and `readContainedFile` for the generic part.

**Technical Characteristics**:
- MIT OR Apache-2.0, no dependency, ~100 kB; no leak but the hard link in the static matrix; 9
  leaks in 10 000 racing reads, a window its TSDoc documents.

**Advantages**:
- The verified read and the non-blocking open come ready-made.

**Disadvantages**:
- First released 2026-10-18 (seven versions in four days), one author, breaking minors without
  deprecations; a synchronous resolver; `resolve` refuses every `..` segment and absolute input,
  which ADR 0012 accepts for `./…` and `/…` images, so only the low-level helpers fit.

**Disqualifying Factor** (if applicable): too young for a security boundary today; revisit (see
Decision).

**Risk Assessment**:
- **Technical Risk**: Low. Small, readable code.
- **Ecosystem Risk**: Medium. Maturity and bus factor.

### Option 3: Depend on `@openclaw/fs-safe`

**Description**: use a capability root (`root(base).readText`, `Root.walk`).

**Technical Characteristics**:
- The only candidate with no static leak (it refuses hard links); 4 to 16 leaks per 10 000 racing
  reads over two runs, with its native addon loaded and required, against its README's Linux claim.

**Advantages**:
- Broadest coverage, including discovery.

**Disadvantages**:
- 4.2 MB, 670 files, 11 optional native addons and a Windows executable for a read-only need;
  87 releases since 2026-05-06 with breaking migrations.

**Disqualifying Factor** (if applicable): size and native supply chain out of proportion to the
need, and a measured gap in its headline guarantee.

**Risk Assessment**:
- **Technical Risk**: Medium. Unexplained race leaks.
- **Ecosystem Risk**: High. Native binaries and churn.

### Option 4: Extract a standalone `fs-confinement` package

**Description**: publish the generic part as its own package.

**Technical Characteristics**:
- The generic part is the API sketch of the spike README: a few dozen lines.

**Advantages**:
- Reusable by other Gram loaders, site generators or import tools.

**Disadvantages**:
- A new security-sensitive package to release, audit and answer advisories for, holding less
  than the candidates above; a license to choose for it.

**Disqualifying Factor** (if applicable): no second consumer yet; Option 1 makes it a later,
cheap move if one appears.

**Risk Assessment**:
- **Technical Risk**: Low.
- **Schedule Risk**: Medium. Packaging, release and licensing work.
- **Ecosystem Risk**: Medium. Maintenance of a security package.

### Option 5: Node's permission model

**Description**: run the build with `--permission --allow-fs-read`.

**Technical Characteristics**:
- Process-wide; it follows symbolic links out of the granted tree (5 leaks in the matrix).

**Advantages**:
- Built into Node, no dependency; enforced below the loader, for every module of the build.

**Disadvantages**:
- Grants paths, not a root for untrusted names: a link inside the granted tree leads anywhere.
- The build must also be granted `node_modules`, the project, Vite's caches and temporary files.

**Disqualifying Factor** (if applicable): does not confine through links, and the build needs to
read far more than `base`.

**Risk Assessment**:
- **Technical Risk**: High. It does not provide the property.

## Decision

Option 1, proposed. astro-gram keeps its confinement code, consolidated in one internal module,
with the verified regular-file read; no package is extracted and no dependency added. The
spike's corpus becomes the unit-test corpus of that module and of #96. ADR 0012's policy and
diagnostics do not change.

Revisit Option 2 (or any other library) when all of these hold: a year of releases without a
breaking minor, a second maintainer or an independent review, an async API, and the spike's
matrix passing as well as astro-gram's code. Revisit Option 4 when a second consumer needs the
same primitives. No upstream contribution is proposed: Gram already confines `@use` lexically,
and the Astro importer defect is ADR 0012's pending private advisory, unchanged here.

## Consequences

### Positive

1. **Two gaps closed**: a FIFO or directory no longer hangs or crashes a read, and a leaf swapped
   for a link between check and read is refused.
2. **One place to review**: the four copies of the real-path pattern become one.

### Negative

1. **The code stays ours**: no external maintainer shares the review. Mitigation: the corpus as
   tests, and the revisit criteria above.
2. **Races remain**: Node has no per-component no-follow open; only Go-style `openat` (a native
   addon or Node core) would close them. Out of the threat model, documented in the README.

### Neutral

1. **Platforms**: the matrix ran on Linux only; macOS (APFS normalisation and case) and Windows
   are untested, as before.

## Decision Outcome

The spike's acceptance criteria are met by the README (threat model, inventory, candidates,
API and boundary, untested platforms), the reproducible matrix and this record. The follow-up is
one issue for the internal module and the verified read, to open once this ADR is approved.

## Related Decisions

- [ADR-0012: Confine the image files and the recipe discovery to the loader base](0012-confine-local-files-to-the-loader-base.md) -
  the policy whose generic part this decision keeps in place.
- [ADR-0002: Delegate Gram processing to the official packages](0002-delegate-to-official-gram-packages.md) -
  Gram's lexical `@use` confinement, which the real-path check completes.

## Links

- [Issue #169](https://github.com/juherr/astro-gram/issues/169) - the spike.
- `spikes/fs-confinement/README.md` - threat model, inventory, findings, candidates, API sketch.
- `spikes/fs-confinement/results/linux-x64.md` - the recorded matrix.
- [Issue #96](https://github.com/juherr/astro-gram/issues/96) - property-based tests, to reuse the corpus.
- [@osdlc/path-guard](https://www.npmjs.com/package/@osdlc/path-guard),
  [@openclaw/fs-safe](https://www.npmjs.com/package/@openclaw/fs-safe),
  [is-path-inside](https://www.npmjs.com/package/is-path-inside) - the candidates, read in their
  published tarballs.
- [Go `os.Root`](https://pkg.go.dev/os#Root) - the API reference.

## More Information

- **Date:** 2026-12-15
- **Source:** issue #169
- **Related ADRs:** ADR-0002, ADR-0012

## Audit

### 2026-12-15

**Status:** Pending

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| Spike evidence recorded | spikes/fs-confinement/ | - | compliant |
| Internal module and verified read | src/paths.ts, src/compile.ts, src/config.ts, src/image.ts | - | pending |

**Summary:** Proposed with the spike's evidence; awaiting the maintainer's approval.

**Action Required:** Approve or amend, then open the implementation issue.
