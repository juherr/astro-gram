# Branch protection for `main`

This page records how `main` is meant to be protected, why that protection is not active yet,
and how to activate it. The checks themselves are described in CONTRIBUTING's *Quality gates*
section; why they are aggregated this way is in
[ADR-0011](adr/0011-consolidated-ci-quality-gates.md).

## Current state

Checked on 2026-12-20 (#149):

- The repository is public since 2026-12-19. `main.json` is imported as the `main` ruleset
  (id 30007383) and the `release-tags` ruleset (id 30008464) reserves `v*` tags; a forced-failure
  pull request (#208) showed both gates red and the merge blocked.
- `codecov/patch` and `codecov/project` are required since #149's ruleset update, once applied
  to ruleset 30007383; seen on Dependabot pull requests #203 and #205, not yet on a fork pull
  request (step 3 below).
- [`.github/CODEOWNERS`](../.github/CODEOWNERS) requests the maintainer's review on sensitive
  paths. It enforces nothing on its own: no rule requires code-owner review (see *Review* below).
- Before 2026-12-19 (issue #93): the repository was private on GitHub Free, the rulesets and
  branch protection APIs answered 403, and nothing blocked a merge.

## The prepared ruleset

[`.github/rulesets/main.json`](../.github/rulesets/main.json) is the `main` ruleset, in the
format of the REST API and of the *Import a ruleset* button: imported once
(`POST /repos/{owner}/{repo}/rulesets`, ruleset 30007383), then applied after each change with
`PUT /repos/{owner}/{repo}/rulesets/30007383` and read back. `test/unit/ruleset.test.ts` keeps it in step with the workflows.

| Rule | Value | Why |
|---|---|---|
| Target | the default branch (`~DEFAULT_BRANCH`) | `main` |
| `deletion`, `non_fast_forward` | on | `main` cannot be deleted or force-pushed |
| `pull_request` | on, 0 approvals, code-owner review not required, conversations resolved | every change goes through a pull request; a sole maintainer cannot approve their own |
| Required checks | `quality-gate`, `security-gate` (GitHub Actions, app id 15368); `codecov/patch`, `codecov/project` (Codecov app, id 254) | the two aggregate gates, and the `codecov.yml` thresholds they cannot see; the Codecov statuses were added once seen on Dependabot pull requests (#203, #205); the fork path is checked on the first external contribution (step 3 below) |
| Up-to-date branch (`strict`) | on | the gates must have passed on the tree that lands on `main`, not on a stale base. Only `main` is targeted, so pull requests stacked on another branch are unaffected; the cost is a branch update and a new CI run before each merge into `main`. A merge queue would remove that wait, but GitHub offers it only "in any public repository owned by an organization, or in private repositories owned by organizations using GitHub Enterprise Cloud" (github/docs, `data/reusables/gated-features/merge-queue.md`, 2026-12-07), and this repository is user-owned |
| Bypass | the repository admin role (actor id 5, unverified: see *Open items*), `pull_request` mode only | an admin may merge a pull request past a stuck check (a Codecov outage, an Actions billing stop), never push to `main` directly |
| Merge methods | merge, squash, rebase | the three enabled in the repository settings |

Pinning each check to its app (`integration_id`) keeps a status of the same name from another
app from satisfying it.

### Review

With 0 required approvals and `require_code_owner_review: false`, CODEOWNERS only requests a
review. A sole maintainer cannot approve their own pull request, so requiring code-owner review
would block every pull request the maintainer opens. Once a second maintainer exists, turning
on `require_code_owner_review` makes CODEOWNERS binding; that change goes through a pull request
to `main.json`.

### Releases

The ruleset guards what lands on `main`; the release workflow guards what leaves it. Its `build`
job runs `scripts/release-gate-evidence.ts` first and fails unless the tagged commit is in the
history of `main` and the latest `push` run of `main` for that commit, in its latest attempt,
passed `quality-gate` and `security-gate` (README *Releasing*). The check needs
`actions: read` on the job token, and no setting of the repository. When the tagged commit
carries the reviewed `release.yml` of `main`, this holds while the ruleset is not active, and
after it is: a pull request merged through the admin bypass past a stuck check is refused by
the release workflow until both gates pass on the push run of `main`.

The check does not stop a release on its own. A tag push runs the `release.yml` of the tagged
commit, so a `v*` tag on a commit outside `main`, whose workflow drops or edits the check,
skips it. The boundary is the settings README *Releasing* requires before the first
publication: a tag ruleset that restricts the creation of `v*` tags to the maintainer, and the
maintainer as required reviewer of the `npm` environment, who approves each `publish` job.
Neither exists yet: on 2026-12-12 the repository had no environment
(`GET /repos/{owner}/{repo}/environments` answered `total_count: 0`) and the rulesets API
answered 403, as in *Current state*.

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
  public repository, fork pull requests should therefore get both statuses. This is still
  unverified (2026-12-20): no fork pull request has been opened yet.
- No `pull_request_target` workflow is used, and none is needed.
- **Residual risk**: a status that never arrives after a successful upload blocks the merge.
  The admin bypass is kept for verified infrastructure failures (a Codecov outage, with both
  gates green on the head); a fork path that does not report goes through the rollback of
  step 3, not the bypass.

The Codecov contexts are in `main.json` since #149 (2026-12-20), on the Dependabot evidence
(#203, #205); a fork pull request is still to be seen reporting them (step 3 below).

## Activation at the public switch

1. Make the repository public (issue #11 tracks the release prerequisites).
2. Check that the latest `main` commit shows `quality-gate`, `security-gate`, `codecov/patch`
   and `codecov/project` as successful (`gh pr checks` on a pull request, or the commit's
   checks page).
3. Open one pull request from a fork and wait for one Dependabot pull request. Once both have
   been seen reporting `codecov/patch` and `codecov/project`, add the two contexts to
   `main.json`'s required checks, as
   `{ "context": "codecov/patch", "integration_id": 254 }` and
   `{ "context": "codecov/project", "integration_id": 254 }` (254 is the Codecov app,
   `gh api apps/codecov --jq .id`), in a pull request that links both runs and updates
   `test/unit/ruleset.test.ts`. If one does not report them, leave them out and say why in
   *Current state*; do not lower a threshold or relax `fail_ci_if_error` instead.
   Done on 2026-12-20 (#149) with the Dependabot evidence only (#203, #205): the maintainer
   chose not to wait for a fork pull request. The first external contribution is that check.
   If it does not get both statuses, the bypass is not the fix (it lifts the whole ruleset,
   gates included): remove the two contexts from `main.json` and `test/unit/ruleset.test.ts` in a
   pull request, update the live
   ruleset from it
   (`gh api -X PUT repos/juherr/astro-gram/rulesets/30007383 --input .github/rulesets/main.json`),
   read it back (`gh api repos/juherr/astro-gram/rulesets/30007383 --jq
   '.rules[] | select(.type == "required_status_checks") | .parameters.required_status_checks'`
   lists `quality-gate` and `security-gate` only), then merge the contribution with its gates
   green. They come back once the fork path is fixed.
4. Import the ruleset: *Settings > Rules > Rulesets > New ruleset > Import a ruleset*, with
   `.github/rulesets/main.json`, or
   `gh api -X POST repos/juherr/astro-gram/rulesets --input .github/rulesets/main.json`.
   Once imported (ruleset 30007383), every later change to `main.json` is applied to it after
   its pull request merges, with
   `gh api -X PUT repos/juherr/astro-gram/rulesets/30007383 --input .github/rulesets/main.json`,
   and read back: merging the file changes nothing on GitHub.
5. In the imported ruleset, confirm what no documentation states (see below): the bypass actor
   shows as *Repository admin*, and the Codecov checks, if added, show the Codecov app. Fix
   `main.json` if they do not.
6. Open a pull request with a deliberately failing check (a lint error, for one) and check that
   merging is blocked, then close it.
7. Update *Current state* above, and CONTRIBUTING's matrix if anything changed.

## Open items to confirm

- **Admin role actor id 5: unverified.** GitHub's REST reference for rulesets
  (<https://docs.github.com/en/rest/repos/rules#create-a-repository-ruleset>) documents
  `actor_id` only as "The ID of the actor that can bypass a ruleset. Required for
  `Integration`, `RepositoryRole`, `Team`, and `User` actor types", and lists no id for the
  base roles (checked 2026-12-07 in `github/rest-api-description`, schema
  `repository-ruleset-bypass-actor`). The value comes from the live ruleset of another
  repository of the same owner, and GitHub uses the same value for an admin bypass in a
  maintenance script of `github/docs`, which is not documentation. Step 5 confirms it.
- **App ids** 15368 (GitHub Actions) and 254 (Codecov) are read from the API:
  `gh api apps/github-actions --jq .id` and `gh api apps/codecov --jq .id` (2026-12-07).
- **Bypass in `pull_request` mode only** (proposed), against `always`, which would also allow
  direct pushes to `main`. A maintainer decision.
- **Pages `build` stays advisory** (proposed). It runs only on pull requests whose base is
  `main`, so it never runs on a stacked pull request's head, and a retargeted pull request gets
  no new run until the next push: a required `build` would be missing. Its name is also the same
  as the release workflow's `build`. It is the only build under the `/astro-gram/` base path,
  which CI's `e2e` does not test; making it count means adding a base-path build to CI, or
  removing its branch filter and giving it a distinct job id.
