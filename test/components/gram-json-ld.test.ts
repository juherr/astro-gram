// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GramJsonLd } from '../../src/components/index.ts';
import { compileGramFile } from '../../src/compile.ts';
import { fixturesDir } from '../helpers.ts';
import { render } from './render.ts';

const root = join(fixturesDir, 'components');

async function jsonLdImage(image: unknown): Promise<unknown> {
  const { recipe } = await compileGramFile(join(root, 'kitchen-sink.gram'), { root });
  const html = await render(GramJsonLd, { recipe, image });
  const json = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '{}';
  return (JSON.parse(json) as { image?: unknown }).image;
}

describe('GramJsonLd', () => {
  it('publishes absolute http(s) image URLs', async () => {
    const image = await jsonLdImage(['https://example.com/a.jpg', 'http://example.com/b.jpg']);

    expect(image).toEqual(['https://example.com/a.jpg', 'http://example.com/b.jpg']);
  });

  it.each([
    ['a javascript URL', 'javascript:alert(1)'],
    ['a mixed-case javascript URL', ' JavaScript:alert(1)'],
    ['a data URL', 'data:image/png;base64,iVBORw0KGgo='],
    ['a file URL', 'file:///etc/passwd'],
    ['a relative path', './photo.jpg'],
    ['an https URL without a host', 'https://'],
    ['an https URL with a space in the host', 'https://exa mple.com/galette.jpg'],
  ])('refuses %s', async (_, image) => {
    await expect(jsonLdImage(image)).rejects.toThrow(/GramJsonLd: the image .* is not an absolute http\(s\) URL/);
  });
});

describe('GramJsonLd dates', () => {
  const jsonLdOf = async (props: Record<string, unknown>) => {
    const { recipe } = await compileGramFile(join(root, 'kitchen-sink.gram'), { root });
    const html = await render(GramJsonLd, { recipe, ...props });
    return JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '{}') as Record<
      string,
      unknown
    >;
  };

  it('publishes a Date prop as an ISO 8601 date-time, and a date string as written', async () => {
    const jsonLd = await jsonLdOf({ datePublished: new Date(Date.UTC(2026, 11, 6)), dateModified: '2026-12-07' });

    expect(jsonLd).toMatchObject({ datePublished: '2026-12-06T00:00:00.000Z', dateModified: '2026-12-07' });
  });

  it('publishes the frontmatter dates by default, a prop overriding them', async () => {
    const wordpress = join(fixturesDir, 'wordpress');
    const { recipe } = await compileGramFile(join(wordpress, 'tarte-aux-pommes.gram'), { root: wordpress });
    const jsonLdFor = async (props: Record<string, unknown>) => {
      const html = await render(GramJsonLd, { recipe, ...props });
      return JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '{}') as Record<
        string,
        unknown
      >;
    };

    expect(await jsonLdFor({})).toMatchObject({ datePublished: '2026-12-06T08:30:00Z', dateModified: '2026-12-07' });
    expect(await jsonLdFor({ dateModified: '2026-12-08' })).toMatchObject({
      datePublished: '2026-12-06T08:30:00Z',
      dateModified: '2026-12-08',
    });
  });

  describe('a frontmatter date-time without a zone (#220)', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    const zoneless = async () => {
      const { recipe } = await compileGramFile(join(root, 'kitchen-sink.gram'), { root });
      return { ...recipe, meta: { ...recipe.meta, published: '2026-12-06T08:30:00', updated: '2026-12-07T09:00:00Z' } };
    };

    it('is left out of the JSON-LD, with a warning naming the recipe and the value', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const recipe = await zoneless();
      const html = await render(GramJsonLd, { recipe });
      const jsonLd = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '{}');

      expect(jsonLd).not.toHaveProperty('datePublished');
      expect(jsonLd).toMatchObject({ dateModified: '2026-12-07T09:00:00Z' });
      expect(warn.mock.calls).toEqual([
        [
          `[astro-gram] ${recipe.title}: the frontmatter published "2026-12-06T08:30:00" has no time zone (Z or ±hh:mm), so the JSON-LD leaves it out.`,
        ],
      ]);
    });

    it.each([
      ['the entry id', { lang: 'en', id: 'desserts/zoneless' }, undefined, 'desserts/zoneless'],
      ['"untitled" without an id or a title', undefined, '', 'untitled'],
    ])('names the recipe by %s', async (_, astroGram, title, label) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const recipe = { ...(await zoneless()), astroGram, ...(title === undefined ? {} : { title }) };
      await render(GramJsonLd, { recipe });

      expect(warn.mock.calls[0]?.[0]).toMatch(new RegExp(`^\\[astro-gram\\] ${label}: the frontmatter published`));
    });

    it('says when the offset, not the zone, is the reason', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const recipe = await zoneless();
      await render(GramJsonLd, {
        recipe: { ...recipe, meta: { ...recipe.meta, published: '2026-12-06T08:30:00-13:00' } },
      });

      expect(warn.mock.calls[0]?.[0]).toMatch(
        /published "2026-12-06T08:30:00-13:00" has an offset outside -12:00 to \+14:00,/,
      );
    });

    it('gives no warning when a prop replaces it', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      await render(GramJsonLd, { recipe: await zoneless(), datePublished: '2026-12-06' });

      expect(warn).not.toHaveBeenCalled();
    });
  });

  it('fails the render on a date that is not ISO 8601', async () => {
    await expect(jsonLdOf({ datePublished: 'Dec 6 2026' })).rejects.toThrow(
      /ASTRO_GRAM_INVALID_DATE: datePublished "Dec 6 2026"/,
    );
  });
});

describe('GramJsonLd publication props', () => {
  it('publishes the description, author and step urls it is given', async () => {
    const { recipe } = await compileGramFile(join(root, 'kitchen-sink.gram'), { root });
    const html = await render(GramJsonLd, {
      recipe,
      url: 'https://example.com/k/',
      description: 'Un résumé.',
      author: 'Sugar Baby',
      stepIdPrefix: 'k',
    });
    const jsonLd = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '{}') as {
      description?: string;
      author?: unknown;
      recipeInstructions?: unknown;
    };

    expect(jsonLd.description).toBe('Un résumé.');
    expect(jsonLd.author).toEqual([{ '@type': 'Person', name: 'Sugar Baby' }]);
    expect(JSON.stringify(jsonLd.recipeInstructions)).toContain('"url":"https://example.com/k/#k-step-1"');
  });
});
