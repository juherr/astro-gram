// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkCorpus, type Findings, type Report } from '../corpus-check.ts';
import { fixturesDir } from '../helpers.ts';

const idsByKind = (findings: Findings) =>
  Object.fromEntries(Object.entries(findings).map(([kind, list]) => [kind, list.map((finding) => finding.id).sort()]));

describe('corpus check on the fixture corpus', () => {
  let report: Report;

  beforeAll(async () => {
    report = await checkCorpus(join(fixturesDir, 'corpus'));
  });

  it('finds no integration defect', () => {
    expect(report.integration).toEqual({});
  });

  it('reports a recipe without image and one whose image file is missing as conversion defects', () => {
    expect(idsByKind(report.conversion)).toMatchObject({
      'image-missing': [
        'dates-lookalike',
        'dates-misnamed',
        'dates-mixed',
        'dates-named',
        'dates-variants',
        'dates-wordpress',
        'without-image',
      ],
      'image-file-missing': ['missing-image'],
    });
  });

  it('reports an impossible calendar date once, by the rule of src/date.ts', () => {
    expect(report.conversion['date-not-iso']).toEqual([{ id: 'without-image', detail: 'published' }]);
    expect(report.conversion['metadata-unreadable']).toBeUndefined();
  });

  it('reports creation date keys for published and modification date keys for updated, case-insensitively', () => {
    expect(report.conversion['date-key-misnamed']).toEqual([
      { id: 'dates-misnamed', detail: 'published: date' },
      { id: 'dates-misnamed', detail: 'updated: lastUpdated, lastModified' },
      { id: 'dates-mixed', detail: 'updated: lastUpdated' },
      { id: 'dates-variants', detail: 'published: datePublished, publish_date, created' },
      { id: 'dates-variants', detail: 'updated: dateModified, modified_date' },
    ]);
  });

  it('does not report a never-modified recipe whose only other date key is the creation date', () => {
    const ids = report.conversion['date-key-misnamed']?.map((finding) => finding.id) ?? [];

    expect(ids).not.toContain('dates-wordpress');
  });

  it('does not report date keys when published and updated are present, nor a recipe without dates', () => {
    const ids = report.conversion['date-key-misnamed']?.map((finding) => finding.id) ?? [];

    expect(ids).not.toContain('dates-named');
    expect(ids).not.toContain('with-image');
  });

  it('does not report keys that only contain a date word, like `candidate`, `validate`, `publisher`, `modifiers` or `updater`', () => {
    const ids = report.conversion['date-key-misnamed']?.map((finding) => finding.id) ?? [];

    expect(ids).not.toContain('dates-lookalike');
  });

  it('reports no other conversion defect', () => {
    expect(Object.keys(report.conversion).sort()).toEqual([
      'date-key-misnamed',
      'date-not-iso',
      'image-file-missing',
      'image-missing',
    ]);
  });

  it('leaves the recipe whose image file is missing out of the build, and builds the others', () => {
    expect(report.recipes).toBe(9);
    expect(report.excluded).toEqual(['missing-image']);
    expect(report.built).toBe(8);
  });
});

describe('corpus check on an invalid corpus', () => {
  let emptyDir = '';

  beforeAll(async () => {
    emptyDir = await mkdtemp(join(tmpdir(), 'astro-gram-corpus-empty-'));
  });

  afterAll(async () => {
    if (emptyDir) await rm(emptyDir, { recursive: true, force: true });
  });

  it('fails when the corpus is not a directory', async () => {
    const missing = join(emptyDir, 'does-not-exist');

    await expect(checkCorpus(missing)).rejects.toThrow(`The corpus ${missing} is not a directory`);
  });

  it('fails when the corpus holds no recipe to build', async () => {
    await expect(checkCorpus(emptyDir)).rejects.toThrow(/No recipe to build in .*: 0 found, 0 excluded/);
  });
});
