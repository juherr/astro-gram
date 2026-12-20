# Spike: portable presentation primitives across Astro, Quarto and Amstram (#180)

Time-boxed research for [#180](https://github.com/juherr/astro-gram/issues/180), evidence for the
architecture decision of [#143](https://github.com/juherr/astro-gram/issues/143), proposed as
[ADR-0015](../../docs/adr/0015-upstream-first-modular-recipe-views.md). This folder is evidence,
not part of the package: it is outside `files`, the vitest projects, the `tsconfig.json`
program and `bun.lock`, adds no dependency and changes no gate, no component and no output.
No third-party code is copied here: Quarto's and Amstram's modules are imported from checkouts
given on the command line.

**Outcome.** Gram already ships most of what the three consumers rewrite by hand, and its
format 2 RFC ([gram#535], proposed for 1.8 opt-in and 2.0 by default, not a delivered schedule)
would provide more of it as data. One real gap was found in astro-gram (`@pan{1}` beside `#pan`
is shown as cookware), fixed by Gram's `tokenKind` from 1.7.0. On the tested fixtures, the
optional flags of #151 agree with Gram's own at the floor and at the latest version (scope in
finding 4). The step projection of `src/view.ts` is already portable (a plain Node consumer
writes text and Markdown from it, no DOM, no Astro, only `@gram-lang/*`), so nothing is
extracted: it stays in the adapter. Every candidate's disposition is in the table below.

## Run it

```bash
bun install                       # at the repository root: the spike imports src/
git clone https://github.com/antoinelucasfra/gram-quarto /tmp/gram-quarto
git -C /tmp/gram-quarto checkout 5d6febe
(cd /tmp/gram-quarto && npm ci --ignore-scripts)       # its own lockfile: @gram-lang/renderer 1.2.1
git clone https://github.com/almarzn/amstram /tmp/amstram
git -C /tmp/amstram checkout 7df7d8b                    # format.ts imports nothing
cd spikes/presentation-primitives
node run.ts --quarto /tmp/gram-quarto --amstram /tmp/amstram > results/gram-1.7.0.md
node bundle.ts                    # client bundle sizes, Markdown on stdout
```

Needs Node ≥ 22.23.4 (type stripping). `run.ts` reports the Gram version that resolves from the
repository; the floor and latest runs were made in a throwaway copy of the repository with
`bun add --exact @gram-lang/{i18n,kitchen,modules,parser,renderer}@<version>`, nothing of which
is committed. Both scripts take a few seconds.

| File | What it is |
|---|---|
| `fixtures/en/sampler.gram`, `fixtures/fr/assortiment.gram` | synthetic EN/FR recipes: fractions, compound quantities (`1 cup + 2 tbsp`), ranges, aliases (`@eggs:egg`, `@&eggs:egg`), optional and required mentions of one ingredient, an alternative, an intermediate (`->&dough`, `&dough{}`), a `@use`d module, sections, a standalone and an inline comment, named, ranged and passive timers, a temperature, a checkpoint, and an ingredient sharing its id with a piece of cookware (`@pan{1}`, `#pan`) |
| `fixtures/en/plain.gram` | no comment, no module: the simplest input every consumer can read |
| `text-consumer.ts` | the second, non-Astro consumer: text and Markdown from `stepSections()` |
| `run.ts` | the matrix: step text and numbering, token kinds, anchors, optional flags, third-party quantities, the import closure of `src/view.ts` |
| `bundle.ts` | what each client need of the roadmap would ship to the browser through Vite |
| `results/gram-1.6.4.md`, `gram-1.7.0.md`, `gram-1.7.1.md` | recorded runs at the floor, the lockfile and the latest Gram (Linux x64, Node 22.23.5, `src/` as of c6b027d; the floor and latest runs were made in a copy of `main` plus this folder, hence the commit their header shows) |
| `results/bundle.md` | the recorded bundle sizes (Vite 8.4.1, Gram 1.7.0) |

### Method

- **One compilation for every consumer.** Each recipe is compiled once by astro-gram's
  `compileGramFile` and the composed result is given to every consumer, so module resolution
  stays out of the rendering comparison. Module support is recorded on its own: astro-gram and
  Amstram compose `@use` with `@gram-lang/modules` (`loadModuleGraph`, `composeRecipe`);
  gram-quarto's `compile.mjs` calls `kitchen.compile` on one parsed file, so `@use` is not
  resolved there at all. That is unsupported module resolution, not a rendering difference.
- **Against official functions.** Step text against `sectionSteps(…).text` (the run sheet's
  plain line), token kinds against kitchen `tokenKind()`, quantities against
  `formatUsageQuantity()`, optional flags against the `modifiers` Gram writes on shopping and
  aggregated section entries, anchors against `recipeToJsonLd()`'s `HowToStep.url`.
- **A failure is a result.** A consumer that throws is recorded as throwing; its input is not
  changed to make it pass.
- **Revisions.** gram-quarto 5d6febe (1.1.0, `@gram-lang/*` ^1.2.1, installed from its own
  `package-lock.json` with `npm ci`: renderer 1.2.1, of which the snippet imports only
  `escapeHtml`) and Amstram 7df7d8b (0.1.0, GPL-3.0-or-later; `src/format.ts` imports nothing, so
  no install), the revisions #180 links. Each recorded run prints them in its header.

## Findings

Recorded runs: [`results/gram-1.6.4.md`](results/gram-1.6.4.md) (floor),
[`results/gram-1.7.0.md`](results/gram-1.7.0.md) (lockfile),
[`results/gram-1.7.1.md`](results/gram-1.7.1.md) (latest, identical to 1.7.0 but for the
version line).

1. **Step numbering matches Gram's** on every step at every version (14 of 14): the number
   restarts in each section and skips standalone comments, as `sectionSteps` numbers them.
2. **Step text matches Gram's** but for the alternative, by choice: Gram's run sheet line writes
   `butter (alt)`, the projection keeps both options (`butter or margarine`, `beurre ou
   margarine` with Gram's own `or`). A layout choice, not a gap.
3. **One real gap in astro-gram**: `@pan{1}` written beside `#pan` is an ingredient for Gram and
   cookware for `GramSteps` (22 of 23 kinds agree on the English sampler). `view.ts`' `kindOf`
   looks the id up in the registry, which cannot tell the two apart when they share an id;
   kitchen's `tokenKind(token, section)` can, from 1.7.0 only. It does not touch the JSON-LD,
   whose instructions are text.
4. **Optional flags (#151)**, in the scope tested: astro-gram's computation and Gram's own
   `modifiers` agree on the non-alternative shopping entries and on the section entries of the
   three fixtures, at 1.6.4 and at 1.7.x, including an ingredient written once `@?` and once
   required (required). The comparison leaves out alternatives (and has no composite), pairs
   section entries by position, not by identity, and does not read the public outputs
   (`GramIngredients`, `GramJsonLd`). It is a signal for #151, not a proof of parity: #151 has to
   check those outputs. `usageIds` exists from 1.7.0 only.
5. **Anchors**, in the scope tested: with one fixed prefix, the step ordinals and the JSON-LD
   `HowToStep.url` fragments are the same on every recipe; both read `stepOrdinals()`. It does
   not check that rendered ids are unique on a page, nor which steps instance a page's JSON-LD
   points to when several views show one recipe (ADR-0015, Decision 6).
6. **Amstram's quantities** differ from `formatUsageQuantity` on 1 of 18 English and 5 of 13
   French mentions. Four are its own typography (decimals for fractions, `L` for `l`, an en dash
   in ranges) and ignore the language, since `format.ts` takes no locale. One loses the
   author's terms: `1 cup + 2 tbsp` becomes `18 tbsp`, because it reads the sum where Gram 1.7
   keeps the written terms (`parts`).
7. **gram-quarto's snippet** throws on any recipe with a standalone comment (a comment block has
   no `content`), lists cookware as an ingredient line (`skillet`), reads the deprecated
   `_usageId`, and writes amounts from the raw quantity text, unlocalized.
8. **The projection is portable as it is.** `src/view.ts` reaches only `diagnostics.ts`,
   `meta.ts`, `date.ts`, `optional.ts` and `@gram-lang/{i18n,kitchen,renderer}` at run time, with
   no DOM or Astro global; `text-consumer.ts` writes text and Markdown from it in plain Node.

## Candidates and dispositions

| Candidate | astro-gram | gram-quarto | Amstram | Official API today | Disposition |
|---|---|---|---|---|---|
| Token kind (ingredient, cookware…) | `kindOf` (registry lookup; finding 3) | name map mixing cookware into ingredients | `isTool` heuristic on the registry | `tokenKind`, `isUsage` (kitchen 1.7.0); format 2 `kind` | **Reuse Gram**: `tokenKind` once the floor is 1.7.0 (with #151) |
| Display name (alias, registry, intermediate) | `mentionAlias`, `ingredientName`, `intermediateLabel` | `names` map, last `$` segment | `ingName`, `toolName` | `intermediateLabel`; format 2 registry names | **Retain in the adapter** until format 2, then reuse it |
| Spacing between tokens | `hasSpaceAfter` through `joinStepTokens` | regex clean-up | its own rule | `joinStepTokens` ([gram#436] open); format 2 keeps written whitespace (2.0) | **Reuse Gram** (already); track #436 and format 2 |
| Quantity text | `formatUsageQuantity` | raw `text`/`value` + unit | `formatQty`, `amountText` (finding 6) | `formatUsageQuantity`, `formatTimerDuration`, `formatTemperature` | **Reuse Gram** (already) |
| Optional flag | `optional.ts` (`_usageIds`) | none | none | entry `modifiers` (1.6.4), `usageIds` (1.7.0) | **Reuse Gram**: drop `optional.ts` in #151 |
| Step number | `stepSections` | none | none | `sectionSteps().number` | **Reuse Gram** (same numbers; finding 1) |
| Ordinal across the recipe, step DOM id | `stepOrdinals`, `stepDomId`, `componentIdPrefix` | none | none | none; format 2 proposes step ids (`s0.0`) | **Retain in the adapter** (instance ids are Astro's); feedback to #535 that step ids should be usable as anchors |
| Step parts as data | `stepSections` | `textOf` | `inlineToken`, `stepContent` (DOM) | strings only: `formatElement`, `sectionSteps`; format 2's `content` would be this data | **Retain in the adapter**; reconsider when format 2 is available; no shared package |
| Ingredient grouping | `ingredientGroups` on `aggregateSectionIngredients` | per-action columns | `aggregateSectionIngredients` | `aggregateSectionIngredients`, `shopping_list`, `visitKit` | **Reuse Gram** (already) |
| Metric labels | `metricLabels` (`cookTime`, `makes`) | none | `makesText` (English) | none for `makes` ([gram#407] open); `cookTime` is astro-gram's own `cook_time` | **Propose upstream** `makes` (#407 exists); **retain** `cookTime` |
| Action columns, notes numbering | inline notes numbered across the recipe | action grouping | notes and yields lists | none | **Consumer composition**: layout, not a primitive |
| Module resolution | `@gram-lang/modules` + confinement (ADR-0014) | not supported | `@gram-lang/modules` | `loadModuleGraph`, `composeRecipe` | **Reuse Gram**; out of the rendering comparison |

No candidate is **shared locally** as a new module or package: the one shared piece the spike
asks for, a pure projection usable outside Astro, already exists in `src/view.ts`.

## Client code: bundle sizes and licensing

[`results/bundle.md`](results/bundle.md) builds each import alone, in Vite's library mode:
`applyScale` and `resolveScaleFactor` 51.5 KiB gzip, `formatUsageQuantity` 57.2 KiB,
`formatTimerDuration` 53.1 KiB, the three together 69.2 KiB (they share the unit and locale
tables, so the rows are not additive), `getDictionary` 14.6 KiB, `attachGanttInteractivity`
4.7 KiB, the tooltip script 6.2 KiB. These are signals, not the increment of a real Astro page:
a proposed controller is measured as it would ship, against a static Astro baseline (and a
data-only variant where one exists). No budget or gate follows from them.

They concern only code that runs Gram in the browser. A controller that copies a rendered list,
ticks checkboxes, moves between steps or counts down a duration Gram computed at build time
needs no Gram import. For code that does import Gram, GPL-3.0-or-later applies to the program
conveyed (GPLv3 section 5 on a combined work, and its aggregate clause for separate works):
Gram's output exception covers what Gram produces, not its JavaScript, and astro-gram's
(`LICENSE-EXCEPTIONS.md`) is worded the same way. It does not follow that a whole site becomes
GPL because a page loads such a bundle. This is a reading of the license texts, not legal
advice; ADR-0015, Decision 4, separates the three cases and leaves the licensing decision to a
later ADR.

[gram#407]: https://git.gram-lang.org/gram-lang/gram/issues/407
[gram#436]: https://git.gram-lang.org/gram-lang/gram/issues/436
[gram#535]: https://git.gram-lang.org/gram-lang/gram/issues/535
