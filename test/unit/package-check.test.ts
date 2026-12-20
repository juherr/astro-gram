// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  checkContents,
  checkExports,
  checkForbiddenFiles,
  checkImportClosure,
  checkPackage,
  checkRequiredFiles,
  exportTargets,
  type PackageManifest,
} from '../package-check.ts';

/** A small package shaped like astro-gram's tarball, valid on every check. */
function validPackage(): { manifest: PackageManifest; files: Record<string, string> } {
  const manifest: PackageManifest = {
    name: 'astro-gram',
    exports: {
      './loader': './src/loader.ts',
      './components': './src/components/index.ts',
      './styles.css': './src/styles.css',
      './package.json': './package.json',
    },
    files: ['src', 'LICENSE-EXCEPTIONS.md', 'LICENSE-MIT', 'THIRD-PARTY-NOTICES.txt', 'CHANGELOG.md'],
    dependencies: { '@gram-lang/kitchen': '^1.6.2', yaml: '^2.9.1' },
    peerDependencies: { astro: '^7.4.0' },
  };
  const files: Record<string, string> = {
    'package.json': '{}',
    'README.md': '# astro-gram',
    LICENSE: 'GPL',
    'LICENSE-EXCEPTIONS.md': 'Section 7',
    'LICENSE-MIT': 'MIT',
    'THIRD-PARTY-NOTICES.txt': 'Phosphor',
    'CHANGELOG.md': '# Changelog',
    'src/loader.ts': [
      "import { readFile } from 'node:fs/promises';",
      "import type { Loader } from 'astro/loaders';",
      "import { parse } from 'yaml';",
      "import { compile } from './compile.ts';",
      '// import { gone } from "./commented-out.ts";',
      "export type { Diagnostic } from './diagnostics.ts';",
      '/** Example: `import { gramLoader } from "astro-gram/loader";` */',
      'export const gramLoader = 1;',
    ].join('\n'),
    'src/compile.ts': "import { compile } from '@gram-lang/kitchen/compile';\nexport { compile };",
    'src/diagnostics.ts': 'export type Diagnostic = string;',
    'src/components/index.ts': "export { default as GramSteps } from './GramSteps.astro';",
    'src/components/GramSteps.astro': [
      '---',
      '// SPDX header',
      "import { Image } from 'astro:assets';",
      "import StepPart from './StepPart.astro';",
      "import type { Diagnostic } from '../diagnostics.ts';",
      '---',
      '<ol><StepPart /></ol>',
      "<script>import { hydrate } from './client.ts'; hydrate();</script>",
      '<script is:inline type="application/ld+json" set:html={json} />',
    ].join('\n'),
    'src/components/StepPart.astro': '---\n---\n<li />',
    'src/components/client.ts': 'export function hydrate(): void {}',
    'src/styles.css': "@import '@gram-lang/kitchen/gram.css';\n@import './extra.css';\n.a { color: red; }",
    'src/extra.css': '.b { color: blue; }',
  };
  return { manifest, files };
}

function without(files: Record<string, string>, path: string): Record<string, string> {
  const copy = { ...files };
  delete copy[path];
  return copy;
}

describe('exportTargets', () => {
  it('reads top-level string targets', () => {
    expect(exportTargets({ './a': './a.ts', './b': './b.css' })).toEqual([
      { subpath: './a', target: './a.ts' },
      { subpath: './b', target: './b.css' },
    ]);
  });

  it('walks every string leaf of nested conditions and fallback arrays', () => {
    expect(
      exportTargets({
        '.': { types: './index.d.ts', import: { node: './node.js', default: './index.js' } },
        './x': ['./x.js', { default: './x-fallback.js' }],
        './private': null,
      }),
    ).toEqual([
      { subpath: '.', target: './index.d.ts' },
      { subpath: '.', target: './node.js' },
      { subpath: '.', target: './index.js' },
      { subpath: './x', target: './x.js' },
      { subpath: './x', target: './x-fallback.js' },
    ]);
  });

  it('reads a bare string or a root conditions object as the "." subpath', () => {
    expect(exportTargets('./index.js')).toEqual([{ subpath: '.', target: './index.js' }]);
    expect(exportTargets({ import: './index.js' })).toEqual([{ subpath: '.', target: './index.js' }]);
  });

  it('returns nothing when there is no exports field', () => {
    expect(exportTargets(undefined)).toEqual([]);
  });
});

