// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case wizard: the creator builds one poll per mode in the three-step wizard (laptop, light); each lands in the
// list, and the API confirms mode, options and the extras set in step 1.

import { api, expect, expectEqual, idsByTitle } from '../lib/harness.mjs'
import { OPTIONS, openWizard, wizardStep1, wizardStep2, wizardStep3 } from '../lib/flows.mjs'

const RUN = Date.now().toString(36)
export const WIZARD_POLLS = [
	{ mode: 'simple_majority' },
	{ mode: 'absolute_majority', quorum: 50 },
	{ mode: 'two_thirds_majority', hideResults: true },
	{ mode: 'multiple_choice', maxSelections: 2 },
	{ mode: 'resistance', threshold: 5 },
	{ mode: 'consent' },
	{ mode: 'ranked_choice' },
]

export async function wizard(world) {
	const owner = 'e2e-owner'
	const page = await world.page(owner, 'laptop', 'light')
	for (const p of WIZARD_POLLS) {
		const title = `E2E Assistent ${p.mode} ${RUN}`
		const wiz = await openWizard(page)
		await wizardStep1(page, wiz, { title, ...p })
		await wizardStep2(page, wiz)
		await wizardStep3(page, wiz, p.mode)
		await page.locator('.sv-vote-card', { hasText: title }).waitFor()
		const id = (await idsByTitle(owner))[title]
		expect(id, `${title} not in the API list`)
		world.track(owner, id)
		const got = await api(owner, 'GET', '/polls/' + id)
		expectEqual(got.mode, p.mode, `${p.mode}: mode`)
		expectEqual(got.options.map((o) => o.text), OPTIONS, `${p.mode}: options`)
		expectEqual(got.status, 'open', `${p.mode}: status`)
		expectEqual(!!got.hideResults, !!p.hideResults, `${p.mode}: hideResults`)
		expectEqual(got.maxSelections || 0, p.maxSelections || 0, `${p.mode}: maxSelections`)
		expectEqual(got.quorumPercent || 0, p.quorum || 0, `${p.mode}: quorumPercent`)
		if (p.threshold !== undefined) expectEqual(got.thresholdPercent, p.threshold * 10, `${p.mode}: thresholdPercent`)
		expectEqual(got.isOwner, true, `${p.mode}: isOwner`)
	}
}
