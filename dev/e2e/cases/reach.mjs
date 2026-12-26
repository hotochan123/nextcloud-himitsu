// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case reach: the confirm dialog "Cast binding vote" of a ranked choice with 15 long German options is longer than
// the window on a phone held sideways and on a laptop at zoom 200 %. Reached the way a person scrolls (wheel on the
// laptop, finger swipe on touch, lib/human.mjs), never with press(), click() or tap() first (they scroll their
// target into view): "This order is fine" and the submit button under the ballot, then the last row of the dialog's summary inside its own
// scroll area; then the title, Cancel and "Cast binding vote" must be fully in view and not covered, and only then
// are they pressed. On laptop (1366×768 and 683×384 = zoom 200 %), tablet, phone and phone sideways, light and dark.
// A short dialog (3 options) does not scroll at all.

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { OUT, api, expect, expectEqual, openApp, runLanguage, tr } from '../lib/harness.mjs'
import { start } from '../lib/human.mjs'

const RUN = Date.now().toString(36)
const LONG = [
	'Gemeinschaftsgarten hinter dem Verwaltungsgebäude mit Hochbeeten und Sitzbänken',
	'Fahrradabstellanlage mit Überdachung und Ladestationen für Elektrofahrräder',
	'Betriebskindergartenerweiterung um eine zusätzliche Gruppe für unter Dreijährige',
	'Dachflächenphotovoltaikanlage auf dem Lagergebäude samt Batteriespeicher',
	'Weiterbildungsprogramm zur Digitalisierung der Arbeitsabläufe im Rechnungswesen',
	'Neugestaltung des Pausenraums mit Kaffeemaschine, Sofaecke und Bücherregal',
	'Zuschuss zum Deutschlandticket für alle Beschäftigten einschließlich Auszubildender',
	'Lärmschutzmaßnahmen im Großraumbüro durch Akustikpaneele und Telefonkabinen',
	'Gesundheitstag mit Rückenschule, Augenuntersuchung und Ernährungsberatung im Frühjahr',
	'Mitarbeiterbefragungsauswertung durch eine unabhängige externe Beratungsgesellschaft',
	'Ausbau der Barrierefreiheit im Eingangsbereich mit automatischer Schiebetür',
	'Jahresabschlussfeier im Gemeindezentrum statt im bisherigen Restaurant am Marktplatz',
	'Einführung eines Jobrad-Leasingmodells mit Arbeitgeberzuschuss für Pendelnde',
	'Verlängerung der Kernarbeitszeitregelung um eine flexible Gleitzeitphase am Freitag',
	'Patenschaftsprogramm für neue Kolleginnen und Kollegen in den ersten sechs Monaten',
]
// laptop light is e2e-voter's one vote; phoneLandscape dark (last) is e2e-owner's; every other combination cancels
const RUNS = [
	['laptop', 'light', 'e2e-voter', true],
	['laptop', 'dark', 'e2e-owner', false],
	['laptop200', 'light', 'e2e-owner', false],
	['laptop200', 'dark', 'e2e-owner', false],
	['tablet', 'light', 'e2e-owner', false],
	['tablet', 'dark', 'e2e-owner', false],
	['phone', 'light', 'e2e-owner', false],
	['phone', 'dark', 'e2e-owner', false],
	['phoneLandscape', 'light', 'e2e-owner', false],
	['phoneLandscape', 'dark', 'e2e-owner', true],
]

/** Reaches the control like a person and fails unless it is fully in view and its middle is not covered. */
async function reachOk(h, locator, what) {
	const r = await h.reach(locator)
	expect(r.ok, `${what}: not reachable by wheel or swipe (${r.why}, ratio ${r.ratio}${r.coveredBy ? ', covered by ' + r.coveredBy : ''})`, r)
	return r
}

/** Clicks or taps a control that reachOk has just shown fully in view (no scrolling left to do). */
async function pressInView(page, locator) {
	const box = await locator.boundingBox()
	expect(box, 'control without a box')
	const x = box.x + box.width / 2, y = box.y + box.height / 2
	if (page.e2eTouch) await page.touchscreen.tap(x, y)
	else await page.mouse.click(x, y)
}

/** HIMITSU_E2E_SHOTS=1: a screenshot of the window as it is (no full page), into <outputs>/reach-shots/. */
async function shot(page, name) {
	if (process.env.HIMITSU_E2E_SHOTS !== '1') return
	const dir = join(OUT, 'reach-shots')
	mkdirSync(dir, { recursive: true })
	await page.screenshot({ path: join(dir, `${runLanguage()}-${name}.png`) })
}

/** The dialog's frame and its scroll area. */
async function dialogBox(page) {
	return page.locator('.sv-dialog').evaluate((d) => {
		const r = d.getBoundingClientRect()
		const s = d.querySelector('.sv-dialog__scroll')
		const o = d.closest('.sv-backdrop').getBoundingClientRect()
		return { top: r.top, bottom: r.bottom, vh: innerHeight, oTop: Math.max(0, o.top), oBottom: Math.min(innerHeight, o.bottom), scrolls: !!s && s.scrollHeight > s.clientHeight + 1 }
	})
}

