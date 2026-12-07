---
title: "{TITLE}"
description: "{DESCRIPTION}"
type: adr
category: {CATEGORY}
tags:
  - {tag}
status: proposed
created: {YYYY-MM-DD}
updated: {YYYY-MM-DD}
author: {AUTHOR}
project: astro-gram
technologies:
  - {technology}
audience:
  - developers
related:
  - {NNNN-related-adr}.md
---

<!--
Adapted from the Structured MADR template (templates/template.md of
https://github.com/modeled-information-format/structured-madr, v2.0.0),
MIT License, Copyright (c) 2026 Robert Allen. See docs/adr/README.md.

Copy this file to docs/adr/NNNN-kebab-title.md and delete this comment.
State only what the repository shows: where it records no driver, option,
risk or mitigation, write "Not recorded in the repository." under the
heading instead of inventing one.
-->

# ADR-{NNNN}: {TITLE}

## Status

Proposed

## Context

### Background and Problem Statement

{The context requiring this decision: history, current state, and what drives the need for a decision.}

### Current Limitations

1. **{Limitation}**: {Explanation}

## Decision Drivers

### Primary Decision Drivers

1. **{Driver}**: {Why it matters}

### Secondary Decision Drivers

1. **{Driver}**: {Explanation}

## Considered Options

### Option 1: {Option Title}

**Description**: {Brief description}

**Technical Characteristics**:
- {Characteristic}

**Advantages**:
- {Advantage}

**Disadvantages**:
- {Disadvantage}

**Risk Assessment**:
- **Technical Risk**: {Low|Medium|High}. {Explanation}
- **Schedule Risk**: {Low|Medium|High}. {Explanation}
- **Ecosystem Risk**: {Low|Medium|High}. {Explanation}

### Option 2: {Option Title}

**Description**: {Brief description}

**Technical Characteristics**:
- {Characteristic}

**Advantages**:
- {Advantage}

**Disadvantages**:
- {Disadvantage}

**Disqualifying Factor** (if applicable): {Why this option was rejected}

**Risk Assessment**:
- **Technical Risk**: {Low|Medium|High}. {Explanation}

## Decision

{The decision, stated clearly and directly.}

## Consequences

### Positive

1. **{Consequence}**: {Explanation}

### Negative

1. **{Consequence}**: {Explanation and mitigations}

### Neutral

1. **{Consequence}**: {Explanation}

## Decision Outcome

{How the decision achieves its objectives; measurable outcomes where possible.}

## Related Decisions

- [ADR-{NNNN}: {Title}]({NNNN-related-adr}.md) - {Relationship}

## Links

- [{Resource}]({URL}) - {Description}

## More Information

- **Date:** {YYYY-MM-DD}
- **Source:** {Commit, pull request, issue or document section}
- **Related ADRs:** {List}

## Audit

### {YYYY-MM-DD}

**Status:** Pending

**Findings:**

| Finding | Files | Lines | Assessment |
|---------|-------|-------|------------|
| Awaiting implementation | - | - | pending |

**Summary:** ADR created, awaiting implementation.

**Action Required:** Implement decision and audit
