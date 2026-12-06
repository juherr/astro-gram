// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later
//
// See LICENSE-EXCEPTIONS.md for the additional permissions
// granted under Section 7 of the GPLv3.

import type { GramRecipeData } from './compile.ts';
import { DURATION_KEYS, IMAGE_ALT_KEY, IMAGE_KEY, PUBLISHED_KEY, SLUG_KEY, UPDATED_KEY } from './meta.ts';

/**
 * The frontmatter keys of astro-gram's own conventions. Gram does not know
 * them, so `@gram-lang/renderer` would print each one in the byline
 * (`image_alt: …`); astro-gram reads them itself (`recipeMetadata()`, the
 * entry id), they are not text for the reader.
 */
export const CONVENTION_KEYS: readonly string[] = [
  IMAGE_KEY,
  IMAGE_ALT_KEY,
  ...Object.values(DURATION_KEYS),
  SLUG_KEY,
  PUBLISHED_KEY,
  UPDATED_KEY,
];

/**
 * The recipe as it is handed to `toHTML()`: a shallow copy whose `meta`
 * leaves out `CONVENTION_KEYS`. The recipe itself is left unchanged.
 */
export function rendererInput(recipe: GramRecipeData): GramRecipeData {
  if (!recipe.meta) return recipe;
  const meta = Object.fromEntries(Object.entries(recipe.meta).filter(([key]) => !CONVENTION_KEYS.includes(key)));
  return { ...recipe, meta };
}
