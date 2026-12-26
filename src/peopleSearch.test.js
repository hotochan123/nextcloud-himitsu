import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import { peopleSearch } from './peopleSearch.js'
import { useEnglish } from './testL10n.js'

useEnglish()

// The mixin on a plain object: data and methods as Vue would put them on the component.
function picker(find, min) {
	const mixin = peopleSearch(find, min)
	return Object.assign({}, mixin.data(), mixin.methods, { close: mixin.beforeUnmount })
}
const settled = () => new Promise((resolve) => setImmediate(resolve))
const deferred = () => {
	const d = {}
	d.promise = new Promise((resolve, reject) => Object.assign(d, { resolve, reject }))
	return d
}

test('asks once after the last letter, from the least number of letters on', async () => {
	mock.timers.enable({ apis: ['setTimeout'] })
	try {
		const asked = []
		const p = picker(async (term) => { asked.push(term); return [{ id: 'u1' }] }, 2)
		p.onPeopleSearch('m')
		mock.timers.tick(1000)
		p.onPeopleSearch('ma')
		p.onPeopleSearch(' max ')
		mock.timers.tick(300)
		await settled()
		assert.deepEqual(asked, ['max'])
		assert.deepEqual([p.peopleOptions, p.searchError, p.searchingPeople], [[{ id: 'u1' }], null, false])
		p.onPeopleSearch('maxi')
		p.close()
		mock.timers.tick(1000)
		assert.deepEqual(asked, ['max'], 'nothing is asked once the page is gone')
	} finally {
		mock.timers.reset()
	}
})

test('an answer is to come from the first letter until it or a failure is there', async () => {
	let fail = false
	const p = picker(async () => { if (fail) throw new Error('offline'); return [] })
	const states = [p.peoplePending()]
	p.onPeopleSearch(' max ')
	states.push(p.peoplePending()) // in the pause before the server is asked
	const answer = p.searchPeople('max')
	states.push(p.peoplePending())
	await answer
	states.push(p.peoplePending())
	fail = true
	p.onPeopleSearch('maxi')
	states.push(p.peoplePending())
	await p.searchPeople('maxi')
	states.push(p.peoplePending())
	p.onPeopleSearch('')
	states.push(p.peoplePending())
	p.close()
	assert.deepEqual(states, [false, true, true, false, true, false, false])
})

test('a failure is kept for its term, drops the people found before, and another try clears it', async () => {
	let fail = true
	const p = picker(async () => { if (fail) throw new Error('offline'); return [{ id: 'u2' }] })
	p.peopleOptions = [{ id: 'old' }]
	await p.searchPeople('max')
	assert.deepEqual([p.searchError, p.peopleOptions, p.searchingPeople], [{ term: 'max', text: 'The search for people failed.' }, [], false])
	assert.deepEqual([p.searchFailedFor(' max '), p.searchFailedFor('maxi')], [true, false])
	fail = false
	const enter = (active) => p.retryOnEnter({ isComposing: false, target: { getAttribute: () => active } })
	enter('option-1')
	await settled()
	assert.ok(p.searchError, 'Enter on a highlighted entry picks it and searches nothing')
	enter(null)
	assert.deepEqual([p.searchError, p.searchingPeople], [null, true])
	await settled()
	assert.deepEqual([p.searchError, p.peopleOptions], [null, [{ id: 'u2' }]])
})

test('a late answer or failure of an older term changes nothing', async () => {
	const answers = { alt: deferred(), neu: deferred(), weg: deferred() }
	const p = picker((term) => answers[term].promise)
	p.searchPeople('alt')
	p.searchPeople('neu')
	answers.neu.resolve([{ id: 'neu' }])
	await settled()
	answers.alt.resolve([{ id: 'alt' }])
	await settled()
	assert.deepEqual([p.peopleOptions, p.peopleSearched], [[{ id: 'neu' }], 'neu'])
	p.searchPeople('weg')
	p.onPeopleSearch('')
	answers.weg.reject(new Error('offline'))
	await settled()
	assert.equal(p.searchError, null)
})

test('the people found are forgotten with the name and with the list, not with a pick', async () => {
	const found = [{ id: 'u1' }, { id: 'u2' }]
	const asked = []
	const p = picker(async (term) => { asked.push(term); return found }, 2)
	const search = async () => { p.peopleTerm = 'max'; await p.searchPeople('max') }
	await search()
	p.onPeopleSearch('', true)
	assert.deepEqual(p.peopleOptions, found, 'picked')
	await search()
	p.onPeopleSearch('maxi')
	p.onPeopleSearch('', true)
	assert.deepEqual(p.peopleOptions, [], 'picked before the answer to a longer name: those of the older search')
	p.onPeopleSearch('')
	assert.deepEqual([p.peopleOptions, p.peopleSearched], [[], ''], 'name deleted')
	await search()
	p.onPeopleSearch('m')
	assert.deepEqual([p.peopleFoundFor('m'), p.peopleOutdated()], [false, true], 'fewer letters than are searched: not on offer')
	await search()
	p.onPeopleListClosed()
	assert.deepEqual([p.peopleOptions, p.peopleTerm], [[], 'max'], 'list closed, the text stays')
	// opened again with the text still there: asked once more, but not twice
	asked.length = 0
	p.onPeopleListOpened()
	p.onPeopleListOpened()
	await settled()
	p.onPeopleListOpened()
	assert.deepEqual([asked, p.peopleOptions], [['max'], found])
	p.close()
})

test('people are on offer only for the text the server answered', async () => {
	mock.timers.enable({ apis: ['setTimeout'] })
	try {
		const asked = []
		let fail = false
		const p = picker(async (term) => { asked.push(term); if (fail) throw new Error('offline'); return [{ id: 'u1', label: 'Anna Neu' }] })
		const state = () => [p.peopleFoundFor(p.peopleTerm), p.peopleOutdated()]
		const type = async (text) => { p.onPeopleSearch(text); mock.timers.tick(300); await settled() }
		await type('anna')
		assert.deepEqual(state(), [true, false], 'answered')
		p.onPeopleSearch('neu')
		assert.deepEqual(state(), [false, true], 'before the server is asked')
		mock.timers.tick(300)
		assert.deepEqual(state(), [false, true], 'asked')
		// back before the answer: the people are there again, nothing is asked, the late answer is dropped
		p.onPeopleSearch('anna ')
		assert.deepEqual(state(), [true, false], 'back at the text answered')
		mock.timers.tick(1000)
		await settled()
		assert.deepEqual([asked, p.peopleSearched, p.searchingPeople], [['anna', 'neu'], 'anna', false])
		// a failure answers nothing: the same text is asked again
		fail = true
		await type('weg')
		assert.deepEqual(state(), [false, false], 'failed')
		p.onPeopleSearch('we')
		await type('weg')
		assert.deepEqual(asked.slice(2), ['weg', 'weg'])
	} finally {
		mock.timers.reset()
	}
})

test('an answer after the list has closed changes nothing', async () => {
	const answer = deferred()
	const p = picker(() => answer.promise)
	p.peopleTerm = 'max'
	const search = p.searchPeople('max')
	p.onPeopleListClosed()
	answer.resolve([{ id: 'u1' }])
	await search
	assert.deepEqual([p.peopleOptions, p.searchingPeople], [[], false])
	// the first letter opens the list: its search is on its way already
	p.onPeopleSearch('maxi')
	p.onPeopleListOpened()
	assert.equal(p.searchingPeople, false)
	p.close()
})
