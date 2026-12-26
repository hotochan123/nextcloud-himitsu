// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case smallDialogs: the five small dialogs (cast a vote, close and delete a poll, delete a poll without a creator, discard a
// draft) are the same box on every device: in the middle of the window with a margin around it, the close button level with
// the first line of the title and as far from the edge everywhere. In a window lower than the text only the text scrolls, by
// wheel or swipe. Cancel, the close button and Escape give the keyboard focus back to the button that opened the dialog,
// also while it still fades in, and also to a button the click did not focus (Safari). Both dialogs that send a result say
// what accounts without an email address get; the one of a running poll does not.

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { ADMIN, ADMIN_PAGE, OUT, api, expect, expectEqual, expectLayout, expectScheme, openApp, press, runLanguage, tr, until } from '../lib/harness.mjs'
import { openWizard } from '../lib/flows.mjs'
import { start } from '../lib/human.mjs'

const RUN = Date.now().toString(36)
const OWNER = 'e2e-owner'
const RUNS = [['laptop', 'light'], ['laptop200', 'dark'], ['tablet', 'dark'], ['phone', 'light'], ['phone', 'dark'], ['phoneLandscape', 'light']]
const ORPHANS = [{ id: 901, createdAt: 1700000000 }, { id: 902, createdAt: 1700000000 }]

async function shot(page, name) {
	if (process.env.HIMITSU_E2E_SHOTS !== '1') return
	mkdirSync(join(OUT, 'smallDialogs-shots'), { recursive: true })
	await page.screenshot({ path: join(OUT, 'smallDialogs-shots', `${runLanguage()}-${page.e2eLabel}-${name}.png`) })
}

const box = (page) => page.locator('.sv-dialog')
const cross = (page) => box(page).locator('.sv-dialog__close')
const cancelOf = (page) => box(page).locator('.sv-dialog__actions button').first()

/** The place of the box in its overlay, and of the first line of the title and the close button in the box. */
const measure = (page) => box(page).evaluate((d) => {
	const mid = (r) => r.top + r.height / 2
	const b = d.getBoundingClientRect(), o = d.closest('.sv-backdrop, .modal-mask').getBoundingClientRect()
	const title = d.querySelector('.sv-dialog__title'), range = document.createRange()
	range.selectNodeContents([...title.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim()).pop())
	const line = range.getClientRects()[0], x = d.querySelector('.sv-dialog__close')
	const button = x.getBoundingClientRect(), icon = x.querySelector('svg').getBoundingClientRect()
	const lockIcon = title.querySelector('svg')
	return {
		levels: [mid(button), mid(icon), ...(lockIcon ? [mid(lockIcon.getBoundingClientRect())] : [])].map((y) => Math.round((y - mid(line)) * 10) / 10),
		titleFree: Math.max(...[...range.getClientRects()].map((r) => r.right)) <= button.left,
		corner: [button.top - b.top, b.right - button.right].map((v) => Math.round(v * 10) / 10),
		width: b.width,
		gaps: { left: b.left, right: innerWidth - b.right, top: b.top, bottom: innerHeight - b.bottom },
		off: [b.left + b.width / 2 - o.left - o.width / 2, mid(b) - mid(o)],
	}
})

async function sameBox(page, h, scheme, what) {
	await box(page).waitFor()
	await page.waitForTimeout(450) // the fade-in
	const m = await measure(page)
	expect(m.levels.every((d) => Math.abs(d) <= 1), `${what}: close button, its cross and the title are not level`, m)
	expect(m.titleFree, `${what}: the title runs below the close button`, m)
	expect(m.corner.every((d) => Math.abs(d - 13) <= 1), `${what}: the close button has another distance to the edge`, m)
	expect(m.width <= 420.5 && Object.values(m.gaps).every((g) => g >= 15.5), `${what}: no small box with a margin`, m)
	expect(m.off.every((d) => Math.abs(d) <= 1), `${what}: not in the middle`, m)
	await inView(page, h, what)
	await expectLayout(page, '.sv-dialog', what)
	await expectScheme(page, '.sv-dialog', scheme, what)
	await shot(page, what.replace(/.*: /, '').replace(/\W+/g, '-'))
}

/** Title, close button and both buttons are whole and free without any scrolling. */
async function inView(page, h, what) {
	for (const el of [box(page).locator('.sv-dialog__title'), cross(page), ...await box(page).locator('.sv-dialog__actions button').all()]) {
		const r = await h.reach(el)
		expect(r.ok && r.steps === 0, `${what}: "${(await el.textContent()).trim() || 'the close button'}" is not in view`, r)
	}
}

const NO_ADDRESS = 'Anyone without an email address only gets the short result as a notification.'
const saysNoAddress = async (page) => (await box(page).locator('.sv-dialog__body').innerText()).includes(tr(NO_ADDRESS))

