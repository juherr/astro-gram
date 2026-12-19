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
import ts from 'typescript';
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

/**
 * Every module a source reaches, read from the TypeScript syntax tree (so comments and strings
 * are never read as imports): `import` and `export … from` declarations, `import x = require(…)`,
 * `import(…)`, `require(…)` and `import('…')` types. Only a whole-clause `import type` /
 * `export type` or an import type counts as type-only: `import { type A }` still loads its module
 * under `verbatimModuleSyntax`. A specifier that is not a string literal cannot be checked, so it
 * throws rather than being skipped.
 */
function importsOf(source: string, fileName = 'module.ts'): Import[] {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const found: Import[] = [];
  const literal = (node: ts.Node | undefined, where: ts.Node): string => {
    if (node !== undefined && ts.isStringLiteralLike(node)) return node.text;
    const { line } = file.getLineAndCharacterOfPosition(where.getStart(file));
    throw new Error(`${fileName}:${line + 1}: a module specifier that is not a string literal`);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) {
      found.push({
        specifier: literal(node.moduleSpecifier, node),
        typeOnly: node.importClause?.isTypeOnly ?? false,
      });
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined) {
      found.push({ specifier: literal(node.moduleSpecifier, node), typeOnly: node.isTypeOnly });
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      found.push({ specifier: literal(node.moduleReference.expression, node), typeOnly: node.isTypeOnly });
    } else if (ts.isImportTypeNode(node)) {
      const argument = node.argument;
      found.push({
        specifier: literal(ts.isLiteralTypeNode(argument) ? argument.literal : undefined, node),
        typeOnly: true,
      });
    } else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
    ) {
      found.push({ specifier: literal(node.arguments[0], node), typeOnly: false });
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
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
    for (const { specifier, typeOnly } of importsOf(source, module)) {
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
  it('reads every kind of import, from the syntax tree', () => {
    expect(
      importsOf(
        [
          "import { a } from './a.ts';",
          "import type { B } from 'astro';",
          "import {\n  type C,\n} from '@gram-lang/kitchen';",
          "import type {\n  D,\n  E,\n} from 'astro/loaders';",
          "export { f } from './f.ts';",
          "export * from './g.ts';",
          "export type { H } from './h.ts';",
          "import './side-effect.ts';",
          "import i = require('./i.ts');",
          "const j = await import('./j.ts');",
          'const k = await import(`./k.ts`);',
          "const l = require('./l.ts');",
          "type M = typeof import('./m.ts');",
          'import n, {\n  o,\n} from "node:path";',
        ].join('\n'),
      ),
    ).toEqual([
      { specifier: './a.ts', typeOnly: false },
      { specifier: 'astro', typeOnly: true },
      { specifier: '@gram-lang/kitchen', typeOnly: false },
      { specifier: 'astro/loaders', typeOnly: true },
      { specifier: './f.ts', typeOnly: false },
      { specifier: './g.ts', typeOnly: false },
      { specifier: './h.ts', typeOnly: true },
      { specifier: './side-effect.ts', typeOnly: false },
      { specifier: './i.ts', typeOnly: false },
      { specifier: './j.ts', typeOnly: false },
      { specifier: './k.ts', typeOnly: false },
      { specifier: './l.ts', typeOnly: false },
      { specifier: './m.ts', typeOnly: true },
      { specifier: 'node:path', typeOnly: false },
    ]);
  });

  it('reads no import from comments or strings', () => {
    expect(
      importsOf(
        [
          "// import { x } from '@gram-lang/kitchen';",
          "/* export * from './diagnostics.ts'; */",
          'const text = "import { y } from \'./loader.ts\'";',
          "const template = `\nimport { z } from './image.ts';\n`;",
        ].join('\n'),
      ),
    ).toEqual([]);
  });

  it.each([
    ['a computed import()', "const name = 'x';\nawait import(name);"],
    ['an import() of a template with a placeholder', 'await import(`./${name}.ts`);'],
    ['a computed require()', 'require(name);'],
  ])('refuses %s, which it could not check', (_, source) => {
    expect(() => importsOf(source, 'evasive.ts')).toThrow(
      /evasive\.ts:\d+: a module specifier that is not a string literal/,
    );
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
