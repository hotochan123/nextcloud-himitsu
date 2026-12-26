// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case sourcesFailed: the own groups and teams of the wizard do not come (500, cut off), come late, or the access is gone. A
// failure is said below "Eligible voters" at once, looks like the failed count of the voters and locks nothing: people are
// searched for, picked, and step 2 is reached. "Try again" asks once per press and keeps the focus. While they are loading the
// open list says so; then they appear by themselves, and typed text, picked entries, the marked person and the place of the
// people found stay. Below people found the list names the failure, too, and hides nobody.
//
// Case sourcesLong: 14 people with long names, while the groups are loading and once they have failed: nobody is hidden behind
// the line below them, the last one is reached and picked; with 12 of them picked both messages are reached by wheel and finger.
//
// Case sourcesStay: nobody in the open list moves then, wherever the list stands and is scrolled to.

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { OUT, TEAM, expect, expectEqual, expectLayout, expectScheme, press, runLanguage, sleep, tr, until } from '../lib/harness.mjs'
import { atRest, openWizard, pickVoter, shownVoterCount } from '../lib/flows.mjs'
import { start } from '../lib/human.mjs'
import { FAIL, focused, gate, isCount, retries, retryOf } from './loadErrors.mjs'

const OWNER = 'e2e-owner'
const PEOPLE = ['e2e-voter', 'e2e-voter2', 'e2e-outsider']
const isSources = (url) => url.pathname.endsWith('/api/1.0/sources')
const LOST = (route) => route.fulfill({ status: 403, headers: { 'X-Himitsu-Access': 'none' }, json: { error: 'x' } })

const failure = () => tr('Your groups and teams could not be loaded.')
const loading = () => tr('Loading groups and teams …')
const typeHint = () => tr('Type a name to search for people.')
const squash = (s) => s.replace(/\s+/g, '')

async function shot(page, name) {
	if (process.env.HIMITSU_E2E_SHOTS !== '1') return
	mkdirSync(join(OUT, 'sourcesFailed-shots'), { recursive: true })
	await page.screenshot({ path: join(OUT, 'sourcesFailed-shots', `${runLanguage()}-${page.e2eLabel}-${name}.png`) })
}

const menuOf = (page) => page.locator('.vs__dropdown-menu')
/** The line below the entries of the open list: which ones are missing. */
const below = (page) => menuOf(page).locator('.sv-picker__missing')
const entries = async (page) => (await menuOf(page).locator('.vs__dropdown-option').allTextContents()).map(squash)
const listSays = (page, text, what) => until(async () => (await menuOf(page).locator('.vs__no-options').innerText()).trim() === text, `${what}: the list says "${text}"`, 5000, 50)
const lookOf = (box) => box.evaluate((el) => {
	const of = (e, keys) => { const cs = getComputedStyle(e); return keys.map((k) => cs[k]) }
	const [p, b] = [el.querySelector('p'), el.querySelector('button')]
	return [of(p, ['color', 'fontSize', 'fontWeight', 'marginTop', 'marginBottom']), of(b, ['color', 'backgroundColor', 'borderColor', 'fontSize', 'height']), b.getBoundingClientRect().height, !!p.querySelector('svg'), el.getAttribute('role')]
})

