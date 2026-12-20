// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later
//
// See LICENSE-EXCEPTIONS.md for the additional permissions
// granted under Section 7 of the GPLv3.

import { resolveImageValue, type AstroDirectories, type ImageResolution } from './astro-paths.ts';
import type { GramRecipeData } from './compile.ts';
import { errorDiagnostic, frontmatterLine, type DiagnosticLocation, type GramDiagnostic } from './diagnostics.ts';
import { IMAGE_KEY, recipeMetadata } from './meta.ts';

export interface RecipeImage {
  /** The value for `data.image`, as Astro's `image()` schema helper expects it. */
  src?: string;
  /** Absolute path of the local file it points at, whose appearance or removal must recompile the recipe. */
  file?: string;
  diagnostic?: GramDiagnostic;
}

/** Absolute paths of the directories an `image` value may lead into (`astro-paths.ts`). */
export type ImageDirectories = AstroDirectories;

/**
 * Reads the `image` frontmatter key of a compiled recipe and resolves it with the Astro-aware
 * path library (`resolveImageValue` in `astro-paths.ts`, ADR-0017), which holds the rules: an
 * http(s) URL is left to Astro, a `/…` value names a file of the public directory or the project,
 * any other value a file inside the base directory, never an alias or a package specifier. This
 * function reads the frontmatter and maps each refusal to its `ASTRO_GRAM_IMAGE_*` diagnostic,
 * located at the key.
 *
 * @param entry Absolute path of the recipe file.
 * @param file Its path relative to the loader's base directory, for diagnostics.
 * @param source Its source, to locate the key.
 * @param dirs The directories local images may not leave.
 */
export async function recipeImage(
  recipe: GramRecipeData,
  entry: string,
  file: string,
  source: string | undefined,
  dirs: ImageDirectories,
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
  const image = await resolveImageValue(src, entry, dirs);
  if (image.kind === 'remote') return { src: image.src };
  if (image.kind === 'local') return { src: image.src, file: image.file };
  const diagnostic = imageDiagnostic(src, image, located);
  return image.file === undefined ? { diagnostic } : { file: image.file, diagnostic };
}

/** The `ASTRO_GRAM_*` diagnostic of a refused image value. */
function imageDiagnostic(
  src: string,
  { reason, form, code }: Extract<ImageResolution, { kind: 'refused' }>,
  located: DiagnosticLocation,
): GramDiagnostic {
  switch (reason) {
    case 'unsupported-url':
      return errorDiagnostic(
        'ASTRO_GRAM_IMAGE_UNSUPPORTED_URL',
        'The `image` frontmatter key takes a relative path, a public path (`/…`) or an http(s) URL.',
        located,
      );
    case 'unsupported-character':
      return errorDiagnostic(
        'ASTRO_GRAM_IMAGE_UNSUPPORTED_URL',
        `The image ${src} carries a character that a local path or a public path may not: only letters, digits, spaces and \`. _ ~ + - , ( ) & @ /\` are allowed, so no query (\`?\`), fragment (\`#\`), percent-encoding (\`%\`) or backslash (\`\\\`).`,
        located,
      );
    case 'parent-segment':
      return errorDiagnostic(
        'ASTRO_GRAM_IMAGE_UNSUPPORTED_URL',
        `The image ${src} carries a \`..\` segment, which no image value may: name a file at or below the recipe folder (\`./…\` or a bare path), or a file of the project from its root (\`/src/…\`).`,
        located,
      );
    case 'vite-namespace':
      return errorDiagnostic(
        'ASTRO_GRAM_IMAGE_UNSUPPORTED_URL',
        `The image ${src} starts with a segment beginning with \`@\`, which Vite reserves (\`/@fs/\`, \`/@id/\`…): a path starting with \`/\` must name a public asset or a file of the project.`,
        located,
      );
    case 'outside-project':
      return errorDiagnostic(
        'ASTRO_GRAM_IMAGE_OUTSIDE_PROJECT',
        `The image ${src} leads outside the Astro project: a path starting with \`/\` must name a public asset or a file inside the project.`,
        located,
      );
    case 'outside-base':
      return errorDiagnostic(
        'ASTRO_GRAM_IMAGE_OUTSIDE_BASE',
        `The image ${src} leads outside the base directory: a local image must lie inside the base directory.`,
        located,
      );
    case 'not-file':
      return errorDiagnostic(
        'ASTRO_GRAM_IMAGE_NOT_FILE',
        `The image ${src} is not a regular file (a directory, a FIFO or a device): an image must be a file.`,
        located,
      );
    case 'unreadable':
      // Only the error code is shown, never the system message, which names absolute paths.
      return errorDiagnostic(
        'ASTRO_GRAM_IMAGE_UNREADABLE',
        `The image ${src} could not be checked${code === undefined ? '' : ` (${code})`}: it is refused rather than looked up elsewhere.`,
        located,
      );
    case 'not-found':
      return errorDiagnostic(
        'ASTRO_GRAM_IMAGE_NOT_FOUND',
        form === 'public'
          ? `The image ${src} does not exist: a path starting with \`/\` must name a file of the public directory or of the Astro project.`
          : form === 'relative'
            ? `The image ${src} does not exist; the path is relative to the recipe file.`
            : `The image ${src} does not exist; the path is relative to the recipe file, as Vite aliases and package specifiers are not supported in recipes: write \`./…\` for a file beside the recipe or \`/src/…\` for a file of the project.`,
        located,
      );
  }
}
