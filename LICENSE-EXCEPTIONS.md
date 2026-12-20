# astro-gram license exceptions and asset licenses

astro-gram is licensed under the GNU General Public License, version 3 or later (`GPL-3.0-or-later`). The full license text is in [LICENSE](./LICENSE).

## Output exception (GPLv3 Section 7)

As a special exception under Section 7 of the GNU General Public License, version 3, the output produced by running astro-gram (`astro-gram/loader`, `astro-gram/components`, `astro-gram/json-ld`, and `astro-gram/meta`) on your `.gram` recipe files is not covered by the GPL merely because templates, markup, labels, inline styles, or icons from astro-gram are copied into that output.

This covers the HTML produced by its components and its loader, the JSON-LD structured data, and the entry data its loader stores. You may use, publish, distribute, and license your recipes and their generated outputs under any terms of your choice, including commercial or proprietary terms.

If you modify astro-gram itself, you may extend this exception to your version of astro-gram, or you may remove it when conveying modified versions as permitted by Section 7 of the GPLv3.

This exception covers astro-gram's own code only. The parts of that output that come from Gram (the compiled recipe and the HTML of `@gram-lang/renderer`) are covered by Gram's own license and exceptions. The JSON-LD is written by `@gram-convert/export-schema-org` (GPL-3.0-or-later, without an output exception), which copies no text of its own into it: besides your recipe's content, it holds Schema.org vocabulary, separators and Gram's labels and quantities, and gram-convert claims no rights over that output (its ADR-0002, *Generated output*).

## Browser-facing stylesheets (MIT)

The stylesheets shipped by astro-gram (`src/styles.css`, exported as `astro-gram/styles.css`, and `src/components.css`, exported as `astro-gram/components.css`) are licensed separately under the **MIT License**, Copyright (c) 2026 Julien Herr (see [LICENSE-MIT](./LICENSE-MIT)).

Sites and applications that serve, bundle, or minify these stylesheets alongside their own CSS may do so under the MIT License without incurring GPL obligations on the rest of the site.
