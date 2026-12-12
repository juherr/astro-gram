// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// The release workflow's gate-evidence check (scripts/release-gate-evidence-rules.ts),
// on handwritten GitHub REST responses: no network.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from '../helpers.ts';
import {
  type Api,
  type ApiResponse,
  checkGateEvidence,
  createGitHubApi,
  type EvidenceInput,
  parseEvidenceEnv,
  runGateEvidence,
} from '../../scripts/release-gate-evidence-rules.ts';

const repo = 'juherr/astro-gram';
const sha = 'a'.repeat(40);
const other = 'b'.repeat(40);
const mainSha = 'c'.repeat(40);
const tagObject = 'd'.repeat(40);
const ciId = 101;
const securityId = 202;
const pageSize = 2;

const ok = (body: unknown): ApiResponse => ({ status: 200, body: JSON.stringify(body) });

interface Run {
  id: number;
  path: string;
  event: string;
  head_branch: string;
  head_sha: string;
  status: string;
  conclusion: string | null;
  run_attempt: number;
  created_at: string;
  repository: { full_name: string };
  head_repository: { full_name: string };
}

const run = (overrides: Partial<Run> & Pick<Run, 'id' | 'path'>): Run => ({
  event: 'push',
  head_branch: 'main',
  head_sha: sha,
  status: 'completed',
  conclusion: 'success',
  run_attempt: 1,
  created_at: '2026-12-10T10:00:00Z',
  repository: { full_name: repo },
  head_repository: { full_name: repo },
  ...overrides,
});

const job = (runId: number, name: string, attempt = 1, overrides: Record<string, unknown> = {}) => ({
  id: runId * 10 + attempt,
  run_id: runId,
  run_attempt: attempt,
  head_sha: sha,
  name,
  status: 'completed',
  conclusion: 'success',
  ...overrides,
});

const runsPath = (page: number) =>
  `/repos/${repo}/actions/runs?head_sha=${sha}&event=push&branch=main&exclude_pull_requests=true&per_page=${pageSize}&page=${page}`;
const jobsPath = (runId: number, attempt: number, page = 1) =>
  `/repos/${repo}/actions/runs/${runId}/attempts/${attempt}/jobs?per_page=${pageSize}&page=${page}`;

/** A repository where the lightweight tag v0.1.0 points at `sha`, which passed both gates on main. */
function world(): Record<string, ApiResponse> {
  return {
    [`/repos/${repo}/git/ref/tags/v0.1.0`]: ok({ ref: 'refs/tags/v0.1.0', object: { type: 'commit', sha } }),
    [`/repos/${repo}/git/ref/heads/main`]: ok({ ref: 'refs/heads/main', object: { type: 'commit', sha: mainSha } }),
    [`/repos/${repo}/compare/${sha}...${mainSha}?per_page=1`]: ok({ status: 'ahead', ahead_by: 3, behind_by: 0 }),
    [runsPath(1)]: ok({
      total_count: 2,
      workflow_runs: [
        run({ id: ciId, path: '.github/workflows/ci.yml' }),
        run({ id: securityId, path: '.github/workflows/security.yml' }),
      ],
    }),
    [jobsPath(ciId, 1)]: ok({ total_count: 2, jobs: [job(ciId, 'verify'), job(ciId, 'quality-gate')] }),
    [jobsPath(securityId, 1)]: ok({ total_count: 1, jobs: [job(securityId, 'security-gate')] }),
  };
}

/** A fake transport over `responses`; an unknown path answers 404, as GitHub would. */
function fakeApi(responses: Record<string, ApiResponse>): Api & { calls: string[] } {
  const calls: string[] = [];
  const api = async (path: string): Promise<ApiResponse> => {
    calls.push(path);
    return responses[path] ?? { status: 404, body: '{"message":"Not Found"}' };
  };
  return Object.assign(api, { calls });
}

const input = (overrides: Partial<EvidenceInput> = {}): EvidenceInput => ({
  repository: repo,
  tag: 'v0.1.0',
  sha,
  headSha: sha,
  dryRun: false,
  pageSize,
  ...overrides,
});

