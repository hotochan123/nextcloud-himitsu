// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Where the keyboard focus is and that one sees it: out from under a bar that stays in view, and never left on the page
// itself when what had it goes away.

/**
 * Runs `then` a frame after `target` got the focus, if it got it by keyboard: a page that scrolls under a pressed mouse
 * button would lose the click.
 */
export function whenKeyboardFocused(target, then) {
	requestAnimationFrame(() => {
		if (target.matches(':focus-visible')) {
			then()
		}
	})
}

/**
 * Scrolls `el` out from under `bar`, which stays in view while the page scrolls: the browser counts what lies under it as
 * in view, so not with `nearest`.
 * covered(box, over) = the caller's rule on when it scrolls, from the rectangles of `el` and `bar`.
 * block = where `el` goes, as in scrollIntoView; at 'start' and 'end' it keeps `gap` px clear of the bar.
 */
export function clearOfBar(el, bar, { covered, block, gap = 0 }) {
	if (!bar || bar.contains(el) || !covered(el.getBoundingClientRect(), bar.getBoundingClientRect())) {
		return
	}
	const margin = { start: 'scrollMarginTop', end: 'scrollMarginBottom' }[block]
	if (margin) {
		el.style[margin] = bar.offsetHeight + gap + 'px'
	}
	el.scrollIntoView({ block })
}

/** Whether what had the keyboard focus is gone, or about to go: `leaving` is the selector of a part that fades out. */
export function focusIsLost(leaving = null) {
	const active = document.activeElement
	return active === document.body || (leaving !== null && active.closest(leaving) !== null)
}

/** Puts a lost keyboard focus on `el`; the page stays where it is. */
export function focusIfLost(el) {
	if (focusIsLost()) {
		el?.focus({ preventScroll: true })
	}
}

/**
 * The `beforeRouteEnter` of a view: `arrived` is true when it was reached from another page of the app, not when the app
 * was opened, because what had the keyboard focus went away with that page. No mixin: vue-router does not look there.
 */
export function noteArrival(to, from, next) {
	next(vm => { vm.arrived = from.matched.length > 0 })
}
