// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// The hostile concurrent writer of the race scenario: flips `<root>/sub` between the real
// directory and a link to `../outside/sub` until it is killed. Run by run.ts in a child process.

import { renameSync, symlinkSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2];
if (!root) throw new Error('usage: node swapper.ts <root>');
const sub = join(root, 'sub');
const hold = join(root, 'sub.hold');
for (;;) {
  renameSync(sub, hold);
  symlinkSync('../outside/sub', sub);
  unlinkSync(sub);
  renameSync(hold, sub);
}
