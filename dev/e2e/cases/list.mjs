// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case list: the poll list as creator (sections, chips, filters, search, a card opens its poll), as voter
// ("Offen für dich", then "Abgestimmt" after a vote) and as outsider (sees none of the run's polls). Laptop
// for the creator, a tablet with touch for the voter. A search that finds only closed polls unfolds them at once and
// leaves the remembered fold alone (phone, dark); Himitsu's symbol in the notification list is the black one, which
// Nextcloud inverts in dark mode.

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

	// a search that finds only closed polls
	const done = await world.poll(owner, { title: `E2E Liste Vorbei ${RUN}`, mode: 'simple_majority', options: ['Ja', 'Nein'] })
	await api(owner, 'POST', `/polls/${done.id}/close`)
	const phone = await world.page('e2e-voter', 'phone', 'dark')
	await openApp(phone, '/')
	const closed = phone.locator('details.sv-collapse')
	const search = phone.getByRole('textbox', { name: tr('Search polls') })
	const isOpen = () => closed.evaluate((d) => d.open)
	const doneCard = closed.locator('.sv-vote-card', { hasText: done.title })
	await closed.waitFor()
	expect(!await isOpen(), '"Closed polls" is unfolded at the start')
	await search.fill(`vorbei ${RUN}`)
	await doneCard.waitFor()
	const box = await doneCard.boundingBox()
	expect(box.y > 0 && box.y + box.height <= 844, 'the closed match is not in view at once', box)
	expect(!(await phone.locator('.sv-page').innerText()).includes(tr('No open polls.')), 'the search still says "No open polls."')
	expectEqual(await phone.locator('.sv-section:not(.sv-collapse)').count(), 0, 'a section "Open" without a match')
	// folding it by hand holds until the search changes
	await press(phone, closed.locator('summary'))
	await until(async () => !(await isOpen()), 'folded by hand during the search')
	await phone.waitForTimeout(300)
	expect(!await isOpen(), 'the section unfolds again by itself')
	await search.fill(`Vorbei ${RUN}`)
	await doneCard.waitFor()
	// a match among the open polls: "Open" is back, the closed ones are folded as before
	await search.fill('Liste')
	await phone.locator('.sv-section:not(.sv-collapse) .sv-vote-card', { hasText: a.title }).waitFor()
	expect(!await isOpen(), 'a search with open matches unfolds "Closed polls"')
	await search.fill(`gibt es nicht ${RUN}`)
	await phone.getByText(tr('No matching polls.'), { exact: true }).waitFor()
	await search.fill('')
	await phone.locator('.sv-section:not(.sv-collapse) .sv-vote-card').first().waitFor()
	expect(!await isOpen(), 'the section stays unfolded after the search')
	await openApp(phone, '/')
	await closed.waitFor()
	expect(!await isOpen(), 'the search was remembered as a wish to unfold "Closed polls"')
	await press(phone, closed.locator('summary'))
	await doneCard.waitFor()
	await openApp(phone, '/')
	await closed.waitFor()
	expect(await isOpen(), 'unfolding by hand is no longer remembered')

	// the notification of a new poll, light and dark
	for (const scheme of ['light', 'dark']) {
		const bell = await world.page('e2e-voter', 'laptop', scheme, `bell-${scheme}`)
		await openApp(bell, '/')
		await bell.locator('#header .notifications button, #header #notifications button').first().click()
		const icon = bell.locator('.notification', { hasText: a.title }).locator('img.notification-icon')
		await icon.waitFor()
		const look = await icon.evaluate((i) => ({ src: i.src, loaded: i.naturalWidth > 0, filter: getComputedStyle(i).filter }))
		expect(look.src.includes('/himitsu/img/app-dark.svg') && look.loaded, `bell ${scheme}: not the black symbol`, look)
		expectEqual(look.filter, scheme === 'dark' ? 'invert(1)' : 'none', `bell ${scheme}: Nextcloud's filter`)
	}

	// the outsider sees none of them
	const outsider = await world.page('e2e-outsider', 'laptop', 'light')
	await openApp(outsider, '/')
	const text = await outsider.locator('.sv-page').innerText()
	expect(![a, b, c].some((p) => text.includes(p.title)), 'outsider sees a poll of e2e-team')
	const listed = (await api('e2e-outsider', 'GET', '/polls')).map((p) => p.id)
	expect(![a, b, c].some((p) => listed.includes(p.id)), 'outsider API list has a poll of e2e-team', listed)
}
