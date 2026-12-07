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
    actionlint_in "$empty"

  # `lint:workflows` also runs shellcheck over scripts/*.sh, which CI runs:
  # its own command, from a project whose only workflow is valid.
  local scripts
  scripts="$(new_project lint-scripts)"
  cat > "$scripts/.github/workflows/valid.yml" <<'EOF'
on: push
permissions:
  contents: read
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - run: echo ok
EOF
  mkdir -p "$scripts/scripts"
  cat > "$scripts/scripts/unquoted-variable.sh" <<'EOF'
#!/usr/bin/env bash
rm -rf $HOME/cache
EOF
  expect_reject lint:workflows-shellcheck-script 'scripts/unquoted-variable.sh' 'SC2086' -- \
    run_package_script_in "$scripts" lint:workflows
}

# actionlint_in <directory>: actionlint with no file argument, from there.
actionlint_in() (
  cd "$1" && actionlint
)

# run_package_script_in <directory> <script>: runs the command of a
# package.json script of this repository from <directory>, without its
# `mise -E security exec --` prefix (the tools are already on PATH).
run_package_script_in() (
  local command
  command="$(bun -e 'const s = require(process.argv[1]).scripts[process.argv[2]];
console.log(s.replace(/^mise -E security exec -- /, ""))' "$root/package.json" "$2")"
  cd "$1" && sh -c "$command"
)

case_workflows_security() {
  local dir
  dir="$(new_project security)"

  # The expression is built by concatenation so that no committed file holds
  # the injectable pattern, even as an example. The single quotes keep the
  # GitHub expression literal: there is no shell expansion to lose.
  # shellcheck disable=SC2016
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

  # Inline exceptions are banned: `security:workflows` itself (not the bare
  # binary) must report a finding its workflow silences with a comment...
  local inline
  inline="$(new_project security-inline-ignore)"
  cat > "$inline/.github/workflows/insecure.yml" <<EOF
on: pull_request
permissions:
  contents: read
jobs:
  greet:
    runs-on: ubuntu-latest
    steps:
      - run: echo "$title" # zizmor: ignore[template-injection]
EOF
  expect_reject zizmor-inline-ignore-ignored 'template-injection' -- \
    run_package_script_offline_in "$inline" security:workflows

  # ...or that a configuration file disables or ignores.
  local disabled
  disabled="$(new_project security-config-disable)"
  cat > "$disabled/.github/workflows/insecure.yml" <<EOF
on: pull_request
permissions:
  contents: read
jobs:
  greet:
    runs-on: ubuntu-latest
    steps:
      - run: echo "$title"
EOF
  cat > "$disabled/.github/zizmor.yml" <<'EOF'
rules:
  template-injection:
    disable: true
EOF
  expect_reject zizmor-config-disable-ignored 'template-injection' -- \
    run_package_script_offline_in "$disabled" security:workflows

  local ignored
  ignored="$(new_project security-config-ignore)"
  cp "$disabled/.github/workflows/insecure.yml" "$ignored/.github/workflows/"
  cat > "$ignored/.github/zizmor.yml" <<'EOF'
rules:
  template-injection:
    ignore:
      - insecure.yml
EOF
  expect_reject zizmor-config-ignore-ignored 'template-injection' -- \
    run_package_script_offline_in "$ignored" security:workflows
}

# run_package_script_offline_in <directory> <script>: run_package_script_in
# without GH_TOKEN, so that zizmor runs offline and needs no network.
run_package_script_offline_in() (
  unset GH_TOKEN
  run_package_script_in "$@"
)

case_repository_workflows() {
  expect_pass lint:workflows -- bun run --cwd "$root" lint:workflows
  expect_pass security:workflows -- bun run --cwd "$root" security:workflows
}

