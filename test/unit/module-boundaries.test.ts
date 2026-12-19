// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// The dependency boundaries of ADR-0017, on the import graph, transitive imports included: the
// confinement core reaches only `node:` modules; the Astro-aware path library reaches the core,
// `node:` modules and Astro types, never Gram nor astro-gram's diagnostics. Modules are named by
// role, from their entry file; whatever they import is followed, so a new file behind either
// role is checked without listing it here.

import { readFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from '../helpers.ts';

const ROLES = {
  /** The confinement core (ADR-0013's adapter contract). */
  core: 'src/confinement.ts',
  /** The Astro-aware path library. */
  'astro library': 'src/astro-paths.ts',
} as const;

interface Import {
  specifier: string;
  typeOnly: boolean;
}

/** The static imports and re-exports of a module (`import … from`, `export … from`, `import '…'`, `import(…)`). */
function importsOf(source: string): Import[] {
  const found: Import[] = [];
  const statement = /^\s*(import|export)\s+(type\s+)?(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/gm;
  for (const match of source.matchAll(statement)) {
    found.push({ specifier: match[3]!, typeOnly: match[2] !== undefined });
  }
  for (const match of source.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    found.push({ specifier: match[1]!, typeOnly: false });
  }
  return found;
}

interface Closure {
  /** Local modules reached, relative to the repository root, POSIX. */
  modules: Set<string>;
  /** External specifiers reached, with whether every import of each is type-only. */
  externals: Map<string, boolean>;
  /** Each module's source. */
  sources: Map<string, string>;
}

async function closureOf(entry: string): Promise<Closure> {
  const closure: Closure = { modules: new Set(), externals: new Map(), sources: new Map() };
  const pending = [entry];
  while (pending.length > 0) {
    const module = pending.pop()!;
    if (closure.modules.has(module)) continue;
    closure.modules.add(module);
    const source = await readFile(join(repoRoot, module), 'utf8');
    closure.sources.set(module, source);
    for (const { specifier, typeOnly } of importsOf(source)) {
      if (specifier.startsWith('.')) {
        pending.push(
          relative(repoRoot, resolve(repoRoot, dirname(module), specifier))
            .split('\\')
            .join('/'),
        );
      } else {
        closure.externals.set(specifier, (closure.externals.get(specifier) ?? true) && typeOnly);
      }
    }
  }
  return closure;
}

describe('ADR-0017 dependency boundaries', () => {
  it('reads every kind of import statement', () => {
    expect(
      importsOf(
        [
          "import { a } from './a.ts';",
          "import type { B } from 'astro';",
          "export { c } from './c.ts';",
          "import './side-effect.ts';",
          "const d = await import('@gram-lang/kitchen');",
          'import {\n  e,\n  f,\n} from "node:path";',
        ].join('\n'),
      ),
    ).toEqual([
      { specifier: './a.ts', typeOnly: false },
      { specifier: 'astro', typeOnly: true },
      { specifier: './c.ts', typeOnly: false },
      { specifier: './side-effect.ts', typeOnly: false },
      { specifier: 'node:path', typeOnly: false },
      { specifier: '@gram-lang/kitchen', typeOnly: false },
    ]);
  });

  it('keeps the core to node: modules, alone', async () => {
    const { modules, externals } = await closureOf(ROLES.core);

    expect([...modules]).toEqual([ROLES.core]);
    expect([...externals.keys()].filter((specifier) => !specifier.startsWith('node:'))).toEqual([]);
  });

  it('keeps the Astro library to the core, node: modules and Astro types', async () => {
    const { modules, externals } = await closureOf(ROLES['astro library']);
    const core = await closureOf(ROLES.core);

    const forbiddenLocal = [...modules].filter((module) =>
      /\/(compile|diagnostics|loader|image|meta|view)\.ts$/.test(module),
    );
    expect(forbiddenLocal).toEqual([]);
    expect(modules.has(ROLES.core)).toBe(true);
    for (const module of core.modules) expect(modules.has(module)).toBe(true);
    const disallowed = [...externals].filter(
      ([specifier, typeOnly]) =>
        !specifier.startsWith('node:') && !(typeOnly && (specifier === 'astro' || specifier.startsWith('astro/'))),
    );
    expect(disallowed).toEqual([]);
  });

  it('leaves astro-gram codes and messages to the callers', async () => {
    const { sources } = await closureOf(ROLES['astro library']);

    for (const [module, source] of sources) {
      expect({ module, codes: source.match(/ASTRO_GRAM_[A-Z_]+/g) ?? [] }).toEqual({ module, codes: [] });
    }
  });
});