async function failed(world, device, scheme, how, keyboard) {
	const what = `${device} ${how}`
	const page = await world.page(OWNER, device, scheme)
	const g = await gate(page, isSources, 'GET', how)
	const counts = await gate(page, isCount, 'POST', null)
	const wiz = await openWizard(page)
	const box = wiz.locator('.sv-sources-failed')
	await box.getByText(failure(), { exact: true }).waitFor()
	expectEqual([await menuOf(page).count(), await page.locator('.toastify').count(), g.asked], [0, 0, 1], `${what}: open lists, toasts and requests`)
	const [field, at] = [await wiz.locator('.sv-voters .v-select').boundingBox(), await box.boundingBox()]
	expect(at.y >= field.y + field.height && at.y - field.y - field.height < 80, `${what}: the message is not right below the field`, [field, at])
	await expectLayout(page, '.sv-create', what)
	await expectScheme(page, '.sv-create', scheme, what)
	await box.scrollIntoViewIfNeeded()
	await shot(page, '1-failed')

	// it locks nothing: people are found, picked and counted, step 2 opens; back in step 1 it still stands there
	const input = wiz.locator('input#sv-voters')
	await press(page, input)
	await listSays(page, `${failure()} ${typeHint()}`, what)
	await shot(page, '2-list')
	await input.fill('zzz-nobody')
	await listSays(page, `${failure()} ${tr('Nobody found. Only people who may use Himitsu are offered.')}`, what)
	expectEqual(await below(page).count(), 0, `${what}: the failure a second time in a list without entries`)
	await input.fill('e2e-voter')
	await menuOf(page).locator('.vs__dropdown-option', { hasText: 'e2e-voter2' }).waitFor()
	expectEqual((await below(page).allInnerTexts()).map((s) => s.trim()), [failure()], `${what}: below the people found`)
	await atRest(menuOf(page), `${what}: the list with people`)
	expect(await below(page).evaluate((el) => { const [a, m] = [el, el.parentElement].map((e) => e.getBoundingClientRect()); return a.top >= m.top && a.bottom <= m.bottom + 1 && m.bottom <= innerHeight && el.scrollWidth <= el.clientWidth }), `${what}: the line below the people is not whole`)
	await shot(page, '2-people')
	// the people search fails as well: both are said
	const users = '**/sources/users?*'
	await page.route(users, FAIL[500])
	await input.fill('e2e-vot')
	await menuOf(page).locator('.sv-voters__failed').waitFor()
	expectEqual((await below(page).allInnerTexts()).map((s) => s.trim()), [failure()], `${what}: below the failed search`)
	await shot(page, '2-search-failed')
	await page.unroute(users)
	for (const uid of PEOPLE) await pickVoter(page, wiz, uid, uid)
	await until(async () => (await shownVoterCount(wiz)) === 3, `${what}: three people counted`)
	await press(page, input)
	await input.fill('e2e-outsider')
	await listSays(page, `${failure()} ${tr('Already selected: {name}', { name: 'e2e-outsider' })}`, what)
	await input.press('Escape')
	const next = wiz.getByRole('button', { name: tr('Next: Options') })
	expectEqual((await wiz.locator('.sv-wizfoot .sv-hint').innerText()).trim(), tr('Title and eligible voters are needed to continue.'), `${what}: the reason at "Next" without a title`)
	await wiz.locator('#sv-title').fill('E2E Gruppen fehlen')
	expectEqual(await wiz.locator('.sv-wizfoot .sv-hint').count(), 0, `${what}: a reason at "Next" though step 1 is done`)
	await press(page, next)
	await wiz.locator('#sv-opt-0').waitFor()
	await press(page, wiz.locator('.sv-step').first())
	await box.waitFor()

	// beside a failed count: the same look, and each button repeats only its own request
	counts.how = how
	await press(page, wiz.locator('.sv-voters .vs__deselect').last())
	const countBox = wiz.locator('.sv-count-failed')
	await countBox.waitFor()
	if (await menuOf(page).count()) await page.keyboard.press('Escape')
	expectEqual(await lookOf(box), await lookOf(countBox), `${what}: look beside the failed count`)
	await countBox.scrollIntoViewIfNeeded()
	await shot(page, '3-both')
	g.asked = counts.asked = 0
	counts.how = null
	await press(page, retryOf(countBox))
	await countBox.waitFor({ state: 'detached' })
	expectEqual([g.asked, counts.asked, await box.count()], [0, 1, 1], `${what}: requests after "Try again" of the count`)

	await retryOf(box).scrollIntoViewIfNeeded()
	counts.asked = 0
	await retries(page, g, box, what, keyboard)
	await focused(wiz.locator('.sv-voters'), `${what}: the field after success`)
	expectEqual([await menuOf(page).count(), counts.asked, await wiz.locator('.sv-voters .vs__selected').count()], [0, 0, 2], `${what}: open lists, counts and picked people after success`)
	await press(page, input)
	await until(async () => (await entries(page)).length > 1, `${what}: the entries`)
	const offered = await entries(page)
	expectEqual(offered[0], squash(tr('Me ({name})', { name: OWNER })), `${what}: the first entry`)
	expect(offered.includes(squash(tr('{name} (group)', { name: TEAM }))), `${what}: the own group is not offered`, offered)
	expectEqual(await below(page).count(), 0, `${what}: the line below the entries after success`)
	await shot(page, '4-loaded')
}

/** Holds the own groups back until free(json), or free() for the server's answer. */
async function hold(page) {
	const h = { free: null }
	await page.route(isSources, async (route) => {
		const json = await new Promise((resolve) => { h.free = resolve })
		await (json ? route.fulfill({ json }) : route.continue()).catch(() => {}) // the page may be gone
	})
	return h
}

