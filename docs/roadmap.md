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
| P1 | Test the published package shape | `npm pack` the library, install the tarball in a fresh Astro project, build it in CI. |
| P2 | Support `.gram/config.yaml` path aliases | **Done.** `paths:` of `<base>/.gram/config.yaml` is read with the CLI's `yaml` package and passed to `resolveProjectPath`; the file is part of every digest, and a change to it reloads every recipe in dev. |
| P2 | Images and assets referenced by recipes | Convention for an `image` frontmatter key, resolved through Astro's image pipeline (`image()` schema helper or `store.addModuleImport`). |
| P2 | Optional id override from frontmatter | **Done.** A `slug` frontmatter key sets the id, as in Astro's glob loader; two recipes with the same id fail the build with `ASTRO_GRAM_DUPLICATE_ID`, naming both files. |
| P2 | Typed metadata helpers | Normalise `meta` (numbers for `portions`, arrays for `author`) without changing the stored model. |
| P2 | Validate structured data in CI | Run the generated JSON-LD through a Schema.org validator in the integration test. |
| P3 | Fail-on-warning option | **Done.** `failOnWarning: true` counts warnings and infos as errors, as `gram check --strict` does (everything but a lint hint). |

## M2 — Composable UI components

| Priority | Issue | Body |
|---|---|---|
| P1 | Native `GramIngredients`, `GramSteps`, `GramMetrics` components | Built on the compiled model, unstyled by default, documented CSS custom properties. |
| P2 | Accessibility audit of the default view | Headings, lists, contrast, tooltips (`data-tooltip` content is hover-only). |
| P2 | Print stylesheet | Reuse `toPrintHTML` or the renderer's print CSS. |
| P3 | Theme tokens | Map Gram's `tokens.css` variables to site themes. |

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
| Expose which durations are authored vs. estimated | Needed to publish `prepTime` / `cookTime` / `totalTime` without inventing data. |
| Clarify the license of renderer output and `gram.css` | Every site built with the renderer redistributes them. |

## Not planned here

Mealie API clients, authentication, synchronisation, bidirectional conversion, editorial
administration and webhooks belong to `mealie-gram` or other projects. WordPress migration
belongs to `wordpress-to-gram`.
