// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case pickerChosen: the fields for groups and people in the create wizard and on the admin page offer only what can
// still be picked. An entry leaves the list when picked and comes back with its cross; a double click or double tap
// picks one and removes nothing; the list stays open where it is, so one search gives several people; when everything
// found is picked already the list says so; the people found go with the name and with the list; one Escape empties the
// field and closes its list, the next reaches the wizard. Groups, people and settings are answered by the case itself.

import { ADMIN, ADMIN_PAGE, expect, expectEqual, press, sleep, tr, until } from '../lib/harness.mjs'
import { answerDiscard, atRest, openWizard } from '../lib/flows.mjs'

const GROUPS = ['Mitgliederversammlung der Wohnungsbaugenossenschaft Süd eG', ...Array.from({ length: 19 }, (_, i) => `Hausgemeinschaft Lindenstraße ${i + 1}`)]
// the last one shares its id with a group; the server finds it by account name, not by the name shown
const PEOPLE = [['m1', 'Mareike Großkreutz – Bauabteilung und Instandhaltungsplanung'], ['m2', 'Mareike Kowalczyk'], ['m3', 'Mareike Sommer'], ['g0', 'Jürgen Hüttenrauch']].map(([id, label]) => ({ id, label }))
const found = (term) => (term === 'konto7' ? [PEOPLE[3]] : PEOPLE.filter((p) => p.label.toLowerCase().includes(term.toLowerCase())))
const SLOW = 'Wohnungsbau' // only the first group has it in its name, and the answer takes a while
const answerPeople = async (r) => {
	r.request().frame().page().e2eAsked = new URL(r.request().url()).searchParams.get('search')
	if (r.request().url().includes(SLOW)) await sleep(1500)
	return r.fulfill({ json: found(new URL(r.request().url()).searchParams.get('search') || '') }).catch(() => {}) // the page may be gone
}

const menuOf = (page) => page.locator('.vs__dropdown-menu')
const entries = async (page) => (await menuOf(page).locator('.vs__dropdown-option').allInnerTexts()).map((s) => s.trim())

/** What one field does, the same in all three. people: it searches people; label(name) = how a group shows. */
function parts(page, field, on) {
	const input = field.locator('.vs__search input')
	const chips = async () => (await field.locator('.vs__selected').allInnerTexts()).map((s) => s.trim())
	const option = (name) => menuOf(page).locator('.vs__dropdown-option', { hasText: name }).first()
	const says = (text, what) => until(async () => {
		const seen = (await menuOf(page).innerText()).trim()
		if (seen !== text) throw new Error(seen)
		return true
	}, `${on}, ${what}: the list says "${text}"`)
	const whole = async (locator, what) => expect(await locator.evaluate((el) => {
		const r = el.getBoundingClientRect(), m = el.closest('.vs__dropdown-menu').getBoundingClientRect()
		return r.left >= m.left && r.right <= m.right && r.top >= m.top - 1 && r.bottom <= m.bottom + 1 && m.top >= 0 && m.bottom <= innerHeight && el.scrollWidth <= el.clientWidth + 1
	}), `${on}, ${what}: not wholly in view`)
	const twice = async (name) => {
		await atRest(option(name), `${on}: "${name}"`)
		const b = await option(name).boundingBox()
		const [x, y] = [b.x + b.width / 2, b.y + b.height / 2]
		if (page.e2eTouch) { await page.touchscreen.tap(x, y); await page.touchscreen.tap(x, y) } else await page.mouse.dblclick(x, y, { delay: 20 })
		await sleep(300)
	}
	// a press this soon after a pick, at the same place, would count as its double click
	const pick = async (name) => { await atRest(option(name), `${on}: "${name}"`); await press(page, option(name)); await until(async () => (await chips()).some((c) => c.includes(name)), `${on}: "${name}" picked`); await sleep(500) }
	const close = async () => { await input.press('Escape'); await menuOf(page).waitFor({ state: 'detached' }) }
	const focused = () => input.evaluate((el) => el === document.activeElement)
	return { input, chips, option, says, whole, twice, pick, close, focused, field, page, on }
}

