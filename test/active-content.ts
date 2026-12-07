// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Lists what in an HTML fragment would run script once in a page: `script`
 * elements, `on*` event handler attributes and `javascript:` URLs, read
 * from the DOM jsdom parses, not from the markup text. An empty list means
 * none was found.
 */
import { JSDOM } from 'jsdom';

export function activeContent(html: string): string[] {
  const found: string[] = [];
  for (const element of JSDOM.fragment(html).querySelectorAll('*')) {
    if (element.localName === 'script') found.push('<script>');
    for (const { name, value } of element.attributes) {
      if (/^on/i.test(name)) found.push(`<${element.localName} ${name}>`);
      // Browsers ignore whitespace and control characters around the scheme.
      // eslint-disable-next-line no-control-regex
      if (/^javascript:/i.test(value.replace(/[\s\u0000-\u001f]/g, ''))) {
        found.push(`<${element.localName} ${name}="${value}">`);
      }
    }
  }
  return found;
}
