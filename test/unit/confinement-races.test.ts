// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// The verified read's checks after the open, which only a change of the tree between two calls
// reaches: each test makes one `node:fs/promises` call answer as if a file or a parent directory
// had been swapped at that step (the deterministic swaps of the #169 spike), or as if the
// filesystem refused it.

import * as fs from 'node:fs/promises';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { openRoot, RootUnavailableError } from '../../src/confinement.ts';
import { readGramConfig } from '../../src/config.ts';

vi.mock('node:fs/promises', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:fs/promises')>();
  return { ...original, realpath: vi.fn(original.realpath), open: vi.fn(original.open), lstat: vi.fn(original.lstat) };
});

const errno = (code: string): NodeJS.ErrnoException => Object.assign(new Error(`${code}: refused`), { code });

describe('confinement adapter under swaps', () => {
  let dir: string;
  let root: string;

  beforeAll(async () => {
    dir = await realpath(await mkdtemp(join(tmpdir(), 'astro-gram-confinement-races-')));
    root = join(dir, 'base');
    await mkdir(root);
    await mkdir(join(dir, 'outside'));
    await writeFile(join(root, 'a.txt'), 'inside');
    await writeFile(join(dir, 'outside', 'a.txt'), 'SECRET');
  });

  afterEach(() => {
    vi.mocked(fs.realpath).mockReset();
    vi.mocked(fs.open).mockReset();
    vi.mocked(fs.lstat).mockReset();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  /** Makes the `n`-th `realpath` of `path` (from 1) answer `answer` instead. */
  async function swapRealpath(path: string, n: number, answer: () => Promise<string>) {
    const original = (await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')).realpath;
    let calls = 0;
    vi.mocked(fs.realpath).mockImplementation(async (p, options) => {
      if (p === path && ++calls === n) return answer();
      return original(p, options);
    });
  }

  it('refuses a file whose parent left the root between the open and the second check', async () => {
    const confined = await openRoot(root);
    await swapRealpath(join(root, 'a.txt'), 2, () => Promise.resolve(join(dir, 'outside', 'a.txt')));

    expect(await confined.readFile('a.txt', 'follow-inside')).toEqual({
      kind: 'outside-after-open',
      path: join(root, 'a.txt'),
    });
  });

  it('reports the refusal of the second check when the file is gone by then', async () => {
    const confined = await openRoot(root);
    await swapRealpath(join(root, 'a.txt'), 2, () => Promise.reject(errno('ENOENT')));

    expect(await confined.readFile('a.txt', 'follow-inside')).toMatchObject({ kind: 'missing' });
  });

  it('refuses a final link swapped in after the check (O_NOFOLLOW)', async () => {
    const confined = await openRoot(root);
    vi.mocked(fs.open).mockRejectedValueOnce(errno('ELOOP'));

    expect(await confined.readFile('a.txt', 'follow-inside')).toEqual({
      kind: 'identity-changed',
      path: join(root, 'a.txt'),
    });
  });

  it('refuses a handle that is not the file the path leads to when checked again', async () => {
    const confined = await openRoot(root);
    const other = await (
      await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
    ).lstat(join(dir, 'outside', 'a.txt'), { bigint: true });
    vi.mocked(fs.lstat).mockResolvedValueOnce(other);

    expect(await confined.readFile('a.txt', 'follow-inside')).toEqual({
      kind: 'identity-changed',
      path: join(root, 'a.txt'),
    });
  });

  it('compares the identities as BigInt, which keeps large inode numbers exact', async () => {
    const confined = await openRoot(root);
    const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    const real = await actual.lstat(join(root, 'a.txt'), { bigint: true });
    // The same file but its inode, as BigInt: the path is checked with `{ bigint: true }`, so inodes
    // past 2^53, which two `number`s could round to one value, are compared exactly.
    const far = Object.assign(Object.create(Object.getPrototypeOf(real) as object) as typeof real, real, {
      ino: real.ino + 1n,
    });
    vi.mocked(fs.lstat).mockResolvedValueOnce(far);

    expect((await confined.readFile('a.txt', 'follow-inside')).kind).toBe('identity-changed');
    expect(vi.mocked(fs.lstat)).toHaveBeenCalledWith(join(root, 'a.txt'), { bigint: true });
  });

  it('reports a read that fails after the open as unreadable, with its cause', async () => {
    const confined = await openRoot(root);
    const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    vi.mocked(fs.open).mockImplementationOnce(async (path, flags) => {
      const handle = await actual.open(path, flags);
      vi.spyOn(handle, 'readFile').mockRejectedValueOnce(errno('EIO'));
      return handle;
    });

    expect(await confined.readFile('a.txt', 'follow-inside')).toMatchObject({
      kind: 'unreadable',
      cause: expect.objectContaining({ code: 'EIO' }),
    });
  });

  it('reports a path the filesystem refuses to resolve as unreadable', async () => {
    const confined = await openRoot(root);
    vi.mocked(fs.realpath).mockRejectedValueOnce(errno('EACCES'));

    expect(await confined.locate('a.txt', 'follow-inside')).toMatchObject({
      kind: 'unreadable',
      cause: expect.objectContaining({ code: 'EACCES' }),
    });
  });

  it('fails on a root the filesystem refuses to resolve', async () => {
    vi.mocked(fs.realpath).mockRejectedValueOnce(errno('EACCES'));

    const error: unknown = await openRoot(root).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(RootUnavailableError);
    expect(error).toMatchObject({ reason: 'unreadable', message: expect.stringContaining('EACCES') });
  });

  it('reports a base directory the filesystem refuses to resolve, without its path', async () => {
    vi.mocked(fs.realpath).mockRejectedValueOnce(errno('EACCES'));

    expect(await readGramConfig(root)).toEqual({
      diagnostics: [
        {
          severity: 'error',
          code: 'ASTRO_GRAM_BASE_UNAVAILABLE',
          file: '.',
          message: 'The base directory cannot be resolved (EACCES).',
        },
      ],
    });
  });
});
