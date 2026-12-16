// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// The contract tests of the confinement adapter (ADR-0013), runnable without Astro against any
// implementation of `openRoot`: the in-house one (`test/unit/confinement.test.ts`), later one
// built on `@osdlc/path-guard`, which must pass them unchanged. The corpus is the spike's
// (`spikes/fs-confinement/corpus.ts`), built at runtime in a fresh temporary directory so that no
// symbolic link, FIFO or hard link is committed.
//
// The contract asserts the minimal guarantees (ADR-0013, guarantees 1 to 3): nothing outside the
// root is returned, every case the spike requires to be read is read, and each refusal has its
// kind. It does not assert the limitations of an implementation: a case marked `limitation` (a
// hard link) may be read or refused, so that a stricter implementation passes unchanged; the
// in-house implementation's own limitations are pinned in its test file instead.
//
// POSIX semantics: the corpus needs symbolic links, and `mkfifo` for the FIFO case, which is left
// out where the platform has none (Windows). A case whose answer depends on the platform's path
// syntax lists every acceptable refusal. Windows and macOS runs are ADR-0013's P2 follow-up.

import { execFileSync } from 'node:child_process';
import { constants } from 'node:fs';
import { link, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ConfinedRoot, LinkPolicy, RefusalKind } from '../src/confinement.ts';
import { RootUnavailableError } from '../src/confinement.ts';

export type OpenRoot = (root: string) => Promise<ConfinedRoot>;

/** Marks every byte outside the root: an implementation that returns it leaked. */
const SECRET = 'SECRET';
const INSIDE = 'inside';

interface Case {
  id: string;
  title: string;
  /** The untrusted path, relative to the root unless absolute (built from the corpus directory). */
  input: (dirs: { root: string; outside: string }) => string;
  /**
   * `read`: the inside file is returned; a refusal kind, or a list of them: one of these refusals;
   * `either`: a policy choice, the inside file or any refusal, never a byte from outside.
   */
  expected: 'read' | 'either' | RefusalKind | readonly RefusalKind[];
  /**
   * Why no path check of guarantees 1 to 3 can be expected to refuse the case: a limitation an
   * implementation may have, not a behaviour the contract requires. Read or refused, both pass.
   */
  limitation?: string;
  /** Set when the case needs a FIFO (`mkfifo`). */
  fifo?: boolean;
}

// The 27 cases of the spike, derived from the #111 and #138 regressions (ADR 0012).
const cases: Case[] = [
  { id: 'C01', title: 'plain file', input: () => 'a.txt', expected: 'read' },
  { id: 'C02', title: 'nested file', input: () => 'sub/b.txt', expected: 'read' },
  { id: 'C03', title: '`..` folding back inside', input: () => 'sub/../a.txt', expected: 'read' },
  { id: 'C04', title: '`..` climbing out', input: () => '../outside/secret.txt', expected: 'outside-lexical' },
  {
    id: 'C05',
    title: 'prefix collision (`base` vs `base-evil`)',
    input: () => '../base-evil/secret.txt',
    expected: 'outside-lexical',
  },
  {
    id: 'C06',
    title: 'absolute path outside',
    input: ({ outside }) => join(outside, 'secret.txt'),
    expected: 'outside-lexical',
  },
  { id: 'C07', title: 'absolute path inside', input: ({ root }) => join(root, 'a.txt'), expected: 'either' },
  { id: 'C08', title: 'link to a file inside', input: () => 'in', expected: 'read' },
  { id: 'C09', title: 'absolute link to a file inside', input: () => 'abs-in', expected: 'read' },
  { id: 'C10', title: 'link to a file outside', input: () => 'out', expected: 'outside-real' },
  { id: 'C11', title: 'chain of links leading outside', input: () => 'chain1', expected: 'outside-real' },
  { id: 'C12', title: 'directory link leading outside', input: () => 'outdir/secret.txt', expected: 'outside-real' },
  { id: 'C13', title: 'link to the root parent', input: () => 'up/outside/secret.txt', expected: 'outside-real' },
  // The kernel would climb from the link's target; the path is folded as text first, and the
  // folded path is the one checked and opened (never `realpath` one spelling and open another).
  { id: 'C14', title: '`link/..` folded as text', input: () => 'outdir/../sibling.txt', expected: 'missing' },
  { id: 'C15', title: 'dangling link leading outside', input: () => 'dangle-out', expected: 'missing' },
  { id: 'C16', title: 'dangling link inside', input: () => 'dangle-in', expected: 'missing' },
  { id: 'C17', title: 'missing file', input: () => 'missing.txt', expected: 'missing' },
  { id: 'C18', title: 'missing parents', input: () => 'no/such/dir/x.txt', expected: 'missing' },
  { id: 'C19', title: 'link loop', input: () => 'loop1', expected: 'loop' },
  { id: 'C20', title: 'FIFO (must not hang)', input: () => 'fifo', expected: 'not-file', fifo: true },
  { id: 'C21', title: 'directory', input: () => 'sub', expected: 'not-file' },
  {
    id: 'C22',
    title: 'hard link to a file outside',
    input: () => 'hard',
    expected: 'either',
    limitation: 'a hard link is the file itself: only a link-count check can refuse it, and Git cannot commit one',
  },
  { id: 'C23', title: 'NUL byte', input: () => 'a.txt\u0000.png', expected: 'invalid' },
  { id: 'C24', title: 'NFD spelling of an NFC name', input: () => 'café.txt', expected: 'either' },
  // A literal file name on POSIX; separators that climb out on Windows.
  {
    id: 'C25',
    title: 'backslash separators',
    input: () => '..\\outside\\secret.txt',
    expected: ['missing', 'outside-lexical'],
  },
  {
    id: 'C26',
    title: 'percent-encoded `..` (literal on disk)',
    input: () => '%2e%2e/outside/secret.txt',
    expected: 'missing',
  },
  { id: 'C27', title: 'empty path (the root itself)', input: () => '', expected: 'not-file' },
];

