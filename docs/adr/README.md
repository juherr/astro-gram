# Architecture decision records

This folder records astro-gram's architectural decisions in the
[Structured MADR](https://smadr.dev/) format (specification 1.0.0, validated with release
[v2.0.0](https://github.com/modeled-information-format/structured-madr/releases/tag/v2.0.0) of
its validator): YAML frontmatter checked against the official JSON Schema, then fixed sections
(Status, Context, Decision Drivers, Considered Options, Decision, Consequences, Decision Outcome,
Related Decisions, Links, More Information, Audit).

An **accepted** decision is the project's rule: follow it, and change it only through a new ADR
that supersedes it. The README's *Architecture* section and `AGENTS.md`'s *Constraints to keep*
summarize the same decisions for daily work.

| ADR | Title | Status |
|---|---|---|
| [0001](0001-astro-content-layer-loader.md) | Ship an Astro Content Layer loader | accepted |
| [0002](0002-delegate-to-official-gram-packages.md) | Delegate Gram processing to the official packages | accepted |
| [0003](0003-official-renderer-and-native-components.md) | Offer the official renderer HTML and native components | accepted |
| [0004](0004-ship-sources-without-build-step.md) | Ship TypeScript and Astro sources without a build step | accepted |
| [0005](0005-gpl-with-output-exception-and-mit-stylesheets.md) | License under GPL-3.0-or-later with an output exception and MIT stylesheets | accepted |
| [0006](0006-isolated-npm-publication-with-provenance.md) | Publish to npm with provenance from an isolated job | accepted |
| [0007](0007-astro-specific-quality-toolchain.md) | Adopt an Astro-specific quality toolchain | accepted |
| [0008](0008-security-scanning-toolchain.md) | Adopt a pinned, locally reproducible security scanning toolchain | accepted |
| [0009](0009-package-validation-by-consumer-builds.md) | Validate the npm package with a tarball check and consumer builds | accepted |
| [0010](0010-inbound-outbound-contributions-without-cla-or-dco.md) | Accept contributions inbound = outbound, without a CLA or DCO | accepted |
| [0011](0011-consolidated-ci-quality-gates.md) | Consolidate the mandatory CI checks into one aggregate gate per workflow | accepted |
| [0012](0012-confine-local-files-to-the-loader-base.md) | Confine the image files and the recipe discovery to the loader base | superseded |
| [0013](0013-internal-confinement-adapter-and-path-guard.md) | Confine files through an internal adapter, aiming at @osdlc/path-guard, and refuse `..` in images | superseded |
| [0014](0014-astro-integration-on-path-guard-proposed-upstream.md) | Move the Astro and Vite path rules to an Astro integration on @osdlc/path-guard, proposed upstream | superseded |
| [0015](0015-upstream-first-modular-recipe-views.md) | Keep Gram upstream first and compose modular recipe views in one package | accepted |
| [0016](0016-cooking-session-contract.md) | Define the cooking session contract as pure, serializable state outside Astro and the DOM | proposed |
| [0017](0017-own-confinement-module-and-astro-extension.md) | Build our own confinement module and its Astro extension on astro-gram's primitives | accepted |
| [0018](0018-github-security-features-next-to-the-pinned-toolchain.md) | Add GitHub's security features next to the pinned toolchain, CodeQL as an advisory scan | accepted |
| [0019](0019-json-ld-from-the-gram-convert-exporter.md) | Build the JSON-LD with gram-convert's Schema.org exporter | accepted |

## Status

The status values are Structured MADR's; what each one means here is this project's convention:

- **proposed**: the decision is written down but not established. It needs the maintainer's
  approval, and usually the change that implements it.
- **accepted**: the decision is established, and the repository shows it (code, workflows,
  documentation, merged pull requests). Each accepted ADR cites that evidence.
- **deprecated**: the decision no longer applies and nothing replaces it.
- **superseded**: a later ADR replaces it.

A proposed ADR becomes accepted (once approved and implemented) or superseded; an accepted one
becomes deprecated or superseded; a deprecated one may still be superseded. The specification
itself defines the four values, not these transitions.

## Adding a decision

1. Copy [`template.md`](template.md) to `NNNN-kebab-title.md`, numbered after the last ADR
   (`0008-…`), and set its H1 to `# ADR-NNNN: <title>`, the frontmatter `title` included.
2. Set `created` to the date of the commit, pull request or document that introduced the
   decision, and `updated` to the date of your edit. `author` is who made the decision,
   `project` is `astro-gram`.
3. Record only what the repository shows, and cite it (files and sections, commits, issues,
   pull requests) in *Links* or *More Information*. Where it records no driver, alternative,
   risk or mitigation, write "Not recorded in the repository." under the heading: the validator
   requires the headings, not invented content.
4. Use `proposed` until the maintainer approves the decision.

## Superseding a decision

1. Add the new ADR. Its *Status* section says `Supersedes ADR-NNNN`, and its `related` lists the
   old file.
2. In the old ADR, set `status: superseded`, add `x-superseded-by: NNNN-new-title.md`, update
   `updated`, write `Superseded by ADR-NNNN` under its *Status* heading and add an Audit entry.
   Leave the rest of the old record as it was.

## Validation

The CI `adr` job runs the official GitHub Action at a pinned commit, in strict mode (warnings
fail), on the numbered files only (`[0-9][0-9][0-9][0-9]-*.md`): this README and the template
are not records. It also fails when no file matches, which the validator alone accepts.

Run the same check locally:

```bash
mise exec -- scripts/validate-adrs.sh
```

The script reads the action's commit from `.github/workflows/ci.yml`, fetches the validator at
that commit into `~/.cache/astro-gram/structured-madr/` (once), installs its runtime
dependencies (`npm ci --omit=dev`; the action also installs its documentation site's dev
dependencies, which the validator does not import) and runs `src/validate.js` with the CI job's
path, pattern and strict mode.

The validator checks the frontmatter schema, the required sections and subsections, the H1
format, the section order, at least one option and the Audit fields. It does not check that
`related` and `x-superseded-by` name existing files, that the status transitions above are
followed, nor anything about the content.

## Licensing

The ADRs and this README are GPL-3.0-or-later, like the rest of the documentation.
`template.md` is adapted from the Structured MADR template
([`templates/template.md`](https://github.com/modeled-information-format/structured-madr/blob/19fdad8f7ac6a489be6110dd9792be4a383eb3c8/templates/template.md))
and stays under its MIT License, whose copyright holder is Robert Allen (`REUSE.toml`,
`LICENSES/MIT.txt`).
