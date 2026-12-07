---
title: "Publish to npm with provenance from an isolated job"
description: "release.yml builds, verifies and packs with read access only, then publishes that exact tarball with npm provenance from a job that checks nothing out and runs no repository or dependency code."
type: adr
category: release
tags:
  - release
  - npm
  - provenance
  - supply-chain
status: accepted
created: 2026-12-07
updated: 2026-12-07
author: Julien Herr
project: astro-gram
technologies:
  - github-actions
  - npm
audience:
  - maintainers
  - contributors
related:
  - 0004-ship-sources-without-build-step.md
  - 0005-gpl-with-output-exception-and-mit-stylesheets.md
---

# ADR-0006: Publish to npm with provenance from an isolated job

## Status

Accepted

## Context

### Background and Problem Statement

The first public release (#11) publishes astro-gram to npm. A publication job holds the
credentials that can publish the package: the `id-token: write` permission (OIDC trusted
publishing and the provenance statement) and, for the 0.1.0 bootstrap, the `NPM_TOKEN` secret.

### Current Limitations

1. **Dependency code next to credentials**: in the first version of the workflow, `bun install`
   and `bun run verify` ran in the job holding `id-token: write`, "so a compromised dependency
   could have minted the OIDC publish token" (commit `fb3abb6`, PR #62).

## Decision Drivers

### Primary Decision Drivers

1. **No dependency or repository code where the credentials are**: the `publish` job "runs no
   dependency or repository code" (`release.yml` header).
2. **Provenance**: `publishConfig.provenance` (`8d8a6d3`, #59) and `--provenance` on publish.

### Secondary Decision Drivers

1. **Maintainer decides each publication**: tag push, `npm` environment with a required
   reviewer, and a dry-run rehearsal that holds no credential (README *Releasing*).

## Considered Options

### Option 1: Separate build and publish jobs

**Description**: `build` (contents: read) installs, verifies, checks the tag against
`package.json` and the publication lock, packs and uploads the tarball; `publish` (npm
environment, `id-token: write`) downloads it and runs
`npm publish <tarball> --ignore-scripts --provenance --access public`.

**Technical Characteristics**:
- `publish` checks nothing out and takes Node 26 from `actions/setup-node`, not `mise.toml`.
- `rehearse` runs `npm publish --dry-run` on the same tarball without any credential.

**Advantages**:
- The published tarball is exactly the one verified and packed by `build`.

**Disadvantages**:
- Not recorded in the repository.

**Risk Assessment**:
- Not recorded in the repository.

### Option 2: One job that installs, verifies and publishes

**Description**: the first version of `release.yml` in PR #62.

**Technical Characteristics**:
- Dependencies installed and run in the job holding `id-token: write`.

**Advantages**:
- Not recorded in the repository.

**Disadvantages**:
- A compromised dependency could mint the OIDC publish token (`fb3abb6`).

**Disqualifying Factor**: replaced in the same pull request, before merge.

**Risk Assessment**:
- Not recorded in the repository.

## Decision

`.github/workflows/release.yml` publishes to npm with provenance from a `publish` job isolated
from the build: it runs no repository or dependency code and publishes the tarball `build`
uploaded. A real publication runs only from a `vX.Y.Z` tag that matches `package.json`, and is
refused while `package.json` says `"private": true`.

This ADR records the workflow as merged; it does not change it.

## Consequences

### Positive

1. **Smaller blast radius**: credentials never coexist with installed dependencies.

### Negative

1. **Repository settings are outside the workflow**: "The workflow does not check them: without
   them, anyone who can push a `v*` tag publishes" (README *Releasing*).

### Neutral

1. **Provenance needs a public repository**: npm does not generate provenance from a private one
   (README *Releasing*).

## Decision Outcome

Merged in `fb3abb6` (#62, 2026-12-07), with the package metadata of `8d8a6d3` (#59). Nothing has
been published yet.

Open points, each awaiting the maintainer and none decided here:

- the repository settings required before the first publication: public repository, a tag
  ruleset restricting `v*` tags, the `npm` environment's required reviewer and tag-only
  deployments (README *Releasing*);
- the publication lock: `"private": true` stays until the licensing checklist of #11 is ticked;
- after 0.1.0, configuring the trusted publisher on npmjs.com, then deleting `NPM_TOKEN` and
  revoking the token, so that OIDC is the only path. Until then the bootstrap token is a
  fallback.

## Related Decisions

- [ADR-0004: Ship TypeScript and Astro sources without a build step](0004-ship-sources-without-build-step.md) - what the tarball holds.
- [ADR-0005: License under GPL-3.0-or-later with an output exception and MIT stylesheets](0005-gpl-with-output-exception-and-mit-stylesheets.md) - the #11 licensing gate behind the publication lock.

## Links

- [README *Releasing*](../../README.md#releasing) - procedure and required settings.
- [`.github/workflows/release.yml`](../../.github/workflows/release.yml) - the workflow.
- [PR #62](https://github.com/juherr/astro-gram/pull/62) and [#59](https://github.com/juherr/astro-gram/pull/59) - workflow and package metadata.

## More Information

- **Date:** 2026-12-07 (commit `fb3abb6`, "ci(release): add an npm publish workflow with
  provenance (#62)").
- **Source:** `release.yml`, README *Releasing*, `package.json` `publishConfig`.
- **Related ADRs:** ADR-0004, ADR-0005.

## Audit

### 2026-12-07

**Status:** Pending

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| Job isolation as described | `.github/workflows/release.yml` | `build`, `rehearse`, `publish` | matches |
| Repository settings, trusted publisher | GitHub and npm settings | - | not checkable from the repository |

**Summary:** The workflow matches the decision; the settings it depends on are not verified here.

**Action Required:** Check the repository and npm settings before the first publication.
