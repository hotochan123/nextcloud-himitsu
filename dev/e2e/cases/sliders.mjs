// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case sliders: scrolling never changes a resistance vote. A resistance poll with 12 long German proposals on a phone
// and a tablet: a finger lands on each of the 12 sliders and swipes up (calmly, after a long rest, slanted, and at the
// end of the page): the page scrolls and every value stays, also the one set on purpose before; the shown numbers and
// thumbs never flicker to another value. A tap and a sideways drag do change exactly their slider, and the confirm
// dialog lists every option with its value. On the laptop a click and the arrow keys change a value, the wheel over a slider does not;
// a pen that lifts beside its slider sets the value, and keyboard and mouse still work afterwards.

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { OUT, expect, expectEqual, openApp, runLanguage, tr, until } from '../lib/harness.mjs'
import { start } from '../lib/human.mjs'

const RUN = Date.now().toString(36)
const PROPOSALS = [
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
]
const RUNS = [['phone', 'light'], ['tablet', 'dark'], ['laptop', 'light']]

async function shot(page, name) {
	if (process.env.HIMITSU_E2E_SHOTS !== '1') return
	const dir = join(OUT, 'slider-shots')
	mkdirSync(dir, { recursive: true })
	await page.screenshot({ path: join(dir, `${runLanguage()}-${page.e2eLabel}-${name}.png`) })
}

/** The values of all sliders (null = open); a shown number that differs from its thumb appears as "<thumb>≠<shown>". */
const values = (page) => page.locator('.sv-slider-opt').evaluateAll((opts) => opts.map((o) => {
	const thumb = o.querySelector('input').value
	const shown = o.querySelector('.sv-so-val').textContent.trim().split(' ')[0]
	if (shown === '–' && thumb === '0') return null // open: no value yet
	return thumb === shown ? Number(thumb) : `${thumb}≠${shown}`
}))

/** Notes every state of the sliders a person could see (one look per frame) until the returned function is called. */
async function watch(page) {
	await page.evaluate(() => {
		const look = () => [...document.querySelectorAll('.sv-slider-opt')].map((o) => o.querySelector('input').value + '|' + o.querySelector('.sv-so-val').textContent.trim().split(' ')[0]).join(' ')
		const seen = window.e2eSeen = [look()]
		const frame = () => {
			if (window.e2eSeen !== seen) return
			const now = look()
			if (now !== seen.at(-1)) seen.push(now)
			requestAnimationFrame(frame)
		}
		requestAnimationFrame(frame)
	})
	return () => page.evaluate(() => { const seen = window.e2eSeen; window.e2eSeen = null; return seen })
}

/** Where value v lies on a slider (the thumb is 16 px wide). */
async function pointAt(slider, v) {
	const b = await slider.boundingBox()
	return { x: b.x + 8 + (b.width - 16) * v / 10, y: b.y + b.height / 2 }
}

/** How far the area that scrolls the slider can still go down. */
const roomBelow = (slider) => slider.evaluate((el) => {
	let a = el.parentElement
	while (a && !(/(auto|scroll)/.test(getComputedStyle(a).overflowY) && a.scrollHeight > a.clientHeight + 1)) a = a.parentElement
	a ??= document.scrollingElement
	return a.scrollHeight - a.clientHeight - a.scrollTop
})

