#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Julien Herr
#
# SPDX-License-Identifier: GPL-3.0-or-later

# Negative tests for the security gates: each case writes, at runtime and in
# a temporary directory, an input its gate must reject, and asserts that the
# gate exits non-zero and names the problem. Nothing insecure is committed.
# Then the gates must pass on the repository itself.
#
# Expects the tools of mise.security.toml on PATH:
#   bun run security:self-test    (mise -E security exec -- bash <this file>)
#
# To add a gate, write a `case_<name>` function and list it in `main`.

set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
failures=0

# expect_reject <case> <pattern>... -- <command>...
# The command must exit non-zero and print every pattern (fixed strings).
expect_reject() {
  local name="$1" status=0 pattern
  shift
  local patterns=()
  while [ "$1" != "--" ]; do
    patterns+=("$1")
    shift
  done
  shift
  local log="$work/$name.log"
  "$@" > "$log" 2>&1 || status=$?
  if [ "$status" -eq 0 ]; then
    echo "FAIL $name: expected a non-zero exit, got 0"
    sed 's/^/  | /' "$log"
    failures=$((failures + 1))
    return
  fi
  for pattern in "${patterns[@]}"; do
    if ! grep -qF -- "$pattern" "$log"; then
      echo "FAIL $name: exit=$status but no line names '$pattern'"
      sed 's/^/  | /' "$log"
      failures=$((failures + 1))
      return
    fi
  done
  echo "ok   $name: exit=$status"
  for pattern in "${patterns[@]}"; do
    echo "       $(grep -F -m1 -- "$pattern" "$log")"
  done
}

# expect_pass <case> -- <command>...
expect_pass() {
  local name="$1" status=0
  shift 2
  local log="$work/$name.log"
  "$@" > "$log" 2>&1 || status=$?
  if [ "$status" -ne 0 ]; then
    echo "FAIL $name: expected exit 0, got $status"
    sed 's/^/  | /' "$log"
    failures=$((failures + 1))
    return
  fi
  echo "ok   $name: exit=0"
}

# A throwaway Git project holding the given workflow files (name, then
# content on stdin), so the tools see a repository layout.
new_project() {
  local dir="$work/$1"
  mkdir -p "$dir/.github/workflows"
  git -C "$dir" init -q
  echo "$dir"
}

case_workflows_lint() {
  local dir
  dir="$(new_project lint)"

  cat > "$dir/.github/workflows/invalid-syntax.yml" <<'EOF'
on: push
jobs:
  build:
    runs-on: [ubuntu-latest
EOF
  expect_reject actionlint-invalid-syntax 'could not parse as YAML' '[syntax-check]' -- \
    actionlint "$dir/.github/workflows/invalid-syntax.yml"

  cat > "$dir/.github/workflows/broken-references.yml" <<'EOF'
on: push
permissions:
  contents: read
jobs:
  test:
    needs: missing-job
    runs-on: ubuntu-latest
    steps:
      - run: echo "${{ matrix.missing }}"
EOF
  expect_reject actionlint-broken-references '[job-needs]' '[expression]' -- \
    actionlint "$dir/.github/workflows/broken-references.yml"

  # Proves actionlint found shellcheck on PATH: only shellcheck reports this.
  cat > "$dir/.github/workflows/unquoted-variable.yml" <<'EOF'
on: push
permissions:
  contents: read
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - run: rm -rf $HOME/cache
EOF
  expect_reject actionlint-shellcheck '[shellcheck]' 'SC2086' -- \
    actionlint "$dir/.github/workflows/unquoted-variable.yml"

  # With no file argument, as `lint:workflows` runs it: an empty workflows
  # directory must fail rather than pass with nothing linted.
  local empty
  empty="$(new_project lint-empty)"
  expect_reject actionlint-no-workflow 'no YAML file was found' -- \
    sh -c 'cd "$1" && actionlint' sh "$empty"
}

case_workflows_security() {
  local dir
  dir="$(new_project security)"

  # The expression is built by concatenation so that no committed file holds
  # the injectable pattern, even as an example.
  local title='${{ github.event.pull_request''.title }}'
  cat > "$dir/.github/workflows/insecure.yml" <<EOF
on: pull_request
permissions:
  contents: read
jobs:
  greet:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
      - run: echo "$title"
EOF
  expect_reject zizmor-insecure-workflow \
    'template-injection' 'unpinned-uses' 'artipacked' -- \
    zizmor --offline "$dir/.github/workflows"

  local empty
  empty="$(new_project security-empty)"
  expect_reject zizmor-no-workflow 'no inputs collected' -- \
    zizmor --offline "$empty/.github/workflows"
}

case_repository_workflows() {
  expect_pass lint:workflows -- bun run --cwd "$root" lint:workflows
  expect_pass security:workflows -- bun run --cwd "$root" security:workflows
}

main() {
  case_workflows_lint
  case_workflows_security
  case_repository_workflows
  if [ "$failures" -gt 0 ]; then
    echo "$failures self-test case(s) failed"
    exit 1
  fi
  echo "All security self-test cases passed"
}

main "$@"
