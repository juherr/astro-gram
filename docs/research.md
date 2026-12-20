# Research report — M0

Snapshot taken on 2026-12-05 against `@gram-lang/*` 1.6.2 and `astro` 7.4.14.
Every claim below was checked against the published packages, the upstream
sources, or a probe run; the source is named next to it.

## 1. Upstream Gram ecosystem

### Sources and packages

- Source repository: <https://git.gram-lang.org/gram-lang/gram> (a Bun/Turbo monorepo; also
  hosts the documentation site under `packages/docs`).
- License: **GPL-3.0-or-later** for every published package (`npm view @gram-lang/<pkg> license`,
  `LICENSE` at the repository root).
- Published packages, all versioned together (1.6.2, published 2026-12-04):

| Package | Role | Unpacked size | Used by astro-gram |
|---|---|---|---|
| `@gram-lang/parser` | Source → AST (`getAST`), Ohm grammar, TextMate grammar | 106 KB | indirectly |
| `@gram-lang/kitchen` | AST → compiled model (`compile`), scaling, warnings | 216 KB | **yes** |
| `@gram-lang/modules` | `@use` resolution and composition (`loadModuleGraph`, `composeRecipe`, `finalizeComposed`) | 134 KB | **yes** |
| `@gram-lang/renderer` | HTML / Markdown / text / print views, `gram.css` | 1.7 MB | **yes** |
| `@gram-lang/scheduler` | Timeline (`layout`), calendar projection, run sheet | 96 KB | indirectly |
| `@gram-lang/analyzer` | Mass, yield, nutrition (needs an ingredient database) | 92 KB | no (M5) |
| `@gram-lang/i18n` | Units and UI strings | 142 KB | indirectly |
| `@gram-lang/format` | Canonical formatter | 19 KB | no |
| `@gram-lang/cli` | `gram` CLI, `runPipeline()` | 406 KB + AI SDKs, Ink, React | **no** (too heavy) |
| `@gram-lang/language-server` | LSP | — | no |

### Verified capabilities

- **Pipeline.** The CLI's own pipeline (`packages/cli/src/core/pipeline.ts`) is
  `loadModuleGraph` → `composeRecipe` → `compile` → `finalizeComposed` (→ `analyze` when an
  ingredient database is given). astro-gram reproduces exactly this sequence, with a
  filesystem `ModuleHost` built on `resolveProjectPath` from `@gram-lang/modules/node`, as the
  CLI's `createCliModuleHost` does.
- **Parse errors do not throw.** A syntax error comes back as a `MODULE_PARSE_ERROR` entry in
  `graph.diagnostics` / `compiled.warnings`, and `compile` still returns a result with no title
  and no sections (probe). Errors are recognised with `warningSeverityOf(code) === 'error'`.
  Locations are character offsets (`loc.start`) plus the URI of the failing module, which may be
  an imported module rather than the entry.
