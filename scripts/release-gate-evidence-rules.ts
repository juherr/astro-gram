// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// The rules of the release workflow's gate-evidence check, run by
// scripts/release-gate-evidence.ts in the `build` job of release.yml. The
// transport is injected, so test/unit/release-gate-evidence.test.ts runs every
// rule on handwritten GitHub REST responses, without network. Node builtins
// and global fetch only: it runs before `bun install`.
//
// A publication is granted only when the commit being released:
//
// 1. is the commit the tag points at (an annotated tag is peeled through the
//    Git database API), the one checked out, and GITHUB_SHA;
// 2. is in the history of `main` of this repository;
// 3. passed `quality-gate` (ci.yml) and `security-gate` (security.yml) on a
//    `push` run of `main` (ADR 0011): for each workflow, the latest run for
//    that commit, its latest attempt, and exactly one job named after the gate,
//    completed with `success`.
//
// It fails closed: an API error, a non-2xx answer, malformed JSON, an
// unexpected shape or an incomplete pagination fails it. In a dry run the same
// problems are reported as warnings and the exit code is 0, but nothing is
// ever granted.

import { GATES } from './quality-gate-rules.ts';

export interface ApiResponse {
  status: number;
  body: string;
}

/** GETs a path of the GitHub REST API (`/repos/…`) and returns the raw answer. */
export type Api = (path: string) => Promise<ApiResponse>;

export interface EvidenceInput {
  /** `owner/name` (GITHUB_REPOSITORY). */
  repository: string;
  /** The pushed tag (GITHUB_REF_NAME when GITHUB_REF_TYPE is `tag`); undefined for a branch dispatch. */
  tag?: string | undefined;
  /** GITHUB_SHA. */
  sha: string;
  /** `git rev-parse HEAD` of the checkout: the commit actually built. */
  headSha: string;
  dryRun: boolean;
  /** Page size of the list endpoints (max 100); tests lower it. */
  pageSize?: number;
}

export interface EvidenceResult {
  /** Every rule holds. */
  ok: boolean;
  /** Publication may proceed: `ok` in a real run. Never true in a dry run. */
  granted: boolean;
  /** 0: passed, or a dry run; 1: evidence missing or unreadable in a real run. */
  exitCode: 0 | 1;
  lines: string[];
}

/** The branch whose history and push runs carry the evidence. */
export const BRANCH = 'main';

/** The gate job each workflow must have passed, from GATES (scripts/quality-gate-rules.ts). */
export const REQUIRED_EVIDENCE = [
  { workflow: '.github/workflows/ci.yml', job: GATES.ci.check },
  { workflow: '.github/workflows/security.yml', job: GATES.security.check },
] as const;

/** "This endpoint will return up to 1,000 results for each search" when filtering by branch, event or head_sha. */
const LIST_CAP = 1000;
const MAX_TAG_DEPTH = 5;

const SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const REPOSITORY = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;
const TAG = /^[A-Za-z0-9][A-Za-z0-9._+-]*$/;

/** An answer the check cannot trust; always fails it. */
class EvidenceError extends Error {}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const str = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

async function getJson(api: Api, path: string): Promise<unknown> {
  let response: ApiResponse;
  try {
    response = await api(path);
  } catch (error) {
    throw new EvidenceError(`GET ${path}: ${(error as Error).message}`);
  }
  if (response.status < 200 || response.status > 299) {
    throw new EvidenceError(`GET ${path}: HTTP ${response.status} ${response.body.slice(0, 200)}`.trimEnd());
  }
  try {
    return JSON.parse(response.body);
  } catch (error) {
    throw new EvidenceError(`GET ${path}: invalid JSON: ${(error as Error).message}`);
  }
}

/**
 * Every item of a paginated list (`{ total_count, <key>: [...] }`). The list is
 * complete only when the items read add up to `total_count`; a short page
 * before that, a `total_count` that moves between pages or one above what the
 * API returns fails.
 */
