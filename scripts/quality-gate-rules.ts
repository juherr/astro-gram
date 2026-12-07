// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// The rules of the aggregate CI gates (`quality-gate` in ci.yml,
// `security-gate` in security.yml), run by scripts/quality-gate.ts. Pure
// logic, no side effect: test/unit/quality-gate.test.ts tests it, and
// test/unit/quality-gate-workflows.test.ts keeps GATES in step with the
// workflows' `needs:`.
//
// The gate fails closed: anything it cannot read as an explicit `success`
// of every declared job (a failure, a cancellation, an unexpected skip, a
// missing job or result, an undeclared job, malformed input) fails it.

/** What a conditional rule may depend on, from the gate job's environment. */
export interface GateContext {
  /** `github.event_name` (GATE_EVENT_NAME). */
  eventName?: string;
}

/**
 * A job the gate aggregates. Without `requiredWhen` it is mandatory. With it,
 * the job must succeed when the rule returns true, and may also be skipped
 * when it returns false; failing or cancelled, it fails the gate either way.
 */
export interface GateRule {
  job: string;
  requiredWhen?: (context: GateContext) => boolean;
}

export interface GateConfig {
  /** The check-run name of the gate job, which is its job id. */
  check: string;
  jobs: readonly GateRule[];
}

export interface GateResult {
  ok: boolean;
  /** 0: passes; 1: a job is not green, missing or undeclared; 2: invalid input or usage. */
  exitCode: 0 | 1 | 2;
  lines: string[];
}

/**
 * One entry per workflow. Every job of the workflow other than the gate is
 * declared here, and none is conditional: never make a job conditional to
 * let a failure through, since a skip the rule allows passes the gate.
 */
export const GATES = {
  ci: {
    check: 'quality-gate',
    jobs: [
      { job: 'verify' },
      { job: 'e2e' },
      { job: 'reuse' },
      { job: 'adr' },
      { job: 'engines-floor' },
      { job: 'dependencies-floor' },
    ],
  },
  security: {
    check: 'security-gate',
    jobs: [{ job: 'workflows' }, { job: 'dependencies' }, { job: 'secrets' }, { job: 'sast' }, { job: 'self-test' }],
  },
} as const satisfies Record<string, GateConfig>;

export type GateName = keyof typeof GATES;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function invalid(check: string, message: string): GateResult {
  return { ok: false, exitCode: 2, lines: [`::error title=${check}::${message}`, `${check}: failed (invalid input)`] };
}

/** The `result` of one entry of the `needs` context, or undefined when it has none. */
function resultOf(entry: unknown): string | undefined {
  return isRecord(entry) && typeof entry.result === 'string' ? entry.result : undefined;
}

/**
 * Evaluates `needsJson` (the gate job's `toJSON(needs)`) against `gate`.
 * `workflow` only names the gate in messages.
 */
export function evaluateGate(
  needsJson: string | undefined,
  gate: GateConfig,
  context: GateContext,
  workflow: string,
): GateResult {
  const { check } = gate;
  if (needsJson === undefined || needsJson.trim() === '') return invalid(check, 'GATE_NEEDS is missing or empty');
  let needs: unknown;
  try {
    needs = JSON.parse(needsJson);
  } catch (error) {
    return invalid(check, `GATE_NEEDS is not valid JSON: ${(error as Error).message}`);
  }
  if (!isRecord(needs) || Object.keys(needs).length === 0) return invalid(check, 'GATE_NEEDS holds no job result');

  const problems: string[] = [];
  const passes: string[] = [];
  for (const { job, requiredWhen } of gate.jobs) {
    if (!Object.hasOwn(needs, job)) {
      problems.push(`${job}: missing from needs (add it to the gate job's needs:)`);
      continue;
    }
    const result = resultOf(needs[job]);
    let applies = true;
    if (requiredWhen) {
      if (context.eventName === undefined || context.eventName === '') {
        problems.push(`${job}: cannot decide whether it applies: GATE_EVENT_NAME is not set`);
        continue;
      }
      applies = requiredWhen(context);
    }
    if (result === 'success') passes.push(`ok   ${job}: success`);
    else if (!applies && result === 'skipped') passes.push(`ok   ${job}: skipped (does not apply)`);
    else problems.push(`${job}: ${result ?? 'no result'} (expected ${applies ? 'success' : 'success or skipped'})`);
  }

  const declared = new Set(gate.jobs.map(({ job }) => job));
  const undeclared = Object.keys(needs).filter((job) => !declared.has(job));
  for (const job of undeclared) problems.push(`${job}: in needs but not declared in the ${workflow} gate`);

  const total = gate.jobs.length + undeclared.length;
  if (problems.length === 0) return { ok: true, exitCode: 0, lines: [...passes, `${check}: passed (${total} jobs)`] };
  return {
    ok: false,
    exitCode: 1,
    lines: [
      ...problems.map((problem) => `::error title=${check}::${problem}`),
      ...passes,
      `${check}: failed (${problems.length} of ${total} jobs)`,
    ],
  };
}

/** Runs the gate named by the CLI argument on the CLI environment. */
export function runGate(
  workflow: string | undefined,
  env: { GATE_NEEDS?: string | undefined; GATE_EVENT_NAME?: string | undefined },
): GateResult {
  if (workflow !== 'ci' && workflow !== 'security') {
    return { ok: false, exitCode: 2, lines: [`::error::unknown gate '${workflow ?? ''}' (expected ci or security)`] };
  }
  const eventName = env.GATE_EVENT_NAME === '' ? undefined : env.GATE_EVENT_NAME;
  return evaluateGate(env.GATE_NEEDS, GATES[workflow], eventName === undefined ? {} : { eventName }, workflow);
}
