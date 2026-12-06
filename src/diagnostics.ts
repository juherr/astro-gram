// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later
//
// See LICENSE-EXCEPTIONS.md for the additional permissions
// granted under Section 7 of the GPLv3.

import type { WarningSeverity } from '@gram-lang/kitchen';

/** A Gram diagnostic located in a source file, ready to be shown to an author. */
export interface GramDiagnostic {
  severity: WarningSeverity;
  /** Gram warning code (e.g. `MODULE_PARSE_ERROR`), or an `ASTRO_GRAM_*` code of this package. */
  code: string;
  message: string;
  /** POSIX path of the file the diagnostic points at, relative to the loader's base directory. */
  file: string;
  /** 1-based line, when Gram reported a location. */
  line?: number;
  /** 1-based column, when Gram reported a location. */
  column?: number;
}

/** Where a diagnostic points: a file, and a position in it when known. */
export type DiagnosticLocation = Pick<GramDiagnostic, 'file' | 'line' | 'column'>;

/** An error diagnostic raised by this package (an `ASTRO_GRAM_*` code). */
export function errorDiagnostic(code: string, message: string, location: DiagnosticLocation): GramDiagnostic {
  return { severity: 'error', code, message, ...location };
}

/** Converts a character offset into a 1-based line and column. */
export function locate(source: string, offset: number): { line: number; column: number } {
  const before = source.slice(0, Math.max(0, Math.min(offset, source.length)));
  const lines = before.split('\n');
  return { line: lines.length, column: (lines.at(-1)?.length ?? 0) + 1 };
}

/** The 1-based line of a key in the leading frontmatter block, if found. */
export function frontmatterLine(source: string | undefined, key: string): number | undefined {
  const lines = source?.split('\n') ?? [];
  if (lines[0]?.trim() !== '---') return undefined;
  for (let i = 1; i < lines.length && lines[i]?.trim() !== '---'; i += 1) {
    if (new RegExp(`^${key}\\s*:`).test(lines[i] ?? '')) return i + 1;
  }
  return undefined;
}

/** Formats a diagnostic as `file:line:column severity CODE: message`. */
export function formatDiagnostic(diagnostic: GramDiagnostic, baseLabel = ''): string {
  const position = diagnostic.line === undefined ? '' : `:${diagnostic.line}:${diagnostic.column ?? 1}`;
  return `${baseLabel}${diagnostic.file}${position} ${diagnostic.severity} ${diagnostic.code}: ${diagnostic.message}`;
}

/** Thrown when one or more recipes cannot be compiled. Its message lists every error. */
export class GramLoadError extends Error {
  readonly diagnostics: readonly GramDiagnostic[];

  constructor(diagnostics: readonly GramDiagnostic[], baseLabel = '') {
    const files = new Set(diagnostics.map((d) => d.file)).size;
    super(
      `${files} Gram file${files > 1 ? 's' : ''} could not be compiled:\n` +
        diagnostics.map((d) => `  ${formatDiagnostic(d, baseLabel)}`).join('\n'),
    );
    this.name = 'GramLoadError';
    this.diagnostics = diagnostics;
  }
}

/**
 * Thrown when an official Gram function fails on a compiled recipe a
 * component reads, which an incompatible Gram release would cause. The
 * original error is its `cause`.
 */
export class GramRenderError extends Error {
  readonly code = 'ASTRO_GRAM_RENDER_ERROR';
  /** The recipe's title, else its Gram slug: the compiled model carries no source path. */
  readonly recipe: string;
  /** The official Gram function that threw. */
  readonly gramFunction: string;

  constructor(recipe: string, gramFunction: string, cause: unknown) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    super(`ASTRO_GRAM_RENDER_ERROR: ${gramFunction} failed on recipe "${recipe}": ${reason}`, { cause });
    this.name = 'GramRenderError';
    this.recipe = recipe;
    this.gramFunction = gramFunction;
  }
}
