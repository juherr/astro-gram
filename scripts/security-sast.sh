#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Julien Herr
#
# SPDX-License-Identifier: GPL-3.0-or-later

# Static analysis with Semgrep CE: the registry packs p/typescript,
# p/javascript and p/xss (secrets belong to Gitleaks), plus the local rules
# of .semgrep/ for the .astro files the registry rules cannot parse, over
# src/, scripts/ and examples/basic/src/.
#
#   bun run security:sast
#   scripts/security-sast.sh [<project>]
#
# <project> (default: this repository) is where the scanned directories are
# read; the rules are always this repository's. Semgrep resolves the
# `paths:` of the local rules against the Git project, so <project> must be
# a Git work tree.
#
# Semgrep exits 0 on findings unless --error is given (1 with it, 2 and
# above on errors). Inline `nosemgrep` comments are disabled: an exception
# goes through a reviewed change of the rules. Metrics are off; the registry
# packs are still downloaded, which needs network access. Fails when no
# target was scanned.

set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
project="${1:-$root}"

json="$(mktemp)"
trap 'rm -f "$json"' EXIT
status=0
(
  cd "$project"
  semgrep scan --error --metrics=off --disable-version-check --disable-nosem \
    --config p/typescript --config p/javascript --config p/xss \
    --config "$root/.semgrep/" \
    --json-output="$json" \
    src scripts examples/basic/src
) || status=$?

targets="$(bun -e 'const r = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")); console.log(r.paths?.scanned?.length ?? 0)' "$json" 2> /dev/null || echo 0)"
if [ "$targets" -lt 1 ]; then
  echo "security:sast: no target was scanned in $project" >&2
  exit 1
fi
echo "security:sast: $targets targets scanned"
exit "$status"
