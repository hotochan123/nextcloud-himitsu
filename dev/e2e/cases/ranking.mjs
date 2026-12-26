// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case ranking: a ranked choice counts only after the voter's own decision. The ballot starts in the order of the
// options with "Cast binding vote" locked; the note right above it says so and holds "This order is fine". Moving an
// option (phone, dark, finger) or that button (laptop, light, mouse) frees the vote, and nothing on the ballot moves
// by it. The third ballot is filled with the keyboard alone: the focus follows the option up the list.

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { OUT, api, expect, expectEqual, openApp, press, runLanguage, tr, until } from '../lib/harness.mjs'

const RUN = Date.now().toString(36)
const OPTIONS = [
	'Gemeinschaftsgarten hinter dem Verwaltungsgebäude mit Hochbeeten und Sitzbänken',
	'Fahrradabstellanlage mit Überdachung und Ladestationen für Elektrofahrräder',
	'Dachflächenphotovoltaikanlage auf dem Lagergebäude samt Batteriespeicher',
	'Neugestaltung des Pausenraums mit Kaffeemaschine, Sofaecke und Bücherregal',
	'Lärmschutzmaßnahmen im Großraumbüro durch Akustikpaneele und Telefonkabinen',
	'Ausbau der Barrierefreiheit im Eingangsbereich mit automatischer Schiebetür',
]

/** HIMITSU_E2E_SHOTS=1: a screenshot of the window as it is, into <outputs>/ranking-shots/. */
async function shot(page, name) {
	if (process.env.HIMITSU_E2E_SHOTS !== '1') return
	const dir = join(OUT, 'ranking-shots')
	mkdirSync(dir, { recursive: true })
	await page.screenshot({ path: join(dir, `${runLanguage()}-${name}.png`) })
}

const order = async (page) => (await page.locator('.vote-form .sv-opt .sv-lbl').allInnerTexts()).map((s) => s.trim())
const arrow = (page, option, way) => page.getByRole('button', { name: tr(`Move “{option}” ${way}`, { option }) })
const fine = (page) => page.locator('.sv-missing').getByRole('button', { name: tr('This order is fine') })

/** Place and height of the note and the submit button (rows: also of every option), from the top of the ballot. */
const places = (page, rows = false) => page.locator('.vote-form').evaluate((form, rows) => {
	const y0 = form.getBoundingClientRect().top
	return [...form.querySelectorAll('.sv-missing, .sv-submit' + (rows ? ', .sv-opt' : ''))].map((e) => {
		const r = e.getBoundingClientRect()
		return [r.top - y0, r.height].map((v) => Math.round(v * 10) / 10)
	})
}, rows)

async function expectDecided(page, decided, what) {
	const note = page.locator('.sv-missing')
	const text = decided ? tr('The order is chosen.') : tr('Still open: sort or confirm.')
	expectEqual((await note.locator('.sv-missing__text').innerText()).trim(), text, `${what}: note`)
	expectEqual(await page.locator('.vote-form .sv-submit').isDisabled(), !decided, `${what}: button locked`)
	expectEqual(await fine(page).count(), decided ? 0 : 1, `${what}: "This order is fine" shown`)
	expect(await note.evaluate((e) => e.nextElementSibling.matches('.sv-submit')), `${what}: the note is not right above the button`)
}

async function open(page, poll, what) {
	await openApp(page, '/poll/' + poll.id)
	await page.locator('.vote-form').waitFor()
	expectEqual(await order(page), OPTIONS, `${what}: order at the start`)
	await expectDecided(page, false, `${what} at the start`)
}

