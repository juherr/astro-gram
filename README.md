# astro-gram

Load, compile and render [Gram](https://gram-lang.org) recipes (`.gram` files) in
[Astro](https://astro.build) content collections, at build time, with the official Gram
packages.

> **Status: M0 proof of concept.** Not published to npm. The license is not decided yet,
> because Gram is GPL-3.0-or-later (see [Licensing](#licensing)).

## Features (M0)

- `gramLoader()`: an Astro content loader that discovers `.gram` files, composes their `@use`
  imports and compiles them with the official pipeline.
- Each entry's `data` is the official compiled model (`@gram-lang/kitchen`), and its rendered
  content is the official HTML view (`@gram-lang/renderer`), so `render(entry)` works as it
  does for Markdown.
- Build errors name the file, line and column of every invalid recipe. In `astro dev`, an invalid
  recipe logs the same located errors and is skipped (or keeps its last valid version) instead
  of stopping the server.
- In dev, a change recompiles only the changed recipe and the recipes that import the changed
  file, directly or through other imports.
- `<GramRecipe>`: the complete recipe as static HTML, no client-side JavaScript.
- `<GramJsonLd>`: Schema.org `Recipe` structured data, built only from authored data.

## Requirements

- Node.js ≥ 22.23.4 (Astro 7.4's requirement; the repository uses Node 26, pinned in `mise.toml`).
- Astro ^7.4.

## Usage

```bash
npm install astro-gram   # not published yet: use a local checkout
```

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
const { Content } = await render(recipe);
---
<Content />
```

### Loader options

| Option | Default | Meaning |
|---|---|---|
| `base` | — | Directory of the recipes, relative to the project root. It is the Gram project root: it confines `@use` imports, anchors `@/`, and holds the `.gram/config.yaml` whose `paths:` aliases (`@use "@bases/pate.gram"`) are read. |
| `pattern` | `['**/*.gram', '!**/_*.gram', '!**/_*/**']` | Glob(s) relative to `base`. Files and folders starting with `_` are modules to import, not recipes. |
| `locale` | `en` | UI language of the rendered HTML when a recipe has no `language` frontmatter key. |
| `renderer` | `{}` | Options passed to `toHTML()` of `@gram-lang/renderer` (classes, icons, comments…). |
| `failOnWarning` | `false` | Treat warnings and infos as errors, like `gram check --strict`: `astro build` fails, `astro dev` logs them and skips the recipe. |

Entry ids are the file paths relative to `base`, without the extension (`desserts/brookie`).
They do not change when a recipe's title changes. As with Astro's glob loader, a `slug`
frontmatter key overrides the id (`slug: brookie-maison`); Gram's own `recipe.slug`, derived from
the title, is not used. Two recipes resolving to the same id fail `astro build` with an
`ASTRO_GRAM_DUPLICATE_ID` error naming both files; `astro dev` logs it, keeps the first file in
path order, and loads the other one once the conflict is gone.

### Components

| Component | Props |
|---|---|
| `GramRecipe` | `recipe` (entry `data`), `lang?`, `options?` (renderer options) |
| `GramJsonLd` | `recipe`, `url?`, `image?`, `datePublished?`, `dateModified?` |

`astro-gram/json-ld` also exports `recipeToJsonLd()`, `serializeJsonLd()` and
`richResultGaps()` (the properties Google requires for a recipe rich result that are missing —
in practice `image`, which Gram does not hold).

`astro-gram/meta` exports `recipeMetadata()`, a typed reading of a recipe's frontmatter that
leaves the stored model unchanged: `portions` as a number (only when the whole value is one),
`author`, `tags` and `source` as string arrays (a single value is never split on commas),
`title`, `description`, `language`, `category`, `cuisine` and `makes` as strings. Values it
cannot read are listed in `issues` rather than guessed.

## Example site

```bash
npm install
npm run example:dev     # http://localhost:4321
npm run example:build
```

`examples/basic` holds four original recipes in French: a simple one (`crepes`), a modular one
built from two `_preparations/` modules (`brookie`), one with temperatures, timers and rests
(`quiche-petits-pois`), and one with almost no metadata (`salade-minute`).

## Architecture

```text
.gram files ──► compileGramFile()            src/compile.ts
                  @gram-lang/modules  loadModuleGraph → composeRecipe → finalizeComposed
                  @gram-lang/kitchen  compile
                  → compiled model + located diagnostics + dependency sources
            ──► gramLoader()                 src/loader.ts
                  Astro content store: data = compiled model,
                  rendered.html = @gram-lang/renderer toHTML, digest = all sources
            ──► components                   src/components/*.astro
                  GramRecipe (official HTML), GramJsonLd (src/json-ld.ts)
```

Decisions:

- **No domain logic of our own.** Parsing, composition, compilation and rendering are the
  official packages, called exactly as the Gram CLI calls them. No intermediate recipe model.
- **Build-time only.** Nothing runs in the browser; recipes are readable without JavaScript.
- **Source files are never written.** Absolute build paths are stripped from the stored model
  so they cannot reach the generated pages.
- **Structured data never invents.** Missing fields stay missing; durations are left out because
  Gram's computed times include estimates (see `docs/research.md` §3).
- **Sources shipped as TypeScript and `.astro`**, like Starlight: Astro and Vite compile them, so
  there is no build step. The loader therefore only runs inside Astro (or Vite).

## Limitations

- Only `<base>/.gram/config.yaml` is read, and only its `paths:` key: `gram` run inside `base`
  reads the same file, but a `.gram/` folder above `base` (which `gram` would find by walking up)
  and `~/.config/gram/config.yaml` are ignored, so a build does not depend on the machine. An
  invalid file fails the build; in dev it is logged and every recipe is recompiled when it changes.
- No images, dates or publication status conventions yet; pass them to `GramJsonLd` yourself.
- The renderer's "copy the shopping list" button needs a script astro-gram does not ship, so
  `astro-gram/styles.css` hides it.
- No ingredient database, so no nutrition or mass analysis.
- `astro check` does not type-check the library's own `.astro` components (the example build does
  exercise them).

See [docs/roadmap.md](docs/roadmap.md) for the planned work and the upstream proposals.

## Development

```bash
mise install         # Node 26, from mise.toml
npm install
npm run typecheck    # tsc + astro check on the example
npm test             # unit tests + a full build of the example site
```

## Licensing

Every `@gram-lang/*` package is GPL-3.0-or-later. astro-gram imports them, and sites built with
it ship `gram.css`. The implications and options are in [docs/research.md](docs/research.md)
§4. Until the maintainer decides, the package is private and has no license file.
