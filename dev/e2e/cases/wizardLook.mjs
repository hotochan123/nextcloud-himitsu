// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case wizardLook: the create wizard from the first field to the last button with long German names and 12 long options,
// every step longer than the window, on laptop, tablet and phone (also sideways), light and dark; only wheel, swipe, click
// and tap. The head with the title and the close button stays and nothing shows through it; "Cancel", "Back" and "Next"
// keep height and place when the hint beside them comes and goes; the deadline has one symbol, which opens the calendar;
// the value badge of the resistance preview stays on one line; the summary is flush, tight and bold; group names and options
// break between syllables in every method (phone, German). Groups and the count are answered by the case itself; nothing is stored.

import { expect, expectEqual, runLanguage, sleep, tr, until } from '../lib/harness.mjs'
import { PREVIEW_ROW, answerDiscard, atRest, openWizard } from '../lib/flows.mjs'
import { start } from '../lib/human.mjs'
import { expectSyllables } from './layout.mjs'

const GROUPS = ['Mitgliederversammlung der Wohnungsbaugenossenschaft Süd', 'Arbeitsgemeinschaft Gemeinschaftsgärten und Innenhofbegrünung']
const TITLE = 'Jahresabschlussfeier der Wohnungsbaugenossenschaft'
const OPTIONS = Array.from({ length: 12 }, (_, i) => `${i + 1} Donaudampfschifffahrtsgesellschaftskapitänsmütze oder Kernarbeitszeitregelung und Arbeitgeberzuschuss`)
// at the limit of 2000 characters, with an address that has no place to break
const DESCRIPTION = `Unterlagen: https://cloud.example.org/${'jahresabschluss'.repeat(14)}\n\n${'Bitte lest die Unterlagen vor der Abstimmung. '.repeat(50)}`.slice(0, 1990) + '\nEnde.'
const SYLLABLES = {
	Mitgliederversammlung: ['Mit', 'glie', 'der', 'ver', 'samm', 'lung'],
	Wohnungsbaugenossenschaft: ['Woh', 'nungs', 'bau', 'ge', 'nos', 'sen', 'schaft'],
	Arbeitsgemeinschaft: ['Ar', 'beits', 'ge', 'mein', 'schaft'],
	Gemeinschaftsgärten: ['Ge', 'mein', 'schafts', 'gär', 'ten'],
	Innenhofbegrünung: ['In', 'nen', 'hof', 'be', 'grü', 'nung'],
	'(Gruppe)': ['(Grup', 'pe)'], '(Gruppe),': ['(Grup', 'pe),'], oder: ['oder'],
}
const TEXTS = '.sv-pv-title, .sv-pv-lbl, .sv-pv-sname, .sv-pv-oname, .sv-summary dd'

const box = (locator) => locator.evaluate((el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom } })

/** The buttons under a step: size and place inside the foot. */
const foot = (wiz) => wiz.locator('.sv-wizfoot').evaluate((f) => {
	const at = f.getBoundingClientRect()
	return [...f.querySelectorAll('.sv-btn')].map((b) => { const r = b.getBoundingClientRect(); return [r.x - at.x, r.y - at.y, r.width, r.height].map(Math.round) })
})

/** The head as it stands now: an opaque bar over the whole dialog; under the title and the close button lies nothing but it. */
async function expectHead(page, what) {
	const m = await page.evaluate(() => {
		const head = document.querySelector('.sv-create__head'), close = document.querySelector('.modal-container__close'), area = document.querySelector('.modal-container__content')
		const [h, c, a] = [head, close, area].map((e) => e.getBoundingClientRect())
		const bad = []
		if (Math.abs(h.top - a.top) > 1) bad.push(`head ${h.top - a.top} px below the top of the dialog`)
		if (Math.abs(h.left - a.left) > 1 || h.right < a.left + area.clientWidth - 1) bad.push('head narrower than the dialog')
		if (c.left < h.left || c.right > h.right + 0.5 || c.top < h.top || c.bottom > h.bottom) bad.push('the close button leaves the head')
		if (c.width < 43.5 || c.height < 43.5) bad.push('the close button is small')
		const title = head.querySelector('h2').getBoundingClientRect()
		if (title.right > c.left) bad.push('the title runs under the close button')
		const ground = getComputedStyle(head).backgroundColor.match(/[\d.]+/g).map(Number)
		if (ground.length > 3 && ground[3] < 1) bad.push('the head lets things show through')
		// what stands below the close button, if one takes it away, and in the rest of the bar
		for (const [x, y] of [[c.left + 4, c.top + 4], [c.left + c.width / 2, c.top + c.height / 2], [c.right - 4, c.bottom - 4], [h.left + 6, h.top + h.height / 2], [h.left + h.width / 2, h.bottom - 4]]) {
			const hit = document.elementsFromPoint(x, y).find((e) => !close.contains(e))
			if (!hit || !head.contains(hit)) bad.push(`at ${Math.round(x)},${Math.round(y)}: ${hit && hit.className}`)
		}
		return bad
	})
	expect(m.length === 0, `${what}: head of the wizard`, m)
}

