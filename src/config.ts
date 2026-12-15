// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later
//
// See LICENSE-EXCEPTIONS.md for the additional permissions
// granted under Section 7 of the GPLv3.

import { z } from 'astro/zod';
import { parse, YAMLParseError } from 'yaml';
import { decodeUtf8, openRoot, RootUnavailableError, type ConfinedRoot } from './confinement.ts';
import { errorDiagnostic, type GramDiagnostic } from './diagnostics.ts';

/** Path of the Gram project configuration, relative to the project root. */
export const GRAM_CONFIG_FILE = '.gram/config.yaml';

/** What astro-gram reads of a Gram project's `.gram/config.yaml`. */
export interface GramProjectConfig {
  /** Named `@use` aliases (`paths: { bases: ./shared/bases }`), directories relative to the project root. */
  paths?: Record<string, string>;
  /** Why the file could not be used, located in it. */
  diagnostics: GramDiagnostic[];
}

/** Why the base directory cannot be read, without its absolute path, which diagnostics never show. */
function baseUnavailable(error: RootUnavailableError): string {
  if (error.reason === 'missing') return 'does not exist';
  if (error.reason === 'not-directory') return 'is not a directory';
  const code = (error.cause as NodeJS.ErrnoException | undefined)?.code;
  return `cannot be resolved${code === undefined ? '' : ` (${code})`}`;
}

// The `paths:` key as the Gram CLI validates it (packages/cli/src/types.ts, GramConfigFileSchema).
const ConfigSchema = z.looseObject({ paths: z.record(z.string(), z.string()).optional() });

/**
 * Reads `<projectRoot>/.gram/config.yaml` with the `yaml` package, as the Gram CLI
 * does (packages/cli/src/core/config.ts, lint-config.ts). Like the CLI's lint
 * settings, only the project's own file is read, never `~/.config/gram/config.yaml`,
 * so a build does not depend on the machine. A missing file means no aliases; an
 * unparsable or invalid one is reported instead of being silently ignored.
 */
export async function readGramConfig(projectRoot: string): Promise<GramProjectConfig> {
  let root: ConfinedRoot;
  try {
    root = await openRoot(projectRoot);
  } catch (error) {
    if (!(error instanceof RootUnavailableError)) throw error;
    // No fallback to the path as written: a base directory that cannot be resolved is reported.
    return {
      diagnostics: [
        errorDiagnostic('ASTRO_GRAM_BASE_UNAVAILABLE', `The base directory ${baseUnavailable(error)}.`, {
          file: '.',
        }),
      ],
    };
  }
  // Read from a verified handle, refused outside the root, like recipes and their modules (compile.ts).
  const read = await root.readFile(GRAM_CONFIG_FILE, 'follow-inside');
  if (read.kind === 'missing') return { diagnostics: [] };
  if (read.kind === 'outside-real' || read.kind === 'outside-after-open') {
    return {
      diagnostics: [
        errorDiagnostic(
          'ASTRO_GRAM_PATH_OUTSIDE_ROOT',
          `"${GRAM_CONFIG_FILE}" leads outside the base directory through a symbolic link: only files inside it are read.`,
          { file: GRAM_CONFIG_FILE },
        ),
      ],
    };
  }
  if (read.kind === 'not-file') {
    return { diagnostics: [invalid('The file is not a regular file (a directory, a FIFO or a device).')] };
  }
  if (read.kind !== 'read') {
    // The error code only: a system message names absolute paths.
    const code = (read.cause as NodeJS.ErrnoException | undefined)?.code ?? read.kind;
    return { diagnostics: [invalid(`The file could not be read (${code}).`)] };
  }
  const contents = decodeUtf8(read.bytes);

  let raw: unknown;
  try {
    raw = parse(contents) ?? {};
  } catch (error) {
    const position = error instanceof YAMLParseError ? error.linePos?.[0] : undefined;
    return {
      diagnostics: [
        invalid(
          // The `yaml` message ends with the position (`at line 2, column 1:`) and a code excerpt.
          `The file is not valid YAML: ${(error as Error).message.split('\n')[0]?.replace(/ at line \d+, column \d+:?$/, '')}`,
          position && { line: position.line, column: position.col },
        ),
      ],
    };
  }

  const result = ConfigSchema.safeParse(raw);
  if (!result.success) {
    return { diagnostics: [invalid(`The configuration is invalid:\n${z.prettifyError(result.error)}`)] };
  }
  return { ...(result.data.paths ? { paths: result.data.paths } : {}), diagnostics: [] };
}

function invalid(message: string, position?: { line: number; column: number }): GramDiagnostic {
  return errorDiagnostic('ASTRO_GRAM_CONFIG_INVALID', message, { file: GRAM_CONFIG_FILE, ...position });
}
