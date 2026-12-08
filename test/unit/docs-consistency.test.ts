// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { repoRoot } from '../helpers.ts';

// The contributor and agent instructions name ADRs, scripts and banned suppressions that live
// elsewhere in the repository. These checks keep them from drifting apart.

const read = (path: string): string => readFileSync(join(repoRoot, path), 'utf-8');

const agents = read('AGENTS.md');

/** The body of a `## <title>` section, up to the next `## ` heading. */
function section(markdown: string, title: string): string {
  const start = markdown.indexOf(`\n## ${title}\n`);
  if (start === -1) throw new Error(`no "## ${title}" section`);
  const rest = markdown.slice(start + 1);
  const end = rest.indexOf('\n## ', 1);
  return end === -1 ? rest : rest.slice(0, end);
}

/** The `status` and `title` of an ADR's frontmatter. */
function adrMetadata(source: string, file: string): { status: string | undefined; title: string | undefined } {
  const frontmatter = /^---\n([\s\S]*?)\n---/.exec(source);
  if (!frontmatter?.[1]) throw new Error(`${file} has no frontmatter`);
  const { status, title } = parse(frontmatter[1]) as { status?: string; title?: string };
  return { status, title };
}

const adrDir = join(repoRoot, 'docs/adr');
const adrs = readdirSync(adrDir)
  .filter((file) => /^\d{4}-.+\.md$/.test(file))
  .sort()
  .map((file) => ({ number: file.slice(0, 4), file, ...adrMetadata(readFileSync(join(adrDir, file), 'utf-8'), file) }));
const accepted = adrs.filter((adr) => adr.status === 'accepted');

describe('docs consistency', () => {
  it('reads ADR frontmatter as YAML, whatever the quoting', () => {
    const source = "---\ntitle: 'Quoted: with a colon'\nstatus: 'accepted'\n---\n\n# Body\n";
    expect(adrMetadata(source, 'synthetic.md')).toEqual({ status: 'accepted', title: 'Quoted: with a colon' });
  });

  it('finds the ADRs and at least one accepted one', () => {
    expect(accepted.length).toBeGreaterThan(0);
  });

  it('lists in AGENTS.md exactly the ADRs whose status is accepted', () => {
    const intro = agents.slice(0, agents.indexOf('\n## '));
    const list = intro.slice(intro.indexOf('The accepted ones:'));
    const listed = [...list.matchAll(/^- (\d{4}): /gm)].map((match) => match[1]);
    expect(listed).toEqual(accepted.map((adr) => adr.number));
  });

  it('indexes every ADR in docs/adr/README.md with its frontmatter title and status', () => {
    const index = [...read('docs/adr/README.md').matchAll(/^\| \[(\d{4})\]\((.+?)\) \| (.+?) \| (\w+) \|$/gm)].map(
      ([, number, file, title, status]) => ({ number, file, status, title }),
    );
    expect(index).toEqual(adrs);
  });

  it.each(['AGENTS.md', 'CONTRIBUTING.md', '.github/pull_request_template.md'])(
    'names only package.json scripts after `bun run` in %s',
    (path) => {
      const scripts = Object.keys((JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts);
      const named = [...read(path).matchAll(/\bbun run ([\w:-]+)/g)].map((match) => match[1] ?? '');
      expect(named.length).toBeGreaterThan(0);
      expect(named.filter((name) => !scripts.includes(name))).toEqual([]);
    },
  );

  it.each([
    ['.github/pull_request_template.md', () => read('.github/pull_request_template.md')],
    ['CONTRIBUTING.md *Pull requests and review*', () => section(read('CONTRIBUTING.md'), 'Pull requests and review')],
  ])('requires verify:full, not the bare verify, before review in %s', (_, text) => {
    const instructions = text();
    expect(instructions).toContain('mise exec -- bun run verify:full');
    // `verify` alone leaves out REUSE, the ADRs, the security self-test and the browser tests.
    expect(instructions).not.toMatch(/\bbun run verify(?!:full)\b/);
  });

  it('keeps CLAUDE.md a thin import of AGENTS.md', () => {
    const claude = read('CLAUDE.md');
    expect(claude.split('\n')).toContain('@AGENTS.md');
    // Shared instructions belong in AGENTS.md: CLAUDE.md holds only short Claude-specific notes.
    expect(claude).not.toMatch(/^#{1,6} /m);
    expect(claude.trimEnd().split('\n').length).toBeLessThanOrEqual(20);
  });

  it('bans every inline scanner suppression in the rules for agents', () => {
    const rules = section(agents, 'Rules for agents');
    for (const banned of ['gitleaks:allow', 'nosemgrep', '# zizmor: ignore[', 'zizmor.yml']) {
      expect(rules, banned).toContain(banned);
    }
  });

  it.each([
    'a `rules.<id>.ignore` or `disable` entry',
    '`--no-ignores',
    '--no-config`',
    'A zizmor finding has no exception',
  ])('states the zizmor contract in the rules for agents: %s', (element) => {
    // Markdown wraps lines anywhere, inside code spans too.
    expect(section(agents, 'Rules for agents').replace(/\s+/g, ' ')).toContain(element);
  });

  it('runs every zizmor of security:workflows with --no-ignores and --no-config', () => {
    const script = (JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts[
      'security:workflows'
    ];
    const runs = [...(script ?? '').matchAll(/\bzizmor((?: --[\w-]+)*) \.github\/workflows/g)].map((m) => m[1] ?? '');
    expect(runs.length).toBeGreaterThan(0);
    for (const flags of runs) {
      expect(flags.split(' ')).toEqual(expect.arrayContaining(['--no-ignores', '--no-config']));
    }
  });
});
