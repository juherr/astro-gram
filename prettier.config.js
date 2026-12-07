// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// Options chosen to match the code written before Prettier came in, so that
// adopting it changed as few lines as possible. What Prettier skips is listed
// in .prettierignore.

/** @type {import('prettier').Config} */
export default {
  plugins: ['prettier-plugin-astro'],
  printWidth: 120,
  singleQuote: true,
  overrides: [
    {
      // The plugin's recommended setup: name the parser explicitly. Its
      // `astroCompressHTML` option stays at its default, 'jsx', Astro 7's own
      // `compressHTML` default, which the example site keeps: reformatting a
      // component then never changes the whitespace it renders.
      files: '*.astro',
      options: { parser: 'astro' },
    },
  ],
};