async function listAll(api: Api, path: string, key: string, pageSize: number): Promise<unknown[]> {
  const items: unknown[] = [];
  let total: number | undefined;
  for (let page = 1; ; page++) {
    const pagePath = `${path}per_page=${pageSize}&page=${page}`;
    const body = await getJson(api, pagePath);
    const list = isRecord(body) ? body[key] : undefined;
    const count = isRecord(body) ? body.total_count : undefined;
    if (!Array.isArray(list) || typeof count !== 'number' || !Number.isInteger(count) || count < 0) {
      throw new EvidenceError(`GET ${pagePath}: unexpected response (no total_count or ${key} array)`);
    }
    if (total === undefined) total = count;
    else if (count !== total) throw new EvidenceError(`GET ${pagePath}: total_count changed from ${total} to ${count}`);
    if (total > LIST_CAP) {
      throw new EvidenceError(`GET ${pagePath}: total_count ${total} exceeds the ${LIST_CAP} results the API returns`);
    }
    items.push(...list);
    if (items.length === total) return items;
    if (items.length > total || list.length < pageSize) {
      throw new EvidenceError(`GET ${path}…: truncated: ${items.length} of ${total} items after page ${page}`);
    }
  }
}

/** The commit a ref object points at, peeling annotated tags. */
async function peelTag(api: Api, repository: string, tag: string): Promise<{ sha: string; annotated: boolean }> {
  let target = await getJson(api, `/repos/${repository}/git/ref/tags/${encodeURIComponent(tag)}`);
  let annotated = false;
  for (let depth = 0; depth <= MAX_TAG_DEPTH; depth++) {
    const object = isRecord(target) ? target.object : undefined;
    const type = isRecord(object) ? str(object.type) : undefined;
    const sha = isRecord(object) ? str(object.sha) : undefined;
    if (type === undefined || sha === undefined || !SHA.test(sha)) {
      throw new EvidenceError(`tag ${tag}: unexpected ref object`);
    }
    if (type === 'commit') return { sha, annotated };
    if (type !== 'tag') throw new EvidenceError(`tag ${tag} points at a ${type}, not at a commit`);
    annotated = true;
    target = await getJson(api, `/repos/${repository}/git/tags/${sha}`);
  }
  throw new EvidenceError(`tag ${tag}: more than ${MAX_TAG_DEPTH} nested tag objects`);
}

async function branchHead(api: Api, repository: string): Promise<string> {
  const ref = await getJson(api, `/repos/${repository}/git/ref/heads/${BRANCH}`);
  const object = isRecord(ref) ? ref.object : undefined;
  const sha = isRecord(object) ? str(object.sha) : undefined;
  if (!isRecord(object) || object.type !== 'commit' || sha === undefined || !SHA.test(sha)) {
    throw new EvidenceError(`${BRANCH}: unexpected ref object`);
  }
  return sha;
}

interface Run {
  id: number;
  attempt: number;
  created: number;
  status: string | undefined;
  conclusion: string | undefined;
}

/**
 * The runs that count as evidence for `workflow`: push runs of `main` of this
 * repository, for exactly `sha`. The query already filters, but nothing the
 * API answers is trusted: pull_request runs, runs of a fork, of another branch,
 * commit or workflow file never count. `path` is the workflow file of the run
 * (".github/workflows/licensed.yml" on actions/checkout, probed 2026-12-12);
 * anything else, a reusable `owner/repo/…@ref` path included, is ignored.
 */
function evidenceRuns(runs: unknown[], workflow: string, repository: string, sha: string): Run[] {
  const fullName = (value: unknown) => (isRecord(value) ? value.full_name : undefined);
  return runs.filter(isRecord).flatMap((run) => {
    const matches =
      run.path === workflow &&
      run.event === 'push' &&
      run.head_branch === BRANCH &&
      run.head_sha === sha &&
      fullName(run.repository) === repository &&
      fullName(run.head_repository) === repository;
    if (!matches) return [];
    const created = typeof run.created_at === 'string' ? Date.parse(run.created_at) : Number.NaN;
    if (!Number.isInteger(run.id) || !Number.isInteger(run.run_attempt) || (run.run_attempt as number) < 1) {
      throw new EvidenceError(`${workflow}: a run without a valid id or run_attempt`);
    }
    if (Number.isNaN(created)) throw new EvidenceError(`${workflow}: run ${String(run.id)} without a valid created_at`);
    return [
      {
        id: run.id as number,
        attempt: run.run_attempt as number,
        created,
        status: str(run.status),
        conclusion: str(run.conclusion),
      },
    ];
  });
}

