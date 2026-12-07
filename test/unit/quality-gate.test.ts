// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { evaluateGate, GATES, runGate, type GateConfig } from '../../scripts/quality-gate-rules.ts';
import { repoRoot } from '../helpers.ts';

/** Two mandatory jobs, shaped like a real gate. */
const mandatory: GateConfig = { check: 'test-gate', jobs: [{ job: 'build' }, { job: 'lint' }] };

/** A mandatory job and one that only applies to pull requests. */
const conditional: GateConfig = {
  check: 'test-gate',
  jobs: [{ job: 'build' }, { job: 'preview', requiredWhen: (context) => context.eventName === 'pull_request' }],
};

const needs = (results: Record<string, string>): string =>
  JSON.stringify(Object.fromEntries(Object.entries(results).map(([job, result]) => [job, { result, outputs: {} }])));

describe('evaluateGate', () => {
  it('passes when every mandatory job succeeded', () => {
    const result = evaluateGate(needs({ build: 'success', lint: 'success' }), mandatory, {}, 'test');
    expect(result).toMatchObject({ ok: true, exitCode: 0 });
    expect(result.lines).toEqual(['ok   build: success', 'ok   lint: success', 'test-gate: passed (2 jobs)']);
  });

  it('fails on one failed job and names it', () => {
    const result = evaluateGate(needs({ build: 'success', lint: 'failure' }), mandatory, {}, 'test');
    expect(result).toMatchObject({ ok: false, exitCode: 1 });
    expect(result.lines).toContain('::error title=test-gate::lint: failure (expected success)');
    expect(result.lines.at(-1)).toBe('test-gate: failed (1 of 2 jobs)');
  });

  it('fails on one cancelled job', () => {
    const result = evaluateGate(needs({ build: 'cancelled', lint: 'success' }), mandatory, {}, 'test');
    expect(result).toMatchObject({ ok: false, exitCode: 1 });
    expect(result.lines).toContain('::error title=test-gate::build: cancelled (expected success)');
  });

  it('fails on an unexpected skip of a mandatory job', () => {
    const result = evaluateGate(needs({ build: 'success', lint: 'skipped' }), mandatory, {}, 'test');
    expect(result).toMatchObject({ ok: false, exitCode: 1 });
    expect(result.lines).toContain('::error title=test-gate::lint: skipped (expected success)');
  });

  it('fails when a mandatory job is missing from needs', () => {
    const result = evaluateGate(needs({ build: 'success' }), mandatory, {}, 'test');
    expect(result).toMatchObject({ ok: false, exitCode: 1 });
    expect(result.lines).toContain(
      "::error title=test-gate::lint: missing from needs (add it to the gate job's needs:)",
    );
  });

  it('passes a conditional job skipped where its rule says it does not apply', () => {
    const result = evaluateGate(
      needs({ build: 'success', preview: 'skipped' }),
      conditional,
      { eventName: 'push' },
      'test',
    );
    expect(result).toMatchObject({ ok: true, exitCode: 0 });
    expect(result.lines).toContain('ok   preview: skipped (does not apply)');
  });

  it('fails a conditional job skipped where its rule says it applies', () => {
    const result = evaluateGate(
      needs({ build: 'success', preview: 'skipped' }),
      conditional,
      { eventName: 'pull_request' },
      'test',
    );
    expect(result).toMatchObject({ ok: false, exitCode: 1 });
    expect(result.lines).toContain('::error title=test-gate::preview: skipped (expected success)');
  });

  it('fails a conditional job that failed while it does not apply', () => {
    const result = evaluateGate(
      needs({ build: 'success', preview: 'failure' }),
      conditional,
      { eventName: 'push' },
      'test',
    );
    expect(result).toMatchObject({ ok: false, exitCode: 1 });
    expect(result.lines).toContain('::error title=test-gate::preview: failure (expected success or skipped)');
  });

  it('fails a conditional rule whose input is not set', () => {
    const result = evaluateGate(needs({ build: 'success', preview: 'skipped' }), conditional, {}, 'test');
    expect(result).toMatchObject({ ok: false, exitCode: 1 });
    expect(result.lines).toContain(
      '::error title=test-gate::preview: cannot decide whether it applies: GATE_EVENT_NAME is not set',
    );
  });

  it.each([
    [undefined, 'GATE_NEEDS is missing or empty'],
    ['', 'GATE_NEEDS is missing or empty'],
    ['not json', 'GATE_NEEDS is not valid JSON: '],
    ['null', 'GATE_NEEDS holds no job result'],
    ['[]', 'GATE_NEEDS holds no job result'],
    ['"success"', 'GATE_NEEDS holds no job result'],
    ['{}', 'GATE_NEEDS holds no job result'],
  ])('fails on malformed or empty needs %j', (input, message) => {
    const result = evaluateGate(input, mandatory, {}, 'test');
    expect(result).toMatchObject({ ok: false, exitCode: 2 });
    expect(result.lines.some((line) => line.startsWith(`::error title=test-gate::${message}`))).toBe(true);
    expect(result.lines.at(-1)).toBe('test-gate: failed (invalid input)');
  });

  it.each([
    ['{"build":{"result":"success"},"lint":{}}', 'lint: no result (expected success)'],
    ['{"build":{"result":"success"},"lint":null}', 'lint: no result (expected success)'],
    ['{"build":{"result":"success"},"lint":{"result":"neutral"}}', 'lint: neutral (expected success)'],
  ])('fails on a missing or unknown result in %s', (input, message) => {
    const result = evaluateGate(input, mandatory, {}, 'test');
    expect(result).toMatchObject({ ok: false, exitCode: 1 });
    expect(result.lines).toContain(`::error title=test-gate::${message}`);
  });

  it('fails on a job in needs that no rule declares', () => {
    const result = evaluateGate(needs({ build: 'success', lint: 'success', docs: 'success' }), mandatory, {}, 'test');
    expect(result).toMatchObject({ ok: false, exitCode: 1 });
    expect(result.lines).toContain('::error title=test-gate::docs: in needs but not declared in the test gate');
    expect(result.lines.at(-1)).toBe('test-gate: failed (1 of 3 jobs)');
  });
});