async function check(responses: Record<string, ApiResponse>, overrides: Partial<EvidenceInput> = {}) {
  return checkGateEvidence(input(overrides), fakeApi(responses));
}

const errors = (lines: string[]) => lines.filter((line) => line.startsWith('::error'));

describe('checkGateEvidence', () => {
  it('passes and grants publication when the tagged commit passed both gates on main', async () => {
    const result = await check(world());
    expect(result).toMatchObject({ ok: true, granted: true, exitCode: 0 });
    expect(errors(result.lines)).toEqual([]);
    expect(result.lines).toContain(`ok   quality-gate: success (run ${ciId}, attempt 1)`);
    expect(result.lines).toContain(`ok   security-gate: success (run ${securityId}, attempt 1)`);
    expect(result.lines.at(-1)).toBe(`gate evidence: passed for ${sha}`);
  });

  it('fails when the tag points at another commit than the one built', async () => {
    const responses = world();
    responses[`/repos/${repo}/git/ref/tags/v0.1.0`] = ok({ object: { type: 'commit', sha: other } });
    const result = await check(responses);
    expect(result).toMatchObject({ ok: false, granted: false, exitCode: 1 });
    expect(errors(result.lines).join('\n')).toContain(`tag v0.1.0 points at ${other}, not at GITHUB_SHA ${sha}`);
  });

  it('fails when the checked-out commit is not GITHUB_SHA', async () => {
    const result = await check(world(), { headSha: other });
    expect(result).toMatchObject({ ok: false, granted: false });
    expect(errors(result.lines).join('\n')).toContain(`checked-out commit ${other} is not GITHUB_SHA ${sha}`);
  });

  it('peels an annotated tag to its commit', async () => {
    const responses = world();
    responses[`/repos/${repo}/git/ref/tags/v0.1.0`] = ok({ object: { type: 'tag', sha: tagObject } });
    responses[`/repos/${repo}/git/tags/${tagObject}`] = ok({ sha: tagObject, object: { type: 'commit', sha } });
    const result = await check(responses);
    expect(result).toMatchObject({ ok: true, granted: true });
    expect(result.lines).toContain(`ok   tag v0.1.0: annotated, points at ${sha}`);
  });

  it('fails on a tag that points at a tree rather than a commit', async () => {
    const responses = world();
    responses[`/repos/${repo}/git/ref/tags/v0.1.0`] = ok({ object: { type: 'tree', sha } });
    const result = await check(responses);
    expect(result).toMatchObject({ ok: false, granted: false });
    expect(errors(result.lines).join('\n')).toContain('tag v0.1.0 points at a tree, not at a commit');
  });

  it('fails a real run without a tag', async () => {
    const result = await check(world(), { tag: undefined });
    expect(result).toMatchObject({ ok: false, granted: false, exitCode: 1 });
    expect(errors(result.lines).join('\n')).toContain('a real publication runs from a tag');
  });

  it.each(['behind', 'diverged'])('fails when main does not contain the commit (compare: %s)', async (status) => {
    const responses = world();
    responses[`/repos/${repo}/compare/${sha}...${mainSha}?per_page=1`] = ok({ status, ahead_by: 1, behind_by: 2 });
    const result = await check(responses);
    expect(result).toMatchObject({ ok: false, granted: false });
    expect(errors(result.lines).join('\n')).toContain(`${sha} is not in the history of main (compare: ${status})`);
  });

  it('fails when compare says ahead but main is still behind the commit', async () => {
    const responses = world();
    responses[`/repos/${repo}/compare/${sha}...${mainSha}?per_page=1`] = ok({
      status: 'ahead',
      ahead_by: 3,
      behind_by: 1,
    });
    const result = await check(responses);
    expect(result).toMatchObject({ ok: false, granted: false, exitCode: 1 });
    expect(errors(result.lines).join('\n')).toContain(`${sha} is not in the history of main (compare: ahead)`);
  });

  it('accepts the head of main itself (compare: identical)', async () => {
    const responses = world();
    responses[`/repos/${repo}/compare/${sha}...${mainSha}?per_page=1`] = ok({ status: 'identical', behind_by: 0 });
    expect(await check(responses)).toMatchObject({ ok: true, granted: true });
  });

  it('fails when a workflow has no push run on main for the commit', async () => {
    const responses = world();
    responses[runsPath(1)] = ok({
      total_count: 1,
      workflow_runs: [run({ id: ciId, path: '.github/workflows/ci.yml' })],
    });
    const result = await check(responses);
    expect(result).toMatchObject({ ok: false, granted: false });
    expect(errors(result.lines).join('\n')).toContain(
      `security-gate: no push run of .github/workflows/security.yml on main for ${sha}`,
    );
  });

  it('fails when the latest attempt has no gate job', async () => {
    const responses = world();
    responses[jobsPath(ciId, 1)] = ok({ total_count: 1, jobs: [job(ciId, 'verify')] });
    const result = await check(responses);
    expect(result).toMatchObject({ ok: false, granted: false });
    expect(errors(result.lines).join('\n')).toContain(
      `quality-gate: no job named quality-gate in run ${ciId}, attempt 1`,
    );
  });

  it('fails when the latest attempt failed after an earlier successful attempt', async () => {
    const responses = world();
    responses[runsPath(1)] = ok({
      total_count: 2,
      workflow_runs: [
        run({ id: ciId, path: '.github/workflows/ci.yml', run_attempt: 2, conclusion: 'failure' }),
        run({ id: securityId, path: '.github/workflows/security.yml' }),
      ],
    });
    responses[jobsPath(ciId, 2)] = ok({
      total_count: 1,
      jobs: [job(ciId, 'quality-gate', 2, { conclusion: 'failure' })],
    });
    const fake = fakeApi(responses);
    const result = await checkGateEvidence(input(), fake);
    expect(result).toMatchObject({ ok: false, granted: false });
    expect(fake.calls).toContain(jobsPath(ciId, 2));
    expect(fake.calls).not.toContain(jobsPath(ciId, 1));
    expect(errors(result.lines).join('\n')).toContain(`quality-gate: run ${ciId}, attempt 2 is completed/failure`);
  });

  it('fails while a rerun is in progress', async () => {
    const responses = world();
    responses[runsPath(1)] = ok({
      total_count: 2,
      workflow_runs: [
        run({ id: ciId, path: '.github/workflows/ci.yml', run_attempt: 2, status: 'in_progress', conclusion: null }),
        run({ id: securityId, path: '.github/workflows/security.yml' }),
      ],
    });
    responses[jobsPath(ciId, 2)] = ok({
      total_count: 1,
      jobs: [job(ciId, 'quality-gate', 2, { status: 'in_progress', conclusion: null })],
    });
    const result = await check(responses);
    expect(result).toMatchObject({ ok: false, granted: false });
    expect(errors(result.lines).join('\n')).toContain(`quality-gate: run ${ciId}, attempt 2 is in_progress/none`);
  });

  it.each(['failure', 'cancelled', 'skipped', 'neutral', 'timed_out', 'action_required', 'stale', null])(
    'fails on a gate job concluded %j',
    async (conclusion) => {
      const responses = world();
      responses[jobsPath(ciId, 1)] = ok({ total_count: 1, jobs: [job(ciId, 'quality-gate', 1, { conclusion })] });
      const result = await check(responses);
      expect(result).toMatchObject({ ok: false, granted: false });
      expect(errors(result.lines).join('\n')).toContain(
        `quality-gate: job quality-gate is completed/${conclusion ?? 'none'} (expected completed/success)`,
      );
    },
  );

  it.each(['queued', 'in_progress', 'waiting', 'pending', 'requested'])(
    'fails on a gate job whose status is %s',
    async (status) => {
      const responses = world();
      responses[jobsPath(ciId, 1)] = ok({
        total_count: 1,
        jobs: [job(ciId, 'quality-gate', 1, { status, conclusion: null })],
      });
      expect(await check(responses)).toMatchObject({ ok: false, granted: false });
    },
  );

  it('fails on a gate job of another attempt or commit than the run it was listed for', async () => {
    const responses = world();
    responses[jobsPath(ciId, 1)] = ok({ total_count: 1, jobs: [job(ciId, 'quality-gate', 1, { head_sha: other })] });
    const result = await check(responses);
    expect(result).toMatchObject({ ok: false, granted: false });
    expect(errors(result.lines).join('\n')).toContain(`quality-gate: job quality-gate does not belong to run ${ciId}`);
  });

  it.each([
    ['another attempt', { run_attempt: 2 }],
    ['another run', { run_id: 999 }],
  ])('fails on a successful gate job of %s than the one it was listed for', async (_label, overrides) => {
    const responses = world();
    responses[jobsPath(ciId, 1)] = ok({ total_count: 1, jobs: [job(ciId, 'quality-gate', 1, overrides)] });
    const result = await check(responses);
    expect(result).toMatchObject({ ok: false, granted: false, exitCode: 1 });
    expect(errors(result.lines).join('\n')).toContain(
      `quality-gate: job quality-gate does not belong to run ${ciId}, attempt 1 for ${sha}`,
    );
  });

  it('fails on a stale success superseded by a newer failed run', async () => {
    const responses = world();
    responses[runsPath(1)] = ok({
      total_count: 3,
      workflow_runs: [
        run({ id: 300, path: '.github/workflows/ci.yml', created_at: '2026-12-11T10:00:00Z', conclusion: 'failure' }),
        run({ id: ciId, path: '.github/workflows/ci.yml', created_at: '2026-12-10T10:00:00Z' }),
      ],
    });
    responses[runsPath(2)] = ok({
      total_count: 3,
      workflow_runs: [run({ id: securityId, path: '.github/workflows/security.yml' })],
    });
    responses[jobsPath(300, 1)] = ok({
      total_count: 1,
      jobs: [job(300, 'quality-gate', 1, { conclusion: 'failure' })],
    });
    const result = await check(responses);
    expect(result).toMatchObject({ ok: false, granted: false });
    expect(errors(result.lines).join('\n')).toContain('quality-gate: run 300, attempt 1 is completed/failure');
  });

  it('breaks a creation-time tie by the higher run id', async () => {
    const responses = world();
    responses[runsPath(1)] = ok({
      total_count: 3,
      workflow_runs: [
        run({ id: 300, path: '.github/workflows/ci.yml', conclusion: 'failure' }),
        run({ id: ciId, path: '.github/workflows/ci.yml' }),
      ],
    });
    responses[runsPath(2)] = ok({
      total_count: 3,
      workflow_runs: [run({ id: securityId, path: '.github/workflows/security.yml' })],
    });
    responses[jobsPath(300, 1)] = ok({
      total_count: 1,
      jobs: [job(300, 'quality-gate', 1, { conclusion: 'failure' })],
    });
    expect(await check(responses)).toMatchObject({ ok: false, granted: false });
  });

  it('ignores pull_request runs, even successful ones', async () => {
    const responses = world();
    responses[runsPath(1)] = ok({
      total_count: 2,
      workflow_runs: [
        run({ id: ciId, path: '.github/workflows/ci.yml', event: 'pull_request' }),
        run({ id: securityId, path: '.github/workflows/security.yml' }),
      ],
    });
    const result = await check(responses);
    expect(result).toMatchObject({ ok: false, granted: false });
    expect(errors(result.lines).join('\n')).toContain(
      `quality-gate: no push run of .github/workflows/ci.yml on main for ${sha}`,
    );
  });

  it.each([
    ['another repository', { repository: { full_name: 'fork/astro-gram' } }],
    ['a head repository of a fork', { head_repository: { full_name: 'fork/astro-gram' } }],
    ['an unexpected workflow path', { path: '.github/workflows/ci-copy.yml' }],
    ['a reusable workflow path', { path: 'other/repo/.github/workflows/ci.yml@main' }],
    ['another branch', { head_branch: 'feature' }],
    ['another commit', { head_sha: other }],
  ])('ignores a run from %s', async (_label, overrides) => {
    const responses = world();
    responses[runsPath(1)] = ok({
      total_count: 2,
      workflow_runs: [
        run({ id: ciId, path: '.github/workflows/ci.yml', ...overrides }),
        run({ id: securityId, path: '.github/workflows/security.yml' }),
      ],
    });
    const result = await check(responses);
    expect(result).toMatchObject({ ok: false, granted: false });
    expect(errors(result.lines).join('\n')).toContain('quality-gate: no push run of .github/workflows/ci.yml');
  });

  it('fails on duplicate gate job names in one attempt', async () => {
    const responses = world();
    responses[jobsPath(ciId, 1)] = ok({
      total_count: 2,
      jobs: [job(ciId, 'quality-gate'), job(ciId, 'quality-gate', 1, { id: 999, conclusion: 'failure' })],
    });
    const result = await check(responses);
    expect(result).toMatchObject({ ok: false, granted: false });
    expect(errors(result.lines).join('\n')).toContain(
      `quality-gate: 2 jobs named quality-gate in run ${ciId}, attempt 1`,
    );
  });

  it('follows pagination to evidence on page 2', async () => {
    const responses = world();
    responses[runsPath(1)] = ok({
      total_count: 3,
      workflow_runs: [
        run({ id: 1, path: '.github/workflows/pages.yml' }),
        run({ id: ciId, path: '.github/workflows/ci.yml' }),
      ],
    });
    responses[runsPath(2)] = ok({
      total_count: 3,
      workflow_runs: [run({ id: securityId, path: '.github/workflows/security.yml' })],
    });
    responses[jobsPath(ciId, 1)] = ok({ total_count: 3, jobs: [job(ciId, 'verify'), job(ciId, 'e2e')] });
    responses[jobsPath(ciId, 1, 2)] = ok({ total_count: 3, jobs: [job(ciId, 'quality-gate')] });
    expect(await check(responses)).toMatchObject({ ok: true, granted: true });
  });

  it('fails on a truncated page before total_count is reached', async () => {
    const responses = world();
    responses[runsPath(1)] = ok({
      total_count: 4,
      workflow_runs: [run({ id: ciId, path: '.github/workflows/ci.yml' })],
    });
    const result = await check(responses);
    expect(result).toMatchObject({ ok: false, granted: false, exitCode: 1 });
    expect(errors(result.lines).join('\n')).toContain('truncated: 1 of 4 items after page 1');
  });

  it('fails when total_count changes between pages', async () => {
    const responses = world();
    responses[runsPath(1)] = ok({
      total_count: 3,
      workflow_runs: [
        run({ id: 1, path: '.github/workflows/pages.yml' }),
        run({ id: ciId, path: '.github/workflows/ci.yml' }),
      ],
    });
    responses[runsPath(2)] = ok({
      total_count: 4,
      workflow_runs: [run({ id: securityId, path: '.github/workflows/security.yml' })],
    });
    const result = await check(responses);
    expect(result).toMatchObject({ ok: false, granted: false });
    expect(errors(result.lines).join('\n')).toContain('total_count changed from 3 to 4');
  });

  it('fails when the list holds more runs than the API can return', async () => {
    const responses = world();
    responses[runsPath(1)] = ok({ total_count: 1001, workflow_runs: [] });
    const result = await check(responses);
    expect(result).toMatchObject({ ok: false, granted: false });
    expect(errors(result.lines).join('\n')).toContain('total_count 1001 exceeds the 1000 results the API returns');
  });

  it.each([
    ['a 500', { status: 500, body: '{"message":"Server Error"}' }, 'HTTP 500'],
    ['a 404', { status: 404, body: '{"message":"Not Found"}' }, 'HTTP 404'],
    ['invalid JSON', { status: 200, body: '{"total_count": 2,' }, 'invalid JSON'],
    ['an unexpected shape', { status: 200, body: '{"runs": []}' }, 'unexpected response'],
  ])('fails on %s from the API', async (_label, response, message) => {
    const responses = world();
    responses[runsPath(1)] = response;
    const result = await check(responses);
    expect(result).toMatchObject({ ok: false, granted: false, exitCode: 1 });
    expect(errors(result.lines).join('\n')).toContain(message);
  });

  it('fails when the transport throws', async () => {
    const api: Api = async () => {
      throw new Error('getaddrinfo ENOTFOUND api.github.com');
    };
    const result = await checkGateEvidence(input(), api);
    expect(result).toMatchObject({ ok: false, granted: false, exitCode: 1 });
    expect(errors(result.lines).join('\n')).toContain('ENOTFOUND');
  });

  describe('in a dry run', () => {
    it('reports missing evidence as warnings, exits 0 and grants nothing', async () => {
      const responses = world();
      responses[jobsPath(ciId, 1)] = ok({ total_count: 1, jobs: [job(ciId, 'verify')] });
      const result = await check(responses, { dryRun: true });
      expect(result).toMatchObject({ ok: false, granted: false, exitCode: 0 });
      expect(errors(result.lines)).toEqual([]);
      expect(result.lines).toContain(
        `::warning title=gate evidence::quality-gate: no job named quality-gate in run ${ciId}, attempt 1`,
      );
      expect(result.lines.at(-1)).toBe(`gate evidence: missing for ${sha} (dry run: reported, nothing granted)`);
    });

    it('grants nothing even when the evidence is complete', async () => {
      const result = await check(world(), { dryRun: true });
      expect(result).toMatchObject({ ok: true, granted: false, exitCode: 0 });
    });

    it('checks the built commit when dispatched from a branch', async () => {
      const result = await check(world(), { dryRun: true, tag: undefined });
      expect(result).toMatchObject({ ok: true, granted: false, exitCode: 0 });
    });

    it('reports an API error without failing', async () => {
      const responses = world();
      responses[runsPath(1)] = { status: 500, body: '' };
      expect(await check(responses, { dryRun: true })).toMatchObject({ ok: false, granted: false, exitCode: 0 });
    });
  });
});

