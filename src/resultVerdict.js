// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The verdict box of the result page as data, without Vue so it runs under node:test. It only words what the
// server decided (outcome, leadingOptionIds, winnerOptionId of TallyService::tally()); mail, notification and CSV
// say the same in the same words (lib/Service/ResultText.php).

import { getCanonicalLocale } from '@nextcloud/l10n'
import { n, t } from './l10n.js'

// Up to this many tied options are named, more are counted (their rows are marked in the list).
const NAMED_TIES = 3

// A number with at most `digits` decimals in the style of the page locale (de: comma).
export function formatNumber(value, digits) {
	return new Intl.NumberFormat(getCanonicalLocale(), { maximumFractionDigits: digits }).format(Number(value))
}

// A number the server rounded for display (average, turnout), with every decimal it sent: it adds some where
// fewer would contradict the decision (3.004 above a limit of 3).
export function formatRounded(value) {
	return formatNumber(value, 12)
}

// Resistance poll: the highest average that still passes, as set in the wizard (at most one decimal).
function threshold(results) {
	return formatNumber(results.maxAverageResistanceAllowed, 1)
}

/** The figures beside a bar: count and share of all votes (or participants), "8 of 10 · 80 %"; without any "0 %". */
export function shareOf(total, row) {
	const percent = formatRounded(row.percent)
	return total > 0
		? t('himitsu', '{count} of {total} · {percent} %', { count: row.count, total, percent })
		: `${percent} %`
}

/** The sentence under the bars of a multiple choice whose first place is shared, so that no option is marked. */
export function sharedMostVotes(results) {
	return results.outcome === null && results.mostChosenOptionId === null
		? t('himitsu', 'Several options share the most votes, so none is highlighted.')
		: ''
}

function rowsOf(results) {
	return results.counts ?? results.options ?? results.rounds?.at(-1)?.counts ?? []
}

/** The options in first place, in the order of the list. */
export function leadingRows(results) {
	const ids = results.leadingOptionIds ?? []
	return rowsOf(results).filter(o => ids.includes(o.optionId))
}

/** Is this option one of several in first place? Its row then carries the "Tied" chip. */
export function isTied(results, optionId) {
	return results.outcome === 'tie' && results.leadingOptionIds.includes(optionId)
}

function tieTitle(names) {
	if (names.length > NAMED_TIES) {
		return n('himitsu', 'Tie between %n option – no decision', 'Tie between %n options – no decision', names.length)
	}
	const [a, b, c] = names
	return names.length === 3
		? t('himitsu', 'Tie between “{a}”, “{b}” and “{c}” – no decision', { a, b, c })
		: t('himitsu', 'Tie between “{a}” and “{b}” – no decision', { a, b })
}

function tieText(results, first) {
	switch (results.type) {
	case 'single_choice':
		return n('himitsu', 'Each has {count} of %n vote cast ({percent} %).', 'Each has {count} of %n votes cast ({percent} %).', results.totalVotes, { count: first.count, percent: formatRounded(first.percent) })
	case 'resistance':
		return t('himitsu', 'Each has the lowest resistance with an average of {average}, not above the threshold of {threshold}.', { average: formatRounded(first.averageResistance), threshold: threshold(results) })
	default:
		return n('himitsu', 'After %n round all remaining options have the same number of votes.', 'After %n rounds all remaining options have the same number of votes.', results.rounds.length)
	}
}

// “A”, “B” and “C”
function quoted(names) {
	const items = names.map(option => t('himitsu', '“{option}”', { option }))
	const last = items.pop()
	return items.length ? t('himitsu', '{list} and {last}', { list: items.join(', '), last }) : last
}

/**
 * Ranked choice: which option drops out in this round and, when several were tied for last, why this one. Names every
 * tied option. Empty for the round the count ends in. The CSV says the same (ResultText::roundOut()).
 */
