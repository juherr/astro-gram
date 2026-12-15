// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later
//
// See LICENSE-EXCEPTIONS.md for the additional permissions
// granted under Section 7 of the GPLv3.

import { access } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import type { GramRecipeData } from './compile.ts';
import { errorDiagnostic, frontmatterLine, type GramDiagnostic } from './diagnostics.ts';
import { IMAGE_KEY, recipeMetadata } from './meta.ts';
import { openRoot, RootUnavailableError } from './confinement.ts';
import { hasHttpScheme, isHttpUrl } from './url.ts';

export interface RecipeImage {
  /** The value for `data.image`, as Astro's `image()` schema helper expects it. */
  src?: string;
  /** Absolute path of the local file it points at, whose appearance or removal must recompile the recipe. */
  file?: string;
  diagnostic?: GramDiagnostic;
}

/** Absolute paths of the directories an `image` value may lead into. */
export interface ImageDirectories {
  /** The loader's base directory: relative and bare local images stay inside it. */
  base: string;
  /** The Astro project root (`config.root`): `/…` files stay inside it. */
  root: string;
  /** The Astro public directory (`config.publicDir`), whose files `/…` may name. */
  publicDir: string;
}

/**
 * Reads the `image` frontmatter key of a compiled recipe the way Astro's
 * `image()` helper reads a content collection field: an http(s) URL or a
 * public path (`/…`) is left to Astro, any other URL scheme or a network path
 * (`//host`) is refused. Any other value must keep to the `LOCAL_IMAGE`
 * characters and may not carry a `..` segment. A path starting with `.`, or a bare value,
 * is relative to the recipe file and must exist; a bare value becomes `./value`.
 * Nothing is left to Vite to resolve as an alias or a package specifier.
 * A local file must lie inside the base directory, symbolic links resolved:
 * one leading outside it is refused, unprobed when its path already leaves it.
 * A `/…` value must name an existing file inside the Astro project (`projectImage`).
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
  if (!isSupportedImage(src)) {
    return {
      diagnostic: errorDiagnostic(
        'ASTRO_GRAM_IMAGE_UNSUPPORTED_URL',
        'The `image` frontmatter key takes a relative path, a public path (`/…`) or an http(s) URL.',
        located,
      ),
    };
  }
  if (isHttpUrl(src)) return { src };
  // Checked before any resolution or probe: these checks and Vite must read the same path.
  if (!LOCAL_IMAGE.test(src)) {
    return {
      diagnostic: errorDiagnostic(
        'ASTRO_GRAM_IMAGE_UNSUPPORTED_URL',
        `The image ${src} carries a character that a local path or a public path may not: only letters, digits, spaces and \`. _ ~ + - , ( ) & @ /\` are allowed, so no query (\`?\`), fragment (\`#\`), percent-encoding (\`%\`) or backslash (\`\\\`).`,
        located,
      ),
    };
  }
  // No image climbs (ADR 0013), whatever its form: refused before any probe, even when it would
  // lead back inside, so that every accepted value names a path at or below where it starts.
  if (src.split('/').includes('..')) {
    return {
      diagnostic: errorDiagnostic(
        'ASTRO_GRAM_IMAGE_UNSUPPORTED_URL',
        `The image ${src} carries a \`..\` segment, which no image value may: name a file at or below the recipe folder (\`./…\` or a bare path), or a file of the project from its root (\`/src/…\`).`,
        located,
      ),
    };
  }
  if (src.startsWith('/')) {
    // Vite reserves this namespace (`/@fs/`, `/@id/`, `/@vite/`…) and resolves `/@fs/<path>` as that
    // filesystem path, whatever file the project holds at that name: refused before any probe.
    if (src.split('/')[1]?.startsWith('@')) {
      return {
        diagnostic: errorDiagnostic(
          'ASTRO_GRAM_IMAGE_UNSUPPORTED_URL',
          `The image ${src} starts with a segment beginning with \`@\`, which Vite reserves (\`/@fs/\`, \`/@id/\`…): a path starting with \`/\` must name a public asset or a file of the project.`,
          located,
        ),
      };
    }
    const project = await projectImage(src, dirs);
    if (project.place === 'inside') return { src, file: project.file };
    if (project.place === 'missing') {
      return {
        diagnostic: errorDiagnostic(
          'ASTRO_GRAM_IMAGE_NOT_FOUND',
          `The image ${src} does not exist: a path starting with \`/\` must name a file of the public directory or of the Astro project.`,
          located,
        ),
      };
    }
    return {
      diagnostic: errorDiagnostic(
        'ASTRO_GRAM_IMAGE_OUTSIDE_PROJECT',
        `The image ${src} leads outside the Astro project: a path starting with \`/\` must name a public asset or a file inside the project.`,
        located,
      ),
    };
  }
  const relativePath = src.startsWith('.');

  const { base } = dirs;
  const path = resolve(dirname(entry), src);
  const outsideBase = {
    diagnostic: errorDiagnostic(
      'ASTRO_GRAM_IMAGE_OUTSIDE_BASE',
      `The image ${src} leads outside the base directory: a local image must lie inside the base directory.`,
      located,
    ),
  };
  // The adapter refuses a path leaving the base before any probe, so nothing outside it is read
  // or watched; symbolic links are resolved against the canonical base, as for recipes and
  // modules (compile.ts). A base that cannot be resolved throws a `RootUnavailableError`.
  const place = await (await openRoot(base)).locate(path, 'follow-inside');
  if (place.kind === 'outside-lexical' || place.kind === 'outside-real') return outsideBase;
  // Never deferred to Vite, which would resolve a missing bare value as an alias or a package.
  if (place.kind !== 'inside') {
    return {
      file: path,
      diagnostic: errorDiagnostic(
        'ASTRO_GRAM_IMAGE_NOT_FOUND',
        relativePath
          ? `The image ${src} does not exist; the path is relative to the recipe file.`
          : `The image ${src} does not exist; the path is relative to the recipe file, as Vite aliases and package specifiers are not supported in recipes: write \`./…\` for a file beside the recipe or \`/src/…\` for a file of the project.`,
        located,
      ),
    };
  }
  return { src: relativePath ? src : `./${src}`, file: path };
}

/**
 * Where a `/…` value leads, in the order Vite resolves it (vite 8.4.1, through
 * Astro 7.4.14's `vite-plugin-content-assets`): a file of the public directory,
 * then a file under the project root, then an absolute filesystem path. A
 * public asset inside the real public directory, or a file inside the real
 * project root, is `inside`; a public link leading out of the public directory,
 * a value climbing out of the root, a link leading out of it or an existing
 * absolute path is `outside`; anything else is `missing`, refused rather than
 * left to Astro, which fails the build on a missing image anyway. Values in
 * Vite's `/@…` namespace never get here (`recipeImage`). An `inside` place comes
 * with the file found.
 */
