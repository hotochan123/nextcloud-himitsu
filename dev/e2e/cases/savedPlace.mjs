// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case savedPlace: "Saving…" and "Saved" on the admin page stand right below what was changed: the switch, the groups or the
// accounts. With 12 groups and 40 accounts (as many as dev/abnahme/seed.sh allows) that place is often out of sight: they are
// then at the edge of the window, whole, on every device, light and dark. Nothing moves when they come and go, they cover
// neither a field nor a label while their place is in view, and an open list does not hide them.

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { ADMIN, ADMIN_PAGE, OUT, expect, expectEqual, expectLayout, runLanguage, sleep, tr, until } from '../lib/harness.mjs'
import { start } from '../lib/human.mjs'

const NAMES = ['Mitgliederversammlung der Wohnungsbaugenossenschaft Süd eG', 'Fachgruppe Quartiersentwicklung Nord', 'Jugendbeirat', 'Seniorenbeirat – Barrierefreiheit und Nachbarschaftshilfe']
const many = (count, kind) => Array.from({ length: count }, (_, i) => ({ id: `${kind}-${i}`, label: `${NAMES[i % NAMES.length]} ${kind} ${i + 1}` }))
const [SWITCH, GROUPS, USERS] = [0, 1, 2] // the places, from top to bottom

async function openAdmin(world, device, scheme, [groupCount, userCount]) {
	const page = await world.page(ADMIN, device, scheme, `saved-${device}-${scheme}-${userCount}`)
	const allowed = many(groupCount, 'Gruppe')
	const extra = { id: 'extra', label: 'Zusatzgruppe' }
	const person = { id: 'anna', label: 'Anna Zusatz' }
	const post = { how: 'hold', free: () => {} }
	// answered here, so nothing is changed on the server
	await page.route((url) => url.pathname.endsWith('/api/1.0/admin/settings'), async (route) => {
		if (route.request().method() === 'GET') {
			return route.fulfill({ json: { restricted: true, groups: [...allowed, extra], allowedGroups: allowed, allowedUsers: many(userCount, 'Konto') } })
		}
		if (post.how === 'fail') return route.fulfill({ status: 500, contentType: 'text/html', body: '<html>' })
		if (post.how === 'hold') await new Promise((resolve) => { post.free = resolve })
		return route.fulfill({ json: {} })
	})
	await page.route((url) => url.pathname.endsWith('/api/1.0/admin/users'), (route) => route.fulfill({ json: [person] }))
	await page.goto(ADMIN_PAGE)
	const section = page.locator('.settings-section').filter({ hasText: tr('Himitsu – Access') }).first()
	const fields = section.locator('.sv-admin__field')
	await fields.nth(1).locator('.vs__selected').nth(userCount - 1).waitFor()
	const h = await start(page, { touch: page.e2eTouch })
	const what = `${device} ${scheme}, ${userCount} accounts`

	/** Goes to the control by wheel or finger and presses it where it is. */
	const go = async (locator, name) => {
		const at = await h.reach(locator)
		expect(at.ok, `${what}, ${name}: not reachable (${at.why}, ratio ${at.ratio}${at.coveredBy ? ', covered by ' + at.coveredBy : ''})`)
		const b = await locator.boundingBox()
		const [x, y] = [b.x + b.width / 2, b.y + b.height / 2]
		if (page.e2eTouch) await page.touchscreen.tap(x, y)
		else await page.mouse.click(x, y)
	}
	return { page, section, fields, post, what, go }
}

/** The one message shown: its place (0 to 2), text, share in view, what lies over it, which parts of the page it covers. */
export const message = (section) => section.evaluate(async (root) => {
	const places = [...root.querySelectorAll('.sv-admin__at-switch, .sv-admin__at-field')]
	const chips = [...document.querySelectorAll('.sv-admin__status .sv-chip')]
	if (chips.length !== 1) return { count: chips.length }
	const chip = chips[0]
	const ratio = await new Promise((done) => {
		const io = new IntersectionObserver(([e]) => { io.disconnect(); done(e.intersectionRatio) })
		io.observe(chip)
	})
	const r = chip.getBoundingClientRect()
	const place = chip.closest('.sv-admin__status')
	place.style.pointerEvents = 'auto' // it lets clicks through, so nothing would ever be found there
	const over = [[0.5, 0.5], [0.05, 0.5], [0.95, 0.5], [0.5, 0.1], [0.5, 0.9]]
		.map(([x, y]) => document.elementFromPoint(r.x + r.width * x, r.y + r.height * y))
		.filter((el) => !chip.contains(el)).map((el) => el?.className || el?.tagName || 'nothing')
	place.style.pointerEvents = ''
	const meets = (el) => { const b = el.getBoundingClientRect(); return b.width > 0 && b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top }
	return {
		count: 1,
		place: places.findIndex((el) => el.contains(chip)),
		text: chip.innerText.trim(),
		ratio: Math.round(ratio * 1000) / 1000,
		over,
		covers: [...root.querySelectorAll('.checkbox-content, .vs__dropdown-toggle, .select__label, label, .sv-notice')].filter(meets).map((el) => el.className || el.tagName),
		alpha: getComputedStyle(chip).backgroundColor,
	}
})