describe('parseEvidenceEnv', () => {
  const env = {
    GITHUB_REPOSITORY: repo,
    GITHUB_REF_TYPE: 'tag',
    GITHUB_REF_NAME: 'v0.1.0',
    GITHUB_SHA: sha,
    HEAD_SHA: sha,
    DRY_RUN: 'false',
  };

  it('reads a tag push', () => {
    expect(parseEvidenceEnv(env)).toEqual({ repository: repo, tag: 'v0.1.0', sha, headSha: sha, dryRun: false });
  });

  it('reads a branch dispatch as having no tag', () => {
    const parsed = parseEvidenceEnv({ ...env, GITHUB_REF_TYPE: 'branch', GITHUB_REF_NAME: 'main', DRY_RUN: 'true' });
    expect(parsed).toEqual({ repository: repo, sha, headSha: sha, dryRun: true });
  });

  it.each([undefined, '', 'TRUE', 'yes', '1'])('treats DRY_RUN=%j as a real run', (value) => {
    expect(parseEvidenceEnv({ ...env, DRY_RUN: value })).toMatchObject({ dryRun: false });
  });

  it.each([
    ['GITHUB_REPOSITORY', 'not a repo'],
    ['GITHUB_SHA', 'abc'],
    ['HEAD_SHA', ''],
    ['GITHUB_REF_NAME', 'v1.0.0/../x'],
  ])('rejects an invalid %s', (key, value) => {
    expect(() => parseEvidenceEnv({ ...env, [key]: value })).toThrow(key);
  });
});

