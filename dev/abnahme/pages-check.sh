#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 hotochan123
# SPDX-License-Identifier: AGPL-3.0-or-later
#
# Checks the acceptance data set in the browser: every page of factory.json "abnahme.pages", resolved by the last
# seed of this stack (dev/abnahme/.state/<ns>-pages.json), opens in its role and shows the data
# (dev/abnahme/pages-check.mjs). Run after dev/abnahme/seed.sh <ns>.
#
#   dev/abnahme/pages-check.sh <ns>      e.g. dev/abnahme/pages-check.sh himb
#
# The browser runs in a throwaway container of mcr.microsoft.com/playwright:v1.49.1-jammy on the host network and
# opens only the stack's 127.0.0.1 address; playwright-core comes from the volume of dev/e2e (himitsu-e2e-node-1.49.1,
# filled by dev/e2e/run.sh). Shots go to a fresh directory named on stderr.
# Exit: 0 every page ok, 1 a page failed, 2 no stack, no seed or no browser.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
REPO="$(cd "$HERE/../.." && pwd -P)"
die() { echo "pages-check: $1" >&2; exit 2; }
NS="${1:-}"
[[ "$NS" =~ ^[a-z][a-z0-9]{1,11}$ ]] && [ "$NS" != try ] || die "usage: dev/abnahme/pages-check.sh <ns>"
PAGES="$HERE/.state/$NS-pages.json"
[ -f "$PAGES" ] || die "no seed for stack $NS yet (dev/abnahme/seed.sh $NS)"
if [ -z "${NCF_HOME:-}" ]; then
	d="$REPO"
	while [ "$d" != / ]; do
		d="$(dirname "$d")"
		[ -x "$d/nc-factory/factory/devstack.sh" ] && { NCF_HOME="$d/nc-factory"; break; }
	done
fi
ENV_JSON="$("${NCF_HOME:-}/factory/devstack.sh" env "$NS" 2>/dev/null)" || die "no running stack $NS"
PW_IMAGE="mcr.microsoft.com/playwright:v1.49.1-jammy"
PW_VOLUME="himitsu-e2e-node-1.49.1"
docker run --rm -v "$PW_VOLUME:/deps:ro" "$PW_IMAGE" test -f /deps/node_modules/playwright-core/package.json \
	|| die "volume $PW_VOLUME has no playwright-core (run dev/e2e/run.sh once)"
OUT="$(mktemp -d "${TMPDIR:-/tmp}/himitsu-abnahme-pages.XXXXXX")"
chmod 777 "$OUT"
echo "pages-check: shots in $OUT" >&2
ABNAHME_PASS="$(jq -r .users.alice <<<"$ENV_JSON")" ABNAHME_ADMIN_PASS="$(jq -r .admin.pass <<<"$ENV_JSON")" \
docker run --rm --init --network host --shm-size=1g \
	-v "$HERE:/work:ro" -v "$PW_VOLUME:/deps:ro" -v "$OUT:/out" \
	-e ABNAHME_URL="$(jq -r .url <<<"$ENV_JSON")" -e ABNAHME_PASS -e ABNAHME_ADMIN_PASS \
	-e ABNAHME_PAGES="/work/.state/$NS-pages.json" -e ABNAHME_OUT=/out \
	-e ABNAHME_PW=/deps/node_modules/playwright-core/index.mjs \
	-w /work "$PW_IMAGE" node /work/pages-check.mjs
