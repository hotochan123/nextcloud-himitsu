// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The polls both sides count. Everything comes from one fixed seed, so every run has the same cases.
 *
 * A case: { mode, options: [ids in poll order], ballots: [[times, stored JSON text], …], threshold, maxSelections,
 * quorum, eligible, closed, pollId }, for ranked choice also `shuffleOf` (index of the case with the same ballots
 * in another order) or `spread` (the same ballots under many poll ids, to see where the lot falls).
 */

export const MODES = ['simple_majority', 'absolute_majority', 'two_thirds_majority', 'resistance', 'consent', 'multiple_choice', 'ranked_choice']
const MAJORITIES = MODES.slice(0, 3)
const RANDOM_PER_MODE = 1200

/** mulberry32 */
function generator(seed) {
	return () => {
		seed = (seed + 0x6d2b79f5) | 0
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296
	}
}

export function buildCases() {
	const random = generator(20261221)
	const int = (from, to) => from + Math.floor(random() * (to - from + 1))
	const pick = (list) => list[int(0, list.length - 1)]
	const shuffled = (list) => {
		const out = [...list]
		for (let i = out.length - 1; i > 0; i--) {
			const j = int(0, i)
			;[out[i], out[j]] = [out[j], out[i]]
		}
		return out
	}

	const cases = []
	const add = (mode, options, ballots, more = {}) => cases.push({
		mode,
		options,
		ballots: ballots.filter(([times]) => times > 0).map(([times, b]) => [times, typeof b === 'string' ? b : JSON.stringify(b)]),
		threshold: 50,
		maxSelections: 0,
		quorum: 0,
		eligible: 300,
		closed: true,
		pollId: 7,
		...more,
	}) - 1

	const ids = (n) => Array.from({ length: n }, (_, i) => 11 + i)
	const each = (options, value) => Object.fromEntries(options.map((o, i) => [o, value(o, i)]))
	/** a ballot that puts the first option ahead (and, if everyone casts it, lets it pass) */
	const clear = (mode, options) => ({
		resistance: { scores: each(options, (_, i) => (i === 0 ? 0 : 8)) },
		consent: { consent: each(options, () => 'yes') },
		multiple_choice: { selected: [options[0]] },
		ranked_choice: { ranking: options },
	}[mode] ?? { optionId: options[0] })

	// -- majorities: every distribution of up to 6 votes on 2 to 4 options, then around one half and two thirds
	const distributions = (n, votes) => n === 1
		? [[votes]]
		: Array.from({ length: votes + 1 }, (_, i) => distributions(n - 1, votes - i).map((rest) => [i, ...rest])).flat()
	const single = (mode, counts) => add(mode, ids(counts.length), counts.map((n, i) => [n, { optionId: 11 + i }]), { eligible: 20000 })
	for (const mode of MAJORITIES) {
		for (const n of [2, 3, 4]) {
			for (let votes = 0; votes <= 6; votes++) {
				distributions(n, votes).forEach((counts) => single(mode, counts))
			}
		}
		for (const n of [5, 10, 49, 50, 500, 5000]) {
			const less = Math.floor(n / 2)
			for (const counts of [[n, n], [n + 1, n], [n, n + 1], [less, n, n - less], [less, n + 1, n - less], [less + 1, n, n - less]]) {
				single(mode, counts)
			}
		}
		for (const n of [2, 5, 7, 11, 33, 34, 100, 333, 3333]) {
			const less = Math.floor(n / 2)
			for (const counts of [[2 * n, n], [2 * n - 1, n], [2 * n + 1, n], [n + 1, 2 * n - 1], [less, n - less, 2 * n], [less, n - less, 2 * n - 1]]) {
				single(mode, counts)
			}
		}
	}

	// -- resistance: averages exactly at the limit and one point over it, alone and tied
	const withSum = (sum, people) => Array.from({ length: people }, (_, i) => Math.floor(sum / people) + (i < sum % people ? 1 : 0))
	for (const people of [1, 2, 3, 4, 7, 10, 40, 250]) {
		for (let threshold = 0; threshold <= 100; threshold += people > 10 ? 10 : 5) {
			const limit = Math.floor(threshold * people / 10)
			for (const sums of [[limit, limit + 1], [limit + 1, limit + 2], [limit + 1, limit, limit], [limit + 2, limit + 1, limit + 1]]) {
				if (Math.max(...sums) <= 10 * people) {
					const columns = sums.map((s) => withSum(s, people))
					add('resistance', ids(sums.length), columns[0].map((_, p) => [1, { scores: each(ids(sums.length), (o, i) => columns[i][p]) }]), { threshold })
				}
			}
		}
	}

	// -- consent: every distribution of up to 7 answers to one proposal
	for (let votes = 0; votes <= 7; votes++) {
		for (const counts of distributions(3, votes)) {
			add('consent', [11], counts.map((n, i) => [n, { consent: { 11: ['yes', 'reservation', 'objection'][i] } }]))
		}
	}

	// -- multiple choice: every set of up to 3 ballots on 3 options, with and without a limit of 2
	const multisets = (kinds, size, from = 0) => size === 0
		? [[]]
		: Array.from({ length: kinds - from }, (_, i) => multisets(kinds, size - 1, from + i).map((rest) => [from + i, ...rest])).flat()
	const choices = [[11], [12], [13], [11, 12], [13, 11], [12, 13], [13, 12, 11]]
	for (const maxSelections of [0, 2]) {
		for (let people = 0; people <= 3; people++) {
			for (const set of multisets(choices.length, people)) {
				add('multiple_choice', ids(3), set.map((i) => [1, { selected: choices[i] }]), { maxSelections })
			}
		}
	}

	// -- ranked choice: every set of up to 6 ballots on 3 options; few ballots on 4 to 6 options, where ties are frequent
	const orders = [[11, 12, 13], [11, 13, 12], [12, 11, 13], [12, 13, 11], [13, 11, 12], [13, 12, 11]]
	for (let people = 0; people <= 6; people++) {
		for (const set of multisets(orders.length, people)) {
			add('ranked_choice', ids(3), set.map((i) => [1, { ranking: orders[i] }]))
		}
	}
	add('ranked_choice', ids(4), ids(4).map((_, i) => [2, { ranking: [...ids(4).slice(i), ...ids(4).slice(0, i)] }]))
	for (let i = 0; i < 2000; i++) {
		const options = ids(int(4, 6))
		const ballots = Array.from({ length: int(2, 18) }, () => [1, { ranking: shuffled(options) }])
		const pollId = int(1, 5)
		const original = add('ranked_choice', options, ballots, { pollId })
		if (i % 4 === 0) {
			add('ranked_choice', options, shuffled(ballots), { pollId, shuffleOf: original })
		}
	}
	// B, C and D tied for last in round 1: over many polls the lot has to fall on each of them
	for (let pollId = 1; pollId <= 90; pollId++) {
		add('ranked_choice', ids(4), [[3, { ranking: [11, 12, 13, 14] }], ...[12, 13, 14].map((o) => [1, { ranking: [o, ...ids(4).filter((x) => x !== o)] }])], { pollId, spread: true })
	}

	// -- minimum turnout: for many sizes and every percentage the fewest votes that reach it, and one less
	let turn = 0
	for (const eligible of [3, 4, 5, 6, 7, 9, 10, 11, 12, 15, 17, 20, 21, 24, 30, 33, 40, 47, 50, 99, 100, 101, 232]) {
		for (let quorum = 1; quorum <= 100; quorum++) {
			const needed = Math.ceil(quorum * eligible / 100)
			const mode = MODES[turn++ % MODES.length]
			for (const votes of [needed, needed - 1]) {
				add(mode, ids(3), [[votes, clear(mode, ids(3))]], { quorum, eligible, closed: turn % 5 !== 0 })
			}
		}
	}

	// -- ballots that do not fit: alone, among good ones, and where counting them would reach the minimum turnout
	for (const mode of MODES) {
		const options = ids(3)
		const good = clear(mode, options)
		for (const bad of unfit(mode, options)) {
			add(mode, options, [[1, bad]], { maxSelections: 2 })
			add(mode, options, [[2, good], [3, bad]], { maxSelections: 2 })
			add(mode, options, [[2, good], [1, bad]], { maxSelections: 2, quorum: 60, eligible: 5 })
		}
	}
	// ranking only some options is no ballot: 4x A alone does not beat B and C
	add('ranked_choice', ids(3), [[4, { ranking: [11] }], [3, { ranking: [12, 13, 11] }], [2, { ranking: [13, 12, 11] }]])

	// -- random polls of every method
	for (const mode of MODES) {
		for (let i = 0; i < RANDOM_PER_MODE; i++) {
			// ids as in a real table: not starting at 1, not in poll order
			const start = int(1, 900)
			const options = shuffled(Array.from({ length: int(mode === 'consent' ? 1 : 2, pick([4, 6, 12])) }, (_, n) => start + n))
			const favourites = options.slice(0, int(1, options.length))
			const objecting = pick([0, 0.03, 0.3])
			const level = int(0, 8)
			const maxSelections = mode === 'multiple_choice' ? int(0, options.length) : 0
			const ballot = () => {
				const favourite = random() < 0.6 ? pick(favourites) : pick(options)
				switch (mode) {
				case 'resistance':
					return { scores: each(options, () => Math.min(10, level + int(0, 3))) }
				case 'consent':
					return { consent: each(options, () => (random() < objecting ? 'objection' : pick(['yes', 'yes', 'reservation']))) }
				case 'multiple_choice':
					return { selected: shuffled(options).slice(0, int(1, maxSelections || options.length)) }
				case 'ranked_choice':
					return { ranking: [favourite, ...shuffled(options.filter((o) => o !== favourite))] }
				default:
					return { optionId: favourite }
				}
			}
			const people = pick([0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 12, 20, 35, 60])
			const broken = random() < 0.25 ? unfit(mode, options) : null
			const ballots = Array.from({ length: people }, () => [1, broken && random() < 0.2 ? pick(broken) : ballot()])
			add(mode, options, ballots, {
				threshold: pick([0, 10, 25, 33, 50, 70, 100, 10 * level + 15]),
				maxSelections,
				quorum: random() < 0.6 ? 0 : int(1, 100),
				// now and then fewer than voted: people left the group before the poll closed
				eligible: random() < 0.1 ? int(0, people) : Math.max(3, people + int(0, people)),
				closed: random() < 0.7,
				pollId: int(1, 5000),
			})
		}
	}
	return cases
}

