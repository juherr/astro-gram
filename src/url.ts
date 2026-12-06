// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later
//
// See LICENSE-EXCEPTIONS.md for the additional permissions
// granted under Section 7 of the GPLv3.

const HTTP_SCHEME = /^https?:\/\//i;

/** Whether a value starts with an http(s) scheme and `//`, well-formed or not. */
export function hasHttpScheme(value: string): boolean {
  return HTTP_SCHEME.test(value);
}

/**
 * Whether a value is an absolute http(s) URL that the WHATWG URL parser accepts
 * (`https://` alone or a host with a space is refused).
 */
export function isHttpUrl(value: string): boolean {
  return hasHttpScheme(value) && URL.canParse(value);
}
