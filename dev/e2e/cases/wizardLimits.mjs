// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case wizardLimits: what the server would refuse is said at the field while typing and locks the next step. On phone,
// tablet and laptop every field of step 1 is wrong at once: each hint, its field and "Next" are reached by wheel or
// finger only, and the hint at "Next" names the fields; the same poll, exactly at every limit, is then created.
// Case wizardValues: the values of the turnout field, a date typed in part, a field emptied while the clock ticks, 101 voter entries, and a deadline that passes while
// the preview is open.

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { OUT, TEAM, api, expect, expectEqual, expectLayout, idsByTitle, press, runLanguage, sleep, tr, trn, until } from '../lib/harness.mjs'
import { atRest, openWizard, pickVoter } from '../lib/flows.mjs'
import { start } from '../lib/human.mjs'

const RUN = Date.now().toString(36)
const tooLong = (n, max) => trn('%n character too many (at most {max}).', '%n characters too many (at most {max}).', n).replace('{max}', max)
const PAST = () => tr('This deadline is in the past. Pick a later time.')
const PASSED = () => tr('The deadline has passed. Set a new one in step 1 (Basics).')
const PART = () => tr('Enter the whole date and time, the year with four digits.')
const correct = (...names) => tr('To continue, correct: {fields}.', { fields: names.join(', ') })

async function shot(page, name) {
	if (process.env.HIMITSU_E2E_SHOTS !== '1') return
	const dir = join(OUT, 'wizard-limits-shots')
	mkdirSync(dir, { recursive: true })
	await page.screenshot({ path: join(dir, `${runLanguage()}-${page.e2eLabel}-${name}.png`) })
}

const text = async (locator) => (await locator.innerText()).replace(/\s+/g, ' ').trim()
const parts = (wiz) => ({
	next: wiz.locator('.sv-wizfoot .sv-btn--primary'),
	reason: wiz.locator('.sv-wizfoot .sv-hint--warn'),
	step: (n) => wiz.locator('.sv-step').nth(n - 1),
	card: (m) => wiz.locator(`.sv-mode-card:has(input[value="${m}"])`),
	quick: wiz.locator('.sv-quickset .sv-btn'),
	hint: (id) => wiz.locator(`#${id}-hint.sv-hint--warn`),
})

/** The field with this id says exactly this (null: nothing is wrong with it). */
async function says(wiz, id, wanted, what) {
	const hint = wiz.locator(`#${id}-hint.sv-hint--warn`)
	await until(async () => {
		const now = (await hint.count()) ? await text(hint) : null
		if (now !== wanted) throw new Error(`says "${now}"`)
		return true
	}, `${what}: the hint of #${id} is "${wanted}"`, 7000, 50)
	const field = wiz.locator('#' + id)
	expectEqual(await field.getAttribute('aria-invalid') === 'true', wanted !== null, `${what}: #${id} marked as wrong`)
	if (wanted !== null) expectEqual(await field.getAttribute('aria-describedby'), id + '-hint', `${what}: #${id} points to its hint`)
}