# A bun.lock holding the given `"name": ["name@version", …]` entries.
new_bun_lock() {
  local dir="$work/$1"
  shift
  mkdir -p "$dir"
  {
    printf '{\n  "lockfileVersion": 1,\n'
    printf '  "workspaces": { "": { "name": "canary" } },\n'
    printf '  "packages": {\n'
    local entry
    for entry in "$@"; do
      printf '    "%s": ["%s@%s", "", {}, "sha512-canary"],\n' "${entry%@*}" "${entry%@*}" "${entry#*@}"
    done
    printf '  }\n}\n'
  } > "$dir/bun.lock"
  echo "$dir"
}

# osv_exceptions <file> <effectiveUntil> <id>...: an OSV-Scanner config
# with one policy-compliant exception per advisory id.
osv_exceptions() {
  local file="$1" until="$2" id
  shift 2
  : > "$file"
  for id in "$@"; do
    printf '[[IgnoredVulns]]\nid = "%s"\neffectiveUntil = %s\nreason = "Canary exception. Ref: #117"\n\n' \
      "$id" "$until" >> "$file"
  done
}

case_dependencies() {
  local deps="$root/scripts/security-dependencies.sh" dir empty_config
  empty_config="$work/osv-empty.toml"
  : > "$empty_config"

  # lodash 4.17.20: command injection in template, fixed in 4.17.21.
  dir="$(new_bun_lock deps-vulnerable lodash@4.17.20)"
  expect_reject osv-known-advisory 'GHSA-35jh-r3h4-6jhm' -- \
    bash "$deps" "$dir/bun.lock" "$empty_config"

  # Exceptions end to end, on the same lockfile. OSV-Scanner 2.7.1 reports
  # four advisories for lodash 4.17.20; the exceptions cover each of them.
  local lodash_ids=(GHSA-29mw-wpgm-hmr9 GHSA-35jh-r3h4-6jhm GHSA-r5fr-rjxr-66jc GHSA-xxjr-mmjv-4gpg)
  local soon yesterday
  soon="$(bun -e 'console.log(new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10))')"
  yesterday="$(bun -e 'console.log(new Date(Date.now() - 864e5).toISOString().slice(0, 10))')"
  osv_exceptions "$dir/excepted.toml" "$soon" "${lodash_ids[@]}"
  expect_pass osv-exceptions-applied -- \
    bash "$deps" "$dir/bun.lock" "$dir/excepted.toml"

  # An exception covers its advisory only: without its entry, the
  # advisory fails the gate again while the three others stay filtered.
  osv_exceptions "$dir/one-removed.toml" "$soon" \
    GHSA-29mw-wpgm-hmr9 GHSA-r5fr-rjxr-66jc GHSA-xxjr-mmjv-4gpg
  expect_reject osv-exception-removed 'GHSA-35jh-r3h4-6jhm' 'Filtered 3 vulnerabilities' -- \
    bash "$deps" "$dir/bun.lock" "$dir/one-removed.toml"

  # An expired exception fails the policy check, and the scanner itself,
  # called without that check, no longer filters the advisory.
  osv_exceptions "$dir/expired.toml" "$yesterday" "${lodash_ids[@]}"
  expect_reject osv-exception-expired 'GHSA-35jh-r3h4-6jhm: expired on' -- \
    bash "$deps" "$dir/bun.lock" "$dir/expired.toml"
  expect_reject osv-scanner-honours-expiry 'GHSA-35jh-r3h4-6jhm' -- \
    osv-scanner scan source --config "$dir/expired.toml" --lockfile "$dir/bun.lock"

  dir="$(new_bun_lock deps-empty)"
  expect_reject osv-no-package 'no package was extracted' -- \
    bash "$deps" "$dir/bun.lock" "$empty_config"

  # The exception policy, checked before the scan.
  dir="$(new_bun_lock deps-policy is-number@7.0.0)"
  cat > "$dir/no-expiry.toml" <<'EOF'
[[IgnoredVulns]]
id = "GHSA-0000-0000-0000"
reason = "Canary exception without an expiry date. Ref: #117"
EOF
  expect_reject osv-exception-without-expiry 'GHSA-0000-0000-0000: missing effectiveUntil' -- \
    bash "$deps" "$dir/bun.lock" "$dir/no-expiry.toml"

  local near far
  near="$(bun -e 'console.log(new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10))')"
  cat > "$dir/valid.toml" <<EOF
[[IgnoredVulns]]
id = "GHSA-0000-0000-0000"
effectiveUntil = $near
reason = "Canary exception within the policy. Ref: #117"
EOF
  expect_pass osv-exception-valid -- \
    bun "$root/scripts/check-osv-exceptions.mjs" "$dir/valid.toml"

  cat > "$dir/valid-url.toml" <<EOF
[[IgnoredVulns]]
id = "GHSA-0000-0000-0000"
effectiveUntil = $near
reason = "Canary exception within the policy. Ref: https://github.com/canary/canary/pull/117"
EOF
  expect_pass osv-exception-valid-url-ref -- \
    bun "$root/scripts/check-osv-exceptions.mjs" "$dir/valid-url.toml"

  # Every exception names the issue or pull request that tracks it, in
  # the same forms as a Gitleaks `ref:`.
  local reason
  while IFS='|' read -r name reason pattern; do
    cat > "$dir/$name.toml" <<EOF
[[IgnoredVulns]]
id = "GHSA-0000-0000-0000"
effectiveUntil = $near
reason = "$reason"
EOF
    expect_reject "$name" "$pattern" -- \
      bash "$deps" "$dir/bun.lock" "$dir/$name.toml" < /dev/null
  done <<'EOF'
osv-exception-without-ref|Canary exception without a reference.|GHSA-0000-0000-0000: reason has no Ref:
osv-exception-ref-not-a-reference|Canary exception. Ref: 123|GHSA-0000-0000-0000: Ref: 123 is not
osv-exception-ref-other-host|Canary exception. Ref: https://example.com/x|GHSA-0000-0000-0000: Ref: https://example.com/x is not
EOF

  far="$(bun -e 'console.log(new Date(Date.now() + 120 * 864e5).toISOString().slice(0, 10))')"
  cat > "$dir/too-long.toml" <<EOF
[[IgnoredVulns]]
id = "GHSA-0000-0000-0000"
effectiveUntil = $far
EOF
  expect_reject osv-exception-too-long 'missing reason' 'more than 90 days ahead' -- \
    bash "$deps" "$dir/bun.lock" "$dir/too-long.toml"

  cat > "$dir/package-override.toml" <<'EOF'
[[PackageOverrides]]
name = "lodash"
ecosystem = "npm"
ignore = true
EOF
  expect_reject osv-package-override 'only [[IgnoredVulns]] entries are allowed' -- \
    bash "$deps" "$dir/bun.lock" "$dir/package-override.toml"
}

