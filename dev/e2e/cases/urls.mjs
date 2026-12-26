// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case urls: Nextcloud serves the app under two forms, /apps/himitsu/… (pretty URLs) and /index.php/apps/himitsu/…
// (old bookmarks, shared links). Both open the list and a poll, keep their form while one moves around in the app
// (a card, the app's Back button, reload, a direct link), and a path the app does not know shows the list instead of
// an empty page. Laptop light with a mouse, phone dark with touch.

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { OUT, URL_BASE, expect, press, runLanguage, until } from '../lib/harness.mjs'

const RUN = Date.now().toString(36)

/** Waits until the Vue app has rendered its page (list or poll) and the loading state is gone. */
async function rendered(page) {
	await page.locator('#content-vue .sv-page').waitFor()
	await page.locator('.sv-page .sv-center, .sv-list[aria-hidden="true"]').first().waitFor({ state: 'detached' }).catch(() => {})
}

/** HIMITSU_E2E_SHOTS=1: a screenshot of the window, into <outputs>/urls-shots/. */
async function shot(page, base, name) {
	if (process.env.HIMITSU_E2E_SHOTS !== '1') return
	const dir = join(OUT, 'urls-shots')
	mkdirSync(dir, { recursive: true })
	const form = base.startsWith('/index.php') ? 'indexphp' : 'pretty'
	await page.screenshot({ path: join(dir, `${runLanguage()}-${page.e2eLabel}-${form}-${name}.png`) })
}

const pathOf = (page) => new URL(page.url()).pathname

async function walk(page, base, poll) {
	const where = `under ${base}`
	await page.goto(URL_BASE + base + '/')
	await rendered(page)
	const card = page.locator('.sv-vote-card', { hasText: poll.title })
	await card.waitFor()
	await shot(page, base, '1-list')
	await press(page, card)
	await page.locator('.sv-head__title', { hasText: poll.title }).waitFor()
	expect(pathOf(page) === `${base}/poll/${poll.id}`, `a card opens its poll ${where}`, pathOf(page))
	await shot(page, base, '2-poll')

	await page.reload()
	await rendered(page)
	await page.locator('.sv-page', { hasText: poll.title }).first().waitFor()
	expect(pathOf(page) === `${base}/poll/${poll.id}`, `reload keeps the poll ${where}`, pathOf(page))

	await press(page, page.locator('.sv-backbtn'))
	await until(async () => pathOf(page).replace(/\/$/, '') === base, `the app's Back button leads to the list ${where}`)
	await card.waitFor()

	await page.goto(URL_BASE + base + `/poll/${poll.id}`)
	await rendered(page)
	await page.locator('.sv-page', { hasText: poll.title }).first().waitFor()

	// a path the router does not know (the server serves only / and /poll/<n>, so the app's own navigation gets there)
	await page.evaluate((to) => { history.pushState({}, '', to); window.dispatchEvent(new PopStateEvent('popstate')) }, base + '/nowhere/1')
	await until(async () => pathOf(page).replace(/\/$/, '') === base, `an unknown path shows the list ${where}`)
	await card.waitFor()
	await shot(page, base, '3-unknown')
}

export async function urls(world) {
	const owner = 'e2e-owner'
	const poll = await world.poll(owner, { title: `E2E Adressen ${RUN}`, mode: 'simple_majority', options: ['Ja', 'Nein'] })

	// pretty URLs answer /apps/himitsu/ (401 or a redirect when anonymous) instead of a 404
	const pretty = (await fetch(URL_BASE + '/apps/himitsu/', { redirect: 'manual' })).status !== 404
	const bases = ['/index.php/apps/himitsu', ...(pretty ? ['/apps/himitsu'] : [])]

	const laptop = await world.page(owner, 'laptop', 'light')
	const phone = await world.page('e2e-voter', 'phone', 'dark')
	for (const base of bases) {
		await walk(laptop, base, poll)
		await walk(phone, base, poll)
	}
}