/** Ballots no version of the page can cast: hand-made, cut off, or of another poll or method. */
function unfit(mode, options) {
	const [a, b] = options
	const rest = options.slice(1)
	const json = JSON.stringify
	const any = ['', 'null', '5', 'not json', '[]', '{}', `[${a}]`, '{"x":1}', '{"optionId":', json({ optionId: null })]
	const perOption = (key, good, bads) => {
		const all = (value) => Object.fromEntries(options.map((o) => [o, value]))
		return [
			json({ [key]: null }),
			json({ [key]: options.map(() => good) }),
			json({ [key]: {} }),
			json({ [key]: Object.fromEntries(rest.map((o) => [o, good])) }),
			json({ [key]: { ...all(good), 99999: good } }),
			json({ [key]: { ...all(good), ['0' + a]: good } }),
			json({ [key]: { ...Object.fromEntries(rest.map((o) => [o, good])), ['0' + a]: good } }),
			json({ [key]: all(good), extra: 1 }),
			...bads.map((bad) => json({ [key]: { ...all(good), [a]: bad } })),
		]
	}
	switch (mode) {
	case 'resistance':
		return [...any, ...perOption('scores', 3, [-1, 11, 2.5, '3', null, true, [3]])]
	case 'consent':
		return [...any, ...perOption('consent', 'yes', ['no', 'YES', '', 1, null, ['yes']])]
	case 'multiple_choice':
		return [...any, ...[[], [a, a], [99999], [String(a)], [a, null], 'all', a, null, [...options, a]].map((selected) => json({ selected }))]
	case 'ranked_choice':
		return [...any, ...[[], options.slice(0, -1), [...rest, b], [...options, a], [...rest, 99999], options.map(String), 'x', a, null].map((ranking) => json({ ranking }))]
	default:
		return [...any, ...[99999, String(a), a + 0.5, [a], true, { id: a }].map((optionId) => json({ optionId })), json({ optionId: a, again: a }), json({ selected: [a] })]
	}
}
