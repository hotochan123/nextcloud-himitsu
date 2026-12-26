// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case voterField: the field for groups and people in the create wizard and the two on the admin page, with long names.
// The field grows with its chips and covers nothing, what one types stays readable in a row of its own, the field's
// name never lies on it, the frame shows the focus while the list is closed, and Escape clears and closes the list, then
// the wizard (what the list offers: case pickerChosen). The list always stands inside the window and beside the row one types in, also in low windows and for a
// field as high as the window; its last entry is reached by wheel or swipe only and can be picked. It stands below as
// soon as it fits there, clear of the chips, and changes its side at most once per search (listSide).
// Groups, people and settings are answered by the case itself, so nothing is stored.

import { ADMIN, ADMIN_PAGE, expect, expectEqual, press, runLanguage, sleep, tr, until } from '../lib/harness.mjs'
import { atRest, discardWizard, openWizard } from '../lib/flows.mjs'
import { start } from '../lib/human.mjs'

const NAMES = [
	'Mitgliederversammlung der Wohnungsbaugenossenschaft Süd eG',
	'Arbeitsgemeinschaft Gemeinschaftsgärten und Innenhofbegrünung',
	'Energiewende-Initiative Photovoltaik und Wärmepumpen',
	'Arbeitskreis Digitalisierung, Datenschutz und IT-Sicherheit',
	'Bauausschuss Sanierung Häuserblock Lindenstraße 12–28',
	'Seniorenbeirat – Barrierefreiheit und Nachbarschaftshilfe',
	'Kulturkreis Sommerfest, Lesungen und Nachbarschaftscafé',
	'Redaktion der Mitgliederzeitschrift „Unser Quartier“',
	'Finanzausschuss und Rechnungsprüfungskommission',
	'Jugendbeirat und Vertretung der Auszubildenden',
	'Vorstand und Aufsichtsrat (gemeinsame Sitzung)',
	'Fachgruppe Quartiersentwicklung Nord',
	...Array.from({ length: 13 }, (_, i) => `Hausgemeinschaft Lindenstraße ${i + 1}`),
]
const PERSON = 'Annika Leutheusser'
const menuOf = (page) => page.locator('.vs__dropdown-menu')

/** Every box that matters around one field, in viewport coordinates, and what is wrong with them. */
const look = (field) => field.evaluate((root) => {
	const box = (e) => { const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height } }
	const toggle = root.querySelector('.vs__dropdown-toggle'), input = root.querySelector('.vs__search input'), menu = document.querySelector('.vs__dropdown-menu')
	const frame = box(toggle), row = box(input), label = box(root.querySelector('.select__label')), arrow = box(root.querySelector('.vs__open-indicator-button'))
	const inside = (a, b) => a.left >= b.left - 0.5 && a.right <= b.right + 0.5 && a.top >= b.top - 0.5 && a.bottom <= b.bottom + 0.5
	const hit = (a, b) => a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5
	const bad = []
	const chips = [...root.querySelectorAll('.vs__selected')]
	for (const c of chips) {
		const what = c.innerText.trim().slice(0, 25)
		if (!inside(box(c), frame)) bad.push(`chip outside the field: ${what}`)
		for (const part of c.querySelectorAll('.sv-picker__label, .vs__deselect')) if (!inside(box(part), box(c))) bad.push(`outside its chip: ${what}`)
		if (hit(box(c), arrow)) bad.push(`chip under the arrow: ${what}`)
		if (hit(box(c), row)) bad.push(`chip on the row one types in: ${what}`)
	}
	if (frame.left < -0.5 || frame.right > innerWidth + 0.5) bad.push('field wider than the window')
	if (document.documentElement.scrollWidth > innerWidth + 1) bad.push('the page scrolls sideways')
	if (!inside(row, frame) || hit(row, arrow)) bad.push('the row one types in leaves the field or runs under the arrow')
	if (input.scrollWidth > input.clientWidth + 1) bad.push(`the typed text is cut off (${input.scrollWidth} > ${input.clientWidth})`)
	// the name against the line of text in the middle of the row
	const line = { ...row, top: (row.top + row.bottom) / 2 - 9, bottom: (row.top + row.bottom) / 2 + 9 }
	if ((input.value || chips.length) && hit(label, line)) bad.push('the name of the field lies on the typed text')
	let list = null
	if (menu) {
		list = box(menu)
		if (list.top < 0 || list.bottom > innerHeight || list.left < 0 || list.right > innerWidth) bad.push(`list outside the window: ${Math.round(list.top)}–${Math.round(list.bottom)} of ${innerHeight}`)
		if (hit(list, row)) bad.push('list on the row one types in')
		if (row.top < 0 || row.bottom > innerHeight) bad.push('the row one types in is out of the window')
	}
	return { bad, frame, row, label, list, chips: chips.length, side: list && (list.top >= row.bottom - 1 ? 'below' : 'above') }
})

