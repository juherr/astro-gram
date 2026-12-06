// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from '../helpers.ts';

const css = readFileSync(join(repoRoot, 'src/components.css'), 'utf-8');
const readme = readFileSync(join(repoRoot, 'README.md'), 'utf-8');
/** The stylesheet without its comments, which may quote anything. */
const code = css.replace(/\/\*[\s\S]*?\*\//g, '');

/**
 * Every `--astro-gram-*` property the stylesheet reads, with the fallback of
 * each `var()`: `undefined` when it has none (the property then inherits, or
 * falls back to the initial value).
 */
function customProperties(): Map<string, Set<string | undefined>> {
  const found = new Map<string, Set<string | undefined>>();
  for (const [, name, fallback] of code.matchAll(/var\(\s*(--astro-gram-[\w-]+)\s*(?:,\s*([^()]+?)\s*)?\)/g)) {
    const fallbacks = found.get(name!) ?? new Set();
    fallbacks.add(fallback);
    found.set(name!, fallbacks);
  }
  return found;
}

/** The single default of a property, as written in its `var()` fallbacks. */
function defaultOf(name: string): string {
  const fallbacks = [...(customProperties().get(name) ?? [])];
  expect(fallbacks, name).toHaveLength(1);
  expect(fallbacks[0], name).toBeDefined();
  return fallbacks[0]!;
}

/** WCAG 2.x relative luminance of a `#rrggbb` colour. */
function luminance(hex: string): number {
  expect(hex).toMatch(/^#[0-9a-f]{6}$/i);
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** WCAG 2.x contrast ratio of two `#rrggbb` colours. */
function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light! + 0.05) / (dark! + 0.05);
}

/**
 * The page the defaults are designed for. The stylesheet sets no background
 * by default (`--astro-gram-background` has no fallback): the components sit
 * on the site's own, assumed light; a dark site sets the colour properties.
 */
const lightPage = '#ffffff';

describe('astro-gram/components.css', () => {
  it('computes WCAG ratios as the specification does', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
  });

  it('gives each custom property one default, a hex colour for every colour', () => {
    const properties = customProperties();

    expect(properties.size).toBeGreaterThan(0);
    for (const [name, fallbacks] of properties) {
      expect([...fallbacks], name).toHaveLength(1);
      const [fallback] = fallbacks;
      if (name.endsWith('-color') && fallback !== undefined) expect(fallback, name).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it.each([
    ['--astro-gram-muted-color', lightPage],
    ['--astro-gram-accent-color', lightPage],
    ['--astro-gram-print-color', '#ffffff'],
  ])('keeps %s at AA contrast (4.5:1) on %s', (property, background) => {
    expect(contrast(defaultOf(property), background)).toBeGreaterThanOrEqual(4.5);
  });

  it('writes no colour, font or length outside a custom property fallback', () => {
    const declarations = [...code.matchAll(/(?:^|[;{])\s*([\w-]+)\s*:\s*([^;{}]+)/g)]
      .filter(([, property]) => !property!.startsWith('--'))
      .map(([, property, value]) => [property!, value!.replace(/var\([^()]*\)/g, '').trim()] as const);

    expect(declarations.length).toBeGreaterThan(0);
    for (const [property, value] of declarations) {
      expect(value, property).not.toMatch(/#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/i);
      if (/^(color|background|border|font|margin|padding|gap|row-gap|column-gap)/.test(property)) {
        expect(value, `${property}: ${value}`).not.toMatch(/\d(px|rem|em)\b/);
      }
    }
  });

  it('stays in its own cascade layer, under the components’ roots, without imports or web fonts', () => {
    expect(code).not.toMatch(/@import|@font-face|url\(/);
    expect(code).not.toContain('!important');

    // Every top-level block is the layer: nothing outside it.
    const outside = code.replace(/@layer astro-gram\s*\{[\s\S]*\}\s*$/, '').trim();
    expect(outside).toBe('');

    const selectors = [...code.matchAll(/([^{};]+)\{/g)]
      .map(([, selector]) => selector!.trim())
      .filter((selector) => !selector.startsWith('@'));
    expect(selectors.length).toBeGreaterThan(0);
    for (const selector of selectors) {
      for (const part of selector.split(/,(?![^(]*\))/)) {
        expect(part.trim(), selector).toMatch(/^:where\([^)]*\.astro-gram-/);
      }
    }
  });

  it('documents every custom property with its default in the README', () => {
    for (const [name, fallbacks] of customProperties()) {
      const [fallback] = fallbacks;
      const row = readme.split('\n').find((line) => line.startsWith(`| \`${name}\` |`));
      expect(row, name).toBeDefined();
      expect(row, name).toContain(fallback === undefined ? '| none |' : `| \`${fallback}\` |`);
    }
  });
});
