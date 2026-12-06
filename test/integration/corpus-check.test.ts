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
      'image-missing': ['without-image'],
      'image-file-missing': ['missing-image'],
    });
  });

  it('reports an impossible calendar date once, by the rule of src/date.ts', () => {
    expect(report.conversion['date-not-iso']).toEqual([{ id: 'without-image', detail: 'published' }]);
    expect(report.conversion['metadata-unreadable']).toBeUndefined();
  });

  it('reports no other conversion defect', () => {
    expect(Object.keys(report.conversion).sort()).toEqual(['date-not-iso', 'image-file-missing', 'image-missing']);
  });

  it('leaves the recipe whose image file is missing out of the build, and builds the others', () => {
    expect(report.recipes).toBe(3);
    expect(report.excluded).toEqual(['missing-image']);
    expect(report.built).toBe(2);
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
