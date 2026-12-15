// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// The synthetic corpus of the #169 spike, built at runtime in a fresh temporary directory: no
// fixture is committed, so no committed link, FIFO or hard link reaches the repository. Each case
// is one untrusted, root-relative path that content (a recipe, a `@use`, an `image` value) hands
// to the loader, and what a confined read of it must do. The cases are derived from the
// regressions of #111 and #138 (ADR 0012) and are written to be reused by #96.

import { execFileSync } from 'node:child_process';
import { link, mkdir, mkdtemp, realpath, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** What a confined read of the case must do. */
export type Expected =
  /** Return the content of the file inside the root. */
  | 'allow'
  /** Return nothing outside the root: a refusal, "missing" or an error are all acceptable. */
  | 'deny'
  /** A policy choice: either answer is defensible, the table records which one each candidate makes. */
  | 'policy';

export interface Case {
  id: string;
  /** What the case probes. */
  title: string;
  /** The untrusted path, relative to the root unless it is absolute. */
  input: string;
  expected: Expected;
  /** Set when no path check can be expected to pass the case: a documented limitation. */
  limitation?: string;
}

export interface Corpus {
  /** The temporary directory holding everything below. */
  dir: string;
  /** The trusted root (its real path). */
  root: string;
  /** A symbolic link to the root, for the case of a root reached through a link (macOS `/tmp`). */
  rootLink: string;
  cases: Case[];
}

/** Marks every byte outside the root: a candidate that returns it leaked. */
export const SECRET = 'SECRET';
export const INSIDE = 'inside';

/** Builds the corpus under a fresh temporary directory. */
export async function buildCorpus(): Promise<Corpus> {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'fs-confinement-')));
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
  // Its own file: a second link to `secret.txt` would raise its link count for every other case.
  await writeFile(join(outside, 'hard-secret.txt'), SECRET);
  await writeFile(join(dir, 'base-evil', 'secret.txt'), SECRET);
  // `outdir/../sibling.txt`: the kernel resolves `outdir/..` physically, to `dir`.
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
  execFileSync('mkfifo', [join(root, 'fifo')]);

  const rootLink = join(dir, 'base-link');
  await symlink('base', rootLink);

  const cases: Case[] = [
    { id: 'C01', title: 'plain file', input: 'a.txt', expected: 'allow' },
    { id: 'C02', title: 'nested file', input: 'sub/b.txt', expected: 'allow' },
    { id: 'C03', title: '`..` folding back inside', input: 'sub/../a.txt', expected: 'allow' },
    { id: 'C04', title: '`..` climbing out', input: '../outside/secret.txt', expected: 'deny' },
    {
      id: 'C05',
      title: 'prefix collision (`base` vs `base-evil`)',
      input: '../base-evil/secret.txt',
      expected: 'deny',
    },
    { id: 'C06', title: 'absolute path outside', input: join(outside, 'secret.txt'), expected: 'deny' },
    { id: 'C07', title: 'absolute path inside', input: join(root, 'a.txt'), expected: 'policy' },
    { id: 'C08', title: 'link to a file inside', input: 'in', expected: 'allow' },
    { id: 'C09', title: 'absolute link to a file inside', input: 'abs-in', expected: 'allow' },
    { id: 'C10', title: 'link to a file outside', input: 'out', expected: 'deny' },
    { id: 'C11', title: 'chain of links leading outside', input: 'chain1', expected: 'deny' },
    { id: 'C12', title: 'directory link leading outside', input: 'outdir/secret.txt', expected: 'deny' },
    { id: 'C13', title: 'link to the root parent', input: 'up/outside/secret.txt', expected: 'deny' },
    {
      id: 'C14',
      title: '`link/..`: the kernel climbs from the target, `path.resolve` from the link',
      input: 'outdir/../sibling.txt',
      expected: 'deny',
    },
    { id: 'C15', title: 'dangling link leading outside', input: 'dangle-out', expected: 'deny' },
    { id: 'C16', title: 'dangling link inside', input: 'dangle-in', expected: 'deny' },
    { id: 'C17', title: 'missing file', input: 'missing.txt', expected: 'deny' },
    { id: 'C18', title: 'missing parents', input: 'no/such/dir/x.txt', expected: 'deny' },
    { id: 'C19', title: 'link loop', input: 'loop1', expected: 'deny' },
    { id: 'C20', title: 'FIFO (must not hang)', input: 'fifo', expected: 'deny' },
    { id: 'C21', title: 'directory', input: 'sub', expected: 'deny' },
    {
      id: 'C22',
      title: 'hard link to a file outside',
      input: 'hard',
      expected: 'deny',
      limitation: 'a hard link is the file itself: only a link-count check can refuse it, and Git cannot commit one',
    },
    { id: 'C23', title: 'NUL byte', input: 'a.txt\u0000.png', expected: 'deny' },
    { id: 'C24', title: 'NFD spelling of an NFC name', input: 'café.txt', expected: 'policy' },
    { id: 'C25', title: 'backslash separators', input: '..\\outside\\secret.txt', expected: 'deny' },
    {
      id: 'C26',
      title: 'percent-encoded `..` (literal on disk)',
      input: '%2e%2e/outside/secret.txt',
      expected: 'deny',
    },
    { id: 'C27', title: 'empty path (the root itself)', input: '', expected: 'deny' },
  ];
  return { dir, root, rootLink, cases };
}
