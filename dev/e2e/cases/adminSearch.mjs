// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case adminSearch: the search for "Additionally allowed single users" on the admin page fails (offline, server
// error). The open list says so instead of "Nobody found.", drops the accounts of an earlier search and offers "Try
// again" (a tap, a click, or Enter in the field), which then finds the account. Phone and laptop.

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { ADMIN, ADMIN_PAGE, OUT, api, expect, expectEqual, press, resetAccess, runLanguage, sleep, tr, until } from '../lib/harness.mjs'

const SEARCH = '**/admin/users?*'
const FAILURES = {
	offline: (route) => route.abort('internetdisconnected'),
	'server error': (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }),
}

async function shot(page, name) {
	if (process.env.HIMITSU_E2E_SHOTS !== '1') return
	const dir = join(OUT, 'admin-search-shots')
	mkdirSync(dir, { recursive: true })
	await page.screenshot({ path: join(dir, `${runLanguage()}-${page.e2eLabel}-${name}.png`) })
}

async function run(world, device, scheme) {
	const page = await world.page(ADMIN, device, scheme)
	await page.goto(ADMIN_PAGE)
	const field = page.locator('.sv-admin__field').nth(1)
	const input = field.locator('.vs__search input, input.vs__search').first()
	await input.waitFor()
	const menu = page.locator('.vs__dropdown-menu')
	const failed = menu.locator('.sv-voters__failed')
	const retry = failed.getByRole('button', { name: tr('Try again') })
	const entries = async () => (await menu.locator('.vs__dropdown-option').allTextContents()).map((s) => s.replace(/\s+/g, ''))
	const offered = (uid, what) => until(async () => (await entries()).includes(uid), `${what}: ${uid} offered`)
	// before anything is typed the list asks for a name, then it searches; only an answer without a hit is "Nobody found."
	await press(page, input)
	const says = async () => (await menu.innerText()).trim()
	expectEqual(await says(), tr('Type a name to search for people.'), `${device}: the untouched list`)
	await shot(page, 'untouched')
	let answered
	const waiting = new Promise((resolve) => { answered = resolve })
	await page.route(SEARCH, async (route) => { await waiting; await route.fulfill({ json: [] }) })
	await input.fill('x')
	expectEqual(await says(), tr('Type a name to search for people.'), `${device}: one letter`)
	await input.fill('xyz')
	await until(async () => (await says()) === tr('Searching …'), `${device}: says that it searches`)
	await sleep(500)
	expectEqual(await says(), tr('Searching …'), `${device}: before the answer`)
	answered()
	await until(async () => (await says()) === tr('Nobody found.'), `${device}: nobody found`)
	await page.unroute(SEARCH)
	await input.fill('')
	for (const [what, answer] of Object.entries(FAILURES)) {
		const at = `${device} ${scheme}, ${what}`
		await press(page, input)
		await input.fill('e2e-voter')
		await offered('e2e-voter2', at)
		await page.route(SEARCH, answer)
		await input.fill('e2e-outsider')
		await failed.waitFor()
		expectEqual((await menu.innerText()).replace(/\s+/g, ' ').trim(), `${tr('The search for people failed.')} ${tr('Try again')}`, `${at}: all the list says`)
		expectEqual((await field.locator('[role="status"]').last().textContent()).trim(), tr('The search for people failed.'), `${at}: what a screen reader hears`)
		await until(async () => {
			const seen = await failed.evaluate((li) => [...li.querySelectorAll('p, button')].map((el) => {
				const r = el.getBoundingClientRect(), m = li.closest('.vs__dropdown-menu').getBoundingClientRect()
				const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
				return { inside: r.left >= m.left && r.right <= m.right && r.top >= m.top && r.bottom <= m.bottom && r.top >= 0 && r.bottom <= innerHeight && r.right <= innerWidth, free: el === hit || el.contains(hit), height: r.height }
			}))
			if (!seen.every((s) => s.inside && s.free) || seen[1].height < 44) throw new Error(JSON.stringify(seen))
			return true
		}, `${at}: message and button wholly in view, the button 44 px high`)
		await shot(page, what.replace(' ', '-'))

		let release
		const held = new Promise((resolve) => { release = resolve })
		await page.unroute(SEARCH)
		await page.route(SEARCH, async (route) => { await held; await route.continue() })
		if (what === 'server error') await input.press('Enter')
		else await press(page, retry)
		await menu.getByText(tr('Searching …')).waitFor()
		expectEqual(await failed.count(), 0, `${at}: the message while searching again`)
		release()
		await offered('e2e-outsider', at)
		expectEqual([await input.inputValue(), await input.evaluate((el) => el === document.activeElement)], ['e2e-outsider', true], `${at}: term and focus after "Try again"`)
		await page.unroute(SEARCH)
		await input.fill('')
	}
	// found after the retry, the account can be allowed
	await input.fill('e2e-outsider')
	await offered('e2e-outsider', device)
	await sleep(800)
	await press(page, menu.locator('.vs__dropdown-option', { hasText: 'e2e-outsider' }))
	await until(async () => (await api(ADMIN, 'GET', '/admin/settings')).allowedUsers.some((u) => u.id === 'e2e-outsider'), `${device}: the account is allowed`)
}

export async function adminSearch(world) {
	try {
		for (const [device, scheme] of [['phone', 'dark'], ['laptop', 'light']]) {
			await api(ADMIN, 'POST', '/admin/settings', { restricted: true, groups: [], users: [] })
			await run(world, device, scheme)
		}
	} finally {
		await resetAccess().catch(() => {})
	}
}
