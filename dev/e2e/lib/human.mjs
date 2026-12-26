// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Scrolling the way a person does: the mouse wheel on a laptop, a finger swipe on touch (CDP touch events), the
// scroll area of a dialog or panel included. Playwright's click() and tap() scroll their target into view first,
// which a person cannot do, so a control hidden under a fixed bar or below a dialog that is taller than the window
// stayed green (the same helper as pulse, TASTE E2). A case calls reach() on a control and clicks it only after reach() said
// it is fully in view and nothing covers its middle. Nothing here moves the page by script.
//
//   const h = await start(page, { touch: page.e2eTouch })
//   const r = await h.reach(dialog.getByRole('button', { name: 'Save' }))   // {ok, why, ratio, coveredBy, steps}

const STEP = 0.6 // one wheel turn or swipe moves about this share of the area's visible height
const SWIPE_MOVES = 12, SWIPE_FRAME = 16, SWIPE_REST = 150 // a swipe: 12 moves one frame apart, then 150 ms at rest

/**
 * Pure: which way to scroll for a box (viewport coordinates) to come fully into the area's visible rect: -1 up,
 * 1 down, 0 it is there (or it is taller than the area and fills it).
 */
export function direction(box, area) {
	if (!box) return 0
	if (box.y < area.y) return box.height > area.height && box.y + box.height > area.y + area.height ? 0 : -1
	if (box.y + box.height > area.y + area.height) return box.height > area.height ? (box.y > area.y ? 1 : 0) : 1
	return 0
}

