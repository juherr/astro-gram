// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// Keeps the prepared ruleset for main (.github/rulesets/main.json, not
// applied while the repository cannot use rulesets) in step with the gate
// jobs and the Codecov statuses (required since they were seen on Dependabot
// pull requests; docs/branch-protection.md), and pins its protections.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GATES } from '../../scripts/quality-gate-rules.ts';
import { repoRoot } from '../helpers.ts';

interface Rule {
  type: string;
  parameters?: Record<string, unknown>;
}
interface StatusCheck {
  context: string;
  integration_id?: number;
}
interface Ruleset {
  name: string;
  target: string;
  enforcement: string;
  conditions: { ref_name: { include: string[]; exclude: string[] } };
  bypass_actors: { actor_id: number; actor_type: string; bypass_mode: string }[];
  rules: Rule[];
}

// GitHub Actions' app id: a same-named status from another app cannot
// satisfy a gate check.
const GITHUB_ACTIONS_APP_ID = 15368;
// The Codecov app's id (`gh api apps/codecov --jq .id`).
const CODECOV_APP_ID = 254;
const CODECOV_STATUSES = ['codecov/patch', 'codecov/project'];

const ruleset = JSON.parse(readFileSync(join(repoRoot, '.github/rulesets/main.json'), 'utf8')) as Ruleset;
const rule = (type: string): Rule | undefined => ruleset.rules.find((r) => r.type === type);
const requiredChecks = (): StatusCheck[] =>
  (rule('required_status_checks')?.parameters?.required_status_checks ?? []) as StatusCheck[];

describe('.github/rulesets/main.json', () => {
  it('targets the default branch and is active once imported', () => {
    expect(ruleset.target).toBe('branch');
    expect(ruleset.enforcement).toBe('active');
    expect(ruleset.conditions.ref_name.include).toEqual(['~DEFAULT_BRANCH']);
  });

  it('requires exactly the aggregate gates, as GitHub Actions checks, and the Codecov statuses', () => {
    const checks = requiredChecks();
    const gates = checks.filter((c) => !c.context.startsWith('codecov/'));
    expect(gates.map((c) => c.context).sort()).toEqual(
      Object.values(GATES)
        .map((g) => g.check)
        .sort(),
    );
    for (const check of gates) expect(check.integration_id).toBe(GITHUB_ACTIONS_APP_ID);
    expect(checks.filter((c) => c.context.startsWith('codecov/'))).toEqual(
      CODECOV_STATUSES.map((context) => ({ context, integration_id: CODECOV_APP_ID })),
    );
  });

  // A gate that passed on a stale base says nothing about the merge result;
  // the ruleset targets only main, so stacked pull requests are unaffected.
  it('requires the branch to be up to date with main before merging', () => {
    expect(rule('required_status_checks')?.parameters?.strict_required_status_checks_policy).toBe(true);
  });

  it('forbids force pushes and deleting the branch', () => {
    expect(rule('non_fast_forward')).toBeDefined();
    expect(rule('deletion')).toBeDefined();
  });

  it('requires a pull request with resolved threads, but no approval a sole maintainer cannot give', () => {
    const parameters = rule('pull_request')?.parameters;
    expect(parameters).toMatchObject({
      required_approving_review_count: 0,
      require_code_owner_review: false,
      required_review_thread_resolution: true,
      // GitHub's live value (read back from ruleset 30007383, 2026-12-20): a PUT
      // replaces every rule, so main.json must carry it or the PUT resets it.
      require_extra_approval_for_unattributed_changes: true,
      required_reviewers: [],
    });
  });

  it('lets only the repository admin role bypass, through a pull request', () => {
    expect(ruleset.bypass_actors).toEqual([{ actor_id: 5, actor_type: 'RepositoryRole', bypass_mode: 'pull_request' }]);
  });
});
