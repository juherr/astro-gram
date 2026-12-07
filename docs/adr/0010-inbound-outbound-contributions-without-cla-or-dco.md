---
title: "Accept contributions inbound = outbound, without a CLA or DCO"
description: "Contributions are licensed under the license of the file they go into (GPL-3.0-or-later with the Section 7 exception, MIT for the two stylesheets, CC0-1.0 for examples and fixtures); no CLA or DCO sign-off is required, contributors keep their copyright, and the project does not relicense."
type: adr
category: licensing
tags:
  - license
  - contributions
  - governance
status: accepted
created: 2026-12-06
updated: 2026-12-07
author: Julien Herr
project: astro-gram
technologies:
  - reuse
audience:
  - developers
  - contributors
related:
  - 0005-gpl-with-output-exception-and-mit-stylesheets.md
---

# ADR-0010: Accept contributions inbound = outbound, without a CLA or DCO

## Status

Accepted

## Context

### Background and Problem Statement

ADR-0005 licenses astro-gram under GPL-3.0-or-later with a GPLv3 Section 7 output exception, the
two stylesheets under MIT, and the examples and fixtures under CC0-1.0. It does not say under
which terms contributions are received. `CONTRIBUTING.md` has stated "inbound = outbound" since
`45b2c54` (2026-12-06), but not whether a Contributor License Agreement (CLA) or a Developer
Certificate of Origin (DCO) sign-off is required, who keeps the copyright, or whether the project
may relicense. Issue #91 asks to verify the contribution rights and the licensing policy with the
maintainer, with no automatic relicensing, before the repository opens to public contributions
(#11).

### Current Limitations

1. **Unstated rights**: a contributor cannot tell whether a sign-off or an agreement is expected.
2. **Relicensing left open**: nothing says whether contributions could be relicensed later.

## Decision Drivers

### Primary Decision Drivers

1. **Keep ADR-0005's licenses intact**: a contribution must not change the license of the file
   it goes into, including the Section 7 exception and the MIT stylesheets.
2. **No automatic relicensing** (#91).

### Secondary Decision Drivers

1. **Low friction for a single-maintainer project**: no agreement to sign, no tooling to run.

## Considered Options

### Option 1: Inbound = outbound, no CLA or DCO

**Description**: a contribution is licensed under the license of the file it goes into; the
contributor keeps the copyright; no CLA or sign-off is required; the project does not relicense.

**Technical Characteristics**:
- Stated in `CONTRIBUTING.md` (*Licensing*); REUSE headers record each contributor's copyright.

**Advantages**:
- Nothing to sign or check; matches the existing `CONTRIBUTING.md` text.
- The licenses of ADR-0005 apply unchanged to every contribution.

**Disadvantages**:
- No signed attestation of origin for each commit.
- A future license change needs every affected copyright holder's agreement, beyond what the
  "or later" clause of the GPL already allows.

**Risk Assessment**:
- **Technical Risk**: Low. No tooling involved.
- **Schedule Risk**: Low.
- **Ecosystem Risk**: Low. Common practice for GPL projects without a foundation.

### Option 2: Inbound = outbound with a DCO sign-off

**Description**: as Option 1, with a `Signed-off-by:` trailer on every commit, checked in CI.

**Technical Characteristics**:
- Needs a DCO check on pull requests.

**Advantages**:
- Each commit carries an attestation of origin.

**Disadvantages**:
- Extra friction for occasional contributors, and a check to maintain.

**Disqualifying Factor** (if applicable): Not recorded in the repository; the maintainer chose
not to require it (#91).

**Risk Assessment**:
- **Technical Risk**: Low.

### Option 3: A Contributor License Agreement

**Description**: contributors sign an agreement granting the maintainer broader rights, such as
relicensing.

**Technical Characteristics**:
- Needs an agreement text and a signature process.

**Advantages**:
- Allows relicensing without asking contributors.

**Disadvantages**:
- Contradicts "no automatic relicensing" (#91); heavy for a single-maintainer project.

**Disqualifying Factor** (if applicable): it exists to allow the relicensing #91 rules out.

**Risk Assessment**:
- **Technical Risk**: Low.

## Decision

Option 1. Contributions are received inbound = outbound: under GPL-3.0-or-later with the Section 7
exception of `LICENSE-EXCEPTIONS.md` for code, MIT for `src/styles.css` and `src/components.css`,
and CC0-1.0 for example recipes, their images and test fixtures. No CLA and no DCO sign-off are
required; contributors keep their copyright and record it in the file's REUSE header; the
project does not relicense contributions.

## Consequences

### Positive

1. **No friction**: contributing needs no agreement and no sign-off.
2. **Stable licenses**: every contribution stays under the terms ADR-0005 set.

### Negative

1. **No attestation of origin**: the contributor's statement in the pull request and review are
   the only checks. Mitigation: `CONTRIBUTING.md` asks contributors to submit only what they have
   the right to, and keeps third-party notices.
2. **Relicensing is impractical**: it would need the agreement of every copyright holder
   concerned.

### Neutral

1. **Reversible for future contributions only**: a later ADR could require a DCO for new
   contributions; it could not change the terms of past ones.

## Decision Outcome

`CONTRIBUTING.md` (*Licensing*) and `AGENTS.md` state the policy; `uvx reuse lint` keeps every
file's license and copyright recorded.

## Related Decisions

- [ADR-0005: License under GPL-3.0-or-later with an output exception and MIT stylesheets](0005-gpl-with-output-exception-and-mit-stylesheets.md) - sets the licenses contributions are received under

## Links

- [Issue #91](https://github.com/juherr/astro-gram/issues/91) - OSS governance and contribution policies
- [Developer Certificate of Origin](https://developercertificate.org/) - the option set aside

## More Information

- **Date:** 2026-12-07
- **Source:** `CONTRIBUTING.md` *Licensing* (`45b2c54`), maintainer decision on #91
- **Related ADRs:** ADR-0005

## Audit

### 2026-12-07

**Status:** Compliant

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| Inbound = outbound, no CLA or DCO, no relicensing | `CONTRIBUTING.md` | *Licensing* | compliant |
| License and copyright of every file recorded | `REUSE.toml`, `.github/workflows/ci.yml` | job `reuse` | compliant |

**Summary:** Accepted by the maintainer on 2026-12-07, with the governance documents of #91;
checked `CONTRIBUTING.md` and the REUSE check against the decision.

**Action Required:** None