/** Without our button's symbol its place in the field is empty: the browser's own symbol is not drawn below it. */
async function blank(page, field, button) {
	await field.evaluate((el) => el.blur())
	const b = await box(button)
	await button.evaluate((el) => { el.style.opacity = 0 })
	const shot = (await page.screenshot({ clip: { x: b.x + 4, y: b.y + 8, width: b.width - 10, height: b.height - 16 } })).toString('base64')
	await button.evaluate((el) => { el.style.opacity = '' })
	return page.evaluate(async (data) => {
		const img = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: 'image/png' }))
		const ctx = new OffscreenCanvas(img.width, img.height).getContext('2d')
		ctx.drawImage(img, 0, 0)
		const px = new Uint32Array(ctx.getImageData(0, 0, img.width, img.height).data.buffer)
		return px.every((v) => v === px[0])
	}, shot)
}

/** With the mouse on the calendar button the field keeps its right edge: the button's ground does not cover it. */
async function expectEdge(page, field, button, what) {
	await field.evaluate((el) => el.blur())
	const f = await box(field), b = await box(button)
	const edge = async () => { await sleep(300); return (await page.screenshot({ clip: { x: f.right - 2, y: b.y + 8, width: 2, height: b.height - 16 } })).toString('base64') }
	const ground = () => button.evaluate((el) => getComputedStyle(el).backgroundColor)
	await page.mouse.move(f.x + 20, f.y - 60)
	const [rest, plain] = [await edge(), await ground()]
	await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
	const [hover, lit] = [await edge(), await ground()]
	expect(lit !== plain, `${what}: the calendar button answers the mouse`, lit)
	expect(rest === hover, `${what}: the calendar button covers the edge of the field on hover`)
}

/**
 * How much the ground right beside the focused dot (1 px off each corner) differs from the card further out, as the
 * largest difference of a colour value (0-255). One picture of the dot at rest: two drawings of it are never quite equal.
 */
async function squareAroundDot(page, dot) {
	await dot.evaluate((el) => el.focus({ preventScroll: true }))
	let at = ''
	const b = await until(async () => {
		const now = await box(dot), same = JSON.stringify(now) === at
		at = JSON.stringify(now)
		return same && now
	}, 'the dot at rest', 5000, 300)
	const shot = (await page.screenshot({ clip: { x: b.x - 6, y: b.y - 6, width: b.width + 12, height: b.height + 12 } })).toString('base64')
	return page.evaluate(async ({ data, w, h }) => {
		const img = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: 'image/png' }))
		const ctx = new OffscreenCanvas(img.width, img.height).getContext('2d')
		ctx.drawImage(img, 0, 0)
		const colour = (x, y) => [...ctx.getImageData(Math.floor(x * img.width / (w + 12)), Math.floor(y * img.height / (h + 12)), 1, 1).data]
		const card = colour(1.5, 1.5)
		return Math.max(...[[5, 5], [w + 7, 5], [5, h + 7], [w + 7, h + 7]].flatMap(([x, y]) => colour(x, y).map((v, k) => Math.abs(v - card[k]))))
	}, { data: shot, w: b.width, h: b.height })
}

