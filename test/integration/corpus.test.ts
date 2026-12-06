// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * An opt-in check of astro-gram against a corpus of real recipes, one folder
 * per recipe (`<name>/recipe.gram`), such as the output of a migration. It is
 * skipped unless `ASTRO_GRAM_CORPUS` names the directory of recipes:
 *
 *   ASTRO_GRAM_CORPUS=/path/to/recipes bunx vitest run test/integration/corpus.test.ts
 *
 * The check itself is `checkCorpus()` (`test/corpus-check.ts`). The report is
 * written as JSON and Markdown to `ASTRO_GRAM_CORPUS_REPORT` (default: a file
 * in the OS temporary directory). The test fails on any integration defect,
 * when the variable names something other than a directory, and when no
 * recipe is left to build; conversion defects are only reported.
 */
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkCorpus } from '../corpus-check.ts';

const corpus = process.env.ASTRO_GRAM_CORPUS;
const reportPath = process.env.ASTRO_GRAM_CORPUS_REPORT || join(tmpdir(), 'astro-gram-corpus-report.json');

describe.skipIf(corpus === undefined || corpus === '')('migrated recipe corpus', () => {
  it('builds every recipe that compiles, with no integration defect', async () => {
    const report = await checkCorpus(corpus!, { reportPath });
    // Not `console.log`: Vitest only shows a passing test's console output on failure.
    process.stdout.write(`astro-gram corpus report: ${reportPath}\n`);

    expect(report.integration).toEqual({});
  }, 1_800_000);
});
