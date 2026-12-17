# Presentation primitives: recorded run

- Node v22.23.5, linux-x64
- astro-gram dc7a696; Gram: parser 1.7.0, kitchen 1.7.0, modules 1.7.0, renderer 1.7.0, i18n 1.7.0
- gram-quarto 5d6febe (its `@gram-lang/renderer` 1.2.1, from its lockfile), amstram 7df7d8b (`src/format.ts` imports nothing)

## 1. Step text and numbering: astro-gram projection vs `sectionSteps()`

The second consumer (`text-consumer.ts`) writes each step from `stepSections()` in the
run sheet's convention (names only); `sectionSteps(…).text` is Gram's own. Only differing
steps are listed.

| Recipe | Steps | Same number | Same text |
|---|---|---|---|
| en/sampler.gram | 6 (ours 6) | 6 | 5 |
| en/plain.gram | 2 (ours 2) | 2 | 2 |
| fr/assortiment.gram | 6 (ours 6) | 6 | 5 |

| Recipe | Ordinal | astro-gram projection | Gram `sectionSteps` |
|---|---|---|---|
| en/sampler.gram | 3 | the egg with vanilla, then butter or margarine in the bowl. | the egg with vanilla, then butter (alt) in the bowl. |
| fr/assortiment.gram | 3 | les œuf avec vanille, puis beurre ou margarine dans le saladier. | les œuf avec vanille, puis beurre (alt.) dans le saladier. |

## 2. Token kinds: astro-gram `kindOf` vs kitchen `tokenKind()`

| Recipe | Mentions | Same kind | Differences |
|---|---|---|---|
| en/sampler.gram | 23 | 22 | `pan`: ours cookware, Gram ingredient |
| en/plain.gram | 6 | 6 | none |
| fr/assortiment.gram | 22 | 22 | none |

## 3. Step anchors: `GramSteps` ordinals vs JSON-LD `HowToStep.url`

| Recipe | Numbered steps | JSON-LD steps | Same anchors |
|---|---|---|---|
| en/sampler.gram | 6 | 6 | yes |
| en/plain.gram | 2 | 2 | yes |
| fr/assortiment.gram | 6 | 6 | yes |

## 4. Optional entries (#151): astro-gram rule vs Gram output

| Recipe | Shopping entries | Same flag | Section entries | Same flag | `usageIds` present |
|---|---|---|---|---|---|
| en/sampler.gram | 9 | 9 | 12 (ours 12) | 12 | yes |
| en/plain.gram | 4 | 4 | 4 (ours 4) | 4 | yes |
| fr/assortiment.gram | 9 | 9 | 11 (ours 11) | 11 | yes |

## 5. Quantities: third-party formatting vs `formatUsageQuantity()`

Amstram `amountText(formatQty())`, given each section mention as is (no scaling):

| Recipe | Mentions | Same text | Differences (Amstram → Gram) |
|---|---|---|---|
| en/sampler.gram | 14 | 13 | milk: "18 tbsp" → "1 cup + 2 tbsp" |
| en/plain.gram | 4 | 4 | none |
| fr/assortiment.gram | 13 | 8 | jus de citron: "1.5 c. à s." → "1 1/2 c. à s."; farine: "0.5 kg" → "1/2 kg"; sucre: "1.5 tasse" → "1 1/2 tasse"; lait: "0.75 L" → "3/4 l"; œufs: "2–3" → "2-3" |

gram-quarto `toSnippetHTML()` ingredient lines vs `formatUsageQuantity()` and the registry name:

| Recipe | Lines | Found in Gram lines | Not found |
|---|---|---|---|
| en/sampler.gram | throws: Cannot read properties of undefined (reading 'filter') | | |
| en/plain.gram | 5 | 4 | skillet |
| fr/assortiment.gram | throws: Cannot read properties of undefined (reading 'filter') | | |

## 6. Runtime import closure of `src/view.ts`

- Files: `src/view.ts`, `src/diagnostics.ts`, `src/meta.ts`, `src/date.ts`, `src/optional.ts`
- Packages: `@gram-lang/i18n`, `@gram-lang/kitchen`, `@gram-lang/renderer`
- DOM or Astro globals: none
