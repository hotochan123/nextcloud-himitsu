// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case wizardEnd: the create wizard ends where its content ends. With 15 and with 50 options (the most there can be)
// step 2 is scrolled by wheel or finger to its end and on: the last button stays in view, so do the title and the
// close button, and the dialog itself has nothing left to scroll. The same for the preview. Laptop, tablet upright and
// sideways, phone upright and sideways.

import { expect, expectEqual, press, until, tr } from '../lib/harness.mjs'
import { openWizard, wizardStep1 } from '../lib/flows.mjs'
import { start } from '../lib/human.mjs'

/** On to the end of the dialog and well past it, the way a person does. */
async function toEndAndOn(page, h, wiz, last) {
	const inView = () => last.evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight })
	const box = await page.locator('.modal-container').boundingBox()
	const view = page.viewportSize()
	const bottom = Math.min(view.height, box.y + box.height)
	const on = async () => {
		const at = { x: box.x + 10, y: box.y + (bottom - box.y) * 0.8 } // beside the fields and the handles
		const by = (bottom - box.y) * 0.6
		if (page.e2eTouch) return h.swipe(at, { dy: -by })
		await page.mouse.move(at.x, at.y)
		await page.mouse.wheel(0, by)
		await page.waitForTimeout(100)
	}
	for (let i = 0; i < 40 && !(await inView()); i++) await on()
	expect(await inView(), 'the last button is reached')
	for (let i = 0; i < 5; i++) await on()
}

async function ends(page, h, wiz, last, what) {
	await toEndAndOn(page, h, wiz, last)
	const m = await wiz.evaluate((el) => {
		const c = el.closest('.modal-container')
		const seen = (e) => { const r = e.getBoundingClientRect(); return r.height > 0 && r.top >= -1 && r.bottom <= innerHeight + 1 }
		return { left: c.scrollHeight - c.clientHeight, top: c.scrollTop, head: seen(el.querySelector('.sv-create__head')), close: seen(c.querySelector('.modal-container__close')) }
	})
	expect(m.left <= 1 && m.top === 0, `${what}: the dialog scrolls on below its content`, m)
	expectEqual([m.head, m.close], [true, true], `${what}: title and close button in view`)
	expect(await last.evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight }), `${what}: the last button has left the view`)
}

async function run(world, device, scheme) {
	const on = `${device} ${scheme}`
	const page = await world.page('e2e-owner', device, scheme)
	const h = await start(page, { touch: page.e2eTouch })
	const wiz = await openWizard(page)
	await wizardStep1(page, wiz, { title: 'E2E Ende', mode: 'multiple_choice' })
	const next = wiz.locator('.sv-wizfoot .sv-btn--primary')
	const option = (i) => wiz.locator(`#sv-opt-${i}`)
	await option(0).waitFor()
	let have = 2
	for (const count of [15, 50]) {
		for (; have < count; have++) await press(page, wiz.getByRole('button', { name: tr('Add option') }))
		for (let i = 0; i < count; i++) await option(i).fill(`Vorschlag ${i + 1}`)
		await until(() => next.isEnabled(), `${on}: ${count} options filled`)
		await ends(page, h, wiz, next, `${on}, ${count} options`)
	}
	await press(page, next)
	await wiz.locator('.sv-summary').waitFor()
	await ends(page, h, wiz, next, `${on}, preview`)
}

export async function wizardEnd(world) {
	await Promise.all([
		run(world, 'laptop', 'light'), run(world, 'tablet', 'dark'), run(world, 'tabletLandscape', 'light'),
		run(world, 'phone', 'light'), run(world, 'phoneLandscape', 'dark'),
	])
}
