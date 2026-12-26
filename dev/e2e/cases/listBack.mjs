// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case listBack: whoever goes back from a poll to a list longer than the window finds it as it was left: parts shown
// with "Show N more", "Closed polls" unfolded, search, filter, scroll position, and the focus on the poll opened. By the
// app's own link and by the browser's back button, also when the poll is gone or the list loads only at the second try. A
// reload starts anew. The search has a clear button. A resistance ballot names its limit. Laptop, phone, tablet; only
// wheel and swipe.

import { api, expect, expectEqual, expectLayout, openApp, press, runLanguage, tr, until } from '../lib/harness.mjs'
import { start } from '../lib/human.mjs'

const RUN = Date.now().toString(36)
const OWNER = 'e2e-owner'

/** The list as it stands: scroll position, cards, the poll with the focus, whether "Closed polls" is unfolded. */
const state = (page) => page.evaluate(() => ({
	top: document.querySelector('main.app-content').scrollTop,
	cards: document.querySelectorAll('a.sv-vote-card').length,
	focus: document.activeElement.dataset.poll ?? document.activeElement.tagName,
	unfolded: document.querySelector('details.sv-collapse')?.open ?? null,
}))

export async function listBack(world) {
	const one = (title, extra) => world.poll(OWNER, { title: `E2E Rückweg ${title} ${RUN}`, mode: 'simple_majority', options: ['Ja', 'Nein'], ...extra })
	for (let i = 1; i <= 6; i++) {
		const done = await one(`Geschlossen ${i}`)
		await api(OWNER, 'POST', `/polls/${done.id}/close`)
	}
	for (let i = 1; i <= 8; i++) await one(`Offen ${i}`)
	const limits = [
		await one('Grenze 2.5', { mode: 'resistance', thresholdPercent: 25 }),
		await one('Grenze 3', { mode: 'resistance', thresholdPercent: 30 }),
	]
	const gone = await one('Gelöscht')

	await Promise.all([['laptop', 'light'], ['phone', 'dark'], ['tablet', 'light']].map(async ([device, scheme]) => {
		const on = `${device} ${scheme}`
		const page = await world.page(OWNER, device, scheme)
		const h = await start(page, { touch: page.e2eTouch })
		const reach = async (locator, what) => {
			const r = await h.reach(locator)
			expect(r.ok, `${on}: ${what} not reachable by wheel or swipe`, r)
			return locator
		}
		const cards = page.locator('a.sv-vote-card')
		const search = page.getByRole('textbox', { name: tr('Search polls') })
		const clear = page.getByRole('button', { name: tr('Clear search') })
		const open = async (card) => {
			await reach(card, 'the card')
			const before = await state(page)
			await press(page, card)
			await page.locator('.sv-head__title').waitFor()
			return { ...before, focus: await card.getAttribute('data-poll').catch(() => null) ?? new URL(page.url()).pathname.split('/').pop() }
		}
		const link = async () => press(page, await reach(page.locator('.sv-backbtn'), '"All polls"'))
		const expectSame = async (before, what) => {
			await cards.first().waitFor()
			await until(async () => (await state(page)).focus === before.focus, `${on}, ${what}: focus on the poll opened`, 5000, 50)
			const after = await state(page)
			expect(Math.abs(after.top - before.top) <= 2, `${on}, ${what}: scroll position`, [before.top, after.top])
			expectEqual({ ...after, top: 0 }, { ...before, top: 0 }, `${on}, ${what}: the list`)
		}

		// more shown, "Closed polls" unfolded, far down
		await openApp(page, '/')
		await cards.first().waitFor()
		const first = await state(page)
		await press(page, await reach(page.locator('.sv-more:not(.sv-more--closed) button').first(), '"Show more"'))
		await until(async () => (await state(page)).cards > first.cards, `${on}: more cards`)
		if (!first.unfolded) await press(page, await reach(page.locator('details.sv-collapse summary'), '"Closed polls"'))
		const done = page.locator('details.sv-collapse a.sv-vote-card', { hasText: `Geschlossen 3 ${RUN}` })
		let before = await open(done)
		expect(before.top > 200 && before.unfolded, `${on}: the list is not scrolled far enough for the check`, before)
		await link()
		await expectSame(before, 'back by the link')
		before = await open(done)
		await page.goBack()
		await expectSame(before, 'back by the browser')

		// the list loads only at the second try
		if (device === 'laptop') {
			before = await open(done)
			await page.route('**/api/1.0/polls', (r) => r.fulfill({ status: 500, json: {} }))
			await link()
			const retry = page.getByRole('button', { name: tr('Try again') })
			await retry.waitFor()
			// by keyboard: a second failure, then success
			await retry.focus()
			const failedAgain = page.waitForResponse('**/api/1.0/polls')
			await page.keyboard.press('Enter')
			await failedAgain
			await until(async () => (await retry.getAttribute('aria-busy')) === null, `${on}: the second failure is said`)
			await page.unroute('**/api/1.0/polls')
			await page.keyboard.press('Enter')
			await expectSame(before, 'back after "Try again"')
			await page.keyboard.press('Tab')
			const next = await page.evaluate((id) => {
				const card = document.querySelector(`[data-poll="${id}"]`)
				return Boolean(card.compareDocumentPosition(document.activeElement) & Node.DOCUMENT_POSITION_FOLLOWING)
			}, before.focus)
			const after = await state(page)
			expect(next && after.top >= before.top - 2, `${on}: Tab after "Try again" does not go on below the poll`, [before, after])
			// the poll is gone meanwhile
			await search.fill(`Gelöscht ${RUN}`)
			await open(cards.first())
			await api(OWNER, 'DELETE', '/polls/' + gone.id)
			await link()
			await page.getByText(tr('No matching polls.'), { exact: true }).waitFor()
			await until(() => page.evaluate(() => document.activeElement.matches('h2.sv-t-page')), `${on}: focus on the title when the poll is gone`)
			await search.fill('')
		}

		// search and filter; the clear button in a scrolled list
		await press(page, page.getByRole('button', { name: tr('By you') }))
		await openApp(page, '/') // a reload: nothing of it is left
		await cards.first().waitFor()
		expectEqual([await search.inputValue(), await clear.count(), (await state(page)).top], ['', 0, 0], `${on}: the list after a reload`)
		expectEqual(await page.locator('.sv-seg--filter [aria-pressed="true"]').innerText(), tr('All'), `${on}: the filter after a reload`)
		expectEqual((await page.locator('.sv-section:not(.sv-collapse) a.sv-vote-card').count()), 8, `${on}: open cards after a reload`)
		await press(page, page.getByRole('button', { name: tr('By you') }))
		const height = (await search.boundingBox()).height
		await press(page, search)
		await page.keyboard.type('Rückweg')
		await clear.waitFor()
		await expectLayout(page, '.sv-page', 'list with a search')
		const [x, field] = [await clear.boundingBox(), await search.boundingBox()]
		expect(x.width >= 43.5 && x.height >= 43.5, `${on}: the clear button is small`, x)
		expect(x.x >= field.x && x.x + x.width <= field.x + field.width + 0.5 && Math.abs(x.y + x.height / 2 - field.y - field.height / 2) <= 1, `${on}: the clear button does not stand in the middle of the field's end`, [x, field])
		expect(await search.evaluate((el) => parseFloat(getComputedStyle(el).paddingRight)) >= x.width, `${on}: typed text runs under the clear button`)
		expectEqual(field.height, height, `${on}: height of the search field`)
		const hit = page.locator('a.sv-vote-card', { hasText: `Offen 2 ${RUN}` })
		before = await open(hit)
		await link()
		await expectSame(before, 'back to a search')
		expectEqual([await search.inputValue(), await page.locator('.sv-seg--filter [aria-pressed="true"]').innerText()], ['Rückweg', tr('By you')], `${on}: search and filter after the way back`)
		const still = await h.reach(clear)
		expect(still.ok && still.steps === 0, `${on}: the clear button is not in view over a scrolled list`, still)
		await press(page, clear)
		await until(async () => (await search.inputValue()) === '' && (await clear.count()) === 0, `${on}: the search is empty`)
		expectEqual(await search.evaluate((el) => el === document.activeElement), true, `${on}: the focus is in the search field after clearing`)
		await until(async () => (await page.locator('.sv-section:not(.sv-collapse) a.sv-vote-card').count()) === 8, `${on}: the first cards again`)

		// the ballot says up to which average an option can win
		for (const [i, limit] of [[0, 2.5], [1, 3]]) {
			await openApp(page, '/poll/' + limits[i].id)
			const shown = String(limit).replace('.', runLanguage() === 'en' ? '.' : ',')
			expectEqual((await page.locator('.vote-form .sv-mode-note .sv-limit-rule').innerText()).trim(),
				tr('The option with the lowest average wins if it is not above {threshold}.', { threshold: shown }), `${on}: limit on the ballot`)
		}
	}))
}
