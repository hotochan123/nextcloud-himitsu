// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case consentOne: a consent poll on a single proposal. On a phone (dark) and a tablet (light), by finger, the creator builds it with one
// option, the second row removed, and a voter answers it: the note above the button does not count "1 of 1". On a
// laptop (light) the creator goes back from the preview and picks another method: the preview is locked until a
// second option is filled, what was typed stays; 51 options are refused with the reason.

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { OUT, api, expect, expectEqual, idsByTitle, openApp, press, runLanguage, tr, until } from '../lib/harness.mjs'
import { fillBallot, modeLabel, openWizard, submitBallot, wizardStep1, wizardStep3 } from '../lib/flows.mjs'

const RUN = Date.now().toString(36)
const MOTION = 'Einführung eines gemeinsamen Bürotags am Mittwoch für alle Abteilungen einschließlich der Auszubildenden'

async function shot(page, name) {
	if (process.env.HIMITSU_E2E_SHOTS !== '1') return
	const dir = join(OUT, 'consent-one-shots')
	mkdirSync(dir, { recursive: true })
	await page.screenshot({ path: join(dir, `${runLanguage()}-${page.e2eLabel}-${name}.png`) })
}

const parts = (page, wiz) => ({
	next: wiz.getByRole('button', { name: tr('Next: Preview') }),
	rows: wiz.locator('.sv-opt-row'),
	remove: wiz.locator('.sv-opt-row button:not(.sv-opt-drag)'),
	step: (n) => wiz.locator('.sv-step').nth(n - 1),
	hint: (text) => wiz.locator('.sv-wizfoot .sv-hint--warn', { hasText: tr(text) }),
	pick: (m) => press(page, wiz.locator('.sv-mode-card', { has: page.locator('.sv-mode-card__title', { hasText: new RegExp('^' + modeLabel(m) + '$') }) })),
})

async function createAndVote(world, device, scheme) {
	const title = `E2E Konsent zu einem Antrag ${device} ${RUN}`
	const page = await world.page('e2e-owner', device, scheme)
	const wiz = await openWizard(page)
	const w = parts(page, wiz)
	await wizardStep1(page, wiz, { title, mode: 'consent' })
	await wiz.getByText(tr('What can people vote for? One option is enough.')).waitFor()
	await w.hint('Fill in at least 1 option.').waitFor()
	expect(await w.next.isDisabled(), 'no option: "Next" enabled')
	await wiz.locator('#sv-opt-0').fill('   ')
	expect(await w.next.isDisabled(), 'a blank option: "Next" enabled')
	await shot(page, '1-empty')
	const box = await w.remove.last().boundingBox()
	expect(box.width >= 44 && box.height >= 44, 'the remove button is smaller than a finger', box)
	await press(page, w.remove.last())
	await until(async () => (await w.rows.count()) === 1, 'the second row is gone')
	expectEqual(await w.remove.count(), 0, 'the last row cannot be removed')
	expectEqual(await wiz.locator('.sv-opt-drag, .sv-opts__help').count(), 0, 'nothing to sort with one row')
	await wiz.locator('#sv-opt-0').fill(MOTION)
	await until(() => w.next.isEnabled(), '"Next" enabled with one option')
	expectEqual(await wiz.locator('.sv-wizfoot .sv-hint--warn').count(), 0, 'no reason left with one option')
	await shot(page, '2-filled')
	await press(page, w.next)
	await wiz.getByRole('heading', { name: tr('Preview & create') }).waitFor()
	await shot(page, '3-preview')
	await wizardStep3(page, wiz, 'consent', [MOTION])
	await page.locator('.sv-vote-card', { hasText: title }).waitFor()
	const id = (await idsByTitle('e2e-owner'))[title]
	expect(id, `${title} not in the API list`)
	world.track('e2e-owner', id)
	const poll = await api('e2e-owner', 'GET', '/polls/' + id)
	expectEqual([poll.mode, poll.options.map((o) => o.text)], ['consent', [MOTION]], 'the poll as the server has it')

	const voter = await world.page('e2e-voter', device, scheme)
	await openApp(voter, '/poll/' + id)
	const note = voter.locator('.sv-missing__text')
	await note.waitFor()
	expectEqual((await note.innerText()).trim(), tr('Your answer is still missing.'), 'note before the answer')
	expect(await voter.locator('.vote-form .sv-submit').isDisabled(), 'the vote is locked without an answer')
	await note.scrollIntoViewIfNeeded()
	await shot(voter, '4-ballot-open')
	await fillBallot(voter, poll, { [MOTION]: 'yes' })
	expectEqual((await note.innerText()).trim(), tr('Your answer is chosen.'), 'note after the answer')
	await shot(voter, '5-ballot-answered')
	await submitBallot(voter)
	await until(async () => (await api('e2e-voter', 'GET', '/polls/' + id)).hasVoted, 'the vote is stored')
	const results = await api('e2e-owner', 'POST', `/polls/${id}/close`).then(() => api('e2e-voter', 'GET', `/polls/${id}/results`))
	expectEqual(results.options.map((o) => [o.text, o.yes, o.passed]), [[MOTION, 1, true]], 'the result of the one option')
	await openApp(voter, '/poll/' + id)
	await voter.locator('.sv-consent-item').waitFor()
	expectEqual(await voter.locator('.sv-consent-item').count(), 1, 'one option in the result')
	await voter.locator('.sv-consent-item').scrollIntoViewIfNeeded()
	await shot(voter, '6-result')
}