async function slow(world, device, scheme) {
	const what = `slow ${device}`
	const page = await world.page(OWNER, device, scheme, `slow-${device}-${scheme}`)
	const h = await hold(page)
	const wiz = await openWizard(page)
	const input = wiz.locator('input#sv-voters')
	const menu = menuOf(page)
	const waiting = menu.locator('.sv-picker__missing')
	await press(page, input)
	await listSays(page, `${loading()} ${typeHint()}`, what)
	expectEqual(await wiz.locator('.sv-sources-failed').count(), 0, `${what}: a failure while loading`)
	await shot(page, '1-loading')
	await input.fill('zzz-nobody')
	await listSays(page, loading(), what)
	await sleep(1200) // the people search has answered: still nothing about "Nobody found"
	await listSays(page, loading(), what)

	await pickVoter(page, wiz, 'e2e-outsider', 'e2e-outsider')
	await press(page, input)
	await input.fill('e2e-outsider')
	await sleep(1200) // the only match is picked, a group may still match
	await listSays(page, loading(), what)

	await input.fill('e2e-voter')
	const second = menu.locator('.vs__dropdown-option', { hasText: 'e2e-voter2' })
	await second.waitFor()
	await atRest(second, `${what}: the second person`)
	expectEqual((await waiting.innerText()).trim(), loading(), `${what}: the line below the people found`)
	await input.press('ArrowDown')
	const marked = async () => squash(await menu.locator('.vs__dropdown-option--highlight').textContent())
	expectEqual(await marked(), 'e2e-voter2', `${what}: marked with the arrow key`)
	await shot(page, '2-people')
	const place = async () => Math.round((await second.boundingBox()).y)
	const before = await place()
	h.free([{ type: 'user', id: OWNER, label: OWNER, self: true }, { type: 'group', id: TEAM, label: TEAM }, { type: 'group', id: 'g', label: 'Kreis e2e-voter' }])
	await waiting.waitFor({ state: 'detached' })
	const group = squash(tr('{name} (group)', { name: 'Kreis e2e-voter' }))
	await until(async () => (await entries(page)).includes(group), `${what}: the group appears by itself`)
	expectEqual(await entries(page), ['e2e-voter', 'e2e-voter2', group], `${what}: the entries, people first`)
	await sleep(300)
	expectEqual([await place(), await marked()], [before, 'e2e-voter2'], `${what}: place of the person and marked entry`)
	expectEqual([await input.inputValue(), await wiz.locator('.sv-voters .vs__selected').allTextContents().then((all) => all.map(squash))], ['e2e-voter', ['e2e-outsider']], `${what}: typed text and picked entry`)
	await focused(input, `${what}: the field`)
	await shot(page, '3-arrived')
	await input.press('Enter')
	await wiz.locator('.sv-voters .vs__selected', { hasText: 'e2e-voter2' }).waitFor()
	// the next search has the own groups first again
	await input.fill('e2e')
	await until(async () => (await entries(page))[0] === squash(tr('Me ({name})', { name: OWNER })), `${what}: the own entry first in a new search`)

	// an open list without typed text
	const other = await world.page(OWNER, device, scheme, `slow-open-${device}-${scheme}`)
	const o = await hold(other)
	const wiz2 = await openWizard(other)
	await press(other, wiz2.locator('input#sv-voters'))
	await listSays(other, `${loading()} ${typeHint()}`, what)
	o.free()
	await until(async () => (await entries(other)).includes(squash(tr('{name} (group)', { name: TEAM }))), `${what}: the entries appear by themselves`)
	await focused(wiz2.locator('input#sv-voters'), `${what}: the field of the open list`)
}

/**
 * The list is open with people in it when the own groups come (`answer`: matching, none, failure): nobody moves, also with the
 * list above the field, scrolled by the wheel, by the arrow keys or to its end. tight: the room below the field is 6 px short of
 * the list, so that it scrolls only just and would fit without its line.
 */
