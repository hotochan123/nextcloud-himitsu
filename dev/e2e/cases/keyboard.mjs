// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case keyboard: every page and dialog with the keys alone, laptop light and phone dark. After every action the focus is on
// the element where one goes on, wholly in view and uncovered, never on the page itself: list, create wizard, ballot, result,
// admin page and all small dialogs, also when closing or deleting fails. The cross of a picked name leads to the search row of
// its field without opening the list, by key, click and tap; the frame around it is clear of the name and the field's edge.

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { ADMIN, ADMIN_PAGE, OUT, TEAM, api, expect, expectEqual, idsByTitle, openApp, press, runLanguage, sleep, tr, until } from '../lib/harness.mjs'
import { frameOf } from './voterField.mjs'

const RUN = Date.now().toString(36)
const OWNER = 'e2e-owner'
const RUNS = [['laptop', 'light'], ['phone', 'dark']]
const GROUPS = ['Mitgliederversammlung der Wohnungsbaugenossenschaft Süd eG', 'Vorstand', 'Hausgemeinschaft Lindenstraße', 'Kita'].map((label, i) => ({ id: 'g' + i, label }))
const PEOPLE = ['Mareike Großkreutz – Bauabteilung und Instandhaltungsplanung', 'Jürgen Hüttenrauch', 'Ada Yılmaz', 'Bo Li'].map((label, i) => ({ id: 'p' + i, label }))

async function shot(page, name) {
	if (process.env.HIMITSU_E2E_SHOTS !== '1') return
	mkdirSync(join(OUT, 'keyboard-shots'), { recursive: true })
	await page.screenshot({ path: join(OUT, 'keyboard-shots', `${runLanguage()}-${page.e2eLabel}-${name}.png`) })
}

const active = (page) => page.evaluate(() => { const a = document.activeElement; return `${a.tagName}.${a.className} "${(a.getAttribute('aria-label') || a.textContent || '').trim().slice(0, 40)}"` })
const isActive = (locator) => locator.evaluate((el) => el === document.activeElement)

/** The focus arrives at the locator, stays there, and one sees it: wholly in the window with nothing over it. */
async function at(page, locator, what) {
	const on = `${page.e2eLabel}, ${what}`
	await until(async () => {
		if (!await isActive(locator)) throw new Error(await active(page))
		return true
	}, `${on}: the focus`, 8000, 50)
	await sleep(350) // longer than the fade-out of a dialog
	expect(await isActive(locator), `${on}: the focus moved on`, await active(page))
	const seen = await locator.evaluate((el) => {
		// a radio button, checkbox or switch is drawn by what is around it; a message of Nextcloud goes away by itself
		const drawn = el.matches('input[type="radio"], input[type="checkbox"]') ? el.closest('label, .checkbox-radio-switch') ?? el : el
		const r = drawn.getBoundingClientRect()
		const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
		return { inside: r.width > 0 && r.top >= -1 && r.left >= -1 && r.bottom <= innerHeight + 1 && r.right <= innerWidth + 1, free: !!hit && (drawn.contains(hit) || hit.contains(el) || !!hit.closest('[class*="toast"]')), rect: [r.left, r.top, r.right, r.bottom].map(Math.round), hit: hit?.className?.toString().slice(0, 60) }
	})
	expect(seen.inside && seen.free, `${on}: the element with the focus is not in view`, seen)
}

/** Tab (back: Shift + Tab) until the locator has the focus. */
async function tabTo(page, locator, what, back = false) {
	await locator.waitFor({ state: 'attached' })
	for (let i = 0; i < 90; i++) {
		if (await isActive(locator)) return at(page, locator, what)
		await page.keyboard.press(back ? 'Shift+Tab' : 'Tab')
	}
	expect(false, `${page.e2eLabel}: ${what} is not reached by Tab`, await active(page))
}
const enter = (page) => page.keyboard.press('Enter')
/** Enter on a control reached by Tab, and where the focus is then. */
async function go(page, control, then, what, back = false) {
	await tabTo(page, control, `before ${what}`, back)
	await enter(page)
	await at(page, then, `after ${what}`)
}