/** Nothing wrong once the list has come to rest. Returns the boxes. */
async function clean(field, what) {
	let seen
	await until(async () => { seen = await look(field); if (seen.bad.length) throw new Error(seen.bad.join('; ')); return true }, `${what}: all in place`, 4000, 100)
	return seen
}

/** The frame of the field: its colour against the ground, on all four sides. */
export const frameOf = (field) => field.locator('.vs__dropdown-toggle').evaluate((el) => {
	const s = getComputedStyle(el)
	const lum = (c) => { const [r, g, b, a = 1] = c.match(/[\d.]+/g).map(Number); if (!a) return null; return [r, g, b].map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0) }
	const ground = lum(s.backgroundColor)
	return ['Top', 'Right', 'Bottom', 'Left'].map((side) => {
		const c = lum(s[`border${side}Color`])
		return parseFloat(s[`border${side}Width`]) >= 2 && c !== null ? Math.round((Math.max(c, ground) + 0.05) / (Math.min(c, ground) + 0.05) * 10) / 10 : 0
	})
})

/** By wheel or swipe to the last entry of the open list, then a click or tap where it stands. */
async function pickLast(page, h, field, what) {
	const chips = field.locator('.vs__selected')
	const before = await chips.count()
	if (!(await menuOf(page).count())) await press(page, field.locator('.vs__search input'))
	const last = menuOf(page).locator('.vs__dropdown-option').last()
	const r = await h.reach(last)
	expect(r.ok, `${what}: last entry of the list not reachable`, r)
	const b = await last.boundingBox()
	if (page.e2eTouch) await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2)
	else await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
	await until(async () => (await chips.count()) === before + 1, `${what}: last entry picked`)
	await sleep(500) // a press sooner, at the same place, would count as the second of a double click
	return clean(field, `${what}, after picking the last entry`)
}

/** The modal has faded in and focused its first step (about 0.3 s): that scrolls back up, so a tap further down would miss before. */
const settled = (wiz, on) => until(() => wiz.evaluate((el) => el.contains(document.activeElement)), `${on}: focus in the wizard`)