/** A window lower than the text: only the text scrolls, by wheel or swipe, to its very end. */
async function lowWindow(page, h, what) {
	const full = page.viewportSize()
	await page.setViewportSize({ width: Math.min(full.width, 390), height: 300 })
	await page.waitForTimeout(300)
	const area = box(page).locator('.sv-dialog__scroll')
	const rest = () => area.evaluate((a) => a.scrollHeight - a.clientHeight - a.scrollTop)
	expect(await rest() > 4, `${what}: the text does not scroll in the low window`, await rest())
	await inView(page, h, `${what}: low window`)
	await shot(page, `${what.replace(/.*: /, '').replace(/\W+/g, '-')}-low`)
	const a = await area.boundingBox()
	const at = { x: a.x + a.width / 2, y: a.y + a.height / 2 }
	for (let i = 0; i < 12 && await rest() > 1; i++) {
		if (page.e2eTouch) await h.swipe(at, { dy: -60 })
		else { await page.mouse.move(at.x, at.y); await page.mouse.wheel(0, 60); await page.waitForTimeout(150) }
	}
	expect(await rest() <= 1, `${what}: the end of the text is not reached by wheel or swipe`, await rest())
	await inView(page, h, `${what}: low window, text at its end`)
	await page.setViewportSize(full)
}

const focused = (locator) => locator.evaluate((el) => el === document.activeElement)
/** The focus is there, and stays. */
async function focusBack(page, locator, what) {
	await box(page).waitFor({ state: 'detached' })
	await until(() => focused(locator), `${what}: focus back on the button`, 5000, 50)
	await page.waitForTimeout(500)
	expect(await focused(locator), `${what}: the focus moved on`)
}

const WAYS = {
	Cancel: (page) => press(page, cancelOf(page)),
	'the close button': (page) => press(page, cross(page)),
	Escape: (page) => page.keyboard.press('Escape'),
}
/** Opens by keyboard focus and click, and leaves in the first frame of the dialog, all inside the page. Returns its opacity then. */
const leaveAtOnce = (opener, way, root) => opener.evaluate(async (button, { way, root }) => {
	button.focus()
	button.click()
	let el
	for (let i = 0; i < 600 && !(el = document.querySelector(root)); i++) await new Promise((done) => requestAnimationFrame(done))
	const mask = el.closest('.modal-mask')
	const opacity = Number(getComputedStyle(mask).opacity)
	if (way === 'Escape') document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true, cancelable: true }))
	else if (way === 'Cancel') [...mask.querySelectorAll('.sv-dialog__actions button, .sv-wizfoot > button')][0].click()
	else mask.querySelector('.sv-dialog__close, .modal-container__close').click()
	return opacity
}, { way, root })

async function everyWay(page, opener, what) {
	for (const [way, leave] of Object.entries(WAYS)) {
		const opacity = await leaveAtOnce(opener, way, '.sv-dialog')
		expect(opacity < 1, `${what}, ${way} at once: the dialog had faded in already`, opacity)
		await focusBack(page, opener, `${what}, ${way} at once`)
		await press(page, opener)
		await until(() => focused(cancelOf(page)), `${what}: the dialog takes the focus`, 15000, 50)
		await leave(page)
		await focusBack(page, opener, `${what}, ${way}`)
	}
	// Safari does not focus a button that is clicked
	await opener.evaluate((el) => { document.activeElement.blur(); el.click() })
	await until(() => focused(cancelOf(page)), `${what}: the dialog takes the focus`, 15000, 50)
	await page.keyboard.press('Escape')
	await focusBack(page, opener, `${what}, clicked without focus`)
}

