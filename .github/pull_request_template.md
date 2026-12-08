Closes #

<!-- What changes and why. A non-trivial change needs an issue first (CONTRIBUTING.md). -->

- [ ] Linked issue, or the change is trivial (typo, small fix)
- [ ] Tests added or updated for the change
- [ ] `mise exec -- bun run verify:full` passes locally: `verify`, REUSE, ADRs, security
      self-test and browser tests, after `MISE_ENV=security mise install` and
      `bunx playwright install chromium` once (CONTRIBUTING *Quality gates*); `bun run check`
      is only the fast loop
- [ ] `CHANGELOG.md` updated if the change is user-facing (breaking changes marked)
- [ ] New files carry an SPDX header or a `REUSE.toml` entry
- [ ] No quality or security gate weakened (no skipped tests, lowered coverage floor or threshold,
      inline scanner suppression or unreviewed exception)
