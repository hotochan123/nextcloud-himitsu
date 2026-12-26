import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deadlinePreview, modeOf, multiChoiceLead, previewOptions, summaryRows } from './wizardPreview.js'
import { newDraft } from './wizardDraft.js'
import { useEnglish, useGerman } from './testL10n.js'

const NOW = new Date(2026, 5, 1, 12, 0).getTime()
const rel = (closesAt) => deadlinePreview(closesAt, NOW).rel

test('the deadline: how far away it is', () => {
	useEnglish()
	assert.equal(rel('2026-06-01T11:59'), 'in the past')
	assert.equal(rel('2026-06-01T12:59'), 'in under 1 h')
	assert.equal(rel('2026-06-01T13:00'), 'in 1 h')
	assert.equal(rel('2026-06-02T11:00'), 'in 23 h')
	assert.equal(rel('2026-06-02T12:00'), 'in 1 day')
	assert.equal(rel('2026-06-08T12:00'), 'in 7 days')
	assert.equal(deadlinePreview('', NOW), null)
	assert.equal(deadlinePreview('12026-99-01T10:00', NOW), null)
})

test('the deadline is written as the account writes dates', () => {
	useGerman()
	assert.deepEqual(deadlinePreview('2026-06-08T12:00', NOW), { rel: 'in 7 Tagen', abs: '8.6.2026, 12:00' })
	useEnglish()
})

test('the summary of an empty draft', () => {
	useEnglish()
	assert.deepEqual(summaryRows(newDraft(NOW)), [
		['Method', 'Simple majority'], ['Eligible voters', '—'], ['Deadline', 'No deadline'], ['Minimum turnout', 'none'],
		['Results', 'only after the end'], ['Options', '0'],
	])
})

test('the summary of a resistance poll names its limit; voters without a count yet show "…"', () => {
	useEnglish()
	const draft = {
		...newDraft(NOW), mode: 'resistance', thresholdDisplay: 2.5, quorumPercent: 50, closesAt: '2026-06-08T12:00', options: ['a', ' ', 'b'],
		selectedVoters: [{ label: 'Team (group)' }, { label: 'Mia' }],
	}
	const rows = Object.fromEntries(summaryRows(draft))
	assert.equal(rows['Highest allowed average resistance'], '2.5 / 10')
	assert.equal(rows['Eligible voters'], 'Team (group), Mia (…)')
	assert.match(rows.Deadline, /^in 7 days · 6\/8\/2026/)
	assert.deepEqual([rows['Minimum turnout'], rows.Options], ['50 %', '2'])
	assert.equal(Object.fromEntries(summaryRows({ ...draft, voterCount: 9 }))['Eligible voters'], 'Team (group), Mia (9)')
})

test('the summary of multiple choice names the limit that will count', () => {
	const limit = (maxSelections, options) => summaryRows({ ...newDraft(NOW), mode: 'multiple_choice', maxSelections, options })[1]
	const five = ['a', 'b', 'c', 'd', 'e']
	useEnglish()
	assert.deepEqual([limit(null, five), limit(2, five), limit(5, five), limit(9, five)].map(r => r[1]), ['all', '2 of 5', 'all', 'all'])
	useGerman()
	assert.deepEqual([limit(null, five), limit(2, five)], [['Maximal wählbare Optionen', 'alle'], ['Maximal wählbare Optionen', '2 von 5']])
	useEnglish()
})

test('the ballot preview shows the filled options, or names for the empty rows', () => {
	useEnglish()
	assert.deepEqual(previewOptions([' a ', '', 'b']), ['a', 'b'])
	assert.deepEqual(previewOptions(['', ' ', '']), ['Option 1', 'Option 2', 'Option 3'])
})

test('multiple choice names a limit only below the number of options', () => {
	useEnglish()
	assert.equal(multiChoiceLead(2, ['a', 'b', 'c']), 'You can pick up to 2 options.')
	assert.equal(multiChoiceLead(3, ['a', 'b', 'c']), 'Pick one or more options.')
	assert.equal(multiChoiceLead(20, ['a', 'b', 'c']), 'Pick one or more options.')
})

test('modeOf finds a method; an unknown one falls back to the first', () => {
	assert.equal(modeOf('consent').kind, 'consent')
	assert.equal(modeOf('gone').id, 'simple_majority')
})
