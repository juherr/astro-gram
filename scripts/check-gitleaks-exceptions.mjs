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
// committed token then goes unreported. It holds no exception either, so
// .gitleaksignore fingerprints are the only exception place. Gitleaks
// 8.30.1 honours each of these, so each is refused:
//
// - any allowlist, global (`[allowlist]`, `[[allowlists]]`) or per rule
//   (`[rules.allowlist]`, `[[rules.allowlists]]`), whatever its keys:
//   paths, regexes, stopwords, commits all silence findings;
// - `[extend] disabledRules`, which turns a rule off everywhere;
// - `[extend] path` or `url`, which stand in for the default base;
// - a `[[rules]]` entry whose id is not prefixed `astro-gram-`: one with
//   the id of a default rule (`github-pat`) replaces that rule, so an
//   added rule cannot collide with an upstream id.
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

import { REFERENCE, REFERENCE_FORMS } from './exception-reference.mjs';

const MAX_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;
const FINGERPRINT = /^[0-9a-f]{40}:.+:[A-Za-z0-9_.-]+:\d+$/;
const RULE_PREFIX = 'astro-gram-';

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
  const extend = parsed.extend ?? {};
  if ('disabledRules' in extend) {
    problems.push(`${configPath}: [extend] disabledRules turns rules off everywhere; ${instead}`);
  }
  for (const key of ['path', 'url']) {
    if (key in extend) {
      problems.push(
        `${configPath}: [extend] ${key} replaces the default rules with another base; keep useDefault = true`,
      );
    }
  }
  // Any allowlist, whatever its keys (paths, regexes, stopwords, commits…),
  // global or per rule, in the 8.25+ `allowlists` array or the older
  // single `allowlist` table.
  if ('allowlist' in parsed) {
    problems.push(`${configPath}: [allowlist] silences findings; ${instead}`);
  }
  if ('allowlists' in parsed) {
    problems.push(`${configPath}: [[allowlists]] silences findings; ${instead}`);
  }
  for (const rule of parsed.rules ?? []) {
    const id = typeof rule?.id === 'string' ? rule.id : '(no id)';
    // A rule with the id of a default rule replaces it (its regex, keywords,
    // entropy, allowlists), so an added rule gets an id of its own.
    if (!id.startsWith(RULE_PREFIX)) {
      problems.push(
        `${configPath}: rule ${id}: an added rule's id must start with ${RULE_PREFIX} (a default rule id would replace that rule)`,
      );
    }
    if ('allowlist' in (rule ?? {})) {
      problems.push(`${configPath}: rule ${id}: [rules.allowlist] silences findings; ${instead}`);
    }
    if ('allowlists' in (rule ?? {})) {
      problems.push(`${configPath}: rule ${id}: [[rules.allowlists]] silences findings; ${instead}`);
    }
  }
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
      problems.push(`${where}: ${line}: missing ref (${REFERENCE_FORMS})`);
    } else if (!REFERENCE.test(block.ref)) {
      problems.push(`${where}: ${line}: ref ${block.ref} is not ${REFERENCE_FORMS}`);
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