/** The dialog lists the places in `wanted` order; casts and checks that the server got exactly this ranking. */
async function cast(page, poll, wanted, what) {
	const dialog = page.locator('.sv-dialog')
	await dialog.waitFor()
	const rows = (await dialog.locator('.sv-dialog__summary dd').allInnerTexts()).map((s) => s.replace(/\s+/g, ' ').trim())
	expectEqual(rows, wanted.map((text, i) => `${tr('Place {number}', { number: i + 1 })} — ${text}`), `${what}: places in the dialog`)
	const saved = page.waitForResponse((r) => /\/polls\/\d+\/vote$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST')
	await press(page, dialog.locator('.sv-dialog__actions .sv-btn--primary'))
	const response = await saved
	expectEqual(response.status(), 200, `${what}: vote answered`)
	const sent = response.request().postDataJSON().payload.ranking
	expectEqual(sent.map((id) => poll.options.find((o) => o.id === id).text), wanted, `${what}: ranking sent`)
}

const focused = (page) => page.evaluate(() => document.activeElement?.getAttribute('aria-label') || document.activeElement?.className || '')

export async function ranking(world) {
	const uid = 'e2e-voter'
	const make = (name) => world.poll('e2e-owner', { title: `E2E Rangfolge ${name} ${RUN}`, mode: 'ranked_choice', options: OPTIONS })

	// ---- finger: one move is a decision, also when it is taken back
	let poll = await make('Finger')
	let page = await world.page(uid, 'phone', 'dark')
	await open(page, poll, 'phone')
	await page.locator('.sv-missing').scrollIntoViewIfNeeded()
	await shot(page, 'phone-1-open')
	const [a, b, ...rest] = OPTIONS
	await press(page, arrow(page, b, 'up'))
	await until(async () => (await order(page))[0] === b, 'phone: option moved up')
	await expectDecided(page, true, 'phone after a move')
	await press(page, arrow(page, a, 'up'))
	await until(async () => (await order(page))[0] === a, 'phone: option moved back')
	await expectDecided(page, true, 'phone after moving back')
	await press(page, arrow(page, a, 'down'))
	await until(async () => (await order(page))[0] === b, 'phone: option moved down')
	await page.locator('.sv-submit').scrollIntoViewIfNeeded()
	await shot(page, 'phone-2-decided')
	await press(page, page.locator('.vote-form .sv-submit'))
	await cast(page, poll, [b, a, ...rest], 'phone')
	await page.context().close()

	// ---- what unlocks the vote moves nothing: by the button on both devices; a double tap does not open the dialog
	poll = await make('Maus')
	for (const [device, scheme] of [['phone', 'light'], ['laptop', 'light']]) {
		page = await world.page(uid, device, scheme)
		await open(page, poll, device)
		await fine(page).scrollIntoViewIfNeeded()
		await shot(page, `${device}-3-open`)
		const before = await places(page, true)
		const scrolled = await page.locator('.sv-submit').boundingBox()
		const box = await fine(page).boundingBox()
		const at = [box.x + box.width / 2, box.y + box.height / 2]
		for (let i = 0; i < 2; i++) {
			if (page.e2eTouch) await page.touchscreen.tap(...at)
			else await page.mouse.click(...at)
		}
		await until(() => page.locator('.vote-form .sv-submit').isEnabled(), `${device}: unlocked`)
		await expectDecided(page, true, `${device} after "This order is fine"`)
		expectEqual(await places(page, true), before, `${device}: rows, note and button after "This order is fine"`)
		expectEqual(await page.locator('.sv-submit').boundingBox(), scrolled, `${device}: the page scrolled`)
		expectEqual(await page.locator('.sv-dialog').count(), 0, `${device}: a double tap opened the dialog`)
		expectEqual(await order(page), OPTIONS, `${device}: order after "This order is fine"`)
		await shot(page, `${device}-4-decided`)
		// the same with a move, on a fresh ballot (the two rows swap their heights, the note and the button stay)
		await open(page, poll, device)
		const resting = await places(page)
		await press(page, arrow(page, OPTIONS[5], 'up'))
		await until(async () => (await order(page))[4] === OPTIONS[5], `${device}: last option moved up`)
		await expectDecided(page, true, `${device} after a move`)
		expectEqual(await places(page), resting, `${device}: note and button after a move`)
		if (device === 'phone') await page.context().close()
	}
	await open(page, poll, 'laptop')
	await press(page, fine(page))
	await press(page, page.locator('.vote-form .sv-submit'))
	await cast(page, poll, OPTIONS, 'laptop')
	await page.context().close()

	// ---- keyboard alone: Enter again and again on one arrow, then down once from place 1; the button leads on
	poll = await make('Tastatur')
	page = await world.page(uid, 'laptop', 'light')
	await open(page, poll, 'keyboard')
	const last = OPTIONS[5]
	await arrow(page, last, 'up').focus()
	for (let place = 4; place >= 0; place--) {
		await page.keyboard.press('Enter')
		await until(async () => (await order(page))[place] === last, `keyboard: last option on place ${place + 1}`)
		expectEqual(await focused(page), tr(`Move “{option}” ${place ? 'up' : 'down'}`, { option: last }), `keyboard: focus on place ${place + 1}`)
		const seen = await page.locator('.vote-form .sv-opt').nth(place).evaluate((e) => {
			const r = e.getBoundingClientRect()
			const top = document.elementFromPoint(r.left + r.width / 2, r.top + 3), bottom = document.elementFromPoint(r.left + r.width / 2, r.bottom - 3)
			return e.contains(top) && e.contains(bottom)
		})
		expect(seen, `keyboard: the option is out of view on place ${place + 1}`)
	}
	await shot(page, 'keyboard-5-place1')
	await expectDecided(page, true, 'keyboard after moving')
	// a fresh ballot: the button in the note, then on to the vote
	await open(page, poll, 'keyboard')
	await fine(page).focus()
	await page.keyboard.press('Enter')
	await until(() => page.evaluate(() => document.activeElement?.matches('.vote-form .sv-submit')), 'keyboard: focus on "Cast binding vote"', 3000)
	await shot(page, 'keyboard-6-fine')
	await page.keyboard.press('Enter')
	await cast(page, poll, OPTIONS, 'keyboard')
	expectEqual((await api(uid, 'GET', '/polls/' + poll.id)).hasVoted, true, 'keyboard: vote stored')
}