export async function reach(world) {
	const owner = 'e2e-owner'
	const poll = await world.poll(owner, { title: `E2E Erreichbar ${RUN}`, mode: 'ranked_choice', options: LONG })
	const short = await world.poll(owner, { title: `E2E Erreichbar kurz ${RUN}`, mode: 'ranked_choice', options: ['Kino', 'Grillen', 'Wandern'] })

	for (const [device, scheme, uid, cast] of RUNS) {
		const page = await world.page(uid, device, scheme)
		const where = `${device} ${scheme}`
		const h = await start(page, { touch: page.e2eTouch })
		await openApp(page, '/poll/' + poll.id)
		const form = page.locator('.vote-form')
		await form.waitFor()

		// the note's button and the submit button under 15 long options: only by wheel or swipe
		const fine = form.getByRole('button', { name: tr('This order is fine') })
		await reachOk(h, fine, `${where} ballot "This order is fine"`)
		await shot(page, `${device}-${scheme}-0-open`)
		await pressInView(page, fine)
		const submit = form.locator('.sv-submit')
		await reachOk(h, submit, `${where} ballot submit`)
		await pressInView(page, submit)
		const dialog = page.locator('.sv-dialog')
		await dialog.waitFor()
		await page.waitForTimeout(150)

		// the box never outgrows its overlay or the window; title, close and both buttons are there without any scrolling
		const box = await dialogBox(page)
		expect(box.top >= box.oTop - 0.5 && box.bottom <= box.oBottom + 0.5, `${where}: dialog taller than its overlay in the window (${Math.round(box.top)}..${Math.round(box.bottom)}, overlay ${Math.round(box.oTop)}..${Math.round(box.oBottom)})`)
		const title = dialog.locator('#sv-confirm-title')
		const close = dialog.locator('.sv-dialog__head button')
		const cancel = dialog.getByRole('button', { name: tr('Cancel') })
		const confirm = dialog.locator('.sv-dialog__actions .sv-btn--primary')
		for (const [el, what] of [[title, 'title'], [close, 'close'], [cancel, 'Cancel'], [confirm, 'Cast binding vote']]) {
			const r = await reachOk(h, el, `${where} dialog ${what}`)
			expectEqual(r.steps, 0, `${where}: dialog ${what} needed scrolling`)
		}
		await shot(page, `${device}-${scheme}-1-open`)
		if (device === 'phoneLandscape' || device === 'laptop200') expect(box.scrolls, `${where}: the summary does not scroll inside the dialog`)

		// the whole summary: its last place, reached inside the dialog's own scroll area
		const last = dialog.locator('.sv-dialog__summary dd').last()
		expect((await last.innerText()).includes(LONG[14]), `${where}: last summary row is not the 15th option`)
		await reachOk(h, last, `${where} summary place 15`)
		await shot(page, `${device}-${scheme}-2-place15`)
		// after scrolling, the controls are still fully in view and not covered; the confirm button last of all
		for (const [el, what] of [[title, 'title'], [cancel, 'Cancel'], [confirm, 'Cast binding vote']]) {
			const r = await reachOk(h, el, `${where} dialog ${what} after scrolling`)
			expectEqual(r.steps, 0, `${where}: dialog ${what} moved out of view while the summary scrolled`)
		}

		if (cast) {
			const saved = page.waitForResponse((r) => /\/polls\/\d+\/vote$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST')
			await pressInView(page, confirm)
			expectEqual((await saved).status(), 200, `${where}: vote answered`)
			await form.waitFor({ state: 'detached' })
			expectEqual((await api(uid, 'GET', '/polls/' + poll.id)).hasVoted, true, `${where}: vote stored`)
		} else {
			await pressInView(page, cancel)
			await dialog.waitFor({ state: 'detached' })
		}

		// a short dialog stays as it was: no scroll area with overflow
		if (scheme === 'light' && !cast && (device === 'tablet' || device === 'phone')) {
			await openApp(page, '/poll/' + short.id)
			const sf = page.locator('.vote-form')
			await sf.waitFor()
			const sfFine = sf.getByRole('button', { name: tr('This order is fine') })
			await reachOk(h, sfFine, `${where} short ballot "This order is fine"`)
			await pressInView(page, sfFine)
			await reachOk(h, sf.locator('.sv-submit'), `${where} short ballot submit`)
			await pressInView(page, sf.locator('.sv-submit'))
			await dialog.waitFor()
			const b = await dialogBox(page)
			expect(!b.scrolls, `${where}: a three-option summary scrolls`)
			await pressInView(page, dialog.getByRole('button', { name: tr('Cancel') }))
			await dialog.waitFor({ state: 'detached' })
		}
	}
	for (const uid of ['e2e-owner', 'e2e-voter']) {
		expectEqual((await api(uid, 'GET', '/polls/' + poll.id)).hasVoted, true, `${uid} voted once`)
	}
}
