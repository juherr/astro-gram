// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * A check of astro-gram against a corpus of recipes, one folder per recipe
 * (`<name>/recipe.gram`), such as the output of a migration.
 *
 * The corpus is copied into a temporary Astro site outside the repository and
 * built. Findings fall into two groups:
 *
 * - integration defects, astro-gram's fault: build or render errors, structured
 *   data failing Google's rules, duplicate ids, a resolved image missing from
 *   the page (`image-unresolved`) or from its structured data
 *   (`json-ld-image-missing`).
 * - conversion defects, the source's fault: Gram diagnostics, missing or
 *   misnamed convention keys (`image-key-misnamed`, `date-key-misnamed`),
 *   non-ISO dates, recipes without ingredients or steps, no `image`
 *   (`image-missing`), an `image` whose file is absent
 *   (`image-file-missing`) or that astro-gram refuses (`image-invalid`), a
 *   recipe path Astro cannot represent (`recipe-path-unsupported`).
 *
 * Recipes whose path or Gram compilation fails or whose `image` astro-gram refuses are
 * conversion defects, and are left out of the build so that one of them does
 * not hide the others. A corpus that is
 * not a directory, or that leaves no recipe to build, is an error.
 */
import { cp, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import Validator from '@adobe/structured-data-validator';
import { build } from 'astro';
import { glob } from 'tinyglobby';
import { compileGramFile, type GramRecipeData } from '../src/compile.ts';
import { readGramConfig } from '../src/config.ts';
import { recipeImage } from '../src/image.ts';
import { DEFAULT_PATTERN } from '../src/loader.ts';
import { astroFindsFilePath } from '../src/astro-paths.ts';
import { IMAGE_ALT_KEY, IMAGE_KEY, PUBLISHED_KEY, recipeMetadata, SLUG_KEY, UPDATED_KEY } from '../src/meta.ts';
import { makeBuildOutDir, repoRoot } from './helpers.ts';

const RECIPE_FILE = 'recipe.gram';
/** The id of a folder-per-recipe layout: the folder, as the site's `generateId` gives it. */
const folderId = (entry: string) => entry.replace(new RegExp(`/${RECIPE_FILE.replace('.', '\\.')}$`), '');

export type Finding = { id: string; detail?: string };
export type Findings = Record<string, Finding[]>;

export interface Report {
  corpus: string;
  durationMs: number;
  /** Recipe files found. */
  recipes: number;
  /** Ids of the recipes left out of the build because of a conversion defect. */
  excluded: string[];
  /** Pages built. */
  built: number;
  integration: Findings;
  conversion: Findings;
}

export interface CheckCorpusOptions {
  /** Where to write the report as JSON, with a Markdown copy next to it. Not written when omitted. */
  reportPath?: string;
}

const add = (group: Findings, kind: string, finding: Finding) => (group[kind] ??= []).push(finding);

/** The source's own defects, read from the compiled model and its frontmatter. */
function checkConventions(conversion: Findings, id: string, recipe: GramRecipeData): void {
  const meta = (recipe.meta ?? {}) as Record<string, unknown>;
  const keys = Object.keys(meta);
  const imageLike = keys.filter(
    (key) => /image|photo|picture|cover/i.test(key) && key !== IMAGE_KEY && key !== IMAGE_ALT_KEY,
  );
  if (meta[IMAGE_KEY] === undefined && imageLike.length > 0) {
    add(conversion, 'image-key-misnamed', { id, detail: imageLike.join(', ') });
  }
  // One finding per missing date convention, each with its own keys: modification keys
  // (`lastUpdated`, `dateModified`) stand for `updated`, the other date keys (`date`, `created`) for
  // `published`. A never-modified recipe with `published` and a `date` is then not reported.
  // `date`, `publish(ed)`, `created`, `update(d)` and `modified` count as words of the key
  // (`publish_date`, `datePublished`, `createdAt`, `lastUpdated`), not as letters in another word
  // (`candidate`, `publisher`, `updater`, `modifiers`).
  const otherKeys = keys.filter((key) => key !== PUBLISHED_KEY && key !== UPDATED_KEY);
  const hasWord = (key: string, words: ReadonlySet<string>) =>
    key.split(/[^a-zA-Z0-9]+|(?<=[a-z0-9])(?=[A-Z])/).some((word) => words.has(word.toLowerCase()));
  const modificationWords = new Set(['update', 'updated', 'modified']);
  const publicationWords = new Set(['date', 'publish', 'published', 'created']);
  const isModification = (key: string) => hasWord(key, modificationWords);
  const isPublication = (key: string) => hasWord(key, publicationWords);
  const dateKeys = {
    [PUBLISHED_KEY]: otherKeys.filter((key) => isPublication(key) && !isModification(key)),
    [UPDATED_KEY]: otherKeys.filter(isModification),
  };
  for (const [convention, found] of Object.entries(dateKeys)) {
    if (meta[convention] === undefined && found.length > 0) {
      add(conversion, 'date-key-misnamed', { id, detail: `${convention}: ${found.join(', ')}` });
    }
  }
  if (meta[IMAGE_KEY] !== undefined && meta[IMAGE_ALT_KEY] === undefined) add(conversion, 'image-alt-missing', { id });
  if (typeof meta[SLUG_KEY] === 'string' && meta[SLUG_KEY].includes('/')) add(conversion, 'slug-with-slash', { id });
  // `recipeMetadata()` checks `published` and `updated` with the ISO 8601 rule of `src/date.ts`.
  for (const issue of recipeMetadata(recipe).issues) {
    if (issue.reason === 'notIsoDate') add(conversion, 'date-not-iso', { id, detail: issue.key });
    else add(conversion, 'metadata-unreadable', { id, detail: `${issue.key}: ${issue.reason}` });
  }
  const sections = recipe.sections ?? [];
  if ((recipe.shopping_list ?? []).length === 0) add(conversion, 'no-ingredients', { id });
  if (!sections.some((section) => (section.steps ?? []).length > 0)) add(conversion, 'no-steps', { id });
}

/** A temporary Astro site that resolves `astro` and `astro-gram` through the repository's node_modules. */
async function createSite(siteDir: string, excluded: readonly string[]): Promise<void> {
  const write = async (path: string, content: string) => {
    await mkdir(dirname(join(siteDir, path)), { recursive: true });
    await writeFile(join(siteDir, path), content);
  };
  await symlink(join(repoRoot, 'node_modules'), join(siteDir, 'node_modules'), 'dir');
  await write('package.json', JSON.stringify({ name: 'astro-gram-corpus', private: true, type: 'module' }));
  await write(
    'astro.config.mjs',
    "import { defineConfig } from 'astro/config';\n\nexport default defineConfig({ site: 'https://example.com' });\n",
  );
  const pattern = [...DEFAULT_PATTERN, ...excluded.map((file) => `!${file}`)];
  await write(
    'src/content.config.ts',
    `import { defineCollection } from 'astro:content';
import { gramLoader, gramSchema } from 'astro-gram/loader';

export const collections = {
  recipes: defineCollection({
    loader: gramLoader({
      base: './src/content/recipes',
      pattern: ${JSON.stringify(pattern)},
      generateId: ({ entry }) => entry.replace(/\\/recipe\\.gram$/, ''),
    }),
    schema: gramSchema,
  }),
};
`,
  );
  await write(
    'src/pages/[...id].astro',
    `---
import 'astro-gram/styles.css';
import { Image } from 'astro:assets';
import { getCollection } from 'astro:content';
import { GramJsonLd, GramRecipe } from 'astro-gram/components';

export async function getStaticPaths() {
  const recipes = await getCollection('recipes');
  return recipes.map((recipe) => ({ params: { id: recipe.id }, props: { recipe } }));
}

const { recipe } = Astro.props;
const image = recipe.data.image;
const alt = String(recipe.data.meta?.image_alt ?? '');
---

<html lang="fr">
  <head>
    <title>{recipe.data.title}</title>
    <GramJsonLd recipe={recipe.data} url={new URL(Astro.url.pathname, Astro.site).href} image={image} />
  </head>
  <body>
    {image !== undefined && (typeof image === 'string' ? <img src={image} alt={alt} /> : <Image src={image} alt={alt} />)}
    <GramRecipe recipe={recipe.data} />
  </body>
</html>
`,
  );
}

const jsonLdOf = (html: string) =>
  JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)?.[1] ?? '{}') as Record<
    string,
    unknown
  >;

