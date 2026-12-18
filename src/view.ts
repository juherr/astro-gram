// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later
//
// See LICENSE-EXCEPTIONS.md for the additional permissions
// granted under Section 7 of the GPLv3.

/**
 * What the native components show, read from the compiled model with the
 * official Gram helpers only: Gram aggregates and formats, this module picks
 * the fields. Token kinds it does not know fall back to plain text. When a
 * Gram function itself throws, the build fails with a `GramRenderError`;
 * `astro dev` logs a warning and shows a fallback instead.
 */
import { getDictionary } from '@gram-lang/i18n';
import {
  aggregateSectionIngredients,
  intermediateLabel,
  tokenKind,
  type AggregatedIngredient,
  type StepToken,
  type Usage,
} from '@gram-lang/kitchen';
import type { ComposedSection } from '@gram-lang/modules';
import {
  formatDecimalToFraction,
  formatDuration,
  formatRelative,
  formatTemperature,
  formatTimerDuration,
  formatUsageQuantity,
  getQty,
  joinStepTokens,
} from '@gram-lang/renderer';
import type { GramRecipeData } from './compile.ts';
import { GramRenderError } from './diagnostics.ts';
import type { RecipeJsonLdOptions } from './json-ld.ts';
import { recipeMetadata } from './meta.ts';
import { isOptional } from './optional.ts';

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
  /** With `group: 'section'`, only the section at this index of `recipe.sections`. */
  section?: number | undefined;
}

/**
 * The section at `index` of `sections`, for the `section` option of the views:
 * an index outside the recipe is a mistake of the page, reported as such.
 */
function oneSection<T>(sections: readonly T[], index: number): T {
  const section = Number.isInteger(index) ? sections[index] : undefined;
  if (section === undefined) {
    throw new RangeError(
      `astro-gram: section ${index} does not exist; the recipe has ${sections.length} sections, numbered from 0.`,
    );
  }
  return section;
}

type Item = Record<string, unknown>;

/**
 * The UI language: the prop, then the recipe's `language` (as
 * `recipeMetadata()` reads it), then the loader's default language
 * (`astroGram.lang`), then English. The loader renders with it too.
 */
export function resolveLang(recipe: GramRecipeData, lang?: string): string {
  return (lang === '' ? undefined : lang) ?? recipeMetadata(recipe).language ?? recipe.astroGram?.lang ?? 'en';
}

/**
 * `text` lowercased by the rules of `lang`, or by the default rules when the
 * runtime rejects the tag (`fr_FR`, an empty string): the language is the
 * author's frontmatter or the site's prop, never validated.
 */
export function localeLowerCase(text: string, lang: string): string {
  try {
    return text.toLocaleLowerCase(lang);
  } catch (error) {
    if (error instanceof RangeError) return text.toLowerCase();
    throw error;
  }
}

/** The UI strings of `@gram-lang/renderer`, in `lang`. */
export function rendererStrings(lang: string) {
  return getDictionary(lang).renderer;
}

/**
 * astro-gram's labels for the metrics `@gram-lang/i18n` has no string for,
 * in the languages it has a dictionary for. Remove an entry once Gram ships
 * its own (see the roadmap's upstream proposals).
 */
const fallbackMetricLabels = {
  en: { cookTime: 'Cook time', makes: 'Makes' },
  fr: { cookTime: 'Temps de cuisson', makes: 'Quantité' },
} as const satisfies Record<string, Partial<Record<MetricName, string>>>;

/**
 * The labels of the metrics Gram has no UI string for (`cookTime`, `makes`),
 * in `lang`: picked as `getDictionary` picks Gram's, by the first subtag,
 * lower-cased, falling back to English.
 */
export function metricLabels(lang: string): { cookTime: string; makes: string } {
  const code = (lang.split('-')[0] || 'en').toLowerCase();
  return Object.hasOwn(fallbackMetricLabels, code)
    ? fallbackMetricLabels[code as keyof typeof fallbackMetricLabels]
    : fallbackMetricLabels.en;
}

/** How a composed section names its origin, as the renderer does: the module title, else its binding. */
export function moduleLabel(
  module: Pick<NonNullable<ComposedSection['module']>, 'binding' | 'title'> | undefined,
): string | undefined {
  return module ? (module.title ?? module.binding) : undefined;
}

