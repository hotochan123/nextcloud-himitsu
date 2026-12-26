import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
	MODES, SINGLE_CHOICE_MODES, CONSENT_ANSWERS, filledOptions, step1Valid, minOptions, optionsProblem, optionRows, MAX_OPTIONS, maxSelectable,
	clampMaxSelections, parseMaxSelectionsInput, selectionLimitHint, selectionLimitProblem, fewerOptionsNote, quorumValid, closesAtSeconds, deadlineProblem, buildCreatePayload, draftContent,
	excess, optionProblem, MAX_TITLE, MAX_DESCRIPTION, MAX_OPTION, MAX_VOTER_ENTRIES,
	thresholdValid, effectiveMax, hasSelectionLimit, openOptions, ballotStarted, canSubmitVote, buildVotePayload, msUntilReload, msUntilListReload, MIN_ELIGIBLE_VOTERS, voterEntries, voterLabel, peopleSearchError,
} from './pollRules.js'
import { useEnglish, useGerman, useGermanFormal } from './testL10n.js'

const team = { id: 'staff', type: 'group', label: 'staff (Gruppe)' }

test('mode catalogue: the seven modes in their two groups', () => {
	assert.deepEqual(MODES.map(m => m.id), ['simple_majority', 'absolute_majority', 'two_thirds_majority', 'multiple_choice', 'resistance', 'consent', 'ranked_choice'])
	assert.deepEqual(MODES.filter(m => m.group === 'consensus').map(m => m.kind), ['slider', 'consent', 'ranked'])
	assert.deepEqual(SINGLE_CHOICE_MODES, MODES.filter(m => m.kind === 'radio').map(m => m.id))
})

test('the three answers of a consent poll, in the order of the ballot, in the language of the page', () => {
	useEnglish()
	assert.deepEqual(CONSENT_ANSWERS.map(a => [a.value, a.icon, a.label]), [['yes', 'check', 'Agree'], ['reservation', 'minus', 'Concerns'], ['objection', 'block', 'Objection']])
	useGerman()
	assert.deepEqual(CONSENT_ANSWERS.map(a => a.label), ['Zustimmung', 'Bedenken', 'Einspruch'])
	useEnglish()
})

// ---- Create wizard ----

test('filledOptions drops empty and blank rows, keeps the text as typed', () => {
	assert.deepEqual(filledOptions(['', ' Ja ', '   ', 'Nein']), [' Ja ', 'Nein'])
})

test('step 2: consent takes 1 to 50 options, every other mode 2 to 50; blank rows do not count', () => {
	const filled = (count) => ['', ...Array.from({ length: count }, (_, i) => `Option ${i + 1}`), '  ']
	assert.equal(MAX_OPTIONS, 50)
	for (const { id } of MODES) {
		const min = id === 'consent' ? 1 : 2
		assert.equal(minOptions(id), min, id)
		for (const [count, problem] of [[0, 'few'], [min - 1, 'few'], [min, null], [50, null], [51, 'many']]) {
			assert.equal(optionsProblem(filled(count), id), problem, `${id}: ${count}`)
		}
	}
})

test('option rows: another mode adds the rows it needs and keeps what is typed', () => {
	assert.deepEqual(optionRows(['A'], 'simple_majority'), ['A', ''])
	assert.deepEqual(optionRows(['A'], 'consent'), ['A'])
	assert.deepEqual(optionRows(['A', '', 'C'], 'resistance'), ['A', '', 'C'])
})

test('a draft is begun once anything differs from the untouched wizard; blanks and empty rows do not count', () => {
	const untouched = { title: '', description: '', mode: 'simple_majority', thresholdDisplay: 5, maxSelections: null, limitUnreadable: false, selectedVoters: [], peopleTerm: '', quorumPercent: 0, quorumUnreadable: false, closesAt: '', options: ['', ''] }
	const begun = (change) => draftContent({ ...untouched, ...change }) !== draftContent(untouched)
	for (const change of [{ title: 'A' }, { description: 'A' }, { mode: 'consent' }, { thresholdDisplay: 6 }, { maxSelections: 2 }, { limitUnreadable: true }, { selectedVoters: [team] }, { peopleTerm: 'Ann' }, { quorumPercent: 50 }, { quorumPercent: '' }, { quorumUnreadable: true }, { closesAt: '2026-12-24T10:00' }, { options: ['', 'Ja'] }]) {
		assert.equal(begun(change), true, JSON.stringify(change))
	}
	for (const change of [{}, { title: '  ' }, { description: '\n' }, { peopleTerm: ' ' }, { options: ['', '', ' '] }]) {
		assert.equal(begun(change), false, JSON.stringify(change))
	}
})

