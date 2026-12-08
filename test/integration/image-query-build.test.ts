// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { build } from 'astro';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fixturesDir } from '../helpers.ts';

// A 1×1 PNG, so that the image pipeline would process the file if the value reached it.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

let root = '';

async function write(path: string, content: string | Buffer): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}

describe('build with an image carrying a query', () => {
  beforeAll(async () => {
    // Inside the repository, so that `astro` and `astro-gram` resolve from its node_modules.
    root = await mkdtemp(join(fixturesDir, '.image-query-'));
    await write(join(root, 'astro.config.mjs'), 'export default {};\n');
    await write(
      join(root, 'src/content.config.ts'),
      `import { defineCollection } from 'astro:content';
import { gramLoader, gramSchema } from 'astro-gram/loader';

export const collections = {
  recipes: defineCollection({ loader: gramLoader({ base: './src/content/recipes' }), schema: gramSchema }),
};
`,
    );
    // Outside the base: Vite would read it, while the `..` after `?` lead back to photo.png.
    await write(join(root, 'secret/secret.png'), PNG);
    await write(join(root, 'src/content/recipes/photo.png'), PNG);
    await write(
      join(root, 'src/content/recipes/galette.gram'),
      '---\ntitle: Galette\nimage: ../../../secret/secret.png?a=&/../../src/content/recipes/photo.png\n---\nMix @flour{250 g}.\n',
    );
    await write(join(root, 'src/pages/index.astro'), '<p>recipes</p>\n');
  });

  afterAll(async () => {
    if (root !== '') await rm(root, { recursive: true, force: true });
  });

  it('fails at the line of the key instead of reading a file outside the base', async () => {
    const building = build({ root, logLevel: 'silent' });

    await expect(building).rejects.toThrow(/galette\.gram:3:1 error ASTRO_GRAM_IMAGE_UNSUPPORTED_URL: .*`\?`/);
  });
});
