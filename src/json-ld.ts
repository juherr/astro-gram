// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later
//
// See LICENSE-EXCEPTIONS.md for the additional permissions
// granted under Section 7 of the GPLv3.

import {
  exportSchemaOrgRecipe,
  isIsoDate as isExportableDate,
  SchemaOrgOptionError,
} from '@gram-convert/export-schema-org';
import type { GramRecipeData } from './compile.ts';
import { GramRenderError } from './diagnostics.ts';
import { DURATION_KEYS, recipeMetadata, type MetadataIssue } from './meta.ts';
import { stepDomId } from './view.ts';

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
   * ISO 8601 date (`2026-12-06`) or date-time with its zone
   * (`2026-12-06T08:30:00+01:00`, `2026-12-06T07:30:00Z`), or a `Date`,
   * published as `toISOString()`. Any other value, a date-time without `Z` or
   * an offset included, throws an `ASTRO_GRAM_INVALID_DATE` error. Left
   * undefined, the frontmatter `published` key is used when it is such a value
   * (`recipeMetadata()` reports one that is not ISO 8601, `dateIssues()` one
   * without a zone); an empty string leaves the property out, frontmatter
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
 * Publication dates come from the options, else from the author's
 * `published` and `updated` keys. Durations come from the author's
 * `prep_time`, `cook_time` and `total_time` keys; Gram's computed total,
 * which includes estimates the author never wrote, is published only with
 * `durations: 'computed'`.
 *
 * The mapping is `@gram-convert/export-schema-org`'s (#220); astro-gram adds
 * the step URLs of `GramSteps`, the loader's default language and its own
 * error codes. A Gram helper that throws on the model fails with a
 * `GramRenderError`. Of an error, the code and the start of the message
 * (code, then the option or the recipe) are the contract; the rest of the
 * text is the exporter's and can change. The exporter's losses and
 * diagnostics are deliberately not returned: `durationIssues()` and
 * `dateIssues()` list the ones a site acts on.
 */
export function recipeToJsonLd(recipe: GramRecipeData, options: RecipeJsonLdOptions = {}): RecipeJsonLd {
  const stepUrl = stepUrlOf(options);
  let result;
  try {
    result = exportSchemaOrgRecipe(recipe, {
      // The loader's default language, which `resolveLang()` reads after the recipe's own `language`.
      ...defined('locale', recipe.astroGram?.lang),
      ...defined('description', options.description),
      ...defined('author', options.author),
      ...defined('datePublished', options.datePublished),
      ...defined('dateModified', options.dateModified),
      ...defined('image', options.image),
      ...defined('url', options.url),
      ...defined('stepUrl', stepUrl),
      computedDurations: options.durations === 'computed',
    });
  } catch (error) {
    if (error instanceof SchemaOrgOptionError) throw optionError(error);
    throw error;
  }
  if (result.status === 'failed') {
    const reason = result.diagnostics.map((diagnostic) => diagnostic.message).join('; ');
    throw new GramRenderError(recipe.title || recipe.slug || 'untitled', 'exportSchemaOrgRecipe', reason);
  }
  return { ...result.value };
}

/** `{ [key]: value }`, or nothing for an undefined value: the exporter's options are exact. */
function defined<K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } {
  return (value === undefined ? {} : { [key]: value }) as { [P in K]?: V };
}

const OPTION_ERROR_CODES = {
  'invalid-date': 'ASTRO_GRAM_INVALID_DATE',
  // `stepUrlOf` refuses a bad prefix or url first, so the exporter's own check is a backstop.
  'invalid-step-url': 'ASTRO_GRAM_INVALID_STEP_URL',
} as const;

/** The exporter's option error, with the code and the message prefix astro-gram has always thrown. */
function optionError(error: SchemaOrgOptionError): Error {
  const code = OPTION_ERROR_CODES[error.code];
  return Object.assign(new Error(`${code}: ${error.message}`, { cause: error }), { code });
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
 * The frontmatter `published` and `updated` date-times that `recipeMetadata()`
 * reads but `recipeToJsonLd` leaves out (#220): a date-time without `Z` or an
 * offset (`2026-12-06T08:30:00`, reason `noTimeZone`) names no instant, and an
 * offset outside `-12:00` to `+14:00` (`2026-12-06T08:30:00-13:00`, reason
 * `offsetOutOfRange`) is no time zone in use. Pure, like `durationIssues`:
 * `GramJsonLd` warns about them.
 */
export function dateIssues(recipe: GramRecipeData): DateIssue[] {
  const meta = recipeMetadata(recipe);
  return (['published', 'updated'] as const).flatMap((key) => {
    const value = meta[key];
    if (value === undefined || isExportableDate(value)) return [];
    return [{ key, value, reason: ZONED.test(value) ? ('offsetOutOfRange' as const) : ('noTimeZone' as const) }];
  });
}

/** A date-time that ends with `Z` or a `±hh:mm` offset. */
const ZONED = /T.*(?:Z|[+-]\d{2}:\d{2})$/;

/** A frontmatter date `recipeToJsonLd` leaves out, as `dateIssues` lists it. */
export interface DateIssue {
  key: 'published' | 'updated';
  value: string;
  reason: 'noTimeZone' | 'offsetOutOfRange';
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
