import type { GramRecipeData } from './compile.ts';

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
  /** Values that were read but not kept, with the reason. */
  issues: MetadataIssue[];
}

export type MetadataIssueReason = 'notANumber';

export interface MetadataIssue {
  key: string;
  value: string | string[];
  reason: MetadataIssueReason;
}

type Meta = Record<string, string | string[] | undefined>;

/** Reads the frontmatter of a compiled recipe with the types Gram gives its keys. */
export function recipeMetadata(recipe: GramRecipeData): RecipeMetadata {
  const meta = (recipe.meta ?? {}) as Meta;
  const issues: MetadataIssue[] = [];
  const metadata: RecipeMetadata = { issues };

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
  return metadata;
}

function set<K extends keyof RecipeMetadata>(target: RecipeMetadata, key: K, value: RecipeMetadata[K] | undefined): void {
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
