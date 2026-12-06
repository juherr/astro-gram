// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { defineConfig, devices } from '@playwright/test';

// Browser tests run against the built example site: `npm run test:e2e`
// builds it, then Playwright serves `examples/basic/dist` with `astro preview`.
// The port differs from `astro dev`'s 4321 so both can run side by side.
const port = 4322;
const baseURL = `http://localhost:${port}`;

export default defineConfig({
  testDir: 'test/e2e',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // A test that only passes on its retry still fails the CI run, so a
  // flaky test shows up instead of hiding behind the retry.
  failOnFlakyTests: !!process.env.CI,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    // `--ignore-lock` keeps the server in the foreground: Astro otherwise
    // detaches it when it detects a coding agent, and Playwright reads the
    // exit as a failed start.
    command: `npm run preview --workspace examples/basic -- --port ${port} --ignore-lock`,
    url: baseURL,
    // Never test a server left over from an earlier build: a server
    // already on the port makes the run fail instead.
    reuseExistingServer: false,
  },
});
