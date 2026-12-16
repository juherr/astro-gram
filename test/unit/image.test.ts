// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { GramRecipeData } from '../../src/compile.ts';
import { recipeImage } from '../../src/image.ts';
import { fixturesDir } from '../helpers.ts';

const base = join(fixturesDir, 'images');
const entry = join(base, 'relative.gram');
const roots = { base, root: base, publicDir: join(base, 'public') };

function withImage(image: string): GramRecipeData {
  return { meta: { title: 'Galette', image } } as unknown as GramRecipeData;
}

async function read(image: string) {
  const source = `---\ntitle: 'Galette'\nimage: ${image}\n---\n[Mélanger] @farine{250g}.\n`;
  return recipeImage(withImage(image), entry, 'galette.gram', source, roots);
}

describe('recipeImage', () => {
  it.each([
    ['a relative path', './photo.jpg', './photo.jpg'],
    ['a bare file name that exists', 'photo.jpg', './photo.jpg'],
    ['an http URL', 'http://example.com/galette.jpg', 'http://example.com/galette.jpg'],
    ['an https URL', 'https://example.com/galette.jpg', 'https://example.com/galette.jpg'],
    ['an upper-case scheme', 'HTTPS://example.com/galette.jpg', 'HTTPS://example.com/galette.jpg'],
    ['an https URL with a query', 'https://example.com/galette.jpg?w=800', 'https://example.com/galette.jpg?w=800'],
  ])('accepts %s', async (_, image, src) => {
    const result = await read(image);

    expect(result.diagnostic?.code).not.toBe('ASTRO_GRAM_IMAGE_UNSUPPORTED_URL');
    if (src !== undefined) expect(result.src).toBe(src);
  });

  // A bare value is a path relative to the recipe file, never handed to Vite to resolve as an alias.
  it.each([
    ['a bare file name that exists nowhere', 'missing.jpg'],
    ['a `~/` alias', '~/assets/galette.jpg'],
    ['an `@/` alias', '@/assets/galette.jpg'],
    ['a scoped package', '@scope/images/galette.jpg'],
    ['a package specifier', 'some-package/galette.jpg'],
  ])('refuses %s, naming no file next to the recipe, as not found', async (_, image) => {
    const result = await read(image);

    expect(result.src).toBeUndefined();
    expect(result.file).toBe(join(base, image));
    expect(result.diagnostic).toMatchObject({
      severity: 'error',
      code: 'ASTRO_GRAM_IMAGE_NOT_FOUND',
      file: 'galette.gram',
      line: 3,
      column: 1,
    });
    expect(result.diagnostic?.message).toContain('relative to the recipe file');
    expect(result.diagnostic?.message).toContain('aliases');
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
    const result = await recipeImage(withImage('  javascript:alert(1)  '), entry, 'galette.gram', undefined, roots);

    expect(result.diagnostic).toMatchObject({ code: 'ASTRO_GRAM_IMAGE_UNSUPPORTED_URL', file: 'galette.gram' });
  });

  it('refuses a list of images with a located error, publishing none of them', async () => {
    const images = ['./photo.jpg', 'https://example.com/galette.jpg'];
    const recipe = { meta: { title: 'Galette', image: images } } as unknown as GramRecipeData;
    const source = `---\ntitle: 'Galette'\nimage:\n  - ./photo.jpg\n  - https://example.com/galette.jpg\n---\n`;

    const result = await recipeImage(recipe, entry, 'galette.gram', source, roots);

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

describe('recipeImage confinement to the base directory', () => {
  // <dir>/recipes is the base, <dir>/recipes-evil a sibling sharing its prefix, <dir>/outside elsewhere.
  let dir: string;
  let recipesBase: string;
  const png = 'not really a png';

  beforeEach(async () => {
    // Resolved, since on macOS os.tmpdir() lies under /var, a symbolic link to /private/var.
    dir = await realpath(await mkdtemp(join(tmpdir(), 'astro-gram-image-confine-')));
    recipesBase = join(dir, 'recipes');
    await mkdir(join(recipesBase, 'galette/images'), { recursive: true });
    await mkdir(join(recipesBase, 'images'));
    await mkdir(join(dir, 'recipes-evil'));
    await mkdir(join(dir, 'outside'));
    await writeFile(join(recipesBase, 'galette/images/photo.png'), png);
    await writeFile(join(recipesBase, 'images/shared.png'), png);
    await writeFile(join(dir, 'recipes-evil/photo.png'), png);
    await writeFile(join(dir, 'outside/secret.png'), png);
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  async function readIn(image: string) {
    const source = `---\ntitle: 'Galette'\nimage: ${image}\n---\n`;
    const recipeEntry = join(recipesBase, 'galette/recipe.gram');
    return recipeImage(withImage(image), recipeEntry, 'galette/recipe.gram', source, {
      base: recipesBase,
      root: dir,
      publicDir: join(dir, 'public'),
    });
  }

  const outsideBase = {
    severity: 'error',
    code: 'ASTRO_GRAM_IMAGE_OUTSIDE_BASE',
    file: 'galette/recipe.gram',
    line: 3,
    column: 1,
  };

  it.each([
    ['a relative path', './images/photo.png', './images/photo.png', 'galette/images/photo.png'],
    ['a bare path', 'images/photo.png', './images/photo.png', 'galette/images/photo.png'],
  ])('accepts %s inside the base', async (_, image, src, file) => {
    expect(await readIn(image)).toEqual({ src, file: join(recipesBase, file) });
  });

  it.each([
    ['a FIFO', async (path: string) => execFileSync('mkfifo', [path])],
    ['a directory', async (path: string) => mkdir(path)],
  ])('refuses %s inside the base as not a regular file, watching it, without opening it', async (_, make) => {
    await make(join(recipesBase, 'galette/images/odd.png'));

    expect(await readIn('./images/odd.png')).toEqual({
      file: join(recipesBase, 'galette/images/odd.png'),
      diagnostic: {
        ...outsideBase,
        code: 'ASTRO_GRAM_IMAGE_NOT_FILE',
        message: expect.stringMatching(/not a regular file/),
      },
    });
  });

  it('refuses an image it cannot check (a link loop) instead of taking it for a missing one', async () => {
    await symlink('loop2.png', join(recipesBase, 'galette/images/loop1.png'));
    await symlink('loop1.png', join(recipesBase, 'galette/images/loop2.png'));

    const result = await readIn('./images/loop1.png');

    expect(result).toEqual({
      file: join(recipesBase, 'galette/images/loop1.png'),
      diagnostic: { ...outsideBase, code: 'ASTRO_GRAM_IMAGE_UNREADABLE', message: expect.stringContaining('(ELOOP)') },
    });
    expect(result.diagnostic?.message).not.toContain(dir);
  });

  it('accepts a symbolic link that resolves inside the base, watching the link', async () => {
    await symlink(join(recipesBase, 'images/shared.png'), join(recipesBase, 'galette/images/link.png'));

    expect(await readIn('./images/link.png')).toEqual({
      src: './images/link.png',
      file: join(recipesBase, 'galette/images/link.png'),
    });
  });

  it.each([
    ['NFC', 'NFD'],
    ['NFD', 'NFC'],
  ] as const)(
    'refuses, unprobed, a path climbing back in through the base name in %s spelled in %s',
    async (baseForm, valueForm) => {
      // On a filesystem that keeps both forms apart (Linux), the other spelling may be a twin folder
      // outside the base: only the string check, before any probe, keeps it out.
      const name = 'recettes-é';
      const base = join(dir, name.normalize(baseForm));
      await mkdir(join(base, 'galette'), { recursive: true });
      await writeFile(join(base, 'galette/photo.png'), png);
      const image = `../../${name.normalize(valueForm)}/galette/photo.png`;

      const result = await recipeImage(
        withImage(image),
        join(base, 'galette/recipe.gram'),
        'galette/recipe.gram',
        `---\ntitle: 'Galette'\nimage: ${image}\n---\n`,
        {
          base,
          root: dir,
          publicDir: join(dir, 'public'),
        },
      );

      expect(result.file).toBeUndefined();
      expect(result.diagnostic).toMatchObject({ ...outsideBase, code: 'ASTRO_GRAM_IMAGE_UNSUPPORTED_URL' });
    },
  );

  it.each([
    ['a file', 'images/leak.png', 'outside/secret.png', 'images/leak.png'],
    ['a directory', 'leak', 'outside', 'leak/secret.png'],
  ])('refuses a symbolic link to %s outside the base', async (_, link, target, image) => {
    await symlink(join(dir, target), join(recipesBase, 'galette', link));

    for (const value of [`./${image}`, image]) {
      const result = await readIn(value);

      expect(result.src).toBeUndefined();
      expect(result.file).toBeUndefined();
      expect(result.diagnostic).toMatchObject(outsideBase);
    }
  });

  // Astro hands Vite only the part before `?`, so the `..` after it would lead the checks back into the base.
  it.each([
    ['a relative path', '../../outside/secret.png?astroContentImageFlag=&/../../recipes/galette/images/photo.png'],
    ['a bare path', 'images/../../../outside/secret.png?a=&/../../recipes/galette/images/photo.png'],
    ['a relative path inside the base', './images/photo.png?w=10'],
    ['an alias', '~/assets/galette.png?w=10'],
  ])('refuses %s carrying a query, without watching it', async (_, image) => {
    const result = await readIn(image);

    expect(result.src).toBeUndefined();
    expect(result.file).toBeUndefined();
    expect(result.diagnostic).toMatchObject({ ...outsideBase, code: 'ASTRO_GRAM_IMAGE_UNSUPPORTED_URL' });
    expect(result.diagnostic?.message).toContain('`?`');
  });

  // Vite turns `\\` into `/`, so the checks would see one in-base file name.
  it.each([
    [
      'a backslash path through a file named after it',
      './a\\..\\..\\..\\outside\\secret.png',
      'a\\..\\..\\..\\outside\\secret.png',
    ],
    ['a bare backslash path', 'a\\..\\..\\..\\outside\\secret.png', 'a\\..\\..\\..\\outside\\secret.png'],
    ['a percent-encoded path', './%2e%2e/%2e%2e/outside/secret.png', '%2e%2e/%2e%2e/outside/secret.png'],
    ['a fragment', '../../outside/secret.png#/../../recipes/galette/images/photo.png', undefined],
  ])('refuses %s, a character outside the image grammar', async (_, image, literal) => {
    if (literal !== undefined) {
      await mkdir(dirname(join(recipesBase, 'galette', literal)), { recursive: true });
      await writeFile(join(recipesBase, 'galette', literal), png);
    }

    const result = await readIn(image);

    expect(result.src).toBeUndefined();
    expect(result.file).toBeUndefined();
    expect(result.diagnostic).toMatchObject({ ...outsideBase, code: 'ASTRO_GRAM_IMAGE_UNSUPPORTED_URL' });
  });

  // Vite resolves an alias against its target, which these checks do not know.
  it.each([
    ['an alias climbing out of its target', '~/../../outside/secret.png'],
    ['a bare path climbing out', 'images/../../../outside/secret.png'],
    ['a missing bare path climbing out', 'images/../../../outside/missing.png'],
    ['a bare path staying in the base', 'images/../images/photo.png'],
  ])('refuses %s, a `..` segment outside a `.`-relative path', async (_, image) => {
    const result = await readIn(image);

    expect(result.src).toBeUndefined();
    expect(result.file).toBeUndefined();
    expect(result.diagnostic).toMatchObject({ ...outsideBase, code: 'ASTRO_GRAM_IMAGE_UNSUPPORTED_URL' });
    expect(result.diagnostic?.message).toContain('`..`');
  });

  // ADR 0013: no image value may climb, whatever its form, even one that would stay inside.
  it.each([
    ['a `../` path into a shared folder of the base', '../images/shared.png'],
    ['a `./` path climbing back in', './images/../images/photo.png'],
    ['a `../` path leaving the base', '../../outside/secret.png'],
    ['a missing `../` path', '../../outside/missing.png'],
    ['a sibling folder sharing the base prefix', '../../recipes-evil/photo.png'],
    ['a `/…` path climbing out of the project root', '/../outside/secret.png'],
    ['a `/…` path climbing back in', '/public/../public/images/pub.png'],
  ])('refuses, unprobed, %s: a `..` segment in any image value', async (_, image) => {
    const result = await readIn(image);

    expect(result.src).toBeUndefined();
    expect(result.file).toBeUndefined();
    expect(result.diagnostic).toMatchObject({ ...outsideBase, code: 'ASTRO_GRAM_IMAGE_UNSUPPORTED_URL' });
    expect(result.diagnostic?.message).toContain('`..`');
  });

  it('keeps reporting a missing file inside the base as not found, watching it', async () => {
    const result = await readIn('./images/missing.png');

    expect(result.file).toBe(join(recipesBase, 'galette/images/missing.png'));
    expect(result.diagnostic).toMatchObject({ code: 'ASTRO_GRAM_IMAGE_NOT_FOUND', file: 'galette/recipe.gram' });
  });

  it('leaves a remote URL to Astro', async () => {
    const image = 'https://example.com/galette.png';

    expect(await readIn(image)).toEqual({ src: image });
  });

  it('accepts a bare path with the allowed punctuation, made relative', async () => {
    const name = 'images/Crêpe (1) & co, ~v1+2_x @2.png';
    await writeFile(join(recipesBase, 'galette', name), png);

    expect(await readIn(name)).toEqual({
      src: `./${name}`,
      file: join(recipesBase, 'galette', name),
    });
  });

  // Vite would resolve the missing `evil/…` as a package from the recipe folder, following the link out of the base.
  it('refuses a bare path that a committed `node_modules` link would resolve as a package', async () => {
    await mkdir(join(recipesBase, 'galette/node_modules'));
    await symlink(join(dir, 'outside'), join(recipesBase, 'galette/node_modules/evil'));

    const result = await readIn('evil/secret.png');

    expect(result.src).toBeUndefined();
    expect(result.diagnostic).toMatchObject({ ...outsideBase, code: 'ASTRO_GRAM_IMAGE_NOT_FOUND' });
  });

  it('refuses an alias whose target holds a link leading outside, as not found next to the recipe', async () => {
    await mkdir(join(dir, 'src'));
    await symlink(join(dir, 'outside/secret.png'), join(dir, 'src/leak.png'));

    const result = await readIn('~/leak.png');

    expect(result.src).toBeUndefined();
    expect(result.diagnostic).toMatchObject({ ...outsideBase, code: 'ASTRO_GRAM_IMAGE_NOT_FOUND' });
  });
});

describe('recipeImage confinement of `/…` paths to the project', () => {
  // <dir>/site is the Astro project, <dir>/outside lies elsewhere on the filesystem.
  let dir: string;
  let site: string;
  const png = 'not really a png';

  beforeEach(async () => {
    dir = await realpath(await mkdtemp(join(tmpdir(), 'astro-gram-image-project-')));
    site = join(dir, 'site');
    await mkdir(join(site, 'public/images'), { recursive: true });
    await mkdir(join(site, 'src/assets'), { recursive: true });
    await mkdir(join(site, 'src/content/recipes'), { recursive: true });
    await mkdir(join(dir, 'outside'));
    await writeFile(join(site, 'public/images/pub.png'), png);
    await writeFile(join(site, 'src/assets/photo.png'), png);
    await writeFile(join(dir, 'outside/secret.png'), png);
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  async function readIn(image: string) {
    const base = join(site, 'src/content/recipes');
    const source = `---\ntitle: 'Galette'\nimage: ${image}\n---\n`;
    return recipeImage(withImage(image), join(base, 'galette.gram'), 'galette.gram', source, {
      base,
      root: site,
      publicDir: join(site, 'public'),
    });
  }

  it.each([
    ['a public asset', '/images/pub.png', 'public'],
    ['a file of the project', '/src/assets/photo.png', '.'],
  ])('leaves %s to Astro, with the file it names', async (_, image, dir) => {
    const dirPath = join(site, dir);

    expect(await readIn(image)).toEqual({ src: image, file: join(dirPath, image.slice(1)) });
  });

  // Astro fails the build on such a path anyway.
  it('refuses a path that exists nowhere, found neither in the public directory nor in the project', async () => {
    const result = await readIn('/images/missing.png');

    expect(result.src).toBeUndefined();
    expect(result.file).toBeUndefined();
    expect(result.diagnostic).toMatchObject({ code: 'ASTRO_GRAM_IMAGE_NOT_FOUND', file: 'galette.gram', line: 3 });
  });

  // Vite resolves `/@fs/<path>` as that filesystem path, whatever file the project holds at that name.
  it.each([
    ['a Vite `/@fs/` path', '@fs', undefined],
    ['a Vite `/@id/` path', '@id', undefined],
    ['a Vite `/@fs/` path with a decoy under the project root', '@fs', ''],
    ['a Vite `/@fs/` path with a decoy in the public directory', '@fs', 'public'],
  ])('refuses %s, a first segment in the `@` namespace', async (_, prefix, decoyDir) => {
    const secret = join(dir, 'outside/secret.png');
    if (decoyDir !== undefined) {
      const decoy = join(site, decoyDir, prefix, secret);
      await mkdir(dirname(decoy), { recursive: true });
      await writeFile(decoy, png);
    }

    const result = await readIn(`/${prefix}${secret}`);

    expect(result.src).toBeUndefined();
    expect(result.file).toBeUndefined();
    expect(result.diagnostic).toMatchObject({
      code: 'ASTRO_GRAM_IMAGE_UNSUPPORTED_URL',
      file: 'galette.gram',
      line: 3,
    });
    expect(result.diagnostic?.message).toContain('`@`');
  });

  it('refuses an absolute filesystem path outside the project', async () => {
    const image = join(dir, 'outside/secret.png');

    const result = await readIn(image);

    expect(result.src).toBeUndefined();
    expect(result.file).toBeUndefined();
    expect(result.diagnostic).toMatchObject({
      severity: 'error',
      code: 'ASTRO_GRAM_IMAGE_OUTSIDE_PROJECT',
      file: 'galette.gram',
      line: 3,
      column: 1,
    });
  });

  it('refuses a `/…` path leaving the project through a symbolic link of the project', async () => {
    await symlink(join(dir, 'outside/secret.png'), join(site, 'src/assets/leak.png'));

    const result = await readIn('/src/assets/leak.png');

    expect(result.src).toBeUndefined();
    expect(result.diagnostic).toMatchObject({ code: 'ASTRO_GRAM_IMAGE_OUTSIDE_PROJECT' });
  });

  // Vite serves the public file, so a link there must not lead out of the public directory, even into the project.
  it.each([
    ['outside the project', 'outside/secret.png'],
    ['into the project', 'site/src/assets/photo.png'],
  ])('refuses a public asset whose symbolic link leads out of the public directory, %s', async (_, target) => {
    await symlink(join(dir, target), join(site, 'public/images/leak.png'));

    const result = await readIn('/images/leak.png');

    expect(result.src).toBeUndefined();
    expect(result.diagnostic).toMatchObject({ code: 'ASTRO_GRAM_IMAGE_OUTSIDE_PROJECT', line: 3, column: 1 });
  });

  describe('order of the public directory and the project root', () => {
    // `/src/assets/photo.png` exists in the project; each case puts something at the same path in public/.
    const image = '/src/assets/photo.png';
    const publicPath = () => join(site, 'public/src/assets/photo.png');

    beforeEach(async () => {
      await mkdir(join(site, 'public/src/assets'), { recursive: true });
    });

    it('takes the project file when the public directory has none', async () => {
      expect(await readIn(image)).toEqual({ src: image, file: join(site, image.slice(1)) });
    });

    it('takes the project file when the project has no public directory', async () => {
      await rm(join(site, 'public'), { recursive: true });

      expect(await readIn(image)).toEqual({ src: image, file: join(site, image.slice(1)) });
    });

    it('takes the public file first', async () => {
      await writeFile(publicPath(), png);

      expect(await readIn(image)).toEqual({ src: image, file: publicPath() });
    });

    it.each([
      ['a FIFO', 'ASTRO_GRAM_IMAGE_NOT_FILE', async () => execFileSync('mkfifo', [publicPath()])],
      ['a directory', 'ASTRO_GRAM_IMAGE_NOT_FILE', async () => mkdir(publicPath())],
      [
        'a link loop',
        'ASTRO_GRAM_IMAGE_UNREADABLE',
        async () => {
          await symlink('loop2.png', join(site, 'public/src/assets/loop1.png'));
          await symlink('loop1.png', join(site, 'public/src/assets/loop2.png'));
          await symlink('loop1.png', publicPath());
        },
      ],
    ])('refuses a public path holding %s, without falling back to the project file', async (_, code, make) => {
      await make();

      const result = await readIn(image);

      expect(result).toEqual({ diagnostic: expect.objectContaining({ code, file: 'galette.gram', line: 3 }) });
      expect(result.diagnostic?.message).not.toContain(dir);
    });

    it('refuses an image when the public directory is a file, without falling back or throwing', async () => {
      await rm(join(site, 'public'), { recursive: true });
      await writeFile(join(site, 'public'), 'not a directory');

      const result = await readIn(image);

      expect(result).toEqual({ diagnostic: expect.objectContaining({ code: 'ASTRO_GRAM_IMAGE_UNREADABLE' }) });
      expect(result.diagnostic?.message).not.toContain(dir);
    });

    it('refuses a project file that is a FIFO', async () => {
      execFileSync('mkfifo', [join(site, 'src/assets/pipe.png')]);

      expect((await readIn('/src/assets/pipe.png')).diagnostic).toMatchObject({ code: 'ASTRO_GRAM_IMAGE_NOT_FILE' });
    });
  });

  it('accepts a public asset whose symbolic link stays in the public directory', async () => {
    await symlink(join(site, 'public/images/pub.png'), join(site, 'public/images/link.png'));

    expect(await readIn('/images/link.png')).toEqual({
      src: '/images/link.png',
      file: join(site, 'public/images/link.png'),
    });
  });

  // Astro hands Vite only the part before `?`; the `..` after it lead the checks back into public/.
  it.each([
    [
      'an absolute path outside the project',
      () => {
        const path = join(dir, 'outside/secret.png');
        const depth = path.split('/').filter(Boolean).length;
        return `${path}?astroContentImageFlag=&${'/..'.repeat(depth)}/images/pub.png`;
      },
    ],
    ['a path climbing out of the project root', () => '/../outside/secret.png?a=&/../../public/images/pub.png'],
  ])('refuses %s whose query leads back into the public directory', async (_, value) => {
    const result = await readIn(value());

    expect(result.src).toBeUndefined();
    expect(result.diagnostic).toMatchObject({ code: 'ASTRO_GRAM_IMAGE_UNSUPPORTED_URL', line: 3, column: 1 });
  });

  it('refuses a public asset carrying a query', async () => {
    expect((await readIn('/images/pub.png?w=10')).diagnostic).toMatchObject({
      code: 'ASTRO_GRAM_IMAGE_UNSUPPORTED_URL',
    });
  });
});
