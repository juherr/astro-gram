// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { readdir, readFile, rm } from 'node:fs/promises';
import { join, relative } from 'node:path';
import Validator from '@adobe/structured-data-validator';
import { build } from 'astro';
import { beforeAll, describe, expect, it } from 'vitest';
import { a11yFindings } from '../a11y.ts';
import { compileGramFile } from '../../src/compile.ts';
import { exampleRoot, recipesDir, repoRoot } from '../helpers.ts';
import {
  jsonLdIngredients,
  readAmounts,
  sourceAlternatives,
  sourceAmounts,
  sourceOptionalEntries,
  visibleAlternatives,
  visibleQuantities,
  withoutCounts,
} from '../ingredient-quantities.ts';
import { astroGramMitText, normalizeWhitespace, preservedComments } from '../license-notices.ts';
import { localeLowerCase, rendererStrings, resolveLang } from '../../src/view.ts';

const dist = join(exampleRoot, 'dist');
const recipeIds = ['brookie', 'crepes', 'quiche-petits-pois', 'salade-minute'];

async function listFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries.filter((e) => e.isFile()).map((e) => relative(dir, join(e.parentPath, e.name)).split('\\').join('/'));
}

const page = (path: string) => readFile(join(dist, path), 'utf-8');
/** The styles of a built page: the stylesheets it links and those Astro inlined, concatenated. */
const stylesOf = async (path: string) => {
  const html = await page(path);
  const hrefs = [...html.matchAll(/<link rel="stylesheet" href="\/([^"]+\.css)">/g)].map(([, href]) => href!);
  const inline = [...html.matchAll(/<style\b[^>]*>(.*?)<\/style>/gs)].map(([, css]) => css!);
  return [...(await Promise.all(hrefs.map(page))), ...inline].join('\n');
};
const jsonLdOf = (html: string) =>
  JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)?.[1] ?? '{}') as Record<
    string,
    unknown
  >;
const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
/**
 * Whitespace (no-break spaces and the renderer's U+2060 word joiners
 * included) collapsed, and no space left before punctuation.
 */
const normalize = (text: string) =>
  text
    .replace(/[\s⁠]+/g, ' ')
    .replace(/ ([.,;:!?])/g, '$1')
    .trim();
/** The text a reader sees in an HTML fragment: tags removed, entities decoded, whitespace normalized. */
const visibleText = (html: string) =>
  normalize(
    html
      .replace(/<(script|style)\b[^>]*>.*?<\/\1>/gs, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (entity, name: string) => {
        if (name[0] !== '#') return entities[name.toLowerCase()] ?? entity;
        return String.fromCodePoint(
          name[1]?.toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1)),
        );
      }),
  );
/** The `text` of every `HowToStep`, in order, in sections or not. */
const stepTexts = (instructions: unknown): string[] =>
  ((instructions ?? []) as { text?: string; itemListElement?: unknown }[]).flatMap((item) =>
    item.itemListElement ? stepTexts(item.itemListElement) : item.text === undefined ? [] : [item.text],
  );
/**
 * The visible text of each step, in order: the `<li>`s of the renderer's
 * `ol.steps` lists, or of the native `ol.astro-gram-steps-list` ones.
 * Step comments are left out of the structured data on purpose (`tokenText`
 * in src/json-ld.ts drops `comment` tokens), so their note reference marks
 * (`sup.footnote-ref`, `sup.astro-gram-step-note-ref`) are ignored.
 */
const visibleSteps = (html: string) =>
  [...html.matchAll(/<ol class="(?:steps|astro-gram-steps-list)"[^>]*>(.*?)<\/ol>/gs)].flatMap(([, list]) =>
    [...list!.matchAll(/<li\b[^>]*>(.*?)<\/li>/gs)].map(([, step]) =>
      visibleText(step!.replace(/<sup class="(?:footnote-ref|astro-gram-step-note-ref)">.*?<\/sup>/gs, ' ')),
    ),
  );
/**
 * The ingredient area of a page, up to its first step list: the renderer's
 * shopping list, or the native `section.astro-gram-ingredients`.
 */
