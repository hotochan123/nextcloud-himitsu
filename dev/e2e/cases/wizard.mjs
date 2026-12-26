// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case wizard: the creator builds one poll per mode in the three-step wizard (laptop, light); each lands in the
// list, and the API confirms mode, options and the extras set in step 1. The preview shows the description as the ballot does.

import { TEAM, api, expect, expectEqual, idsByTitle, openApp, press, runLanguage, tr, until } from '../lib/harness.mjs'
import { OPTIONS, modeLabel, openWizard, pickVoter, wizardStep1, wizardStep2, wizardStep3 } from '../lib/flows.mjs'

const RUN = Date.now().toString(36)
export const WIZARD_POLLS = [
	{ mode: 'simple_majority' },
	{ mode: 'absolute_majority', quorum: 50 },
	{ mode: 'two_thirds_majority' },
	{ mode: 'multiple_choice', maxSelections: 2 },
	{ mode: 'resistance', threshold: 0 },
	{ mode: 'consent' },
	{ mode: 'ranked_choice' },
]

const MODES = WIZARD_POLLS.map((p) => p.mode)

// The resistance limit on a phone: an empty or impossible value locks "Next" and the later steps with the reason at
// the field and at the button, 0 is fine, and the hidden field of another mode locks nothing. Step 3 names the limit in the
// summary and in the preview, and the steps, of which a phone shows only the number, have their names. Creates no poll.
async function thresholdField(world) {
	const page = await world.page('e2e-owner', 'phone', 'dark')
	const wiz = await openWizard(page)
	const next = wiz.getByRole('button', { name: tr('Next: Options') })
	const field = wiz.locator('#sv-threshold')
	const step = (n) => wiz.locator('.sv-step').nth(n - 1)
	const atField = wiz.getByText(tr('Enter a number from 0 to 10, with at most one decimal place.'))
	const atButton = wiz.getByText(tr('To continue, correct: {fields}.', { fields: tr('Highest allowed average resistance') }))
	const mode = (m) => press(page, wiz.locator('.sv-mode-card', { has: page.locator('.sv-mode-card__title', { hasText: new RegExp('^' + modeLabel(m) + '$') }) }))
	await wiz.locator('#sv-title').fill('E2E Schwelle')
	await mode('resistance')
	expectEqual(await field.inputValue(), '5', 'threshold: 5 is filled in')
	await pickVoter(page, wiz, TEAM, tr('{name} (group)', { name: TEAM }))
	await until(() => next.isEnabled(), 'threshold: "Next" enabled with 5')
	for (const bad of ['', '11', '-1', '2.55']) {
		await field.fill(bad)
		await atField.waitFor()
		await atButton.waitFor()
		expect(await next.isDisabled(), `threshold: "Next" enabled with "${bad}"`)
		expectEqual(await field.getAttribute('aria-invalid'), 'true', `threshold: "${bad}" marked invalid`)
	}
	await mode('consent')
	await until(() => next.isEnabled(), 'threshold: another mode does not need it')
	await mode('resistance')
	await field.fill('0')
	await until(() => next.isEnabled(), 'threshold: "Next" enabled with 0')
	expectEqual(await atField.count() + await atButton.count(), 0, 'threshold: no warning with 0')
	await press(page, next)
	await wizardStep2(page, wiz)
	await wiz.getByRole('heading', { name: tr('Preview & create') }).waitFor()
	// back to step 1 and empty the field: no way around the check through the stepper
	await press(page, step(1))
	await field.fill('')
	await atField.waitFor()
	expect(await step(2).isDisabled() && await step(3).isDisabled(), 'threshold: steps 2 and 3 locked while the field is empty')
	await field.fill('2.5')
	await until(() => step(3).isEnabled(), 'threshold: steps open again with 2.5')
	await press(page, step(3))
	const limit = runLanguage() === 'en' ? '2.5' : '2,5'
	const row = wiz.locator('.sv-summary dt', { hasText: tr('Highest allowed average resistance') })
	await row.waitFor()
	expectEqual((await row.locator('xpath=following-sibling::dd[1]').innerText()).trim(), limit + ' / 10', 'threshold: the limit in the summary')
	expectEqual((await wiz.locator('.sv-pv-note .sv-limit-rule').innerText()).trim(),
		tr('The option with the lowest average wins if it is not above {threshold}.', { threshold: limit }), 'threshold: the limit in the preview')
	for (const [i, name] of ['Basics', 'Options', 'Preview'].entries()) {
		expectEqual(await wiz.locator('.sv-stepper').getByRole('button', { name: tr(name) }).count(), 1, `phone: the step "${name}" has its name`)
		expect((await step(i + 1).locator('.sv-step__title').boundingBox()).width <= 1, `phone: the title of step ${i + 1} is seen`)
	}
	await press(page, step(1))
	await mode('consent')
	await press(page, step(3))
	await wiz.locator('.sv-summary').waitFor()
	expectEqual(await row.count() + await wiz.locator('.sv-limit-rule').count(), 0, 'consent: no limit in step 3')
}

