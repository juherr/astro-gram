// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// Checks the vulnerability exceptions of an OSV-Scanner config against the
// policy of CONTRIBUTING.md: an exception names one advisory (`id`), says
// why (`reason`), names the issue or pull request that tracks it (`Ref:`
// in the reason: #<n>, or a GitHub issue or pull request URL, as a Gitleaks
// `# ref:`) and expires (`effectiveUntil`, a TOML date at most 90 days
// ahead). Run with Bun, which parses TOML without a dependency:
//
//   bun scripts/check-osv-exceptions.mjs [osv-scanner.toml]

/* global Bun */

import { REFERENCE, REFERENCE_FORMS } from './exception-reference.mjs';

const MAX_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

const path = process.argv[2] ?? 'osv-scanner.toml';
const config = Bun.TOML.parse(await Bun.file(path).text());
const problems = [];

// Only advisory-scoped exceptions: `PackageOverrides` can ignore a whole
// package, with no advisory and no expiry.
for (const key of Object.keys(config)) {
  if (key !== 'IgnoredVulns') {
    problems.push(`${key}: only [[IgnoredVulns]] entries are allowed`);
  }
}

const today = Date.parse(new Date().toISOString().slice(0, 10));
const entries = config.IgnoredVulns ?? [];
for (const [index, entry] of entries.entries()) {
  const label = typeof entry.id === 'string' && entry.id ? entry.id : `entry ${index + 1}`;
  if (typeof entry.id !== 'string' || !entry.id.trim()) {
    problems.push(`${label}: missing id`);
  }
  if (typeof entry.reason !== 'string' || !entry.reason.trim()) {
    problems.push(`${label}: missing reason`);
  } else {
    const references = [...entry.reason.matchAll(/\bRef:\s*(\S*)/g)].map((match) => match[1]);
    if (references.length === 0) {
      problems.push(`${label}: reason has no Ref: (${REFERENCE_FORMS})`);
    }
    for (const reference of references) {
      if (!REFERENCE.test(reference)) {
        problems.push(`${label}: Ref: ${reference} is not ${REFERENCE_FORMS}`);
      }
    }
  }
  if ('ignoreUntil' in entry) {
    problems.push(`${label}: ignoreUntil is deprecated, use effectiveUntil`);
  }
  // Bun parses a TOML date as an object (Temporal); a quoted string is
  // not a date for OSV-Scanner.
  const until = entry.effectiveUntil;
  if (until === undefined || typeof until !== 'object') {
    problems.push(`${label}: missing effectiveUntil (a TOML date, at most ${MAX_DAYS} days ahead)`);
    continue;
  }
  const expiry = Date.parse(String(until).slice(0, 10));
  if (Number.isNaN(expiry)) {
    problems.push(`${label}: effectiveUntil ${String(until)} is not a date`);
  } else if (expiry < today) {
    problems.push(`${label}: expired on ${String(until)}, remove it or renew it`);
  } else if (expiry - today > MAX_DAYS * DAY_MS) {
    problems.push(`${label}: effectiveUntil ${String(until)} is more than ${MAX_DAYS} days ahead`);
  }
}

if (problems.length > 0) {
  for (const problem of problems) console.error(`${path}: ${problem}`);
  process.exit(1);
}
console.log(`${path}: ${entries.length} exception(s), policy respected`);