const box = (page) => page.locator('.sv-dialog')
const action = (page, i) => box(page).locator('.sv-dialog__actions button').nth(i)
/** A small dialog: opens on its harmless button; that one, the cross and Escape lead back. */
async function question(page, opener, what, back = false) {
	await go(page, opener, action(page, 0), `${what}: opened`, back)
	await enter(page)
	await at(page, opener, `${what}: Cancel`)
	await enter(page)
	await at(page, action(page, 0), `${what}: opened again`)
	await go(page, box(page).locator('.sv-dialog__close'), opener, `${what}: close button`)
	await enter(page)
	await at(page, action(page, 0), `${what}: opened a third time`)
	await page.keyboard.press('Escape')
	await at(page, opener, `${what}: Escape`)
	await enter(page)
	await at(page, action(page, 0), `${what}: opened for good`)
	await tabTo(page, action(page, 1), `${what}: the action`)
}

// ---- the list, answered by the case itself: 30 open and 20 closed polls
async function list(world, device, scheme) {
	const page = await world.page(OWNER, device, scheme, `list-${device}-${scheme}`)
	const polls = Array.from({ length: 50 }, (_, i) => ({ id: 9000 + i, title: `Umgestaltung des Innenhofs, Abschnitt ${i + 1}`, mode: 'simple_majority', status: i < 30 ? 'open' : 'closed', closesAt: null, closedAt: i < 30 ? null : 1760000000, hasVoted: false, isOwner: true }))
	await page.route('**/api/1.0/polls', (r) => r.fulfill({ json: polls }))
	await openApp(page, '/')
	const card = (i) => page.locator(`[data-poll="${9000 + i}"]`)
	await card(0).waitFor()
	const more = (closed, i) => page.locator(closed ? '.sv-more--closed button' : '.sv-more:not(.sv-more--closed) button').nth(i)
	await go(page, more(false, 0), card(8), '"Show more", open')
	await shot(page, '1-more')
	const closed = page.locator('details.sv-collapse')
	await tabTo(page, closed.locator('summary'), '"Closed polls"')
	if (!await closed.evaluate((d) => d.open)) await enter(page)
	await at(page, closed.locator('summary'), '"Closed polls" unfolded')
	// backwards, from below: neither the button nor the card lies under the filter bar
	await tabTo(page, more(true, 0), '"Show more" of the closed polls')
	await go(page, more(false, 1), card(16), '"Show all", open', true)
	await shot(page, '1-all-backwards')
	await go(page, more(true, 0), card(35), '"Show more", closed')
	await go(page, more(true, 1), card(40), '"Show all", closed')
	await shot(page, '2-all-closed')
	// the filter bar itself is in view already: reaching it does not scroll the page
	const top = () => page.locator('.sv-page').evaluate((el) => Math.round(el.getBoundingClientRect().top))
	const all = page.getByRole('button', { name: tr('All'), exact: true })
	const search = page.getByRole('textbox', { name: tr('Search polls') })
	await tabTo(page, card(0), 'the first card', true)
	await page.evaluate(() => document.querySelector('[data-poll="9020"]').scrollIntoView({ block: 'center' }))
	await sleep(200)
	const before = await top()
	await page.keyboard.press('Shift+Tab')
	await at(page, search, 'the search, backwards from the list')
	await tabTo(page, all, 'the first filter', true)
	expect(Math.abs(await top() - before) <= 1, page.e2eLabel + ': the filter bar scrolls the page', { before, after: await top() })
	const mine = page.getByRole('button', { name: tr('By you') })
	await go(page, mine, mine, 'the filter')
	await tabTo(page, search, 'the search')
	await page.keyboard.type('Abschnitt 4')
	await go(page, page.getByRole('button', { name: tr('Clear search') }), search, 'clearing the search')
	await page.context().close()
}