/** Upper edges of all that stands on the page, and how far it is scrolled. */
const edges = (section) => section.evaluate((root) => {
	let area = root
	while (area && !(area.scrollHeight > area.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(area).overflowY))) area = area.parentElement
	const parts = [...root.querySelectorAll('.sv-admin__switch, .sv-admin__field, .sv-admin > .sv-notice'), ...document.querySelectorAll('.settings-section')]
	return [area?.scrollTop ?? 0, ...parts.flatMap((el) => { const b = el.getBoundingClientRect(); return [b.top, b.bottom] })].map(Math.round)
})
const same = (a, b, what) => expect(a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= 1), `${what}: the page moved`, [a, b])

async function shows(a, place, source, name, uncovering) {
	await until(async () => { const m = await message(a.section); return m.count === 1 && m.text === tr(source) }, `${a.what}, ${name}: "${source}"`, 5000, 50)
	const m = await message(a.section)
	expectEqual([m.place, m.ratio, m.over], [place, 1, []], `${a.what}, ${name}: "${source}": place, share in view, what lies over it`)
	expect(/^rgb\(/.test(m.alpha), `${a.what}, ${name}: "${source}" lets the page shine through`, m.alpha)
	if (uncovering) expectEqual(m.covers, [], `${a.what}, ${name}: "${source}" covers`)
}

async function shot(a, name) {
	if (process.env.HIMITSU_E2E_SHOTS !== '1') return
	mkdirSync(join(OUT, 'savedPlace-shots'), { recursive: true })
	await a.page.screenshot({ path: join(OUT, 'savedPlace-shots', `${runLanguage()}-${a.page.e2eLabel}-${name}.png`) })
}

/** Measures in the page itself, so a slow test run does not count: from when to when "Saved" was there. */
const stopwatch = (root) => {
	const watch = { from: 0, to: 0 }
	new MutationObserver(() => {
		const there = !!root.querySelector('.sv-admin__status .sv-chip--ok')
		if (there && !watch.from) watch.from = performance.now()
		if (!there && watch.from && !watch.to) watch.to = performance.now()
	}).observe(root, { childList: true, subtree: true })
	return watch
}

/** One change: "Saving…" while the server takes its time, "Saved" for about 2 s, nothing moves from the first to the end. */
async function change(a, place, name, act, uncovering = false) {
	a.post.how = 'hold'
	await act()
	await shows(a, place, 'Saving…', name, uncovering)
	await sleep(300) // the switch and a tapped field come to rest
	const during = await edges(a.section)
	await shot(a, `${name}-1-saving`)
	const lasts = await a.section.evaluateHandle(stopwatch)
	a.post.free()
	await shows(a, place, 'Saved', name, uncovering)
	same(during, await edges(a.section), `${a.what}, ${name}, "Saved" comes`)
	await shot(a, `${name}-2-saved`)
	await until(async () => (await message(a.section)).count === 0, `${a.what}, ${name}: "Saved" goes`, 5000, 50)
	const ms = await lasts.evaluate((w) => w.to - w.from)
	expect(ms >= 1500 && ms <= 3000, `${a.what}, ${name}: "Saved" is there for about 2 s`, ms)
	same(during, await edges(a.section), `${a.what}, ${name}, "Saved" goes`)
}

const toggleOf = (a) => a.section.locator('.sv-admin__switch .checkbox-content')
const crossOf = (a, field, n = 0) => a.fields.nth(field).locator('.vs__deselect').nth(n)

/** Adds an entry with the list open: it stays open after the pick and must not hide the message. */
async function add(a, field, place, name, typed, label) {
	const { page } = a
	const input = a.fields.nth(field).locator('input')
	await a.go(input, `${name}, input`)
	await input.fill(typed)
	const option = page.locator('.vs__dropdown-menu .vs__dropdown-option', { hasText: label })
	await option.waitFor()
	await sleep(300)
	await change(a, place, name, async () => {
		const b = await option.boundingBox()
		if (page.e2eTouch) await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2)
		else await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
	})
	expectEqual(await page.locator('.vs__dropdown-menu').count(), 1, `${a.what}, ${name}: the list stays open`)
	await page.keyboard.press('Escape')
}

