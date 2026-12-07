#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Julien Herr
#
# SPDX-License-Identifier: GPL-3.0-or-later

# Validates the architecture decision records of docs/adr/ against
# Structured MADR, as the CI `adr` job does: same validator (src/validate.js
# of modeled-information-format/structured-madr at the commit ci.yml pins),
# same schema, path, pattern and strict mode. The only difference: the
# validator's dev dependencies (its Astro documentation site) are not
# installed, since validate.js does not import them.
#
# Usage, from anywhere in the repository: scripts/validate-adrs.sh
# Needs git, node and npm on PATH (`mise exec -- scripts/validate-adrs.sh`).
set -euo pipefail

root="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
cd "$root"

# Keep these two in sync with the `adr` job of .github/workflows/ci.yml.
adr_path="docs/adr"
adr_pattern="[0-9][0-9][0-9][0-9]-*.md"

# The pinned commit is read from ci.yml, so a Dependabot bump of the action
# moves the local check with it.
sha="$(grep -oE 'modeled-information-format/structured-madr@[0-9a-f]{40}' .github/workflows/ci.yml \
  | head -n 1 | cut -d@ -f2)"
if [ -z "$sha" ]; then
  echo "error: no pinned structured-madr action found in .github/workflows/ci.yml" >&2
  exit 1
fi

cache="${XDG_CACHE_HOME:-$HOME/.cache}/astro-gram/structured-madr/$sha"
if [ ! -f "$cache/.installed" ]; then
  rm -rf "$cache"
  mkdir -p "$cache"
  git -C "$cache" init --quiet
  git -C "$cache" fetch --quiet --depth 1 \
    https://github.com/modeled-information-format/structured-madr.git "$sha"
  git -C "$cache" checkout --quiet FETCH_HEAD
  (cd "$cache" && npm ci --ignore-scripts --omit=dev --no-audit --no-fund --loglevel=error)
  touch "$cache/.installed"
fi

# The validator passes when no file matches (a typo in the path or pattern),
# so check that it sees every numbered ADR.
expected="$(find "$adr_path" -maxdepth 1 -type f -name "$adr_pattern" | wc -l | tr -d ' ')"
if [ "$expected" = 0 ]; then
  echo "error: no ADR matches $adr_path/$adr_pattern" >&2
  exit 1
fi

status=0
output="$(INPUT_PATH="$adr_path" INPUT_PATTERN="$adr_pattern" INPUT_STRICT=true \
  ACTION_PATH="$cache" node "$cache/src/validate.js")" || status=$?
printf '%s\n' "$output"
if ! printf '%s\n' "$output" | grep -q "^Validating $expected ADR file(s)"; then
  echo "error: the validator did not check the $expected ADR(s) of $adr_path" >&2
  exit 1
fi
exit "$status"
