// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// What a client controller of #15, #16, #17 or #20 would ship to the browser if it imported the
// official Gram function it needs, measured with the Vite that Astro bundles client scripts with
// (production build, minified, tree-shaken, ES modules): `node bundle.ts`. Prints Markdown.
// Everything is written to a fresh directory under node_modules/.cache (so that the entries resolve
// the repository's packages), removed at the end.

import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'vite';

const repo = join(dirname(fileURLToPath(import.meta.url)), '../..');

/** One client need of the roadmap, and the official import that would serve it. */
const entries = [
  {
    need: 'scaling (#15)',
    code: "export { resolveScaleFactor, applyScale } from '@gram-lang/kitchen';",
  },
  {
    need: 'scaled amounts as text (#15)',
    code: "export { formatUsageQuantity } from '@gram-lang/renderer';",
  },
  {
    need: 'timer text (#17)',
    code: "export { formatTimerDuration } from '@gram-lang/renderer';",
  },
  {
    need: 'scaling, amounts and timers together (shared code counted once)',
    code: "export { resolveScaleFactor, applyScale } from '@gram-lang/kitchen'; export { formatUsageQuantity, formatTimerDuration } from '@gram-lang/renderer';",
  },
  {
    need: "renderer's tooltip script (default view)",
    code: "export { TOOLTIP_SCRIPT } from '@gram-lang/renderer';",
  },
  {
    need: 'timeline interactivity (#20)',
    code: "export { attachGanttInteractivity } from '@gram-lang/renderer';",
  },
  {
    need: 'UI strings, one call (all languages)',
    code: "export { getDictionary } from '@gram-lang/i18n';",
  },
];

const cache = join(repo, 'node_modules/.cache');
await mkdir(cache, { recursive: true });
const dir = await mkdtemp(join(cache, 'astro-gram-bundle-'));
try {
  console.log('| Client need | Import | Minified | Gzip |');
  console.log('|---|---|---|---|');
  for (const [i, entry] of entries.entries()) {
    const input = join(dir, `entry-${i}.js`);
    const outDir = join(dir, `out-${i}`);
    await writeFile(input, `${entry.code}\n`);
    await build({
      root: repo,
      logLevel: 'silent',
      configFile: false,
      build: {
        outDir,
        emptyOutDir: true,
        minify: true,
        lib: { entry: input, formats: ['es'], fileName: 'bundle' },
      },
    });
    let raw = 0;
    let gzip = 0;
    for (const file of await readdir(outDir)) {
      const bytes = await readFile(join(outDir, file));
      raw += bytes.length;
      gzip += gzipSync(bytes).length;
    }
    const kb = (n: number) => `${(n / 1024).toFixed(1)} KiB`;
    const imports = entry.code
      .split(';')
      .map((part) => part.trim().replace(/^export /, ''))
      .filter(Boolean)
      .map((part) => `\`${part}\``)
      .join(', ');
    console.log(`| ${entry.need} | ${imports} | ${kb(raw)} | ${kb(gzip)} |`);
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}