// ---- the wizard from the empty list, then the poll it makes: vote, close, delete
async function poll(world, device, scheme) {
	const page = await world.page(OWNER, device, scheme, `poll-${device}-${scheme}`)
	const title = `E2E Tastatur ${device} ${RUN}`
	let mine = null // the list shows only the poll made here
	await page.route('**/api/1.0/polls', async (r) => {
		if (r.request().method() !== 'GET') return r.continue()
		mine ??= (await idsByTitle(OWNER))[title] ?? null
		if (mine) world.track(OWNER, mine)
		const all = await api(OWNER, 'GET', '/polls')
		return r.fulfill({ json: all.filter((p) => p.id === mine) })
	})
	await openApp(page, '/')
	const start = page.locator('.empty-content button')
	await tabTo(page, start, '"Start poll" of the empty list')
	await enter(page)
	const wiz = page.locator('.sv-create')
	await wiz.waitFor()
	await until(() => page.evaluate(() => !!document.activeElement.closest('.sv-wizard')), `${page.e2eLabel}: the wizard takes the focus`)
	const name = wiz.locator('#sv-title')
	await tabTo(page, name, 'the title')
	await page.keyboard.type(title)
	await page.keyboard.press('Escape')
	await at(page, action(page, 0), 'discard: opened')
	await enter(page)
	await at(page, name, 'discard: keep editing')

	const voters = wiz.locator('.sv-voters')
	const field = voters.locator('.vs__search input')
	const pick = async (text) => {
		await page.keyboard.type(text)
		await until(async () => (await page.locator('.vs__dropdown-option--highlight').innerText()).includes(text), `${page.e2eLabel}: "${text}" found`)
		await enter(page)
		await until(async () => (await voters.locator('.vs__selected').allInnerTexts()).some((s) => s.includes(text)), `${page.e2eLabel}: "${text}" picked`)
		await at(page, field, `"${text}" picked`)
	}
	await tabTo(page, field, 'the eligible voters')
	await pick('e2e-voter2')
	await pick(TEAM)
	await page.keyboard.press('Escape')
	await at(page, field, 'the list of voters closed')
	await crosses(page, voters, 'wizard', [' '])
	expectEqual(await voters.locator('.vs__selected').count(), 1, `${page.e2eLabel}: voters after the cross`)
	if (!(await voters.locator('.vs__selected').innerText()).includes(TEAM)) {
		await crosses(page, voters, 'wizard, the last one', ['Enter'])
		await pick(TEAM)
		await page.keyboard.press('Escape')
	}
	const next = wiz.locator('.sv-wizfoot__next button')
	await until(() => next.isEnabled(), `${page.e2eLabel}: step 1 is done`)
	const head = (n) => wiz.getByRole('heading', { name: tr(n), exact: true })
	await go(page, next, head('Options'), '"Next: Options"')
	const option = (i) => wiz.locator('.sv-opt-row input.sv-input').nth(i)
	const remove = (i) => wiz.locator('.sv-opt-row').nth(i).locator('button').last()
	await tabTo(page, option(0), 'option 1')
	await page.keyboard.type('Ja')
	await tabTo(page, option(1), 'option 2')
	await page.keyboard.type('Nein')
	const add = wiz.locator('.sv-opts__add')
	await go(page, add, option(2), '"Add option"')
	await page.keyboard.type('Vielleicht')
	await go(page, add, option(3), '"Add option" again')
	await go(page, remove(3), option(2), 'removing the last option')
	const handle = wiz.locator('.sv-opt-drag')
	await tabTo(page, handle.nth(1), 'the handle of option 2', true)
	await page.keyboard.press('ArrowDown')
	await at(page, handle.nth(2), 'option 2 moved down')
	await page.keyboard.press('ArrowUp')
	await at(page, handle.nth(1), 'option 2 moved up')
	await go(page, remove(2), option(1), 'removing down to two options')
	expectEqual([await option(0).inputValue(), await option(1).inputValue()], ['Ja', 'Nein'], `${page.e2eLabel}: the options left`)
	await go(page, next, head('Preview & create'), '"Next: Preview"')
	await go(page, wiz.locator('.sv-wizfoot > button'), head('Options'), '"Back"')
	await go(page, next, head('Preview & create'), '"Next: Preview" again')
	await tabTo(page, next, '"Create poll"')
	await enter(page)
	await wiz.waitFor({ state: 'detached' })
	const card = page.locator('a.sv-vote-card')
	await at(page, card, 'the first poll created')
	await shot(page, '3-created')

	// the ballot
	const heading = page.locator('.sv-head__title')
	await enter(page)
	await at(page, heading, 'the poll opened')
	await shot(page, '4-opened')
	await tabTo(page, page.locator('.vote-form input').first(), 'the first option of the ballot')
	await page.keyboard.press(' ')
	await question(page, page.locator('.sv-submit'), 'vote')
	await page.route('**/vote', (r) => r.abort())
	await enter(page)
	await at(page, action(page, 0), 'a vote that could not be saved')
	await page.unroute('**/vote')
	await tabTo(page, action(page, 1), 'casting the vote')
	await enter(page)
	await at(page, page.locator('.sv-until-end'), 'the vote cast')
	await shot(page, '5-voted')
	await go(page, page.locator('.sv-backbtn'), card, '"All polls"', true)
	await enter(page)
	await at(page, heading, 'the poll opened again')

	// closing: fails, then works
	const owner = page.locator('.sv-owner__actions button')
	await question(page, owner.first(), 'close')
	let free
	await page.route('**/close', async (r) => { await new Promise((resolve) => { free = resolve }); return r.abort() })
	await enter(page)
	await until(() => free, `${page.e2eLabel}: closing is asked`)
	await at(page, box(page), 'while the poll is closed')
	free()
	await at(page, action(page, 0), 'closing failed')
	await page.unroute('**/close')
	await tabTo(page, action(page, 1), 'closing for good')
	await enter(page)
	await at(page, page.locator('.sv-results-title'), 'the poll closed')
	await box(page).waitFor({ state: 'detached' })
	await shot(page, '6-closed')
	const csv = page.locator('.sv-export')
	const saved = page.waitForEvent('download')
	await go(page, csv, csv, 'the CSV export')
	await saved

	await question(page, owner.last(), 'delete')
	await page.route('**/api/1.0/polls/*', (r) => (r.request().method() === 'DELETE' ? r.abort() : r.continue()))
	await enter(page)
	await at(page, action(page, 0), 'deleting failed')
	await page.unroute('**/api/1.0/polls/*')
	await tabTo(page, action(page, 1), 'deleting for good')
	await enter(page)
	await at(page, page.locator('.sv-header h2'), 'the poll deleted')
	await page.context().close()
}

