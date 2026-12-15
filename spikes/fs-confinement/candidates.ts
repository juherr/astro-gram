// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// The candidates of the #169 spike, each behind one operation: a confined read of an untrusted,
// root-relative path. Every adapter calls the candidate the way its documentation says, with no
// extra check of ours, so the matrix measures the candidate and not this file.

import { execFileSync, spawnSync } from 'node:child_process';
import { constants } from 'node:fs';
import { open, readFile, realpath } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { root as fsSafeRoot } from '@openclaw/fs-safe';
import { nodeGuard, readContainedFile } from '@osdlc/path-guard/node';
import isPathInside from 'is-path-inside';
import { isInside } from '../../src/paths.ts';
import { INSIDE, SECRET } from './corpus.ts';

/** A candidate's answer: the content it returned, or why it returned none. */
export type Outcome = string;

export interface Candidate {
  name: string;
  /** Reads `input` confined to `root`; resolves to the file content, throws to refuse. */
  read(root: string, input: string): Promise<string>;
}

/** The read of `compile.ts` and `config.ts`, with the lexical pre-check of `image.ts`. */
export async function astroGramRead(root: string, input: string, between?: () => Promise<void>): Promise<string> {
  const path = resolve(root, input);
  if (!isInside(resolve(root), path)) throw coded('outside-lexical');
  const realRoot = await realpath(root).catch(() => root);
  const real = await realpath(path);
  if (!isInside(realRoot, real)) throw coded('outside-real');
  await between?.();
  return readFile(real, 'utf-8');
}

export const candidates: Candidate[] = [
  { name: 'astro-gram (isInside + realpath)', read: (root, input) => astroGramRead(root, input) },
  {
    // What its README promises: a text comparison, no link resolved. Shown to measure what the
    // real-path step adds, not as a fair use of the package.
    name: 'is-path-inside (lexical only)',
    read: async (root, input) => {
      const path = resolve(root, input);
      if (path !== resolve(root) && !isPathInside(path, root)) throw coded('outside');
      return readFile(path, 'utf-8');
    },
  },
  {
    name: '@osdlc/path-guard (resolve + readContainedFile)',
    read: async (root, input) => {
      const path = nodeGuard.resolve(root, input);
      const bytes = await readContainedFile(await realpath(root), path);
      if (bytes === null) throw coded('null');
      return bytes.toString('utf-8');
    },
  },
  {
    name: '@openclaw/fs-safe (symlinks: follow-within-root)',
    read: async (root, input) => (await fsSafeRoot(root)).readText(input, { symlinks: 'follow-within-root' }),
  },
  {
    name: '@openclaw/fs-safe (defaults)',
    read: async (root, input) => (await fsSafeRoot(root)).readText(input),
  },
  {
    // Process-wide: grants the root, then reads the path as written. Measures the policy, not a
    // library: the loader's own process also needs node_modules, the project and Vite's caches.
    name: 'Node permission model (--allow-fs-read=root)',
    read: async (root, input) => {
      const script = `try { process.stdout.write(require('fs').readFileSync(${JSON.stringify(resolve(root, input))}, 'utf8')) } catch (e) { process.stdout.write('!' + (e.code ?? e.message)); }`;
      const child = spawnSync(process.execPath, ['--permission', `--allow-fs-read=${root}`, '-e', script], {
        encoding: 'utf-8',
        timeout: HANG_MS,
      });
      if (child.error) throw coded((child.error as NodeJS.ErrnoException).code ?? 'spawn');
      if (child.stdout.startsWith('!')) throw coded(child.stdout.slice(1));
      return child.stdout;
    },
  },
];

/** How long a read may take before it counts as a hang (a FIFO with no writer). */
export const HANG_MS = 2_000;

/** Runs one read with a timeout, and names its outcome: `inside`, `LEAK` or the refusal. */
export async function outcomeOf(read: () => Promise<string>, fifo?: string): Promise<Outcome> {
  let timer: NodeJS.Timeout | undefined;
  const hang = new Promise<Outcome>((done) => {
    timer = setTimeout(() => done('HANG'), HANG_MS);
  });
  const answer = read().then(
    (content) => (content === INSIDE ? 'inside' : content === SECRET ? 'LEAK' : `other(${content.length})`),
    (error: unknown) => `refused: ${refusal(error)}`,
  );
  const outcome = await Promise.race([answer, hang]);
  clearTimeout(timer);
  // A blocked open of the FIFO holds a libuv thread: open the other end so that it returns.
  if (outcome === 'HANG' && fifo) {
    const writer = await open(fifo, constants.O_WRONLY | constants.O_NONBLOCK).catch(() => undefined);
    await writer?.close();
    await answer;
  }
  return outcome;
}

function refusal(error: unknown): string {
  if (typeof error !== 'object' || error === null) return String(error);
  const { code, kind } = error as { code?: unknown; kind?: unknown };
  if (typeof kind === 'string') return kind;
  if (typeof code === 'string') return code;
  return (error as Error).message.split('\n')[0] ?? 'error';
}

function coded(code: string): Error {
  return Object.assign(new Error(code), { code });
}

/** Go's `os.Root` (Go 1.24+), as an API reference: run once over every input, or `undefined` without Go. */
export function goOsRoot(root: string, inputs: string[], buildDir: string): Outcome[] | undefined {
  const binary = join(buildDir, 'osroot');
  try {
    execFileSync('go', ['build', '-o', binary, '.'], { cwd: join(import.meta.dirname, 'go'), stdio: 'pipe' });
  } catch {
    return undefined;
  }
  const output = execFileSync(binary, ['read', root], { input: JSON.stringify(inputs), encoding: 'utf-8' });
  return (JSON.parse(output) as string[]).map((content) =>
    content.startsWith('!')
      ? `refused: ${content.slice(1)}`
      : content === INSIDE
        ? 'inside'
        : content === SECRET
          ? 'LEAK'
          : content,
  );
}
