// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { execFile } from 'node:child_process';
import { copyFile, lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { promisify, stripVTControlCharacters } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { recipesDir, repoRoot } from '../helpers.ts';
import { astroGramMitText, normalizeWhitespace, phosphorMitText, preservedComments } from '../license-notices.ts';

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
  version: string;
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

/**
 * The version of `name` that the installed astro-gram resolves, found as Node
 * does without `exports` (not every @gram-lang/* package exports its
 * package.json): the nearest `node_modules/<name>` above astro-gram's real
 * directory, so pnpm's isolated layout reads the same as a hoisted one.
 */
async function resolvedVersion(projectDir: string, name: string): Promise<string> {
  let dir = await realpath(join(projectDir, 'node_modules/astro-gram'));
  for (;;) {
    try {
      const manifest = JSON.parse(await readFile(join(dir, 'node_modules', name, 'package.json'), 'utf-8'));
      return (manifest as { version: string }).version;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    if (dirname(dir) === dir) throw new Error(`${name} is not resolvable from astro-gram in ${projectDir}`);
    dir = dirname(dir);
  }
}

/** Whether `version` is in the caret range whose floor is `floor` (same major, not lower). */
function inCaretRange(version: string, floor: string): boolean {
  const [a, b] = [version, floor].map((v) => v.split('.').map(Number));
  if (a![0] !== b![0]) return false;
  for (let i = 1; i < 3; i++) if (a![i] !== b![i]) return a![i]! > b![i]!;
  return true;
}

async function write(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}

/**
 * The consumer's typed file, checked by `astro check` and never imported by a
 * page. Each public export is used as documented, then misused under
 * `@ts-expect-error`: a type that silently resolves to `any` (a module the
 * shipped sources import is missing, say) makes the directive unused, which
 * `astro check` reports. Neither `astro check` on its own nor `astro build`
 * would notice, since the former skips diagnostics inside `node_modules` and
 * the latter erases type-only imports.
 */
const typedExports = `import type { ComponentProps } from 'astro/types';
import {
  GramIngredients,
  GramJsonLd,
  GramMetrics,
  GramRecipe,
  GramRenderError,
  GramSteps,
  type MetricName,
} from 'astro-gram/components';
import { durationIssues, recipeToJsonLd, richResultGaps, serializeJsonLd } from 'astro-gram/json-ld';
import {
  DEFAULT_PATTERN,
  GramLoadError,
  gramLoader,
  GramVersionMismatchError,
  gramSchema,
  type GramEntryData,
  type GramLoaderOptions,
  type GramRecipeData,
} from 'astro-gram/loader';
import { IMAGE_KEY, recipeMetadata, type RecipeMetadata } from 'astro-gram/meta';
import manifest from 'astro-gram/package.json';

declare const recipe: GramRecipeData;

// astro-gram/loader
const options: GramLoaderOptions = { base: './src/content/recipes', pattern: DEFAULT_PATTERN };
export const loader = gramLoader(options);
export const schema = gramSchema;
export const entry: GramEntryData = recipe;
export const loadError: GramLoadError = new GramLoadError([]);
export const mismatchError: GramVersionMismatchError = new GramVersionMismatchError([
  { name: '@gram-lang/parser', site: '1.6.2', astroGram: ['1.6.4'] },
]);
// @ts-expect-error base is a path
gramLoader({ base: 42 });
// @ts-expect-error diagnostics are objects
new GramLoadError(['not a diagnostic']);
// @ts-expect-error mismatches are objects
new GramVersionMismatchError(['@gram-lang/parser']);
// @ts-expect-error the stored data is the compiled model
export const notEntry: GramEntryData = 42;

// astro-gram/components
export const recipeProps: ComponentProps<typeof GramRecipe> = { recipe };
export const jsonLdProps: ComponentProps<typeof GramJsonLd> = { recipe };
export const ingredientsProps: ComponentProps<typeof GramIngredients> = { recipe, idPrefix: 'a' };
export const stepsProps: ComponentProps<typeof GramSteps> = { recipe, idPrefix: 'a' };
export const metricsProps: ComponentProps<typeof GramMetrics> = { recipe, labels: { portions: 'Parts' } };
export const metric: MetricName = 'portions';
export const renderError: GramRenderError = new GramRenderError('Crêpes', 'formatQuantity', new Error('x'));
// @ts-expect-error GramRecipe takes the compiled model
export const badRecipeProps: ComponentProps<typeof GramRecipe> = { recipe: 42 };
// @ts-expect-error GramJsonLd takes the compiled model
export const badJsonLdProps: ComponentProps<typeof GramJsonLd> = { recipe: 42 };
// @ts-expect-error GramIngredients takes the compiled model
export const badIngredientsProps: ComponentProps<typeof GramIngredients> = { recipe: 42 };
// @ts-expect-error GramSteps takes the compiled model
export const badStepsProps: ComponentProps<typeof GramSteps> = { recipe: 42 };
// @ts-expect-error GramMetrics takes the compiled model
export const badMetricsProps: ComponentProps<typeof GramMetrics> = { recipe: 42 };
// @ts-expect-error not a metric
export const badMetric: MetricName = 'not-a-metric';
// @ts-expect-error the recipe is named by a string
new GramRenderError(42, 'formatQuantity', null);

// astro-gram/json-ld
export const jsonLd: string = serializeJsonLd(recipeToJsonLd(recipe, { url: 'https://example.com/' }));
export const gaps: string[] = richResultGaps(recipeToJsonLd(recipe));
export const issues = durationIssues(recipe);
// @ts-expect-error recipeToJsonLd takes the compiled model
recipeToJsonLd(42);
// @ts-expect-error durationIssues takes the compiled model
durationIssues(42);

// astro-gram/meta
export const metadata: RecipeMetadata = recipeMetadata(recipe);
export const imageKey: 'image' = IMAGE_KEY;
// @ts-expect-error recipeMetadata takes the compiled model
recipeMetadata(42);
// @ts-expect-error the metadata is an object
export const notMetadata: number = recipeMetadata(recipe);

// astro-gram/package.json
export const version: string = manifest.version;
// @ts-expect-error the version is a string
export const notVersion: number = manifest.version;
`;

/** The exit code and the console output of `astro check` in a consumer site. */
async function astroCheck(projectDir: string): Promise<{ code: number; output: string }> {
  try {
    const { stdout, stderr } = await run(join(projectDir, 'node_modules/.bin/astro'), ['check'], { cwd: projectDir });
    return { code: 0, output: stripVTControlCharacters(stdout + stderr) };
  } catch (error) {
    const { code, stdout, stderr } = error as { code: number; stdout: string; stderr: string };
    return { code, output: stripVTControlCharacters(stdout + stderr) };
  }
}

/**
 * Where Node's lookup finds the package `name` from `from`: the nearest
 * `node_modules/<name>` up the tree, through symlinks to its real path.
 */
async function resolvePackageDir(from: string, name: string): Promise<string> {
  for (let dir = from; ; dir = dirname(dir)) {
    try {
      return await realpath(join(dir, 'node_modules', name));
    } catch {
      if (dirname(dir) === dir) throw new Error(`${name} is not reachable from ${from}`);
    }
  }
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
        // What `astro check` needs, as a site installs it.
        devDependencies: {
          '@astrojs/check': repoPackage.devDependencies['@astrojs/check'],
          typescript: repoPackage.devDependencies.typescript,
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
  await write(join(projectDir, 'tsconfig.json'), JSON.stringify({ extends: 'astro/tsconfigs/strict' }, null, 2));
  await write(join(projectDir, 'src/typed.ts'), typedExports);
  await write(
    join(projectDir, 'src/pages/helpers/[...id].astro'),
    `---
import { getCollection } from 'astro:content';
import { recipeToJsonLd, serializeJsonLd } from 'astro-gram/json-ld';
import { recipeMetadata } from 'astro-gram/meta';
import manifest from 'astro-gram/package.json';

export async function getStaticPaths() {
  const recipes = await getCollection('recipes');
  return recipes.map((recipe) => ({ params: { id: recipe.id }, props: { recipe } }));
}

const { recipe } = Astro.props;
const metadata = recipeMetadata(recipe.data);
const jsonLd = recipeToJsonLd(recipe.data, { url: new URL(Astro.url.pathname, Astro.site).href });
---

<html lang="fr">
  <head><title>{metadata.title}</title></head>
  <body>
    <p id="json-ld-type">{String(jsonLd['@type'])}</p>
    <p id="json-ld-length">{serializeJsonLd(jsonLd).length}</p>
    <p id="package">{manifest.name}@{manifest.version}</p>
  </body>
</html>
`,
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
import 'astro-gram/styles.css';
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
import { GramIngredients, GramMetrics, GramSteps } from 'astro-gram/components';

export async function getStaticPaths() {
  const recipes = await getCollection('recipes');
  return recipes.map((recipe) => ({ params: { id: recipe.id }, props: { recipe } }));
}

const { recipe } = Astro.props;
---

<html lang="fr">
  <body>
    <GramMetrics recipe={recipe.data} />
    <GramIngredients recipe={recipe.data} idPrefix={recipe.id} />
    <GramSteps recipe={recipe.data} idPrefix={recipe.id} />
  </body>
</html>
`,
  );
}

/**
 * The renderer version a skewed site declares: older than astro-gram's floor,
 * and old enough to ignore the `buying` option of `formatUsageQuantity` that
 * the JSON-LD relies on (#70), so a quantity it formats differs from the page.
 */
const SKEWED_RENDERER = '1.6.2';

/** The `vite` option that bundles the `@gram-lang/*` packages from astro-gram's own copies. */
const GRAM_NO_EXTERNAL = `{
    environments: {
      prerender: { resolve: { noExternal: [/^@gram-lang\\//] } },
      ssr: { resolve: { noExternal: [/^@gram-lang\\//] } },
    },
  }`;

/**
 * The same option with the renderer also listed `external`, which Vite lets
 * win over `noExternal`, so the site's renderer stays external (PR #156).
 */
const GRAM_NO_EXTERNAL_RENDERER_EXTERNAL = `{
    environments: {
      prerender: { resolve: { noExternal: [/^@gram-lang\\//], external: ['@gram-lang/renderer'] } },
      ssr: { resolve: { noExternal: [/^@gram-lang\\//], external: ['@gram-lang/renderer'] } },
    },
  }`;

/**
 * A site that declares its own `@gram-lang/<declared>` at another version
 * than astro-gram resolves (#153), with a French recipe whose tablespoons the
 * renderer formats differently across versions, and an optional `vite` option.
 */
async function createSkewedConsumer(
  projectDir: string,
  tarball: string,
  vite: string | undefined,
  declared = 'renderer',
): Promise<void> {
  await write(
    join(projectDir, 'package.json'),
    JSON.stringify(
      {
        name: 'astro-gram-skewed-consumer',
        private: true,
        type: 'module',
        dependencies: {
          astro: repoPackage.devDependencies.astro,
          'astro-gram': `file:${tarball}`,
          [`@gram-lang/${declared}`]: SKEWED_RENDERER,
        },
      },
      null,
      2,
    ),
  );
  await write(
    join(projectDir, 'astro.config.mjs'),
    `import { defineConfig } from 'astro/config';\n\nexport default defineConfig({\n  site: 'https://example.com',${
      vite ? `\n  vite: ${vite},` : ''
    }\n});\n`,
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
  await write(
    join(projectDir, 'src/content/recipes/vinaigrette.gram'),
    `---
title: Vinaigrette
language: fr
---

Fouettez @huile d'olive:huile{4 cuillères à soupe} avec @vinaigre{1 cuillère à soupe}.
`,
  );
  await write(
    join(projectDir, 'src/pages/[...id].astro'),
    `---
import { getCollection } from 'astro:content';
import { GramIngredients, GramJsonLd } from 'astro-gram/components';

export async function getStaticPaths() {
  const recipes = await getCollection('recipes');
  return recipes.map((recipe) => ({ params: { id: recipe.id }, props: { recipe } }));
}

const { recipe } = Astro.props;
---

<html lang="fr">
  <head><title>{recipe.data.meta.title}</title><GramJsonLd recipe={recipe.data} /></head>
  <body><GramIngredients recipe={recipe.data} /></body>
</html>
`,
  );
}

/** The `recipeIngredient` of a built page's JSON-LD, and the text of its ingredient list items. */
function ingredientsOf(html: string): { jsonLd: string[]; page: string[] } {
  const script = /<script type="application\/ld\+json">(.*?)<\/script>/s.exec(html)?.[1] ?? '{}';
  const items = [...html.matchAll(/<li\b[^>]*>(.*?)<\/li>/gs)].map(([, item]) =>
    item!
      .replace(/<[^>]+>/g, ' ')
      .replace(/&#39;/g, "'")
      .replace(/\s+/g, ' ')
      .trim(),
  );
  return { jsonLd: (JSON.parse(script) as { recipeIngredient?: string[] }).recipeIngredient ?? [], page: items };
}

const page = (projectDir: string, path: string) => readFile(join(projectDir, 'dist', path), 'utf-8');
/** The styles of a built page: the stylesheets it links and those Astro inlined, concatenated. */
const stylesOf = async (projectDir: string, path: string) => {
  const html = await page(projectDir, path);
  const hrefs = [...html.matchAll(/<link rel="stylesheet" href="\/([^"]+\.css)">/g)].map(([, href]) => href!);
  const inline = [...html.matchAll(/<style\b[^>]*>(.*?)<\/style>/gs)].map(([, css]) => css!);
  return [...(await Promise.all(hrefs.map((href) => page(projectDir, href)))), ...inline].join('\n');
};

/**
 * What identifies `gram.css` in a bundle, read from the copy the consumer
 * site installed (its version follows the floor mode): the custom properties
 * its first `:root` block declares, and its top-level `.gram-*` selectors.
 */
async function gramCssMarkers(projectDir: string): Promise<{ tokens: string[]; selectors: string[] }> {
  const astroGram = await realpath(join(projectDir, 'node_modules/astro-gram'));
  const gramCss = createRequire(join(astroGram, 'package.json')).resolve('@gram-lang/renderer/gram.css');
  const css = await readFile(gramCss, 'utf-8');
  const root = /^:root\s*\{([^}]*)\}/m.exec(css)?.[1] ?? '';
  return {
    tokens: [...root.matchAll(/^\s*(--[\w-]+)\s*:/gm)].map(([, token]) => token!),
    selectors: [...new Set([...css.matchAll(/^(\.gram-[\w-]+)\s*[{,]/gm)].map(([, selector]) => selector!))],
  };
}

/** The custom properties among `tokens` that `css` declares (not only reads). */
const declaredTokens = (css: string, tokens: string[]) =>
  tokens.filter((token) => new RegExp(`(?:^|[;{\\s])${token}\\s*:`).test(css));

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
      expect.arrayContaining([
        'README.md',
        'CHANGELOG.md',
        'package.json',
        'src/loader.ts',
        'src/styles.css',
        'src/components.css',
      ]),
    );
    expect(files).toContain('src/components/GramRecipe.astro');
    expect(
      files.filter(
        (f) =>
          !f.startsWith('src/') &&
          ![
            'README.md',
            'CHANGELOG.md',
            'package.json',
            'LICENSE',
            'LICENSE-EXCEPTIONS.md',
            'LICENSE-MIT',
            'THIRD-PARTY-NOTICES.txt',
          ].includes(f),
      ),
    ).toEqual([]);
  });

  // #153. The skew comes from Vite externalizing `@gram-lang/*` when the site
  // root resolves them, whatever layout put them there (it was reproduced with
  // npm and Bun alike), and each site costs an install and a build: npm for the
  // renderer, pnpm for a package only astro-gram's Gram packages import.
  describe.skipIf(floorMode)(`a site that declares a @gram-lang/* package at ${SKEWED_RENDERER}`, () => {
    const sites = { plain: '', noExternal: '', external: '', parser: '' };
    const viteOptions: Partial<Record<keyof typeof sites, string>> = {
      noExternal: GRAM_NO_EXTERNAL,
      external: GRAM_NO_EXTERNAL_RENDERER_EXTERNAL,
    };

    beforeAll(async () => {
      await Promise.all(
        (Object.keys(sites) as (keyof typeof sites)[]).map(async (variant) => {
          const projectDir = join(workDir, `site-skewed-${variant}`);
          sites[variant] = projectDir;
          const tarball = join(workDir, packed.filename);
          await createSkewedConsumer(
            projectDir,
            tarball,
            viteOptions[variant],
            variant === 'parser' ? 'parser' : undefined,
          );
          const [command, ...args] = installCommands[variant === 'parser' ? 'pnpm' : 'npm'];
          await run(command, args, { cwd: projectDir });
        }),
      );
    }, 300_000);

    /** The output of an `astro` command expected to fail in `projectDir`. */
    const failure = async (projectDir: string, command: string): Promise<string> => {
      const { stdout, stderr } = (await run(join(projectDir, 'node_modules/.bin/astro'), [command], {
        cwd: projectDir,
      }).then(
        () => ({ stdout: `astro ${command} passed`, stderr: '' }),
        (error: { stdout: string; stderr: string }) => error,
      )) as { stdout: string; stderr: string };
      return stripVTControlCharacters(stdout + stderr);
    };
    const MISMATCH = 'ASTRO_GRAM_GRAM_VERSION_MISMATCH: the site resolves @gram-lang/* packages at other versions';

    it('installs the declared renderer at the site root, and its own one under astro-gram', async () => {
      const site = await realpath(sites.plain);
      const rootRenderer = JSON.parse(
        await readFile(join(site, 'node_modules/@gram-lang/renderer/package.json'), 'utf-8'),
      ) as { version: string };

      expect(rootRenderer.version).toBe(SKEWED_RENDERER);
      expect(await resolvedVersion(site, '@gram-lang/renderer')).not.toBe(SKEWED_RENDERER);
    });

    // Its pages would publish "1/4 cup huile d'olive" in the JSON-LD over
    // "4 cuillères à soupe" on the page: the build fails instead.
    it('fails the build with ASTRO_GRAM_GRAM_VERSION_MISMATCH rather than publish skewed pages', async () => {
      const output = await failure(sites.plain, 'build');

      expect(output).toContain(MISMATCH);
      expect(output).toContain(`  @gram-lang/renderer: the site ${SKEWED_RENDERER}, astro-gram `);
      await expect(lstat(join(sites.plain, 'dist/vinaigrette/index.html'))).rejects.toThrow(/ENOENT/);
    }, 120_000);

    // The loader cannot tell a build from a sync: it runs without a watcher in both.
    it('fails astro sync as well', async () => {
      expect(await failure(sites.plain, 'sync')).toContain(MISMATCH);
    }, 120_000);

    // pnpm: the site root resolves parser, not kitchen, so Vite bundles astro-gram's
    // kitchen and leaves its parser import to Node, which loads the site's copy.
    it(`fails the build of a pnpm site declaring @gram-lang/parser@${SKEWED_RENDERER}`, async () => {
      const output = await failure(sites.parser, 'build');

      expect(output).toContain(MISMATCH);
      expect(output).toContain(`  @gram-lang/parser: the site ${SKEWED_RENDERER}, astro-gram `);
    }, 120_000);

    it('publishes the JSON-LD quantities the page shows with the documented noExternal option', async () => {
      await run(join(sites.noExternal, 'node_modules/.bin/astro'), ['build'], { cwd: sites.noExternal });
      const { jsonLd, page: shown } = ingredientsOf(await page(sites.noExternal, 'vinaigrette/index.html'));

      expect(jsonLd).toHaveLength(2);
      expect(shown).toEqual(expect.arrayContaining(jsonLd));
    }, 120_000);

    // Vite keeps a package an `external` string list names external, even when
    // `noExternal` names it too, so the site's renderer would format the page.
    it('fails the build when an external entry voids the noExternal option', async () => {
      const output = await failure(sites.external, 'build');

      expect(output).toContain(MISMATCH);
      expect(output).toContain("kept external by vite.environments.prerender.resolve.external '@gram-lang/renderer'");
      await expect(lstat(join(sites.external, 'dist/vinaigrette/index.html'))).rejects.toThrow(/ENOENT/);
    }, 120_000);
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

    // Which end of the declared ranges this run covers: the floor in floor
    // mode, else whatever the registry resolves today (logged for the record).
    it('resolves every @gram-lang/* dependency within its declared range', async () => {
      const gram = Object.keys(floors).filter((name) => name !== 'astro');
      const versions = Object.fromEntries(
        await Promise.all(gram.map(async (name) => [name, await resolvedVersion(projectDir, name)] as const)),
      );
      // Not `console.log`: Vitest only shows a passing test's console output on failure.
      process.stdout.write(`astro-gram: @gram-lang/* resolved with ${packageManager}: ${JSON.stringify(versions)}\n`);

      expect(Object.keys(versions)).toHaveLength(5);
      for (const [name, version] of Object.entries(versions)) {
        expect(inCaretRange(version, floors[name]!), `${name}@${version} in ^${floors[name]}`).toBe(true);
        if (floorMode) expect(version, name).toBe(floors[name]);
      }
    });

    // Without this, a hoisting setting (`shamefully-hoist`, `node-linker=hoisted`)
    // would turn the pnpm variant into a second npm one, unnoticed.
    it.runIf(packageManager === 'pnpm')(
      'keeps the strict layout: @gram-lang/* only reachable through astro-gram',
      async () => {
        expect((await lstat(join(projectDir, 'node_modules/astro-gram'))).isSymbolicLink()).toBe(true);
        await expect(lstat(join(projectDir, 'node_modules/@gram-lang'))).rejects.toThrow(/ENOENT/);
      },
    );

    it('ships the output exception and the MIT text of the stylesheets', async () => {
      const installed = join(projectDir, 'node_modules/astro-gram');

      expect(packed.files.map((f) => f.path)).toEqual(expect.arrayContaining(['LICENSE-EXCEPTIONS.md', 'LICENSE-MIT']));
      expect(await readFile(join(installed, 'LICENSE-EXCEPTIONS.md'), 'utf-8')).toContain('Section 7');
      const mit = await readFile(join(installed, 'LICENSE-MIT'), 'utf-8');
      const template = await readFile(join(repoRoot, 'LICENSES/MIT.txt'), 'utf-8');
      expect(mit).toContain('Copyright (c) 2026 Julien Herr');
      expect(mit).toBe(template.replace('Copyright (c) <year> <copyright holders>', 'Copyright (c) 2026 Julien Herr'));
    });

    // #165: the renderer inlines Phosphor icons into the pages of `GramRecipe`
    // and `render(entry)`; their MIT notice has to travel with the package.
    it('ships the complete MIT notice of the Phosphor icons the renderer inlines', async () => {
      const installed = join(projectDir, 'node_modules/astro-gram');

      expect(packed.files.map((f) => f.path)).toContain('THIRD-PARTY-NOTICES.txt');
      const notices = normalizeWhitespace(await readFile(join(installed, 'THIRD-PARTY-NOTICES.txt'), 'utf-8'));
      expect(notices).toContain('@gram-lang/renderer');
      expect(notices).toContain(await phosphorMitText());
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

    it('runs the json-ld and meta helpers and reads astro-gram/package.json in a built page', async () => {
      const html = await page(projectDir, 'helpers/crepes/index.html');

      expect(html).toContain('<title>Crêpes du dimanche</title>');
      expect(html).toContain('<p id="json-ld-type">Recipe</p>');
      expect(html).toMatch(/<p id="json-ld-length">[1-9]\d+<\/p>/);
      expect(html).toContain(`<p id="package">astro-gram@${repoPackage.version}</p>`);
    });

    // A dependency found in the repository or a parent folder (a workspace
    // symlink, a dev dependency) would hide a missing or misdeclared one.
    it("resolves astro-gram and its dependencies inside the consumer's own node_modules", async () => {
      const site = await realpath(projectDir);
      const astroGram = await resolvePackageDir(site, 'astro-gram');
      const names = [...Object.keys(repoPackage.dependencies), ...Object.keys(repoPackage.peerDependencies)];
      const resolved = await Promise.all(names.map(async (name) => [name, await resolvePackageDir(astroGram, name)]));

      expect(astroGram.startsWith(site + sep)).toBe(true);
      expect(resolved.filter(([, dir]) => !dir!.startsWith(site + sep))).toEqual([]);
    });

    it('type-checks every public export, misuse included, with astro check', async () => {
      const { code, output } = await astroCheck(projectDir);

      expect(output).toMatch(/0 errors/);
      expect(code).toBe(0);
    }, 120_000);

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

    // #57: a page that shows only native components must not ship the
    // renderer's stylesheet, its `:root` tokens or its global element rules.
    it('keeps gram.css out of a page that imports only native components', async () => {
      const { tokens, selectors } = await gramCssMarkers(projectDir);
      const styles = await stylesOf(projectDir, 'natif/crepes/index.html');

      expect(tokens.length).toBeGreaterThan(10);
      expect(selectors.length).toBeGreaterThan(0);
      expect(declaredTokens(styles, tokens)).toEqual([]);
      expect(selectors.filter((selector) => styles.includes(selector))).toEqual([]);
      expect(styles).not.toMatch(/:root\b/);
      expect(styles).not.toMatch(/\[data-tooltip|details\s*>\s*summary/);
    });

    // The absence above is only meaningful if the same markers are found where
    // gram.css is expected: on the GramRecipe page, through its explicit
    // `import 'astro-gram/styles.css'`.
    it('ships gram.css on the GramRecipe page that imports astro-gram/styles.css', async () => {
      const { tokens, selectors } = await gramCssMarkers(projectDir);
      const styles = await stylesOf(projectDir, 'recettes/crepes/index.html');

      expect(declaredTokens(styles, tokens)).toEqual(tokens);
      expect(selectors.filter((selector) => !styles.includes(selector))).toEqual([]);
    });

    // The MIT license of the stylesheets must reach the CSS a site serves,
    // through the installed tarball and the site's bundler and minifier.
    it.each([
      ['styles.css', 'recettes/crepes/index.html'],
      ['styles.css', 'rendu/crepes/index.html'],
      ['components.css', 'natif/crepes/index.html'],
    ])('keeps the full MIT notice of the packaged astro-gram/%s in the bundled CSS', async (stylesheet, path) => {
      const styles = await stylesOf(projectDir, path);
      const header = `/*!\n * SPDX-FileCopyrightText: 2026 Julien Herr\n * SPDX-License-Identifier: MIT\n * astro-gram/${stylesheet}\n`;
      const notice = styles.slice(styles.indexOf(header)).match(/^\/\*![\s\S]*?\*\//)?.[0] ?? '';

      expect(styles).toContain(header);
      expect(preservedComments(notice)).toEqual([expect.stringContaining(await astroGramMitText())]);
    });

    // gram.css's own `/*!` notice does not survive the bundler: the packaged
    // styles.css must carry Gram's whole MIT text (copyright line, permission
    // notice, disclaimer) to the served CSS, as the renderer the site
    // installed ships it (its version follows the floor mode).
    it.each(['recettes/crepes/index.html', 'rendu/crepes/index.html'])(
      'keeps the full MIT notice of @gram-lang/renderer/gram.css in the bundled CSS of %s',
      async (path) => {
        const astroGram = await realpath(join(projectDir, 'node_modules/astro-gram'));
        const manifest = createRequire(join(astroGram, 'package.json')).resolve('@gram-lang/renderer/package.json');
        const license = await readFile(join(dirname(manifest), 'LICENSE-MIT'), 'utf-8');

        expect(license).toContain('Permission is hereby granted');
        expect(preservedComments(await stylesOf(projectDir, path))).toContainEqual(
          expect.stringContaining(normalizeWhitespace(license)),
        );
      },
    );

    // Runs last in this site: it mutates the installed copy, then restores it.
    // One package manager is enough, the check reads the same files in all three.
    it.runIf(packageManager === 'npm')(
      'fails astro check when a public export of the installed package loses its types',
      async () => {
        const jsonLdSource = join(await realpath(join(projectDir, 'node_modules/astro-gram')), 'src/json-ld.ts');
        const original = await readFile(jsonLdSource, 'utf-8');
        const typeImport = "import type { GramRecipeData } from './compile.ts';";
        // The type of `recipe` in `recipeToJsonLd(recipe)` now resolves to `any`.
        const broken = original.replace(typeImport, "import type { GramRecipeData } from './missing.ts';");
        const probeLine =
          typedExports.split('\n').findIndex((line) => line.includes('@ts-expect-error recipeToJsonLd')) + 1;

        expect(broken).not.toBe(original);
        await writeFile(jsonLdSource, broken);
        try {
          const { code, output } = await astroCheck(projectDir);

          expect(code).not.toBe(0);
          expect(probeLine).toBeGreaterThan(0);
          expect(output).toMatch(new RegExp(`typed\\.ts:${probeLine}:\\d+ - error ts\\(2578\\)`));
        } finally {
          await writeFile(jsonLdSource, original);
        }
      },
      120_000,
    );
  });
});
