// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case history: the browser's own ways through the app. A jump in the history from one poll straight to another shows
// that other poll, and its buttons mean the poll shown, never another one. The back button with a begun draft in the
// wizard asks before the draft is lost, a reload lets the browser ask; an untouched wizard holds nobody up. And the
// filter "Open for you" leaves out a poll its creator may not vote in. Laptop and phone.

import { TEAM, api, expect, expectEqual, idsByTitle, openApp, press, request, API, tr, until } from '../lib/harness.mjs'

const RUN = Date.now().toString(36)
const OWNER = 'e2e-owner'
const OUTSIDER = 'e2e-outsider'

const heading = (page, title) => page.locator('.sv-head__title', { hasText: title }).waitFor()
const opener = (page) => page.locator('.sv-header button', { hasText: tr('Start poll') })
const question = (page) => page.getByRole('dialog', { name: tr('Discard draft?') })
const path = (page) => new URL(page.url()).pathname

async function polls(world, device, scheme) {
	const on = `${device} ${scheme}`
	const one = (title) => world.poll(OWNER, { title: `E2E Verlauf ${title} ${device} ${RUN}`, mode: 'simple_majority', options: ['Ja', 'Nein'] })
	const a = await one('Alpha')
	const b = await one('Beta')
	const page = await world.page(OWNER, device, scheme)
	await openApp(page, '/')
	const card = (poll) => page.locator(`[data-poll="${poll.id}"]`)
	await press(page, card(a))
	await heading(page, a.title)
	await press(page, page.locator('.sv-backbtn'))
	await press(page, card(b))
	await heading(page, b.title)

	await page.evaluate(() => history.go(-2))
	await heading(page, a.title)
	expect(path(page).endsWith('/poll/' + a.id), `${on}: the address is that of the first poll`, path(page))
	await until(() => page.evaluate(() => document.activeElement.classList.contains('sv-head__title')), `${on}: focus on the title of the poll jumped to`, 5000, 50)

	await press(page, page.locator('.sv-owner button', { hasText: tr('Delete poll') }))
	await press(page, page.locator('.sv-confirm .sv-btn--danger-solid'))
	await page.locator('.sv-header').waitFor()
	const left = await idsByTitle(OWNER)
	expectEqual([a.title in left, b.title in left], [false, true], `${on}: deleted is the poll that was shown`)
}

async function draft(world, device, scheme) {
	const on = `${device} ${scheme}`
	const poll = await world.poll(OWNER, { title: `E2E Verlauf Entwurf ${device} ${RUN}`, mode: 'simple_majority', options: ['Ja', 'Nein'] })
	const page = await world.page(OWNER, device, scheme)
	const wiz = page.locator('.sv-create')
	const title = wiz.locator('#sv-title')
	const open = async () => {
		await openApp(page, '/poll/' + poll.id)
		await press(page, page.locator('.sv-backbtn'))
		await press(page, opener(page))
		await wiz.waitFor()
		// faded in, the focus is inside
		await until(() => wiz.evaluate((el) => el.closest('.modal-mask').contains(document.activeElement)), `${on}: the wizard has the focus`)
	}
	const back = () => page.evaluate(() => history.back())

	await open()
	await back()
	await heading(page, poll.title)
	expectEqual(await question(page).count(), 0, `${on}: an untouched wizard asks nothing`)

	await open()
	const list = path(page)
	await press(page, title)
	await page.keyboard.type('Entwurf')
	await back()
	await question(page).waitFor()
	await until(() => path(page) === list, `${on}: the address stays that of the list`)
	// asked already: back once more leads nowhere either
	await back()
	await page.waitForTimeout(500)
	expectEqual([await question(page).count(), path(page)], [1, list], `${on}: back over the question`)
	await press(page, question(page).getByRole('button', { name: tr('Keep editing') }))
	await question(page).waitFor({ state: 'detached' })
	expectEqual(await title.inputValue(), 'Entwurf', `${on}: the draft is kept`)

	const asked = page.waitForEvent('dialog')
	const reload = page.reload().catch(() => {}) // refused below
	const dialog = await asked
	expectEqual(dialog.type(), 'beforeunload', `${on}: a reload asks`)
	await dialog.dismiss()
	await reload
	expectEqual(await title.inputValue(), 'Entwurf', `${on}: the draft is kept after a refused reload`)

	await back()
	await press(page, question(page).getByRole('button', { name: tr('Discard'), exact: true }))
	await wiz.waitFor({ state: 'detached' })
	expectEqual(path(page), list, `${on}: discarded, the list stays`)
	await back()
	await heading(page, poll.title)
}

async function openForYou(world) {
	const title = `E2E Verlauf nur für andere ${RUN}`
	const voters = ['e2e-owner', 'e2e-voter', 'e2e-voter2'].map((id) => ({ type: 'user', id }))
	const made = await request(OUTSIDER, 'POST', API + '/polls', { title, description: '', mode: 'simple_majority', options: ['Ja', 'Nein'], voters })
	expectEqual(made.status, 201, 'the poll for others is created')
	world.track(OUTSIDER, made.data.id)
	const own = await world.poll(OWNER, { title: `E2E Verlauf auch für mich ${RUN}`, mode: 'simple_majority', options: ['Ja', 'Nein'] })
	for (const [uid, poll, name, wanted] of [[OUTSIDER, made.data.id, title, 0], [OWNER, own.id, own.title, 1]]) {
		const page = await world.page(uid)
		await openApp(page, '/')
		await page.locator(`[data-poll="${poll}"]`).waitFor()
		await press(page, page.getByRole('group', { name: tr('Filter the list') }).getByRole('button', { name: tr('Open for you') }))
		await until(async () => (await page.locator('.sv-vc-title', { hasText: name }).count()) === wanted, `${uid}: "Open for you" shows the own poll ${wanted} times`)
	}
}

export async function history(world) {
	expect((await api(OWNER, 'GET', '/sources')).some((s) => s.id === TEAM), 'the creator is in the team')
	await Promise.all([
		polls(world, 'laptop', 'light'), polls(world, 'phone', 'dark'),
		draft(world, 'laptop', 'light'), draft(world, 'phone', 'dark'),
		openForYou(world),
	])
}
