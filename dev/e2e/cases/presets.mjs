// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case presets: a ballot never answers for the voter. A consent poll with 8 and a resistance poll with 12 long German
// options on a phone (dark, finger) and a laptop (light, mouse and keyboard): nothing is answered at the start,
// "Cast binding vote" is locked with the number of open options above it until each has an answer, "Show" brings the
// skipped option into view, gives it the focus and frames it (alike in both modes, until the focus moves on), and answering moves neither the next option nor the button. A 0 is
// an answer: by a tap or click at the left end and by the Home key; tabbing through leaves a slider open. The
// confirm dialog lists every answer. The API refuses an incomplete ballot.

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { API, OUT, api, expect, expectEqual, openApp, press, request, runLanguage, tr, trn } from '../lib/harness.mjs'
import { start } from '../lib/human.mjs'

const RUN = Date.now().toString(36)
const MOTIONS = [
	'Einführung einer verbindlichen Kernarbeitszeit von 10 bis 14 Uhr für alle Abteilungen',
	'Verlegung des Betriebsratsbüros in das Erdgeschoss des Verwaltungsgebäudes',
	'Anschaffung höhenverstellbarer Schreibtische für sämtliche Bildschirmarbeitsplätze',
	'Beibehaltung der bisherigen Urlaubsvertretungsregelung bis zum Jahresende',
	'Zuschuss zum Deutschlandticket für alle Beschäftigten einschließlich Auszubildender',
	'Lärmschutzmaßnahmen im Großraumbüro durch Akustikpaneele und Telefonkabinen',
	'Gesundheitstag mit Rückenschule, Augenuntersuchung und Ernährungsberatung im Frühjahr',
	'Jahresabschlussfeier im Gemeindezentrum statt im bisherigen Restaurant am Marktplatz',
]
const PROPOSALS = [...MOTIONS,
	'Gemeinschaftsgarten hinter dem Verwaltungsgebäude mit Hochbeeten und Sitzbänken',
	'Fahrradabstellanlage mit Überdachung und Ladestationen für Elektrofahrräder',
	'Dachflächenphotovoltaikanlage auf dem Lagergebäude samt Batteriespeicher',
	'Ausbau der Barrierefreiheit im Eingangsbereich mit automatischer Schiebetür',
]
const RUNS = [['phone', 'dark'], ['laptop', 'light']]

async function shot(page, name) {
	if (process.env.HIMITSU_E2E_SHOTS !== '1') return
	const dir = join(OUT, 'preset-shots')
	mkdirSync(dir, { recursive: true })
	await page.screenshot({ path: join(dir, `${runLanguage()}-${page.e2eLabel}-${name}.png`) })
}

/** Tops of all options and of the submit button, measured inside the ballot (scrolling does not count). */
const tops = (page) => page.locator('.vote-form').evaluate((form) => {
	const y0 = form.getBoundingClientRect().top
	return [...form.querySelectorAll('.sv-slider-opt, .sv-consent-field, .sv-submit')].map((e) => Math.round(e.getBoundingClientRect().top - y0))
})

/** The button is locked and the note counts `open` of `total`; with none open the button is free. */
async function expectOpen(page, open, total, what) {
	const note = open
		? trn('%n of {total} options has no answer yet.', '%n of {total} options have no answer yet.', open, { total })
		: tr('All options are answered.')
	expectEqual((await page.locator('.sv-missing__text').innerText()).trim(), note, `${what}: note`)
	expectEqual(await page.locator('.vote-form .sv-submit').isDisabled(), open > 0, `${what}: button locked`)
	expectEqual(await page.locator('.sv-open-hint:visible').evaluateAll((els) => els.filter((e) => getComputedStyle(e).visibility === 'visible').length), open, `${what}: hints at the open options`)
}

/** The options with a frame: their index and how the frame looks. */
const frames = (page) => page.locator('.sv-slider-opt, .sv-consent-field').evaluateAll((els) => els.flatMap((e, n) => {
	const s = getComputedStyle(e)
	return s.outlineStyle === 'none' ? [] : [{ n, look: `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor} ${s.outlineOffset}` }]
}))

/** "Show" brings option `el` (its box) fully into view, with the focus inside, and frames it alone; returns how the frame looks. */
async function expectShown(page, reach, el, what) {
	const show = page.getByRole('button', { name: tr('Show the next option without an answer') })
	await reach(show, 'Show')
	await press(page, show)
	const at = await el.evaluate((e) => { const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, h: innerHeight, focus: e.contains(document.activeElement), onAnswer: !!document.activeElement.closest('.sv-seg') } })
	expect(at.top >= 50 && at.bottom <= at.h, `${what}: "Show" does not bring the open option into view`, at)
	expect(at.focus, `${what}: "Show" does not focus the open option`)
	expect(!at.onAnswer, `${what}: "Show" puts the focus on an answer, which then looks picked`)
	const framed = await frames(page)
	const index = await el.evaluate((e) => [...document.querySelectorAll('.sv-slider-opt, .sv-consent-field')].indexOf(e))
	expectEqual(framed.map((f) => f.n), [index], `${what}: options framed by "Show"`)
	return framed[0].look
}

