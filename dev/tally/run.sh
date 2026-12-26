#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 hotochan123
# SPDX-License-Identifier: AGPL-3.0-or-later
#
# Tally reference (the factory check "tally-reference"): a second, independently written count of all seven
# voting methods against Himitsu's own, on several thousand seeded and boundary cases.
#
#   dev/tally/run.sh          # needs Docker, Node and vendor/ (composer install)
#
# cases.mjs      the polls and ballots (fixed seed: every run has the same ones)
# reference.mjs  the reference count, written from the rules in docs/FEATURES.md, not from the PHP code
# count.php      Himitsu's count: the real PollService::getResults() in a php:8.3-cli container
# mutants.mjs    deliberately wrong copies of the server code; each one has to be noticed
# check.mjs      runs and compares all of it
#
# Last line "Tally reference <cases> cases, <n> differences, <n>/<n> boundary situations, <n>/<n> wrong copies noticed".
# Exit: 0 all green, 1 a difference, a situation never reached or a wrong copy not noticed, 2 a tool is missing.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
for t in docker node; do command -v "$t" >/dev/null 2>&1 || { echo "tally reference: $t missing" >&2; exit 2; }; done
[ -f vendor/autoload.php ] || { echo "tally reference: vendor/ missing (composer install)" >&2; exit 2; }
TMP="$(mktemp -d "${TMPDIR:-/tmp}/himitsu-tally.XXXXXX")"
trap 'rm -rf "${TMP:?}"' EXIT
node dev/tally/check.mjs "$TMP"
