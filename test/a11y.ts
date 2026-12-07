// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Automated accessibility checks of rendered HTML: axe-core on a jsdom
 * document, and html-validate on the same document. Both return readable
 * findings, so a test asserts an empty list and a failure names the rule, the
 * element and the message. Colour contrast is not checked here: it needs
 * rendered layout and styles, which jsdom has not.
 */
import axe from 'axe-core';
import { HtmlValidate } from 'html-validate';
import { JSDOM } from 'jsdom';

/**
 * axe rules that need layout or rendering, which jsdom does not do (no box
 * geometry, no computed colours behind text):
 * - `color-contrast`: computes the colours actually painted behind the text;
 *   axe's README names it as not working with jsdom.
 * - `target-size`: measures the rendered size and spacing of each target.
 */
const layoutRules = ['color-contrast', 'target-size'] as const;

const htmlValidate = new HtmlValidate({
  root: true,
  extends: ['html-validate:recommended', 'html-validate:document'],
  rules: {
    // SRI guards resources served by a third party (a CDN). A built page links
    // its own `/_astro/` stylesheet, same-origin, which SRI adds nothing to.
    'require-sri': ['error', { target: 'crossorigin' }],
  },
});

/** A minimal valid page around `fragment`: a language, a title, one `h1` and a `main` landmark. */
export function page(fragment: string, options: { lang?: string; title?: string } = {}): string {
  const { lang = 'en', title = 'Recipe' } = options;
  return `<!DOCTYPE html>
<html lang="${lang}">
  <head>
    <meta charset="utf-8">
    <title>${title}</title>
  </head>
  <body>
    <main>
      <h1>${title}</h1>
${fragment}
    </main>
  </body>
</html>
`;
}

/** The axe violations of a full HTML document, one line per element: `rule: message (selector)`. */
export async function axeFindings(html: string): Promise<string[]> {
  const dom = new JSDOM(html, { runScripts: 'outside-only' });
  try {
    const window = dom.window as unknown as Window & { eval(code: string): unknown; axe: typeof axe };
    // axe runs inside the document's window: its own published source, the
    // way axe documents for jsdom. The page holds no script of its own.
    window.eval(axe.source);
    const results = await window.axe.run(window.document, {
      rules: Object.fromEntries(layoutRules.map((id) => [id, { enabled: false }])),
      resultTypes: ['violations'],
    });
    return results.violations.flatMap((violation) =>
      violation.nodes.map(
        (node) => `${violation.id}: ${node.failureSummary ?? violation.help} (${node.target.join(' ')})`,
      ),
    );
  } finally {
    dom.window.close();
  }
}

/** The html-validate errors and warnings of a full HTML document: `line:column rule: message`. */
export async function htmlFindings(html: string): Promise<string[]> {
  const report = await htmlValidate.validateString(html, 'component.html');
  return report.results.flatMap((result) =>
    result.messages.map(
      (m) => `${m.line}:${m.column} ${m.ruleId}: ${m.message}${m.selector ? ` (${m.selector})` : ''}`,
    ),
  );
}

/** Both checks on one document, axe first. */
export async function a11yFindings(html: string): Promise<string[]> {
  return [...(await axeFindings(html)), ...(await htmlFindings(html))];
}
