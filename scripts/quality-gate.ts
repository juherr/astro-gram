// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// The aggregate gate job of a workflow: passes only when every other job of
// the workflow succeeded (rules in scripts/quality-gate-rules.ts).
//
//   GATE_NEEDS='${{ toJSON(needs) }}' GATE_EVENT_NAME=… node scripts/quality-gate.ts <ci|security>
//
// Exits 0 when the gate passes, 1 when a job is not green, missing or
// undeclared, 2 on invalid input or usage.

import { runGate } from './quality-gate-rules.ts';

const { exitCode, lines } = runGate(process.argv[2], {
  GATE_NEEDS: process.env.GATE_NEEDS,
  GATE_EVENT_NAME: process.env.GATE_EVENT_NAME,
});
for (const line of lines) console.log(line);
process.exitCode = exitCode;
