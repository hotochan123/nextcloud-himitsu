// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case peopleSearch: the people search of the create wizard fails (offline, server error, rate limit). The open list
// says so instead of "Nobody found", keeps the own groups, drops the people of an earlier search and offers "Try again"
// (a tap, a click, or Enter in the field). A late failure of an older term changes nothing. With more own groups than
// the list shows, the arrow keys keep the highlighted one in view. Phone, tablet and laptop.

import { TEAM, expect, expectEqual, press, sleep, tr, until } from '../lib/harness.mjs'
import { openWizard, pickVoter } from '../lib/flows.mjs'

const SEARCH = '**/sources/users?*'
const FAILURES = {
	offline: [(route) => route.abort('internetdisconnected'), 'The search for people failed.'],
	'server error': [(route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }), 'The search for people failed.'],
	'rate limit': [(route) => route.fulfill({ status: 429, contentType: 'application/json', body: '[]' }), 'Too many searches in the last hour. Please try again later.'],
}

async function run(world, device, scheme) {
	const on = `${device} ${scheme}`
	const page = await world.page('e2e-owner', device, scheme)
	const wiz = await openWizard(page)
	const input = wiz.locator('input#sv-voters')
	const menu = page.locator('.vs__dropdown-menu')
	const failed = menu.locator('.sv-voters__failed')
	const retry = failed.getByRole('button', { name: tr('Try again') })
	const entries = async () => (await menu.locator('.vs__dropdown-option').allTextContents()).map((s) => s.replace(/\s+/g, ''))
	const offered = (uid) => until(async () => (await entries()).includes(uid), `${on}: ${uid} offered`)
	const quorumTop = () => wiz.locator('#sv-quorum').evaluate((el) => el.getBoundingClientRect().top)
	const focused = () => input.evaluate((el) => el === document.activeElement)
	const group = tr('{name} (group)', { name: TEAM })
	await pickVoter(page, wiz, TEAM, group)

	for (const [what, [answer, source]] of Object.entries(FAILURES)) {
		const at = `${on}, ${what}`
		await press(page, input)
		await input.fill('e2e-voter')
		await offered('e2e-voter2')
		const top = await quorumTop()

		// a term nothing else matches: only the message, no people of the search before
		await page.route(SEARCH, answer)
		await input.fill('e2e-outsider')
		await failed.waitFor()
		expectEqual((await failed.locator('p').innerText()).trim(), tr(source), `${at}: the message`)
		expectEqual(await entries(), [], `${at}: entries of an earlier search`)
		expect(!(await menu.innerText()).includes(tr('Nobody found. Only people who may use Himitsu are offered.')), `${at}: says that nobody was found`)
		expectEqual((await wiz.locator('.sv-voters [role="status"]').textContent()).trim(), tr(source), `${at}: what a screen reader hears`)
		expectEqual(await quorumTop(), top, `${at}: the fields below moved`)
		await until(async () => {
			const seen = await failed.evaluate((li) => [...li.querySelectorAll('p, button')].map((el) => {
				const r = el.getBoundingClientRect()
				const m = li.closest('.vs__dropdown-menu').getBoundingClientRect()
				const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
				return { inside: r.left >= m.left && r.right <= m.right && r.top >= m.top && r.bottom <= m.bottom && r.top >= 0 && r.bottom <= innerHeight && r.right <= innerWidth, free: el === hit || el.contains(hit), cut: el.scrollWidth > el.clientWidth + 1, height: r.height }
			}))
			if (!seen.every((s) => s.inside && s.free && !s.cut) || seen[1].height < 44) throw new Error(JSON.stringify(seen))
			return true
		}, `${at}: message and button wholly in view, the button 44 px high`)

		// "Try again" searches the same term; while it runs the list says so, the field keeps term and focus
		let release
		const held = new Promise((resolve) => { release = resolve })
		await page.unroute(SEARCH)
		await page.route(SEARCH, async (route) => { await held; await route.continue() })
		if (what === 'server error') await input.press('Enter')
		else await press(page, retry)
		await menu.getByText(tr('Searching …')).waitFor()
		expectEqual(await failed.count(), 0, `${at}: the message while searching again`)
		release()
		await offered('e2e-outsider')
		expectEqual([await input.inputValue(), await focused()], ['e2e-outsider', true], `${at}: term and focus after "Try again"`)
		await page.unroute(SEARCH)

		// the own groups stay on offer below the message, and Enter picks a highlighted one instead of searching
		await page.route(SEARCH, answer)
		await input.fill('e2e-')
		await failed.waitFor()
		// the team is picked already, the own account in the first round
		const own = what === 'offline' ? [tr('Me ({name})', { name: 'e2e-owner' }).replace(/\s+/g, '')] : []
		expectEqual(await entries(), own, `${at}: own entries below the message`)
		if (what === 'offline') {
			let asked = 0
			page.on('request', (r) => { if (r.url().includes('/sources/users')) asked++ })
			const picked = wiz.locator('.sv-voters .vs__selected')
			const before = await picked.count()
			for (let i = 0; i < 4 && !((await menu.locator('.vs__dropdown-option--highlight').allTextContents()).join('').includes('e2e-owner')); i++) await input.press('ArrowDown')
			await input.press('Enter')
			await until(async () => (await picked.count()) === before + 1, `${at}: Enter picks the highlighted entry`)
			await sleep(500)
			expectEqual(asked, 0, `${at}: searches sent by that Enter`)
		}
		await page.unroute(SEARCH)
		await input.fill('')
	}

	// an older search that fails late says nothing about the newer one
	let fail
	const late = new Promise((resolve) => { fail = resolve })
	await page.route(SEARCH, async (route) => {
		if (!route.request().url().includes('outsider')) return route.continue()
		await late
		return route.abort('internetdisconnected')
	})
	const old = page.waitForRequest((r) => r.url().includes('outsider'))
	await press(page, input)
	await input.fill('e2e-outsider')
	await old
	await input.fill('e2e-voter')
	await offered('e2e-voter2')
	const gone = page.waitForEvent('requestfailed', (r) => r.url().includes('outsider'))
	fail()
	await gone
	await sleep(300)
	expectEqual(await failed.count(), 0, `${on}: a late failure of an older term shows`)
	expect((await entries()).includes('e2e-voter2'), `${on}: a late failure took the people found since`)
}

