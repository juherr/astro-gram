// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { build } from 'astro';
import { JSDOM } from 'jsdom';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { fixturesDir } from '../helpers.ts';

/**
 * The frontmatter dates of #220 on the path a site uses: recipes built by the
 * loader, each page's JSON-LD read back. `zoned` carries `Z` and an offset,
 * `zoneless` a date-time without a zone (left out, with a build warning) and a
 * plain date (published as written).
 */
const root = join(fixturesDir, 'dates-site');
const dist = join(root, 'dist');
const jsonLdOf = async (id: string) => {
  const html = await readFile(join(dist, 'recettes', id, 'index.html'), 'utf-8');
  const script = new JSDOM(html).window.document.querySelector('script[type="application/ld+json"]');
  return JSON.parse(script?.textContent ?? '{}') as Record<string, unknown>;
};

describe('JSON-LD frontmatter dates in a built site (#220)', () => {
  const warnings: string[] = [];

  beforeAll(async () => {
    await rm(dist, { recursive: true, force: true });
    const warn = vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
      warnings.push(args.map(String).join(' '));
    });
    try {
      await build({ root, logLevel: 'error' });
    } finally {
      warn.mockRestore();
    }
  }, 120_000);

  afterAll(async () => {
    await rm(dist, { recursive: true, force: true });
    await rm(join(root, '.astro'), { recursive: true, force: true });
  });

  it('publishes date-times with Z or an offset as written', async () => {
    expect(await jsonLdOf('zoned')).toMatchObject({
      datePublished: '2026-12-06T08:30:00Z',
      dateModified: '2026-12-07T10:00:00+01:00',
    });
  });

  it('leaves out a date-time without a zone and keeps a plain date', async () => {
    const jsonLd = await jsonLdOf('zoneless');

    expect(jsonLd).not.toHaveProperty('datePublished');
    expect(jsonLd).toMatchObject({ dateModified: '2026-12-07' });
  });

  it('warns once about the zoneless date, naming the entry and the value', () => {
    expect(warnings.filter((warning) => warning.includes('[astro-gram]'))).toEqual([
      '[astro-gram] zoneless: the frontmatter published "2026-12-06T08:30:00" has no time zone (Z or ±hh:mm), so the JSON-LD leaves it out.',
    ]);
  });
});
