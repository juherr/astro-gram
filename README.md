# astro-gram

Load, compile and render [Gram](https://gram-lang.org) recipes (`.gram` files) in
[Astro](https://astro.build) content collections, at build time, with the official Gram
packages.

> **Status: public release (0.3.0)**, published on npm with provenance (see
> [Installation](#installation)). Licensed under GPL-3.0-or-later (see [Licensing](#licensing)).

## Features

- `gramLoader()`: an Astro content loader that discovers `.gram` files, composes their `@use`
  imports and compiles them with the official pipeline.
- Each entry's `data` is the official compiled model (`@gram-lang/kitchen`), plus the recipe's
  `image` resolved by Astro's image pipeline (see [Images](#images)) and `astroGram.lang`, the
  loader's default language (its `locale`), and `astroGram.id`, the entry id; its rendered
  content is the official HTML view (`@gram-lang/renderer`), so `render(entry)` works as it
  does for Markdown.
- Build errors name the file, line and column of every invalid recipe. In `astro dev`, an invalid
  recipe logs the same located errors and is skipped (or keeps its last valid version) instead
  of stopping the server. The image the kept entry names is resolved again, as Vite would
  import it now, both after a failed reload and when `astro dev` starts on a recipe that fails
  over the entry a previous run stored: the entry is removed if that image is refused (it, or a
  folder above it, now leads through a symbolic link out of `base`, or out of the public
  directory or the project for a `/…` image, a public file included that now shadows a project
  file) or missing, unless it is a missing relative image. It is removed too when the current
  rules would not have stored it: a recipe path Astro reads as another file, or a `data.image`
  an earlier astro-gram stored as written (a bare name Vite resolved as an alias or a package).
  A removed entry comes back when the recipe is edited after the image is fixed. A `/…` image
  outside `base` is not watched: it is checked again only when its recipe reloads.
- In dev, a change recompiles only the changed recipe and the recipes that import the changed
  file, directly or through other imports.
- `<GramRecipe>`: the complete recipe as static HTML, no client-side JavaScript.
- `<GramJsonLd>`: Schema.org `Recipe` structured data, built only from authored data.
- `<GramMetrics>`, `<GramIngredients>`, `<GramSteps>`: native components that build their own
  static markup from the compiled model (see [Native components](#native-components)).

## Requirements

- Node.js ≥ 22.23.4 (Astro 7.4's requirement; the repository uses Node 26, pinned in `mise.toml`).
- Astro ^7.4.

## Compatibility

| Dependency | Supported range | Tested in CI |
|---|---|---|
| Node.js | `engines`: ≥ 22.23.4 | Node 26 (`mise.toml`); the whole test suite on exactly Node 22.23.4 (`engines-floor` job) |
| Astro | peer dependency `^7.4.0` | the lockfile's version and, in the packaged-build test, the latest 7.x; exactly 7.4.0 (`dependencies-floor` job) |
| Gram (`@gram-lang/*`) | dependencies `^1.7.1` | the lockfile's version and, in the packaged-build test, the latest 1.x; exactly 1.7.1 (`dependencies-floor` job) |
| Package manager of the site | npm, Bun, pnpm | the packaged-build test installs the tarball with each (npm bundled with Node, Bun and pnpm at their `mise.toml` versions) and builds the site; pnpm in its default, strict layout, which the test asserts; the `dependencies-floor` job with npm only |

The `dependencies-floor` job runs `test/integration/packaged-build.test.ts` on Node 22.23.4 with
`ASTRO_GRAM_FLOOR=1`, so the lowest Node, Astro and Gram versions are tested together: the `npm pack` tarball is installed in a consumer site pinned to the lowest
versions `package.json` declares (npm `overrides` pin the `@gram-lang/*` packages astro-gram pulls
in), the test asserts that no other version was installed, then builds the site.

Supported consumer environment:

- **An Astro site.** astro-gram ships TypeScript and `.astro` sources
  ([ADR-0004](docs/adr/0004-ship-sources-without-build-step.md)) that the site's Astro and Vite
  compile; the modules cannot be imported from plain Node.
- **ESM only.** The package is `"type": "module"` and its `exports` have no `require` condition.
- **Type checking with `astro check`.** The packaged-build test type-checks every public export
  in the consumer site with `astro check`, with each package manager above. Plain `tsc` on a site
  cannot resolve `.astro` imports (the site's own included) and, since the sources ship as `.ts`,
  needs `@types/node` for the `node:*` modules they import.
- **Public API**: the entry points of `package.json` `exports` (`astro-gram/loader`,
  `astro-gram/components`, `astro-gram/json-ld`, `astro-gram/meta`, `astro-gram/styles.css`,
  `astro-gram/components.css`, `astro-gram/package.json`). Importing any other path of the
  package is not supported.

Update policy:

- Dependabot opens weekly update pull requests, for Bun (the workspace included) and GitHub
  Actions; `@gram-lang/*`, Astro (`astro`, `@astrojs/*`) and the remaining development tooling
  each come as one grouped pull request.
- `@gram-lang/*` stay `^` ranges, so a site picks up Gram's fixes without a new astro-gram
  release. The floors move only when astro-gram starts relying on a newer release.
- The loader's digest includes the compiler's version (the compiled model's
  `generator`, `@gram-lang/kitchen@<version>`) and the renderer's version: after a
  Gram upgrade, the next build recompiles and re-renders every recipe, even unchanged ones.

## Installation

Install it from npm with the site's package manager:

```bash
# One of these:
npm install astro-gram   # npm
bun add astro-gram       # Bun
pnpm add astro-gram      # pnpm
```

The private releases 0.1.0 and 0.2.0 were never published: they were delivered as checksummed
tarballs ([docs/private-delivery.md](docs/private-delivery.md)).

`astro` is a peer dependency (`^7.4`): an Astro site already has it, otherwise install it
alongside. Node.js ≥ 22.23.4 (see [Requirements](#requirements)). pnpm needs no hoisting setting:
the loader resolves the `@gram-lang/*` packages from astro-gram's own dependencies.

**Audit the site's own lockfile before deploying.** astro-gram's security checks scan its own
lockfile, not the site's, and its root `overrides` do not travel with the package: npm, Bun and
pnpm apply overrides only from the project they install in, so a site that installs astro-gram
(tarball or registry) resolves its own tree. Two cases are known, both through Astro's `svgo`
4.1.0, which pulls `css-select` 6. It asks for `css-what` `^7.0.0`, and css-what 7.0.0 carries
GHSA-2xp8-p559-r942, GHSA-4x64-245j-54h4 and GHSA-9j36-46c5-8qff (fixed in 8.1.0): astro-gram
overrides `css-what` to 8.1.0 in its own root ([#155](https://github.com/juherr/astro-gram/pull/155)).
It also asks for `domutils` `^3.2.2`, and domutils up to 4.0.2 carries GHSA-42h4-gpjh-8xhf,
GHSA-67qx-9g9r-35qr, GHSA-5pwf-qwq7-cwxj, GHSA-f3vc-4w2g-4762, GHSA-pvqx-4ghw-x6gp and
GHSA-qx47-vpjg-465w (fixed in 4.1.0): astro-gram overrides `domutils` to 4.1.0 or later. A site
may still resolve css-what 7.0.0 or domutils 3.2.2 through its own Astro tree. Audit the lockfile the site actually
has, with its package manager or with [OSV-Scanner](https://github.com/google/osv-scanner)
(installed separately):

```bash
# One of these, with the site's package manager:
npm audit                                              # npm (package-lock.json)
bun audit                                              # Bun (bun.lock)
pnpm audit                                             # pnpm (pnpm-lock.yaml)
# Or, for any of the three lockfiles:
osv-scanner scan source --lockfile package-lock.json   # or bun.lock, pnpm-lock.yaml
```

Only if the audit reports it, and until upstream is fixed, add a root override in the site and
install again: `"overrides": { "css-what": "^8.1.0", "domutils": "^4.1.0" }` (only the entries the
audit reports) in the site's `package.json` for npm and Bun (Bun also reads `"resolutions"`), or,
for pnpm, `overrides:` with `css-what: ^8.1.0` and `domutils: ^4.1.0` in
`pnpm-workspace.yaml`: pnpm 12 ignores a `pnpm.overrides` field in `package.json` and only warns.
A site that also declares `css-what` or `domutils` among its own dependencies must give that
declaration the override's range too, or npm refuses the install (`EOVERRIDE`).
These were checked with npm 11.20.0, Bun 1.4.5 and pnpm 12.26.0. Deploy once the site's security check comes back clean, or with
an exception documented explicitly for that advisory (what it affects in the site, why it is
accepted, until when).

**A site that declares its own `@gram-lang/*` packages.** The components and the `json-ld` and
`meta` helpers run in the pages Astro builds. There, Vite leaves a `@gram-lang/*` import to Node
whenever the site root resolves the package, so a built page uses the site's copy, not
astro-gram's (`astro dev` uses astro-gram's). That holds for the imports of astro-gram's sources
and for those of the Gram packages Vite bundles with them: a pnpm or Bun site that declares only
`@gram-lang/parser` gets astro-gram's `kitchen` running on the site's `parser`. At another
version, pages would format quantities differently from the HTML the loader stored and from what
astro-gram was tested with. Outside `astro dev`, the loader therefore fails with an
`ASTRO_GRAM_GRAM_VERSION_MISMATCH` error naming each package and both versions when the site root
resolves any `@gram-lang/*` package of astro-gram's dependency tree at another version. It runs
when content syncs, so `astro sync` and `astro check` fail too, not only `astro build`. Declare
the versions astro-gram resolves, or have Vite bundle astro-gram's copies in both environments
that render pages:

```js
// astro.config.mjs
export default defineConfig({
  vite: {
    environments: {
      prerender: { resolve: { noExternal: [/^@gram-lang\//] } },
      ssr: { resolve: { noExternal: [/^@gram-lang\//] } },
    },
  },
});
```

The site's own imports of `@gram-lang/*` are then bundled too, from the site's version. The
top-level `vite.ssr.noExternal` option does not reach the `prerender` environment Astro builds
static pages in. An `external` entry naming a `@gram-lang/*` package or one of its subpaths, in
`vite.resolve.external`, `vite.ssr.external` or either environment's `resolve.external`, wins over
`noExternal` in Vite: the package stays external, so the loader does not count the option for it,
and the error names that entry. The check reads only the `vite` options above: a custom
`resolve.alias` or `resolve.dedupe`, and Vite plugins or Astro integrations that change how
`@gram-lang/*` resolves, are outside what it guarantees. It does not look at what the pages
import: a site that only shows `render(entry)`, the HTML stored at sync, is refused as well when
it declares another `@gram-lang/renderer`, and the option above is its way out too.

The two stylesheets are opt-in imports:

- `import 'astro-gram/styles.css'` styles the default view, what `GramRecipe` and
  `render(entry)` output; it wraps Gram's `gram.css` (see [Theming](#theming)). Import it on
  every page that shows them: `GramRecipe` does not import it, so a page that imports only the
  native components from `astro-gram/components` ships none of `gram.css`.
- `import 'astro-gram/components.css'` is optional: minimal defaults for the native components
  (see [Styles of the native components](#styles-of-the-native-components)).

**Migrating from a pre-release build.** `GramRecipe` used to import `astro-gram/styles.css`
itself, which put `gram.css` in the bundle of any page importing `astro-gram/components`, even
for a native component alone. Add `import 'astro-gram/styles.css'` to every page that renders
`GramRecipe`.

## Usage

`src/content.config.ts`:

```ts
import { defineCollection } from 'astro:content';
import { gramLoader } from 'astro-gram/loader';

export const collections = {
  recipes: defineCollection({
    loader: gramLoader({ base: './src/content/recipes', locale: 'fr' }),
  }),
};
```

A recipe page, `src/pages/recipes/[...id].astro`:

```astro
---
import 'astro-gram/styles.css';
import { getCollection } from 'astro:content';
import { GramJsonLd, GramRecipe } from 'astro-gram/components';

export async function getStaticPaths() {
  const recipes = await getCollection('recipes');
  return recipes.map((recipe) => ({ params: { id: recipe.id }, props: { recipe } }));
}

const { recipe } = Astro.props;
---

<html lang="fr">
  <head>
    <GramJsonLd recipe={recipe.data} url={new URL(Astro.url.pathname, Astro.site).href} />
  </head>
  <body>
    <GramRecipe recipe={recipe.data} />
  </body>
</html>
```

Or, like Markdown:

```astro
---
import 'astro-gram/styles.css';
import { render } from 'astro:content';
const { recipe } = Astro.props; // a collection entry, as above
const { Content } = await render(recipe);
---
<Content />
```

### Loader options

| Option | Default | Meaning |
|---|---|---|
| `base` | — | Directory of the recipes, relative to the project root. It is the Gram project root: it confines `@use` imports, anchors `@/`, and holds the `.gram/config.yaml` whose `paths:` aliases (`@use "@bases/pate.gram"`) are read. |
| `pattern` | `['**/*.gram', '!**/_*.gram', '!**/_*/**']` | Glob(s) relative to `base`. Files and folders starting with `_` are modules to import, not recipes. |
| `locale` | `en` | UI language of the rendered HTML and of the components when a recipe has no `language` frontmatter key. Stored as `data.astroGram.lang`, which the structured data never publishes as the recipe's language. |
| `renderer` | `{}` | Options passed to `toHTML()` of `@gram-lang/renderer` (classes, icons, comments…). |
| `failOnWarning` | `false` | Treat warnings and infos as errors, like `gram check --strict`: `astro build` fails, `astro dev` logs them and skips the recipe. |
| `generateId` | — | `({ entry, base, data }) => string`, as in Astro's `glob()` loader: `entry` is the recipe path relative to `base` (POSIX, with its extension), `base` the URL of the base directory, `data` the frontmatter. When set, it alone decides the id: `slug` is ignored unless it reads `data.slug`. |

Entry ids are the file paths relative to `base`, without the extension (`desserts/brookie`).
They do not change when a recipe's title changes. As with Astro's glob loader, a `slug`
frontmatter key overrides the id (`slug: brookie-maison`); Gram's own `recipe.slug`, derived from
the title, is not used. A slug is one entry id: unicode and sub-paths (`desserts/brookie`) are
fine, but a list, an empty value, an empty, `.` or `..` segment (so a leading, trailing or doubled
`/`), a backslash, a `%`, `?` or `#` (which URLs would decode or cut off) or a control character
fails `astro build` with an `ASTRO_GRAM_INVALID_SLUG` error at the line of the key; `astro dev`
logs it and skips the recipe. Two recipes resolving to
the same id fail `astro build` with an
`ASTRO_GRAM_DUPLICATE_ID` error naming both files; `astro dev` logs it, keeps the first file in
path order, and loads the other one once the conflict is gone.

A recipe `language` or a `locale` that is not a BCP 47 tag (`fr_FR` for `fr-FR`), which the
renderer cannot use ([gram#399](https://git.gram-lang.org/gram-lang/gram/issues/399)), fails
`astro build` with an `ASTRO_GRAM_INVALID_LANGUAGE` error: at the line of the key, or once for
the option. `astro dev` logs it and keeps the previous entry; with an invalid `locale`, recipes
without their own `language` are not loaded.

For a folder per recipe (`recipes/brookie/recipe.gram`, next to its pictures), `generateId`
names each entry after its folder:

```js
gramLoader({
  base: './src/content/recipes',
  generateId: ({ entry }) => entry.replace(/\/recipe\.gram$/, ''),
});
```

An id returned by `generateId` follows the slug rules above (an `ASTRO_GRAM_INVALID_SLUG` error
naming `generateId`) and the same duplicate check.

Gram reads a frontmatter block only at the very start of the file (after a byte order mark, if
any), as flat `key: value` lines, and silently drops one with comments or indentation inside it,
or after blank lines or `//` and `/* */` comments. astro-gram reports such a block with an `ASTRO_GRAM_FRONTMATTER_IGNORED`
warning at the line of its opening `---` (an error with `failOnWarning`), until Gram reports it
itself ([gram#400](https://git.gram-lang.org/gram-lang/gram/issues/400)).

### Images

A recipe names its photo with an `image` frontmatter key (an astro-gram convention; Gram keeps it
as an unknown key), following Astro's convention for content collections: a path relative to the
`.gram` file, or a remote http(s) URL.

```gram
---
title: 'Crêpes du dimanche'
image: ./crepes.jpg
image_alt: 'Illustration d’une crêpe dorée dans une assiette blanche, sur fond vert'
---
```

An `image_alt` key (an astro-gram convention too, snake_case like `prep_time`) holds the
image's text alternative, which Astro's `<Image>` requires. `recipeMetadata()` reads it as
`imageAlt`. Without it, the example site renders the photo with an empty `alt`: the photo sits
next to the recipe title, and the
[W3C WAI images decision tree](https://www.w3.org/WAI/tutorials/images/decision-tree/) says of
an image that "shows content that is redundant to real text nearby": "Use an empty alt
attribute." Repeating the title would make screen readers announce it twice. Write `image_alt`
when the photo shows more than the title says; for "a simple graphic or photograph", the tree
asks for "a brief description of the image in a way that conveys that meaning".

The loader copies the value to `data.image` (`meta.image` keeps it as written). Only that value
is validated: `data.modules[].meta` holds the frontmatter of imported modules as written,
unvalidated, so never pass a value from it to `<Image>`. To resolve `data.image` through
Astro's image pipeline, declare `gramSchema` as the collection schema: it applies Astro's
`image()` helper, which Astro only hands to a collection schema, never to a loader's.

```ts
import { gramLoader, gramSchema } from 'astro-gram/loader';

export const collections = {
  recipes: defineCollection({
    loader: gramLoader({ base: './src/content/recipes' }),
    schema: gramSchema,
  }),
};
```

`data.image` is then the `ImageMetadata` of a local file, for `<Image>`, `<Picture>` or
`getImage()`, or the string of a remote URL, passed through as Astro does. A file of the public
directory (`/pub.jpg` for `public/pub.jpg`) is the exception: astro-gram accepts the value once
its checks pass, but Astro's `image()` does not resolve public-directory files, so with
`gramSchema` the build fails with Astro's `ImageNotFound` error. A site that wants public images
keeps a string schema (or none) and renders the URL itself. `GramJsonLd` accepts the
`ImageMetadata` or the remote URL and publishes the absolute URL of the optimized image:

```astro
---
import { Image } from 'astro:assets';
import { recipeMetadata } from 'astro-gram/meta';
const { image } = recipe.data;
const alt = recipeMetadata(recipe.data).imageAlt ?? '';
---
<GramJsonLd recipe={recipe.data} url={new URL(Astro.url.pathname, Astro.site).href} image={image} />
{typeof image === 'string' ? <img src={image} alt={alt} /> : image && <Image src={image} alt={alt} />}
```

A path starting with `.` is relative to the recipe file, and so is a bare value
(`image: images/crepes.jpg` is read as `./images/crepes.jpg`). Either must name an existing file:
one that points at no file fails `astro build` with an `ASTRO_GRAM_IMAGE_NOT_FOUND` error at the
line of the key; `astro dev` logs it, skips the recipe and loads it once the file appears. Vite
aliases and package specifiers (`~/assets/crepes.jpg`, `@/…`, `@scope/…`) are not supported in
recipes: they fail the same way, since Vite would resolve them against targets the loader cannot
check. Name a file of the project from its root instead (`/src/assets/crepes.jpg`).

A value other than an http(s) URL may only use letters, digits, spaces and
`. _ ~ + - , ( ) & @ /`, and never a `..` segment. Anything else, such as a query (`?`), `#`,
`%` or a backslash, and any value with a `..` segment (`../images/crepes.jpg`,
`images/../crepes.jpg`, `/../photos/crepes.jpg`), even one that would lead back inside `base`,
fails `astro build` with an `ASTRO_GRAM_IMAGE_UNSUPPORTED_URL` error at the line of the key,
before any file is read: Vite would read such a value differently from the checks below. An
image therefore lies at or below the recipe folder (`./…` or a bare path), or is named from the
project root (`/src/assets/crepes.jpg`) or the public directory.

A local image must lie inside `base`, symbolic links resolved: a symbolic link pointing outside
fails `astro build` with
an `ASTRO_GRAM_IMAGE_OUTSIDE_BASE` error at the line of the key, whether the file exists or not;
`astro dev` logs it, skips the recipe and does not watch the file. A symbolic link inside `base`
that resolves inside it is accepted; `astro dev` then watches the link, not its target, so
editing the target file in place does not reload the recipe. A path with one leading `/` is
resolved as Vite does: a file of the public directory is a public asset and must lie inside it
(accepted by astro-gram, though `gramSchema` cannot resolve it, see above),
a file under the project root (`/src/assets/crepes.jpg`) must lie inside the root, both with
symbolic links resolved, and an existing absolute filesystem path outside the project fails with
`ASTRO_GRAM_IMAGE_OUTSIDE_PROJECT`, as does a link leading out; a `/` path that names no
such file fails with `ASTRO_GRAM_IMAGE_NOT_FOUND`, and one whose first segment starts with `@`
(Vite's `/@fs/…`, `/@id/…`) with `ASTRO_GRAM_IMAGE_UNSUPPORTED_URL`. Only a missing public file
falls back to the project root. An image must be a regular file: a directory, a FIFO or a device
fails with `ASTRO_GRAM_IMAGE_NOT_FILE`, checked without opening it, so a FIFO cannot block the
build. A path that cannot be checked (a symbolic link loop, a permission refused) fails with
`ASTRO_GRAM_IMAGE_UNREADABLE`, naming the error code only; it is neither taken for a missing
file nor looked up in the project root, and `astro dev` drops the entry it kept. See
[ADR-0012](docs/adr/0012-confine-local-files-to-the-loader-base.md), superseded by
[ADR-0013](docs/adr/0013-internal-confinement-adapter-and-path-guard.md), which adds the `..`
refusal, then by
[ADR-0014](docs/adr/0014-astro-integration-on-path-guard-proposed-upstream.md) and
[ADR-0017](docs/adr/0017-own-confinement-module-and-astro-extension.md).

Any other URL scheme (`data:`, `javascript:`, `file:`…), a network path
(`//cdn.example.com/…`, or one starting with a backslash), an http(s) URL that the URL parser
refuses (`https://` alone, a space in the host) and control characters fail
`astro build` with an `ASTRO_GRAM_IMAGE_UNSUPPORTED_URL` error at the line of the key; `astro dev`
logs it and skips the recipe. Without `gramSchema`, `data.image` stays the string as written, and
`GramJsonLd` refuses a value that is not an absolute http(s) URL rather than publishing a relative
path or another scheme.

### Components

| Component | Props |
|---|---|
| `GramRecipe` | `recipe` (entry `data`), `lang?`, `options?` (renderer options) |
| `GramJsonLd` | `recipe`, `url?`, `image?` (absolute URLs or `ImageMetadata`), `description?` and `author?` (a name or a list of names; default: the `description` and `author` frontmatter keys), `stepIdPrefix?` (the `idPrefix` of the page's `GramSteps`), `datePublished?`, `dateModified?` (ISO 8601 date or date-time string in the profile of [Publication dates](#publication-dates), or `Date`; default: the `published` and `updated` frontmatter keys), `durations?` (`'authored'` or `'computed'`) |
| `GramMetrics` | `recipe`, `lang?`, `durations?` (`'authored'` or `'computed'`), `labels?` (a label per metric), `idPrefix?` |
| `GramIngredients` | `recipe`, `lang?`, `headingLevel?` (1–5, default 2), `group?` (`'section'` or `'recipe'`), `section?` (index of one section), `idPrefix?` |
| `GramSteps` | `recipe`, `lang?`, `headingLevel?` (1–5, default 2), `quantities?` (`'inline'`, default, or `'none'`), `timerKind?` (default `true`), `section?` (index of one section), `linkedSections?` (with `section`, the other sections on the page), `anchor?` (with `section`, `'heading'`, default, or `'page'`), `idPrefix?` |
| `GramRecipeView` | `recipe`, `layout?` (`'classic'`, default, `'compact'`, `'inline'` or `'preparations'`), `lang?`, `headingLevel?` (1–4, default 2), `idPrefix?`, `metrics?` (`durations` and `labels` of `GramMetrics`, or `false`), `steps?` (`quantities` and `timerKind` of `GramSteps`); slots `header`, `aside`, `footer` |

The renderer prints every frontmatter key Gram does not know in the recipe's byline. `GramRecipe`
and `render(entry)` therefore hand it the recipe without astro-gram's own conventions (`image`,
`image_alt`, `prep_time`, `cook_time`, `total_time`, `slug`, `published`, `updated`); any other
unknown key is still shown. The stored `data.meta` keeps them all.

Pass `GramJsonLd` the same image source as the page's `<Image>` or `<img>` (the entry's
`data.image` for both, as the example does), so the photo the structured data publishes is the
one the page shows.

Give `GramJsonLd` the page's `url` and, as `stepIdPrefix`, the `idPrefix` of the `GramSteps` on
that page, and every `HowToStep` gets the `url` of its step (`<url>#<idPrefix>-step-<n>`), the
anchor link Google recommends. One numbering serves both sides: steps are counted across the
recipe from 1 by `stepOrdinals()` (`src/view.ts`), which `GramSteps` reads for its ids and the
structured data for its urls, so a step's url always lands on that step. The url is built with the
URL API (the page's own fragment replaced, path and query kept and encoded); `stepIdPrefix` must
be a letter followed by letters, digits, `-` or `_`, which need no escaping in an id or a fragment,
and `url` an absolute http(s) URL: otherwise the build fails with `ASTRO_GRAM_INVALID_STEP_URL`.
Without both props the steps carry no `url`. Step `name`, `image` and `video`, which Gram does
not hold, stay out.

`astro-gram/json-ld` also exports `recipeToJsonLd()`, `serializeJsonLd()`,
`richResultGaps()` (the properties Google requires for a recipe rich result that are missing —
in practice `image`, which Gram does not hold), `durationIssues()` (the authored durations
left out, and why) and `dateIssues()` (the frontmatter date-times left out for want of a zone).

The Schema.org mapping itself is
[`@gram-convert/export-schema-org`](https://www.npmjs.com/package/@gram-convert/export-schema-org)'s,
a runtime dependency (ADR-0019): astro-gram gives it the step URLs of `GramSteps`, the
loader's default language and the images it resolves, and keeps the serialization and its own
error codes. Of an error, only the code (`error.code`) and the message's start
(`ASTRO_GRAM_INVALID_DATE: datePublished "…"`, `ASTRO_GRAM_INVALID_STEP_URL: stepIdPrefix` or
`: url`, `ASTRO_GRAM_RENDER_ERROR: exportSchemaOrgRecipe failed on recipe "…"`) are stable: the
rest of the text can change with the exporter. `recipeToJsonLd()` returns the JSON-LD only; the
exporter's losses and diagnostics are not exposed (`durationIssues()` and `dateIssues()` give the
ones a site acts on).

#### Ingredients

`recipeIngredient` lists Gram's compiled shopping list, one string per entry: the amount Gram
adds up, then the name (`600 g farine`). An ingredient marked `@?` in every one of its mentions,
modules included, ends with the label `GramIngredients` shows, from Gram's UI strings in the
component language (`1 gousse vanille (optionnel)`, `50-75 g nuts (optional)`); one that is
also required somewhere stays unmarked. Amounts are formatted in that language too, the one
`GramIngredients` resolves without a `lang` prop (the recipe's `language`, then the loader's
`locale`, then `en`): a recipe without `language` on a `locale: 'fr'` site publishes
`1,5 dl cream`, while `inLanguage` stays absent. Amounts use Gram's buying format, so they
match the recipe-wide `GramIngredients` (`group="recipe"`), not necessarily the default
per-section list: amounts of one ingredient are added up (`1/2 kg` and `100 g` of flour give
`600 g farine`), a total stays within the units of the recipe's language (`4 c. à s. huile`,
not cups), and a compound amount follows Gram's buying rules for that language: an English
recipe publishes `1 cup + 2 tbsp butter`, a French one `18 tbsp beurre` (#70). An alternative
(`@butter{20 g}|@margarine{20 g}`) stays one entry, as `GramIngredients` shows it: each option
with its own amount and optional label, joined with Gram's localized `or`
(`20 g butter or 20 g margarine`, `30 g noix (optionnel) ou 20 g graines`). In
`recipeInstructions`, a step names its options the same way (`Knead butter or margarine…`).

#### Durations

Structured data publishes the durations the author wrote, under three astro-gram frontmatter
keys (an application convention, not Gram keys), in Gram's duration syntax:

```gram
---
prep_time: 20 min
cook_time: 1h30
total_time: 2 h
---
```

They become `prepTime`, `cookTime` and `totalTime` (`PT20M`, `PT1H30M`, `PT2H`). `prep_time` and
`cook_time` are published only together, as Google asks. Write the keys with an underscore:
Gram drops the whole frontmatter when a key holds a space, so Cooklang's `prep time:` would cost
the recipe all its metadata. A value Gram's parser cannot read exactly (a range, `30` without a
unit, `PT1H`) is left out and listed by `durationIssues(recipe)`, never guessed.

Gram's own total (`recipe.schedule.totalTime`) includes estimates for untimed steps and mise en
place, so it is published only with `durations="computed"`, as `totalTime`, and only when no
`total_time` is authored. See `docs/research.md` §3.

`astro-gram/meta` exports `recipeMetadata()`, a typed reading of a recipe's frontmatter that
leaves the stored model unchanged: `portions` as a number (only when the whole value is one),
`author`, `tags` and `source` as string arrays (a single value is never split on commas),
`title`, `description`, `language`, `category`, `cuisine`, `makes`, `image` and `imageAlt`
(`image_alt`) as strings, `yield` (`portions`, then `makes`, as written), `published` and
`updated` as ISO 8601 strings, and the authored `durations` in minutes. Values it cannot read are
listed in `issues` rather than guessed, as is a `prep_time` or `cook_time` written without the
other (`unpaired`).

#### Publication dates

Two more astro-gram frontmatter keys hold the publication dates, as an ISO 8601 date or
date-time:

```gram
---
published: 2026-12-06T08:30:00Z
updated: 2026-12-07
---
```

The accepted strings are a subset of ISO 8601, the same for the frontmatter keys and the
`datePublished` and `dateModified` props:

- a calendar date, `YYYY-MM-DD`;
- optionally followed by a time, `Thh:mm`, with optional seconds (`:ss`) and a fraction of a
  second after them (`.250`);
- after a time only, an optional `Z` or `±hh:mm` offset; the structured data needs it (see
  below).

The date must exist in the calendar (`2024-02-29` is accepted, `2025-02-29` and `2026-02-30` are
not), hours go from `00` to `23`, minutes and seconds from `00` to `59`. Anything else is
refused, including ISO 8601 forms outside this profile such as the basic format (`20261206`), an
offset without a colon (`+0100`) and `24:00`, and a space instead of `T` (`2026-12-06 08:30:00`).

Gram keeps both as strings, unquoted or not. `GramJsonLd` and `recipeToJsonLd()` publish them as
`datePublished` and `dateModified` when the `datePublished` and `dateModified` props are not
given; a prop wins, and an empty string leaves the property out, frontmatter included. A value
that is not ISO 8601 (`6 décembre 2026`, `2026-12-06 08:30:00`, a list) is left out and listed in
`recipeMetadata(recipe).issues` with the reason `notIsoDate` or `list`; unlike a prop, it does
not fail the build.

A date-time names an instant in the structured data only with its zone: a frontmatter
`published` or `updated` date-time without `Z` or an offset (`2026-12-06T08:30:00`) is left out
of the JSON-LD, listed by `dateIssues(recipe)` (`astro-gram/json-ld`) with the reason
`noTimeZone`, and `GramJsonLd` warns about it at build, naming the entry; `recipeMetadata()`
still reads it. So is an offset outside `-12:00` to `+14:00`, which no time zone uses
(`offsetOutOfRange`). A `datePublished` or `dateModified` prop without a zone, or with such an
offset, fails the build with
`ASTRO_GRAM_INVALID_DATE`, like any invalid date prop. A date alone (`2026-12-06`) needs no zone.

#### Native components

`GramRecipe` injects the renderer's HTML as is. `GramMetrics`, `GramIngredients` and `GramSteps`
build their own static markup from the compiled model instead, so a site can lay the recipe out
and style it itself:

```astro
---
import { GramIngredients, GramMetrics, GramSteps } from 'astro-gram/components';
const { recipe } = Astro.props; // a collection entry
---
<h1>{recipe.data.title}</h1>
<GramMetrics recipe={recipe.data} />
<GramIngredients recipe={recipe.data} />
<GramSteps recipe={recipe.data} />
```

Their HTML ids default to `astro-gram-<entry id>-…`, unique per page render
(see [their choices](#choices-of-the-native-components)); `idPrefix` replaces the default as given.

They ship no JavaScript, and no styles unless the page imports
[`astro-gram/components.css`](#styles-of-the-native-components). Every amount, duration and temperature is formatted by the
official Gram helpers, and every UI string comes from Gram's own dictionary
(`getDictionary(lang).renderer`) but the two metric labels it lacks (see `GramMetrics`), in `lang`, else the recipe's `language`, else the loader's
`locale` (`data.astroGram.lang`), else English: the same language as `render(entry)`.

- `GramMetrics` renders a `<dl class="astro-gram-metrics">` (id `<prefix>-metrics`) of
  `<div class="astro-gram-metric astro-gram-metric-<name>">` groups, each a `<dt>` and a `<dd>`:
  the portions and `makes`, then the authored `prep_time`, `cook_time` and `total_time`, each
  in a `<time datetime>`. A `prep_time` without a `cook_time` is shown: pairing them is a rule
  of the structured data only. With `durations="computed"`, it adds Gram's schedule times (the
  total when none is authored, then active time, preparation time when no `prep_time` is
  authored, and idle time), labeled with Gram's
  `(est.)` and marked `astro-gram-metric-estimate`. Gram has no UI string for `makes` nor for
  a cook time, so astro-gram labels them itself, in English (`Makes`, `Cook time`) or French
  (`Quantité`, `Temps de cuisson`), and in English for any other language, as Gram's
  dictionary does. `labels` maps a metric (`portions`, `makes`, `prepTime`, `cookTime`,
  `totalTime`, `activeTime`, `idleTime`; the `MetricName` type of `astro-gram/components`) to
  its label, over Gram's or astro-gram's string, and an estimate keeps the `(est.)` suffix.
  With nothing to show, it renders nothing.

  ```astro
  <GramMetrics recipe={recipe.data} lang="de" labels={{ cookTime: 'Backzeit', makes: 'Ergibt' }} />
  ```
- `GramIngredients` renders a `<section class="astro-gram-ingredients">` with a heading, then
  one `<ul class="astro-gram-ingredient-list">` per section (`group="section"`, under the
  section's title and the module it comes from), or the recipe-wide shopping list
  (`group="recipe"`), aggregated by Gram in buying amounts. A recipe-wide entry shows
  `(optional)` only when every mention it adds up is marked `@?`, modules included, as in the
  structured data: `@?sugar{10 g}` and `@sugar{20 g}` give a required `30 g sugar`.
- `GramSteps` renders a `<section class="astro-gram-steps">` with a heading, one section per
  recipe section, and `<ol class="astro-gram-steps-list">` lists numbered as the renderer
  numbers them; standalone comments are paragraphs between the lists. Inline comments become
  numbered notes after the steps, linked both ways. Each ingredient shows its amount after its
  name (`onion (1)`) and each timer its kind (`20 min (passive)`); `quantities="none"` leaves
  the amounts to the ingredient list and `timerKind={false}` keeps only the duration. A site
  whose steps were plain text before it moved to Gram can render them as they were written,
  while `GramIngredients` still lists the amounts:

  ```astro
  <GramIngredients recipe={recipe.data} />
  <GramSteps recipe={recipe.data} quantities="none" timerKind={false} />
  ```
- `section={n}` shows only the section at index `n` of the recipe's sections (from 0), for a
  page that sets each preparation's ingredients next to its steps. The page titles the
  section: the components print no section title, and their block heading takes the id
  `<idPrefix>-ingredients-<n>` or `<idPrefix>-steps-<n>`, the one a reference to that section
  links to. The steps keep their recipe-wide numbers in their ids, and a section's notes are
  numbered within it (`<idPrefix>-steps-<n>-note-1`). Instances of different sections of one
  recipe share the default prefix, so `GramJsonLd`'s `stepIdPrefix` still finds every step;
  a second copy of a section, the whole recipe on the same page, or a section of another
  recipe whose id gives the same prefix gets the next prefix. A reference to another section
  links only to a section listed in `GramSteps`' `linkedSections` (the other sections the page
  shows, by index), and is plain text otherwise, since its target may not be on the page.
  `anchor="page"` takes that id off the block heading, for a page that gives it to its own
  title of the section, so a reference leads to the start of the preparation. An
  index outside the recipe, in `section` or `linkedSections`, fails the build, and so does
  `section` with `group="recipe"`.

  ```astro
  {recipe.data.sections.map((part, n) => (
    <section>
      <h2>{part.title}</h2>
      <GramIngredients recipe={recipe.data} section={n} headingLevel={3} />
      <GramSteps
        recipe={recipe.data}
        section={n}
        linkedSections={recipe.data.sections.map((_, i) => i)}
        headingLevel={3}
        quantities="none"
      />
    </section>
  ))}
  ```

- `GramRecipeView` composes them into a whole recipe view, with no markup of its own beyond a
  `<div class="astro-gram-view astro-gram-view-<layout>">` wrapper. `layout` picks one of four
  static compositions: `classic` (default: `GramMetrics`, the recipe-wide shopping list, then
  the steps without amounts), `compact` (the same, list and steps side by side on a wide
  screen, stacked on a narrow one), `inline` (the steps with their amounts, no list) and
  `preparations` (for each recipe section, a `<section class="astro-gram-view-preparation">`
  titled at `headingLevel`, with that section's ingredients and steps one level below; the
  title carries the id `<idPrefix>-steps-<n>`, so a reference to the section leads to it). The
  `header`, `aside` and `footer` slots take the site's own content (a photo, notes, a source);
  `metrics={false}` leaves the metrics out, `metrics` otherwise passes `durations` and
  `labels`, and `steps` overrides `quantities` and `timerKind`. Every component of one view
  shares one id prefix, which the view allocates and passes to each of them: `idPrefix` when
  given, else `astro-gram-<entry id>` or the first `-2`, `-3`… free for every component type
  it shows (a component of the recipe or another view already on the page takes the earlier
  one). Ingredients, steps, references and notes of a view always agree, and passing that
  prefix to `GramJsonLd`'s `stepIdPrefix` links every step; set `idPrefix` to know it in
  advance. The view emits no structured data: the page keeps one `GramJsonLd` per recipe.

  ```astro
  <GramRecipeView recipe={recipe.data} layout="preparations" idPrefix="recipe">
    <p slot="footer">Adapted from my grandmother's notebook.</p>
  </GramRecipeView>
  <GramJsonLd recipe={recipe.data} url={Astro.url.href} stepIdPrefix="recipe" />
  ```

Every class starts with `astro-gram-`. Section headings sit one level below `headingLevel`.

When an official Gram helper throws on a compiled recipe (which an incompatible Gram release
would cause), the build fails, as the loader fails on an invalid recipe: the error is a
`GramRenderError` of `astro-gram/components` (code `ASTRO_GRAM_RENDER_ERROR`), whose message names
the recipe (its title; the compiled model has no file path) and the Gram function, with the
original error as its `cause`. In `astro dev`, the component logs a warning naming the same and
shows a fallback (an empty amount, the timer's source text) instead of stopping the server. A
token kind the components do not know is shown as plain text.

#### Styles of the native components

The native components are unstyled by default. `astro-gram/components.css` is an optional
stylesheet with minimal, readable defaults for them:

```astro
---
import 'astro-gram/components.css';
---
```

- **Easy to override.** Every rule sits in the `astro-gram` cascade layer and every selector in
  `:where()`, so its specificity is 0: any unlayered rule of the site wins, whatever its
  specificity (a site that declares its own layers can list `astro-gram` first). No selector
  reaches outside the components' roots (`.astro-gram-metrics`, `.astro-gram-ingredients`,
  `.astro-gram-steps`), nothing is imported and no web font is loaded.
- **Themed through custom properties.** Every colour, font, spacing and border value reads one
  of the `--astro-gram-*` properties of [Theming](#theming); set them on the page, or on any
  ancestor of the components. The text colour, background and font have no default: the
  components inherit the site's.

#### Theming

Both views read the same `--astro-gram-*` custom properties: set them on the page (`:root`) or
on any ancestor of a recipe.

- **Native components** (with `astro-gram/components.css`) read every property below; the
  default is the one of the *Default* column.
- **Default view** (`GramRecipe`, `render(entry)`, through `astro-gram/styles.css`) reads the
  colour and font properties through the design tokens of `gram.css` listed in the last column:
  `astro-gram/styles.css` sets each of those tokens inside the recipe from its property. A
  property the site does not set leaves the token at Gram's own value (light or dark), so
  nothing changes until a site sets one. The other properties do not apply to this view, and
  Gram's other tokens (the step colours `--item-*-text`, the tinted surfaces
  `--color-bg-subtle`, `--color-bg-muted`, `--color-surface*`, the monospace font) have no counterpart.
  The renderer appends its fixed tooltip (`.gram-tooltip-fixed`) to `<body>`, outside
  `.gram-recipe`, so it reads the `:root` tokens of `gram.css` and the `--astro-gram-*`
  properties do not reach it.

| Property | Default | Meaning | Default view (Gram tokens) |
|---|---|---|---|
| `--astro-gram-text-color` | none | Text colour of the components (inherits the site's). | `--color-text`, `--color-text-strong`, `--item-qty-text` |
| `--astro-gram-background` | none | Background of the components (transparent). | `--color-bg` |
| `--astro-gram-font-family` | none | Font of the components (inherits the site's). | `--gram-font-sans` |
| `--astro-gram-muted-color` | `#595959` | Secondary text: preparations, optional marks, origins, timer names and ratios, notes, metric labels (7.0:1 on white). | `--color-text-muted` |
| `--astro-gram-accent-color` | `#1d4ed8` | Links: references to a preparation, note marks and their way back (6.7:1 on white). | — |
| `--astro-gram-border-color` | `#d0d7de` | Decorative rules around the metrics and above the notes. | `--color-border`, `--color-border-strong` |
| `--astro-gram-border-width` | `1px` | Width of those rules. | — |
| `--astro-gram-line-height` | `1.5` | Line height of the components. | — |
| `--astro-gram-small-font-size` | `0.875em` | Size of the metric labels and the notes. | — |
| `--astro-gram-strong-font-weight` | `600` | Weight of quantities, actions, step ingredients, timers, temperatures and metric values. | — |
| `--astro-gram-gap` | `1.5rem` | Space after each component, before a section, group or notes title, above the notes, and between metrics on a line. | — |
| `--astro-gram-gap-small` | `0.5rem` | Space after each heading, between steps, after a step list, a standalone comment or an intermediate result line, between wrapped lines of metrics and inside their rules, and between the rule above the notes and their title. | — |
| `--astro-gram-gap-tiny` | `0.25rem` | Space between ingredient lines. | — |
| `--astro-gram-list-indent` | `1.25em` | Indent of the ingredient, step and note lists. | — |
| `--astro-gram-view-side-width` | `16rem` | Width the shopping list of `GramRecipeView`'s `compact` layout takes beside the steps. | — |
| `--astro-gram-view-main-min-width` | `50%` | Smallest share of the row the steps of the `compact` layout keep before the list moves above them. | — |
| `--astro-gram-print-color` | `#000000` | Text and rule colour on paper. | — |

`test/unit/styles-css.test.ts` checks the last column against `astro-gram/styles.css`.

In the default view, `--astro-gram-text-color` also sets the strong text (title, headings,
quantities), which `gram.css` draws darker than body text: one colour for both, as in the
native components. `--color-bg` is also the text colour of the inverted badges (step numbers,
timers), so `--astro-gram-background` there must be an opaque colour, the page's own.

**Contrast of the muted text.** The native components default to `#595959` (7.0:1 on white).
The default view keeps Gram's `--color-text-muted` (`gray-500`, 4.28:1 on white, under WCAG
AA; see [Contrast](#contrast)) unless the site sets `--astro-gram-muted-color`; setting it to
`#595959` brings the default view to AA as well. Darkening Gram's own value is an
[upstream proposal](docs/roadmap.md#upstream-proposals-gram).

**Dark mode.** The colour defaults of `astro-gram/components.css` are designed for a light
page: the muted and accent colours reach WCAG AA (4.5:1) on white, which
`test/unit/components-css.test.ts` checks from the stylesheet itself. Neither stylesheet ships a
dark scheme that switches on by itself, since only the site knows when it is dark:

- **Native components**: set the colour properties under the site's dark condition:

  ```css
  @media (prefers-color-scheme: dark) {
    :root {
      --astro-gram-text-color: #e6edf3;
      --astro-gram-background: #0d1117;
      --astro-gram-muted-color: #9da7b3;
      --astro-gram-accent-color: #79b8ff;
      --astro-gram-border-color: #3d444d;
    }
  }
  ```

- **Default view**: `gram.css` has a complete dark scheme (surfaces, borders, texts and step
  colours), on when the page carries a `dark` class on `<html>` (or on an ancestor of the
  recipe) or `data-theme="dark"` on `<html>`. It derives its surfaces from `--vp-c-bg`, and
  its strongest text from `--vp-c-text-1`: a site sets them on `<html>` to its own background
  and text colour (without them, `#1a1a1a` and white). A
  site whose dark mode already uses one of those markers gets it with no other change. The
  same `--astro-gram-*` properties then apply on top of Gram's dark values, as on its light
  ones. A site that switches only on `prefers-color-scheme` recolours the text, muted text,
  background and borders through the properties above, but Gram's tinted surfaces and step
  colours stay light: add one of Gram's markers for a full dark view.

**Collisions with the site's own variables.** `gram.css` declares its tokens without a prefix
on `:root` (`--color-bg`, `--color-text`, `--color-border`, `--gray-0` to `--gray-1000`,
`--item-*-text`, `--gram-font-sans`, `--bg-dark-anchor`…), and their dark values on any
element with a `dark` class and on `:root[data-theme="dark"]`. On a page that loads
`astro-gram/styles.css` (every page with `GramRecipe` or `render(entry)`), a site variable of the same name
clashes:

- declared on `:root` too, whichever comes last in the bundled CSS wins, an order Astro does
  not promise; declared on `html`, it always loses to Gram's `:root`. The value that wins
  applies to the whole page, the site's own components included;
- declared on an element that contains the recipe (`body`, `main`…), the site's value wins
  inside it and the recipe uses it as Gram's token.

Avoid it by prefixing the site's own variables (`--site-color-text`), and by theming the recipe
through the `--astro-gram-*` properties rather than Gram's tokens. The native components with
`astro-gram/components.css` do not load `gram.css`, and so declare no unprefixed variable.

#### Print

Both views print without JavaScript:

- **Native components** (`astro-gram/components.css`): black text (`--astro-gram-print-color`),
  no background colour, underlined note marks and preparation links; the notes' return links
  are hidden. A step, an ingredient line, a metric or a note is not cut across pages, and
  headings stay with what follows them.
- **Default view** (`GramRecipe`, `render(entry)`, through `astro-gram/styles.css`): `gram.css`
  has no print rules, and the renderer's `toPrintHTML` returns a standalone document (web fonts,
  global resets) that a page cannot embed, so astro-gram adds its own: the portions and copy
  buttons, the accordion chevron and the hover tooltips are hidden (the shopping list's
  checkboxes stay, as tick boxes), steps are not cut across pages, and section titles stay with
  their steps. The shopping list `<details>` prints open even when the reader closed it, through
  `::details-content` (Chrome 131, Safari 18.4, Firefox 143); an older browser prints it as the
  reader left it. The renderer emits it open.

Keeping a heading with what follows uses `break-after: avoid-page`, which Chrome (108) and
Safari honour; Firefox accepts it without effect
([MDN compatibility data](https://developer.mozilla.org/en-US/docs/Web/CSS/break-after#browser_compatibility)).

### Migrating from WordPress

A recipe exported from a WordPress post maps onto Gram keys and astro-gram conventions:

| WordPress | astro-gram frontmatter |
|---|---|
| Post title | `title` |
| Featured image | `image`, a path relative to the `.gram` file (`images/tarte.jpg`) or an http(s) URL |
| Its `_wp_attachment_image_alt` | `image_alt` |
| Post slug | `slug`, without slashes |
| `post_date_gmt`, `post_modified_gmt` | `published`, `updated`, as ISO 8601 (`2026-12-06T08:30:00Z`) |
| Categories | `category` (a single value, native Gram key) |
| Tags | `tags` |
| Post URL | `source` |
| Author | `author` (a list, native Gram key) |

```gram
---
title: Tarte aux pommes
category: Dessert
tags: [dessert, pommes, tarte]
language: fr
source: [https://blog.example.com/2026/12/tarte-aux-pommes/]
slug: tarte-aux-pommes
image: images/tarte.jpg
image_alt: Une tarte aux pommes dorée
published: 2026-12-06T08:30:00Z
updated: 2026-12-07
portions: 6
draft: true
redirect_from: [/recettes/tarte-pommes/]
---
```

Any other key is the site's own: astro-gram never interprets it, keeps it in `data.meta` as Gram
stores it, and the default view prints it in the byline (see [Components](#components)).
Routing and publication stay with the site. Gram stores every frontmatter value as a string or a
list of strings, so `draft: true` arrives as the string `'true'`:

```ts
const recipes = await getCollection('recipes', ({ data }) => data.meta?.draft !== 'true');
```

`astro.config.mjs` runs before content collections exist, so it cannot call `getCollection()`
to turn `redirect_from` into Astro's `redirects`. Have the site build the map, for example when
the migration writes the recipes, and import it:

```js
// astro.config.mjs
import { defineConfig } from 'astro/config';
import { readFileSync } from 'node:fs';

const redirects = JSON.parse(readFileSync(new URL('./src/redirects.json', import.meta.url), 'utf8'));

export default defineConfig({ redirects }); // { "/recettes/tarte-pommes/": "/recettes/tarte-aux-pommes/" }
```

### Accessibility

For an accessible recipe page, use the native components. `GramRecipe` and `render(entry)` show
the renderer's markup as is, with the known findings listed below.

#### What is checked automatically

`test/a11y.ts` runs [axe-core](https://github.com/dequelabs/axe-core) on a jsdom document, then
[html-validate](https://html-validate.org) (`recommended` and `document` presets) on the same
HTML:

- each native component, on three test fixtures in English and French, alone and with the three
  composed on one page (`test/components/a11y.test.ts`);
- every page of the built example site (`test/integration/example-build.test.ts`), with the
  renderer's known findings allowed on the `GramRecipe` and `render(entry)` pages only. An
  allowed finding the renderer stops producing fails the test, so the list stays current.

jsdom computes no layout and no painted colours, so two axe rules are disabled: `color-contrast`
(reviewed by hand, see [Contrast](#contrast)) and `target-size`. html-validate's `require-sri`
applies only to cross-origin resources: a built page links its own same-origin stylesheet.

#### Choices of the native components

- What the renderer shows only in hover tooltips, or not at all, is visible text: an
  ingredient's preparation and `(optional)`, the alternatives of an ingredient, a cookware
  count, a passive timer, a timer's name (absent from the renderer's HTML) and ratio, a
  temperature or checkpoint note, and what a composite ingredient is taken from. Nothing depends
  on hover, colour or icons.
- Heading levels follow `headingLevel` without gaps, so the page sets where the recipe sits in
  its outline.
- Blocks and titled sections are plain `<section>`s, deliberately not landmarks: they carry no
  accessible name, because a name built from UI strings and section titles cannot stay unique
  on a page that shows both components or several recipes. The headings carry the structure;
  the page owns its landmarks.
- Note references are `<sup><a>` footnotes with a return link; a reference to an intermediate
  preparation links to the section that makes it.
- Ids (`<prefix>-ingredients`, `<prefix>-steps-0`, `<prefix>-note-1`…) start with `idPrefix`,
  which defaults to `astro-gram-` and the entry id (`data.astroGram.id`, with every character
  outside `A-Z`, `a-z`, `0-9`, `_` and `-` replaced by `-`; Gram's slug of the title for data
  compiled outside the loader). Default prefixes are unique per page render: when a component's
  prefix is already taken on the page (by the same recipe shown again, by entries such as
  `desserts/pain` and `desserts-pain` that give the same prefix, by an entry whose id ends in
  `-2`, or by an explicit `idPrefix`), it gets the first free `-2`, `-3`…. Which copy receives
  the suffix follows render order, so the first one rendered keeps its anchors. An explicit
  `idPrefix` is used as given, never suffixed: the site then keeps it unique.

Unstyled, they take the site's colours. The defaults of `astro-gram/components.css` reach AA on
a light page (see [Styles of the native components](#styles-of-the-native-components)).

#### Known findings of the default view

The renderer's markup, shown by `GramRecipe` and `render(entry)`, produces four findings on the
example pages. They come from `@gram-lang/renderer`, not from astro-gram (see the roadmap's
upstream proposals):

| Rule | Cause |
|---|---|
| `heading-order` (axe), `heading-level` (html-validate) | The renderer's headings skip levels: an `h1` recipe title, then `h5` shopping list group titles (`.mep-group-title`) and `h3` sections. It has no option to start at another level. |
| `element-permitted-content` (html-validate) | Each timing pill is a `<span class="timing-pill">` holding a `<div class="timing-tooltip">`: flow content inside phrasing content. |
| `nested-interactive` (axe) | The shopping list's "copy" button sits inside its `<summary>`. `astro-gram/styles.css` hides that button (it needs the renderer's script, which astro-gram does not ship), so it is out of the accessibility tree on a real page; axe on jsdom applies no CSS and still sees it. |

Not reported by the tools, but known:

- Tooltip content (`data-tooltip`) is shown on hover only: keyboard and assistive technology
  users do not get it. The native components print it as text.
- The footnote ids are `note-1`, `note-2`… on every recipe: two recipes rendered on one page
  collide unless the renderer's `renderId` option (loader `renderer` option or `GramRecipe`'s
  `options`) gives each its own prefix.
- The renderer's "edit portions" button needs no astro-gram rule: `gram.css` already hides it
  unless the host wraps the view in a `.can-edit-portions` class.

#### Contrast

Reviewed by hand on `gram.css` (`@gram-lang/renderer`), light mode, WCAG 2.x ratios computed
from the design tokens (OKLCH grays converted to sRGB). The threshold for normal text (AA) is
4.5:1, 3:1 for large text.

| Text | Background | Ratio | AA normal text |
|---|---|---|---|
| `--color-text-strong` (`gray-900`) | `--color-bg` (white) | 19.67:1 | pass |
| `--color-text` (`gray-700`) | `--color-bg` | 11.31:1 | pass |
| `--color-text` | `--color-bg-muted` (`gray-100`) | 9.20:1 | pass |
| `--color-text-muted` (`gray-500`) | `--color-bg` | 4.28:1 | **fail** |
| `--color-text-muted` | `--color-surface` (`gray-25`) | 4.10:1 | **fail** |
| `--color-text-muted` | `--color-bg-muted` | 3.49:1 | **fail** |
| `--item-ingredient-text` (`#7c3aed`) | `--color-bg` | 5.70:1 | pass |
| `--item-cookware-text` (`#2563eb`) | `--color-bg` | 5.17:1 | pass |
| `--item-temp-text` (`#dc2626`) | `--color-bg` | 4.83:1 | pass |
| `--item-ref-text`, `--item-decl-text` (`#059669`) | `--color-bg` | 3.77:1 | **fail** |
| `--item-checkpoint-text` (`#0891b2`) | `--color-bg` | 3.68:1 | **fail** |
| `--item-timer-text` (`#d97706`) | `--color-bg` | 3.19:1 | **fail** |

Body text passes. The muted text (the description and byline, the portions and times under the
title, preparation notes, footnote marks, section badges) falls short of 4.5:1 on every
background it uses. At rest a step's text is in `--color-text`; the
`--item-*-text` colours appear on hover (and on the highlights of the renderer's script, which
astro-gram does not ship), and the reference, checkpoint and timer colours fall short there.
Dark mode is not reviewed: `gram.css` turns it on only when the host asks (a `.dark` class or
`data-theme="dark"`) and derives its surfaces from the host's own background.

## Example site

```bash
bun install
bun run example:dev     # http://localhost:4321
bun run example:build
```

`examples/basic` holds four original recipes in French: a simple one (`crepes`), a modular one
built from two `_preparations/` modules (`brookie`), one with temperatures, timers and rests
(`quiche-petits-pois`), and one with almost no metadata (`salade-minute`). Each recipe has
these pages: `/recettes/<id>/` (`GramRecipe` and `GramJsonLd`), `/rendu/<id>/` (`render(entry)`),
`/natif/<id>/` (`GramMetrics`, `GramIngredients` and `GramSteps`, with the entry id as
`idPrefix`, styled by `astro-gram/components.css`) and `/vue/<layout>/<id>/` (`GramRecipeView`
in each of its four layouts, with the same styles). `/deux-fois/` shows `brookie` twice with
the default ids.

Images: `crepes.jpg` is an original image generated for the example. `salade-minute` points at
a remote photo, [Salad bowl, Kiedrich](https://commons.wikimedia.org/wiki/File:Salad_bowl,_Kiedrich.jpg)
from Wikimedia Commons, released under CC0.

The example can also be built as a static demo served from a sub-path, as a GitHub Pages
project site is: `ASTRO_GRAM_SITE` sets Astro's `site` and `ASTRO_GRAM_BASE` its `base`
(unset, the site builds at the root of `https://example.com`). The pages build their links with
`import.meta.env.BASE_URL`, so they hold under any base.

```bash
ASTRO_GRAM_SITE=https://juherr.github.io ASTRO_GRAM_BASE=/astro-gram/ bun run example:build
```

The `Pages` workflow (`.github/workflows/pages.yml`) runs that build on every pull request to `main`
and every push to `main`. Only a run started by hand (`workflow_dispatch`) from `main` uploads
it as a Pages artifact and deploys it, and only once GitHub Pages is enabled in the repository
settings with GitHub Actions as the source.

## Architecture

```text
.gram files ──► compileGramFile()            src/compile.ts
                  @gram-lang/modules  loadModuleGraph → composeRecipe → finalizeComposed
                  @gram-lang/kitchen  compile
                  → compiled model + located diagnostics + dependency sources
            ──► gramLoader()                 src/loader.ts
                  Astro content store: data = compiled model + astroGram
                  (lang, id) + image,
                  rendered.html = @gram-lang/renderer toHTML (skipped when the
                  inputs are unchanged), digest = sources, Gram versions, options + data
            ──► components                   src/components/*.astro
                  GramRecipe (official HTML), GramJsonLd (src/json-ld.ts),
                  GramMetrics, GramIngredients, GramSteps (src/view.ts)
```

Decisions:

- **No domain logic of our own.** Parsing, composition, compilation and rendering are the
  official packages, called exactly as the Gram CLI calls them. No intermediate recipe model.
- **Build-time only.** Nothing runs in the browser; recipes are readable without JavaScript.
- **Source files are never written.** Absolute build paths are stripped from the stored model
  so they cannot reach the generated pages.
- **Structured data never invents.** Missing fields stay missing; only authored durations are
  published by default, because Gram's computed times include estimates (see
  `docs/research.md` §3).
- **Sources shipped as TypeScript and `.astro`**, like Starlight: Astro and Vite compile them, so
  there is no build step. The loader therefore only runs inside Astro (or Vite).

The architecture decision records behind these choices are in [docs/adr/](docs/adr/README.md).

## Trust boundary

Recipe files, the modules they `@use` and `<base>/.gram/config.yaml` are trusted author input,
like the rest of the site's sources. astro-gram confines what it reads and refuses values that
would leave the collection, but it does not sanitize what an author writes.

- **Confined:** every file, `.gram/config.yaml` included, is read through its real path
  (`realpath`) and refused unless it lies inside `base`, so a symbolic link pointing outside fails
  `astro build` with an `ASTRO_GRAM_PATH_OUTSIDE_ROOT` error (`astro dev` logs it and skips the
  recipe, or reads no aliases for the config file). The content is read from a handle opened
  without following a final link and without blocking, kept only when it is a regular file and
  the one the path leads to when checked again: a `@use`d module that is a FIFO or a directory
  fails with `ASTRO_GRAM_PATH_NOT_FILE` (a `.gram/config.yaml` with `ASTRO_GRAM_CONFIG_INVALID`)
  instead of hanging the build, and one that cannot be checked (a link loop, a permission
  refused) with `ASTRO_GRAM_PATH_UNREADABLE`. A `base` that does not exist, is not a directory,
  cannot be resolved or cannot be listed (mode `0111`) fails `astro build` with `ASTRO_GRAM_BASE_UNAVAILABLE` before any recipe is
  listed; `astro dev` logs it, drops the stored entries and loads everything again once a file
  appears under `base`. Diagnostics give a system error by its code (`ELOOP`, `EACCES`), never
  by its message, which names absolute paths. These checks hold at the time they run: they are
  not atomic, a hard link is the file it links to, and a process changing the tree during the
  build is outside what they guard against (ADR-0013). Refusing a final symbolic link at the open
  relies on `O_NOFOLLOW`, which Node does not define on Windows: there the check before the open
  still applies, but a link swapped in after it is not refused at the open. Only Linux is tested;
  macOS and Windows are a follow-up of ADR-0013. `@use`
  specifiers and `paths:` aliases are resolved by `@gram-lang/modules`, which keeps them under
  `base`. A local `image` must lie inside `base` too, and a `/…` image inside the Astro project
  (`ASTRO_GRAM_IMAGE_OUTSIDE_BASE`, `ASTRO_GRAM_IMAGE_OUTSIDE_PROJECT`, see [Images](#images)).
  Recipe discovery does not follow symbolic links: a recipe file or folder reached through one is
  not loaded, even when it points inside `base`, so a link to `/` cannot make a build walk the
  disk. A recipe whose path Astro would read as another file, because a folder or file name
  holds a `%` escape (`%2e%2e` is read as `..`), a `?` or a `#`, fails `astro build` with an
  `ASTRO_GRAM_RECIPE_PATH_UNSUPPORTED` error (`astro dev` logs it and skips the recipe): Astro
  resolves the recipe's image from that other path. Rename the folder or file. Diagnostics name
  files relative to `base`, never by their absolute path.
- **Refused:** `image` values other than relative paths, public paths (accepted, but Astro's
  `image()` behind `gramSchema` fails on them with `ImageNotFound`) and http(s) URLs (Vite
  aliases and package specifiers included, `ASTRO_GRAM_IMAGE_NOT_FOUND`),
  and any of them but an http(s) URL that leaves the image grammar (a query, `#`, `%`, a
  backslash, `..` outside a `.`-relative path), which Vite would read differently from the checks
  (`ASTRO_GRAM_IMAGE_UNSUPPORTED_URL`, see [Images](#images)), and slugs that are not one safe
  entry id (`ASTRO_GRAM_INVALID_SLUG`, see [Loader options](#loader-options)). `GramJsonLd`
  publishes only http(s) URLs as images.
- **Not done:** `GramRecipe` inserts the HTML of `@gram-lang/renderer` with `set:html`; it is
  escaped by Gram, not sanitized again by astro-gram.

## Limitations

- Only `<base>/.gram/config.yaml` is read, and only its `paths:` key: `gram` run inside `base`
  reads the same file, but a `.gram/` folder above `base` (which `gram` would find by walking up)
  and `~/.config/gram/config.yaml` are ignored, so a build does not depend on the machine. An
  invalid file fails the build; in dev it is logged and every recipe is recompiled when it changes.
- One image per recipe, with one text alternative (`image_alt`; without it the example renders
  an empty `alt`, see [Images](#images)). No publication status convention: a `draft` key stays
  the site's to read (see [Migrating from WordPress](#migrating-from-wordpress)).
- A closed shopping list of the default view prints open only in browsers with
  `::details-content` (Chrome 131, Safari 18.4, Firefox 143); Firefox does not keep a heading
  with what follows it on paper (see [Print](#print)).
- `gramSchema` replaces the loader's schema, as any collection schema does: a site that needs
  its own schema must keep every compiled field and apply `image()` to `image` itself.
- The collection schema is applied to every recipe on each `astro build` and `astro sync`, so a
  schema change reaches the stored entries even when Astro keeps its content cache (a schema
  imported from another file, an astro-gram upgrade); only the HTML rendering is skipped for
  unchanged recipes. In `astro dev`, editing a schema imported from another file triggers no
  content sync in Astro: restart the dev server.
- The `image` key takes no Vite alias or package specifier (`~/assets/…`, `@scope/…`): a recipe
  is not trusted with resolution the site configures. Name such a file from the project root
  (`/src/assets/…`) instead.
- In dev, the image's own changes are Astro's (the entry stores its path, imported through Vite);
  the loader only watches whether the file exists.
- The renderer's "copy the shopping list" button needs a script astro-gram does not ship, so
  `astro-gram/styles.css` hides it.
- No client-side interactivity: astro-gram ships no script (only `GramJsonLd`'s structured
  data), so there is no portion scaling, no ingredient checklist and no running timer, in
  either view (planned in M3, see the roadmap).
- Recipes come only from `.gram` files on disk under `base`; no other source (a CMS, an API, a
  Git snapshot) is supported.
- No dedicated component embeds a collection entry by id in an MDX article (planned in M4).
- No ingredient database, so no nutrition or mass analysis.
- Gram's UI strings have no label for `makes` nor for a cook time, so `GramMetrics` uses
  astro-gram's own, in English and French only; a site in another language labels them with
  `labels` (see the roadmap's upstream proposals).

See [docs/roadmap.md](docs/roadmap.md) for the planned work and the upstream proposals.

## Development

```bash
mise install         # Node 26 and Bun, from mise.toml
bun install
bun run typecheck    # tsc, then astro check on src/ components and on the example
bun run test             # unit, component and integration tests (Astro builds of the example)
bun run check            # fast loop: lint, format check, unit and component tests
bun run verify           # what CI's verify job runs, coverage floor and package check included
mise exec -- bun run verify:full   # verify, then REUSE, ADRs, security self-test, browser tests
```

CONTRIBUTING's *Quality gates* section lists every check, the four required ones and what only
CI runs.

Browser tests (Playwright, Chromium only for now) live in `test/e2e/` and run against the built
example site, served by `astro preview` on port 4322. They are not part of `bun run test`; CI runs
them in a job of their own.

```bash
bunx playwright install chromium   # once, and after each @playwright/test upgrade
bun run test:e2e                  # builds the example, then runs Playwright
bunx playwright test --ui          # iterate on a test (after one example build)
```

`test/integration/corpus.test.ts` checks astro-gram against a corpus of real recipes laid out one
folder per recipe (`<name>/recipe.gram`), such as the output of a migration. It is skipped unless
`ASTRO_GRAM_CORPUS` names the directory of recipes. The corpus is copied into a temporary site,
built with `generateId` naming each entry after its folder, and its findings are written as JSON
and Markdown to `ASTRO_GRAM_CORPUS_REPORT` (default: `astro-gram-corpus-report.json` in the OS
temporary directory). The test fails on astro-gram's defects (build or render errors, structured
data failing Google's rules, duplicate ids, a resolved image missing from the page or from its
structured data) and only reports the source's (Gram diagnostics, missing or misnamed convention
keys, non-ISO dates, recipes without ingredients or steps, no image, an image file that does not
exist). A misnamed key is reported when a convention key is absent and another key looks like it:
`image-key-misnamed` for `image` (e.g. `featured_image`), `date-key-misnamed` for `published`
(e.g. `date`, `created`) or `updated` (e.g. `lastUpdated`, `dateModified`), once for each, with
the keys found. A key naming an update or a modification only stands for `updated`, so a recipe
with `published` and `date` but never modified is not reported. Recipes with Gram errors or an
image astro-gram refuses are left out of the build. The test also fails when `ASTRO_GRAM_CORPUS`
names something other than a directory, or when no recipe is left to build. The check lives in
`test/corpus-check.ts`; `test/integration/corpus-check.test.ts` runs it in CI on a small
hand-written corpus, `test/fixtures/corpus/`.

```bash
ASTRO_GRAM_CORPUS=/path/to/recipes bunx vitest run test/integration/corpus.test.ts
```

### Releasing

The private releases (0.1.0, 0.2.0) did not involve npm publication, `v*` tags, or a change in
repository visibility; their delivery procedure is documented in
[Private delivery](docs/private-delivery.md). Since 0.3.0, the first public release
([#149](https://github.com/juherr/astro-gram/issues/149)), every release is published on npm as
this section describes, and needs successful release gate evidence on `main`.

`.github/workflows/release.yml` publishes the package to npm with provenance when a `vX.Y.Z` tag
is pushed. A `build` job, with read access only, first checks the gate evidence (below), then
runs `bun install` and `bun run verify`, checks
the licensing metadata (REUSE) and the ADRs as CI does, checks that the tag matches the `version` of `package.json` and uploads the `npm pack` tarball as an
artifact. A `publish` job, the only one allowed to request an OIDC token, checks nothing out,
installs no dependency and runs no repository code (Node 26 comes from `actions/setup-node`, not
from `mise.toml`): it publishes that very tarball with
`npm publish <tarball> --ignore-scripts --provenance --access public` (npm 11.5.1 or later).
Once it has, a `github-release` job, the only one with `contents: write`, creates the tag's
GitHub release with the runner's `gh` CLI, again without checkout or repository code: its notes
are the `CHANGELOG.md` section of the version followed by the tarball's SHA-256, the commit and
the run (`scripts/release-notes.ts`, run by `build`), and it attaches that very tarball and its
`.sha256` (`sha256sum -c` checks it), and the tarball's CycloneDX SBOM,
`astro-gram-X.Y.Z.cdx.json` (`scripts/release-sbom.ts`, also run by `build`). The SBOM's root
component carries the tarball's SHA-256 and SHA-512 (the latter is npm's `integrity`); its
components are what the tarball's `dependencies` bring, as npm resolves them at release time,
without Astro (a peer dependency the site provides, recorded as a property) or any dev
dependency. A consumer's install may resolve newer versions within the same ranges: the SBOM
records the release, not every install. It is a snapshot taken once, at release time: the
release asset keeps it, and until then only the run's `github-release` artifact
(kept for the repository's artifact retention, 90 days by default).
The tarball cannot rebuild it, since `scripts/release-sbom.ts` resolves the ranges again: an SBOM
regenerated later is a later snapshot, not the release's, and a rerun refuses it when an SBOM is
already attached with another digest. A rerun completes an existing release with the assets it
lacks, never creates a second one, and fails, before uploading anything, when the existing
release's notes differ from the ones built (line endings and trailing blank lines aside) or an
attached asset has another digest: a release created or edited by hand is never taken for
complete, and is fixed by hand. `test/unit/release-github-release.test.ts` runs the job's script
on each case with a fake `gh`. A rehearsal (dry run) never runs `github-release`, so its
creation and recovery paths first run for real at the next release. If npm accepted the version but `publish` did not report success, the job
does not run and a rerun cannot publish again: create the release by hand from the run's
`npm-package` and `github-release` artifacts (`gh release create vX.Y.Z <assets> --verify-tag
--notes-file notes.md`).

Before anything else, `build` runs `scripts/release-gate-evidence.ts`, which fails unless the
tag (lightweight or annotated) points at the commit checked out, `main` contains that commit,
and the latest `push` run of `main` for it, in its latest attempt, passed `quality-gate`
(`ci.yml`) and `security-gate` (`security.yml`). Pull request runs never count, and an
unreadable answer of the API fails the check. Tag a commit those runs ran on, a tip `main` had
after a push: with a rebase merge of several commits, the intermediate ones have no run of their
own. `publish` starts only when `build` reported `gate-evidence=pass`, which only a real run
that passed writes.

That check guards against tagging the wrong commit; it is not the release boundary. A tag push
runs the `release.yml` of the tagged commit itself, so the check holds only when that file is
the reviewed one from `main`. A `v*` tag pushed on a commit outside `main`, whose `release.yml`
drops or edits the check, publishes without it. What stops such a publication is the settings
listed below: the tag ruleset decides who can push a `v*` tag, and the required reviewer of the
`npm` environment approves each `publish` job, after checking that its run is for a tag on
`main`. The maintainer decides each publication:

1. Bump `version` in `package.json` and replace the "Not released yet" line under its
   `CHANGELOG.md` heading with the release date. `test/unit/package-metadata.test.ts` keeps
   the version equal to the latest `CHANGELOG.md` heading, so the tag the workflow checks
   matches both.
2. Commit, tag `vX.Y.Z` on that commit and push the tag.

Before the first public publication, and in this order, the repository settings must have:

1. the repository public (npm does not generate provenance from a private repository);
2. a tag ruleset that restricts the creation of `v*` tags to the maintainer;
3. on the `npm` environment, the maintainer as required reviewer and deployments limited to `v*`
   tags.

The workflow does not check them: without them, anyone who can push a `v*` tag publishes.

If a bootstrap npm token is needed for the first public publication, use a short-lived granular
token stored as the `NPM_TOKEN` secret of the repository. Configure trusted publishing
afterwards (on npmjs.com: this repository, workflow `release.yml`, environment `npm`), delete the
secret and revoke the token. Later publications authenticate through OIDC.

To rehearse, run the workflow by hand (*Actions → Release → Run workflow*): its `dry-run` input,
ticked by default, skips `publish` and runs `npm publish --dry-run` on the same tarball in a
`rehearse` job that holds no credential (no `npm` environment, no OIDC token, no secret). It
publishes nothing and works while the package is still private. A rehearsal still checks the
gate evidence and reports what is missing as warnings, without failing. `rehearse` stays outside the
`npm` environment on purpose: that environment only deploys from `v*` tags, and a rehearsal runs
from any branch.

## Contributing and security

- [CONTRIBUTING.md](CONTRIBUTING.md): how to propose a change, review, commit conventions, the
  compatibility, deprecation and support policies, and the licensing terms of contributions.
- [SECURITY.md](SECURITY.md): report a vulnerability privately, never in a public issue.
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md): the Contributor Covenant 2.1.
- [AGENTS.md](AGENTS.md): instructions for coding agents (`CLAUDE.md` imports it).

## Licensing

astro-gram is free software, licensed under the GNU General Public License, version 3 or later
(`GPL-3.0-or-later`; full text in [LICENSE](LICENSE)):

> astro-gram: Gram recipes in Astro content collections.
> Copyright (C) 2026 Julien Herr
>
> This program is free software: you can redistribute it and/or modify it under the terms of the
> GNU General Public License as published by the Free Software Foundation, either version 3 of
> the License, or (at your option) any later version.
>
> This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY;
> without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See
> the GNU General Public License for more details.
>
> You should have received a copy of the GNU General Public License along with this program. If
> not, see <https://www.gnu.org/licenses/>.

The repository follows the [REUSE specification 3.3](https://reuse.software/spec-3.3/): each file
states its copyright and license in an SPDX header or in [`REUSE.toml`](REUSE.toml), and
`LICENSES/` holds the license texts. The example recipes, their images and the test fixtures are
CC0-1.0. Contributors: see [CONTRIBUTING.md](CONTRIBUTING.md).

### Output exception and MIT stylesheets

Like Gram, astro-gram adds a GPLv3 Section 7 exception, in
[LICENSE-EXCEPTIONS.md](LICENSE-EXCEPTIONS.md): the output astro-gram produces from your `.gram`
recipes (the HTML of its components and loader, the JSON-LD, the stored entry data) is not
covered by the GPL merely because astro-gram's templates, markup or labels are copied into it.
Its two stylesheets, `astro-gram/styles.css` and `astro-gram/components.css`, are MIT (see
[LICENSE-MIT](LICENSE-MIT)); each starts with a `/*! … */` notice holding the whole MIT text
(copyright line, permission notice and disclaimer), which the build keeps in the bundled CSS. The npm package still declares `GPL-3.0-or-later` and ships both files.

### Third-party licenses and what a site redistributes

The seven `@gram-lang/*` packages of astro-gram's production dependency tree are
GPL-3.0-or-later. astro-gram runs them at build time, to compile recipes, render them and format
the native components' text.

Gram answered the licensing question astro-gram raised in
[gram#413](https://git.gram-lang.org/gram-lang/gram/issues/413) with
[Gram PR #416](https://git.gram-lang.org/gram-lang/gram/pulls/416) (merge commit `f057d1f`),
first published in 1.6.4; astro-gram accepts 1.7.1 and later, so every version it accepts has it. Each `@gram-lang/*` tarball
from 1.6.4 ships `LICENSE` and `LICENSE-EXCEPTIONS.md`, and `@gram-lang/renderer` also
`LICENSE-MIT`:

- a GPLv3 Section 7 exception for the output of running Gram (every `@gram-lang/*` package astro-gram
  installs is named, `@gram-lang/i18n` included) on your `.gram` recipes, HTML from `toHTML` and localized strings from
  `@gram-lang/i18n` included;
- the MIT License for the renderer's default stylesheets, `gram.css` included, which starts with
  a `/*! … */` MIT notice;
- a notice that the renderer's embedded SVG icons derive from
  [Phosphor Icons](https://phosphoricons.com/) (MIT).

Up to 1.6.3, none of this was in the published packages, whose output and `gram.css` fell under
the GPL alone; astro-gram no longer installs them.

What a site built with astro-gram distributes:

- The JSON-LD of `GramJsonLd` is written by `@gram-convert/export-schema-org`
  (GPL-3.0-or-later, no output exception): besides the recipe's own content, it holds Schema.org
  vocabulary, separators and Gram's labels and quantities, and no text of the exporter's own, so
  gram-convert claims no rights over it (its ADR-0002, *Generated output*); Gram's output
  exception covers Gram's labels.

- `GramRecipe` (and `render(entry)`) output contains the renderer's markup templates and icons,
  and `astro-gram/styles.css` imports `gram.css`. Gram's output exception covers that HTML, and
  `gram.css` is MIT.
- The icons of that output are inline `<svg>` elements the renderer writes into the HTML (eight
  on the crêpes page of `examples/basic`, through `GramRecipe` as through `render(entry)`; none
  on its native-component page). Gram's `LICENSE-EXCEPTIONS.md` states that their paths derive
  from Phosphor Icons under the MIT License; it attributes them and grants no other license, and
  the renderer package ships no Phosphor license text. astro-gram itself ships no icon or SVG
  asset, but it ships Phosphor's complete MIT notice in
  [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt): the paths of the eighteen icons of
  `@gram-lang/renderer` 1.6.4 to 1.7.1 are identical to the regular weight of Phosphor 2.x
  (`@phosphor-icons/core` 2.1.1), whose license reads Copyright (c) 2023 Phosphor Icons, while
  Gram's file attributes them with a 2020 copyright; which Phosphor release Gram took them from
  is not established, so the file keeps Phosphor 2.x's notice and records Gram's attribution
  too. No Phosphor notice reaches the built HTML or CSS: a site
  that serves `GramRecipe` or `render(entry)` output distributes
  `node_modules/astro-gram/THIRD-PARTY-NOTICES.txt` with it, for instance by copying it into
  `public/` (served as `/THIRD-PARTY-NOTICES.txt`) or into its own licenses page; nothing does it
  automatically yet (#160). A site that uses only the native components serves no Phosphor icon
  and needs none.
- The native components (`GramMetrics`, `GramIngredients`, `GramSteps`) write their own markup,
  covered by astro-gram's output exception; their text (amounts, durations, labels) comes from
  Gram's helpers and the dictionaries of `@gram-lang/i18n` at build time, which Gram's exception
  covers.
- `gram.css` reaches only the pages that import `astro-gram/styles.css`. In `examples/basic`, the
  native-component pages, which import only `components.css` and the native components, load
  none of it, while the `GramRecipe` and `render(entry)` pages of the same site do.
- The built CSS keeps the `/*!` MIT notices of astro-gram's stylesheets. `gram.css` starts with
  its own `/*! … */` MIT notice, which the build drops once it inlines the `@import` of
  `astro-gram/styles.css` (seen in `examples/basic`), so `astro-gram/styles.css` carries a second
  `/*! … */` notice for it: the whole text of the `LICENSE-MIT` of `@gram-lang/renderer`
  (Copyright (c) 2025-present Gram contributors, the permission notice and the disclaimer). The
  bundled CSS of a `GramRecipe` or `render(entry)` page keeps both, so the served CSS carries the
  complete MIT notices without `node_modules`.

Your recipes and your site's own code are yours: astro-gram claims no rights over them.

This is not legal advice; the analysis is in [docs/research.md](docs/research.md) §4.