async function wizardField(world, device, scheme, { esc = false } = {}) {
	const on = `wizard ${device} ${scheme}`
	const page = await world.page('e2e-owner', device, scheme)
	await page.route(/\/api\/1\.0\/sources$/, (r) => r.fulfill({ json: NAMES.map((label, i) => ({ type: 'group', id: `g${i}`, label })) }))
	await page.route('**/sources/users?*', (r) => r.fulfill({ json: r.request().url().includes('Annika') ? [{ id: 'annika', label: PERSON }] : [] }))
	await page.route('**/voters/count', (r) => r.fulfill({ json: { count: 12, excluded: 0 } }))
	const h = await start(page, { touch: page.e2eTouch })
	const wiz = await openWizard(page)
	const ready = () => settled(wiz, on)
	await ready()
	const field = wiz.locator('.sv-voters')
	const input = field.locator('input#sv-voters')
	const pick = async (name) => {
		await input.fill(name.slice(0, 20))
		const option = menuOf(page).locator('.vs__dropdown-option', { hasText: name })
		await atRest(option, `${on}: "${name}"`)
		await press(page, option)
		await field.locator('.vs__selected', { hasText: name }).waitFor()
	}

	// text left without a pick: it stays, clear of the field's name
	await press(page, input)
	await clean(field, `${on}: list open, nothing picked`)
	await input.pressSequentially('Dagmar')
	await press(page, wiz.locator('#sv-create-title'))
	await menuOf(page).waitFor({ state: 'detached' })
	await sleep(250) // the name's transition
	await clean(field, `${on}: left with text`)
	expectEqual(await input.inputValue(), 'Dagmar', `${on}: text after leaving the field`)
	expectEqual(await wiz.locator('#sv-voters-hint').count(), 1, `${on}: text left behind is named (case wizardDraft)`)
	await input.fill('')
	await press(page, wiz.locator('#sv-create-title'))
	await menuOf(page).waitFor({ state: 'detached' })
	expectEqual(await frameOf(field), [0, 0, 0, 0], `${on}: frame without the focus`)

	for (const [i, name] of NAMES.slice(0, device === 'phoneLandscape' ? 2 : 4).entries()) {
		await press(page, input)
		await pick(name)
		await clean(field, `${on}: ${i + 1} picked`)
		if (i !== 0 && i !== 3) continue
		// typing moves nothing, and all of the name can be read
		await press(page, input)
		await menuOf(page).waitFor()
		const before = await clean(field, `${on}: before typing`)
		await input.pressSequentially(PERSON, { delay: 10 })
		await menuOf(page).locator('.vs__dropdown-option', { hasText: PERSON }).waitFor()
		const typed = await clean(field, `${on}: ${i + 1} picked, a name typed`)
		expect(typed.row.width >= 200, `${on}: row to type in`, typed.row)
		expectEqual(typed.frame.height, before.frame.height, `${on}: height of the field while typing`)
		expect(typed.side === before.side || typed.side === 'below', `${on}: the list went up while typing`)
		if (typed.side === 'above') expect((await frameOf(field)).every((c) => c >= 3), `${on}: frame below a list that stands above`, await frameOf(field))
		await input.fill('')
	}
	// hint and count below the field
	const below = await field.evaluate((f) => {
		const at = (e) => e.getBoundingClientRect()
		return [at(f.querySelector('.vs__dropdown-toggle')).bottom, at(f.querySelector('.sv-hint')).top, at(f.querySelector('.sv-hint')).bottom, at(f.querySelector('.sv-voter-count')).top]
	})
	expect(below[0] <= below[1] && below[2] <= below[3], `${on}: field, hint and count overlap`, below)

	const last = await pickLast(page, h, field, on)
	// smaller again without a chip
	await press(page, field.locator('.vs__deselect').last())
	await until(async () => (await look(field)).frame.height < last.frame.height, `${on}: the field shrinks when a chip goes`)

	if (!esc) return
	await press(page, input)
	await input.fill('Annika')
	const open = await clean(field, `${on}: before Escape`)
	await input.press('Escape')
	await menuOf(page).waitFor({ state: 'detached' })
	expectEqual(await input.inputValue(), '', `${on}: one Escape clears the text and closes the list`)
	expect((await frameOf(field)).every((c) => c >= 3), `${on}: frame with the focus and a closed list`, await frameOf(field))
	expectEqual((await look(field)).frame.height, open.frame.height, `${on}: height of the field after closing the list`)
	// text left behind while the list is closed is cleared first, too
	await input.fill('Annika')
	await press(page, wiz.locator('#sv-create-title'))
	await input.focus()
	await input.press('Escape')
	await until(async () => (await input.inputValue()) === '', `${on}: Escape clears text left behind`)
	expect(await wiz.isVisible(), `${on}: that Escape closed the wizard`)
	const opener = page.locator('.sv-header button', { hasText: tr('Start poll') })
	const back = (from) => until(async () => { const at = await page.evaluate(() => document.activeElement.outerHTML.slice(0, 120)); if (!(await opener.evaluate((el) => el === document.activeElement))) throw new Error(at); return true }, `${on}: focus back on "Start poll" after Escape in ${from}`, 3000)
	if (await menuOf(page).count()) await input.press('Escape')
	await discardWizard(page, wiz)
	await back('the voter field')
	await press(page, opener)
	await wiz.waitFor()
	await ready()
	await wiz.locator('#sv-title').press('Escape')
	await wiz.waitFor({ state: 'detached' })
	await back('the title')
}