/** The most recently created run; a tie goes to the higher id, which GitHub allocates later. */
const latest = (runs: Run[]): Run | undefined => [...runs].sort((a, b) => b.created - a.created || b.id - a.id)[0];

const outcome = (status: string | undefined, conclusion: string | undefined) =>
  `${status ?? 'none'}/${conclusion ?? 'none'}`;

async function checkWorkflow(
  api: Api,
  input: EvidenceInput,
  runs: unknown[],
  { workflow, job }: (typeof REQUIRED_EVIDENCE)[number],
  pageSize: number,
): Promise<{ problems: string[]; pass?: string }> {
  const { repository, sha } = input;
  const run = latest(evidenceRuns(runs, workflow, repository, sha));
  if (run === undefined) return { problems: [`${job}: no push run of ${workflow} on ${BRANCH} for ${sha}`] };

  const problems: string[] = [];
  const where = `run ${run.id}, attempt ${run.attempt}`;
  if (run.status !== 'completed' || run.conclusion !== 'success') {
    problems.push(`${job}: ${where} is ${outcome(run.status, run.conclusion)} (expected completed/success)`);
  }
  // The jobs of the latest attempt only: an earlier attempt's success does not count.
  const jobs = await listAll(
    api,
    `/repos/${repository}/actions/runs/${run.id}/attempts/${run.attempt}/jobs?`,
    'jobs',
    pageSize,
  );
  const named = jobs.filter(isRecord).filter((entry) => entry.name === job);
  if (named.length === 0) return { problems: [...problems, `${job}: no job named ${job} in ${where}`] };
  if (named.length > 1) return { problems: [...problems, `${job}: ${named.length} jobs named ${job} in ${where}`] };
  const [gate] = named as [Record<string, unknown>];
  if (gate.run_id !== run.id || gate.run_attempt !== run.attempt || gate.head_sha !== sha) {
    return { problems: [...problems, `${job}: job ${job} does not belong to ${where} for ${sha}`] };
  }
  const status = str(gate.status);
  const conclusion = str(gate.conclusion);
  if (status !== 'completed' || conclusion !== 'success') {
    problems.push(`${job}: job ${job} is ${outcome(status, conclusion)} (expected completed/success)`);
  }
  return problems.length === 0 ? { problems, pass: `ok   ${job}: success (${where})` } : { problems };
}

/** Checks that `input.sha` may be published, through `api`. */
export async function checkGateEvidence(input: EvidenceInput, api: Api): Promise<EvidenceResult> {
  const { repository, tag, sha, headSha, dryRun } = input;
  const pageSize = input.pageSize ?? 100;
  const problems: string[] = [];
  const passes: string[] = [];

  try {
    if (headSha !== sha) problems.push(`checked-out commit ${headSha} is not GITHUB_SHA ${sha}`);
    if (tag === undefined) {
      if (!dryRun) problems.push('a real publication runs from a tag; this run has none');
    } else {
      const peeled = await peelTag(api, repository, tag);
      if (peeled.sha !== sha) problems.push(`tag ${tag} points at ${peeled.sha}, not at GITHUB_SHA ${sha}`);
      else passes.push(`ok   tag ${tag}: ${peeled.annotated ? 'annotated' : 'lightweight'}, points at ${sha}`);
    }

    // compare/{base}...{head} "is equivalent to running `git log BASE..HEAD`"
    // (GitHub REST, "Compare two commits"): with base = sha and head = the tip
    // of main, `ahead` (main has commits sha lacks, and none the other way) or
    // `identical` means main contains sha; `behind` or `diverged` does not.
    // The tip is resolved first, so a tag named `main` cannot stand in for it.
    const head = await branchHead(api, repository);
    const comparison = await getJson(api, `/repos/${repository}/compare/${sha}...${head}?per_page=1`);
    const status = isRecord(comparison) ? str(comparison.status) : undefined;
    const behindBy = isRecord(comparison) ? comparison.behind_by : undefined;
    if ((status === 'ahead' || status === 'identical') && behindBy === 0) {
      passes.push(`ok   ${sha} is in the history of ${BRANCH} (compare: ${status})`);
    } else {
      problems.push(`${sha} is not in the history of ${BRANCH} (compare: ${status ?? 'unexpected response'})`);
    }

    const runs = await listAll(
      api,
      `/repos/${repository}/actions/runs?head_sha=${sha}&event=push&branch=${BRANCH}&exclude_pull_requests=true&`,
      'workflow_runs',
      pageSize,
    );
    for (const evidence of REQUIRED_EVIDENCE) {
      const result = await checkWorkflow(api, input, runs, evidence, pageSize);
      problems.push(...result.problems);
      if (result.pass !== undefined) passes.push(result.pass);
    }
  } catch (error) {
    if (!(error instanceof EvidenceError)) throw error;
    problems.push(error.message);
  }

  if (problems.length === 0) {
    const summary = dryRun
      ? `gate evidence: passed for ${sha} (dry run: nothing granted)`
      : `gate evidence: passed for ${sha}`;
    return { ok: true, granted: !dryRun, exitCode: 0, lines: [...passes, summary] };
  }
  const level = dryRun ? 'warning' : 'error';
  return {
    ok: false,
    granted: false,
    exitCode: dryRun ? 0 : 1,
    lines: [
      ...problems.map((problem) => `::${level} title=gate evidence::${problem}`),
      ...passes,
      dryRun
        ? `gate evidence: missing for ${sha} (dry run: reported, nothing granted)`
        : `gate evidence: missing for ${sha}`,
    ],
  };
}