/** The description as drawn: text with its line breaks, place between title and notice, look; null without one. */
const described = (page, sel) => page.locator(sel).evaluateAll(([el]) => {
	if (!el) return null
	const s = getComputedStyle(el)
	return { text: el.innerText, look: [s.whiteSpace, s.color, s.fontSize, s.lineHeight, s.overflowWrap].join(' ') }
})

// Step 3 shows the whole description between title and notice in every method, as the ballot does later; without one,
// or with blanks only, nothing keeps a place there. The last poll is created and its ballot compared.
async function descriptionPreview(world) {
	const page = await world.page('e2e-owner', 'tablet', 'light')
	const wiz = await openWizard(page)
	const step = (n) => press(page, wiz.locator('.sv-step').nth(n - 1))
	const title = `E2E Beschreibung ${RUN}`
	const said = 'Erster Absatz mit <b>Klammern</b> & "Zeichen".\n\n  - eingerückt\nLetzte Zeile'
	await wizardStep1(page, wiz, { title, mode: MODES[0] })
	await wizardStep2(page, wiz)
	await wiz.locator('.sv-pv-title').waitFor()
	const gap = () => wiz.locator('.sv-preview').first().evaluate((p) => {
		const r = (s) => p.querySelector(s).getBoundingClientRect()
		return Math.round(r('.sv-pv-note').top - r('.sv-pv-title').bottom)
	})
	expectEqual([await described(page, '.sv-pv-desc'), await gap()], [null, 8], 'preview without a description')
	await step(1)
	await wiz.locator('#sv-desc').fill(' \n \n')
	await step(3)
	expectEqual([await described(page, '.sv-pv-desc'), await gap()], [null, 8], 'preview with blanks as description')
	let look = ''
	for (const mode of MODES) {
		await step(1)
		await wiz.locator('#sv-desc').fill('\n' + said + '\n\n')
		await press(page, wiz.locator('.sv-mode-card', { has: page.locator(`input[value="${mode}"]`) }))
		await step(3)
		await wiz.locator('.sv-pv-desc').waitFor()
		const got = await described(page, '.sv-pv-desc')
		expectEqual(got.text, said, `preview of ${mode}: the description`)
		expectEqual(await wiz.locator('.sv-pv-title + .sv-pv-desc + .sv-pv-note').count(), 1, `preview of ${mode}: the description between title and notice`)
		look = got.look
	}
	await press(page, wiz.getByRole('button', { name: tr('Create poll') }))
	await wiz.waitFor({ state: 'detached' })
	const id = (await idsByTitle('e2e-owner'))[title]
	expect(id, `${title} not in the API list`)
	world.track('e2e-owner', id)
	await openApp(page, '/poll/' + id)
	await page.locator('.sv-desc').waitFor()
	expectEqual(await described(page, '.sv-desc'), { text: said, look }, 'the description on the page of the poll looks as in the preview')
}