async function stays(world, device, scheme, side, count, tight = false) {
	const page = await world.page(OWNER, device, scheme, `stays-${device}-${side}-${count}${tight ? '-tight' : ''}`)
	const h = page.e2eTouch && await start(page, { touch: true })
	let held
	await page.route(isSources, async (route) => { await (await new Promise((resolve) => { held = resolve }))(route) })
	await page.route('**/sources/users?*', (r) => r.fulfill({ json: many.slice(0, count) }))
	const group = (label, id) => ({ type: 'group', id, label })
	const answers = {
		matching: (route) => route.fulfill({ json: ['Beaufort', 'Beauforts Freunde', 'Beaufsichtigung'].map(group) }),
		none: (route) => route.fulfill({ json: [group('Werkstatt', 'w')] }),
		failure: FAIL[500],
	}
	for (const [name, answer] of Object.entries(answers)) {
		// a list that gets shorter is the hardest at its end
		for (const by of tight ? ['keys', 'end'] : count <= 5 ? ['rest'] : name === 'matching' ? ['wheel', 'keys', 'end'] : ['end']) {
			const what = `stays ${device}, list ${side}${tight ? ' (tight)' : ''}, ${count} people, ${name}, ${by}`
			held = null
			const wiz = await openWizard(page)
			const input = wiz.locator('input#sv-voters')
			// once it is open, the dialog takes the focus and scrolls to its top
			await focused(wiz.locator('.sv-step').first(), `${what}: the open wizard`)
			// where a person has scrolled the wizard to: the field low in the window, or at its top
			await wiz.locator('.sv-voters .v-select').evaluate((el, low) => {
				let a = el.parentElement
				while (!/auto|scroll/.test(getComputedStyle(a).overflowY) || a.scrollHeight <= a.clientHeight) a = a.parentElement
				a.scrollTop += el.getBoundingClientRect().bottom - (low ? a.getBoundingClientRect().bottom - 60 : a.getBoundingClientRect().top + 130)
			}, side === 'top')
			const at = await input.boundingBox()
			if (page.e2eTouch) await page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2)
			else await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2)
			await input.fill('Beauf')
			const menu = menuOf(page)
			await until(async () => (await entries(page)).length === count, `${what}: the people`)
			await atRest(menu, `${what}: the list`)
			expectEqual(await wiz.locator('.sv-voters .v-select').getAttribute('data-list'), side, `${what}: side of the list`)
			if (tight) {
				await menu.evaluate((ul) => {
					let a = document.querySelector('.sv-voters')
					while (!/auto|scroll/.test(getComputedStyle(a).overflowY) || a.scrollHeight <= a.clientHeight) a = a.parentElement
					a.scrollTop -= innerHeight - 8 - ul.getBoundingClientRect().top - (ul.scrollHeight + ul.offsetHeight - ul.clientHeight - 6)
				})
				await atRest(menu, `${what}: the list with little room`)
				const over = await menu.evaluate((ul) => ul.scrollHeight - ul.clientHeight)
				expect(over >= 3 && over <= 9, `${what}: the list is not just too long`, over)
				expectEqual(await wiz.locator('.sv-voters .v-select').getAttribute('data-list'), side, `${what}: side of the list with little room`)
			}
			if (by === 'keys') for (let i = 0; i < (tight ? count - 1 : count - 4); i++) await input.press('ArrowDown')
			if (by === 'wheel' || by === 'end') {
				const b = await menu.boundingBox()
				if (h) await h.swipe({ x: b.x + b.width / 2, y: b.y + b.height / 2 }, { dy: -60 })
				else {
					await page.mouse.move(b.x + b.width / 2, b.y + 60)
					await page.mouse.wheel(0, by === 'end' ? 5000 : 130)
				}
				let last = 0 // the wheel is heard a moment later on a busy host
				await until(async () => { const now = await menu.evaluate((ul) => ul.scrollTop); const still = now > 0 && now === last; last = now; return still }, `${what}: scrolled`, 5000, 100)
			}
			await sleep(200)
			if (tight) expect(await menu.evaluate((ul) => ul.scrollTop) > 0, `${what}: the list is not scrolled`)
			const state = () => menu.evaluate((ul) => [ul.querySelector('.vs__dropdown-option--highlight')?.textContent.trim(), ...[...ul.querySelectorAll('.vs__dropdown-option')].filter((e) => e.textContent.includes('Beauftragte')).map((e) => Math.round(e.getBoundingClientRect().y))])
			const before = await state()
			const lineHeight = async () => (await below(page).boundingBox()).height
			const high = await lineHeight()
			held(answer)
			if (name === 'failure') {
				await until(async () => (await below(page).innerText()).trim() === failure(), `${what}: the line names the failure`, 5000, 50)
				const now = await lineHeight()
				expect(Math.abs(now - high) <= 1, `${what}: the line changed its height`, [high, now])
			} else await below(page).waitFor({ state: 'detached' })
			if (name === 'matching') expectEqual((await entries(page)).length, count + 3, `${what}: entries`)
			await sleep(350)
			const after = await state()
			expect(before.length === after.length && before.every((v, i) => (i ? Math.abs(v - after[i]) <= 1 : v === after[i])), `${what}: the marked entry or the people moved`, [before, after])
			if (by === 'rest' || by === 'end') await shot(page, `${name}-${by}`)
			// the next search is free again: the list is as high as its entries
			await input.fill('Beauft')
			await sleep(700)
			expectEqual(await menu.evaluate((ul) => [ul.style.height, ul.style.paddingBottom]), ['', ''], `${what}: the list after the next search`)
		}
	}
	await page.close()
}