test('maxSelectable is the option count, at least 2 and at most 50', () => {
	assert.equal(maxSelectable(0), 2)
	assert.equal(maxSelectable(2), 2)
	assert.equal(maxSelectable(5), 5)
	assert.equal(maxSelectable(51), 50)
})

test('clampMaxSelections keeps the limit within 2 and the option count', () => {
	assert.equal(clampMaxSelections(3, 5), 3)
	assert.equal(clampMaxSelections(1, 5), 2)
	assert.equal(clampMaxSelections(9, 5), 5)
	assert.equal(clampMaxSelections('', 5), 2)
	assert.equal(clampMaxSelections('abc', 5), 2)
	assert.equal(clampMaxSelections(4, 1), 2)
	assert.deepEqual([0, 2, 5, 51].map(n => clampMaxSelections(null, n)), [2, 2, 5, 50], 'none typed: every option')
})

test('typed selection limit: empty or nonsense is none, else the number as typed', () => {
	for (const v of ['', '  ', 'x', '-']) assert.equal(parseMaxSelectionsInput(v), null, v)
	for (const [v, n] of [['3', 3], [' 3.7 ', 3], ['9', 9], ['1', 1], ['0', 0], ['-3', -3], ['50', 50], ['51', 51]]) {
		assert.equal(parseMaxSelectionsInput(v), n, v)
	}
})

test('a selection limit below 2 or above 50 is named, in every language', () => {
	assert.equal(selectionLimitProblem(null), '')
	const said = () => [-3, 0, 1, 2, 50, 51].map(selectionLimitProblem)
	const wanted = (low, high) => [low, low, low, '', '', high]
	assert.deepEqual(said(), wanted('Multiple choice must allow at least 2 options.', 'A poll has at most 50 options.'))
	for (const german of [useGerman, useGermanFormal]) {
		german()
		assert.deepEqual(said(), wanted('Bei der Mehrfachauswahl müssen mindestens 2 Optionen erlaubt sein.', 'Eine Abstimmung hat höchstens 50 Optionen.'))
	}
	useEnglish()
})

test('step 2 says when there are fewer options than the limit, from two options on', () => {
	assert.deepEqual([[5, 0], [5, 1], [5, 5], [3, 5], [2, 2]].map(([max, count]) => fewerOptionsNote(max, count)), ['', '', '', '', ''])
	assert.equal(fewerOptionsNote(null, 3), '')
	assert.equal(fewerOptionsNote(5, 3), 'You allowed at most 5 options, but there are only 3. All of them may be ticked.')
	assert.equal(fewerOptionsNote(3, 2), 'You allowed at most 3 options, but there are only 2. All of them may be ticked.')
	useGerman()
	assert.equal(fewerOptionsNote(5, 3), 'Du hast höchstens 5 Optionen erlaubt, es gibt aber nur 3. Alle dürfen angekreuzt werden.')
	useGermanFormal()
	assert.equal(fewerOptionsNote(5, 3), 'Sie haben höchstens 5 Optionen erlaubt, es gibt aber nur 3. Alle dürfen angekreuzt werden.')
	useEnglish()
})

test('the hint below the selection limit names the number of options only once enough are filled in', () => {
	const hint = selectionLimitHint
	assert.deepEqual([hint(null, 0), hint(null, 5)], Array(2).fill('Empty = all options may be ticked.'))
	const short = 'Eligible voters may tick up to 2 options (they do not have to pick that many).'
	assert.deepEqual([hint(2, 0), hint(2, 1)], [short, short])
	assert.equal(hint(5, 3), 'Eligible voters may tick up to 5 options (they do not have to pick that many).')
	assert.equal(hint(2, 2), 'Eligible voters may tick up to 2 of 2 options (they do not have to pick that many).')
	assert.equal(hint(2, 5), 'Eligible voters may tick up to 2 of 5 options (they do not have to pick that many).')
	for (const german of [useGerman, useGermanFormal]) {
		german()
		assert.equal(hint(2, 0), 'Wahlberechtigte dürfen bis zu 2 Optionen ankreuzen (sie müssen nicht so viele wählen).')
		assert.equal(hint(2, 5), 'Wahlberechtigte dürfen bis zu 2 von 5 Optionen ankreuzen (sie müssen nicht so viele wählen).')
	}
	useEnglish()
})

