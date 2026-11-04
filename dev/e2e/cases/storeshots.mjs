// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case storeshots (only with HIMITSU_E2E_ONLY=storeshots, never in the normal run): the App Store pictures.
// Creates a few polls with neutral example texts as the throwaway e2e accounts and takes, on a laptop
// (1366×768), light and dark: the poll list, the preview step of the wizard, a ranked-choice ballot and the
// results. The PNGs land in <outputs>/store/<lang>/ (outputs: the folder run.sh names on stderr); copy the
// English ones to docs/screenshots/ (docs/RELEASE.md).

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { OUT, api, runLanguage, openApp } from '../lib/harness.mjs'
import { openWizard, wizardStep1, wizardStep2, wizardStep3 } from '../lib/flows.mjs'

const SHOTS = [['01-list', 'list'], ['02-create', 'create'], ['03-ballot', 'ballot'], ['04-results', 'results']]

export async function storeshots(world) {
	const dir = join(OUT, 'store', runLanguage())
	mkdirSync(dir, { recursive: true })
	const owner = 'e2e-owner'
	const voter = 'e2e-voter'
	const day = 24 * 3600
	const now = Math.floor(Date.now() / 1000)

	const lunch = await world.poll(voter, { title: 'Team lunch on Friday', mode: 'simple_majority', options: ['Pizza place', 'Thai kitchen', 'Picnic in the park'], closesAt: now + 2 * day })
	const tools = await world.poll(owner, { title: 'Which tools should we pay for next year?', mode: 'multiple_choice', maxSelections: 2, options: ['Design software', 'Online whiteboard', 'Video conferencing', 'Password manager'], closesAt: now + 6 * day })
	await world.poll(owner, { title: 'Adopt the new travel policy', mode: 'consent', options: ['New travel policy'], closesAt: now + 10 * day })
	const offsite = await world.poll(owner, { title: 'Where should the team offsite take place?', mode: 'ranked_choice', options: ['Seaside', 'Mountain hut', 'City hotel', 'Countryside farm'] })
	const ids = offsite.options.map((o) => o.id)
	await api(voter, 'POST', `/polls/${offsite.id}/vote`, { payload: { ranking: [ids[1], ids[0], ids[3], ids[2]] } })
	await api(owner, 'POST', `/polls/${offsite.id}/vote`, { payload: { ranking: [ids[1], ids[3], ids[0], ids[2]] } })
	await api(owner, 'POST', `/polls/${offsite.id}/close`)
	const ballot = await world.poll(voter, { title: 'Order of next quarter\'s projects', mode: 'ranked_choice', options: ['Customer portal', 'Mobile app', 'Internal wiki', 'Reporting dashboard'] })
	await api(voter, 'POST', `/polls/${lunch.id}/vote`, { payload: { optionId: lunch.options[0].id } })
	void tools

	for (const scheme of ['light', 'dark']) {
		const page = await world.page(owner, 'laptop', scheme, `store-${scheme}`)
		const shot = async (name) => {
			await page.mouse.move(0, 0)
			await page.waitForTimeout(400)
			await page.screenshot({ path: join(dir, `${name}-${scheme}.png`) })
		}
		await openApp(page, '/')
		await page.locator('.sv-vote-card').first().waitFor()
		await shot(SHOTS[0][0])

		const wiz = await openWizard(page)
		await wizardStep1(page, wiz, { title: 'Next team event', mode: 'ranked_choice' })
		await wizardStep2(page, wiz, ['Escape room', 'Cooking class', 'Bowling'])
		await wizardStep3(page, wiz, 'ranked_choice', ['Escape room', 'Cooking class', 'Bowling'], false)
		await shot(SHOTS[1][0])
		await page.keyboard.press('Escape')
		await wiz.waitFor({ state: 'detached' })

		await openApp(page, '/poll/' + ballot.id)
		await page.locator('.vote-form').waitFor()
		await shot(SHOTS[2][0])

		await openApp(page, '/poll/' + offsite.id)
		await page.locator('.results-view').waitFor()
		await shot(SHOTS[3][0])
		await page.context().close()
	}
}
