// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { fileURLToPath } from 'node:url';
import { getViteConfig } from 'astro/config';

// `.astro` components only compile through Astro's Vite plugins, which
// `getViteConfig` adds; the other projects stay on plain Vitest.
const root = fileURLToPath(new URL('../../', import.meta.url));

export default getViteConfig(
  { root, test: { name: 'components', include: ['test/components/**/*.test.ts'] } },
  { root, logLevel: 'error' },
);