const many = Array.from({ length: 14 }, (_, i) => ({ id: `p${i}`, label: `Beauftragte für Quartiersentwicklung und Nachbarschaft ${i + 1}` }))

// More people than the list or the window shows, while the own groups are loading or once they have failed
async function long(world, device, scheme, fails = false) {
	const what = `long ${device}${fails ? ' failed' : ''}`
	const page = await world.page(OWNER, device, scheme, `long-${device}-${scheme}-${fails}`)
	const h = await start(page, { touch: page.e2eTouch })
	const held = fails ? await page.route(isSources, FAIL[500]) : await hold(page)
	await page.route('**/sources/users?*', (r) => r.fulfill({ json: many }))
	await page.route(isCount, FAIL[500])
	const wiz = await openWizard(page)
	const input = wiz.locator('input#sv-voters')
	await press(page, input)
	await input.fill('Beauf')
	const menu = menuOf(page)
	await menu.locator('.vs__dropdown-option').first().waitFor()
	await atRest(menu, `${what}: the list`)
	/** The line stands inside the list, whole, and the marked entry is not behind it. */
	const line = () => menu.evaluate((ul) => {
		const [m, w, lit] = [ul, ul.querySelector('.sv-picker__missing'), ul.querySelector('.vs__dropdown-option--highlight')].map((e) => e.getBoundingClientRect())
		return [ul.scrollHeight > ul.clientHeight, w.top >= m.top && w.bottom <= m.bottom + 1 && (w.bottom >= m.top + ul.clientTop + ul.clientHeight - 1 || ul.scrollTop + ul.clientHeight >= ul.scrollHeight - 1), lit.bottom <= w.top + 1 && lit.top >= m.top - 1]
	})
	expectEqual(await line(), [true, true, true], `${what}: the list scrolls, its line is whole with nothing below it, the marked entry in view`)
	await shot(page, '1-list')
	for (let i = 1; i < many.length; i++) {
		await input.press('ArrowDown')
		await sleep(60)
		const now = await line()
		// a list lower than two entries cannot show a whole one above the line
		expect(now[1] && (now[2] || device === 'phoneLandscape'), `${what}: entry ${i} marked`, now)
	}
	if (fails) {
		// scrolled by wheel or finger, the last person is not behind the line and can be picked
		expectEqual((await below(page).innerText()).trim(), failure(), `${what}: the line`)
		const last = menu.locator('.vs__dropdown-option').last()
		for (const one of [menu.locator('.vs__dropdown-option').first(), last]) {
			const r = await h.reach(one)
			expect(r.ok, `${what}: a person not reachable`, r)
		}
		// reach() does not see that the line covers the lower part of the last person: on to the end of the list
		const m = await menu.boundingBox()
		const mid = { x: m.x + m.width / 2, y: m.y + m.height / 2 }
		for (let i = 0; i < 10 && await menu.evaluate((ul) => ul.scrollTop + ul.clientHeight < ul.scrollHeight - 1); i++) {
			if (page.e2eTouch) await h.swipe(mid, { dy: -60 })
			else { await page.mouse.move(mid.x, mid.y); await page.mouse.wheel(0, 100); await sleep(120) }
		}
		expect(await last.evaluate((el) => el.getBoundingClientRect().bottom <= el.parentElement.querySelector('.sv-picker__missing').getBoundingClientRect().top + 1), `${what}: the last person is behind the line`)
		await shot(page, '1-end')
		const at = await last.boundingBox()
		if (page.e2eTouch) await page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2)
		else await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2)
		await wiz.locator('.sv-voters .vs__selected', { hasText: 'Nachbarschaft 14' }).waitFor()
		await page.close()
		return
	}
	for (let i = 0; i < 12; i++) {
		await input.press('Enter')
		await until(async () => (await wiz.locator('.sv-voters .vs__selected').count()) === i + 1, `${what}: person ${i + 1} picked`, 5000, 30)
		if (i < 11 && (await input.inputValue()) === '' && (await menu.locator('.vs__dropdown-option').count()) === 0) await input.fill('Beauf')
	}
	await input.press('Escape')
	await menu.waitFor({ state: 'detached' })
	held.free({ not: 'a list' })
	const boxes = [wiz.locator('.sv-sources-failed'), wiz.locator('.sv-count-failed')]
	for (const box of boxes) await box.waitFor()
	for (const [i, box] of boxes.entries()) {
		for (const part of [box.locator('p'), retryOf(box)]) {
			const r = await h.reach(part)
			expect(r.ok, `${what}: message ${i + 1} not reachable`, r)
		}
		if (page.e2eTouch) expect((await retryOf(box).boundingBox()).height >= 44, `${what}: button ${i + 1} lower than 44 px`)
	}
	await expectLayout(page, '.sv-create', what)
	await shot(page, '2-both')
	await page.close() // each open page slows the ones after it down
}

