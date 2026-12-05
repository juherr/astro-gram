// `tsc` does not read `.astro` files (`astro check` does): describe them for
// the TypeScript sources that re-export the components.
declare module '*.astro' {
  const component: (props: Record<string, unknown>) => unknown;
  export default component;
}
