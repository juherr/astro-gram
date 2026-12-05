import { fileURLToPath } from 'node:url';

export const repoRoot = fileURLToPath(new URL('../', import.meta.url));
export const exampleRoot = fileURLToPath(new URL('../examples/basic/', import.meta.url));
export const recipesDir = fileURLToPath(new URL('../examples/basic/src/content/recipes/', import.meta.url));
export const fixturesDir = fileURLToPath(new URL('./fixtures/', import.meta.url));
