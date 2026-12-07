#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Julien Herr
#
# SPDX-License-Identifier: GPL-3.0-or-later

# Scans the whole Git history for committed secrets with Gitleaks, secrets
# redacted in the output. Git-scoped on purpose: `gitleaks dir` would also
# read gitignored scratch files that never reach the repository.
#
#   bun run security:secrets
#   scripts/security-secrets.sh [<repository>]
#
# Fails on a shallow clone (part of the history would go unscanned) and when
# Gitleaks reports no scanned commit: Gitleaks 8.30.1 exits 0 on a
# repository without commits, and on a directory that is not a repository.
# Gitleaks exits 1 when it finds a leak; this script keeps that status.
# Inline `gitleaks:allow` comments are ignored: an exception goes only
# through a reviewed file of the scanned repository, checked against the
# policy first (scripts/check-gitleaks-exceptions.mjs): a documented
# fingerprint in .gitleaksignore. A .gitleaks.toml may only add rules of
# its own to the default ones. Gitleaks reads .gitleaksignore from the
# current directory too by default; --gitleaks-ignore-path limits it to the scanned
# repository's, the one the policy check reads.

set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
repo="${1:-$root}"

if [ "$(git -C "$repo" rev-parse --is-shallow-repository)" != "false" ]; then
  echo "security:secrets: $repo is a shallow clone; fetch the full history (fetch-depth: 0)" >&2
  exit 1
fi

bun "$root/scripts/check-gitleaks-exceptions.mjs" "$repo"

log="$(mktemp)"
trap 'rm -f "$log"' EXIT
status=0
gitleaks git --redact --ignore-gitleaks-allow --gitleaks-ignore-path "$repo" \
  --verbose --no-banner --no-color "$repo" > "$log" 2>&1 || status=$?
cat "$log"

# The log lines carry colour codes even with --no-color.
esc=$'\033'
commits="$(sed "s/${esc}\[[0-9;]*m//g" "$log" | sed -n 's/.* \([0-9][0-9]*\) commits scanned\.$/\1/p' | head -n 1)"
if [ -z "$commits" ] || [ "$commits" -lt 1 ]; then
  echo "security:secrets: no commit was scanned in $repo" >&2
  exit 1
fi
echo "security:secrets: $commits commits scanned"
exit "$status"
