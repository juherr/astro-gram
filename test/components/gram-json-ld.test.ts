import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GramJsonLd } from '../../src/components/index.ts';
import { compileGramFile } from '../../src/compile.ts';
import { fixturesDir } from '../helpers.ts';
import { render } from './render.ts';

const root = join(fixturesDir, 'components');

async function jsonLdImage(image: unknown): Promise<unknown> {
  const { recipe } = await compileGramFile(join(root, 'kitchen-sink.gram'), { root });
  const html = await render(GramJsonLd, { recipe, image });
  const json = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '{}';
  return (JSON.parse(json) as { image?: unknown }).image;
}

describe('GramJsonLd', () => {
  it('publishes absolute http(s) image URLs', async () => {
    const image = await jsonLdImage(['https://example.com/a.jpg', 'http://example.com/b.jpg']);

    expect(image).toEqual(['https://example.com/a.jpg', 'http://example.com/b.jpg']);
  });

  it.each([
    ['a javascript URL', 'javascript:alert(1)'],
    ['a mixed-case javascript URL', ' JavaScript:alert(1)'],
    ['a data URL', 'data:image/png;base64,iVBORw0KGgo='],
    ['a file URL', 'file:///etc/passwd'],
    ['a relative path', './photo.jpg'],
    ['an https URL without a host', 'https://'],
    ['an https URL with a space in the host', 'https://exa mple.com/galette.jpg'],
  ])('refuses %s', async (_, image) => {
    await expect(jsonLdImage(image)).rejects.toThrow(/GramJsonLd: the image .* is not an absolute http\(s\) URL/);
  });
});
