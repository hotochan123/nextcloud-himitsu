/**
 * Where the list of a picker of groups and people (NcSelect in .sv-picker) stands and how high it may be. NcSelect
 * itself gives the list a fixed 350 px and lets it run out of the window when the field has less room on both sides.
 */
import { autoUpdate, computePosition } from '@floating-ui/dom'

const MAX = 350 // px, the most a list takes
const COMFORT = 200 // this much room below is enough to stay below
const MIN = 140 // less than this on both sides of the field (about three rows): the list goes to the input row instead
const ROW = 48 // px, about one entry: with less room below, the list cannot stay there
const MATCH = 92 // px below the row one types in: room for a single match, and for the start of a second one, so that a longer list shows it goes on
const EDGE = 8 // between the list and the edge of the window
const LABEL = 10 // the field's name stands on its upper frame

/**
 * Pure. field: the frame with its chips, input: the row one types in, view: what one sees of the window (without an
 * on-screen keyboard), each {top, bottom} in viewport coordinates. Returns the side, the edge the list starts from and
 * its greatest height. list: height = what the list takes with all its entries (Infinity while that is not known),
 * stay = it stands below the field already and stays there while it has this much room, however long it grows (0: it may
 * change its side).
 */
export function listSpace(field, input, view, { height = Infinity, stay = 0 } = {}) {
	const top = view.top + EDGE
	const bottom = view.bottom - EDGE
	const pick = (up, down) => {
		const below = bottom - down
		const above = up - top
		return below >= COMFORT || below >= above
			? { side: 'bottom', edge: down, room: below }
			: { side: 'top', edge: up, room: above }
	}
	const free = bottom - (field.bottom - 1)
	if (Math.min(height, MAX) <= free || (stay && free >= stay)) {
		return { side: 'bottom', edge: field.bottom - 1, maxHeight: Math.min(MAX, free) }
	}
	let place = pick(field.top - LABEL, field.bottom - 1)
	if (place.room < MIN) {
		// a field about as high as the window: the list may cover chips, never the row one types in
		place = pick(Math.min(input.top, bottom), Math.max(input.bottom, top))
	}
	return { side: place.side, edge: place.edge, maxHeight: Math.max(0, Math.min(MAX, place.room)) }
}

/**
 * Pure. How far to scroll on for room below the row one types in (row, view as above; clear = the upper edge below which
 * its area shows it, under a bar at the top; match = the room wanted). The row comes first: it is never scrolled out of what one sees.
 */
export function rowShift(row, clear, view, match = MATCH) {
	return Math.max(0, Math.min(row.bottom + match - view.bottom, row.top - Math.max(clear, view.top + EDGE)))
}

const visible = () => {
	const v = window.visualViewport
	return v ? { top: v.offsetTop, bottom: v.offsetTop + v.height } : { top: 0, bottom: window.innerHeight }
}

/** Brings the row one types in into the window, with room below it (match) as far as the page can scroll. */
function showRow(row, match) {
	row.scrollIntoView({ block: 'nearest' })
	let area = row.parentElement
	while (area && !(area.scrollHeight > area.clientHeight && /auto|scroll/.test(getComputedStyle(area).overflowY))) {
		area = area.parentElement
	}
	area ||= document.scrollingElement
	const above = area === document.scrollingElement ? 0 : area.getBoundingClientRect().top
	const bar = parseFloat(getComputedStyle(area).scrollPaddingTop) || EDGE // 'auto' without one
	area.scrollBy(0, rowShift(row.getBoundingClientRect(), above + bar, visible(), match))
}

const AGAIN = 500 // ms: a second press this soon belongs to a double click
const NEAR = 24 // px: and this close

/**
 * The entries move up after a pick, and the field above them grows: the second click of a double click would pick the
 * next entry, or land on the cross of the new chip. Nothing hears it.
 */
export function ignoreSecondClick(menu) {
	const kinds = ['pointerdown', 'mousedown', 'mouseup', 'click']
	menu.addEventListener('click', (first) => {
		// detail 0: a click without a pointer (keyboard, assistive technology)
		if (!first.detail || !first.target.closest('.vs__dropdown-option')) {
			return
		}
		let second = false
		const listen = (event) => {
			if (event.type === 'pointerdown') {
				second = event.timeStamp - first.timeStamp < AGAIN
					&& Math.hypot(event.clientX - first.clientX, event.clientY - first.clientY) <= NEAR
				if (!second) {
					kinds.forEach((kind) => window.removeEventListener(kind, listen, true))
				}
			}
			if (second && (event.type !== 'click' || event.detail)) {
				event.preventDefault()
				event.stopImmediatePropagation()
			}
		}
		kinds.forEach((kind) => window.addEventListener(kind, listen, true))
	}, true)
}

