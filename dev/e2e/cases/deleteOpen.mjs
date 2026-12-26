// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case deleteOpen: the creator deletes a poll that is still open. The dialog says how many votes are lost (none, one, two)
// and opens complete, once, however often the button is pressed; when the number cannot be had it says "all votes" and
// deleting works all the same; Cancel and Escape delete nothing and give the focus back. On every device, light and dark,
// and in a window lower than the dialog, both buttons are reached by wheel or swipe only, whole and uncovered.

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { API, OUT, api, expect, expectEqual, expectLayout, expectScheme, openApp, request, runLanguage, targetFindings, tr, trn, until } from '../lib/harness.mjs'
import { start } from '../lib/human.mjs'

const RUN = Date.now().toString(36)
const OWNER = 'e2e-owner'
const DEVICES = ['laptop', 'tablet', 'phone', 'phoneLandscape', 'laptop200'].flatMap((d) => [[d, 'light'], [d, 'dark']])
const lost = (n) => trn('%n vote already cast will be lost for good.', '%n votes already cast will be lost for good.', n)

async function shot(page, name) {
	if (process.env.HIMITSU_E2E_SHOTS !== '1') return
	mkdirSync(join(OUT, 'deleteOpen-shots'), { recursive: true })
	await page.screenshot({ path: join(OUT, 'deleteOpen-shots', `${runLanguage()}-${name}.png`) })
}

/** A click or tap where the control is, without Playwright's scrolling. */
async function pressHere(page, locator) {
	const b = await locator.boundingBox()
	if (page.e2eTouch) await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2)
	else await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
}

/** NcModal takes the focus only after its fade-in, on a busy host seconds later, and gives back only what it took. */
const focusInside = (page) => until(() => page.evaluate(() => !!document.activeElement?.closest('.modal-mask')), 'the dialog takes the focus', 15000, 50)

