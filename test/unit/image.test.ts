// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GramRecipeData } from '../../src/compile.ts';
import { recipeImage } from '../../src/image.ts';
import { fixturesDir } from '../helpers.ts';

const entry = join(fixturesDir, 'images/relative.gram');

function withImage(image: string): GramRecipeData {
  return { meta: { title: 'Galette', image } } as unknown as GramRecipeData;
}

async function read(image: string) {
  const source = `---\ntitle: 'Galette'\nimage: ${image}\n---\n[Mélanger] @farine{250g}.\n`;
  return recipeImage(withImage(image), entry, 'galette.gram', source);
}

describe('recipeImage', () => {
  it.each([
    ['a relative path', './photo.jpg', './photo.jpg'],
    ['a parent-relative path', '../images/photo.jpg', undefined],
    ['a bare file name that exists', 'photo.jpg', './photo.jpg'],
    ['a bare alias', 'missing.jpg', 'missing.jpg'],
    ['a `~/` alias', '~/assets/galette.jpg', '~/assets/galette.jpg'],
    ['an `@/` alias', '@/assets/galette.jpg', '@/assets/galette.jpg'],
    ['a scoped package', '@scope/images/galette.jpg', '@scope/images/galette.jpg'],
    ['a public path', '/images/galette.jpg', '/images/galette.jpg'],
    ['an http URL', 'http://example.com/galette.jpg', 'http://example.com/galette.jpg'],
    ['an https URL', 'https://example.com/galette.jpg', 'https://example.com/galette.jpg'],
    ['an upper-case scheme', 'HTTPS://example.com/galette.jpg', 'HTTPS://example.com/galette.jpg'],
  ])('accepts %s', async (_, image, src) => {
    const result = await read(image);

    expect(result.diagnostic?.code).not.toBe('ASTRO_GRAM_IMAGE_UNSUPPORTED_URL');
    if (src !== undefined) expect(result.src).toBe(src);
  });

  it.each([
    ['a data URL', 'data:image/png;base64,iVBORw0KGgo='],
    ['a javascript URL', 'javascript:alert(1)'],
    ['a mixed-case javascript URL', 'JavaScript:alert(1)'],
    ['a vbscript URL', 'vbscript:msgbox(1)'],
    ['a file URL', 'file:///etc/passwd'],
    ['an ftp URL', 'ftp://example.com/galette.jpg'],
    ['a blob URL', 'blob:https://example.com/1234'],
    ['an http URL without slashes', 'http:galette.jpg'],
    ['an https URL without a host', 'https://'],
    ['an https URL with a space in the host', 'https://exa mple.com/galette.jpg'],
    ['an http URL with an unclosed IPv6 host', 'http://[::1/galette.jpg'],
    ['a protocol-relative URL', '//cdn.example.com/galette.jpg'],
    ['a backslash-led path', '\\\\cdn.example.com\\galette.jpg'],
    ['a slash-backslash path', '/\\cdn.example.com/galette.jpg'],
    ['a control character', 'java\tscript:alert(1)'],
  ])('refuses %s with a located error', async (_, image) => {
    const result = await read(image);

    expect(result.src).toBeUndefined();
    expect(result.diagnostic).toMatchObject({
      severity: 'error',
      code: 'ASTRO_GRAM_IMAGE_UNSUPPORTED_URL',
      file: 'galette.gram',
      line: 3,
      column: 1,
    });
  });

  it('checks the value as read, trimmed, so leading spaces hide no scheme', async () => {
    const result = await recipeImage(withImage('  javascript:alert(1)  '), entry, 'galette.gram', undefined);

    expect(result.diagnostic).toMatchObject({ code: 'ASTRO_GRAM_IMAGE_UNSUPPORTED_URL', file: 'galette.gram' });
  });

  it('refuses a list of images with a located error, publishing none of them', async () => {
    const images = ['./photo.jpg', 'https://example.com/galette.jpg'];
    const recipe = { meta: { title: 'Galette', image: images } } as unknown as GramRecipeData;
    const source = `---\ntitle: 'Galette'\nimage:\n  - ./photo.jpg\n  - https://example.com/galette.jpg\n---\n`;

    const result = await recipeImage(recipe, entry, 'galette.gram', source);

    expect(result.src).toBeUndefined();
    expect(result.file).toBeUndefined();
    expect(result.diagnostic).toMatchObject({
      severity: 'error',
      code: 'ASTRO_GRAM_IMAGE_INVALID',
      file: 'galette.gram',
      line: 3,
      column: 1,
    });
  });
});
