// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { experimental_AstroContainer as AstroContainer } from 'astro/container';

type Component = Parameters<AstroContainer['renderToString']>[0];

let container: AstroContainer | undefined;

/**
 * Renders an `.astro` component to its HTML, as a page would include it.
 * Renders that share `locals` act as components of one page render; `slots`
 * fills named slots with HTML.
 */
export async function render(
  component: unknown,
  props: Record<string, unknown>,
  options: { locals?: object; slots?: Record<string, string> } = {},
): Promise<string> {
  container ??= await AstroContainer.create();
  // `src/env.d.ts` types `.astro` modules loosely for `tsc`: they are Astro component factories.
  return container.renderToString(component as Component, {
    props,
    ...(options.locals ? { locals: options.locals as App.Locals } : {}),
    ...(options.slots ? { slots: options.slots } : {}),
  });
}