describe('GATES', () => {
  it('declares no conditional job: every aggregated job is mandatory', () => {
    for (const gate of Object.values(GATES)) {
      for (const rule of gate.jobs) expect(rule).not.toHaveProperty('requiredWhen');
    }
  });
});

describe('runGate', () => {
  it.each([[undefined], [''], ['release']])('fails on an unknown or missing gate %j', (workflow) => {
    const result = runGate(workflow, { GATE_NEEDS: '{"verify":{"result":"success"}}' });
    expect(result).toMatchObject({ ok: false, exitCode: 2 });
    expect(result.lines).toEqual([`::error::unknown gate '${workflow ?? ''}' (expected ci or security)`]);
  });

  it('evaluates the named gate with its own check name', () => {
    const allGreen = Object.fromEntries(GATES.security.jobs.map(({ job }) => [job, 'success']));
    expect(runGate('security', { GATE_NEEDS: needs(allGreen) }).lines.at(-1)).toBe('security-gate: passed (5 jobs)');
  });
});

// Type stripping landed unflagged in Node 22.18; the engines floor is above it.
const [major = 0, minor = 0] = process.versions.node.split('.').map(Number);
const stripsTypes = major > 22 || (major === 22 && minor >= 18);

describe.skipIf(!stripsTypes)('scripts/quality-gate.ts', () => {
  const cli = join(repoRoot, 'scripts/quality-gate.ts');
  const ciNeeds = (failing?: string): string =>
    needs(Object.fromEntries(GATES.ci.jobs.map(({ job }) => [job, job === failing ? 'failure' : 'success'])));

  /** Runs the CLI on Node with only the given environment; returns its exit code and output. */
  function run(args: string[], env: Record<string, string>): { status: number; stdout: string } {
    try {
      const stdout = execFileSync(process.execPath, [cli, ...args], {
        env: { PATH: process.env.PATH ?? '', ...env },
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      return { status: 0, stdout };
    } catch (error) {
      const { status, stdout } = error as { status: number; stdout: string };
      return { status, stdout };
    }
  }

  it('exits 0 when every job succeeded', () => {
    const { status, stdout } = run(['ci'], { GATE_NEEDS: ciNeeds(), GATE_EVENT_NAME: 'pull_request' });
    expect(status).toBe(0);
    expect(stdout).toContain('quality-gate: passed (6 jobs)');
  });

  it('exits 1 when a job failed', () => {
    const { status, stdout } = run(['ci'], { GATE_NEEDS: ciNeeds('e2e'), GATE_EVENT_NAME: 'pull_request' });
    expect(status).toBe(1);
    expect(stdout).toContain('::error title=quality-gate::e2e: failure (expected success)');
  });

  it('exits 2 on malformed needs', () => {
    expect(run(['ci'], { GATE_NEEDS: '{not json' }).status).toBe(2);
  });

  it('exits 2 without a gate argument', () => {
    expect(run([], { GATE_NEEDS: ciNeeds() }).status).toBe(2);
  });
});
