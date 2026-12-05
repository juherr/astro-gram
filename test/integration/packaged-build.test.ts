import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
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
let projectDir = '';
let packed: PackResult;

async function write(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}

/**
 * A consumer site outside the repository, installing the tarball `npm pack`
 * produces: what a user gets from the registry, not the workspace symlink.
 */
async function createConsumer(tarball: string): Promise<void> {
  const repoPackage = JSON.parse(await readFile(join(repoRoot, 'package.json'), 'utf-8'));
  await write(
    join(projectDir, 'package.json'),
    JSON.stringify(
      {
        name: 'astro-gram-consumer',
        private: true,
        type: 'module',
        dependencies: { astro: repoPackage.devDependencies.astro, 'astro-gram': `file:${tarball}` },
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

const page = (path: string) => readFile(join(projectDir, 'dist', path), 'utf-8');
/** The styles of a built page: the stylesheets it links and those Astro inlined, concatenated. */
const stylesOf = async (path: string) => {
  const html = await page(path);
  const hrefs = [...html.matchAll(/<link rel="stylesheet" href="\/([^"]+\.css)">/g)].map(([, href]) => href!);
  const inline = [...html.matchAll(/<style\b[^>]*>(.*?)<\/style>/gs)].map(([, css]) => css!);
  return [...(await Promise.all(hrefs.map(page))), ...inline].join('\n');
};

describe('packaged library', () => {
  beforeAll(async () => {
    workDir = await mkdtemp(join(tmpdir(), 'astro-gram-pack-'));
    projectDir = join(workDir, 'site');

    const { stdout } = await run('npm', ['pack', '--json', '--pack-destination', workDir], { cwd: repoRoot });
    packed = JSON.parse(stdout)[0];

    await createConsumer(join(workDir, packed.filename));
    await run('npm', ['install', '--prefer-offline', '--no-audit', '--no-fund'], { cwd: projectDir });
    await run(join(projectDir, 'node_modules/.bin/astro'), ['build'], { cwd: projectDir });
  }, 300_000);

  afterAll(async () => {
    if (workDir) await rm(workDir, { recursive: true, force: true });
  });

  it('ships the sources and the README, without tests or examples', () => {
    const files = packed.files.map((f) => f.path);

    expect(files).toEqual(expect.arrayContaining(['README.md', 'package.json', 'src/loader.ts', 'src/styles.css', 'src/components.css']));
    expect(files).toContain('src/components/GramRecipe.astro');
    expect(files.filter((f) => !f.startsWith('src/') && !['README.md', 'package.json', 'LICENSE'].includes(f))).toEqual(
      [],
    );
  });

  it('renders the recipe through the components of the installed tarball', async () => {
    const html = await page('recettes/crepes/index.html');

    expect(html).toContain('<article class="gram-recipe">');
    expect(html).toContain('Crêpes du dimanche');
    expect(html).toMatch(/<script type="application\/ld\+json">.*"@type":"Recipe".*<\/script>/s);
    expect(html).toMatch(/"image":\["https:\/\/example\.com\/_astro\/crepes\.[^"/]+\.webp"\]/);
  });

  it('renders the recipe through render(entry) with the packaged stylesheet', async () => {
    const html = await page('rendu/crepes/index.html');

    expect(html).toContain('Crêpes du dimanche');
    expect(html).toMatch(/<link rel="stylesheet" href="\/_astro\/[^"]+\.css">/);
  });

  it('styles the native components with the packaged astro-gram/components.css', async () => {
    const styles = await stylesOf('natif/crepes/index.html');

    expect(styles).toContain('@layer astro-gram');
    expect(styles).toContain('.astro-gram-steps-list');
    expect(styles).toContain('@media print');
  });
});
