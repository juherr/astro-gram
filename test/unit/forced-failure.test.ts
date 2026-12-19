// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// Throwaway (#149): a forced failure to see quality-gate fail. Never merged.

import { expect, it } from 'vitest';

it('fails on purpose (#149 gate rehearsal)', () => {
  expect(1).toBe(2);
});
