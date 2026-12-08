// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileGramFile } from '../../src/compile.ts';
import { recipeImage } from '../../src/image.ts';
import { recipeToJsonLd } from '../../src/json-ld.ts';
import { recipeMetadata } from '../../src/meta.ts';
import { fixturesDir } from '../helpers.ts';

/** A hand-written recipe shaped like one migrated from WordPress: astro-gram conventions plus site-only keys. */
const root = join(fixturesDir, 'wordpress');
const entry = join(root, 'tarte-aux-pommes.gram');
const load = async () => (await compileGramFile(entry, { root })).recipe;

describe('a recipe migrated from WordPress', () => {
  it('reads the astro-gram conventions and the Gram keys', async () => {
    const metadata = recipeMetadata(await load());

    expect(metadata).toEqual({
      title: 'Tarte aux pommes',
      category: 'Dessert',
      tags: ['dessert', 'pommes', 'tarte'],
      language: 'fr',
      source: ['https://blog.example.com/2026/12/tarte-aux-pommes/'],
      image: 'images/tarte.jpg',
      imageAlt: 'Une tarte aux pommes dorée',
      published: '2026-12-06T08:30:00Z',
      updated: '2026-12-07',
      portions: 6,
      yield: ['6'],
      durations: {},
      issues: [],
    });
  });

  it('keeps the site-only keys in the frontmatter as Gram stores them, as strings', async () => {
    const recipe = await load();

    expect(recipe.meta).toMatchObject({
      permalink: '/2026/12/tarte-aux-pommes/',
      wp_id: '1234',
      wp_categories: ['Desserts', 'Fruits'],
      wp_tags: ['automne'],
      draft: 'true',
      redirect_from: ['/?p=1234', '/recettes/tarte-pommes/'],
      slug: 'tarte-aux-pommes',
    });
  });

  it('resolves the image next to the recipe', async () => {
    const recipe = await load();

    expect(
      await recipeImage(recipe, entry, 'tarte-aux-pommes.gram', undefined, {
        base: root,
        root,
        publicDir: join(root, 'public'),
      }),
    ).toEqual({
      src: './images/tarte.jpg',
      file: join(root, 'images/tarte.jpg'),
      within: root,
    });
  });

  it('publishes the authored data as structured data, and nothing else', async () => {
    const image = 'https://example.com/_astro/tarte.webp';

    const jsonLd = recipeToJsonLd(await load(), { image });

    expect(jsonLd).toMatchObject({
      name: 'Tarte aux pommes',
      image: [image],
      inLanguage: 'fr',
      datePublished: '2026-12-06T08:30:00Z',
      dateModified: '2026-12-07',
      keywords: 'dessert, pommes, tarte',
      recipeCategory: 'Dessert',
      isBasedOn: ['https://blog.example.com/2026/12/tarte-aux-pommes/'],
      recipeYield: ['6'],
    });
    expect(Object.keys(jsonLd).sort()).toEqual(
      [
        '@context',
        '@type',
        'name',
        'image',
        'inLanguage',
        'datePublished',
        'dateModified',
        'keywords',
        'recipeCategory',
        'isBasedOn',
        'recipeYield',
        'recipeIngredient',
        'recipeInstructions',
      ].sort(),
    );
  });

  it('publishes no image from the relative frontmatter path alone', async () => {
    expect(recipeToJsonLd(await load())).not.toHaveProperty('image');
  });
});