describe('runGateEvidence', () => {
  const env = {
    GITHUB_REPOSITORY: repo,
    GITHUB_REF_TYPE: 'tag',
    GITHUB_REF_NAME: 'v0.1.0',
    GITHUB_SHA: sha,
    HEAD_SHA: sha,
    GITHUB_TOKEN: 'tok',
    GITHUB_API_URL: 'https://api.github.com',
    DRY_RUN: 'false',
  };
  const responses = world();
  const fetchFn = async (url: string) => {
    const response =
      responses[url.replace('https://api.github.com', '').replace('per_page=100', `per_page=${pageSize}`)];
    return new Response(response?.body ?? '{}', { status: response?.status ?? 404 });
  };

  it('grants a real run whose evidence is complete', async () => {
    // Page size 100 against fixtures of two: every list fits on its first page.
    expect(await runGateEvidence(env, fetchFn)).toMatchObject({ ok: true, granted: true, exitCode: 0 });
  });

  it.each([
    ['without a token', { GITHUB_TOKEN: '' }, 'GITHUB_TOKEN'],
    ['with an invalid environment', { GITHUB_SHA: 'nope' }, 'GITHUB_SHA'],
  ])('fails a real run %s', async (_label, overrides, message) => {
    const result = await runGateEvidence({ ...env, ...overrides }, fetchFn);
    expect(result).toMatchObject({ ok: false, granted: false, exitCode: 1 });
    expect(result.lines[0]).toMatch(new RegExp(`^::error title=gate evidence::${message}`));
  });

  it('reports an invalid environment in a dry run without failing or granting', async () => {
    const result = await runGateEvidence({ ...env, DRY_RUN: 'true', GITHUB_TOKEN: '' }, fetchFn);
    expect(result).toMatchObject({ ok: false, granted: false, exitCode: 0 });
    expect(result.lines[0]).toMatch(/^::warning title=gate evidence::GITHUB_TOKEN/);
  });
});

