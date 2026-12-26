// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later

const APP_PATH = '/apps/himitsu'

/**
 * The base of the client router: the part of the page's path up to and including /apps/himitsu, so the app
 * works under both forms Nextcloud serves it (/apps/himitsu/… and /index.php/apps/himitsu/…, also below a
 * sub folder). A path without the app's segment gives the fallback (generateUrl('/apps/himitsu')).
 *
 * @param {string} pathname window.location.pathname
 * @param {string} fallback base when the path does not contain the app's segment
 * @return {string}
 */
export function routerBase(pathname, fallback) {
	let from = 0
	for (;;) {
		const at = pathname.indexOf(APP_PATH, from)
		if (at < 0) return fallback
		const end = at + APP_PATH.length
		if (end === pathname.length || pathname[end] === '/') return pathname.slice(0, end)
		from = at + 1
	}
}