# commit_all <repository> <message>: commits every file, as a canary author.
commit_all() {
  git -C "$1" add -A
  git -C "$1" -c user.name=canary -c user.email=canary@example.invalid \
    -c commit.gpgsign=false commit -q -m "$2"
}

case_secrets() {
  local secrets="$root/scripts/security-secrets.sh" dir token

  # A GitHub personal access token shape (36 random hex characters),
  # assembled at runtime so that no committed file matches a secret scanner.
  dir="$work/secrets-leak"
  git init -q "$dir"
  token="gh""p_$(openssl rand -hex 18)"
  printf 'export GITHUB_TOKEN=%s\n' "$token" > "$dir/deploy.sh"
  commit_all "$dir" 'canary: committed token'
  expect_reject gitleaks-committed-token 'RuleID:      github-pat' -- \
    bash "$secrets" "$dir"
  if grep -qF -- "$token" "$work/gitleaks-committed-token.log"; then
    echo "FAIL gitleaks-committed-token: the secret value appears unredacted"
    failures=$((failures + 1))
  else
    echo "       the secret value is redacted"
  fi

  # An inline `gitleaks:allow` comment must not silence a finding: an
  # exception goes through a reviewed configuration file only.
  dir="$work/secrets-inline-allow"
  git init -q "$dir"
  token="gh""p_$(openssl rand -hex 18)"
  printf 'export GITHUB_TOKEN=%s # gitleaks:allow\n' "$token" > "$dir/deploy.sh"
  commit_all "$dir" 'canary: token with an inline allow comment'
  expect_reject gitleaks-inline-allow-ignored 'RuleID:      github-pat' -- \
    bash "$secrets" "$dir"

  dir="$work/secrets-no-commit"
  git init -q "$dir"
  expect_reject gitleaks-no-commit 'no commit was scanned' -- \
    bash "$secrets" "$dir"

  # A clone of depth 1 of a two-commit history.
  local origin="$work/secrets-origin"
  git init -q "$origin"
  echo one > "$origin/file.txt"
  commit_all "$origin" one
  echo two > "$origin/file.txt"
  commit_all "$origin" two
  git clone -q --depth 1 "file://$origin" "$work/secrets-shallow"
  expect_reject gitleaks-shallow-clone 'is a shallow clone' -- \
    bash "$secrets" "$work/secrets-shallow"
}