async function changeOfMethod(world) {
	const title = `E2E Konsent wird Mehrheit ${RUN}`
	const page = await world.page('e2e-owner', 'laptop', 'light')
	const wiz = await openWizard(page)
	const w = parts(page, wiz)
	await wizardStep1(page, wiz, { title, mode: 'consent' })
	await press(page, w.remove.last())
	await wiz.locator('#sv-opt-0').fill(MOTION)
	await press(page, w.next)
	await wiz.getByRole('heading', { name: tr('Preview & create') }).waitFor()

	await press(page, w.step(1))
	await w.pick('simple_majority')
	await until(() => w.step(3).isDisabled(), 'the preview is locked: one option is too few for a majority')
	expectEqual([await w.step(2).isEnabled(), await w.step(2).locator('svg').count()], [true, 0], 'step 2 is open and has no check mark')
	await shot(page, '1-method-changed')
	await press(page, w.step(2))
	await wiz.getByText(tr('What can people vote for? At least two options.')).waitFor()
	await w.hint('Fill in at least 2 options.').waitFor()
	expectEqual(await wiz.locator('.sv-opt-row input').evaluateAll((els) => els.map((e) => e.value)), [MOTION, ''], 'the typed option stays, a second row is there')
	expectEqual([await w.remove.count(), await w.next.isDisabled()], [0, true], 'two rows are the least, "Next" is locked')
	await shot(page, '2-second-option')

	// one option after the other up to 51: the server takes 50
	await wiz.locator('#sv-opt-1').fill('Option 2')
	await until(() => w.step(3).isEnabled(), 'two options: the preview is open again')
	for (let i = 2; i < 51; i++) {
		await press(page, wiz.getByRole('button', { name: tr('Add option') }))
		await wiz.locator(`#sv-opt-${i}`).fill(`Option ${i + 1}`)
	}
	await w.hint('Too many options (max. 50)').waitFor()
	expectEqual(await wiz.locator('.sv-opt-hint').evaluateAll((els) => els.map((e) => [e.id, e.textContent.trim()])), [['sv-opt-50-hint', tr('Too many options (max. 50)')]], 'the 51st option says so at its row, no other does')
	expectEqual([await w.next.isDisabled(), await w.step(3).isDisabled()], [true, true], '51 options: "Next" and the preview are locked')
	await w.next.scrollIntoViewIfNeeded()
	await shot(page, '3-too-many')
	await press(page, w.remove.last())
	await until(() => w.next.isEnabled(), '50 options: "Next" enabled')
	await press(page, w.next)
	await wizardStep3(page, wiz, 'simple_majority', [MOTION, ...Array.from({ length: 49 }, (_, i) => `Option ${i + 2}`)])
	await page.locator('.sv-vote-card', { hasText: title }).waitFor()
	const id = (await idsByTitle('e2e-owner'))[title]
	expect(id, `${title} not in the API list`)
	world.track('e2e-owner', id)
	expectEqual((await api('e2e-owner', 'GET', '/polls/' + id)).options.length, 50, 'the server took 50 options')
}

export async function consentOne(world) {
	await createAndVote(world, 'phone', 'dark')
	await createAndVote(world, 'tablet', 'light')
	await changeOfMethod(world)
}
