// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from '../helpers.ts';

// GPLv3 Section 7, last paragraph: the files covered by additional terms must state them, or say
// where to find them. The MIT stylesheets (`src/*.css`) carry no such terms.
const notice = [
  '// See LICENSE-EXCEPTIONS.md for the additional permissions',
  '// granted under Section 7 of the GPLv3.',
];

const sources = readdirSync(join(repoRoot, 'src'), { recursive: true, encoding: 'utf-8' })
  .filter((file) => /\.(ts|astro)$/.test(file))
  .map((file) => file.split('\\').join('/'))
  .sort();

/** The leading comment lines of a source file, after the `---` fence of an `.astro` file. */
function header(source: string): string[] {
  const lines = source.split('\n');
  const start = lines[0] === '---' ? 1 : 0;
  const end = lines.findIndex((line, i) => i >= start && !line.startsWith('//'));
  return lines.slice(start, end);
}

describe('license headers', () => {
  it('finds the GPL sources under src/', () => {
    expect(sources).toEqual(
      expect.arrayContaining(['loader.ts', 'components/index.ts', 'components/GramRecipe.astro']),
    );
  });

  it('ships LICENSE-EXCEPTIONS.md at the repository root', () => {
    expect(existsSync(join(repoRoot, 'LICENSE-EXCEPTIONS.md'))).toBe(true);
  });

  it.each(sources)('src/%s points to LICENSE-EXCEPTIONS.md in its SPDX header', (file) => {
    const lines = header(readFileSync(join(repoRoot, 'src', file), 'utf-8'));
    // REUSE-IgnoreStart
    expect(lines).toContain('// SPDX-License-Identifier: GPL-3.0-or-later');
    // REUSE-IgnoreEnd
    expect(lines.slice(-notice.length)).toEqual(notice);
    expect(lines.filter((line) => line === notice[0])).toHaveLength(1);
  });
});
