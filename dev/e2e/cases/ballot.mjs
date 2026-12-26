// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case ballot: the ballot and the poll page read and work cleanly. Sorting a ranked choice with 15 long options by
// finger (phone, tablet) keeps the moved option in view and the page still. The confirm dialog takes the keyboard focus
// and holds it until it closes (laptop, also at zoom 200 %). On the phone the title and the options break between
// syllables, a resistance value stays on one line, and multiple choice at its limit gives the reason once without
// squeezing an option (case ballotLimit: in a long list that reason stays in view). A consent motion of several lines stands inside its card.

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { OUT, api, expect, expectEqual, openApp, runLanguage, tr, until } from '../lib/harness.mjs'
import { fillBallot } from '../lib/flows.mjs'
import { start } from '../lib/human.mjs'
import { expectSyllables } from './layout.mjs'

const RUN = Date.now().toString(36)
const TITLE = 'Investitionsprogramm der Wohnungsbaugenossenschaft Süd: Vorschläge aus der Mitgliederwerkstatt'
const OPTIONS = [
	'Gemeinschaftsgarten hinter dem Haus mit Hochbeeten und Bank',
	'Regenwasserzisterne',
	'Dachflächenphotovoltaikanlage auf dem Lager samt Speicher',
	'Stellplatz mit Dach und Strom für Elektrofahrräder',
	'Kino',
]
const PLACES = Array.from({ length: 15 }, (_, i) => `${OPTIONS[i % 5]} (${i + 1})`)

/** HIMITSU_E2E_SHOTS=1: a screenshot of the window as it is, into <outputs>/ballot-shots/. */
async function shot(page, name) {
	if (process.env.HIMITSU_E2E_SHOTS !== '1') return
	const dir = join(OUT, 'ballot-shots')
	mkdirSync(dir, { recursive: true })
	await page.screenshot({ path: join(dir, `${runLanguage()}-${name}.png`) })
}

/** The row of an option: its place, its box, the scroll area around it, and whether both its edges are really seen. */
const rowState = (page, option) => page.locator('.vote-form .sv-opt', { hasText: option }).evaluate((row) => {
	let area = row.parentElement
	while (area.parentElement && !(/(auto|scroll)/.test(getComputedStyle(area).overflowY) && area.scrollHeight > area.clientHeight + 1)) area = area.parentElement
	const r = row.getBoundingClientRect(), a = area.getBoundingClientRect()
	const at = (y) => row.contains(document.elementFromPoint(r.left + r.width / 2, y))
	return { place: [...row.parentElement.querySelectorAll('.sv-opt')].indexOf(row), scrolled: area.scrollTop,
		above: Math.round(r.top - Math.max(0, a.top)), below: Math.round(Math.min(innerHeight, a.bottom) - r.bottom), seen: at(r.top + 3) && at(r.bottom - 3) }
})

/** Taps the arrow where it is on the screen (no scrolling first) until the option stands on place `to` (from 0). */
async function sortByFinger(page, option, way, to, what) {
	const arrow = page.getByRole('button', { name: tr(`Move “{option}” ${way}`, { option }) })
	let before = await rowState(page, option)
	while (before.place !== to) {
		const place = before.place + (way === 'up' ? -1 : 1)
		const box = await arrow.boundingBox()
		await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
		await until(async () => (await rowState(page, option)).place === place, `${what}: option on place ${place + 1}`, 5000, 50)
		await page.waitForTimeout(100) // a scroll adjustment of the browser comes with the next frame
		const now = await rowState(page, option)
		expect(now.seen && now.above >= -1 && now.below >= -1, `${what}: the moved option is out of view on place ${place + 1}`, { before, now })
		if (Math.abs(now.scrolled - before.scrolled) > 1) {
			expect(Math.min(Math.abs(now.above), Math.abs(now.below)) <= 1, `${what}: the page jumped on place ${place + 1}`, { before, now })
		}
		before = now
	}
}

