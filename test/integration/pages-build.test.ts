// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { access, readdir, readFile, rm } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { build } from 'astro';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { escapeRegExp, exampleRoot, makeBuildOutDir } from '../helpers.ts';

// The GitHub Pages demo (.github/workflows/pages.yml) builds the example as a
// project site: under a base path, with the site URL from the environment.
const site = 'https://juherr.github.io';
const base = '/astro-gram/';
const env = { ASTRO_GRAM_SITE: site, ASTRO_GRAM_BASE: base };

let tmp = '';
let dist = '';

async function htmlPages(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((e) => e.isFile() && e.name.endsWith('.html'))
    .map((e) => relative(dir, join(e.parentPath, e.name)).split('\\').join('/'));
}

/** Every URL a page references: `href`, `src`, each `srcset` candidate, and CSS `url()`s. */
const referencedUrls = (html: string) => [
  ...[...html.matchAll(/\s(?:href|src)="([^"]*)"/g)].map(([, url]) => url!),
  ...[...html.matchAll(/\ssrcset="([^"]*)"/g)].flatMap(([, set]) =>
    set!.split(',').map((candidate) => candidate.trim().split(/\s+/)[0]!),
  ),
  ...[...html.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)].map(([, url]) => url!),
];
/** A root-relative URL (`/…`, not `//…`): the only kind the base path concerns. */
const isRootRelative = (url: string) => url.startsWith('/') && !url.startsWith('//');
const jsonLdOf = (html: string) =>
  JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)?.[1] ?? '{}') as Record<
    string,
    unknown
  >;

describe('example site built for GitHub Pages', () => {
  beforeAll(async () => {
    // Inside the cwd, so Astro keeps its prerender bundle in this build's own
    // outDir instead of the shared `<cwd>/.astro/` fallback (see makeBuildOutDir).
    tmp = await makeBuildOutDir('pages-');
    dist = join(tmp, 'dist');
    // Vitest sets `process.env.BASE_URL` to `/`, and Astro lets a process
    // environment variable override `import.meta.env.BASE_URL` in the pages
    // it renders: unset it, so the base comes from the config, as in CI.
    const keys = [...Object.keys(env), 'BASE_URL'];
    const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
    delete process.env.BASE_URL;
    Object.assign(process.env, env);
    try {
      // Its own outDir and cacheDir, so the default build of example-build.test.ts is untouched.
      await build({ root: exampleRoot, outDir: dist, cacheDir: join(tmp, 'cache'), logLevel: 'error' });
    } finally {
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  afterAll(async () => {
    if (tmp !== '') await rm(tmp, { recursive: true, force: true });
  });

  it('prefixes every root-relative URL with the base path, and each one resolves to a built file', async () => {
    const pages = await htmlPages(dist);
    expect(pages.length).toBeGreaterThan(1);

    const outside: string[] = [];
    const missing: string[] = [];
    for (const path of pages) {
      const html = await readFile(join(dist, path), 'utf-8');
      for (const url of referencedUrls(html).filter(isRootRelative)) {
        if (!url.startsWith(base)) {
          outside.push(`${path}: ${url}`);
          continue;
        }
        const file = decodeURIComponent(url.slice(base.length).split(/[?#]/)[0]!);
        const target = file === '' || file.endsWith('/') ? `${file}index.html` : file;
        await access(join(dist, target)).catch(() => missing.push(`${path}: ${url}`));
      }
    }
    expect(outside).toEqual([]);
    expect(missing).toEqual([]);
  });

  it('publishes JSON-LD URLs under the project site', async () => {
    const html = await readFile(join(dist, 'recettes/crepes/index.html'), 'utf-8');
    const jsonLd = jsonLdOf(html);

    expect(jsonLd.url).toBe(`${site}${base}recettes/crepes/`);
    const images = jsonLd.image as string[];
    expect(images).toHaveLength(1);
    expect(images[0]).toMatch(new RegExp(`^${escapeRegExp(`${site}${base}`)}_astro/`));
  });
});
