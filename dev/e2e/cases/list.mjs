// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case list: the poll list as creator (sections, chips, filters, search, a card opens its poll), as voter
// ("Offen für dich", then "Abgestimmt" after a vote) and as outsider (sees none of the run's polls). Laptop
// for the creator, a tablet with touch for the voter.

import { api, expect, expectEqual, openApp, press, tr, until } from '../lib/harness.mjs'
import { modeLabel } from '../lib/flows.mjs'

const RUN = Date.now().toString(36)

const cardTitles = async (page) => (await page.locator('.sv-section:not(.sv-collapse) .sv-vote-card .sv-vc-title').allInnerTexts()).map((s) => s.trim())

export async function list(world) {
	const owner = 'e2e-owner'
	const a = await world.poll(owner, { title: `E2E Liste Alpha ${RUN}`, mode: 'simple_majority', options: ['Ja', 'Nein'] })
	const b = await world.poll(owner, { title: `E2E Liste Beta ${RUN}`, mode: 'consent', options: ['Ja', 'Nein'] })
	const c = await world.poll('e2e-voter', { title: `E2E Liste Gamma ${RUN}`, mode: 'resistance', options: ['Ja', 'Nein'] })
	// the creator has voted in b already: "Offen für dich" (open and not voted yet) leaves it out
	await api(owner, 'POST', `/polls/${b.id}/vote`, { payload: { consent: Object.fromEntries(b.options.map((o) => [o.id, 'yes'])) } })

	const page = await world.page(owner, 'laptop', 'light')
	await openApp(page, '/')
	const titles = await until(async () => { const t = await cardTitles(page); return [a, b, c].every((p) => t.includes(p.title)) && t }, 'the three polls in "Offen"')
	const count = Number((await page.locator('.sv-section:not(.sv-collapse) .sv-chip--count').innerText()).trim())
	expectEqual(count, titles.length, 'counter of "Offen" = cards')
	const cardA = page.locator('.sv-vote-card', { hasText: a.title })
	expect((await cardA.innerText()).includes(modeLabel('simple_majority')), 'card shows its mode', await cardA.innerText())
	expect((await cardA.innerText()).includes(tr('By you')), 'own card shows "Von dir"', await cardA.innerText())
	expect((await page.locator('.sv-vote-card', { hasText: c.title }).innerText()).includes(tr('Open for you')), 'card of another creator shows "Offen für dich"')

	await press(page, page.getByRole('button', { name: tr('By you') }))
	await until(async () => { const t = await cardTitles(page); return t.includes(a.title) && t.includes(b.title) && !t.includes(c.title) }, 'filter "Von dir" shows only own polls')
	await press(page, page.getByRole('button', { name: tr('Open for you') }))
	await until(async () => { const t = await cardTitles(page); return t.includes(a.title) && t.includes(c.title) && !t.includes(b.title) }, 'filter "Offen für dich" leaves out the poll voted in')
	await press(page, page.getByRole('button', { name: tr('All'), exact: true }))
	await page.getByRole('textbox', { name: tr('Search polls') }).fill(`Beta ${RUN}`)
	await until(async () => { const t = await cardTitles(page); return t.length === 1 && t[0] === b.title }, 'search finds exactly one poll')
	await press(page, page.locator('.sv-vote-card', { hasText: b.title }))
	await page.waitForURL((u) => u.pathname.endsWith('/poll/' + b.id))
	await page.locator('.sv-head__title', { hasText: b.title }).waitFor()
	// the router: "Alle Abstimmungen" leads back to the list, the browser's back and forward buttons move between
	// list and poll, and a reload of /poll/<id> opens the poll directly
	const atList = (u) => /\/apps\/himitsu\/?$/.test(u.pathname)
	await press(page, page.locator('.sv-backbtn'))
	await page.waitForURL(atList)
	await page.locator('.sv-vote-card', { hasText: b.title }).waitFor()
	await page.goBack()
	await page.waitForURL((u) => u.pathname.endsWith('/poll/' + b.id))
	await page.locator('.sv-head__title', { hasText: b.title }).waitFor()
	await page.reload()
	await page.locator('.sv-head__title', { hasText: b.title }).waitFor()
	await page.goBack()
	await page.waitForURL(atList)
	await page.locator('.sv-vote-card', { hasText: b.title }).waitFor()

	// the voter on a tablet: "Offen für dich" on another's poll; after a vote "Abgestimmt"
	const voter = await world.page('e2e-voter', 'tablet', 'light')
	await openApp(voter, '/')
	const card = voter.locator('.sv-vote-card', { hasText: a.title })
	await until(async () => (await card.innerText()).includes(tr('Open for you')), 'voter sees "Offen für dich"')
	await api('e2e-voter', 'POST', `/polls/${a.id}/vote`, { payload: { optionId: a.options[0].id } })
	await openApp(voter, '/')
	await until(async () => { const t = await card.innerText(); return t.includes(tr('Voted')) && !t.includes(tr('Open for you')) }, 'after the vote the card shows "Abgestimmt"')

	// the outsider sees none of them
	const outsider = await world.page('e2e-outsider', 'laptop', 'light')
	await openApp(outsider, '/')
	const text = await outsider.locator('.sv-page').innerText()
	expect(![a, b, c].some((p) => text.includes(p.title)), 'outsider sees a poll of e2e-team')
	const listed = (await api('e2e-outsider', 'GET', '/polls')).map((p) => p.id)
	expect(![a, b, c].some((p) => listed.includes(p.id)), 'outsider API list has a poll of e2e-team', listed)
}
