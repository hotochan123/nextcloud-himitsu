// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case verdict: closed polls that have no winner say so and carry no winner badge: a majority poll and a consent
// poll nobody voted in, and an absolute majority whose leader has exactly half; and one poll per kind of result that missed its minimum turnout. (A 1:1 tie: cases close and layout.)
// A two-thirds majority of 2 to 1 shows the same count and percentage in the bar and in the verdict.
// Two resistance polls, one above and one exactly at the highest allowed average, name that threshold in the verdict.
// The polls belong to e2e-voter2, who creates only these and one in layout.

import { TEAM, api, expect, expectEqual, openApp, runLanguage, tr, trn } from '../lib/harness.mjs'
import { OPTIONS, resultsText } from '../lib/flows.mjs'

const RUN = Date.now().toString(36)
const OWNER = 'e2e-voter2'

/** Nothing on the page may look like a winner. */
export async function expectNoWinner(page, what) {
	const view = page.locator('.results-view')
	expectEqual(await view.locator('.sv-win-badge, .is-win, .sv-win-ico').count(), 0, `${what}: marks of a winner`)
	expect(!(await view.innerText()).includes(tr('Passed')), `${what}: says "Passed"`, await view.innerText())
}

/** Polls where one of three has voted, with a minimum turnout of 50 %: without it, the first option would win or pass. */
async function missedTurnout(world) {
	const ballots = {
		simple_majority: (id) => ({ optionId: id[0] }),
		multiple_choice: (id) => ({ selected: [id[0]] }),
		resistance: (id) => ({ scores: { [id[0]]: 0, [id[1]]: 5, [id[2]]: 9 } }),
		consent: (id) => ({ consent: { [id[0]]: 'yes', [id[1]]: 'reservation', [id[2]]: 'objection' } }),
		ranked_choice: (id) => ({ ranking: id }),
	}
	const polls = []
	for (const [mode, ballot] of Object.entries(ballots)) {
		const poll = await world.poll(OWNER, { title: `E2E Zu wenige ${mode} ${RUN}`, mode, options: OPTIONS, quorumPercent: 50 })
		await api('e2e-voter', 'POST', `/polls/${poll.id}/vote`, { payload: ballot(poll.options.map((o) => o.id)) })
		polls.push(poll)
	}
	return polls
}

/** The verdict box: its title, above the numbers, inside the page. */
async function expectUndecided(page, poll, source) {
	const what = `${poll.mode}: ${source}`
	await openApp(page, '/poll/' + poll.id)
	const text = await resultsText(page)
	const box = page.locator('.results-view .sv-verdict')
	expectEqual((await box.locator('b').innerText()).trim(), tr(source), what)
	await expectNoWinner(page, what)
	expect(!text.includes(tr('Blocked')), `${what}: says "Blocked"`, text)
	expect(text.includes(tr('{count} of {total}', { count: 1, total: 3 }) + ' ' + trn('eligible voters has voted', 'eligible voters have voted', 1)), `${what}: turnout`, text)
	const rows = page.locator('.results-view').locator('.sv-bar-row, .sv-consent-item')
	expectEqual(await rows.count(), OPTIONS.length, `${what}: the votes of every option`)
	const [b, r] = [await box.boundingBox(), await rows.first().boundingBox()]
	expect(b.y + b.height < r.y, `${what}: the verdict stands above the votes`, [b, r])
	const cut = await box.evaluate((el) => [el.scrollWidth - el.clientWidth, el.getBoundingClientRect().right - document.documentElement.clientWidth])
	expect(cut[0] <= 0 && cut[1] <= 0, `${what}: the verdict runs past its box or the page`, cut)
}

const PROPOSAL = 'Wohnungsbaugenossenschaftsversammlung am Donnerstagabend'

/** Two resistance polls: the best average is 3.33 with a threshold of 3, and exactly 2.5 with 2.5. */
async function thresholds(world) {
	const polls = []
	for (const [limit, scores] of [[3, [3, 3, 4]], [2.5, [2, 3]]]) {
		const poll = await world.poll(OWNER, { title: `E2E Schwelle ${limit} ${RUN}`, mode: 'resistance', options: [PROPOSAL, 'Birne'], thresholdPercent: limit * 10 })
		const [a, b] = poll.options.map((o) => o.id)
		for (const [i, score] of scores.entries()) {
			await api(['e2e-voter', 'e2e-voter2', 'e2e-owner'][i], 'POST', `/polls/${poll.id}/vote`, { payload: { scores: { [a]: score, [b]: 9 } } })
		}
		polls.push(poll)
	}
	return polls
}

/** The verdict box says exactly `wanted`, and nothing of it runs past the box or the page. */
async function expectVerdictText(page, poll, wanted, what) {
	await openApp(page, '/poll/' + poll.id)
	await resultsText(page)
	const box = page.locator('.results-view .sv-verdict')
	const said = (await box.innerText()).replace(/\s+/g, ' ')
	expect(said.includes(wanted), `${what}: the verdict names average and threshold`, said)
	const cut = await box.evaluate((el) => [el.scrollWidth - el.clientWidth, el.getBoundingClientRect().right - document.documentElement.clientWidth])
	expect(cut[0] <= 0 && cut[1] <= 0, `${what}: the verdict runs past its box or the page`, cut)
}

