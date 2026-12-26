// Tells a finger or pen that scrolls over a slider from one that means it, without Vue so it runs under node:test.
//
// Browsers set a native range input as soon as a finger touches its track, and leave that value when the finger then
// scrolls the page (pointercancel). So a value the slider reports during a touch is held back until the gesture is
// decided: a sideways drag or a tap (lifted without scrolling) takes it, a scroll keeps the value from before.
// Mouse, keyboard and screen readers have no such gesture: their values count at once.

// px a finger may tremble before a sideways move counts as a drag
export const DRAG_SLOP = 8

// width of the thumb in px: its middle runs from half a thumb after the left end to half a thumb before the right one
const THUMB = 16

/**
 * The value (0 .. max) under x on a slider with the box {left, width}. For a tap the browser reports no value for:
 * one on the place where the thumb of an unanswered slider would lie (0), or one a browser does not follow at all.
 */
export function valueAt(x, box, max, rtl = false) {
	const share = Math.min(1, Math.max(0, (x - box.left - THUMB / 2) / (box.width - THUMB)))
	return Math.round((rtl ? 1 - share : share) * max)
}

/**
 * One tracker for all sliders of a ballot; key names the slider. down() says whether a gesture to follow has begun;
 * every other method returns the value the slider has now.
 */
export function createSliderGestures() {
	const active = new Map()
	const mine = (key, event) => {
		const g = active.get(key)
		return g && g.pointerId === event.pointerId ? g : null
	}

	return {
		down(key, event, value) {
			if (event.pointerType === 'mouse') {
				// whatever a lost gesture left behind, the mouse counts at once
				active.delete(key)
				return false
			}
			// a second finger on the same slider does not start over; a new first one does
			if (active.has(key) && !event.isPrimary) return false
			active.set(key, { pointerId: event.pointerId, x: event.clientX, y: event.clientY, before: value, wanted: value, dragging: false })
			return true
		},
		// the slider reports a new value
		input(key, value) {
			const g = active.get(key)
			if (!g) return value
			g.wanted = value
			return g.dragging ? value : g.before
		},
		move(key, event, value) {
			const g = mine(key, event)
			if (!g || g.dragging) return value
			const dx = Math.abs(event.clientX - g.x)
			const dy = Math.abs(event.clientY - g.y)
			g.dragging = dx > DRAG_SLOP && dx > dy
			return g.dragging ? g.wanted : value
		},
		// lifted without scrolling: a tap, or the end of a drag
		up(key, event, value) {
			const g = mine(key, event)
			if (!g) return value
			active.delete(key)
			return g.wanted
		},
		// the browser took the gesture to scroll or zoom
		cancel(key, event, value) {
			const g = mine(key, event)
			if (!g) return value
			active.delete(key)
			return g.before
		},
	}
}
