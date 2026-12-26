// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The reference count: what the result of a poll has to be, written from the rules (docs/FEATURES.md, "Voting
 * methods") and on purpose not from TallyService.php. Whoever changes a rule changes it here by hand as well;
 * never copy the server's way of counting over, or both share its mistakes.
 *
 * Whole numbers only. A number that is only shown (a percentage, an average) is a string with its exact decimals.
 */

const MAJORITIES = ['simple_majority', 'absolute_majority', 'two_thirds_majority']

/** num/den rounded half up to the given decimals, as a whole number of 10^-decimals. */
function rounded(num, den, decimals) {
	const n = BigInt(num) * 10n ** BigInt(decimals)
	const d = BigInt(den)
	return (2n * n + d) / (2n * d)
}

function decimalString(scaled, decimals) {
	const s = String(scaled).padStart(decimals + 1, '0')
	return s.slice(0, s.length - decimals) + '.' + s.slice(s.length - decimals)
}

const sign = (x) => (x > 0n ? 1 : x < 0n ? -1 : 0)

/** Rounded to these decimals, is a/b still below, equal to or above c/d as it exactly is? */
function sameSide([a, b], [c, d], decimals) {
	const exact = sign(BigInt(a) * BigInt(d) - BigInt(c) * BigInt(b))
	return sign(rounded(a, b, decimals) - rounded(c, d, decimals)) === exact
}

/** The fewest decimals, at least `from`, with which no pair [shown, compared with] reads wrong. */
function decimalsFor(pairs, from) {
	let decimals = from
	while (decimals < 12 && !pairs.every(([x, y]) => sameSide(x, y, decimals))) {
		decimals++
	}
	return decimals
}

const shown = (num, den, decimals) => decimalString(rounded(num, den, decimals), decimals)

// -- ballots -----------------------------------------------------------------

/**
 * What a stored ballot says, or null when it does not fit its poll. One key, named after the method:
 * majorities one option; multiple choice one to the allowed number of different options; ranked choice every
 * option once; resistance 0 to 10 for every option; consent an answer for every option.
 */
export function readBallot(poll, text) {
	let ballot
	try {
		ballot = JSON.parse(text)
	} catch {
		return null
	}
	if (ballot === null || typeof ballot !== 'object' || Array.isArray(ballot)) {
		return null
	}
	const kind = MAJORITIES.includes(poll.mode)
		? 'optionId'
		: { multiple_choice: 'selected', ranked_choice: 'ranking', resistance: 'scores', consent: 'consent' }[poll.mode]
	if (Object.keys(ballot).join() !== kind) {
		return null
	}
	const said = ballot[kind]
	const isOption = (x) => typeof x === 'number' && poll.options.includes(x)

	if (kind === 'optionId') {
		return isOption(said) ? said : null
	}
	if (kind === 'selected' || kind === 'ranking') {
		if (!Array.isArray(said) || !said.every(isOption) || new Set(said).size !== said.length) {
			return null
		}
		const allowed = poll.maxSelections || poll.options.length
		return (kind === 'ranking' ? said.length === poll.options.length : said.length >= 1 && said.length <= allowed) ? said : null
	}
	if (said === null || typeof said !== 'object' || Array.isArray(said)) {
		return null
	}
	const keys = Object.keys(said)
	const complete = keys.length === poll.options.length && poll.options.every((o) => keys.includes(String(o)))
	const fits = kind === 'scores'
		? (v) => Number.isInteger(v) && v >= 0 && v <= 10
		: (v) => ['yes', 'reservation', 'objection'].includes(v)
	return complete && keys.every((k) => fits(said[k])) ? said : null
}

// -- the methods -------------------------------------------------------------

const passed = (id) => ({ outcome: 'passed', leadingOptionIds: [id], winnerOptionId: id })
const rejected = (ids) => ({ outcome: 'rejected', leadingOptionIds: ids, winnerOptionId: null })
const tied = (ids) => ({ outcome: 'tie', leadingOptionIds: ids, winnerOptionId: null })
const without = (outcome) => ({ outcome, leadingOptionIds: [], winnerOptionId: null })

