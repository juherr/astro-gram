// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// Keeps the aggregate gate jobs of ci.yml and security.yml in step with the
// workflows they aggregate and with GATES (scripts/quality-gate-rules.ts),
// and pins what makes them fail closed.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { GATES, type GateName } from '../../scripts/quality-gate-rules.ts';
import { repoRoot } from '../helpers.ts';

interface Step {
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
  env?: Record<string, unknown>;
}
interface Job {
  name?: string;
  needs?: string | string[];
  if?: string;
  permissions?: unknown;
  steps?: Step[];
}
interface Workflow {
  on: Record<string, Record<string, unknown> | null>;
  jobs: Record<string, Job>;
}

const workflowsDir = join(repoRoot, '.github/workflows');
const readWorkflow = (file: string): Workflow => parse(readFileSync(join(workflowsDir, file), 'utf8')) as Workflow;

const gates: [GateName, string][] = [
  ['ci', 'ci.yml'],
  ['security', 'security.yml'],
];

describe.each(gates)('the %s gate job (%s)', (gateName, file) => {
  const workflow = readWorkflow(file);
  const { check, jobs: rules } = GATES[gateName];
  const gate = workflow.jobs[check];

  it('exists and runs even after a failure or a cancellation', () => {
    expect(gate).toBeDefined();
    // `always()`: a gate skipped by `success()` or `!cancelled()` would
    // count as passed for a required check.
    expect(gate?.if).toBe('always()');
  });

  it('needs every other job of the workflow, as GATES declares', () => {
    const others = Object.keys(workflow.jobs).filter((job) => job !== check);
    const needs = [gate?.needs ?? []].flat();
    expect([...needs].sort()).toEqual([...others].sort());
    expect([...needs].sort()).toEqual(rules.map(({ job }) => job).sort());
  });

  it('only reads the repository', () => {
    expect(gate?.permissions).toEqual({ contents: 'read' });
    const checkout = gate?.steps?.find((step) => step.uses?.startsWith('actions/checkout@'));
    expect(checkout?.with?.['persist-credentials']).toBe(false);
  });

  it('runs the gate script on the needs context passed through env', () => {
    const run = gate?.steps?.find((step) => step.run !== undefined);
    expect(run?.run?.trim()).toBe(`node scripts/quality-gate.ts ${gateName}`);
    expect(run?.env?.GATE_NEEDS).toBe('${{ toJSON(needs) }}');
    expect(run?.env?.GATE_EVENT_NAME).toBe('${{ github.event_name }}');
  });

  it('puts no expression in a run: script and no name: on a job', () => {
    for (const [id, job] of Object.entries(workflow.jobs)) {
      // The check-run name is the job id only while the job has no name:.
      expect(job.name, id).toBeUndefined();
      for (const step of job.steps ?? []) expect(step.run ?? '', id).not.toContain('${{');
    }
  });

  it('reports on every pull request and every push', () => {
    expect(workflow.on).toHaveProperty('pull_request');
    expect(workflow.on.pull_request ?? {}).not.toHaveProperty('paths');
    expect(workflow.on.pull_request ?? {}).not.toHaveProperty('branches');
    expect(workflow.on.push ?? {}).not.toHaveProperty('paths');
  });
});

/**
 * Jobs and steps carrying `continue-on-error`, whatever its value: `true`, an
 * expression, even `false`. Such a step lets a failed control end in a
 * `success` job, which the gates then trust.
 */
function continueOnErrorSites(workflow: Workflow): string[] {
  return Object.entries(workflow.jobs).flatMap(([id, job]) => [
    ...('continue-on-error' in job ? [id] : []),
    ...(job.steps ?? []).flatMap((step, index) => ('continue-on-error' in step ? [`${id} step ${index + 1}`] : [])),
  ]);
}

describe('continue-on-error', () => {
  it('is found at job and step level, with any value', () => {
    const workflow = parse(
      [
        'on: push',
        'jobs:',
        '  a:',
        '    continue-on-error: ${{ matrix.experimental }}',
        '    steps: [{ run: "true" }, { run: "false", continue-on-error: true }]',
        '  b:',
        '    steps: [{ run: "true", continue-on-error: false }]',
        '  c:',
        '    steps: [{ run: "true" }]',
      ].join('\n'),
    ) as Workflow;
    expect(continueOnErrorSites(workflow)).toEqual(['a', 'a step 2', 'b step 1']);
  });

  it.each(readdirSync(workflowsDir).filter((name) => /\.ya?ml$/.test(name)))(
    'appears nowhere in %s, so no failed control can pass as a success',
    (file) => {
      expect(continueOnErrorSites(readWorkflow(file))).toEqual([]);
    },
  );
});

describe('the gate check names', () => {
  it('belong to no job of another workflow', () => {
    const own = new Set(gates.map(([, file]) => file));
    const names = Object.values(GATES).map(({ check }) => check);
    for (const file of readdirSync(workflowsDir).filter((name) => /\.ya?ml$/.test(name) && !own.has(name))) {
      const jobs = Object.keys(readWorkflow(file).jobs);
      for (const name of names) expect(jobs, file).not.toContain(name);
    }
    expect(Object.keys(readWorkflow('ci.yml').jobs)).not.toContain(GATES.security.check);
    expect(Object.keys(readWorkflow('security.yml').jobs)).not.toContain(GATES.ci.check);
  });
});
