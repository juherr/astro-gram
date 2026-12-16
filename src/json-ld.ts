// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later
//
// See LICENSE-EXCEPTIONS.md for the additional permissions
// granted under Section 7 of the GPLv3.

import type { ProcessedStep, StepToken, Usage } from '@gram-lang/kitchen';
import { formatUsageQuantity, joinStepTokens } from '@gram-lang/renderer';
import type { GramRecipeData } from './compile.ts';
import { isIsoDate } from './date.ts';
import { DURATION_KEYS, recipeMetadata, type MetadataIssue } from './meta.ts';
import { entryMentions, everyMentionOptional, usagesById } from './optional.ts';
import {
  ingredientName,
  localeLowerCase,
  mentionAlias,
  ownEntry,
  rendererStrings,
  resolveLang,
  stepDomId,
  stepOrdinals,
} from './view.ts';

export type { GramRecipeData } from './compile.ts';

/**
 * Publication data that Gram does not hold, supplied by the site. Nothing here
 * is inferred: a property left out stays out of the structured data.
 */
export interface RecipeJsonLdOptions {
  /** Canonical URL of the recipe page. */
  url?: string;
  /**
   * The recipe's summary, published as `description`. Defaults to the
   * frontmatter `description` key; an empty string leaves it out.
   */
  description?: string;
  /**
   * The author name(s), published as `Person`s. Default to the frontmatter
   * `author` key; an empty string or list leaves them out.
   */
  author?: string | readonly string[];
  /**
   * The `idPrefix` given to the `GramSteps` shown on the page at `url`. With
   * both, every `HowToStep` gets the `url` of its step (`<url>#<idPrefix>-step-<n>`,
   * steps counted across the recipe from 1, the page's own fragment replaced),
   * as Google recommends. A letter, then letters, digits, `-` or `_`; with an
   * `url` that is not absolute http(s), or another prefix, the build fails with
   * `ASTRO_GRAM_INVALID_STEP_URL`.
   */
  stepIdPrefix?: string;
  /** Absolute URL(s) of the recipe photo(s). Google requires an image for recipe rich results. */
  image?: string | readonly string[];
  /**
   * ISO 8601 date (`2026-12-06`) or date-time (`2026-12-06T08:30:00+01:00`),
   * or a `Date`, published as `toISOString()`. Any other value throws an
   * `ASTRO_GRAM_INVALID_DATE` error. Left undefined, the frontmatter
   * `published` key is used when it is ISO 8601 (`recipeMetadata()` reports
   * it otherwise); an empty string leaves the property out, frontmatter
   * included.
   */
  datePublished?: string | Date;
  /** Same format as `datePublished`; defaults to the frontmatter `updated` key. */
  dateModified?: string | Date;
  /**
   * `authored` (default): only the durations the author wrote (`prep_time`,
   * `cook_time`, `total_time`). `computed`: also `totalTime` from Gram's
   * schedule when the author wrote none; it includes Gram's estimates
   * (default step and mise en place durations). Prep and cook times are never computed.
   */
  durations?: 'authored' | 'computed';
}

export type RecipeJsonLd = Record<string, unknown>;

/**
 * Maps a compiled Gram recipe to a Schema.org `Recipe` object.
 *
 * Only data written by the author is published: frontmatter keys, ingredients
 * and steps. An ingredient marked optional (`@?`) in every one of its mentions
 * keeps the localized marker `GramIngredients` shows (`(optional)`); quantities
 * and markers are formatted in the language the components resolve
 * (`resolveLang()`), while `inLanguage` stays the recipe's own `language`.
 * Publication dates come
 * from the options, else from the author's `published` and `updated` keys. Durations come from the author's `prep_time`, `cook_time` and
 * `total_time` keys; Gram's computed total, which includes estimates the
 * author never wrote, is published only with `durations: 'computed'`.
 */
export function recipeToJsonLd(recipe: GramRecipeData, options: RecipeJsonLdOptions = {}): RecipeJsonLd {
  const meta = recipeMetadata(recipe);
  const lang = meta.language;
  const jsonLd: RecipeJsonLd = { '@context': 'https://schema.org', '@type': 'Recipe' };

  assign(jsonLd, 'name', recipe.title ?? meta.title);
  assign(jsonLd, 'description', options.description ?? meta.description);
  assign(jsonLd, 'image', list(options.image));
  assign(jsonLd, 'url', options.url);
  assign(jsonLd, 'inLanguage', lang);
  assign(
    jsonLd,
    'author',
    list(options.author ?? meta.author)?.map((name) => ({ '@type': 'Person', name })),
  );
  assign(jsonLd, 'datePublished', isoDate('datePublished', options.datePublished ?? meta.published));
  assign(jsonLd, 'dateModified', isoDate('dateModified', options.dateModified ?? meta.updated));
  assign(jsonLd, 'keywords', meta.tags?.join(', '));
  assign(jsonLd, 'recipeCategory', meta.category);
  assign(jsonLd, 'recipeCuisine', meta.cuisine);
  assign(jsonLd, 'isBasedOn', meta.source);
  assign(jsonLd, 'recipeYield', meta.yield);
  const { prepTime, cookTime, totalTime } = meta.durations;
  if (prepTime !== undefined && cookTime !== undefined) {
    assign(jsonLd, 'prepTime', isoDuration(prepTime));
    assign(jsonLd, 'cookTime', isoDuration(cookTime));
  }
  const computed = options.durations === 'computed' ? recipe.schedule?.totalTime : undefined;
  assign(jsonLd, 'totalTime', isoDuration(totalTime ?? computed));
  assign(jsonLd, 'recipeIngredient', ingredients(recipe, resolveLang(recipe)));
  const stepUrl = stepUrlOf(options);
  assign(jsonLd, 'recipeInstructions', instructions(recipe, stepUrl));
  return jsonLd;
}