export async function sliders(world) {
	const uid = 'e2e-owner'
	const poll = await world.poll(uid, { title: `E2E Regler ${RUN}`, mode: 'resistance', thresholdPercent: 50, options: PROPOSALS })

	for (const [device, scheme] of RUNS) {
		const page = await world.page(uid, device, scheme)
		const where = `${device} ${scheme}`
		const h = await start(page, { touch: page.e2eTouch })
		await openApp(page, '/poll/' + poll.id)
		await page.locator('.vote-form').waitFor()
		const slider = (i) => page.locator('.sv-range').nth(i)
		const reach = async (locator, what) => {
			const r = await h.reach(locator)
			expect(r.ok, `${where}: ${what} not reachable by wheel or swipe (${r.why})`, r)
		}
		const wanted = PROPOSALS.map(() => null)
		expectEqual(await values(page), wanted, `${where}: values at the start`)

		if (page.e2eTouch) {
			// on purpose: a tap sets the second slider to 8
			await reach(slider(1), 'slider 2')
			const tap = await pointAt(slider(1), 8)
			await page.touchscreen.tap(tap.x, tap.y)
			wanted[1] = 8
			expectEqual(await values(page), wanted, `${where}: after a tap at 8 on slider 2`)

			const seen = await watch(page)
			for (let i = 0; i < PROPOSALS.length; i++) {
				await reach(slider(i), `slider ${i + 1}`)
				const at = await pointAt(slider(i), i % 2 ? 3 : 6)
				const how = i === 3 ? { rest: 900 } : i === 5 ? { dx: 50 } : {}
				// up through the ballot; where the page ends, the swipe goes down
				const dy = await roomBelow(slider(i)) > 60 ? -Math.min(250, at.y - 10) : 150
				await h.swipe(at, { dy, ...how })
				const moved = ((await pointAt(slider(i), 0)).y - at.y) * Math.sign(dy)
				expect(moved > 20, `${where}: a swipe on slider ${i + 1} did not scroll the page (${Math.round(moved)} px)`)
				expectEqual(await values(page), wanted, `${where}: after a swipe on slider ${i + 1}`)
				if (i === 5) await shot(page, '1-swiped-6')
			}
			// at the end of the page nothing scrolls any more: still no vote; and a swipe down on the way back
			const submit = page.locator('.sv-submit')
			await reach(submit, 'the submit button')
			for (let i = 0; i < 3; i++) await h.swipeDown()
			const last = await pointAt(slider(11), 5)
			await h.swipe(last, { dy: -200 })
			await h.swipe(await pointAt(slider(11), 5), { dy: 150 })
			expectEqual(await values(page), wanted, `${where}: after swipes on the last slider at the end of the page`)
			expectEqual((await seen()).length, 1, `${where}: a number or thumb moved while the finger only scrolled`)

			// on purpose: a sideways drag takes the last slider to 7 and shows the values on the way
			await reach(slider(11), 'slider 12')
			const from = await pointAt(slider(11), 0)
			const to = await pointAt(slider(11), 7)
			const live = await watch(page)
			await h.swipe(from, { dx: to.x - from.x })
			wanted[11] = 7
			expectEqual(await values(page), wanted, `${where}: after a drag to 7 on slider 12`)
			const steps = (await live()).length
			expect(steps >= 4, `${where}: the value does not follow the finger during the drag (${steps} states seen)`)
		} else {
			await reach(slider(0), 'slider 1')
			const at = await pointAt(slider(0), 6)
			await page.mouse.click(at.x, at.y)
			await page.keyboard.press('ArrowRight')
			wanted[0] = 7
			expectEqual(await values(page), wanted, `${where}: after a click at 6 and the right arrow key`)
			// a pen that lands on the slider and lifts beside it: a tap, and keyboard and mouse still work afterwards
			const cdp = await page.context().newCDPSession(page)
			const pen = (type, p, buttons) => cdp.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: type === 'mouseMoved' ? 'none' : 'left', buttons, clickCount: 1, pointerType: 'pen' })
			await page.evaluate(() => addEventListener('pointerdown', (e) => { window.e2ePointer = e.pointerType }, true))
			const land = await pointAt(slider(0), 3)
			const beside = { x: land.x, y: land.y + 40 }
			await pen('mousePressed', land, 1)
			await pen('mouseMoved', beside, 1)
			await pen('mouseReleased', beside, 0)
			expectEqual(await page.evaluate(() => window.e2ePointer), 'pen', `${where}: the pen is a pen`)
			wanted[0] = 3
			expectEqual(await values(page), wanted, `${where}: after a pen at 3 that lifted beside slider 1`)
			await slider(0).focus()
			await page.keyboard.press('ArrowRight')
			wanted[0] = 4
			expectEqual(await values(page), wanted, `${where}: the arrow key after the pen`)
			const click = await pointAt(slider(0), 8)
			await page.mouse.click(click.x, click.y)
			wanted[0] = 8
			expectEqual(await values(page), wanted, `${where}: a mouse click after the pen`)
			const y0 = (await slider(0).boundingBox()).y
			await page.mouse.wheel(0, 200)
			await page.waitForTimeout(200)
			// one turn of the wheel; on a busy machine the page follows later than the 200 ms
			await until(async () => (await slider(0).boundingBox()).y < y0 - 20, `${where}: the wheel over a slider scrolls the page`, 5000, 50)
			expectEqual(await values(page), wanted, `${where}: after the wheel over slider 1`)
		}

		// every slider needs a value before the ballot can go: the open ones get a 0
		for (let i = 0; i < PROPOSALS.length; i++) {
			if (wanted[i] !== null) continue
			await slider(i).fill('0')
			wanted[i] = 0
		}
		expectEqual(await values(page), wanted, `${where}: all sliders set`)

		// the confirm dialog lists every option with its value; it is longer than the window: reach its button
		const submit = page.locator('.sv-submit')
		await reach(submit, 'the submit button')
		await shot(page, '2-before-submit')
		await (page.e2eTouch ? submit.tap() : submit.click())
		const dialog = page.locator('.sv-dialog')
		await dialog.waitFor()
		const rows = (await dialog.locator('.sv-dialog__summary dd').allInnerTexts()).map((s) => s.replace(/\s+/g, ' ').trim())
		expectEqual(rows, wanted.map((v, i) => `${PROPOSALS[i]} — ${v} / 10`), `${where}: values in the confirm dialog`)
		await shot(page, '3-dialog')
		await reach(dialog.locator('.sv-dialog__summary dd').last(), 'the last answer in the dialog')
		await reach(dialog.locator('.sv-dialog__actions .sv-btn--primary'), 'the confirm button')
		await dialog.getByRole('button', { name: tr('Cancel') }).click()
		await dialog.waitFor({ state: 'detached' })
	}
}