- **Compiled model.** `CompilationResult` holds `title`, `slug` (from the title), `meta` (all
  frontmatter keys, values as strings or string arrays), `registry`, `shopping_list`, `cookware`,
  `sections[].steps[].content` (typed tokens), `warnings`, `metrics`, `miseEnPlace`, `tasks`,
  `schedule`, and `modules` after composition. It is plain JSON: a `JSON.parse(JSON.stringify())`
  round-trip is deep-equal (probe), ~6 KB for a modular recipe. The docs ask consumers to ignore
  unknown properties; `_usageId` is internal; `metrics.*Time` fields are deprecated since 1.4.0
  in favour of `schedule` ([build-custom-ui](https://gram-lang.org/docs/how-to/build-custom-ui/)).
- **Frontmatter is not YAML.** Gram reads flat `key: value` lines only; a comment or an indented
  line makes the whole block unreadable, silently
  ([document-structure](https://gram-lang.org/docs/reference/syntax/document-structure/)).
  Native functional keys: `portions`, `densities`, `language` (since 1.6.0). Informational keys
  include `title`, `description`, `author`, `tags`, `category`, `source`, `makes`. Any other key
  is preserved as custom metadata. `servings` / `yield` / `yields` are deprecated since 1.6.0.
- **HTML renderer.** `toHTML(recipe, { lang, classes, icons, comments, … })` returns semantic,
  escaped HTML (`<article class="gram-recipe">`); custom frontmatter values are escaped (probe
  with a `<script>` payload). Styling comes from `@gram-lang/renderer/gram.css` (72 KB, scoped
  with CSS `@scope`). The output contains no `<script>`. It does contain two buttons: the
  "edit portions" pencil, hidden by the official CSS unless the host opts in, and a "copy the
  shopping list" button that needs the renderer's `TOOLTIP_SCRIPT` and is visible by default.
- **Modules.** `@use "./x.gram" as &name` imports a section output (`## Title ->&name`);
  specifiers are confined to a project root (`./`, `../`, `@/`, `@alias/`).
- **Runtime.** All packages are ESM-only, run in Node and browsers (the docs playground runs
  them client-side), and have no native dependencies.

### Existing integrations

- No Astro content loader or component exists upstream. The Gram documentation site is itself
  an Astro 7 / Starlight site, but it uses Gram only in a client-side Vue playground and for
  syntax highlighting (`packages/docs/astro.config.mjs`, `src/content.config.ts`).
- npm: `astro-cooklang` 0.0.1 (Cooklang, not Gram, single early release); several Cooklang
  parsers (`@cooklang/cooklang`, `@tmlmt/cooklang-parser`). Nothing for Gram.
- `astro-gram` is **available** on npm (`npm view astro-gram` → 404 on 2026-12-05).

## 2. Astro

- Astro 7.4.14 requires **Node ≥ 22.23.4** (`npm view astro engines`). `package.json`
  declares the same floor in `engines`; the repository's tooling pins Node 26 in `mise.toml`, and
  CI also runs the tests on Node 22.23.4 (`engines-floor` and `dependencies-floor` jobs).
- The object loader API (`astro/loaders`, `dist/content/loaders/types.d.ts`) gives `store`,
  `meta`, `logger`, `config`, `parseData`, `generateDigest`, `renderMarkdown` and, in dev,
  `watcher`. A loader may declare a Zod `schema` (types for `CollectionEntry`).
- `store.set()` accepts `rendered: { html, metadata }`, which makes `render(entry)` return a
  `<Content />` component — verified by the example site's `/rendu/*` pages.
- The built-in `glob()` loader (`dist/content/loaders/glob.js`) was used as the reference for
  digests, `filePath` (relative to the project root), deletion of stale entries and watcher
  handling.

## 3. Structured data

From <https://developers.google.com/search/docs/appearance/structured-data/recipe> (read
2026-12-05):

- Required for the rich result: `name` and `image` — "You must include the required properties
  for your content to be eligible for display as a rich result."
- Recommended: `aggregateRating`, `author`, `cookTime`, `datePublished`, `description`,
  `keywords`, `nutrition.calories`, `prepTime`, `recipeCategory`, `recipeCuisine`,
  `recipeIngredient`, `recipeInstructions`, `recipeYield`, `totalTime`, `video`.
- `prepTime` and `cookTime`: "Always use in combination with" each other; `totalTime` may be
  used alone. `recipeInstructions`: "We recommend using HowToStep"; `HowToSection` needs `name`
  and `itemListElement`.

Gram has no `prepTime`/`cookTime` split, and its computed totals include **estimated** durations
(a default duration per untimed step, a mise en place estimate per ingredient). Publishing them
would present estimates as authored data. astro-gram's policy:

- **Default: authored durations only.** A recipe without them publishes no duration at all.
- **Authored durations** are an astro-gram application convention, not Gram keys:
  `prep_time`, `cook_time` and `total_time` in the frontmatter, mapped to `prepTime`, `cookTime`
  and `totalTime` as ISO 8601 durations (`PT1H30M`). Cooklang's canonical `prep time` cannot be
  used: Gram drops the whole frontmatter when a key holds a space (probe on Gram 1.6.2:
  `cook time: 1h30` gives `meta = {}` and `ASTRO_GRAM_FRONTMATTER_IGNORED`, while
  `prep_time: 20 min` is kept as written).
- Values are read with Gram's own duration parser, `parseDuration` from `@gram-lang/i18n`
  (`20 min`, `1h30`, `1 heure 30`, `5'30"`), the one timers use. What it refuses is left out and
  listed by `durationIssues()`, never guessed; so are ranges (`45 min - 1 h`, whose single value
  would be the middle), zero and several values.
- `prepTime` and `cookTime` are published only together, as Google asks; one without the other
  publishes neither and is listed as `unpaired`. `totalTime` may stand alone.
- **Opt-in computed total:** `durations: 'computed'` (option of `recipeToJsonLd`, prop of
  `GramJsonLd`) publishes `totalTime` from `recipe.schedule.totalTime`, the "Temps total" of the
  official recipe view, when no readable `total_time` is authored. Prep and cook times are never
  computed.

**Validation (issue #9, 2026-12-06).** `@adobe/structured-data-validator` 1.7.1 runs its Google
rich result rules without any vocabulary; given the Schema.org one
(`schemaorg-current-https.jsonld`, 1.5 MB, CC BY-SA 3.0, passed to its constructor) it only adds
"property not supported" warnings, for about 2 ms more per recipe. No snapshot is vendored:
instead a unit test pins the set of properties `recipeToJsonLd` can emit, so a new one needs a
deliberate edit checked against <https://schema.org/Recipe>. The validator checks a `date` with
`new Date(x)` (`src/types/base.js`), which accepts non-ISO strings such as `Dec 6 2026`, so
`datePublished` and `dateModified` get our own ISO 8601 check (`ASTRO_GRAM_INVALID_DATE`).
Schema.org validity and rich result eligibility are distinct: a valid `Recipe` without an `image`
is still not eligible, which `richResultGaps()` reports.

## 4. Licensing assessment

Not legal advice; a decision for the maintainer.

- astro-gram imports GPL-3.0-or-later modules at build time. Under the FSF's reading, a program
  that links (here: imports) GPL code forms a combined work, so astro-gram must be distributed
  under a GPL-compatible license, in practice **GPL-3.0-or-later** (or AGPL-3.0). A permissive
  license on astro-gram alone would not change what users of the combined work must honour.
- Sites built with astro-gram:
  - The HTML generated from a user's recipes is program output and is generally not covered by
    the GPL. However, the renderer's markup templates and **`gram.css` are copied into every
    built site**: distributing that stylesheet means distributing GPL-licensed code (with its
    source, which for CSS is the file itself, plus the license notice).
  - Any future client-side script taken from `@gram-lang/renderer` (tooltips, scaling) would be
    GPL code shipped to browsers.
- Options: adopt GPL-3.0-or-later; or ask upstream for a permissive license or an exception for
  the renderer's output and stylesheet (similar to the GCC Runtime Library Exception); or write
  astro-gram's own components and CSS and depend only on the compiler packages (still GPL).
- The native components (`GramMetrics`, `GramIngredients`, `GramSteps`) take the third path for
  the markup: they write their own HTML, so a page built only with them carries none of the
  renderer's markup templates, icons or `gram.css` (but see the next point). Their text is
  program output (amounts, durations and labels formatted by the GPL helpers and dictionaries at
  build time). astro-gram
  still imports the GPL packages at build time to compile and format, so the combined-work
  analysis above is unchanged; only what is copied into built sites shrinks, as long as
  `GramRecipe` and `gram.css` are not used.
- That holds per page: `gram.css` reaches only the pages that import `astro-gram/styles.css`
  (#57). Until then `GramRecipe` imported it itself, and the `astro-gram/components` barrel
  pulled it into every page that imported a native component. Measured in `examples/basic`
  after the fix: the native pages (`natif/*`, `deux-fois`) carry only `components.css`
  (4035 bytes raw, 909 gzip), the `recettes/*` and `rendu/*` pages link the `gram.css` bundle.

**Decision (2026-12-06).** astro-gram is licensed **GPL-3.0-or-later**, consistent with its direct
dependencies on the official Gram packages, and the repository follows the REUSE specification
(SPDX headers, `REUSE.toml`, `LICENSES/`; example recipes and test fixtures are CC0-1.0). The aim
is to keep Gram's copyleft while letting generated sites and recipe content be distributed under
terms their authors choose, commercial and proprietary included.

- A proposal to Gram's maintainers
  ([gram#413](https://git.gram-lang.org/gram-lang/gram/issues/413)), for the whole Gram ecosystem rather than an exception for
  astro-gram: an explicit exception for generated output (HTML and other rendered formats), a
  permissive license (preferably MIT) for `gram.css` and the browser-facing assets, and
  optionally a linking exception for integrations using Gram's public APIs.
- The official compiler and renderer are not replaced solely for licensing reasons.
- If upstream grants no additional permission, investigate an independently authored static
  rendering path, and compliant redistribution of the GPL-covered assets. A notice in a
  `/*! … */` comment survives the build into the built stylesheet (measured); plain `/* … */`
  comments do not.
- The package stays `"private": true` until the output and asset concerns are resolved or
  mitigated ([#11](https://github.com/juherr/astro-gram/issues/11)); the decision is recorded on
  [#1](https://github.com/juherr/astro-gram/issues/1).

**Addendum (2026-12-06).** Gram closed
[gram#413](https://git.gram-lang.org/gram-lang/gram/issues/413) with
[Gram PR #416](https://git.gram-lang.org/gram-lang/gram/pulls/416) (merge commit `f057d1f`). Gram
stays GPL-3.0-or-later and adds a `LICENSE-EXCEPTIONS.md`:

- a GPLv3 Section 7 exception: the output of running Gram (the packages it lists, the renderer's
  `toHTML` included) on `.gram` recipe files is not covered by the GPL merely because Gram's
  templates, markup, labels, inline styles or icons are copied into it;
- the MIT License for the renderer's default stylesheets (`gram.css`, `gantt.css` and their
  print and screen sources), each with a `/*! … */` MIT notice;
- a notice that the embedded SVG icons derive from Phosphor Icons (MIT).

No linking exception was added. The change is not released yet: npm's latest `@gram-lang/*` is
1.6.3, and the exception applies from the release after it (1.6.4 and later, once published).
astro-gram's floor is not raised for it. `@gram-lang/i18n` is not among the packages the
exception names.

**Addendum (2026-12-12).** Gram 1.6.4 (2026-12-08) is the first npm release with the change:
each of the seven `@gram-lang/*` tarballs astro-gram installs ships `LICENSE` and
`LICENSE-EXCEPTIONS.md`, and `@gram-lang/renderer` also `LICENSE-MIT`, `gram.css` starting with
a `/*! … */` MIT notice. The published exception names `@gram-lang/i18n` among the packages it
covers, and the localized strings it provides among what may be copied into the output.
astro-gram raises its `@gram-lang/*` floor to `^1.6.4`, so every version it accepts carries the
exception; 1.7.0 ships the same `LICENSE-EXCEPTIONS.md`. On 2026-12-17 the floor moved to `^1.7.0` (ADR-0015:
`tokenKind` and `usageId` exist from 1.7.0), and on 2026-12-19 to `^1.7.1` (Gram resolves a `paths:` alias
by own property only, so astro-gram no longer copies `paths` into a prototype-less object), which keeps the exception.

astro-gram adopts the same model: a `LICENSE-EXCEPTIONS.md` with a Section 7 exception for the
output it produces from `.gram` recipes (component and loader HTML, JSON-LD, stored entry data),
worded after Gram's, and the MIT License for `styles.css` and `components.css`, whose `/*! … */`
notices, each holding the whole MIT text, the build keeps (checked by
`test/integration/example-build.test.ts`). The package keeps
`"license": "GPL-3.0-or-later"` and ships `LICENSE-EXCEPTIONS.md` and `LICENSE-MIT`. It stays
`"private": true` until its first public release
([#11](https://github.com/juherr/astro-gram/issues/11)), which no longer waits on upstream.

## 5. Recommendations

1. Keep the official pipeline and model as the only domain layer; no parser, scheduler or
   intermediate representation of our own.
2. Treat the official HTML renderer as the M0 view, and grow native Astro components (M2) only
   where customization, accessibility or a license constraint calls for them.
3. Upstream contributions worth proposing (see the roadmap): a renderer option to omit
   script-dependent controls; a public `parseFrontmatter`-style warning when a frontmatter block
   is ignored; an explicit "authored durations" view of the schedule for structured data; a
   clarification of the license of renderer output and `gram.css`.
