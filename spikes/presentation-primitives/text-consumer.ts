// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// The second consumer of #180: plain text and Markdown written from astro-gram's step projection
// (`stepSections`, `stepOrdinals` of src/view.ts), with no DOM, no Astro type and no dependency
// beyond the `@gram-lang/*` packages that src/view.ts already imports. If this file and
// `GramSteps.astro` can both be written from the same projection, the projection is portable.

import type { GramRecipeData } from '../../src/compile.ts';
import { rendererStrings, stepSections, type StepPartView, type StepView } from '../../src/view.ts';

export interface TextStep {
  /** The step's number in its section, as the renderer numbers it. */
  number: number;
  /** Its place in the whole recipe: the anchor `GramSteps` and the JSON-LD share. */
  ordinal: number;
  section: number;
  /** The run sheet's convention (`sectionSteps().text`): names only, no amounts. */
  text: string;
  /** A Markdown line with the amounts, the way a reader of a plain-text export wants it. */
  markdown: string;
}

/** Every numbered step of `recipe`, in order. */
export function textSteps(recipe: GramRecipeData, lang: string): TextStep[] {
  const { sections, notes } = stepSections(recipe, { lang });
  // Gram's own word for an alternative, in `lang`.
  const or = rendererStrings(lang).or;
  return sections.flatMap((section, index) =>
    section.blocks.flatMap((block) =>
      block.kind === 'steps'
        ? block.steps.map((step) => ({
            number: step.number,
            ordinal: step.ordinal,
            section: index,
            text: line(step, notes, or, false),
            markdown: line(step, notes, or, true),
          }))
        : [],
    ),
  );
}

function line(step: StepView, notes: readonly string[], or: string, markdown: boolean): string {
  return step.parts
    .map((part) => part2text(part, notes, or, markdown) + (part.space ? ' ' : ''))
    .join('')
    .trim();
}

function part2text(part: StepPartView, notes: readonly string[], or: string, markdown: boolean): string {
  switch (part.kind) {
    case 'text':
      return part.text;
    case 'ingredient': {
      if (!markdown) return part.name;
      const amount = part.quantity ? `${part.quantity} ` : '';
      return `${amount}**${part.name}**${part.optional ? ' (optional)' : ''}`;
    }
    case 'reference':
      return markdown ? `*${part.name}*` : part.name;
    case 'cookware':
      return markdown ? `*${part.name}*` : part.name;
    case 'alternative':
      return part.options.map((option) => part2text(option, notes, or, markdown)).join(` ${or} `);
    case 'timer':
    case 'temperature':
      return part.text;
    case 'checkpoint':
      return part.state;
    case 'note':
      // The renderer leaves no space before the marker and writes the note in brackets after a space.
      return ` (${notes[part.index - 1] ?? ''})`;
  }
}