function majority(poll, ballots, note) {
	const votes = new Map(poll.options.map((o) => [o, 0]))
	let cast = 0
	for (const [times, option] of ballots) {
		votes.set(option, votes.get(option) + times)
		cast += times
	}
	const places = [...new Set(votes.values())].sort((a, b) => b - a)
	const at = (n) => poll.options.filter((o) => votes.get(o) === n)
	const most = places[0]
	const first = at(most)

	const required = { simple_majority: null, absolute_majority: 50, two_thirds_majority: 67 }[poll.mode]
	const enough = {
		simple_majority: true,
		absolute_majority: most > cast - most, // more than all the others together
		two_thirds_majority: most >= 2 * (cast - most), // at least twice as many as all the others together
	}[poll.mode]

	let verdict
	if (cast === 0) {
		verdict = without('no_votes')
	} else if (first.length > 1) {
		verdict = tied(first)
	} else {
		verdict = enough ? passed(first[0]) : rejected(first)
	}

	if (cast > 0) {
		if (first.length > 1) note('tie for first place')
		if (first.length === 1 && places.length > 1 && at(places[1]).length > 1) note('tie for second place')
		if (places.length > 2 && at(places.at(-1)).length > 1) note('tie for last place')
		if (first.length === 1 && 2 * most === cast) note('exactly half')
		if (2 * most === cast + 1) note('half a vote over half')
		if (3 * most === 2 * cast) note('exactly two thirds')
		if (3 * most === 2 * cast - 1) note('just below two thirds')
	}
	return {
		type: 'single_choice',
		totalVotes: cast,
		counts: new Map([...votes].map(([o, count]) => [o, { count, percent: cast ? shown(100 * count, cast, 1) : '0.0' }])),
		leadingPercent: cast ? shown(100 * most, cast, 1) : '0.0',
		requiredPercent: required,
		passed: verdict.outcome === 'passed',
		...verdict,
	}
}

function resistance(poll, ballots, note) {
	const people = ballots.reduce((n, [times]) => n + times, 0)
	const sum = new Map(poll.options.map((o) => [o, ballots.reduce((s, [times, scores]) => s + times * scores[o], 0)]))
	// everyone rates every option, so the lowest sum is the lowest average
	const lowest = Math.min(...sum.values())
	const best = poll.options.filter((o) => sum.get(o) === lowest)
	const within = (s) => people > 0 && s * 10 <= poll.threshold * people

	let verdict
	if (people === 0) {
		verdict = without('no_votes')
	} else if (!within(lowest)) {
		verdict = rejected(best)
	} else {
		verdict = best.length > 1 ? tied(best) : passed(best[0])
	}

	let decimals = 2
	if (people > 0) {
		const averages = [...sum.values()].map((s) => [s, people])
		decimals = decimalsFor(averages.flatMap((a) => [[a, [poll.threshold, 10]], [a, [lowest, people]]]), 2)
		if (best.length > 1) note(within(lowest) ? 'tie for the lowest resistance' : 'tie above the limit')
		if (lowest * 10 === poll.threshold * people) note('average exactly at the limit')
		if ([...sum.values()].some((s) => s * 10 > poll.threshold * people && (s - 1) * 10 <= poll.threshold * people)) note('average one point over the limit')
		if (poll.threshold === 0) note(lowest === 0 ? 'limit 0 met' : 'limit 0 missed')
		if (decimals > 2) note('average needs more decimals')
	}
	return {
		type: 'resistance',
		maxAverageResistanceAllowed: decimalString(BigInt(poll.threshold), 1),
		options: new Map([...sum].map(([o, s]) => [o, {
			averageResistance: people ? shown(s, people, decimals) : null,
			responses: people,
			passed: within(s),
		}])),
		totalRespondents: people,
		...verdict,
	}
}

function consent(poll, ballots, note) {
	const people = ballots.reduce((n, [times]) => n + times, 0)
	const rows = poll.options.map((o) => {
		const answers = { yes: 0, reservation: 0, objection: 0 }
		for (const [times, answer] of ballots) {
			answers[answer[o]] += times
		}
		if (people > 0 && answers.objection === 0) note(answers.yes === 0 ? 'only reservations' : 'nobody objects')
		if (people > 1 && answers.objection === 1) note('one single objection')
		return [o, { ...answers, responses: people, passed: people > 0 && answers.objection === 0 }]
	})
	return { type: 'consent', options: new Map(rows), totalRespondents: people, ...without(people ? null : 'no_votes') }
}

function multipleChoice(poll, ballots, note) {
	const people = ballots.reduce((n, [times]) => n + times, 0)
	const count = (o) => ballots.reduce((n, [times, chosen]) => n + (chosen.includes(o) ? times : 0), 0)
	const rows = poll.options.map((o) => [o, count(o)])
	const most = Math.max(...rows.map(([, n]) => n))
	const top = rows.filter(([, n]) => n === most)
	if (people > 0) note(top.length > 1 ? 'tie for most votes' : 'one option with most votes')
	return {
		type: 'multiple_choice',
		totalRespondents: people,
		counts: new Map(rows.map(([o, n]) => [o, { count: n, percent: people ? shown(100 * n, people, 1) : '0.0' }])),
		mostChosenOptionId: people > 0 && top.length === 1 ? top[0][0] : null,
		...without(people ? null : 'no_votes'),
	}
}

/**
 * Instant runoff. The lot is not computed here: `drawn(round, tiedIds)` says which option the server drew, and the
 * caller checks that the draw was allowed.
 */
