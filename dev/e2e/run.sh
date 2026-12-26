#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 hotochan123
# SPDX-License-Identifier: AGPL-3.0-or-later
#
# Browser tests of Himitsu (dev/e2e/e2e.mjs): Playwright (Chromium) drives the poll list, the create wizard,
# voting in every mode, results, CSV export, closing, deleting and the admin settings page on a laptop, a
# tablet and a phone, light and dark. The factory check "e2e".
#
#   dev/e2e/run.sh                              # own throwaway Nextcloud (≈ 1–2 min install), then the cases
#   HIMITSU_E2E_ONLY=wizard,vote dev/e2e/run.sh
#   HIMITSU_E2E_URL=http://127.0.0.1:18644 HIMITSU_E2E_ADMIN_PASS=… dev/e2e/run.sh
#                                               # against a running factory dev stack instead (no stack of its own)
#
# Default mode starts exactly two containers of its own, himitsu-e2e-<pid> (Nextcloud IMAGE, SQLite) and
# himitsu-e2e-<pid>-redis, on the default bridge without a published port, copies the app from this checkout
# into custom_apps/himitsu (as the release archive ships it) and removes both on exit (also on Ctrl-C; KEEP=1
# keeps them). The browser runs in a third container, himitsu-e2e-<pid>-browser
# (mcr.microsoft.com/playwright:v1.49.1-jammy), inside the network namespace of the Nextcloud container: it
# opens http://localhost, a trusted domain and a secure context. In URL mode the browser container uses the
# host network and opens only HIMITSU_E2E_URL. There is no default URL and no default container: production
# is never addressed.
#
# The test accounts (e2e-owner, e2e-voter, e2e-outsider; groups e2e-team, e2e-other) are created by the
# browser run through the provisioning API with the admin account, with a random password per run.
#
# playwright-core (dev/e2e/package-lock.json) lives in the Docker volume himitsu-e2e-node-1.49.1, filled by
# `npm ci` on the first run (needs the registry once), offline afterwards.
#
# Env: IMAGE (nextcloud:34-apache), KEEP=1, HIMITSU_E2E_URL / _ADMIN (admin) / _ADMIN_PASS, and the knobs of
# e2e.mjs (HIMITSU_E2E_ONLY, HIMITSU_E2E_TIMEOUT, HIMITSU_E2E_SELFTEST, HIMITSU_E2E_SHOTS), passed through.
# Output: one line per case (ok <case> / FAIL <case>: <message>), last line E2E <ok>/<failed>; the report and
# screenshots of each red case go to a fresh directory named on stderr.
# Exit: 0 all green, 1 a case failed, 2 the stack or the browser did not come up or the create limit is on.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
APP="$PWD"
IMAGE="${IMAGE:-nextcloud:34-apache}"
PW_IMAGE="mcr.microsoft.com/playwright:v1.49.1-jammy"
PW_VOLUME="himitsu-e2e-node-1.49.1"
C="himitsu-e2e-$$"
OUT="$(mktemp -d "${TMPDIR:-/tmp}/himitsu-e2e.XXXXXX")"
log() { echo "[e2e] $*" >&2; }
fail() { echo "e2e: $*" >&2; exit 2; }