async function sorting(world) {
	const poll = await world.poll('e2e-owner', { title: `${TITLE} ${RUN}`, mode: 'ranked_choice', options: PLACES })
	for (const [device, scheme] of [['phone', 'dark'], ['tablet', 'light']]) {
		const page = await world.page('e2e-voter', device, scheme)
		const h = await start(page, { touch: true })
		await openApp(page, '/poll/' + poll.id)
		await page.locator('.vote-form').waitFor()
		if (device === 'phone') {
			const title = page.locator('.sv-head__title')
			expectEqual(await title.evaluate((e) => [e.lang, getComputedStyle(e).hyphens]), [runLanguage().replace('_', '-'), 'auto'], 'title: language and hyphens')
			if (runLanguage() !== 'en') {
				expect((await expectSyllables(page, '.sv-head__title', 'title')).length > 0, 'title: no word breaks on the phone (test text too short?)')
			}
			await shot(page, 'phone-1-title')
		}
		const option = PLACES[12]
		const r = await h.reach(page.locator('.vote-form .sv-opt', { hasText: option }))
		expect(r.ok, `${device}: place 13 not reachable by swipe`, r)
		await sortByFinger(page, option, 'up', 0, `${device} up`)
		await shot(page, `${device}-2-place1`)
		await sortByFinger(page, option, 'down', 12, `${device} down`)
		await shot(page, `${device}-3-place13`)
		await page.context().close()
	}
	return poll
}

/** What has the keyboard focus: a name of a control of the dialog, 'box', or 'outside' of the dialog. */
const focus = (page) => page.evaluate(() => {
	const e = document.activeElement, box = document.querySelector('.sv-dialog')
	if (!box?.contains(e)) return 'outside'
	if (e === box) return 'box'
	if (e.matches('.sv-dialog__scroll')) return 'summary'
	return e.matches('.sv-dialog__head button') ? 'close' : e.matches('.sv-btn--primary') ? 'cast' : 'cancel'
})

async function keyboard(world, long) {
	const short = await world.poll('e2e-owner', { title: `E2E Fokus ${RUN}`, mode: 'simple_majority', options: ['Kino', 'Grillen'] })
	for (const [device, poll, stops] of [['laptop200', long, ['cancel', 'cast', 'close', 'summary']], ['laptop', short, ['cancel', 'cast', 'close']]]) {
		const page = await world.page('e2e-voter', device, 'light')
		const submit = page.locator('.vote-form .sv-submit')
		await openApp(page, '/poll/' + poll.id)
		await page.locator('.vote-form').waitFor()
		if (poll === long) await page.getByRole('button', { name: tr('This order is fine') }).focus()
		else await page.locator('.vote-form input').first().focus()
		await page.keyboard.press('Space')
		await until(() => submit.isEnabled(), `${device}: unlocked`)
		await submit.focus()
		await page.keyboard.press('Enter')
		await until(async () => (await focus(page)) === 'cancel', `${device}: focus on Cancel`, 3000)
		await shot(page, `${device}-4-dialog`)
		// twice round in each direction
		for (const [key, order] of [['Tab', stops], ['Shift+Tab', [stops[0], ...stops.slice(1).reverse()]]]) {
			const seen = []
			for (let i = 1; i <= 2 * order.length; i++) {
				await page.keyboard.press(key)
				seen.push(await focus(page))
			}
			expectEqual(seen, Array.from({ length: 2 * order.length }, (_, i) => order[(i + 1) % order.length]), `${device}: ${key} in the dialog`)
		}
		if (poll === long) {
			for (let i = 0; i < 3; i++) await page.keyboard.press('Tab')
			expectEqual(await focus(page), 'summary', `${device}: focus on the summary`)
			for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown')
			await until(() => page.locator('.sv-dialog__scroll').evaluate((e) => e.scrollTop > 0), `${device}: the arrow keys scroll the summary`, 3000)
		} else {
			// a zoom while the dialog is open: the summary scrolls only now, and Tab still reaches every button
			await page.setViewportSize({ width: 1366, height: 260 })
			expect(await page.locator('.sv-dialog__scroll').evaluate((e) => e.scrollHeight > e.clientHeight), `${device}: the summary does not scroll in the low window`)
			for (const key of ['Tab', 'Shift+Tab']) {
				const low = []
				for (let i = 0; i < 4; i++) {
					await page.keyboard.press(key)
					low.push(await focus(page))
				}
				expectEqual([...new Set(low)].sort(), ['cancel', 'cast', 'close', 'summary'], `${device}: ${key} in the low window`)
			}
			await page.setViewportSize({ width: 1366, height: 768 })
			await page.locator('.sv-dialog').getByRole('button', { name: tr('Cancel') }).focus()
			// a save that fails: the focus never leaves the dialog
			let answer
			const held = new Promise((resolve) => { answer = resolve })
			await page.route('**/vote', async (route) => { await held; await route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }) })
			await page.keyboard.press('Tab')
			expectEqual(await focus(page), 'cast', `${device}: focus on "Cast binding vote"`)
			await page.keyboard.press('Enter')
			await page.locator('.sv-dialog__actions .sv-btn--primary[disabled]').waitFor()
			await page.keyboard.press('Tab')
			expectEqual(await focus(page), 'close', `${device}: Tab while the vote is saved`)
			await page.keyboard.press('Tab')
			expectEqual(await focus(page), 'close', `${device}: only one stop while the vote is saved`)
			await page.keyboard.press('Shift+Tab')
			answer()
			await page.locator('.sv-dialog__actions .sv-btn--primary:not([disabled])').waitFor()
			expect((await focus(page)) !== 'outside', `${device}: focus outside after a failed save`)
			await page.unroute('**/vote')
		}
		await page.keyboard.press('Escape')
		await page.locator('.sv-dialog').waitFor({ state: 'detached' })
		await until(() => submit.evaluate((e) => e === document.activeElement), `${device}: focus back on the button`, 3000)
		expectEqual((await api('e2e-voter', 'GET', '/polls/' + poll.id)).hasVoted, false, `${device}: a vote was stored`)
		await page.context().close()
	}
}