/** Start on a page. opts.touch: swipe with CDP touch events instead of the wheel; opts.maxSteps (default 80). */
export async function start(page, opts = {}) {
	const touch = !!opts.touch
	const maxSteps = opts.maxSteps ?? 80
	const cdp = touch ? await page.context().newCDPSession(page) : null

	// the visible rect of the nearest scrollable ancestor of el (the viewport for the page), and its scroll state
	const areaOf = (handle) => handle.evaluate((el) => {
		const vw = innerWidth, vh = innerHeight
		const scrolls = (e) => { const s = getComputedStyle(e); return /(auto|scroll|overlay)/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 1 }
		let a = el?.parentElement
		while (a && a !== document.body && a !== document.documentElement && !scrolls(a)) a = a.parentElement
		const page = !a || a === document.body || a === document.documentElement
		const se = document.scrollingElement
		const r = page ? { x: 0, y: 0, width: vw, height: vh } : a.getBoundingClientRect()
		const x0 = Math.max(0, r.x), y0 = Math.max(0, r.y), x1 = Math.min(vw, r.x + r.width), y1 = Math.min(vh, r.y + r.height)
		return { page, x: x0, y: y0, width: Math.max(0, x1 - x0), height: Math.max(0, y1 - y0),
			top: page ? se.scrollTop : a.scrollTop, max: page ? se.scrollHeight - se.clientHeight : a.scrollHeight - a.clientHeight }
	})

	// where a person would put the mouse or finger: inside the area, off fixed and sticky layers when possible (a
	// wheel over a fixed bar does not scroll what lies under it), off drag grips and fields
	const pointIn = (handle, area) => handle.evaluate((el, area) => {
		const xs = [0.5, 0.25, 0.75, 0.1, 0.9], ys = [0.5, 0.3, 0.7, 0.15, 0.85]
		// a fixed or sticky layer that does not hold the target (a bar over the page), or a grip or field under the finger
		const grip = (h) => { for (let e = h; e; e = e.parentElement) if (e.draggable && e.matches('[draggable="true"]')) return true; return false }
		const busy = (h) => {
			for (let e = h; e && !e.contains(el); e = e.parentElement) {
				const p = getComputedStyle(e).position
				if (p === 'fixed' || p === 'sticky') return true
			}
			// a swipe that starts on a button or a link scrolls; one on a drag grip moves the row, one on a field
			// edits it (a person puts the finger beside them)
			for (let e = h; e; e = e.parentElement) {
				if (e.matches('input, textarea, select, [contenteditable="true"], [draggable="true"], .drag-handle')) return true
				if (/^(grab|move)$/.test(getComputedStyle(e).cursor)) return true
			}
			return false
		}
		for (const fy of ys) for (const fx of xs) {
			const x = area.x + area.width * fx, y = area.y + area.height * fy
			const h = document.elementFromPoint(x, y)
			// a finger is wide: the browser gives a touch right beside a drag grip to the grip, which does not scroll
			if (h && !busy(h) && ![-20, 20].some((d) => grip(document.elementFromPoint(x + d, y)) || grip(document.elementFromPoint(x, y + d)))) return { x, y }
		}
		return { x: area.x + area.width / 2, y: area.y + area.height / 2 }
	}, area)

	async function move(at, dy) {
		if (!touch) {
			await page.mouse.move(at.x, at.y)
			await page.mouse.wheel(0, dy)
			await page.waitForTimeout(120) // let smooth scrolling settle
		} else {
			await swipe(at, { dy: -dy })
		}
	}

	/**
	 * A finger lands at this very point (also on a field), rests, drags by dx/dy at a calm pace and rests before it
	 * lifts: no fling past the target.
	 */
	async function swipe(at, { dx = 0, dy = 0, rest = 0 } = {}) {
		const n = SWIPE_MOVES, pts = (i) => [{ x: at.x + (dx * i) / n, y: at.y + (dy * i) / n }]
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pts(0) })
		if (rest) await page.waitForTimeout(rest)
		for (let i = 1; i <= n; i++) {
			await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pts(i) })
			await page.waitForTimeout(SWIPE_FRAME)
		}
		await page.waitForTimeout(SWIPE_REST)
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pts(n) })
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
		await page.waitForTimeout(200) // let smooth scrolling settle
	}

	// how much of el is visible inside every clipping ancestor and the viewport (as toBeInViewport), and what
	// covers its middle (document.elementFromPoint)
	const seen = (handle) => handle.evaluate((el) => new Promise((done) => {
		const io = new IntersectionObserver(([e]) => {
			io.disconnect()
			const r = e.intersectionRect
			let coveredBy = null
			if (e.intersectionRatio > 0) {
				const h = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
				const ok = h && (el.contains(h) || h.closest?.('label')?.control === el)
				if (!ok && h) coveredBy = h.tagName.toLowerCase() + (h.id ? `#${h.id}` : '') + (h.classList.length ? '.' + [...h.classList].slice(0, 3).join('.') : '')
			}
			done({ ratio: Math.round(e.intersectionRatio * 1000) / 1000, box: el.getBoundingClientRect().toJSON(), coveredBy })
		})
		io.observe(el)
	}))

	/**
	 * Scroll like a person until the element is fully in view and not covered. {ok, why, ratio, coveredBy, steps}:
	 * why = null, 'cut off' (never fully in view: the area ends first), 'covered' (in view, a layer lies over its
	 * middle), 'not shown' (hidden or of no size).
	 */
	async function reach(locator) {
		await locator.waitFor({ state: 'attached' })
		const handle = await locator.elementHandle()
		if (!handle) return { ok: false, why: 'not shown', ratio: 0, coveredBy: null, steps: 0 }
		let steps = 0, last = null, still = 0
		for (;;) {
			const s = await seen(handle)
			if (s.box.width === 0 || s.box.height === 0) return { ok: false, why: 'not shown', ratio: 0, coveredBy: null, steps }
			if (s.ratio >= 0.999 && !s.coveredBy) return { ok: true, why: null, ratio: s.ratio, coveredBy: null, steps }
			let area = await areaOf(handle)
			// the inner area is out of view itself: the page brings it in first
			if (!area.page && area.height < 40) {
				area = await page.evaluate(() => {
					const se = document.scrollingElement
					return { page: true, x: 0, y: 0, width: innerWidth, height: innerHeight, top: se.scrollTop, max: se.scrollHeight - se.clientHeight }
				})
			}
			let dir = direction(s.box, area)
			// fully in the area's rect but still cut (another clipping ancestor) or covered by a sticky layer: try on
			if (dir === 0) dir = s.coveredBy && s.box.y < area.y + area.height / 2 ? -1 : 1
			const key = `${area.top}|${Math.round(s.box.y)}`
			still = key === last ? still + 1 : 0
			last = key
			if (still >= 3 || steps >= maxSteps) {
				return { ok: false, why: s.ratio >= 0.999 ? 'covered' : 'cut off', ratio: s.ratio, coveredBy: s.coveredBy, steps }
			}
			// near the target a smaller step, so a swipe does not carry it past the other edge
			const gap = dir > 0 ? s.box.y + s.box.height - (area.y + area.height) : area.y - s.box.y
			const size = Math.max(80, Math.min(area.height * STEP, gap > 0 ? gap + 24 : area.height * STEP))
			await move(await pointIn(handle, area), dir * size)
			steps++
		}
	}

	/** One wheel turn or swipe down on the page, at a point free of fixed bars and controls. */
	async function swipeDown() {
		const vh = await page.evaluate(() => innerHeight)
		const html = await page.locator('body').elementHandle()
		const area = await page.evaluate(() => ({ x: 0, y: 0, width: innerWidth, height: innerHeight }))
		await move(await pointIn(html, area), Math.max(80, vh * STEP))
	}

	return { reach, swipe, swipeDown }
}