describe('createGitHubApi', () => {
  it('sends an authenticated, versioned GET and returns the status and body', async () => {
    const seen: { url: string; init: RequestInit | undefined }[] = [];
    const fetchFn = async (url: string | URL | Request, init?: RequestInit) => {
      seen.push({ url: String(url), init });
      return new Response('{"a":1}', { status: 201 });
    };
    const api = createGitHubApi(fetchFn, { token: 'tok', apiUrl: 'https://api.github.com' });
    expect(await api('/repos/x/y')).toEqual({ status: 201, body: '{"a":1}' });
    expect(seen[0]?.url).toBe('https://api.github.com/repos/x/y');
    const headers = new Headers(seen[0]?.init?.headers);
    expect(headers.get('authorization')).toBe('Bearer tok');
    expect(headers.get('x-github-api-version')).toBe('2022-11-28');
    expect(seen[0]?.init?.redirect).toBe('error');
    expect(seen[0]?.init?.signal).toBeInstanceOf(AbortSignal);
  });

  it.each([
    ['no token', { token: '', apiUrl: 'https://api.github.com' }, 'GITHUB_TOKEN'],
    ['a plain-http API URL', { token: 'tok', apiUrl: 'http://api.github.com' }, 'GITHUB_API_URL'],
  ])('refuses %s', (_label, options, message) => {
    expect(() => createGitHubApi(fetch, options)).toThrow(message);
  });
});