test('minimum turnout: whole percent from 0 to 100, empty is none', () => {
	for (const v of [0, 1, 7, 50, 100, '']) assert.equal(quorumValid(v), true, String(v))
	for (const v of [-1, 101, 12.5, 0.1, NaN, null, undefined, 'abc']) assert.equal(quorumValid(v), false, String(v))
	assert.equal(buildCreatePayload(form({ quorumPercent: '' })).quorumPercent, 0)
	assert.equal(buildCreatePayload(form({ quorumPercent: 100 })).quorumPercent, 100)
})

test('the limits are those of the server', () => {
	const php = (f) => readFileSync(new URL('../lib/' + f, import.meta.url), 'utf8')
	const service = php('Service/PollService.php')
	assert.match(service, new RegExp('mb_strlen\\(\\$title\\) > ' + MAX_TITLE + '\\)'))
	assert.match(service, new RegExp('mb_strlen\\(\\$description\\) > ' + MAX_DESCRIPTION + '\\)'))
	assert.match(service, new RegExp('mb_strlen\\(\\$t\\) > ' + MAX_OPTION + '\\)'))
	assert.match(service, new RegExp('count\\(\\$optionTexts\\) > ' + MAX_OPTIONS + '\\)'))
	assert.match(php('Constants.php'), new RegExp('MAX_VOTER_ENTRIES = ' + MAX_VOTER_ENTRIES + ';'))
})

test('too many characters, counted as the server does: trimmed, an emoji is one', () => {
	assert.equal(excess('', 5), 0)
	assert.equal(excess('abcde', 5), 0)
	assert.equal(excess('abcdefg', 5), 2)
	assert.equal(excess(' \t\n abcde \r\n\0\x0B', 5), 0)
	assert.equal(excess('ab de', 4), 1)
	assert.equal(excess('🗳'.repeat(255), MAX_TITLE), 0)
	assert.equal(excess('🗳'.repeat(256), MAX_TITLE), 1)
	// PHP's trim() leaves a no-break space, so it counts
	assert.equal(excess('abcde\u00a0', 5), 1)
})

test('options: a long one and those past the 50th filled one are named by row', () => {
	const x = (n) => 'x'.repeat(n)
	assert.deepEqual([x(500), x(501), '', '  ' + x(500) + ' '].map((_, i, all) => optionProblem(all, i)), [null, 'long', null, null])
	assert.equal(optionsProblem([x(500), 'B'], 'simple_majority'), null)
	assert.equal(optionsProblem([x(501), 'B'], 'simple_majority'), 'long')
	assert.equal(optionsProblem([x(501)], 'simple_majority'), 'few')
	const many = ['', ...Array.from({ length: 52 }, (_, i) => 'Option ' + (i + 1)), '']
	assert.deepEqual(many.flatMap((_, i) => optionProblem(many, i) ? [i] : []), [51, 52])
})

test('deadline: must be after now, as the server compares whole seconds; a year of five digits is no date', () => {
	const now = new Date(2026, 11, 23, 10, 30, 0).getTime()
	assert.equal(deadlineProblem('', now), null)
	assert.equal(deadlineProblem('2026-12-23T10:31', now), null)
	assert.equal(deadlineProblem('2026-12-23T10:30', now), 'past')
	assert.equal(deadlineProblem('2026-12-23T10:30', now + 900), 'past')
	assert.equal(deadlineProblem('2026-12-23T10:30', now - 1000), null)
	assert.equal(deadlineProblem('0002-12-23T10:30', now), 'past')
	assert.equal(deadlineProblem('12026-12-23T10:30', now), 'unreadable')
})

test('deadline: datetime-local to Unix seconds, empty or invalid is 0', () => {
	assert.equal(closesAtSeconds(''), 0)
	assert.equal(closesAtSeconds('kein Datum'), 0)
	assert.equal(closesAtSeconds('2026-11-20T18:30'), Math.floor(new Date(2026, 10, 20, 18, 30).getTime() / 1000))
})