async function adminFields(world, device, scheme, picked) {
	const on = `admin ${device} ${scheme}`
	const page = await world.page(ADMIN, device, scheme)
	const groups = NAMES.map((label, i) => ({ id: `g${i}`, label }))
	await page.route('**/api/1.0/admin/settings', (r) => r.fulfill({ json: r.request().method() === 'GET' ? { restricted: true, groups, allowedGroups: groups.slice(0, picked), allowedUsers: [] } : {} }))
	await page.route('**/api/1.0/admin/users?*', (r) => r.fulfill({ json: r.request().url().includes('Dagmar') ? [] : Array.from({ length: 12 }, (_, i) => ({ id: `p${i}`, label: `${PERSON} (Hausgemeinschaft ${i + 1})` })) }))
	await page.goto(ADMIN_PAGE)
	const h = await start(page, { touch: page.e2eTouch })
	const fields = page.locator('.sv-admin__field')
	await fields.first().locator('.vs__selected').nth(picked - 1).waitFor()
	for (const n of [0, 1]) {
		const field = fields.nth(n)
		const what = `${on} field ${n + 1}`
		const input = field.locator('.vs__search input')
		const r = await h.reach(input)
		expect(r.ok, `${what}: row to type in not reachable`, r)
		await press(page, input)
		if (n) {
			await input.pressSequentially(PERSON)
			await menuOf(page).locator('.vs__dropdown-option').nth(11).waitFor()
		}
		await clean(field, `${what}: list open`)
		expectEqual(await menuOf(page).locator('.sv-picker__option').first().evaluate((el) => [getComputedStyle(el).hyphens, el.closest('[lang]').lang]), ['auto', runLanguage().replace('_', '-')], `${what}: long names in the list break between syllables`)
		await pickLast(page, h, field, what)
		await input.fill('Dagmar')
		await press(page, page.locator('.sv-admin .sv-notice'))
		await menuOf(page).waitFor({ state: 'detached' })
		await sleep(250)
		await clean(field, `${what}: left with text`)
		await input.focus()
		await input.press('Escape')
		await until(async () => (await input.inputValue()) === '', `${what}: Escape clears`)
		expect((await frameOf(field)).every((c) => c >= 3), `${what}: frame with the focus and a closed list`, await frameOf(field))
	}
}

/**
 * With little room below the field: a name typed letter by letter, many people first, then one. The list may go from
 * above to below once, never back; the single match stands right at the typed text and leaves the last chip free.
 */
