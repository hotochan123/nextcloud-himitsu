// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case vote: one poll per mode for e2e-team; e2e-owner votes through the API, e2e-voter in the browser on a
// laptop, a tablet and a phone (touch), light and dark. Checked: the confirm dialog (cancel saves nothing), the
// limit of the multiple choice, the results with the expected numbers, hidden results until closing, no second
// vote, no account name in the results, and an outsider on a direct link.

import { api, expect, expectEqual, openApp, request, API, tr, trn, until } from '../lib/harness.mjs'
import { OPTIONS, fillBallot, resultsText, submitBallot } from '../lib/flows.mjs'

const RUN = Date.now().toString(36)
const [A, B, C] = OPTIONS

// mode, poll extras, device and scheme of the voter, the owner's vote (by option text), the voter's ballot,
// and what the results must show afterwards
// built per language run: the expected texts come from tr() / trn()
const plan = () => [
	{ mode: 'simple_majority', device: 'phone', scheme: 'light', owner: A, voter: A,
		expect: { pct: { [A]: 100, [B]: 0, [C]: 0 }, winner: A, verdict: tr('Passed') } },
	{ mode: 'absolute_majority', extra: { quorumPercent: 50 }, device: 'tablet', scheme: 'dark', owner: B, voter: B,
		expect: { pct: { [A]: 0, [B]: 100, [C]: 0 }, winner: B, verdict: tr('Passed'), text: [tr('Minimum turnout {percent} % reached', { percent: 50 })] } },
	{ mode: 'two_thirds_majority', extra: { hideResults: true }, device: 'laptop', scheme: 'light', owner: C, voter: C,
		hidden: true, expect: { pct: { [A]: 0, [B]: 0, [C]: 100 }, winner: C, verdict: tr('Passed') } },
	{ mode: 'multiple_choice', extra: { maxSelections: 2 }, device: 'phone', scheme: 'dark', owner: [A, B], voter: [A, C],
		expect: { pct: { [A]: 50, [B]: 25, [C]: 25 } } },
	{ mode: 'resistance', extra: { thresholdPercent: 50 }, device: 'tablet', scheme: 'light',
		owner: { [A]: 2, [B]: 8, [C]: 5 }, voter: { [A]: 4, [B]: 10, [C]: 5 },
		expect: { avg: { [A]: 'Ø 3', [B]: 'Ø 9', [C]: 'Ø 5' }, winner: A, verdict: tr('Passed') } },
	{ mode: 'consent', device: 'phone', scheme: 'light', cancelFirst: true,
		owner: { [A]: 'yes', [B]: 'yes', [C]: 'objection' }, voter: { [A]: 'yes', [B]: 'reservation', [C]: 'yes' },
		expect: { consent: {
			[A]: [tr('Passed'), tr('{count} agree', { count: 2 }), tr('{count} concerns', { count: 0 }), tr('{count} objection', { count: 0 })],
			[B]: [tr('Passed'), tr('{count} agree', { count: 1 }), tr('{count} concerns', { count: 1 })],
			[C]: [tr('Blocked'), tr('{count} objection', { count: 1 })],
		} } },
	{ mode: 'ranked_choice', device: 'laptop', scheme: 'dark', owner: [C, A, B], voter: [C, B, A],
		expect: { text: [trn('“{option}” wins after %n round.', '“{option}” wins after %n rounds.', 1, { option: C })] } },
]

function payload(poll, choice) {
	const id = (text) => poll.options.find((o) => o.text === text).id
	switch (poll.mode) {
	case 'multiple_choice': return { selected: choice.map(id) }
	case 'resistance': return { scores: Object.fromEntries(Object.entries(choice).map(([t, v]) => [id(t), v])) }
	case 'consent': return { consent: Object.fromEntries(Object.entries(choice).map(([t, v]) => [id(t), v])) }
	case 'ranked_choice': return { ranking: choice.map(id) }
	default: return { optionId: id(choice) }
	}
}