/** Width and height of every option row and of its text. */
const sizes = (page) => page.locator('.vote-form .sv-opt').evaluateAll((rows) => rows.map((row) => {
	const r = row.getBoundingClientRect(), l = row.querySelector('.sv-lbl').getBoundingClientRect()
	return [r.width, r.height, l.width].map(Math.round)
}))

/** The note on the limit: wholly in view, and nothing lies over it. */
const noteSeen = (page) => page.locator('.sv-limit-note').evaluate((note) => {
	const r = note.getBoundingClientRect()
	const at = (y) => note.contains(document.elementFromPoint(r.left + r.width / 2, y))
	return r.top >= 0 && r.bottom <= innerHeight && at(r.top + 3) && at(r.bottom - 3)
})

/**
 * Multiple choice with 20 options, 5 allowed: the reason for the grey options is in view wherever one is in the list,
 * covers neither the row just picked nor, at the end, the last option or the button. Only wheel and swipe scroll.
 */
export async function ballotLimit(world) {
	const options = Array.from({ length: 20 }, (_, i) => `${OPTIONS[i % 5]} (${i + 1})`)
	const poll = await world.poll('e2e-owner', { title: `E2E Lange Liste ${RUN}`, mode: 'multiple_choice', maxSelections: 5, options })
	for (const [device, scheme] of [['phone', 'light'], ['phone', 'dark'], ['phoneLandscape', 'light'], ['tablet', 'light'], ['tablet', 'dark'], ['laptop', 'light'], ['laptop', 'dark'], ['laptop200', 'light']]) {
		const page = await world.page('e2e-voter', device, scheme)
		const what = `limit ${device} ${scheme}`
		const h = await start(page, { touch: page.e2eTouch })
		await openApp(page, '/poll/' + poll.id)
		const row = (n) => page.locator('.vote-form .sv-opt').nth(n)
		await row(0).waitFor()
		for (const n of [6, 7, 8, 9, 10]) {
			const r = await h.reach(row(n))
			expect(r.ok, `${what}: option ${n + 1} not reachable`, r)
			const box = await row(n).boundingBox()
			const at = [box.x + box.width / 2, box.y + box.height / 2]
			if (page.e2eTouch) await page.touchscreen.tap(...at)
			else await page.mouse.click(...at)
			await until(() => row(n).locator('input').isChecked(), `${what}: option ${n + 1} picked`)
		}
		await page.waitForTimeout(100)
		expect(await noteSeen(page), `${what}: the reason is not in view in the middle of the list`)
		const picked = await row(10).evaluate((e) => { const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.left + r.width / 2, r.bottom - 3)) })
		expect(picked, `${what}: the note covers the option just picked`)
		await shot(page, `${device}-${scheme}-8-limit-mitte`)
		for (const [el, name] of [[row(2), 'option 3'], [row(19), 'the last option'], [page.locator('.sv-submit'), 'the button']]) {
			const r = await h.reach(el)
			expect(r.ok, `${what}: ${name} not reachable (${r.why}, ${r.coveredBy})`, r)
			if (name !== 'the button') expect(await noteSeen(page), `${what}: the reason is not in view at ${name}`)
		}
		await shot(page, `${device}-${scheme}-9-limit-ende`)
		// back up with the keyboard: the note never lies over the box that has the focus
		if (!page.e2eTouch) {
			await page.locator('.sv-submit').focus()
			for (const n of [10, 9, 8, 7, 6]) {
				await page.keyboard.press('Shift+Tab')
				await page.waitForTimeout(100)
				expect(await row(n).locator('input').evaluate((e) => {
					const r = e.getBoundingClientRect()
					return e === document.activeElement && document.elementFromPoint(r.left + r.width / 2, r.bottom - 2) === e
				}), `${what}: the focus on option ${n + 1} is not in view`)
			}
		}
		await page.context().close()
	}
}