describe('checkExports', () => {
  it('accepts a package whose every export target is packed', () => {
    const { manifest, files } = validPackage();
    expect(checkExports(manifest, Object.keys(files))).toEqual([]);
  });

  it('fails when the package has no exports map', () => {
    const { files } = validPackage();
    expect(checkExports({ name: 'astro-gram' }, Object.keys(files))).toEqual([
      'package.json has no "exports" map: the public entry points are undefined',
    ]);
  });

  it.each([
    ['null', null],
    ['{}', {}],
    ['[]', []],
    ['{ "./x": {} }', { './x': {} }],
    ['{ "./x": null }', { './x': null }],
    ['{ "./x": { "import": null } }', { './x': { import: null } }],
  ])('fails when exports %s has no usable export target', (_, exports) => {
    const { files } = validPackage();
    expect(checkExports({ name: 'astro-gram', exports }, Object.keys(files))).toEqual([
      'package.json "exports" has no usable export target: the public entry points are undefined',
    ]);
  });

  it('reports an export target missing from the tarball though `files` covers it', () => {
    const { manifest, files } = validPackage();
    expect(checkExports(manifest, Object.keys(without(files, 'src/loader.ts')))).toEqual([
      'exports "./loader" → "./src/loader.ts" is not in the tarball (`files` covers it: deleted, or excluded by .npmignore?)',
    ]);
  });

  it('reports an export target that `files` drops', () => {
    const { manifest, files } = validPackage();
    manifest.exports = { ...(manifest.exports as Record<string, string>), './extra': './extra/index.ts' };
    expect(checkExports(manifest, Object.keys(files))).toEqual([
      'exports "./extra" → "./extra/index.ts" is not in the tarball (not covered by `files`)',
    ]);
  });

  it('reports an export target that a `files` negation drops', () => {
    const { manifest, files } = validPackage();
    manifest.files = [...(manifest.files ?? []), '!src/loader.ts'];
    expect(checkExports(manifest, Object.keys(without(files, 'src/loader.ts')))).toEqual([
      'exports "./loader" → "./src/loader.ts" is not in the tarball (not covered by `files`)',
    ]);
  });

  it('reports a missing target nested in a condition', () => {
    const { manifest, files } = validPackage();
    manifest.exports = { './json-ld': { types: './src/json-ld.d.ts', default: './src/loader.ts' } };
    expect(checkExports(manifest, Object.keys(files))).toEqual([
      'exports "./json-ld" → "./src/json-ld.d.ts" is not in the tarball (`files` covers it: deleted, or excluded by .npmignore?)',
    ]);
  });

  it('rejects targets that do not start with "./", leave the package, or use patterns', () => {
    const { manifest, files } = validPackage();
    manifest.exports = { './a': 'src/loader.ts', './b': './../outside.ts', './c/*': './src/*.ts' };
    expect(checkExports(manifest, Object.keys(files))).toEqual([
      'exports "./a" → "src/loader.ts" must start with "./"',
      'exports "./b" → "./../outside.ts" has a ".." segment, which Node rejects as an invalid package target',
      'exports "./c/*" → "./src/*.ts" is a pattern, which this check does not support: list each subpath',
    ]);
  });

  // Node's PACKAGE_TARGET_RESOLVE rejects them even when the normalized path is packed.
  it.each([
    ['./src/../src/loader.ts', '..'],
    ['./src/./loader.ts', '.'],
    ['./src//loader.ts', ''],
    ['./node_modules/yaml/index.js', 'node_modules'],
    ['./NODE_MODULES/yaml/index.js', 'NODE_MODULES'],
    ['./src\\..\\src/loader.ts', '..'],
  ])('rejects the target %s for its "%s" segment', (target, segment) => {
    const { manifest, files } = validPackage();
    files['node_modules/yaml/index.js'] = '';
    manifest.exports = { './loader': target };
    expect(checkExports(manifest, Object.keys(files))).toEqual([
      `exports "./loader" → "${target}" has a "${segment}" segment, which Node rejects as an invalid package target`,
    ]);
  });
});

describe('checkRequiredFiles', () => {
  it('accepts a tarball carrying the manifest, README, changelog and every license', () => {
    expect(checkRequiredFiles(Object.keys(validPackage().files))).toEqual([]);
  });

  it('reports each missing required file', () => {
    const paths = Object.keys(without(without(validPackage().files, 'LICENSE'), 'README.md'));
    expect(checkRequiredFiles(paths)).toEqual([
      'README.md is missing from the tarball',
      'LICENSE is missing from the tarball',
    ]);
  });
});

