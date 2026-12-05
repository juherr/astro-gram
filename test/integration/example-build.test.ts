import { readdir, readFile, rm } from 'node:fs/promises';
import { join, relative } from 'node:path';
import Validator from '@adobe/structured-data-validator';
import { build } from 'astro';
import { beforeAll, describe, expect, it } from 'vitest';
import { exampleRoot, repoRoot } from '../helpers.ts';

const dist = join(exampleRoot, 'dist');
const recipeIds = ['brookie', 'crepes', 'quiche-petits-pois', 'salade-minute'];

async function listFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries.filter((e) => e.isFile()).map((e) => relative(dir, join(e.parentPath, e.name)).split('\\').join('/'));
}

const page = (path: string) => readFile(join(dist, path), 'utf-8');

describe('example site build', () => {
  beforeAll(async () => {
    await rm(dist, { recursive: true, force: true });
    await build({ root: exampleRoot, logLevel: 'error' });
  });

  it('generates one page per recipe, and none for imported partials', async () => {
    const files = await listFiles(dist);

    for (const id of recipeIds) {
      expect(files).toContain(`recettes/${id}/index.html`);
      expect(files).toContain(`rendu/${id}/index.html`);
    }
    expect(files.some((f) => f.includes('_preparations'))).toBe(false);
  });

  it('lists every recipe from the content collection', async () => {
    const html = await page('index.html');

    for (const id of recipeIds) expect(html).toContain(`href="/recettes/${id}/"`);
  });

  it('renders the composed modular recipe as static HTML', async () => {
    const html = await page('recettes/brookie/index.html');

    expect(html).toContain('<html lang="fr"');
    expect(html).toContain('<h1 class="recipe-title">Brookie</h1>');
    expect(html).toContain('Pâte à brownie');
    expect(html).toContain('Pâte à cookie');
    expect(html).toContain('chocolat noir');
  });

  it('renders the same recipe through render(entry)', async () => {
    const html = await page('rendu/crepes/index.html');

    expect(html).toContain('<article class="gram-recipe">');
    expect(html).toContain('Crêpes du dimanche');
    expect(html).toMatch(/<link rel="stylesheet" href="\/_astro\/[^"]+\.css">/);
  });

  it('emits structured data with the canonical URL', async () => {
    const html = await page('recettes/brookie/index.html');
    const match = html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s);

    expect(match).not.toBeNull();
    const jsonLd = JSON.parse(match?.[1] ?? '{}');
    expect(jsonLd).toMatchObject({ '@type': 'Recipe', name: 'Brookie', url: 'https://example.com/recettes/brookie/' });
  });

  it('publishes the authored durations, and no computed one', async () => {
    const html = await page('recettes/quiche-petits-pois/index.html');
    const match = html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s);
    const jsonLd = JSON.parse(match?.[1] ?? '{}');

    expect(jsonLd).toMatchObject({ prepTime: 'PT20M', cookTime: 'PT35M' });
    expect(jsonLd).not.toHaveProperty('totalTime');
  });

  it('passes the Google recipe rich result rules, image aside', async () => {
    // Offline: without a Schema.org vocabulary, the validator applies only its
    // Google rich result rules (Recipe, HowToStep, HowToSection, Person…).
    const validator = new Validator();

    for (const id of recipeIds) {
      const html = await page(`recettes/${id}/index.html`);
      const jsonLd = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)?.[1] ?? '{}');
      const issues = await validator.validate({ jsonld: { Recipe: [jsonLd] } });

      // The example has no photos: `image` is the gap richResultGaps() reports.
      expect(issues.filter((i) => i.severity === 'ERROR').map((i) => i.fieldNames), id).toEqual([['image']]);
      // Recommended properties may be missing; none may be malformed (durations included).
      const malformed = issues.filter((i) => !/^(Missing field|Required attribute "image")/.test(i.issueMessage));
      expect(malformed, id).toEqual([]);
    }
  });

  it('ships no client-side JavaScript', async () => {
    const files = await listFiles(dist);
    expect(files.filter((f) => /\.m?js$/.test(f))).toEqual([]);

    for (const file of files.filter((f) => f.endsWith('.html'))) {
      const scripts = (await page(file)).match(/<script\b[^>]*>/g) ?? [];
      expect(scripts.filter((tag) => !tag.includes('application/ld+json')), file).toEqual([]);
    }
  });

  it('hides the renderer controls that need its client script', async () => {
    const css = (await listFiles(dist)).filter((f) => f.endsWith('.css'));
    const styles = (await Promise.all(css.map(page))).join('\n');

    expect(styles).toMatch(/\.gram-recipe \.copy-shopping-btn\{display:none\}/);
  });

  it('keeps recipe pages structurally accessible', async () => {
    for (const id of recipeIds) {
      const html = await page(`recettes/${id}/index.html`);

      expect(html.match(/<h1\b/g), id).toHaveLength(1);
      expect(html).toMatch(/<html lang="fr"/);
      for (const button of html.match(/<button\b[^>]*>/g) ?? []) {
        expect(button, id).toMatch(/aria-label="[^"]+"/);
      }
    }
  });

  it('does not leak build-machine paths', async () => {
    for (const file of await listFiles(dist)) {
      expect(await page(file), file).not.toContain(repoRoot);
    }
  });
});