function rankedChoice(poll, ballots, note, drawn) {
	const people = ballots.reduce((n, [times]) => n + times, 0)
	const past = []
	const rounds = []
	let running = poll.options
	let verdict = null

	while (verdict === null) {
		const votes = new Map(running.map((o) => [o, 0]))
		for (const [times, ranking] of ballots) {
			const choice = ranking.find((o) => votes.has(o))
			votes.set(choice, votes.get(choice) + times)
		}
		const round = {
			counts: new Map([...votes].map(([o, count]) => [o, { count, percent: people ? shown(100 * count, people, 1) : '0.0' }])),
			totalVotes: people,
			eliminatedOptionId: null,
			tieBreak: null,
			tiedOptionIds: [],
			lotOptionIds: [],
		}
		rounds.push(round)
		const number = rounds.length

		const winner = running.find((o) => votes.get(o) > people - votes.get(o))
		if (people === 0) {
			verdict = without('no_votes')
		} else if (winner !== undefined) {
			verdict = passed(winner)
			note(number === 1 ? 'won in round 1' : number === 2 ? 'won in round 2' : 'won in round 3 or later')
		} else if (new Set(votes.values()).size === 1) {
			verdict = tied(running)
			note(`tie of ${running.length} remaining options`)
		} else {
			const fewest = (ids, counts) => ids.filter((o) => counts.get(o) === Math.min(...ids.map((x) => counts.get(x))))
			let last = fewest(running, votes)
			let back = 0
			if (last.length > 1) {
				round.tiedOptionIds = last
				while (last.length > 1 && back < past.length) {
					back++
					last = fewest(last, past.at(-back))
				}
				if (last.length === 1) {
					round.tieBreak = 'previous'
					note(back === 1 ? 'tie for last decided one round back' : 'tie for last decided several rounds back')
				} else {
					round.tieBreak = 'lot'
					round.lotOptionIds = last
					note(`lot in round ${number}`)
					last = [drawn(number, last)]
				}
			}
			round.eliminatedOptionId = last[0]
			past.push(votes)
			running = running.filter((o) => o !== last[0])
		}
	}
	return { type: 'ranked_choice', rounds, totalRespondents: people, ...verdict }
}

// -- the whole result --------------------------------------------------------

/**
 * @param {object} poll a case of cases.mjs
 * @param {(round: number, tied: number[]) => number} drawn the option a ranked-choice lot sent out
 * @return {{result: object, notes: Set<string>}} result: lists of options as Maps by option id, shown numbers as
 *     decimal strings; notes: the boundary situations this case reached
 */
export function reference(poll, drawn) {
	const notes = new Set()
	const note = (what) => notes.add(what)
	const stored = poll.ballots.reduce((n, [times]) => n + times, 0)
	const ballots = poll.ballots.map(([times, text]) => [times, readBallot(poll, text)]).filter(([, said]) => said !== null)
	const voted = ballots.reduce((n, [times]) => n + times, 0)

	const method = { resistance, consent, multiple_choice: multipleChoice, ranked_choice: rankedChoice }[poll.mode] ?? majority
	const result = method(poll, ballots, note, drawn)

	if (voted === 0) note('no votes')
	if (voted === 1) note('one vote')
	if (stored > voted) note(voted === 0 ? 'only ballots that do not fit' : 'ballots that do not fit among others')
	if (poll.mode === 'ranked_choice' && poll.ballots.some(([, text]) => isPartialRanking(poll, text))) note('ranking of only some options')

	// whoever voted was eligible, even if they left the group before the poll closed
	const eligible = Math.max(poll.eligible, stored)
	const reached = eligible > 0 && voted * 100 >= poll.quorum * eligible
	result.turnout = {
		eligible,
		voted,
		invalid: stored - voted,
		percent: eligible ? shown(100 * voted, eligible, poll.quorum ? decimalsFor([[[100 * voted, eligible], [poll.quorum, 1]]], 1) : 1) : '0.0',
	}
	if (poll.quorum > 0) {
		result.quorum = { percent: poll.quorum, reached }
		if (voted * 100 === poll.quorum * eligible) note('minimum turnout exactly met')
		if (reached && (voted - 1) * 100 < poll.quorum * eligible) note('minimum turnout met by one vote')
		if (!reached && (voted + 1) * 100 >= poll.quorum * eligible) note('minimum turnout missed by one vote')
		if (!reached) {
			// no winner and nothing passed, whatever the votes say; the counts stay
			Object.assign(result, without(poll.closed ? 'not_valid' : 'turnout_pending'))
			if ('passed' in result) result.passed = false
			if ('mostChosenOptionId' in result) result.mostChosenOptionId = null
			if (poll.mode === 'consent') result.options.forEach((o) => { o.passed = false })
			note(poll.closed ? 'closed without its minimum turnout' : 'open and below its minimum turnout')
		}
	}
	return { result, notes }
}

function isPartialRanking(poll, text) {
	try {
		const { ranking } = JSON.parse(text)
		return Array.isArray(ranking) && ranking.length > 0 && ranking.length < poll.options.length && ranking.every((o) => poll.options.includes(o))
	} catch {
		return false
	}
}
