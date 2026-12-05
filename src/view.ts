/**
 * What the native components show, read from the compiled model with the
 * official Gram helpers only: Gram aggregates and formats, this module picks
 * the fields. Shapes it does not know fall back to plain text; it never throws.
 */
import { getDictionary } from '@gram-lang/i18n';
import { aggregateSectionIngredients, type AggregatedIngredient, type Usage } from '@gram-lang/kitchen';
import type { ComposedSection } from '@gram-lang/modules';
import { formatUsageQuantity } from '@gram-lang/renderer';
import type { GramRecipeData } from './compile.ts';
import { recipeMetadata } from './meta.ts';

export interface IngredientView {
  kind: 'ingredient' | 'reference' | 'alternative';
  name: string;
  /** Formatted by `formatUsageQuantity`; empty when there is no amount. */
  quantity: string;
  preparation?: string;
  optional: boolean;
  /** The choices of an alternative (`@butter{}|@margarine{}`). */
  options?: IngredientView[];
}

export interface IngredientGroupView {
  /** The section title; absent for an untitled section and for the shopping list. */
  title?: string;
  /** The module a composed section comes from (`moduleLabel`). */
  origin?: string;
  items: IngredientView[];
}

export interface IngredientGroupsOptions {
  /** `section`: one group per section; `recipe`: the recipe-wide shopping list. */
  group: 'section' | 'recipe';
  lang: string;
}

type Item = Record<string, unknown>;

/** The UI language: the prop, then the recipe's `language` (as `recipeMetadata()` reads it), then English. */
export function resolveLang(recipe: GramRecipeData, lang?: string): string {
  return lang ?? recipeMetadata(recipe).language ?? 'en';
}

/** The UI strings of `@gram-lang/renderer`, in `lang`. */
export function rendererStrings(lang: string) {
  return getDictionary(lang).renderer;
}

/** How a composed section names its origin, as the renderer does: the module title, else its binding. */
export function moduleLabel(module: Pick<NonNullable<ComposedSection['module']>, 'binding' | 'title'> | undefined): string | undefined {
  return module ? (module.title ?? module.binding) : undefined;
}

/** An HTML id under `prefix`, so several recipes on one page do not collide. */
export function domId(prefix: string, ...parts: (string | number)[]): string {
  return [prefix, ...parts].join('-').replace(/\s+/g, '-');
}

export function ingredientGroups(recipe: GramRecipeData, options: IngredientGroupsOptions): IngredientGroupView[] {
  const strings = rendererStrings(options.lang);
  if (options.group === 'recipe') {
    const items = list(recipe.shopping_list).map((item) => ingredientView(recipe, item, options.lang, strings.or, true));
    return items.length > 0 ? [{ items }] : [];
  }
  return list(recipe.sections).flatMap((section): IngredientGroupView[] => {
    const usages = list(section.ingredients) as Usage[];
    const items = safely(() => aggregateSectionIngredients(usages), [] as AggregatedIngredient[]).map((agg) => ({
      ...ingredientView(recipe, sectionItem(agg), options.lang, strings.or, false),
      optional: isOptionalInSection(agg, usages),
    }));
    if (items.length === 0) return [];
    const group: IngredientGroupView = { items };
    if (section.title) group.title = section.title;
    const origin = moduleLabel(section.module);
    if (origin) group.origin = origin;
    return [group];
  });
}

/** An aggregated section entry in the shape `formatUsageQuantity` reads, like the renderer's `aggToRendererItem`. */
function sectionItem(agg: AggregatedIngredient): Item {
  const quantities = agg.quantities ?? [];
  const [first] = quantities;
  if (!first) return { ...agg };
  return { ...agg, qty: first.qty, unit: first.unit ?? null, mentions: quantities };
}

function ingredientView(recipe: GramRecipeData, raw: unknown, lang: string, or: string, buying: boolean): IngredientView {
  const item: Item = typeof raw === 'object' && raw !== null ? (raw as Item) : {};
  if (item.type === 'alternative' && Array.isArray(item.options)) {
    const options = item.options.map((option) => ingredientView(recipe, option, lang, or, buying));
    return { kind: 'alternative', name: options.map((o) => o.name).join(` ${or} `), quantity: '', optional: false, options };
  }
  const view: IngredientView = {
    kind: item.type === 'reference' ? 'reference' : 'ingredient',
    name: ingredientName(recipe, item),
    quantity: safely(() => formatUsageQuantity(item, { lang, buying }), ''),
    optional: Array.isArray(item.modifiers) && item.modifiers.includes('optional'),
  };
  if (typeof item.preparation === 'string' && item.preparation) view.preparation = item.preparation;
  return view;
}

/** The registry name (step tokens and section entries carry only an id), else the entry's own. */
function ingredientName(recipe: GramRecipeData, item: Item): string {
  const id = typeof item.id === 'string' ? item.id : '';
  const entry = id ? recipe.registry?.ingredients?.[id] : undefined;
  const name = entry?.name ?? item.name ?? id;
  return typeof name === 'string' ? name : String(name);
}

/**
 * Gram's section aggregation drops the modifiers: an entry is optional when
 * every mention it groups (same id and preparation) is marked `@?`.
 */
function isOptionalInSection(agg: AggregatedIngredient, usages: Usage[]): boolean {
  const mentions = usages.filter((u) => u.id === agg.id && (u.preparation ?? null) === (agg.preparation ?? null));
  return mentions.length > 0 && mentions.every((u) => u.modifiers?.includes('optional'));
}

function list<T>(value: readonly T[] | undefined | null): T[] {
  return Array.isArray(value) ? value.filter((item) => item !== null && item !== undefined) : [];
}

function safely<T>(compute: () => T, fallback: T): T {
  try {
    return compute();
  } catch {
    return fallback;
  }
}