# gitleaks_ignore <repository> <reason> <reference> <review> <fingerprint>:
# writes the repository's .gitleaksignore with one documented exception;
# an empty field leaves its comment line out.
gitleaks_ignore() {
  {
    [ -z "$2" ] || printf '# reason: %s\n' "$2"
    [ -z "$3" ] || printf '# ref: %s\n' "$3"
    [ -z "$4" ] || printf '# review: %s\n' "$4"
    printf '%s\n' "$5"
  } > "$1/.gitleaksignore"
}

# run_in <directory> <command>...: runs the command from <directory>.
run_in() (
  cd "$1" && shift && "$@"
)

case_secret_exceptions() {
  local secrets="$root/scripts/security-secrets.sh" dir fingerprint soon yesterday

  dir="$work/secrets-excepted"
  git init -q "$dir"
  printf 'export GITHUB_TOKEN=%s\n' "gh""p_$(openssl rand -hex 18)" > "$dir/deploy.sh"
  commit_all "$dir" 'canary: committed token'
  fingerprint="$(git -C "$dir" rev-parse HEAD):deploy.sh:github-pat:1"
  soon="$(bun -e 'console.log(new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10))')"
  yesterday="$(bun -e 'console.log(new Date(Date.now() - 864e5).toISOString().slice(0, 10))')"

  # A documented fingerprint silences that one finding.
  gitleaks_ignore "$dir" 'Canary token, revoked.' '#117' "$soon" "$fingerprint"
  expect_pass gitleaks-exception-documented -- bash "$secrets" "$dir"

  gitleaks_ignore "$dir" '' '#117' "$soon" "$fingerprint"
  expect_reject gitleaks-exception-without-reason "$fingerprint: missing reason" -- \
    bash "$secrets" "$dir"

  gitleaks_ignore "$dir" 'Canary token, revoked.' '#117' "$yesterday" "$fingerprint"
  expect_reject gitleaks-exception-review-past "$fingerprint: review date $yesterday is past" -- \
    bash "$secrets" "$dir"

  # Gitleaks also honours a fingerprint without its commit, which silences
  # the finding in every commit: the scope must name the commit.
  gitleaks_ignore "$dir" 'Canary token, revoked.' '#117' "$soon" 'deploy.sh:github-pat:1'
  expect_reject gitleaks-exception-without-commit \
    'deploy.sh:github-pat:1: not a <commit>:<file>:<rule>:<line> fingerprint' -- \
    bash "$secrets" "$dir"
  # Only the scanned repository's .gitleaksignore counts, the one the
  # policy check reads: Gitleaks would also read one from the current
  # directory.
  mv "$dir/.gitleaksignore" "$work/.gitleaksignore"
  gitleaks_ignore "$work" 'Canary token, revoked.' '#117' "$soon" "$fingerprint"
  expect_reject gitleaks-ignore-outside-repository 'RuleID:      github-pat' -- \
    run_in "$work" bash "$secrets" "$dir"
  rm "$work/.gitleaksignore"

  # A config that does not extend the default rules replaces them: the
  # token would go unreported.
  printf '[[rules]]\nid = "canary-rule"\nregex = %s\n' "'''canary-[0-9]{40}'''" > "$dir/.gitleaks.toml"
  expect_reject gitleaks-config-without-default-rules '[extend] useDefault = true' -- \
    bash "$secrets" "$dir"

  # Every other exception form is refused even with the default rules
  # kept. Gitleaks 8.30.1 honours each of them: any allowlist, global or
  # per rule, whatever its keys (paths, regexes, stopwords, commits…);
  # disabledRules; a rule that reuses a default rule's id, which replaces
  # that rule; and an [extend] path or url, which stands in for the default
  # base (without useDefault, the token goes unreported).
  # The documented fingerprint is back, so the config alone must fail.
  local commit
  commit="$(git -C "$dir" rev-parse HEAD)"
  gitleaks_ignore "$dir" 'Canary token, revoked.' '#117' "$soon" "$fingerprint"
  while IFS='|' read -r name config pattern; do
    printf '[extend]\nuseDefault = true\n%b' "$config" > "$dir/.gitleaks.toml"
    expect_reject "$name" "$pattern" -- bash "$secrets" "$dir" < /dev/null
  done <<EOF
gitleaks-config-allowlist-paths|\n[[allowlists]]\npaths = ['''deploy\\\\.sh''']\n|.gitleaks.toml: [[allowlists]] silences findings
gitleaks-config-allowlist-regexes|\n[[allowlists]]\nregexes = ['''^gh''']\n|.gitleaks.toml: [[allowlists]] silences findings
gitleaks-config-allowlist-stopwords|\n[[allowlists]]\nstopwords = ['''gh''']\n|.gitleaks.toml: [[allowlists]] silences findings
gitleaks-config-allowlist-commits|\n[[allowlists]]\ncommits = ['$commit']\n|.gitleaks.toml: [[allowlists]] silences findings
gitleaks-config-legacy-allowlist|\n[allowlist]\ncommits = ['$commit']\n|.gitleaks.toml: [allowlist] silences findings
gitleaks-config-rule-allowlists|\n[[rules]]\nid = 'astro-gram-canary'\nregex = '''canary-[0-9]{40}'''\n[[rules.allowlists]]\ncommits = ['$commit']\n|rule astro-gram-canary: [[rules.allowlists]] silences findings
gitleaks-config-rule-allowlist|\n[[rules]]\nid = 'astro-gram-canary'\nregex = '''canary-[0-9]{40}'''\n[rules.allowlist]\nstopwords = ['''gh''']\n|rule astro-gram-canary: [rules.allowlist] silences findings
gitleaks-config-rule-override|\n[[rules]]\nid = 'github-pat'\nregex = '''never-[0-9]{99}'''\n|rule github-pat: an added rule's id must start with astro-gram-
gitleaks-config-disabled-rules|disabledRules = ['github-pat']\n|[extend] disabledRules turns rules off
gitleaks-config-extend-path|path = 'base.toml'\n|[extend] path replaces the default rules
gitleaks-config-extend-url|url = 'https://example.invalid/gitleaks.toml'\n|[extend] url replaces the default rules
EOF

  # An added rule of our own, with the default rules kept, is not an
  # exception: the documented fingerprint still applies, and the default
  # github-pat rule still reports anything else.
  printf '[extend]\nuseDefault = true\n\n[[rules]]\nid = "astro-gram-canary"\nregex = %s\n' \
    "'''canary-[0-9]{40}'''" > "$dir/.gitleaks.toml"
  expect_pass gitleaks-config-own-rule -- bash "$secrets" "$dir"
  rm "$dir/.gitleaks.toml"

  # A GitHub issue URL is a valid reference too.
  gitleaks_ignore "$dir" 'Canary token, revoked.' \
    'https://github.com/canary/canary/issues/117' "$soon" "$fingerprint"
  expect_pass gitleaks-exception-issue-url -- bash "$secrets" "$dir"
}

