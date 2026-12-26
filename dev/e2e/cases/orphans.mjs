// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case orphans: an account with 24 polls is deleted; the admin page then lists them by number and day. On every device,
// light and dark, the last row's "Delete" is reached by wheel or swipe only and both buttons of the dialog are in view and
// uncovered; Cancel and Escape delete nothing; deleting drops the row and moves the focus to the next one. A list that
// cannot be loaded says so with "Try again". Without such polls there is no section. A voter reads why the poll is over.

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { ADMIN, ADMIN_PAGE, OUT, TEAM, api, expect, expectEqual, expectLayout, expectScheme, ocs, ocsCode, passwordOf, request, runLanguage, tr, until } from '../lib/harness.mjs'
import { start } from '../lib/human.mjs'

const COUNT = 24
// the third: delete a poll there, not only look at the dialog
const RUNS = [['laptop', 'light', true], ['laptop', 'dark', false], ['tablet', 'light', false], ['tablet', 'dark', true], ['phone', 'light', false], ['phone', 'dark', true], ['phoneLandscape', 'light', false], ['laptop200', 'light', false]]

async function shot(page, name) {
	if (process.env.HIMITSU_E2E_SHOTS !== '1') return
	mkdirSync(join(OUT, 'orphans-shots'), { recursive: true })
	await page.screenshot({ path: join(OUT, 'orphans-shots', `${runLanguage()}-${name}.png`) })
}

/** A click or tap where the control is, without Playwright's scrolling. */
async function pressHere(page, locator) {
	const b = await locator.boundingBox()
	if (page.e2eTouch) await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2)
	else await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
}

const list = () => api(ADMIN, 'GET', '/admin/polls')

