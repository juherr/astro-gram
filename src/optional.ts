// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later
//
// See LICENSE-EXCEPTIONS.md for the additional permissions
// granted under Section 7 of the GPLv3.

/**
 * When an ingredient entry is optional: one rule shared by the native
 * components and the structured data. Gram sets a shopping entry's own
 * `modifiers` to the union of its mentions, so one `@?` mention would mark a
 * required ingredient optional (#75); the entry is read through its mentions
 * instead.
 */

import type { Usage } from '@gram-lang/kitchen';
import type { GramRecipeData } from './compile.ts';

type Mention = { modifiers?: string[] | undefined } | undefined;
type ShoppingEntry = GramRecipeData['shopping_list'][number];

/**
 * Optional when there is at least one mention and every one is marked `@?`.
 * A mention that could not be resolved (`undefined`) makes the entry required.
 */
export function everyMentionOptional(mentions: readonly Mention[]): boolean {
  return mentions.length > 0 && mentions.every((mention) => mention?.modifiers?.includes('optional') === true);
}

/** Every top-level ingredient mention of the recipe, by its `_usageId` (unique across `@use` modules). */
export function usagesById(recipe: Pick<GramRecipeData, 'sections'>): ReadonlyMap<string | undefined, Usage> {
  return new Map(
    recipe.sections.flatMap((section) => section.ingredients ?? []).map((usage) => [usage._usageId, usage]),
  );
}

/**
 * The mentions a shopping entry adds up, from its `_usageIds`: an unknown id
 * gives `undefined`, an entry without ids (a composite) none.
 */
export function entryMentions(
  item: ShoppingEntry,
  usages: ReadonlyMap<string | undefined, Usage>,
): (Usage | undefined)[] {
  const ids = '_usageIds' in item ? item._usageIds : undefined;
  return (ids ?? []).map((id) => usages.get(id));
}