/** Gone when picked, back with the cross, one per double click, the place in a scrolled list kept. */
async function groupsOf(p, label) {
	const { page, on, input, chips } = p
	await press(page, input)
	await until(async () => (await entries(page)).length === GROUPS.length, `${on}: all groups offered`)
	await p.twice(label(GROUPS[0]))
	expectEqual(await chips(), [label(GROUPS[0])], `${on}: picked by a double click`)
	expectEqual([(await entries(page)).length, (await entries(page)).includes(label(GROUPS[0])), await p.focused()], [GROUPS.length - 1, false, true], `${on}: one entry less, the list open, the focus in the field`)
	// a third click, later, picks again
	await sleep(500)
	await p.pick(label(GROUPS[1]))
	await p.close()
	await press(page, input)
	expect(!(await entries(page)).some((e) => [0, 1].some((i) => e === label(GROUPS[i]))), `${on}: a picked group is offered after opening again`)
	// further down: the list stays where it is
	const deep = label(GROUPS[15])
	await atRest(p.option(label(GROUPS[2])), `${on}: the opened list`)
	await p.option(deep).evaluate((el) => el.scrollIntoView({ block: 'nearest' }))
	await atRest(p.option(deep), `${on}: "${deep}"`)
	const top = () => menuOf(page).evaluate((el) => el.scrollTop)
	const before = await top()
	expect(before > 0, `${on}: the list of groups does not scroll`)
	await press(page, p.option(deep))
	await until(async () => (await chips()).length === 3, `${on}: third group picked`)
	await sleep(500)
	expect(Math.abs(await top() - before) <= 60, `${on}: the list jumped after a pick`, [before, await top()])
	// Enter held down picks one, and the next Enter the entry that moved up
	await input.evaluate((el) => { for (const repeat of [false, true, true]) el.dispatchEvent(new KeyboardEvent('keydown', { keyCode: 13, repeat, bubbles: true, cancelable: true })) })
	await sleep(200)
	expectEqual((await chips()).slice(3), [label(GROUPS[16])], `${on}: picked by Enter held down`)
	// the cross brings it back
	await p.close()
	await press(page, p.field.locator('.vs__selected', { hasText: GROUPS[0] }).locator('.vs__deselect'))
	await until(async () => (await chips()).length === 3, `${on}: the cross removes a group`)
	await press(page, input)
	await until(async () => (await entries(page)).includes(label(GROUPS[0])), `${on}: the removed group is offered again`)
	// a search that finds only picked ones
	await input.fill('Lindenstraße 15')
	await p.says(tr('Already selected: {name}', { name: label(GROUPS[15]) }), 'one group')
	await input.fill('Lindenstraße 1')
	await until(async () => (await entries(page)).length > 0, `${on}: the groups not picked are offered`)
	await p.close()
	expectEqual([await input.inputValue(), (await chips()).length], ['', 3], `${on}: text and groups after one Escape`)
}

async function peopleOf(p, own) {
	const { page, on, input, chips } = p
	const had = (await chips()).length
	const offered = async () => (await entries(page)).filter((e) => PEOPLE.some((q) => q.label === e))
	const find = async (text, n) => { await press(page, input); await input.fill(text); await until(async () => (await offered()).length === n, `${on}: ${n} people for "${text}"`) }
	// two from one search, without typing again
	await find('Mareike', 3)
	await p.twice(PEOPLE[0].label)
	expectEqual([(await chips()).length, await input.inputValue(), (await entries(page)).slice(0, 2)], [had + 1, '', [PEOPLE[1].label, PEOPLE[2].label]], `${on}: after a double click the other matches stand on top`)
	await p.whole(p.option(PEOPLE[1].label), 'the next match')
	await sleep(300)
	await p.pick(PEOPLE[1].label)
	expectEqual([(await chips()).length, await offered()], [had + 2, [PEOPLE[2].label]], `${on}: the second from the same search`)
	// closing forgets them
	await p.close()
	await press(page, input)
	await menuOf(page).waitFor()
	expectEqual(await offered(), [], `${on}: people of an earlier search after opening again`)
	// so does deleting the name, by key
	await find('Mareike', 1)
	for (let i = 0; i < 'Mareike'.length; i++) await input.press('Backspace')
	await until(async () => (await offered()).length === 0, `${on}: people after deleting the name`)
	expectEqual((await chips()).length, had + 2, `${on}: entries after deleting the name`)
	// all found are picked
	await input.fill('Großkreutz')
	await p.says(tr('Already selected: {name}', { name: PEOPLE[0].label }), 'one person')
	await p.whole(menuOf(page).locator('.sv-picker__none'), 'the long name')
	await find('Mareike', 1)
	await p.pick(PEOPLE[2].label)
	// nothing is left of that search: Enter picks nothing by chance
	await input.press('Enter')
	await sleep(200)
	expectEqual((await chips()).length, had + 3, `${on}: Enter after the last match`)
	if (own.deep) await own.deep()
	await input.fill('Mareike')
	await p.says(tr('All matches are already selected.'), 'several people')
	await input.fill('Xaver')
	await until(async () => !/^$/.test((await menuOf(page).innerText()).trim()) && !(await menuOf(page).innerText()).includes(tr('Searching …')), `${on}: nobody found`)
	expect(!(await menuOf(page).innerText()).includes(tr('All matches are already selected.')), `${on}: a search without a match says all are picked`)
	// found by the account name, and the same id as a group
	await find('konto7', 1)
	await p.pick(PEOPLE[3].label)
	expectEqual((await chips()).length, had + 4, `${on}: a person with the id of a group`)
	await input.fill('konto7')
	await p.says(tr('Already selected: {name}', { name: PEOPLE[3].label }), 'found by account name')
	// text left behind: searched again when the list opens
	await input.fill('Mareike Som')
	await press(page, own.beside)
	await menuOf(page).waitFor({ state: 'detached' })
	await press(page, input)
	await p.says(tr('Already selected: {name}', { name: PEOPLE[2].label }), 'opened again with text')
	await p.close()
	expectEqual([await input.inputValue(), (await chips()).length], ['', had + 4], `${on}: text and entries after one Escape`)
}

