// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later
//
// See LICENSE-EXCEPTIONS.md for the additional permissions
// granted under Section 7 of the GPLv3.

// `tsc` does not read `.astro` files (`astro check` does): describe them for
// the TypeScript sources that re-export the components.
declare module '*.astro' {
  const component: (props: Record<string, unknown>) => unknown;
  export default component;
}

// The part of Vite's `import.meta.env` the sources read, declared as
// `vite/client` declares it so the two merge. Outside Vite it is undefined.
interface ImportMetaEnv {
  DEV: boolean;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
