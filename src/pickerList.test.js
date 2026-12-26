import { test } from 'node:test'
import assert from 'node:assert/strict'
import { listSpace, rowShift } from './pickerList.js'

const box = (top, bottom) => ({ top, bottom })
// the list as it stands at its greatest height
const span = (p) => (p.side === 'bottom' ? [p.edge, p.edge + p.maxHeight] : [p.edge - p.maxHeight, p.edge])

test('below the field, at most 350 px high', () => {
	assert.deepEqual(listSpace(box(100, 150), box(105, 145), box(0, 800)), { side: 'bottom', edge: 149, maxHeight: 350 })
})

test('stays below with 200 px, though there is more room above, and takes only that room', () => {
	assert.deepEqual(listSpace(box(500, 591), box(545, 589), box(0, 798)), { side: 'bottom', edge: 590, maxHeight: 200 })
})

test('above the field, clear of its name, when there is more room', () => {
	assert.deepEqual(listSpace(box(258, 790), box(740, 784), box(0, 800)), { side: 'top', edge: 248, maxHeight: 240 })
})

test('below with little room when the whole list fits there; once below it stays for this search', () => {
	const field = box(-10, 283), input = box(240, 280), view = box(0, 390) // 100 px free below
	const at = (list) => listSpace(field, input, view, list)
	assert.deepEqual(at({ height: 56 }), { side: 'bottom', edge: 282, maxHeight: 100 })
	assert.equal(at({ height: 100 }).side, 'bottom')
	assert.equal(at({ height: 101 }).side, 'top')
	assert.equal(at({ height: 300 }).side, 'top')
	assert.equal(at({}).side, 'top', 'height not known yet')
	assert.deepEqual(at({ height: 300, stay: 48 }), { side: 'bottom', edge: 282, maxHeight: 100 })
	// a keyboard leaves less than one entry
	assert.equal(listSpace(field, input, box(0, 330), { height: 300, stay: 48 }).side, 'top')
	assert.equal(at({ height: 300, stay: 140 }).side, 'top', 'less room than it wants')
	// a list longer than 350 px fits where 350 px are free
	assert.deepEqual(listSpace(box(500, 551), box(505, 545), box(0, 908), { height: 900 }), { side: 'bottom', edge: 550, maxHeight: 350 })
})

test('scrolls on for a match below the row, but never the row out of sight', () => {
	const row = box(340, 374)
	assert.equal(rowShift(row, 60, box(0, 390)), 76, '92 px below the row')
	assert.equal(rowShift(box(200, 234), 60, box(0, 390)), 0, 'room enough')
	assert.equal(rowShift(box(108, 142), 60, box(0, 150)), 48, 'as far as the bar at the top of its area')
	assert.equal(rowShift(box(40, 74), 60, box(0, 150)), 0, 'never back')
	// a keyboard, and the browser has moved the visible part down
	assert.equal(rowShift(row, 60, box(240, 390)), 76)
	assert.equal(rowShift(row, 60, box(280, 390)), 52, 'the row stays 8 px below the upper edge of what one sees')
})

test('equal room: below', () => {
	assert.equal(listSpace(box(178, 233), box(180, 230), box(0, 400)).side, 'bottom')
})

test('an on-screen keyboard takes room away, a scrolled visible part moves it', () => {
	assert.deepEqual(listSpace(box(400, 450), box(403, 447), box(0, 500)), { side: 'top', edge: 390, maxHeight: 350 })
	assert.deepEqual(listSpace(box(400, 450), box(403, 447), box(200, 700)), { side: 'bottom', edge: 449, maxHeight: 243 })
})

test('a field about as high as the window: next to the row one types in, which stays free', () => {
	const input = box(300, 344)
	const p = listSpace(box(-300, 350), input, box(0, 390))
	assert.deepEqual(p, { side: 'top', edge: 300, maxHeight: 292 })
	// that row is below the window: the list still stands inside
	assert.deepEqual(span(listSpace(box(-300, 900), box(850, 894), box(0, 390))), [32, 382])
})

test('never out of the window while the field is in it', () => {
	for (const height of [180, 390, 560, 844, 1180]) {
		for (let field = 44; field <= 1200; field += 52) {
			for (let bottom = 44; bottom <= height; bottom += 13) {
				for (const list of [{}, { height: 56 }, { height: 300, stay: 48 }]) {
					const [from, to] = span(listSpace(box(bottom - field, bottom), box(bottom - 44, bottom - 4), box(0, height), list))
					assert.ok(from >= 7 && to <= height - 7 && to >= from, `window ${height}, field ${field}, bottom ${bottom}: ${from}–${to}`)
				}
			}
		}
	}
})
