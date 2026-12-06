// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileGramFile } from '../../src/compile.ts';
import { recipeMetadata } from '../../src/meta.ts';
import type { GramRecipeData } from '../../src/compile.ts';
import { recipesDir } from '../helpers.ts';

const load = async (file: string) => (await compileGramFile(join(recipesDir, file), { root: recipesDir })).recipe;
const withMeta = (meta: Record<string, string | string[]>) => ({ meta }) as unknown as GramRecipeData;

describe('recipeMetadata', () => {
  it('normalises the frontmatter of a compiled recipe', async () => {
    const recipe = await load('brookie.gram');
    const before = structuredClone(recipe.meta);

    const metadata = recipeMetadata(recipe);

    expect(metadata).toMatchObject({
      title: 'Brookie',
      description: "Un brownie surmonté d'une pâte à cookie, cuits ensemble.",
      author: ['Équipe astro-gram'],
      tags: ['dessert', 'chocolat'],
      category: 'Dessert',
      portions: 12,
      makes: 'un moule de 20x30 cm',
      yield: ['12', 'un moule de 20x30 cm'],
      language: 'fr',
    });
    expect(recipe.meta).toEqual(before);
  });

  it('reads single values as one-item lists, without splitting them', () => {
    const metadata = recipeMetadata(withMeta({ author: 'Alice, Bob', tags: 'a, b', source: 'https://example.com/x' }));

    expect(metadata.author).toEqual(['Alice, Bob']);
    expect(metadata.tags).toEqual(['a, b']);
    expect(metadata.source).toEqual(['https://example.com/x']);
  });

  it('reads the first item of a list where Gram expects text', () => {
    expect(recipeMetadata(withMeta({ cuisine: ['française', 'bretonne'] })).cuisine).toBe('française');
  });

  it('leaves out blank values', () => {
    const metadata = recipeMetadata(withMeta({ description: '  ', author: ['', ' '], portions: '' }));

    expect(metadata).not.toHaveProperty('description');
    expect(metadata).not.toHaveProperty('author');
    expect(metadata).not.toHaveProperty('portions');
  });

  it('reads portions as a number only when the whole value is one', () => {
    expect(recipeMetadata(withMeta({ portions: '4' })).portions).toBe(4);
    expect(recipeMetadata(withMeta({ portions: '1.5' })).portions).toBe(1.5);

    const range = recipeMetadata(withMeta({ portions: '2-3' }));
    expect(range).not.toHaveProperty('portions');
    expect(range.yield).toEqual(['2-3']);
    expect(range.issues).toEqual([{ key: 'portions', value: '2-3', reason: 'notANumber' }]);
  });

  it('reads authored durations in minutes with Gram duration syntax', () => {
    const metadata = recipeMetadata(withMeta({ prep_time: '20 min', cook_time: '1 heure 30', total_time: "5'30\"" }));

    expect(metadata.durations).toEqual({ prepTime: 20, cookTime: 90, totalTime: 5.5 });
    expect(metadata.issues).toEqual([]);
  });

  it('has no durations when none is written', async () => {
    expect(recipeMetadata(await load('brookie.gram')).durations).toEqual({});
  });

  it('ignores and reports durations it cannot read exactly', () => {
    const metadata = recipeMetadata(
      withMeta({ prep_time: '30', cook_time: '45 min - 1 h', total_time: 'PT1H' }),
    );

    expect(metadata.durations).toEqual({});
    expect(metadata.issues).toEqual([
      { key: 'prep_time', value: '30', reason: 'missingUnit' },
      { key: 'cook_time', value: '45 min - 1 h', reason: 'range' },
      { key: 'total_time', value: 'PT1H', reason: 'iso8601' },
    ]);
  });

  it('reports a prep or cook time written without the other as unpaired, keeping its value', () => {
    const metadata = recipeMetadata(withMeta({ cook_time: '20 min', total_time: '1h75' }));

    expect(metadata.durations).toEqual({ cookTime: 20 });
    expect(metadata.issues).toEqual([
      { key: 'total_time', value: '1h75', reason: 'overflow60' },
      { key: 'cook_time', value: '20 min', reason: 'unpaired' },
    ]);
  });

  it('reads the image as written, and reports a list', () => {
    expect(recipeMetadata(withMeta({ image: ' ./crepes.jpg ' })).image).toBe('./crepes.jpg');

    const list = recipeMetadata(withMeta({ image: ['a.jpg', 'b.jpg'] }));
    expect(list).not.toHaveProperty('image');
    expect(list.issues).toEqual([{ key: 'image', value: ['a.jpg', 'b.jpg'], reason: 'list' }]);
  });

  it('reads the authored image text alternative, leaving out a blank one', () => {
    expect(recipeMetadata(withMeta({ image_alt: ' Une crêpe dorée ' })).imageAlt).toBe('Une crêpe dorée');
    expect(recipeMetadata(withMeta({ image_alt: ' ' }))).not.toHaveProperty('imageAlt');
  });

  it('keeps `image_alt` in the compiled frontmatter', async () => {
    expect(recipeMetadata(await load('crepes.gram')).imageAlt).toMatch(/crêpe/);
  });

  it('reads the publication dates as written when they are ISO 8601', () => {
    const metadata = recipeMetadata(withMeta({ published: '2026-12-06T08:30:00Z', updated: ' 2026-12-07 ' }));

    expect(metadata).toMatchObject({ published: '2026-12-06T08:30:00Z', updated: '2026-12-07' });
    expect(metadata.issues).toEqual([]);
  });

  it('ignores and reports publication dates that are not ISO 8601', () => {
    const metadata = recipeMetadata(
      withMeta({ published: '6 décembre 2026', updated: ['2026-12-06', '2026-12-07'] }),
    );

    expect(metadata).not.toHaveProperty('published');
    expect(metadata).not.toHaveProperty('updated');
    expect(metadata.issues).toEqual([
      { key: 'published', value: '6 décembre 2026', reason: 'notIsoDate' },
      { key: 'updated', value: ['2026-12-06', '2026-12-07'], reason: 'list' },
    ]);
  });

  it.each([
    ['a date that does not exist', '2026-02-30'],
    ['a YAML timestamp with a space', '2026-12-06 08:30:00'],
    ['a number', '20261206'],
  ])('reports %s as a publication date that is not ISO 8601', (_, value) => {
    expect(recipeMetadata(withMeta({ published: value })).issues).toEqual([
      { key: 'published', value, reason: 'notIsoDate' },
    ]);
  });

  it('leaves out blank publication dates', () => {
    const metadata = recipeMetadata(withMeta({ published: ' ', updated: '' }));

    expect(metadata).not.toHaveProperty('published');
    expect(metadata).not.toHaveProperty('updated');
    expect(metadata.issues).toEqual([]);
  });

  it('ignores and reports zero and list durations', () => {
    const metadata = recipeMetadata(withMeta({ prep_time: '0 min', cook_time: ['20 min'] }));

    expect(metadata.durations).toEqual({});
    expect(metadata.issues).toEqual([
      { key: 'prep_time', value: '0 min', reason: 'zero' },
      { key: 'cook_time', value: ['20 min'], reason: 'list' },
    ]);
  });
});