export function roundSentence(round) {
	const out = round.eliminatedOptionId
	if (out === null) return ''
	const names = ids => quoted(ids.map(id => round.counts.find(c => c.optionId === id).text))
	const option = names([out])
	const lot = round.lotOptionIds.filter(id => id !== out)
	// tied now, but ahead of the eliminated option in an earlier round
	const ahead = round.tiedOptionIds.filter(id => id !== out && !lot.includes(id))
	if (lot.length && ahead.length) {
		return t('himitsu', '{option} drops out: as many votes as {ahead}, but fewer in an earlier round. Also tied with {others}, decided by lot.', { option, ahead: names(ahead), others: names(lot) })
	}
	if (lot.length) return t('himitsu', '{option} drops out: tied with {others}, decided by lot.', { option, others: names(lot) })
	if (ahead.length) return t('himitsu', '{option} drops out: as many votes as {others}, but fewer in an earlier round.', { option, others: names(ahead) })
	return t('himitsu', '{option} drops out.', { option })
}

/**
 * Did the poll miss its minimum turnout? Then there is no winner and nothing passed or was blocked, in any method;
 * the verdict stands above the numbers.
 */
export function isUndecided(results) {
	return ['not_valid', 'turnout_pending'].includes(results.outcome)
}

/**
 * { tone, icon, title, text } of the verdict box, null when the result has no overall verdict (multiple choice and
 * consent with votes). tone = the sv-notice variant: ties and polls without votes are no error, so neutral;
 * a missed minimum turnout has the tone of its chip.
 */
export function resultVerdict(results) {
	const leading = leadingRows(results)
	const option = leading[0]?.text
	if (results.outcome === 'not_valid') {
		return { tone: 'warn', icon: 'alert', title: t('himitsu', 'Not valid – minimum turnout not reached'), text: t('himitsu', 'No option has won or passed.') + ' ' + t('himitsu', 'The votes below are for information only.') }
	}
	if (results.outcome === 'turnout_pending') {
		return { tone: 'neutral', icon: 'info', title: t('himitsu', 'No decision yet – minimum turnout not reached so far'), text: t('himitsu', 'The result only counts once enough people have voted.') }
	}
	if (results.outcome === 'no_votes') {
		return { tone: 'neutral', icon: 'info', title: t('himitsu', 'No votes cast'), text: '' }
	}
	if (results.outcome === 'tie') {
		return { tone: 'neutral', icon: 'info', title: tieTitle(leading.map(o => o.text)), text: tieText(results, leading[0]) }
	}
	if (results.outcome === 'passed') {
		const passed = (title, text) => ({ tone: 'info', icon: 'check-circle', title, text })
		switch (results.type) {
		case 'single_choice':
			return passed(t('himitsu', 'Passed'), n('himitsu', '“{option}” has {count} of %n vote cast ({percent} %).', '“{option}” has {count} of %n votes cast ({percent} %).', results.totalVotes, { option, count: leading[0].count, percent: formatRounded(leading[0].percent) }))
		case 'resistance':
			return passed(t('himitsu', 'Passed'), t('himitsu', '“{option}” has the lowest resistance with an average of {average}, not above the threshold of {threshold}.', { option, average: formatRounded(leading[0].averageResistance), threshold: threshold(results) }))
		default:
			return passed(t('himitsu', 'Winner (instant runoff)'), n('himitsu', '“{option}” wins after %n round.', '“{option}” wins after %n rounds.', results.rounds.length, { option }))
		}
	}
	if (results.outcome === 'rejected') {
		const rejected = (title, text) => ({ tone: 'error', icon: 'alert', title, text })
		if (results.type === 'single_choice') {
			return rejected(t('himitsu', 'Rejected – no winner'), n('himitsu', '“{option}” has {count} of %n vote cast ({percent} %) — the required threshold was not reached.', '“{option}” has {count} of %n votes cast ({percent} %) — the required threshold was not reached.', results.totalVotes, { option, count: leading[0].count, percent: formatRounded(leading[0].percent) }))
		}
		const average = formatRounded(leading[0].averageResistance)
		return rejected(t('himitsu', 'No proposal passed'), leading.length > 1
			? t('himitsu', 'Even the lowest average resistance, {average}, is above the threshold of {threshold}.', { average, threshold: threshold(results) })
			: t('himitsu', 'Even “{option}” is above the threshold of {threshold} with an average of {average}.', { option, average, threshold: threshold(results) }))
	}
	return null
}
