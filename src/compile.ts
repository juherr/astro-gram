import { readFile, realpath } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { compile, type Warning } from '@gram-lang/kitchen';
import {
  composeRecipe,
  finalizeComposed,
  loadModuleGraph,
  warningSeverityOf,
  type ComposedCompilationResult,
  type ModuleGraph,
  type ModuleHost,
} from '@gram-lang/modules';
import { resolveProjectPath } from '@gram-lang/modules/node';
import { locate, type GramDiagnostic } from './diagnostics.ts';
import { comparePaths, toPosixRelative } from './paths.ts';

/**
 * The compiled recipe as stored in a content collection: the official
 * `@gram-lang/kitchen` model, unchanged except that file URIs are made
 * relative to the loader's base directory. The loader adds `astroGram`, a
 * reserved field next to the model.
 */
export type GramRecipeData = ComposedCompilationResult & { astroGram?: AstroGramData };

/** What the loader stores next to the compiled model, under `data.astroGram`. */
export interface AstroGramData {
  /**
   * The loader's default language (its `locale` option, else `en`), for a
   * recipe without a `language` key. It is not the recipe's language: JSON-LD
   * never publishes it.
   */
  lang: string;
  /**
   * The entry id (relative, POSIX), from which the components build their
   * default HTML ids. Absent from data compiled outside the loader.
   */
  id?: string;
}

export interface CompileGramFileOptions {
  /**
   * Absolute directory that confines `@use` imports and anchors `@/` specifiers.
   * Paths in diagnostics and in the compiled model are made relative to it.
   */
  root: string;
  /**
   * Named `@use` aliases (`@bases/x.gram`), directories relative to `root`: the
   * `paths:` map of the project's `.gram/config.yaml`.
   */
  paths?: Readonly<Record<string, string>> | undefined;
}

export interface GramSourceFile {
  /** POSIX path relative to `root`. */
  path: string;
  source: string;
}

export interface CompiledGramFile {
  recipe: GramRecipeData;
  /** Every diagnostic of the entry file and of its imports, errors first. */
  diagnostics: GramDiagnostic[];
  /** The entry file's own source, unless it could not be read. */
  source: string | undefined;
  /** The entry file and every module it imports, sorted by path. */
  dependencies: GramSourceFile[];
  /**
   * POSIX paths, relative to `root`, of imported files that could not be read
   * (missing or unreadable), sorted. A watcher recompiles the importer once they appear.
   */
  missing: string[];
}

const SEVERITY_ORDER = { error: 0, warning: 1, info: 2 } as const;

/**
 * Compiles one `.gram` file with the official Gram pipeline (the same one as
 * `gram build`): module graph, composition, compilation. Parse errors do not
 * throw: they come back as diagnostics, as Gram reports them.
 */
export async function compileGramFile(filePath: string, options: CompileGramFileOptions): Promise<CompiledGramFile> {
  const root = resolve(options.root);
  const entry = resolve(filePath);
  const sources = new Map<string, string>();
  const requested = new Set<string>();
  const toRelative = (uri: string): string => (isAbsolute(uri) ? toPosixRelative(root, uri) : uri);
  // Gram confines `@use` paths lexically; symbolic links are only resolved here, against the real root.
  const realRoot = await realpath(root).catch(() => root);
  /** Files refused because their real path lies outside the root. */
  const outside = new Set<string>();

  const host: ModuleHost = {
    resolve: (specifier, fromUri) => resolveProjectPath(specifier, fromUri, root, options.paths),
    read: async (uri) => {
      requested.add(uri);
      const real = await realpath(uri);
      if (!isInside(realRoot, real)) {
        outside.add(uri);
        throw new Error(`${uri} is outside the base directory`);
      }
      const source = await readFile(real, 'utf-8');
      sources.set(uri, source);
      return source;
    },
  };

  const graph = await loadModuleGraph(entry, host);
  const composed = composeRecipe(graph, { db: {} });
  const recipe = finalizeComposed(compile(composed.ast), composed);

  const reported = new Set<string>();
  const diagnostics = dedupe([...graph.diagnostics, ...composed.warnings, ...recipe.warnings]).flatMap(
    (warning): GramDiagnostic[] => {
      const diagnostic = toDiagnostic(warning, entry, sources, toRelative);
      // A failed read becomes MODULE_NOT_FOUND at the `@use` (from the module graph, then
      // again from the compiler): one refusal replaces them.
      const target = warning.code === 'MODULE_NOT_FOUND' ? importedUri(graph, warning, entry) : undefined;
      if (target !== undefined && outside.has(target)) {
        if (reported.has(target)) return [];
        reported.add(target);
        const message = `"${toRelative(target)}" leads outside the base directory through a symbolic link: only files inside it are read.`;
        return [{ ...diagnostic, severity: 'error', code: 'ASTRO_GRAM_PATH_OUTSIDE_ROOT', message }];
      }
      return [{ ...diagnostic, message: relativizeMessage(warning.message, root) }];
    },
  );

  const entrySource = sources.get(entry);
  if (entrySource?.startsWith('---') && Object.keys(recipe.meta ?? {}).length === 0 && !hasError(diagnostics)) {
    diagnostics.push({
      severity: 'warning',
      code: 'ASTRO_GRAM_FRONTMATTER_IGNORED',
      message:
        'The frontmatter block was ignored: Gram only reads flat `key: value` lines, without comments or indentation.',
      file: toRelative(entry),
      line: 1,
      column: 1,
    });
  }

  relativizeUris(recipe, toRelative);
  diagnostics.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);

  const dependencies = [...sources]
    .map(([uri, source]) => ({ path: toRelative(uri), source }))
    .sort((a, b) => comparePaths(a.path, b.path));
  const missing = [...requested]
    .filter((uri) => !sources.has(uri))
    .map(toRelative)
    .sort(comparePaths);

  return { recipe, diagnostics, source: entrySource, dependencies, missing };
}

