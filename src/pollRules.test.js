import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
	MODES, SINGLE_CHOICE_MODES, filledOptions, step1Valid, step2Valid, maxSelectable,
	clampMaxSelections, parseMaxSelectionsInput, clampQuorum, closesAtSeconds, buildCreatePayload,
	effectiveMax, hasSelectionLimit, canSubmitVote, buildVotePayload,
} from './pollRules.js'

const team = { id: 'staff', type: 'group', label: 'staff (Gruppe)' }

test('mode catalogue: the seven modes in their two groups', () => {
	assert.deepEqual(MODES.map(m => m.id), ['simple_majority', 'absolute_majority', 'two_thirds_majority', 'multiple_choice', 'resistance', 'consent', 'ranked_choice'])
	assert.deepEqual(MODES.filter(m => m.group === 'consensus').map(m => m.kind), ['slider', 'consent', 'ranked'])
	assert.deepEqual(SINGLE_CHOICE_MODES, MODES.filter(m => m.kind === 'radio').map(m => m.id))
})

// ---- Create wizard ----

test('filledOptions drops empty and blank rows, keeps the text as typed', () => {
	assert.deepEqual(filledOptions(['', ' Ja ', '   ', 'Nein']), [' Ja ', 'Nein'])
})

test('step 1 needs a title that is not blank and a team', () => {
	assert.equal(step1Valid('Budget', team), true)
	assert.equal(step1Valid('   ', team), false)
	assert.equal(step1Valid('Budget', null), false)
})

test('step 2 needs at least two filled options', () => {
	assert.equal(step2Valid(['A', 'B']), true)
	assert.equal(step2Valid(['A', ' ', '']), false)
	assert.equal(step2Valid(['A', '', 'C']), true)
})

test('maxSelectable is at least 2, else the option count', () => {
	assert.equal(maxSelectable(0), 2)
	assert.equal(maxSelectable(2), 2)
	assert.equal(maxSelectable(5), 5)
})

test('clampMaxSelections keeps the limit within 2 and the option count', () => {
	assert.equal(clampMaxSelections(3, 5), 3)
	assert.equal(clampMaxSelections(1, 5), 2)
	assert.equal(clampMaxSelections(9, 5), 5)
	assert.equal(clampMaxSelections('', 5), 2)
	assert.equal(clampMaxSelections('abc', 5), 2)
	assert.equal(clampMaxSelections(4, 1), 2)
})

test('typed selection limit: empty or nonsense keeps the value, else capped above only', () => {
	assert.equal(parseMaxSelectionsInput('', 5), null)
	assert.equal(parseMaxSelectionsInput('  ', 5), null)
	assert.equal(parseMaxSelectionsInput('x', 5), null)
	assert.equal(parseMaxSelectionsInput('3', 5), 3)
	assert.equal(parseMaxSelectionsInput(' 3.7 ', 5), 3)
	assert.equal(parseMaxSelectionsInput('9', 5), 5)
	// the lower bound waits for submit: 1 stays 1 in the field, clamped to 2 when sent
	assert.equal(parseMaxSelectionsInput('1', 5), 1)
	assert.equal(clampMaxSelections(parseMaxSelectionsInput('1', 5), 5), 2)
})

test('quorum stays within 0 and 100', () => {
	assert.equal(clampQuorum('40'), 40)
	assert.equal(clampQuorum(-5), 0)
	assert.equal(clampQuorum(150), 100)
	assert.equal(clampQuorum(''), 0)
	assert.equal(clampQuorum('abc'), 0)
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
	selectedSource: team,
	options: [' Ja ', '', 'Nein', '  '],
	thresholdDisplay: 5,
	maxSelections: 2,
	quorumPercent: 30,
	closesAt: '',
	hideResults: true,
	...over,
})

test('create payload: the body the server gets', () => {
	assert.deepEqual(buildCreatePayload(form()), {
		title: 'Budget 2027',
		description: 'Bitte bis Freitag',
		mode: 'simple_majority',
		sourceType: 'group',
		sourceId: 'staff',
		options: [' Ja ', 'Nein'],
		thresholdPercent: 50,
		maxSelections: 0,
		quorumPercent: 30,
		closesAt: 0,
		hideResults: true,
	})
})

