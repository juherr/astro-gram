// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { repoRoot } from './helpers.ts';

/** `text` with every run of whitespace collapsed to one space, trimmed. */
export const normalizeWhitespace = (text: string) => text.replace(/\s+/g, ' ').trim();

/**
 * The `/*! … *\/` comments of `css` (those a bundler keeps), each without its
 * delimiters and the leading ` * ` of its lines, whitespace normalized: a
 * license text wrapped at any width reads as `normalizeWhitespace(text)`.
 */
export const preservedComments = (css: string) =>
  [...css.matchAll(/\/\*!([\s\S]*?)\*\//g)].map(([, body]) =>
    normalizeWhitespace(body!.replace(/^[ \t]*\*(?: |$)/gm, '')),
  );

/** astro-gram's MIT text (`LICENSES/MIT.txt` with its copyright line filled), whitespace normalized. */
export async function astroGramMitText(): Promise<string> {
  const template = await readFile(join(repoRoot, 'LICENSES/MIT.txt'), 'utf-8');
  return normalizeWhitespace(
    template.replace('Copyright (c) <year> <copyright holders>', 'Copyright (c) 2026 Julien Herr'),
  );
}

/** The MIT text of the Phosphor icons the renderer inlines (`LICENSES/MIT.txt`, Phosphor's 2023 copyright line), whitespace normalized. */
export async function phosphorMitText(): Promise<string> {
  const template = await readFile(join(repoRoot, 'LICENSES/MIT.txt'), 'utf-8');
  return normalizeWhitespace(
    template.replace('Copyright (c) <year> <copyright holders>', 'Copyright (c) 2023 Phosphor Icons'),
  );
}
