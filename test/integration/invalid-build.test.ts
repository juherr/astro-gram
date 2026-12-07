// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { build } from 'astro';
import { afterAll, describe, expect, it } from 'vitest';
import { fixturesDir } from '../helpers.ts';

const root = join(fixturesDir, 'invalid-site');

describe('build with an invalid recipe', () => {
  afterAll(async () => {
    await rm(join(root, 'dist'), { recursive: true, force: true });
    await rm(join(root, '.astro'), { recursive: true, force: true });
  });

  it('fails and names the file, line, column and Gram error code', async () => {
    const building = build({ root, logLevel: 'silent' });

    await expect(building).rejects.toThrow(
      /src\/content\/recipes\/broken\.gram:6:19 error MODULE_PARSE_ERROR: .*Unclosed quantity/,
    );
  });
});
