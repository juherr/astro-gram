// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// Runs the `run:` script of release.yml's `github-release` job, as written,
// with bash and a fake `gh` on PATH, on each state the GitHub release of the
// tag can be in: absent, partial, complete, or inconsistent with what was
// built (its notes or an asset's digest). It must create once, complete only
// the release it would have created, and refuse anything else before
// uploading. Needs bash, jq and sha256sum, as the runner has.

import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { repoRoot } from '../helpers.ts';

interface Step {
  name?: string;
  run?: string;
}
const workflow = parse(readFileSync(join(repoRoot, '.github/workflows/release.yml'), 'utf8')) as {
  jobs: Record<string, { steps: Step[] }>;
};
const script = workflow.jobs['github-release']?.steps.find(
  (step) => step.name === 'Create or complete the GitHub release',
)?.run;

const TAG = 'v1.0.0';
const TARBALL = 'astro-gram-1.0.0.tgz';
const NOTES = '1.0.0 is a release.\n\n### Package\n\n- SHA-256: `…`\n';
const sha256 = (text: string) => `sha256:${createHash('sha256').update(text).digest('hex')}`;

// Answers `gh api` from release.json (or a 404, or a 500), and logs every other call.
const FAKE_GH = `#!/usr/bin/env bash
if [ "$1" = api ]; then
  if [ -n "$FAKE_GH_ERROR" ]; then echo "$FAKE_GH_ERROR" >&2; exit 1; fi
  if [ -f "$FAKE_GH_DIR/release.json" ]; then cat "$FAKE_GH_DIR/release.json"; exit 0; fi
  echo 'gh: Not Found (HTTP 404)' >&2; exit 1
fi
printf '%s\\n' "$*" >> "$FAKE_GH_DIR/calls.log"
`;

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'astro-gram-github-release-'));
  mkdirSync(join(dir, 'bin'));
  mkdirSync(join(dir, 'dist'));
  mkdirSync(join(dir, 'release/assets'), { recursive: true });
  writeFileSync(join(dir, 'bin/gh'), FAKE_GH);
  chmodSync(join(dir, 'bin/gh'), 0o755);
  writeFileSync(join(dir, 'dist', TARBALL), 'tarball bytes');
  writeFileSync(join(dir, 'release/notes.md'), NOTES);
  writeFileSync(join(dir, 'release/assets', `${TARBALL}.sha256`), 'sha file\n');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function existing(body: string, assets: Record<string, string | null>): void {
  const list = Object.entries(assets).map(([name, digest]) => ({ name, digest }));
  writeFileSync(join(dir, 'bin/release.json'), JSON.stringify({ tag_name: TAG, body, assets: list }));
}

function run(env: Record<string, string> = {}) {
  const result = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script ?? 'exit 99'], {
    cwd: dir,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${join(dir, 'bin')}:${process.env.PATH ?? ''}`,
      FAKE_GH_DIR: join(dir, 'bin'),
      GH_REPO: 'juherr/astro-gram',
      TAG,
      TARBALL,
      ...env,
    },
  });
  const log = join(dir, 'bin/calls.log');
  const calls = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [];
  return { status: result.status, output: `${result.stdout}${result.stderr}`, calls };
}

describe("github-release's run script", () => {
  it('is found in release.yml', () => {
    expect(script).toContain('gh release create');
    expect(execFileSync('jq', ['--version'], { encoding: 'utf8' })).toMatch(/^jq-/);
  });

  it('creates the release, with every asset and the notes, when the tag has none', () => {
    const { status, calls } = run();
    expect(status).toBe(0);
    expect(calls).toEqual([
      `release create ${TAG} release/assets/${TARBALL} release/assets/${TARBALL}.sha256 --verify-tag --title astro-gram 1.0.0 --notes-file release/notes.md`,
    ]);
  });

  it('uploads only the missing assets of the release it would have created', () => {
    existing(NOTES.replaceAll('\n', '\r\n'), { [TARBALL]: sha256('tarball bytes') });
    const { status, calls, output } = run();
    expect(status, output).toBe(0);
    expect(calls).toEqual([`release upload ${TAG} release/assets/${TARBALL}.sha256`]);
  });

  it('changes nothing when the release is already complete', () => {
    existing(`${NOTES}\n\n`, { [TARBALL]: sha256('tarball bytes'), [`${TARBALL}.sha256`]: sha256('sha file\n') });
    const { status, calls, output } = run();
    expect(status, output).toBe(0);
    expect(calls).toEqual([]);
    expect(output).toContain('already complete');
  });

  it('refuses a release whose notes differ, before uploading anything', () => {
    existing('Notes written by hand.', {});
    const { status, calls, output } = run();
    expect(status).toBe(1);
    expect(calls).toEqual([]);
    expect(output).toContain(`The notes of the existing ${TAG} release differ`);
  });

  it('refuses an asset with another digest, even when another is missing, before uploading anything', () => {
    existing(NOTES, { [`${TARBALL}.sha256`]: sha256('another file') });
    const { status, calls, output } = run();
    expect(status).toBe(1);
    expect(calls).toEqual([]);
    expect(output).toContain(`${TARBALL}.sha256 is attached to ${TAG} with digest`);
  });

  it('refuses an attached asset without a digest', () => {
    existing(NOTES, { [TARBALL]: null });
    const { status, calls, output } = run();
    expect(status).toBe(1);
    expect(calls).toEqual([]);
    expect(output).toContain('with digest none');
  });

  it('stops on an API error other than a 404, without creating', () => {
    const { status, calls, output } = run({ FAKE_GH_ERROR: 'gh: Server Error (HTTP 500)' });
    expect(status).toBe(1);
    expect(calls).toEqual([]);
    expect(output).toContain('HTTP 500');
  });
});