async function reading(world) {
	const choice = await world.poll('e2e-owner', { title: `E2E Limit ${RUN}`, mode: 'multiple_choice', maxSelections: 2, options: OPTIONS })
	const resistance = await world.poll('e2e-owner', { title: `E2E Werte ${RUN}`, mode: 'resistance', options: OPTIONS })
	const consent = await world.poll('e2e-owner', { title: `E2E Karten ${RUN}`, mode: 'consent', options: [...OPTIONS, `${OPTIONS[0]}, ${OPTIONS[2]} und ${OPTIONS[3]}`] })

	const phone = await world.page('e2e-voter', 'phone', 'light')
	await openApp(phone, '/poll/' + choice.id)
	await phone.locator('.vote-form').waitFor()
	const before = await sizes(phone)
	await fillBallot(phone, choice, [OPTIONS[0], OPTIONS[4]])
	const note = phone.locator('.sv-limit-note')
	await note.waitFor()
	expectEqual(await sizes(phone), before, 'limit: size of the options')
	expectEqual(await phone.locator('.vote-form .sv-chip').count(), 0, 'limit: chips on the options')
	expectEqual(await phone.locator('.vote-form .sv-opt input:disabled').evaluateAll((els) => els.map((e) => document.getElementById(e.getAttribute('aria-describedby'))?.matches('.sv-limit-note'))), [true, true, true], 'limit: reason of the locked options')
	if (runLanguage() !== 'en') await expectSyllables(phone, '.vote-form .sv-lbl', 'multiple choice')
	await shot(phone, 'phone-5-limit')

	await openApp(phone, '/poll/' + resistance.id)
	const values = phone.locator('.sv-so-val')
	const oneLine = async (what) => expect(await values.evaluateAll((els) => els.every((e) => {
		const range = document.createRange()
		range.selectNodeContents(e)
		return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size === 1 && e.scrollWidth <= e.clientWidth
	})), `resistance: a value wraps (${what})`)
	await values.first().waitFor()
	await oneLine('open')
	await fillBallot(phone, resistance, Object.fromEntries(OPTIONS.map((o, i) => [o, i % 2 ? 0 : 10])))
	await oneLine('0 and 10')
	await shot(phone, 'phone-6-values')
	await phone.context().close()

	for (const [device, scheme] of [['phone', 'light'], ['phone', 'dark'], ['laptop', 'light'], ['laptop', 'dark']]) {
		const page = await world.page('e2e-voter', device, scheme)
		await openApp(page, '/poll/' + consent.id)
		await page.locator('.sv-consent-field').first().waitFor()
		const cards = await page.locator('.sv-consent-field').evaluateAll((els) => els.map((card) => {
			const range = document.createRange()
			range.selectNodeContents(card.querySelector('legend'))
			const lines = [...range.getClientRects()], c = card.getBoundingClientRect(), buttons = card.querySelector('.sv-seg').getBoundingClientRect()
			return { lines: new Set(lines.map((r) => Math.round(r.top))).size,
				inside: lines.every((r) => r.top > c.top + 4 && r.left > c.left + 4 && r.right < c.right - 4 && r.bottom <= buttons.top) }
		}))
		expect(cards.every((c) => c.inside), `consent ${device} ${scheme}: a motion is not inside its card`, cards)
		expect(cards.some((c) => c.lines > 1), `consent ${device} ${scheme}: no motion of several lines (test text too short?)`, cards)
		await page.locator('.sv-consent-field').first().scrollIntoViewIfNeeded()
		await shot(page, `${device}-${scheme}-7-consent`)
		await page.context().close()
	}
}

export async function ballot(world) {
	const long = await sorting(world)
	await keyboard(world, long)
	await reading(world)
}