// The access is gone: the wizard says that, and nothing offers another try
async function lost(world, device, scheme, onRetry) {
	const what = `lost ${device}${onRetry ? ' on another try' : ''}`
	const page = await world.page(OWNER, device, scheme, `lost-${device}-${onRetry}`)
	let answer = onRetry ? FAIL[500] : LOST
	await page.route(isSources, (route) => answer(route))
	const wiz = await openWizard(page)
	if (onRetry) {
		answer = LOST
		await press(page, retryOf(wiz.locator('.sv-sources-failed')))
	}
	await wiz.locator('.sv-create__head [role="alert"]', { hasText: tr('No access to Himitsu') }).waitFor()
	await sleep(200)
	expectEqual([await wiz.locator('.sv-sources-failed').count(), await wiz.getByRole('button', { name: tr('Try again') }).count()], [0, 0], `${what}: message and "Try again"`)
	await press(page, wiz.locator('input#sv-voters'))
	await listSays(page, tr('No access to Himitsu'), what)
}

// Closed while the groups are still loading: nothing happens (an error of the app fails the case)
async function closed(world) {
	const page = await world.page(OWNER, 'laptop', 'light', 'closed')
	const h = await hold(page)
	const wiz = await openWizard(page)
	await until(() => h.free, 'closed: the request')
	await page.keyboard.press('Escape')
	await wiz.waitFor({ state: 'detached' })
	h.free()
	await sleep(500)
	expectEqual(await page.locator('.sv-sources-failed, .toastify').count(), 0, 'closed: messages')
}

export async function sourcesFailed(world) {
	const runs = [
		() => failed(world, 'laptop', 'light', '500', true),
		() => failed(world, 'phone', 'dark', 'offline', false),
		() => failed(world, 'tablet', 'light', '500', true),
		() => slow(world, 'laptop', 'light'),
		() => slow(world, 'phone', 'dark'),
		() => lost(world, 'laptop', 'dark', false),
		() => lost(world, 'phone', 'light', true),
		() => closed(world),
	]
	await sideBySide(runs)
}

export async function sourcesLong(world) {
	await sideBySide([
		() => long(world, 'laptop', 'dark'),
		() => long(world, 'tablet', 'dark'),
		() => long(world, 'phone', 'light'),
		() => long(world, 'phoneLandscape', 'dark'),
		() => long(world, 'laptop', 'light', true),
		() => long(world, 'tablet', 'light', true),
		() => long(world, 'phone', 'dark', true),
		() => long(world, 'phoneLandscape', 'light', true),
	])
}

export async function sourcesStay(world) {
	await sideBySide([
		() => stays(world, 'phone', 'light', 'bottom', 3, true),
		() => stays(world, 'laptop', 'dark', 'top', 14),
		() => stays(world, 'laptop', 'light', 'bottom', 14),
		() => stays(world, 'laptop', 'light', 'top', 3),
		() => stays(world, 'phone', 'dark', 'top', 3),
		() => stays(world, 'phoneLandscape', 'light', 'top', 3),
		() => stays(world, 'tablet', 'dark', 'top', 14),
	])
}

async function sideBySide(runs) {
	const errors = []
	const drain = async () => { for (let next; (next = runs.shift());) await next().catch((e) => errors.push(e)) }
	await Promise.all([drain(), drain(), drain()])
	if (errors.length) throw errors.length === 1 ? errors[0] : new Error(errors.map((e) => e.message).join(' | '))
}