async function longLists(world, device, scheme) {
	const a = await openAdmin(world, device, scheme, [12, 40])
	await change(a, GROUPS, 'first-group', () => a.go(crossOf(a, 0), 'first group'))
	await change(a, USERS, 'first-account', () => a.go(crossOf(a, 1), 'first account'))
	await change(a, SWITCH, 'switch-off', () => a.go(toggleOf(a), 'switch'))
	await change(a, SWITCH, 'switch-on', () => a.go(toggleOf(a), 'switch'), true)
	await add(a, 0, GROUPS, 'add-group', 'Zusatz', 'Zusatzgruppe')
	await add(a, 1, USERS, 'add-account', 'Anna', 'Anna Zusatz')
	await expectLayout(a.page, '.sv-admin', a.what)
	await a.page.context().close()
}

/** Every place is in view: nothing is covered. Two changes in a row, and a failure made good by a change elsewhere. */
async function shortLists(world, device, scheme) {
	const a = await openAdmin(world, device, scheme, [2, 2])
	await change(a, GROUPS, 'short-group', () => a.go(crossOf(a, 0), 'group'), true)
	await change(a, USERS, 'short-account', () => a.go(crossOf(a, 1), 'account'), true)
	await change(a, SWITCH, 'short-switch-off', () => a.go(toggleOf(a), 'switch'), true)
	await change(a, SWITCH, 'short-switch-on', () => a.go(toggleOf(a), 'switch'), true)

	a.post.how = null
	await a.go(crossOf(a, 0), 'last group')
	await shows(a, GROUPS, 'Saved', 'first of two changes', true)
	a.post.how = 'hold'
	await a.go(crossOf(a, 1), 'last account')
	await shows(a, USERS, 'Saving…', 'second of two changes', true)
	a.post.free()
	await shows(a, USERS, 'Saved', 'second of two changes', true)

	const failed = a.page.locator('.sv-save-failed')
	a.post.how = 'fail'
	await a.go(toggleOf(a), 'switch')
	await failed.waitFor()
	expectEqual(await a.section.locator('.sv-admin__status').count(), 0, `${a.what}: places without the fields and with "Not saved"`)
	a.post.how = null
	await a.go(toggleOf(a), 'switch')
	await failed.waitFor({ state: 'detached' })
	a.post.how = 'fail'
	await a.go(toggleOf(a), 'switch')
	await failed.waitFor()
	await a.go(toggleOf(a), 'switch') // fails, too: the fields are back, "Not saved" stays at the switch
	await a.fields.first().waitFor()
	a.post.how = null
	await add2(a)
	await failed.waitFor({ state: 'detached' })
	await shows(a, GROUPS, 'Saved', 'a change elsewhere after a failure')
	await a.page.context().close()
}

async function add2(a) {
	const input = a.fields.first().locator('input')
	await a.go(input, 'input')
	await input.fill('Zusatz')
	await a.page.locator('.vs__dropdown-menu .vs__dropdown-option', { hasText: 'Zusatzgruppe' }).click()
}

export async function savedPlace(world) {
	const runs = [
		() => longLists(world, 'laptop', 'light'),
		() => longLists(world, 'phone', 'dark'),
		() => longLists(world, 'tablet', 'light'),
		() => longLists(world, 'phoneLandscape', 'dark'),
		() => longLists(world, 'laptop200', 'dark'),
		() => shortLists(world, 'laptop', 'dark'),
		() => shortLists(world, 'phone', 'light'),
	]
	const failed = []
	const drain = async () => { for (let next; (next = runs.shift());) await next().catch((e) => failed.push(e)) }
	await Promise.all([drain(), drain(), drain()])
	if (failed.length) throw new Error(failed.map((e) => String(e.message).split('\n')[0] + ' ' + (String(e.stack).match(/savedPlace\.mjs:\d+/g) || []).join(' ')).join(' || '))
}
