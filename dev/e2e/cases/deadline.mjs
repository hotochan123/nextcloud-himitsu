// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case deadline: a poll reaches its deadline while its pages are open, without the background job.
// The voter's phone (dark) has the confirm dialog open, the creator's laptop (light) the close dialog: both turn to
// "Closed" with the results by themselves. A tablet whose clock is slow keeps its ballot and sends the vote: refused, then
// it shows the results too. A poll list left open (search typed) moves the poll to "Closed polls" without a flicker. Both voters read that their vote was not cast, the creator (voted) does not. Afterwards the list has the poll under "Closed polls".

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { OUT, api, expect, expectEqual, openApp, press, runLanguage, sleep, tr } from '../lib/harness.mjs'
import { expectNoResultYet } from '../lib/flows.mjs'

const RUN = Date.now().toString(36)

/** HIMITSU_E2E_SHOTS=1: a screenshot of the window, into <outputs>/deadline-shots/. */
async function shot(page, name) {
	if (process.env.HIMITSU_E2E_SHOTS !== '1') return
	const dir = join(OUT, 'deadline-shots')
	mkdirSync(dir, { recursive: true })
	await page.screenshot({ path: join(dir, `${runLanguage()}-${page.e2eLabel}-${name}.png`) })
}

async function expectClosed(page, what, notCast) {
	await page.locator('.sv-head .sv-chip', { hasText: tr('Closed') }).waitFor()
	await page.locator('.results-view').waitFor()
	expectEqual(await page.locator('.vote-form, .sv-backdrop').count(), 0, `${what}: a ballot or its dialog is still there`)
	expectEqual(await page.locator('.sv-until-end').count(), 0, `${what}: the notice on open results is still there`)
	expectEqual(await page.getByRole('button', { name: tr('Close poll') }).count(), 0, `${what}: "Close poll" is still there`)
	expect((await page.locator('.results-view').innerText()).includes(tr('{count} of {total}', { count: 1, total: 3 })), `${what}: the turnout has the one vote in time`)
	expectEqual(await page.locator('.sv-notcast', { hasText: tr('Your vote was not cast') }).count(), notCast ? 1 : 0, `${what}: the note about the vote that was not cast`)
}

async function openConfirm(page) {
	await press(page, page.locator('.vote-form').getByText('Kantine im Neubau', { exact: true }))
	await press(page, page.locator('.vote-form .sv-submit'))
	await page.locator('.sv-backdrop').waitFor()
}

export async function deadline(world) {
	const owner = 'e2e-owner'
	const voter = await world.page('e2e-voter', 'phone', 'dark')
	const creator = await world.page(owner, 'laptop', 'light')
	const slow = await world.page('e2e-voter2', 'tablet', 'light')
	const list = await world.page(owner, 'laptop', 'dark', 'list')
	await slow.addInitScript(() => { const now = Date.now; Date.now = () => now() - 3600000 })

	const closesAt = Math.floor(Date.now() / 1000) + 40
	const poll = await world.poll(owner, { title: `E2E Frist ${RUN}`, mode: 'simple_majority', options: ['Kantine im Neubau', 'Kantine im Altbau'], closesAt })
	await api(owner, 'POST', `/polls/${poll.id}/vote`, { payload: { optionId: poll.options[0].id } })
	await Promise.all([voter, creator, slow].map((p) => openApp(p, '/poll/' + poll.id)))
	await openApp(list, '/')
	const search = list.getByRole('textbox', { name: tr('Search polls') })
	await search.fill(RUN)
	await list.locator('.sv-section:not(.sv-collapse) .sv-vote-card', { hasText: poll.title }).waitFor()
	// a full reload would show the skeleton cards for a moment
	await list.evaluate(() => new MutationObserver(() => { if (document.querySelector('.sv-sk')) window.e2eFlicker = true }).observe(document.querySelector('.sv-page'), { childList: true, subtree: true }))
	await expectNoResultYet(voter, false, 'voter before the deadline')
	await expectNoResultYet(creator, true, 'creator before the deadline')
	await openConfirm(voter)
	await openConfirm(slow)
	await press(creator, creator.getByRole('button', { name: tr('Close poll') }))
	await creator.locator('.sv-confirm').waitFor()
	await shot(voter, '1-before')
	await shot(creator, '1-before')
	expect(Date.now() < closesAt * 1000, 'the pages were ready before the deadline')

	await sleep(closesAt * 1000 - Date.now() + 500)
	await expectClosed(voter, 'voter', true)
	await expectClosed(creator, 'creator', false)
	await creator.locator('.sv-confirm').waitFor({ state: 'detached' })
	await list.locator('details.sv-collapse .sv-vote-card', { hasText: poll.title }).locator('.sv-chip', { hasText: new RegExp(tr('Closed on {date}', { date: '' }).trim()) }).waitFor()
	expectEqual(await list.locator('.sv-section:not(.sv-collapse)').count(), 0, 'the open list: a section "Open" without a match')
	expectEqual(await search.inputValue(), RUN, 'the open list: the search typed before')
	expect(await search.evaluate((el) => el === document.activeElement), 'the open list: the search field lost the focus')
	expect(!await list.evaluate(() => window.e2eFlicker), 'the open list flickered')
	await shot(list, '2-after')
	await shot(voter, '2-after')
	await shot(creator, '2-after')

	// the slow clock still shows the ballot; the server refuses the vote
	expect(await slow.locator('.sv-backdrop').count() === 1, 'the page with the slow clock still has its dialog')
	await press(slow, slow.locator('.sv-dialog__actions button').last())
	await slow.locator('[role="alert"], .toastify', { hasText: tr('The poll is already closed') }).first().waitFor()
	await expectClosed(slow, 'late vote', true)
	await shot(slow, '2-refused')
	expectEqual((await api(owner, 'GET', `/polls/${poll.id}/results`)).turnout.voted, 1, 'stored votes')

	await openApp(creator, '/')
	const closed = creator.locator('details.sv-collapse')
	await press(creator, closed.locator('summary'))
	await closed.locator('.sv-vote-card', { hasText: poll.title }).waitFor()
	expect(!(await creator.locator('.sv-section:not(.sv-collapse)').innerText()).includes(poll.title), 'the poll is still under "Open"')
	await shot(creator, '3-list')
}
