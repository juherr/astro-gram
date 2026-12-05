import { isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildReverseDependencyIndex, transitiveDependents, type DependencyEdge } from '@gram-lang/modules';
import { toHTML, type RendererOptions } from '@gram-lang/renderer';
import rendererPackage from '@gram-lang/renderer/package.json' with { type: 'json' };
import type { Loader, LoaderContext } from 'astro/loaders';
import { z } from 'astro/zod';
import { glob } from 'tinyglobby';
import { compileGramFile, hasError, type GramRecipeData } from './compile.ts';
import { formatDiagnostic, GramLoadError, type GramDiagnostic } from './diagnostics.ts';

export type { GramRecipeData } from './compile.ts';
export type { GramDiagnostic } from './diagnostics.ts';
export { GramLoadError } from './diagnostics.ts';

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

const LOADER_VERSION = '1';

/**
 * An Astro content loader for Gram recipes. Each `.gram` file becomes an entry
 * whose `data` is the official compiled model and whose rendered content is
 * the official HTML view, available through `render(entry)`.
 */
export function gramLoader(options: GramLoaderOptions): Loader {
  const patterns = typeof options.pattern === 'string' ? [options.pattern] : [...(options.pattern ?? DEFAULT_PATTERN)];

  return {
    name: 'astro-gram',
    schema: z.custom<GramRecipeData>((value) => typeof value === 'object' && value !== null),
    load: async (context) => {
      const root = fileURLToPath(context.config.root);
      const baseDir = resolve(root, options.base);
      const baseLabel = toPosix(relative(root, baseDir));
      const prefix = baseLabel === '' ? '' : `${baseLabel}/`;

      /** Per recipe file (relative to `baseDir`): every file its last compilation read or tried to read. */
      const dependencies = new Map<string, ReadonlySet<string>>();

      const listRecipes = async (): Promise<Set<string>> =>
        new Set(await glob(patterns, { cwd: baseDir, expandDirectories: false }));

      const compileRecipes = async (files: Iterable<string>): Promise<GramDiagnostic[]> => {
        const errors: GramDiagnostic[] = [];
        for (const file of [...files].sort()) {
          const result = await syncFile(context, options, { baseDir, file, id: toId(file), prefix });
          dependencies.set(file, result.watched);
          errors.push(...result.diagnostics.filter((d) => d.severity === 'error'));
        }
        return errors;
      };

      /** Deletes the entries, and forgets the dependencies, of recipes whose file is gone. */
      const removeStale = (recipes: ReadonlySet<string>) => {
        const ids = new Set([...recipes].map(toId));
        for (const id of context.store.keys()) {
          if (!ids.has(id)) context.store.delete(id);
        }
        for (const file of dependencies.keys()) {
          if (!recipes.has(file)) dependencies.delete(file);
        }
      };

      const recipes = await listRecipes();
      const errors = await compileRecipes(recipes);
      removeStale(recipes);

      // `watcher` is only set by `astro dev`: a build or a sync fails on any invalid
      // recipe, the dev server logs the located errors (above) and keeps running.
      if (!context.watcher) {
        if (errors.length > 0) throw new GramLoadError(errors, prefix);
        return;
      }
      if (errors.length > 0) {
        context.logger.warn(`${countRecipes(errors)} could not be compiled and will be loaded once fixed`);
      }

      context.watcher.add(baseDir);
      // A change recompiles the changed recipe and every recipe that (transitively)
      // imports the changed file; the queue serialises the reloads.
      let queue = Promise.resolve();
      const onChange = (path: string) => {
        const file = toPosix(relative(baseDir, path));
        if (!file.endsWith('.gram') || file.startsWith('../') || isAbsolute(file)) return;
        const label = toPosix(relative(root, path));
        queue = queue.then(async () => {
          try {
            const current = await listRecipes();
            const index = buildReverseDependencyIndex(dependencyEdges(dependencies));
            const affected = new Set([...transitiveDependents(index, file)].filter((f) => current.has(f)));
            if (current.has(file)) affected.add(file);
            removeStale(current);
            const reloadErrors = await compileRecipes(affected);
            if (reloadErrors.length === 0) context.logger.info(`Reloaded Gram recipes after a change to ${label}`);
            else context.logger.warn(`${countRecipes(reloadErrors)} could not be reloaded after a change to ${label}`);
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
  id: string;
  prefix: string;
}

interface SyncedFile {
  diagnostics: GramDiagnostic[];
  /** Paths, relative to the base directory, whose change must recompile this file. */
  watched: ReadonlySet<string>;
}

/**
 * Compiles one recipe and stores it. An invalid recipe logs its located errors
 * and leaves the store untouched: like Astro's glob loader, a failed reload keeps
 * the last valid version of the entry.
 */
async function syncFile(
  context: LoaderContext,
  options: GramLoaderOptions,
  { baseDir, file, id, prefix }: FileToSync,
): Promise<SyncedFile> {
  const compiled = await compileGramFile(resolve(baseDir, file), { root: baseDir });
  const { recipe, dependencies, missing } = compiled;
  const diagnostics = options.failOnWarning ? compiled.diagnostics.map(asError) : compiled.diagnostics;
  const result = { diagnostics, watched: new Set([file, ...dependencies.map((d) => d.path), ...missing]) };

  for (const diagnostic of diagnostics) {
    const message = formatDiagnostic(diagnostic, prefix);
    if (diagnostic.severity === 'error') context.logger.error(message);
    else if (diagnostic.severity === 'warning') context.logger.warn(message);
    else context.logger.info(message);
  }
  if (hasError(diagnostics)) return result;

  const lang = recipeLanguage(recipe) ?? options.locale ?? 'en';
  const digest = context.generateDigest({
    version: LOADER_VERSION,
    // A Gram upgrade must recompile and re-render recipes whose sources did not change.
    compiler: recipe.generator,
    renderer_version: rendererPackage.version,
    lang,
    renderer: JSON.stringify(options.renderer ?? {}),
    dependencies: JSON.stringify(dependencies),
  });
  const filePath = `${prefix}${file}`;
  const existing = context.store.get(id);
  if (existing?.digest === digest && existing.filePath === filePath) return result;

  const data = await context.parseData({ id, data: recipe as unknown as Record<string, unknown>, filePath });
  context.store.set({
    id,
    data,
    filePath,
    digest,
    rendered: { html: toHTML(recipe, { ...options.renderer, lang }), metadata: {} },
  });
  return result;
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

function toId(file: string): string {
  return file.replace(/\.gram$/, '');
}

function countRecipes(errors: readonly GramDiagnostic[]): string {
  const count = new Set(errors.map((d) => d.file)).size;
  return `${count} Gram recipe${count > 1 ? 's' : ''}`;
}

function recipeLanguage(recipe: GramRecipeData): string | undefined {
  const language = (recipe.meta as Record<string, unknown> | undefined)?.language;
  return typeof language === 'string' && language.trim() !== '' ? language.trim() : undefined;
}

function toPosix(path: string): string {
  return path.split(sep).join('/');
}
