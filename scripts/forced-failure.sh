#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Julien Herr
#
# SPDX-License-Identifier: GPL-3.0-or-later

# Throwaway (#149): an unquoted expansion (shellcheck SC2086) to see
# security-gate fail through the workflows job. Never merged.
echo $1
