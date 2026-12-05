import { experimental_AstroContainer as AstroContainer } from 'astro/container';

type Component = Parameters<AstroContainer['renderToString']>[0];

let container: AstroContainer | undefined;

/** Renders an `.astro` component to its HTML, as a page would include it. */
export async function render(component: unknown, props: Record<string, unknown>): Promise<string> {
  container ??= await AstroContainer.create();
  // `src/env.d.ts` types `.astro` modules loosely for `tsc`: they are Astro component factories.
  return container.renderToString(component as Component, { props });
}
