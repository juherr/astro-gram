// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// The reference a security exception must carry, shared by
// check-osv-exceptions.mjs (`Ref:` in `reason`) and
// check-gitleaks-exceptions.mjs (`# ref:`): `#<n>`, or the GitHub URL of
// an issue or pull request (`/issues/<n>` or `/pull/<n>`).

export const REFERENCE = /^(#\d+|https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/(pull|issues)\/\d+)$/;

export const REFERENCE_FORMS = '#<n>, or a GitHub issue or pull request URL';