/** The characters a `stepIdPrefix` may hold: they need no escaping in an HTML id or a URL fragment. */
const STEP_ID_PREFIX = /^[A-Za-z][A-Za-z0-9_-]*$/;

/**
 * The url of the `n`th step: the page `url` with its fragment replaced by the
 * step id, built with the URL API. Both options or none: a `stepIdPrefix`
 * outside `STEP_ID_PREFIX`, or one given with a `url` that is not an absolute
 * http(s) URL, throws `ASTRO_GRAM_INVALID_STEP_URL`.
 */
function stepUrlOf({ url, stepIdPrefix }: RecipeJsonLdOptions): ((n: number) => string) | undefined {
  if (stepIdPrefix === undefined || !url) return undefined;
  if (!STEP_ID_PREFIX.test(stepIdPrefix)) {
    throw invalidStepUrl(`stepIdPrefix "${stepIdPrefix}" is not a letter followed by letters, digits, "-" or "_"`);
  }
  const page = URL.canParse(url) ? new URL(url) : undefined;
  if (!page || (page.protocol !== 'https:' && page.protocol !== 'http:')) {
    throw invalidStepUrl(`url "${url}" is not an absolute http(s) URL`);
  }
  return (n) => {
    page.hash = stepDomId(stepIdPrefix, n);
    return page.href;
  };
}

function invalidStepUrl(reason: string): Error {
  const code = 'ASTRO_GRAM_INVALID_STEP_URL';
  return Object.assign(new Error(`${code}: ${reason}.`), { code });
}

/** Properties Google requires for a recipe rich result that the structured data lacks. */
export function richResultGaps(jsonLd: RecipeJsonLd): string[] {
  return ['name', 'image'].filter((key) => jsonLd[key] === undefined);
}

/**
 * The authored durations `recipeToJsonLd` leaves out: values Gram's duration
 * parser cannot read exactly, and a `prep_time` or `cook_time` without the
 * other (`unpaired`). Pure, like `richResultGaps`: the site decides how to
 * report them.
 */
export function durationIssues(recipe: GramRecipeData): MetadataIssue[] {
  const keys: readonly string[] = Object.values(DURATION_KEYS);
  return recipeMetadata(recipe).issues.filter((issue) => keys.includes(issue.key));
}

/**
 * A publication date as ISO 8601: a `Date` as `toISOString()`, a string as
 * written once checked by `isIsoDate`.
 */
function isoDate(option: string, value: string | Date | undefined): string | undefined {
  if (value === undefined || value === '') return undefined;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) throw invalidDate(option, String(value), 'is not a valid date');
    return value.toISOString();
  }
  if (!isIsoDate(value)) {
    throw invalidDate(option, value, 'is not an ISO 8601 date (2026-12-06) or date-time (2026-12-06T08:30:00+01:00)');
  }
  return value;
}

function invalidDate(option: string, value: string, reason: string): Error {
  const code = 'ASTRO_GRAM_INVALID_DATE';
  return Object.assign(new Error(`${code}: ${option} "${value}" ${reason}.`), { code });
}

