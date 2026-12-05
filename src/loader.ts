import { isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildReverseDependencyIndex, transitiveDependents, type DependencyEdge } from '@gram-lang/modules';
import { toHTML, type RendererOptions } from '@gram-lang/renderer';
import rendererPackage from '@gram-lang/renderer/package.json' with { type: 'json' };
import type { ImageMetadata } from 'astro';
import type { Loader, LoaderContext } from 'astro/loaders';
import { z } from 'astro/zod';
import { glob } from 'tinyglobby';
import { compileGramFile, hasError, type GramRecipeData } from './compile.ts';
import { GRAM_CONFIG_FILE, readGramConfig, type GramProjectConfig } from './config.ts';
import { formatDiagnostic, GramLoadError, type GramDiagnostic } from './diagnostics.ts';
import { recipeImage } from './image.ts';

export type { GramRecipeData } from './compile.ts';
export type { GramDiagnostic } from './diagnostics.ts';
export { GramLoadError } from './diagnostics.ts';
export { IMAGE_KEY } from './image.ts';

/**
 * An entry's `data`: the official compiled model, plus `image`, the `image`
 * frontmatter key of the recipe. `meta.image` keeps the value as written.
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
  return z
    .looseObject({ image: image().optional() })
    .transform((data) => data as unknown as GramEntryData<ImageMetadata | string>);
}

/** Files and folders whose name starts with `_` are modules to import, not recipes. */
export const DEFAULT_PATTERN: readonly string[] = ['**/*.gram', '!**/_*.gram', '!**/_*/**'];

export interface GramLoaderOptions {
  /** Directory holding the `.gram` files, relative to the project root. It also confines `@use` imports. */
  base: string;
  /** Glob pattern(s) relative to `base`. Defaults to every `.gram` file outside `_`-prefixed files and folders. */
  pattern?: string | readonly string[];
  /** Language of the rendered UI strings when a recipe has no `language` frontmatter key. Defaults to `en`. */
  locale?: string;
  /** Options passed to the official renderer (`@gram-lang/renderer`) for the stored HTML. */
  renderer?: Omit<RendererOptions, 'lang'>;
  /**
   * Treats every warning and info diagnostic as an error, like `gram check --strict`:
   * `astro build` fails, `astro dev` logs it and skips the recipe. Defaults to `false`.
   */
  failOnWarning?: boolean;
}

