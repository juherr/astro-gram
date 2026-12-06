// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { build } from 'astro';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fixturesDir } from '../helpers.ts';

let root = '';

async function write(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}

/** A collection schema that marks every entry, kept in its own file as sites often do. */
function schemaSource(marker: string): string {
  return `import { z } from 'astro/zod';

export const schema = z.looseObject({}).transform((data) => ({ ...data, marker: '${marker}' }));
`;
}

/**
 * The schema markers in Astro's persisted content store, which a build keeps
 * while the text of the content config is unchanged.
 */
async function storedMarkers(): Promise<string[]> {
  const store = await readFile(join(root, 'node_modules/.astro/data-store.json'), 'utf-8');
  return [...store.matchAll(/"(MARK-v\d+)"/g)].map((match) => match[1] ?? '');
}

describe('build with a persisted content store', () => {
  beforeAll(async () => {
    // Inside the repository, so that `astro` and `astro-gram` resolve from its node_modules.
    root = await mkdtemp(join(fixturesDir, '.schema-cache-'));
    await write(join(root, 'astro.config.mjs'), 'export default {};\n');
    await write(
      join(root, 'src/content.config.ts'),
      `import { defineCollection } from 'astro:content';
import { gramLoader } from 'astro-gram/loader';
import { schema } from './schema.ts';

export const collections = {
  recipes: defineCollection({ loader: gramLoader({ base: './src/content/recipes' }), schema }),
};
`,
    );
    await write(join(root, 'src/schema.ts'), schemaSource('MARK-v1'));
    await write(join(root, 'src/content/recipes/crepes.gram'), '---\ntitle: Crêpes\n---\nMix @flour{250 g}.\n');
    await write(join(root, 'src/pages/index.astro'), '<p>recipes</p>\n');
  });

  afterAll(async () => {
    if (root !== '') await rm(root, { recursive: true, force: true });
  });

  it('re-applies a schema changed in an imported file to unchanged recipes', async () => {
    await build({ root, logLevel: 'error' });
    expect(await storedMarkers()).toEqual(['MARK-v1']);

    // The content config text, the Astro config and the recipe stay the same: Astro keeps the store.
    await write(join(root, 'src/schema.ts'), schemaSource('MARK-v2'));
    await build({ root, logLevel: 'error' });

    expect(await storedMarkers()).toEqual(['MARK-v2']);
  });
});
