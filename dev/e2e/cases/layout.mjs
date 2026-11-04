// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case layout: on a laptop, a tablet and a phone, light and dark, the list, the three wizard steps, a ballot of
// every kind (with its confirm dialog once), the results and the admin page: nothing runs past the screen
// sideways and the background follows the colour scheme. The options include one long word, as German
// option texts often have.

import { ADMIN, ADMIN_PAGE, api, expectLayout, expectScheme, openApp, press, tr } from '../lib/harness.mjs'
import { openWizard, wizardStep1, wizardStep2, wizardStep3 } from '../lib/flows.mjs'

const RUN = Date.now().toString(36)
const LONG = ['Vorschlag A', 'Donaudampfschifffahrtsgesellschaftskapitänsmütze', 'Vorschlag C mit einer etwas längeren Beschreibung als die anderen']
const APP_ROOT = '#content-vue'
const MODAL_ROOT = '.modal-container'

export async function layout(world) {
	const creator = 'e2e-voter'
	const ballots = []
	for (const [mode, extra] of [['simple_majority'], ['multiple_choice', { maxSelections: 2 }], ['resistance'], ['consent'], ['ranked_choice']]) {
		ballots.push(await world.poll(creator, { title: `E2E Layout ${mode} ${RUN}`, mode, options: LONG, ...(extra || {}) }))
	}
	const res = await world.poll(creator, { title: `E2E Layout Ergebnis mit einem langen Titel, der umbrechen muss ${RUN}`, mode: 'ranked_choice', options: LONG })
	const ids = res.options.map((o) => o.id)
	await api(creator, 'POST', `/polls/${res.id}/vote`, { payload: { ranking: [ids[1], ids[0], ids[2]] } })
	await api('e2e-owner', 'POST', `/polls/${res.id}/vote`, { payload: { ranking: [ids[2], ids[0], ids[1]] } })
	// results with the winner badge next to ordinary option texts, and the resistance badge next to the long word
	// (created by e2e-owner: e2e-voter stays below 15 polls per run because of the create rate limit)
	const win = await world.poll('e2e-owner', { title: `E2E Layout Gewinner ${RUN}`, mode: 'simple_majority', options: ['Grillabend im Garten hinter dem Haus', 'Kino'] })
	const res2 = await world.poll('e2e-owner', { title: `E2E Layout Widerstand ${RUN}`, mode: 'resistance', options: LONG })
	for (const uid of ['e2e-owner', creator]) {
		await api(uid, 'POST', `/polls/${win.id}/vote`, { payload: { optionId: win.options[0].id } })
		await api(uid, 'POST', `/polls/${res2.id}/vote`, { payload: { scores: Object.fromEntries(res2.options.map((o, i) => [o.id, i === 1 ? 1 : 6])) } })
	}

	for (const device of ['laptop', 'tablet', 'phone']) {
		for (const scheme of ['light', 'dark']) {
			const page = await world.page('e2e-owner', device, scheme)
			await openApp(page, '/')
			await page.locator('.sv-vote-card').first().waitFor()
			await expectLayout(page, APP_ROOT, 'list')
			await expectScheme(page, APP_ROOT, scheme, 'list')

			const wiz = await openWizard(page)
			await expectLayout(page, MODAL_ROOT, 'wizard step 1')
			await expectScheme(page, '.sv-create', scheme, 'wizard')
			await wizardStep1(page, wiz, { title: 'E2E Layout Assistent', mode: 'consent' })
			await expectLayout(page, MODAL_ROOT, 'wizard step 2')
			await wizardStep2(page, wiz, LONG)
			await wizardStep3(page, wiz, 'consent', LONG, false)
			await expectLayout(page, MODAL_ROOT, 'wizard step 3')
			await page.keyboard.press('Escape')
			await wiz.waitFor({ state: 'detached' })

			for (const poll of ballots) {
				await openApp(page, '/poll/' + poll.id)
				await page.locator('.vote-form').waitFor()
				await expectLayout(page, APP_ROOT, `ballot ${poll.mode}`)
				if (poll.mode === 'consent') {
					await press(page, page.locator('.vote-form .sv-submit'))
					await page.locator('.sv-dialog').waitFor()
					await expectLayout(page, APP_ROOT, 'confirm dialog')
					await press(page, page.locator('.sv-dialog').getByRole('button', { name: tr('Cancel') }))
				}
			}
			await expectScheme(page, APP_ROOT, scheme, 'ballot')

			for (const [poll, what] of [[res, 'results ranked'], [win, 'results winner'], [res2, 'results resistance']]) {
				await openApp(page, '/poll/' + poll.id)
				await page.locator('.results-view').waitFor()
				await expectLayout(page, APP_ROOT, what)
			}
			await page.context().close()

			const admin = await world.page(ADMIN, device, scheme)
			await admin.goto(ADMIN_PAGE)
			const s = admin.locator('.settings-section').filter({ hasText: tr('Himitsu – Access') }).first()
			await s.waitFor()
			await s.evaluate((el) => el.setAttribute('data-e2e-root', ''))
			await expectLayout(admin, '[data-e2e-root]', 'admin page')
			await expectScheme(admin, '[data-e2e-root]', scheme, 'admin page')
			await admin.context().close()
		}
	}
}
