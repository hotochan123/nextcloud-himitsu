import { test } from 'node:test'
import assert from 'node:assert/strict'
import { entryKey, nameHas, pickedText, stillToPick } from './pickerOptions.js'
import { useEnglish } from './testL10n.js'

useEnglish()

const team = { type: 'group', id: 'anna', label: 'Annas Team (group)' }
const anna = { type: 'user', id: 'anna', label: 'Anna' }
const bernd = { type: 'user', id: 'bernd', label: 'Bernd' }
const all = [team, anna, bernd]
const has = (text) => (e) => nameHas(e, text)

test('only what is not picked yet, told apart by kind and id', () => {
	assert.deepEqual(stillToPick(all, []), all)
	assert.deepEqual(stillToPick(all, [{ ...anna }]), [team, bernd])
	assert.deepEqual(stillToPick(all, all), [])
	assert.notEqual(entryKey(team), entryKey(anna))
	// entries of the admin page have no kind
	assert.deepEqual(stillToPick([{ id: 'a' }, { id: 'b' }], [{ id: 'a' }]), [{ id: 'b' }])
})

test('the other matches of the search one picked from come first', () => {
	assert.deepEqual(stillToPick([team, bernd, anna], [], has('ann')), [team, anna, bernd])
	assert.deepEqual(stillToPick([team, bernd, anna], [team], has('ann')), [anna, bernd])
})

test('a search that finds only picked entries names the one, or says that all are', () => {
	assert.equal(pickedText(all, [bernd], has('BERN')), 'Already selected: Bernd')
	assert.equal(pickedText(all, [team, anna], has('ann')), 'All matches are already selected.')
	assert.equal(pickedText(all, [bernd], has('ann')), '')
	assert.equal(pickedText(all, [], has('bernd')), '')
	const odd = { id: 'x', label: 'Tom & <b> {name}' }
	assert.equal(pickedText([odd], [odd], () => true), 'Already selected: Tom & <b> {name}')
})
