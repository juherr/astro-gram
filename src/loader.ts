// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later
//
// See LICENSE-EXCEPTIONS.md for the additional permissions
// granted under Section 7 of the GPLv3.

import { opendir } from 'node:fs/promises';
import { dirname, isAbsolute, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { toHTML, type RendererOptions } from '@gram-lang/renderer';
import rendererPackage from '@gram-lang/renderer/package.json' with { type: 'json' };
import type { ImageMetadata } from 'astro';
import type { Loader, LoaderContext } from 'astro/loaders';
import { z } from 'astro/zod';
import { glob } from 'tinyglobby';
import { compileGramFile, hasError, type GramRecipeData } from './compile.ts';
import { GRAM_CONFIG_FILE, readGramConfig, type GramProjectConfig } from './config.ts';
import {
  errorDiagnostic,
  formatDiagnostic,
  frontmatterLine,
  GramLoadError,
  type GramDiagnostic,
} from './diagnostics.ts';
import { GramVersionMismatchError, gramVersionMismatches } from './gram-resolution.ts';
import { recipeImage, type ImageDirectories, type RecipeImage } from './image.ts';
import { recipeMetadata, SLUG_KEY } from './meta.ts';
import { isInside } from './confinement.ts';
import { astroFindsFilePath, toPosixRelative } from './paths.ts';
import { CONVENTION_KEYS, rendererInput } from './render-input.ts';
import { resolveLang } from './view.ts';

export type { GramRecipeData } from './compile.ts';
export type { GramDiagnostic } from './diagnostics.ts';
export { GramLoadError } from './diagnostics.ts';
export { GramVersionMismatchError } from './gram-resolution.ts';
export { IMAGE_KEY } from './meta.ts';

/**
 * An entry's `data`: the official compiled model, plus `astroGram` (the
 * loader's default language and the entry id) and `image`, the `image` frontmatter key of the
 * recipe. `meta.image` keeps the value as written.
 * With the loader's own schema `image` is a string: a path relative to the
 * recipe file (a bare file name made `./name`) or a URL. With `gramSchema` it
 * is the `ImageMetadata` of a local file, or the URL string of a remote one.
 */
export type GramEntryData<TImage = string> = GramRecipeData & { image?: TImage };

/**
 * The collection schema that resolves `data.image` through Astro's image
 * pipeline, with the `image()` helper Astro passes to a collection schema
 * (a loader's own schema does not receive it):
 * `defineCollection({ loader: gramLoader(…), schema: gramSchema })`. It
 * replaces the loader's schema and keeps every other field as compiled.
 */
export function gramSchema({ image }: { image: () => z.ZodType }) {
  return (
    z
      .looseObject({ image: image().optional() })
      // The schema checks `image` only; every other field is the compiled model the loader stored.
      .transform((data) => data as unknown as GramEntryData<ImageMetadata | string>)
  );
}

/** Files and folders whose name starts with `_` are modules to import, not recipes. */
export const DEFAULT_PATTERN: readonly string[] = ['**/*.gram', '!**/_*.gram', '!**/_*/**'];

export interface GramLoaderOptions {
  /** Directory holding the `.gram` files, relative to the project root. It also confines `@use` imports. */
  base: string;
  /** Glob pattern(s) relative to `base`. Defaults to every `.gram` file outside `_`-prefixed files and folders. */
  pattern?: string | readonly string[];
  /**
   * Language of the UI strings, in the rendered HTML and the components, when a
   * recipe has no `language` frontmatter key. Defaults to `en`. Stored as
   * `data.astroGram.lang`.
   */
  locale?: string;
  /** Options passed to the official renderer (`@gram-lang/renderer`) for the stored HTML. */
  renderer?: Omit<RendererOptions, 'lang'>;
  /**
   * Treats every warning and info diagnostic as an error, like `gram check --strict`:
   * `astro build` fails, `astro dev` logs it and skips the recipe. Defaults to `false`.
   */
  failOnWarning?: boolean;
  /**
   * Decides the entry id of each recipe, like the `generateId` option of Astro's
   * `glob()` loader: when set, it replaces the default (the `slug` frontmatter key,
   * else the path without extension), so `slug` is only read if it reads `data.slug`.
   * The id must follow the same rules as a `slug`.
   */
  generateId?: (options: GenerateIdOptions) => string;
}

/** What `generateId` receives, as in Astro's `glob()` loader. */
export interface GenerateIdOptions {
  /** The path to the recipe file, relative to `base`, in POSIX form and with its extension. */
  entry: string;
  /** The URL of the base directory, with a trailing slash. */
  base: URL;
  /** The recipe frontmatter, unvalidated. */
  data: Record<string, unknown>;
}

// '2': entries gained `data.image`. '3': entries gained `data.astroGram`.
// '4': entries gained `data.astroGram.id`.
const LOADER_VERSION = '4';

/**
 * Where an entry keeps the digest of the inputs its HTML was rendered from:
 * `render(entry)` does not expose `rendered.metadata` beyond headings and frontmatter.
 */
const INPUT_DIGEST_KEY = 'astroGramInputDigest';

/** Where astro-gram's own `@gram-lang/*` dependencies resolve from: its sources. */
const OWN_DIR = dirname(fileURLToPath(import.meta.url));

/**
 * An Astro content loader for Gram recipes. Each `.gram` file becomes an entry
 * whose `data` is the official compiled model and whose rendered content is
 * the official HTML view, available through `render(entry)`.
 */
export function gramLoader(options: GramLoaderOptions): Loader {
  const patterns = typeof options.pattern === 'string' ? [options.pattern] : [...(options.pattern ?? DEFAULT_PATTERN)];

  return {
    name: 'astro-gram',
    schema: z.custom<GramEntryData>((value) => typeof value === 'object' && value !== null),
    load: async (context) => {
      const root = fileURLToPath(context.config.root);
      // `astro dev` resolves the components' `@gram-lang/*` imports from astro-gram; a build
      // from the site root (#153), so it fails rather than publish pages formatted by other
      // versions than the stored HTML. Without a watcher the loader cannot tell a build from
      // `astro sync` or `astro check`, which fail too.
      if (!context.watcher) {
        const mismatches = gramVersionMismatches(root, OWN_DIR, context.config.vite);
        if (mismatches.length > 0) throw new GramVersionMismatchError(mismatches);
      }
      const baseDir = resolve(root, options.base);
      const baseLabel = toPosixRelative(root, baseDir);
      const prefix = baseLabel === '' ? '' : `${baseLabel}/`;

      /** What the last compilation of each recipe file (relative to `baseDir`) left. */
      const recipeStates = new Map<string, RecipeState>();
      /** Per entry id: the recipe file stored under it. */
      const owners = new Map<string, string>();
      /** Per watched file: the recipes whose watched set holds it, i.e. that a change to it recompiles. */
      const dependents = new Map<string, Set<string>>();

      const forget = (file: string) => {
        const state = recipeStates.get(file);
        if (state === undefined) return;
        for (const watched of state.watched) {
          const recipes = dependents.get(watched);
          recipes?.delete(file);
          if (recipes?.size === 0) dependents.delete(watched);
        }
        if (state.id !== undefined && owners.get(state.id) === file) owners.delete(state.id);
        recipeStates.delete(file);
      };
      const remember = (file: string, state: RecipeState) => {
        forget(file);
        recipeStates.set(file, state);
        for (const watched of state.watched) {
          const recipes = dependents.get(watched) ?? new Set<string>();
          recipes.add(file);
          dependents.set(watched, recipes);
        }
        if (state.id !== undefined) owners.set(state.id, file);
      };

      /** The project's `.gram/config.yaml`: `base` is the Gram project root, as `gram` run from it sees it. */
      let config: GramProjectConfig = { diagnostics: [] };
      /** The `locale` option cannot change while the loader runs: checked once, reported on every load. */
      const optionErrors = localeErrors(options.locale);
      const readConfig = async (): Promise<GramDiagnostic[]> => {
        config = await readGramConfig(baseDir);
        // A base that resolves may still not be listable (mode 0111): tinyglobby then finds no
        // recipe, which would pass for an empty collection. Its listing is checked here, above the
        // adapter, whose `openRoot()` only promises a canonical directory.
        const unlistable = baseUnavailable(config.diagnostics) ? undefined : await listingError(baseDir);
        if (unlistable !== undefined) config = { diagnostics: [unlistable] };
        const errors = [...optionErrors, ...config.diagnostics];
        logDiagnostics(context, errors, prefix);
        return errors;
      };

      // Symbolic links are not followed, to files or directories alike (tinyglobby
      // `followSymbolicLinks`): a link to `/` would otherwise make every load walk the disk.
      const listRecipes = async (): Promise<Set<string>> =>
        new Set(await glob(patterns, { cwd: baseDir, expandDirectories: false, followSymbolicLinks: false }));

      /**
       * The stored entry a recipe that failed keeps, like Astro's glob loader keeps the last valid
       * version: the one stored under `storedId`, or on a first compilation the one a previous run
       * stored for the file (Astro restores the store when `astro dev` starts). Its image is
       * resolved again from the stored frontmatter, as Vite would import it now: an entry whose
       * image is now refused (a link leading outside swapped in, a public file now shadowing a
       * project file) is deleted, whatever made the recipe fail; a missing relative one is not, as
       * there is nothing to serve. An entry is deleted too when the current rules would not have
       * stored it (ADR 0012), as an earlier astro-gram may have: a recipe path Astro reads as
       * another file, or a `data.image` other than the value accepted now.
       */
      const keptEntry = async (file: string, storedId?: string): Promise<{ id?: string; image?: string }> => {
        const filePath = `${prefix}${file}`;
        const id = storedId ?? context.store.keys().find((key) => context.store.get(key)?.filePath === filePath);
        const data = id === undefined ? undefined : context.store.get(id)?.data;
        if (id === undefined || data === undefined) return {};
        const entry = resolve(baseDir, file);
        if (!astroFindsFilePath(context.config.root, filePath, entry)) {
          context.store.delete(id);
          return {};
        }
        const dirs = imageDirectories(context, baseDir);
        const image = await recipeImage(data as unknown as GramRecipeData, entry, file, undefined, dirs);
        // Only a missing relative or bare image comes with its file, inside the base, which later
        // reloads can check; a missing `/…` image names none, so its entry is not kept either.
        const keptMissing = image.diagnostic?.code === 'ASTRO_GRAM_IMAGE_NOT_FOUND' && image.file !== undefined;
        if ((image.diagnostic !== undefined && !keptMissing) || !storesImage(data.image, entry, image)) {
          context.store.delete(id);
          return {};
        }
        return { id, ...(image.file === undefined ? {} : { image: image.file }) };
      };

      const compileRecipes = async (files: Iterable<string>): Promise<GramDiagnostic[]> => {
        const errors: GramDiagnostic[] = [];
        for (const file of [...files].sort()) {
          const previous = recipeStates.get(file);
          const previousId = previous?.id;
          const result = await syncFile(context, options, { baseDir, file, prefix, previousId, owners, config });
          // A recipe that failed keeps its last stored entry, if its image still passes.
          const kept =
            result.id !== undefined
              ? undefined
              : previous === undefined
                ? await keptEntry(file)
                : previousId === undefined
                  ? {}
                  : await keptEntry(file, previousId);
          const id = result.id ?? kept?.id;
          // A kept entry's image stays watched, even when the failed recipe no longer names it, so
          // that swapping it reloads the recipe; never a path outside the base.
          const keptImage =
            kept?.id !== undefined && kept.image !== undefined && isInside(baseDir, kept.image)
              ? toPosixRelative(baseDir, kept.image)
              : undefined;
          remember(file, {
            watched: keptImage === undefined ? result.watched : new Set([...result.watched, keptImage]),
            duplicate: result.duplicate,
            ...(id === undefined ? {} : { id }),
          });
          errors.push(...result.diagnostics.filter((d) => d.severity === 'error'));
        }
        return errors;
      };

      /**
       * Deletes the stored entries of recipes whose file is gone, and the entries a
       * recipe left behind under a previous id. A recipe that never compiled keeps
       * the entry stored for its file, if any.
       */
      const removeStale = (recipes: ReadonlySet<string>) => {
        const files = new Map([...recipes].map((file) => [`${prefix}${file}`, file]));
        for (const id of context.store.keys()) {
          const filePath = context.store.get(id)?.filePath;
          const file = filePath === undefined ? undefined : files.get(filePath);
          const storedId = file === undefined ? undefined : recipeStates.get(file)?.id;
          if (file === undefined || (storedId !== undefined && storedId !== id)) context.store.delete(id);
        }
      };

      /** Deletes the entry stored for a recipe file that is gone, and forgets the file. */
      const removeRecipe = (file: string) => {
        const filePath = `${prefix}${file}`;
        for (const id of context.store.keys()) {
          if (context.store.get(id)?.filePath === filePath) context.store.delete(id);
        }
        forget(file);
      };

      /**
       * Lists and compiles every recipe, then deletes the entries of files that are gone. A base
       * that cannot be resolved stops the load before any discovery: nothing is compiled, and
       * every entry is deleted, as their files cannot be read.
       */
      const loadAll = async (configErrors: GramDiagnostic[]): Promise<GramDiagnostic[]> => {
        if (baseUnavailable(configErrors)) {
          for (const file of [...recipeStates.keys()]) removeRecipe(file);
          removeStale(new Set());
          return configErrors;
        }
        const recipes = await listRecipes();
        const errors = [...configErrors, ...(await compileRecipes(recipes))];
        // The store may hold entries persisted by a previous run.
        removeStale(recipes);
        return errors;
      };

      const errors = await loadAll(await readConfig());
      /** Whether the base could not be resolved at the last load: the next change reloads everything. */
      let unavailable = baseUnavailable(errors);

      // `watcher` is only set by `astro dev`: a build or a sync fails on any invalid
      // recipe, the dev server logs the located errors (above) and keeps running.
      if (!context.watcher) {
        if (errors.length > 0) throw new GramLoadError(errors, prefix);
        return;
      }
      if (errors.length > 0) {
        context.logger.warn(`${countFiles(errors)} could not be compiled and will be loaded once fixed`);
      }

      context.watcher.add(baseDir);
      // A change recompiles every recipe whose watched set holds the changed file
      // (the recipe itself, its imports, its image, `.gram/config.yaml`), plus the
      // recipes refused for a duplicate id; an added `.gram` file may be a new
      // recipe. `.gram/config.yaml` is re-read on every reload, even with no
      // recipe watching it yet. The queue serialises the reloads.
      let queue = Promise.resolve();
      const onEvent = (event: 'add' | 'change' | 'unlink', path: string) => {
        const file = toPosixRelative(baseDir, path);
        const insideBase = file !== '' && !file.startsWith('../') && !isAbsolute(file);
        const newRecipe = event === 'add' && file.endsWith('.gram') && insideBase;
        // While the base is unavailable, any file appearing under it may be the base coming back.
        if (!(unavailable && insideBase) && !dependents.has(file) && !newRecipe && file !== GRAM_CONFIG_FILE) return;
        const label = toPosixRelative(root, path);
        queue = queue.then(async () => {
          try {
            const configErrors = await readConfig();
            // The base became unavailable, or available again: everything is reloaded, or dropped.
            if (unavailable || baseUnavailable(configErrors)) {
              const reloadErrors = await loadAll(configErrors);
              unavailable = baseUnavailable(reloadErrors);
              if (reloadErrors.length === 0) context.logger.info(`Reloaded Gram recipes after a change to ${label}`);
              else context.logger.warn(`${countFiles(reloadErrors)} could not be reloaded after a change to ${label}`);
              return;
            }
            const affected = new Set(dependents.get(file));
            for (const [recipe, state] of recipeStates) {
              if (state.duplicate) affected.add(recipe);
            }
            if (event !== 'change') {
              const current = await listRecipes();
              if (event === 'unlink' && recipeStates.has(file)) removeRecipe(file);
              for (const recipe of affected) {
                if (!current.has(recipe)) affected.delete(recipe);
              }
              if (current.has(file)) affected.add(file);
            }
            const reloadErrors = [...configErrors, ...(await compileRecipes(affected))];
            if (reloadErrors.length === 0) context.logger.info(`Reloaded Gram recipes after a change to ${label}`);
            else context.logger.warn(`${countFiles(reloadErrors)} could not be reloaded after a change to ${label}`);
          } catch (error) {
            context.logger.error(
              `Failed to reload Gram recipes after a change to ${label}: ${withoutRoot((error as Error).message, root)}`,
            );
          }
        });
      };
      context.watcher.on('change', (path: string) => onEvent('change', path));
      context.watcher.on('add', (path: string) => onEvent('add', path));
      context.watcher.on('unlink', (path: string) => onEvent('unlink', path));
    },
  };
}

/** An unexpected error's message with the project root, an absolute path, written as `.`. */
function withoutRoot(message: string, root: string): string {
  return message.replaceAll(root.endsWith(sep) ? root.slice(0, -1) : root, '.');
}

/**
 * Why the base directory cannot be listed, or `undefined` when it can. Without the absolute path,
 * which diagnostics never show: the error code only.
 */
async function listingError(baseDir: string): Promise<GramDiagnostic | undefined> {
  try {
    await (await opendir(baseDir)).close();
    return undefined;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return errorDiagnostic(
      'ASTRO_GRAM_BASE_UNAVAILABLE',
      `The base directory cannot be listed${code === undefined ? '' : ` (${code})`}.`,
      { file: '.' },
    );
  }
}

/** Whether the config read reported a base directory that cannot be resolved (`config.ts`). */
function baseUnavailable(diagnostics: readonly GramDiagnostic[]): boolean {
  return diagnostics.some((d) => d.code === 'ASTRO_GRAM_BASE_UNAVAILABLE');
}

interface RecipeState {
  /** Paths, relative to the base directory, whose change must recompile this file. */
  watched: ReadonlySet<string>;
  /** The id its entry is stored under, once it compiled. */
  id?: string;
  /** Whether the recipe was refused because another file holds its id: retried on every dev reload. */
  duplicate: boolean;
}

function imageDirectories(context: LoaderContext, base: string): ImageDirectories {
  return { base, root: fileURLToPath(context.config.root), publicDir: fileURLToPath(context.config.publicDir) };
}

interface FileToSync {
  baseDir: string;
  file: string;
  prefix: string;
  /** The id this file's entry is stored under, if any. */
  previousId: string | undefined;
  /** The recipe file stored under each entry id. */
  owners: ReadonlyMap<string, string>;
  config: GramProjectConfig;
}

interface SyncedFile extends Omit<RecipeState, 'id'> {
  diagnostics: GramDiagnostic[];
  /** The id the entry is stored under, when the recipe compiled without error. */
  id: string | undefined;
}

/**
 * Compiles one recipe and stores it. An invalid recipe logs its located errors
 * and leaves the store untouched: like Astro's glob loader, a failed reload keeps
 * the last valid version of the entry (unless its image is now refused,
 * `keptEntry` in `gramLoader`).
 */
async function syncFile(
  context: LoaderContext,
  options: GramLoaderOptions,
  { baseDir, file, prefix, previousId, owners, config }: FileToSync,
): Promise<SyncedFile> {
  const entry = resolve(baseDir, file);
  // Astro resolves the recipe's image from the path stored as `filePath`: one it reads as
  // another file would let Vite import an image from anywhere, past every check below.
  if (!astroFindsFilePath(context.config.root, `${prefix}${file}`, entry)) {
    const diagnostics = [
      errorDiagnostic(
        'ASTRO_GRAM_RECIPE_PATH_UNSUPPORTED',
        'Astro cannot locate this recipe from its path: a `%` escape, `?` or `#` in a folder or file name makes it read another path; rename it.',
        { file },
      ),
    ];
    logDiagnostics(context, diagnostics, prefix);
    return { diagnostics, watched: new Set([file]), duplicate: false, id: undefined };
  }
  const compiled = await compileGramFile(entry, { root: baseDir, paths: config.paths });
  const { recipe, source, dependencies, missing } = compiled;
  const diagnostics = options.failOnWarning ? compiled.diagnostics.map(asError) : compiled.diagnostics;
  // The image's bytes are Astro's: the entry stores its path, `image()` imports it through Vite.
  // Its appearance or removal decides whether the recipe is valid, so it is watched when it lies
  // inside the base; a `/…` file of the public directory or elsewhere in the project is not.
  const image = await recipeImage(recipe, entry, file, source, imageDirectories(context, baseDir));
  if (image.diagnostic) diagnostics.push(image.diagnostic);
  const watched = new Set([
    file,
    ...dependencies.map((d) => d.path),
    ...missing,
    ...(image.file && isInside(baseDir, image.file) ? [toPosixRelative(baseDir, image.file)] : []),
    // Its `paths:` aliases decide what `@use` resolves to.
    GRAM_CONFIG_FILE,
  ]);

  const { generateId } = options;
  let id: string;
  if (generateId) {
    // Astro's glob loader coerces the returned id to a string (glob.js, `generateId`).
    id = String(generateId({ entry: file, base: pathToFileURL(`${baseDir}${sep}`), data: { ...recipe.meta } }));
    const idIssue = invalidSlug(id);
    if (idIssue) {
      diagnostics.push(
        errorDiagnostic(
          'ASTRO_GRAM_INVALID_SLUG',
          `The id "${id}" returned by \`generateId\` ${idIssue}; it must be one entry id, with \`/\` between non-empty segments.`,
          { file },
        ),
      );
    }
  } else {
    const slugIssue = invalidSlug(recipe.meta?.[SLUG_KEY]);
    if (slugIssue) {
      const line = frontmatterLine(source, SLUG_KEY);
      diagnostics.push(
        errorDiagnostic(
          'ASTRO_GRAM_INVALID_SLUG',
          `The \`slug\` frontmatter key ${slugIssue}; it takes one entry id, with \`/\` between non-empty segments.`,
          line === undefined ? { file } : { file, line, column: 1 },
        ),
      );
    }
    id = recipeId(recipe, file);
  }

  // The components read the same default through `resolveLang()`, so both render in one language.
  const locale = options.locale ?? 'en';
  const stored: GramRecipeData = { ...recipe, astroGram: { lang: locale, id } };
  const lang = resolveLang(stored);
  // The renderer throws a RangeError on a tag `Intl` rejects (`fr_FR`), whatever the recipe
  // (gram#399): refuse it here, located, rather than let `toHTML()` fail unlocated.
  const langRejected = !isLanguageTag(lang);
  // A recipe without its own `language` falls back to the `locale` option, reported once by `load()`.
  if (langRejected && recipeMetadata(recipe).language !== undefined) {
    const line = frontmatterLine(source, 'language');
    diagnostics.push(
      errorDiagnostic(
        'ASTRO_GRAM_INVALID_LANGUAGE',
        `The \`language\` frontmatter key "${lang}" is not a BCP 47 language tag; write it like \`fr-FR\`.`,
        line === undefined ? { file } : { file, line, column: 1 },
      ),
    );
  }
  // A refused recipe is not loaded, so its id clashes with no one (it registers none either).
  const owner = hasError(diagnostics) || langRejected ? undefined : owners.get(id);
  const duplicate = owner !== undefined && owner !== file;
  if (duplicate) {
    const remedy = generateId
      ? 'make `generateId` return another id for one of them'
      : 'give one of them another `slug`';
    diagnostics.push(
      errorDiagnostic(
        'ASTRO_GRAM_DUPLICATE_ID',
        `The entry id "${id}" is already used by ${prefix}${owner}; ${remedy}.`,
        {
          file,
        },
      ),
    );
  }

  logDiagnostics(context, diagnostics, prefix);
  if (hasError(diagnostics) || langRejected) return { diagnostics, watched, duplicate, id: undefined };
  // Like the glob loader, an entry whose id changed leaves its previous id.
  if (previousId !== undefined && previousId !== id) context.store.delete(previousId);

  // What the rendered HTML and the data handed to the schema depend on.
  const inputDigest = context.generateDigest({
    version: LOADER_VERSION,
    // A Gram upgrade must recompile and re-render recipes whose sources did not change.
    compiler: recipe.generator,
    renderer_version: rendererPackage.version,
    lang,
    // Stored as `data.astroGram.lang` even when the recipe declares its own language.
    locale,
    renderer: JSON.stringify(options.renderer ?? {}),
    // The rendered HTML leaves these out: changing the list must re-render unchanged recipes.
    hidden_keys: CONVENTION_KEYS.join(','),
    // Resolved paths and sources: a `.gram/config.yaml` alias that matters changes them.
    dependencies: JSON.stringify(dependencies),
    // A bare file name becomes `./name` once the file exists.
    image: image.src ?? '',
  });
  const filePath = `${prefix}${file}`;

  // The schema is applied on every load: Astro keeps the store when the schema changes
  // outside the text of the content config (an imported schema, an astro-gram upgrade).
  // `filePath` lets Astro's `image()` helper resolve `data.image` relative to the recipe.
  const entryData: GramEntryData = image.src === undefined ? stored : { ...stored, image: image.src };
  // `parseData` takes `Record<string, unknown>`, which Gram's interfaces (no index signature) do not match.
  const data = await context.parseData({ id, data: entryData as unknown as Record<string, unknown>, filePath });
  // Rendering is the expensive step: an entry rendered from the same inputs keeps its HTML.
  const existing = context.store.get(id)?.rendered;
  const rendered =
    existing?.metadata?.[INPUT_DIGEST_KEY] === inputDigest
      ? existing
      : {
          html: toHTML(rendererInput(recipe), { ...options.renderer, lang }),
          metadata: { [INPUT_DIGEST_KEY]: inputDigest },
        };
  // Astro skips the write when the digest and filePath are unchanged, so a recipe whose
  // inputs and parsed data are unchanged is a no-op.
  const digest = context.generateDigest({ inputDigest, data });
  context.store.set({ id, data, filePath, digest, rendered });
  return { diagnostics, watched, duplicate, id };
}

/**
 * Whether a stored `data.image`, which Vite imports relative to the recipe, is the value the
 * current rules accept for the recipe's `image`: the accepted value itself or, for a missing
 * file, a relative path to it. A value an earlier astro-gram stored as written (a bare name Vite
 * resolves as an alias or a package) is not. A schema that drops `data.image` imports nothing.
 */
function storesImage(stored: unknown, entry: string, image: RecipeImage): boolean {
  if (stored === undefined) return true;
  if (image.diagnostic === undefined) return stored === image.src;
  return (
    typeof stored === 'string' &&
    stored.startsWith('.') &&
    image.file !== undefined &&
    resolve(dirname(entry), stored) === image.file
  );
}

function logDiagnostics(context: LoaderContext, diagnostics: readonly GramDiagnostic[], prefix: string): void {
  for (const diagnostic of diagnostics) {
    const message = formatDiagnostic(diagnostic, prefix);
    if (diagnostic.severity === 'error') context.logger.error(message);
    else if (diagnostic.severity === 'warning') context.logger.warn(message);
    else context.logger.info(message);
  }
}

/**
 * `gram check --strict` counts every diagnostic but a lint hint as an error, infos
 * included; compiler diagnostics never are hints, so all of them become errors.
 */
function asError(diagnostic: GramDiagnostic): GramDiagnostic {
  return diagnostic.severity === 'error' ? diagnostic : { ...diagnostic, severity: 'error' };
}

/**
 * The `slug` frontmatter key when set, as Astro's glob loader reads it
 * (`generateIdDefault`), else the path relative to the base directory without
 * the extension. `recipe.slug` is Gram's title slug, not an override.
 */
function recipeId(recipe: GramRecipeData, file: string): string {
  // Raw, not `recipeMetadata()`'s trimmed text: the id must stay Astro's.
  const slug = recipe.meta?.[SLUG_KEY];
  return slug ? String(slug) : file.replace(/\.gram$/, '');
}

/**
 * Why a `slug` frontmatter value cannot be an entry id, if it cannot: Astro
 * builds page paths from ids, so a slug must not climb out of its collection
 * (`..`), start at the root, or hold a backslash or a control character.
 */
function invalidSlug(slug: unknown): string | undefined {
  if (slug === undefined) return undefined;
  if (typeof slug !== 'string') return 'is a list';
  if (slug.trim() === '') return 'is empty';
  // eslint-disable-next-line no-control-regex -- matching control characters is the point
  if (/[\u0000-\u001f\u007f]/.test(slug)) return 'holds a control character';
  if (slug.includes('\\')) return 'holds a backslash';
  // Ids become URL paths: these would be decoded, or read as a query or a fragment.
  if (slug.includes('%')) return 'holds a `%`, which URLs would decode';
  if (slug.includes('?')) return 'holds a `?`, which URLs would read as a query';
  if (slug.includes('#')) return 'holds a `#`, which URLs would read as a fragment';
  // A leading, trailing or doubled `/` makes an empty segment.
  if (slug.split('/').some((segment) => segment === '' || segment === '.' || segment === '..')) {
    return 'holds an empty, `.` or `..` segment';
  }
  return undefined;
}

/**
 * Whether the renderer can take `tag` as its `lang`: `Intl` accepts it. An empty
 * tag is let through, as the renderer renders it.
 */
function isLanguageTag(tag: string): boolean {
  if (tag === '') return true;
  try {
    Intl.getCanonicalLocales(tag);
    return true;
  } catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
}

/** The error on a `locale` option the renderer would reject, located at the base directory. */
function localeErrors(locale: string | undefined): GramDiagnostic[] {
  if (locale === undefined || isLanguageTag(locale)) return [];
  return [
    errorDiagnostic(
      'ASTRO_GRAM_INVALID_LANGUAGE',
      `The \`locale\` option "${locale}" is not a BCP 47 language tag; write it like \`fr-FR\`. ` +
        'Recipes without their own `language` are not loaded.',
      { file: '' },
    ),
  ];
}

function countFiles(errors: readonly GramDiagnostic[]): string {
  const count = new Set(errors.map((d) => d.file)).size;
  return `${count} Gram file${count > 1 ? 's' : ''}`;
}
