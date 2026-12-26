import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { formatNumber, formatRounded, isTied, isUndecided, leadingRows, resultVerdict, roundSentence, sharedMostVotes, shareOf } from './resultVerdict.js'
import { GERMAN, useEnglish, useGerman } from './testL10n.js'

const counts = (...texts) => texts.map((text, i) => ({ optionId: i + 1, text, count: 1 }))
const winner = (outcome, ids) => (outcome === 'passed' ? ids[0] : null)
// every option has `count` of `totalVotes`
const single = (outcome, ids, texts, count, totalVotes, percent) => ({
	type: 'single_choice', outcome, leadingOptionIds: ids, winnerOptionId: winner(outcome, ids), totalVotes,
	counts: counts(...texts).map(c => ({ ...c, count, percent })),
})
const resistance = (outcome, ids, maxAverageResistanceAllowed = 5) => ({
	type: 'resistance', outcome, leadingOptionIds: ids, winnerOptionId: winner(outcome, ids), maxAverageResistanceAllowed,
	options: [1.25, 1.25, 8].map((averageResistance, i) => ({ optionId: i + 1, text: 'ABC'[i], averageResistance })),
})
const ranked = (outcome, ids, rounds) => ({
	type: 'ranked_choice', outcome, leadingOptionIds: ids, winnerOptionId: winner(outcome, ids),
	rounds: Array.from({ length: rounds }, () => ({ counts: counts('A', 'B') })),
})
const box = (r) => {
	const v = resultVerdict(r)
	return [v.tone, v.title, v.text]
}

test('a tie names up to three options, more are counted; neutral, with the share of each', () => {
	useEnglish()
	assert.deepEqual(box(single('tie', [1, 2], ['A', 'B', 'C'], 2, 5, 40)), ['neutral', 'Tie between “A” and “B” – no decision', 'Each has 2 of 5 votes cast (40 %).'])
	assert.equal(box(single('tie', [1, 2, 3], ['A', 'B', 'C'], 1, 3, 33.3))[1], 'Tie between “A”, “B” and “C” – no decision')
	assert.equal(box(single('tie', [1, 2, 3, 4], ['A', 'B', 'C', 'D'], 1, 4, 25))[1], 'Tie between 4 options – no decision')
	useGerman()
	assert.deepEqual(box(single('tie', [1, 2, 3], ['A', 'B', 'C'], 1, 3, 33.3)), ['neutral', 'Gleichstand zwischen „A“, „B“ und „C“ – keine Entscheidung', 'Jede davon hat 1 von 3 abgegebenen Stimmen (33,3 %).'])
	assert.equal(box(single('tie', [1, 2, 3, 4], ['A', 'B', 'C', 'D'], 1, 4, 25))[1], 'Gleichstand zwischen 4 Optionen – keine Entscheidung')
	useEnglish()
})

test('option texts that look like placeholders or HTML show as typed', () => {
	assert.equal(box(single('tie', [1, 2], ['{b} %n', '<b>&'], 1, 2, 50))[1], 'Tie between “{b} %n” and “<b>&” – no decision')
})

test('resistance and ranked choice word their tie', () => {
	assert.deepEqual(box(resistance('tie', [1, 2])).slice(1), ['Tie between “A” and “B” – no decision', 'Each has the lowest resistance with an average of 1.25, not above the threshold of 5.'])
	assert.deepEqual(box(ranked('tie', [1, 2], 2)).slice(1), ['Tie between “A” and “B” – no decision', 'After 2 rounds all remaining options have the same number of votes.'])
	assert.match(box(ranked('tie', [1, 2], 1))[2], /^After 1 round all/)
})

test('without votes: "No votes cast" in every method, neutral', () => {
	for (const type of ['single_choice', 'multiple_choice', 'resistance', 'consent', 'ranked_choice']) {
		assert.deepEqual(box({ type, outcome: 'no_votes', leadingOptionIds: [], winnerOptionId: null }), ['neutral', 'No votes cast', ''])
	}
	useGerman()
	assert.equal(box({ type: 'consent', outcome: 'no_votes' })[1], 'Keine Stimmen abgegeben')
	useEnglish()
})

test('a missed minimum turnout: not valid once closed, no decision yet while open, in every method', () => {
	const types = [
		{ type: 'single_choice', counts: counts('A', 'B'), leadingPercent: 50 }, { type: 'multiple_choice', counts: counts('A') },
		{ type: 'resistance', options: [{ optionId: 1, text: 'A', averageResistance: 1 }] },
		{ type: 'consent', options: [{ optionId: 1, text: 'A', yes: 2 }] }, { type: 'ranked_choice', rounds: [{ counts: counts('A', 'B') }] },
	]
	for (const r of types) {
		const missed = (outcome) => ({ ...r, outcome, leadingOptionIds: [], winnerOptionId: null })
		useEnglish()
		assert.deepEqual(box(missed('not_valid')), ['warn', 'Not valid – minimum turnout not reached', 'No option has won or passed. The votes below are for information only.'])
		assert.deepEqual(box(missed('turnout_pending')).slice(0, 2), ['neutral', 'No decision yet – minimum turnout not reached so far'])
		assert.ok(isUndecided(missed('not_valid')) && isUndecided(missed('turnout_pending')))
		assert.equal(isTied(missed('not_valid'), 1), false)
		useGerman()
		assert.equal(box(missed('not_valid'))[1], 'Nicht gültig – Mindestbeteiligung nicht erreicht')
	}
	useEnglish()
	assert.equal(isUndecided(single('passed', [1], ['A', 'B'], 1, 2, 60)), false)
})