// '2': entries gained `data.image`.
const LOADER_VERSION = '2';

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
      const baseDir = resolve(root, options.base);
      const baseLabel = toPosix(relative(root, baseDir));
      const prefix = baseLabel === '' ? '' : `${baseLabel}/`;

      /** Per recipe file (relative to `baseDir`): every file its last compilation read or tried to read. */
      const dependencies = new Map<string, ReadonlySet<string>>();
      /** Per recipe file: the id its entry is stored under, once it compiled. */
      const ids = new Map<string, string>();
      /** Recipe files refused because another file holds their id: retried on every dev reload. */
      const duplicates = new Set<string>();

      /** The project's `.gram/config.yaml`: `base` is the Gram project root, as `gram` run from it sees it. */
      let config: GramProjectConfig = { diagnostics: [] };
      const readConfig = async (): Promise<GramDiagnostic[]> => {
        config = await readGramConfig(baseDir);
        logDiagnostics(context, config.diagnostics, prefix);
        return config.diagnostics;
      };

      const listRecipes = async (): Promise<Set<string>> =>
        new Set(await glob(patterns, { cwd: baseDir, expandDirectories: false }));

      const compileRecipes = async (files: Iterable<string>): Promise<GramDiagnostic[]> => {
        const errors: GramDiagnostic[] = [];
        for (const file of [...files].sort()) {
          const result = await syncFile(context, options, { baseDir, file, prefix, ids, config });
          dependencies.set(file, result.watched);
          if (result.duplicate) duplicates.add(file);
          else duplicates.delete(file);
          errors.push(...result.diagnostics.filter((d) => d.severity === 'error'));
        }
        return errors;
      };

      /**
       * Deletes the entries of recipes whose file is gone, and the entries a recipe
       * left behind under a previous id; forgets what was known about gone files.
       * A recipe that never compiled keeps the entry stored for its file, if any.
       */
      const removeStale = (recipes: ReadonlySet<string>) => {
        for (const known of [dependencies, ids]) {
          for (const file of known.keys()) {
            if (!recipes.has(file)) known.delete(file);
          }
        }
        for (const file of duplicates) {
          if (!recipes.has(file)) duplicates.delete(file);
        }
        const files = new Map([...recipes].map((file) => [`${prefix}${file}`, file]));
        for (const id of context.store.keys()) {
          const filePath = context.store.get(id)?.filePath;
          const file = filePath === undefined ? undefined : files.get(filePath);
          if (file === undefined || (ids.has(file) && ids.get(file) !== id)) context.store.delete(id);
        }
      };

      const configErrors = await readConfig();
      const recipes = await listRecipes();
      const errors = [...configErrors, ...(await compileRecipes(recipes))];
      removeStale(recipes);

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
      // A change recompiles the changed recipe and every recipe that (transitively)
      // imports or shows the changed file, or every recipe when `.gram/config.yaml`
      // changed; the queue serialises the reloads.
      let queue = Promise.resolve();
      const onChange = (path: string) => {
        const file = toPosix(relative(baseDir, path));
        const isConfig = file === GRAM_CONFIG_FILE;
        const isDependency = [...dependencies.values()].some((files) => files.has(file));
        if (!isConfig && !isDependency && (!file.endsWith('.gram') || file.startsWith('../') || isAbsolute(file))) return;
        const label = toPosix(relative(root, path));
        queue = queue.then(async () => {
          try {
            const configErrors = isConfig ? await readConfig() : [];
            const current = await listRecipes();
            const index = buildReverseDependencyIndex(dependencyEdges(dependencies));
            const affected = isConfig
              ? new Set(current)
              : new Set([...transitiveDependents(index, file), ...duplicates].filter((f) => current.has(f)));
            if (current.has(file)) affected.add(file);
            removeStale(current);
            const reloadErrors = [...configErrors, ...(await compileRecipes(affected))];
            if (reloadErrors.length === 0) context.logger.info(`Reloaded Gram recipes after a change to ${label}`);
            else context.logger.warn(`${countFiles(reloadErrors)} could not be reloaded after a change to ${label}`);
          } catch (error) {
            context.logger.error(`Failed to reload Gram recipes after a change to ${label}: ${(error as Error).message}`);
          }
        });
      };
      context.watcher.on('change', onChange);
      context.watcher.on('add', onChange);
      context.watcher.on('unlink', onChange);
    },
  };
}

interface FileToSync {
  baseDir: string;
  file: string;
  prefix: string;
  /** The id of every recipe file stored so far, updated when this one is stored. */
  ids: Map<string, string>;
  config: GramProjectConfig;
}

interface SyncedFile {
  diagnostics: GramDiagnostic[];
  /** Paths, relative to the base directory, whose change must recompile this file. */
  watched: ReadonlySet<string>;
  /** Whether the recipe was refused because another file holds its id. */
  duplicate: boolean;
}

/**
 * Compiles one recipe and stores it. An invalid recipe logs its located errors
 * and leaves the store untouched: like Astro's glob loader, a failed reload keeps
 * the last valid version of the entry.
 */