/** An HTML id under `prefix`, so several recipes on one page do not collide. */
export function domId(prefix: string, ...parts: (string | number)[]): string {
  return [prefix, ...parts].join('-').replace(/\s+/g, '-');
}

/**
 * The HTML id `GramSteps` gives its `n`th step, counted across the recipe from
 * 1, and the fragment of the step's `url` in the structured data.
 */
export function stepDomId(prefix: string, n: number): string {
  return domId(prefix, 'step', n);
}

/**
 * The sections whose steps the page shows beside section `section` shown
 * alone: that section and the `linked` ones. An index outside the recipe
 * throws a `RangeError`; call it before taking an id prefix, so an invalid
 * index reserves none.
 */
export function shownSections(recipe: GramRecipeData, section: number, linked: readonly number[] = []): Set<number> {
  const sections = list(recipe.sections);
  const shown = new Set([section, ...linked]);
  for (const index of shown) oneSection(sections, index);
  return shown;
}

/**
 * The ids a reference to each section of `recipe` links to, by section index
 * (`<prefix>-steps-<n>`), for the `shown` sections (from `shownSections()`);
 * no link to any other, which may not be on the page.
 */
export function sectionLinkIds(
  recipe: GramRecipeData,
  prefix: string,
  shown: ReadonlySet<number>,
): (string | undefined)[] {
  return list(recipe.sections).map((_, index) => (shown.has(index) ? domId(prefix, 'steps', index) : undefined));
}

export interface ComponentIdPrefixOptions {
  /**
   * The component type: prefixes are allocated per type, so one recipe's
   * components share a prefix. A composition (`GramRecipeView`) names every
   * type it shows and gets one prefix free for all of them.
   */
  component: string | readonly string[];
  /** `Astro.locals`: one object per page render, read as a key, never written. */
  locals: object;
  /** The `idPrefix` prop: used as given, never suffixed; a later default prefix avoids it. */
  idPrefix?: string | undefined;
  /**
   * The `section` prop: the instance shows only this section. Instances of
   * different sections of a recipe share a prefix, so their step ids are the
   * ones of the whole recipe; a second copy of a section, or the whole recipe
   * next to one of its sections, gets the next prefix. Only sections of the
   * same recipe share one: another recipe whose id gives the same prefix gets
   * the next.
   */
  section?: number | undefined;
}

/**
 * Per page render (`Astro.locals`), the prefixes already handed out, keyed by
 * component type and prefix, each with the recipe that took it: its entry id,
 * else its object.
 */
const allocatedByRender = new WeakMap<object, Map<string, unknown>>();

/**
 * The prefix of a component's HTML ids. Without `idPrefix`: `astro-gram-`
 * and the entry id (`astroGram.id`, made safe for an id and a fragment), else
 * Gram's title slug, else `recipe`. Prefixes are unique per component type
 * and page render: a prefix already handed out (to another instance, another
 * entry whose id gives the same or a suffixed prefix, or an explicit
 * `idPrefix`) gets the first free `-2`, `-3`…, so which copy is suffixed
 * follows render order. An explicit `idPrefix` is returned as given: the site
 * keeps it unique.
 */
export function componentIdPrefix(recipe: GramRecipeData, options: ComponentIdPrefixOptions): string {
  let allocated = allocatedByRender.get(options.locals);
  if (!allocated) {
    allocated = new Map();
    allocatedByRender.set(options.locals, allocated);
  }
  const { section } = options;
  const components = typeof options.component === 'string' ? [options.component] : options.component;
  const owner: unknown = recipe.astroGram?.id ?? recipe;
  // The whole recipe takes `<component>`; section n takes `<component>#n`, and
  // `<component>#` records which recipe's sections took the prefix.
  const takenBy = (component: string, prefix: string) => {
    const key = (part = '') => `${component}${part} ${prefix}`;
    if (allocated.has(key())) return true;
    if (section === undefined) return allocated.has(key('#'));
    return allocated.has(key(`#${section}`)) || (allocated.has(key('#')) && allocated.get(key('#')) !== owner);
  };
  const taken = (prefix: string) => components.some((component) => takenBy(component, prefix));
  const take = (prefix: string) => {
    for (const component of components) {
      if (section === undefined) allocated.set(`${component} ${prefix}`, owner);
      else allocated.set(`${component}#${section} ${prefix}`, owner).set(`${component}# ${prefix}`, owner);
    }
  };
  if (options.idPrefix !== undefined) {
    take(options.idPrefix);
    return options.idPrefix;
  }
  const entryId = recipe.astroGram?.id;
  const base = `astro-gram-${entryId === undefined ? (recipe.slug ?? 'recipe') : entryId.replace(/[^A-Za-z0-9_-]/g, '-')}`;
  let prefix = base;
  for (let n = 2; taken(prefix); n++) prefix = `${base}-${n}`;
  take(prefix);
  return prefix;
}