async function listSide(page, h, field, on) {
	const input = field.locator('.vs__search input')
	const options = menuOf(page).locator('.vs__dropdown-option')
	await press(page, input)
	await menuOf(page).waitFor()
	const room = await field.evaluate((f) => innerHeight - 8 - f.querySelector('.vs__dropdown-toggle').getBoundingClientRect().bottom)
	expect(room >= 56 && room < 200, `${on}: the case needs little room below the field`, room)
	// the side in every frame, from the first letter on
	await page.evaluate(() => {
		window.sides = []
		const watch = () => {
			const menu = document.querySelector('.vs__dropdown-menu')
			if (menu && window.sides) {
				const side = menu.getBoundingClientRect().top >= menu.ownerDocument.activeElement.getBoundingClientRect().bottom - 1 ? 'below' : 'above'
				if (window.sides.at(-1) !== side) window.sides.push(side)
			}
			if (window.sides) requestAnimationFrame(watch)
		}
		watch()
	})
	const many = PERSON.split(' ')[0]
	await input.pressSequentially(many, { delay: 30 })
	await until(async () => (await options.count()) >= 12, `${on}: many people found`)
	expectEqual((await clean(field, `${on}: many people`)).side, 'above', `${on}: side of the long list`)
	await input.pressSequentially(PERSON.slice(many.length), { delay: 30 })
	await until(async () => (await options.count()) === 1, `${on}: one person found`)
	await until(async () => (await look(field)).side === 'below', `${on}: the single match stands below the field`, 3000, 100)
	const one = await clean(field, `${on}: one person`)
	expect(one.list.top - one.row.bottom <= 12, `${on}: the match stands away from the typed text`, one)
	const cross = await field.locator('.vs__deselect').last().evaluate((el) => {
		const b = el.getBoundingClientRect()
		return el.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2))
	})
	expect(cross, `${on}: the cross of the last chip is covered`)
	// letters taken away: longer again, it stays and scrolls
	for (let i = PERSON.length; i > many.length; i--) await input.press('Backspace')
	await until(async () => (await options.count()) >= 12, `${on}: many people again`)
	await sleep(200)
	expectEqual((await clean(field, `${on}: many people again`)).side, 'below', `${on}: side after taking letters away`)
	const second = await options.nth(1).evaluate((el) => {
		const text = el.querySelector('.sv-picker__option').getBoundingClientRect(), list = el.closest('.vs__dropdown-menu').getBoundingClientRect()
		return Math.round(list.bottom - (text.top + (text.height > 40 ? 0 : (text.height - 20) / 2)))
	})
	expect(second >= 6, `${on}: nothing of the second entry to see, the list looks complete`, second)
	const sides = await page.evaluate(() => { const s = window.sides; window.sides = null; return s })
	expectEqual(sides, ['above', 'below'], `${on}: sides of the list in one search`)
	await pickLast(page, h, field, on)
}
const crowd = Array.from({ length: 12 }, (_, i) => ({ id: `p${i}`, label: `Annika ${i + 1} (Hausgemeinschaft)` }))
/** The people search: many for the first letters, one for the whole name. */
const findPeople = (r) => {
	const term = new URL(r.request().url()).searchParams.get('search') || ''
	return r.fulfill({ json: term.includes(' ') ? [{ id: 'annika', label: PERSON }] : crowd })
}

async function wizardSide(world, device, scheme, picked) {
	const on = `wizard ${device} ${scheme}, side of the list`
	const page = await world.page('e2e-owner', device, scheme)
	await page.route(/\/api\/1\.0\/sources$/, (r) => r.fulfill({ json: NAMES.map((label, i) => ({ type: 'group', id: `g${i}`, label })) }))
	await page.route('**/sources/users?*', findPeople)
	await page.route('**/voters/count', (r) => r.fulfill({ json: { count: 12, excluded: 0 } }))
	const h = await start(page, { touch: page.e2eTouch })
	const wiz = await openWizard(page)
	await settled(wiz, on)
	const field = wiz.locator('.sv-voters')
	const input = field.locator('input#sv-voters')
	for (const name of NAMES.slice(0, picked)) {
		await press(page, input)
		await input.fill(name.slice(0, 20))
		const option = menuOf(page).locator('.vs__dropdown-option', { hasText: name })
		await atRest(option, `${on}: "${name}"`)
		await press(page, option)
		await field.locator('.vs__selected', { hasText: name }).waitFor()
	}
	await input.press('Escape') // opened anew, the list looks for its side
	await menuOf(page).waitFor({ state: 'detached' })
	await listSide(page, h, field, on)
}