async function confirmRows(page, reach, rows, what) {
	const submit = page.locator('.vote-form .sv-submit')
	await reach(submit, 'the submit button')
	await press(page, submit)
	const dialog = page.locator('.sv-dialog')
	await dialog.waitFor()
	const seen = (await dialog.locator('.sv-dialog__summary dd').allInnerTexts()).map((s) => s.replace(/\s+/g, ' ').trim())
	expectEqual(seen, rows, `${what}: answers in the dialog`)
	await shot(page, `${what}-dialog`)
	const confirm = dialog.locator('.sv-dialog__actions .sv-btn--primary')
	await reach(dialog.locator('.sv-dialog__summary dd').last(), 'the last answer in the dialog')
	await reach(confirm, 'the confirm button')
	const saved = page.waitForResponse((r) => /\/polls\/\d+\/vote$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST')
	await press(page, confirm)
	expectEqual((await saved).status(), 200, `${what}: vote answered`)
}

export async function presets(world) {
	const owner = 'e2e-owner'
	for (const [i, [device, scheme]] of RUNS.entries()) {
		const uid = ['e2e-voter', 'e2e-voter2'][i]
		const consent = await world.poll(owner, { title: `E2E Ohne Vorgabe Konsent ${device} ${RUN}`, mode: 'consent', options: MOTIONS })
		const res = await world.poll(owner, { title: `E2E Ohne Vorgabe Widerstand ${device} ${RUN}`, mode: 'resistance', options: PROPOSALS })
		const page = await world.page(uid, device, scheme)
		const h = await start(page, { touch: page.e2eTouch })
		const where = `${device} ${scheme}`
		const reach = async (locator, what) => {
			const r = await h.reach(locator)
			expect(r.ok, `${where}: ${what} not reachable by wheel or swipe (${r.why})`, r)
		}

		// ---- consent: every motion but the fourth, then "Show" leads to it
		await openApp(page, '/poll/' + consent.id)
		await page.locator('.vote-form').waitFor()
		const field = (n) => page.locator('.sv-consent-field').nth(n)
		expectEqual(await page.locator('.sv-consent-field [aria-pressed="true"]').count(), 0, `${where} consent: answers at the start`)
		await expectOpen(page, 8, 8, `${where} consent at the start`)
		await shot(page, 'consent-1-start')
		// a tap on the text of a motion neither answers nor marks it
		await press(page, field(0).locator('legend'))
		await expectOpen(page, 8, 8, `${where} consent after a tap on the text of a motion`)
		expect(!(await field(0).evaluate((e) => e.matches(':focus'))), `${where} consent: a tap on the text of a motion frames it`)
		const before = await tops(page)
		const names = [tr('Agree'), tr('Concerns'), tr('Objection')]
		const given = MOTIONS.map((_, n) => (n === 1 ? 1 : n === 6 ? 2 : 0))
		let open = 8
		for (let n = 0; n < MOTIONS.length; n++) {
			if (n === 3) continue
			const button = field(n).getByRole('button', { name: names[given[n]] })
			await reach(button, `an answer of motion ${n + 1}`)
			await press(page, button)
			await expectOpen(page, --open, 8, `${where} consent after motion ${n + 1}`)
			expectEqual(await tops(page), before, `${where} consent: something moved after motion ${n + 1}`)
		}
		await reach(page.locator('.vote-form .sv-submit'), 'the submit button')
		await shot(page, 'consent-2-one-open')
		const consentFrame = await expectShown(page, reach, field(3), `${where} consent`)
		await shot(page, 'consent-3-shown')
		await press(page, field(3).getByRole('button', { name: names[0] }))
		await expectOpen(page, 0, 8, `${where} consent all answered`)
		expectEqual(await tops(page), before, `${where} consent: something moved after the last answer`)
		await confirmRows(page, reach, MOTIONS.map((m, n) => `${m} — ${names[given[n]]}`), 'consent')

		// ---- resistance: 0 is an answer and never comes by itself
		await openApp(page, '/poll/' + res.id)
		await page.locator('.vote-form').waitFor()
		const slider = (n) => page.locator('.sv-range').nth(n)
		const shown = async (n) => (await page.locator('.sv-so-val').nth(n).innerText()).trim()
		const at = async (n, v) => { const b = await slider(n).boundingBox(); return { x: b.x + 8 + (b.width - 16) * v / 10, y: b.y + b.height / 2 } }
		const tapAt = async (n, v) => {
			await reach(slider(n), `slider ${n + 1}`)
			const p = await at(n, v)
			await (page.e2eTouch ? page.touchscreen.tap(p.x, p.y) : page.mouse.click(p.x, p.y))
		}
		expectEqual((await page.locator('.sv-so-val').allInnerTexts()).map((s) => s.trim()), PROPOSALS.map(() => '– / 10'), `${where} resistance: values at the start`)
		expectEqual(await slider(0).getAttribute('aria-valuetext'), tr('No value yet'), `${where} resistance: what a screen reader says`)
		await expectOpen(page, 12, 12, `${where} resistance at the start`)
		await shot(page, 'resistance-1-start')
		// the text of a proposal is the slider's label: a tap on it, or on the numbers below, is no answer
		await press(page, page.locator('.sv-so-name').first())
		await press(page, page.locator('.sv-ticks').first())
		await expectOpen(page, 12, 12, `${where} resistance after a tap on the text of a proposal`)
		const place = await tops(page)
		const want = PROPOSALS.map((_, n) => (n % 3 === 1 ? 10 : n % 3 === 2 ? 4 : 0))
		open = 12
		for (let n = 0; n < PROPOSALS.length; n++) {
			if (n === 9) continue
			if (n === 3 && page.e2eTouch) {
				// a drag that starts on an open slider: the thumb appears under the finger and follows it
				await reach(slider(n), 'slider 4')
				const from = await at(n, 1)
				await h.swipe(from, { dx: (await at(n, 6)).x - from.x })
				expectEqual(await shown(n), '6 / 10', `${where} resistance: a drag on an open slider`)
			}
			if (n === 6 && !page.e2eTouch) {
				// the keyboard: tabbing through answers nothing, Home does
				await reach(slider(n), 'slider 7')
				await slider(n - 1).focus()
				await page.keyboard.press('Tab')
				expect(await slider(n).evaluate((e) => e === document.activeElement), `${where} resistance: Tab goes to the next slider`)
				await page.keyboard.press('Tab')
				await page.keyboard.press('Shift+Tab')
				expectEqual(await shown(n), '– / 10', `${where} resistance: tabbing through a slider`)
				await page.keyboard.press('Home')
			} else {
				await tapAt(n, want[n])
			}
			expectEqual(await shown(n), `${want[n]} / 10`, `${where} resistance: value of slider ${n + 1}`)
			await expectOpen(page, --open, 12, `${where} resistance after slider ${n + 1}`)
			expectEqual(await tops(page), place, `${where} resistance: something moved after slider ${n + 1}`)
		}
		await shot(page, 'resistance-2-one-open')
		expectEqual(await frames(page), [], `${where} resistance: frames before "Show"`)
		const frame = await expectShown(page, reach, page.locator('.sv-slider-opt').nth(9), `${where} resistance`)
		expectEqual(frame, consentFrame, `${where} resistance: the frame, as in consent`)
		expect(frame.startsWith('solid 2px '), `${where} resistance: the frame is no line of 2 px`, frame)
		expectEqual(await tops(page), place, `${where} resistance: the frame moved something`)
		await shot(page, 'resistance-3-shown')
		await tapAt(9, want[9])
		await expectOpen(page, 0, 12, `${where} resistance all answered`)
		expectEqual((await frames(page)).map((f) => f.n), [9], `${where} resistance: framed while its slider keeps the focus`)
		// a tap on the text of the proposal above gives that slider the focus: the frame goes, no other comes
		const above = page.locator('.sv-so-name').nth(8)
		await reach(above, 'the text of proposal 9')
		await press(page, above)
		expect(await slider(8).evaluate((e) => e === document.activeElement), `${where} resistance: the focus did not move on to slider 9`)
		expectEqual(await frames(page), [], `${where} resistance: frames after the focus moved on`)
		await reach(page.locator('.vote-form .sv-submit'), 'the submit button')
		await shot(page, 'resistance-4-complete')
		await confirmRows(page, reach, PROPOSALS.map((p, n) => `${p} — ${want[n]} / 10`), 'resistance')

		// ---- the server refuses a ballot with an option missing or open
		const ids = (poll) => poll.options.map((o) => o.id)
		for (const [poll, payload] of [
			[consent, { consent: Object.fromEntries(ids(consent).slice(1).map((id) => [id, 'yes'])) }],
			[consent, { consent: Object.fromEntries(ids(consent).map((id, n) => [id, n ? 'yes' : null])) }],
			[res, { scores: Object.fromEntries(ids(res).slice(1).map((id) => [id, 0])) }],
			[res, { scores: Object.fromEntries(ids(res).map((id, n) => [id, n ? 0 : null])) }],
		]) {
			expectEqual((await request(owner, 'POST', `${API}/polls/${poll.id}/vote`, { payload })).status, 400, `${poll.mode}: an incomplete ballot`)
			expectEqual((await api(owner, 'GET', '/polls/' + poll.id)).hasVoted, false, `${poll.mode}: an incomplete ballot was stored`)
		}
		await page.context().close()
	}
}
