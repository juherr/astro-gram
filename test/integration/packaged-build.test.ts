// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { execFile } from 'node:child_process';
import { copyFile, lstat, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { recipesDir, repoRoot } from '../helpers.ts';

const run = promisify(execFile);

interface PackResult {
  filename: string;
  files: { path: string }[];
}

let workDir = '';
let packed: PackResult;

/**
 * `ASTRO_GRAM_FLOOR=1` installs the lowest versions package.json declares (the
 * `astro` peer range and the `@gram-lang/*` dependency ranges) instead of the
 * latest ones, so CI proves the floors still build.
 */
const floorMode = process.env.ASTRO_GRAM_FLOOR === '1';
const repoPackage = JSON.parse(await readFile(join(repoRoot, 'package.json'), 'utf-8')) as {
  peerDependencies: Record<string, string>;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
};

/** The lowest version a `^x.y.z` or `~x.y.z` range accepts. */
function floorOf(range: string): string {
  const match = /^[\^~]?(\d+\.\d+\.\d+)$/.exec(range);
  if (!match) throw new Error(`Cannot derive a floor version from the range "${range}"`);
  return match[1]!;
}

/** Package name → exact floor version: `astro` and every `@gram-lang/*` dependency. */
const floors: Record<string, string> = Object.fromEntries([
  ['astro', floorOf(repoPackage.peerDependencies.astro!)],
  ...Object.entries(repoPackage.dependencies)
    .filter(([name]) => name.startsWith('@gram-lang/'))
    .map(([name, range]) => [name, floorOf(range)]),
]);

interface LsNode {
  version?: string;
  dependencies?: Record<string, LsNode>;
}

/** Every version of `name` installed anywhere in an `npm ls --all --json` tree. */
function installedVersions(node: LsNode, name: string, found = new Set<string>()): Set<string> {
  for (const [dep, child] of Object.entries(node.dependencies ?? {})) {
    if (dep === name && child.version) found.add(child.version);
    installedVersions(child, name, found);
  }
  return found;
}

async function write(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}

type PackageManager = 'npm' | 'bun' | 'pnpm';

/**
 * How each package manager installs the consumer site. pnpm covers the strict,
 * symlinked `node_modules` layout: astro-gram ships `.ts` and `.astro` sources,
 * so Vite must still transform them there, and the `@gram-lang/*` packages must
 * resolve from astro-gram's own dependencies, not from the site's.
 */
const installCommands: Record<PackageManager, [string, ...string[]]> = {
  npm: ['npm', 'install', '--prefer-offline', '--no-audit', '--no-fund'],
  bun: ['bun', 'install'],
  pnpm: ['pnpm', 'install'],
};

/** The floor mode pins transitive versions with npm `overrides`, so it runs on npm alone. */
const packageManagers: PackageManager[] = floorMode ? ['npm'] : ['npm', 'bun', 'pnpm'];

/**
 * A consumer site outside the repository, installing the tarball `npm pack`
 * produces: what a user gets from the registry, not the workspace symlink.
 */
async function createConsumer(projectDir: string, tarball: string): Promise<void> {
  await write(
    join(projectDir, 'package.json'),
    JSON.stringify(
      {
        name: 'astro-gram-consumer',
        private: true,
        type: 'module',
        dependencies: {
          astro: floorMode ? floors.astro : repoPackage.devDependencies.astro,
          'astro-gram': `file:${tarball}`,
        },
        // `overrides` pins the transitive @gram-lang/* packages astro-gram pulls in.
        ...(floorMode && {
          overrides: Object.fromEntries(Object.entries(floors).filter(([name]) => name !== 'astro')),
        }),
      },
      null,
      2,
    ),
  );
  await write(
    join(projectDir, 'astro.config.mjs'),
    "import { defineConfig } from 'astro/config';\n\nexport default defineConfig({ site: 'https://example.com' });\n",
  );
  await write(
    join(projectDir, 'src/content.config.ts'),
    `import { defineCollection } from 'astro:content';
import { gramLoader, gramSchema } from 'astro-gram/loader';

export const collections = {
  recipes: defineCollection({
    loader: gramLoader({ base: './src/content/recipes', locale: 'fr' }),
    schema: gramSchema,
  }),
};
`,
  );
  await mkdir(join(projectDir, 'src/content/recipes'), { recursive: true });
  await copyFile(join(recipesDir, 'crepes.gram'), join(projectDir, 'src/content/recipes/crepes.gram'));
  await copyFile(join(recipesDir, 'crepes.jpg'), join(projectDir, 'src/content/recipes/crepes.jpg'));
  await write(
    join(projectDir, 'src/pages/recettes/[...id].astro'),
    `---
import { getCollection } from 'astro:content';
import { GramJsonLd, GramRecipe } from 'astro-gram/components';

export async function getStaticPaths() {
  const recipes = await getCollection('recipes');
  return recipes.map((recipe) => ({ params: { id: recipe.id }, props: { recipe } }));
}

const { recipe } = Astro.props;
---

<html lang="fr">
  <head>
    <GramJsonLd recipe={recipe.data} url={new URL(Astro.url.pathname, Astro.site).href} image={recipe.data.image} />
  </head>
  <body><GramRecipe recipe={recipe.data} /></body>
</html>
`,
  );
  await write(
    join(projectDir, 'src/pages/rendu/[...id].astro'),
    `---
import 'astro-gram/styles.css';
import { getCollection, render } from 'astro:content';

export async function getStaticPaths() {
  const recipes = await getCollection('recipes');
  return recipes.map((recipe) => ({ params: { id: recipe.id }, props: { recipe } }));
}

const { Content } = await render(Astro.props.recipe);
---

<html lang="fr">
  <body><Content /></body>
</html>
`,
  );
  await write(
    join(projectDir, 'src/pages/natif/[...id].astro'),
    `---
import 'astro-gram/components.css';
import { getCollection } from 'astro:content';
import { GramIngredients, GramSteps } from 'astro-gram/components';

export async function getStaticPaths() {
  const recipes = await getCollection('recipes');
  return recipes.map((recipe) => ({ params: { id: recipe.id }, props: { recipe } }));
}

const { recipe } = Astro.props;
---

<html lang="fr">
  <body>
    <GramIngredients recipe={recipe.data} idPrefix={recipe.id} />
    <GramSteps recipe={recipe.data} idPrefix={recipe.id} />
  </body>
</html>
`,
  );
}

const page = (projectDir: string, path: string) => readFile(join(projectDir, 'dist', path), 'utf-8');
/** The styles of a built page: the stylesheets it links and those Astro inlined, concatenated. */
const stylesOf = async (projectDir: string, path: string) => {
  const html = await page(projectDir, path);
  const hrefs = [...html.matchAll(/<link rel="stylesheet" href="\/([^"]+\.css)">/g)].map(([, href]) => href!);
  const inline = [...html.matchAll(/<style\b[^>]*>(.*?)<\/style>/gs)].map(([, css]) => css!);
  return [...(await Promise.all(hrefs.map((href) => page(projectDir, href)))), ...inline].join('\n');
};

describe('packaged library', () => {
  beforeAll(async () => {
    workDir = await mkdtemp(join(tmpdir(), 'astro-gram-pack-'));

    const { stdout } = await run('npm', ['pack', '--json', '--pack-destination', workDir], { cwd: repoRoot });
    packed = JSON.parse(stdout)[0];
  }, 120_000);

  afterAll(async () => {
    if (workDir) await rm(workDir, { recursive: true, force: true });
  });

  it('ships the sources, the README and the changelog, without tests or examples', () => {
    const files = packed.files.map((f) => f.path);

    expect(files).toEqual(
      expect.arrayContaining(['README.md', 'CHANGELOG.md', 'package.json', 'src/loader.ts', 'src/styles.css', 'src/components.css']),
    );
    expect(files).toContain('src/components/GramRecipe.astro');
    expect(
      files.filter(
        (f) =>
          !f.startsWith('src/') &&
          !['README.md', 'CHANGELOG.md', 'package.json', 'LICENSE', 'LICENSE-EXCEPTIONS.md', 'LICENSE-MIT'].includes(f),
      ),
    ).toEqual([]);
  });

  describe.each(packageManagers)('installed with %s', (packageManager) => {
    let projectDir = '';

    beforeAll(async () => {
      projectDir = join(workDir, `site-${packageManager}`);
      await createConsumer(projectDir, join(workDir, packed.filename));
      const [command, ...args] = installCommands[packageManager];
      await run(command, args, { cwd: projectDir });
      await run(join(projectDir, 'node_modules/.bin/astro'), ['build'], { cwd: projectDir });
    }, 300_000);

    it.runIf(floorMode)('installs exactly the declared floor versions of astro and @gram-lang/*', async () => {
      const { stdout } = await run('npm', ['ls', '--all', '--json', ...Object.keys(floors)], { cwd: projectDir });
      const tree = JSON.parse(stdout) as LsNode;

      for (const [name, floor] of Object.entries(floors)) {
        expect([...installedVersions(tree, name)], name).toEqual([floor]);
      }
    });

    // Without this, a hoisting setting (`shamefully-hoist`, `node-linker=hoisted`)
    // would turn the pnpm variant into a second npm one, unnoticed.
    it.runIf(packageManager === 'pnpm')('keeps the strict layout: @gram-lang/* only reachable through astro-gram', async () => {
      expect((await lstat(join(projectDir, 'node_modules/astro-gram'))).isSymbolicLink()).toBe(true);
      await expect(lstat(join(projectDir, 'node_modules/@gram-lang'))).rejects.toThrow(/ENOENT/);
    });

    it('ships the output exception and the MIT text of the stylesheets', async () => {
      const installed = join(projectDir, 'node_modules/astro-gram');

      expect(packed.files.map((f) => f.path)).toEqual(expect.arrayContaining(['LICENSE-EXCEPTIONS.md', 'LICENSE-MIT']));
      expect(await readFile(join(installed, 'LICENSE-EXCEPTIONS.md'), 'utf-8')).toContain('Section 7');
      const mit = await readFile(join(installed, 'LICENSE-MIT'), 'utf-8');
      const template = await readFile(join(repoRoot, 'LICENSES/MIT.txt'), 'utf-8');
      expect(mit).toContain('Copyright (c) 2026 Julien Herr');
      expect(mit).toBe(
        template.replace('Copyright (c) <year> <copyright holders>', 'Copyright (c) 2026 Julien Herr'),
      );
    });

    it('ships the GPL-3.0-or-later text and declares that license', async () => {
      const installed = join(projectDir, 'node_modules/astro-gram');
      const manifest = JSON.parse(await readFile(join(installed, 'package.json'), 'utf-8')) as { license?: string };

      expect(packed.files.map((f) => f.path)).toContain('LICENSE');
      expect(await readFile(join(installed, 'LICENSE'), 'utf-8')).toBe(
        await readFile(join(repoRoot, 'LICENSES/GPL-3.0-or-later.txt'), 'utf-8'),
      );
      expect(manifest.license).toBe('GPL-3.0-or-later');
    });

    it('renders the recipe through the components of the installed tarball', async () => {
      const html = await page(projectDir, 'recettes/crepes/index.html');

      expect(html).toContain('<article class="gram-recipe">');
      expect(html).toContain('Crêpes du dimanche');
      expect(html).toMatch(/<script type="application\/ld\+json">.*"@type":"Recipe".*<\/script>/s);
      expect(html).toMatch(/"image":\["https:\/\/example\.com\/_astro\/crepes\.[^"/]+\.webp"\]/);
    });

    it('renders the recipe through render(entry) with the packaged stylesheet', async () => {
      const html = await page(projectDir, 'rendu/crepes/index.html');

      expect(html).toContain('Crêpes du dimanche');
      expect(html).toMatch(/<link rel="stylesheet" href="\/_astro\/[^"]+\.css">/);
    });

    it('styles the native components with the packaged astro-gram/components.css', async () => {
      const styles = await stylesOf(projectDir, 'natif/crepes/index.html');

      expect(styles).toContain('@layer astro-gram');
      expect(styles).toContain('.astro-gram-steps-list');
      expect(styles).toContain('@media print');
    });

    // The MIT license of the stylesheets must reach the CSS a site serves,
    // through the installed tarball and the site's bundler and minifier.
    it.each([
      ['styles.css', 'rendu/crepes/index.html'],
      ['components.css', 'natif/crepes/index.html'],
    ])('keeps the MIT notice of the packaged astro-gram/%s in the bundled CSS', async (stylesheet, path) => {
      const styles = await stylesOf(projectDir, path);

      expect(styles).toContain(
        `/*!\n * SPDX-FileCopyrightText: 2026 Julien Herr\n * SPDX-License-Identifier: MIT\n * astro-gram/${stylesheet}\n */`,
      );
    });
  });
});