const form = (over = {}) => ({
	title: 'Budget 2027',
	description: 'Bitte bis Freitag',
	mode: 'simple_majority',
	selectedVoters: [team, { id: 'dave', type: 'user', name: 'Dave D.', label: 'Dave D.' }],
	options: [' Ja ', '', 'Nein', '  '],
	thresholdDisplay: 5,
	maxSelections: 2,
	quorumPercent: 30,
	closesAt: '',
	...over,
})

test('create payload: the body the server gets', () => {
	assert.deepEqual(buildCreatePayload(form()), {
		title: 'Budget 2027',
		description: 'Bitte bis Freitag',
		mode: 'simple_majority',
		voters: [{ type: 'group', id: 'staff' }, { type: 'user', id: 'dave' }],
		options: [' Ja ', 'Nein'],
		thresholdPercent: 0,
		maxSelections: 0,
		quorumPercent: 30,
		closesAt: 0,
	})
})

test('create payload: threshold display 0–10 is sent as 0–100', () => {
	const sent = (thresholdDisplay, mode = 'resistance') => buildCreatePayload(form({ mode, thresholdDisplay })).thresholdPercent
	assert.deepEqual([0, 2.5, 5, 7, 10].map(v => sent(v)), [0, 25, 50, 70, 100])
	// every tenth arrives as a whole number, whatever the floating point product is
	for (let i = 0; i <= 100; i++) {
		assert.equal(sent(Number((i / 10).toFixed(1))), i)
	}
	// no limit in the other modes, even with the hidden field left empty
	assert.equal(sent(5, 'simple_majority'), 0)
	assert.equal(sent('', 'consent'), 0)
})

test('resistance limit: 0 to 10 with at most one decimal; an empty field is refused', () => {
	for (let i = 0; i <= 100; i++) {
		assert.equal(thresholdValid(Number((i / 10).toFixed(1))), true, String(i / 10))
	}
	for (const v of ['', null, undefined, NaN, -1, -0.1, 10.1, 11, 2.55, 0.01, 'abc']) {
		assert.equal(thresholdValid(v), false, String(v))
	}
})

test('create payload: selection limit only for multiple choice, clamped', () => {
	const five = ['A', 'B', 'C', 'D', 'E']
	assert.equal(buildCreatePayload(form({ mode: 'multiple_choice', options: five, maxSelections: 3 })).maxSelections, 3)
	assert.equal(buildCreatePayload(form({ mode: 'multiple_choice', options: five, maxSelections: 1 })).maxSelections, 2)
	assert.equal(buildCreatePayload(form({ mode: 'multiple_choice', options: five, maxSelections: 9 })).maxSelections, 5)
	assert.equal(buildCreatePayload(form({ mode: 'resistance', options: five, maxSelections: 3 })).maxSelections, 0)
})

test('create payload: a circle in the list and a deadline', () => {
	const body = buildCreatePayload(form({ selectedVoters: [{ id: 'c1', type: 'circle', label: 'x' }], closesAt: '2026-11-20T18:30' }))
	assert.deepEqual(body.voters, [{ type: 'circle', id: 'c1' }])
	assert.equal('sourceType' in body, false)
	assert.equal(body.closesAt, closesAtSeconds('2026-11-20T18:30'))
})

test('step 1: title and at least 3 eligible voters', () => {
	assert.equal(MIN_ELIGIBLE_VOTERS, 3)
	assert.equal(step1Valid('Budget', [team], 3), true)
	assert.equal(step1Valid('Budget', [team], 2), false)
	assert.equal(step1Valid('Budget', [team], null), false)
	assert.equal(step1Valid('  ', [team], 5), false)
	assert.equal(step1Valid('Budget', [], 5), false)
})

test('voter entries: only type and id go to the server', () => {
	assert.deepEqual(voterEntries([{ id: 'a', type: 'user', label: 'A', name: 'A' }, team]), [{ type: 'user', id: 'a' }, { type: 'group', id: 'staff' }])
	assert.deepEqual(voterEntries(undefined), [])
})