describe('checkForbiddenFiles', () => {
  it('accepts the shipped sources and documents', () => {
    expect(checkForbiddenFiles(Object.keys(validPackage().files))).toEqual([]);
  });

  it.each([
    ['test/unit/loader.test.ts', 'a test'],
    ['src/loader.test.ts', 'a test'],
    ['src/__tests__/a.ts', 'a test'],
    ['src/loader.spec.ts', 'a test'],
    ['test/fixtures/basic/recipe.gram', 'a test'],
    ['src/fixtures/a.gram', 'a test fixture'],
    ['examples/basic/astro.config.mjs', 'an example'],
    ['coverage/lcov.info', 'a build or tool output'],
    ['node_modules/yaml/index.js', 'a build or tool output'],
    ['.env', 'a dotfile'],
    ['src/.DS_Store', 'a dotfile'],
    ['.github/workflows/ci.yml', 'a dotfile'],
    ['.npmrc', 'a dotfile'],
    ['tsconfig.json', 'a config file'],
    ['tsconfig.build.json', 'a config file'],
    ['vitest.config.ts', 'a config file'],
    ['eslint.config.js', 'a config file'],
    ['prettier.config.js', 'a config file'],
    ['playwright.config.ts', 'a config file'],
    ['mise.toml', 'a config file'],
    ['REUSE.toml', 'a config file'],
    ['codecov.yml', 'a config file'],
    ['bun.lock', 'a lockfile'],
    ['package-lock.json', 'a lockfile'],
    ['pnpm-lock.yaml', 'a lockfile'],
    ['yarn.lock', 'a lockfile'],
    ['keys/deploy.pem', 'a credential'],
    ['src/server.key', 'a credential'],
    ['id_rsa', 'a credential'],
    ['astro-gram-0.1.0.tgz', 'a packed tarball'],
  ])('rejects %s as %s', (path, kind) => {
    expect(checkForbiddenFiles([...Object.keys(validPackage().files), path])).toEqual([
      `${path} should not be packed: ${kind}`,
    ]);
  });
});

describe('checkContents', () => {
  it('accepts sources without local paths or secrets', () => {
    expect(checkContents(validPackage().files)).toEqual([]);
  });

  it.each([
    ['/Users/someone/Projects/astro-gram/src/a.ts', 'a local absolute path'],
    ['/home/runner/work/astro-gram/src/a.ts', 'a local absolute path'],
    ['/private/var/folders/xy/T/astro-gram', 'a local absolute path'],
    ['C:\\Users\\someone\\astro-gram', 'a local absolute path'],
    [`npm_${'a'.repeat(36)}`, 'an npm token'],
    [`ghp_${'A'.repeat(36)}`, 'a GitHub token'],
    ['-----BEGIN OPENSSH PRIVATE KEY-----', 'a private key'],
  ])('reports %s as %s with its line', (text, kind) => {
    const files = { ...validPackage().files, 'src/leak.ts': `export const a = 1;\nconst where = '${text}';` };
    expect(checkContents(files)).toEqual([`src/leak.ts:2 contains ${kind}`]);
  });
});

