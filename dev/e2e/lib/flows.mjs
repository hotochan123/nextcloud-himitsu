// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// What a person does in Himitsu, step by step, for the cases: build a poll in the wizard, fill a ballot in each
// mode, confirm the vote, read the results. Each step waits for the state it leads to, never for a fixed time.

import { TEAM, expect, expectEqual, openApp, press, tr, until } from './harness.mjs'

export const OPTIONS = ['Apfel', 'Birne', 'Kirsche']

const MODE_SOURCE = {
	simple_majority: 'Simple majority',
	absolute_majority: 'Absolute majority',
	two_thirds_majority: 'Two-thirds majority',
	multiple_choice: 'Multiple choice',
	resistance: 'Resistance poll',
	consent: 'Consent',
	ranked_choice: 'Ranked choice',
}

/** The name of a mode in the language of the run. */
export const modeLabel = (mode) => tr(MODE_SOURCE[mode])

// The preview row of each ballot kind in step 3 of the wizard
export const PREVIEW_ROW = {
	simple_majority: '.sv-pv-choice:has(.sv-dotc--radio)',
	absolute_majority: '.sv-pv-choice:has(.sv-dotc--radio)',
	two_thirds_majority: '.sv-pv-choice:has(.sv-dotc--radio)',
	multiple_choice: '.sv-pv-choice:has(.sv-dotc--box)',
	resistance: '.sv-pv-slider',
	consent: '.sv-pv-consent',
	ranked_choice: '.sv-pv-choice:has(.sv-rank)',
}

/** Opens the wizard from the list. Returns its root locator. */
export async function openWizard(page) {
	await openApp(page, '/')
	await press(page, page.locator('.sv-header button', { hasText: tr('Start poll') }))
	const wiz = page.locator('.sv-create')
	await wiz.waitFor()
	return wiz
}

/** Step 1 of the wizard: title, mode, extras and the team. Checks that "Weiter" waits for title and team. */
export async function wizardStep1(page, wiz, { title, mode, maxSelections, threshold, quorum, hideResults }) {
	const next = wiz.getByRole('button', { name: tr('Next: Options') })
	expect(await next.isDisabled(), 'step 1: "Weiter" enabled without title and team')
	await wiz.locator('#sv-title').fill(title)
	expect(await next.isDisabled(), 'step 1: "Weiter" enabled without a team')
	await press(page, wiz.locator('.sv-mode-card', { has: page.locator('.sv-mode-card__title', { hasText: new RegExp('^' + modeLabel(mode) + '$') }) }))
	await until(() => wiz.locator(`input[name="sv-mode"][value="${mode}"]`).isChecked(), `mode ${mode} chosen`)
	if (maxSelections !== undefined) await wiz.locator('#sv-maxsel').fill(String(maxSelections))
	if (threshold !== undefined) await wiz.locator('#sv-threshold').fill(String(threshold))
	if (quorum !== undefined) await wiz.locator('#sv-quorum').fill(String(quorum))
	if (hideResults) {
		await press(page, wiz.locator('.sv-toggle-field').getByText(tr('Show results only after the poll has ended')))
		await wiz.getByText(tr('Nobody – not even you – sees interim results. The results become visible only after closing.')).waitFor()
	}
	const source = wiz.locator('#sv-source')
	const team = tr('{name} (group)', { name: TEAM })
	await until(async () => (await source.locator('option').allTextContents()).includes(team), 'team in the select')
	await source.selectOption({ label: team })
	await until(() => next.isEnabled(), 'step 1: "Weiter" enabled with title and team')
	await press(page, next)
}

/** Step 2: options; "Weiter" waits for two filled ones; a third one through "Option hinzufügen". */
export async function wizardStep2(page, wiz, options = OPTIONS) {
	await wiz.getByRole('heading', { name: tr('Options') }).waitFor()
	const next = wiz.getByRole('button', { name: tr('Next: Preview') })
	await wiz.locator('#sv-opt-0').fill(options[0])
	expect(await next.isDisabled(), 'step 2: "Weiter" enabled with one option')
	await wiz.locator('#sv-opt-1').fill(options[1])
	for (let i = 2; i < options.length; i++) {
		await press(page, wiz.getByRole('button', { name: tr('Add option') }))
		await wiz.locator(`#sv-opt-${i}`).fill(options[i])
	}
	await until(() => next.isEnabled(), 'step 2: "Weiter" enabled with two options')
	await press(page, next)
}

