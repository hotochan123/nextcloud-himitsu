// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case vote: one poll per mode for e2e-team; e2e-owner votes through the API, e2e-voter in the browser on a
// laptop, a tablet and a phone (touch), light and dark. Checked: the confirm dialog (cancel saves nothing; Cancel,
// Escape, the X and a click beside the box give the keyboard focus back to "Cast binding vote"), the
// limit of the multiple choice, no result for anybody (page and API) until the poll is closed, then the expected numbers, no second
// vote, no account name in the results, an outsider on a direct link, and a voter who leaves the group with the ballot open.

import { api, expect, expectEqual, openApp, press, request, setMember, sleep, API, TEAM, tr, trn, until } from '../lib/harness.mjs'
import { OPTIONS, expectNoResultYet, fillBallot, resultsText, submitBallot } from '../lib/flows.mjs'

const RUN = Date.now().toString(36)
const [A, B, C] = OPTIONS

// mode, poll extras, device and scheme of the voter, the owner's vote (by option text), the voter's ballot,
// and what the results must show afterwards
// built per language run: the expected texts come from tr() / trn()
const plan = () => [
	{ mode: 'simple_majority', device: 'phone', scheme: 'light', owner: A, voter: A,
		expect: { share: { [A]: [2, 100], [B]: [0, 0], [C]: [0, 0] }, winner: A, verdict: tr('Passed') } },
	{ mode: 'absolute_majority', extra: { quorumPercent: 50 }, device: 'tablet', scheme: 'dark', owner: B, voter: B,
		expect: { share: { [A]: [0, 0], [B]: [2, 100], [C]: [0, 0] }, winner: B, verdict: tr('Passed'), text: [tr('Minimum turnout {percent} % reached', { percent: 50 })] } },
	{ mode: 'two_thirds_majority', device: 'laptop', scheme: 'light', owner: C, voter: C,
		expect: { share: { [A]: [0, 0], [B]: [0, 0], [C]: [2, 100] }, winner: C, verdict: tr('Passed') } },
	{ mode: 'multiple_choice', extra: { maxSelections: 2 }, device: 'phone', scheme: 'dark', owner: [A, B], voter: [A, C],
		expect: { share: { [A]: [2, 100], [B]: [1, 50], [C]: [1, 50] }, most: A } },
	{ mode: 'resistance', extra: { thresholdPercent: 50 }, device: 'tablet', scheme: 'light',
		owner: { [A]: 2, [B]: 8, [C]: 5 }, voter: { [A]: 4, [B]: 10, [C]: 5 },
		expect: { avg: { [A]: 'Ø 3', [B]: 'Ø 9', [C]: 'Ø 5' }, winner: A, verdict: tr('Passed') } },
	{ mode: 'consent', device: 'phone', scheme: 'light', cancelFirst: true,
		owner: { [A]: 'yes', [B]: 'yes', [C]: 'objection' }, voter: { [A]: 'yes', [B]: 'reservation', [C]: 'yes' },
		expect: { consent: {
			[A]: [tr('Passed'), trn('%n agrees', '%n agree', 2), trn('%n concern', '%n concerns', 0), trn('%n objection', '%n objections', 0)],
			[B]: [tr('Passed'), trn('%n agrees', '%n agree', 1), trn('%n concern', '%n concerns', 1)],
			[C]: [tr('Blocked'), trn('%n objection', '%n objections', 1)],
		} } },
	{ mode: 'ranked_choice', device: 'laptop', scheme: 'dark', closeEveryWay: true, owner: [C, A, B], voter: [C, B, A],
		expect: { share: { [C]: [2, 100], [A]: [0, 0] }, text: [trn('“{option}” wins after %n round.', '“{option}” wins after %n rounds.', 1, { option: C })] } },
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
	expect(text.includes(tr('{count} of {total}', { count: 2, total: 3 }) + ' ' + trn('eligible voters has voted', 'eligible voters have voted', 2)), `${label}: turnout 2 of 3`, text)
	const row = (t) => page.locator('.results-view .sv-bar-row', { has: page.locator('.sv-br-name', { hasText: t }) }).first()
	for (const [t, [count, percent]] of Object.entries(step.expect.share || {})) {
		expectEqual((await row(t).locator('.sv-br-pct').innerText()).trim(), tr('{count} of {total} · {percent} %', { count, total: 2, percent }), `${label}: share of ${t}`)
	}
	if (step.expect.most) {
		expectEqual(await page.locator('.results-view .sv-win-badge').allInnerTexts().then((b) => b.map((s) => s.trim())), [tr('Most votes')], `${label}: badges`)
		expectEqual(await page.locator('.results-view .is-win .sv-br-text').allInnerTexts(), [step.expect.most], `${label}: marked option`)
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
		await page.locator('.vote-form').waitFor()
		await expectNoResultYet(page, false, `${step.mode} before the vote`)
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
			await expectFocusOnSubmit(page, `${step.mode}: after a tap on Cancel`)
		}
		if (step.closeEveryWay) {
			await closeEveryWay(page)
			expectEqual((await api(creator, 'GET', '/polls/' + poll.id)).hasVoted, false, `${step.mode}: closing the dialog saved a vote`)
		}
		await submitBallot(page, true)
		expectEqual((await api(creator, 'GET', '/polls/' + poll.id)).hasVoted, true, `${step.mode}: vote stored`)

		await expectNoResultYet(page, true, `${step.mode} after the vote`)
		for (const uid of [creator, 'e2e-owner', 'e2e-voter2']) {
			for (const path of ['results', 'results/export']) {
				expectEqual((await request(uid, 'GET', `${API}/polls/${poll.id}/${path}`)).status, 403, `${step.mode}: ${path} for ${uid} before closing`)
			}
		}
		// no second vote
		const again = await request(creator, 'POST', `${API}/polls/${poll.id}/vote`, { payload: payload(poll, step.voter) })
		expect(again.status >= 400, `${step.mode}: a second vote was accepted`, again.status)

		await api(creator, 'POST', `/polls/${poll.id}/close`)
		await openApp(page, '/poll/' + poll.id)
		await page.locator('.sv-status-line', { hasText: tr('The poll is closed.') }).waitFor()
		expectEqual(await page.locator('.sv-until-end').count(), 0, `${step.mode}: the notice on open results after closing`)
		await checkResults(page, step)
		// no account name in what the results say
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

	// taken out of the group while the ballot is open: the poll is gone for this account; the page says that the vote
	// was not saved and shows no ballot any more
	const left = await world.poll('e2e-owner', { title: 'E2E Nicht mehr dabei', mode: 'simple_majority', options: [A, B], closesAt: Math.floor(Date.now() / 1000) + 3600 })
	const voter = await world.page('e2e-voter', 'phone', 'dark')
	await voter.clock.install()
	await openApp(voter, '/poll/' + left.id)
	await press(voter, voter.locator('.vote-form').getByText(A, { exact: true }))
	await press(voter, voter.locator('.vote-form .sv-submit'))
	await voter.locator('.sv-backdrop').waitFor()
	try {
		await setMember('e2e-voter', TEAM, false)
		await press(voter, voter.locator('.sv-dialog__actions button').last())
		await voter.locator('[role="alert"], .toastify', { hasText: tr('Your vote could not be saved.') }).first().waitFor()
		await voter.locator('.sv-notice', { hasText: tr('Poll not found') }).waitFor()
		// past the deadline the page does not ask again: the ballot would come back for a moment each time
		let asked = 0
		voter.on('request', (r) => { if (r.url().endsWith('/polls/' + left.id)) asked++ })
		await voter.clock.fastForward('01:05:00')
		await sleep(1000)
		expectEqual(asked, 0, 'requests at the deadline of a poll that is gone')
	} finally {
		await setMember('e2e-voter', TEAM, true)
	}
	expectEqual(await voter.locator('.vote-form, .sv-backdrop').count(), 0, 'a ballot after leaving the group')
	expectEqual((await api('e2e-voter', 'GET', '/polls/' + left.id)).hasVoted, false, 'a refused vote was stored')
}

