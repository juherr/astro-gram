import { relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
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

      const sync = async (): Promise<GramDiagnostic[]> => {
        const files = (await glob(patterns, { cwd: baseDir, expandDirectories: false })).sort();
        const errors: GramDiagnostic[] = [];
        const seen = new Set<string>();

        for (const file of files) {
          const id = file.replace(/\.gram$/, '');
          seen.add(id);
          const diagnostics = await syncFile(context, options, { baseDir, file, id, prefix });
          errors.push(...diagnostics.filter((d) => d.severity === 'error'));
        }

        for (const id of context.store.keys()) {
          if (!seen.has(id)) context.store.delete(id);
        }
        return errors;
      };

      const errors = await sync();
      if (errors.length > 0) throw new GramLoadError(errors, prefix);

      if (!context.watcher) return;
      context.watcher.add(baseDir);
      // Any change may affect recipes that import the changed file: re-sync all,
      // and let the digests skip the entries whose sources did not change.
      let queue = Promise.resolve();
      const onChange = (path: string) => {
        if (!path.endsWith('.gram') || relative(baseDir, path).startsWith('..')) return;
        queue = queue.then(async () => {
          try {
            const reloadErrors = await sync();
            if (reloadErrors.length === 0) context.logger.info(`Reloaded Gram recipes after a change to ${toPosix(relative(root, path))}`);
          } catch (error) {
            context.logger.error(`Failed to reload Gram recipes: ${(error as Error).message}`);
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

async function syncFile(
  context: LoaderContext,
  options: GramLoaderOptions,
  { baseDir, file, id, prefix }: FileToSync,
): Promise<GramDiagnostic[]> {
  const { recipe, diagnostics, dependencies } = await compileGramFile(resolve(baseDir, file), { root: baseDir });

  for (const diagnostic of diagnostics) {
    const message = formatDiagnostic(diagnostic, prefix);
    if (diagnostic.severity === 'error') context.logger.error(message);
    else if (diagnostic.severity === 'warning') context.logger.warn(message);
    else context.logger.info(message);
  }
  if (hasError(diagnostics)) return diagnostics;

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
  if (existing?.digest === digest && existing.filePath === filePath) return diagnostics;

  const data = await context.parseData({ id, data: recipe as unknown as Record<string, unknown>, filePath });
  context.store.set({
    id,
    data,
    filePath,
    digest,
    rendered: { html: toHTML(recipe, { ...options.renderer, lang }), metadata: {} },
  });
  return diagnostics;
}

function recipeLanguage(recipe: GramRecipeData): string | undefined {
  const language = (recipe.meta as Record<string, unknown> | undefined)?.language;
  return typeof language === 'string' && language.trim() !== '' ? language.trim() : undefined;
}

function toPosix(path: string): string {
  return path.split(sep).join('/');
}
