// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case adminLeft: the two fields of the admin page behave as "Eligible voters" in the wizard does. A name typed but not
// picked is named below its field once the field is left, looks as in the wizard and goes when an entry is picked or the
// field is emptied; it stands clear of "Saving…", "Saved" and "Not saved" at the same field, also while the list is open.
// A list without a hit says "Nobody found." or "No group found.". Settings and people are answered here.

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { ADMIN, ADMIN_PAGE, OUT, expect, expectEqual, expectLayout, press, runLanguage, sleep, tr, until } from '../lib/harness.mjs'
import { openWizard } from '../lib/flows.mjs'
import { start } from '../lib/human.mjs'
import { message } from './savedPlace.mjs'

const [GROUPS, USERS] = [0, 1]
const LONG = 'Meyer-Donaudampfschifffahrtsgesellschaftskapitänswitwenverein'
const named = (text) => tr('“{text}” has not been added yet. Pick an entry from the list, or clear the field.', { text })
const group = (id, label) => ({ id, label })
const ALLOWED = [group('bau', 'Bauausschuss Lindenstraße'), group('jugend', 'Jugendbeirat')]
const PEOPLE = ['Anna Zusatz', 'Bernd Zusatz', 'Carla Zusatz'].map((label, i) => ({ id: `p${i}`, label }))

async function shot(page, name) {
	if (process.env.HIMITSU_E2E_SHOTS !== '1') return
	mkdirSync(join(OUT, 'adminLeft-shots'), { recursive: true })
	await sleep(300)
	await page.screenshot({ path: join(OUT, 'adminLeft-shots', `${runLanguage()}-${page.e2eLabel}-${name}.png`) })
}

/** How the message and the frame of its field look. */
const looks = (field) => field.evaluate((el) => {
	const hint = el.querySelector('.sv-hint--warn')
	const s = getComputedStyle(hint)
	const icon = hint.querySelector('svg').getBoundingClientRect()
	const frame = el.querySelector('.vs__dropdown-toggle')
	return {
		text: [s.fontSize, s.fontWeight, s.lineHeight, s.color, s.textAlign],
		icon: [icon.width, icon.height].map(Math.round),
		frame: getComputedStyle(frame).borderTopColor,
		gap: Math.round(hint.getBoundingClientRect().top - frame.getBoundingClientRect().bottom),
	}
})

