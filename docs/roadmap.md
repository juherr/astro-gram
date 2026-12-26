# Roadmap

The plan behind the [GitHub milestones](https://github.com/juherr/astro-gram/milestones) and
[issues](https://github.com/juherr/astro-gram/issues). A row links its issue when one exists; the
issue's state, milestone and priority are the reference, and this file records the design notes
and what was done. For open issues, P0 blocks the target release, P1 is strongly recommended,
P2 is planned and non-blocking, and P3 is deferred or exploratory. Closed work keeps its
original roadmap priority.

After M0, licensing was planned first, because it decided whether M2 would build on the official
renderer and `gram.css` or on astro-gram's own markup. M2 shipped both (`GramRecipe` and the
native components), and the license is now decided: GPL-3.0-or-later ([#1]).

M1 (0.1.0, completed by 0.2.0) is a private, production-ready integration: the package stays `"private": true` and
is delivered as a checksummed tarball (`docs/private-delivery.md`). M2 and the later milestones
are functional development, independent of publication. Making the project public is its own
milestone, *Public release & OSS activation* ([#149]), which none of them waits on.

## M0 — Research and functional POC

Done (milestone closed): see the README's *Features* and *Limitations* sections.

## M1 — Production-ready integration (0.1.0 and 0.2.0, private)

| Priority | Issue | Body |
|---|---|---|
| P1 | Decide the project license ([#1]) | **Decided:** GPL-3.0-or-later, with REUSE (SPDX headers, `REUSE.toml`, CI `reuse` job); examples and fixtures CC0-1.0. See `docs/research.md` §4 and the README's *Licensing*. **Upstream answered:** Gram closed [gram#413] with [Gram PR #416] (output exception, MIT for `gram.css` and the renderer's stylesheets, Phosphor icons MIT), published in 1.6.4 (astro-gram's `@gram-lang/*` floor is now 1.7.1). astro-gram adopts the same model: `LICENSE-EXCEPTIONS.md` (output exception) and MIT for `styles.css` and `components.css`. The package stays private until the public release ([#149]). |
| P1 | Recompile only dependents on change in dev | **Done.** A change recompiles the changed recipe and its dependents (`buildReverseDependencyIndex` / `transitiveDependents` from `@gram-lang/modules`) instead of re-syncing the whole base directory. |
| P1 | Keep the dev server alive on an invalid recipe at startup | **Done.** In dev, invalid recipes are logged and skipped; `astro build` and `astro sync` still fail on them. |
| P1 | Test the published package shape | **Done.** `test/integration/packaged-build.test.ts` packs the library, installs the tarball in a fresh Astro project and builds it; the CI `engines-floor` job runs the tests on the lowest supported Node. |
| P2 | Support `.gram/config.yaml` path aliases | **Done.** `paths:` of `<base>/.gram/config.yaml` is read with the CLI's `yaml` package and passed to `resolveProjectPath`; the file is part of every digest, and a change to it reloads every recipe in dev. |
| P2 | Images and assets referenced by recipes | **Done.** An `image` frontmatter key, a path relative to the `.gram` file or a remote URL, is copied to `data.image`; the exported `gramSchema` collection schema resolves it with Astro's `image()` helper (Astro hands it only to a collection schema, not to a loader's), so a local file becomes `ImageMetadata` and a URL stays a string. A missing relative file fails the build with a located `ASTRO_GRAM_IMAGE_NOT_FOUND`; in dev the file's existence is watched, its contents are Astro's. `GramJsonLd` publishes the absolute URL of the optimized image. An `image_alt` key gives the text alternative (`recipeMetadata().imageAlt`); without it the example renders `alt=""`, the photo being redundant with the title next to it (W3C WAI images decision tree). `store.addModuleImport` was not used: it serves deferred-render modules, not images. |
| P2 | Optional id override from frontmatter | **Done.** A `slug` frontmatter key sets the id, as in Astro's glob loader; two recipes with the same id fail the build with `ASTRO_GRAM_DUPLICATE_ID`, naming both files. |
| P2 | Typed metadata helpers | **Done.** `recipeMetadata()` (`astro-gram/meta`) reads `meta` with Gram's value kinds without changing the stored model: `portions` as a number, `author` / `tags` / `source` as arrays, the authored durations in minutes; unreadable values are listed, not guessed. `recipeToJsonLd()` reads through it. |
| P2 | Validate structured data in CI ([#9]) | **Done** for Google's rules. The example build test runs every recipe page's JSON-LD through `@adobe/structured-data-validator` (Apache-2.0, maintained, no dependencies), offline: without a Schema.org vocabulary it applies only its Google rich result rules (Recipe, HowToSection, HowToStep, Person, durations). Checking against the Schema.org vocabulary itself would need a vendored `schemaorg-all-https.jsonld` snapshot (CC BY-SA 3.0, several MB), left open. Rejected: `structured-data-testing-tool` (last published 2022-05), `schema-dts` (TypeScript types, not a validator), `schemaorg-jsd` (last published 2021-02). |
| P3 | Fail-on-warning option | **Done.** `failOnWarning: true` counts warnings and infos as errors, as `gram check --strict` does (everything but a lint hint). |
| P1 | Make loader and component rendering defaults consistent ([#2]) | **Done** (issue closed). |
| P1 | Verify cache invalidation when the Astro collection schema changes ([#3]) | **Done** (issue closed). |
| P1 | Harden recipe path, slug and URL handling ([#4]) | **Done** (issue closed). |
| P1 | Establish Gram and Astro compatibility testing ([#5]) | Supported versions, update policy, the packed tarball tested on the declared floors, automated dependency updates. |
| P1 | Align publication metadata with wordpress-to-gram ([#6]) | Frontmatter conventions shared with the migration (slug, image, dates, author, tags, source, draft, redirects, durations); see also M4. |
| P1 | Validate real migrated recipes from Carnet de Saveurs ([#7]) | See the issue. |
| P2 | Reconcile documentation and type-check Astro components ([#10]) | See the issue. |
| P0 | Prepare first private production-ready release (0.1.0) ([#11]) | A tarball built with `npm pack` from a verified commit, with its SHA-256, the commit and the lockfile recorded, installed by path with npm, Bun or pnpm (`docs/private-delivery.md`). The licensing conditions are met by the Gram floor (1.7.1; the exception ships from 1.6.4). Publication moved to [#149]. A local SBOM of a consumer install (`npm sbom`) is release evidence only; the release SBOM is [#99]. |
| P0 | Prevent native component imports from pulling in `gram.css` ([#57]) | Keep the renderer stylesheet and its global rules out of the native component entry point. |
| P1 | Allow plain step text in `GramSteps` ([#54]) | Let consumers hide inline ingredient quantities and timer kinds. |
| P1 | Warn about ignored frontmatter after a byte order mark ([#51]) | Surface metadata loss in BOM-prefixed recipes. |
| P1 | Check ingredient quantities in JSON-LD parity tests ([#41]) | Compare structured-data quantities with what readers see. |

## M2 — Composable UI components

| Priority | Issue | Body |
|---|---|---|
| P1 | Native `GramIngredients`, `GramSteps`, `GramMetrics` components ([#12]) | **Done.** Built on the compiled model: static markup with `astro-gram-` classes, Gram's formatters and UI strings, tooltip content as visible text. Unstyled unless the site imports the optional `astro-gram/components.css`, themed through `--astro-gram-*` custom properties. |
| P2 | Accessibility audit of the default view ([#13]) | **Done.** axe-core and html-validate run on each native component and on every built page of the example, with the renderer's four known findings allow-listed on its pages; contrast reviewed by hand (every light-mode pair reaches AA since [gram#408]). See the README's *Accessibility* section; the renderer's issues are upstream proposals below. |
| P2 | Print stylesheet ([#14]) | **Done.** `toPrintHTML` returns a standalone document (web fonts, global resets) and `gram.css` has no print rules, so astro-gram has its own: `@media print` in `astro-gram/styles.css` for the default view (controls, chevron and hover tooltips hidden, steps kept whole, section titles kept with their steps) and in `astro-gram/components.css` for the native components (black on white, no backgrounds, steps, ingredient lines and notes kept whole, headings kept with what follows). Limitations: a closed shopping list prints open only with `::details-content` (Chrome 131, Safari 18.4, Firefox 143), and Firefox ignores `break-after: avoid-page`. See the README's *Print* section. |
| P3 | Theme tokens ([#14]) | **Done.** One theming API for both views: `astro-gram/styles.css` sets Gram's text, strong text, muted text, background, border and font tokens inside the default view from the `--astro-gram-*` properties of the native components, falling back to Gram's own light or dark values. README *Theming* lists the mapping, dark mode for both views and the collisions of `gram.css`'s unprefixed tokens. |

## 0.1.x — Stabilization

| Priority | Issue | Body |
|---|---|---|
| P2 | Handle lone carriage returns in diagnostic locations ([#53]) | Point to the correct line in CR-only recipes. |
| P2 | Stop persisting checkout credentials in CI and Pages ([#64]) | Disable credential persistence in jobs that do not push. |
| P2 | Browser tests (Playwright) for accessibility, responsive layout and print ([#26]) | Originally tracked in M3. A base suite runs on the built example (`test/e2e/`, CI `e2e` job); see the issue for the remaining checks. |

## Public release & OSS activation

Turns the private releases into a public one. Gated by the maintainer's go/no-go and by
publication readiness: CI running again, the repository made
public, its rulesets and security features, the npm environment and trusted publisher. See
[#149] for the checklist.

| Priority | Issue | Body |
|---|---|---|
| P1 | Public release and OSS activation ([#149]) | Repository activation, npm publication with provenance, the Pages demo, and the README switched from the private tarball to `npm install astro-gram`. |
| P2 | Enable GitHub code scanning, secret scanning and push protection once public ([#110]) | Moved from M1: these features need a public repository. |
| P2 | Create the GitHub release from the tag ([#85]) | Moved from M1: release notes and the exact tarball npm received. |
| P2 | Generate release SBOM and verify provenance ([#99]) | Split: the SBOM tied to the published tarball and the provenance check belong here; M1 only records a local SBOM of a consumer install as evidence (`docs/private-delivery.md` *SBOM*). |

## M3 — Progressive interactivity (0.2.0)

Use official Gram capabilities for recipe semantics and report confirmed gaps upstream through
[#8]. Keep reusable Astro components, styles, and opt-in client controllers modular, with an
accessible static default. Audit browser dependencies, bundle sizes, and license obligations
before adding client code ([#1], [#143]).

| Priority | Issue | Body |
|---|---|---|
| P1 | Establish the upstream-first architecture ([#143]) | Inventory official Gram capabilities and define the public boundaries for static views, optional styles, and client controllers. |
| P1 | Add composable recipe view presets ([#144]) | Compose reusable classic, compact, inline-quantity, and per-preparation views from the compiled Gram model. |
| P1 | Design shared recipe interaction state ([#145]) | Share portions, checked ingredients, active steps, and timers where views belong to the same recipe session. Keep independent instances isolated. |
| P1 | Build a recipe presentation showcase ([#147]) | Start with the M3 presets and controls on representative fixtures. Extend the example as public cooking and planning components ship. |
| P2 | Portion scaling ([#15]) | `applyScale()` client-side, or pre-rendered variants; measure bundle cost first. |
| P2 | Restore the shopping-list copy button with an opt-in script ([#16]) | Currently hidden by `astro-gram/styles.css`. |
| P2 | Ingredient checklists ([#16]) and timers ([#17]) | Progressive enhancement only. |
| P2 | Delegate the Schema.org `Recipe` export to Gram ([#178]) | `src/json-ld.ts` holds generic Gram logic (ingredients, quantities, alternatives, instructions, sections, durations) that ADR-0002 puts upstream, proposed on [gram#7]. Once `@gram-lang/renderer` ships the export, `recipeToJsonLd()` delegates to it and keeps only the Astro adapter: image resolution, page and step URLs (`stepOrdinals()`, `stepDomId()`), safe serialization and `GramJsonLd`. Its public API stays the same; author, description, dates and canonical URL stay the site's. |
| P2 | Make default component ids unique per entry and per instance ([#25]) | **Done** (issue closed). See the README's *Choices of the native components*. |

## M4 — Editorial integration (0.3.0)

| Priority | Issue | Body |
|---|---|---|
| P2 | `GramEmbed` for MDX ([#18]) | Embed a collection entry by id in an article. |
| P2 | Publication metadata conventions ([#6], in M1) | `date`, `updated`, `draft`, `redirect_from` keys as documented application conventions, not Gram keys. |
| P3 | Alternative sources ([#19]) | A source interface (e.g. a Git snapshot exported by `mealie-gram`), only if a second source needs it. |

## M5a — Cooking experience (0.4.0)

| Priority | Issue | Body |
|---|---|---|
| P1 | Add mise en place components and views ([#146]) | Compose static preparation views and optional checklists from official Gram data. Reuse M3 checklist behavior and recipe session state. |
| P1 | Design cooking modes and shopping list aggregation ([#22]) | Prioritize global and guided step-by-step views for a single recipe. Use Gram's contextual ingredients and reuse M3 controls and mise en place. Multi-recipe orchestration and shopping list aggregation remain exploratory. |

## M5b — Cooking planning (0.5.0)

| Priority | Issue | Body |
|---|---|---|
| P1 | Add recipe timeline and run sheet views ([#20]) | Reuse official Gram scheduling and layout capabilities for relative plans and target serving times. Distinguish authored durations from estimates and provide accessible static and print views. |

## M6 — Advanced features (0.6.0+)

| Priority | Issue | Body |
|---|---|---|
| P3 | Evaluate optional nutrition and yield analysis ([#21]) | Use the official Gram analyzer with a configured ingredient database. Document provenance, uncertainty, and coverage gaps. |

After production cutover, Carnet de Saveurs demonstrates these features on its recipe corpus by
composing public astro-gram components and reporting gaps at the appropriate layer. The showcase
has its own post-migration milestone, so WordPress cutover can proceed independently. [Gram showcase epic]

## Performance

Benchmark cold and incremental builds on large collections ([#23], P3, originally tracked in M5).
Set a release target after reviewing the measurements. If they justify concurrent compilation
([#29], P3, a sub-issue of [#23] previously tracked under M1), split `syncFile` into a pure
compilation and image phase with bounded concurrency and an ordered apply phase. Keep duplicate
checks, diagnostic order, and store writes deterministic.

## Upstream proposals (Gram)

Ongoing P2 work in [#8] is non-blocking for the private releases. The release licensing conditions are tracked
in [#11]. The Gram proposals below were filed upstream on 2026-12-06 as [gram#399] to [gram#409].

| Proposal | Why |
|---|---|
| Renderer option to omit script-dependent controls (copy button) on static pages ([gram#402]) | Avoid dead controls without CSS overrides. |
| Report an ignored frontmatter block as a warning ([gram#400]) | A `---` block after a blank line or a `//` comment is read as step text: `meta` is empty and neither `gram build` nor the compile API reports it (`gram check` says only `MISSING_TITLE`; it already reports a comment *inside* the block). astro-gram emits `ASTRO_GRAM_FRONTMATTER_IGNORED` for both cases, at the line of the block ([#43]). |
| Say which step durations are Gram's default ([gram#406]) | A step without a timer counts 2 minutes, and the compiled `tasks` cannot tell it from a step timed `~{2 min}`; Gram computes no cook time. Needed to publish Gram's computed times without inventing data; until then astro-gram publishes only its authored `prep_time` / `cook_time` / `total_time` keys, and the computed total on request. |
| Clarify the license of renderer output and `gram.css` | **Done** upstream: [gram#413], answered by [Gram PR #416] (output exception, MIT stylesheets), published in 1.6.4; astro-gram's `@gram-lang/*` floor is 1.7.1. |
| Keep `modifiers` in `aggregateSectionIngredients` ([gram#401]) | **Done** upstream in 1.6.4: it returns `modifiers`, `optional` only when every merged mention is, and the renderer's lists show "(optional)" by that rule. `GramIngredients` and the structured data read Gram's flag since #151; the recomputation from the mentions, which disagreed with Gram on a measured mention beside an unmeasured one, is gone. |
| Renderer option for the base heading level ([gram#404]) | The recipe view writes an `h1` title, then `h5` shopping list group titles (`.mep-group-title`) and `h3` sections: levels skip (axe `heading-order`, html-validate `heading-level`), and a site whose page already has an `h1` cannot place the recipe in its outline. A base level option, with levels following it without gaps, would fix both. |
| Valid markup for the timing pill ([gram#403]) | Each `<span class="timing-pill">` holds a `<div class="timing-tooltip">`, flow content inside phrasing content (html-validate `element-permitted-content`); a `<span>` tooltip would do. |
| Expose `data-tooltip` content to keyboard and assistive technology ([gram#403]) | An ingredient's "optional" is shown in a hover tooltip only (its preparation and alternatives also appear in the ingredient lists). Print it as text, or tie it to a focusable trigger with `aria-describedby`. |
| Move the shopping list copy button out of `<summary>` ([gram#402]) | A button inside `<summary>` is nested interactive content (axe `nested-interactive`). astro-gram hides the button, which only hides the issue; restoring it (M3) needs it fixed. |
| Unique footnote ids by default ([gram#405]) | Footnote ids are `note-1`, `note-2`… for every recipe (`renderId` defaults to `"note"`), so two recipes on one page collide unless each gets its own `renderId`. A default derived from the recipe (its slug) would avoid it. |
| Add a `makes` string to `@gram-lang/i18n` ([gram#407]) | Its `renderer` dictionary has no yield label: the HTML view shows `makes` with an icon only and the Markdown view prints `makes:` in English. Gram has no cook time, so the cook time label stays astro-gram's own; `GramMetrics` ships English and French labels for both, and other languages fall back to English. |
| Darken the muted and three step colours of `gram.css` to reach WCAG AA ([gram#408]) | **Done** upstream, already in astro-gram's floor (1.7.1): `--color-text-muted` is `oklch(51% 0 0)` (5.75:1 on white, 4.68:1 on `--color-bg-muted`), `--item-ref-text` / `--item-decl-text` `#047857` (5.48:1), `--item-checkpoint-text` `#0e7490` (5.36:1), `--item-timer-text` `#b45309` (5.02:1) (README's *Contrast* table). |
| A Schema.org `Recipe` export in `@gram-lang/renderer` ([gram#7]) | astro-gram builds it itself (`src/json-ld.ts`) and would delegate to it ([#178]). Needs found so far: overrides the site supplies (`description`, `author`, dates, `url`, `image`), a step numbering or step ids a page can anchor `HowToStep.url` on, estimated durations told apart from authored ones ([gram#406]); astro-gram's JSON-LD tests can be offered as fixtures. |
| Guard the renderer's `toLocaleLowerCase(context.lang …)` calls against an invalid language tag ([gram#399]) | The renderer lowercases text with its `lang` option, unvalidated (astro-gram passes the recipe language): `lang: "fr_FR"` makes `toHTML()` throw `RangeError` on any recipe with a total time, and `toMarkdown()` on a recipe with an optional ingredient. Fall back to the default case rules, as `GramIngredients` and `GramSteps` do. **Done** upstream, already in astro-gram's floor (1.7.1). The loader still refuses such a tag with `ASTRO_GRAM_INVALID_LANGUAGE` ([#45]), by choice: a tag `Intl` rejects is a frontmatter error the site should fix. |
| Index signatures (or `object` parameters) in the `@gram-lang/*` types ([gram#409]) | **Done** upstream, already in astro-gram's floor (1.7.1): `formatUsageQuantity()` takes an `object`. The view still reads the stored model as untyped JSON (`asItem()` in `src/view.ts`), and Astro's `parseData` still takes `Record<string, unknown>`, so the loader keeps its one cast there (`src/loader.ts`). |

## Not planned here

Mealie API clients, authentication, synchronisation, bidirectional conversion, editorial
administration and webhooks belong to `mealie-gram` or other projects. WordPress migration
belongs to `wordpress-to-gram`.

[#1]: https://github.com/juherr/astro-gram/issues/1
[#2]: https://github.com/juherr/astro-gram/issues/2
[#3]: https://github.com/juherr/astro-gram/issues/3
[#4]: https://github.com/juherr/astro-gram/issues/4
[#5]: https://github.com/juherr/astro-gram/issues/5
[#6]: https://github.com/juherr/astro-gram/issues/6
[#7]: https://github.com/juherr/astro-gram/issues/7
[#8]: https://github.com/juherr/astro-gram/issues/8
[#9]: https://github.com/juherr/astro-gram/issues/9
[#10]: https://github.com/juherr/astro-gram/issues/10
[#11]: https://github.com/juherr/astro-gram/issues/11
[#12]: https://github.com/juherr/astro-gram/issues/12
[#13]: https://github.com/juherr/astro-gram/issues/13
[#14]: https://github.com/juherr/astro-gram/issues/14
[#15]: https://github.com/juherr/astro-gram/issues/15
[#16]: https://github.com/juherr/astro-gram/issues/16
[#17]: https://github.com/juherr/astro-gram/issues/17
[#18]: https://github.com/juherr/astro-gram/issues/18
[#19]: https://github.com/juherr/astro-gram/issues/19
[#20]: https://github.com/juherr/astro-gram/issues/20
[#21]: https://github.com/juherr/astro-gram/issues/21
[#22]: https://github.com/juherr/astro-gram/issues/22
[#23]: https://github.com/juherr/astro-gram/issues/23
[#25]: https://github.com/juherr/astro-gram/issues/25
[#26]: https://github.com/juherr/astro-gram/issues/26
[#29]: https://github.com/juherr/astro-gram/issues/29
[#41]: https://github.com/juherr/astro-gram/issues/41
[#43]: https://github.com/juherr/astro-gram/issues/43
[#45]: https://github.com/juherr/astro-gram/issues/45
[#51]: https://github.com/juherr/astro-gram/issues/51
[#53]: https://github.com/juherr/astro-gram/issues/53
[#54]: https://github.com/juherr/astro-gram/issues/54
[#57]: https://github.com/juherr/astro-gram/issues/57
[#64]: https://github.com/juherr/astro-gram/issues/64
[#85]: https://github.com/juherr/astro-gram/issues/85
[#99]: https://github.com/juherr/astro-gram/issues/99
[#110]: https://github.com/juherr/astro-gram/issues/110
[#143]: https://github.com/juherr/astro-gram/issues/143
[#144]: https://github.com/juherr/astro-gram/issues/144
[#145]: https://github.com/juherr/astro-gram/issues/145
[#146]: https://github.com/juherr/astro-gram/issues/146
[#147]: https://github.com/juherr/astro-gram/issues/147
[#149]: https://github.com/juherr/astro-gram/issues/149
[Gram showcase epic]: https://github.com/juherr/carnet-de-saveurs/issues/90
[gram#7]: https://git.gram-lang.org/gram-lang/gram/issues/7
[gram#399]: https://git.gram-lang.org/gram-lang/gram/issues/399
[gram#400]: https://git.gram-lang.org/gram-lang/gram/issues/400
[gram#401]: https://git.gram-lang.org/gram-lang/gram/issues/401
[gram#402]: https://git.gram-lang.org/gram-lang/gram/issues/402
[gram#403]: https://git.gram-lang.org/gram-lang/gram/issues/403
[gram#404]: https://git.gram-lang.org/gram-lang/gram/issues/404
[gram#405]: https://git.gram-lang.org/gram-lang/gram/issues/405
[gram#406]: https://git.gram-lang.org/gram-lang/gram/issues/406
[gram#407]: https://git.gram-lang.org/gram-lang/gram/issues/407
[gram#408]: https://git.gram-lang.org/gram-lang/gram/issues/408
[gram#409]: https://git.gram-lang.org/gram-lang/gram/issues/409
[gram#413]: https://git.gram-lang.org/gram-lang/gram/issues/413
[Gram PR #416]: https://git.gram-lang.org/gram-lang/gram/pulls/416
[#178]: https://github.com/juherr/astro-gram/issues/178
