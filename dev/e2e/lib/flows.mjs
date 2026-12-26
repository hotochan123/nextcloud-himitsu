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
	// the dialog grows while it opens and then takes the focus: a tap before that lands beside its target on a busy host
	const close = page.locator('.modal-container__close')
	await until(async () => (await close.boundingBox())?.width >= 43.5, 'the wizard is open')
	await until(() => wiz.evaluate((el) => el.closest('.modal-mask').contains(document.activeElement)), 'the wizard has the focus', 15000, 50)
	return wiz
}

/** Leaves a wizard with something in it: Escape asks, "Discard" drops the draft. */
export async function discardWizard(page, wiz) {
	await page.keyboard.press('Escape')
	await answerDiscard(page, wiz)
}

/** "Discard" in the question a begun wizard asks before it closes. */
export async function answerDiscard(page, wiz) {
	await press(page, page.getByRole('dialog', { name: tr('Discard draft?') }).getByRole('button', { name: tr('Discard'), exact: true }))
	await wiz.waitFor({ state: 'detached' })
}

/**
 * Waits until an entry of an open list keeps its place: the hits of the search before stand until the server answers,
 * then the list shrinks and moves (a list above its field moves down), and a tap would land beside it.
 */
export async function atRest(option, what) {
	let at = '', since = 0
	await until(async () => {
		const now = JSON.stringify(await option.boundingBox())
		if (now !== at) [at, since] = [now, Date.now()]
		return now !== 'null' && Date.now() - since >= 800
	}, `${what} at rest`, 15000, 50)
}

/** Picks one entry in the voter picker of step 1: types the search text, presses the option with that text. */
export async function pickVoter(page, wiz, search, optionText) {
	const field = wiz.locator('.sv-voters')
	const input = field.locator('input#sv-voters')
	await press(page, input)
	await input.fill(search)
	const option = page.locator('.vs__dropdown-menu .vs__dropdown-option', { hasText: optionText }).first()
	await until(() => option.isVisible(), `"${optionText}" offered in the voter picker`)
	await atRest(option, `"${optionText}" in the voter picker`)
	await press(page, option)
	// the chip splits long names into two spans (NcEllipsisedOption): match on the text content
	await until(async () => (await field.locator('.vs__selected', { hasText: optionText }).count()) > 0, `"${optionText}" picked`)
	// the list stays open for the next pick
	await input.press('Escape')
	await page.locator('.vs__dropdown-menu').waitFor({ state: 'detached' })
}

/** The number of eligible voters step 1 shows (null while counting). */
export async function shownVoterCount(wiz) {
	const text = await wiz.locator('.sv-voter-count').innerText().catch(() => '')
	const m = text.match(/\d+/)
	return m ? Number(m[0]) : null
}

/**
 * Step 1 of the wizard: title, mode, extras and the eligible voters. Checks that "Weiter" waits for the title and
 * for 3 eligible voters: with people given, the first person alone leaves "Weiter" locked with the reason, then
 * the group TEAM and the other people follow and the count must be `count`. With `self` (the creator's uid) the
 * picker must offer "Me (<self>)" as its first entry, unpicked; it is picked before TEAM.
 */
export async function wizardStep1(page, wiz, { title, mode, maxSelections, threshold, quorum, people = [], count = 3, self }) {
	const next = wiz.getByRole('button', { name: tr('Next: Options') })
	expect(await next.isDisabled(), 'step 1: "Weiter" enabled without title and voters')
	await wiz.locator('#sv-title').fill(title)
	expect(await next.isDisabled(), 'step 1: "Weiter" enabled without voters')
	await press(page, wiz.locator('.sv-mode-card', { has: page.locator('.sv-mode-card__title', { hasText: new RegExp('^' + modeLabel(mode) + '$') }) }))
	await until(() => wiz.locator(`input[name="sv-mode"][value="${mode}"]`).isChecked(), `mode ${mode} chosen`)
	if (maxSelections !== undefined) await wiz.locator('#sv-maxsel').fill(String(maxSelections))
	if (threshold !== undefined) await wiz.locator('#sv-threshold').fill(String(threshold))
	if (quorum !== undefined) await wiz.locator('#sv-quorum').fill(String(quorum))
	expectEqual(await wiz.locator('input[type="checkbox"], [role="switch"]').count(), 0, 'step 1: a switch, though results always come only after the end')
	if (people.length) {
		await pickVoter(page, wiz, people[0], people[0])
		await until(async () => (await shownVoterCount(wiz)) === 1, 'step 1: one person counted')
		await wiz.getByText(tr('At least 3 eligible voters are needed so that the vote stays secret.')).waitFor()
		expect(await next.isDisabled(), 'step 1: "Weiter" enabled with one eligible voter')
	}
	if (self) {
		const me = tr('Me ({name})', { name: self })
		const field = wiz.locator('.sv-voters')
		expectEqual(await field.locator('.vs__selected').count(), 0, 'self: nothing is picked in advance')
		await press(page, field.locator('input#sv-voters'))
		const first = page.locator('.vs__dropdown-menu .vs__dropdown-option').first()
		// the option splits long names into two spans (NcEllipsisedOption): compare the text content
		const squash = (s) => (s || '').replace(/\s+/g, '')
		await until(async () => {
			const seen = await first.textContent({ timeout: 1000 })
			if (squash(seen) !== squash(me)) throw new Error(`first entry "${seen}"`)
			return true
		}, `self: "${me}" is the first entry of the voter picker`)
		await field.locator('input#sv-voters').press('Escape')
		await pickVoter(page, wiz, me, me)
	}
	await pickVoter(page, wiz, TEAM, tr('{name} (group)', { name: TEAM }))
	for (const uid of people.slice(1)) await pickVoter(page, wiz, uid, uid)
	await until(async () => (await shownVoterCount(wiz)) === count, `step 1: ${count} eligible voters counted`)
	await until(() => next.isEnabled(), 'step 1: "Weiter" enabled with title and voters')
	await press(page, next)
}

