// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// The release gate-evidence check: the commit being released is the tagged
// one, is on main, and passed quality-gate and security-gate there (rules in
// scripts/release-gate-evidence-rules.ts).
//
//   HEAD_SHA="$(git rev-parse HEAD)" GITHUB_TOKEN=… DRY_RUN=… node scripts/release-gate-evidence.ts
//
// Also reads GITHUB_REPOSITORY, GITHUB_REF_TYPE, GITHUB_REF_NAME, GITHUB_SHA
// and GITHUB_API_URL, which GitHub Actions sets. Writes `gate-evidence=pass`
// to GITHUB_OUTPUT only when a real run passes, `gate-evidence=none`
// otherwise. Exits 1 when a real run lacks the evidence, 0 otherwise (a dry
// run only reports).

import { appendFileSync } from 'node:fs';
import { runGateEvidence } from './release-gate-evidence-rules.ts';

const { exitCode, granted, lines } = await runGateEvidence(process.env, fetch);
for (const line of lines) console.log(line);
const output = process.env.GITHUB_OUTPUT;
if (output !== undefined && output !== '') appendFileSync(output, `gate-evidence=${granted ? 'pass' : 'none'}\n`);
process.exitCode = exitCode;