/** Step 3: the preview shows the ballot of the mode with one row per option; "Abstimmung erstellen". */
export async function wizardStep3(page, wiz, mode, options = OPTIONS, create = true) {
	await wiz.getByRole('heading', { name: tr('Preview & create') }).waitFor()
	const rows = wiz.locator('.sv-pv-body ' + PREVIEW_ROW[mode])
	await until(async () => (await rows.count()) === options.length, `preview of ${mode} has ${options.length} rows`, 5000)
	const summary = await wiz.locator('.sv-summary').innerText()
	expect(summary.includes(modeLabel(mode)), `summary names the mode ${modeLabel(mode)}`, summary)
	if (!create) return
	await press(page, wiz.getByRole('button', { name: tr('Create poll') }))
	await wiz.waitFor({ state: 'detached' })
}

/** Fills the ballot of a poll (as GET /polls/<id> shows it) with choice; options by text. */
export async function fillBallot(page, poll, choice) {
	const form = page.locator('.vote-form')
	await form.waitFor()
	const id = (text) => poll.options.find((o) => o.text === text).id
	switch (poll.mode) {
	case 'simple_majority':
	case 'absolute_majority':
	case 'two_thirds_majority':
		await press(page, form.locator('label.sv-opt', { hasText: choice }))
		await until(() => form.locator('label.sv-opt', { hasText: choice }).locator('input').isChecked(), `radio ${choice}`)
		break
	case 'multiple_choice':
		for (const text of choice) {
			await press(page, form.locator('label.sv-opt', { hasText: text }))
			await until(() => form.locator('label.sv-opt', { hasText: text }).locator('input').isChecked(), `box ${text}`)
		}
		break
	case 'resistance':
		for (const [text, value] of Object.entries(choice)) {
			await form.locator('#sv-res-' + id(text)).fill(String(value))
			await until(async () => (await form.locator('.sv-slider-opt', { hasText: text }).locator('.sv-so-val').innerText()).trim() === `${value} / 10`, `slider ${text} at ${value}`)
		}
		break
	case 'consent': {
		const names = { yes: tr('Agree'), reservation: tr('Concerns'), objection: tr('Objection') }
		for (const [text, value] of Object.entries(choice)) {
			const button = form.locator('fieldset.sv-consent-field', { has: page.locator('legend', { hasText: text }) }).getByRole('button', { name: names[value] })
			await press(page, button)
			await until(async () => (await button.getAttribute('aria-pressed')) === 'true', `consent ${text} ${value}`)
		}
		break
	}
	case 'ranked_choice': {
		// choice = the wanted order; move each option up to its place with the arrow buttons
		for (let place = 0; place < choice.length; place++) {
			for (;;) {
				const order = (await form.locator('.sv-opt .sv-lbl').allInnerTexts()).map((s) => s.trim())
				const at = order.indexOf(choice[place])
				if (at === place) break
				expect(at > place, `ranking: ${choice[place]} above its place`, order)
				await press(page, form.getByRole('button', { name: tr('Move “{option}” up', { option: choice[place] }) }))
				await until(async () => (await form.locator('.sv-opt .sv-lbl').allInnerTexts()).map((s) => s.trim()).indexOf(choice[place]) === at - 1, `ranking: ${choice[place]} moved up`)
			}
		}
		break
	}
	default:
		throw new Error('unknown mode ' + poll.mode)
	}
}

/** "Cast binding vote", then the confirm dialog: returns its summary text; confirm = false cancels. */
export async function submitBallot(page, confirm = true) {
	await press(page, page.locator('.vote-form .sv-submit'))
	const dialog = page.locator('.sv-dialog')
	await dialog.waitFor()
	const summary = (await dialog.locator('.sv-dialog__summary').innerText().catch(() => '')).trim()
	if (!confirm) {
		await press(page, dialog.getByRole('button', { name: tr('Cancel') }))
		await dialog.waitFor({ state: 'detached' })
		return summary
	}
	const saved = page.waitForResponse((r) => /\/polls\/\d+\/vote$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST')
	await press(page, dialog.locator('.sv-dialog__actions .sv-btn--primary'))
	const r = await saved
	expectEqual(r.status(), 200, 'vote answered')
	await page.locator('.vote-form').waitFor({ state: 'detached' })
	return summary
}

/** The results panel as text, after it has rendered. */
export async function resultsText(page) {
	const view = page.locator('.results-view')
	await view.waitFor()
	return (await view.innerText()).replace(/\s+/g, ' ')
}