async function everyField(world, device, scheme) {
	const on = `${device} ${scheme}`
	const page = await world.page('e2e-owner', device, scheme)
	const h = await start(page, { touch: page.e2eTouch })
	const wiz = await openWizard(page)
	const w = parts(wiz)
	const title = `E2E Grenzen ${device} ${RUN} `
	const full = title + '🗳'.repeat(255 - title.length)
	const reach = async (locator, what) => {
		const r = await h.reach(locator)
		expect(r.ok, `${on}: ${what} not reachable by wheel or swipe`, r)
	}

	// the dialog grows while it opens: a tap before it stands lands beside its target
	const close = page.locator('.modal-container__close')
	await until(async () => (await close.boundingBox())?.width >= 43.5, `${on}: dialog open`)
	await atRest(close, `${on}: dialog`)
	await press(page, w.card('resistance'))
	await wiz.locator('#sv-threshold').waitFor()
	await pickVoter(page, wiz, TEAM, tr('{name} (group)', { name: TEAM }))
	const before = await wiz.locator('#sv-title').evaluate((el) => el.getBoundingClientRect().top - el.closest('.sv-create').getBoundingClientRect().top)
	await wiz.locator('#sv-title').fill(` ${full}🗳 `)
	await wiz.locator('#sv-desc').fill('ä'.repeat(2012) + '\n\n')
	await wiz.locator('#sv-threshold').fill('')
	await wiz.locator('#sv-quorum').fill('12.5')
	await wiz.locator('#sv-closesat').fill('2026-01-02T10:00')
	await says(wiz, 'sv-title', tooLong(1, 255), on)
	expectEqual(await wiz.locator('#sv-title').evaluate((el) => el.getBoundingClientRect().top - el.closest('.sv-create').getBoundingClientRect().top), before, `${on}: the title field moved when its hint came`)
	await says(wiz, 'sv-desc', tooLong(12, 2000), on)
	await says(wiz, 'sv-threshold', tr('Enter a number from 0 to 10, with at most one decimal place.'), on)
	await says(wiz, 'sv-quorum', tr('Enter a whole number from 0 to 100.'), on)
	await says(wiz, 'sv-closesat', PAST(), on)
	expectEqual(await wiz.locator('#sv-title').inputValue(), ` ${full}🗳 `, `${on}: the title stays as typed`)
	await until(async () => (await text(w.reason)) === correct(tr('Title'), tr('Description'), tr('Highest allowed average resistance'), tr('Minimum turnout'), tr('Deadline')), `${on}: the hint at "Next" names the wrong fields`)
	expect(await w.next.isDisabled() && await w.step(2).isDisabled(), `${on}: "Next" and step 2 locked`)
	// the frame of a wrong field has the colour of its hint
	for (const id of ['sv-title', 'sv-desc', 'sv-threshold', 'sv-quorum', 'sv-closesat']) {
		await wiz.locator('#' + id).evaluate((el) => el.blur())
		await until(() => wiz.locator('#' + id).evaluate((el) => getComputedStyle(el).borderTopColor === getComputedStyle(document.getElementById(el.id + '-hint')).color), `${on}: frame of #${id} in the colour of its hint`, 3000, 50)
	}
	await expectLayout(page, '.sv-create', 'every field wrong')

	// longer than the window: down to "Next" and back up, only as a person scrolls
	expect(await wiz.evaluate((el) => el.scrollHeight > innerHeight), `${on}: step 1 fits the window (content too short for this case)`)
	const ids = ['sv-title', 'sv-desc', 'sv-threshold', 'sv-quorum', 'sv-closesat']
	for (const id of ids) {
		await reach(wiz.locator('#' + id), '#' + id)
		await reach(w.hint(id), `the hint of #${id}`)
		await shot(page, `1-${id}`)
	}
	await reach(w.next, '"Next"')
	await reach(w.reason, 'the reason at "Next"')
	await shot(page, '2-next')
	await reach(w.hint('sv-title'), 'the hint of the title on the way up')

	// at the limits
	await wiz.locator('#sv-title').fill(` ${full} `)
	await wiz.locator('#sv-desc').fill('ä'.repeat(2000) + '\n\n')
	await wiz.locator('#sv-threshold').fill('10')
	await wiz.locator('#sv-quorum').fill('100')
	expect(await w.next.isDisabled(), `${on}: "Next" enabled while the deadline is in the past`)
	expectEqual(await text(w.reason), correct(tr('Deadline')), `${on}: only the deadline is left`)
	await press(page, w.quick.last())
	for (const id of ids) await says(wiz, id, null, on)
	await until(() => w.next.isEnabled(), `${on}: "Next" enabled at the limits`)
	expectEqual(await w.reason.count(), 0, `${on}: no reason left`)
	await press(page, w.next)

	// step 2: one character too many, said below its own row
	const long = 'Ö'.repeat(499) + '🗳'
	await wiz.locator('#sv-opt-0').fill('Ja')
	await wiz.locator('#sv-opt-1').fill(long + 'x')
	await says(wiz, 'sv-opt-1', tooLong(1, 500), on)
	await says(wiz, 'sv-opt-0', null, on)
	expectEqual([await w.next.isDisabled(), await text(w.reason)], [true, correct(tr('Option {number}', { number: 2 }))], `${on}: "Next" of step 2 locked, the reason names the option`)
	const gap = await wiz.evaluate(() => {
		const r = (e) => e.getBoundingClientRect()
		const rows = document.querySelectorAll('.sv-opt-row'), hint = r(document.getElementById('sv-opt-1-hint'))
		return { below: hint.top >= r(rows[1]).bottom, above: hint.bottom <= r(document.querySelector('.sv-opts__add')).top }
	})
	expect(gap.below && gap.above, `${on}: the hint stands between its row and what follows`, gap)
	await expectLayout(page, '.sv-create', 'a long option')
	await reach(w.hint('sv-opt-1'), 'the hint of the option')
	await reach(w.next, '"Next" of step 2')
	await shot(page, '3-option')
	await wiz.locator('#sv-opt-1').fill(long)
	await until(() => w.next.isEnabled(), `${on}: "Next" enabled with 500 characters`)
	await press(page, w.next)
	await wiz.getByRole('heading', { name: tr('Preview & create') }).waitFor()
	const created = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/1.0/polls'))
	await press(page, w.next)
	expectEqual((await created).status(), 201, `${on}: the server takes a poll at every limit`)
	const id = (await idsByTitle('e2e-owner'))[full]
	expect(id, `${on}: the poll is not in the API list`)
	world.track('e2e-owner', id)
	const poll = await api('e2e-owner', 'GET', '/polls/' + id)
	expectEqual([poll.description.length, poll.options[1].text, poll.quorumPercent, poll.thresholdPercent], [2000, long, 100, 100], `${on}: the poll as the server has it`)
}

