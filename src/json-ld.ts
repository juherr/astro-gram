import type { StepToken } from '@gram-lang/kitchen';
import { formatUsageQuantity, joinStepTokens } from '@gram-lang/renderer';
import type { GramRecipeData } from './compile.ts';

export type { GramRecipeData } from './compile.ts';

/**
 * Publication data that Gram does not hold, supplied by the site. Nothing here
 * is inferred: a property left out stays out of the structured data.
 */
export interface RecipeJsonLdOptions {
  /** Canonical URL of the recipe page. */
  url?: string;
  /** Absolute URL(s) of the recipe photo(s). Google requires an image for recipe rich results. */
  image?: string | readonly string[];
  /** ISO 8601 date. */
  datePublished?: string;
  /** ISO 8601 date. */
  dateModified?: string;
}

export type RecipeJsonLd = Record<string, unknown>;

type Meta = Record<string, string | string[] | undefined>;

interface StepLike {
  type?: string;
  action?: string;
  content?: StepToken[];
}

/**
 * Maps a compiled Gram recipe to a Schema.org `Recipe` object.
 *
 * Only data written by the author is published: frontmatter keys, ingredients
 * and steps. Durations are left out on purpose, because Gram's computed
 * times include estimates (default step and mise en place durations) that the
 * author never wrote.
 */
export function recipeToJsonLd(recipe: GramRecipeData, options: RecipeJsonLdOptions = {}): RecipeJsonLd {
  const meta = (recipe.meta ?? {}) as Meta;
  const lang = text(meta.language);
  const jsonLd: RecipeJsonLd = { '@context': 'https://schema.org', '@type': 'Recipe' };

  assign(jsonLd, 'name', recipe.title ?? text(meta.title));
  assign(jsonLd, 'description', text(meta.description));
  assign(jsonLd, 'image', list(options.image));
  assign(jsonLd, 'url', options.url);
  assign(jsonLd, 'inLanguage', lang);
  assign(
    jsonLd,
    'author',
    list(meta.author)?.map((name) => ({ '@type': 'Person', name })),
  );
  assign(jsonLd, 'datePublished', options.datePublished);
  assign(jsonLd, 'dateModified', options.dateModified);
  assign(jsonLd, 'keywords', list(meta.tags)?.join(', '));
  assign(jsonLd, 'recipeCategory', text(meta.category));
  assign(jsonLd, 'recipeCuisine', text(meta.cuisine));
  assign(jsonLd, 'isBasedOn', list(meta.source));
  assign(jsonLd, 'recipeYield', list([text(meta.portions), text(meta.makes)].filter(isString)));
  assign(jsonLd, 'recipeIngredient', ingredients(recipe, lang));
  assign(jsonLd, 'recipeInstructions', instructions(recipe));
  return jsonLd;
}

/** Properties Google requires for a recipe rich result that the structured data lacks. */
export function richResultGaps(jsonLd: RecipeJsonLd): string[] {
  return ['name', 'image'].filter((key) => jsonLd[key] === undefined);
}

/**
 * Serializes structured data for a `<script type="application/ld+json">`
 * element: `<`, `>`, `&` and the JavaScript line separators are escaped, so
 * recipe text can never close the element or inject markup.
 */
export function serializeJsonLd(jsonLd: RecipeJsonLd): string {
  return JSON.stringify(jsonLd)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/[\u2028\u2029]/g, (char) => `\\u${char.charCodeAt(0).toString(16)}`);
}

function ingredients(recipe: GramRecipeData, lang: string | undefined): string[] | undefined {
  const items = recipe.shopping_list as unknown as Record<string, unknown>[];
  return list(
    items.map((item) => {
      const name = typeof item.name === 'string' ? item.name : String(item.id ?? '');
      return `${formatUsageQuantity(item, lang ? { lang } : undefined)} ${name}`.trim();
    }),
  );
}

function instructions(recipe: GramRecipeData): unknown[] | undefined {
  const sections = recipe.sections.map((section) => ({
    name: section.title ?? undefined,
    steps: (section.steps as StepLike[])
      .filter((step) => step.type === 'step')
      .map((step) => ({ '@type': 'HowToStep', text: stepText(recipe, step) }))
      .filter((step) => step.text !== ''),
  }));
  const named = sections.filter((section) => section.steps.length > 0);
  if (named.length > 1 && named.every((section) => section.name)) {
    return named.map((section) => ({ '@type': 'HowToSection', name: section.name, itemListElement: section.steps }));
  }
  return list(named.flatMap((section) => section.steps));
}

function stepText(recipe: GramRecipeData, step: StepLike): string {
  const body = joinStepTokens(
    step.content ?? [],
    (token) => tokenText(recipe, token),
    (token) => typeof token !== 'string' && (token as { type?: string }).type !== 'comment',
  );
  return [step.action, body].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

function tokenText(recipe: GramRecipeData, token: StepToken): string {
  if (typeof token === 'string') return token;
  const item = token as unknown as Record<string, unknown> & { quantity?: { text?: string } };
  switch (item.type) {
    case 'comment':
      return '';
    case 'timer':
    case 'temperature':
      return item.quantity?.text ? `${item.quantity.text} ${String(item.unit ?? '')}`.trim() : String(item.raw ?? '');
    case 'checkpoint':
      return String(item.state ?? '');
    case 'reference':
      return String(item.name ?? item.id ?? '');
    default: {
      const id = String(item.id ?? '');
      return recipe.registry.ingredients[id]?.name ?? recipe.registry.cookware[id]?.name ?? String(item.name ?? id);
    }
  }
}

function assign(target: RecipeJsonLd, key: string, value: unknown): void {
  if (value !== undefined && value !== '') target[key] = value;
}

function text(value: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  const trimmed = raw?.trim();
  return trimmed ? trimmed : undefined;
}

function list<T>(value: T | readonly T[] | undefined): T[] | undefined {
  if (value === undefined) return undefined;
  const items = (Array.isArray(value) ? [...value] : [value]) as T[];
  const kept = items.filter((item) => item !== undefined && item !== '');
  return kept.length > 0 ? kept : undefined;
}

function isString(value: string | undefined): value is string {
  return value !== undefined;
}
