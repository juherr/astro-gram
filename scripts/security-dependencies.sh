#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Julien Herr
#
# SPDX-License-Identifier: GPL-3.0-or-later

# Scans one lockfile for dependencies with known advisories, all dependency
# types (dev and transitive included), with OSV-Scanner. Only the given
# lockfile is read, never a recursive walk, so no other lockfile of the
# tree (examples, fixtures, scratch) is picked up.
#
#   bun run security:dependencies
#   scripts/security-dependencies.sh [<lockfile> [<config>]]
#
# Defaults: bun.lock and osv-scanner.toml at the repository root. The
# exceptions of the config are checked against the policy first
# (scripts/check-osv-exceptions.mjs). Fails when the scanner extracted no
# package, so a lockfile it cannot read never passes as clean.
#
# OSV-Scanner 2.7.1 exits 0 when clean, 1 when vulnerabilities are found,
# 127 on an error (unreadable lockfile or config) and 128 when no package
# source is found; this script keeps its status.

set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
lockfile="${1:-$root/bun.lock}"
config="${2:-$root/osv-scanner.toml}"

bun "$root/scripts/check-osv-exceptions.mjs" "$config"

log="$(mktemp)"
trap 'rm -f "$log"' EXIT
status=0
osv-scanner scan source --config "$config" --lockfile "$lockfile" > "$log" 2>&1 || status=$?
cat "$log"

packages="$(sed -n 's/^Scanned .* file and found \([0-9][0-9]*\) packages\{0,1\}$/\1/p' "$log" | head -n 1)"
if [ -z "$packages" ] || [ "$packages" -lt 1 ]; then
  echo "security:dependencies: no package was extracted from $lockfile" >&2
  exit 1
fi
echo "security:dependencies: $packages packages scanned"
exit "$status"