export async function deleteOpen(world) {
	const make = (title) => world.poll(OWNER, { title: `E2E Abbruch ${title} ${RUN}`, mode: 'simple_majority', options: ['Ja', 'Nein'] })
	const vote = (poll, uid) => api(uid, 'POST', `/polls/${poll.id}/vote`, { payload: { optionId: poll.options[0].id } })
	const status = async (poll) => (await request(OWNER, 'GET', API + '/polls/' + poll.id)).status

	const parts = (page) => {
		const box = page.locator('.sv-confirm')
		return {
			box,
			opener: page.locator('.sv-owner').getByRole('button', { name: tr('Delete poll') }),
			cancel: box.getByRole('button', { name: tr('Cancel'), exact: true }),
			confirm: box.getByRole('button', { name: tr('Delete'), exact: true }),
		}
	}
	const visit = async (poll, device, scheme) => {
		const page = await world.page(OWNER, device, scheme)
		const h = await start(page, { touch: page.e2eTouch })
		const where = `${device} ${scheme}`
		await openApp(page, '/poll/' + poll.id)
		const reach = async (locator, what) => {
			const r = await h.reach(locator)
			expect(r.ok, `${where} ${what}: not reachable by wheel or swipe`, r)
			return r
		}
		const open = async () => {
			const p = parts(page)
			await reach(p.opener, '"Delete poll"')
			await pressHere(page, p.opener)
			await p.box.waitFor()
			await focusInside(page)
			await page.waitForTimeout(400) // NcModal's fade-in
			return (await p.box.locator('.sv-confirm__text').innerText()).replace(/\s+/g, ' ').trim()
		}
		return { page, where, reach, open, ...parts(page) }
	}
	const sentence = (middle) => [tr('This poll is still running.'), middle, tr('There will be no result, and the eligible voters are told that the poll was deleted.')].join(' ')

	// what the dialog says, and what the buttons do
	const words = async () => {
		const poll = await make('Texte')
		const v = await visit(poll, 'laptop', 'light')
		const { page, opener, box, cancel, confirm } = v
		const focusBack = () => until(() => opener.evaluate((el) => el === document.activeElement), 'focus back on "Delete poll"', 5000, 50)
		const closeBy = async (how) => {
			await how()
			await box.waitFor({ state: 'detached' })
			await focusBack()
			expectEqual((await api(OWNER, 'GET', '/polls/' + poll.id)).status, 'open', 'the poll after Cancel or Escape')
		}
		expectEqual(await v.open(), sentence(tr('Nobody has voted yet; the poll will be deleted for good.')), 'no vote')
		await closeBy(() => pressHere(page, cancel))
		await vote(poll, 'e2e-voter')
		expectEqual(await v.open(), sentence(lost(1)), 'one vote')
		await closeBy(() => page.keyboard.press('Escape'))
		await vote(poll, 'e2e-voter2')
		// pressed again while the dialog still fades out: it opens again
		await v.open()
		await pressHere(page, cancel)
		await opener.evaluate((el) => el.click())
		await page.waitForTimeout(900)
		expect(await box.isVisible(), 'pressed while the dialog fades out: it does not open again')
		await focusInside(page)
		await closeBy(() => page.keyboard.press('Escape'))

		// slow: the button shows it, a second press changes nothing, and the dialog opens once, with the number
		// (held back until both presses are done, however long they take on a busy host)
		let answer
		const pressed = new Promise((resolve) => { answer = resolve })
		await page.route('**/polls/*/votes', async (route) => {
			await pressed
			await route.continue()
		})
		let asked = 0
		page.on('request', (r) => { if (/\/polls\/\d+\/votes$/.test(r.url())) asked++ })
		await v.reach(opener, '"Delete poll"')
		await pressHere(page, opener)
		await until(async () => (await opener.getAttribute('aria-busy')) === 'true' && await opener.locator('.sv-spin').count() === 1, 'the button shows that it works', 4000, 20)
		await pressHere(page, opener)
		expectEqual(await box.count(), 0, 'dialogs before the number is there')
		answer()
		await box.waitFor()
		expectEqual((await box.locator('.sv-confirm__text').innerText()).replace(/\s+/g, ' ').trim(), sentence(lost(2)), 'two votes, on opening')
		await focusInside(page)
		await page.waitForTimeout(1100)
		expectEqual([await box.count(), asked], [1, 1], 'dialogs and requests after two presses')
		await closeBy(() => page.keyboard.press('Escape'))

		// no number: refused for asking too often, then offline
		await page.unroute('**/polls/*/votes')
		for (const answer of [(r) => r.fulfill({ status: 429, json: {} }), (r) => r.abort()]) {
			await page.route('**/polls/*/votes', answer)
			expectEqual(await v.open(), sentence(tr('All votes already cast will be lost for good.')), 'the number cannot be had')
			await page.unroute('**/polls/*/votes', answer)
			if (await status(poll) === 200 && answer.toString().includes('429')) await closeBy(() => pressHere(page, cancel))
		}
		await pressHere(page, confirm)
		await page.locator('[class*="toast"]', { hasText: tr('The poll was deleted.') }).first().waitFor()
		await until(() => new URL(page.url()).pathname.endsWith('/apps/himitsu/'), 'back in the list')
		expectEqual(await status(poll), 404, 'the poll after deleting it')
		await page.context().close()
	}

	const shared = await make('Geräte')
	await vote(shared, 'e2e-voter')
	await vote(shared, 'e2e-voter2')
	const look = async (device, scheme) => {
		const { page, where, reach, open, box, cancel, confirm } = await visit(shared, device, scheme)
		expectEqual(await open(), sentence(lost(2)), `${where}: text`)
		for (const [el, what] of [[cancel, 'Cancel'], [confirm, 'Delete']]) await reach(el, `dialog "${what}"`)
		await expectLayout(page, '.sv-confirm', `${where} dialog`)
		await expectScheme(page, '.sv-confirm', scheme, `${where} dialog`)
		const small = await targetFindings(page, '.modal-mask')
		expect(small.length === 0, `${where} dialog: a control is smaller than 44 px`, small)
		await shot(page, `${device}-${scheme}`)
		expect(Number(await box.locator('strong').evaluate((el) => getComputedStyle(el).fontWeight)) >= 600, `${where}: the number of votes does not stand out`)
		// a window lower than the dialog (and narrow)
		const low = 160
		await page.setViewportSize({ width: Math.min(page.viewportSize().width, 500), height: low })
		await page.waitForTimeout(300)
		expect(await box.evaluate((d) => d.scrollHeight > d.clientHeight + 1), `${where}: the dialog does not scroll in the low window`)
		let steps = 0
		for (const [el, what] of [[box.locator('.sv-dialog__title'), 'title'], [confirm, 'Delete'], [cancel, 'Cancel']]) steps += (await reach(el, `low window, dialog "${what}"`)).steps
		expect(steps > 0, `${where}: nothing had to be scrolled in the low window`)
		await shot(page, `${device}-${scheme}-low`)
		await pressHere(page, cancel)
		await box.waitFor({ state: 'detached' })
		await page.context().close()
	}
	// at most three pages at once
	const jobs = [words, ...DEVICES.map((d) => () => look(...d))]
	await Promise.all([0, 1, 2].map(async () => { for (let j = jobs.shift(); j; j = jobs.shift()) await j() }))
	expectEqual(await status(shared), 200, 'the poll nobody deleted')
}