// The turnout field and a date typed in part (keyboard).
async function typedValues(world) {
	const page = await world.page('e2e-owner', 'laptop', 'dark')
	const wiz = await openWizard(page)
	const w = parts(wiz)
	await wiz.locator('#sv-title').fill('E2E Werte')
	await pickVoter(page, wiz, TEAM, tr('{name} (group)', { name: TEAM }))
	await until(() => w.next.isEnabled(), 'values: "Next" enabled')
	const quorum = wiz.locator('#sv-quorum')
	const bad = tr('Enter a whole number from 0 to 100.')
	for (const [value, ok] of [['-1', false], ['7', true], ['101', false], ['', true], ['0.5', false], ['100', true], ['0', true]]) {
		await quorum.fill(value)
		await says(wiz, 'sv-quorum', ok ? null : bad, `turnout "${value}"`)
		expectEqual([await quorum.inputValue(), await w.next.isEnabled()], [value, ok], `turnout "${value}": value kept, "Next"`)
	}
	await quorum.fill('')
	await quorum.press('-')
	await says(wiz, 'sv-quorum', bad, 'turnout "-", which the browser reads as empty')
	await quorum.fill('50')

	// only the first part of a date: read as empty, so the poll would get no deadline
	const date = wiz.locator('#sv-closesat')
	await date.focus()
	await page.keyboard.type('12')
	await says(wiz, 'sv-closesat', null, 'a date in the middle of typing')
	await w.quick.first().focus()
	await says(wiz, 'sv-closesat', PART(), 'a date left unfinished')
	expect(await w.next.isDisabled(), 'an unfinished date: "Next" enabled')
	await shot(page, '4-part-of-a-date')
	await press(page, w.quick.first())
	await says(wiz, 'sv-closesat', null, 'after "In 24 h"')
	await until(() => w.next.isEnabled(), 'after "In 24 h": "Next" enabled')
}

