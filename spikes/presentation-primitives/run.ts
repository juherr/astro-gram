// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// Runs the #180 spike and prints its matrix as Markdown:
//   node run.ts [--quarto <gram-quarto checkout>] [--amstram <amstram checkout>]
// Every recipe is compiled once, by astro-gram's own pipeline (`compileGramFile`), and every
// consumer is given that composed result: module resolution (`@use`) stays out of the rendering
// comparison and is recorded on its own in the README. Third-party code is imported from the
// checkouts given on the command line, never copied here.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as kitchen from '@gram-lang/kitchen';
import { aggregateSectionIngredients, type StepToken, type Usage } from '@gram-lang/kitchen';
import { formatUsageQuantity, sectionSteps } from '@gram-lang/renderer';
import { compileGramFile, type GramRecipeData } from '../../src/compile.ts';
import { recipeToJsonLd } from '../../src/json-ld.ts';
import { entryMentions, everyMentionOptional, usagesById } from '../../src/optional.ts';
import { ingredientGroups, ingredientName, stepDomId, stepSections, type StepPartView } from '../../src/view.ts';
import { textSteps } from './text-consumer.ts';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../..');
const args = process.argv.slice(2);
const option = (name: string): string | undefined => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
};

const fixtures = [
  { lang: 'en', root: join(here, 'fixtures/en'), file: 'sampler.gram' },
  // No standalone comment, no module: what the simplest consumers can read.
  { lang: 'en', root: join(here, 'fixtures/en'), file: 'plain.gram' },
  { lang: 'fr', root: join(here, 'fixtures/fr'), file: 'assortiment.gram' },
] as const;

type Item = Record<string, unknown>;
/** Gram's types have no index signature: a compiled object read as untyped JSON. */
const item = (value: unknown): Item => (typeof value === 'object' && value !== null ? (value as Item) : {});
const out: string[] = [];
const print = (line = '') => out.push(line);
const cell = (value: unknown) => String(value).replaceAll('|', '\\|').replaceAll('\n', ' ');

// ---------------------------------------------------------------- environment