// ---- opened by its address; and closed by somebody else over an answered ballot
async function others(world, device, scheme) {
	const page = await world.page('e2e-voter', device, scheme, `others-${device}-${scheme}`)
	const p = await world.poll(OWNER, { title: `E2E Tastatur zu ${device} ${RUN}`, mode: 'simple_majority', options: ['Ja', 'Nein'] })
	await openApp(page, '/poll/' + p.id)
	expect((await active(page)).startsWith('BODY'), `${page.e2eLabel}: opening the app moves the focus`, await active(page))
	await go(page, page.locator('.sv-backbtn'), page.locator('.sv-header h2'), '"All polls" of a poll opened by its address')
	const card = page.locator(`[data-poll="${p.id}"]`)
	await go(page, card, page.locator('.sv-head__title'), 'the poll')
	await tabTo(page, page.locator('.vote-form input').first(), 'the ballot')
	await page.keyboard.press(' ')
	await go(page, page.locator('.sv-submit'), action(page, 0), '"Cast binding vote"')
	await tabTo(page, action(page, 1), 'casting too late')
	await api(OWNER, 'POST', `/polls/${p.id}/close`)
	await enter(page)
	await at(page, page.locator('.sv-results-title'), 'the poll closed by somebody else')
	await page.context().close()
}

/** The frame around the cross: seen, off the name beside it, and inside of the field's edge. */
async function frame(page, cross, on) {
	const m = await cross.evaluate((el) => {
		const c = getComputedStyle(el), r = el.getBoundingClientRect(), out = parseFloat(c.outlineOffset) + parseFloat(c.outlineWidth)
		const range = document.createRange()
		range.selectNodeContents(el.parentElement.querySelector('.sv-picker__label'))
		const t = el.closest('.vs__dropdown-toggle'), f = t.getBoundingClientRect(), b = parseFloat(getComputedStyle(t).borderTopWidth) || 0
		const mine = { left: r.left - out, right: r.right + out, top: r.top - out, bottom: r.bottom + out }
		return {
			width: c.outlineStyle === 'none' ? 0 : parseFloat(c.outlineWidth),
			shadow: c.boxShadow,
			name: mine.left - Math.max(...[...range.getClientRects()].map((x) => x.right)),
			edge: Math.min(mine.left - f.left, f.right - mine.right, mine.top - f.top, f.bottom - mine.bottom) - b,
		}
	})
	expect(m.width >= 2 && m.shadow === 'none', `${on}: no frame around the cross, or a shadow`, m)
	expect(m.name >= 1 && m.edge >= 1, `${on}: the frame around the cross lies on the name or the field's edge`, m)
}