test('voter label: groups and teams marked, people by name', () => {
	useEnglish()
	assert.equal(voterLabel({ type: 'group', label: 'Staff' }), 'Staff (group)')
	assert.equal(voterLabel({ type: 'circle', label: 'Board' }), 'Board (team)')
	assert.equal(voterLabel({ type: 'user', label: 'Dave D.' }), 'Dave D.')
	assert.equal(voterLabel({ type: 'user', label: 'Olga O.', self: true }), 'Me (Olga O.)')
	useGerman()
	assert.equal(voterLabel({ type: 'group', label: 'Staff' }), 'Staff (Gruppe)')
	assert.equal(voterLabel({ type: 'user', label: 'Olga O.', self: true }), 'Ich (Olga O.)')
	useEnglish()
})

// ---- Ballot ----

const opts = [1, 2, 3, 4]
const state = (over = {}) => ({
	singleChoice: null,
	multiChoice: [],
	resistance: { 1: 0, 2: 0, 3: 0, 4: 0 },
	consent: { 1: 'yes', 2: 'yes', 3: 'yes', 4: 'yes' },
	ranking: opts.slice(),
	rankingDecided: false,
	...over,
})

test('effective limit and real limit', () => {
	assert.equal(effectiveMax(0, 4), 4)
	assert.equal(effectiveMax(2, 4), 2)
	assert.equal(hasSelectionLimit(0, 4), false)
	assert.equal(hasSelectionLimit(2, 4), true)
	assert.equal(hasSelectionLimit(4, 4), false)
})

for (const mode of SINGLE_CHOICE_MODES) {
	test(`${mode}: vote only with one option chosen, payload optionId`, () => {
		assert.equal(canSubmitVote(mode, state(), 0, opts), false)
		assert.equal(canSubmitVote(mode, state({ singleChoice: 3 }), 0, opts), true)
		assert.deepEqual(buildVotePayload(mode, state({ singleChoice: 3 })), { optionId: 3 })
	})
}

test('multiple choice without limit: one up to all options', () => {
	assert.equal(canSubmitVote('multiple_choice', state(), 0, opts), false)
	assert.equal(canSubmitVote('multiple_choice', state({ multiChoice: [2] }), 0, opts), true)
	assert.equal(canSubmitVote('multiple_choice', state({ multiChoice: [1, 2, 3, 4] }), 0, opts), true)
	assert.deepEqual(buildVotePayload('multiple_choice', state({ multiChoice: [2, 4] })), { selected: [2, 4] })
})

test('multiple choice with limit 2: three chosen is refused', () => {
	assert.equal(canSubmitVote('multiple_choice', state({ multiChoice: [1, 2] }), 2, opts), true)
	assert.equal(canSubmitVote('multiple_choice', state({ multiChoice: [1, 2, 3] }), 2, opts), false)
})

test('resistance: only with a value for every option, 0 is one; payload scores', () => {
	const scores = { 1: 0, 2: 10, 3: 4, 4: 0 }
	assert.equal(canSubmitVote('resistance', state({ resistance: scores }), 0, opts), true)
	assert.equal(canSubmitVote('resistance', state({ resistance: { ...scores, 4: null } }), 0, opts), false)
	assert.equal(canSubmitVote('resistance', state({ resistance: { 1: null, 2: null, 3: null, 4: null } }), 0, opts), false)
	assert.equal(canSubmitVote('resistance', state({ resistance: {} }), 0, opts), false)
	assert.deepEqual(buildVotePayload('resistance', state({ resistance: scores })), { scores })
})

test('consent: only with an answer for every option; payload consent', () => {
	const consent = { 1: 'yes', 2: 'objection', 3: 'reservation', 4: 'yes' }
	assert.equal(canSubmitVote('consent', state({ consent }), 0, opts), true)
	assert.equal(canSubmitVote('consent', state({ consent: { ...consent, 3: null } }), 0, opts), false)
	assert.equal(canSubmitVote('consent', state({ consent: { 1: null, 2: null, 3: null, 4: null } }), 0, opts), false)
	assert.deepEqual(buildVotePayload('consent', state({ consent })), { consent })
})

test('open options: in the order of the ballot, none in modes without an answer per option', () => {
	assert.deepEqual(openOptions('consent', state({ consent: { 1: null, 2: 'yes', 3: null, 4: 'objection' } }), [3, 4, 1, 2]), [3, 1])
	assert.deepEqual(openOptions('resistance', state({ resistance: { 1: 0, 2: null, 3: 10, 4: 0 } }), opts), [2])
	assert.deepEqual(openOptions('ranked_choice', state(), opts), [])
	assert.deepEqual(openOptions('simple_majority', state(), opts), [])
})