/** Hardly any height left (a phone held sideways with its keyboard): the row one types in stays clear of the wizard's head. */
async function wizardLow(world, device, scheme, height) {
	const on = `wizard ${device} ${scheme}, window ${height} px high`
	const page = await world.page('e2e-owner', device, scheme)
	await page.route(/\/api\/1\.0\/sources$/, (r) => r.fulfill({ json: NAMES.map((label, i) => ({ type: 'group', id: `g${i}`, label })) }))
	await page.route('**/sources/users?*', (r) => r.fulfill({ json: [] }))
	await page.route('**/voters/count', (r) => r.fulfill({ json: { count: 12, excluded: 0 } }))
	const wiz = await openWizard(page)
	await settled(wiz, on)
	const input = wiz.locator('input#sv-voters')
	await page.setViewportSize({ width: page.viewportSize().width, height })
	const free = (when) => until(() => input.evaluate((el) => {
		const b = el.getBoundingClientRect()
		const at = [b.top + 2, (b.top + b.bottom) / 2, b.bottom - 2].map((y) => document.elementFromPoint(b.left + 20, y))
		if (b.top < 0 || b.bottom > innerHeight || !at.every((e) => e && el.closest('.vs__search').contains(e))) throw new Error(`${Math.round(b.top)}–${Math.round(b.bottom)} of ${innerHeight}`)
		return true
	}), `${on}: row to type in free ${when}`, 3000, 100)
	await press(page, input)
	await menuOf(page).waitFor()
	await free('with the list open')
	for (const [i, name] of NAMES.slice(0, 3).entries()) {
		await input.pressSequentially(name.slice(0, 20))
		await menuOf(page).locator('.vs__dropdown-option', { hasText: name }).waitFor()
		await free(`while typing name ${i + 1}`)
		await input.press('Enter')
		await wiz.locator('.sv-voters .vs__selected').nth(i).waitFor()
		await sleep(200)
		await free(`after pick ${i + 1}`)
	}
}

async function adminSide(world, device, scheme) {
	const on = `admin ${device} ${scheme}, side of the list`
	const page = await world.page(ADMIN, device, scheme)
	const groups = [...NAMES, ...crowd.map((p) => p.label), PERSON].map((label, i) => ({ id: `g${i}`, label }))
	await page.route('**/api/1.0/admin/settings', (r) => r.fulfill({ json: r.request().method() === 'GET' ? { restricted: true, groups, allowedGroups: groups.slice(0, 4), allowedUsers: groups.slice(4, 8) } : {} }))
	await page.route('**/api/1.0/admin/users?*', findPeople)
	await page.goto(ADMIN_PAGE)
	const h = await start(page, { touch: page.e2eTouch })
	for (const n of [0, 1]) {
		const field = page.locator('.sv-admin__field').nth(n)
		await field.locator('.vs__selected').nth(3).waitFor()
		const r = await h.reach(field.locator('.vs__search input'))
		expect(r.ok, `${on} field ${n + 1}: row to type in not reachable`, r)
		await listSide(page, h, field, `${on} field ${n + 1}`)
		await field.locator('.vs__search input').press('Escape') // the list stays open after a pick
	}
}

export async function voterField(world) {
	// independent pages, side by side
	const runs = [
		() => wizardField(world, 'phone', 'dark', { esc: true }),
		() => wizardField(world, 'laptop', 'light', { esc: true }),
		() => wizardField(world, 'phoneLandscape', 'light'),
		() => wizardField(world, 'tablet', 'light'),
		() => wizardField(world, 'tabletLandscape', 'dark'),
		() => adminFields(world, 'tabletLandscape', 'light', 12),
		() => adminFields(world, 'phone', 'dark', 4),
		() => adminFields(world, 'laptop', 'dark', 4),
		() => wizardSide(world, 'phoneLandscape', 'dark', 5),
		() => wizardSide(world, 'phone', 'light', 5),
		() => adminSide(world, 'phoneLandscape', 'light'),
		() => wizardLow(world, 'phoneLandscape', 'dark', 150),
	]
	const failed = []
	await Promise.all([0, 1, 2].map(async () => { for (let run; (run = runs.shift());) await run().catch((e) => failed.push(e)) }))
	if (failed.length) throw new Error(failed.map((e) => String(e.message).split('\n')[0] + ' ' + (String(e.stack).match(/voterField\.mjs:\d+/g) || []).join(' ')).join(' || '))
}