/** Minutes as an ISO 8601 duration (`PT1H30M`), to the second, days written as hours. */
function isoDuration(minutes: number | undefined): string | undefined {
  const seconds = minutes === undefined ? 0 : Math.round(minutes * 60);
  if (seconds <= 0) return undefined;
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return `PT${h ? `${h}H` : ''}${m ? `${m}M` : ''}${s ? `${s}S` : ''}`;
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

/**
 * One entry per shopping list item: its quantity, its name, then the optional
 * marker, all in the language `GramIngredients` resolves without a `lang` prop
 * (`resolveLang()`: the recipe's `language`, then the loader's default, then
 * `en`), so `1,5 dl` reads as the native list shows it. Amounts are
 * formatted for buying, as the recipe-wide `GramIngredients` shows them (#70):
 * mentions are added up, and a compound amount follows Gram's buying rules
 * for the language (`1 cup + 2 tbsp` in English, `18 tbsp` in French).
 *
 * An alternative (`@butter{20 g}|@margarine{20 g}`) stays one entry, as
 * `GramIngredients` shows it: each option in order with its own quantity and
 * marker, joined with Gram's localized `or` (`20 g butter or 20 g margarine`).
 * Options are never split or chosen between. Preparations are not published,
 * for options as for other entries.
 */
function ingredients(recipe: GramRecipeData, lang: string): string[] | undefined {
  const strings = rendererStrings(lang);
  const marker = `(${localeLowerCase(strings.optional, lang)})`;
  const usages = usagesById(recipe);
  // @gram-lang/renderer types this argument `Record<string, unknown>`, which kitchen's interfaces (no index signature) do not match.
  const quantityOf = (item: unknown) => formatUsageQuantity(item as Record<string, unknown>, { lang, buying: true });
  const withMarker = (entry: string, optional: boolean) => (optional ? `${entry} ${marker}` : entry);
  return list(
    recipe.shopping_list.map((item) => {
      // Kitchen types an alternative as a `Usage` whose `options` are step tokens: each option is one mention.
      const options = 'options' in item && item.type === 'alternative' ? item.options : undefined;
      if (Array.isArray(options)) {
        return options
          .map((token) => {
            const option = (typeof token === 'object' && token !== null ? token : {}) as Record<string, unknown> &
              Usage;
            return withMarker(
              `${quantityOf(option)} ${ingredientName(recipe, option)}`.trim(),
              everyMentionOptional([option]),
            );
          })
          .join(` ${strings.or} `);
      }
      const name = typeof item.name === 'string' ? item.name : String(item.id ?? '');
      return withMarker(`${quantityOf(item)} ${name}`.trim(), everyMentionOptional(entryMentions(item, usages)));
    }),
  );
}

function instructions(recipe: GramRecipeData, stepUrl?: (n: number) => string): unknown[] | undefined {
  // An alternative reads as `GramSteps` shows it: its options joined with the UI language's `or`.
  const or = rendererStrings(resolveLang(recipe)).or;
  // `GramSteps` numbers its step ids by the same `stepOrdinals`, empty steps included.
  const ordinals = stepOrdinals(recipe);
  const sections = recipe.sections.map((section) => ({
    name: section.title ?? undefined,
    steps: section.steps
      .filter((step): step is ProcessedStep => step.type === 'step')
      .map((step) => {
        const howTo: Record<string, unknown> = { '@type': 'HowToStep', text: stepText(recipe, step, or) };
        const ordinal = ordinals.get(step);
        if (stepUrl && ordinal !== undefined) howTo.url = stepUrl(ordinal);
        return howTo;
      })
      .filter((step) => step.text !== ''),
  }));
  const named = sections.filter((section) => section.steps.length > 0);
  if (named.length > 1 && named.every((section) => section.name)) {
    return named.map((section) => ({ '@type': 'HowToSection', name: section.name, itemListElement: section.steps }));
  }
  return list(named.flatMap((section) => section.steps));
}

function stepText(recipe: GramRecipeData, step: ProcessedStep, or: string): string {
  // An intermediate preparation declared on the step (`->&fond{}`) names its result, not an instruction: `GramSteps`
  // shows it apart from the text.
  const content = (step.content ?? []).filter((token) => typeof token === 'string' || token.type !== 'declaration');
  const body = joinStepTokens(
    content,
    (token) => tokenText(recipe, token, or),
    (token) => typeof token !== 'string' && token.type !== 'comment',
  );
  return [step.action, body].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

function tokenText(recipe: GramRecipeData, token: StepToken, or: string): string {
  if (typeof token === 'string') return token;
  // Kitchen's `Usage` has `type?: string`, so `StepToken` does not narrow on `type`: its fields are read as untyped JSON.
  const item = token as unknown as Record<string, unknown> & { quantity?: { text?: string } };
  switch (item.type) {
    case 'comment':
      return '';
    // `@butter|@margarine`, and cookware (`#pan|#pot`), which Gram compiles the same way.
    case 'alternative':
      return Array.isArray(item.options)
        ? item.options.map((option: StepToken) => tokenText(recipe, option, or)).join(` ${or} `)
        : '';
    case 'timer':
    case 'temperature':
      return item.quantity?.text ? `${item.quantity.text} ${String(item.unit ?? '')}`.trim() : String(item.raw ?? '');
    case 'checkpoint':
      return String(item.state ?? '');
    case 'reference':
      return String(item.name ?? item.id ?? '');
    default: {
      const id = String(item.id ?? '');
      // A mention shows its alias first, as `GramSteps` does (#114).
      return (
        mentionAlias(item) ||
        (ownEntry(recipe.registry.ingredients, id)?.name ??
          ownEntry(recipe.registry.cookware, id)?.name ??
          String(item.name ?? id))
      );
    }
  }
}

function assign(target: RecipeJsonLd, key: string, value: unknown): void {
  if (value !== undefined && value !== '') target[key] = value;
}

function list<T>(value: T | readonly T[] | undefined): T[] | undefined {
  if (value === undefined) return undefined;
  const items = (Array.isArray(value) ? [...value] : [value]) as T[];
  const kept = items.filter((item) => item !== undefined && item !== '');
  return kept.length > 0 ? kept : undefined;
}