/** Takes entries out with the keys given, the first one each time. */
async function crosses(page, field, on, keys) {
	const chips = field.locator('.vs__selected'), input = field.locator('.vs__search input')
	for (const key of keys) {
		const had = await chips.count()
		const cross = chips.first().locator('.vs__deselect')
		await tabTo(page, cross, `${on}: the cross`, true)
		await frame(page, cross, `${page.e2eLabel}, ${on}`)
		const edge = await frameOf(field)
		expect(edge.every((c) => c >= 3), `${page.e2eLabel}, ${on}: the edge of the field is not whole while a cross has the focus`, edge)
		await shot(page, `7-cross-${on.replace(/\W+/g, '-')}-${had}`)
		await page.keyboard.press(key)
		await at(page, input, `${on}: "${key}" on the cross`)
		expectEqual([await chips.count(), await page.locator('.vs__dropdown-menu').count(), await input.inputValue()], [had - 1, 0, ''], `${page.e2eLabel}, ${on}: "${key}": entries, open lists, text`)
	}
}

async function admin(world, device, scheme) {
	const page = await world.page(ADMIN, device, scheme, `admin-${device}-${scheme}`)
	await page.route('**/api/1.0/admin/settings', (r) => r.fulfill({ json: r.request().method() === 'GET' ? { restricted: true, groups: GROUPS, allowedGroups: GROUPS, allowedUsers: PEOPLE } : {} }))
	const orphans = [901, 902].map((id) => ({ id, createdAt: 1700000000 }))
	let fail = true
	await page.route('**/admin/polls', (r) => r.fulfill({ json: orphans }))
	await page.route('**/admin/polls/*', (r) => (fail ? r.abort() : r.fulfill({ json: {} })))
	await page.goto(ADMIN_PAGE)
	const fields = page.locator('.sv-admin__field')
	await fields.nth(1).locator('.vs__selected').nth(3).waitFor()
	const toggle = page.locator('.sv-admin__switch input')
	await tabTo(page, toggle, 'the switch')
	await page.keyboard.press(' ')
	await fields.first().waitFor({ state: 'detached' })
	expect(await isActive(toggle), `${page.e2eLabel}: the focus after switching off`)
	await page.keyboard.press(' ')
	await fields.nth(1).waitFor()
	expect(await isActive(toggle), `${page.e2eLabel}: the focus after switching on`)
	for (const [i, on] of [[0, 'groups'], [1, 'people']]) {
		const field = fields.nth(i), chips = field.locator('.vs__selected'), input = field.locator('.vs__search input')
		await tabTo(page, input, `the field for ${on}`)
		await crosses(page, field, on, ['Enter', ' '])
		// by click or tap, down to the last one
		for (let left = 1; left >= 0; left--) {
			await press(page, chips.first().locator('.vs__deselect'))
			await until(async () => (await chips.count()) === left && await isActive(input), `${page.e2eLabel}, ${on}: the focus after a press on the cross`, 5000, 50)
			await sleep(600) // a second press this soon would belong to the first
			expectEqual([await chips.count(), await isActive(input), await page.locator('.vs__dropdown-menu').count(), await input.getAttribute('inputmode')],
				[left, true, 0, page.e2eTouch ? 'none' : null], `${page.e2eLabel}, ${on}: pressed the cross: entries, focus, open lists, on-screen keyboard`)
		}
		await press(page, input)
		expectEqual(await input.getAttribute('inputmode'), null, `${page.e2eLabel}, ${on}: the on-screen keyboard after a press on the field`)
		await page.keyboard.press('Escape')
		await at(page, input, `${on}: the list closed`)
	}
	const del = page.locator('.sv-orphans li button')
	await question(page, del.first(), 'orphan')
	await enter(page)
	await at(page, action(page, 0), 'orphan: deleting failed')
	fail = false
	await tabTo(page, action(page, 1), 'orphan: deleting for good')
	await enter(page)
	await until(async () => (await del.count()) === 1, `${page.e2eLabel}: one poll left`)
	await at(page, del.first(), 'orphan deleted')
	await enter(page)
	await at(page, action(page, 0), 'the last orphan')
	await tabTo(page, action(page, 1), 'the last orphan: the action')
	await enter(page)
	await at(page, page.locator('.sv-orphans__empty'), 'the last orphan deleted')
	await page.context().close()
}

export async function keyboard(world) {
	const failed = []
	const jobs = RUNS.flatMap(([device, scheme]) => [list, poll, others, admin].map((part) => () => part(world, device, scheme)))
	// at most three pages at once
	await Promise.all([0, 1, 2].map(async () => {
		for (let job = jobs.shift(); job; job = jobs.shift()) {
			await job().catch((e) => failed.push(`${String(e.message).split('\n')[0]} ${(String(e.stack).match(/keyboard\.mjs:\d+/g) || []).join(' ')}`))
		}
	}))
	if (failed.length) throw new Error(failed.join(' || '))
}