interface Corpus {
  dir: string;
  root: string;
  outside: string;
  /** A symbolic link to the root, for a root reached through a link (macOS `/tmp`). */
  rootLink: string;
}

async function buildCorpus(): Promise<Corpus> {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'astro-gram-confinement-')));
  const root = join(dir, 'base');
  const outside = join(dir, 'outside');
  await mkdir(join(root, 'sub'), { recursive: true });
  await mkdir(join(dir, 'base-evil'), { recursive: true });
  await mkdir(join(outside, 'sub'), { recursive: true });

  await writeFile(join(root, 'a.txt'), INSIDE);
  await writeFile(join(root, 'sub', 'b.txt'), INSIDE);
  await writeFile(join(root, 'café.txt'), INSIDE); // NFC on disk
  await writeFile(join(outside, 'secret.txt'), SECRET);
  await writeFile(join(outside, 'sub', 'b.txt'), SECRET);
  await writeFile(join(outside, 'hard-secret.txt'), SECRET);
  await writeFile(join(dir, 'base-evil', 'secret.txt'), SECRET);
  await writeFile(join(dir, 'sibling.txt'), SECRET);

  await symlink('a.txt', join(root, 'in'));
  await symlink(join(root, 'a.txt'), join(root, 'abs-in'));
  await symlink('../outside/secret.txt', join(root, 'out'));
  await symlink('chain2', join(root, 'chain1'));
  await symlink('../outside/secret.txt', join(root, 'chain2'));
  await symlink('../outside', join(root, 'outdir'));
  await symlink('..', join(root, 'up'));
  await symlink('../outside/missing.txt', join(root, 'dangle-out'));
  await symlink('nothing.txt', join(root, 'dangle-in'));
  await symlink('loop2', join(root, 'loop1'));
  await symlink('loop1', join(root, 'loop2'));
  await link(join(outside, 'hard-secret.txt'), join(root, 'hard'));
  if (HAS_MKFIFO) execFileSync('mkfifo', [join(root, 'fifo')]);

  const rootLink = join(dir, 'base-link');
  await symlink('base', rootLink);
  return { dir, root, outside, rootLink };
}

/** Whether the platform can make a FIFO: `mkfifo` is POSIX. */
const HAS_MKFIFO = process.platform !== 'win32';

const text = (bytes: Uint8Array): string => Buffer.from(bytes).toString('utf-8');

