---
title: "Validate the npm package with a tarball check and consumer builds"
description: "The packed tarball is checked by a project script (exports targets, files, import closure) and installed into real Astro sites that build and type-check every public export; publint and arethetypeswrong are evaluated but not adopted as gates."
type: adr
category: distribution
tags:
  - packaging
  - npm
  - testing
status: accepted
created: 2026-12-07
updated: 2026-12-07
author: Julien Herr
project: astro-gram
technologies:
  - npm
  - astro
  - typescript
  - vitest
audience:
  - developers
  - contributors
related:
  - 0004-ship-sources-without-build-step.md
  - 0006-isolated-npm-publication-with-provenance.md
---

# ADR-0009: Validate the npm package with a tarball check and consumer builds

## Status

Accepted

## Context

### Background and Problem Statement

astro-gram ships its TypeScript and `.astro` sources without a build step (ADR-0004): the
`exports` of `package.json` point at `src/` files, and the consumer site's Astro and Vite compile
them. Before #90, `test/integration/packaged-build.test.ts` installed the `npm pack` tarball into a
temporary site with npm, Bun and pnpm and built it, but nothing checked that every public export
was packed, that its types reached the consumer, or that the tarball held nothing it should not.
Issue #90 asks for that validation before the first public release.

### Current Limitations

1. **A broken type-only import passes the consumer build**: measured on a mutated tarball whose
   `json-ld.ts` imports a missing `./nope.ts` with `import type`, `astro build` exits 0 (type-only
   imports are erased) and `astro check` exits 0 (it does not report errors located in
   `node_modules`); the public types silently become `any`.
2. **A build only sees what a page imports**: a dropped module that no built page reaches goes
   unnoticed.
3. **Generic package analyzers assume a built package**: publint and arethetypeswrong target
   compiled JavaScript, CommonJS and plain TypeScript resolution, which this package does not use.

## Decision Drivers

### Primary Decision Drivers

1. **Test what ships**: the checks run on the real `npm pack` tarball and in sites that install
   it, not on the repository tree.
2. **Keep ADR-0004**: no build step and no generated declarations only to please an analyzer.
3. **A reliable, non-redundant signal**: a gate must fail on real defects and pass the real
   package.

### Secondary Decision Drivers

1. **Package managers sites use**: npm, Bun and pnpm (strict layout), and the declared floor
   versions (`ASTRO_GRAM_FLOOR=1`).
2. **Cost**: measured locally with warm caches, the packaged-build test went from 10.3 s to
   18.9 s (normal) and from 4.7 s to 9.6 s (floor), mostly one `astro check` per package manager.

## Considered Options

### Option 1: Project tarball check and consumer builds with typed misuse probes

**Description**: `bun run check:package` packs the package and runs `test/package-check.ts` on
the tarball; the packaged-build test's consumer site builds pages that use every export and runs
`astro check` on a typed file that misuses each export under `@ts-expect-error`.

**Technical Characteristics**:
- Pure checks with unit tests on synthetic inputs: every `exports` leaf (nested conditions
  included) is packed, required files present, forbidden files and local paths absent, and every
  import reachable from an export (type-only, dynamic, `.astro`, CSS `@import`) resolves to a
  packed file or a declared dependency.
- Consumer: dependencies resolve inside the site's own `node_modules`; an npm-only negative case
  breaks a type import of the installed package and expects `astro check` to fail.
- Runs in CI's `verify` job and in the release workflow's unprivileged `build` job.

**Advantages**:
- Catches the cases measured as missed by the analyzers: a dropped `.astro` file and a broken
  internal (type-only) import.
- Works with raw sources and `.astro` files; no new dependency.

**Disadvantages**:
- Project code to maintain; the packaged-build test is about twice as slow.

**Risk Assessment**:
- **Technical Risk**: Low. The checks are unit-tested, including negative cases.
- **Schedule Risk**: Low. Implemented in the #90 pull request.
- **Ecosystem Risk**: Medium. The typed probes depend on `astro check` behaviour (skipping
  `node_modules` diagnostics), which an Astro release could change.

### Option 2: publint as a gate

**Description**: `publint run <tarball> --strict` with `publint@0.3.25` pinned as a
devDependency.

**Technical Characteristics**:
- Lints the manifest and the packed files.

**Advantages**:
- No false positive on the real tarball; fails when an `exports` target is missing.

**Disadvantages**:
- Its signal on this package is the `exports`-versus-tarball comparison that Option 1 already
  makes; blind to a dropped `.astro` file and a broken internal import.

**Disqualifying Factor** (if applicable): redundant with Option 1, which covers more.