// A field emptied to type a new number stays empty while the wizard looks at the clock (every 5 s).
async function clockAndTyping(world, device, scheme) {
	const page = await world.page('e2e-owner', device, scheme)
	const wiz = await openWizard(page)
	const w = parts(wiz)
	await wiz.locator('#sv-title').fill('E2E Uhr')
	await press(page, w.card('multiple_choice'))
	// the hint below the limit names no total while fewer options are filled in than may be ticked
	const may = wiz.locator('#sv-maxsel-hint')
	const short = (max) => tr('Eligible voters may tick up to {max} options (they do not have to pick that many).', { max })
	const total = (max) => tr('Eligible voters may tick up to {max} of {count} options (they do not have to pick that many).', { max, count: 5 })
	const none = tr('Empty = all options may be ticked.')
	expectEqual(await text(may), none, 'limit: the hint without an option')
	await pickVoter(page, wiz, TEAM, tr('{name} (group)', { name: TEAM }))
	await press(page, w.quick.last())
	await until(() => w.next.isEnabled(), 'clock: "Next" enabled')
	await press(page, w.next)
	for (let i = 0; i < 5; i++) {
		if (i > 1) await press(page, wiz.locator('.sv-opts__add'))
		await wiz.locator('#sv-opt-' + i).fill('Option ' + (i + 1))
		if (i > 0) continue
		await press(page, w.step(1))
		expectEqual(await text(may), none, 'limit: the hint with one option')
		await press(page, w.step(2))
	}
	await press(page, w.step(1))
	const max = wiz.locator('#sv-maxsel')
	expectEqual(await text(may), none, 'limit: the hint with five options')
	const quorum = wiz.locator('#sv-quorum')
	expectEqual(await max.inputValue(), '', 'clock: no limit typed')
	await max.fill('4')
	expectEqual(await text(may), total(4), 'limit: the hint with a limit of 4')
	await quorum.fill('')
	await max.press('Control+a')
	await max.press('Delete')
	await sleep(5600) // one look at the clock
	expectEqual([await max.inputValue(), await quorum.inputValue()], ['', ''], 'clock: emptied fields stay empty')
	await page.keyboard.type('3')
	expectEqual(await max.inputValue(), '3', 'clock: the number typed')
	await max.press('Delete')
	await max.press('Backspace')
	await max.evaluate((el) => el.blur())
	expectEqual([await max.inputValue(), await text(may)], ['', none], 'clock: left empty, there is no limit')
	await max.fill('3')
	expectEqual(await text(may), total(3), 'limit: the hint with a limit of 3')
	await press(page, w.step(2))
	for (let i = 0; i < 5; i++) await wiz.locator('#sv-opt-' + i).fill('')
	await press(page, w.step(1))
	expectEqual([await max.inputValue(), await text(may)], ['3', short(3)], 'limit: the field and its hint after the options were emptied')
}

// 101 entries: said at the field, the server is not asked; one less and it goes on.
async function manyVoters(world) {
	const page = await world.page('e2e-owner', 'laptop', 'light')
	let counted = 0
	await page.route(/\/api\/1\.0\/sources$/, (r) => r.fulfill({ json: Array.from({ length: 101 }, (_, i) => ({ type: 'group', id: `g${i}`, label: `Team ${i + 1}` })) }))
	await page.route('**/voters/count', (r) => { counted = r.request().postDataJSON().voters.length; return r.fulfill({ json: { count: 300, excluded: 0 } }) })
	const wiz = await openWizard(page)
	const w = parts(wiz)
	await wiz.locator('#sv-title').fill('E2E Viele')
	const input = wiz.locator('#sv-voters')
	const picked = wiz.locator('.sv-voters .vs__selected')
	await press(page, input)
	// 101 picks by keyboard, sent inside the page: one round trip per key took over a minute on a busy host. The list
	// stays open and marks the next entry after each pick.
	await input.evaluate(async (el) => {
		const count = () => document.querySelectorAll('.sv-voters .vs__selected').length
		const key = (keyCode) => el.dispatchEvent(new KeyboardEvent('keydown', { keyCode, bubbles: true, cancelable: true }))
		const end = Date.now() + 60000
		while (count() < 101 && Date.now() < end) {
			key(document.querySelector('.vs__dropdown-option--highlight') ? 13 : 40)
			await new Promise((resolve) => setTimeout(resolve))
		}
	})
	expectEqual(await picked.count(), 101, 'entries picked')
	const message = trn('%n entry too many (at most {max}). A group counts as one entry.', '%n entries too many (at most {max}). A group counts as one entry.', 1).replace('{max}', '100')
	await says(wiz, 'sv-voters', message, '101 entries')
	expectEqual((await wiz.locator('.sv-voters [role="status"]').textContent()).trim(), message, '101 entries: what a screen reader hears')
	expectEqual([await w.next.isDisabled(), await text(w.reason), await wiz.locator('.sv-voter-count').count()], [true, correct(tr('Eligible voters')), 0], '101 entries: locked with the reason, no count')
	expect(counted <= 100, `101 entries: the server was asked to count ${counted}`)
	await input.evaluate((el) => el.blur())
	await until(() => wiz.locator('.sv-voters').evaluate((el) => getComputedStyle(el.querySelector('.vs__dropdown-toggle')).borderBottomColor === getComputedStyle(el.querySelector('#sv-voters-hint')).color), '101 entries: frame of the field in the colour of its hint', 3000, 50)
	await wiz.locator('#sv-voters-hint').scrollIntoViewIfNeeded()
	await shot(page, '5-voters')
	await press(page, picked.last().locator('.vs__deselect'))
	await says(wiz, 'sv-voters', null, '100 entries')
	await until(() => w.next.isEnabled(), '100 entries: "Next" enabled')
	expectEqual(counted, 100, '100 entries: counted by the server')
}

