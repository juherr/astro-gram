// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later
//
// See LICENSE-EXCEPTIONS.md for the additional permissions
// granted under Section 7 of the GPLv3.

import { parseDuration, type DurationFailure } from '@gram-lang/i18n';
import type { GramRecipeData } from './compile.ts';
import { isIsoDate } from './date.ts';

export type { GramRecipeData } from './compile.ts';

/**
 * The frontmatter of a compiled recipe, read with the types Gram gives its
 * keys (`FRONTMATTER_KEYS` in `@gram-lang/kitchen`). Gram stores every value
 * as written, a string or a list of strings; this is a reading of it, the
 * stored model is left unchanged. Blank values are left out.
 */
export interface RecipeMetadata {
  title?: string;
  description?: string;
  /** BCP 47 language tag, as written. */
  language?: string;
  category?: string;
  cuisine?: string;
  /** Gram `list` keys: a single value is a one-item list, never split on commas. */
  author?: string[];
  tags?: string[];
  source?: string[];
  /** Only when the whole value is a positive number: `4`, `1.5`. */
  portions?: number;
  makes?: string;
  /** What the recipe yields, as written: `portions`, then `makes`. */
  yield?: string[];
  /** The `image` key: one path or URL, as written (see `IMAGE_KEY`). A list is an issue. */
  image?: string;
  /**
   * The `image_alt` key (`IMAGE_ALT_KEY`): the text alternative of the image,
   * as written. Left out, the image is taken as redundant with the recipe
   * title next to it, and rendered with `alt=""`.
   */
  imageAlt?: string;
  /**
   * The `published` key (`PUBLISHED_KEY`): when the recipe was first
   * published, as written, once checked as an ISO 8601 date or date-time.
   */
  published?: string;
  /** The `updated` key (`UPDATED_KEY`): when the recipe was last changed, same format as `published`. */
  updated?: string;
  /** Authored durations, in minutes, from the `*_time` keys of `DURATION_KEYS`. */
  durations: AuthoredDurations;
  /** Values that were read but not kept, with the reason. */
  issues: MetadataIssue[];
}

/**
 * astro-gram application convention, not Gram keys: the frontmatter keys an
 * author writes durations in (`prep_time: 20 min`). Cooklang's `prep time`
 * cannot be used: Gram drops a whole frontmatter whose keys hold a space.
 */
export const DURATION_KEYS = { prepTime: 'prep_time', cookTime: 'cook_time', totalTime: 'total_time' } as const;

export type AuthoredDurations = { -readonly [K in keyof typeof DURATION_KEYS]?: number };

/**
 * astro-gram application convention, not a Gram key: the frontmatter key an
 * author writes the recipe photo in, as a path relative to the `.gram` file
 * (`image: ./crepes.jpg`) or a remote URL. Gram keeps it as an unknown key.
 */
export const IMAGE_KEY = 'image';

/**
 * astro-gram application convention, not a Gram key: the frontmatter key an
 * author writes the text alternative of the recipe photo in, snake_case like
 * the duration keys (`image_alt: Une pile de crêpes`).
 */
export const IMAGE_ALT_KEY = 'image_alt';

/**
 * Astro convention, not a Gram key: the frontmatter key that overrides the
 * entry id, as Astro's glob loader reads it (`slug: crepes-du-dimanche`).
 */
export const SLUG_KEY = 'slug';

/**
 * astro-gram application convention, not a Gram key: the frontmatter key an
 * author writes the first publication date in, as an ISO 8601 date or
 * date-time (`published: 2026-12-06T08:30:00Z`). Gram keeps it as a string.
 */
export const PUBLISHED_KEY = 'published';

/**
 * astro-gram application convention, not a Gram key: the frontmatter key an
 * author writes the date of the last change in, same format as `published`
 * (`updated: 2026-12-07`).
 */
export const UPDATED_KEY = 'updated';

/**
 * `notANumber`: a `portions` value that is not a whole number. `notIsoDate`: a
 * `published` or `updated` value that is not an ISO 8601 date or date-time.
 * `list`: several values where one is expected (`image`, a date, a duration). For a duration, a
 * `parseDuration` failure of `@gram-lang/i18n`, or `range` (a range has no
 * single value), `zero`, `unpaired` (`prep_time` or `cook_time` without the
 * other: Google requires both together, so neither is published).
 */