# A Git work tree holding a copy of the directories security:sast scans,
# where Semgrep resolves the `paths:` of the local rules.
new_sast_project() {
  local dir="$work/$1"
  mkdir -p "$dir/examples/basic"
  cp -R "$root/src" "$root/scripts" "$dir/"
  cp -R "$root/examples/basic/src" "$dir/examples/basic/"
  git init -q "$dir"
  git -C "$dir" add -A
  echo "$dir"
}

case_sast() {
  local sast="$root/scripts/security-sast.sh" dir

  # A new unescaped sink in a component the registry rules cannot parse.
  dir="$(new_sast_project sast-new-sink)"
  printf '<div set:html={Astro.props.note} />\n' >> "$dir/src/components/GramSteps.astro"
  git -C "$dir" add -A
  expect_reject semgrep-astro-new-sink 'astro-set-html' 'GramSteps.astro' -- \
    bash "$sast" "$dir"

  # A second sink in a reviewed component: only the reviewed one is allowed.
  dir="$(new_sast_project sast-second-sink)"
  printf '<p set:html={Astro.props.caption} />\n' >> "$dir/src/components/GramRecipe.astro"
  git -C "$dir" add -A
  expect_reject semgrep-astro-second-sink 'astro-set-html-gram-recipe' -- \
    bash "$sast" "$dir"

  # A registry finding (code evaluated from the URL), which an inline
  # nosemgrep comment must not silence. The registry rule needs a value it
  # does not know: it does not report `eval` of a plain parameter.
  dir="$(new_sast_project sast-registry)"
  cat > "$dir/src/evaluate.ts" <<'EOF'
export function evaluateFragment(): unknown {
  return eval(location.hash); // nosemgrep
}
EOF
  git -C "$dir" add -A
  expect_reject semgrep-registry-eval 'detect-eval-with-expression' 'src/evaluate.ts' -- \
    bash "$sast" "$dir"

  # A partial analysis must not pass: one unparsable file among valid ones.
  # Semgrep only parses a file holding a string some rule needs, hence the
  # `eval` and `innerHTML`; without them it skips the file silently, and no
  # rule could match it anyway.
  dir="$(new_sast_project sast-unparsable)"
  printf 'export function f( {\n  document.body.innerHTML = eval(location.hash ;;;\n' > "$dir/src/unparsable.ts"
  git -C "$dir" add -A
  expect_reject semgrep-unparsable-file 'Semgrep error (PartialParsing, warn) in src/unparsable.ts' -- \
    bash "$sast" "$dir"

  # A tracked target Semgrep leaves out (here through a .semgrepignore) is
  # not analysed: it must fail rather than pass on the files that were.
  dir="$(new_sast_project sast-target-left-out)"
  printf 'src/view.ts\n' > "$dir/.semgrepignore"
  git -C "$dir" add -A
  expect_reject semgrep-target-left-out 'not scanned' 'src/view.ts' -- \
    bash "$sast" "$dir"

  dir="$work/sast-empty"
  mkdir -p "$dir/src" "$dir/scripts" "$dir/examples/basic/src"
  git init -q "$dir"
  expect_reject semgrep-no-target 'no target was scanned' -- \
    bash "$sast" "$dir"
}

case_repository_scanners() {
  expect_pass osv-exception-policy -- bun "$root/scripts/check-osv-exceptions.mjs" "$root/osv-scanner.toml"
  expect_pass security:dependencies -- bun run --cwd "$root" security:dependencies
  expect_pass gitleaks-exception-policy -- bun "$root/scripts/check-gitleaks-exceptions.mjs" "$root"
  expect_pass security:secrets -- bun run --cwd "$root" security:secrets
  expect_pass security:sast -- bun run --cwd "$root" security:sast
}

main() {
  case_workflows_lint
  case_workflows_security
  case_repository_workflows
  case_dependencies
  case_secrets
  case_secret_exceptions
  case_sast
  case_repository_scanners
  if [ "$failures" -gt 0 ]; then
    echo "$failures self-test case(s) failed"
    exit 1
  fi
  echo "All security self-test cases passed"
}

main "$@"
