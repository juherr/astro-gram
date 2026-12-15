// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { link, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeUtf8, isInside, openRoot } from '../../src/confinement.ts';
import { confinementContract } from '../confinement-contract.ts';

confinementContract('in-house (node:fs)', openRoot);

// The in-house implementation's limitations, pinned here rather than in the contract, which a
// stricter implementation must pass unchanged.
describe('in-house implementation limitations', () => {
  it('reads a hard link to an outside file: guarantees 1 to 3 hold for it (C22)', async () => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), 'astro-gram-hard-link-')));
    try {
      await mkdir(join(dir, 'base'));
      await writeFile(join(dir, 'outside.txt'), 'SECRET');
      await link(join(dir, 'outside.txt'), join(dir, 'base/hard'));

      const result = await (await openRoot(join(dir, 'base'))).readFile('hard', 'follow-inside');

      expect(result.kind).toBe('read');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('isInside', () => {
  it.each([
    ['/base', '/base', true],
    ['/base', '/base/a', true],
    ['/base', '/base/..a', true],
    ['/base', '/base-evil/a', false],
    ['/base', '/', false],
    ['/base', '/other', false],
  ])('%s holds %s: %s', (root, path, inside) => {
    expect(isInside(root, path)).toBe(inside);
  });
});

describe('decodeUtf8', () => {
  it('keeps a byte order mark, as readFile(path, "utf-8") does', () => {
    expect(decodeUtf8(new Uint8Array([0xef, 0xbb, 0xbf, 0x78]))).toBe('﻿x');
  });
});
