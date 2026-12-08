---
title: "Confine the image files and the recipe discovery to the loader base"
description: "A relative or bare local image must lie inside the loader base and a `/…` image inside the Astro project, symbolic links resolved; the recipe glob no longer follows symbolic links; aliases stay site configuration."
type: adr
category: security
tags:
  - security
  - loader
  - images
  - filesystem
status: proposed
created: 2026-12-08
updated: 2026-12-08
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

Proposed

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

So a `/…` value naming an existing file anywhere on the disk reaches the image pipeline. The same
chain serves Astro's own `glob()` loader: this is Astro's behaviour, not one astro-gram added.

### Current Limitations

1. **Images outside `base`**: a `../` path, a bare value climbing out (`images/../../x.png`) or a
   symbolic link could publish any readable image file.
2. **Absolute paths**: a `/…` value could name any existing image file on the filesystem.
3. **Discovery walks symbolic links**: a link to `/` made every load walk the whole disk.

## Decision Drivers

### Primary Decision Drivers

1. **One rule for every file the loader hands on**: recipes, modules and the config file are
   already confined to `base` through their real path; images should not be the exception.
2. **Contributed recipes**: building a pull request must not read files outside the site.
3. **Nothing legitimate breaks**: public assets and site-owned files under the project root keep
   working, in the order Vite resolves them.

### Secondary Decision Drivers

1. **Probe as little as possible outside**: a relative or bare value whose path already leaves
   `base`, or a `/…` value climbing out of the project root, is refused before any filesystem
   call. Only an absolute filesystem path is checked for existence, to tell it from a public
   path that exists nowhere, which is left to Astro as before.
2. **Measured consumer impact**: the one known consumer, Carnet de Saveurs (`base:
   "./recipes"`, `pattern: "*/recipe.gram"`), has no symbolic link under `recipes/`; 225 of its
   229 recipes carry an `image`, all bare `images/<file>` values whose real path lies inside
   `recipes/`, and none starts with `./`, `../`, `~/` or `/` (read-only scan, 2026-12-08).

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
- One rule, no configuration to get wrong; with queries refused on local values (see
  *Decision*), closes every escape found, alias targets aside.

**Disadvantages**:
- A site whose recipes use images outside `base` (a shared `../photos/` folder beside it) must
  move them under `base`, or into `public/` or `src/assets/` and name them with `/…` or an alias.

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
  aliases already cover shared images.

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

Option 1.

- **Relative and bare local images** (a `.`-prefixed path, or a bare value naming a file next to
  the recipe): the path must lie inside `base`, then, once the file exists, its real path inside
  the real path of `base`. A path that already leaves `base`, present or not, is refused unprobed;
  so is a bare value whose path, read against the recipe's folder, climbs out of `base` (from a
  recipe at the root of `base`, `images/../../x.png`), even one meant as an alias, since Astro
  itself would read it as `./…` when such a file exists. Otherwise the error is
  `ASTRO_GRAM_IMAGE_OUTSIDE_BASE`, located at the `image` key, and the file is not watched. A
  missing file inside `base` keeps `ASTRO_GRAM_IMAGE_NOT_FOUND`. Anywhere inside `base` is fine,
  a shared `base/images/` folder included, and a symbolic link resolving inside `base` is
  accepted; `astro dev` watches the link, not its target, so editing the target in place does
  not reload the recipe.
- **Queries**: any value other than an http(s) URL that contains `?` (relative, bare or alias,
  `/…`) is refused with `ASTRO_GRAM_IMAGE_UNSUPPORTED_URL`, located at the `image` key, before
  any resolution or filesystem probe. Astro's `vite-plugin-content-assets.js` hands Vite only
  the part before `?`, while the checks above read the whole value, so `..` segments after the
  `?` could lead them back into `base` or `public/` while Vite reads a file outside: a real
  `astro build` emitted such a file. This is a refusal, not a truncation: Astro appends its own
  query to the import. A `#` is not affected (Vite normalises the id before splitting it), and
  http(s) URLs keep their queries.
- **`/…` images**, in Vite's resolution order: a file of `config.publicDir` is accepted as a
  public asset; otherwise a file under `config.root` must lie inside its real path; otherwise an
  existing absolute filesystem path is refused; a path that exists nowhere is left to Astro, which
  reports it. A value climbing out of the root (`/../x.png`) is refused unprobed. The error is
  `ASTRO_GRAM_IMAGE_OUTSIDE_PROJECT`.
- **Aliases** (`~/assets/…`, `@/…`, `@scope/…`) stay out of scope: their roots are site
  configuration (Vite or TypeScript paths), not recipe input. Only the lexical rule above
  applies to them; where an alias target leads, inside the project or not, is not checked.
- **Discovery**: the recipe glob sets tinyglobby's `followSymbolicLinks: false`. Through fdir, this
  skips every symbolic link, to a file or a directory, even one resolving inside `base`: such
  recipes are no longer listed. This is the simplest setting that closes the disk walk.

## Consequences

### Positive

1. **One confinement rule**: every local file the loader reads or hands to Astro stays inside
   the base, or inside the project for `/…` images.
2. **No disk walk**: a symbolic link under `base` cannot make a load traverse the filesystem.

### Negative

1. **Compatibility break**: a `../` image leaving `base`, previously accepted, now fails `astro
   build` (and is logged by `astro dev`); so does an absolute filesystem path outside the
   project. Mitigation: move the file under `base`, `public/` or `src/assets/`. A query on a
   local, alias or `/…` value fails too, even one that would have stayed inside: remove it.
2. **Linked recipes are no longer discovered**: a recipe file or folder reached through a
   symbolic link, even one inside `base`, is ignored. Mitigation: commit the files themselves,
   or point `base` at the real folder.

### Neutral

1. **Public assets and project files**: unchanged; only paths that left the project are refused.

## Decision Outcome

The escapes listed in #111 are refused with located errors, and the tests pin each of them with
fixtures created at runtime: `../` and bare traversal, a symbolic link to a file and to a
directory, a sibling folder sharing the base prefix, missing escaping paths, an absolute path
outside the project, a project symbolic link leading outside, a query whose `..` segments lead
the checks back inside (relative, bare and `/…` values, and one real `astro build`), and a
symbolic link to a recipe folder outside `base` that is not walked. The one known consumer is
unaffected by the confinement (see the scan above).

## Related Decisions

- [ADR-0001: Ship an Astro Content Layer loader](0001-astro-content-layer-loader.md) - the loader
  whose inputs this decision confines.
- [ADR-0008: Adopt a pinned, locally reproducible security scanning toolchain](0008-security-scanning-toolchain.md) -
  the security review that found these escapes runs alongside these gates.

## Links

- [Issue #111](https://github.com/juherr/astro-gram/issues/111) - Confine image paths and the
  recipe glob to the loader base.
- `src/image.ts` (`recipeImage`, `isInsideProject`), `src/loader.ts` (`listRecipes`).
- `node_modules/tinyglobby/dist/index.mjs` (0.2.17, `followSymbolicLinks` mapped to fdir's
  `resolveSymlinks` and `excludeSymlinks`), `node_modules/fdir/dist/index.mjs` (6.5.0, `walk`).

## More Information

- **Date:** 2026-12-08
- **Source:** issue #111; README *Images* and *Security*
- **Related ADRs:** ADR-0001, ADR-0008

## Audit

### 2026-12-08

**Status:** Pending

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| Confinement implemented with tests, awaiting approval | src/image.ts, src/loader.ts | - | pending |

**Summary:** ADR proposed with its implementation on the branch of #111.

**Action Required:** Maintainer review; accept or supersede.
