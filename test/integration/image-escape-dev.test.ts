// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { crc32, deflateSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { fixturesDir, repoRoot } from '../helpers.ts';

const ASTRO = join(repoRoot, 'node_modules/astro/bin/astro.mjs');

/** A PNG of the given size, generated at runtime: its size tells the served files apart. */
function png(width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 0, 0, 0, 0], 8); // 8-bit greyscale
  // Each row: filter byte 0, then one byte per pixel.
  const pixels = Buffer.alloc((width + 1) * height);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** The size a PNG declares, or `undefined` for anything else. */
function pngSize(bytes: Buffer): string | undefined {
  if (bytes.length < 24 || bytes.readUInt32BE(0) !== 0x89504e47) return undefined;
  return `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`;
}

const PHOTO = '41x29';

// Lists the recipes and their images, as a site would show them.
const PAGE = `---
import { getCollection } from 'astro:content';

const recipes = await getCollection('recipes');
---
<ul data-count={recipes.length}>
  {recipes.map((recipe) => <li><img src={recipe.data.image.src} alt="" /></li>)}
</ul>
`;

async function write(path: string, content: string | Buffer): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as { port: number };
  await new Promise((done) => server.close(done));
  return port;
}

let root = '';

/**
 * A site whose base is `src/content/recipes`, with `galette/recipe.gram` naming `./photo.png`
 * beside it; `secret/secret.png` lies inside the project but outside the base.
 */
async function createSite(): Promise<void> {
  // Inside the repository, so that `astro` and `astro-gram` resolve from its node_modules.
  root = await mkdtemp(join(fixturesDir, '.image-escape-dev-'));
  await write(join(root, 'astro.config.mjs'), 'export default {};\n');
  await write(
    join(root, 'src/content.config.ts'),
    `import { defineCollection } from 'astro:content';
import { gramLoader, gramSchema } from 'astro-gram/loader';

export const collections = {
  recipes: defineCollection({ loader: gramLoader({ base: './src/content/recipes' }), schema: gramSchema }),
};
`,
  );
  // 37×53, a size no other image has: `render()` would report it if a page served it.
  await write(join(root, 'secret/secret.png'), png(37, 53));
  await write(join(root, 'src/content/recipes/galette/photo.png'), png(41, 29));
  await write(
    join(root, 'src/content/recipes/galette/recipe.gram'),
    "---\ntitle: Galette\nimage: './photo.png'\n---\nMix @flour{250 g}.\n",
  );
  await write(join(root, 'src/pages/index.astro'), PAGE);
}

/** A fresh render of the page: the recipe count and the size of every image it references. */
async function render(origin: string): Promise<{ count: number; sizes: (string | undefined)[] }> {
  const html = await (await fetch(`${origin}/`)).text();
  const count = Number(/data-count="(\d+)"/.exec(html)?.[1] ?? Number.NaN);
  const sources = [...html.matchAll(/<img src="([^"]+)"/g)].map((match) => String(match[1]).replaceAll('&amp;', '&'));
  const sizes = await Promise.all(
    sources.map(async (src) => pngSize(Buffer.from(await (await fetch(new URL(src, origin))).arrayBuffer()))),
  );
  return { count, sizes };
}

interface DevServer {
  origin: string;
  /** What the server printed so far, for failure messages. */
  output: () => string;
  /** Stops the whole process group, SIGKILL after 5 s. */
  stop: () => Promise<void>;
}

/**
 * Starts `astro dev` on the site in a process group of its own, and resolves once it serves the
 * page. A child process, because inside a Vitest worker Astro's in-process dev server answers
 * every route with Vite's "Cannot GET".
 */
