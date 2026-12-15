// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later
//
// See LICENSE-EXCEPTIONS.md for the additional permissions
// granted under Section 7 of the GPLv3.

import { isAbsolute, resolve, sep } from 'node:path';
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
import { decodeUtf8, openRoot } from './confinement.ts';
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

/** The adapter's refusals of a path whose canonical path is, or became, outside the root. */
const OUTSIDE: ReadonlySet<string> = new Set(['outside-lexical', 'outside-real', 'outside-after-open']);
/** The adapter's refusals of a path it could not check: neither missing nor outside. */
const UNVERIFIABLE: ReadonlySet<string> = new Set([
  'loop',
  'invalid',
  'unreadable',
  'identity-changed',
  'link-refused',
]);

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
  // Gram confines `@use` paths lexically; symbolic links are resolved by the confinement adapter,
  // against the canonical root. A root that cannot be resolved throws a `RootUnavailableError`.
  const confined = await openRoot(root);
  /** Files refused because their real path lies outside the root. */
  const outside = new Set<string>();
  /** Files refused because they are not regular files (a directory, a FIFO). */
  const notFiles = new Set<string>();
  /** Files that could not be checked (a link loop, a permission…), with the error code. */
  const unverifiable = new Map<string, string | undefined>();
  // Gram looks the `@alias/` of the recipe text up as `paths[alias]`: with no prototype,
  // `@toString/` is undeclared instead of resolving to `Object.prototype.toString` (#112).
  const paths = options.paths && Object.assign(Object.create(null) as Record<string, string>, options.paths);

  const host: ModuleHost = {
    resolve: (specifier, fromUri) => resolveProjectPath(specifier, fromUri, root, paths),
    read: async (uri) => {
      requested.add(uri);
      const read = await confined.readFile(uri, 'follow-inside');
      if (read.kind !== 'read') {
        if (OUTSIDE.has(read.kind)) outside.add(uri);
        if (read.kind === 'not-file') notFiles.add(uri);
        if (UNVERIFIABLE.has(read.kind)) unverifiable.set(uri, (read.cause as NodeJS.ErrnoException | undefined)?.code);
        throw new Error(`${uri} cannot be read (${read.kind})`, { cause: read.cause });
      }
      const source = decodeUtf8(read.bytes);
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
      if (target !== undefined && notFiles.has(target)) {
        if (reported.has(target)) return [];
        reported.add(target);
        const message = `"${toRelative(target)}" is not a regular file (a directory, a FIFO or a device): only regular files are read.`;
        return [{ ...diagnostic, severity: 'error', code: 'ASTRO_GRAM_PATH_NOT_FILE', message }];
      }
      if (target !== undefined && unverifiable.has(target)) {
        if (reported.has(target)) return [];
        reported.add(target);
        // The error code only: a system message names absolute paths.
        const code = unverifiable.get(target);
        const message = `"${toRelative(target)}" could not be checked${code === undefined ? '' : ` (${code})`}: only files whose place in the base directory is verified are read.`;
        return [{ ...diagnostic, severity: 'error', code: 'ASTRO_GRAM_PATH_UNREADABLE', message }];
      }
      return [{ ...diagnostic, message: relativizeMessage(warning.message, root) }];
    },
  );

  const entrySource = sources.get(entry);
  const blockOffset = frontmatterBlockOffset(entrySource);
  if (blockOffset !== undefined && Object.keys(recipe.meta ?? {}).length === 0 && !hasError(diagnostics)) {
    diagnostics.push({
      severity: 'warning',
      code: 'ASTRO_GRAM_FRONTMATTER_IGNORED',
      message:
        blockOffset === bomLength(entrySource ?? '')
          ? 'The frontmatter block was ignored: Gram only reads flat `key: value` lines, without comments or indentation.'
          : 'The frontmatter block was ignored: Gram only reads it at the very start of the file, before any blank line or comment.',
      file: toRelative(entry),
      line: locate(entrySource ?? '', blockOffset).line,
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

// What Gram's grammar lets stand before content: blanks (`sp`), line breaks (`nl`),
// `//` line comments and `/* */` block comments (`@gram-lang/parser`, `grammarContent`).
const LEADING_TRIVIA = /[ \t]+|\r\n|\n|\r|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//y;
// The `---` lines of `Frontmatter = "---" nl KeyValue* "---" (nl | end)`, blanks (`sp`)
// allowed around `---` as in any syntactic rule of Gram's grammar.
const FRONTMATTER_OPENER = /---[ \t]*(?:\r\n|\n|\r)/y;
const FRONTMATTER_CLOSER = /^[ \t]*---[ \t]*$/m;

/**
 * The offset of a block of `---` lines that opens the source, or follows only blank
 * lines and comments. Gram reads a frontmatter block only at offset 0 (gram#400): this
 * finds the block it would have dropped, for the warning. Not a parse: the lines between
 * the `---` lines are not read.
 */
function frontmatterBlockOffset(source: string | undefined): number | undefined {
  if (source === undefined) return undefined;
  const start = bomLength(source);
  const trivia = new RegExp(LEADING_TRIVIA);
  trivia.lastIndex = start;
  let offset = start;
  while (trivia.exec(source)) offset = trivia.lastIndex;
  const atLineStart = offset === start || source[offset - 1] === '\n' || source[offset - 1] === '\r';
  return atLineStart && isFrontmatterBlock(source, offset) ? offset : undefined;
}

/** `Recipe = bom? Frontmatter? …`: the length of the byte order mark opening `source`, if any. */
function bomLength(source: string): number {
  return source.startsWith('\uFEFF') ? 1 : 0;
}

/** Whether `source` holds, from `offset`, an opening `---` line and a later closing one. */
function isFrontmatterBlock(source: string, offset: number): boolean {
  const opener = new RegExp(FRONTMATTER_OPENER);
  opener.lastIndex = offset;
  return opener.test(source) && FRONTMATTER_CLOSER.test(source.slice(opener.lastIndex));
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
  return message.replace(pattern, (_, tail: string | undefined) =>
    tail === undefined ? '.' : tail.split(sep).join('/'),
  );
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
  // A generic walk over the model's JSON: an `object` cannot be indexed or written by key.
  const record = value as Record<string, unknown>;
  for (const [key, child] of Object.entries(record)) {
    if (key === 'uri' && typeof child === 'string') record[key] = toRelative(child);
    else relativizeUris(child, toRelative);
  }
}