// More own groups than the list shows: after a failed search the highlighted entry stays in view on the way down and up.
async function longList(world, device, scheme) {
	const page = await world.page('e2e-owner', device, scheme)
	const groups = Array.from({ length: 25 }, (_, i) => ({ type: 'group', id: `team-${i}`, label: `Verwaltungsteam ${String(i).padStart(2, '0')}` }))
	await page.route(/\/api\/1\.0\/sources$/, (route) => route.fulfill({ json: groups }))
	await page.route(SEARCH, (route) => route.abort('internetdisconnected'))
	const wiz = await openWizard(page)
	const input = wiz.locator('input#sv-voters')
	await press(page, input)
	await input.fill('team')
	const menu = page.locator('.vs__dropdown-menu')
	await menu.locator('.sv-voters__failed').waitFor()
	const look = () => menu.evaluate((ul) => {
		const m = ul.getBoundingClientRect()
		// wholly inside the list's own frame (1 px: rounding)
		const top = m.top + ul.clientTop, bottom = top + ul.clientHeight
		const inside = (el) => { const r = el.getBoundingClientRect(); return r.top >= top - 1 && r.bottom <= bottom + 1 }
		const all = [...ul.querySelectorAll('.vs__dropdown-option')]
		const lit = ul.querySelector('.vs__dropdown-option--highlight')
		return { at: all.indexOf(lit), seen: !!lit && inside(lit), message: ul.querySelector('.sv-voters__failed').getBoundingClientRect().bottom <= all[0].getBoundingClientRect().top + 1, scrolls: ul.scrollHeight > ul.clientHeight }
	})
	const start = await look()
	expect(start.message && start.scrolls, `${device}: the message stands above a list longer than its box`, start)
	for (const [key, end] of [['ArrowDown', 24], ['ArrowUp', 0]]) {
		for (let i = 0; i < 30 && (await look()).at !== end; i++) {
			const before = (await look()).at
			await input.press(key)
			await until(async () => { const s = await look(); if (s.at === before || !s.seen) throw new Error(JSON.stringify(s)); return true }, `${device}: ${key} from entry ${before} keeps the highlighted one in view`, 3000, 50)
		}
		expectEqual((await look()).at, end, `${device}: ${key} reaches the end`)
	}
}

export async function peopleSearch(world) {
	await longList(world, 'laptop', 'dark')
	await longList(world, 'phone', 'light')
	await run(world, 'phone', 'dark')
	await run(world, 'laptop', 'light')
	await run(world, 'tablet', 'light')
}