test('passed and rejected keep their words', () => {
	assert.deepEqual(box(single('passed', [2], ['A', 'B'], 2, 3, 66.7)), ['info', 'Passed', '“B” has 2 of 3 votes cast (66.7 %).'])
	assert.deepEqual(box(single('rejected', [2], ['A', 'B'], 2, 5, 40)), ['error', 'Rejected – no winner', '“B” has 2 of 5 votes cast (40 %) — the required threshold was not reached.'])
	assert.deepEqual(box(single('passed', [1], ['{count} %n'], 1, 1, 100)).slice(2), ['“{count} %n” has 1 of 1 vote cast (100 %).'])
	assert.deepEqual(box(resistance('passed', [1])), ['info', 'Passed', '“A” has the lowest resistance with an average of 1.25, not above the threshold of 5.'])
	assert.deepEqual(box(resistance('rejected', [3])), ['error', 'No proposal passed', 'Even “C” is above the threshold of 5 with an average of 8.'])
	assert.deepEqual(box(resistance('rejected', [1, 2], 0)), ['error', 'No proposal passed', 'Even the lowest average resistance, 1.25, is above the threshold of 0.'])
	assert.deepEqual(box(ranked('passed', [2], 1)), ['info', 'Winner (instant runoff)', '“B” wins after 1 round.'])
})

test('the figures beside a bar: count and share in the number style of the account', () => {
	const share = (count, total, percent) => shareOf(total, { count, percent })
	assert.equal(share(8, 10, 80), '8 of 10 · 80 %')
	assert.equal(share(2, 3, 66.7), '2 of 3 · 66.7 %')
	assert.equal(share(0, 0, 0), '0 %')
	useGerman()
	assert.equal(share(2, 3, 66.7), '2 von 3 · 66,7 %')
	useEnglish()
})

test('multiple choice: only a shared first place says why no option is marked', () => {
	const said = (outcome, mostChosenOptionId) => sharedMostVotes({ type: 'multiple_choice', outcome, mostChosenOptionId }) !== ''
	assert.equal(said(null, null), true)
	assert.equal(said(null, 3), false)
	for (const outcome of ['no_votes', 'not_valid', 'turnout_pending']) assert.equal(said(outcome, null), false)
})

test('multiple choice and consent with votes have no overall verdict', () => {
	assert.equal(resultVerdict({ type: 'multiple_choice', outcome: null, leadingOptionIds: [], counts: counts('A') }), null)
	assert.equal(resultVerdict({ type: 'consent', outcome: null, leadingOptionIds: [], options: [] }), null)
})

test('only the options sharing first place are marked as tied, a single leader never', () => {
	const tie = single('tie', [1, 3], ['A', 'B', 'C'], 1, 2, 40)
	assert.deepEqual([1, 2, 3].map((id) => isTied(tie, id)), [true, false, true])
	assert.deepEqual(leadingRows(tie).map((o) => o.text), ['A', 'C'])
	assert.equal(isTied(single('passed', [1], ['A', 'B'], 1, 2, 60), 1), false)
	assert.equal(isTied(single('rejected', [1], ['A', 'B'], 1, 2, 40), 1), false)
})

test('numbers follow the locale of the account', () => {
	useGerman()
	assert.equal(formatNumber(66.7, 1), '66,7')
	useEnglish()
	assert.equal(formatNumber(66.7, 1), '66.7')
})

test('an average with more decimals from the server is shown with all of them', () => {
	const above = { ...resistance('rejected', [1], 3), options: [{ optionId: 1, text: 'A', averageResistance: 3.004 }] }
	assert.equal(box(above)[2], 'Even “A” is above the threshold of 3 with an average of 3.004.')
	useGerman()
	assert.equal(box(above)[2], 'Auch „A“ liegt mit Ø 3,004 über der Schwelle von 3.')
	assert.deepEqual([65.96, 66, 3.004, 0].map(formatRounded), ['65,96', '66', '3,004', '0'])
	useEnglish()
})

