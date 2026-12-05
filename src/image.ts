import { access } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import type { GramRecipeData } from './compile.ts';
import { errorDiagnostic, type GramDiagnostic } from './diagnostics.ts';
import { IMAGE_KEY, recipeMetadata } from './meta.ts';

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
 *
 * @param entry Absolute path of the recipe file.
 * @param file Its path relative to the loader's base directory, for diagnostics.
 * @param source Its source, to locate the key.
 */
export async function recipeImage(
  recipe: GramRecipeData,
  entry: string,
  file: string,
  source: string | undefined,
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
  if (HTTP_URL.test(src) || src.startsWith('/')) return { src };

  const path = resolve(dirname(entry), src);
  if (src.startsWith('.')) {
    if (await exists(path)) return { src, file: path };
    return {
      file: path,
      diagnostic: errorDiagnostic(
        'ASTRO_GRAM_IMAGE_NOT_FOUND',
        `The image ${src} does not exist; the path is relative to the recipe file.`,
        located,
      ),
    };
  }
  return (await exists(path)) ? { src: `./${src}`, file: path } : { src };
}

const HTTP_URL = /^https?:\/\//i;
const URL_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
// A browser reads `//host`, `/\host` and `\\host` as protocol-relative URLs.
const NETWORK_PATH = /^\\|^\/[\\/]/;
// Browsers drop them from URLs, which would hide a scheme (`java\tscript:`).
const CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/;

/**
 * Whether an `image` value is one the pages may load: an http(s) URL, a
 * public path, a relative path or a Vite alias. Any other scheme (`data:`,
 * `javascript:`, `file:`…) and network paths are refused.
 */
function isSupportedImage(src: string): boolean {
  if (CONTROL_CHARACTER.test(src)) return false;
  if (HTTP_URL.test(src)) return true;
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

/** The 1-based line of a key in the leading frontmatter block, if found. */
function frontmatterLine(source: string | undefined, key: string): number | undefined {
  const lines = source?.split('\n') ?? [];
  if (lines[0]?.trim() !== '---') return undefined;
  for (let i = 1; i < lines.length && lines[i]?.trim() !== '---'; i += 1) {
    if (new RegExp(`^${key}\\s*:`).test(lines[i] ?? '')) return i + 1;
  }
  return undefined;
}
