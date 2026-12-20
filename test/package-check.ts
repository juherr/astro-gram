// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Checks of a packed tarball's contents, as pure functions over its file
 * list and file contents (paths relative to the package root, POSIX).
 * `scripts/check-package.ts` runs them on the real `npm pack` output.
 *
 * - every `exports` target, nested conditions included, is in the tarball;
 * - the manifest, README, changelog and licenses are packed;
 * - no test, fixture, example, dotfile, config file, lockfile or credential
 *   is packed, and no file holds a local absolute path or a token;
 * - every relative import reachable from an export target (type-only,
 *   dynamic, `.astro` frontmatter and `<script>`, CSS `@import`) resolves to
 *   a packed file, and every bare import is a dependency, a peer, `node:*`,
 *   or a subpath the package itself exports. Type-only imports are erased
 *   by a build, so a consumer build does not see them break; this check does.
 *
 * Each check returns one message per problem; none means the check passed.
 */
import { posix } from 'node:path';
import ts from 'typescript';

export interface PackageManifest {
  name?: string;
  exports?: unknown;
  files?: string[];
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

export interface ExportTarget {
  subpath: string;
  target: string;
}

/** Packed whatever `files` says (npm always includes them). */
const ALWAYS_PACKED = ['package.json', 'README.md', 'LICENSE'];

export const REQUIRED_FILES = [
  'package.json',
  'README.md',
  'LICENSE',
  'LICENSE-EXCEPTIONS.md',
  'LICENSE-MIT',
  'THIRD-PARTY-NOTICES.txt',
  'CHANGELOG.md',
];

/** Every string leaf of `exports`, with the subpath it belongs to. */
export function exportTargets(exports: unknown): ExportTarget[] {
  if (exports === undefined || exports === null) return [];
  if (typeof exports === 'object' && !Array.isArray(exports)) {
    const entries = Object.entries(exports);
    // A conditions object at the root (`{ import: … }`) stands for ".".
    if (entries.every(([key]) => key.startsWith('.'))) {
      return entries.flatMap(([subpath, value]) => leaves(value).map((target) => ({ subpath, target })));
    }
  }
  return leaves(exports).map((target) => ({ subpath: '.', target }));
}

function leaves(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(leaves);
  if (value !== null && typeof value === 'object') return Object.values(value).flatMap(leaves);
  return [];
}

export function checkExports(manifest: PackageManifest, paths: string[]): string[] {
  if (manifest.exports === undefined) {
    return ['package.json has no "exports" map: the public entry points are undefined'];
  }
  const targets = exportTargets(manifest.exports);
  if (targets.length === 0) {
    return ['package.json "exports" has no usable export target: the public entry points are undefined'];
  }
  const packed = new Set(paths);
  const problems: string[] = [];
  for (const { subpath, target } of targets) {
    const label = `exports "${subpath}" → "${target}"`;
    const path = posix.normalize(target);
    const invalid = invalidSegment(target);
    if (!target.startsWith('./')) {
      problems.push(`${label} must start with "./"`);
    } else if (target.includes('*')) {
      problems.push(`${label} is a pattern, which this check does not support: list each subpath`);
    } else if (invalid !== undefined) {
      problems.push(`${label} has a "${invalid}" segment, which Node rejects as an invalid package target`);
    } else if (!packed.has(path)) {
      const why = isCoveredByFiles(path, manifest.files)
        ? '`files` covers it: deleted, or excluded by .npmignore?'
        : 'not covered by `files`';
      problems.push(`${label} is not in the tarball (${why})`);
    }
  }
  return problems;
}

/**
 * Node's PACKAGE_TARGET_RESOLVE throws Invalid Package Target when a target
 * "split on "/" or "\" contains any "", ".", "..", or "node_modules" segments
 * after the first "." segment, case insensitive" (percent-encoded variants
 * are not checked here). The raw target is checked, not its normalized form.
 */
function invalidSegment(target: string): string | undefined {
  return target
    .split(/[/\\]/)
    .slice(1)
    .find((segment) => ['', '.', '..', 'node_modules'].includes(segment.toLowerCase()));
}

function isCoveredByFiles(path: string, files: string[] | undefined): boolean {
  if (files === undefined || ALWAYS_PACKED.includes(path)) return true;
  const matches = (entry: string): boolean => {
    const prefix = posix.normalize(entry).replace(/\/$/, '');
    return path === prefix || path.startsWith(`${prefix}/`);
  };
  // A `!` entry excludes what it matches (globs are not interpreted).
  const included = files.filter((entry) => !entry.startsWith('!'));
  const excluded = files.filter((entry) => entry.startsWith('!')).map((entry) => entry.slice(1));
  return included.some(matches) && !excluded.some(matches);
}

export function checkRequiredFiles(paths: string[], required: string[] = REQUIRED_FILES): string[] {
  const packed = new Set(paths);
  return required.filter((path) => !packed.has(path)).map((path) => `${path} is missing from the tarball`);
}

const LOCKFILES = ['bun.lock', 'bun.lockb', 'package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock'];
const CONFIG_FILES = ['mise.toml', 'REUSE.toml', 'codecov.yml'];

/** The first rule a path matches decides how it is reported. */
const FORBIDDEN: { kind: string; matches: (folders: string[], name: string) => boolean }[] = [
  {
    kind: 'a test',
    matches: (folders, name) =>
      folders.some((folder) => ['test', 'tests', '__tests__'].includes(folder)) || /\.(test|spec)\.[^.]+$/.test(name),
  },
  { kind: 'a test fixture', matches: (folders) => folders.includes('fixtures') },
  { kind: 'an example', matches: (folders) => folders.includes('examples') },
  {
    kind: 'a build or tool output',
    matches: (folders) => folders.some((folder) => folder === 'node_modules' || folder === 'coverage'),
  },
  { kind: 'a dotfile', matches: (folders, name) => [...folders, name].some((part) => part.startsWith('.')) },
  { kind: 'a lockfile', matches: (_, name) => LOCKFILES.includes(name) },
  {
    kind: 'a config file',
    matches: (_, name) =>
      /^tsconfig.*\.json$/.test(name) || /\.config\.[cm]?[jt]s$/.test(name) || CONFIG_FILES.includes(name),
  },
  { kind: 'a credential', matches: (_, name) => /\.(pem|key|p12|pfx)$/.test(name) || name.startsWith('id_rsa') },
  { kind: 'a packed tarball', matches: (_, name) => name.endsWith('.tgz') },
];

export function checkForbiddenFiles(paths: string[]): string[] {
  return paths.flatMap((path) => {
    const folders = path.split('/');
    const name = folders.pop() ?? '';
    const rule = FORBIDDEN.find(({ matches }) => matches(folders, name));
    return rule ? [`${path} should not be packed: ${rule.kind}`] : [];
  });
}

const LEAKS: { kind: string; pattern: RegExp }[] = [
  {
    kind: 'a local absolute path',
    pattern: /(^|[^\w.])\/(Users|home)\/[^/\s'"`]+\/|\/private\/(var|tmp)\/|\b[A-Za-z]:\\Users\\/,
  },
  { kind: 'an npm token', pattern: /\bnpm_[A-Za-z0-9]{36}\b/ },
  { kind: 'a GitHub token', pattern: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/ },
  { kind: 'a private key', pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
];

export function checkContents(files: Record<string, string>): string[] {
  return Object.entries(files).flatMap(([path, content]) =>
    content
      .split('\n')
      .flatMap((line, index) =>
        LEAKS.filter(({ pattern }) => pattern.test(line)).map(({ kind }) => `${path}:${index + 1} contains ${kind}`),
      ),
  );
}

/** Module specifiers a packed file imports, in source order. */
function importSpecifiers(path: string, content: string): string[] {
  if (path.endsWith('.css')) {
    return [...content.matchAll(/@import\s+(?:url\(\s*)?["']([^"']+)["']/g)].map((match) => match[1] ?? '');
  }
  if (path.endsWith('.astro')) {
    const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content)?.[1] ?? '';
    // Vite leaves `is:inline` scripts alone: their imports are not resolved.
    const scripts = [...content.matchAll(/<script\b(?![^>]*\bis:inline\b)[^>]*>([\s\S]*?)<\/script>/g)].map(
      (match) => match[1] ?? '',
    );
    return [frontmatter, ...scripts].flatMap(scriptSpecifiers);
  }
  if (/\.[cm]?[jt]s$/.test(path)) return scriptSpecifiers(content);
  return [];
}

/**
 * `import`/`export … from`, type-only and dynamic imports, skipping comments
 * and strings: TypeScript's own listing of a file's dependencies.
 */
function scriptSpecifiers(code: string): string[] {
  return ts.preProcessFile(code, true, true).importedFiles.map((file) => file.fileName);
}

function packageName(specifier: string): string {
  const parts = specifier.split('/');
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] ?? specifier);
}

export function checkImportClosure(manifest: PackageManifest, files: Record<string, string>): string[] {
  const declared = new Set([
    ...Object.keys(manifest.dependencies ?? {}),
    ...Object.keys(manifest.peerDependencies ?? {}),
  ]);
  const isDeclared = (specifier: string): boolean =>
    specifier.startsWith('node:') ||
    (specifier.startsWith('astro:') && declared.has('astro')) ||
    declared.has(packageName(specifier));
  // A self-reference resolves through `exports`: "." for the bare name, "./rest" otherwise.
  const exported = new Set(exportTargets(manifest.exports).map(({ subpath }) => subpath));

  const problems: string[] = [];
  // A missing export target is checkExports' finding: start from those packed.
  const queue = exportTargets(manifest.exports)
    .map(({ target }) => posix.normalize(target))
    .filter((path) => path in files);
  const seen = new Set(queue);
  for (let path = queue.shift(); path !== undefined; path = queue.shift()) {
    for (const specifier of importSpecifiers(path, files[path] ?? '')) {
      if (!specifier.startsWith('./') && !specifier.startsWith('../')) {
        if (manifest.name !== undefined && packageName(specifier) === manifest.name) {
          const subpath = `.${specifier.slice(manifest.name.length)}`;
          if (!exported.has(subpath)) {
            problems.push(`${path} imports "${specifier}", which is not a subpath of the package's exports`);
          }
        } else if (!isDeclared(specifier)) {
          problems.push(`${path} imports "${specifier}", which is neither a dependency nor a peer dependency`);
        }
        continue;
      }
      const resolved = posix.normalize(posix.join(posix.dirname(path), specifier));
      if (resolved.startsWith('../')) {
        problems.push(`${path} imports "${specifier}", which leaves the package`);
      } else if (!(resolved in files)) {
        problems.push(`${path} imports "${specifier}", which is not in the tarball`);
      } else if (!seen.has(resolved)) {
        seen.add(resolved);
        queue.push(resolved);
      }
    }
  }
  return problems;
}

export function checkPackage(manifest: PackageManifest, files: Record<string, string>): string[] {
  const paths = Object.keys(files);
  return [
    ...checkExports(manifest, paths),
    ...checkRequiredFiles(paths),
    ...checkForbiddenFiles(paths),
    ...checkContents(files),
    ...checkImportClosure(manifest, files),
  ];
}
