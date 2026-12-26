import { afterEach, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { clearOfBar, focusIfLost, focusIsLost, noteArrival, whenKeyboardFocused } from './keyboardFocus.js'

let frames

beforeEach(() => {
	frames = []
	globalThis.requestAnimationFrame = (fn) => frames.push(fn)
	const body = { closest: () => null }
	globalThis.document = { body, activeElement: body }
})
afterEach(() => {
	delete globalThis.requestAnimationFrame
	delete globalThis.document
})

/** An element between two heights of the window; it records how it was scrolled and focused. */
function element(top, bottom, inside = []) {
	const el = {
		style: {},
		offsetHeight: bottom - top,
		scrolled: [],
		focused: [],
		getBoundingClientRect: () => ({ top, bottom }),
		contains: (other) => other === el || inside.includes(other),
		scrollIntoView: (options) => el.scrolled.push(options),
		focus: (options) => el.focused.push(options),
	}
	return el
}

test('clearOfBar: start keeps the height of the bar and the gap clear above', () => {
	const el = element(40, 90)
	clearOfBar(el, element(0, 60), { covered: (box, over) => box.top < over.bottom, block: 'start', gap: 12 })
	assert.deepEqual(el.scrolled, [{ block: 'start' }])
	assert.deepEqual(el.style, { scrollMarginTop: '72px' })
})

test('clearOfBar: end keeps them clear below', () => {
	const el = element(500, 560)
	clearOfBar(el, element(540, 600), { covered: (box, over) => box.bottom > over.top, block: 'end', gap: 16 })
	assert.deepEqual(el.scrolled, [{ block: 'end' }])
	assert.deepEqual(el.style, { scrollMarginBottom: '76px' })
})

test('clearOfBar: center needs no margin', () => {
	const el = element(500, 520)
	clearOfBar(el, element(490, 600), { covered: () => true, block: 'center' })
	assert.deepEqual(el.scrolled, [{ block: 'center' }])
	assert.deepEqual(el.style, {})
})

test('clearOfBar: nothing scrolls when the rule says no, without a bar, or inside of it', () => {
	const el = element(100, 150)
	clearOfBar(el, element(0, 60), { covered: (box, over) => box.top < over.bottom, block: 'start' })
	clearOfBar(el, undefined, { covered: () => true, block: 'start' })
	clearOfBar(el, null, { covered: () => true, block: 'start' })
	clearOfBar(el, element(0, 200, [el]), { covered: () => true, block: 'start' })
	assert.deepEqual(el.scrolled, [])
	assert.deepEqual(el.style, {})
})

test('whenKeyboardFocused: a frame later, and only for a focus by keyboard', () => {
	const ran = []
	const target = (visible) => ({ matches: (selector) => selector === ':focus-visible' && visible })
	whenKeyboardFocused(target(true), () => ran.push('keyboard'))
	whenKeyboardFocused(target(false), () => ran.push('mouse'))
	assert.deepEqual(ran, [])
	frames.forEach(fn => fn())
	assert.deepEqual(ran, ['keyboard'])
})

test('focusIsLost: on the page itself, or in a part that goes', () => {
	assert.equal(focusIsLost(), true)
	document.activeElement = { closest: (selector) => (selector === '.dialog' ? {} : null) }
	assert.equal(focusIsLost(), false)
	assert.equal(focusIsLost('.wizard'), false)
	assert.equal(focusIsLost('.dialog'), true)
})

test('focusIfLost: sets a lost focus without scrolling, and never takes it away', () => {
	const el = element(0, 10)
	focusIfLost(el)
	assert.deepEqual(el.focused, [{ preventScroll: true }])
	assert.doesNotThrow(() => focusIfLost(undefined))
	document.activeElement = { closest: () => null }
	focusIfLost(el)
	assert.equal(el.focused.length, 1)
})

test('noteArrival: from another page of the app, not when the app is opened', () => {
	const arrivedFrom = (matched) => {
		const vm = {}
		noteArrival({}, { matched }, (then) => then(vm))
		return vm.arrived
	}
	assert.equal(arrivedFrom([{ path: '/' }]), true)
	assert.equal(arrivedFrom([]), false)
})