cleanup() {
	local rc=$?
	if [ "${KEEP:-}" = 1 ]; then
		log "KEEP=1: containers ${C:?}, ${C:?}-redis stay (docker rm -fv to remove)"
		docker rm -f "${C:?}-browser" >/dev/null 2>&1 || true
	else
		docker rm -fv "${C:?}-browser" "${C:?}" "${C:?}-redis" >/dev/null 2>&1 || true
	fi
	log "outputs: $OUT"
	exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

docker image inspect "$PW_IMAGE" >/dev/null 2>&1 || docker pull -q "$PW_IMAGE" >/dev/null 2>&1 \
	|| fail "image $PW_IMAGE missing and cannot be pulled"

# playwright-core into its volume, once
if ! docker run --rm -v "$PW_VOLUME:/deps" "$PW_IMAGE" test -f /deps/node_modules/playwright-core/package.json; then
	log "filling volume $PW_VOLUME (npm ci)"
	docker run --rm -v "$PW_VOLUME:/deps" -v "$APP/dev/e2e:/src:ro" -e PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 "$PW_IMAGE" \
		sh -c 'cp /src/package.json /src/package-lock.json /deps/ && cd /deps && npm ci --no-audit --no-fund' >&2 \
		|| fail "npm ci of playwright-core failed"
fi

ADMIN_NAME="${HIMITSU_E2E_ADMIN:-admin}"
if [ -n "${HIMITSU_E2E_URL:-}" ]; then
	[ -n "${HIMITSU_E2E_ADMIN_PASS:-}" ] || fail "HIMITSU_E2E_URL needs HIMITSU_E2E_ADMIN_PASS (the admin's password)"
	URL="$HIMITSU_E2E_URL"
	ADMIN_PASS="$HIMITSU_E2E_ADMIN_PASS"
	NET=(--network host)
	log "against $URL (no stack of its own)"
else
	if ! compgen -G "js/*.js" >/dev/null; then
		log "no bundles in js/: npm run build"
		npm run build >&2 || fail "npm run build failed"
	fi
	pw() { head -c 18 /dev/urandom | base64 | tr -d '/+=' | head -c 20; }
	REDIS_PASS="$(pw)"; ADMIN_PASS="$(pw)"
	docker run -d --name "$C-redis" redis:7-alpine redis-server --requirepass "$REDIS_PASS" >/dev/null \
		|| fail "redis did not start"
	docker run -d --name "$C" --link "$C-redis:redis" \
		-e NEXTCLOUD_ADMIN_USER="$ADMIN_NAME" -e NEXTCLOUD_ADMIN_PASSWORD="$ADMIN_PASS" -e NEXTCLOUD_TRUSTED_DOMAINS=localhost \
		-e SQLITE_DATABASE=nextcloud -e REDIS_HOST=redis -e REDIS_HOST_PASSWORD="$REDIS_PASS" "$IMAGE" >/dev/null \
		|| fail "Nextcloud container did not start ($IMAGE)"
	log "$C: Nextcloud $IMAGE installs (≈ 1–2 min)"
	occ() { docker exec -u www-data "$C" php occ "$@"; }
	for _ in $(seq 180); do
		occ status --output=json 2>/dev/null | grep -q '"installed":true' && break
		docker inspect -f '{{.State.Running}}' "$C" 2>/dev/null | grep -q true || fail "Nextcloud container stopped"
		sleep 2
	done
	occ status --output=json 2>/dev/null | grep -q '"installed":true' || fail "Nextcloud did not finish installing"
	# "installed" is not the end yet: the image's entrypoint still writes config.php (trusted domains) and starts
	# Apache last. A setting written before that can get lost.
	up=""
	for _ in $(seq 60); do
		docker exec "$C" curl -sf -o /dev/null http://localhost/status.php && { up=1; break; }
		sleep 1
	done
	[ -n "$up" ] || fail "Apache in the Nextcloud container does not answer"
	occ config:system:set has_internet_connection --value=false --type=boolean >/dev/null
	occ config:system:set appstoreenabled --value=false --type=boolean >/dev/null
	occ config:system:set default_language --value=en >/dev/null
	# three language passes (en, de, de_DE) create more polls per account and hour than the app's create limit
	# (30/h) allows; the limits themselves are checked by dev/it (31st create, 61st vote -> 429). e2e.mjs
	# checks before the first case that the create limit is really off
	occ config:system:set ratelimit.protection.enabled --value=false --type=boolean >/dev/null
	occ background:cron >/dev/null
	# the welcome dialog of a fresh account would lie over the app
	occ app:disable firstrunwizard >/dev/null 2>&1 || true
	# only what runs on the server, as in the release archive (a mounted checkout would bring vendor/ and src/)
	tar -C "$APP" --exclude=./node_modules --exclude=./vendor --exclude=./src --exclude=./dev --exclude=./tests \
		--exclude=./.git --exclude=./build --exclude=./factory --exclude=./docs --exclude='*.map' -cf - . \
		| docker exec -i "$C" sh -c 'rm -rf /var/www/html/custom_apps/himitsu && mkdir -p /var/www/html/custom_apps/himitsu \
			&& tar -xf - -C /var/www/html/custom_apps/himitsu && chown -R www-data:www-data /var/www/html/custom_apps/himitsu' \
		|| fail "copying the app failed"
	out="$(occ app:enable himitsu 2>&1)" || fail "occ app:enable himitsu failed: $out"
	# Right after app:enable the web server may still answer 404 on the app's routes. Probe with another Host
	# header (localhost:1) so the route cache of "localhost", which the browser uses, is not filled without it.
	ready=""
	code=""
	for _ in $(seq 60); do
		code="$(docker exec "$C" curl -s -o /dev/null -w '%{http_code}' -H 'Host: localhost:1' -H 'OCS-APIRequest: true' \
			http://127.0.0.1/index.php/apps/himitsu/api/1.0/polls || true)"
		[ "$code" = 401 ] && { ready=1; break; }
		sleep 1
	done
	[ -n "$ready" ] || fail "Himitsu's API does not answer 401 to an anonymous request (last HTTP $code)"
	URL="http://localhost"
	NET=(--network "container:$C")
fi

log "browser cases against $URL"
set +e
docker run --rm --init --name "$C-browser" "${NET[@]}" --shm-size=1g \
	-v "$APP/dev/e2e:/work:ro" -v "$APP/l10n:/l10n:ro" -v "$PW_VOLUME:/deps:ro" -v "$OUT:/out" \
	-e HIMITSU_E2E_URL="$URL" -e HIMITSU_E2E_ADMIN="$ADMIN_NAME" -e HIMITSU_E2E_ADMIN_PASS="$ADMIN_PASS" \
	-e HIMITSU_E2E_ONLY -e HIMITSU_E2E_LANGS -e HIMITSU_E2E_L10N=/l10n -e HIMITSU_E2E_TIMEOUT -e HIMITSU_E2E_SELFTEST -e HIMITSU_E2E_SHOTS \
	-e HIMITSU_E2E_PW=/deps/node_modules/playwright-core/index.mjs -e HIMITSU_E2E_OUT=/out \
	-w /work "$PW_IMAGE" node /work/e2e.mjs
rc=$?
set -e
# 0 and 1 come from e2e.mjs; anything else (no browser, crash) counts as "did not come up"
case "$rc" in 0 | 1) exit "$rc" ;; 130) exit 130 ;; *) fail "browser run ended with exit $rc" ;; esac