test('create payload: threshold display 0–10 is sent as 0–100', () => {
	assert.equal(buildCreatePayload(form({ thresholdDisplay: 7 })).thresholdPercent, 70)
	assert.equal(buildCreatePayload(form({ thresholdDisplay: '' })).thresholdPercent, 0)
})

test('create payload: selection limit only for multiple choice, clamped', () => {
	const five = ['A', 'B', 'C', 'D', 'E']
	assert.equal(buildCreatePayload(form({ mode: 'multiple_choice', options: five, maxSelections: 3 })).maxSelections, 3)
	assert.equal(buildCreatePayload(form({ mode: 'multiple_choice', options: five, maxSelections: 1 })).maxSelections, 2)
	assert.equal(buildCreatePayload(form({ mode: 'multiple_choice', options: five, maxSelections: 9 })).maxSelections, 5)
	assert.equal(buildCreatePayload(form({ mode: 'resistance', options: five, maxSelections: 3 })).maxSelections, 0)
})

test('create payload: a circle as team and a deadline', () => {
	const body = buildCreatePayload(form({ selectedSource: { id: 'c1', type: 'circle' }, closesAt: '2026-11-20T18:30' }))
	assert.equal(body.sourceType, 'circle')
	assert.equal(body.sourceId, 'c1')
	assert.equal(body.closesAt, closesAtSeconds('2026-11-20T18:30'))
})

// ---- Ballot ----

const opts = [1, 2, 3, 4]
const state = (over = {}) => ({
	singleChoice: null,
	multiChoice: [],
	resistance: { 1: 0, 2: 0, 3: 0, 4: 0 },
	consent: { 1: 'yes', 2: 'yes', 3: 'yes', 4: 'yes' },
	ranking: opts.slice(),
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
		assert.equal(canSubmitVote(mode, state(), 0, 4), false)
		assert.equal(canSubmitVote(mode, state({ singleChoice: 3 }), 0, 4), true)
		assert.deepEqual(buildVotePayload(mode, state({ singleChoice: 3 })), { optionId: 3 })
	})
}

test('multiple choice without limit: one up to all options', () => {
	assert.equal(canSubmitVote('multiple_choice', state(), 0, 4), false)
	assert.equal(canSubmitVote('multiple_choice', state({ multiChoice: [2] }), 0, 4), true)
	assert.equal(canSubmitVote('multiple_choice', state({ multiChoice: [1, 2, 3, 4] }), 0, 4), true)
	assert.deepEqual(buildVotePayload('multiple_choice', state({ multiChoice: [2, 4] })), { selected: [2, 4] })
})

test('multiple choice with limit 2: three chosen is refused', () => {
	assert.equal(canSubmitVote('multiple_choice', state({ multiChoice: [1, 2] }), 2, 4), true)
	assert.equal(canSubmitVote('multiple_choice', state({ multiChoice: [1, 2, 3] }), 2, 4), false)
})

test('resistance: always submittable, payload scores', () => {
	const scores = { 1: 0, 2: 10, 3: 4, 4: 0 }
	assert.equal(canSubmitVote('resistance', state(), 0, 4), true)
	assert.deepEqual(buildVotePayload('resistance', state({ resistance: scores })), { scores })
})

test('consent: always submittable, payload consent', () => {
	const consent = { 1: 'yes', 2: 'objection', 3: 'reservation', 4: 'yes' }
	assert.equal(canSubmitVote('consent', state({ consent }), 0, 4), true)
	assert.deepEqual(buildVotePayload('consent', state({ consent })), { consent })
})

test('ranked choice: always submittable, payload ranking in order', () => {
	assert.equal(canSubmitVote('ranked_choice', state(), 0, 4), true)
	assert.deepEqual(buildVotePayload('ranked_choice', state({ ranking: [3, 1, 4, 2] })), { ranking: [3, 1, 4, 2] })
})

test('unknown mode: submittable as before, empty payload', () => {
	assert.equal(canSubmitVote('dictator', state(), 0, 4), true)
	assert.deepEqual(buildVotePayload('dictator', state({ singleChoice: 1 })), {})
})

test('the ballot payload carries no user id', () => {
	for (const m of MODES) {
		const body = buildVotePayload(m.id, state({ singleChoice: 1, multiChoice: [1], uid: 'alice', userId: 'alice' }))
		assert.ok(!JSON.stringify(body).includes('alice'), m.id)
	}
})
