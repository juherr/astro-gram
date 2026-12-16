---
title: "Confine the image files and the recipe discovery to the loader base"
description: "A non-http image value keeps to a grammar; a local image must be an existing file inside the base, a `/…` image one of the public directory or the project, symbolic links resolved; Vite aliases and package specifiers are refused; the recipe glob no longer follows symbolic links."
type: adr
category: security
tags:
  - security
  - loader
  - images
  - filesystem
status: superseded
x-superseded-by: 0013-internal-confinement-adapter-and-path-guard.md
created: 2026-12-08
updated: 2026-12-15
author: Julien Herr
project: astro-gram
technologies:
  - astro
  - vite
  - tinyglobby
audience:
  - developers
  - maintainers
related:
  - 0001-astro-content-layer-loader.md
  - 0008-security-scanning-toolchain.md
---

# ADR-0012: Confine the image files and the recipe discovery to the loader base

## Status

Superseded by ADR-0013

## Context

### Background and Problem Statement

The loader already reads recipes, their `@use` modules and `.gram/config.yaml` through their real
path and refuses them outside `base` (`src/compile.ts`, `src/config.ts`,
`ASTRO_GRAM_PATH_OUTSIDE_ROOT`). Two paths escaped that rule, found by the manual security review
of #88 and filed as #111:

- the `image` frontmatter key: `src/image.ts` resolved a `./` or `../` path against the recipe
  file with no confinement, and `test/unit/image.test.ts` pinned `../images/photo.jpg` as
  accepted. A contributed recipe could hand any image file the build user can read to Astro's
  `image()` pipeline, which can emit it into the built site;
- the recipe glob: `src/loader.ts` called tinyglobby with its default `followSymbolicLinks: true`,
  so a committed symbolic link to `/` made every load walk the whole disk, even though the
  recipes found there were refused afterwards.

Recipe authors are usually the site owner, so the severity is low; a site that builds contributed
recipes (pull requests) exposes the build machine.

A `/…` value was left to Astro as a public path. Reading the installed sources showed it is more
than that. Astro 7.4.14's content-layer `image()` (`astro/dist/content/utils.js`) stores the
value as an asset import; `imageSrcToImportId` (`astro/dist/assets/utils/resolveImports.js`)
turns it into an import id, and `vite-plugin-content-assets.js` resolves it with Vite's
`this.resolve`. A `resolveId` probe against Vite 8.4.1 (plain Vite, not a full Astro build)
answered:

| Value | Resolved to |
|---|---|
| `/images/pub.jpg`, present in `public/` | `/images/pub.jpg`, the public URL |
| `/src/assets/x.jpg`, present under the project root | the file under the project root |
| an absolute filesystem path outside the project, present | that file, outside the project |
| `/images/none.jpg`, present nowhere | nothing (Astro reports the image as not found) |
| `/@fs/<absolute path>`, present nowhere under the project | the absolute file (Vite's own prefix) |

So a `/…` value naming an existing file anywhere on the disk reaches the image pipeline. The same
chain serves Astro's own `glob()` loader: this is Astro's behaviour, not one astro-gram added.

The first row holds for plain Vite only. In a real `astro build` of a site whose collection
schema applies `image()` (`gramSchema`), `image: /pub.jpg` with `public/pub.jpg` present fails
with Astro's `ImageNotFound` error, before this change (`main` at `0d873eb`) as after it: Astro's
`image()` does not resolve public-directory files. Without `image()`, `data.image` stays the
string astro-gram returns, and the site renders the URL itself.

### Current Limitations

1. **Images outside `base`**: a `../` path, a bare value climbing out (`images/../../x.png`) or a
   symbolic link could publish any readable image file.
2. **Absolute paths**: a `/…` value could name any existing image file on the filesystem.
3. **Vite reads the value differently from a path check**: Astro's `vite-plugin-content-assets.js`
   hands Vite only the part before `?`, Vite turns `\` into `/`, resolves `/@fs/<path>` as that
   filesystem path even when the project holds a file of that literal name, and resolves an
   alias against its target. Three review rounds of real `astro build` probes found an escape
   through each, after a check on the whole value had passed.
4. **Values deferred to Vite**: a fourth review round proved that any local value handed to Vite
   without an existence and real-path check escapes through resolution the site configures. A
   bare `evil/secret.png` naming no file beside the recipe was deferred as an alias; Vite resolved
   it as a package from the recipe folder, through a committed
   `galette/node_modules/evil -> ../../../../../../..` link, and emitted the secret. An alias
   `~/leak.png` (`~` → `src/`) with a committed `src/leak.png` link to a file outside the project
   did the same. Both also leaked through `<Image>`. A `/…` public asset was only checked
   lexically, so a link in `public/` was not resolved by the checks.
5. **Discovery walks symbolic links**: a link to `/` made every load walk the whole disk.

## Decision Drivers

### Primary Decision Drivers

1. **One rule for every file the loader hands on**: recipes, modules and the config file are
   already confined to `base` through their real path; images should not be the exception.
2. **Contributed recipes**: building a pull request must not read files outside the site.
3. **Nothing legitimate breaks**: public assets and site-owned files under the project root keep
   working, in the order Vite resolves them. A public asset keeps working as a string only:
   Astro's `image()` (`gramSchema`) already failed on it with `ImageNotFound`, and still does.

### Secondary Decision Drivers

1. **Probe as little as possible outside**: a relative or bare value whose path already leaves
   `base`, or a `/…` value climbing out of the project root, is refused before any filesystem
   call, and so is a value outside the grammar. Only an absolute filesystem path is checked for
   existence, to tell an existing file outside the project from a path that exists nowhere; both
   are refused, with different codes.
2. **Measured consumer impact**: the one known consumer, Carnet de Saveurs (`base:
   "./recipes"`, `pattern: "*/recipe.gram"`), has no symbolic link under `recipes/`; 225 of its
   229 recipes carry an `image`, all bare `images/<file>` values whose real path lies inside
   `recipes/`, and none starts with `./`, `../`, `~/` or `/`: no value is a Vite alias or a
   package specifier (read-only scan, 2026-12-08).

## Considered Options

### Option 1: Strict confinement to the base, the project for `/…` paths

**Description**: a relative or bare local image must lie inside the realpath of `base`; a `/…`
image must be a public asset or a file inside the realpath of the Astro project root; the glob
does not follow symbolic links.

**Technical Characteristics**:
- Lexical check first, real-path check once the file exists, as `compile.ts` does for modules.
- No option: the allowed directories are the ones the site already configures (`base`,
  `config.root`, `config.publicDir`).

**Advantages**:
- One rule, no configuration to get wrong; the values Vite could read differently from the
  checks are refused by a character grammar rather than case by case.

**Disadvantages**:
- A site whose recipes use images outside `base` (a shared `../photos/` folder beside it) must
  move them under `base`, or into `src/assets/` and name them with `/src/assets/…` (`public/`
  only suits a site that keeps the string, since Astro's `image()` does not resolve it). A site
  whose recipes name images through a Vite alias must rewrite them as `/…` paths.

**Risk Assessment**:
- **Technical Risk**: Low. The checks reuse `isInside` and `realpath`, as for modules.
- **Schedule Risk**: Low. One commit of code and tests.
- **Ecosystem Risk**: Low. No known consumer relies on an image outside `base`.

### Option 2: Base plus configured extra roots

**Description**: as option 1, with a loader option listing further directories images may come
from.

**Technical Characteristics**:
- A new public option, validated and documented, and every check run against a list.

**Advantages**:
- A shared image folder outside `base` keeps working without moving files.

**Disadvantages**:
- More public API to maintain before 1.0, for a need no consumer has shown; `public/` and
  `/src/…` paths already cover shared images.

**Disqualifying Factor** (if applicable): no consumer needs it (see the scan above); it can be
added later without breaking option 1.

**Risk Assessment**:
- **Technical Risk**: Low. A list instead of one directory.

### Option 3: No confinement, documented only

**Description**: keep the behaviour and document that images may come from anywhere.

**Technical Characteristics**:
- No code change; the README already said so ("on purpose: images are the site's assets").

**Advantages**:
- No compatibility break.

**Disadvantages**:
- Leaves the escapes open for sites that build contributed recipes, and the disk walk in place.

**Disqualifying Factor** (if applicable): inconsistent with the confinement of every other file
the loader reads.

**Risk Assessment**:
- **Technical Risk**: Medium. The exposure stays.

## Decision

Option 1. Nothing local is handed to Vite without an existence and real-path check, except a
`/…` value that names no file, which is refused anyway. The rule, as a grammar and a resolution
table (`src/image.ts`, `recipeImage`):

| Value form | Check, in order | Outcome |
|---|---|---|
| a control character, a scheme other than http(s), a network path (`//host`, `\…`) | none | `UNSUPPORTED_URL` |
| an http(s) URL | the URL parser accepts it | left to Astro as written |
| any other value outside the grammar below | none, before any probe | `UNSUPPORTED_URL` |
| `/@…` (first segment starting with `@`) | none, before any probe | `UNSUPPORTED_URL` |
| `/…`, a file of `publicDir` | real path inside the real `publicDir` | left to Astro as a public asset (`image()` then fails with `ImageNotFound`, as before), else `OUTSIDE_PROJECT` |
| `/…`, climbing out of `root` | none, before any probe | `OUTSIDE_PROJECT` |
| `/…`, a file under `root` | real path inside the real `root` | left to Astro, else `OUTSIDE_PROJECT` |
| `/…`, an existing absolute filesystem path | none | `OUTSIDE_PROJECT` |
| `/…`, naming no file | none | `NOT_FOUND` |
| bare, with a `..` segment | none, before any probe | `UNSUPPORTED_URL` |
| `.…` or bare, leaving `base` | none, before any probe | `OUTSIDE_BASE` |
| `.…` or bare, naming no file beside the recipe | none | `NOT_FOUND`, the path watched in dev |
| `.…` or bare, an existing file | real path inside the real `base` | `./value` for a bare value, the value as written otherwise; else `OUTSIDE_BASE` |

Codes are `ASTRO_GRAM_IMAGE_*`, located at the `image` key.

- **Grammar**, checked first, before any resolution or filesystem call: an http(s) URL is left
  to Astro with its query; any other value (relative, bare, `/…`) may only carry
  Unicode letters, marks and digits, spaces and `. _ ~ + - , ( ) & @ /`. Anything else (`?`,
  `#`, `%`, `\`, `:`, `;`, quotes…) fails with `ASTRO_GRAM_IMAGE_UNSUPPORTED_URL`, located at the
  `image` key. This is a refusal, not a truncation: Astro appends its own query to the import,
  and Vite reads `?` (query split) and `\` (a separator) otherwise. `%` is refused as defence in
  depth: no build has shown Vite decoding it (`%3F`, `%2e%2e` emitted nothing), but nothing
  guarantees it.
- **`..` segments** are allowed only in a `.`-prefixed value, which is confinement-checked
  below. A bare value containing a `..` segment is refused with
  `ASTRO_GRAM_IMAGE_UNSUPPORTED_URL` (a real build had emitted `~/../../outside/secret.jpg`
  with `~` → `src` when bare values were still deferred as aliases).
- **Relative and bare local images** (a `.`-prefixed path, or a bare value, both relative to the
  recipe file): the path must lie inside `base`, then the file must exist and its real path lie
  inside the real path of `base`. A path that already leaves `base`, present or not, is refused
  unprobed with `ASTRO_GRAM_IMAGE_OUTSIDE_BASE`, located at the `image` key, and the file is not
  watched. A missing file inside `base`, bare or not, fails with `ASTRO_GRAM_IMAGE_NOT_FOUND` and
  is watched in dev; an accepted bare value is handed on as `./value`, so Vite never resolves it
  as an alias or a package. Anywhere inside `base` is fine, a shared `base/images/` folder
  included, and a symbolic link resolving inside `base` is accepted; `astro dev` watches the
  link, not its target, so editing the target in place does not reload the recipe.
- **Vite aliases and package specifiers are not supported in the `image` key** (`~/assets/…`,
  `@/…`, `@scope/…`, `pkg/…`): read as bare paths, they name no file beside the recipe and fail
  with `ASTRO_GRAM_IMAGE_NOT_FOUND`, whose message says the path is relative to the recipe file
  and suggests `./…` or `/src/…`. A recipe cannot be trusted with resolution the site
  configures: an alias target, or a package directory next to the recipe, may hold a committed
  link the loader never sees (context, item 4). Migration: `~/assets/x.jpg` (`~` → `src/`)
  becomes `/src/assets/x.jpg`, real-path-checked against the project root. The one known
  consumer uses none (see the scan above).
- **`/…` images** fail closed. A value whose first segment starts with `@` is refused first,
  unprobed, with `ASTRO_GRAM_IMAGE_UNSUPPORTED_URL`: Vite reserves that namespace (`/@fs/`,
  `/@id/`, `/@vite/`…) and resolves accepted `/…` values itself, so a decoy file committed at
  `@fs/<path>` under the root or `public/` made the checks answer « inside » while Vite emitted
  the real `<path>`. A dot segment before it (`/./@fs/<path>`, `/x/../@fs/<path>`) is not
  refused: a fourth-round build showed Vite emits the decoy committed at that name, not
  `<path>`, as Vite does not strip `/@fs` once the value is normalised, and the decoy is a file
  of the project checked like any other. Then, in Vite's resolution order: a file of
  `config.publicDir` is accepted as a public asset when its real path lies inside the real path
  of `publicDir`, and refused with `ASTRO_GRAM_IMAGE_OUTSIDE_PROJECT` otherwise, without falling
  back to the root since Vite serves the public file; otherwise a file under `config.root` must
  lie inside its real path;
  otherwise an existing absolute filesystem path, or a value climbing out of the root
  (`/../x.png`, refused unprobed), fails with `ASTRO_GRAM_IMAGE_OUTSIDE_PROJECT`; anything else
  fails with `ASTRO_GRAM_IMAGE_NOT_FOUND` rather than being deferred. Astro already failed the
  build on a missing `/…` image (`ImageNotFound`, probed with a real build), so no working site
  loses anything.
- **Left to Astro unchecked**: only an http(s) URL, which the build does not read from the disk.
- **Discovery**: the recipe glob sets tinyglobby's `followSymbolicLinks: false`. Through fdir, this
  skips every symbolic link, to a file or a directory, even one resolving inside `base`: such
  recipes are no longer listed. This is the simplest setting that closes the disk walk.

### Recipe paths Astro cannot represent

Every check above reads the recipe's real location, but Vite resolves a relative image from the
importer Astro rebuilds out of the entry's `filePath`:
`fileURLToPath(new URL(filePath, config.root))` (`imageSrcToImportId` stores `filePath` as the
`importer` parameter, `astro/dist/content/vite-plugin-content-assets.js` rebuilds it). URL
parsing reads a folder literally named `%2e%2e` as `..` and cuts the path at a `?` (query) or a
`#` (fragment), and `fileURLToPath` decodes any other `%XX`. A real build proved it: a recipe committed at
`src/content/recipes/%2e%2e/%2e%2e/%2e%2e/%2e%2e/%2e%2e/recipe.gram` with `image: './secret.png'`
and a decoy `secret.png` beside it passed every check, and the build emitted the `secret.png`
five levels above `base`, outside the project.

- **Rule**: before compiling a recipe, the loader rebuilds its path exactly as Astro does, from
  the `filePath` it stores and `config.root`. A recipe whose rebuilt path differs from its real
  path (or that `fileURLToPath` refuses, as with `%2F`) fails with
  `ASTRO_GRAM_RECIPE_PATH_UNSUPPORTED`, located at the file: `astro build` and `astro sync`
  fail, `astro dev` logs it and skips the recipe, like any recipe error. The round trip is the
  rule rather than a list of refused characters: spaces, accents and apostrophes survive it and
  stay accepted, and any other character URL parsing alters is caught without being named.
  `test/corpus-check.ts` applies the same check and reports such a recipe as
  `recipe-path-unsupported`.
- **Upstream**: this is an Astro defect, to report upstream. Astro's own content entries store
  their `filePath` the same way and their images go through the same reconstruction, so a
  Markdown or data entry under such a path should resolve its images from another file without
  astro-gram (read in the source, not yet shown by a build). A fix there (passing
  the importer as a file URL built with `pathToFileURL`, or as an absolute path) would make this
  refusal unnecessary for new Astro versions, but not for the ones the package supports.

## Consequences

### Positive

1. **One confinement rule**: every local file the loader reads or hands to Astro stays inside
   the base, or inside the public directory or the project for `/…` images; nothing local is
   resolved by Vite against a target the loader has not checked.
2. **No disk walk**: a symbolic link under `base` cannot make a load traverse the filesystem.

### Negative

1. **Compatibility break**: a `../` image leaving `base`, previously accepted, now fails `astro
   build` (and is logged by `astro dev`); so does an absolute filesystem path outside the
   project. Mitigation: move the file under `base` or `src/assets/` (`public/` only for a site
   that keeps the string, since Astro's `image()` does not resolve it). A value outside
   the grammar (a query, `%`, `#`, a backslash) and a bare or alias value with `..` fail too, even
   when they would have stayed inside: write a plain `./` or `../` path instead. A Vite alias or
   a package specifier (`~/assets/x.jpg`, `@scope/x.jpg`), previously deferred to Astro, now
   fails with `ASTRO_GRAM_IMAGE_NOT_FOUND`: write `/src/assets/x.jpg`. So does a public asset
   reached through a link leading out of `public/`.
2. **Linked recipes are no longer discovered**: a recipe file or folder reached through a
   symbolic link, even one inside `base`, is ignored. Mitigation: commit the files themselves,
   or point `base` at the real folder.

### Neutral

1. **Public assets and project files**: unchanged (a public asset still fails Astro's `image()`
   with `ImageNotFound`, and works as a string); paths that leave the project, and `/…` paths
   naming no file, which Astro already failed on, are refused by astro-gram instead.

## Decision Outcome

The escapes listed in #111 are refused with located errors, and the tests pin each of them with
fixtures created at runtime: `../` and bare traversal, a symbolic link to a file and to a
directory, a sibling folder sharing the base prefix, missing escaping paths, an absolute path
outside the project, a project symbolic link leading outside, values outside the grammar (a
query whose `..` lead the checks back inside, a backslash path through a file named after it,
`%2e%2e`, `#`), `..` in a bare value or an alias, `/@fs/` and `/@id/` paths (with a decoy of
that name under the root or `public/`), aliases and package specifiers, a bare value whose
package resolution a `node_modules` link would lead outside, an alias whose target holds a link
leading outside, a public link leaving `public/`, and a symbolic link
to a recipe folder outside `base` that is not walked. `test/integration/image-escape-build.test.ts`
runs a real `astro build` for each escape a build had proven (the query, the backslash file,
`/@fs/` with and without a decoy, the alias `..`, the `node_modules` link, the alias target
link) and for a recipe under `%2e%2e` folders. These tests pin the escapes found; they do not prove there is no other.
The one known consumer is unaffected: its 225 `image` values keep to the grammar.

## Related Decisions

- [ADR-0001: Ship an Astro Content Layer loader](0001-astro-content-layer-loader.md) - the loader
  whose inputs this decision confines.
- [ADR-0008: Adopt a pinned, locally reproducible security scanning toolchain](0008-security-scanning-toolchain.md) -
  the security review that found these escapes runs alongside these gates.

## Links

- [Issue #111](https://github.com/juherr/astro-gram/issues/111) - Confine image paths and the
  recipe glob to the loader base.
- `src/image.ts` (`recipeImage`, `projectImage`), `src/loader.ts` (`listRecipes`, `syncFile`),
  `src/paths.ts` (`astroFindsFilePath`).
- `node_modules/astro/dist/assets/utils/resolveImports.js` (`imageSrcToImportId`) and
  `node_modules/astro/dist/content/vite-plugin-content-assets.js` (the `importer` rebuilt with
  `new URL(importerParam, settings.config.root)`).
- `node_modules/tinyglobby/dist/index.mjs` (0.2.17, `followSymbolicLinks` mapped to fdir's
  `resolveSymlinks` and `excludeSymlinks`), `node_modules/fdir/dist/index.mjs` (6.5.0, `walk`).

## More Information

- **Date:** 2026-12-08
- **Source:** issue #111; README *Images* and *Security*
- **Related ADRs:** ADR-0001, ADR-0008

## Audit

### 2026-12-08

**Status:** Compliant

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| Confinement implemented with tests | src/image.ts, src/loader.ts | - | compliant |
| Recipe paths Astro rebuilds as another file refused | src/loader.ts, src/paths.ts | - | compliant |
| Astro defect not yet reported to Astro (private security advisory) | - | - | pending |

**Summary:** Accepted by the maintainer on 2026-12-08, with its implementation on the #111
branch. CI evidence is pending: GitHub Actions does not start on this repository.

### 2026-12-15

**Status:** Compliant

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| Superseded by ADR-0013; its rules carry over except `..` in image values | docs/adr/0013-internal-confinement-adapter-and-path-guard.md | - | compliant |

**Summary:** Superseded by [ADR-0013](0013-internal-confinement-adapter-and-path-guard.md) on
2026-12-15, accepted by the maintainer. ADR-0013 keeps every rule of this record except that it
refuses a `..` segment in every image value, where this record allowed one in a path starting
with `.`. The rest of this record is left as it was.

**Action Required:** File the private Astro security advisory before the repository changes
visibility (#11).

### 2026-12-16

**Status:** Compliant

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| Astro report answered: closed as not a vulnerability, the URL parsing to be fixed as a regular bug | - | - | compliant |

**Summary:** Astro's security team closed the private report on 2026-12-16 as not a
vulnerability: relative image paths in content entries have never been confined to the project
root (plain `../` segments reach outside it with a stock configuration), and content files are
trusted build input. They agree that parsing the stored file path as a URL resolves the wrong
image for folders whose names hold percent-escapes, `?` or `#`, and will fix it as a regular,
public bug. Nothing in this record needs to stay private any longer; the action of the
2026-12-08 and 2026-12-15 audits is done. astro-gram keeps refusing those recipe paths
(`ASTRO_GRAM_RECIPE_PATH_UNSUPPORTED`) until Astro's fix ships.
