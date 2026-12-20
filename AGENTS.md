# AGENTS.md

This file provides guidance to coding agents (Claude Code, Codex and any tool that reads
`AGENTS.md`) when working with code in this repository. It is the single shared source of agent
instructions: `CLAUDE.md` imports it and adds only what is specific to Claude Code. Human
contributors start with `CONTRIBUTING.md`, which covers the workflow, review, compatibility and
licensing policies this file does not repeat.

astro-gram is an Astro content loader and component set for [Gram](https://gram-lang.org) recipes
(`.gram` files). `README.md` is the user-facing reference (options, conventions, limitations);
`docs/roadmap.md` tracks milestones and upstream proposals; `docs/research.md` holds the research
behind decisions (Gram packages, structured data, licensing).

Architectural decisions are recorded in `docs/adr/` (Structured MADR). Follow the `accepted`
ones; to change one, add a new ADR that supersedes it rather than editing the code against it.
`proposed` ADRs need the maintainer's approval. `scripts/validate-adrs.sh` validates them as the
CI `adr` job does (`docs/adr/README.md`). The accepted ones:

- 0001: ship an Astro Content Layer loader.
- 0002: delegate Gram processing (parsing, composition, compilation, rendering) to the official
  `@gram-lang/*` packages.
- 0003: offer the official renderer HTML and native components built from the compiled model.
- 0004: ship TypeScript and Astro sources without a build step.
- 0005: GPL-3.0-or-later with a GPLv3 Section 7 output exception and MIT stylesheets, under
  REUSE 3.3.
- 0006: publish to npm with provenance from an isolated job.
- 0007: an Astro-specific quality toolchain (ESLint and Prettier with their Astro plugins, Vitest
  V8 coverage gated on Codecov with a local floor).
- 0008: a pinned, locally reproducible security scanning toolchain (actionlint, zizmor,
  OSV-Scanner, Gitleaks, Semgrep CE), with exceptions only in reviewed files.
- 0009: validate the npm package with a tarball check (exports targets, files, import closure)
  and consumer builds that type-check every public export; publint and arethetypeswrong are not
  gates.
- 0010: accept contributions inbound = outbound, under the license of the file they go into,
  without a CLA or DCO sign-off; contributors keep their copyright.
- 0011: consolidate the mandatory CI checks into one aggregate gate per workflow
  (`quality-gate`, `security-gate`), failing closed; CODEOWNERS stays advisory until a ruleset
  requires review.
- 0015: Gram owns the recipe semantics and their formatting; astro-gram stays the Astro adapter,
  one package with independent entry points; a primitive is extracted only on evidence (several
  maintained consumers, a stable generic contract, not Gram's); `src/view.ts` stays pure (no DOM,
  no Astro at run time); client code in three cases (build-time output, controllers with no
  Gram import, Gram in the browser), each needing its own decision before it ships; recipe,
  session, component instance and canonical steps instance (`stepIdPrefix`) kept distinct;
  temporary adapters removed by the criteria of its Decision 5.
- 0017: confine the files a recipe reaches to the loader base (it supersedes 0014, 0013 and
  0012; their rules carry over): non-http `image` values keep to a grammar, carry no `..` segment and must be
  existing files inside `base` (or, for `/…`, the public directory or the project), symbolic
  links resolved; no Vite aliases or package specifiers; the recipe glob does not follow
  symbolic links. Filesystem confinement goes through astro-gram's own core with its own
  contract (lexical validation, canonical-path confinement, verified read; never atomic, not a
  sandbox, hard links and concurrent writers out of scope); no switch to `@osdlc/path-guard`.
  The Astro and Vite path rules go to an Astro-aware library of ours on that core (plain
  functions, no lifecycle hooks, no Gram import, structured refusals mapped to `ASTRO_GRAM_*`
  by astro-gram), never optional, with a test on the dependency boundaries; both stay in
  astro-gram until a new ADR meets ADR-0015's extraction evidence.
- 0018: GitHub's secret scanning, push protection and private vulnerability reporting on;
  CodeQL default setup as an advisory scan, never a required check nor part of `security-gate`
  (every alert is triaged, tests included: an actionable one is fixed, and one is dismissed only
  as an established false positive, with its rationale recorded); Gitleaks stays a CI gate;
  ADR-0008's gates unchanged.
- 0019: build the JSON-LD with `@gram-convert/export-schema-org` (from npm); `recipeToJsonLd`
  keeps its API and `ASTRO_GRAM_*` codes, and the HTML-safe serialization, `richResultGaps`,
  `durationIssues`, the `stepIdPrefix` bridge, images and the loader language stay local; a
  frontmatter date-time without a zone leaves the JSON-LD (`dateIssues()`, a build warning).

## Commands

Tooling comes from `mise.toml` (Node 26, and Bun as the package manager); `package.json`
`engines` accepts Node ≥ 22.23.4, and CI runs the tests on that floor too. Bun only installs
and runs scripts: the tools (vitest, astro, tsc, playwright) still run on Node. Write
`bun run test`, never `bun test`, which starts Bun's own test runner. The packaged-build test
installs its consumer site with npm, Bun and pnpm (also pinned in `mise.toml`), as a site
would; its floor mode with npm only.

```bash
mise install && bun install
bun run check               # fast loop: lint + format:check + unit and component tests (~8 s)
bun run verify              # what CI's `verify` job runs: typecheck + lint + format:check +
                            # check:package + test:coverage (floor) + test:integration (~40 s)
mise exec -- bun run verify:full   # verify + reuse lint + ADR validation + security:self-test
                            # + test:e2e; needs `MISE_ENV=security mise install` and Chromium once
bun run typecheck           # tsc --noEmit, astro check (src/ components), then on examples/basic
bun run lint                # ESLint (typescript-eslint, eslint-plugin-astro, jsx-a11y); lint:fix to fix
bun run format              # Prettier (with prettier-plugin-astro) rewrites; format:check only checks
bun run test:unit           # vitest project "unit" (test/unit)
bun run test:components     # vitest project "components": .astro components via the container API
bun run test:integration    # vitest project "integration": real astro builds, slow (120 s timeouts)
bun run test:coverage       # unit + components with V8 coverage of src/ into coverage/ (lcov.info,
                            # index.html); CI runs it, then test:integration, and uploads to Codecov
ASTRO_GRAM_FLOOR=1 bunx vitest run test/integration/packaged-build.test.ts
                            # installs the lowest declared astro and @gram-lang/* (CI `dependencies-floor`)
mise exec node@22.23.4 -- bun run test   # every vitest project on the engines floor (CI `engines-floor`)
bun run check:package       # npm pack into a temp dir, then test/package-check.ts on the tarball:
                            # exports targets, required/forbidden files, import closure; CI `verify`;
                            # `check:package <tarball>` checks a given tarball (release `build`)
bunx vitest run test/unit/loader.test.ts -t "part of the test name"   # a single test
bunx playwright install chromium   # once, for the browser tests
bun run test:e2e            # builds examples/basic, then Playwright (test/e2e) on astro preview :4322
                            # not in verify; CI runs it as the `e2e` job
ASTRO_GRAM_CORPUS=/path/to/recipes bunx vitest run test/integration/corpus.test.ts
                            # opt-in: builds a folder-per-recipe corpus in a temp site; fails on
                            # astro-gram defects, reports source defects to ASTRO_GRAM_CORPUS_REPORT
                            # (default: os.tmpdir()); skipped when the variable is unset or empty,
                            # so in CI; fails when it is not a directory or leaves nothing to build
bun run example:dev         # example site on http://localhost:4321
bun run example:build
uvx reuse lint              # REUSE compliance (SPDX headers, REUSE.toml); CI `reuse` job
MISE_ENV=security mise install   # once: the security tools of mise.security.toml
bun run lint:workflows      # actionlint (+ shellcheck on `run:` scripts) over .github/workflows,
                            # then shellcheck over scripts/*.sh
bun run security:workflows  # zizmor, default persona, --no-ignores --no-config; online with
                            # GH_TOKEN, else offline
bun run security:dependencies  # OSV-Scanner over bun.lock; exceptions in osv-scanner.toml (≤ 90 days)
bun run security:secrets    # Gitleaks over the full Git history (fails on a shallow clone;
                            # ignores inline gitleaks:allow)
bun run security:sast       # Semgrep CE (registry packs + .semgrep/ rules for .astro set:html)
bun run security:check      # every security gate (one job each in the CI `Security` workflow)
bun run security:self-test  # each security gate must reject a runtime-generated bad input
```

There is no build step. ESLint (`eslint.config.js`) runs untyped and leaves formatting to Prettier
(`prettier.config.js`, `.prettierignore`); neither touches `test/fixtures/` (tests assert exact
lines and columns there), and Prettier leaves Markdown alone.

## Architecture

The pipeline is `src/compile.ts` → `src/loader.ts` → `src/components/*.astro`:

- `compileGramFile()` (`compile.ts`) calls the official `@gram-lang/*` packages exactly as the Gram
  CLI does (`modules` to load and compose `@use` imports, `kitchen` to compile) and returns the
  compiled model, located diagnostics and the dependency files read.
- `gramLoader()` (`loader.ts`) is the Astro `Loader`: it globs recipes under `base`, stores
  `data` = compiled model plus `astroGram.lang` (its default UI language, from `locale`) and
  `rendered.html` = `@gram-lang/renderer` output. Its input digest covers
  the resolved dependency paths and sources, the Gram compiler and renderer versions, the locale
  and renderer options, so a Gram upgrade re-renders unchanged recipes; it is kept in
  `rendered.metadata` so a recipe with the same inputs reuses its HTML. `context.parseData` runs on
  every load (Astro keeps the store when a schema changes outside `content.config.ts`'s text), and
  the stored digest hashes the input digest with the parsed data, so Astro's `store.set` skips
  unchanged entries. In `astro dev` (`context.watcher` set) it
  keeps a reverse index of dependents to recompile only affected recipes, and logs invalid recipes
  instead of throwing; in build/sync any error throws a `GramLoadError` (`diagnostics.ts`) with
  file/line/column and an `ASTRO_GRAM_*` code.
- `confinement.ts` is the internal confinement adapter of ADR-0013 (no Astro, Vite or Gram
  import): `openRoot()` resolves a trusted root once (a `RootUnavailableError`, never a
  fallback), `locate()` gives where an untrusted path leads (lexical, then canonical path) and
  `readFile()` reads a regular file from a verified handle; refusals are structured
  (`outside-lexical`, `outside-real`, `missing`, `not-file`…) and the callers map them to
  `ASTRO_GRAM_*` codes. `test/confinement-contract.ts` holds its contract tests, which any
  implementation behind it must pass unchanged (ADR-0017).
- `astro-paths.ts` is the Astro-aware path library of ADR-0017, on that core (no Gram import, no
  `ASTRO_GRAM_*` code, no lifecycle hook): `resolveImageValue()` holds the image rules (grammar,
  no `..`, `/@` refused, `publicDir` then `root`, relative or bare values inside `base`, regular
  files only) and returns structured refusals; `astroFindsFilePath()`, `DISCOVERY_OPTIONS` and
  `watchedPathInside()` carry the filePath round trip, the non-following discovery and the
  watcher paths. Its contract tests are `test/unit/astro-paths.test.ts`, and
  `test/unit/module-boundaries.test.ts` checks both modules' imports, transitively.
- `config.ts` reads `<base>/.gram/config.yaml` (`paths:` aliases only); `image.ts` reads the
  `image` frontmatter key and maps the library's refusals to `ASTRO_GRAM_IMAGE_*` diagnostics; `gramSchema` applies Astro's `image()` helper, which Astro only gives to
  collection schemas.
- `json-ld.ts` builds Schema.org `Recipe` data; `meta.ts` (`recipeMetadata()`) is a typed,
  non-mutating reading of frontmatter that reports unreadable values in `issues`.
- `view.ts` projects the compiled model for the native components (`GramIngredients`, `GramSteps`,
  `GramMetrics`): formatting stays in the `@gram-lang/*` helpers, markup is ours (no `set:html`).
  `resolveLang()` is the one language order (prop → recipe `language` → loader default → `en`),
  shared by the loader and every component. A Gram helper that throws fails the build with a
  `GramRenderError` and only warns in dev. Unknown token kinds fall back to plain text.
- `components.css` (optional, `@layer astro-gram`, `--astro-gram-*`) styles and prints the native
  components; `styles.css` wraps `gram.css`, adds print rules and bridges the same properties
  to Gram's tokens.

Public entry points are the `exports` of `package.json` (`./loader`, `./components`, `./json-ld`,
`./meta`, `./styles.css`, `./components.css`).

## Constraints to keep

- **No domain logic of our own**: parsing, composition, compilation and rendering stay in the
  official Gram packages. No intermediate recipe model.
- **Shipped as TypeScript and `.astro` sources, no build step** (like Starlight). Relative imports
  carry the `.ts` extension (`allowImportingTsExtensions`); `tsc` does not see `.astro` files,
  hence `src/env.d.ts`. `bun run typecheck` type-checks the components with `astro check` at the
  repository root (`src/**/*.astro`), then again as the example site uses them.
- **Structured data never invents**: missing fields stay missing; computed Gram durations are
  published only on opt-in (`docs/research.md` §3).
- **Absolute build paths never reach stored entries**: model `uri`s are relativized; stored paths
  are POSIX (`paths.ts`).
- astro-gram frontmatter conventions (`image`, `image_alt`, `prep_time`, `cook_time`,
  `total_time`, `slug`, `published`, `updated`) are snake_case; files and folders starting with
  `_` are importable modules, not recipes.
- astro-gram is GPL-3.0-or-later (like Gram), with a GPLv3 Section 7 output exception
  (`LICENSE-EXCEPTIONS.md`); `src/styles.css` and `src/components.css` are MIT, with a `/*! … */`
  notice the build keeps (README *Licensing*, `docs/research.md` §4). The package is public
  since 0.3.0 (#149): never put `"private": true` back.
- REUSE 3.3: every new file gets an SPDX header (copyright line and
  `GPL-3.0-or-later`) or a `REUSE.toml` entry. `reuse annotate` skips
  `.astro` files: write their header by hand as two `//` lines right after the opening `---`.
  Every `.ts` and `.astro` file under `src/` ends its header with a pointer to the Section 7
  exception (`// See LICENSE-EXCEPTIONS.md for the additional permissions` /
  `// granted under Section 7 of the GPLv3.`), which `test/unit/license-headers.test.ts` checks;
  the MIT stylesheets do not carry it. Markdown and JSON are covered by `REUSE.toml`; test fixtures and example recipes (with their
  images) are CC0-1.0 and carry no header. `uvx reuse lint` checks it locally, and the `reuse`
  job in CI. See `CONTRIBUTING.md`.
- **Security gates take exceptions only in reviewed files** (`osv-scanner.toml`, ≤ 90 days with
  a reason carrying `Ref: #<n>`; `.gitleaksignore` fingerprints with `reason:`/`ref:`/`review:` comments, checked by
  `scripts/check-gitleaks-exceptions.mjs`, and a `.gitleaks.toml` only if it keeps the default
  rules and holds no exception: no allowlist, `disabledRules`, `[extend] path`/`url`, nor a rule
  id outside `astro-gram-*`; `.semgrep/`), never Gitleaks or Semgrep inline comments.
  `security:sast` also fails on a Semgrep `errors` entry or a tracked target left unscanned.
  A new `set:html` sink fails
  `security:sast` until it is reviewed and added to `.semgrep/astro.yml`; never commit an insecure
  input, even as a fixture: `scripts/security-self-test.sh` generates them at runtime
  (CONTRIBUTING *Security checks*, ADR-0008).

## Tests

- Unit tests compile fixtures from `test/fixtures/<case>/`; each folder is a self-contained Gram
  project (some with `.gram/config.yaml`). `test/helpers.ts` holds the shared paths.
- Integration tests build `examples/basic` and `test/fixtures/invalid-site` with Astro, and
  `packaged-build.test.ts` installs the `npm pack` tarball into a temporary consumer site per
  package manager (npm, Bun, pnpm), so
  `files`/`exports` changes are covered there. The corpus check itself is `checkCorpus()`
  (`test/corpus-check.ts`); `corpus-check.test.ts` runs it in CI on the hand-written corpus of
  `test/fixtures/corpus/`.
- `packaged-build.test.ts` logs the `@gram-lang/*` versions each package manager resolved: pnpm
  can resolve the floor (1.7.1) where npm and Bun resolve the latest 1.x; that is expected, not a failure.
- Component tests (`test/components/`) render with the Astro container API and audit the HTML
  with axe-core (jsdom) and html-validate (`test/a11y.ts`); the integration tests audit every
  built example page, with an allow-list of upstream renderer findings guarded against staleness.
- JSON-LD output is validated with `@adobe/structured-data-validator`.
- Coverage (`vitest.config.ts`, with a local floor; gates in `codecov.yml`) counts the unit and component tests only.
  The `.astro` components map back to their source lines (frontmatter and template expressions),
  though V8 marks a one-line `if (…) return …` as missed when only the return is never taken.
  The integration tests run without it: V8 does not see the code their Astro builds run
  (measured: `loader.ts` 2 %, `json-ld.ts` 0 %, no component), so what they guard is tested but
  not measured. CSS, `src/env.d.ts` and the re-export barrel `src/components/index.ts` hold
  nothing to instrument.
- Ingredient quantities (`test/ingredient-quantities.ts`): every `recipeIngredient` quantity and
  every quantity shown on a built page (read with jsdom) is parsed back through
  `@gram-lang/parser` and `@gram-lang/kitchen`, then compared with the compiled `shopping_list`,
  so both sides are anchored to the source. Alternatives (`@a{}|@b{}`) are compared as groups,
  options in order with their amounts and optional markers, never as separate ingredients.
  `example-build.test.ts` runs it on the demo;
  `ingredient-quantities.test.ts` builds `test/fixtures/quantities-site/` for the edge cases
  (fractions, ranges, sections, `@use`, text quantities, alternatives), kept out of the public demo.

## Rules for agents

- **Never bypass, disable or weaken a quality or security gate.** No `git commit --no-verify`, no
  skipped, focused or deleted tests to get a green run, no lowered coverage floor
  (`vitest.config.ts`) or Codecov threshold (`codecov.yml`), no relaxed lint, format, `reuse` or
  ADR check, and no scanner suppressions: no inline `gitleaks:allow`, `nosemgrep` or
  `# zizmor: ignore[…]` comment, and no zizmor configuration (a `zizmor.yml`, a
  `rules.<id>.ignore` or `disable` entry). They have no effect anyway: Gitleaks and Semgrep
  ignore their inline comments, `security:workflows` runs zizmor with `--no-ignores
  --no-config`, and `security:self-test` proves all of it (ADR-0011). A zizmor finding has no
  exception: it is fixed in the workflow, and changing zizmor's persona or flags needs an ADR
  that supersedes ADR-0008. When a gate fails, fix the cause or report the failure.
- **Exceptions go through the ADR 0008 mechanisms only**, and only with explicit maintainer
  review: an OSV-Scanner `[[IgnoredVulns]]` entry in `osv-scanner.toml` for one advisory, with a
  `reason` carrying a `Ref:`, and an `effectiveUntil` at most 90 days ahead; a Gitleaks
  fingerprint in `.gitleaksignore` (one finding of one commit, never a file or a rule) under a
  `# reason:` / `# ref:` / `# review:` block; a reviewed, path- and rule-scoped change of
  `.semgrep/`. Never add one on your own initiative to make a run pass (CONTRIBUTING
  *Triage and exceptions*).
- **A claimed test result comes with the command that was run and its actual output** (the
  summary lines, the exit code). Never report a run that did not happen, or a partial run as a
  full one.
- **Search the existing issues before opening one** (`gh issue list --search`, bodies included),
  and name the existing issue instead of opening a duplicate.
- **Licensing**: keep every file's license as it is and never relicense code; new files follow
  the REUSE rules of *Constraints to keep* (SPDX header or `REUSE.toml` entry, the Section 7
  pointer under `src/`, MIT only for the two stylesheets). Do not copy code whose license is
  incompatible with GPL-3.0-or-later, and keep third-party notices.
- **Follow accepted ADRs**; a change against one needs a new ADR that supersedes it, left
  `proposed` until the maintainer approves it.
- **Know what a push runs**: a push to `main` runs CI, Security and Pages (Pages deploys only
  on `workflow_dispatch`); a `v*` tag runs `release.yml`, which publishes to npm; other tags run
  nothing. Never push a `v*` tag: the tag ruleset reserves them to the maintainer.
