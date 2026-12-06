import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkCorpus } from '../corpus-check.ts';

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