export type MetadataIssueReason =
  'notANumber' | 'notIsoDate' | 'range' | 'zero' | 'list' | 'unpaired' | DurationFailure;

export interface MetadataIssue {
  key: string;
  value: string | string[];
  reason: MetadataIssueReason;
}

type Meta = Record<string, string | string[] | undefined>;

/** Reads the frontmatter of a compiled recipe with the types Gram gives its keys. */
export function recipeMetadata(recipe: GramRecipeData): RecipeMetadata {
  const meta: Meta = recipe.meta ?? {};
  const issues: MetadataIssue[] = [];
  const metadata: RecipeMetadata = { durations: {}, issues };

  set(metadata, 'title', text(meta.title));
  set(metadata, 'description', text(meta.description));
  set(metadata, 'language', text(meta.language));
  set(metadata, 'category', text(meta.category));
  set(metadata, 'cuisine', text(meta.cuisine));
  set(metadata, 'author', list(meta.author));
  set(metadata, 'tags', list(meta.tags));
  set(metadata, 'source', list(meta.source));

  const portions = text(meta.portions);
  if (portions !== undefined) {
    if (/^\d+(\.\d+)?$/.test(portions) && Number(portions) > 0) metadata.portions = Number(portions);
    else issues.push({ key: 'portions', value: portions, reason: 'notANumber' });
  }
  set(metadata, 'makes', text(meta.makes));
  set(metadata, 'yield', list([portions, metadata.makes]));

  const image = meta[IMAGE_KEY];
  if (Array.isArray(image)) issues.push({ key: IMAGE_KEY, value: image, reason: 'list' });
  else set(metadata, 'image', text(image));
  set(metadata, 'imageAlt', text(meta[IMAGE_ALT_KEY]));

  for (const [name, key] of [
    ['published', PUBLISHED_KEY],
    ['updated', UPDATED_KEY],
  ] as const) {
    const value = meta[key];
    if (Array.isArray(value)) issues.push({ key, value, reason: 'list' });
    else {
      const date = text(value);
      if (date === undefined) continue;
      if (isIsoDate(date)) metadata[name] = date;
      else issues.push({ key, value: date, reason: 'notIsoDate' });
    }
  }

  for (const [name, key] of Object.entries(DURATION_KEYS) as [keyof AuthoredDurations, string][]) {
    const value = meta[key];
    if (value === undefined) continue;
    const minutes = durationMinutes(value);
    if (typeof minutes === 'number') metadata.durations[name] = minutes;
    else issues.push({ key, value, reason: minutes.reason });
  }
  const { prepTime, cookTime } = metadata.durations;
  if ((prepTime === undefined) !== (cookTime === undefined)) {
    const key = prepTime === undefined ? DURATION_KEYS.cookTime : DURATION_KEYS.prepTime;
    issues.push({ key, value: meta[key] ?? '', reason: 'unpaired' });
  }
  return metadata;
}

/** Reads one duration with Gram's own parser; anything it cannot read exactly is refused, never guessed. */
function durationMinutes(value: string | string[]): number | { reason: MetadataIssueReason } {
  if (Array.isArray(value)) return { reason: 'list' };
  const parsed = parseDuration(value);
  if (!parsed.ok) return { reason: parsed.reason };
  if (parsed.range) return { reason: 'range' };
  if (Math.round(parsed.minutes * 60) <= 0) return { reason: 'zero' };
  return parsed.minutes;
}

function set<K extends keyof RecipeMetadata>(
  target: RecipeMetadata,
  key: K,
  value: RecipeMetadata[K] | undefined,
): void {
  if (value !== undefined) target[key] = value;
}

/** The first value, trimmed; `undefined` when blank. */
function text(value: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  const trimmed = raw?.trim();
  return trimmed ? trimmed : undefined;
}

function list(value: string | readonly (string | undefined)[] | undefined): string[] | undefined {
  if (value === undefined) return undefined;
  const items = (Array.isArray(value) ? value : [value]) as (string | undefined)[];
  const kept = items.map((item) => item?.trim()).filter((item): item is string => !!item);
  return kept.length > 0 ? kept : undefined;
}
