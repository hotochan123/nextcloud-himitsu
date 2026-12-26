// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case searchReplaced: somebody searches a person, types another name over it and presses Enter before the server has answered.
// The list of the wizard and of the admin page then holds nobody of the earlier search, also nobody whose name fits the new
// text, and Enter picks nobody. The answer brings its people, also one found by the account name only. Own groups and "Me" stay
// and can be picked meanwhile. The list keeps its height and place until the answer, below and above the field. Back at the
// text answered its people are there without another request. Groups, people and settings are answered by the case itself.

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { ADMIN, ADMIN_PAGE, OUT, expect, expectEqual, press, runLanguage, sleep, tr, until } from '../lib/harness.mjs'
import { atRest, openWizard } from '../lib/flows.mjs'

const OWNER = 'e2e-owner'
const PEOPLE = [['m1', 'Mareike Großkreutz'], ['m2', 'Mareike Kowalczyk'], ['m3', 'Mareike Sommer'], ['a1', 'Andrea Kowalczyk'], ['j1', 'Jürgen Hüttenrauch']].map(([id, label]) => ({ id, label }))
const FOUND = { mareike: ['m1', 'm2', 'm3'], kowalczyk: ['a1', 'm2'], konto7: ['j1'] }
const nameOf = (id) => PEOPLE.find((p) => p.id === id).label
const GROUPS = ['Mareikenstraße Nord', 'Mareikenstraße Süd', 'Werkstatt']

async function shot(page, name) {
	if (process.env.HIMITSU_E2E_SHOTS !== '1') return
	mkdirSync(join(OUT, 'searchReplaced-shots'), { recursive: true })
	await page.screenshot({ path: join(OUT, 'searchReplaced-shots', `${runLanguage()}-${page.e2eLabel}-${name}.png`) })
}

const menuOf = (page) => page.locator('.vs__dropdown-menu')
const entries = async (page) => (await menuOf(page).locator('.vs__dropdown-option').allInnerTexts()).map((s) => s.trim())

/** The people search, answered by the case; hold() keeps the answers back until its result is called ('fail' = cut off). */
async function search(page, pattern) {
	const s = { asked: [], held: null }
	s.hold = () => {
		let free
		s.held = new Promise((resolve) => { free = resolve })
		return (how) => { s.held = null; free(how) }
	}
	await page.route(pattern, async (route) => {
		const term = new URL(route.request().url()).searchParams.get('search')
		s.asked.push(term)
		const how = await s.held
		await (how === 'fail' ? route.abort('internetdisconnected') : route.fulfill({ json: (FOUND[term.toLowerCase()] || []).map((id) => ({ id, label: nameOf(id) })) })).catch(() => {}) // the page may be gone
	})
	return s
}

/** One field: its parts, and what every search starts with. */
function parts(page, field, s, on) {
	const input = field.locator('.vs__search input')
	const chips = async () => (await field.locator('.vs__selected').allInnerTexts()).map((t) => t.trim())
	const offers = (wanted, what) => until(async () => {
		const seen = await entries(page)
		if (JSON.stringify(seen) !== JSON.stringify(wanted)) throw new Error(JSON.stringify(seen))
		return true
	}, `${on}, ${what}: the entries ${wanted.join(', ')}`, 8000, 50)
	// top, height and side of the list, and where its first entries are
	const place = () => menuOf(page).evaluate((ul) => {
		const r = ul.getBoundingClientRect()
		return [r.top, r.height, ...[...ul.querySelectorAll('.vs__dropdown-option')].slice(0, 2).map((o) => o.getBoundingClientRect().top)].map(Math.round)
	})
	const stays = async (before, count, what) => {
		const now = await place()
		expect(before.slice(0, count).every((v, i) => Math.abs(v - now[i]) <= 1), `${on}, ${what}: the list moved or changed its height`, [before, now])
		const r = await menuOf(page).boundingBox()
		expect(r.y >= 0 && r.y + r.height <= page.viewportSize().height, `${on}, ${what}: the list runs out of the window`, r)
	}
	/** As high as its entries: no room left empty. */
	const tight = async (what) => {
		await atRest(menuOf(page), `${on}, ${what}: the list`)
		const gap = await menuOf(page).evaluate((ul) => ul.getBoundingClientRect().bottom - Math.max(...[...ul.children].map((e) => e.getBoundingClientRect().bottom)))
		expect(gap < 12, `${on}, ${what}: empty room at the end of the list`, gap)
	}
	/** Finds the Mareikes and gives the place of the resting list. */
	const mareikes = async (own = []) => {
		await press(page, input)
		await input.fill('Mareike')
		await offers([...own, ...FOUND.mareike.map(nameOf)], 'Mareike')
		await atRest(menuOf(page), `${on}: the list`)
		return place()
	}
	return { page, field, input, chips, offers, place, stays, tight, mareikes, s, on }
}

