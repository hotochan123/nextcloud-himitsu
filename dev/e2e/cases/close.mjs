// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case close: the creator (tablet, touch, dark) closes a poll with hidden results through its dialog
// ("Abbrechen" first), sees the results, finds it under "Abgeschlossen", exports the CSV (checked cell by cell,
// also for a consent poll) and deletes it; the voter (phone) sees the closed poll's results.

import { API, api, expect, expectEqual, csvRows, downloadBytes, openApp, press, request, tr, until } from '../lib/harness.mjs'

const RUN = Date.now().toString(36)
const opt = (poll, text) => poll.options.find((o) => o.text === text).id

async function exportCsv(page, id) {
	const link = page.getByRole('link', { name: tr('Export result as CSV') })
	const [download] = await Promise.all([page.waitForEvent('download'), press(page, link)])
	expectEqual(download.suggestedFilename(), tr('poll-%s.csv', [id]), 'file name of the CSV')
	const bytes = await downloadBytes(download)
	expect(bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf, 'CSV starts with a UTF-8 BOM')
	return csvRows(bytes.toString('utf8'))
}

export async function close(world) {
	const owner = 'e2e-owner'
	const poll = await world.poll(owner, { title: `E2E Schließen ${RUN}`, mode: 'simple_majority', options: ['Ja', 'Nein', 'Enthaltung'], hideResults: true })
	await api(owner, 'POST', `/polls/${poll.id}/vote`, { payload: { optionId: opt(poll, 'Ja') } })
	await api('e2e-voter', 'POST', `/polls/${poll.id}/vote`, { payload: { optionId: opt(poll, 'Nein') } })

	const page = await world.page(owner, 'tablet', 'dark')
	await openApp(page, '/poll/' + poll.id)
	await page.locator('.sv-notice', { hasText: tr('Results hidden') }).waitFor()
	const closeBtn = page.getByRole('button', { name: tr('Close poll') })
	await press(page, closeBtn)
	const modal = page.locator('.sv-confirm')
	await modal.waitFor()
	await press(page, modal.getByRole('button', { name: tr('Cancel') }))
	await modal.waitFor({ state: 'detached' })
	expectEqual((await api(owner, 'GET', '/polls/' + poll.id)).status, 'open', '"Abbrechen" closed the poll')

	await press(page, closeBtn)
	await modal.waitFor()
	await press(page, modal.getByRole('button', { name: tr('Close'), exact: true }))
	await modal.waitFor({ state: 'detached' })
	await page.locator('.sv-head .sv-chip', { hasText: tr('Closed') }).waitFor()
	await page.locator('.sv-status-line', { hasText: tr('The poll is closed.') }).waitFor()
	expect(await page.locator('.vote-form').count() === 0, 'a ballot after closing')
	expect(await closeBtn.count() === 0, '"Abstimmung schließen" after closing')
	expectEqual((await api(owner, 'GET', '/polls/' + poll.id)).status, 'closed', 'API status after closing')
	const shown = (await page.locator('.results-view').innerText()).replace(/\s+/g, ' ')
	expect(shown.includes('2 / 2'), 'turnout after closing', shown)

	// CSV of the closed poll
	const rows = await exportCsv(page, poll.id)
	expectEqual(rows[0], [tr('Title'), poll.title], 'CSV title row')
	expectEqual(rows[1], [tr('Mode'), 'simple_majority'], 'CSV mode row')
	expectEqual(rows[2], [tr('Turnout'), tr('%1$s of %2$s (%3$s %%)', [2, 2, 100])], 'CSV turnout row')
	const at = rows.findIndex((r) => r[0] === tr('Option'))
	expectEqual(rows[at], [tr('Option'), tr('Votes')], 'CSV header of the counts')
	expectEqual(rows.slice(at + 1, at + 4), [['Ja', '1'], ['Nein', '1'], ['Enthaltung', '0']], 'CSV counts')

	// the voter on a phone sees the results of the closed poll
	const voter = await world.page('e2e-voter', 'phone', 'light')
	await openApp(voter, '/poll/' + poll.id)
	await voter.locator('.results-view').waitFor()
	expect((await voter.locator('.results-view').innerText()).includes('2 / 2'), 'voter sees the turnout after closing')

	// a consent poll: the CSV columns of that mode
	const k = await world.poll(owner, { title: `E2E Konsent-CSV ${RUN}`, mode: 'consent', options: ['Plan A', 'Plan B'] })
	await api(owner, 'POST', `/polls/${k.id}/vote`, { payload: { consent: { [opt(k, 'Plan A')]: 'yes', [opt(k, 'Plan B')]: 'objection' } } })
	await api('e2e-voter', 'POST', `/polls/${k.id}/vote`, { payload: { consent: { [opt(k, 'Plan A')]: 'reservation', [opt(k, 'Plan B')]: 'yes' } } })
	await api(owner, 'POST', `/polls/${k.id}/close`)
	await openApp(page, '/poll/' + k.id)
	const krows = await exportCsv(page, k.id)
	const kat = krows.findIndex((r) => r[0] === tr('Option'))
	expectEqual(krows.slice(kat, kat + 3), [[tr('Option'), tr('Agree'), tr('Concerns'), tr('Objection'), tr('passed')], ['Plan A', '1', '1', '0', tr('yes')], ['Plan B', '1', '0', '1', tr('no')]], 'CSV of the consent poll')

	// the list: both under "Abgeschlossen", folded, with its counter
	await openApp(page, '/')
	const closed = page.locator('details.sv-collapse')
	await closed.waitFor()
	expect(!(await closed.evaluate((d) => d.open)), '"Abgeschlossen" is open by default')
	await press(page, closed.locator('summary'))
	await until(() => closed.evaluate((d) => d.open), '"Abgeschlossen" opens')
	const titles = (await closed.locator('.sv-vc-title').allInnerTexts()).map((s) => s.trim())
	expect(titles.includes(poll.title) && titles.includes(k.title), 'closed polls under "Abgeschlossen"', titles)
	expectEqual(Number((await closed.locator('.sv-chip--count').innerText()).trim()), titles.length, 'counter of "Abgeschlossen"')
	expect(!(await page.locator('.sv-section:not(.sv-collapse)').innerText()).includes(poll.title), 'closed poll still under "Offen"')
	await press(page, closed.locator('summary'))

	// delete: dialog, back in the list, gone, 404
	await openApp(page, '/poll/' + poll.id)
	await press(page, page.getByRole('button', { name: tr('Delete poll') }))
	await modal.waitFor()
	await press(page, modal.getByRole('button', { name: tr('Send result and delete') }))
	await page.waitForURL((u) => /\/apps\/himitsu\/?$/.test(u.pathname))
	await page.locator('#content-vue .sv-header').waitFor()
	await until(async () => !(await page.locator('.sv-page').innerText()).includes(poll.title), 'deleted poll gone from the list')
	expectEqual((await request(owner, 'GET', `${API}/polls/${poll.id}`)).status, 404, 'API after deleting')
}