// The deadline passes while the preview is open (the clock of the page jumps two days).
async function deadlinePasses(world) {
	const title = `E2E Frist verstrichen ${RUN}`
	const page = await world.page('e2e-owner', 'phone', 'dark')
	await page.addInitScript(() => { const now = Date.now; window.e2eAhead = 0; Date.now = () => now() + window.e2eAhead })
	let sent = 0
	page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/api/1.0/polls')) sent++ })
	const wiz = await openWizard(page)
	const w = parts(wiz)
	await wiz.locator('#sv-title').fill(title)
	await pickVoter(page, wiz, TEAM, tr('{name} (group)', { name: TEAM }))
	await press(page, w.quick.first())
	await until(() => w.next.isEnabled(), 'passing: "Next" enabled')
	await press(page, w.next)
	await wiz.locator('#sv-opt-0').fill('Ja')
	await wiz.locator('#sv-opt-1').fill('Nein')
	await press(page, w.next)
	await wiz.getByRole('heading', { name: tr('Preview & create') }).waitFor()
	expect(await w.next.isEnabled(), 'passing: "Create poll" enabled before the deadline')
	// at once, before the wizard has looked at the clock again: the click itself checks
	await page.evaluate(() => { window.e2eAhead = 2 * 864e5; document.querySelector('.sv-wizfoot .sv-btn--primary').click() })
	await until(async () => (await w.reason.count()) === 1 && (await text(w.reason)) === PASSED(), 'passing: the reason at "Create poll"', 7000)
	expectEqual([await w.next.isDisabled(), sent], [true, 0], 'passing: locked, nothing sent to the server')
	await w.reason.scrollIntoViewIfNeeded()
	await expectLayout(page, '.sv-create', 'deadline passed')
	await shot(page, '6-passed')
	await press(page, wiz.getByRole('button', { name: tr('Back') }))
	await wiz.getByRole('heading', { name: tr('Options') }).waitFor()
	expectEqual([await w.next.isDisabled(), await text(w.reason), await wiz.locator('#sv-opt-1').inputValue()], [true, PASSED(), 'Nein'], 'passing: step 2 says it too and keeps the options')
	await press(page, w.step(1))
	await says(wiz, 'sv-closesat', PAST(), 'passing: step 1')
	await press(page, w.quick.first())
	await until(() => w.step(3).isEnabled(), 'passing: the preview is open again')
	// an open wizard notices by itself, too
	await press(page, w.step(3))
	await page.evaluate(() => { window.e2eAhead = 4 * 864e5 })
	await until(async () => w.next.isDisabled(), 'passing: locked by itself', 8000)
	await press(page, w.step(1))
	await press(page, w.quick.last())
	await press(page, w.step(3))
	await press(page, w.next)
	await wiz.waitFor({ state: 'detached' })
	const id = (await idsByTitle('e2e-owner'))[title]
	expect(id, 'passing: the poll is not in the API list')
	world.track('e2e-owner', id)
	expectEqual(sent, 1, 'passing: one poll sent')
}

export async function wizardLimits(world) {
	await everyField(world, 'phone', 'dark')
	await everyField(world, 'tablet', 'light')
	await everyField(world, 'laptop', 'light')
}

export async function wizardValues(world) {
	await typedValues(world)
	await clockAndTyping(world, 'laptop', 'light')
	await clockAndTyping(world, 'tablet', 'dark')
	await manyVoters(world)
	await deadlinePasses(world)
}