/** Both pages: another name typed over the first, Enter at once. */
async function replaced(p) {
	const { page, on, input, chips, s } = p
	const before = await p.mareikes()
	await shot(page, '1-found')
	const free = s.hold()
	// text and Enter in one go, before the page is drawn anew
	await input.evaluate((el) => {
		Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, 'Kowalczyk')
		el.dispatchEvent(new Event('input', { bubbles: true }))
		el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true, cancelable: true }))
	})
	await input.press('Enter')
	const nobody = async (what) => {
		expectEqual([await chips(), await entries(page), (await menuOf(page).innerText()).trim(), await input.inputValue()], [[], [], tr('Searching …'), 'Kowalczyk'], `${on}, ${what}: chips, entries, what the list says, text`)
		await p.stays(before, 2, what)
	}
	await nobody('at once')
	await until(() => s.asked.at(-1) === 'Kowalczyk', `${on}: the server is asked`)
	await sleep(300)
	await input.press('Enter')
	await sleep(100)
	await nobody('waiting for the answer')
	await shot(page, '2-waiting')
	free()
	await p.offers(FOUND.kowalczyk.map(nameOf), 'answered')
	await p.tight('answered')
	await shot(page, '3-answered')
	await input.press('Enter')
	await until(async () => (await chips()).length === 1, `${on}: Enter picks`)
	expectEqual(await chips(), ['Andrea Kowalczyk'], `${on}: picked by Enter after the answer`)

	// found by the account name, which the name shown does not hold
	await p.mareikes()
	await input.fill('konto7')
	await p.offers([nameOf('j1')], 'found by account name')
	await input.press('Enter')
	await until(async () => (await chips()).includes(nameOf('j1')), `${on}: a person found by the account name can be picked`)

	// one letter too many and back: the people are there at once, nothing is asked
	await p.mareikes()
	const asked = s.asked.length
	await input.press('x')
	expectEqual(await entries(page), [], `${on}: entries after one more letter`)
	await input.press('Backspace')
	await p.offers(FOUND.mareike.map(nameOf), 'back')
	await sleep(600)
	const others = s.asked.slice(asked).filter((t) => t !== 'Mareikex') // a slow host may have sent that one
	expectEqual([others, await entries(page)], [[], FOUND.mareike.map(nameOf)], `${on}: requests and entries back at the text answered`)

	// typed letter by letter over the first name: the height stays from the first letter on
	const typed = await p.mareikes()
	const later = s.hold()
	await input.selectText()
	for (const letter of 'Kowalczyk') {
		await input.press(letter)
		expectEqual(await entries(page), [], `${on}: entries while typing`)
		await p.stays(typed, 2, `typing, "${letter}"`)
	}
	later()
	await p.offers([nameOf('m2')], 'typed letter by letter') // Andrea is picked
	await p.tight('typed letter by letter')

	// the search fails while the list keeps its height
	await p.mareikes()
	const fail = s.hold()
	await input.fill('Kowalczyk')
	await until(() => s.asked.at(-1) === 'Kowalczyk', `${on}: the server is asked again`)
	fail('fail')
	await menuOf(page).getByRole('button', { name: tr('Try again') }).waitFor()
	expectEqual(await entries(page), [], `${on}: entries after a failure`)
	await p.tight('failed')
	await shot(page, '4-failed')
	await input.press('Escape')
}