async function writeReport(report: Report, reportPath: string): Promise<void> {
  await mkdir(dirname(reportPath), { recursive: true });
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  const section = (title: string, findings: Findings) => {
    const kinds = Object.entries(findings).sort(([a], [b]) => a.localeCompare(b));
    if (kinds.length === 0) return [`## ${title}`, '', 'None.', ''];
    return [
      `## ${title}`,
      '',
      '| Kind | Count | Recipes |',
      '|---|---|---|',
      ...kinds.map(
        ([kind, list]) => `| ${kind} | ${list.length} | ${[...new Set(list.map((f) => f.id))].join(', ')} |`,
      ),
      '',
    ];
  };
  const markdown = [
    '# astro-gram corpus report',
    '',
    `${report.recipes} recipes, ${report.excluded.length} excluded, ${report.built} built, in ${(report.durationMs / 1000).toFixed(1)} s.`,
    '',
    ...section('Integration defects (astro-gram)', report.integration),
    ...section('Conversion defects (source)', report.conversion),
  ].join('\n');
  await writeFile(reportPath.replace(/\.json$/, '') + '.md', markdown);
}

/**
 * Builds the corpus in a temporary site and sorts what goes wrong into
 * integration and conversion defects.
 *
 * @throws when `corpusDir` is not a directory, or when it leaves no recipe to
 * build (none found, or all excluded).
 */
