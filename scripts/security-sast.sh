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
# packs are still downloaded, which needs network access.
#
# A partial analysis fails, on the report's own evidence: Semgrep 1.188.0
# exits 0 with --error alone when a file does not parse, recording a
# `warn`-level entry in the JSON `errors` array (--strict turns it into exit
# 3, kept as a second line of defence). So this script fails on any entry
# of `errors`, printing each, and when a tracked file of a language the
# rules cover (TypeScript, JavaScript, .astro) is missing from
# `paths.scanned`, which also catches a run that scanned nothing.

set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
project="${1:-$root}"
dirs=(src scripts examples/basic/src)

json="$(mktemp)"
trap 'rm -f "$json"' EXIT
status=0
(
  cd "$project"
  semgrep scan --error --strict --metrics=off --disable-version-check --disable-nosem \
    --config p/typescript --config p/javascript --config p/xss \
    --config "$root/.semgrep/" \
    --json-output="$json" \
    "${dirs[@]}"
) || status=$?

# The tracked targets, one per line on stdin, checked against the report.
# The JavaScript template literals are not shell expansions.
# shellcheck disable=SC2016
git -C "$project" ls-files -- "${dirs[@]}" \
  | { grep -E '\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|astro)$' || true; } \
  | bun -e '
const fs = require("node:fs");
const prefix = "security:sast:";
let report;
try {
  report = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
} catch {
  console.error(`${prefix} Semgrep wrote no readable JSON report`);
  process.exit(1);
}
let failed = false;
for (const error of report.errors ?? []) {
  const where = error.path ?? error.spans?.[0]?.file ?? "(no file)";
  // `type` is a string ("Syntax error") or a tagged array
  // (["PartialParsing", [locations]]) depending on the error.
  const type = Array.isArray(error.type) ? error.type[0] : error.type;
  const message = String(error.message ?? "").split("\n")[0];
  console.error(`${prefix} Semgrep error (${type}, ${error.level}) in ${where}: ${message}`);
  failed = true;
}
const scanned = new Set(report.paths?.scanned ?? []);
const tracked = fs.readFileSync(0, "utf8").split("\n").filter(Boolean);
for (const file of tracked.filter((file) => !scanned.has(file))) {
  console.error(`${prefix} ${file} is tracked but was not scanned`);
  failed = true;
}
if (scanned.size < 1) {
  console.error(`${prefix} no target was scanned in ${process.argv[2]}`);
  failed = true;
}
if (failed) process.exit(1);
console.log(`${prefix} ${scanned.size} targets scanned, ${tracked.length} tracked targets all covered`);
' "$json" "$project" || exit 1
exit "$status"