async function checkResults(page, step) {
	const label = step.mode
	const text = await resultsText(page)
	expect(text.includes('2 / 2'), `${label}: turnout 2 / 2`, text)
	const row = (t) => page.locator('.results-view .sv-bar-row', { has: page.locator('.sv-br-name', { hasText: t }) }).first()
	for (const [t, pct] of Object.entries(step.expect.pct || {})) {
		expectEqual((await row(t).locator('.sv-br-pct').innerText()).trim(), `${pct} %`, `${label}: share of ${t}`)
	}
	for (const [t, avg] of Object.entries(step.expect.avg || {})) {
		expectEqual((await row(t).locator('.sv-br-pct').innerText()).trim(), avg, `${label}: average resistance of ${t}`)
	}
	if (step.expect.winner) {
		const win = page.locator('.results-view .sv-bar-row.is-win').first()
		expect((await win.innerText()).includes(step.expect.winner), `${label}: winner ${step.expect.winner}`, await win.innerText())
		const verdict = (await page.locator('.results-view .sv-verdict b').innerText()).trim()
		expectEqual(verdict, step.expect.verdict, `${label}: verdict`)
	}
	for (const [t, parts] of Object.entries(step.expect.consent || {})) {
		const item = (await page.locator('.results-view .sv-consent-item', { hasText: t }).innerText()).replace(/\s+/g, ' ')
		for (const part of parts) expect(item.includes(part), `${label}: ${t} shows "${part}"`, item)
	}
	for (const part of step.expect.text || []) expect(text.includes(part), `${label}: results show "${part}"`, text)
}

export async function vote(world) {
	const creator = 'e2e-voter'
	for (const step of plan()) {
		const poll = await world.poll(creator, { title: `E2E Stimme ${step.mode} ${RUN}`, mode: step.mode, options: OPTIONS, ...(step.extra || {}) })
		await api('e2e-owner', 'POST', `/polls/${poll.id}/vote`, { payload: payload(poll, step.owner) })

		const page = await world.page(creator, step.device, step.scheme, `voter-${step.mode}-${step.device}-${step.scheme}`)
		await openApp(page, '/poll/' + poll.id)
		await fillBallot(page, poll, step.voter)
		if (step.mode === 'multiple_choice') {
			const third = page.locator('.vote-form label.sv-opt', { hasText: B }).locator('input')
			expect(await third.isDisabled(), 'multiple_choice: a third box stays enabled after two crosses')
			await page.locator('.vote-form .sv-limit-note', { hasText: tr('Selection limit reached') }).waitFor()
		}
		if (step.cancelFirst) {
			const summary = await submitBallot(page, false)
			expect(summary.includes(tr('Your choice')), `${step.mode}: the dialog shows the choice`, summary)
			expectEqual((await api(creator, 'GET', '/polls/' + poll.id)).hasVoted, false, `${step.mode}: "Abbrechen" saved a vote`)
		}
		await submitBallot(page, true)
		expectEqual((await api(creator, 'GET', '/polls/' + poll.id)).hasVoted, true, `${step.mode}: vote stored`)

		if (step.hidden) {
			await page.locator('.sv-notice', { hasText: tr('Results hidden') }).waitFor()
			expect(await page.locator('.results-view').count() === 0, `${step.mode}: results shown although hidden`)
			const r = await request(creator, 'GET', `${API}/polls/${poll.id}/results`)
			expectEqual(r.status, 403, `${step.mode}: results API before closing`)
			await api(creator, 'POST', `/polls/${poll.id}/close`)
			await openApp(page, '/poll/' + poll.id)
			await page.locator('.sv-status-line', { hasText: tr('The poll is closed.') }).waitFor()
		} else {
			await page.locator('.sv-status-line', { hasText: tr('You have already voted.') }).waitFor()
		}
		await checkResults(page, step)

		// no second vote; no account name in what the results say
		const again = await request(creator, 'POST', `${API}/polls/${poll.id}/vote`, { payload: payload(poll, step.voter) })
		expect(again.status >= 400, `${step.mode}: a second vote was accepted`, again.status)
		const res = await request('e2e-owner', 'GET', `${API}/polls/${poll.id}/results`)
		expect(res.status === 200 && !/e2e-(voter|owner)/.test(res.text), `${step.mode}: results name an account`, res.text.slice(0, 200))
		await page.context().close()
	}

	// an outsider on a direct link
	const last = world.polls[world.polls.length - 1]
	const outsider = await world.page('e2e-outsider', 'phone', 'light')
	await openApp(outsider, '/poll/' + last.id)
	await until(() => outsider.locator('.sv-notice', { hasText: tr('Poll not found') }).isVisible(), 'outsider sees "Poll not found"')
	expect(await outsider.locator('.vote-form, .results-view').count() === 0, 'outsider sees a ballot or results')
}
