// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// A base directory the filesystem refuses to resolve (EACCES), which a test run as root cannot
// produce with permissions: `realpath` of the base answers as a directory without search
// permission on its parent would.

import * as fs from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { LoaderContext } from 'astro/loaders';
import { describe, expect, it, vi } from 'vitest';
import { gramLoader } from '../../src/loader.ts';
import { exampleRoot } from '../helpers.ts';

vi.mock('node:fs/promises', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:fs/promises')>();
  return { ...original, realpath: vi.fn(original.realpath) };
});

describe('gramLoader with a base directory it may not resolve', () => {
  it('fails with ASTRO_GRAM_BASE_UNAVAILABLE and the error code, before any compilation', async () => {
    const base = join(exampleRoot, 'src/content/recipes');
    const original = (await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')).realpath;
    vi.mocked(fs.realpath).mockImplementation(async (path, options) => {
      if (path === base)
        throw Object.assign(new Error(`EACCES: permission denied, realpath '${base}'`), { code: 'EACCES' });
      return original(path, options);
    });
    const digests: unknown[] = [];
    const set = vi.fn();
    const context = {
      collection: 'recipes',
      config: { root: pathToFileURL(join(exampleRoot, '/')), publicDir: pathToFileURL(join(exampleRoot, 'public')) },
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
      generateDigest: (data: unknown) => (digests.push(data), 'digest'),
      parseData: async ({ data }: { data: unknown }) => data,
      store: { get: () => undefined, set, delete: vi.fn(), keys: () => [], has: () => false },
    } as unknown as LoaderContext;

    const loading = gramLoader({ base: './src/content/recipes' }).load(context);

    await expect(loading).rejects.toThrow(
      'src/content/recipes/. error ASTRO_GRAM_BASE_UNAVAILABLE: The base directory cannot be resolved (EACCES).',
    );
    await expect(loading).rejects.not.toThrow(exampleRoot);
    expect(set).not.toHaveBeenCalled();
  });
});
