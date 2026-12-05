# Roadmap

Proposed GitHub milestones and issues. The repository has no GitHub remote yet, so none of them
exists: each line is ready to be opened once the repository is created. Priority: P1 blocks the
first public release, P2 is needed for Carnet de Saveurs, P3 is later.

The original milestone order holds after M0, with one change: **licensing moves first**, because
it decides whether M2 builds on the official renderer and `gram.css` or on astro-gram's own
markup.

## M0 — Research and functional POC (this branch)

Done: see the README's *Features (M0)* and *Limitations* sections.

## M1 — Production-ready content integration

| Priority | Issue | Body |
|---|---|---|
| P1 | Decide the project license | GPL-3.0-or-later vs. an upstream exception; see `docs/research.md` §4. Blocks publishing. |
| P1 | Recompile only dependents on change in dev | **Done.** A change recompiles the changed recipe and its dependents (`buildReverseDependencyIndex` / `transitiveDependents` from `@gram-lang/modules`) instead of re-syncing the whole base directory. |
| P1 | Keep the dev server alive on an invalid recipe at startup | **Done.** In dev, invalid recipes are logged and skipped; `astro build` and `astro sync` still fail on them. |
| P1 | Test the published package shape | **Done.** `test/integration/packaged-build.test.ts` packs the library, installs the tarball in a fresh Astro project and builds it; the CI `engines-floor` job runs the tests on the lowest supported Node. |
| P2 | Support `.gram/config.yaml` path aliases | **Done.** `paths:` of `<base>/.gram/config.yaml` is read with the CLI's `yaml` package and passed to `resolveProjectPath`; the file is part of every digest, and a change to it reloads every recipe in dev. |
| P2 | Images and assets referenced by recipes | **Done.** An `image` frontmatter key, a path relative to the `.gram` file or a remote URL, is copied to `data.image`; the exported `gramSchema` collection schema resolves it with Astro's `image()` helper (Astro hands it only to a collection schema, not to a loader's), so a local file becomes `ImageMetadata` and a URL stays a string. A missing relative file fails the build with a located `ASTRO_GRAM_IMAGE_NOT_FOUND`; in dev the file's existence is watched, its contents are Astro's. `GramJsonLd` publishes the absolute URL of the optimized image. An `image_alt` key gives the text alternative (`recipeMetadata().imageAlt`); without it the example renders `alt=""`, the photo being redundant with the title next to it (W3C WAI images decision tree). `store.addModuleImport` was not used: it serves deferred-render modules, not images. |
| P2 | Optional id override from frontmatter | **Done.** A `slug` frontmatter key sets the id, as in Astro's glob loader; two recipes with the same id fail the build with `ASTRO_GRAM_DUPLICATE_ID`, naming both files. |
| P2 | Typed metadata helpers | **Done.** `recipeMetadata()` (`astro-gram/meta`) reads `meta` with Gram's value kinds without changing the stored model: `portions` as a number, `author` / `tags` / `source` as arrays, the authored durations in minutes; unreadable values are listed, not guessed. `recipeToJsonLd()` reads through it. |
| P2 | Validate structured data in CI | **Done** for Google's rules. The example build test runs every recipe page's JSON-LD through `@adobe/structured-data-validator` (Apache-2.0, maintained, no dependencies), offline: without a Schema.org vocabulary it applies only its Google rich result rules (Recipe, HowToSection, HowToStep, Person, durations). Checking against the Schema.org vocabulary itself would need a vendored `schemaorg-all-https.jsonld` snapshot (CC BY-SA 3.0, several MB), left open. Rejected: `structured-data-testing-tool` (last published 2022-05), `schema-dts` (TypeScript types, not a validator), `schemaorg-jsd` (last published 2021-02). |
| P3 | Compile recipes concurrently | Initial load and config reloads compile one recipe at a time. Split `syncFile` into a pure phase (compile + image, `Promise.all` with bounded concurrency) and an ordered apply phase (duplicate check, logs, store), so ids and log order stay deterministic. Worth it on large collections only. |
| P3 | Fail-on-warning option | **Done.** `failOnWarning: true` counts warnings and infos as errors, as `gram check --strict` does (everything but a lint hint). |

## M2 — Composable UI components

| Priority | Issue | Body |
|---|---|---|
| P1 | Native `GramIngredients`, `GramSteps`, `GramMetrics` components | **Done.** Built on the compiled model: static markup with `astro-gram-` classes, Gram's formatters and UI strings, tooltip content as visible text. Unstyled unless the site imports the optional `astro-gram/components.css`, themed through `--astro-gram-*` custom properties. |
| P2 | Accessibility audit of the default view | **Done.** axe-core and html-validate run on each native component and on every built page of the example, with the renderer's four known findings allow-listed on its pages; contrast reviewed by hand (muted text and three step colours fall short of AA). See the README's *Accessibility* section; the renderer's issues are upstream proposals below. |
| P2 | Print stylesheet | **Done.** `toPrintHTML` returns a standalone document (web fonts, global resets) and `gram.css` has no print rules, so astro-gram has its own: `@media print` in `astro-gram/styles.css` for the default view (controls, chevron and hover tooltips hidden, steps kept whole, section titles kept with their steps) and in `astro-gram/components.css` for the native components (black on white, no backgrounds, steps, ingredient lines and notes kept whole, headings kept with what follows). Limitations: a closed shopping list prints open only with `::details-content` (Chrome 131, Safari 18.4, Firefox 143), and Firefox ignores `break-after: avoid-page`. See the README's *Print* section. |
| P3 | Theme tokens | **Done.** One theming API for both views: `astro-gram/styles.css` sets Gram's text, strong text, muted text, background, border and font tokens inside the default view from the `--astro-gram-*` properties of the native components, falling back to Gram's own light or dark values. README *Theming* lists the mapping, dark mode for both views and the collisions of `gram.css`'s unprefixed tokens. |

