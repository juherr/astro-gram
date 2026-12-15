// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { decodeUtf8, isInside, openRoot } from '../../src/confinement.ts';
import { confinementContract } from '../confinement-contract.ts';

confinementContract('in-house (node:fs)', openRoot);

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