async function expectFocusOnSubmit(page, what) {
	const focused = await until(() => page.evaluate(() => document.activeElement?.matches('.vote-form .sv-submit') || false), `${what}: focus on "Cast binding vote"`, 3000)
	expect(focused, `${what}: the focus is not on "Cast binding vote"`)
}

/*
 * Laptop, mouse and keyboard: the confirm dialog is closed without voting by Cancel, Escape, the X and a click on the
 * backdrop beside the box; each time the keyboard focus goes back to "Cast binding vote", so Enter opens it again.
 */
async function closeEveryWay(page) {
	const submit = page.locator('.vote-form .sv-submit')
	const dialog = page.locator('.sv-dialog')
	const ways = [
		['Cancel', () => dialog.getByRole('button', { name: tr('Cancel') }).click()],
		['Escape', () => page.keyboard.press('Escape')],
		['the X', () => dialog.getByRole('button', { name: tr('Close') }).click()],
		['a click beside the box', async () => {
			// halfway between the backdrop's left edge and the box (the backdrop is the content area, not the window)
			const box = await dialog.boundingBox()
			const back = await page.locator('.sv-backdrop').boundingBox()
			await page.mouse.click(back.x + (box.x - back.x) / 2, box.y + box.height / 2)
		}],
	]
	await submit.click()
	for (const [name, close] of ways) {
		await dialog.waitFor()
		await close()
		await dialog.waitFor({ state: 'detached' })
		await expectFocusOnSubmit(page, `ranked_choice: after ${name}`)
		// the focus is where the user goes on: Enter opens the dialog again
		await page.keyboard.press('Enter')
	}
	await dialog.waitFor()
	await dialog.getByRole('button', { name: tr('Cancel') }).click()
	await dialog.waitFor({ state: 'detached' })
}