/** Every group picked. */
async function allGroups(p, count, text) {
	await press(p.page, p.input)
	await p.input.evaluate(async (el, count) => {
		const end = Date.now() + 20000
		while (el.closest('.sv-picker').querySelectorAll('.vs__selected').length < count && Date.now() < end) {
			el.dispatchEvent(new KeyboardEvent('keydown', { keyCode: document.querySelector('.vs__dropdown-option--highlight') ? 13 : 40, bubbles: true, cancelable: true }))
			await new Promise((resolve) => setTimeout(resolve, 20))
		}
	}, count)
	await p.says(text, 'every group picked')
	await p.whole(menuOf(p.page).locator('.sv-picker__none'), 'every group picked')
	await p.close()
}

async function wizard(world, device, scheme) {
	const page = await world.page('e2e-owner', device, scheme)
	await page.route(/\/api\/1\.0\/sources$/, (r) => r.fulfill({ json: GROUPS.map((label, i) => ({ type: 'group', id: `g${i}`, label })) }))
	await page.route('**/sources/users?*', answerPeople)
	await page.route('**/voters/count', (r) => r.fulfill({ json: { count: 12, excluded: 0 } }))
	const wiz = await openWizard(page)
	await until(() => wiz.evaluate((el) => el.contains(document.activeElement)), `${device}: focus in the wizard`)
	const p = parts(page, wiz.locator('.sv-voters'), `wizard ${device} ${scheme}`)
	// nothing picked: the first Escape empties and closes the field, the second the wizard
	await press(page, p.input)
	await p.input.fill('Mareike')
	await p.close()
	expectEqual([await p.input.inputValue(), await wiz.isVisible()], ['', true], `${p.on}: after the first Escape`)
	await p.input.press('Escape')
	await wiz.waitFor({ state: 'detached' })
	await openWizard(page)
	await until(() => wiz.evaluate((el) => el.contains(document.activeElement)), `${device}: focus in the wizard again`)
	const label = (name) => tr('{name} (group)', { name })
	// after a double click a button still hears the keyboard
	await press(page, p.input)
	await p.twice(label(GROUPS[0]))
	await wiz.getByRole('button', { name: tr('In 3 days') }).focus()
	await page.keyboard.press('Enter')
	await until(async () => (await wiz.locator('#sv-closesat').inputValue()) !== '', `${p.on}: Enter on a button after a double click`, 3000)
	await press(page, p.field.locator('.vs__deselect'))
	await until(async () => !(await p.chips()).length, `${p.on}: nothing picked again`)
	// picked before the answer: the people of the search before are no matches of this one
	await press(page, p.input)
	await p.input.fill('Mareike')
	await until(async () => (await entries(page)).includes(PEOPLE[0].label), `${p.on}: people found`)
	await p.input.fill(SLOW)
	await until(async () => (await entries(page))[0] === label(GROUPS[0]), `${p.on}: the group while the people are searched`)
	await until(async () => page.e2eAsked === SLOW, `${p.on}: the server is asked`)
	await p.input.press('Enter')
	await until(async () => (await p.chips()).length === 1, `${p.on}: picked before the answer`)
	await sleep(300)
	expect(!(await entries(page)).some((e) => e.startsWith('Mareike')), `${p.on}: people of an older search after a pick`)
	await p.input.press('Enter')
	await sleep(300)
	expectEqual(await p.chips(), [label(GROUPS[0])], `${p.on}: a second Enter picks somebody by chance`)
	await p.close()
	await press(page, p.field.locator('.vs__deselect'))
	await until(async () => !(await p.chips()).length, `${p.on}: nothing picked before the groups`)
	await groupsOf(p, label)
	await peopleOf(p, {
		beside: wiz.locator('#sv-create-title'),
		// the list goes on with the groups; one picked further down keeps its place, too
		deep: async () => {
			const group = p.option(label(GROUPS[18]))
			await group.evaluate((el) => el.scrollIntoView({ block: 'nearest' }))
			await atRest(group, `${p.on}: a group below the matches`)
			const top = () => menuOf(page).evaluate((el) => el.scrollTop)
			const before = await top()
			expect(before > 60, `${p.on}: the groups after a search do not scroll`, before)
			await press(page, group)
			await sleep(500)
			expect(Math.abs(await top() - before) <= 60, `${p.on}: the list jumped after picking a group below the matches`, [before, await top()])
			await press(page, p.field.locator('.vs__selected', { hasText: GROUPS[18] }).locator('.vs__deselect'))
			await press(page, p.input)
		},
	})
	await allGroups(p, GROUPS.length + PEOPLE.length, `${tr('All groups are already selected.')} ${tr('Type a name to search for people.')}`)
	// with entries the next Escape asks
	const picked = await p.chips()
	await p.input.press('Escape')
	await page.getByRole('dialog', { name: tr('Discard draft?') }).waitFor()
	expectEqual(await p.chips(), picked, `${p.on}: entries behind the question`)
	await answerDiscard(page, wiz)
}