## M3 — Progressive interactivity

| Priority | Issue | Body |
|---|---|---|
| P2 | Portion scaling | `applyScale()` client-side, or pre-rendered variants; measure bundle cost first. |
| P2 | Restore the shopping-list copy button with an opt-in script | Currently hidden by `astro-gram/styles.css`. |
| P3 | Ingredient checklists and timers | Progressive enhancement only. |

## M4 — Editorial integration

| Priority | Issue | Body |
|---|---|---|
| P2 | `GramEmbed` for MDX | Embed a collection entry by id in an article. |
| P2 | Publication metadata conventions | `date`, `updated`, `draft`, `redirect_from` keys as documented application conventions, not Gram keys. |
| P3 | Alternative sources | A source interface (e.g. a Git snapshot exported by `mealie-gram`), only if a second source needs it. |

## M5 — Advanced cooking features

Timeline (`layout`), run sheet, nutrition (`@gram-lang/analyzer` + an ingredient database),
cooking mode, shopping lists. Each needs a separate design.

## Upstream proposals (Gram)

| Proposal | Why |
|---|---|
| Renderer option to omit script-dependent controls (copy button) on static pages | Avoid dead controls without CSS overrides. |
| Report an ignored frontmatter block as a warning | Today a comment line silently drops all metadata; astro-gram emits `ASTRO_GRAM_FRONTMATTER_IGNORED` itself. |
| Expose which durations are authored vs. estimated | Needed to publish Gram's own `prepTime` / `cookTime` / `totalTime` without inventing data; until then astro-gram publishes only authored `prep_time` / `cook_time` / `total_time` keys, and the computed total on request. |
| Clarify the license of renderer output and `gram.css` | Every site built with the renderer redistributes them. |
| Keep `modifiers` in `aggregateSectionIngredients` | It drops them, so the renderer's section ingredient lists never show "(optional)"; `GramIngredients` recomputes it from the section's mentions. |
| Renderer option for the base heading level | The recipe view writes an `h1` title, then `h5` shopping list group titles (`.mep-group-title`) and `h3` sections: levels skip (axe `heading-order`, html-validate `heading-level`), and a site whose page already has an `h1` cannot place the recipe in its outline. A base level option, with levels following it without gaps, would fix both. |
| Valid markup for the timing pill | Each `<span class="timing-pill">` holds a `<div class="timing-tooltip">`, flow content inside phrasing content (html-validate `element-permitted-content`); a `<span>` tooltip would do. |
| Expose `data-tooltip` content to keyboard and assistive technology | Tooltip content (an ingredient's preparation, alternatives, a timer's name…) is shown on hover only. Print it as text, or tie it to a focusable trigger with `aria-describedby`. |
| Move the shopping list copy button out of `<summary>` | A button inside `<summary>` is nested interactive content (axe `nested-interactive`). astro-gram hides the button, which only hides the issue; restoring it (M3) needs it fixed. |
| Unique footnote ids by default | Footnote ids are `note-1`, `note-2`… for every recipe (`renderId` defaults to `"note"`), so two recipes on one page collide unless each gets its own `renderId`. A default derived from the recipe (its slug) would avoid it. |
| Add `cookTime` and `makes` strings to `@gram-lang/i18n` | Its `renderer` dictionary labels the prep, total, active and idle times and the portions, but not a cook time nor a yield, so `GramMetrics` ships its own English and French labels for them and other languages fall back to English. |
| Darken the muted and three step colours of `gram.css` to reach WCAG AA | On white, `--color-text-muted` (`gray-500`) is 4.28:1 (3.49:1 on `--color-bg-muted`), and `--item-ref-text` / `--item-decl-text` (`#059669`) 3.77:1, `--item-checkpoint-text` (`#0891b2`) 3.68:1, `--item-timer-text` (`#d97706`) 3.19:1, under the 4.5:1 of normal text (README's *Contrast* table). |
| UI strings for `makes` and a cook time | `getDictionary().renderer` labels a prep time and a total time, but has no string for `makes` nor for a cook time, so `GramMetrics` shows them only with a label the site supplies (`labels`). |
| Guard the renderer's `toLocaleLowerCase(context.lang …)` calls against an invalid language tag | `toHTML()` (and the Markdown output) lowercases "optional" with the recipe language, unvalidated: a `language: fr_FR` frontmatter throws `RangeError` on any recipe with an optional ingredient. Fall back to the default case rules, as `GramIngredients` and `GramSteps` do. |

## Not planned here

Mealie API clients, authentication, synchronisation, bidirectional conversion, editorial
administration and webhooks belong to `mealie-gram` or other projects. WordPress migration
belongs to `wordpress-to-gram`.