/** Reads the check's input from the step environment; throws on an invalid value. */
export function parseEvidenceEnv(env: Record<string, string | undefined>): EvidenceInput {
  const read = (key: string, pattern: RegExp): string => {
    const value = env[key];
    if (value === undefined || !pattern.test(value)) throw new Error(`${key} is missing or invalid: '${value ?? ''}'`);
    return value;
  };
  const repository = read('GITHUB_REPOSITORY', REPOSITORY);
  const sha = read('GITHUB_SHA', SHA);
  const headSha = read('HEAD_SHA', SHA);
  // Only the exact string `true` makes a dry run; anything else is a real run, the strict one.
  const dryRun = env.DRY_RUN === 'true';
  const tag = env.GITHUB_REF_TYPE === 'tag' ? read('GITHUB_REF_NAME', TAG) : undefined;
  return tag === undefined ? { repository, sha, headSha, dryRun } : { repository, tag, sha, headSha, dryRun };
}

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

/**
 * Runs the check on the step environment through `fetchFn`. An invalid
 * environment fails a real run and is reported in a dry run, like missing
 * evidence; it never grants.
 */
export async function runGateEvidence(
  env: Record<string, string | undefined>,
  fetchFn: FetchFn,
): Promise<EvidenceResult> {
  const dryRun = env.DRY_RUN === 'true';
  let input: EvidenceInput;
  let api: Api;
  try {
    input = parseEvidenceEnv(env);
    api = createGitHubApi(fetchFn, { token: env.GITHUB_TOKEN, apiUrl: env.GITHUB_API_URL });
  } catch (error) {
    return {
      ok: false,
      granted: false,
      exitCode: dryRun ? 0 : 1,
      lines: [`::${dryRun ? 'warning' : 'error'} title=gate evidence::${(error as Error).message}`],
    };
  }
  return checkGateEvidence(input, api);
}

/** The real transport: an authenticated GET with a timeout, redirects refused. */
export function createGitHubApi(
  fetchFn: FetchFn,
  { token, apiUrl, timeoutMs = 30_000 }: { token: string | undefined; apiUrl: string | undefined; timeoutMs?: number },
): Api {
  if (token === undefined || token === '') throw new Error('GITHUB_TOKEN is missing');
  if (apiUrl === undefined || !apiUrl.startsWith('https://')) {
    throw new Error(`GITHUB_API_URL is missing or not https: '${apiUrl ?? ''}'`);
  }
  const base = apiUrl.replace(/\/+$/, '');
  return async (path) => {
    const response = await fetchFn(`${base}${path}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'astro-gram-release-gate-evidence',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    return { status: response.status, body: await response.text() };
  };
}