async function startDev(port: number): Promise<DevServer> {
  // A minimal environment: with the worker's own, the collection came out empty.
  const env: Record<string, string> = { NODE_ENV: 'development' };
  for (const key of ['PATH', 'HOME', 'TMPDIR']) {
    const value = process.env[key];
    if (value !== undefined) env[key] = value;
  }
  // `--ignore-lock` keeps it in the foreground: Astro moves it to the background when it detects a
  // coding agent (astro/dist/cli/dev/index.js, `wantsBackground`), out of reach of `stop`.
  const args = [ASTRO, 'dev', '--host', '127.0.0.1', '--port', String(port), '--ignore-lock'];
  const child = spawn(process.execPath, args, {
    cwd: root,
    env,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (data: Buffer) => (output += data.toString()));
  child.stderr.on('data', (data: Buffer) => (output += data.toString()));
  const exited = new Promise<void>((done) => child.once('exit', () => done()));
  const group = child.pid;
  const stop = async () => {
    if (group === undefined || child.exitCode !== null || child.signalCode !== null) return;
    process.kill(-group, 'SIGTERM');
    if ((await Promise.race([exited.then(() => 'exited'), setTimeout(5000, 'timeout')])) === 'timeout') {
      process.kill(-group, 'SIGKILL');
      await exited;
    }
  };
  const origin = `http://127.0.0.1:${port}`;
  for (let waited = 0; waited < 30_000 && child.exitCode === null; waited += 250) {
    const status = await fetch(`${origin}/`).then(
      (response) => response.status,
      () => 0,
    );
    if (status === 200) return { origin, output: () => output, stop };
    await setTimeout(250);
  }
  await stop();
  throw new Error(`astro dev did not serve ${origin}/ within 30 s:\n${output}`);
}

describe('astro dev with an image swapped for a link leading outside the base', () => {
  afterEach(async () => {
    if (root === '') return;
    const site = root;
    root = '';
    await rm(site, { recursive: true, force: true });
  });

  it('keeps a broken recipe’s last valid entry, then removes it once its image leads outside', async () => {
    await createSite();
    const server = await startDev(await freePort());
    try {
      // The positive control: the recipe is listed and its image served, byte sizes intact.
      expect(await render(server.origin), server.output()).toEqual({ count: 1, sizes: [PHOTO] });

      // A parse error: the entry Astro stored is kept, its image checked again and still served.
      const recipe = join(root, 'src/content/recipes/galette/recipe.gram');
      await writeFile(recipe, "---\ntitle: Galette\nimage: './photo.png'\n---\nMix @flour{250 g and @water{.\n");
      const broken = /could not be reloaded after a change to src\/content\/recipes\/galette\/recipe\.gram/;
      for (let waited = 0; waited < 20_000 && !broken.test(server.output()); waited += 100) await setTimeout(100);
      expect(server.output()).toMatch(broken);
      // Past Astro's debounced store save (500 ms), so that a removal would show.
      for (let round = 0; round < 8; round += 1) {
        expect(await render(server.origin), server.output()).toEqual({ count: 1, sizes: [PHOTO] });
        await setTimeout(200);
      }

      const photo = join(root, 'src/content/recipes/galette/photo.png');
      await rm(photo);
      await symlink(join(root, 'secret/secret.png'), photo);

      // Until the watcher reloads the recipe, and until Astro saves its store (debounced by
      // 500 ms), Vite reads the stored path through the new link on each request: that window is
      // Astro's dev model, which no loader can close. What the loader owes is the removal of the
      // entry, so that nothing serves the link afterwards.
      let last = await render(server.origin);
      for (let waited = 0; waited < 20_000 && last.count !== 0; waited += 100) {
        await setTimeout(100);
        last = await render(server.origin);
      }
      // Then fresh renders, spread over a second: the entry stays gone and nothing serves the secret.
      for (let round = 0; round < 5; round += 1) {
        expect(await render(server.origin), server.output()).toEqual({ count: 0, sizes: [] });
        await setTimeout(200);
      }
    } finally {
      await server.stop();
    }
  });
});

describe('astro dev with a base directory that disappears and comes back', () => {
  afterEach(async () => {
    if (root === '') return;
    const site = root;
    root = '';
    await rm(site, { recursive: true, force: true });
  });

  /** Fresh renders until `expected` holds, at most 20 s; the last render. */
  async function until(origin: string, expected: { count: number; sizes: (string | undefined)[] }) {
    let last = await render(origin);
    for (let waited = 0; waited < 20_000 && JSON.stringify(last) !== JSON.stringify(expected); waited += 200) {
      await setTimeout(200);
      last = await render(origin);
    }
    return last;
  }

  it('drops every recipe when the base is removed, and loads them again once it is recreated', async () => {
    await createSite();
    const server = await startDev(await freePort());
    try {
      expect(await render(server.origin), server.output()).toEqual({ count: 1, sizes: [PHOTO] });

      const base = join(root, 'src/content/recipes');
      await rm(base, { recursive: true });
      expect(await until(server.origin, { count: 0, sizes: [] }), server.output()).toEqual({ count: 0, sizes: [] });
      expect(server.output()).toMatch(/ASTRO_GRAM_BASE_UNAVAILABLE: The base directory does not exist\./);

      // Recreated as a checkout would: the directory, then its files, seen by Vite's own watcher.
      await write(join(base, 'galette/photo.png'), png(41, 29));
      await write(
        join(base, 'galette/recipe.gram'),
        "---\ntitle: Galette\nimage: './photo.png'\n---\nMix @flour{250 g}.\n",
      );
      expect(await until(server.origin, { count: 1, sizes: [PHOTO] }), server.output()).toEqual({
        count: 1,
        sizes: [PHOTO],
      });
    } finally {
      await server.stop();
    }
  });
});
