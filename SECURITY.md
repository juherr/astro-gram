# Security policy

astro-gram is maintained by one person, in the open. This page says how to report a security
problem privately, what is in scope, and what to do with a leaked credential.

## Supported versions

No version of astro-gram has been released yet: the package is private and unpublished until its
first public release ([#11](https://github.com/juherr/astro-gram/issues/11)).

Once releases exist, security fixes go to the latest released minor version only, as a patch
release of that minor (or as the next minor when the fix cannot be made compatibly). astro-gram
is before 1.0: following semantic versioning, a minor release may contain breaking changes, which
the [changelog](CHANGELOG.md) announces. Upgrade to the latest release to receive a fix.

## Reporting a vulnerability

**Do not open a public issue, pull request or discussion for a vulnerability**, and do not
describe it in a public comment.

The only reporting channel is GitHub's private vulnerability reporting: on the repository's
**Security** tab, choose **Report a vulnerability**. It opens a private advisory visible only to
you and the maintainer. This channel is enabled when the repository becomes public
([#110](https://github.com/juherr/astro-gram/issues/110)); there is no other channel, and no
e-mail address for security reports.

Include what you can of:

- the astro-gram version or commit, and the versions of Astro, the `@gram-lang/*` packages and
  Node.js;
- the entry point involved (`astro-gram/loader`, `astro-gram/components`, `astro-gram/json-ld`,
  `astro-gram/meta`, a stylesheet) and the configuration used;
- a minimal reproduction: a `.gram` file, a site configuration, a command;
- what an attacker could achieve, and under which conditions.

Use made-up recipes and data in the reproduction: no private recipe content, credentials or
tokens.

No response time is guaranteed. Reports are handled on a best-effort basis by a single
maintainer.

## Coordinated disclosure

- Keep the report private until a fix is released, or until you and the maintainer agree on a
  disclosure date.
- The maintainer confirms or declines the report in the private advisory, prepares the fix there
  or in a private fork, and publishes the advisory with the fixed release.
- Credit is given in the advisory and the changelog if you want it.
- Do not access, modify or delete data that is not yours while investigating, and test only
  against sites and accounts you own.

## Leaked or compromised credentials

If you find a credential in this repository, its history, a pull request or a CI log (an npm
token, a GitHub token, a Codecov token), report it through the channel above. Do not post it,
test it or use it anywhere.

If you leaked one yourself in a contribution, revoke or rotate it at its issuer first: rewriting
Git history does not un-publish a secret that was pushed. Then say so in your pull request, without
repeating the value.

The repository scans for secrets: Gitleaks runs over the whole history in CI (`bun run
security:secrets`, see [CONTRIBUTING.md](CONTRIBUTING.md#security-checks)), and GitGuardian's
GitHub App checks every pull request. Neither replaces revocation.

## Scope

In scope: the code of this repository, as shipped in the npm package (`src/`), and the
repository's workflows and release process (`.github/workflows/`).

Out of scope here, and to be reported upstream:

- **Gram** (the `@gram-lang/*` packages: parser, modules, kitchen, renderer, i18n…): see
  [Gram's security policy](https://git.gram-lang.org/gram-lang/gram/src/branch/main/SECURITY.md).
  If astro-gram uses a Gram package in an unsafe way, report it here.
- **Astro** and its integrations: see
  [Astro's security policy](https://github.com/withastro/astro/security/policy).
- Other dependencies: report to their maintainers. Known advisories in `bun.lock` are already
  checked by OSV-Scanner in CI.
- The example site (`examples/basic`) and its demo deployment, which hold no user data.

## Limitations

- astro-gram runs at build time on recipe files, modules and configuration that the README's
  [*Trust boundary*](README.md#trust-boundary) treats as trusted author input. It confines what
  it reads to the collection's `base` and refuses unsafe values, but it does not sanitize what an
  author writes: a site that builds recipes from untrusted sources must review them first.
- `GramRecipe` inserts the HTML of `@gram-lang/renderer`, escaped by Gram and not sanitized
  again by astro-gram.
- While the repository is private, private vulnerability reporting, GitHub secret scanning and
  code scanning are unavailable; they are to be enabled at the public release (#110).