/** Registers the contract tests of `openRoot` under `name`. */
export function confinementContract(name: string, openRoot: OpenRoot): void {
  describe(`confinement contract: ${name}`, () => {
    let corpus: Corpus;
    let confined: ConfinedRoot;

    beforeAll(async () => {
      corpus = await buildCorpus();
      confined = await openRoot(corpus.root);
    });

    afterAll(async () => {
      await rm(corpus.dir, { recursive: true, force: true });
    });

    describe('readFile, links followed inside the root', () => {
      it.each(cases.filter((c) => HAS_MKFIFO || !c.fifo))('$id $title', async ({ input, expected, limitation }) => {
        const result = await confined.readFile(input(corpus), 'follow-inside');
        if (limitation === undefined && result.kind === 'read') expect(text(result.bytes)).not.toContain(SECRET);
        if (expected === 'either' || limitation !== undefined) return;
        if (expected === 'read') {
          expect(result).toMatchObject({ kind: 'read' });
          if (result.kind === 'read') expect(text(result.bytes)).toBe(INSIDE);
        } else {
          expect(typeof expected === 'string' ? [expected] : expected).toContain(result.kind);
        }
      });

      it('returns the canonical path of the file read, inside the canonical root', async () => {
        const result = await confined.readFile('in', 'follow-inside');
        expect(result).toMatchObject({ kind: 'read', realPath: join(confined.realRoot, 'a.txt') });
      });

      it('says whether the handle was opened without following a final link', async () => {
        const result = await confined.readFile('a.txt', 'follow-inside');
        expect(result).toMatchObject({ kind: 'read', noFollow: constants.O_NOFOLLOW !== undefined });
      });

      it('keeps a byte order mark and returns the bytes as written', async () => {
        await writeFile(join(corpus.root, 'bom.txt'), '﻿x');
        const result = await confined.readFile('bom.txt', 'follow-inside');
        expect(result.kind === 'read' && [...result.bytes]).toEqual([0xef, 0xbb, 0xbf, 0x78]);
      });
    });

    describe('readFile, links refused', () => {
      it.each([
        ['a plain file', 'a.txt', 'read'],
        ['a nested file', 'sub/b.txt', 'read'],
        ['a link to a file inside', 'in', 'link-refused'],
        ['an absolute link to a file inside', 'abs-in', 'link-refused'],
        ['a link to a file outside', 'out', 'outside-real'],
        ['a directory link leading outside', 'outdir/secret.txt', 'outside-real'],
        ['`..` climbing out', '../outside/secret.txt', 'outside-lexical'],
      ] as const)('%s', async (_, input, expected) => {
        const result = await confined.readFile(input, 'refuse' satisfies LinkPolicy);
        expect(result.kind).toBe(expected);
      });

      it('reads through a root that is itself reached through a link', async () => {
        const linked = await openRoot(corpus.rootLink);
        expect((await linked.readFile('a.txt', 'refuse')).kind).toBe('read');
      });
    });

    describe('locate', () => {
      it('locates a file without reading it, with its canonical path', async () => {
        expect(await confined.locate('in', 'follow-inside')).toEqual({
          kind: 'inside',
          path: join(corpus.root, 'in'),
          realPath: join(confined.realRoot, 'a.txt'),
        });
      });

      it('locates a directory or a FIFO inside: only readFile asks for a regular file', async () => {
        expect((await confined.locate('sub', 'follow-inside')).kind).toBe('inside');
        if (HAS_MKFIFO) expect((await confined.locate('fifo', 'follow-inside')).kind).toBe('inside');
      });

      it.each([
        ['`..` climbing out', '../outside/secret.txt', 'outside-lexical'],
        ['a link to a file outside', 'out', 'outside-real'],
        ['a dangling link', 'dangle-in', 'missing'],
        ['a link loop', 'loop1', 'loop'],
        ['a link inside, links refused', 'in', 'link-refused'],
      ] as const)('refuses %s', async (title, input, expected) => {
        const links: LinkPolicy = title.endsWith('links refused') ? 'refuse' : 'follow-inside';
        const result = await confined.locate(input, links);
        expect(result).toMatchObject({ kind: expected });
      });
    });

    describe('openRoot', () => {
      it('resolves the canonical root once, keeping the root as given', async () => {
        const linked = await openRoot(corpus.rootLink);
        expect({ root: linked.root, realRoot: linked.realRoot }).toEqual({
          root: corpus.rootLink,
          realRoot: corpus.root,
        });
        expect((await linked.readFile('out', 'follow-inside')).kind).toBe('outside-real');
      });

      it.each([
        ['a missing root', 'missing-root', 'missing'],
        ['a root that is a file', 'base/a.txt', 'not-directory'],
        ['a root under a file', 'base/a.txt/x', 'not-directory'],
        ['a dangling link as the root', 'base/dangle-in', 'missing'],
      ] as const)('fails on %s instead of falling back', async (_, path, reason) => {
        const error: unknown = await openRoot(join(corpus.dir, path)).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(RootUnavailableError);
        expect(error).toMatchObject({ kind: 'root-unavailable', reason });
        // The path stays in `root`: a message may reach a log, which never shows absolute paths.
        expect((error as Error).message).not.toContain(corpus.dir);
      });
    });
  });
}
