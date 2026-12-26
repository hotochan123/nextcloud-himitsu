// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Compares Himitsu's count with the reference, see run.sh. Usage: node check.mjs <empty temp folder>
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildCases, MODES } from './cases.mjs'
import { MUTANTS } from './mutants.mjs'
import { reference } from './reference.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const TMP = process.argv[2]
const MIN_CASES_PER_MODE = 1000

/** Situations the cases have to reach, or the check is red: [methods, situations] */
const MAJORITIES = MODES.slice(0, 3)
const REQUIRED = [
	[MODES, ['no votes', 'one vote', 'only ballots that do not fit', 'ballots that do not fit among others',
		'minimum turnout exactly met', 'minimum turnout met by one vote', 'minimum turnout missed by one vote',
		'closed without its minimum turnout', 'open and below its minimum turnout']],
	[MAJORITIES, ['tie for first place', 'tie for second place', 'tie for last place', 'exactly half', 'half a vote over half',
		'exactly two thirds', 'just below two thirds']],
	[['resistance'], ['tie for the lowest resistance', 'tie above the limit', 'average exactly at the limit',
		'average one point over the limit', 'limit 0 met', 'limit 0 missed', 'average needs more decimals']],
	[['consent'], ['nobody objects', 'only reservations', 'one single objection']],
	[['multiple_choice'], ['tie for most votes', 'one option with most votes']],
	[['ranked_choice'], ['won in round 1', 'won in round 2', 'won in round 3 or later', 'lot in round 1', 'lot in round 2', 'lot in round 3',
		'tie for last decided one round back', 'tie for last decided several rounds back', 'tie of 2 remaining options',
		'tie of 3 remaining options', 'tie of 4 remaining options', 'ranking of only some options']],
]

// -- comparing ---------------------------------------------------------------

/** Every value the reference names has to be there and equal; differences as [path, reference, server]. */
function differences(expected, actual, path = '') {
	if (expected instanceof Map) {
		// a list of options: each one exactly once, in any order, with its own text
		if (!Array.isArray(actual) || actual.length !== expected.size) {
			return [[path, `${expected.size} options`, actual]]
		}
		return [...expected].flatMap(([id, row]) => {
			const found = actual.filter((x) => x.optionId === id)
			return found.length === 1
				? differences({ ...row, text: `Option ${id}` }, found[0], `${path}[option]`)
				: [[`${path}[option]`, `option ${id} once`, actual]]
		})
	}
	if (Array.isArray(expected)) {
		return Array.isArray(actual) && actual.length === expected.length
			? expected.flatMap((x, i) => differences(x, actual[i], `${path}[]`))
			: [[path, expected, actual]]
	}
	if (expected !== null && typeof expected === 'object') {
		return actual !== null && typeof actual === 'object'
			? Object.keys(expected).flatMap((k) => differences(expected[k], actual[k], path ? `${path}.${k}` : k))
			: [[path, expected, actual]]
	}
	if (typeof expected === 'string' && /^\d+\.\d+$/.test(expected)) {
		return typeof actual === 'number' && Number(expected) === actual ? [] : [[path, expected, actual]]
	}
	return expected === actual ? [] : [[path, expected, actual]]
}

/** All cases against one set of server results. */
function compare(cases, serverLines) {
	const found = new Map() // kind of difference => {count, example}
	const reached = new Map(MODES.map((m) => [m, new Set()]))
	const lots = new Map() // poll, round and tied options => the option drawn
	const spread = new Set()
	let differing = 0

	cases.forEach((poll, i) => {
		const server = JSON.parse(serverLines[i])
		const problems = []
		if ('error' in server) {
			problems.push(['the count fails', 'a result', server.error])
		} else {
			const { result, notes } = reference(poll, (round, tied) => {
				const out = server.rounds?.[round - 1]?.eliminatedOptionId
				if (!tied.includes(out)) {
					problems.push(['lot', `one of ${tied}`, out])
					return tied[0]
				}
				const key = `${poll.pollId}|${round}|${[...tied].sort((a, b) => a - b)}`
				if ((lots.get(key) ?? out) !== out) {
					problems.push(['lot of the same poll, round and options', lots.get(key), out])
				}
				lots.set(key, out)
				if (poll.spread) spread.add(out)
				return out
			})
			notes.forEach((n) => reached.get(poll.mode).add(n))
			problems.push(...differences(result, server))
			if (server.type === 'multiple_choice' && server.counts?.some((x, n, all) => n > 0 && x.count > all[n - 1].count)) {
				problems.push(['order of the options', 'most votes first', server.counts])
			}
			if ('shuffleOf' in poll && serverLines[poll.shuffleOf] !== serverLines[i]) {
				problems.push(['same ballots in another order', JSON.parse(serverLines[poll.shuffleOf]), server])
			}
		}
		if (problems.length > 0) differing++
		for (const [path, expected, actual] of problems) {
			const kind = `${poll.mode}: ${path}`
			const size = JSON.stringify(poll).length
			const entry = found.get(kind) ?? { count: 0, size: Infinity }
			entry.count++
			if (size < entry.size) {
				Object.assign(entry, { size, poll, expected, actual, server })
			}
			found.set(kind, entry)
		}
	})
	return { found, reached, spread, differing }
}

