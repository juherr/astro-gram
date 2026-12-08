// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later
//
// See LICENSE-EXCEPTIONS.md for the additional permissions
// granted under Section 7 of the GPLv3.

import { access, realpath } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import type { GramRecipeData } from './compile.ts';
import { errorDiagnostic, frontmatterLine, type GramDiagnostic } from './diagnostics.ts';
import { IMAGE_KEY, recipeMetadata } from './meta.ts';
import { isInside } from './paths.ts';
import { hasHttpScheme, isHttpUrl } from './url.ts';

export interface RecipeImage {
  /** The value for `data.image`, as Astro's `image()` schema helper expects it. */
  src?: string;
  /** Absolute path of the local file it points at, whose appearance or removal must recompile the recipe. */
  file?: string;
  diagnostic?: GramDiagnostic;
}

/**
 * Reads the `image` frontmatter key of a compiled recipe the way Astro's
 * `image()` helper reads a content collection field: an http(s) URL or a
 * public path (`/…`) is left to Astro, any other URL scheme or a network path
 * (`//host`) is refused; a path starting with `.` is relative to the
 * recipe file and must exist; a bare file name that exists next to the recipe
 * becomes `./name`, any other bare value is left to Astro as a Vite alias.
 * A local file must lie inside the base directory, symbolic links resolved:
 * one leading outside it is refused, unprobed when its path already leaves it.
 *
 * @param entry Absolute path of the recipe file.
 * @param file Its path relative to the loader's base directory, for diagnostics.
 * @param source Its source, to locate the key.
 * @param base The loader's base directory, which local images may not leave.
 */
export async function recipeImage(
  recipe: GramRecipeData,
  entry: string,
  file: string,
  source: string | undefined,
  base: string,
): Promise<RecipeImage> {
  const meta = recipeMetadata(recipe);
  const line = frontmatterLine(source, IMAGE_KEY);
  const located = line === undefined ? { file } : { file, line, column: 1 };
  if (meta.issues.some((issue) => issue.key === IMAGE_KEY)) {
    return {
      diagnostic: errorDiagnostic(
        'ASTRO_GRAM_IMAGE_INVALID',
        'The `image` frontmatter key takes one path or URL, not a list.',
        located,
      ),
    };
  }
  const src = meta.image;
  if (src === undefined) return {};
  if (!isSupportedImage(src)) {
    return {
      diagnostic: errorDiagnostic(
        'ASTRO_GRAM_IMAGE_UNSUPPORTED_URL',
        'The `image` frontmatter key takes a relative path, an alias, a public path (`/…`) or an http(s) URL.',
        located,
      ),
    };
  }
  if (isHttpUrl(src) || src.startsWith('/')) return { src };

  const path = resolve(dirname(entry), src);
  const outsideBase = {
    diagnostic: errorDiagnostic(
      'ASTRO_GRAM_IMAGE_OUTSIDE_BASE',
      `The image ${src} leads outside the base directory: a local image must lie inside the base directory.`,
      located,
    ),
  };
  // Refused before any probe, so nothing outside the base is read or watched.
  if (!isInside(resolve(base), path)) return outsideBase;
  const relativePath = src.startsWith('.');
  if (!(await exists(path))) {
    if (!relativePath) return { src };
    return {
      file: path,
      diagnostic: errorDiagnostic(
        'ASTRO_GRAM_IMAGE_NOT_FOUND',
        `The image ${src} does not exist; the path is relative to the recipe file.`,
        located,
      ),
    };
  }
  // Symbolic links are only resolved here, against the real base, as for recipes and modules (compile.ts).
  const realBase = await realpath(base).catch(() => base);
  if (!isInside(realBase, await realpath(path))) return outsideBase;
  return { src: relativePath ? src : `./${src}`, file: path };
}

const URL_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
// A browser reads `//host`, `/\host` and `\\host` as protocol-relative URLs.
const NETWORK_PATH = /^\\|^\/[\\/]/;
// Browsers drop them from URLs, which would hide a scheme (`java\tscript:`).
// eslint-disable-next-line no-control-regex -- matching control characters is the point
const CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/;

/**
 * Whether an `image` value is one the pages may load: an http(s) URL, a
 * public path, a relative path or a Vite alias. Any other scheme (`data:`,
 * `javascript:`, `file:`…) and network paths are refused.
 */
function isSupportedImage(src: string): boolean {
  if (CONTROL_CHARACTER.test(src)) return false;
  // A malformed http(s) URL (`https://`, a space in the host) is refused, not left to Astro.
  if (hasHttpScheme(src)) return isHttpUrl(src);
  return !URL_SCHEME.test(src) && !NETWORK_PATH.test(src);
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}
