// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// @ts-check
import { defineConfig } from 'astro/config';

// The GitHub Pages demo (.github/workflows/pages.yml) builds this site as a
// project site: ASTRO_GRAM_SITE is its origin, ASTRO_GRAM_BASE the path it is
// served under. Unset or empty, the site builds at the root of example.com,
// as the tests and `bun run test:e2e` expect.
export default defineConfig({
  site: process.env.ASTRO_GRAM_SITE || 'https://example.com',
  base: process.env.ASTRO_GRAM_BASE || '/',
});
