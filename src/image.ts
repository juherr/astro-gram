import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { GramRecipeData } from './compile.ts';
import type { GramDiagnostic } from './diagnostics.ts';

/**
 * astro-gram application convention, not a Gram key: the frontmatter key an
 * author writes the recipe photo in, as a path relative to the `.gram` file
 * (`image: ./crepes.jpg`) or a remote URL. Gram keeps it as an unknown key.
 */
export const IMAGE_KEY = 'image';

export interface RecipeImage {
  /** The value for `data.image`, as Astro's `image()` schema helper expects it. */
  src?: string;
  /** Absolute path of the local file it points at, whose appearance or removal must recompile the recipe. */
  file?: string;
  diagnostic?: GramDiagnostic;
}

/**
 * Reads the `image` frontmatter key of a compiled recipe the way Astro's
 * `image()` helper reads a content collection field: a URL (`://`) or an
 * absolute path is left to Astro; a path starting with `.` is relative to the
 * recipe file and must exist; a bare file name that exists next to the recipe
 * becomes `./name`, any other bare value is left to Astro as a Vite alias.
 *
 * @param entry Absolute path of the recipe file.
 * @param file Its path relative to the loader's base directory, for diagnostics.
 * @param source Its source, to locate the key.
 */
export function recipeImage(recipe: GramRecipeData, entry: string, file: string, source: string | undefined): RecipeImage {
  const value = (recipe.meta as Record<string, unknown> | undefined)?.[IMAGE_KEY];
  if (value === undefined) return {};
  const line = frontmatterLine(source, IMAGE_KEY);
  const located = line === undefined ? { file } : { file, line, column: 1 };
  if (typeof value !== 'string') {
    return {
      diagnostic: {
        severity: 'error',
        code: 'ASTRO_GRAM_IMAGE_INVALID',
        message: 'The `image` frontmatter key takes one path or URL, not a list.',
        ...located,
      },
    };
  }
  const src = value.trim();
  if (src === '' || src.includes('://') || src.startsWith('/')) return src === '' ? {} : { src };

  const path = resolve(dirname(entry), src);
  if (src.startsWith('.')) {
    if (existsSync(path)) return { src, file: path };
    return {
      file: path,
      diagnostic: {
        severity: 'error',
        code: 'ASTRO_GRAM_IMAGE_NOT_FOUND',
        message: `The image ${src} does not exist; the path is relative to the recipe file.`,
        ...located,
      },
    };
  }
  return existsSync(path) ? { src: `./${src}`, file: path } : { src };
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
