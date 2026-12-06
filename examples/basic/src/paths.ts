// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * A site path under the configured `base`, so links hold when the site is
 * served from a sub-path (the GitHub Pages demo). `import.meta.env.BASE_URL`
 * ends with a slash or not depending on `base` and `trailingSlash`, hence the
 * normalization.
 */
export const sitePath = (path: string) => `${import.meta.env.BASE_URL.replace(/\/$/, '')}/${path.replace(/^\//, '')}`;