**Risk Assessment**:
- **Technical Risk**: Low. Reliable, but adds no signal.

### Option 3: arethetypeswrong as a gate

**Description**: `attw <tarball> --profile esm-only --exclude-entrypoints ./components
./styles.css ./components.css` with `@arethetypeswrong/cli@0.18.5` pinned.

**Technical Characteristics**:
- Resolves each entry point with TypeScript under several module resolution modes.

**Advantages**:
- Catches a broken internal type import in the checked entry points.

**Disadvantages**:
- Fails the real package without narrowing, on analyzer assumptions: `node10` resolution, CommonJS
  consumers, CSS exports and `.astro` re-exports plain TypeScript cannot resolve.
- Narrowed to pass, it leaves `astro-gram/components` unchecked and uses its bundled TypeScript
  5.6, not the project's 6.0.

**Disqualifying Factor** (if applicable): what it uniquely catches is covered by Option 1's
import-closure check and typed probes.

**Risk Assessment**:
- **Technical Risk**: Medium. Needs exclusions that hide a whole entry point.

### Option 4: Build JavaScript and declarations to satisfy the analyzers

**Description**: compile `dist/` with `.d.ts` files so that generic analyzers pass.

**Technical Characteristics**:
- Adds a build step and generated output.

**Advantages**:
- Standard shape for publint and arethetypeswrong.

**Disadvantages**:
- `.astro` components still ship as sources; the build output must be kept in sync.

**Disqualifying Factor** (if applicable): contradicts ADR-0004, which is accepted.

**Risk Assessment**:
- **Technical Risk**: High. Changes what ships.

## Decision

The npm package is validated by Option 1: `bun run check:package` on the real tarball and the
packaged-build test's consumer sites (npm, Bun, pnpm, and floor mode), which build every public
export and type-check each with misuse probes. publint and arethetypeswrong are not adopted as
gates; they may be reconsidered if they gain a signal Option 1 lacks.

## Consequences

### Positive

1. **Defects caught before publication**: a missing export target, a dropped internal module or
   `.astro` file, a broken type import, a leaked file or a dependency resolved outside the
   consumer fail CI; the tarball check also runs in the release `build` job, before publication.
2. **Public API is explicit**: the `exports` entry points are what the tests cover and what
   CONTRIBUTING declares compatible.

### Negative

1. **Slower packaged-build test**: about twice as long locally; cold CI caches add more.
2. **Coupling to `astro check`**: if Astro starts reporting `node_modules` diagnostics, the typed
   probes still hold, but the negative case's reason must be re-read.

### Neutral

1. **Analyzers stay outside the toolchain**: CONTRIBUTING records why, with the versions run.

## Decision Outcome

Implemented on the #90 branch: `test/package-check.ts` and its unit tests,
`scripts/check-package.ts`, the consumer coverage of `packaged-build.test.ts`, and the CI steps.
The tarball check passes on the real package and fails on each synthetic negative case; the
npm consumer fails `astro check` when a type import of the installed package is broken.

## Related Decisions

- [ADR-0004: Ship TypeScript and Astro sources without a build step](0004-ship-sources-without-build-step.md) - the constraint this validation works within.
- [ADR-0006: Publish to npm with provenance from an isolated job](0006-isolated-npm-publication-with-provenance.md) - the release `build` job runs the tarball check before publication.

## Links

- [CONTRIBUTING *Package validation*](../../CONTRIBUTING.md#package-validation) - commands and analyzer limitations.
- [README *Compatibility*](../../README.md#compatibility) - supported consumer environment.
- [`test/package-check.ts`](../../test/package-check.ts) - the tarball checks.
- [`test/integration/packaged-build.test.ts`](../../test/integration/packaged-build.test.ts) - the consumer sites.

## More Information

- **Date:** 2026-12-07
- **Source:** issue #90; commits `b05e7b2`, `b77c602`, `3367e23`, `801a7fa`, `e172214`.
- **Related ADRs:** ADR-0004, ADR-0006.

## Audit

### 2026-12-07

**Status:** Compliant

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| Tarball check on the packed package | `scripts/check-package.ts`, `test/package-check.ts`, `package.json` | `scripts.check:package` | compliant |
| Tarball check in CI and before publication | `.github/workflows/ci.yml`, `.github/workflows/release.yml` | job `verify`, job `build` | compliant |
| Consumer builds with typed misuse probes | `test/integration/packaged-build.test.ts` | - | compliant |

**Summary:** Accepted by the maintainer on 2026-12-07, with its implementation on the #90 branch;
checked the scripts, tests and workflows against the decision.

**Action Required:** None