test('ranked choice: only once the voter has chosen the order, also the one it started with; payload only the ranking', () => {
	assert.equal(canSubmitVote('ranked_choice', state(), 0, opts), false)
	assert.equal(canSubmitVote('ranked_choice', state({ rankingDecided: true }), 0, opts), true)
	assert.deepEqual(buildVotePayload('ranked_choice', state({ ranking: [3, 1, 4, 2], rankingDecided: true })), { ranking: [3, 1, 4, 2] })
})

test('unknown mode: submittable as before, empty payload', () => {
	assert.equal(canSubmitVote('dictator', state(), 0, opts), true)
	assert.deepEqual(buildVotePayload('dictator', state({ singleChoice: 1 })), {})
})

test('the ballot payload carries no user id', () => {
	for (const m of MODES) {
		const body = buildVotePayload(m.id, state({ singleChoice: 1, multiChoice: [1], uid: 'alice', userId: 'alice' }))
		assert.ok(!JSON.stringify(body).includes('alice'), m.id)
	}
})

test('an open page asks again at the deadline, never for a closed poll or one without a deadline', () => {
	const now = 1_800_000_000_000
	const at = (seconds, status = 'open') => msUntilReload({ status, closesAt: now / 1000 + seconds }, now)
	assert.equal(at(10), 11000)
	assert.equal(at(10, 'closed'), null)
	assert.equal(msUntilReload({ status: 'open', closesAt: null }, now), null)
	assert.equal(msUntilReload({ status: 'open', closesAt: 0 }, now), null)
	assert.equal(msUntilReload(null, now), null)
	// the server still says open although the device clock is past the deadline: no rush of requests
	assert.equal(at(0), 30000)
	assert.equal(at(-3600), 30000)
	// a browser timer overflows after 24.8 days and would fire at once
	assert.ok(at(24 * 86400) < 2 ** 31)
	assert.equal(at(25 * 86400), null)
})

test('an open list asks again at the first deadline of its polls', () => {
	const now = 1_800_000_000_000
	const poll = (seconds, status = 'open') => ({ status, closesAt: seconds === null ? null : now / 1000 + seconds })
	assert.equal(msUntilListReload([poll(600), poll(10), poll(null), poll(5, 'closed')], now), 11000)
	assert.equal(msUntilListReload([poll(null), poll(5, 'closed'), poll(25 * 86400)], now), null)
	assert.equal(msUntilListReload([], now), null)
	// one the server has not closed yet (device clock ahead) does not hold up the next deadline, nor rush
	assert.equal(msUntilListReload([poll(-60), poll(10)], now), 11000)
	assert.equal(msUntilListReload([poll(-60), poll(600)], now), 30000)
})

test('a ballot is started once anything is answered, in every method', () => {
	const empty = { singleChoice: null, multiChoice: [], resistance: { 1: null, 2: null }, consent: { 1: null, 2: null }, ranking: [1, 2], rankingDecided: false }
	const answered = { singleChoice: 1, multiChoice: [2], resistance: { 1: null, 2: 0 }, consent: { 1: 'yes', 2: null }, ranking: [1, 2], rankingDecided: true }
	for (const m of MODES) {
		assert.equal(ballotStarted(m.id, empty, [1, 2]), false, m.id)
		assert.equal(ballotStarted(m.id, answered, [1, 2]), true, m.id)
	}
	assert.equal(ballotStarted('unknown', answered, [1, 2]), false)
})

test('a failed people search says so; the rate limit has its own words', () => {
	const said = (status) => peopleSearchError(status ? { response: { status } } : new Error('Network Error'))
	assert.equal(said(429), 'Too many searches in the last hour. Please try again later.')
	for (const status of [0, 403, 500, 503]) assert.equal(said(status), 'The search for people failed.')
	useGerman()
	assert.equal(said(429), 'Zu viele Suchen in der letzten Stunde. Bitte später erneut versuchen.')
	assert.equal(said(0), 'Die Personensuche ist fehlgeschlagen.')
	useEnglish()
})