export async function orphans(world) {
	const uid = `e2e-gone-${runLanguage().toLowerCase()}`
	try {
		const made = await request(ADMIN, 'POST', ocs('/users'), { userid: uid, password: passwordOf(uid), displayName: uid, 'groups[]': TEAM }, true)
		expect(ocsCode(made) === 200, 'account could not be created', made.text.slice(0, 200))
		const create = (i) => api(uid, 'POST', '/polls', { title: `E2E Geheimtitel ${i}`, description: '', mode: 'simple_majority', sourceType: 'group', sourceId: TEAM, options: ['A', 'B'] })
		// the first one alone: Nextcloud sets a new account up on its first request and answers parallel first ones with 500
		const ids = [(await create(1)).id]
		while (ids.length < COUNT) {
			const some = await Promise.all([1, 2, 3, 4].slice(0, COUNT - ids.length).map(create))
			ids.push(...some.map((p) => p.id))
		}
		expectEqual(ocsCode(await request(ADMIN, 'DELETE', ocs('/users/' + uid))), 200, 'account deleted')
		const listed = (await list()).map((p) => p.id)
		expectEqual([...listed].sort((a, b) => a - b), [...ids].sort((a, b) => a - b), 'polls without a creator')
		ids.splice(0, ids.length, ...listed)

		// whoever could vote in them reads why they are over
		const voter = await world.page('e2e-voter', 'phone', 'dark')
		await voter.goto(new URL('/index.php/apps/himitsu/poll/' + ids[0], ADMIN_PAGE).href)
		await voter.locator('.sv-status-line').getByText(tr('The poll ended early because the account of its creator was deleted.')).waitFor()
		await expectLayout(voter, '.sv-panel', 'result of a poll that ended with its account')
		await shot(voter, 'phone-dark-0-voter')
		await voter.context().close()

		const section = (page) => page.locator('.sv-orphans')
		const del = (page, id) => section(page).getByRole('button', { name: tr('Delete poll {number}', { number: id }), exact: true })
		const focused = (page, id) => until(() => del(page, id).evaluate((el) => el === document.activeElement), `focus on poll ${id}`, 5000, 50)

		for (const [device, scheme, remove] of RUNS) {
			const where = `${device} ${scheme}`
			const page = await world.page(ADMIN, device, scheme)
			const h = await start(page, { touch: page.e2eTouch })
			const reach = async (locator, what) => {
				const r = await h.reach(locator)
				expect(r.ok, `${where} ${what}: not reachable (${r.why}, ratio ${r.ratio}${r.coveredBy ? ', covered by ' + r.coveredBy : ''})`)
				return r
			}
			await page.goto(ADMIN_PAGE)
			await section(page).locator('li').nth(ids.length - 1).waitFor()
			expect(!(await section(page).innerText()).includes('Geheimtitel'), `${where}: a title is shown`)
			const last = ids.at(-1)
			const r = await reach(del(page, last), 'last "Delete"')
			expect(r.steps > 0, `${where}: the list is not longer than the window`)
			await expectLayout(page, '.sv-orphans', 'polls without a creator')
			await expectScheme(page, '.sv-orphans', scheme, 'polls without a creator')
			await shot(page, `${device}-${scheme}-1-end`)

			const dialog = page.locator('.sv-orphans__confirm')
			const cancel = dialog.getByRole('button', { name: tr('Cancel') })
			const confirm = dialog.getByRole('button', { name: tr('Delete'), exact: true })
			const open = async (id) => {
				await reach(del(page, id), `"Delete" of ${id}`)
				await pressHere(page, del(page, id))
				await dialog.waitFor()
				await page.waitForTimeout(350) // NcModal's fade-in
			}
			await open(last)
			expect((await dialog.innerText()).includes(tr('Delete poll {number}', { number: last })), `${where}: the dialog names another poll`)
			for (const [el, what] of [[cancel, 'Cancel'], [confirm, 'Delete']]) await reach(el, `dialog "${what}"`)
			await expectLayout(page, '.sv-orphans__confirm', 'dialog')
			await shot(page, `${device}-${scheme}-2-dialog`)
			await pressHere(page, cancel)
			await dialog.waitFor({ state: 'detached' })
			await open(last)
			await page.keyboard.press('Escape')
			await dialog.waitFor({ state: 'detached' })
			await focused(page, last)
			expectEqual((await list()).length, ids.length, `${where}: polls after Cancel and Escape`)

			if (!remove) {
				await page.context().close()
				continue
			}
			// delete the one before the last: the focus goes to the last, which takes its place
			const [gone] = ids.splice(-2, 1)
			await open(gone)
			await reach(confirm, 'dialog "Delete"')
			await pressHere(page, confirm)
			await dialog.waitFor({ state: 'detached' })
			await until(async () => (await section(page).locator('li').count()) === ids.length, `${where}: the row is gone`)
			await focused(page, last)
			await page.locator('[class*="toast"]', { hasText: tr('The poll was deleted.') }).first().waitFor()
			expectEqual((await list()).map((p) => p.id), ids, `${where}: polls after deleting one`)
			await page.context().close()
		}

		// two left; one is deleted meanwhile by somebody else, then the last one: the page says that none is left
		for (const id of ids.splice(0, ids.length - 2)) await api(ADMIN, 'DELETE', '/admin/polls/' + id)
		const page = await world.page(ADMIN, 'phone', 'light')
		let fail = true
		await page.route('**/admin/polls', (route) => (fail ? route.abort() : route.continue()))
		await page.goto(ADMIN_PAGE)
		await section(page).getByText(tr('The polls without a creator could not be loaded.')).waitFor()
		await expectLayout(page, '.sv-orphans', 'list not loaded')
		await shot(page, 'phone-light-3-failed')
		fail = false
		await section(page).getByRole('button', { name: tr('Try again') }).tap()
		await section(page).locator('li').nth(1).waitFor()
		const confirm = page.locator('.sv-orphans__confirm').getByRole('button', { name: tr('Delete'), exact: true })
		await api(ADMIN, 'DELETE', '/admin/polls/' + ids[0])
		await del(page, ids[0]).tap()
		await confirm.tap()
		await until(async () => (await section(page).locator('li').count()) === 1, 'a poll that is gone already leaves the list')
		await page.locator('[class*="toast"]', { hasText: tr('Poll {number} is already deleted or has a creator again.', { number: ids[0] }) }).first().waitFor()
		await page.locator('.sv-orphans__confirm').waitFor({ state: 'detached' })
		await focused(page, ids[1])
		await del(page, ids[1]).tap()
		await confirm.tap()
		const none = section(page).getByText(tr('There are no polls without a creator any more.'))
		await none.waitFor()
		await until(() => none.evaluate((el) => el === document.activeElement), 'focus on the line of the empty list', 5000, 50)
		await shot(page, 'phone-light-4-empty')
		const answered = page.waitForResponse((r) => r.url().endsWith('/admin/polls'))
		await page.reload()
		await answered
		await page.locator('.settings-section:has(.checkbox-radio-switch)').first().waitFor()
		await page.waitForTimeout(200)
		expectEqual(await section(page).count(), 0, 'the section without such polls')
	} finally {
		await request(ADMIN, 'DELETE', ocs('/users/' + uid)).catch(() => {})
		for (const p of await list().catch(() => [])) await request(ADMIN, 'DELETE', new URL(`/index.php/apps/himitsu/api/1.0/admin/polls/${p.id}`, ADMIN_PAGE).href).catch(() => {})
	}
}
