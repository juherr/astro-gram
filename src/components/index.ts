// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later
//
// See LICENSE-EXCEPTIONS.md for the additional permissions
// granted under Section 7 of the GPLv3.

export { default as GramIngredients } from './GramIngredients.astro';
export { default as GramJsonLd } from './GramJsonLd.astro';
export { default as GramMetrics } from './GramMetrics.astro';
export { default as GramRecipe } from './GramRecipe.astro';
export { default as GramRecipeView } from './GramRecipeView.astro';
export { default as GramSteps } from './GramSteps.astro';

/** Thrown at build time when an official Gram helper fails on the recipe a native component reads. */
export { GramRenderError } from '../diagnostics.ts';

/** The layouts of `GramRecipeView`. */
export type { GramRecipeLayout } from '../view.ts';

/** The metrics `GramMetrics` shows, the keys of its `labels` prop. */
export type { MetricName } from '../view.ts';
