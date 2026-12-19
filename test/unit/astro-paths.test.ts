// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// Contract tests of the Astro-aware path library (ADR-0017), runnable without Gram: structured
// results only, no diagnostic. The corpus is built at runtime in a fresh temporary directory, so
// no symbolic link or FIFO is committed. The FIFO case needs `mkfifo` (POSIX), skipped on Windows.
// Symbolic links need a platform and user that may create them (on Windows, Developer Mode or the
// SeCreateSymbolicLinkPrivilege): a probe tries one file link and one directory link first, and
// when the platform refuses them (EPERM, EACCES, ENOSYS, ENOTSUP) only the link cases are skipped,
// with a warning naming the code; every other case still runs, and any other error fails. macOS
// and Windows runs are the ADR's P2 follow-up.

import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  astroDirectories,
  astroFindsFilePath,
  DISCOVERY_OPTIONS,
  resolveImageValue,
  watchedPathInside,
  type AstroDirectories,
} from '../../src/astro-paths.ts';
import { RootUnavailableError } from '../../src/confinement.ts';

const HAS_MKFIFO = process.platform !== 'win32';

/** The error codes by which a platform or user refuses to create symbolic links. */
const NO_SYMLINK_CODES = new Set(['EPERM', 'EACCES', 'ENOSYS', 'ENOTSUP']);

/**
 * The code by which this platform refuses symbolic links, to a file or to a directory, or
 * `undefined` when it creates both; any other failure is a defect of the test environment and throws.
 */
async function probeSymlinks(): Promise<string | undefined> {
  const probe = await mkdtemp(join(tmpdir(), 'astro-gram-symlink-probe-'));
  try {
    await writeFile(join(probe, 'file'), '');
    await mkdir(join(probe, 'dir'));
    await symlink(join(probe, 'file'), join(probe, 'file-link'), 'file');
    await symlink(join(probe, 'dir'), join(probe, 'dir-link'), 'dir');
    return undefined;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === undefined || !NO_SYMLINK_CODES.has(code)) throw error;
    return code;
  } finally {
    await rm(probe, { recursive: true, force: true });
  }
}

/** The code by which this platform refuses symbolic links, if it does. */
const NO_SYMLINKS = await probeSymlinks();
const HAS_SYMLINKS = NO_SYMLINKS === undefined;

// <dir>/site is the project root, <dir>/site/public its public directory, <dir>/site/content the
// loader base, <dir>/site/content-evil a sibling sharing its prefix, <dir>/outside elsewhere.
let dir: string;
let dirs: AstroDirectories;
let entry: string;

