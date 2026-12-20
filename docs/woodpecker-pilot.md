# Woodpecker pilot

The optional `.woodpecker.yml` workflow runs the existing `bun run verify` command
on pushes to `main` and pull requests. It installs the frozen Bun lockfile and
uses Node 26.14.0 (a digest-pinned official image), Bun 1.4.5 and pnpm 12.26.0. Keep the Bun and pnpm pins aligned
with `mise.toml`; update the Node image within the Node major declared there.
The Debian image supports both amd64 and arm64 agents.

`package.json` overrides `@astrojs/compiler-rs` to exactly 0.6.0: the
linux-x64-gnu binary of `@astrojs/compiler-binding` 0.5.3 uses BMI2/AVX2
instructions and dies with SIGILL on older agent CPUs, and
`astro-eslint-parser` and `prettier-plugin-astro` still require `^0.5`.
Remove the override once both accept the version astro requires; until then,
an astro release that moves to a newer `compiler-rs` minor needs the override
bumped with it.

`verify` runs the existing type checks, lint, formatting check, npm tarball
validation, unit and component tests with their coverage floor, and integration
tests. The integration suite builds the example and real tarball consumer sites
with npm, Bun and pnpm. astro-gram ships sources and has no separate library
build. A failed command fails the step and the Woodpecker commit status; there
is no publication or deployment step.

The required GitHub Actions checks continue to run unchanged. This pilot adds
an independent execution of `verify`; it does not replace the required
`quality-gate` or `security-gate`. Codecov upload, browser tests, REUSE and ADR
validation, runtime and dependency floor jobs, and security scans remain in
GitHub Actions. No Codecov token or production secret is needed by Woodpecker.
`verify:full` also needs the security toolchain and Chromium, so the pilot does
not bootstrap those tools in every build.

## Activation and trust policy

An administrator must first configure the homelab Woodpecker service and its
dedicated agent, then activate only `juherr/astro-gram`. Keep the repository's
privileged trust options disabled (privileged containers, host volumes and
host networks), configure approval for every pull request, and attach no
repository or organization secrets. The repository should not be allowed to
override the agent's enforced resource or network limits.

M0 accepts only maintainer-reviewed workloads. Approve a pull request only
after inspecting its pipeline, install hooks and code; never approve an
external contribution on a trusted-only agent until the infrastructure has
validated isolation for hostile workloads. Workflow labels are scheduling
preferences and cannot provide an authorization boundary.

## Acceptance evidence

After the infrastructure deployment is approved, record the tested commit SHA,
Woodpecker pipeline URL and ID, duration, resource peaks and disk usage in the
homelab M0 validation report. Test a passing push and pull request, a temporary
failing check in a dedicated test branch, and the approval and rejection paths.
Confirm the failure appears on the matching GitHub commit and that the
existing required Actions checks still apply. Remove the temporary failure
after collecting evidence. No deployed pipeline result is claimed by this
configuration alone.

Disable repository activation in Woodpecker to stop the pilot. Removing the
workflow has no effect on the existing GitHub Actions checks or protections.
