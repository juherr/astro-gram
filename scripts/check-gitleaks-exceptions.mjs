// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// Checks the Gitleaks exceptions of a repository against the policy of
// CONTRIBUTING.md, before `security:secrets` scans it. Gitleaks 8.30.1 reads
// both files from the scanned work tree. Run with Bun, which parses TOML
// without a dependency:
//
//   bun scripts/check-gitleaks-exceptions.mjs [<repository>]
//
// .gitleaks.toml, if present, must keep the default rules
// (`[extend] useDefault = true`): a config without it replaces them, and a
// committed token then goes unreported. It holds no exception either: path
// allowlists (`[allowlist]`, `[[allowlists]]`, global or per rule) silence
// whole files and `[extend] disabledRules` whole rules, so
// .gitleaksignore fingerprints are the only exception place.
//
// .gitleaksignore, if present, holds one finding per line, as the
// fingerprint Gitleaks prints for a Git scan, each preceded by a comment
// block that documents it:
//
//   # reason: why this is not a live secret, or why it stays
//   # ref: #123 (an issue or pull request; or its GitHub URL, /issues/<n> or /pull/<n>)
//   # review: 2026-03-01 (a date, today or at most 90 days ahead)
//   0123…cdef:path/to/file:github-pat:12
//
// `review: permanent` stands for no review date; the reason must then say
// why the exception never needs one. Consecutive fingerprints share the
// block above them; a blank line ends a block. The fingerprint must name
// its commit: Gitleaks also honours `<file>:<rule>:<line>`, which silences
// the finding in every commit.

/* global Bun */

import { join } from 'node:path';

const MAX_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;
const FINGERPRINT = /^[0-9a-f]{40}:.+:[A-Za-z0-9_.-]+:\d+$/;
const REFERENCE = /^(#\d+|https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/(pull|issues)\/\d+)$/;

const repository = process.argv[2] ?? '.';
const problems = [];

const configPath = join(repository, '.gitleaks.toml');
const config = Bun.file(configPath);
if (await config.exists()) {
  const parsed = Bun.TOML.parse(await config.text());
  if (parsed.extend?.useDefault !== true) {
    problems.push(`${configPath}: must set [extend] useDefault = true to keep the default rules`);
  }
  const instead = 'add a documented .gitleaksignore fingerprint instead';
  if ('disabledRules' in (parsed.extend ?? {})) {
    problems.push(`${configPath}: [extend] disabledRules turns rules off everywhere; ${instead}`);
  }
  // Path allowlists, global or per rule, in the 8.25+ `allowlists` array or
  // the older single `allowlist` table.
  const pathAllowlists = (owner, label) => {
    if (owner?.allowlist?.paths) {
      problems.push(`${configPath}: ${label}[allowlist] paths exclude whole files; ${instead}`);
    }
    for (const allowlist of owner?.allowlists ?? []) {
      if (allowlist?.paths) {
        problems.push(`${configPath}: ${label}[[allowlists]] paths exclude whole files; ${instead}`);
      }
    }
  };
  pathAllowlists(parsed, '');
  for (const rule of parsed.rules ?? []) pathAllowlists(rule, `rule ${rule?.id ?? '(no id)'}: `);
}

const ignorePath = join(repository, '.gitleaksignore');
const ignore = Bun.file(ignorePath);
let exceptions = 0;
if (await ignore.exists()) {
  const today = Date.parse(new Date().toISOString().slice(0, 10));
  let block = {};
  for (const [index, raw] of (await ignore.text()).split('\n').entries()) {
    const line = raw.trim();
    const where = `${ignorePath}:${index + 1}`;
    if (!line) {
      block = {};
      continue;
    }
    const comment = /^#\s*(\w+):\s*(.*)$/.exec(line);
    if (line.startsWith('#')) {
      if (comment) block[comment[1].toLowerCase()] = comment[2].trim();
      continue;
    }
    exceptions += 1;
    if (!FINGERPRINT.test(line)) {
      problems.push(`${where}: ${line}: not a <commit>:<file>:<rule>:<line> fingerprint`);
    }
    if (!block.reason) problems.push(`${where}: ${line}: missing reason`);
    if (!block.ref) {
      problems.push(`${where}: ${line}: missing ref (#<n>, or a GitHub issue or pull request URL)`);
    } else if (!REFERENCE.test(block.ref)) {
      problems.push(`${where}: ${line}: ref ${block.ref} is not #<n>, or a GitHub issue or pull request URL`);
    }
    const review = block.review;
    if (!review) {
      problems.push(`${where}: ${line}: missing review (a date at most ${MAX_DAYS} days ahead, or permanent)`);
    } else if (review !== 'permanent') {
      const date = /^\d{4}-\d{2}-\d{2}$/.test(review) ? Date.parse(review) : Number.NaN;
      if (Number.isNaN(date)) {
        problems.push(`${where}: ${line}: review ${review} is not a YYYY-MM-DD date`);
      } else if (date < today) {
        problems.push(`${where}: ${line}: review date ${review} is past, review it or remove it`);
      } else if (date - today > MAX_DAYS * DAY_MS) {
        problems.push(`${where}: ${line}: review date ${review} is more than ${MAX_DAYS} days ahead`);
      }
    }
  }
}

if (problems.length > 0) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}
console.log(`${repository}: ${exceptions} Gitleaks exception(s), policy respected`);