async function run(world, device, scheme) {
	const on = `${device} ${scheme}`
	const page = await world.page(ADMIN, device, scheme, `${device}-${scheme}`)
	const post = { how: 'ok', free: () => {}, last: null }
	await page.route((url) => url.pathname.endsWith('/api/1.0/admin/settings'), async (route) => {
		if (route.request().method() === 'GET') {
			return route.fulfill({ json: { restricted: true, groups: [...ALLOWED, group('kultur', 'Kulturkreis')], allowedGroups: ALLOWED, allowedUsers: ['Uwe', 'Vera', 'Willi', 'Xaver'].map((label) => ({ id: label, label })) } })
		}
		post.last = route.request().postDataJSON()
		if (post.how === 'fail') return route.fulfill({ status: 500, contentType: 'text/html', body: '<html>' })
		if (post.how === 'hold') await new Promise((resolve) => { post.free = resolve })
		return route.fulfill({ json: {} })
	})
	await page.route((url) => url.pathname.endsWith('/api/1.0/admin/users'), (route) => route.fulfill({ json: /Zusatz/.test(route.request().url()) ? PEOPLE : [] }))
	await page.goto(ADMIN_PAGE)
	const section = page.locator('.settings-section').filter({ hasText: tr('Himitsu – Access') }).first()
	const fields = section.locator('.sv-admin__field')
	const field = (n) => fields.nth(n)
	const input = (n) => field(n).locator('.vs__search input')
	const hint = (n) => field(n).locator('.sv-hint--warn')
	const menu = page.locator('.vs__dropdown-menu')
	const toggle = section.locator('.sv-admin__switch .checkbox-content')
	await input(USERS).waitFor()
	const h = await start(page, { touch: page.e2eTouch })
	const beside = () => press(page, section.locator('.sv-admin .sv-notice--info'))
	const option = async (text) => {
		const o = menu.locator('.vs__dropdown-option', { hasText: text })
		await o.waitFor()
		await sleep(400)
		return o
	}
	const type = async (n, text) => {
		await press(page, input(n))
		await input(n).fill('')
		await input(n).pressSequentially(text)
	}
	const says = (text, what) => until(async () => (await menu.innerText()).trim() === text, `${on}, ${what}: the list says "${text}"`)
	const warned = async (n, text, what) => {
		await hint(n).waitFor()
		const at = `${on}, field ${n + 1}, ${what}`
		expectEqual((await hint(n).innerText()).trim(), named(text), `${at}: the message`)
		const id = await hint(n).getAttribute('id')
		expectEqual([await input(n).getAttribute('aria-invalid'), await input(n).getAttribute('aria-describedby')], ['true', id], `${at}: the field for a screen reader`)
		expectEqual((await field(n).locator('[role="status"]').first().textContent()).trim(), named(text), `${at}: what a screen reader hears`)
		const r = await h.reach(hint(n))
		expect(r.ok, `${at}: message not in view`, r)
	}
	const quiet = async (n, what) => {
		await hint(n).waitFor({ state: 'detached' })
		expectEqual([await input(n).getAttribute('aria-invalid') || 'false', await input(n).getAttribute('aria-describedby')], ['false', null], `${on}, field ${n + 1}, ${what}: the field for a screen reader`)
	}

	// neither a hit nor a pick: the list and then the field say so, each field for itself
	await type(GROUPS, 'Meyer')
	await says(tr('No group found.'), 'groups')
	await sleep(400)
	expectEqual(await hint(GROUPS).count(), 0, `${on}: a message while typing`)
	await shot(page, '1-no-group')
	await beside()
	await warned(GROUPS, 'Meyer', 'left by a press')
	expectEqual(await hint(USERS).count(), 0, `${on}: a message at the other field`)
	await type(USERS, 'M')
	await says(tr('Type a name to search for people.'), 'one letter')
	await type(USERS, LONG)
	await says(tr('Nobody found.'), 'people')
	await shot(page, '2-nobody')
	await page.keyboard.press('Tab')
	await warned(USERS, LONG, 'left by Tab')
	await expectLayout(page, '.sv-admin', `${on}: both messages`)
	await shot(page, '3-both')
	const here = await looks(field(GROUPS))

	// the state of saving at a field that says so: whole, clear of the message, and nothing moves
	const cross = field(USERS).locator('.vs__deselect').first()
	const boxes = () => section.evaluate((root) => [...root.querySelectorAll('.sv-hint--warn, .vs__dropdown-toggle, .sv-notice--info')].map((el) => { const b = el.getBoundingClientRect(); return [b.top, b.bottom].map(Math.round) }))
	const covered = () => section.evaluate((root) => {
		const b = root.querySelector('.sv-chip, .sv-save-failed').getBoundingClientRect()
		return [...root.querySelectorAll('.sv-hint--warn, .vs__dropdown-toggle, .sv-notice--info')].filter((el) => { const r = el.getBoundingClientRect(); return r.top < b.bottom && r.bottom > b.top }).map((el) => el.className)
	})
	expect((await h.reach(section.locator('.sv-admin .sv-notice--info'))).ok, `${on}: what stands below the state is out of reach`) // so its place is in view, too
	post.how = 'hold'
	await press(page, cross)
	await until(async () => (await message(section)).text === tr('Saving…'), `${on}: "Saving…"`)
	await sleep(400)
	const during = await boxes()
	const state = async (text) => {
		const m = await message(section)
		expectEqual([m.place, m.text, m.ratio, m.over], [USERS + 1, tr(text), 1, []], `${on}: "${text}" below the message`)
		expectEqual(await covered(), [], `${on}: "${text}" covers`)
	}
	await state('Saving…')
	await shot(page, '4-saving')
	post.free()
	await until(async () => (await message(section)).text === tr('Saved'), `${on}: "Saved"`, 5000, 50)
	await state('Saved')
	expectEqual(await boxes(), during, `${on}: "Saved" moves the page`)
	await until(async () => (await message(section)).count === 0, `${on}: "Saved" goes`, 5000, 50)
	expectEqual(await boxes(), during, `${on}: "Saved" goes and moves the page`)
	expectEqual(await hint(USERS).count(), 1, `${on}: the message after "Saved"`)
	post.how = 'fail'
	await press(page, cross)
	const failed = section.locator('.sv-save-failed')
	await failed.waitFor()
	await sleep(400)
	expect((await h.reach(failed)).ok, `${on}: "Not saved" is out of reach`)
	expectEqual(await covered(), [], `${on}: "Not saved" covers`)
	expectEqual((await hint(USERS).innerText()).trim(), named(LONG), `${on}: the message beside "Not saved"`)
	await shot(page, '5-not-saved')
	post.how = 'ok'
	await press(page, failed.getByRole('button'))
	await failed.waitFor({ state: 'detached' })
	await until(async () => (await message(section)).count === 0, `${on}: "Saved" after another try goes`, 5000, 50)

	// with the list open below the field the state stands in the row one types in, though the message is between them
	post.how = 'hold'
	await press(page, cross)
	await until(async () => (await message(section)).text === tr('Saving…'), `${on}: "Saving…" again`)
	await press(page, input(USERS))
	await says(tr('Nobody found.'), 'opened again')
	await field(USERS).locator('.vs--open[data-list="bottom"]').waitFor()
	await sleep(300)
	const [chip, row] = [await section.locator('.sv-chip').boundingBox(), await field(USERS).locator('.vs__search').boundingBox()]
	expect(Math.abs(chip.y + chip.height / 2 - row.y - row.height / 2) <= 8, `${on}: "Saving…" is not in the row one types in`, { chip, row })
	expectEqual((await message(section)).over, [], `${on}: what lies over "Saving…" with the list open`)
	await shot(page, '6-open-list')
	post.free()
	post.how = 'ok'

	// picked, emptied
	await type(USERS, 'Zusatz')
	await option('Bernd Zusatz')
	await page.keyboard.press('Tab') // the open list lies over what stands below
	await warned(USERS, 'Zusatz', 'left again')
	await press(page, input(USERS))
	await press(page, await option('Bernd Zusatz'))
	await quiet(USERS, 'picked')
	await page.keyboard.press('Escape')
	expectEqual(post.last.users.includes('p1'), true, `${on}: the account picked is saved`)
	await press(page, input(GROUPS))
	await input(GROUPS).fill('')
	await quiet(GROUPS, 'emptied')
	await page.keyboard.press('Escape')

	// straight from the field to the switch: the press arrives; the fields come back empty and say nothing
	await type(USERS, 'Meyer')
	await type(GROUPS, 'Meyer')
	await press(page, toggle)
	await input(USERS).waitFor({ state: 'detached' })
	expectEqual(post.last.restricted, false, `${on}: the switch heard the press`)
	await press(page, toggle)
	await input(USERS).waitFor()
	await sleep(300)
	expectEqual([await input(GROUPS).inputValue(), await input(USERS).inputValue(), await section.locator('.sv-hint--warn').count()], ['', '', 0], `${on}: the fields after off and on`)

	// the same look as in the wizard
	const wiz = await openWizard(page)
	await press(page, wiz.locator('#sv-voters'))
	await wiz.locator('#sv-voters').pressSequentially('Meyer')
	await press(page, wiz.locator('#sv-title'))
	await wiz.locator('#sv-voters-hint').waitFor()
	await sleep(400)
	await shot(page, '7-wizard')
	expectEqual(here, await looks(wiz.locator('.sv-voters')), `${on}: looks as in the wizard`)
}

export async function adminLeft(world) {
	const runs = [run(world, 'laptop', 'light'), run(world, 'phone', 'dark')]
	const failed = (await Promise.allSettled(runs)).filter((r) => r.status === 'rejected').map((r) => String(r.reason?.message || r.reason).split('\n').slice(0, 2).join(' ') + ' ' + (String(r.reason?.stack).match(/adminLeft\.mjs:\d+/g) || []).join(' '))
	if (failed.length) throw new Error(failed.join(' || '))
}
