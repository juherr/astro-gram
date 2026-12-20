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

const isAlternative = (item: { type?: unknown }) => item.type === 'alternative';

/**
 * The amounts of the compiled model's shopping list: the source both sides are
 * checked against. Alternatives are left out: each is one group of options
 * (`sourceAlternatives`), never an ingredient of its own.
 */
export function sourceAmounts(recipe: GramRecipeData): Amounts {
  const amounts: Amounts = {};
  for (const item of recipe.shopping_list as (ShoppingItem & { type?: unknown })[]) {
    if (isAlternative(item)) continue;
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
    .replace(/[\s\u00a0\u202f]+/g, ' ')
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
 * One alternative (`@butter{20 g}|@margarine{20 g}`): its options in order,
 * each with its own amounts and optional marker. A group is never two
 * entries: `20 g butter or 20 g margarine` is not `20 g butter` and
 * `20 g margarine`.
 */
export type AlternativeGroup = { options: { name: string; amounts: Amount[]; optional: boolean }[] };

type AlternativeOption = {
  id?: unknown;
  qty?: unknown;
  unit?: unknown;
  range?: { min: number; max: number };
  modifiers?: string[];
};

/**
 * An option's amounts from its own compiled fields: a number (with its
 * range), a fraction (`{ value }`), or a quantity kept as text. Any other
 * shape fails, so that the oracle never drops an amount it cannot read.
 */
function optionAmounts(option: AlternativeOption): Amount[] {
  const { qty } = option;
  if (qty === undefined || qty === null || qty === '') return [];
  const unit = typeof option.unit === 'string' ? option.unit : null;
  if (typeof qty === 'number') {
    const { min, max } = option.range ?? { min: qty, max: qty };
    return [{ unit, min: round(min), max: round(max) }];
  }
  if (typeof qty === 'object' && typeof (qty as { value?: unknown }).value === 'number' && option.range === undefined) {
    const value = round((qty as { value: number }).value);
    return [{ unit, min: value, max: value }];
  }
  if (typeof qty === 'string') return [{ text: normalizeQuantity(qty) }];
  throw new Error(`Unexpected alternative option quantity: ${JSON.stringify(option)}`);
}

/**
 * The alternatives of the compiled model, in shopping-list order: each
 * shopping entry `{ type: 'alternative', options }`, an option named after
 * the registry, with its amounts and its `@?` marker. Alternatives are never
 * added up, so each authored group is one entry.
 */
export function sourceAlternatives(recipe: GramRecipeData): AlternativeGroup[] {
  const names = recipe.registry?.ingredients ?? {};
  return (recipe.shopping_list as { type?: unknown; options?: unknown }[]).filter(isAlternative).map((item) => ({
    options: (item.options as AlternativeOption[]).map((option) => {
      const id = String(option.id ?? '');
      return {
        name: String(names[id]?.name ?? id),
        amounts: optionAmounts(option).sort(byKey),
        optional: isOptional(option),
      };
    }),
  }));
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Reads a published alternative (`20 g butter or 20 g margarine (optional)`)
 * as the group whose option names it gives, in order: the entry must be
 * `[<quantity> ]<name>[ <marker>]` for each name, joined with ` <or> `. The
 * names anchor the reading, so a name holding the conjunction
 * (`salt or pepper flakes`) is not split. Returns `undefined` when the entry
 * does not have that shape.
 */
function readAlternative(
  published: string,
  names: readonly string[],
  or: string,
  marker: string,
): AlternativeGroup | undefined {
  const option = (name: string) => `(?:(.+?) )?${escapeRegExp(name)}( ${escapeRegExp(marker)})?`;
  const match = new RegExp(`^${names.map(option).join(` ${escapeRegExp(or)} `)}$`).exec(published);
  if (match === null) return undefined;
  return {
    options: names.map((name, i) => {
      const quantity = match[2 * i + 1];
      return { name, amounts: gramAmounts(quantity ? [quantity] : []), optional: match[2 * i + 2] !== undefined };
    }),
  };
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
const isOptional = (usage: { modifiers?: string[] | undefined } | undefined) =>
  usage?.modifiers?.includes('optional') === true;

/**
 * The quantity written before each `recipeIngredient` entry, by ingredient,
 * and each entry marked optional with the amounts Gram reads in its quantity
 * (none without one). An entry is `<quantity> <name>`, then ` <marker>` when
 * it is optional: only that exact suffix is taken off, so a parenthesis of
 * the name itself stays, and a marker in another language or case leaves the
 * entry unmatched. The name is the longest model name the entry ends with; an
 * entry naming no ingredient of the model is kept under its own text.
 *
 * An entry is first read as one of the model's alternatives (`groups`, each
 * its option names in order, joined with the localized `or`): the first
 * group not yet read that it matches (`readAlternative`) takes it, and it is
 * left out of `quantities` and `optional`. Never split on the conjunction:
 * a name may hold it.
 */
export function jsonLdIngredients(
  recipeIngredient: readonly string[],
  names: readonly string[],
  optionalMarker: string,
  groups: readonly (readonly string[])[] = [],
  or = '',
): { quantities: Record<string, string[]>; optional: OptionalEntry[]; alternatives: AlternativeGroup[] } {
  const quantities: Record<string, string[]> = {};
  const optional: OptionalEntry[] = [];
  const alternatives: AlternativeGroup[] = [];
  const unread = [...groups];
  for (const published of recipeIngredient) {
    const index = unread.findIndex((group) => readAlternative(published, group, or, optionalMarker) !== undefined);
    if (index !== -1) {
      alternatives.push(readAlternative(published, unread[index]!, or, optionalMarker)!);
      unread.splice(index, 1);
      continue;
    }
    const marked = published.endsWith(` ${optionalMarker}`);
    const entry = marked ? published.slice(0, -optionalMarker.length - 1) : published;
    const name = names.filter((n) => entry === n || entry.endsWith(` ${n}`)).sort((a, b) => b.length - a.length)[0];
    const quantity = name !== undefined && entry !== name ? entry.slice(0, -name.length) : undefined;
    const list = (quantities[name ?? published] ??= []);
    if (quantity !== undefined) list.push(quantity);
    if (marked) optional.push(optionalEntry(name ?? published, quantity));
  }
  return { quantities, optional: optional.sort(byEntry), alternatives };
}

/**
 * The shopping entries whose mentions are all optional, with their amounts:
 * every mention an entry adds up (its `usageIds`, resolved against the usages
 * of every section and module) is marked `@?`. Worked out from the mentions on
 * purpose, not read from the entry's `modifiers`, so that the pages, which show
 * Gram's own flag (#151), are checked against the source; not every mention of
 * the ingredient either, since an ingredient bought in incompatible units has
 * one entry per unit, each adding up its own mentions. An entry without
 * `usageIds` (a composite) or with an unknown one is required.
 */
export function sourceOptionalEntries(recipe: GramRecipeData): OptionalEntry[] {
  const usages = new Map(
    recipe.sections.flatMap((section) => section.ingredients ?? []).map((usage) => [usage.usageId, usage]),
  );
  return (recipe.shopping_list as (ShoppingItem & { usageIds?: string[] })[])
    .filter((item) => {
      const mentions = (item.usageIds ?? []).map((id) => usages.get(id));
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
 * `visibleOptional`. An alternative is a row of its own, whose options'
 * markers the group comparison covers (`sourceAlternatives`).
 */
export function sourceOptional(recipe: GramRecipeData): string[] {
  const rows = new Map<string, boolean>();
  for (const section of recipe.sections) {
    const mentions = new Map<string, NonNullable<typeof section.ingredients>>();
    for (const usage of section.ingredients ?? []) {
      if (isAlternative(usage)) continue;
      const key = JSON.stringify([usage.id, usage.preparation ?? null]);
      mentions.set(key, [...(mentions.get(key) ?? []), usage]);
    }
    for (const group of mentions.values()) {
      const id = String(group[0]!.id ?? '');
      const name = String(recipe.registry?.ingredients?.[id]?.name ?? group[0]!.name ?? id);
      rows.set(name, (rows.get(name) ?? true) && group.every(isOptional));
    }
  }
  return [...rows]
    .filter(([, optional]) => optional)
    .map(([name]) => name)
    .sort();
}

/**
 * Where a page lists ingredients with their amounts:
 * - `renderer`: the shopping list of `@gram-lang/renderer` (`<GramRecipe>`,
 *   `render(entry)`), totals for the whole recipe;
 * - `native`: every `GramIngredients` list of the page, its rows added up
 *   per ingredient (per-section lists sum to the recipe's totals).
 */
export type ListKind = 'renderer' | 'native';

/** The native rows of one ingredient: neither a reference to another recipe nor an alternative. */
const nativeEntries =
  '.astro-gram-ingredient:not(.astro-gram-ingredient-reference):not(.astro-gram-ingredient-alternative)';

/**
 * The alternatives a list shows, in DOM order, each option with the amounts
 * Gram reads in its quantity:
 * - `native`: an `.astro-gram-ingredient-alternative` row, its options
 *   separated by `.astro-gram-ingredient-or`, each with its quantity, name
 *   and optional marker;
 * - `renderer`: a shopping row holding an `.alt-group`, one `.ingredient`
 *   (`data-name`, `.quantity`) per option. The renderer shows no optional
 *   marker there, so `optional` is always `false`: compare names and amounts
 *   only. Its `.kit-qty` column repeats the first option's quantity and is
 *   not read.
 */
export function visibleAlternatives(html: string, kind: ListKind, scope = ''): AlternativeGroup[] {
  const document = new JSDOM(html).window.document;
  if (kind === 'renderer') {
    return [...document.querySelectorAll(`${scope} .shopping-list li.kit-ingredient .alt-group`)].map((group) => ({
      options: [...group.querySelectorAll(':scope > .ingredient')].map((option) => {
        const quantity = option.querySelector('.quantity')?.textContent;
        return {
          name: normalizeQuantity(option.getAttribute('data-name') ?? ''),
          amounts: gramAmounts(quantity ? [quantity] : []),
          optional: false,
        };
      }),
    }));
  }
  return [...document.querySelectorAll(`${scope} .astro-gram-ingredient-alternative`)].map((row) => {
    const segments: Element[][] = [[]];
    for (const child of row.children) {
      if (child.matches('.astro-gram-ingredient-or')) segments.push([]);
      else segments.at(-1)!.push(child);
    }
    return {
      options: segments.map((segment) => {
        const find = (selector: string) => segment.find((element) => element.matches(selector));
        const quantity = find('.astro-gram-ingredient-quantity')?.textContent;
        return {
          name: normalizeQuantity(find('.astro-gram-ingredient-name')?.textContent ?? ''),
          amounts: gramAmounts(quantity ? [quantity] : []),
          optional: find('.astro-gram-ingredient-optional') !== undefined,
        };
      }),
    };
  });
}

/**
 * The rows of the renderer shopping list that stand for one shopping entry.
 * An ingredient bought in incompatible units (Gram's `multiUnit` entries) is a
 * `list-item-group` row nesting one row per unit: only those count. An
 * alternative is a row holding an `.alt-group` (`visibleAlternatives`).
 */
const rendererEntries = (document: Document, scope: string) =>
  [...document.querySelectorAll(`${scope} .shopping-list li.kit-ingredient:not(.list-item-group)`)].filter(
    (row) => row.querySelector('.alt-group') === null,
  );

/**
 * The renderer's `.opt` marker, written inside `.kit-name` after the name of
 * an entry whose mentions are all optional (Gram ≥ 1.6.4).
 */
const rendererOptional = (row: Element) => row.querySelector('.kit-name .opt') !== null;

/** The name of a renderer shopping row, without its optional marker. */
function rendererName(row: Element): string {
  const name = row.querySelector('.kit-name')?.cloneNode(true) as Element | undefined;
  name?.querySelectorAll('.opt').forEach((marker) => marker.remove());
  return name?.textContent ?? '';
}

/** The quantities a reader sees next to each ingredient name, read from the DOM. */
export function visibleQuantities(html: string, kind: ListKind, scope = ''): Record<string, string[]> {
  const document = new JSDOM(html).window.document;
  const quantities: Record<string, string[]> = {};
  const add = (name: string, quantity: string | null | undefined) => {
    const list = (quantities[normalizeQuantity(name)] ??= []);
    if (quantity) list.push(quantity);
  };
  if (kind === 'renderer') {
    for (const row of rendererEntries(document, scope)) {
      add(rendererName(row), row.querySelector('.kit-qty')?.textContent);
    }
  } else {
    // References to another recipe (`&sauce{}`) are not shopping entries, and
    // an alternative is a group of options (`visibleAlternatives`).
    for (const name of document.querySelectorAll(`${scope} ${nativeEntries} .astro-gram-ingredient-name`)) {
      const before = name.previousElementSibling;
      add(name.textContent ?? '', before?.matches('.astro-gram-ingredient-quantity') ? before.textContent : undefined);
    }
  }
  return quantities;
}

/**
 * The rows of a list with one row per shopping entry that carry the optional
 * marker, with the amounts Gram reads in their quantity: the renderer
 * shopping list (`renderer`), or the recipe-wide native list
 * (`GramIngredients group="recipe"`). Compare with `sourceOptionalEntries`.
 */
export function visibleOptionalEntries(html: string, scope: string, kind: ListKind = 'native'): OptionalEntry[] {
  const document = new JSDOM(html).window.document;
  if (kind === 'renderer') {
    return rendererEntries(document, scope)
      .filter(rendererOptional)
      .map((row) => optionalEntry(normalizeQuantity(rendererName(row)), row.querySelector('.kit-qty')?.textContent))
      .sort(byEntry);
  }
  return [...document.querySelectorAll(`${scope} ${nativeEntries}`)]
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
  for (const row of document.querySelectorAll(`${scope} ${nativeEntries}`)) {
    const name = normalizeQuantity(row.querySelector('.astro-gram-ingredient-name')?.textContent ?? '');
    rows.set(name, [...(rows.get(name) ?? []), row.querySelector('.astro-gram-ingredient-optional') !== null]);
  }
  return [...rows]
    .filter(([, marks]) => marks.every(Boolean))
    .map(([name]) => name)
    .sort();
}

/**
 * The renderer's lists show no count: an amount without a unit (`œufs`, not
 * `3 œufs`) is left out of its shopping list, and shown in the steps only.
 * The native components and the structured data keep it.
 */
export const withoutCounts = (amounts: Amounts): Amounts =>
  Object.fromEntries(
    Object.entries(amounts).map(([name, list]) => [
      name,
      list.filter((amount) => 'text' in amount || amount.unit !== null),
    ]),
  );