/** Own groups and "Me" are there while the people are searched, in their place, with the list below or above the field. */
async function ownStay(p, side) {
	const { page, on, input, chips, s } = p
	const label = (name) => tr('{name} (group)', { name })
	const own = GROUPS.slice(0, 2).map(label)
	const what = `list ${side}`
	await p.field.locator('.v-select').evaluate((el, low) => {
		let a = el.parentElement
		while (!/auto|scroll/.test(getComputedStyle(a).overflowY) || a.scrollHeight <= a.clientHeight) a = a.parentElement
		a.scrollTop += el.getBoundingClientRect().bottom - (low ? a.getBoundingClientRect().bottom - 60 : a.getBoundingClientRect().top + 130)
	}, side === 'top')
	const before = await p.mareikes(own)
	expectEqual(await p.field.locator('.v-select').getAttribute('data-list'), side, `${on}: side of the list`)
	const free = s.hold()
	await input.press('n') // Mareiken
	await p.offers(own, `${what}, waiting`)
	await sleep(50)
	await p.stays(before, 4, `${what}, waiting`)
	await input.press('ArrowDown')
	await until(() => s.asked.at(-1) === 'Mareiken', `${on}, ${what}: the server is asked`)
	await sleep(200)
	await p.stays(before, 4, `${what}, asked`)
	expectEqual((await menuOf(page).locator('.vs__dropdown-option--highlight').innerText()).trim(), own[1], `${on}, ${what}: the entry marked with the arrow key`)
	await shot(page, `5-own-${side}`)
	await input.press('Enter')
	await until(async () => (await chips()).length === 1, `${on}, ${what}: the group picked before the answer`)
	expectEqual(await chips(), [own[1]], `${on}, ${what}: picked`)
	free()
	await sleep(300)
	expect(!(await entries(page)).some((e) => PEOPLE.some((q) => q.label === e)), `${on}, ${what}: people of the earlier search after the pick`)
	await input.press('Escape')
	await press(page, p.field.locator('.vs__deselect'))
	await until(async () => !(await chips()).length, `${on}, ${what}: the group removed`)
	await menuOf(page).count() && await input.press('Escape')
}

async function me(p) {
	const { page, on, input, chips, s } = p
	const self = tr('Me ({name})', { name: OWNER })
	await p.mareikes(GROUPS.slice(0, 2).map((name) => tr('{name} (group)', { name })))
	const free = s.hold()
	await input.fill(OWNER)
	await p.offers([self], 'the own entry')
	await input.press('Enter')
	await until(async () => (await chips()).length === 1, `${on}: the own entry picked before the answer`)
	expectEqual(await chips(), [self], `${on}: the own entry`)
	free()
}

async function wizard(world, device, scheme, groups) {
	const page = await world.page(OWNER, device, scheme, `wizard-${device}-${scheme}`)
	const s = await search(page, '**/sources/users?*')
	const own = groups ? [{ type: 'user', id: OWNER, label: OWNER, self: true }, ...GROUPS.map((label, i) => ({ type: 'group', id: `g${i}`, label }))] : []
	await page.route(/\/api\/1\.0\/sources$/, (r) => r.fulfill({ json: own }))
	await page.route('**/voters/count', (r) => r.fulfill({ json: { count: 12, excluded: 0 } }))
	const wiz = await openWizard(page)
	// once it is open, the dialog takes the focus and scrolls to its top
	await until(() => wiz.evaluate((el) => el.contains(document.activeElement)), `${device}: focus in the wizard`)
	const p = parts(page, wiz.locator('.sv-voters'), s, `wizard ${device} ${scheme}`)
	if (!groups) return replaced(p)
	await ownStay(p, 'bottom')
	await ownStay(p, 'top')
	await me(p)
}

async function admin(world, device, scheme) {
	const page = await world.page(ADMIN, device, scheme, `admin-${device}-${scheme}`)
	const s = await search(page, '**/api/1.0/admin/users?*')
	await page.route('**/api/1.0/admin/settings', (r) => r.fulfill({ json: r.request().method() === 'GET' ? { restricted: true, groups: [], allowedGroups: [], allowedUsers: [] } : {} }))
	await page.goto(ADMIN_PAGE)
	const field = page.locator('.sv-admin__field').nth(1)
	await field.waitFor()
	await replaced(parts(page, field, s, `admin ${device} ${scheme}`))
}

export async function searchReplaced(world) {
	const failed = []
	const run = (what) => what.catch((e) => failed.push(`${String(e.message).split('\n')[0]} ${(String(e.stack).match(/searchReplaced\.mjs:\d+/g) || []).join(' ')}`))
	await Promise.all([
		run(wizard(world, 'phone', 'dark', false)).then(() => run(wizard(world, 'laptop', 'light', true))),
		run(wizard(world, 'laptop', 'light', false)).then(() => run(wizard(world, 'phone', 'dark', true))),
		run(admin(world, 'laptop', 'dark')).then(() => run(admin(world, 'phone', 'light'))).then(() => run(wizard(world, 'tablet', 'light', false))),
	])
	if (failed.length) throw new Error(failed.join(' || '))
}
