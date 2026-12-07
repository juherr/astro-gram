// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from '../helpers.ts';

const require = createRequire(import.meta.url);
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');

const styles = stripComments(readFileSync(join(repoRoot, 'src/styles.css'), 'utf-8'));
const components = stripComments(readFileSync(join(repoRoot, 'src/components.css'), 'utf-8'));
const gram = stripComments(readFileSync(require.resolve('@gram-lang/renderer/gram.css'), 'utf-8'));
const readme = readFileSync(join(repoRoot, 'README.md'), 'utf-8');

/** The declarations of the first rule whose selector is exactly `selector`. */
function block(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return css.match(new RegExp(`(?:^|[{}])\\s*${escaped}\\s*\\{([^{}]*)\\}`))?.[1] ?? '';
}

/** `--_astro-gram-*` → the Gram token it copies, on the recipe's root. */
function captures(): Map<string, string> {
  const declarations = block(styles, ':where(.gram-recipe)');
  return new Map(
    [...declarations.matchAll(/(--_astro-gram-[\w-]+)\s*:\s*var\(\s*(--[\w-]+)\s*\)/g)].map(([, copy, token]) => [
      copy!,
      token!,
    ]),
  );
}

/** Gram token → the `--astro-gram-*` property and the copy it falls back to, on the root's children. */
function bridges(): Map<string, { property: string; fallback: string }> {
  const declarations = block(styles, ':where(.gram-recipe > *)');
  return new Map(
    [
      ...declarations.matchAll(
        /(--[\w-]+)\s*:\s*var\(\s*(--astro-gram-[\w-]+)\s*,\s*var\(\s*(--_astro-gram-[\w-]+)\s*\)\s*\)/g,
      ),
    ].map(([, token, property, fallback]) => [token!, { property: property!, fallback: fallback! }]),
  );
}

/** `--astro-gram-*` property → the Gram tokens its README row lists in the default view column. */
function documentedTokens(): Map<string, Set<string>> {
  const rows = readme.split('\n').filter((line) => /^\| `--astro-gram-[\w-]+` \|/.test(line));
  return new Map(
    rows.map((row) => {
      const cells = row.split('|').map((cell) => cell.trim());
      const property = cells[1]!.replaceAll('`', '');
      const last = cells.at(-2)!;
      return [property, new Set([...last.matchAll(/`(--[\w-]+)`/g)].map(([, token]) => token!))];
    }),
  );
}

describe('astro-gram/styles.css theme bridge', () => {
  it('bridges Gram tokens to --astro-gram-* properties', () => {
    expect(bridges().size).toBeGreaterThan(0);
  });

  it('drives the strong border of the default view with --astro-gram-border-color', () => {
    expect(bridges().get('--color-border')?.property).toBe('--astro-gram-border-color');
    expect(bridges().get('--color-border-strong')?.property).toBe('--astro-gram-border-color');
  });

  it('falls back to Gram’s own value, copied on the recipe’s root before the bridge', () => {
    const copies = captures();

    for (const [token, { fallback }] of bridges()) {
      expect(copies.get(fallback), token).toBe(token);
    }
    expect(copies.size).toBe(bridges().size);
  });

  it('only bridges tokens gram.css declares on :root', () => {
    const root = block(gram, ':root');

    for (const token of bridges().keys()) {
      expect(root, token).toMatch(new RegExp(`(?:^|;)\\s*${token}\\s*:`));
    }
  });

  it('only reads --astro-gram-* properties that components.css reads too', () => {
    const shared = new Set([...components.matchAll(/var\(\s*(--astro-gram-[\w-]+)/g)].map(([, name]) => name!));

    for (const { property } of bridges().values()) {
      expect(shared, property).toContain(property);
    }
  });

  it('lists in the README property table exactly the Gram tokens each property sets', () => {
    const bridged = new Map<string, Set<string>>();
    for (const [token, { property }] of bridges()) {
      bridged.set(property, (bridged.get(property) ?? new Set()).add(token));
    }
    const documented = documentedTokens();

    expect(documented.size).toBeGreaterThan(0);
    for (const [property, tokens] of documented) {
      expect([...tokens].sort(), property).toEqual([...(bridged.get(property) ?? [])].sort());
    }
    for (const property of bridged.keys()) expect(documented.has(property), property).toBe(true);
  });

  it('keeps specificity 0 and no !important', () => {
    expect(styles).not.toContain('!important');
    expect(styles).not.toMatch(/(?:^|[{}])\s*\.gram-recipe\s*(?:>\s*\*\s*)?\{/);
  });
});