export async function checkCorpus(corpusDir: string, options: CheckCorpusOptions = {}): Promise<Report> {
  if ((await stat(corpusDir).catch(() => undefined))?.isDirectory() !== true) {
    throw new Error(`The corpus ${corpusDir} is not a directory.`);
  }
  const started = Date.now();
  const integration: Findings = {};
  const conversion: Findings = {};
  const workDir = await mkdtemp(join(tmpdir(), 'astro-gram-corpus-'));
  let outDir: string | undefined;
  try {
    const siteDir = join(workDir, 'site');
    const recipesDir = join(siteDir, 'src/content/recipes');
    await cp(corpusDir, recipesDir, { recursive: true, filter: (source) => basename(source) !== '.DS_Store' });

    // The same files the loader reads, with the same ids.
    const files = (await glob([...DEFAULT_PATTERN], { cwd: recipesDir, followSymbolicLinks: false })).sort();
    const config = await readGramConfig(recipesDir);
    const excluded: string[] = [];
    const ids = new Map<string, string>();
    const expected: { id: string; hasImage: boolean }[] = [];
    for (const file of files) {
      const id = folderId(file);
      // The loader refuses a recipe whose path Astro would read as another file.
      if (
        !astroFindsFilePath(pathToFileURL(join(siteDir, '/')), `src/content/recipes/${file}`, join(recipesDir, file))
      ) {
        add(conversion, 'recipe-path-unsupported', { id, detail: file });
        excluded.push(file);
        continue;
      }
      const { recipe, diagnostics } = await compileGramFile(join(recipesDir, file), {
        root: recipesDir,
        paths: config.paths,
      });
      for (const d of diagnostics) {
        add(conversion, `gram-${d.severity}`, {
          id,
          detail: `${d.line ?? ''}:${d.column ?? ''} ${d.code ?? ''} ${d.message}`.trim(),
        });
      }
      if (diagnostics.some((d) => d.severity === 'error')) {
        excluded.push(file);
        continue;
      }
      // astro-gram's own reading of `image`: a recipe it refuses would fail the whole build.
      const image = await recipeImage(
        recipe,
        join(recipesDir, file),
        file,
        await readFile(join(recipesDir, file), 'utf-8'),
        { base: recipesDir, root: siteDir, publicDir: join(siteDir, 'public') },
      );
      if (image.diagnostic !== undefined) {
        const kind = image.diagnostic.code === 'ASTRO_GRAM_IMAGE_NOT_FOUND' ? 'image-file-missing' : 'image-invalid';
        add(conversion, kind, { id, detail: `${image.diagnostic.code} ${image.diagnostic.message}` });
        excluded.push(file);
        continue;
      }
      checkConventions(conversion, id, recipe);
      const owner = ids.get(id);
      if (owner !== undefined) add(integration, 'duplicate-id', { id, detail: `${owner} and ${file}` });
      ids.set(id, file);
      expected.push({ id, hasImage: image.src !== undefined });
    }
    if (expected.length === 0) {
      throw new Error(`No recipe to build in ${corpusDir}: ${files.length} found, ${excluded.length} excluded.`);
    }

    await createSite(siteDir, excluded);
    // The site stays outside the repository, but its outDir goes inside the
    // cwd: otherwise Astro falls back to the shared `<cwd>/.astro/` for its
    // prerender bundle (see makeBuildOutDir).
    outDir = await makeBuildOutDir('corpus-');
    let built = 0;
    try {
      await build({ root: siteDir, outDir, logLevel: 'error' });
    } catch (error) {
      add(integration, 'build-error', { id: '(site)', detail: error instanceof Error ? error.message : String(error) });
    }

    // Offline: without a Schema.org vocabulary, the validator applies only its Google rich result rules.
    const validator = new Validator();
    for (const { id, hasImage } of expected) {
      const html = await readFile(join(outDir, id, 'index.html'), 'utf-8').catch(() => undefined);
      if (html === undefined) {
        add(integration, 'page-missing', { id });
        continue;
      }
      built += 1;
      if (!html.includes('<article class="gram-recipe">')) add(integration, 'render-error', { id });
      if (hasImage && !/<img\b/.test(html)) add(integration, 'image-unresolved', { id });
      const jsonLd = jsonLdOf(html);
      if (hasImage && jsonLd.image === undefined) add(integration, 'json-ld-image-missing', { id });
      const issues = await validator.validate({ jsonld: { Recipe: [jsonLd] } });
      for (const issue of issues) {
        // A recipe without a photo misses Google's required `image`: the source has none to give.
        // With one, its absence from the structured data is reported above.
        if (
          /^Required attribute "image"/.test(issue.issueMessage) ||
          (issue.severity !== 'ERROR' && /^Missing field/.test(issue.issueMessage))
        ) {
          if (issue.severity === 'ERROR' && !hasImage) add(conversion, 'image-missing', { id });
          continue;
        }
        add(integration, issue.severity === 'ERROR' ? 'json-ld-error' : 'json-ld-malformed', {
          id,
          detail: issue.issueMessage,
        });
      }
    }

    const report: Report = {
      corpus: corpusDir,
      durationMs: Date.now() - started,
      recipes: files.length,
      excluded: excluded.map(folderId),
      built,
      integration,
      conversion,
    };
    if (options.reportPath !== undefined) await writeReport(report, options.reportPath);
    return report;
  } finally {
    await rm(workDir, { recursive: true, force: true });
    if (outDir !== undefined) await rm(outDir, { recursive: true, force: true });
  }
}
