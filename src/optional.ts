// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later
//
// See LICENSE-EXCEPTIONS.md for the additional permissions
// granted under Section 7 of the GPLv3.

/**
 * When an ingredient entry is optional, as Gram says: one reading shared by the
 * native components and the structured data. Since Gram 1.6.4 an entry Gram
 * builds (a shopping entry, an aggregated section entry) is `optional` only
 * when every mention it gathers is (gram#401, astro-gram #75), and a mention
 * carries its own `@?`; astro-gram no longer works it out from the mentions
 * (#151).
 */

/** Whether Gram marked `item` (a mention, a shopping or a section entry) optional. */
export function isOptional(item: unknown): boolean {
  if (typeof item !== 'object' || item === null) return false;
  const { modifiers } = item as { modifiers?: unknown };
  return Array.isArray(modifiers) && modifiers.includes('optional');
}