function packageVersion(name: string): string {
  let dir = dirname(fileURLToPath(import.meta.resolve(name)));
  for (;;) {
    try {
      const json = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { name?: string; version?: string };
      if (json.name === name) return json.version ?? '?';
    } catch {
      // not this directory
    }
    const parent = dirname(dir);
    if (parent === dir) return '?';
    dir = parent;
  }
}
function revision(dir: string | undefined): string {
  if (!dir) return 'not run';
  try {
    return execFileSync('git', ['-C', dir, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

print('# Presentation primitives: recorded run');
print();
print(`- Node ${process.version}, ${process.platform}-${process.arch}`);
print(
  `- astro-gram ${revision(repo)}; Gram: ${['parser', 'kitchen', 'modules', 'renderer', 'i18n']
    .map((p) => `${p} ${packageVersion(`@gram-lang/${p}`)}`)
    .join(', ')}`,
);
/** The version a checkout installed (its own lockfile), else `not installed`. */
function installedVersion(dir: string | undefined, name: string): string {
  if (!dir) return 'not run';
  try {
    return (JSON.parse(readFileSync(join(dir, 'node_modules', name, 'package.json'), 'utf8')) as { version: string })
      .version;
  } catch {
    return 'not installed';
  }
}
print(
  `- gram-quarto ${revision(option('--quarto'))} (its \`@gram-lang/renderer\` ${installedVersion(option('--quarto'), '@gram-lang/renderer')}, from its lockfile), amstram ${revision(option('--amstram'))} (\`src/format.ts\` imports nothing)`,
);
print();

const recipes: { lang: string; name: string; recipe: GramRecipeData }[] = [];
for (const fixture of fixtures) {
  const compiled = await compileGramFile(join(fixture.root, fixture.file), { root: fixture.root });
  const errors = compiled.diagnostics.filter((d) => d.severity === 'error');
  if (errors.length > 0) throw new Error(`${fixture.file}: ${errors.map((d) => d.message).join('; ')}`);
  recipes.push({ lang: fixture.lang, name: `${fixture.lang}/${fixture.file}`, recipe: compiled.recipe });
}

// ---------------------------------------------------------------- 1. step text and numbering

print('## 1. Step text and numbering: astro-gram projection vs `sectionSteps()`');
print();
print('The second consumer (`text-consumer.ts`) writes each step from `stepSections()` in the');
print("run sheet's convention (names only); `sectionSteps(…).text` is Gram's own. Only differing");
print('steps are listed.');
print();
print('| Recipe | Steps | Same number | Same text |');
print('|---|---|---|---|');
const textDiffs: string[] = [];
for (const { lang, name, recipe } of recipes) {
  const ours = textSteps(recipe, lang);
  const gram = recipe.sections.flatMap((section, index) =>
    sectionSteps(
      recipe,
      index,
      section.steps.map((_, i) => i),
      { lang },
    )
      .filter((step) => !step.comment)
      .map((step) => ({ ...step, section: index })),
  );
  let sameNumber = 0;
  let sameText = 0;
  gram.forEach((step, i) => {
    const mine = ours[i];
    if (mine?.number === step.number && mine?.section === step.section) sameNumber++;
    if (mine?.text === step.text) sameText++;
    else textDiffs.push(`| ${name} | ${mine?.ordinal ?? '?'} | ${cell(mine?.text)} | ${cell(step.text)} |`);
  });
  print(`| ${name} | ${gram.length} (ours ${ours.length}) | ${sameNumber} | ${sameText} |`);
}
print();
if (textDiffs.length > 0) {
  print('| Recipe | Ordinal | astro-gram projection | Gram `sectionSteps` |');
  print('|---|---|---|---|');
  textDiffs.forEach((row) => print(row));
  print();
}

// ---------------------------------------------------------------- 2. token kinds

print('## 2. Token kinds: astro-gram `kindOf` vs kitchen `tokenKind()`');
print();
const tokenKind = (kitchen as Record<string, unknown>).tokenKind as
  ((token: StepToken, section: { cookware: readonly Usage[] }) => string) | undefined;
if (!tokenKind) {
  print('`tokenKind` is not exported by this Gram version (it ships in kitchen 1.7.0).');
} else {
  print('| Recipe | Mentions | Same kind | Differences |');
  print('|---|---|---|---|');
  for (const { lang, name, recipe } of recipes) {
    const view = stepSections(recipe, { lang });
    let total = 0;
    let same = 0;
    const diffs: string[] = [];
    recipe.sections.forEach((section, si) => {
      const steps = section.steps.filter((s) => item(s).type === 'step');
      const viewSteps = view.sections[si]!.blocks.flatMap((b) => (b.kind === 'steps' ? b.steps : []));
      steps.forEach((step, k) => {
        const tokens = (item(step).content as StepToken[]).filter(
          (t) => typeof t !== 'string' && item(t).type !== 'declaration',
        );
        const parts = viewSteps[k]!.parts.filter((p: StepPartView) => p.kind !== 'text');
        tokens.forEach((token, j) => {
          const gram = tokenKind(token, section as unknown as { cookware: readonly Usage[] });
          const ours = parts[j]?.kind === 'note' ? 'comment' : parts[j]?.kind;
          total++;
          if (gram === ours) same++;
          else diffs.push(`\`${String(item(token).id ?? item(token).type)}\`: ours ${ours}, Gram ${gram}`);
        });
      });
    });
    print(`| ${name} | ${total} | ${same} | ${cell(diffs.join('; ') || 'none')} |`);
  }
}
print();

// ---------------------------------------------------------------- 3. anchors

print('## 3. Step anchors: `GramSteps` ordinals vs JSON-LD `HowToStep.url`');
print();
print('| Recipe | Numbered steps | JSON-LD steps | Same anchors |');
print('|---|---|---|---|');
for (const { lang, name, recipe } of recipes) {
  const ordinals = textSteps(recipe, lang).map((s) => stepDomId('r', s.ordinal));
  const jsonLd = recipeToJsonLd(recipe, { url: 'https://example.test/recipe/', stepIdPrefix: 'r' });
  const urls: string[] = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) node.forEach(walk);
    else if (node && typeof node === 'object') {
      const object = node as Item;
      if (object['@type'] === 'HowToStep' && typeof object.url === 'string')
        urls.push(new URL(object.url).hash.slice(1));
      walk(object.itemListElement);
    }
  };
  walk(jsonLd.recipeInstructions);
  const same = ordinals.length === urls.length && ordinals.every((id, i) => id === urls[i]);
  print(`| ${name} | ${ordinals.length} | ${urls.length} | ${same ? 'yes' : 'no'} |`);
}
print();

// ---------------------------------------------------------------- 4. optional entries (#151)

print('## 4. Optional entries (#151): astro-gram rule vs Gram output');
print();
print('| Recipe | Shopping entries | Same flag | Section entries | Same flag | `usageIds` present |');
print('|---|---|---|---|---|---|');
for (const { lang, name, recipe } of recipes) {
  const usages = usagesById(recipe);
  const entries = recipe.shopping_list.filter((entry) => item(entry).type !== 'alternative');
  const shoppingSame = entries.filter(
    (entry) =>
      everyMentionOptional(entryMentions(entry, usages)) ===
      ((item(entry).modifiers as string[] | undefined)?.includes('optional') === true),
  ).length;
  const ours = ingredientGroups(recipe, { group: 'section', lang }).flatMap((g) => g.items);
  const gram = recipe.sections.flatMap((s) => aggregateSectionIngredients(s.ingredients ?? []));
  const sectionSame = gram.filter(
    (agg, i) => (agg.modifiers?.includes('optional') === true) === ours[i]?.optional,
  ).length;
  const withIds = entries.some((entry) => Array.isArray(item(entry).usageIds));
  print(
    `| ${name} | ${entries.length} | ${shoppingSame} | ${gram.length} (ours ${ours.length}) | ${sectionSame} | ${withIds ? 'yes' : 'no'} |`,
  );
}
print();

// ---------------------------------------------------------------- 5. third-party consumers

print('## 5. Quantities: third-party formatting vs `formatUsageQuantity()`');
print();
const amstramDir = option('--amstram');
const quartoDir = option('--quarto');
if (amstramDir) {
  const format = (await import(pathToFileURL(join(amstramDir, 'src/format.ts')).href)) as {
    formatQty: (qty: unknown, unit?: string | null) => unknown;
    amountText: (amount: unknown) => string;
  };
  print('Amstram `amountText(formatQty())`, given each section mention as is (no scaling):');
  print();
  print('| Recipe | Mentions | Same text | Differences (Amstram → Gram) |');
  print('|---|---|---|---|');
  for (const { lang, name, recipe } of recipes) {
    const mentions = recipe.sections.flatMap((s) => s.ingredients ?? []);
    const diffs: string[] = [];
    for (const u of mentions) {
      const theirs = format.amountText(format.formatQty(u.qty, u.unit));
      const gram = formatUsageQuantity(u as unknown as Item, { lang });
      if (theirs !== gram) diffs.push(`${ingredientName(recipe, u as unknown as Item)}: "${theirs}" → "${gram}"`);
    }
    print(`| ${name} | ${mentions.length} | ${mentions.length - diffs.length} | ${cell(diffs.join('; ') || 'none')} |`);
  }
  print();
}
if (quartoDir) {
  let snippet: ((result: unknown) => string) | undefined;
  try {
    ({ toSnippetHTML: snippet } = (await import(pathToFileURL(join(quartoDir, 'src/snippet.mjs')).href)) as {
      toSnippetHTML: (result: unknown) => string;
    });
  } catch (error) {
    print(`gram-quarto's snippet could not be imported (${(error as Error).message.split('\n')[0]}).`);
  }
  if (snippet) {
    print('gram-quarto `toSnippetHTML()` ingredient lines vs `formatUsageQuantity()` and the registry name:');
    print();
    print('| Recipe | Lines | Found in Gram lines | Not found |');
    print('|---|---|---|---|');
    for (const { lang, name, recipe } of recipes) {
      let html: string;
      try {
        html = snippet(recipe);
      } catch (error) {
        // A failure is a result of the matrix: it is recorded, never worked around.
        print(`| ${name} | throws: ${cell((error as Error).message)} | | |`);
        continue;
      }
      const lines = [...html.matchAll(/<li>(.*?)<\/li>/g)].map((m) => m[1]!.replaceAll('&amp;', '&'));
      const gram = new Set(
        recipe.sections
          .flatMap((s) => s.ingredients ?? [])
          .map((u) =>
            `${formatUsageQuantity(u as unknown as Item, { lang })} ${ingredientName(recipe, u as unknown as Item)}`.trim(),
          ),
      );
      const missing = lines.filter((l) => !gram.has(l));
      print(`| ${name} | ${lines.length} | ${lines.length - missing.length} | ${cell(missing.join('; ') || 'none')} |`);
    }
    print();
  }
}
if (!amstramDir && !quartoDir) print('Not run: give `--amstram` and `--quarto` checkouts.');

// ---------------------------------------------------------------- 6. purity of the projection

print('## 6. Runtime import closure of `src/view.ts`');
print();
const seen = new Set<string>();
const external = new Set<string>();
const domHits: string[] = [];
const visit = (file: string): void => {
  if (seen.has(file)) return;
  seen.add(file);
  const source = readFileSync(file, 'utf8');
  for (const m of source.matchAll(/^import\s+(type\s+)?([^;]*?)\s+from\s+'([^']+)';/gms)) {
    const [, typeOnly, clause, from] = m as unknown as [string, string | undefined, string, string];
    const specifiers = clause
      .replace(/[{}]/g, '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (typeOnly || specifiers.every((s) => s.startsWith('type '))) continue;
    if (from.startsWith('.')) visit(resolve(dirname(file), from));
    else external.add(from);
  }
  for (const global of ['document', 'window', 'HTMLElement', 'Astro.']) {
    if (new RegExp(`\\b${global.replace('.', '\\.')}`).test(source.replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, '')))
      domHits.push(`${relative(repo, file)}: ${global}`);
  }
};
visit(join(repo, 'src/view.ts'));
print(`- Files: ${[...seen].map((f) => `\`${relative(repo, f)}\``).join(', ')}`);
print(
  `- Packages: ${[...external]
    .sort()
    .map((p) => `\`${p}\``)
    .join(', ')}`,
);
print(`- DOM or Astro globals: ${domHits.length > 0 ? domHits.join(', ') : 'none'}`);

process.stdout.write(`${out.join('\n')}\n`);
