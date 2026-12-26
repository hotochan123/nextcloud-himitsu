import { test } from 'node:test'
import assert from 'node:assert/strict'
import { emptyListText, sourcesMissing, voterList, voterOptions } from './voterList.js'
import { newDraft } from './wizardDraft.js'
import { useEnglish } from './testL10n.js'

useEnglish()
const refused = (error) => Promise.reject(Object.assign(new Error('refused'), error ? { response: { data: { error } } } : {}))
const team = { type: 'group', id: 'team', name: 'Team', label: 'Team (group)' }
const later = () => {
	const calls = []
	return { calls, ask: (what) => new Promise((resolve, reject) => calls.push({ what, resolve, reject })) }
}
const wizard = (api, lost = false) => {
	const draft = newDraft()
	const access = { lost }
	return { draft, access, voters: voterList(draft, api, access) }
}

test('load: the own account and the groups, named for the list; the draft says that they are loading', async () => {
	const { draft, voters } = wizard({ getSources: async () => ({ data: [{ id: 'me', type: 'user', label: 'Mia', self: true }, { id: 'team', type: 'group', label: 'Team' }] }) })
	const done = voters.load()
	assert.equal(draft.sourcesLoading, true)
	assert.equal(sourcesMissing(draft, false), 'Loading groups and teams …')
	await done
	assert.deepEqual(draft.sourceOptions, [
		{ id: 'me', type: 'user', name: 'Mia', label: 'Me (Mia)', self: true },
		{ id: 'team', type: 'group', name: 'Team', label: 'Team (group)', self: false },
	])
	assert.deepEqual([draft.sourcesLoading, draft.sourcesFailed, sourcesMissing(draft, false)], [false, false, ''])
})

test('load: a failure stays until another try is answered', async () => {
	let fail = true
	const { draft, voters } = wizard({ getSources: () => (fail ? refused() : Promise.resolve({ data: [] })) })
	await voters.load()
	assert.deepEqual([draft.sourcesFailed, sourcesMissing(draft, false)], [true, 'Your groups and teams could not be loaded.'])
	fail = false
	const again = voters.load()
	assert.equal(draft.sourcesFailed, true)
	await again
	assert.equal(draft.sourcesFailed, false)
})

test('count: asks for the entries and keeps the number and who does not count', async () => {
	const { ask, calls } = later()
	const { draft, voters } = wizard({ countVoters: ask })
	draft.selectedVoters = [team]
	const done = voters.count()
	assert.deepEqual([draft.counting, draft.voterCount, calls[0].what], [true, null, [{ type: 'group', id: 'team' }]])
	calls[0].resolve({ data: { count: 7, excluded: 2 } })
	await done
	assert.deepEqual([draft.counting, draft.voterCount, draft.excludedCount, draft.countFailed], [false, 7, 2, ''])
})

test('count: only the answer to the last question counts, whatever comes when', async () => {
	const { ask, calls } = later()
	const { draft, voters } = wizard({ countVoters: ask })
	draft.selectedVoters = [team]
	const [first, second, third] = [voters.count(), voters.count(), voters.count()]
	calls[0].resolve({ data: { count: 1 } })
	calls[1].reject(new Error('late'))
	await Promise.all([first, second])
	assert.deepEqual([draft.counting, draft.voterCount, draft.countFailed], [true, null, ''])
	calls[2].resolve({ data: { count: 3 } })
	await third
	assert.deepEqual([draft.counting, draft.voterCount, draft.excludedCount], [false, 3, 0])
})

test('count: an emptied list and one with too many entries ask nobody, and drop the answer still to come', async () => {
	const { ask, calls } = later()
	const { draft, voters } = wizard({ countVoters: ask })
	draft.selectedVoters = [team]
	const open = voters.count()
	draft.selectedVoters = []
	draft.countFailed = 'old'
	await voters.count()
	calls[0].resolve({ data: { count: 7, excluded: 1 } })
	await open
	assert.deepEqual([draft.voterCount, draft.excludedCount, draft.countFailed, draft.counting], [null, 0, '', false])
	draft.selectedVoters = Array(101).fill(team)
	await voters.count()
	assert.equal(calls.length, 1)
})

test('count: a failure says the reason of the server, or our own', async () => {
	let error = 'Too many requests'
	const { draft, voters } = wizard({ countVoters: () => refused(error) })
	draft.selectedVoters = [team]
	draft.excludedCount = 2
	await voters.count()
	assert.deepEqual([draft.countFailed, draft.counting, draft.excludedCount], ['Too many requests', false, 0])
	error = ''
	await voters.count()
	assert.equal(draft.countFailed, 'The eligible voters could not be counted.')
})

test('the access is gone: no failure is kept, so nothing offers another try', async () => {
	const { draft, voters, access } = wizard({ getSources: () => refused(), countVoters: () => refused() })
	draft.selectedVoters = [team]
	draft.votersLeft = true
	await voters.load()
	await voters.count()
	access.lost = true
	voters.giveUp()
	const none = [false, '', false]
	assert.deepEqual([draft.sourcesFailed, draft.countFailed, draft.votersLeft], none)
	await voters.load()
	await voters.count()
	assert.deepEqual([draft.sourcesFailed, draft.countFailed, draft.votersLeft], none)
	assert.equal(sourcesMissing({ ...draft, sourcesFailed: true }, true), '')
	assert.equal(emptyListText(draft, { lost: true, pending: false }), 'No access to Himitsu')
})

test('what the open list says without an entry', () => {
	const say = (more, pending = false) => emptyListText({ ...newDraft(), ...more }, { lost: false, pending })
	assert.equal(say({ peopleTerm: 'mey' }, true), 'Searching …')
	assert.equal(say({ peopleTerm: 'mey' }), 'Nobody found. Only people who may use Himitsu are offered.')
	assert.equal(say({ sourceOptions: [{ type: 'user' }] }), 'Type a name to search for people.')
	assert.equal(say({ sourceOptions: [team] }), 'All groups are already selected. Type a name to search for people.')
})

test('own entries and people found, each once; the people stay first when the groups came later', () => {
	const me = { type: 'user', id: 'me' }
	const mia = { type: 'user', id: 'mia' }
	const same = { type: 'group', id: 'mia' }
	assert.deepEqual(voterOptions([me, same], [mia, { ...me }], false), [me, same, mia])
	assert.deepEqual(voterOptions([me, same], [mia], true), [mia, me, same])
})