/** Step 2: options; "Weiter" waits for two filled ones (consent: one); a third one through "Option hinzufügen". */
export async function wizardStep2(page, wiz, options = OPTIONS, mode = '') {
	await wiz.getByRole('heading', { name: tr('Options') }).waitFor()
	const next = wiz.getByRole('button', { name: tr('Next: Preview') })
	expect(await next.isDisabled(), 'step 2: "Weiter" enabled without options')
	await wiz.locator('#sv-opt-0').fill(options[0])
	if (mode === 'consent') await until(() => next.isEnabled(), 'step 2: "Weiter" enabled with one option in consent')
	else expect(await next.isDisabled(), 'step 2: "Weiter" enabled with one option')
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
	// the preview answers nothing for the voter, as the ballot
	if (mode === 'resistance') {
		expectEqual((await rows.locator('.sv-pv-sval').allInnerTexts()).map((s) => s.trim()), options.map(() => '– / 10'), 'preview of resistance: no values')
	}
	if (mode === 'consent') {
		const looks = await rows.first().locator('.sv-pv-seg__item').evaluateAll((els) => els.map((e) => { const s = getComputedStyle(e); return s.color + s.backgroundColor + s.boxShadow }))
		expectEqual([looks.length, new Set(looks).size], [3, 1], 'preview of consent: no answer looks picked')
	}
	const summary = await wiz.locator('.sv-summary').innerText()
	expect(summary.includes(modeLabel(mode)), `summary names the mode ${modeLabel(mode)}`, summary)
	expect(summary.includes(tr('only after the end')), 'summary says when the results come', summary)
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
		// choice = the wanted order; move each option up to its place with the arrow buttons, or confirm the order as it is
		let moved = false
		for (let place = 0; place < choice.length; place++) {
			for (;;) {
				const order = (await form.locator('.sv-opt .sv-lbl').allInnerTexts()).map((s) => s.trim())
				const at = order.indexOf(choice[place])
				if (at === place) break
				expect(at > place, `ranking: ${choice[place]} above its place`, order)
				await press(page, form.getByRole('button', { name: tr('Move “{option}” up', { option: choice[place] }) }))
				await until(async () => (await form.locator('.sv-opt .sv-lbl').allInnerTexts()).map((s) => s.trim()).indexOf(choice[place]) === at - 1, `ranking: ${choice[place]} moved up`)
				moved = true
			}
		}
		if (!moved) await press(page, form.getByRole('button', { name: tr('This order is fine') }))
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

/** An open poll: the one notice on results (voted or not), and no result, status line or export link on the page. */
export async function expectNoResultYet(page, voted, what) {
	const notice = page.locator('.sv-until-end')
	const text = voted
		? [tr('You have already voted.'), tr('The result appears here once the poll has ended. Until then nobody sees an interim result, not even the creator.')]
		: [tr('Results only after the end'), tr('Until then nobody sees an interim result, not even the creator.')]
	await notice.filter({ hasText: text[0] }).waitFor()
	expectEqual((await notice.innerText()).replace(/\s+/g, ' ').trim(), text.join(' '), `${what}: notice on the results`)
	expectEqual(await page.locator('.results-view, .sv-status-line, .sv-export').count(), 0, `${what}: parts of a result in an open poll`)
}

/** The results panel as text, after it has rendered. */
export async function resultsText(page) {
	const view = page.locator('.results-view')
	await view.waitFor()
	return (await view.innerText()).replace(/\s+/g, ' ')
}