export async function wizard(world) {
	await thresholdField(world)
	await descriptionPreview(world)
	const owner = 'e2e-owner'
	const page = await world.page(owner, 'laptop', 'light')
	for (const p of WIZARD_POLLS) {
		const title = `E2E Assistent ${p.mode} ${RUN}`
		const wiz = await openWizard(page)
		await wizardStep1(page, wiz, { title, ...p })
		await wizardStep2(page, wiz, OPTIONS, p.mode)
		await wizardStep3(page, wiz, p.mode)
		await page.locator('.sv-vote-card', { hasText: title }).waitFor()
		const id = (await idsByTitle(owner))[title]
		expect(id, `${title} not in the API list`)
		world.track(owner, id)
		const got = await api(owner, 'GET', '/polls/' + id)
		expectEqual(got.mode, p.mode, `${p.mode}: mode`)
		expectEqual(got.options.map((o) => o.text), OPTIONS, `${p.mode}: options`)
		expectEqual(got.status, 'open', `${p.mode}: status`)
		expectEqual(got.maxSelections || 0, p.maxSelections || 0, `${p.mode}: maxSelections`)
		expectEqual(got.quorumPercent || 0, p.quorum || 0, `${p.mode}: quorumPercent`)
		if (p.threshold !== undefined) expectEqual(got.thresholdPercent, p.threshold * 10, `${p.mode}: thresholdPercent`)
		expectEqual(got.isOwner, true, `${p.mode}: isOwner`)
	}

	// a mixed list: the group plus a person outside it; that person sees the poll and who it is for
	const title = `E2E Assistent gemischt ${RUN}`
	const wiz = await openWizard(page)
	await wizardStep1(page, wiz, { title, mode: 'simple_majority', people: ['e2e-outsider'], count: 4 })
	await wizardStep2(page, wiz)
	await wizardStep3(page, wiz, 'simple_majority')
	await page.locator('.sv-vote-card', { hasText: title }).waitFor()
	const id = (await idsByTitle(owner))[title]
	expect(id, `${title} not in the API list`)
	world.track(owner, id)
	const got = await api(owner, 'GET', '/polls/' + id)
	expectEqual(got.voters.map((v) => [v.type, v.id]), [['user', 'e2e-outsider'], ['group', TEAM]], 'mixed: voter list')
	const outsider = await world.page('e2e-outsider', 'tablet', 'dark')
	await openApp(outsider, '/poll/' + id)
	const line = outsider.locator('.sv-voters-line')
	await line.waitFor()
	const shown = await line.innerText()
	for (const name of [tr('{name} (group)', { name: TEAM }), 'e2e-outsider']) {
		expect(shown.includes(name), `mixed: the outsider sees "${name}" in who the poll is for`, shown)
	}
	await outsider.locator('.vote-form').waitFor()

	// the creator lists themselves: "Me (name)" first in the picker, unpicked; with TEAM (the creator is in it)
	// the creator counts once, and the poll's list holds the own account
	const selfTitle = `E2E Assistent selbst ${RUN}`
	const wizSelf = await openWizard(page)
	await wizardStep1(page, wizSelf, { title: selfTitle, mode: 'simple_majority', self: owner, count: 3 })
	await wizardStep2(page, wizSelf)
	await wizardStep3(page, wizSelf, 'simple_majority')
	await page.locator('.sv-vote-card', { hasText: selfTitle }).waitFor()
	const idSelf = (await idsByTitle(owner))[selfTitle]
	expect(idSelf, `${selfTitle} not in the API list`)
	world.track(owner, idSelf)
	const gotSelf = await api(owner, 'GET', '/polls/' + idSelf)
	expectEqual(gotSelf.voters.map((v) => [v.type, v.id]), [['user', owner], ['group', TEAM]], 'self: voter list')
	expectEqual(gotSelf.isEligible, true, 'self: the creator is eligible')
}
