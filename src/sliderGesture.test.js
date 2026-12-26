import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createSliderGestures, valueAt } from './sliderGesture.js'

const at = (clientX, clientY, pointerId = 1, pointerType = 'touch', isPrimary = true) => ({ clientX, clientY, pointerId, pointerType, isPrimary })

test('a finger or pen that scrolls keeps the value from before, and nothing shows in between', () => {
	for (const type of ['touch', 'pen']) {
		const g = createSliderGestures()
		g.down('a', at(100, 400, 1, type), 3)
		assert.equal(g.input('a', 5), 3)
		assert.equal(g.move('a', at(103, 380, 1, type), 3), 3)
		assert.equal(g.input('a', 5), 3)
		assert.equal(g.cancel('a', at(103, 380, 1, type), 3), 3)
	}
})

test('a slanted swipe is no drag', () => {
	const g = createSliderGestures()
	g.down('a', at(100, 400), 0)
	g.input('a', 5)
	assert.equal(g.move('a', at(115, 340), 0), 0)
	assert.equal(g.cancel('a', at(115, 340), 0), 0)
})

test('a tap takes the value where the finger lifts', () => {
	const g = createSliderGestures()
	g.down('a', at(100, 400), 0)
	assert.equal(g.input('a', 5), 0)
	assert.equal(g.up('a', at(101, 401), 0), 5)
})

test('a tap on the value it already has changes nothing', () => {
	const g = createSliderGestures()
	g.down('a', at(100, 400), 5)
	assert.equal(g.up('a', at(100, 400), 5), 5)
})

test('a sideways drag follows the finger as soon as it is one', () => {
	const g = createSliderGestures()
	g.down('a', at(100, 400), 0)
	assert.equal(g.input('a', 5), 0)
	assert.equal(g.move('a', at(105, 400), 0), 0)
	assert.equal(g.move('a', at(110, 402), 0), 5)
	assert.equal(g.input('a', 6), 6)
	assert.equal(g.input('a', 7), 7)
	assert.equal(g.up('a', at(160, 402), 7), 7)
})

test('a gesture the browser takes back after a drag began restores the value too', () => {
	const g = createSliderGestures()
	g.down('a', at(100, 400), 2)
	g.move('a', at(120, 400), 2)
	assert.equal(g.input('a', 6), 6)
	assert.equal(g.cancel('a', at(120, 400), 6), 2)
})

test('mouse, keyboard and screen reader count at once, also after a touch gesture has ended', () => {
	const g = createSliderGestures()
	g.down('a', at(100, 400, 1, 'mouse'), 0)
	assert.equal(g.input('a', 5), 5)
	for (const end of ['up', 'cancel']) {
		g.down('b', at(100, 400), 0)
		g[end]('b', at(100, 400), 0)
		assert.equal(g.input('b', 4), 4)
	}
})

test('a second finger neither restarts nor ends the gesture; another slider is its own', () => {
	const g = createSliderGestures()
	g.down('a', at(100, 400, 1), 1)
	assert.equal(g.input('a', 5), 1)
	assert.equal(g.down('a', at(200, 400, 2, 'touch', false), 9), false)
	assert.equal(g.move('a', at(260, 400, 2), 1), 1)
	assert.equal(g.up('a', at(260, 400, 2), 1), 1)
	assert.equal(g.input('b', 8), 8)
	assert.equal(g.cancel('a', at(100, 380, 1), 1), 1)
})

test('a gesture whose end got lost is replaced by the next pen, finger or mouse', () => {
	const g = createSliderGestures()
	g.down('a', at(100, 400, 1, 'pen'), 2)
	assert.equal(g.down('a', at(100, 400, 2, 'pen'), 2), true)
	assert.equal(g.input('a', 5), 2)
	assert.equal(g.up('a', at(100, 400, 2, 'pen'), 2), 5)
	g.down('a', at(100, 400, 3, 'pen'), 5)
	assert.equal(g.down('a', at(100, 400, 1, 'mouse'), 5), false)
	assert.equal(g.input('a', 8), 8)
})

test('an open slider: a scroll leaves it open, a tap the slider reports no value for ends without one', () => {
	const g = createSliderGestures()
	g.down('a', { pointerType: 'touch', pointerId: 1, isPrimary: true, clientX: 10, clientY: 10 }, null)
	assert.equal(g.input('a', 6), null)
	assert.equal(g.cancel('a', { pointerId: 1 }, null), null)
	g.down('a', { pointerType: 'touch', pointerId: 2, isPrimary: true, clientX: 10, clientY: 10 }, null)
	assert.equal(g.up('a', { pointerId: 2 }, null), null)
})

test('the value under a finger: ends, middle, beside the slider, right to left', () => {
	const box = { left: 100, width: 216 }
	assert.equal(valueAt(100, box, 10), 0)
	assert.equal(valueAt(117, box, 10), 0)
	assert.equal(valueAt(208, box, 10), 5)
	assert.equal(valueAt(248, box, 10), 7)
	assert.equal(valueAt(316, box, 10), 10)
	assert.equal(valueAt(20, box, 10), 0)
	assert.equal(valueAt(900, box, 10), 10)
	assert.equal(valueAt(100, box, 10, true), 10)
})
