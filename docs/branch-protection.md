# Branch protection for `main`

This page records how `main` is meant to be protected, why that protection is not active yet,
and how to activate it. The checks themselves are described in CONTRIBUTING's *Quality gates*
section; why they are aggregated this way is in
[ADR-0011](adr/0011-consolidated-ci-quality-gates.md).

## Current state

Checked on 2026-12-07 (issue #93):

- The repository is private, on a user account without GitHub Pro. The rulesets API and the
  branch protection API both answer **403**, "Upgrade to GitHub Pro or make this repository
  public". Private vulnerability reporting answers 404.
- No repository setting was changed: no ruleset, no branch protection, no visibility change.
- Nothing blocks a merge into `main` today: `quality-gate` and `security-gate` report on every
  pull request, but no rule requires them. Until the ruleset is active, the maintainer checks
  them by hand before merging.
- [`.github/CODEOWNERS`](../.github/CODEOWNERS) requests the maintainer's review on sensitive
  paths. It enforces nothing on its own: no rule requires code-owner review (see *Review* below).

## The prepared ruleset

[`.github/rulesets/main.json`](../.github/rulesets/main.json) is the ruleset to import, in the
format of the REST API (`POST /repos/{owner}/{repo}/rulesets`) and of the *Import a ruleset*
button. `test/unit/ruleset.test.ts` keeps it in step with the workflows and `codecov.yml`.

| Rule | Value | Why |
|---|---|---|
| Target | the default branch (`~DEFAULT_BRANCH`) | `main` |
| `deletion`, `non_fast_forward` | on | `main` cannot be deleted or force-pushed |
| `pull_request` | on, 0 approvals, code-owner review not required, conversations resolved | every change goes through a pull request; a sole maintainer cannot approve their own |
| Required checks | `quality-gate`, `security-gate` (GitHub Actions, app id 15368); `codecov/patch`, `codecov/project` (Codecov, app id 254) | the two aggregate gates, and the coverage thresholds no job can read |
| Up-to-date branch (`strict`) | off | stacked pull requests and a sole maintainer: strict mode forces a rebase after every merge below |
| Bypass | the repository admin role (actor id 5), `pull_request` mode only | an admin may merge a pull request past a stuck check (a Codecov outage, an Actions billing stop), never push to `main` directly |
| Merge methods | merge, squash, rebase | the three enabled in the repository settings |

Pinning each check to its app (`integration_id`) keeps a status of the same name from another
app from satisfying it.

### Review

With 0 required approvals and `require_code_owner_review: false`, CODEOWNERS only requests a
review. A sole maintainer cannot approve their own pull request, so requiring code-owner review
would block every pull request the maintainer opens. Once a second maintainer exists, turning
on `require_code_owner_review` makes CODEOWNERS binding; that change goes through a pull request
to `main.json`.

## Codecov, Dependabot and fork pull requests

Whether `codecov/patch` and `codecov/project` can be required depends on every kind of pull
request getting them. Sources: `codecov/codecov-action` at the pinned commit
`303a32d7a59b442fa8d48b6a1cc6825c09c847a5` (v7.1.1), its `action.yml`, `dist/codecov.sh` and
`README.md`.

- **The upload fails the job.** `fail_ci_if_error: true` in the `verify` job sets
  `CC_FAIL_ON_ERROR`, and `codecov.sh` exits 1 on a failed download, signature or checksum
  check, or a refused upload. Codecov being unavailable already fails `verify`, hence
  `quality-gate`. Requiring the statuses adds the `codecov.yml` thresholds (patch 90 %, project
  −1 %), which `quality-gate` cannot see.
- **Dependabot** pull requests are same-repository branches, but get Dependabot secrets, not
  Actions secrets. The action's README: "users will need to ensure that it has access to the
  Codecov token for PRs from Dependabot … add your `CODECOV_TOKEN` as a Dependabot Secret".
  `CODECOV_TOKEN` is set as a Dependabot secret (`gh secret list --app dependabot`,
  2026-12-07), so their upload works.
- **Fork** pull requests get no secret. The action detects a fork (`head.repo.full_name` differs
  from the repository) and then uploads without a token. Its README: "Tokenless uploading is
  unsupported. However, PRs made from forks to the upstream public repos will support tokenless
  (e.g. contributors to OSS projects do not need the upstream repo's Codecov token)". On a
  public repository, fork pull requests should therefore get both statuses. This is unverified
  until the repository is public; while it is private, fork pull requests are not a real case.
- No `pull_request_target` workflow is used, and none is needed.
- **Residual risk**: a status that never arrives after a successful upload blocks the merge;
  the admin bypass resolves it.

The ruleset can only be activated once the repository is public, which is when the tokenless
fork path applies. Hence the Codecov contexts are in `main.json`, subject to step 3 below.

## Activation at the public switch

1. Make the repository public (issue #11 tracks the release prerequisites).
2. Check that the latest `main` commit shows `quality-gate`, `security-gate`, `codecov/patch`
   and `codecov/project` as successful (`gh pr checks` on a pull request, or the commit's
   checks page).
3. Open one pull request from a fork and wait for one Dependabot pull request. Both must get
   `codecov/patch` and `codecov/project`. If one does not, remove the two Codecov contexts from
   `main.json` in a pull request that says why, and keep everything else; do not lower a
   threshold or relax `fail_ci_if_error` instead.
4. Import the ruleset: *Settings > Rules > Rulesets > New ruleset > Import a ruleset*, with
   `.github/rulesets/main.json`, or
   `gh api -X POST repos/juherr/astro-gram/rulesets --input .github/rulesets/main.json`.
5. In the imported ruleset, confirm what rests on a precedent rather than on documentation (see
   below): the bypass actor shows as *Repository admin*, and the Codecov checks show the Codecov
   app. Fix `main.json` if they do not.
6. Open a pull request with a deliberately failing check (a lint error, for one) and check that
   merging is blocked, then close it.
7. Update *Current state* above, and CONTRIBUTING's matrix if anything changed.

## Open items to confirm

- **Admin role actor id 5** and **Codecov app id 254** come from the live ruleset of another
  repository of the same owner, not from GitHub's or Codecov's documentation. Step 5 confirms
  them.
- **Bypass in `pull_request` mode only** (proposed), against `always`, which would also allow
  direct pushes to `main`. A maintainer decision.
- **Pages `build` stays advisory** (proposed). It runs only on pull requests whose base is
  `main`, so it never runs on a stacked pull request's head, and a retargeted pull request gets
  no new run until the next push: a required `build` would be missing. Its name is also the same
  as the release workflow's `build`. It is the only build under the `/astro-gram/` base path,
  which CI's `e2e` does not test; making it count means adding a base-path build to CI, or
  removing its branch filter and giving it a distinct job id.