// -- running -----------------------------------------------------------------

const text = (x) => JSON.stringify(x, (_, v) => (v instanceof Map ? Object.fromEntries(v) : v)) ?? 'missing'
const cases = buildCases()
const input = cases.map((c) => JSON.stringify(c)).join('\n') + '\n'
writeFileSync(join(TMP, 'cases.ndjson'), input)
mkdirSync(join(TMP, 'out'), { mode: 0o777 })

const stale = []
const mutants = MUTANTS.filter((m, i) => {
	const code = readFileSync(join(ROOT, 'lib', m.file), 'utf8')
	if (code.split(m.find).length !== 2) {
		stale.push(m)
		return false
	}
	m.key = `m${i}`
	cpSync(join(ROOT, 'lib'), join(TMP, m.key), { recursive: true })
	writeFileSync(join(TMP, m.key, m.file), code.replace(m.find, () => m.put))
	return true
})

// the app's own code and every wrong copy, each counted once, in one container without a network
execFileSync('docker', ['run', '--rm', '-i', '--network', 'none', '-u', `${process.getuid()}:${process.getgid()}`,
	'-v', `${ROOT}:/app:ro`, '-v', `${TMP}:/t`, 'php:8.3-cli', 'sh', '-c',
	`printf '%s\\n' /app/lib ${mutants.map((m) => `/t/${m.key}`).join(' ')} | xargs -P 6 -I{} sh -c 'php /app/dev/tally/count.php {} </t/cases.ndjson >/t/out/$(basename {}).ndjson'`,
], { stdio: ['ignore', 'inherit', 'inherit'] })
const resultsOf = (key) => readFileSync(join(TMP, 'out', `${key}.ndjson`), 'utf8').trimEnd().split('\n')

const own = resultsOf('lib')
if (own.length !== cases.length) {
	throw new Error(`count.php answered ${own.length} of ${cases.length} cases`)
}
const { found, reached, spread, differing } = compare(cases, own)

for (const mode of MODES) {
	console.log(`${mode}: ${cases.filter((c) => c.mode === mode).length} cases`)
}
console.log(`cases sha256 ${createHash('sha256').update(input).digest('hex').slice(0, 16)}`)

for (const [kind, { count, poll, expected, actual, server }] of found) {
	console.log(`\nDIFFERENCE ${kind} (${count}x), smallest case:`)
	console.log(`  poll      ${text(poll)}\n  reference ${text(expected)}\n  Himitsu   ${text(actual)}\n  result    ${text(server)}`)
}

const required = REQUIRED.flatMap(([modes, situations]) => modes.flatMap((m) => situations.map((s) => [m, s])))
const missing = required.filter(([m, s]) => !reached.get(m).has(s)).map(([m, s]) => `${m}: ${s}`)
missing.push(...MODES.filter((m) => cases.filter((c) => c.mode === m).length < MIN_CASES_PER_MODE).map((m) => `${m}: fewer than ${MIN_CASES_PER_MODE} cases`))
missing.forEach((m) => console.log(`NOT REACHED ${m}`))

// B, C and D are tied in the spread cases: the lot has to know all three
const oneSided = spread.size !== 3
if (oneSided) {
	console.log(`LOT over many polls it only ever falls on ${[...spread]}`)
}

const unnoticed = mutants.filter((m) => {
	const r = compare(cases, resultsOf(m.key))
	return r.found.size === 0 && r.spread.size === 3
})
unnoticed.forEach((m) => console.log(`NOT NOTICED a wrong copy of lib/${m.file}: ${m.name}`))
stale.forEach((m) => console.log(`STALE dev/tally/mutants.mjs "${m.name}": its code is not (exactly once) in lib/${m.file} any more, put the mistake into the new code`))

const total = required.length
console.log(`\nTally reference ${cases.length} cases, ${differing} differences, ${total - missing.length}/${total} boundary situations, `
	+ `${mutants.length - unnoticed.length}/${MUTANTS.length} wrong copies noticed`)
process.exit(found.size || missing.length || oneSided || unnoticed.length || stale.length ? 1 : 0)