async function admin(world, device, scheme) {
	const page = await world.page(ADMIN, device, scheme)
	const groups = GROUPS.map((label, i) => ({ id: `g${i}`, label }))
	let saved = null
	await page.route('**/api/1.0/admin/settings', (r) => {
		if (r.request().method() === 'GET') return r.fulfill({ json: { restricted: true, groups, allowedGroups: [], allowedUsers: [{ id: 'old', label: 'Mareike Altgedient' }] } })
		saved = r.request().postDataJSON()
		return r.fulfill({ json: {} })
	})
	await page.route('**/api/1.0/admin/users?*', answerPeople)
	await page.goto(ADMIN_PAGE)
	const fields = page.locator('.sv-admin__field')
	await fields.nth(1).locator('.vs__selected').waitFor()
	const on = `admin ${device} ${scheme}`
	const g = parts(page, fields.nth(0), `${on}, groups`)
	await groupsOf(g, (name) => name)
	await allGroups(g, GROUPS.length, tr('All groups are already selected.'))
	const u = parts(page, fields.nth(1), `${on}, people`)
	await press(page, u.input)
	await u.says(tr('Type a name to search for people.'), 'nothing typed')
	await peopleOf(u, { beside: page.locator('.sv-admin .sv-notice') })
	await until(() => saved?.users.length === 5 && saved.groups.length === GROUPS.length, `${on}: everything picked is stored`)
}

export async function pickerChosen(world) {
	const failed = []
	const run = (what) => what.catch((e) => failed.push(`${String(e.message).split('\n')[0]} ${(String(e.stack).match(/pickerChosen\.mjs:\d+/g) || []).join(' ')}`))
	await Promise.all([
		run(wizard(world, 'phone', 'dark').then(() => wizard(world, 'laptop', 'light'))),
		run(admin(world, 'laptop', 'dark').then(() => admin(world, 'phone', 'light')).then(() => wizard(world, 'tablet', 'light'))),
	])
	if (failed.length) throw new Error(failed.join(' || '))
}