export async function verdict(world) {
	const single = await world.poll(OWNER, { title: `E2E Ohne Stimmen ${RUN}`, mode: 'simple_majority', options: OPTIONS })
	const consent = await world.poll(OWNER, { title: `E2E Konsent ohne Stimmen ${RUN}`, mode: 'consent', options: OPTIONS })
	const half = await world.poll(OWNER, { title: `E2E Genau die Hälfte ${RUN}`, mode: 'absolute_majority', options: OPTIONS,
		voters: [{ type: 'group', id: TEAM }, { type: 'user', id: 'e2e-outsider' }] })
	const votes = { 'e2e-voter2': 0, 'e2e-outsider': 0, 'e2e-owner': 1, 'e2e-voter': 2 }
	for (const [uid, i] of Object.entries(votes)) {
		await api(uid, 'POST', `/polls/${half.id}/vote`, { payload: { optionId: half.options[i].id } })
	}
	const two = await world.poll(OWNER, { title: `E2E Zwei Drittel ${RUN}`, mode: 'two_thirds_majority', options: [PROPOSAL, 'Birne'] })
	for (const [uid, i] of [['e2e-owner', 0], ['e2e-voter', 0], ['e2e-voter2', 1]]) {
		await api(uid, 'POST', `/polls/${two.id}/vote`, { payload: { optionId: two.options[i].id } })
	}
	const thirds = await world.poll(OWNER, { title: `E2E Konsent 1 1 1 ${RUN}`, mode: 'consent', options: [PROPOSAL] })
	for (const [uid, answer] of [['e2e-owner', 'yes'], ['e2e-voter', 'reservation'], ['e2e-voter2', 'objection']]) {
		await api(uid, 'POST', `/polls/${thirds.id}/vote`, { payload: { consent: { [thirds.options[0].id]: answer } } })
	}
	const missed = await missedTurnout(world)
	const [above, exactly] = await thresholds(world)
	const phone = await world.page('e2e-voter', 'phone', 'light')
	for (const poll of [single, consent, thirds, half, two, above, exactly, ...missed]) await api(OWNER, 'POST', `/polls/${poll.id}/close`)

	const laptop = await world.page(OWNER, 'laptop', 'dark')
	for (const page of [phone, laptop]) {
		const title = page.locator('.results-view .sv-verdict b')

		await openApp(page, '/poll/' + single.id)
		await resultsText(page)
		expectEqual((await title.innerText()).trim(), tr('No votes cast'), 'majority without votes: verdict')
		await expectNoWinner(page, 'majority without votes')

		await openApp(page, '/poll/' + consent.id)
		await resultsText(page)
		expectEqual((await title.innerText()).trim(), tr('No votes cast'), 'consent without votes: verdict')
		const chips = await page.locator('.results-view .sv-consent-item .sv-chip').allInnerTexts()
		expectEqual(chips.map((s) => s.trim()), OPTIONS.map(() => tr('No responses')), 'consent without votes: a chip per option')
		await expectNoWinner(page, 'consent without votes')

		// one answer of each kind: three equal parts, and no rest at the end of the bar
		await openApp(page, '/poll/' + thirds.id)
		const bar = await page.locator('.results-view .sv-kbar').evaluate((el) => {
			const r = el.getBoundingClientRect(), css = getComputedStyle(el)
			return { rest: r.right - parseFloat(css.borderRightWidth) - el.lastElementChild.getBoundingClientRect().right, parts: [...el.children].map((c) => c.getBoundingClientRect().width) }
		})
		expect(Math.abs(bar.rest) <= 0.5 && Math.max(...bar.parts) - Math.min(...bar.parts) <= 0.5 && bar.parts[0] > 50, 'consent 1 / 1 / 1: the bar is not filled by three equal parts', bar)

		await openApp(page, '/poll/' + half.id)
		const text = await resultsText(page)
		expectEqual((await title.innerText()).trim(), tr('Rejected – no winner'), 'half in an absolute majority: verdict')
		expect(text.includes(trn('“{option}” has {count} of %n vote cast ({percent} %) — the required threshold was not reached.', '“{option}” has {count} of %n votes cast ({percent} %) — the required threshold was not reached.', 4, { option: OPTIONS[0], count: 2, percent: 50 })), 'half in an absolute majority: names the leader and its share', text)
		await expectNoWinner(page, 'half in an absolute majority')

		const number = (en) => (runLanguage() === 'en' ? en : en.replace('.', ','))
		await expectVerdictText(page, two, trn('“{option}” has {count} of %n vote cast ({percent} %).', '“{option}” has {count} of %n votes cast ({percent} %).', 3, { option: PROPOSAL, count: 2, percent: number('66.7') }), 'two to one')
		expectEqual((await page.locator('.results-view .sv-br-pct').allInnerTexts()).map((s) => s.trim()),
			[[2, '66.7'], [1, '33.3']].map(([count, p]) => tr('{count} of {total} · {percent} %', { count, total: 3, percent: number(p) })), 'two to one: the figures beside the bars')
		const fills = await page.locator('.results-view .sv-fill').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().width / el.parentElement.getBoundingClientRect().width * 1000) / 10))
		expect(Math.abs(fills[0] - 66.7) < 0.5 && Math.abs(fills[1] - 33.3) < 0.5, 'two to one: bars as long as the share', fills)
		await expectVerdictText(page, above, tr('Even “{option}” is above the threshold of {threshold} with an average of {average}.', { option: PROPOSAL, threshold: '3', average: number('3.33') }), 'above the threshold')
		await expectVerdictText(page, exactly, tr('“{option}” has the lowest resistance with an average of {average}, not above the threshold of {threshold}.', { option: PROPOSAL, threshold: number('2.5'), average: number('2.5') }), 'exactly at the threshold')

		for (const poll of missed) await expectUndecided(page, poll, 'Not valid – minimum turnout not reached')
	}
}
