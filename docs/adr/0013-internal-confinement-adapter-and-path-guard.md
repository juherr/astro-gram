---
title: "Confine files through an internal adapter, aiming at @osdlc/path-guard, and refuse `..` in images"
description: "An internal confinement adapter with a stable contract, implemented in-house first, then by @osdlc/path-guard once contributions upstream meet the integration criteria; never claimed atomic; image values lose `..`."
type: adr
category: security
tags:
  - security
  - loader
  - images
  - filesystem
status: superseded
x-superseded-by: 0014-astro-integration-on-path-guard-proposed-upstream.md
created: 2026-12-15
updated: 2026-12-16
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

# ADR-0013: Confine files through an internal adapter, aiming at @osdlc/path-guard, and refuse `..` in images

## Status

Superseded by ADR-0014

## Context

### Background and Problem Statement

ADR 0012 (#111, #138) confines every file the loader reads or hands to Astro. Issue #169 asked
whether the generic part should come from an existing library, go upstream, or be extracted.
The spike (`spikes/fs-confinement/`, its README and `results/linux-x64.md`) measured astro-gram
through its real entry points (`compileGramFile`, `recipeImage`), a proposed verified read,
`is-path-inside` 4.0.0, `@osdlc/path-guard` 0.3.1, `@openclaw/fs-safe` 0.29.0, Node's permission
model and Go 1.24's `os.Root`, on 27 synthetic cases, four deterministic swaps, a round-robin
concurrent-mutation scenario and discovery, on Linux.

### Four guarantees, to keep apart

1. **Lexical validation of a path**: the text, `..` folded, stays under the root. No filesystem
   call; it says nothing about links.
2. **Confinement of the canonical path**: `realpath` of the path lies inside `realpath` of the
   root, at the time of the call. It sees links, not later changes.
3. **Verified read of a regular file**: the content comes from a handle opened without following
   a final link (`O_NOFOLLOW`) and without blocking (`O_NONBLOCK`), which `fstat` says is a
   regular file, and whose dev/ino equal those of the canonical path when it is checked again.
   It proves the handle is the file found at a path inside the root at that moment; it does not
   prove the file lies inside the root: a parent directory swapped out, back and out again across
   the open, the second `realpath` and the `lstat` passes every check and leaks (deterministic
   scenario of the spike). Hard links pass all three guarantees.
4. **Atomic confinement of filesystem operations**: every component resolved from a directory
   handle, no link followed out of the root, as Go's `os.Root` (`openat`) or Linux `openat2`
   (`RESOLVE_BENEATH`) do. Node exposes neither; only Go reached zero leaks in the race.

Only the first three are reachable from Node without native code. The threat model of the spike
README excludes a concurrent hostile writer, so the first three are what astro-gram promises.

### Current Limitations

1. **The generic code is repeated**: `isInside` and one canonical-path pattern, written four
   times (`compile.ts`, `config.ts`, twice in `image.ts`).
2. **Silent fallback**: each copy resolves the root with `realpath(root).catch(() => root)`, so an
   unreadable or missing root is compared as written instead of failing.
3. **No verified read**: a FIFO (a `@use`d module, `.gram/config.yaml`) hangs `readFile` and the
   process cannot exit (`compileGramFile`: `HANG`); content is read by path after the check.
4. **`..` in images**: ADR 0012 accepts `../` in a `.`-prefixed image that stays inside `base`,
   one more lexical branch to maintain.

## Decision Drivers

### Primary Decision Drivers

1. **Claim only what is shown**: each guarantee is named, and the spike shows where it stops.
2. **ADR 0012's escapes stay closed**, and its real `astro build` and `astro dev` regression tests
   (`test/integration/image-escape-build.test.ts`, the watcher tests) keep running unchanged.
3. **The known corpus keeps building**: Carnet de saveurs (`main` at `ecb3c8f`, read-only scan,
   2026-12-15) has 229 recipes, 225 `image` values, all bare `images/<file>`, none with `..`,
   `./`, `/` or a scheme; no `@use`, no symbolic link and no `.gram/config.yaml` under `recipes/`.

### Secondary Decision Drivers

1. **Keep the security contract, share the primitives**: astro-gram owns what it promises; the
   generic primitives are worth maintaining with other projects rather than alone.
2. **Dependencies judged on objective criteria** (below), not on age or size alone: a small
   library is easier to audit, which is not a guarantee in itself.
3. **`@osdlc/path-guard` is a fitting base**: it already offers `realPathInside`,
   `existingPathInside`, `openContainedFile`, `readContainedFile`, `nodeGuard` and
   `nodeResolver`, with a Rust twin sharing one conformance fixture; it is young enough
   (0.3.1) for contributions to shape its architecture.

## Considered Options

### Option 1: An internal adapter with a stable contract, path-guard as the upstream target

**Description**: three layers. astro-gram keeps its business rules (Astro, Vite, Gram); they call
an internal confinement adapter whose contract is astro-gram's; the adapter is implemented with
`node:` modules first, and with `@osdlc/path-guard`'s primitives once they meet the integration
criteria, after contributing upstream what they lack.

```
astro-gram           business rules: Astro, Vite, Gram (image.ts, compile.ts, config.ts, loader.ts)
  internal adapter   stable contract, independent of any library
    implementation   node:fs first; later @osdlc/path-guard (generic security primitives)
      Node.js filesystem
```

**Technical Characteristics** (the adapter's contract):
- No import of Astro, Vite or Gram.
- Asynchronous, typed, capability-oriented: a root opened once (its canonical path resolved
  once, failing with a structured error), then `locate(path)` (guarantees 1 and 2, `missing` as
  a result) and `readFile(path)` (guarantee 3).
- Structured errors of its own (`outside-lexical`, `outside-real`, `missing`, `not-file`,
  `identity-changed`, `root-unavailable`…), mapped to `ASTRO_GRAM_*` diagnostics by the callers;
  a library's errors never reach the callers.
- An explicit symbolic-link policy per call (`follow-inside` or `refuse`), no default hidden in
  the callers.
- `O_NOFOLLOW` where the platform defines it; where it does not (Windows), the result says so
  instead of dropping the flag silently.
- Contract tests from the spike's corpus, runnable without Astro, run against whichever
  implementation sits behind the adapter: swapping in path-guard must pass them unchanged.
- Not a workspace package or a repository of its own.

**Advantages**:
- Closes limitations 1 to 3 now, without a new dependency.
- astro-gram keeps the security contract; the generic primitives can be shared upstream.
- Switching implementation, or staying in-house, changes no caller.

**Disadvantages**:
- Our code at the boundary until path-guard meets the criteria; upstream work with no
  guarantee of acceptance.

**Risk Assessment**:
- **Technical Risk**: Low. Same rules; the corpus and ADR 0012's tests pin them.
- **Schedule Risk**: Medium. Contributions follow the upstream maintainer's pace.
- **Ecosystem Risk**: Low. No dependency until the criteria hold; the in-house implementation
  stays the fallback.

### Option 2: An external package now, the Astro rules in an optional module

**Description**: publish the generic part, and move ADR 0012's image rules to an optional
package proposed upstream to Astro.

**Advantages**:
- Reusable now.

**Disadvantages**:
- Two packages to release and audit for one consumer; an optional module leaves sites without
  it exposed to the escapes ADR 0012 closed.

**Disqualifying Factor** (if applicable): premature: no second consumer; the extraction stays
possible through Option 1.

**Risk Assessment**:
- **Schedule Risk**: Medium.
- **Ecosystem Risk**: Medium.

### Option 3: Depend on a library directly at each call site

**Description**: call `@osdlc/path-guard` or `@openclaw/fs-safe` from `compile.ts`, `config.ts`
and `image.ts`.

**Advantages**:
- Less code of ours.

**Disadvantages**:
- Ties every caller to one library's API and errors; neither library meets the criteria yet
  (table below).
- Takes path-guard as it is, without contributing what astro-gram needs.

**Disqualifying Factor** (if applicable): a library sits behind Option 1's adapter instead.

**Risk Assessment**:
- **Ecosystem Risk**: Medium.

### Option 4: Node's permission model

**Description**: run the build with `--permission --allow-fs-read`.

**Advantages**:
- Built into Node.

**Disadvantages**:
- Follows links out of the granted tree (5 leaks) and hangs on a FIFO; the build needs far more
  than `base`.

**Disqualifying Factor** (if applicable): it does not provide guarantee 2.

**Risk Assessment**:
- **Technical Risk**: High.

## Decision

Option 1, proposed:

1. **Short term**: an internal confinement adapter, with the contract of Option 1 and no new
   dependency, provides guarantees 1 to 3 and never claims guarantee 4. The silent
   `realpath(root)` fallback goes: a root that cannot be resolved is an error.
2. **Medium term**: contribute to `@osdlc/path-guard` what astro-gram needs, in this order:

| Priority | Contribution upstream |
|---|---|
| P1 | an entirely asynchronous resolution API (today `nodeGuard` resolves with `realpathSync`) |
| P1 | a stronger verified read (`O_NOFOLLOW`, regular-file check) and precise documentation of the residual guarantees (the out-back-out parent swap, hard links) |
| P1 | tests enriched with the spike's generic corpus |
| P2 | a capability-oriented API with a reusable canonical root |
| P2 | stronger Linux, macOS and Windows tests |
| P2 | clarified symbolic-link resolution policies |
| P3 | API stabilisation towards 1.0 |

   Contributions carry only generic, synthetic material: nothing from the Astro report of #149
   or the fs-safe finding of #171 until their disclosure is decided. The spike code is
   GPL-3.0-or-later and its only author is the maintainer; contributing it under path-guard's
   MIT OR Apache-2.0 is his decision, made per contribution.
3. **Eventually**: the adapter's implementation switches to path-guard's primitives when it meets
   every integration criterion below and passes the adapter's contract tests unchanged.
   Adoption depends on the guarantees the tests demonstrate, never on the library's size or
   reputation.
4. **Fallback**: if the upstream collaboration does not succeed, the in-house implementation
   stays; nothing in the callers changes either way.
5. An image value may not carry a `..` segment, whatever its form, refused unprobed with
   `ASTRO_GRAM_IMAGE_UNSUPPORTED_URL`; the rest of ADR 0012's resolution table is unchanged.
6. ADR 0012's Astro and Vite rules (grammar, `/@`, `publicDir` then `root`, alias refusal,
   `astroFindsFilePath`, watcher paths) stay in astro-gram, above the adapter.

Integration criteria, assessed today:

| Criterion | What is checked | `@osdlc/path-guard` 0.3.1 | `@openclaw/fs-safe` 0.29.0 |
|---|---|---|---|
| Guarantees covered | the spike matrix: guarantees 1 to 3, no leak but hard links, no hang | yes (refuses `sub/../a.txt`, absolute inputs) | yes |
| Auditability | size, readable source, no native or binary code | ~100 kB, readable | 4.2 MB, 670 files, native addons, a `.exe` |
| Maintenance | releases, issue and advisory response | 7 releases in 4 days (2026-10), one author | 87 releases since 2026-05 |
| Portability | Linux, macOS and Windows in its CI, Node ≥ 22.23.4 | claimed, untested here | claimed, untested here |
| Security policy | `SECURITY.md`, a private reporting channel | yes | yes |
| Stability of the API used | the functions astro-gram would call, across minors | breaking minors without deprecation | breaking migrations |
| Dependency chain | runtime dependencies, provenance | none | `jszip`, 11 optional native packages |
| Its own claims hold | the matrix agrees with its README | yes (its TSDoc documents the race) | not yet: #171 (documented best-effort, see the 2026-12-16 audit) |

Neither library meets every criterion today; path-guard is the target, fs-safe is not pursued.

## Consequences

### Positive

1. **The security contract stays astro-gram's**, while the generic primitives can be shared.
2. **A FIFO or a directory no longer hangs or crashes a read**; a final link swapped in after
   the check is refused (`O_NOFOLLOW`).
3. **Explicit failures**: an unresolvable root is reported, not compared as written.
4. **Honest guarantees**: the documentation names what the adapter does not prove.

### Negative

1. **Compatibility break**: a climbing image fails. Mitigation: move the file under the recipe
   folder, or into `src/assets/` and write `/src/…`.
2. **Races remain**: a parent swapped out, back and out again still leaks (6 in 10 000 racing
   reads for the proposed read, 0 for Go). Out of the threat model; documented.
3. **Vite still reads by path later**: an accepted image is reopened by Vite, outside the adapter.

### Neutral

1. **Platforms**: Linux only in the matrix; macOS and Windows untested, as before.

## Decision Outcome

The spike's acceptance criteria are met by the spike README (threat model, inventory, guarantees,
candidates, API and boundary, untested platforms), the reproducible matrix and this record.
Follow-ups, since this ADR was accepted:

- P1: the internal adapter, its in-house implementation and contract tests; the callers moved to it.
- P1: the upstream contributions to `@osdlc/path-guard` of the Decision's table, starting with
  an issue there that proposes them.
- P1: #171, `@openclaw/fs-safe`'s behaviour under concurrent swaps, independent of #149.
- P1: ADR 0012's real `astro build` / `astro dev` regression tests kept as they are, images included.
- P1: refuse `..` in image values.
- P2: the corpus reused by the property-based tests of #96.
- P2: the adapter's contract tests on Linux, macOS and Windows.
- P3: the switch to path-guard behind the adapter, once the criteria hold.

## Related Decisions

- [ADR-0012: Confine the image files and the recipe discovery to the loader base](0012-confine-local-files-to-the-loader-base.md) -
  superseded by this one; its rules carry over except `..`.
- [ADR-0002: Delegate Gram processing to the official packages](0002-delegate-to-official-gram-packages.md) -
  Gram's lexical `@use` confinement, which guarantee 2 completes.

## Links

- [Issue #169](https://github.com/juherr/astro-gram/issues/169) - the spike and the maintainer's review.
- [Issue #171](https://github.com/juherr/astro-gram/issues/171) - fs-safe under concurrent swaps.
- `spikes/fs-confinement/README.md` - threat model, inventory, findings, candidates, API sketch.
- `spikes/fs-confinement/results/linux-x64.md` - the recorded matrix.
- [Issue #96](https://github.com/juherr/astro-gram/issues/96) - property-based tests.
- [@osdlc/path-guard](https://www.npmjs.com/package/@osdlc/path-guard) and its
  [repository](https://github.com/osdlc/osdlc/tree/main/packages/ts/path-guard) - the upstream target.
- [Go `os.Root`](https://pkg.go.dev/os#Root) - the reference for guarantee 4.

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
| Known corpus unaffected by the `..` refusal | carnet-de-saveurs recipes/ | - | compliant |
| Internal adapter, verified read, `..` refusal | src/paths.ts, src/compile.ts, src/config.ts, src/image.ts | - | pending |

**Summary:** Proposed with the spike's evidence, after the maintainer's reviews of PR #170
(internal adapter, upstream strategy for `@osdlc/path-guard`).

**Action Required:** Approve or amend, then open the implementation issues.

### 2026-12-15

**Status:** Partial

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| Accepted by the maintainer; ADR-0012 marked superseded | docs/adr/ | - | compliant |
| `..` refused in every image value, before any probe | src/image.ts | - | compliant |
| Internal adapter, verified read, callers moved to it | src/paths.ts, src/compile.ts, src/config.ts, src/image.ts | - | pending |
| Upstream contributions to `@osdlc/path-guard` | - | - | pending |

**Summary:** Accepted by the maintainer on 2026-12-15, after the review of PR #170. The `..`
refusal ships with this acceptance; the adapter and the upstream work follow in their own changes.

**Action Required:** Implement the internal adapter and its contract tests; propose the
contributions upstream.

### 2026-12-16

**Status:** Partial

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| Internal adapter (`openRoot`, `locate`, `readFile`), no Astro, Vite or Gram import, no new dependency | src/confinement.ts | - | compliant |
| Guarantees 1 to 3 only; guarantee 4 never claimed; `O_NOFOLLOW` reported where Node lacks it | src/confinement.ts, README.md | - | compliant |
| Callers moved to it; the four `realpath(root).catch(() => root)` fallbacks removed | src/compile.ts, src/config.ts, src/image.ts | - | compliant |
| A base that cannot be resolved or listed fails with `ASTRO_GRAM_BASE_UNAVAILABLE`, never an empty collection | src/config.ts, src/loader.ts | - | compliant |
| Contract tests (the spike's 27 cases), minimal guarantees apart from implementation limitations | test/confinement-contract.ts | - | compliant |
| ADR 0012's real `astro build` / `astro dev` regression tests unchanged | test/integration/image-escape-*.test.ts | - | compliant |
| Upstream contributions to `@osdlc/path-guard` | - | - | pending |
| Contract tests on macOS and Windows | - | - | pending |
| Switch of the adapter's implementation to path-guard | - | - | pending |

**Summary:** The internal adapter and its in-house implementation ship in PR #173, with the
callers moved to it. The upstream work has started with
[osdlc/osdlc#1330](https://github.com/osdlc/osdlc/issues/1330), which awaits its maintainer's
answer; no contribution has been made yet. The switch behind the adapter waits on the
integration criteria.

**Action Required:** Follow the upstream issue; run the contract tests on macOS and Windows (P2).

### 2026-12-16

**Status:** Compliant

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| Superseded by ADR-0014; every decision carries over except decision 6 and the rejection of Option 2 | docs/adr/0014-astro-integration-on-path-guard-proposed-upstream.md | - | compliant |

**Summary:** Superseded by [ADR-0014](0014-astro-integration-on-path-guard-proposed-upstream.md)
on 2026-12-16, accepted by the maintainer: the Astro and Vite rules go to an Astro integration
built on `@osdlc/path-guard`, proposed upstream and reused by astro-gram. The rest of this
record is left as it was.

### 2026-12-16

**Status:** Compliant

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| fs-safe's reads under concurrent swaps are documented best-effort, not a defect (#171) | spikes/fs-confinement/README.md | - | compliant |

**Summary:** #171 is settled without a report. A minimal reproduction outside the spike
harness (one candidate, no other reader) still returns the outside file: 5 to 16 reads in
10 000 for `Root.readText`, with the native addon loaded and `FS_SAFE_NATIVE_MODE=require`.
fs-safe documents it: its *kernel-atomic* label covers the native `openBeneath()` only, while
root reads keep a `best-effort` contract ("This is not an atomic kernel pathname/open
primitive, so the namespace can still change after the final observation", security model),
and `Root.read()` reports `containment: 'best-effort'` on this machine. The finding may be
public; fs-safe stays not pursued for the other criteria of the table.
