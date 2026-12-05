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
 * `image()` helper reads a content collection field: a URL (`://`) or an
 * absolute path is left to Astro; a path starting with `.` is relative to the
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
  if (src.includes('://') || src.startsWith('/')) return { src };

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
