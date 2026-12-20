// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { build } from 'astro';
import { afterEach, describe, expect, it } from 'vitest';
import { fixturesDir } from '../helpers.ts';

// A 1×1 PNG, so that the image pipeline would process the file if the value reached it.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

// A 2×1 PNG for the image inside the base, so that its emitted copy cannot be the secret's.
const PHOTO = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR4nGP4z8DAwPAfAAcAAf9+CLHQAAAAAElFTkSuQmCC',
  'base64',
);

const ALIAS_CONFIG = `import { fileURLToPath } from 'node:url';

export default { vite: { resolve: { alias: { '~': fileURLToPath(new URL('./src', import.meta.url)) } } } };
`;

// A page that renders the recipe image, so that a build emits it.
const PHOTO_PAGE = `---
import { getCollection } from 'astro:content';

const [recipe] = await getCollection('recipes');
---
<img src={recipe.data.image.src} alt="" />
`;

let root = '';

async function write(path: string, content: string | Buffer): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}

interface Site {
  /** The `image` value of the recipe, given the site root. */
  image: (root: string) => string;
  /** The recipe folder, relative to the base. Defaults to `galette`; `''` is the base itself. */
  folder?: string;
  /** A file to create in the recipe folder, named literally. */
  literal?: string;
  /** A copy of the PNG to create at this path relative to the site root, given the site root. */
  decoy?: (root: string) => string;
  /** Symbolic links to create, both paths relative to the site root: link path → target. */
  links?: Record<string, string>;
  config?: string;
  /** The source of `src/pages/index.astro`. */
  page?: string;
}

/**
 * A site whose base is `src/content/recipes` and whose recipe lives in
 * `galette/`; `secret/secret.png` lies inside the project but outside the base,
 * `src/content/recipes/photo.png` inside it.
 */
async function createSite({ image, folder = 'galette', literal, decoy, links, config, page }: Site): Promise<void> {
  // Inside the repository, so that `astro` and `astro-gram` resolve from its node_modules.
  root = await mkdtemp(join(fixturesDir, '.image-escape-'));
  await write(join(root, 'astro.config.mjs'), config ?? 'export default {};\n');
  await write(
    join(root, 'src/content.config.ts'),
    `import { defineCollection } from 'astro:content';
import { gramLoader, gramSchema } from 'astro-gram/loader';

export const collections = {
  recipes: defineCollection({ loader: gramLoader({ base: './src/content/recipes' }), schema: gramSchema }),
};
`,
  );
  await write(join(root, 'secret/secret.png'), PNG);
  await write(join(root, 'src/content/recipes/photo.png'), PHOTO);
  if (literal !== undefined) await write(join(root, 'src/content/recipes', folder, literal), PNG);
  if (decoy !== undefined) await write(join(root, decoy(root)), PNG);
  for (const [link, target] of Object.entries(links ?? {})) {
    await mkdir(dirname(join(root, link)), { recursive: true });
    await symlink(join(root, target), join(root, link));
  }
  await write(
    join(root, 'src/content/recipes', folder, 'recipe.gram'),
    `---\ntitle: Galette\nimage: '${image(root)}'\n---\nMix @flour{250 g}.\n`,
  );
  await write(join(root, 'src/pages/index.astro'), page ?? '<p>recipes</p>\n');
}