/**
 * For NcSelect's prop `calculatePosition`: called when the list opens, returns the clean-up for when it closes.
 * pending(): is the answer to what stands in the field still to come? Until it is there the list keeps its side.
 * outdated(): have entries of the search before left the list meanwhile? It then keeps its height, too: above the field the
 * entries that stay would move down and up again.
 * The function returned has keep(): call it right before entries come by themselves or a line below the entries goes away,
 * and what it returns once the page has changed. No entry shown then moves, until the next search or until the list closes.
 */
export function placeFoundList(menu, component, pending, outdated) {
	const toggle = component.$refs.toggle
	const input = component.searchEl
	const row = input.closest('.vs__search') || input
	let height = 0
	let side = null
	let content = Infinity // the height the list was last placed for
	let kept = false
	let before = 0 // the list's height when the text was changed
	let held = 0 // the height it keeps until the answer
	menu.classList.add('vs__dropdown-menu--floating', 'nc-select__dropdown')
	// vue-select scrolls to the highlighted entry without counting the list's own frame: 2 px of the entry stayed hidden
	const marked = new MutationObserver(() => menu.querySelector('.vs__dropdown-option--highlight')?.scrollIntoView({ block: 'nearest' }))
	marked.observe(menu, { subtree: true, attributeFilter: ['class'] })
	const place = async () => {
		// opened, or grown by an entry just picked
		const now = toggle.offsetHeight
		if (now !== height) {
			height = now
			if (input === document.activeElement) {
				// a list below that moves down with each pick keeps the room it needs to stay there
				showRow(row, side === 'bottom' ? MIN + 20 : MATCH)
			}
		}
		const field = toggle.getBoundingClientRect()
		menu.style.width = field.width + 'px' // first, as it decides how high the list gets
		// a list still without entries (its hint) stands where the entries will come
		const typed = component.search.trim() !== ''
		const known = typed ? !pending() : component.filteredOptions.length > 0
		if (!kept) {
			content = known ? menu.scrollHeight + menu.offsetHeight - menu.clientHeight : Infinity
		}
		const space = listSpace(field, row.getBoundingClientRect(), visible(), {
			height: content,
			// in one search it stays for a single entry; while one picks from the whole list, for about three
			stay: side === 'bottom' ? (typed ? ROW : MIN) : 0,
		})
		const { edge, maxHeight } = space
		side = space.side
		// an attribute, as Vue writes the class anew on the first letter
		component.$el.dataset.list = side
		menu.classList.toggle('vs__dropdown-menu--floating-placement-top', side === 'top')
		menu.style.maxHeight = maxHeight + 'px'
		menu.style.minHeight = held ? Math.min(held, maxHeight) + 'px' : ''
		const line = { x: field.left, left: field.left, right: field.right, width: field.width, y: edge, top: edge, bottom: edge, height: 0 }
		const { x, y } = await computePosition({ getBoundingClientRect: () => line, contextElement: toggle }, menu, { placement: `${side}-start` })
		menu.style.left = x + 'px'
		menu.style.top = y + 'px'
	}
	const stop = autoUpdate(toggle, menu, place)
	const unmeasure = component.$watch('search', () => { before = menu.offsetHeight }, { flush: 'sync' })
	// the answer may leave the list as high as it was: no resize tells of it
	const unwatch = component.$watch(() => [component.search, pending()], () => {
		kept = false
		held = outdated() ? before : 0
		menu.style.height = menu.style.paddingBottom = menu.style.minHeight = ''
		place()
	}, { flush: 'post' })
	const close = () => {
		marked.disconnect()
		unwatch()
		unmeasure()
		stop()
	}
	close.keep = () => {
		const { scrollTop, offsetHeight } = menu
		kept = true
		if (side === 'top' || scrollTop > 0) {
			// a new height would move every entry: above the field its lower edge stands still, and a scrolled list that
			// gets lower scrolls back
			menu.style.height = offsetHeight + 'px'
		}
		return () => {
			menu.scrollTop = scrollTop
			if (scrollTop - menu.scrollTop >= 1) {
				// scrolled to an end that is shorter now, maybe shorter than the list is high: how much is missing below
				const { clientHeight } = menu
				const { height } = menu.style
				menu.style.height = '0'
				const lack = scrollTop + clientHeight - menu.scrollHeight
				menu.style.height = height
				menu.style.setProperty('padding-bottom', parseFloat(getComputedStyle(menu).paddingBottom) + lack + 'px', 'important') // over NcSelect's own
				menu.scrollTop = scrollTop
			}
		}
	}
	return close
}
