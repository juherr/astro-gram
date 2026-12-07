// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Quantity parity between a built recipe page, its structured data and the
 * compiled Gram model (issue #41).
 *
 * Every amount is read back through Gram itself: a quantity written on a page
 * or in `recipeIngredient` (`1 1/2 tasse`, `½ sachet`, `1,5 dl`, `2-3`,
 * `1 cup + 2 tbsp`) is wrapped in an ingredient (`@probe{…}`), parsed by
 * `@gram-lang/parser` and compiled by `@gram-lang/kitchen`, and the
 * resulting shopping entries are compared with the compiled model's own. The
 * comparison is then semantic (fraction, decimal comma or point, compound sum)
 * without the test formatting anything, and the model anchors both sides: an
 * amount dropped by the page and the structured data alike still fails.
 */
import { compile } from '@gram-lang/kitchen';
import { getAST } from '@gram-lang/parser';
import { JSDOM } from 'jsdom';
import type { GramRecipeData } from '../src/compile.ts';

/** A number with its unit (`min` = `max` outside a range), or a quantity Gram keeps as text (`une pincée`). */
export type Amount = { unit: string | null; min: number; max: number } | { text: string };
/** The amounts of each ingredient, by name. An ingredient without an amount maps to `[]`. */
export type Amounts = Record<string, Amount[]>;

type ShoppingItem = {
  name?: unknown;
  id?: unknown;
  qty?: unknown;
  unit?: unknown;
  range?: { min: number; max: number };
  variable_entries?: unknown[];
};

/** Rounded so that `1/3` written on a page and `0.333…` in the model compare equal. */
const round = (value: number) => Math.round(value * 1e6) / 1e6;
const byKey = (a: Amount, b: Amount) => JSON.stringify(a).localeCompare(JSON.stringify(b));
const nameOf = (item: ShoppingItem) => String(item.name ?? item.id ?? '');

function amountsOfItem(item: ShoppingItem): Amount[] {
  const amounts: Amount[] = [];
  if (typeof item.qty === 'number') {
    const { min, max } = item.range ?? { min: item.qty, max: item.qty };
    amounts.push({ unit: typeof item.unit === 'string' ? item.unit : null, min: round(min), max: round(max) });
  }
  for (const entry of item.variable_entries ?? []) amounts.push({ text: normalizeQuantity(String(entry)) });
  return amounts;
}

/** The amounts of the compiled model's shopping list: the source both sides are checked against. */
export function sourceAmounts(recipe: GramRecipeData): Amounts {
  const amounts: Amounts = {};
  for (const item of recipe.shopping_list as ShoppingItem[]) {
    (amounts[nameOf(item)] ??= []).push(...amountsOfItem(item));
  }
  for (const list of Object.values(amounts)) list.sort(byKey);
  return amounts;
}

/**
 * A displayed quantity with layout and locale typography undone: no-break and
 * narrow spaces, the renderer's word joiners (U+2060), and an en dash in a
 * range. Decimal commas stay: Gram reads them.
 */
export const normalizeQuantity = (text: string) =>
  text
    .replace(/⁠/g, '')
    .replace(/[\s  ]+/g, ' ')
    .replace(/\s*[–—]\s*/g, '-')
    .trim();

/**
 * The amounts Gram reads in quantities as written (`600 g`, `1 1/2 tasse`,
 * `2-3`), added up as Gram adds up the mentions of one ingredient.
 */
export function gramAmounts(quantities: readonly string[]): Amount[] {
  const written = quantities.map(normalizeQuantity).filter((q) => q !== '');
  if (written.length === 0) return [];
  const source = `[Probe] ${written.map((q) => `@probe{${q}}`).join(' ')}.\n`;
  const items = compile(getAST(source)).shopping_list as ShoppingItem[];
  return items.flatMap(amountsOfItem).sort(byKey);
}

/** Quantities as written, by ingredient name, read back through Gram. */
export function readAmounts(quantities: Record<string, string[]>): Amounts {
  return Object.fromEntries(Object.entries(quantities).map(([name, written]) => [name, gramAmounts(written)]));
}

/**
 * One shopping entry marked optional: its ingredient and its amounts, so that
 * the two entries of an ingredient bought in incompatible units (`60 g flour`,
 * `1 cup flour`) are told apart.
 */
export type OptionalEntry = { name: string; amounts: Amount[] };

const byEntry = (a: OptionalEntry, b: OptionalEntry) => JSON.stringify(a).localeCompare(JSON.stringify(b));
const optionalEntry = (name: string, quantity: string | null | undefined): OptionalEntry => ({
  name,
  amounts: gramAmounts(quantity ? [quantity] : []),
});
const isOptional = (usage: { modifiers?: string[] | undefined } | undefined) => usage?.modifiers?.includes('optional') === true;

/**
 * The quantity written before each `recipeIngredient` entry, by ingredient,
 * and each entry marked optional with the amounts Gram reads in its quantity
 * (none without one). An entry is `<quantity> <name>`, then ` <marker>` when
 * it is optional: only that exact suffix is taken off, so a parenthesis of
 * the name itself stays, and a marker in another language or case leaves the
 * entry unmatched. The name is the longest model name the entry ends with; an
 * entry naming no ingredient of the model is kept under its own text.
 */
export function jsonLdIngredients(
  recipeIngredient: readonly string[],
  names: readonly string[],
  optionalMarker: string,
): { quantities: Record<string, string[]>; optional: OptionalEntry[] } {
  const quantities: Record<string, string[]> = {};
  const optional: OptionalEntry[] = [];
  for (const published of recipeIngredient) {
    const marked = published.endsWith(` ${optionalMarker}`);
    const entry = marked ? published.slice(0, -optionalMarker.length - 1) : published;
    const name = names.filter((n) => entry === n || entry.endsWith(` ${n}`)).sort((a, b) => b.length - a.length)[0];
    const quantity = name !== undefined && entry !== name ? entry.slice(0, -name.length) : undefined;
    const list = (quantities[name ?? published] ??= []);
    if (quantity !== undefined) list.push(quantity);
    if (marked) optional.push(optionalEntry(name ?? published, quantity));
  }
  return { quantities, optional: optional.sort(byEntry) };
}

/**
 * The shopping entries the compiled model makes optional, with their
 * amounts: every mention an entry adds up (its `_usageIds`, resolved against
 * the usages of every section and module) is marked `@?`. Not the entry's own
 * `modifiers`, the union of its mentions; not every mention of the
 * ingredient either, since an ingredient bought in incompatible units has one
 * entry per unit, each adding up its own mentions. An entry without
 * `_usageIds` (a composite) or with an unknown one is required.
 */
export function sourceOptionalEntries(recipe: GramRecipeData): OptionalEntry[] {
  const usages = new Map(recipe.sections.flatMap((section) => section.ingredients ?? []).map((usage) => [usage._usageId, usage]));
  return (recipe.shopping_list as (ShoppingItem & { _usageIds?: string[] })[])
    .filter((item) => {
      const mentions = (item._usageIds ?? []).map((id) => usages.get(id));
      return mentions.length > 0 && mentions.every(isOptional);
    })
    .map((item) => ({ name: nameOf(item), amounts: amountsOfItem(item).sort(byKey) }))
    .sort(byEntry);
}

/**
 * The ingredients the per-section native lists make optional, at their own
 * granularity: a section's row groups the section's mentions of one
 * ingredient with one preparation (whatever their units), and is optional
 * when each of them is marked `@?`; an ingredient is listed when each of its
 * rows, in every section and module, is optional. Compare with
 * `visibleOptional`.
 */
export function sourceOptional(recipe: GramRecipeData): string[] {
  const rows = new Map<string, boolean>();
  for (const section of recipe.sections) {
    const mentions = new Map<string, NonNullable<typeof section.ingredients>>();
    for (const usage of section.ingredients ?? []) {
      const key = JSON.stringify([usage.id, usage.preparation ?? null]);
      mentions.set(key, [...(mentions.get(key) ?? []), usage]);
    }
    for (const group of mentions.values()) {
      const id = String(group[0]!.id ?? '');
      const name = String(recipe.registry?.ingredients?.[id]?.name ?? group[0]!.name ?? id);
      rows.set(name, (rows.get(name) ?? true) && group.every(isOptional));
    }
  }
  return [...rows].filter(([, optional]) => optional).map(([name]) => name).sort();
}

/**
 * Where a page lists ingredients with their amounts:
 * - `renderer`: the shopping list of `@gram-lang/renderer` (`<GramRecipe>`,
 *   `render(entry)`), totals for the whole recipe;
 * - `native`: every `GramIngredients` list of the page, its rows added up
 *   per ingredient (per-section lists sum to the recipe's totals).
 */
export type ListKind = 'renderer' | 'native';

/** The quantities a reader sees next to each ingredient name, read from the DOM. */
export function visibleQuantities(html: string, kind: ListKind, scope = ''): Record<string, string[]> {
  const document = new JSDOM(html).window.document;
  const quantities: Record<string, string[]> = {};
  const add = (name: string, quantity: string | null | undefined) => {
    const list = (quantities[normalizeQuantity(name)] ??= []);
    if (quantity) list.push(quantity);
  };
  if (kind === 'renderer') {
    // An ingredient bought in incompatible units (Gram's `multiUnit` entries)
    // is a `list-item-group` row nesting one row per unit: only those count.
    for (const row of document.querySelectorAll(`${scope} .shopping-list li.kit-ingredient:not(.list-item-group)`)) {
      add(row.querySelector('.kit-name')?.textContent ?? '', row.querySelector('.kit-qty')?.textContent);
    }
  } else {
    // References to another recipe (`&sauce{}`) are not shopping entries.
    for (const name of document.querySelectorAll(
      `${scope} .astro-gram-ingredient:not(.astro-gram-ingredient-reference) .astro-gram-ingredient-name`,
    )) {
      const before = name.previousElementSibling;
      add(name.textContent ?? '', before?.matches('.astro-gram-ingredient-quantity') ? before.textContent : undefined);
    }
  }
  return quantities;
}

/**
 * The rows of the recipe-wide native list (`GramIngredients group="recipe"`,
 * one row per shopping entry) that carry the optional marker, with the
 * amounts Gram reads in their quantity. Compare with `sourceOptionalEntries`.
 */
export function visibleOptionalEntries(html: string, scope: string): OptionalEntry[] {
  const document = new JSDOM(html).window.document;
  return [...document.querySelectorAll(`${scope} .astro-gram-ingredient:not(.astro-gram-ingredient-reference)`)]
    .filter((row) => row.querySelector('.astro-gram-ingredient-optional') !== null)
    .map((row) => {
      const name = row.querySelector('.astro-gram-ingredient-name');
      const before = name?.previousElementSibling;
      const quantity = before?.matches('.astro-gram-ingredient-quantity') ? before.textContent : undefined;
      return optionalEntry(normalizeQuantity(name?.textContent ?? ''), quantity);
    })
    .sort(byEntry);
}

/**
 * The ingredients the per-section native lists mark optional
 * (`GramIngredients`): those whose every row carries the optional marker.
 * The renderer's shopping list shows no marker. Compare with `sourceOptional`.
 */
export function visibleOptional(html: string, scope = ''): string[] {
  const document = new JSDOM(html).window.document;
  const rows = new Map<string, boolean[]>();
  for (const row of document.querySelectorAll(`${scope} .astro-gram-ingredient:not(.astro-gram-ingredient-reference)`)) {
    const name = normalizeQuantity(row.querySelector('.astro-gram-ingredient-name')?.textContent ?? '');
    rows.set(name, [...(rows.get(name) ?? []), row.querySelector('.astro-gram-ingredient-optional') !== null]);
  }
  return [...rows].filter(([, marks]) => marks.every(Boolean)).map(([name]) => name).sort();
}

/**
 * The renderer's lists show no count: an amount without a unit (`œufs`, not
 * `3 œufs`) is left out of its shopping list, and shown in the steps only.
 * The native components and the structured data keep it.
 */
export const withoutCounts = (amounts: Amounts): Amounts =>
  Object.fromEntries(
    Object.entries(amounts).map(([name, list]) => [name, list.filter((amount) => 'text' in amount || amount.unit !== null)]),
  );
