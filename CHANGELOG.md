# Changelog

All notable changes to astro-gram are documented in this file, in the
[Common Changelog](https://common-changelog.org) format.

## [Unreleased]

### Changed

- **Breaking:** leave out of the JSON-LD a frontmatter `published` or `updated` date-time without
  `Z` or an offset (`2026-12-06T08:30:00`), which names no instant: `GramJsonLd` warns about it
  at build, naming the entry, and the new `dateIssues()` of `astro-gram/json-ld` lists it; a
  `datePublished` or `dateModified` prop without a zone fails with `ASTRO_GRAM_INVALID_DATE`.
  The same holds for an offset outside `-12:00` to `+14:00` (`2026-12-06T08:30:00-13:00`,
  reason `offsetOutOfRange`), which was published before (#220)
- Build the JSON-LD with `@gram-convert/export-schema-org` (`^0.1.0-next.0`), the Schema.org
  exporter ported from astro-gram, instead of astro-gram's own copy; the API, options and error
  codes of `astro-gram/json-ld` are unchanged (#220, ADR-0019)
- Name a cookware item that shares its id with an ingredient from the cookware registry in the
  JSON-LD step text, as `GramSteps` shows it (`Pan`, was `pan`) (#220)

## [0.3.0] - 2026-12-19

0.3.0 is the first public release: the repository is public and the package is published on npm
with provenance (`npm install astro-gram`), from the `release.yml` workflow (#149).

### Added

- Add `GramRecipeView`, a whole recipe view composed from the native components, with a
  `layout` prop (`classic`, `compact`, `inline`, `preparations`), `header`, `aside` and
  `footer` slots, and the layout rules of `astro-gram/components.css`; its preparation titles
  are the targets of references between sections, through the new `anchor` prop of
  `GramSteps` (#144)
- Break a word longer than the line in `GramMetrics`, `GramIngredients` and `GramSteps`
  (`overflow-wrap: anywhere` in `astro-gram/components.css`), so a long ingredient name no
  longer overflows a narrow container nor widens a column (#144)

### Changed

- **Breaking:** require `@gram-lang/*` `^1.7.1` (was `^1.7.0`): Gram now resolves a `paths:`
  alias by own property only, so astro-gram no longer copies `paths` into an object without a
  prototype; `@toString/` stays undeclared (#112)
- Move the Astro and Vite path rules of images, recipe paths and watched paths into an
  Astro-aware library on the confinement core, with structured refusals mapped to the same
  `ASTRO_GRAM_*` codes; no diagnostic changes (#201, ADR-0017)

## [0.2.0] - 2026-12-18

0.2.0 is a private release, like 0.1.0: the package stays `"private": true` and is delivered as
an `npm pack` tarball with its SHA-256, or as a Git checkout of the release commit
(`docs/private-delivery.md`). It completes the private production-ready integration of M1
(#11). Publication on npm is future work, tracked in #149.

### Added

- Add the `section` prop of `GramIngredients` and `GramSteps` (and option of
  `ingredientGroups()` and `stepSections()`): one section of a recipe, titled by the page, its
  steps keeping their recipe-wide ids, its notes numbered within it; instances of different
  sections of one recipe share the default id prefix, never those of two recipes; a reference
  to another section links only to the sections listed in `GramSteps`' `linkedSections` (#144)
- Ship `THIRD-PARTY-NOTICES.txt`, the complete MIT notice of the Phosphor icons that
  `@gram-lang/renderer` inlines into `GramRecipe` and `render(entry)` pages (Phosphor 2.x,
  Copyright (c) 2023 Phosphor Icons), and document how a site distributes it (README
  *Licensing*) (#165).
- Add the `description`, `author` and `stepIdPrefix` props to `GramJsonLd` (and options to
  `recipeToJsonLd()`): a summary and author names the site supplies over the frontmatter keys,
  and with `url` a `url` per `HowToStep` pointing to its step on the page, which `GramSteps` now
  marks with an id (`<idPrefix>-step-<n>`, both numbered by one `stepOrdinals()`); a
  `stepIdPrefix` outside `[A-Za-z][A-Za-z0-9_-]*` or a `url` that is not absolute http(s) fails
  with `ASTRO_GRAM_INVALID_STEP_URL`

### Changed

- **Breaking:** require `@gram-lang/*` `^1.7.0` (was `^1.6.4`): the native steps read Gram's
  `tokenKind()`, which 1.7.0 introduced (ADR-0015)
- Read whether an ingredient entry is optional from Gram's own `optional` modifier in
  `GramIngredients` and `recipeIngredient`, instead of recomputing it from the mentions (#151,
  ADR-0015)
- **Breaking:** fail the load with an `ASTRO_GRAM_BASE_UNAVAILABLE` error when the loader's `base`
  does not exist, is not a directory, cannot be resolved or cannot be listed, instead of comparing
  it as written or loading no recipe; nothing is listed or compiled, and `astro dev` reloads everything once a file
  appears under `base` (ADR-0013)
- Read recipes, their `@use`d modules and `.gram/config.yaml` through an internal confinement
  adapter (`src/confinement.ts`, ADR-0013): a verified read from a handle opened with
  `O_NOFOLLOW` and `O_NONBLOCK`, kept only when it is a regular file and the one the path leads to
  when checked again; `image` values are located through the same adapter
- **Breaking:** refuse every `image` value carrying a `..` segment with
  `ASTRO_GRAM_IMAGE_UNSUPPORTED_URL`, before any file is read, even one that stays inside the
  base (`../images/photo.jpg` from a recipe folder): a recipe names its image at or below its
  folder, or from the project root (ADR-0013, which supersedes ADR-0012)

### Fixed

- Mark a measured optional mention as optional in a sectioned `GramIngredients` when the same
  ingredient is also mentioned unmeasured and required (`@?zest{1 tsp}` beside `@zest{}`): Gram
  lists them as two entries, and only the second is required (#151)
- Show an ingredient that shares its id with a piece of cookware (`@pan{1}` beside `#pan`) as an
  ingredient in `GramSteps`, as Gram does, instead of as cookware: the kind is read from the
  step's section with `tokenKind()`, no longer from the registry
- Refuse a `@use`d module that is not a regular file (a FIFO, a directory) with an
  `ASTRO_GRAM_PATH_NOT_FILE` error, and a `.gram/config.yaml` that is not one with
  `ASTRO_GRAM_CONFIG_INVALID`, instead of hanging the build on a FIFO; one that cannot be checked
  (a link loop, a permission refused) with `ASTRO_GRAM_PATH_UNREADABLE` instead of
  `MODULE_NOT_FOUND`
- Refuse an `image` that is not a regular file with `ASTRO_GRAM_IMAGE_NOT_FILE`, checked without
  opening it, and one that cannot be checked with `ASTRO_GRAM_IMAGE_UNREADABLE`, instead of
  taking it for a missing file (which kept its entry in `astro dev`) or, for a `/…` public path,
  looking it up in the project root
- Name system errors in diagnostics by their code only (`ELOOP`), never by their message, which
  holds absolute paths
- Leave intermediate preparations declared on a step (`->&fond{}`) out of the `HowToStep` text of the
  JSON-LD, as the native `GramSteps` view does, instead of appending their names to it

## [0.1.0] - 2026-12-12

0.1.0 is a private release: the package stays `"private": true` and is delivered as an
`npm pack` tarball with its SHA-256 (`docs/private-delivery.md`). Publication on npm is future
work, tracked in #149.

_Initial release._ astro-gram loads, compiles and renders [Gram](https://gram-lang.org) recipes
(`.gram` files) in Astro 7 content collections at build time, with the official `@gram-lang/*`
packages: a content loader, located diagnostics, components for the default and native views,
Schema.org structured data, a typed reading of the frontmatter and optional stylesheets.

It requires Node.js 22.23.4 or later, Astro 7.4 or later (a peer dependency) and
`@gram-lang/*` 1.6.4 or later, the first Gram release whose packages ship their license files
and the output exception that covers what they produce.

### Added

- Add `gramLoader()` (`astro-gram/loader`), an Astro content loader that discovers `.gram` files,
  composes their `@use` imports and compiles them as the Gram CLI does; each entry stores the
  official compiled model and renders the official HTML view, so `render(entry)` works as for
  Markdown
- Add loader options `base`, `pattern`, `locale`, `renderer`, `failOnWarning` and `generateId`;
  files and folders starting with `_` are importable modules, not recipes
- Resolve `@use` aliases from the `paths:` of `<base>/.gram/config.yaml`
- Name entries after their path relative to `base`, overridable by a `slug` frontmatter key or by
  `generateId`; invalid and duplicate ids fail the build
- Report invalid recipes with their file, line and column and an `ASTRO_GRAM_*` code
  (`GramLoadError`): `astro build` fails, `astro dev` logs the errors and keeps running
- Recompile in `astro dev` only the changed recipe and the recipes that import the changed file
- Re-render unchanged recipes after a Gram compiler or renderer upgrade, through an input digest
  that covers their versions
- Fail `astro build`, `astro sync` and `astro check` with `ASTRO_GRAM_GRAM_VERSION_MISMATCH`
  (`GramVersionMismatchError`) when the site resolves a `@gram-lang/*` package of astro-gram's
  dependency tree at another version than astro-gram: built pages import them from the site,
  so a site pinning an older renderer published JSON-LD quantities that differ from the page
  (`1/4 cup` for `4 cuillères à soupe`). The README shows the `vite` option that bundles
  astro-gram's copies instead; a Vite `external` entry naming the package voids it, since Vite
  keeps it external, and the build still fails, naming that entry. Custom `resolve.alias`,
  `resolve.dedupe` and plugins or integrations that change resolution are outside the check
  (#153)
- Warn with `ASTRO_GRAM_FRONTMATTER_IGNORED` about a frontmatter block that Gram silently drops
- Resolve the `image` frontmatter key (a relative path or an http(s) URL) through Astro's image
  pipeline with `gramSchema`, and read its text alternative from `image_alt`
- Confine local images to `base` and `/…` images to the Astro project, symbolic links resolved
  (`ASTRO_GRAM_IMAGE_OUTSIDE_BASE`, `ASTRO_GRAM_IMAGE_OUTSIDE_PROJECT`): a `../` image leaving
  `base` fails the build, and so does a `/…` image naming no file
  (`ASTRO_GRAM_IMAGE_NOT_FOUND`). An image value other than an http(s) URL keeps to letters,
  digits, spaces and `. _ ~ + - , ( ) & @ /`, with `..` only after a leading `.` and no `/@…`
  first segment (`ASTRO_GRAM_IMAGE_UNSUPPORTED_URL`). Recipe discovery no longer follows symbolic links, so
  recipes reached through one are not loaded (#111, ADR-0012)
- **Breaking:** read a bare `image` value as a path relative to the recipe file, which must name
  an existing file inside `base` (`ASTRO_GRAM_IMAGE_NOT_FOUND` otherwise): Vite aliases and
  package specifiers (`~/…`, `@/…`, `@scope/…`) are no longer supported in recipes, since Vite
  resolved them against targets the loader cannot check. Write `/src/assets/x.jpg` instead of
  `~/assets/x.jpg`. A public asset reached through a symbolic link must also stay inside the
  public directory (`ASTRO_GRAM_IMAGE_OUTSIDE_PROJECT`) (#111, ADR-0012)
- Refuse a recipe whose path Astro would read as another file, a `%` escape, `?` or `#` in a
  folder or file name, with `ASTRO_GRAM_RECIPE_PATH_UNSUPPORTED`: Astro resolved its image from
  that other path, outside `base` for a folder named `%2e%2e` (#111, ADR-0012)
- In `astro dev`, when a recipe fails to reload, or fails at startup over an entry persisted by
  a previous run, resolve its image again as Vite would import it now, and remove its entry if
  that image is refused (it, or a folder above it, has become a symbolic link leading out of
  `base`, or out of the public directory or the project for a `/…` image, or a public file now
  shadows the project file accepted before) or is a missing `/…` image, instead of keeping its
  last valid version, which Vite served through the link; a `/…` image inside `base` is now
  watched like a relative one (#138, ADR-0012)
- When `astro dev` starts on a recipe that fails, remove the entry an earlier astro-gram stored
  for it when the current rules would not have stored it: a recipe path Astro reads as another
  file, or a bare `image` value stored as written, which Vite resolved as an alias or a package
  (#138, ADR-0012)
- Add `GramRecipe`, the complete recipe as static HTML from `@gram-lang/renderer`, with no
  client-side JavaScript (`astro-gram/components`); the page imports `astro-gram/styles.css`,
  and a page importing only native components does not bundle `gram.css`
- Add the native components `GramMetrics`, `GramIngredients` and `GramSteps`, which build their
  own static markup from the compiled model, with ids unique per entry and instance; a
  recipe-wide `GramIngredients` entry is marked optional only when every mention it adds up is
  (#75)
- Add the `quantities` and `timerKind` props of `GramSteps`, which render the step text without
  the ingredient amounts or the timer kind
- Add `GramJsonLd` and `astro-gram/json-ld` (`recipeToJsonLd()`, `serializeJsonLd()`,
  `richResultGaps()`, `durationIssues()`): Schema.org `Recipe` data built only from authored
  data, with the optimized recipe image; an ingredient alternative is one `recipeIngredient`
  entry (`20 g butter or 20 g margarine`, #74), and a step names its options
  (`butter or margarine`)
- Name ingredients and cookware from the recipe's own registry only: an ingredient or tool
  called `constructor` is neither shown nor published as `Object`, and an `@toString/` alias
  is reported as undeclared (#112)
- Write a step mention in `recipeInstructions` as `GramSteps` shows it: by its alias when it has
  one (`Beat the @eggs:egg{1}` reads `Beat the egg`, `@&` references and cookware included), by
  its registry name otherwise; `recipeIngredient` keeps the registry name (#114)
- Publish the authored `prep_time`, `cook_time` and `total_time` durations, and Gram's computed
  total only on request (`durations="computed"`)
- Publish the `published` and `updated` frontmatter dates as `datePublished` and `dateModified`,
  validated against an ISO 8601 profile
- Mark an optional ingredient in `recipeIngredient` with the localized label `GramIngredients`
  shows (`1 gousse vanille (optionnel)`), only when every mention of it is optional (#71)
- Format `recipeIngredient` amounts in the language `GramIngredients` uses: a recipe without
  `language` on a site whose loader `locale` is `fr` publishes `1,5 dl cream (optionnel)`, as the
  page shows it; `inLanguage` stays the recipe's own `language` (#77)
- Format `recipeIngredient` amounts for buying, so they match the recipe-wide `GramIngredients`
  rather than the default per-section list: amounts of one ingredient are added up, a compound
  amount follows Gram's buying rules for the recipe's language (`1 cup + 2 tbsp butter` in
  English, `18 tbsp beurre` in French), and a total stays within the units of that language (#70)
- Add `recipeMetadata()` (`astro-gram/meta`), a typed, non-mutating reading of the frontmatter
  that lists unreadable values in `issues` instead of guessing them
- Add `astro-gram/styles.css` for the default view and the optional `astro-gram/components.css`
  for the native components, themed through `--astro-gram-*` custom properties, with print rules;
  both carry their whole MIT text in a `/*! … */` notice the bundled CSS keeps, and
  `astro-gram/styles.css` also carries the whole MIT text of the `gram.css` it imports, whose own
  notice the bundled CSS would otherwise lose
- Document a migration from WordPress exports and the accessibility choices of the components
- License astro-gram under GPL-3.0-or-later with a GPLv3 Section 7 exception for the output it
  produces from your recipes (`LICENSE-EXCEPTIONS.md`); the two stylesheets are MIT
  (`LICENSE-MIT`)
- Document the security policy (`SECURITY.md`), the code of conduct (Contributor Covenant 2.1)
  and the contribution policies: public API, semantic versioning before 1.0, deprecation,
  supported versions and inbound = outbound licensing (`CONTRIBUTING.md`)
- Check, before publishing to npm, that the tagged commit is on `main` and passed
  `quality-gate` and `security-gate` there: the release workflow verifies that evidence on
  GitHub Actions before it installs anything, and refuses to publish without it. The check runs
  from the tagged commit's own workflow, so the release boundary remains the tag ruleset and the
  required reviewer of the `npm` environment (#126)

[0.2.0]: https://github.com/juherr/astro-gram/compare/private-0.1.0...private-0.2.0
[0.1.0]: https://github.com/juherr/astro-gram/tree/private-0.1.0