async function run(world, device, scheme, mode) {
	const on = `wizard ${device} ${scheme}`
	const german = runLanguage() !== 'en'
	const page = await world.page('e2e-owner', device, scheme)
	await page.route(/\/api\/1\.0\/sources$/, (r) => r.fulfill({ json: GROUPS.map((label, i) => ({ type: 'group', id: `g${i}`, label })) }))
	await page.route('**/sources/users?*', (r) => r.fulfill({ json: [] }))
	await page.route('**/voters/count', (r) => r.fulfill({ json: { count: 12, excluded: 0 } }))
	const h = await start(page, { touch: page.e2eTouch })
	const wiz = await openWizard(page)
	const close = page.locator('.modal-container__close')
	const next = wiz.locator('.sv-wizfoot .sv-btn--primary')

	/** Scrolls to the control like a person, looks at the head there, then clicks or taps it where it stands. */
	const go = async (locator, what) => {
		const r = await h.reach(locator)
		expect(r.ok, `${on}: ${what} not reachable by wheel or swipe`, r)
		await expectHead(page, `${on}, at ${what}`)
		const b = await box(locator)
		if (page.e2eTouch) await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2)
		else await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
		return r
	}
	const heading = async (n) => {
		await until(() => wiz.locator('.sv-step-h').evaluate((e) => e === document.activeElement), `${on}: focus on the heading of step ${n}`)
		const r = await h.reach(wiz.locator('.sv-step-h'))
		expect(r.ok && r.steps === 0, `${on}: heading of step ${n} not in view after "Next"`, r)
		await expectHead(page, `${on}, step ${n}`)
	}
	const card = (m) => wiz.locator(`.sv-mode-card:has(input[value="${m}"])`)

	expectEqual(await wiz.getAttribute('lang'), runLanguage().replace('_', '-'), `${on}: language for the syllables`)
	await until(async () => (await box(close)).width >= 43.5, `${on}: dialog open`)
	await expectHead(page, `${on}, opened`)
	await go(wiz.locator('#sv-title'), 'the title')
	await page.keyboard.type(TITLE)
	await wiz.locator('#sv-desc').fill(DESCRIPTION)
	await go(card(mode), `method ${mode}`)
	// the focus draws no square around the dot of the chosen method (Nextcloud's was 14 and more off the tinted card)
	const square = await squareAroundDot(page, card(mode).locator('input'))
	expect(square <= 4, `${on}: the focus draws a square around the dot of the chosen method`, square)

	// step 1: the foot with the hint, then without it
	expect((await h.reach(next)).ok, `${on}: "Next" of step 1 not reachable`)
	expectEqual(await wiz.locator('.sv-wizfoot .sv-hint').count(), 1, `${on}: step 1 says what is missing`)
	const hinted = await foot(wiz)
	for (const name of GROUPS) {
		await go(wiz.locator('.sv-voters .vs__search input'), 'the voter field')
		const input = await h.reach(wiz.locator('.sv-voters .vs__search input'))
		expect(input.ok && input.steps === 0, `${on}: the row one types in is hidden while the list is open`, input)
		const option = page.locator('.vs__dropdown-option', { hasText: name })
		await atRest(option, `${on}: "${name}"`)
		const r = await h.reach(option)
		expect(r.ok, `${on}: "${name}" not reachable in the list`, r)
		const b = await box(option)
		if (page.e2eTouch) await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2)
		else await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
		await wiz.locator('.vs__selected', { hasText: name }).waitFor()
	}
	await until(() => next.isEnabled(), `${on}: "Next" of step 1 enabled`)

	// the deadline: one symbol, a button, opens the calendar of this very field, by mouse or finger and by keyboard
	const field = wiz.locator('#sv-closesat')
	const button = wiz.getByRole('button', { name: tr('Open calendar') })
	await field.evaluate((el) => {
		el.dataset.opened = 0
		const native = el.showPicker.bind(el)
		el.showPicker = () => { native(); el.dataset.opened++ } // counts only when the browser agrees
	})
	await go(button, 'the calendar button')
	await until(async () => (await field.getAttribute('data-opened')) === '1', `${on}: the calendar opens`)
	await field.evaluate((el) => el.blur())
	await button.focus()
	await page.keyboard.press('Enter')
	await until(async () => (await field.getAttribute('data-opened')) === '2', `${on}: the calendar opens by keyboard`)
	await field.evaluate((el) => el.blur())
	await go(wiz.locator('.sv-quickset .sv-btn').last(), '"In 1 week"')
	const date = await wiz.locator('.sv-select-wrap').evaluate((w) => {
		const f = w.querySelector('input'), b = w.querySelector('button'), i = w.querySelector('svg')
		const mid = (e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] }
		const [fr, br] = [f.getBoundingClientRect(), b.getBoundingClientRect()]
		const [bm, im] = [mid(b), mid(i)]
		return {
			value: f.value, symbols: w.querySelectorAll('svg').length,
			size: Math.min(br.width, br.height), level: Math.abs(mid(f)[1] - bm[1]), centred: Math.max(Math.abs(bm[0] - im[0]), Math.abs(bm[1] - im[1])),
			inside: br.right <= fr.right + 0.5 && br.left > fr.left, room: parseFloat(getComputedStyle(f).paddingRight) >= fr.right - br.left, cut: f.scrollWidth > f.clientWidth + 1,
		}
	})
	expect(date.value && date.symbols === 1 && (await blank(page, field, button)) && date.size >= 43.5 && date.level <= 1 && date.centred <= 1 && date.inside && date.room && !date.cut, `${on}: the deadline field`, date)

	if (device === 'laptop') await expectEdge(page, field, button, on)

	expect((await h.reach(next)).ok, `${on}: "Next" of step 1 not reachable`)
	expectEqual(await wiz.locator('.sv-wizfoot .sv-hint').count(), 0, `${on}: no hint once step 1 is complete`)
	const free = await foot(wiz)
	expectEqual(free, hinted, `${on}: the buttons of step 1 move or change with the hint`)
	expect(free.every((b) => Math.abs(b[3] - 44) <= 1), `${on}: height of the buttons of step 1`, free)
	await go(next, '"Next" of step 1')

	// step 2
	await heading(2)
	const locked = await foot(wiz)
	expectEqual(await wiz.locator('.sv-wizfoot .sv-hint').count(), 1, `${on}: step 2 says what is missing`)
	for (let i = 0; i < OPTIONS.length; i++) {
		if (await wiz.locator('.sv-opt-row').count() <= i) await go(wiz.locator('.sv-opts__add'), '"Add option"')
		await wiz.locator('#sv-opt-' + i).fill(OPTIONS[i])
	}
	expect((await h.reach(next)).ok, `${on}: "Next" of step 2 not reachable`)
	const open = await foot(wiz)
	expectEqual(open, locked, `${on}: the buttons of step 2 move or change with the hint`)
	expect(open.every((b) => Math.abs(b[3] - 44) <= 1), `${on}: height of the buttons of step 2`, open)
	await go(next, '"Next" of step 2')

	// step 3
	await heading(3)
	const preview = async (m) => {
		expectEqual(await wiz.locator('.sv-pv-body ' + PREVIEW_ROW[m]).count(), OPTIONS.length, `${on}: rows of the preview of ${m}`)
		if (m === 'resistance') {
			const badges = await wiz.locator('.sv-pv-slider').evaluateAll((els) => els.map((el) => {
				const v = el.querySelector('.sv-pv-sval'), r = document.createRange()
				r.selectNodeContents(v)
				const [b, c, name] = [v, el, el.querySelector('.sv-pv-sname')].map((e) => e.getBoundingClientRect())
				return { lines: new Set([...r.getClientRects()].map((q) => Math.round(q.top))).size, inside: b.right <= c.right && b.left >= name.right }
			}))
			expect(badges.every((b) => b.lines === 1 && b.inside), `${on}: a value badge breaks or leaves its card`, badges[0])
		}
		if (device !== 'phone' || !german) return
		const breaks = await expectSyllables(page, TEXTS, `${on} preview ${m}`, SYLLABLES)
		expect(breaks.length > 0, `${on} preview ${m}: no long word breaks on the phone (test text too short?)`)
	}
	await preview(mode)
	// the whole description, inside its card, down to its last line
	const desc = wiz.locator('.sv-pv-desc')
	expectEqual(await desc.innerText(), DESCRIPTION, `${on}: the description in the preview`)
	const fits = await desc.evaluate((el) => {
		const card = el.closest('.sv-preview'), area = el.closest('.modal-container__content')
		const range = document.createRange()
		range.selectNodeContents(el)
		const right = Math.max(...[...range.getClientRects()].map((r) => r.right))
		return { over: right - card.getBoundingClientRect().right, cut: el.scrollHeight - el.clientHeight, sideways: area.scrollWidth - area.clientWidth }
	})
	expect(fits.over < 0 && fits.cut <= 0 && fits.sideways <= 0, `${on}: the description leaves its card`, fits)
	const notice = await h.reach(wiz.locator('.sv-pv-note'))
	expect(notice.ok, `${on}: the notice below the description not reachable`, notice)
	const ends = await desc.evaluate((el) => {
		const range = document.createRange(), text = el.firstChild
		range.setStart(text, text.length - 5)
		range.setEnd(text, text.length)
		const r = range.getBoundingClientRect()
		return { top: r.top, seen: el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) }
	})
	expect(ends.seen, `${on}: the last line of the description is covered or out of view`, ends)
	expectEqual(await wiz.locator(TEXTS).evaluateAll((els) => [...new Set(els.map((e) => getComputedStyle(e).hyphens))]), ['auto'], `${on}: hyphens of the texts`)
	const rows = await wiz.locator('.sv-summary').evaluate((dl) => {
		const dts = [...dl.querySelectorAll('dt')], dds = [...dl.querySelectorAll('dd')], at = dl.getBoundingClientRect()
		const rect = (e) => e.getBoundingClientRect()
		const text = (e) => { const r = document.createRange(); r.selectNodeContents(e); return [...r.getClientRects()] }
		return {
			padding: [dl, ...dts, ...dds].map((e) => getComputedStyle(e).padding).filter((p) => p !== '0px'),
			weights: [...new Set(dds.map((e) => Number(getComputedStyle(e).fontWeight)))],
			left: Math.max(...dts.map((e) => Math.abs(text(e)[0].left - at.left))),
			right: Math.max(...dds.map((e) => Math.abs(Math.max(...text(e).map((r) => r.right)) - at.right))),
			level: Math.max(...dts.map((e, i) => Math.abs(text(e)[0].top - text(dds[i])[0].top))),
			gaps: dds.slice(1).map((e, i) => Math.round(rect(e).top - Math.max(rect(dds[i]).bottom, rect(dts[i]).bottom))),
		}
	})
	expect(rows.padding.length === 0 && rows.weights.every((w) => w >= 700) && rows.left <= 1 && rows.right <= 1 && rows.level <= 1.5 && rows.gaps.every((g) => g >= 4 && g <= 10), `${on}: the summary`, rows)
	const said = await wiz.locator('.sv-summary').innerText()
	for (const name of GROUPS) expect(said.includes(name), `${on}: the summary names "${name}"`, said)
	expect((await h.reach(wiz.locator('.sv-summary dd').last())).ok, `${on}: end of the summary not reachable`)
	const create = await h.reach(next)
	expect(create.ok, `${on}: "Create poll" not reachable`, create)
	await expectHead(page, `${on}, at "Create poll"`)
	const last = await foot(wiz)
	expect(last.every((b) => Math.abs(b[3] - 44) <= 1), `${on}: height of the buttons of step 3`, last)

	// the other ballots of the preview: back to step 1 by the stepper, another method, step 3 again
	for (const m of device === 'phone' ? ['simple_majority', 'multiple_choice', 'resistance', 'consent', 'ranked_choice'].filter((m) => m !== mode) : []) {
		await go(wiz.locator('.sv-step').first(), 'step 1 of the stepper')
		await go(card(m), `method ${m}`)
		await go(wiz.locator('.sv-step').last(), 'step 3 of the stepper')
		await wiz.locator('.sv-summary').waitFor()
		await preview(m)
	}

	// the close button is there without scrolling, wherever one is
	expect((await h.reach(next)).ok, `${on}: "Create poll" not reachable`)
	const x = await go(close, 'the close button')
	expectEqual(x.steps, 0, `${on}: the close button needed scrolling`)
	await answerDiscard(page, wiz)
	await page.context().close()
}

export async function wizardLook(world) {
	// every device once in each language; German, the longest texts, also in the other colour scheme
	const runs = [['phone', 'dark', 'resistance'], ['phoneLandscape', 'light', 'multiple_choice'], ['tablet', 'light', 'ranked_choice'], ['laptop', 'dark', 'ranked_choice']]
	if (runLanguage() === 'de') runs.push(['phone', 'light', 'consent'], ['phoneLandscape', 'dark', 'resistance'], ['tablet', 'dark', 'consent'], ['laptop', 'light', 'resistance'])
	// at most three pages at once
	await Promise.all([0, 1, 2].map(async () => { for (let r = runs.shift(); r; r = runs.shift()) await run(world, ...r) }))
}
