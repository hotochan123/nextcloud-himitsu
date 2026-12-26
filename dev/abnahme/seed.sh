#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 hotochan123
# SPDX-License-Identifier: AGPL-3.0-or-later
#
# The acceptance data set of Himitsu (nc-factory factory/RULES.md "Acceptance run before every release"): loads
# a data set as on a real server into a RUNNING dev stack of the nc-factory (factory/devstack.sh, any
# database). factory.json "abnahme.seed" names this script; see dev/abnahme/README.md.
#
#   dev/abnahme/seed.sh <ns>          e.g. dev/abnahme/seed.sh himb (stack ncf-himb-*)
#
# Idempotent (a second run builds nothing twice and ends with the same figures), ≈ 2–3 min on the first run.
# Starts and stops no stack; touches only the containers ncf-<ns>-* and their 127.0.0.1 port. The protected
# namespace try is refused. Passwords never reach a command line: they go to occ and node in the environment.
#
# Exit: 0 done (figures and pages on stdout), 1 a step failed, 2 no such stack or bad arguments.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
REPO="$(cd "$HERE/../.." && pwd -P)"
die() { echo "abnahme seed: $1" >&2; exit "${2:-1}"; }

NS="${1:-}"
[[ "$NS" =~ ^[a-z][a-z0-9]{1,11}$ ]] || die "usage: dev/abnahme/seed.sh <ns> (namespace of a running dev stack)" 2
[ "$NS" != try ] || die "namespace try is the shared test instance, never seeded" 2
if [ -z "${NCF_HOME:-}" ]; then
	d="$REPO"
	while [ "$d" != / ]; do
		d="$(dirname "$d")"
		[ -x "$d/nc-factory/factory/devstack.sh" ] && { NCF_HOME="$d/nc-factory"; break; }
	done
fi
DEVSTACK="${NCF_HOME:-}/factory/devstack.sh"
[ -x "$DEVSTACK" ] || die "no nc-factory devstack.sh (set NCF_HOME)" 2
command -v jq >/dev/null || die "jq is needed" 2
command -v node >/dev/null || die "node is needed" 2
NC="ncf-$NS-nc"
[ "$(docker inspect -f '{{.State.Running}}' "$NC" 2>/dev/null)" = true ] || die "no running stack $NS (container $NC)" 2
[ "$(docker inspect -f '{{.State.Running}}' "ncf-$NS-redis" 2>/dev/null)" = true ] || die "no running stack $NS (container ncf-$NS-redis)" 2
ENV_JSON="$("$DEVSTACK" env "$NS" 2>/dev/null)" || die "no env of stack $NS (factory/devstack.sh env $NS)" 2
URL="$(jq -r .url <<<"$ENV_JSON")"
[[ "$URL" =~ ^http://127\.0\.0\.1:[0-9]+$ ]] || die "stack $NS has no local address ($URL)" 2
docker exec -u www-data "$NC" php occ app:list --output=json 2>/dev/null | jq -e '.enabled.himitsu' >/dev/null \
	|| die "himitsu is not enabled in stack $NS" 2

ABNAHME_NS="$NS" ABNAHME_URL="$URL" ABNAHME_PASS="$(jq -r .users.alice <<<"$ENV_JSON")" ABNAHME_ADMIN_PASS="$(jq -r .admin.pass <<<"$ENV_JSON")" \
	exec node "$REPO/dev/abnahme/seed.mjs"