describe('checkImportClosure', () => {
  it('accepts a package whose reachable imports all resolve', () => {
    const { manifest, files } = validPackage();
    expect(checkImportClosure(manifest, files)).toEqual([]);
  });

  it('ignores files no export reaches', () => {
    const { manifest, files } = validPackage();
    files['src/env.d.ts'] = "import './never-packed.ts';\nimport 'undeclared';";
    expect(checkImportClosure(manifest, files)).toEqual([]);
  });

  it('reports an internal module dropped from the tarball', () => {
    const { manifest, files } = validPackage();
    expect(checkImportClosure(manifest, without(files, 'src/compile.ts'))).toEqual([
      'src/loader.ts imports "./compile.ts", which is not in the tarball',
    ]);
  });

  it('reports a type-only import that does not resolve', () => {
    const { manifest, files } = validPackage();
    expect(checkImportClosure(manifest, without(files, 'src/diagnostics.ts'))).toEqual([
      'src/loader.ts imports "./diagnostics.ts", which is not in the tarball',
      'src/components/GramSteps.astro imports "../diagnostics.ts", which is not in the tarball',
    ]);
  });

  it('reports a .astro component dropped from the tarball, and imports in its frontmatter and scripts', () => {
    const { manifest, files } = validPackage();
    expect(checkImportClosure(manifest, without(files, 'src/components/GramSteps.astro'))).toEqual([
      'src/components/index.ts imports "./GramSteps.astro", which is not in the tarball',
    ]);
    expect(checkImportClosure(manifest, without(files, 'src/components/StepPart.astro'))).toEqual([
      'src/components/GramSteps.astro imports "./StepPart.astro", which is not in the tarball',
    ]);
    expect(checkImportClosure(manifest, without(files, 'src/components/client.ts'))).toEqual([
      'src/components/GramSteps.astro imports "./client.ts", which is not in the tarball',
    ]);
  });

  it('reports a broken relative import', () => {
    const { manifest, files } = validPackage();
    files['src/compile.ts'] += "\nexport type { Nope } from './nope.ts';";
    expect(checkImportClosure(manifest, files)).toEqual([
      'src/compile.ts imports "./nope.ts", which is not in the tarball',
    ]);
  });

  it('reports a relative import that leaves the package', () => {
    const { manifest, files } = validPackage();
    files['src/compile.ts'] += "\nimport '../../outside.ts';";
    expect(checkImportClosure(manifest, files)).toEqual([
      'src/compile.ts imports "../../outside.ts", which leaves the package',
    ]);
  });

  it('follows CSS @import', () => {
    const { manifest, files } = validPackage();
    expect(checkImportClosure(manifest, without(files, 'src/extra.css'))).toEqual([
      'src/styles.css imports "./extra.css", which is not in the tarball',
    ]);
  });

  it('reports a bare import that is neither a dependency nor a peer', () => {
    const { manifest, files } = validPackage();
    files['src/compile.ts'] += "\nimport { glob } from 'tinyglobby';\nimport type { X } from '@scope/types/deep';";
    expect(checkImportClosure(manifest, files)).toEqual([
      'src/compile.ts imports "tinyglobby", which is neither a dependency nor a peer dependency',
      'src/compile.ts imports "@scope/types/deep", which is neither a dependency nor a peer dependency',
    ]);
  });

  it('reports a dynamic import', () => {
    const { manifest, files } = validPackage();
    files['src/compile.ts'] += "\nconst m = await import('./lazy.ts');";
    expect(checkImportClosure(manifest, files)).toEqual([
      'src/compile.ts imports "./lazy.ts", which is not in the tarball',
    ]);
  });

  it('accepts node: builtins, astro: virtual modules with the astro peer, and self-references', () => {
    const { manifest, files } = validPackage();
    files['src/compile.ts'] += "\nimport 'node:path';\nimport 'astro:content';\nimport 'astro-gram/loader';";
    expect(checkImportClosure(manifest, files)).toEqual([]);
  });

  it('accepts a bare self-reference when exports provide "."', () => {
    const { manifest, files } = validPackage();
    manifest.exports = { ...(manifest.exports as Record<string, string>), '.': './src/loader.ts' };
    files['src/compile.ts'] += "\nimport 'astro-gram';";
    expect(checkImportClosure(manifest, files)).toEqual([]);
  });

  it('reports a self-reference to a subpath the exports do not provide', () => {
    const { manifest, files } = validPackage();
    files['src/compile.ts'] +=
      "\nimport type { X } from 'astro-gram/nonexistent';\nimport 'astro-gram';\nimport 'astro-gram/src/loader.ts';";
    expect(checkImportClosure(manifest, files)).toEqual([
      'src/compile.ts imports "astro-gram/nonexistent", which is not a subpath of the package\'s exports',
      'src/compile.ts imports "astro-gram", which is not a subpath of the package\'s exports',
      'src/compile.ts imports "astro-gram/src/loader.ts", which is not a subpath of the package\'s exports',
    ]);
  });

  it('rejects astro: virtual modules without an astro peer', () => {
    const { manifest, files } = validPackage();
    manifest.peerDependencies = {};
    files['src/loader.ts'] = "import 'astro:content';";
    expect(checkImportClosure(manifest, files)).toEqual([
      'src/loader.ts imports "astro:content", which is neither a dependency nor a peer dependency',
      'src/components/GramSteps.astro imports "astro:assets", which is neither a dependency nor a peer dependency',
    ]);
  });
});

describe('checkPackage', () => {
  it('accepts a valid package', () => {
    const { manifest, files } = validPackage();
    expect(checkPackage(manifest, files)).toEqual([]);
  });

  it('reports the problems of every check together', () => {
    const { manifest, files } = validPackage();
    const broken = without(without(files, 'src/loader.ts'), 'LICENSE');
    broken['tsconfig.json'] = '{}';
    expect(checkPackage(manifest, broken)).toEqual([
      'exports "./loader" → "./src/loader.ts" is not in the tarball (`files` covers it: deleted, or excluded by .npmignore?)',
      'LICENSE is missing from the tarball',
      'tsconfig.json should not be packed: a config file',
    ]);
  });
});
