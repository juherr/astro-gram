// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { join } from 'node:path';
import { getDictionary } from '@gram-lang/i18n';
import { toHTML } from '@gram-lang/renderer';
import { describe, expect, it } from 'vitest';
import { GramIngredients, GramSteps } from '../../src/components/index.ts';
import { compileGramFile, type GramRecipeData } from '../../src/compile.ts';
import { recipeToJsonLd } from '../../src/json-ld.ts';
import { fixturesDir } from '../helpers.ts';
import { render } from './render.ts';

const root = join(fixturesDir, 'components');

async function compile(file: string): Promise<GramRecipeData> {
  return (await compileGramFile(join(root, file), { root })).recipe;
}

function plain(html: string): string {
  return html
    .replace(/<svg[\s\S]*?<\/svg>/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&#0?39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Text with a space at every tag, so that words of two blocks never run together. */
function spaced(html: string): string {
  return plain(html.replace(/<[^>]+>/g, ' '));
}

/** The text of every element whose class list starts with `className`, nested elements included. */
function texts(html: string, className: string): string[] {
  const opening = new RegExp(`<(\\w+)[^>]*class="${className}[ "][^>]*>`, 'g');
  return [...html.matchAll(opening)].map((match) => {
    const body = html.slice(match.index + match[0].length);
    let depth = 1;
    for (const tag of body.matchAll(new RegExp(`<(/?)${match[1]}[\\s>]`, 'g'))) {
      depth += tag[1] ? -1 : 1;
      if (depth === 0) return plain(body.slice(0, tag.index));
    }
    return plain(body);
  });
}

/** The words of a text, punctuation dropped, to compare two renderings of the same steps. */
function words(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

/** Whether `needle` appears in `haystack` in order, other words allowed in between. */
function isSubsequence(needle: string[], haystack: string[]): { ok: boolean; missing?: string; at: number } {
  let at = 0;
  for (const word of needle) {
    const found = haystack.indexOf(word, at);
    if (found < 0) return { ok: false, missing: word, at };
    at = found + 1;
  }
  return { ok: true, at };
}

/**
 * The official instructions and notes, without icons, tooltips, the
 * alternatives badge and the section ingredient lists (GramIngredients' part).
 */
function officialSteps(recipe: GramRecipeData, lang: string): string {
  const html = toHTML(recipe, { lang });
  const start = html.indexOf('<div class="instructions">');
  return plain(
    html
      .slice(start)
      .replace(/<div class="section-ingredients">[\s\S]*?<\/div>/g, '')
      .replace(/<span class="ingredient-alt-badge"[\s\S]*?<\/span>/g, '')
      .replace(/&#8288;|&nbsp;/g, ' ')
      .replace(/<a [^>]*class="note-return"[^>]*>[\s\S]*?<\/a>/g, ''),
  );
}

const VOID = new Set(['br', 'hr', 'img', 'input', 'meta', 'link', 'source', 'wbr']);
const INLINE = new Set(['span', 'a', 'sup', 'time', 'strong', 'em', 'b', 'i', 'small']);
const BLOCK = new Set([
  'p',
  'div',
  'ol',
  'ul',
  'li',
  'section',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'aside',
  'header',
  'footer',
]);

/** Nesting errors: a block inside an inline element, anything but `<li>` directly in a list, unbalanced tags. */
function nestingErrors(html: string): string[] {
  const errors: string[] = [];
  const stack: string[] = [];
  for (const [, closing, rawName] of html.matchAll(/<(\/?)([a-zA-Z][\w-]*)[^>]*>/g)) {
    const name = (rawName ?? '').toLowerCase();
    if (VOID.has(name)) continue;
    if (closing) {
      if (stack.pop() !== name) errors.push(`unbalanced </${name}>`);
      continue;
    }
    const parent = stack.at(-1);
    if (BLOCK.has(name) && stack.some((open) => INLINE.has(open))) errors.push(`<${name}> inside inline`);
    if ((parent === 'ol' || parent === 'ul') && name !== 'li') errors.push(`<${name}> directly in <${parent}>`);
    stack.push(name);
  }
  if (stack.length > 0) errors.push(`unclosed ${stack.join(' ')}`);
  return errors;
}

/** Each list item's number, from its list's `start`, as a reader sees it, per section. */
function numbers(html: string): number[][] {
  return [...html.matchAll(/<section class="astro-gram-steps-section"[\s\S]*?<\/section>/g)].map(([section]) =>
    [...section.matchAll(/<ol([^>]*)>([\s\S]*?)<\/ol>/g)].flatMap(([, attributes, body]) => {
      const start = Number(/ start="(\d+)"/.exec(attributes ?? '')?.[1] ?? 1);
      return [...(body ?? '').matchAll(/<li[ >]/g)].map((_, i) => start + i);
    }),
  );
}

function officialNumbers(recipe: GramRecipeData): number[][] {
  return [...toHTML(recipe, { lang: 'en' }).matchAll(/<ol class="steps">([\s\S]*?)<\/ol>/g)].map(([, body]) =>
    [...(body ?? '').matchAll(/<li value="(\d+)"/g)].map((m) => Number(m[1])),
  );
}

describe('GramSteps', () => {
  it('shows one section without its title, its steps keeping their recipe-wide ids', async () => {
    const recipe = await compile('kitchen-sink.gram');

    const [dough, bake] = await Promise.all(
      [0, 1].map((section) => render(GramSteps, { recipe, idPrefix: 'ks', section })),
    );

    expect(bake).toMatch(/<h2 id="ks-steps-1" class="astro-gram-steps-title">/);
    expect(texts(bake ?? '', 'astro-gram-steps-section-title')).toEqual([]);
    expect([...(bake ?? '').matchAll(/<li id="(ks-step-\d+)"/g)].map((m) => m[1])).toEqual(['ks-step-4', 'ks-step-5']);
    // Shown alone, the reference to the dough links nowhere: section 0 may not be on the page.
    expect(bake).toContain('<span class="astro-gram-step-reference">dough</span>');
    expect(bake).not.toContain('href="#ks-steps-0"');
    expect(dough).toMatch(/<h2 id="ks-steps-0" /);
    // Notes belong to their section, numbered there.
    expect(dough).toContain('id="ks-steps-0-note-1"');
    expect(bake).not.toContain('astro-gram-steps-notes');
  });

  it('links a reference to another section only when linkedSections says it is on the page', async () => {
    const recipe = await compile('kitchen-sink.gram');

    const bake = await render(GramSteps, { recipe, idPrefix: 'ks', section: 1, linkedSections: [0] });

    expect(bake).toContain('<a class="astro-gram-step-reference" href="#ks-steps-0">dough</a>');
    await expect(render(GramSteps, { recipe, idPrefix: 'ks', section: 1, linkedSections: [7] })).rejects.toThrow(
      /section 7 does not exist/,
    );
    await expect(render(GramSteps, { recipe, linkedSections: [0] })).rejects.toThrow(/applies with section only/);
  });

  it('leaves the section anchor to the page with anchor="page"', async () => {
    const recipe = await compile('kitchen-sink.gram');

    const bake = await render(GramSteps, { recipe, idPrefix: 'ks', section: 1, anchor: 'page' });

    expect(bake).toMatch(/<h2 class="astro-gram-steps-title">/);
    expect(bake).not.toContain('id="ks-steps-1"');
    expect(bake).toContain('id="ks-step-4"');
    await expect(render(GramSteps, { recipe, anchor: 'page' })).rejects.toThrow(/applies with section only/);
  });

  it('validates the section before it takes an id prefix', async () => {
    const recipe = { ...(await compile('kitchen-sink.gram')), astroGram: { lang: 'en', id: 'ks' } } as GramRecipeData;
    const locals = {};

    await expect(render(GramSteps, { recipe, section: 9 }, { locals })).rejects.toThrow(RangeError);
    await expect(render(GramIngredients, { recipe, section: 9 }, { locals })).rejects.toThrow(RangeError);
    await expect(render(GramSteps, { recipe, section: 1, linkedSections: [9] }, { locals })).rejects.toThrow(
      RangeError,
    );

    expect(await render(GramSteps, { recipe }, { locals })).toContain('id="astro-gram-ks-steps"');
    expect(await render(GramIngredients, { recipe }, { locals })).toContain('id="astro-gram-ks-ingredients"');
  });

  it('lists each section under a localized block heading, with no script', async () => {
    const html = await render(GramSteps, { recipe: await compile('kitchen-sink.gram'), idPrefix: 'ks' });

    expect(html).toMatch(/<section class="astro-gram-steps">/);
    expect(html).toMatch(/<h2 id="ks-steps" class="astro-gram-steps-title">Instructions<\/h2>/);
    expect(texts(html, 'astro-gram-steps-section-title')).toEqual(['Dough', 'Bake']);
    expect(texts(html, 'astro-gram-steps-output')).toEqual(['Intermediate result for this section: dough']);
    expect(texts(html, 'astro-gram-step-comment')).toEqual(['A standalone comment before the first step.']);
    expect(html).not.toContain('<script');
    expect(html).not.toContain('data-tooltip');
  });

  it('reads as plain text without styles, with everything the renderer hides in tooltips', async () => {
    const html = await render(GramSteps, { recipe: await compile('kitchen-sink.gram') });

    expect(texts(html, 'astro-gram-step')).toEqual([
      'Mix flour (500 g) (sifted) with salt (1 tsp) (optional) and water (300 ml) (lukewarm)[1]',
      'Knead butter (20 g) or margarine (20 g) into the bowl for 10 min.',
      'Add flour (100 g) (sifted), eggs (3) and yeast (7 g) → dough',
      'Bake dough at 180 °C for 25–30 min, until golden.',
      'Rest 1 h (passive) before serving.',
    ]);
    expect(html).toContain('<time class="astro-gram-step-timer" datetime="PT10M">10\u00a0min</time>');
    expect(html).toContain('<span class="astro-gram-step-timer">25–30\u00a0min</span>');
  });

  it('shows a timer name and ratio and a composite parent, which the renderer leaves out or hides', async () => {
    const recipe = await compile('details.gram');
    const fr = getDictionary('fr').renderer;

    expect(texts(await render(GramSteps, { recipe }), 'astro-gram-step')).toEqual([
      'Season roast (1 kg) with zest (1) (Taken from: 2 lemon).',
      'Roast roast for 30 min (Ratio: 15 min / 500 g of roast), then boil the eggs for 3 min (eggs).',
    ]);
    const html = await render(GramSteps, { recipe, lang: 'fr' });
    expect(texts(html, 'astro-gram-step-parent')).toEqual([`(${fr.tooltipTakenFrom}${fr.colon}2 lemon)`]);
    expect(texts(html, 'astro-gram-step-timer-ratio')).toEqual([
      `(${fr.tooltipRatio}${fr.colon}15 min / 500 g de roast)`,
    ]);
    expect(texts(html, 'astro-gram-step-timer-name')).toEqual(['(eggs)']);
  });

  it('shows a cookware count, the notes of a temperature and a target state, and no space before a note mark', async () => {
    const html = await render(GramSteps, { recipe: await compile('annotated.gram') });

    expect(texts(html, 'astro-gram-step')).toEqual([
      'Bake the dough in tins (×2) at 160 °C (fan) until golden (a skewer comes out clean).',
      'Leave it to cool[1]',
    ]);
    expect(texts(html, 'astro-gram-step-temperature-note')).toEqual(['(fan)']);
    expect(texts(html, 'astro-gram-step-checkpoint-note')).toEqual(['(a skewer comes out clean)']);
  });

  it('marks up an ingredient sharing its id with a piece of cookware as an ingredient', async () => {
    const html = await render(GramSteps, { recipe: await compile('same-id.gram') });

    expect(texts(html, 'astro-gram-step-ingredient-name')).toEqual(['pan', 'pan', 'pot']);
    expect(texts(html, 'astro-gram-step-cookware')).toEqual(['pan', 'pan (×2)', 'pot']);
  });

  it('loses no word of the official rendering', async () => {
    for (const file of ['kitchen-sink.gram', 'modular.gram', 'details.gram']) {
      const recipe = await compile(file);
      const html = await render(GramSteps, { recipe });

      expect(isSubsequence(words(officialSteps(recipe, 'en')), words(spaced(html))), file).toMatchObject({ ok: true });
    }
  });

  it('turns inline comments into notes linked both ways, and links a reference to its section', async () => {
    const html = await render(GramSteps, { recipe: await compile('kitchen-sink.gram'), idPrefix: 'ks' });

    expect(html).toContain(
      '<sup class="astro-gram-step-note-ref"><a href="#ks-note-1" id="ks-note-ref-1">[1]</a></sup>',
    );
    expect(html).toMatch(/<h3 id="ks-notes" class="astro-gram-steps-notes-title">Notes<\/h3>/);
    expect(html).toMatch(
      /<li id="ks-note-1">an inline note <a href="#ks-note-ref-1" aria-label="Return to step">↩<\/a><\/li>/,
    );
    expect(html).toContain('<a class="astro-gram-step-reference" href="#ks-steps-0">dough</a>');
  });

  it('numbers steps across standalone comments as the renderer does, outside the lists', async () => {
    const recipe = structuredClone(await compile('kitchen-sink.gram'));
    recipe.sections[0]?.steps.splice(2, 0, { type: 'comment', value: 'Between two steps.', kind: 'line' });
    const html = await render(GramSteps, { recipe });

    expect(numbers(html)).toEqual(officialNumbers(recipe));
    expect(numbers(html)).toEqual([
      [1, 2, 3],
      [1, 2],
    ]);
    expect(html).toMatch(/<ol class="astro-gram-steps-list" start="2">/);
    expect(texts(html, 'astro-gram-step-comment')).toEqual([
      'A standalone comment before the first step.',
      'Between two steps.',
    ]);
  });

  it('shows the module a composed section comes from', async () => {
    const html = await render(GramSteps, { recipe: await compile('modular.gram') });

    expect(texts(html, 'astro-gram-steps-section-title')).toEqual(['Sauce (Tomato sauce)', 'Pasta']);
    expect(texts(html, 'astro-gram-steps-output')).toEqual(['Intermediate result for this section: sauce']);
  });

  it('follows the requested heading level and language', async () => {
    const recipe = await compile('kitchen-sink.gram');
    const html = await render(GramSteps, { recipe, lang: 'fr', headingLevel: 3 });
    const fr = getDictionary('fr').renderer;

    expect(html).toMatch(new RegExp(`<h3 [^>]*class="astro-gram-steps-title">${fr.instructions}</h3>`));
    expect(html).toMatch(/<h4 [^>]*class="astro-gram-steps-section-title">Dough<\/h4>/);
    expect(html).toMatch(new RegExp(`<h4 [^>]*class="astro-gram-steps-notes-title">${fr.notes}</h4>`));
    expect(texts(html, 'astro-gram-step-alternative')).toEqual([`butter (20 g) ${fr.or} margarine (20 g)`]);
    expect(texts(html, 'astro-gram-step-optional')).toEqual([`(${fr.optional.toLocaleLowerCase('fr')})`]);
    expect(texts(html, 'astro-gram-step-passive')).toEqual([`(${fr.passive})`]);
    expect(isSubsequence(words(officialSteps(recipe, 'fr')), words(spaced(html)))).toMatchObject({ ok: true });
  });

  it('keeps ids unique on a page with several recipes, and every link resolves', async () => {
    const kitchen = await compile('kitchen-sink.gram');
    const page = [
      await render(GramIngredients, { recipe: kitchen }),
      await render(GramSteps, { recipe: kitchen }),
      await render(GramSteps, { recipe: kitchen, idPrefix: 'second' }),
      await render(GramSteps, { recipe: await compile('modular.gram') }),
    ].join('\n');
    const ids = [...page.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    const targets = [...page.matchAll(/\shref="#([^"]+)"/g)].map((m) => m[1]);

    expect(ids.length).toBeGreaterThan(10);
    expect(new Set(ids).size).toBe(ids.length);
    expect(targets.length).toBeGreaterThan(0);
    expect(targets.filter((t) => !ids.includes(t))).toEqual([]);
  });

  it('anchors every structured data step on the very step it describes, in every fixture', async () => {
    const files = ['kitchen-sink.gram', 'modular.gram', 'annotated.gram', 'details.gram', 'reference.gram'];
    for (const file of files) {
      const recipe = await compile(file);
      const html = await render(GramSteps, { recipe, idPrefix: 'r', quantities: 'none', timerKind: false });
      const shown = new Map(
        [...html.matchAll(/<li id="([^"]+)" class="astro-gram-step">/g)].map((m) => {
          const body = html.slice((m.index ?? 0) + m[0].length);
          return [m[1], words(plain(body.slice(0, body.indexOf('</li>'))))] as const;
        }),
      );
      const instructions = recipeToJsonLd(recipe, {
        url: 'https://example.com/r/',
        stepIdPrefix: 'r',
      }).recipeInstructions;
      const steps = (instructions as { itemListElement?: unknown[] }[]).flatMap(
        (item) => (item.itemListElement ?? [item]) as { text: string; url: string }[],
      );

      expect(steps.length, file).toBeGreaterThan(0);
      expect(shown.size, file).toBe((html.match(/class="astro-gram-step"/g) ?? []).length);
      for (const step of steps) {
        const id = new URL(step.url).hash.slice(1);
        // Its words in its order, the page adding only quantities and markers: the anchor is this step's, not a neighbour's.
        expect(isSubsequence(words(step.text), shown.get(id) ?? []), `${file} #${id}: ${step.text}`).toMatchObject({
          ok: true,
        });
      }
    }
  });

  it('escapes the recipe text it prints', async () => {
    const recipe = structuredClone(await compile('kitchen-sink.gram'));
    const [section] = recipe.sections;
    if (section) section.title = '<img src=x onerror=alert(2)>';
    const step = section?.steps.find((block) => block.type === 'step');
    if (step?.type === 'step') step.content = ['<script>alert(1)</script> ', ...step.content];
    const html = await render(GramSteps, { recipe });

    expect(html).not.toContain('<script');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('&lt;img src=x onerror=alert(2)&gt;');
  });

  it('keeps section and notes headings one level below, up to h6', async () => {
    const recipe = await compile('kitchen-sink.gram');
    const at5 = await render(GramSteps, { recipe, headingLevel: 5 });
    const at6 = await render(GramSteps, { recipe, headingLevel: 6 });

    expect(at5).toMatch(/<h5 [^>]*class="astro-gram-steps-title">/);
    expect(at5).toMatch(/<h6 [^>]*class="astro-gram-steps-section-title">Dough<\/h6>/);
    expect(at5).toMatch(/<h6 [^>]*class="astro-gram-steps-notes-title">/);
    expect(at6).toMatch(/<h6 [^>]*class="astro-gram-steps-title">/);
    expect(at6).toMatch(/<h6 [^>]*class="astro-gram-steps-section-title">Dough<\/h6>/);
    expect(at6).toMatch(/<h6 [^>]*class="astro-gram-steps-notes-title">/);
  });

  it('renders with an invalid language tag, from the recipe or the prop', async () => {
    const recipe = structuredClone(await compile('kitchen-sink.gram'));
    recipe.meta = { ...recipe.meta, language: 'fr_FR' } as GramRecipeData['meta'];

    expect(texts(await render(GramSteps, { recipe }), 'astro-gram-step-optional')).toHaveLength(1);
    expect(texts(await render(GramSteps, { recipe, lang: '' }), 'astro-gram-step-optional')).toHaveLength(1);
  });

  it('nests only valid markup', async () => {
    for (const file of ['kitchen-sink.gram', 'modular.gram', 'details.gram']) {
      const html = await render(GramSteps, { recipe: await compile(file) });

      expect(nestingErrors(html), file).toEqual([]);
    }
  });

  describe('step text options', () => {
    it('keeps the default output with the default values passed explicitly', async () => {
      for (const file of ['kitchen-sink.gram', 'modular.gram', 'details.gram']) {
        const recipe = await compile(file);

        expect(await render(GramSteps, { recipe, quantities: 'inline', timerKind: true }), file).toBe(
          await render(GramSteps, { recipe }),
        );
      }
    });

    it('omits the quantities after ingredient names with quantities="none", alternatives included', async () => {
      const html = await render(GramSteps, { recipe: await compile('kitchen-sink.gram'), quantities: 'none' });

      expect(texts(html, 'astro-gram-step')).toEqual([
        'Mix flour (sifted) with salt (optional) and water (lukewarm)[1]',
        'Knead butter or margarine into the bowl for 10 min.',
        'Add flour (sifted), eggs and yeast → dough',
        'Bake dough at 180 °C for 25–30 min, until golden.',
        'Rest 1 h (passive) before serving.',
      ]);
      expect(texts(html, 'astro-gram-step-alternative')).toEqual(['butter or margarine']);
      expect(html).not.toContain('astro-gram-step-quantity');
    });

    it('keeps the composite parent, timer name and ratio with quantities="none"', async () => {
      const html = await render(GramSteps, { recipe: await compile('details.gram'), quantities: 'none' });

      expect(texts(html, 'astro-gram-step')).toEqual([
        'Season roast with zest (Taken from: 2 lemon).',
        'Roast roast for 30 min (Ratio: 15 min / 500 g of roast), then boil the eggs for 3 min (eggs).',
      ]);
    });

    it('omits the amount of a reference with quantities="none", and keeps its link', async () => {
      const recipe = await compile('reference.gram');
      const inline = await render(GramSteps, { recipe, idPrefix: 'ref' });
      const none = await render(GramSteps, { recipe, idPrefix: 'ref', quantities: 'none' });
      const link = '<a class="astro-gram-step-reference" href="#ref-steps-0">dough</a>';

      expect(inline).toContain(`${link} <span class="astro-gram-step-quantity">(400 g)</span>`);
      expect(texts(inline, 'astro-gram-step').at(-1)).toBe('Shape dough (400 g) into a loaf.');
      expect(none).toContain(link);
      expect(texts(none, 'astro-gram-step').at(-1)).toBe('Shape dough into a loaf.');
      expect(none).not.toContain('astro-gram-step-quantity');
    });

    it('hides the timer kind but keeps its duration with timerKind={false}', async () => {
      const html = await render(GramSteps, { recipe: await compile('kitchen-sink.gram'), timerKind: false });

      expect(texts(html, 'astro-gram-step').at(-1)).toBe('Rest 1 h before serving.');
      expect(texts(html, 'astro-gram-step').at(1)).toBe(
        'Knead butter (20 g) or margarine (20 g) into the bowl for 10 min.',
      );
      expect(html).toMatch(/<time class="astro-gram-step-timer" datetime="PT1H">1\u00a0h<\/time> before serving/);
      expect(html).not.toContain('astro-gram-step-passive');
    });

    it('renders the step text alone with both options, in any language', async () => {
      const recipe = await compile('kitchen-sink.gram');
      const fr = getDictionary('fr').renderer;

      expect(
        texts(await render(GramSteps, { recipe, quantities: 'none', timerKind: false }), 'astro-gram-step'),
      ).toEqual([
        'Mix flour (sifted) with salt (optional) and water (lukewarm)[1]',
        'Knead butter or margarine into the bowl for 10 min.',
        'Add flour (sifted), eggs and yeast → dough',
        'Bake dough at 180 °C for 25–30 min, until golden.',
        'Rest 1 h before serving.',
      ]);
      const html = await render(GramSteps, { recipe, lang: 'fr', quantities: 'none', timerKind: false });
      expect(texts(html, 'astro-gram-step-alternative')).toEqual([`butter ${fr.or} margarine`]);
      expect(texts(html, 'astro-gram-step-optional')).toEqual([`(${fr.optional.toLocaleLowerCase('fr')})`]);
      expect(html).not.toContain(`(${fr.passive})`);
    });

    it('keeps ids, notes and section links with both options', async () => {
      const html = await render(GramSteps, {
        recipe: await compile('kitchen-sink.gram'),
        idPrefix: 'ks',
        quantities: 'none',
        timerKind: false,
      });

      expect(html).toContain(
        '<sup class="astro-gram-step-note-ref"><a href="#ks-note-1" id="ks-note-ref-1">[1]</a></sup>',
      );
      expect(html).toContain('<a class="astro-gram-step-reference" href="#ks-steps-0">dough</a>');
      expect(nestingErrors(html)).toEqual([]);
    });

    it('leaves the recipe data, the ingredient list and the structured data unchanged', async () => {
      const recipe = await compile('kitchen-sink.gram');
      const data = structuredClone(recipe);
      const ingredients = await render(GramIngredients, { recipe, idPrefix: 'ks' });
      const jsonLd = recipeToJsonLd(recipe);

      const steps = await render(GramSteps, { recipe, quantities: 'none', timerKind: false });

      expect(steps).not.toContain('astro-gram-step-quantity');
      expect(recipe).toEqual(data);
      expect(await render(GramIngredients, { recipe, idPrefix: 'ks' })).toBe(ingredients);
      expect(plain(ingredients)).toContain('500 g');
      expect(recipeToJsonLd(recipe)).toEqual(jsonLd);
    });
  });

  it('renders a token it does not know as plain text', async () => {
    const recipe = structuredClone(await compile('modular.gram'));
    const step = recipe.sections[1]?.steps[1];
    if (step?.type === 'step') step.content = ['Serve ', { type: 'mystery', value: 'hot' } as never, '.'];
    const html = await render(GramSteps, { recipe });

    expect(texts(html, 'astro-gram-step').at(-1)).toBe('Toss Serve hot.');
  });
});
