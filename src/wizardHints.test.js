import { test } from 'node:test'
import assert from 'node:assert/strict'
import { basicsDone, basicsHint, basicsHints, optionHints, optionsHint, votersExcess, wrongFields } from './wizardHints.js'
import { newDraft } from './wizardDraft.js'
import { useEnglish } from './testL10n.js'

useEnglish()
const NOW = new Date(2026, 5, 1, 12, 0).getTime()
const team = { type: 'group', id: 'team', label: 'Team (group)' }
const draftOf = (more = {}) => ({ ...newDraft(NOW), ...more })
const ready = (more = {}) => draftOf({ title: 'T', selectedVoters: [team], voterCount: 5, ...more })
const hintOf = (draft) => basicsHint(draft, basicsHints(draft))
const wrongOf = (draft) => wrongFields(draft, basicsHints(draft))
const doneOf = (draft) => basicsDone(draft, basicsHints(draft))

test('nothing is wrong with a new draft, but it is not done', () => {
	assert.deepEqual(Object.values(basicsHints(draftOf())), ['', '', '', '', '', '', ''])
	assert.equal(doneOf(draftOf()), false)
	assert.equal(hintOf(draftOf()), 'Title and eligible voters are needed to continue.')
	assert.deepEqual([doneOf(ready()), hintOf(ready())], [true, ''])
})

test('each field says what is wrong with it', () => {
	const hint = (more) => basicsHints(draftOf(more))
	assert.equal(hint({ title: 'x'.repeat(256) }).title, '1 character too many (at most 255).')
	assert.equal(hint({ description: 'x'.repeat(2002) }).description, '2 characters too many (at most 2000).')
	assert.equal(hint({ mode: 'resistance', thresholdDisplay: '' }).threshold, 'Enter a number from 0 to 10, with at most one decimal place.')
	assert.equal(hint({ mode: 'multiple_choice' }).limit, '')
	assert.equal(hint({ mode: 'multiple_choice', limitUnreadable: true }).limit, 'Enter a whole number from 2 to 50.')
	assert.equal(hint({ mode: 'multiple_choice', maxSelections: 1 }).limit, 'Multiple choice must allow at least 2 options.')
	assert.equal(hint({ quorumPercent: 101 }).quorum, 'Enter a whole number from 0 to 100.')
	assert.equal(hint({ quorumPercent: '', quorumUnreadable: true }).quorum, 'Enter a whole number from 0 to 100.')
	assert.equal(hint({ closesAt: '2026-06-01T11:00' }).deadline, 'This deadline is in the past. Pick a later time.')
	assert.equal(hint({ deadlineUnfinished: true }).deadline, 'Enter the whole date and time, the year with four digits.')
	assert.equal(hint({ closesAt: '2026-06-01T13:00' }).deadline, '')
	assert.equal(hint({ votersLeft: true, peopleTerm: ' Meyer ' }).voters, '“Meyer” has not been added yet. Pick an entry from the list, or clear the field.')
})

test('the limits of a method count only in it', () => {
	const hints = basicsHints(draftOf({ thresholdDisplay: 99, maxSelections: 1 }))
	assert.deepEqual([hints.threshold, hints.limit], ['', ''])
})

test('more than 100 entries: said at the field, before a name left in it', () => {
	const draft = ready({ selectedVoters: Array(102).fill(team), voterCount: null, votersLeft: true, peopleTerm: 'x' })
	assert.equal(votersExcess(draft), 2)
	assert.equal(basicsHints(draft).voters, '2 entries too many (at most 100). A group counts as one entry.')
	assert.equal(hintOf(draft), 'To continue, correct: Eligible voters.')
	assert.equal(hintOf({ ...draft, title: '' }), 'To continue, correct: Eligible voters.')
})

test('the wrong fields are named from top to bottom', () => {
	const draft = ready({ title: 'x'.repeat(256), description: 'x'.repeat(2001), mode: 'resistance', thresholdDisplay: 11, votersLeft: true, peopleTerm: 'a', quorumPercent: -1, closesAt: '2020-01-01T10:00' })
	const names = ['Title', 'Description', 'Highest allowed average resistance', 'Eligible voters', 'Minimum turnout', 'Deadline']
	assert.deepEqual(wrongOf(draft), names)
	assert.equal(hintOf(draft), `To continue, correct: ${names.join(', ')}.`)
	assert.equal(doneOf(draft), false)
	assert.deepEqual(wrongOf(ready({ mode: 'multiple_choice', maxSelections: 51 })), ['Maximum number of options to pick'])
})

test('the reason beside "Next": too few voters, a count that failed or is still open', () => {
	assert.equal(hintOf(ready({ voterCount: 2 })), 'At least 3 eligible voters are needed so that the vote stays secret.')
	assert.equal(hintOf(ready({ voterCount: 2, title: '' })), 'At least 3 eligible voters are needed so that the vote stays secret.')
	const failed = { voterCount: null, countFailed: 'Server down' }
	assert.equal(hintOf(ready(failed)), 'You can continue once the eligible voters have been counted.')
	assert.equal(hintOf(ready({ ...failed, title: '', quorumPercent: 101 })), 'You can continue once the eligible voters have been counted.')
	assert.equal(hintOf(ready({ ...failed, quorumPercent: 101 })), 'To continue, correct: Eligible voters, Minimum turnout.')
	assert.equal(hintOf(ready({ voterCount: null, counting: true })), '')
	assert.equal(hintOf(ready({ voterCount: null, counting: true, quorumPercent: 101 })), 'To continue, correct: Minimum turnout.')
	assert.equal(hintOf(ready({ voterCount: null, counting: true, title: ' ' })), 'Title and eligible voters are needed to continue.')
	assert.equal(hintOf(draftOf({ title: 'T', quorumPercent: 101 })), 'Title and eligible voters are needed to continue.')
	assert.equal(hintOf(draftOf({ title: 'T', votersLeft: true, peopleTerm: 'a' })), 'To continue, correct: Eligible voters.')
})

test('options: each row and the reason beside "Next"', () => {
	const long = 'x'.repeat(503)
	assert.deepEqual(optionHints(['a', '', long]), ['', '', '3 characters too many (at most 500).'])
	assert.equal(optionsHint(['a', long, 'b', long], 'simple_majority'), 'To continue, correct: Option 2, Option 4.')
	const many = Array.from({ length: 51 }, (_, i) => `o${i}`)
	assert.deepEqual(optionHints(many).flatMap((hint, i) => hint ? [[i, hint]] : []), [[50, 'Too many options (max. 50)']])
	assert.equal(optionsHint(many, 'simple_majority'), 'Too many options (max. 50)')
	assert.equal(optionsHint(['a', ' '], 'simple_majority'), 'Fill in at least 2 options.')
	assert.equal(optionsHint([''], 'consent'), 'Fill in at least 1 option.')
	assert.equal(optionsHint(['a'], 'consent'), '')
})