const ingredientArea = (html: string) => {
  const start = html.search(/<details class="[^"]*\bshopping-list\b|<section class="astro-gram-ingredients"/);
  const end = html.search(/<ol class="(?:steps|astro-gram-steps-list)"/);
  return start < 0 || end < start ? '' : visibleText(html.slice(start, end));
};
/** Recipes whose frontmatter has an `image`: a local file for crepes, a remote URL for salade-minute. */
const illustrated = ['crepes', 'salade-minute'];

/** Pages that show `@gram-lang/renderer` output: `<GramRecipe>` and `render(entry)`. */
const rendererPages = /^(recettes|rendu)\//;
/**
 * The findings of `a11yFindings()` that come from `@gram-lang/renderer`'s own
 * markup, by rule id, with their upstream cause. Allowed on `rendererPages`
 * only: the native components, the layout and the index must have none.
 */
const rendererFindings: Record<string, string> = {
  // The renderer's headings skip levels: its `h1` recipe title, then the
  // shopping list group titles as `h5` (`.mep-group-title`), then `h3`
  // sections.
  'heading-order': 'renderer: h1 title followed by h5 .mep-group-title (axe)',
  'heading-level': 'renderer: h1 title followed by h5 .mep-group-title (html-validate)',
  // Each timing pill is a `<span class="timing-pill">` holding its hover
  // tooltip as a `<div class="timing-tooltip">`: flow content in phrasing.
  'element-permitted-content': 'renderer: <div class="timing-tooltip"> inside <span class="timing-pill">',
  // The shopping list's "copy" button sits inside its `<summary>`.
  // astro-gram's stylesheet hides it, which axe on jsdom (no CSS) cannot see.
  'nested-interactive': 'renderer: copy-shopping-btn inside <summary>',
};
/** The rule id of an axe (`rule: …`) or html-validate (`line:column rule: …`) finding. */
const ruleOf = (finding: string) => finding.match(/^(?:\d+:\d+ )?([\w-]+):/)?.[1] ?? finding;

/** The `GramRecipeView` layouts the example site shows, one page each per recipe (`vue/<layout>/<id>`). */
const viewLayouts = ['classic', 'compact', 'inline', 'preparations'] as const;