async function projectImage(
  src: string,
  { root, publicDir }: ImageDirectories,
): Promise<{ place: 'inside'; file: string } | { place: 'outside' | 'missing' }> {
  // Vite serves the public file first, so a link there decides on its own: no fallback to the root.
  // A project without a public directory has no public file; any other unreadable one throws.
  const publicRoot = await openRoot(publicDir).catch((error: unknown) => {
    if (error instanceof RootUnavailableError && error.reason === 'missing') return undefined;
    throw error;
  });
  const publicFile = publicRoot && (await publicRoot.locate(`.${src}`, 'follow-inside'));
  if (publicFile?.kind === 'inside') return { place: 'inside', file: publicFile.path };
  if (publicFile?.kind === 'outside-real') return { place: 'outside' };
  // Refused before any probe, like a relative path leaving the base.
  const rootFile = await (await openRoot(root)).locate(`.${src}`, 'follow-inside');
  if (rootFile.kind === 'inside') return { place: 'inside', file: rootFile.path };
  if (rootFile.kind === 'outside-lexical' || rootFile.kind === 'outside-real') return { place: 'outside' };
  return { place: (await exists(src)) ? 'outside' : 'missing' };
}

const URL_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
// The characters a local path or a public path may carry. Vite reads some others
// differently from these checks: it drops what follows `?` and turns `\` into `/`. `%` is refused as
// defence in depth: no build has shown Vite decoding it, but nothing guarantees it never will.
const LOCAL_IMAGE = /^[\p{L}\p{M}\p{N} ._~+\-,()&@/]+$/u;
// A browser reads `//host`, `/\host` and `\\host` as protocol-relative URLs.
const NETWORK_PATH = /^\\|^\/[\\/]/;
// Browsers drop them from URLs, which would hide a scheme (`java\tscript:`).
// eslint-disable-next-line no-control-regex -- matching control characters is the point
const CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/;

/**
 * Whether an `image` value is one the pages may load: an http(s) URL, a
 * public path or a relative path. Any other scheme (`data:`,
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
