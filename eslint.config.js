// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// @ts-check
import { includeIgnoreFile } from '@eslint/compat';
import js from '@eslint/js';
import eslintConfigPrettier from 'eslint-config-prettier/flat';
import eslintPluginAstro from 'eslint-plugin-astro';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import { fileURLToPath } from 'node:url';
import tseslint from 'typescript-eslint';

export default defineConfig(
  // ESLint does not read .gitignore: includeIgnoreFile turns it into ignore
  // patterns, so untracked local folders (agent worktrees, tooling state) are
  // skipped as Git and Prettier skip them.
  includeIgnoreFile(fileURLToPath(new URL('.gitignore', import.meta.url)), 'Imported .gitignore patterns'),
  globalIgnores([
    // Several tests assert exact lines and columns in the fixtures, and some
    // fixtures are invalid on purpose.
    'test/fixtures/',
  ]),
  js.configs.recommended,
  // Untyped on purpose (no `projectService`, no `*TypeChecked` configs).
  // Either way, typescript-eslint parses with the classic `typescript`
  // package (peer `>=4.8.4 <6.1.0`), so TypeScript 6.0 stays installed next to
  // TypeScript 7 after #58. Untyped, it only reads syntax, which both share;
  // typed, its types would come from a TypeScript 6 program while `tsc` runs
  // TypeScript 7, unless the experimental tsgo backend and a 7.1 nightly are
  // added. A trial of `recommendedTypeChecked` found no floating or misused
  // promise, only 61 `any`-related or redundant-assertion findings (vitest
  // matchers, Gram's loose token types), and it needs `astro sync` to have run
  // for examples/basic to resolve `astro:content`.
  tseslint.configs.recommended,
  eslintPluginAstro.configs.recommended,
  // Backed by eslint-plugin-jsx-a11y-x: eslint-plugin-jsx-a11y 6.10.2 accepts
  // ESLint 9 at most, and eslint-plugin-astro 3 needs ESLint 10.
  eslintPluginAstro.configs['jsx-a11y-recommended'],
  {
    languageOptions: {
      globals: { ...globals.node },
    },
  },
  // Formatting is Prettier's job: turn off every rule that would disagree.
  eslintConfigPrettier,
);
