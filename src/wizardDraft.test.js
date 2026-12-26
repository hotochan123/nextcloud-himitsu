import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deadlineIn, newDraft } from './wizardDraft.js'
import { buildCreatePayload, draftContent } from './pollRules.js'

test('a new draft has two empty options and a simple majority, and no two wizards share one', () => {
	const draft = newDraft(1000)
	assert.deepEqual([draft.mode, draft.options, draft.selectedVoters, draft.voterCount, draft.now], ['simple_majority', ['', ''], [], null, 1000])
	draft.options.push('x')
	draft.selectedVoters.push({ id: 'a' })
	assert.deepEqual([newDraft().options, newDraft().selectedVoters], [['', ''], []])
})

test('the draft holds every field that the payload and the question before closing read', () => {
	assert.equal(draftContent(newDraft()), draftContent(newDraft()))
	const payload = buildCreatePayload({ ...newDraft(), title: 'T' })
	assert.equal(buildCreatePayload({ ...newDraft(), mode: 'multiple_choice', options: ['a', 'b', 'c'] }).maxSelections, 3, 'no limit typed: every option')
	assert.deepEqual(payload, { title: 'T', description: '', mode: 'simple_majority', voters: [], options: [], thresholdPercent: 0, maxSelections: 0, quorumPercent: 0, closesAt: 0 })
	for (const change of [{ peopleTerm: 'Mey' }, { closesAt: '2027-01-01T10:00' }, { options: ['a', ''] }, { quorumPercent: 5 }]) {
		assert.notEqual(draftContent({ ...newDraft(), ...change }), draftContent(newDraft()), JSON.stringify(change))
	}
})

test('deadlineIn gives the same time of day so many days on, as the field writes it', () => {
	assert.equal(deadlineIn(3, new Date(2026, 5, 29, 9, 5).getTime()), '2026-07-02T09:05')
	assert.equal(deadlineIn(1, new Date(2026, 11, 31, 23, 59).getTime()), '2027-01-01T23:59')
})