// Type stripping landed unflagged in Node 22.18; the engines floor is above it.
const [major = 0, minor = 0] = process.versions.node.split('.').map(Number);
const stripsTypes = major > 22 || (major === 22 && minor >= 18);

describe.skipIf(!stripsTypes)('scripts/release-gate-evidence.ts', () => {
  const cli = join(repoRoot, 'scripts/release-gate-evidence.ts');

  /** Runs the CLI on Node with only the given environment, offline; returns its exit code, output and GITHUB_OUTPUT. */
  function runCli(env: Record<string, string>): { status: number; stdout: string; output: string } {
    const dir = mkdtempSync(join(tmpdir(), 'astro-gram-gate-evidence-'));
    const outputFile = join(dir, 'output');
    writeFileSync(outputFile, '');
    try {
      const stdout = execFileSync(process.execPath, [cli], {
        env: { PATH: process.env.PATH ?? '', GITHUB_OUTPUT: outputFile, ...env },
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      return { status: 0, stdout, output: readFileSync(outputFile, 'utf8') };
    } catch (error) {
      const { status, stdout } = error as { status: number; stdout: string };
      return { status, stdout, output: readFileSync(outputFile, 'utf8') };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  const base = {
    GITHUB_REPOSITORY: repo,
    GITHUB_REF_TYPE: 'tag',
    GITHUB_REF_NAME: 'v0.1.0',
    GITHUB_SHA: sha,
    HEAD_SHA: sha,
  };

  it('exits 1 and writes no pass in a real run it cannot check', () => {
    const result = runCli({ ...base, DRY_RUN: 'false' });
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('::error title=gate evidence::GITHUB_TOKEN is missing');
    expect(result.output).toBe('gate-evidence=none\n');
  });

  it('exits 0 and writes no pass in a dry run it cannot check', () => {
    const result = runCli({ ...base, DRY_RUN: 'true' });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('::warning title=gate evidence::GITHUB_TOKEN is missing');
    expect(result.output).toBe('gate-evidence=none\n');
  });
});
