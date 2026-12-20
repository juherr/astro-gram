// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// Pins how release.yml wires the gate-evidence check
// (scripts/release-gate-evidence.ts): it runs in `build` before any
// dependency code, with read-only permissions, and `publish` refuses to start
// unless `build` reported a real pass. Also pins `github-release` (#85): real
// runs only, after `publish`, the only job with contents: write, and no
// checkout.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { repoRoot } from '../helpers.ts';

interface Step {
  id?: string;
  with?: Record<string, unknown>;
  name?: string;
  uses?: string;
  run?: string;
  if?: string;
  'continue-on-error'?: unknown;
  env?: Record<string, unknown>;
}
interface Job {
  if?: string;
  'continue-on-error'?: unknown;
  needs?: string | string[];
  permissions?: Record<string, string>;
  outputs?: Record<string, string>;
  env?: Record<string, unknown>;
  steps: Step[];
}
interface Workflow {
  env?: Record<string, unknown>;
  jobs: Record<string, Job>;
}

const workflow = parse(readFileSync(join(repoRoot, '.github/workflows/release.yml'), 'utf8')) as Workflow;
const {
  build,
  rehearse,
  publish,
  'github-release': githubRelease,
} = workflow.jobs as Record<'build' | 'rehearse' | 'publish' | 'github-release', Job>;
const evidenceIndex = build.steps.findIndex((step) => step.id === 'gate-evidence');
const evidence = build.steps[evidenceIndex];

describe('the gate-evidence step of build', () => {
  it('runs the evidence script on the checked-out commit, unconditionally', () => {
    expect(evidence).toBeDefined();
    expect(evidence?.run?.trim()).toBe('HEAD_SHA="$(git rev-parse HEAD)" node scripts/release-gate-evidence.ts');
    expect(evidence?.if).toBeUndefined();
    // DRY_RUN reaches it from the workflow env, computed from the event.
    expect(workflow.env?.DRY_RUN).toBe("${{ github.event_name == 'workflow_dispatch' && inputs.dry-run }}");
  });

  it('fails build when it fails: no continue-on-error on the step or the job', () => {
    expect(evidence).toBeDefined();
    expect(evidence).not.toHaveProperty('continue-on-error');
    expect(build).not.toHaveProperty('continue-on-error');
  });

  it('gets the read-only token on this step only', () => {
    expect(evidence?.env).toEqual({ GITHUB_TOKEN: '${{ github.token }}' });
    expect(build.env ?? {}).not.toHaveProperty('GITHUB_TOKEN');
  });

  it('runs before any dependency is installed and before the tarball is packed', () => {
    const install = build.steps.findIndex((step) => step.run?.includes('bun install'));
    const pack = build.steps.findIndex((step) => step.id === 'pack');
    expect(evidenceIndex).toBeGreaterThan(-1);
    expect(evidenceIndex).toBeLessThan(install);
    expect(evidenceIndex).toBeLessThan(pack);
  });

  it('is exported as a job output', () => {
    expect(build.outputs?.['gate-evidence']).toBe('${{ steps.gate-evidence.outputs.gate-evidence }}');
  });

  it('only adds actions: read to the permissions of build', () => {
    expect(build.permissions).toEqual({ contents: 'read', actions: 'read' });
    expect(rehearse.permissions).toEqual({ contents: 'read' });
    expect(publish.permissions).toEqual({ contents: 'read', 'id-token': 'write' });
  });
});

describe('publish', () => {
  it('needs build, and only build, so it waits for the evidence and reads its output', () => {
    expect([publish.needs].flat()).toEqual(['build']);
    expect(publish).not.toHaveProperty('continue-on-error');
  });

  it('first refuses to start unless build reported a real pass', () => {
    const [first] = publish.steps;
    expect(first?.env).toEqual({ GATE_EVIDENCE: '${{ needs.build.outputs.gate-evidence }}' });
    expect(first?.if).toBeUndefined();
    expect(first?.run).toMatch(/if \[ "\$GATE_EVIDENCE" != pass \]; then[\s\S]*exit 1/);
  });

  it('keeps its condition: real runs only, the exact negation of rehearse', () => {
    expect(publish.if).toBe("${{ !(github.event_name == 'workflow_dispatch' && inputs.dry-run) }}");
    expect(rehearse.if).toBe("github.event_name == 'workflow_dispatch' && inputs.dry-run");
  });
});

describe('github-release', () => {
  it('runs on real runs only, after publish succeeded', () => {
    expect(githubRelease.if).toBe(publish.if);
    expect([githubRelease.needs].flat()).toEqual(['build', 'publish']);
    expect(githubRelease).not.toHaveProperty('continue-on-error');
  });

  it('is the only job with contents: write, and holds nothing else', () => {
    expect(githubRelease.permissions).toEqual({ contents: 'write' });
    for (const [name, job] of Object.entries(workflow.jobs)) {
      if (name !== 'github-release') expect(job.permissions?.contents).toBe('read');
    }
  });

  it('checks nothing out and runs no action but the artifact downloads', () => {
    const actions = githubRelease.steps.flatMap((step) => (step.uses === undefined ? [] : [step.uses.split('@')[0]]));
    expect(actions).toEqual(['actions/download-artifact', 'actions/download-artifact']);
    expect(githubRelease.steps.map((step) => step.with?.name).filter(Boolean)).toEqual([
      'npm-package',
      'github-release',
    ]);
  });

  it('attaches the tarball build uploaded, which publish sent to npm', () => {
    expect(githubRelease.env?.TARBALL).toBe('${{ needs.build.outputs.tarball }}');
    const run = githubRelease.steps.at(-1)?.run ?? '';
    expect(run).toContain('cp "dist/$TARBALL" release/assets/');
    expect(run).toContain('gh release create "$TAG" release/assets/* --verify-tag');
    // Idempotent: an existing release is completed, and a differing asset fails.
    expect(run).toMatch(/grep -q 'HTTP 404' error\.txt/);
    // Conflicts are checked on every asset before the one upload.
    expect(run.indexOf('exit 1')).toBeLessThan(run.indexOf('gh release upload'));
    expect(run).toContain('gh release upload "$TAG" "${missing[@]}"');
    expect(run).not.toContain('--clobber');
  });

  it('gets its notes from build, which writes them in every run', () => {
    const notes = build.steps.findIndex((step) => step.run?.includes('scripts/release-notes.ts'));
    const pack = build.steps.findIndex((step) => step.id === 'pack');
    expect(notes).toBeGreaterThan(pack);
    expect(build.steps[notes]?.if).toBeUndefined();
    const upload = build.steps.find((step) => step.with?.name === 'github-release');
    expect(upload?.with?.path).toBe('dist/release/');
  });

  it('attaches the SBOM build writes next to the other assets, in every run', () => {
    const notes = build.steps.findIndex((step) => step.run?.includes('scripts/release-notes.ts'));
    const sbom = build.steps.findIndex((step) => step.run?.includes('scripts/release-sbom.ts'));
    const upload = build.steps.findIndex((step) => step.with?.name === 'github-release');
    expect(sbom).toBeGreaterThan(notes);
    expect(sbom).toBeLessThan(upload);
    expect(build.steps[sbom]?.if).toBeUndefined();
    expect(build.steps[sbom]?.run).toBe('node scripts/release-sbom.ts --npm "dist/$TARBALL" dist/release/assets');
  });
});