export function hasError(diagnostics: readonly GramDiagnostic[]): boolean {
  return diagnostics.some((d) => d.severity === 'error');
}

function dedupe(warnings: readonly Warning[]): Warning[] {
  const seen = new Set<string>();
  return warnings.filter((w) => {
    const key = JSON.stringify([w.code, w.message, w.loc?.start, w.loc?.uri ?? w.uri]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function toDiagnostic(
  warning: Warning,
  entry: string,
  sources: ReadonlyMap<string, string>,
  toRelative: (uri: string) => string,
): GramDiagnostic {
  const uri = warning.loc?.uri ?? warning.uri ?? entry;
  const source = sources.get(uri);
  const position = source !== undefined && warning.loc ? locate(source, warning.loc.start) : {};
  return {
    severity: warningSeverityOf(warning.code),
    code: warning.code,
    message: warning.message,
    file: toRelative(uri),
    ...position,
  };
}

/** Whether `path` is `root` or lies under it. Both must be real (symbolic links resolved) paths. */
function isInside(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/**
 * The file a MODULE_NOT_FOUND warning is about: the import declared at its
 * location, or the entry file when it has none (the entry could not be read).
 */
function importedUri(graph: ModuleGraph, warning: Warning, entry: string): string | undefined {
  const loc = warning.loc;
  if (loc === undefined) return entry;
  return graph.modules.get(loc.uri ?? entry)?.imports.find((i) => i.decl.loc?.start === loc.start)?.uri;
}

/**
 * Rewrites the base directory's absolute path, as Gram writes it into some
 * messages (a module cycle's chain, an import resolving outside the root),
 * to root-relative POSIX paths, the root itself becoming `.`.
 */
function relativizeMessage(message: string, root: string): string {
  // A path under the root, or the root itself when no path character follows it (`/base` in `/base-2` is not it).
  const pattern = new RegExp(`${escapeRegExp(root)}(?:${escapeRegExp(sep)}([^\\s"'()]+)|(?![^\\s"'().,;:]))`, 'g');
  return message.replace(pattern, (_, tail: string | undefined) => (tail === undefined ? '.' : tail.split(sep).join('/')));
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Rewrites every `uri` property Gram records (modules, section badges, warnings)
 * relative to the base directory, so build-machine paths never reach the
 * content store or the generated pages.
 */
function relativizeUris(value: unknown, toRelative: (uri: string) => string): void {
  if (Array.isArray(value)) {
    for (const item of value) relativizeUris(item, toRelative);
    return;
  }
  if (value === null || typeof value !== 'object') return;
  const record = value as Record<string, unknown>;
  for (const [key, child] of Object.entries(record)) {
    if (key === 'uri' && typeof child === 'string') record[key] = toRelative(child);
    else relativizeUris(child, toRelative);
  }
}