describe('example site build', () => {
  beforeAll(async () => {
    await rm(dist, { recursive: true, force: true });
    await build({ root: exampleRoot, logLevel: 'error' });
  });

  it('generates one page per recipe, and none for imported partials', async () => {
    const files = await listFiles(dist);

    for (const id of recipeIds) {
      expect(files).toContain(`recettes/${id}/index.html`);
      expect(files).toContain(`rendu/${id}/index.html`);
      expect(files).toContain(`natif/${id}/index.html`);
      for (const layout of viewLayouts) expect(files).toContain(`vue/${layout}/${id}/index.html`);
    }
    expect(files.some((f) => f.includes('_preparations'))).toBe(false);
  });

  it('lists every recipe from the content collection', async () => {
    const html = await page('index.html');

    for (const id of recipeIds) expect(html).toContain(`href="/recettes/${id}/"`);
  });

  it('renders the composed modular recipe as static HTML', async () => {
    const html = await page('recettes/brookie/index.html');

    expect(html).toContain('<html lang="fr"');
    expect(html).toContain('<h1 class="recipe-title">Brookie</h1>');
    expect(html).toContain('Pâte à brownie');
    expect(html).toContain('Pâte à cookie');
    expect(html).toContain('chocolat noir');
  });

  it('renders the same recipe through render(entry)', async () => {
    const html = await page('rendu/crepes/index.html');

    expect(html).toContain('<article class="gram-recipe">');
    expect(html).toContain('Crêpes du dimanche');
    expect(html).toMatch(/<link rel="stylesheet" href="\/_astro\/[^"]+\.css">/);
  });

  it.each([
    ['styles.css', 'recettes/crepes/index.html'],
    ['styles.css', 'rendu/crepes/index.html'],
    ['components.css', 'natif/brookie/index.html'],
  ])('keeps the full MIT notice of astro-gram/%s in the bundled CSS', async (stylesheet, path) => {
    const styles = await stylesOf(path);
    const header = `/*!\n * SPDX-FileCopyrightText: 2026 Julien Herr\n * SPDX-License-Identifier: MIT\n * astro-gram/${stylesheet}\n`;
    const notice = styles.slice(styles.indexOf(header)).match(/^\/\*![\s\S]*?\*\//)?.[0] ?? '';

    expect(styles).toContain(header);
    expect(preservedComments(notice)).toEqual([expect.stringContaining(await astroGramMitText())]);
  });

  // gram.css is MIT too, and its own `/*!` notice does not survive the
  // bundler, so astro-gram/styles.css must carry its whole license text:
  // the copyright line, the permission notice and the disclaimer.
  it.each(['recettes/crepes/index.html', 'rendu/crepes/index.html'])(
    'keeps the full MIT notice of @gram-lang/renderer/gram.css in the bundled CSS of %s',
    async (path) => {
      const license = await readFile(join(repoRoot, 'node_modules/@gram-lang/renderer/LICENSE-MIT'), 'utf-8');

      expect(license).toContain('Permission is hereby granted');
      expect(preservedComments(await stylesOf(path))).toContainEqual(
        expect.stringContaining(normalizeWhitespace(license)),
      );
    },
  );

  it('composes the native components on a page of their own, with ids from the entry', async () => {
    const html = await page('natif/brookie/index.html');

    expect(html).toContain('<h1>Brookie</h1>');
    expect(html).toMatch(/<dl id="brookie-metrics" class="astro-gram-metrics">/);
    expect(html).toMatch(/<section class="astro-gram-ingredients">/);
    expect(html).toMatch(/<section class="astro-gram-steps">/);
    expect(html.indexOf('astro-gram-metrics')).toBeLessThan(html.indexOf('astro-gram-ingredients'));
    expect(html.indexOf('astro-gram-ingredients')).toBeLessThan(html.indexOf('astro-gram-steps'));
    expect(html).not.toContain('gram-recipe');
    expect(html).not.toContain('<script');
  });

  it('keeps the default ids unique when a page shows the same recipe twice', async () => {
    const html = await page('deux-fois/index.html');
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(([, id]) => id);

    expect(ids).toContain('astro-gram-brookie-ingredients');
    expect(ids).toContain('astro-gram-brookie-2-ingredients');
    expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([]);
  });

  it('styles the native components with astro-gram/components.css, print rules included', async () => {
    const styles = await stylesOf('natif/brookie/index.html');

    expect(styles).toContain('@layer astro-gram');
    expect(styles).toMatch(
      /:where\(\.astro-gram-steps-list\)\{[^}]*padding-inline-start:var\(--astro-gram-list-indent,1\.25em\)/,
    );
    expect(styles).toMatch(/@media print\{[^]*:where\([^)]*\.astro-gram-step\b[^)]*\)\{break-inside:avoid\}/);
  });

  it('shows the authored durations with the native components', async () => {
    const html = await page('natif/quiche-petits-pois/index.html');

    expect(html).toMatch(
      /<dt class="astro-gram-metric-label">Préparation<\/dt>\s*<dd class="astro-gram-metric-value"><time datetime="PT20M">20(\u00a0|&nbsp;)min<\/time><\/dd>/,
    );
  });

  it('emits structured data with the canonical URL', async () => {
    const html = await page('recettes/brookie/index.html');
    const match = html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s);

    expect(match).not.toBeNull();
    const jsonLd = JSON.parse(match?.[1] ?? '{}');
    expect(jsonLd).toMatchObject({ '@type': 'Recipe', name: 'Brookie', url: 'https://example.com/recettes/brookie/' });
  });

  it('publishes the authored durations, and no computed one', async () => {
    const html = await page('recettes/quiche-petits-pois/index.html');
    const match = html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s);
    const jsonLd = JSON.parse(match?.[1] ?? '{}');

    expect(jsonLd).toMatchObject({ prepTime: 'PT20M', cookTime: 'PT35M' });
    expect(jsonLd).not.toHaveProperty('totalTime');
  });

  it('renders the recipe image through Astro’s image pipeline, and a remote one as is', async () => {
    const crepes = await page('recettes/crepes/index.html');
    const salade = await page('recettes/salade-minute/index.html');

    const local = crepes.match(/<img\b[^>]*\bsrc="\/(_astro\/crepes\.[^"]+\.webp)"[^>]*>/);
    expect(local, 'optimized crepes image').not.toBeNull();
    expect(local?.[0]).toMatch(/width="1200"/);
    expect(await listFiles(dist)).toContain(local?.[1]);
    const remote = salade.match(
      /<img\b[^>]*\bsrc="https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/thumb\/f\/f0\/Salad_bowl%2C_Kiedrich\.jpg\/1280px-Salad_bowl%2C_Kiedrich\.jpg"[^>]*>/,
    );
    expect(remote, 'remote salade-minute image').not.toBeNull();
  });

  it('gives the image its authored text alternative, or an empty one next to the title', async () => {
    const crepes = await page('recettes/crepes/index.html');
    const salade = await page('recettes/salade-minute/index.html');

    expect(crepes).toMatch(
      /<img\b[^>]*\balt="Illustration d’une crêpe dorée dans une assiette blanche, sur fond vert"/,
    );
    // Astro writes an empty attribute as a bare `alt`, the same as `alt=""` in HTML.
    expect(salade).toMatch(/<img\b[^>]*\salt(=""|(?=[\s/>]))/);
  });

  it('publishes the absolute URL of the optimized image in the structured data', async () => {
    const crepes = jsonLdOf(await page('recettes/crepes/index.html'));
    const salade = jsonLdOf(await page('recettes/salade-minute/index.html'));

    expect(crepes.image).toEqual([expect.stringMatching(/^https:\/\/example\.com\/_astro\/crepes\.[^/]+\.webp$/)]);
    expect(salade.image).toEqual([
      'https://upload.wikimedia.org/wikipedia/commons/thumb/f/f0/Salad_bowl%2C_Kiedrich.jpg/1280px-Salad_bowl%2C_Kiedrich.jpg',
    ]);
  });

  it.each(illustrated)('publishes the image shown on the %s page in the structured data', async (id) => {
    const html = await page(`recettes/${id}/index.html`);
    const src = html.match(/<img\b[^>]*\bsrc="([^"]+)"/)?.[1];

    expect(src, `visible image of ${id}`).toBeDefined();
    expect((jsonLdOf(html).image as string[])[0]).toBe(
      new URL(src!.replaceAll('&amp;', '&'), 'https://example.com').href,
    );
  });

  // Only the canonical `recettes/` page of a recipe publishes structured data;
  // `rendu/` and `natif/` show the same recipe without it. The parity tests
  // below therefore compare that one JSON-LD with what each variant shows.
  it('publishes structured data on the canonical recettes/ pages only', async () => {
    const pages = (await listFiles(dist)).filter((f) => f.endsWith('.html'));
    const counts = Object.fromEntries(
      await Promise.all(
        pages.map(
          async (f) => [f, (await page(f)).match(/<script type="application\/ld\+json">/g)?.length ?? 0] as const,
        ),
      ),
    );

    expect(counts).toEqual(
      Object.fromEntries(pages.map((f) => [f, recipeIds.some((id) => f === `recettes/${id}/index.html`) ? 1 : 0])),
    );
  });

  // The step parity tests below only guard the alias rule of #114 while a
  // demo step shows an ingredient under a name other than its registry name.
  it('has a step mention shown by its alias for the step parity tests to compare', async () => {
    const aliased: string[] = [];
    for (const id of recipeIds) {
      const { recipe } = await compileGramFile(join(recipesDir, `${id}.gram`), { root: recipesDir });
      for (const step of recipe.sections.flatMap((section) => section.steps)) {
        for (const token of step.type === 'step' ? step.content : []) {
          const { id: ingredient, alias } = token as { id?: string; alias?: string };
          if (ingredient && alias && alias !== recipe.registry.ingredients[ingredient]?.name) aliased.push(alias);
        }
      }
    }

    expect(aliased).not.toEqual([]);
  });

  describe.each(recipeIds)('structured data of %s', (id) => {
    const paths = [`recettes/${id}`, `rendu/${id}`, `natif/${id}`];
    const canonical = () => page(`recettes/${id}/index.html`);

    it.each(paths)('publishes the steps shown on %s, in order', async (path) => {
      const jsonLd = jsonLdOf(await canonical());
      // Both the renderer and the native components show each ingredient's
      // quantity in parentheses after its name (`beurre (150 g)`), which the
      // structured data leaves out. Removing those groups mirrors the current
      // Gram rendering: follow it if that rendering changes.
      const shown = visibleSteps(await page(`${path}/index.html`)).map((step) =>
        normalize(step.replace(/\([^()]*\)/g, ' ')),
      );

      expect(shown).toEqual(stepTexts(jsonLd.recipeInstructions).map(normalize));
    });

    it.each(paths)('publishes only ingredients named on %s', async (path) => {
      const jsonLd = jsonLdOf(await canonical());
      const { recipe } = await compileGramFile(join(recipesDir, `${id}.gram`), { root: recipesDir });
      const names = recipe.shopping_list.map((item) => String(item.name ?? item.id ?? ''));
      const area = ingredientArea(await page(`${path}/index.html`));
      // Names only, as text: the next test compares the quantities.
      const published = (jsonLd.recipeIngredient as string[]).map((ingredient) => {
        const name = names
          .filter((n) => ingredient === n || ingredient.endsWith(` ${n}`))
          .sort((a, b) => b.length - a.length)[0];
        return { ingredient, name };
      });

      expect(published.filter(({ name }) => name === undefined)).toEqual([]);
      expect(area).not.toBe('');
      expect(published.filter(({ name }) => !area.includes(normalize(name!)))).toEqual([]);
    });

    it.each(paths)('publishes the quantities and units the compiled recipe gives, as shown on %s', async (path) => {
      const jsonLd = jsonLdOf(await canonical());
      const { recipe } = await compileGramFile(join(recipesDir, `${id}.gram`), { root: recipesDir });
      const source = sourceAmounts(recipe);
      const lang = resolveLang(recipe);
      const groups = sourceAlternatives(recipe);
      const { quantities, optional, alternatives } = jsonLdIngredients(
        jsonLd.recipeIngredient as string[],
        Object.keys(source),
        `(${localeLowerCase(rendererStrings(lang).optional, lang)})`,
        groups.map((group) => group.options.map((option) => option.name)),
        rendererStrings(lang).or,
      );
      const published = readAmounts(quantities);
      // The renderer's shopping list writes the name first and leaves counts
      // out (`œufs`, not `3 œufs`); the native page lists quantities per
      // section (`80 g farine` and `200 g farine`), which Gram adds up to the
      // shopping list total the structured data gives (`280 g farine`).
      const native = path.startsWith('natif/');
      const shown = readAmounts(visibleQuantities(await page(`${path}/index.html`), native ? 'native' : 'renderer'));

      // The renderer's shopping list shows no optional marker on an option.
      const shownAlternatives = visibleAlternatives(await page(`${path}/index.html`), native ? 'native' : 'renderer');

      expect(published).toEqual(source);
      expect(optional).toEqual(sourceOptionalEntries(recipe));
      expect(shown).toEqual(native ? source : withoutCounts(source));
      expect(alternatives).toEqual(groups);
      expect(shownAlternatives).toEqual(
        native
          ? groups
          : groups.map((group) => ({ options: group.options.map((option) => ({ ...option, optional: false })) })),
      );
    });
  });

  it('passes the Google recipe rich result rules, with no error for illustrated recipes', async () => {
    // Offline: without a Schema.org vocabulary, the validator applies only its
    // Google rich result rules (Recipe, HowToStep, HowToSection, Person…).
    const validator = new Validator();

    for (const id of recipeIds) {
      const jsonLd = jsonLdOf(await page(`recettes/${id}/index.html`));
      const issues = await validator.validate({ jsonld: { Recipe: [jsonLd] } });

      // A recipe without an `image` keeps the one gap richResultGaps() reports.
      const expected = illustrated.includes(id) ? [] : [['image']];
      expect(
        issues.filter((i) => i.severity === 'ERROR').map((i) => i.fieldNames),
        id,
      ).toEqual(expected);
      // Recommended properties may be missing; none may be malformed (durations included).
      const malformed = issues.filter((i) => !/^(Missing field|Required attribute "image")/.test(i.issueMessage));
      expect(malformed, id).toEqual([]);
    }
  });

  it('ships no client-side JavaScript', async () => {
    const files = await listFiles(dist);
    expect(files.filter((f) => /\.m?js$/.test(f))).toEqual([]);

    for (const file of files.filter((f) => f.endsWith('.html'))) {
      // Case-insensitive, as HTML tag and attribute names are.
      const scripts = (await page(file)).match(/<script\b[^>]*>/gi) ?? [];
      expect(
        scripts.filter((tag) => !tag.toLowerCase().includes('application/ld+json')),
        file,
      ).toEqual([]);
    }
  });

  it('hides the renderer controls that need its client script', async () => {
    const css = (await listFiles(dist)).filter((f) => f.endsWith('.css'));
    const styles = (await Promise.all(css.map(page))).join('\n');

    expect(styles).toMatch(/\.gram-recipe \.copy-shopping-btn\{display:none\}/);
  });

  it('prints the default view without controls or tooltips, with the shopping list open', async () => {
    const print = (await stylesOf('rendu/brookie/index.html')).match(/@media print\{.*?\}\}/s)?.[0] ?? '';

    expect(print).toMatch(/\.gram-recipe details::details-content\{content-visibility:visible\}/);
    expect(print).toMatch(/\.gram-recipe \.edit-portions-btn[^{]*\{display:none\}/);
    expect(print).toMatch(/\.gram-recipe \.steps>li[^{]*\{break-inside:avoid\}/);
  });

  it.each(['recettes/brookie/index.html', 'rendu/brookie/index.html'])(
    'themes the default view through the --astro-gram-* properties on %s',
    async (path) => {
      const styles = await stylesOf(path);

      expect(styles).toMatch(/:where\(\.gram-recipe\)\{[^}]*--_astro-gram-color-text:var\(--color-text\)/);
      expect(styles).toMatch(
        /:where\(\.gram-recipe>\*\)\{[^}]*--color-text:var\(--astro-gram-text-color,var\(--_astro-gram-color-text\)\)/,
      );
    },
  );

  it('keeps recipe pages structurally accessible', async () => {
    for (const id of recipeIds.flatMap((recipe) => [
      `recettes/${recipe}`,
      `natif/${recipe}`,
      ...viewLayouts.map((layout) => `vue/${layout}/${recipe}`),
    ])) {
      const html = await page(`${id}/index.html`);

      expect(html.match(/<h1\b/g), id).toHaveLength(1);
      expect(html).toMatch(/<html lang="fr"/);
      for (const button of html.match(/<button\b[^>]*>/g) ?? []) {
        expect(button, id).toMatch(/aria-label="[^"]+"/);
      }
    }
  });

  it('passes axe-core and html-validate on every page, renderer markup aside', async () => {
    const pages = (await listFiles(dist)).filter((f) => f.endsWith('.html'));
    const unexpected: string[] = [];
    const seen = new Set<string>();

    for (const file of pages) {
      const showsRenderer = rendererPages.test(file);
      for (const finding of await a11yFindings(await page(file))) {
        const rule = ruleOf(finding);
        if (showsRenderer && rule in rendererFindings) seen.add(rule);
        else unexpected.push(`${file}: ${finding}`);
      }
    }

    expect(unexpected).toEqual([]);
    // An entry the renderer no longer triggers goes, so the list does not rot.
    expect(Object.keys(rendererFindings).filter((rule) => !seen.has(rule))).toEqual([]);
  });

  it('does not leak build-machine paths', async () => {
    for (const file of await listFiles(dist)) {
      expect(await page(file), file).not.toContain(repoRoot);
    }
  });
});