export function ingredientGroups(recipe: GramRecipeData, options: IngredientGroupsOptions): IngredientGroupView[] {
  const strings = rendererStrings(options.lang);
  if (options.group === 'recipe') {
    if (options.section !== undefined)
      throw new TypeError('astro-gram: the section option applies to group "section" only.');
    // An alternative's options are mentions of their own: each keeps its own marker.
    const items = list(recipe.shopping_list).map((item) =>
      ingredientView(recipe, item, options.lang, strings.or, true),
    );
    return items.length > 0 ? [{ items }] : [];
  }
  const sections = list(recipe.sections);
  const selected = options.section === undefined ? sections : [oneSection(sections, options.section)];
  return selected.flatMap((section): IngredientGroupView[] => {
    const items = safely<AggregatedIngredient[]>(
      recipe,
      'aggregateSectionIngredients',
      () => aggregateSectionIngredients(list(section.ingredients)),
      [],
    ).map((agg) => ingredientView(recipe, sectionItem(agg), options.lang, strings.or, false));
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

function ingredientView(
  recipe: GramRecipeData,
  raw: unknown,
  lang: string,
  or: string,
  buying: boolean,
): IngredientView {
  const item = asItem(raw);
  if (item.type === 'alternative' && Array.isArray(item.options)) {
    const options = item.options.map((option) => ingredientView(recipe, option, lang, or, buying));
    return {
      kind: 'alternative',
      name: options.map((o) => o.name).join(` ${or} `),
      quantity: '',
      optional: false,
      options,
    };
  }
  const view: IngredientView = {
    kind: item.type === 'reference' ? 'reference' : 'ingredient',
    name: ingredientName(recipe, item),
    quantity: safely(recipe, 'formatUsageQuantity', () => formatUsageQuantity(item, { lang, buying }), ''),
    optional: isOptional(item),
  };
  if (typeof item.preparation === 'string' && item.preparation) view.preparation = item.preparation;
  return view;
}

/**
 * The entry `record` holds under `key` as its own property, else `undefined`:
 * the key comes from the recipe text, and an ingredient or tool named
 * `constructor` must not read `Object.prototype` (#112).
 */
export function ownEntry<T>(record: Readonly<Record<string, T>> | undefined, key: string): T | undefined {
  return record !== undefined && Object.hasOwn(record, key) ? record[key] : undefined;
}

/**
 * The name a step mention shows instead of the registry name
 * (`@eggs:egg{1}`, `@&eggs:egg{}`, `#frying pan:skillet{}`), else `''`.
 * `GramSteps` and the JSON-LD `recipeInstructions` share it (#114).
 */
export function mentionAlias(item: Readonly<Record<string, unknown>>): string {
  return text(item.alias);
}

/** The registry name (step tokens and section entries carry only an id), else the entry's own. */
export function ingredientName(recipe: GramRecipeData, item: Item): string {
  const id = typeof item.id === 'string' ? item.id : '';
  const entry = id ? ownEntry(recipe.registry?.ingredients, id) : undefined;
  const name = entry?.name ?? item.name ?? id;
  return typeof name === 'string' ? name : String(name);
}

function list<T>(value: readonly T[] | undefined | null): T[] {
  return Array.isArray(value) ? value.filter((item) => item !== null && item !== undefined) : [];
}

/**
 * `compute`, a call to the official Gram function `gramFunction`. When it
 * throws, the build fails with a `GramRenderError` naming the recipe, as the
 * loader fails on an invalid recipe; in dev, a warning is logged and
 * `fallback` is shown instead.
 */
function safely<T>(recipe: GramRecipeData, gramFunction: string, compute: () => T, fallback: T): T {
  try {
    return compute();
  } catch (cause) {
    const error = new GramRenderError(recipe.title || recipe.slug || 'untitled', gramFunction, cause);
    if (!isDev()) throw error;
    console.warn(`[astro-gram] ${error.message} (dev: showing a fallback; the build fails)`);
    return fallback;
  }
}

/** Whether Vite runs in dev (`astro dev`); anywhere else counts as a build. */
function isDev(): boolean {
  // Written out in full: Vite replaces `import.meta.env` by its own value, and only this spelling.
  return import.meta.env?.DEV === true;
}

/** The layouts of `GramRecipeView`, static compositions of the native components. */
export type GramRecipeLayout = 'classic' | 'compact' | 'inline' | 'preparations';

export type MetricName = 'portions' | 'makes' | 'prepTime' | 'cookTime' | 'totalTime' | 'activeTime' | 'idleTime';

export interface MetricView {
  name: MetricName;
  /** Formatted by Gram (`formatDecimalToFraction`, `formatDuration`), or the frontmatter text. */
  value: string;
  /** An HTML duration (`PT1H30M`), for a time. */
  duration?: string;
  /** A time of Gram's schedule, which counts its own default durations, not one the author wrote. */
  estimate: boolean;
}

export interface MetricsOptions {
  lang: string;
  /** The same choice as `GramJsonLd`'s: `authored` (default) or `computed`. */
  durations?: RecipeJsonLdOptions['durations'];
}

/**
 * The portions, the yield and the times of a recipe. Authored values are read
 * by `recipeMetadata()`, all of them: a `prep_time` without a `cook_time` is
 * shown, since pairing them is a rule of the structured data only. With
 * `durations: 'computed'`, the times of Gram's schedule are added as
 * estimates; the total and the prep time are the authored ones when there
 * are (the total as in the structured data), so each shows once. Labels are the caller's: Gram's UI strings, and
 * `metricLabels()` for the metrics Gram has none for.
 */
export function metricsView(recipe: GramRecipeData, options: MetricsOptions): MetricView[] {
  const { lang } = options;
  const meta = recipeMetadata(recipe);
  const metrics: MetricView[] = [];
  if (meta.portions !== undefined) {
    metrics.push({
      name: 'portions',
      value: formatDecimalToFraction(meta.portions, undefined, { lang }),
      estimate: false,
    });
  }
  if (meta.makes !== undefined) metrics.push({ name: 'makes', value: meta.makes, estimate: false });
  const time = (name: MetricName, minutes: unknown, estimate: boolean): void => {
    if (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes <= 0) return;
    const metric: MetricView = { name, value: formatDuration(minutes, lang), estimate };
    const duration = htmlDuration(minutes);
    if (duration) metric.duration = duration;
    metrics.push(metric);
  };
  const { prepTime, cookTime, totalTime } = meta.durations;
  time('prepTime', prepTime, false);
  time('cookTime', cookTime, false);
  const schedule = options.durations === 'computed' ? asItem(recipe.schedule) : undefined;
  if (totalTime !== undefined) time('totalTime', totalTime, false);
  else if (schedule) time('totalTime', schedule.totalTime, true);
  if (schedule) {
    time('activeTime', schedule.activeTime, true);
    if (prepTime === undefined) time('prepTime', schedule.preparationTime, true);
    time('idleTime', schedule.idleTime, true);
  }
  return metrics;
}

/** One piece of a step, in reading order; `space` says whether a space follows it. */
export type StepPartView = (
  | { kind: 'text'; text: string }
  /** `parent`: what a composite ingredient is taken from (`@zest{}<@lemon{2}`), amount first: `2 lemon`. */
  | { kind: 'ingredient'; name: string; quantity: string; preparation?: string; optional: boolean; parent?: string }
  | { kind: 'cookware'; name: string; quantity?: string }
  | { kind: 'alternative'; options: StepPartView[] }
  /** `target`: the index of the section whose output it is, when that section is in the recipe. */
  | { kind: 'reference'; name: string; quantity: string; target?: number }
  /**
   * `duration`: an HTML duration (`PT10M`), only for a single timer. `name`:
   * the timer's own name (`~eggs{3min}`). `ratio`: the ratio it was computed
   * from (`15 min / 500 g of roast`).
   */
  | { kind: 'timer'; text: string; passive: boolean; duration?: string; name?: string; ratio?: string }
  | { kind: 'temperature'; text: string; note?: string }
  | { kind: 'checkpoint'; state: string; note?: string }
  /** An inline comment, shown as the note numbered `index`. */
  | { kind: 'note'; index: number }
) & { space: boolean };

export interface StepView {
  /** The number the renderer gives the step: it restarts in each section and skips comments. */
  number: number;
  /** The step's place in the whole recipe (`stepOrdinals`), from 1: its id is `stepDomId(prefix, ordinal)`. */
  ordinal: number;
  action?: string;
  parts: StepPartView[];
  /** The names of the intermediate preparations the step declares (`->&dough`). */
  results: string[];
}

export type StepBlockView = { kind: 'steps'; start: number; steps: StepView[] } | { kind: 'comment'; text: string };

export interface StepSectionView {
  title?: string;
  /** The module a composed section comes from (`moduleLabel`). */
  origin?: string;
  /** The intermediate preparation the section makes (`## Dough ->&dough`). */
  output?: string;
  /** Runs of numbered steps, split by the standalone comments between them. */
  blocks: StepBlockView[];
}

export interface StepsView {
  sections: StepSectionView[];
  /** The inline comments of every step, in order: the renderer numbers them across the recipe. */
  notes: string[];
}

/**
 * The one numbering of a recipe's steps across its sections, from 1, keyed by
 * the compiled step object: `GramSteps` ids (`stepDomId`) and the structured
 * data step urls both read it, so the two can never count differently.
 * Recomputed on every call, from the recipe as it is.
 */
export function stepOrdinals(recipe: GramRecipeData): ReadonlyMap<unknown, number> {
  const ordinals = new Map<unknown, number>();
  for (const section of list(recipe.sections)) {
    for (const step of list(section.steps)) if (asItem(step).type === 'step') ordinals.set(step, ordinals.size + 1);
  }
  return ordinals;
}

/** The ordinal of `step` in `ordinals`; a step `stepOrdinals` did not number is a bug, never a silent `0`. */
export function stepOrdinal(ordinals: ReadonlyMap<unknown, number>, step: unknown): number {
  const ordinal = ordinals.get(step);
  if (ordinal === undefined)
    throw new Error('astro-gram: a step has no ordinal; stepOrdinals() was given another recipe.');
  return ordinal;
}

/** The steps of a recipe, token by token, with the text the renderer shows or hides in tooltips. */
export interface StepSectionsOptions {
  lang: string;
  /**
   * Only the section at this index of `recipe.sections`, with its notes; its
   * steps keep their recipe-wide ordinals (`stepOrdinals`), so their ids and
   * the structured data's step URLs stay the same.
   */
  section?: number | undefined;
}

export function stepSections(recipe: GramRecipeData, options: StepSectionsOptions): StepsView {
  const notes: string[] = [];
  const sections = list(recipe.sections);
  const outputs = sections.map((section) => section.intermediate_preparation);
  const ordinals = stepOrdinals(recipe);
  const selected = options.section === undefined ? sections : [oneSection(sections, options.section)];
  const view = selected.map((section): StepSectionView => {
    const blocks: StepBlockView[] = [];
    // One array per section: `tokenKind` caches its cookware index by the array itself.
    const cookware = list(section.cookware);
    let number = 0;
    for (const raw of list(section.steps)) {
      const block = asItem(raw);
      if (block.type === 'comment') {
        blocks.push({ kind: 'comment', text: text(block.value).trim() });
      } else if (block.type === 'step') {
        number += 1;
        let run = blocks.at(-1);
        if (run?.kind !== 'steps') blocks.push((run = { kind: 'steps', start: number, steps: [] }));
        const ordinal = stepOrdinal(ordinals, raw);
        run.steps.push({
          ...stepView(recipe, block, number, { lang: options.lang, notes, outputs, cookware }),
          ordinal,
        });
      }
    }
    const result: StepSectionView = { blocks };
    if (section.title) result.title = section.title;
    const origin = moduleLabel(section.module);
    if (origin) result.origin = origin;
    if (section.intermediate_preparation) {
      const id = section.intermediate_preparation;
      result.output = safely(
        recipe,
        'intermediateLabel',
        () => intermediateLabel(recipe.registry?.ingredients ?? {}, id),
        id,
      );
    }
    return result;
  });
  return { sections: view, notes };
}

interface StepContext {
  lang: string;
  /** The cookware of the step's section: it tells an ingredient from a piece of cookware (`tokenKind`). */
  cookware: readonly Usage[];
  notes: string[];
  outputs: (string | undefined)[];
}

function stepView(recipe: GramRecipeData, step: Item, number: number, context: StepContext): Omit<StepView, 'ordinal'> {
  const content = (Array.isArray(step.content) ? step.content : []).filter(
    (token) => token !== null && token !== undefined,
  );
  const results = content
    .filter((token) => asItem(token).type === 'declaration')
    .map((token) => declarationName(recipe, asItem(token)));
  // The renderer shows declarations after the text, and trims the text before an inline comment.
  const tokens = trimBeforeComments(content.filter((token) => asItem(token).type !== 'declaration'));
  const parts = tokens.map((token, i) => ({
    ...partView(recipe, token, context),
    space: hasSpaceAfter(recipe, token, tokens[i + 1]),
  }));
  const view: Omit<StepView, 'ordinal'> = { number, parts, results };
  if (typeof step.action === 'string' && step.action) view.action = step.action;
  return view;
}

function partView(recipe: GramRecipeData, token: unknown, context: StepContext): PartOf<StepPartView['kind']> {
  if (typeof token === 'string') return { kind: 'text', text: token };
  const item = asItem(token);
  const { lang } = context;
  switch (kindOf(recipe, item, context.cookware)) {
    case 'ingredient': {
      const view: PartOf<'ingredient'> = {
        kind: 'ingredient',
        name: mentionAlias(item) || ingredientName(recipe, item),
        quantity: safely(recipe, 'formatUsageQuantity', () => formatUsageQuantity(item, { lang }), ''),
        optional: Array.isArray(item.modifiers) && item.modifiers.includes('optional'),
      };
      if (typeof item.preparation === 'string' && item.preparation) view.preparation = item.preparation;
      const parent = compositeParent(recipe, item.composite, lang);
      if (parent) view.parent = parent;
      return view;
    }
    case 'cookware': {
      const id = text(item.id);
      const view: PartOf<'cookware'> = {
        kind: 'cookware',
        name: mentionAlias(item) || ownEntry(recipe.registry?.cookware, id)?.name || id,
      };
      // The renderer shows a count other than one only in a tooltip (`×2`).
      const qty = safely(recipe, 'getQty', () => getQty(item, { lang }), undefined);
      if (qty && qty.value !== null && String(qty.value) !== '1') view.quantity = `×${qty.text ?? qty.value}`;
      return view;
    }
    case 'alternative':
      return Array.isArray(item.options)
        ? {
            kind: 'alternative',
            options: item.options.map((option) => ({ ...partView(recipe, option, context), space: false })),
          }
        : { kind: 'text', text: '' };
    case 'reference': {
      const id = text(item.id);
      const view: PartOf<'reference'> = {
        kind: 'reference',
        name: ownEntry(recipe.registry?.ingredients, id)?.name ?? (text(item.name) || id),
        quantity: safely(recipe, 'formatUsageQuantity', () => formatUsageQuantity(item, { lang }), ''),
      };
      const target = id ? context.outputs.indexOf(id) : -1;
      if (target >= 0) view.target = target;
      return view;
    }
    case 'timer': {
      const view: PartOf<'timer'> = {
        kind: 'timer',
        text: safely(recipe, 'formatTimerDuration', () => formatTimerDuration(item, lang), text(item.raw)),
        passive: item.isPassive === true,
      };
      const quantity = asItem(item.quantity);
      if (quantity.type === 'single' && typeof item.minutes === 'number') {
        const duration = htmlDuration(item.minutes);
        if (duration) view.duration = duration;
      }
      if (text(item.name)) view.name = text(item.name);
      // The renderer's `relativeRow`: a ratio is shown once it resolved to a duration.
      const ratio =
        item.ratio && item.minutes !== undefined
          ? safely(recipe, 'formatRelative', () => formatRelative(item.ratio, lang), undefined)
          : undefined;
      if (ratio) view.ratio = ratio;
      return view;
    }
    case 'temperature':
      return withNote(
        {
          kind: 'temperature',
          text: safely(recipe, 'formatTemperature', () => formatTemperature(item, lang), text(item.text)),
        },
        item.note,
      );
    case 'checkpoint':
      return withNote({ kind: 'checkpoint', state: text(item.state) }, item.note);
    case 'comment':
      context.notes.push(text(item.value).trim());
      return { kind: 'note', index: context.notes.length };
    default:
      return { kind: 'text', text: text(item.value) };
  }
}

/**
 * The kind of a token, by Gram's `tokenKind`: ingredients and cookware carry no
 * `type`, and only the section's cookware list tells them apart when they share
 * an id (`@pan{1}` beside `#pan`). A token with neither a type nor an id is
 * `unknown` (shown as text), as is any kind this module does not know, and,
 * in dev, a token `tokenKind` throws on (see `safely`).
 */
function kindOf(recipe: GramRecipeData, item: Item, cookware: readonly Usage[]): string {
  if (!text(item.type) && typeof item.id !== 'string') return 'unknown';
  // The view reads tokens as untyped JSON; `tokenKind` takes Gram's `StepToken`.
  const kind: string = safely(
    recipe,
    'tokenKind',
    () => tokenKind(item as unknown as StepToken, { cookware }),
    'unknown',
  );
  return kind === 'group' ? 'alternative' : kind;
}

/** The renderer's "Taken from" value of a composite: the parent's amount (as a step reads it) and name. */
function compositeParent(recipe: GramRecipeData, composite: unknown, lang: string): string | undefined {
  const { parent, quantity, unit, parts } = asItem(composite);
  if (typeof parent !== 'string' || !parent) return undefined;
  const name = ownEntry(recipe.registry?.ingredients, parent)?.name || parent;
  const amount = safely(
    recipe,
    'formatUsageQuantity',
    () => formatUsageQuantity({ qty: quantity, unit, parts }, { lang, buying: false }),
    '',
  );
  return amount ? `${amount} ${name}` : name;
}

function declarationName(recipe: GramRecipeData, item: Item): string {
  const id = text(item.id);
  return (id && ownEntry(recipe.registry?.ingredients, id)?.name) || text(item.name) || id;
}

/**
 * The space Gram puts after a token, by `joinStepTokens`' own rule: called on
 * the pair alone, it returns that space or nothing. Elements are spaceable,
 * text and inline comments are not, as in the renderer's HTML view.
 */
function hasSpaceAfter(recipe: GramRecipeData, token: unknown, next: unknown): boolean {
  if (next === undefined) return false;
  const spaceable = (t: unknown) => t === token && typeof t !== 'string' && asItem(t).type !== 'comment';
  // The view reads tokens as untyped JSON (unknown kinds fall back to text); `joinStepTokens` takes Gram's `StepToken`.
  return safely(
    recipe,
    'joinStepTokens',
    () => joinStepTokens([token, next] as StepToken[], () => '', spaceable) !== '',
    false,
  );
}

/** The renderer's (unexported) `trimBeforeComments`: no space is left before an inline comment's marker. */
function trimBeforeComments(tokens: unknown[]): unknown[] {
  const out = [...tokens];
  out.forEach((token, i) => {
    if (asItem(token).type !== 'comment') return;
    for (let j = i - 1; j >= 0; j--) {
      const previous = out[j];
      if (typeof previous !== 'string') break;
      const trimmed = previous.replace(/\s+$/u, '');
      out[j] = trimmed;
      if (trimmed !== '') break;
    }
  });
  return out;
}

/** A valid HTML duration string (`PT1H30M`) for a number of minutes, in whole seconds. */
function htmlDuration(minutes: number): string | undefined {
  if (!Number.isFinite(minutes) || minutes < 0) return undefined;
  const seconds = Math.round(minutes * 60);
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const time = `${h ? `${h}H` : ''}${m ? `${m}M` : ''}${s || seconds === 0 ? `${s}S` : ''}`;
  return `PT${time}`;
}

function withNote<T extends { kind: 'temperature' | 'checkpoint' }>(view: T, note: unknown): T & { note?: string } {
  return typeof note === 'string' && note ? { ...view, note } : view;
}

function asItem(value: unknown): Item {
  // Gram's item and token interfaces have no index signature, and `formatUsageQuantity` takes `Record<string, unknown>`.
  return typeof value === 'object' && value !== null ? (value as Item) : {};
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
type PartOf<K extends StepPartView['kind']> = DistributiveOmit<Extract<StepPartView, { kind: K }>, 'space'>;