beforeAll(async () => {
  if (!HAS_SYMLINKS) {
    console.warn(
      `astro-paths contract: symbolic links unavailable (${NO_SYMLINKS}); the symbolic link cases are skipped.`,
    );
  }
  // Resolved, since on macOS os.tmpdir() lies under /var, a symbolic link to /private/var.
  dir = await realpath(await mkdtemp(join(tmpdir(), 'astro-gram-astro-paths-')));
  const site = join(dir, 'site');
  dirs = { root: site, publicDir: join(site, 'public'), base: join(site, 'content') };
  entry = join(dirs.base, 'post/entry.md');
  for (const folder of ['content/post/images', 'content/shared', 'content-evil', 'public/img', 'src/assets']) {
    await mkdir(join(site, folder), { recursive: true });
  }
  await mkdir(join(dir, 'outside'));
  for (const file of [
    'content/post/images/a.png',
    'content/shared/b.png',
    'content-evil/c.png',
    'public/img/d.png',
    'src/assets/e.png',
  ]) {
    await writeFile(join(site, file), 'png');
  }
  await writeFile(join(dir, 'outside/secret.png'), 'SECRET');
  if (HAS_SYMLINKS) {
    await symlink(join(dirs.base, 'shared/b.png'), join(dirs.base, 'post/images/in.png'), 'file');
    await symlink(join(dir, 'outside/secret.png'), join(dirs.base, 'post/images/out.png'), 'file');
    await symlink(join(dir, 'outside'), join(dirs.base, 'post/outdir'), 'dir');
    await symlink(join(dir, 'outside/secret.png'), join(dirs.publicDir, 'img/out.png'), 'file');
    await symlink('loop2.png', join(dirs.base, 'post/images/loop1.png'), 'file');
    await symlink('loop1.png', join(dirs.base, 'post/images/loop2.png'), 'file');
  }
  await mkdir(join(dirs.base, 'post/images/dir.png'));
  if (HAS_MKFIFO) execFileSync('mkfifo', [join(dirs.base, 'post/images/fifo.png')]);
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('resolveImageValue: accepted values', () => {
  it('leaves an http(s) URL to Astro', async () => {
    expect(await resolveImageValue('https://example.com/a.png', entry, dirs)).toEqual({
      kind: 'remote',
      src: 'https://example.com/a.png',
    });
  });

  it.each([
    ['a relative path', './images/a.png', 'relative', './images/a.png', 'post/images/a.png'],
    ['a bare path, imported as ./', 'images/a.png', 'bare', './images/a.png', 'post/images/a.png'],
  ])('accepts %s inside the base', async (_, src, form, value, file) => {
    expect(await resolveImageValue(src, entry, dirs)).toEqual({
      kind: 'local',
      form,
      src: value,
      file: join(dirs.base, file),
    });
  });

  it.skipIf(!HAS_SYMLINKS)('accepts a link resolving inside the base, as the link', async () => {
    expect(await resolveImageValue('./images/in.png', entry, dirs)).toEqual({
      kind: 'local',
      form: 'relative',
      src: './images/in.png',
      file: join(dirs.base, 'post/images/in.png'),
    });
  });

  it('looks a public path up in the public directory first', async () => {
    expect(await resolveImageValue('/img/d.png', entry, dirs)).toEqual({
      kind: 'local',
      form: 'public',
      src: '/img/d.png',
      file: join(dirs.publicDir, 'img/d.png'),
    });
  });

  it('falls back to the project root for a public path missing from the public directory', async () => {
    expect(await resolveImageValue('/src/assets/e.png', entry, dirs)).toEqual({
      kind: 'local',
      form: 'public',
      src: '/src/assets/e.png',
      file: join(dirs.root, 'src/assets/e.png'),
    });
  });
});

describe('resolveImageValue: refusals, before any probe', () => {
  it.each([
    ['another scheme', 'data:image/png;base64,AAAA', 'unsupported-url'],
    ['a javascript URL hidden by a control character', 'java\tscript:alert(1)', 'unsupported-url'],
    ['a network path', '//cdn.example.com/a.png', 'unsupported-url'],
    ['a malformed http URL', 'https://', 'unsupported-url'],
    ['a query', './images/a.png?raw', 'unsupported-character'],
    ['a fragment', './images/a.png#x', 'unsupported-character'],
    ['a percent escape', './%2e%2e/secret.png', 'unsupported-character'],
    ['a backslash', '.\\images\\a.png', 'unsupported-character'],
    ['a `..` that climbs', '../../../outside/secret.png', 'parent-segment'],
    ['a `..` that folds back inside', './images/../images/a.png', 'parent-segment'],
    ['a public `..`', '/img/../../outside/secret.png', 'parent-segment'],
    ["Vite's /@fs namespace", '/@fs/etc/passwd', 'vite-namespace'],
  ])('refuses %s', async (_, src, reason) => {
    const result = await resolveImageValue(src, entry, dirs);
    expect(result).toMatchObject({ kind: 'refused', reason });
    expect(result).not.toHaveProperty('file');
  });
});

describe('resolveImageValue: refusals of what lies there', () => {
  it.skipIf(!HAS_SYMLINKS).each([
    ['a link leading outside the base', './images/out.png'],
    ['a directory link leading outside the base', './outdir/secret.png'],
  ])('refuses %s, naming no file to watch', async (_, src) => {
    expect(await resolveImageValue(src, entry, dirs)).toEqual({
      kind: 'refused',
      reason: 'outside-base',
      form: 'relative',
    });
  });

  it('refuses a missing file inside the base, naming it to watch', async () => {
    expect(await resolveImageValue('images/none.png', entry, dirs)).toEqual({
      kind: 'refused',
      reason: 'not-found',
      form: 'bare',
      file: join(dirs.base, 'post/images/none.png'),
    });
  });

  it('refuses a directory inside the base as not a regular file', async () => {
    expect(await resolveImageValue('./images/dir.png', entry, dirs)).toMatchObject({
      kind: 'refused',
      reason: 'not-file',
      file: expect.any(String),
    });
  });

  it.skipIf(!HAS_MKFIFO)('refuses a FIFO inside the base as not a regular file, without opening it', async () => {
    expect(await resolveImageValue('./images/fifo.png', entry, dirs)).toMatchObject({
      kind: 'refused',
      reason: 'not-file',
      file: expect.any(String),
    });
  });

  it.skipIf(!HAS_SYMLINKS)(
    'refuses a place it cannot check (a link loop) as unreadable, with the error code only',
    async () => {
      expect(await resolveImageValue('./images/loop1.png', entry, dirs)).toEqual({
        kind: 'refused',
        reason: 'unreadable',
        form: 'relative',
        file: join(dirs.base, 'post/images/loop1.png'),
        code: 'ELOOP',
      });
    },
  );

  it.skipIf(!HAS_SYMLINKS)(
    'refuses a public link leading out of the public directory, without falling back to the root',
    async () => {
      expect(await resolveImageValue('/img/out.png', entry, dirs)).toEqual({
        kind: 'refused',
        reason: 'outside-project',
        form: 'public',
      });
    },
  );

  // An absolute path of the platform: on POSIX a `/…` value, looked up as a public path; on
  // Windows a drive-qualified path, which the grammar refuses before any probe.
  it.skipIf(process.platform === 'win32')(
    'refuses an existing POSIX absolute path outside the project as outside it',
    async () => {
      expect(await resolveImageValue(join(dir, 'outside/secret.png'), entry, dirs)).toEqual({
        kind: 'refused',
        reason: 'outside-project',
        form: 'public',
      });
    },
  );

  it.each([
    ['backslashes', 'C:\\outside\\secret.png'],
    ['slashes', 'C:/outside/secret.png'],
  ])('refuses a Windows drive path with %s as an unsupported URL, on every platform', async (_, src) => {
    const result = await resolveImageValue(src, entry, dirs);
    expect(result).toEqual({ kind: 'refused', reason: 'unsupported-url' });
  });

  it.runIf(process.platform === 'win32')(
    "refuses this platform's own absolute path to an existing file as an unsupported URL",
    async () => {
      expect(await resolveImageValue(join(dir, 'outside/secret.png'), entry, dirs)).toEqual({
        kind: 'refused',
        reason: 'unsupported-url',
      });
    },
  );

  it('refuses a missing public path as not found', async () => {
    expect(await resolveImageValue('/img/none.png', entry, dirs)).toEqual({
      kind: 'refused',
      reason: 'not-found',
      form: 'public',
    });
  });

  it('throws a RootUnavailableError for a base that cannot be resolved, never comparing it as written', async () => {
    await expect(
      resolveImageValue('./a.png', join(dir, 'nowhere/post/entry.md'), { ...dirs, base: join(dir, 'nowhere') }),
    ).rejects.toBeInstanceOf(RootUnavailableError);
  });
});

describe('astroFindsFilePath', () => {
  it.each([
    ['content/post/entry.md', true],
    ['content/%2e%2e/%2e%2e/x/entry.md', false],
    ['content/a?b/entry.md', false],
    ['content/a#b/entry.md', false],
    ['content/a%2Fb/entry.md', false],
  ])('%s round-trips through new URL(filePath, root): %s', (filePath, expected) => {
    const root = pathToFileURL(`${dirs.root}/`);
    expect(astroFindsFilePath(root, filePath, join(dirs.root, filePath))).toBe(expected);
  });
});

describe('discovery and watcher paths', () => {
  it('discovers entries without following symbolic links', () => {
    expect(DISCOVERY_OPTIONS).toEqual({ expandDirectories: false, followSymbolicLinks: false });
  });

  it.each([
    ['a file under the base', 'post/entry.md', 'post/entry.md'],
    ['the base itself', '', undefined],
    ['its parent', '..', undefined],
    ['a sibling sharing its prefix', '../content-evil/c.png', undefined],
  ])('names %s relative to the base only when strictly below it', (_, path, expected) => {
    expect(watchedPathInside(dirs.base, join(dirs.base, path))).toBe(expected);
  });

  it('reads the directories from the file: URLs of the Astro config', () => {
    const config = { root: pathToFileURL(`${dirs.root}/`), publicDir: pathToFileURL(`${dirs.publicDir}/`) };
    expect(astroDirectories(config, dirs.base)).toEqual({
      base: dirs.base,
      root: `${dirs.root}${sep}`,
      publicDir: `${dirs.publicDir}${sep}`,
    });
  });
});