describe('build with an image value that would escape the base', () => {
  afterEach(async () => {
    if (root === '') return;
    // A failed build still saves its content store, debounced by 500 ms: removing the site before
    // that write lands makes it fail as an unhandled rejection.
    const store = join(root, 'node_modules/.astro/data-store.json');
    for (let waited = 0; waited < 5000 && !existsSync(store); waited += 100) await setTimeout(100);
    const site = root;
    root = '';
    // Left in place rather than removed under a pending write; .gitignore covers it.
    if (!existsSync(store)) throw new Error(`Astro wrote no content store within 5 s; ${site} is left in place.`);
    await rm(site, { recursive: true, force: true });
  });

  // The control for every case below: the same site, with an image inside the base, builds and
  // emits that image, so a refusal there cannot come from a harness that builds nothing.
  it('builds a recipe whose image lies inside the base and emits that image', async () => {
    await createSite({ image: () => './photo.png', folder: '', page: PHOTO_PAGE });

    await build({ root, logLevel: 'silent' });

    const dist = join(root, 'dist');
    const files = (await readdir(dist, { recursive: true })).filter((file) => file.endsWith('.png'));
    const contents = await Promise.all(files.map(async (file) => [file, await readFile(join(dist, file))] as const));
    const photos = contents.filter(([, content]) => content.equals(PHOTO)).map(([file]) => file);
    expect(photos).toHaveLength(1);
    expect(contents.filter(([, content]) => content.equals(PNG))).toEqual([]);
    expect(await readFile(join(dist, 'index.html'), 'utf-8')).toContain(`src="/${photos[0]}"`);
  });

  // Each value made a real build emit the secret file before astro-gram refused it.
  it.each<[string, Site, string]>([
    // ADR 0013: no image value climbs, even to a file of the base that the build would emit.
    ['a `../` path to a file inside the base', { image: () => '../photo.png' }, 'ASTRO_GRAM_IMAGE_UNSUPPORTED_URL'],
    [
      'a query whose `..` lead the checks back into the base',
      { image: () => '../../../../secret/secret.png?a=&/../../src/content/recipes/photo.png' },
      'ASTRO_GRAM_IMAGE_UNSUPPORTED_URL',
    ],
    [
      'a backslash path through a file named after it',
      {
        image: () => './a\\..\\..\\..\\..\\..\\secret\\secret.png',
        literal: 'a\\..\\..\\..\\..\\..\\secret\\secret.png',
      },
      'ASTRO_GRAM_IMAGE_UNSUPPORTED_URL',
    ],
    [
      'a Vite `/@fs/` path',
      { image: (site) => `/@fs${join(site, 'secret/secret.png')}` },
      'ASTRO_GRAM_IMAGE_UNSUPPORTED_URL',
    ],
    [
      'a Vite `/@fs/` path with a decoy of that name under the project root',
      {
        image: (site) => `/@fs${join(site, 'secret/secret.png')}`,
        decoy: (site) => `@fs${join(site, 'secret/secret.png')}`,
      },
      'ASTRO_GRAM_IMAGE_UNSUPPORTED_URL',
    ],
    [
      'a Vite `/@fs/` path with a decoy of that name in the public directory',
      {
        image: (site) => `/@fs${join(site, 'secret/secret.png')}`,
        decoy: (site) => `public/@fs${join(site, 'secret/secret.png')}`,
      },
      'ASTRO_GRAM_IMAGE_UNSUPPORTED_URL',
    ],
    [
      'an alias climbing out of its target',
      { image: () => '~/../secret/secret.png', config: ALIAS_CONFIG },
      'ASTRO_GRAM_IMAGE_UNSUPPORTED_URL',
    ],
    [
      'a bare path that a committed `node_modules` link resolves as a package',
      {
        image: () => 'evil/secret.png',
        links: { 'src/content/recipes/galette/node_modules/evil': 'secret' },
      },
      'ASTRO_GRAM_IMAGE_NOT_FOUND',
    ],
    [
      'an alias whose target holds a link leading out of the project',
      { image: () => '~/leak.png', links: { 'src/leak.png': 'secret/secret.png' }, config: ALIAS_CONFIG },
      'ASTRO_GRAM_IMAGE_NOT_FOUND',
    ],
  ])('fails on %s at the line of the key', async (_, site, code) => {
    await createSite(site);

    const building = build({ root, logLevel: 'silent' });

    await expect(building).rejects.toThrow(new RegExp(`galette/recipe\\.gram:3:1 error ${code}: `));
  });

  // Astro rebuilt the importer as `new URL(filePath, root)`, which reads each `%2e%2e` as `..`:
  // Vite resolved `./secret.png` from `secret/recipe.gram`, while the checks saw the copy
  // next to the recipe.
  it('fails on a recipe under folders named `%2e%2e`, whose image Astro would resolve elsewhere', async () => {
    await createSite({ image: () => './secret.png', folder: '%2e%2e/%2e%2e/%2e%2e/secret', literal: 'secret.png' });

    const building = build({ root, logLevel: 'silent' });

    await expect(building).rejects.toThrow(
      /recipes\/%2e%2e\/%2e%2e\/%2e%2e\/secret\/recipe\.gram error ASTRO_GRAM_RECIPE_PATH_UNSUPPORTED: /,
    );
  });
});
