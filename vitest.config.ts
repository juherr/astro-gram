// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Off unless `--coverage` is passed (`bun run test:coverage`). Coverage is a
    // root-level option: it covers every project the run selects.
    coverage: {
      provider: 'v8',
      // The shipped sources, even those no test imports. CSS is not JavaScript:
      // there is nothing to instrument.
      include: ['src/**/*.ts', 'src/**/*.astro'],
      exclude: [
        // Declarations only: no runtime code.
        'src/env.d.ts',
        // Re-exports only: no statement to count, reported as a 0 % file.
        'src/components/index.ts',
      ],
      // `lcov` is what Codecov reads; `html` and `json` are for local reading.
      reporter: ['text', 'html', 'json', 'json-summary', 'lcov'],
      reportsDirectory: 'coverage',
      // A local floor, so `bun run test:coverage` fails without Codecov: the
      // baseline of #87 minus one point, rounded down (lines 99.09 %, branches
      // 91.65 %, functions 98.68 %, statements 98.39 %). Codecov keeps the
      // per-commit comparison and the patch target (codecov.yml). Raise them
      // by hand when the measure moves up.
      thresholds: { lines: 98, branches: 90, functions: 97, statements: 97 },
    },
    projects: [
      { extends: true, test: { name: 'unit', include: ['test/unit/**/*.test.ts'] } },
      // Renders `.astro` components with Astro's container API, through Astro's Vite config.
      'test/components/vitest.config.ts',
      {
        extends: true,
        test: {
          name: 'integration',
          include: ['test/integration/**/*.test.ts'],
          testTimeout: 120_000,
          hookTimeout: 120_000,
        },
      },
    ],
  },
});