async function syncFile(
  context: LoaderContext,
  options: GramLoaderOptions,
  { baseDir, file, prefix, ids, config }: FileToSync,
): Promise<SyncedFile> {
  const entry = resolve(baseDir, file);
  const compiled = await compileGramFile(entry, { root: baseDir, paths: config.paths });
  const { recipe, dependencies, missing } = compiled;
  const diagnostics = options.failOnWarning ? compiled.diagnostics.map(asError) : compiled.diagnostics;
  // The image's bytes are Astro's: the entry stores its path, `image()` imports it through Vite.
  // Its appearance or removal decides whether the recipe is valid, so it is watched.
  const image = recipeImage(recipe, entry, file, dependencies.find((d) => d.path === file)?.source);
  if (image.diagnostic) diagnostics.push(image.diagnostic);
  const result = {
    diagnostics,
    watched: new Set([
      file,
      ...dependencies.map((d) => d.path),
      ...missing,
      ...(image.file ? [toPosix(relative(baseDir, image.file))] : []),
    ]),
    duplicate: false,
  };

  const id = recipeId(recipe, file);
  const owner = hasError(diagnostics)
    ? undefined
    : [...ids].find(([other, otherId]) => otherId === id && other !== file)?.[0];
  if (owner !== undefined) {
    result.duplicate = true;
    diagnostics.push({
      severity: 'error',
      code: 'ASTRO_GRAM_DUPLICATE_ID',
      message: `The entry id "${id}" is already used by ${prefix}${owner}; give one of them another \`slug\`.`,
      file,
    });
  }

  logDiagnostics(context, diagnostics, prefix);
  if (hasError(diagnostics)) return result;

  // Like the glob loader, an entry whose id changed leaves its previous id.
  const previous = ids.get(file);
  if (previous !== undefined && previous !== id) context.store.delete(previous);
  ids.set(file, id);

  const lang = recipeLanguage(recipe) ?? options.locale ?? 'en';
  const digest = context.generateDigest({
    version: LOADER_VERSION,
    // A Gram upgrade must recompile and re-render recipes whose sources did not change.
    compiler: recipe.generator,
    renderer_version: rendererPackage.version,
    lang,
    renderer: JSON.stringify(options.renderer ?? {}),
    dependencies: JSON.stringify(dependencies),
    // Its `paths:` aliases decide what `@use` resolves to.
    gram_config: config.contents ?? '',
    // A bare file name becomes `./name` once the file exists.
    image: image.src ?? '',
  });
  const filePath = `${prefix}${file}`;
  const existing = context.store.get(id);
  if (existing?.digest === digest && existing.filePath === filePath) return result;

  // `filePath` lets Astro's `image()` helper resolve `data.image` relative to the recipe.
  const entryData: GramEntryData = image.src === undefined ? recipe : { ...recipe, image: image.src };
  const data = await context.parseData({ id, data: entryData as unknown as Record<string, unknown>, filePath });
  context.store.set({
    id,
    data,
    filePath,
    digest,
    rendered: { html: toHTML(recipe, { ...options.renderer, lang }), metadata: {} },
  });
  return result;
}

function logDiagnostics(context: LoaderContext, diagnostics: readonly GramDiagnostic[], prefix: string): void {
  for (const diagnostic of diagnostics) {
    const message = formatDiagnostic(diagnostic, prefix);
    if (diagnostic.severity === 'error') context.logger.error(message);
    else if (diagnostic.severity === 'warning') context.logger.warn(message);
    else context.logger.info(message);
  }
}

/** One edge per recipe and file it reads; the sets already hold the transitive imports. */
function* dependencyEdges(dependencies: ReadonlyMap<string, ReadonlySet<string>>): Generator<DependencyEdge> {
  for (const [from, files] of dependencies) {
    for (const to of files) {
      if (to !== from) yield { from, to };
    }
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
  const slug = (recipe.meta as Record<string, unknown> | undefined)?.slug;
  return slug ? String(slug) : file.replace(/\.gram$/, '');
}

function countFiles(errors: readonly GramDiagnostic[]): string {
  const count = new Set(errors.map((d) => d.file)).size;
  return `${count} Gram file${count > 1 ? 's' : ''}`;
}

function recipeLanguage(recipe: GramRecipeData): string | undefined {
  const language = (recipe.meta as Record<string, unknown> | undefined)?.language;
  return typeof language === 'string' && language.trim() !== '' ? language.trim() : undefined;
}

function toPosix(path: string): string {
  return path.split(sep).join('/');
}