export async function smallDialogs(world) {
	const poll = await world.poll(OWNER, { title: `E2E Dialoge ${RUN}`, mode: 'simple_majority', options: ['Ja', 'Nein'] })
	const done = await world.poll(OWNER, { title: `E2E Dialoge Ende ${RUN}`, mode: 'simple_majority', options: ['Ja', 'Nein'] })
	await api(OWNER, 'POST', `/polls/${done.id}/vote`, { payload: { optionId: done.options[0].id } })
	await api(OWNER, 'POST', `/polls/${done.id}/close`)
	const adminPage = async (device, scheme) => {
		const page = await world.page(ADMIN, device, scheme)
		await page.route('**/admin/polls', (r) => r.fulfill({ json: ORPHANS }))
		await page.goto(ADMIN_PAGE)
		await page.locator('.sv-orphans li').nth(1).waitFor()
		return page
	}
	const orphan = (page) => page.locator('.sv-orphans li button').first()
	const owner = (page, name) => page.locator('.sv-owner').getByRole('button', { name: tr(name) })

	const look = async (device, scheme) => {
		const on = `${device} ${scheme}`
		const page = await world.page(OWNER, device, scheme)
		const h = await start(page, { touch: page.e2eTouch })
		const shut = async () => { await press(page, cancelOf(page)); await box(page).waitFor({ state: 'detached' }) }
		await openApp(page, '/poll/' + poll.id)
		await press(page, page.locator('.vote-form label.sv-opt').first())
		await press(page, page.locator('.sv-submit'))
		await sameBox(page, h, scheme, `${on}: vote`)
		await shut()
		await press(page, owner(page, 'Close poll'))
		await sameBox(page, h, scheme, `${on}: close`)
		await shut()
		await press(page, owner(page, 'Delete poll'))
		await sameBox(page, h, scheme, `${on}: delete`)
		expect(!await saysNoAddress(page), `${on}: the dialog of a running poll speaks of a result`)
		await lowWindow(page, h, `${on}: delete`)
		await shut()

		await openApp(page, '/poll/' + done.id)
		await press(page, owner(page, 'Delete poll'))
		await sameBox(page, h, scheme, `${on}: delete and send`)
		expect(await saysNoAddress(page), `${on}: delete and send does not say what accounts without an address get`)
		await lowWindow(page, h, `${on}: delete and send`)
		await shut()

		const wiz = await openWizard(page)
		await page.waitForTimeout(450)
		if (device.startsWith('phone')) {
			const c = await page.locator('.sv-wizard .modal-container').evaluate((e) => { const r = e.getBoundingClientRect(); return [r.left, innerWidth - r.right, innerHeight - r.bottom] })
			expect(c.every((d) => Math.abs(d) <= 1), `${on}: the wizard does not fill the window`, c)
		}
		await wiz.locator('#sv-title').fill('Sommerfest')
		await page.keyboard.press('Escape')
		await sameBox(page, h, scheme, `${on}: discard`)
		await page.context().close()

		const admin = await adminPage(device, scheme)
		const ah = await start(admin, { touch: admin.e2eTouch })
		await press(admin, orphan(admin))
		await sameBox(admin, ah, scheme, `${on}: orphan`)
		expect(await saysNoAddress(admin), `${on}: orphan does not say what accounts without an address get`)
		await lowWindow(admin, ah, `${on}: orphan`)
		await admin.context().close()
	}

	const focus = async (device) => {
		const page = await world.page(OWNER, device, 'light')
		await openApp(page, '/poll/' + poll.id)
		await everyWay(page, owner(page, 'Close poll'), `${device} close`)
		await everyWay(page, owner(page, 'Delete poll'), `${device} delete`)

		// the wizard: untouched it closes at once; the question over a begun one leaves it open, with the focus in the field
		await openApp(page, '/')
		const opener = page.locator('.sv-header button')
		const wiz = page.locator('.sv-create')
		for (const way of Object.keys(WAYS)) {
			const opacity = await leaveAtOnce(opener, way, '.sv-create')
			expect(opacity < 1, `${device} wizard, ${way} at once: it had faded in already`, opacity)
			await wiz.waitFor({ state: 'detached' })
			await focusBack(page, opener, `${device} wizard, ${way} at once`)
		}
		await opener.evaluate((el) => { document.activeElement.blur(); el.click() })
		const field = wiz.locator('#sv-title')
		await until(() => page.evaluate(() => !!document.activeElement.closest('.sv-wizard')), `${device} wizard takes the focus`, 15000, 50)
		await field.fill('Sommerfest')
		const opacity = await field.evaluate(async (el) => {
			const escape = () => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true, cancelable: true }))
			el.focus()
			escape()
			let box
			for (let i = 0; i < 600 && !(box = document.querySelector('.sv-discard')); i++) await new Promise((done) => requestAnimationFrame(done))
			const now = Number(getComputedStyle(box.closest('.modal-mask')).opacity)
			escape()
			return now
		})
		expect(opacity < 1, `${device} question, Escape at once: it had faded in already`, opacity)
		await focusBack(page, field, `${device} question, Escape at once`)
		expectEqual(await field.inputValue(), 'Sommerfest', `${device}: the draft after Escape twice`)
		await page.keyboard.press('Escape')
		await press(page, box(page).getByRole('button', { name: tr('Discard'), exact: true }))
		await wiz.waitFor({ state: 'detached' })
		await focusBack(page, opener, `${device} wizard, clicked without focus, discarded`)
		await page.context().close()

		const admin = await adminPage(device, 'dark')
		await everyWay(admin, orphan(admin), `${device} orphan`)
		await admin.context().close()
	}

	// at most three pages at once
	const jobs = [() => focus('laptop'), () => focus('phone'), ...RUNS.map((r) => () => look(...r))]
	await Promise.all([0, 1, 2].map(async () => { for (let j = jobs.shift(); j; j = jobs.shift()) await j() }))
	expectEqual([(await api(OWNER, 'GET', '/polls/' + poll.id)).status, (await api(OWNER, 'GET', '/polls/' + done.id)).status], ['open', 'closed'], 'the polls nobody closed or deleted')
}