test('resistance: every verdict names the threshold in the number style of the account, option texts stay as typed', () => {
	const one = (outcome, limit, text = 'A') => box({ ...resistance(outcome, [1], limit), options: [{ optionId: 1, text, averageResistance: 2.5 }] })[2]
	assert.equal(one('passed', 2.5), '“A” has the lowest resistance with an average of 2.5, not above the threshold of 2.5.')
	assert.equal(one('rejected', 0, '{threshold}'), 'Even “{threshold}” is above the threshold of 0 with an average of 2.5.')
	useGerman()
	assert.equal(one('passed', 2.5), '„A“ hat mit Ø 2,5 den geringsten Widerstand und liegt nicht über der Schwelle von 2,5.')
	assert.equal(box(resistance('tie', [1, 2], 3))[2], 'Jede davon hat mit Ø 1,25 den geringsten Widerstand und liegt nicht über der Schwelle von 3.')
	assert.equal(box(resistance('rejected', [1, 2], 1))[2], 'Selbst der geringste Widerstand liegt mit Ø 1,25 über der Schwelle von 1.')
	useEnglish()
})

test('ranked choice: the sentence of a round says who drops out and why, and names every tied option', () => {
	const sentence = (eliminatedOptionId, tiedOptionIds, lotOptionIds, texts = ['A', 'B', 'C', 'D']) => roundSentence({ counts: counts(...texts), eliminatedOptionId, tiedOptionIds, lotOptionIds })
	assert.equal(sentence(2, [], []), '“B” drops out.')
	assert.equal(sentence(2, [2, 3], []), '“B” drops out: as many votes as “C”, but fewer in an earlier round.')
	assert.equal(sentence(2, [2, 3, 4], []), '“B” drops out: as many votes as “C” and “D”, but fewer in an earlier round.')
	assert.equal(sentence(3, [1, 2, 3, 4], [1, 2, 3, 4]), '“C” drops out: tied with “A”, “B” and “D”, decided by lot.')
	assert.equal(sentence(2, [2, 3, 4], [2, 3]), '“B” drops out: as many votes as “D”, but fewer in an earlier round. Also tied with “C”, decided by lot.')
	assert.equal(sentence(null, [], []), '')
	assert.equal(sentence(1, [1, 2], [1, 2], ['{others} %n', '<b>&']), '“{others} %n” drops out: tied with “<b>&”, decided by lot.')
	useGerman()
	assert.equal(sentence(2, [], []), '„B“ scheidet aus.')
	assert.equal(sentence(2, [2, 3, 4], []), '„B“ scheidet aus: gleich viele Stimmen wie „C“ und „D“, aber weniger in einer früheren Runde.')
	assert.equal(sentence(3, [2, 3], [2, 3]), '„C“ scheidet aus: Gleichstand mit „B“, das Los hat entschieden.')
	assert.equal(sentence(2, [2, 3, 4], [2, 3]), '„B“ scheidet aus: gleich viele Stimmen wie „D“, aber weniger in einer früheren Runde. Auch Gleichstand mit „C“, hier hat das Los entschieden.')
	useEnglish()
})

test('page and CSV word the rounds the same, in English and German', () => {
	const plain = (s) => s.replace(/\{[a-z]+\}|%(\d\$)?s/g, '_')
	const pairs = (mark) => Object.entries(GERMAN.translations).filter(([k]) => /drops out[.:]/.test(k) && k.includes(mark)).map(([k, v]) => [plain(k), plain(v)]).sort()
	assert.equal(pairs('{option}').length, 4)
	assert.deepEqual(pairs('{option}'), pairs('s drops out'))
})

// the server's sentence is the title and the text of the page's verdict box; only the placeholders differ
test('page, mail, notification and CSV word a verdict the same, in English and German', () => {
	const phpText = readFileSync(new URL('../lib/Service/ResultText.php', import.meta.url), 'utf8')
	const jsText = readFileSync(new URL('./resultVerdict.js', import.meta.url), 'utf8')
	const plain = (s) => s.replace(/%%/g, '%').replace(/\{[a-z]+\}|%(\d\$)?s/g, '_').replace(/decision\.(?=_|$)/g, 'decision').replace(/Entscheidung\.$/, 'Entscheidung').replace(/(not reached|nicht erreicht|No votes cast|abgegeben)\.$/, '$1')
	const about = /votes? cast|wins after|average|Tie between|After %n|^Passed$|^Rejected|^No proposal|^Winner|^Not valid|^No option has won|^No votes/
	const said = (code, open) => Object.entries(GERMAN.translations)
		.filter(([k]) => about.test(k.replace(/^_/, '')) && code.includes(open + k.replace(/^_/, '').split('_::_')[0] + "'"))
		.map(([k, x]) => JSON.stringify([plain(k), [x].flat().map(plain)])).sort()
	const [page, server] = [said(jsText, "t('himitsu', '").concat(said(jsText, "n('himitsu', '")).sort(), said(phpText, "->t('").concat(said(phpText, "->n('")).sort()]
	assert.ok(page.length >= 15, String(page.length))
	assert.deepEqual(server, page)
})
