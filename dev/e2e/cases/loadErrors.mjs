// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case loadErrors: what cannot be loaded, counted or saved is said where it happens, with "Try again". The list, a poll, its
// result, the admin settings (loading and saving) and the count of the voters in the wizard are answered with 500 or cut off.
// The notice stays while another try runs, one press asks once, the button keeps the focus after a second failure, and after
// success the focus is on what was loaded; the frame around a field of names keeps clear of its text. What is there already stays: the list after creating a poll, answers on a refused
// ballot, the choices on the admin page. The reload at a deadline fails without a word. With 12 groups and 40 accounts on the
// admin page "Not saved" is in view at once and while one scrolls, by wheel and finger, on every device, and hides nothing for good.

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { ADMIN, ADMIN_PAGE, OUT, TEAM, api, expect, expectEqual, expectLayout, expectScheme, openApp, press, resetAccess, runLanguage, sleep, tr, until } from '../lib/harness.mjs'
import { openWizard, pickVoter, shownVoterCount } from '../lib/flows.mjs'
import { start } from '../lib/human.mjs'
import { message } from './savedPlace.mjs'

const OWNER = 'e2e-owner'
const VOTER = 'e2e-voter'
export const FAIL = {
	500: (route) => route.fulfill({ status: 500, contentType: 'text/html', body: '<html>' }),
	offline: (route) => route.abort('internetdisconnected'),
}

async function shot(page, name) {
	if (process.env.HIMITSU_E2E_SHOTS !== '1') return
	mkdirSync(join(OUT, 'loadErrors-shots'), { recursive: true })
	await page.screenshot({ path: join(OUT, 'loadErrors-shots', `${runLanguage()}-${page.e2eLabel}-${name}.png`) })
}

const isList = (url) => url.pathname.endsWith('/api/1.0/polls')
const isSettings = (url) => url.pathname.endsWith('/api/1.0/admin/settings')
export const isCount = (url) => url.pathname.endsWith('/api/1.0/voters/count')

/** Lets requests of `method` to `match` fail while gate.how is set (500, offline), or hold until gate.free() with 'hold'. */
export async function gate(page, match, method, how) {
	const g = { how, asked: 0, free: () => {} }
	await page.route(match, async (route) => {
		if (route.request().method() !== method) return route.fallback()
		g.asked++
		if (g.how === 'hold') {
			await new Promise((resolve) => { g.free = resolve })
			return FAIL[500](route)
		}
		return g.how ? FAIL[g.how](route) : route.continue()
	})
	return g
}

const notice = (page, text) => page.locator('.sv-load-failed', { hasText: tr(text) })
export const retryOf = (box) => box.getByRole('button', { name: tr('Try again') })
export const focused = (locator, what) => until(() => locator.evaluate((el) => el === document.activeElement), `focus: ${what}`, 5000, 50)

/**
 * The frame around a field of names that got the keyboard focus: seen, at least 4 px clear of everything in the field, over
 * no neighbour and not cut off sideways. Without `keyboard` (mouse, finger) there is none.
 */
async function frame(field, keyboard, what) {
	const m = await field.evaluate((el) => {
		const cs = getComputedStyle(el)
		const width = cs.outlineStyle === 'none' ? 0 : parseFloat(cs.outlineWidth)
		const grow = (r, by) => ({ l: r.left - by, t: r.top - by, r: r.right + by, b: r.bottom + by })
		const boxes = (root) => {
			const out = []
			const add = (r, name) => { if (r.width > 1 && r.height > 1) out.push({ ...grow(r, 0), name }) }
			for (const e of root.querySelectorAll('svg, input, button, .vs__dropdown-toggle')) add(e.getBoundingClientRect(), e.tagName + '.' + (e.getAttribute('class') || ''))
			const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
			for (let n; (n = walk.nextNode());) {
				if (!n.data.trim() || n.parentElement.closest('.hidden-visually')) continue
				const range = document.createRange()
				range.selectNodeContents(n)
				for (const r of range.getClientRects()) add(r, n.data.trim().slice(0, 30))
			}
			return out
		}
		const gap = parseFloat(cs.outlineOffset)
		const inner = grow(el.getBoundingClientRect(), gap)
		const outer = grow(el.getBoundingClientRect(), gap + width)
		const near = boxes(el).filter((b) => b.l - inner.l < 4 || b.t - inner.t < 4 || inner.r - b.r < 4 || inner.b - b.b < 4).map((b) => b.name)
		const over = [el.previousElementSibling, el.nextElementSibling].filter(Boolean)
			.flatMap((e) => [...boxes(e), { ...grow(e.getBoundingClientRect(), 0), name: e.className }])
			.filter((b) => b.r > b.l && b.b > b.t && b.l < outer.r && b.r > outer.l && b.t < outer.b && b.b > outer.t).map((b) => b.name)
		let [left, right] = [0, document.documentElement.clientWidth]
		for (let a = el.parentElement; a; a = a.parentElement) {
			if (getComputedStyle(a).overflowX === 'visible') continue
			left = Math.max(left, a.getBoundingClientRect().left)
			right = Math.min(right, a.getBoundingClientRect().right)
		}
		return { width, near, over, cut: outer.l < left || outer.r > right }
	})
	if (!keyboard) return expectEqual(m.width, 0, `${what}: a frame without the keyboard`)
	expect(m.width >= 2, `${what}: no frame with the keyboard focus`, m)
	expectEqual([m.near, m.over, m.cut], [[], [], false], `${what}: the frame runs through its field, over a neighbour, or is cut off`)
}

/**
 * Pressed twice while the answer is held back: one request, the box does not move, the focus stays; then a try that works,
 * with Enter if `keyboard`.
 */
export async function retries(page, g, box, what, keyboard = false) {
	const button = retryOf(box)
	const place = async () => { const b = await box.boundingBox(); return [Math.round(b.y), Math.round(b.height)] }
	const before = await place()
	g.how = 'hold'
	g.asked = 0
	await press(page, button)
	await until(async () => (await button.getAttribute('aria-busy')) === 'true', `${what}: the button shows that it works`, 5000, 20)
	expectEqual(await place(), before, `${what}: place of the message while it tries again`)
	await press(page, button)
	await sleep(150)
	expectEqual(g.asked, 1, `${what}: requests after two presses`)
	g.free()
	await until(async () => (await button.getAttribute('aria-busy')) === null, `${what}: at rest after another failure`)
	await focused(button, `${what}: "Try again" after another failure`)
	g.how = null
	await (keyboard ? page.keyboard.press('Enter') : press(page, button))
	await box.waitFor({ state: 'detached' })
}

async function list(world, title, device, scheme, how) {
	const what = `list ${device} ${how}`
	const page = await world.page(OWNER, device, scheme, `list-${device}-${scheme}`)
	const g = await gate(page, isList, 'GET', how)
	await openApp(page, '/')
	const box = notice(page, 'The polls could not be loaded.')
	await box.waitFor()
	expectEqual([await page.getByText(tr('No polls yet')).count(), await page.locator('.sv-poll-filters, .sv-sk').count()], [0, 0], `${what}: empty list, filter or skeleton`)
	await expectLayout(page, '.sv-page', what)
	await expectScheme(page, '.sv-page', scheme, what)
	await shot(page, '1-failed')
	await retries(page, g, box, what)
	await page.locator('.sv-vote-card', { hasText: title }).waitFor()
	await focused(page.locator('.sv-header h2'), `${what}: the heading after success`)
	await shot(page, '2-loaded')
}

// A list is there, a new poll is created, loading again fails: both stand on the page
async function afterCreate(world, title) {
	const page = await world.page(OWNER, 'laptop', 'dark', 'created')
	const g = await gate(page, isList, 'GET', null)
	await openApp(page, '/')
	const card = (text) => page.locator('.sv-vote-card', { hasText: text })
	await card(title).waitFor()
	const fresh = title.replace('Laden', 'Neu')
	// what the wizard does after its last button, without walking through it: it is walked in the case wizard
	const wiz = await openWizard(page)
	await wiz.locator('#sv-title').fill(fresh)
	await pickVoter(page, wiz, TEAM, tr('{name} (group)', { name: TEAM }))
	await press(page, wiz.getByRole('button', { name: tr('Next: Options') }))
	await wiz.locator('#sv-opt-0').fill('Ja')
	await wiz.locator('#sv-opt-1').fill('Nein')
	await press(page, wiz.getByRole('button', { name: tr('Next: Preview') }))
	g.how = '500'
	const created = page.waitForResponse((r) => isList(new URL(r.url())) && r.request().method() === 'POST')
	await press(page, wiz.getByRole('button', { name: tr('Create poll') }))
	world.track(OWNER, (await (await created).json()).id)
	const box = notice(page, 'The polls could not be loaded.')
	await box.waitFor()
	await wiz.waitFor({ state: 'detached' })
	expect(await card(title).isVisible(), 'after creating: the list from before is gone')
	expect((await box.innerText()).includes(tr('The list below may be out of date.')), 'after creating: the message does not say that the list is old')
	expectEqual(await card(fresh).count(), 0, 'after creating: the new poll')
	await expectLayout(page, '.sv-page', 'list after creating')
	await shot(page, '1-kept')
	g.how = null
	await press(page, retryOf(box))
	await card(fresh).waitFor()
	await box.waitFor({ state: 'detached' })
}

// The list asks by itself at a deadline: a failure says nothing, and the poll stays where it is
async function silent(world) {
	const page = await world.page(OWNER, 'phone', 'light', 'silent')
	const poll = { id: 1, title: 'Gleich zu Ende', mode: 'simple_majority', status: 'open', hasVoted: false, isOwner: true, closesAt: Math.floor(Date.now() / 1000) + 12, closedAt: null }
	let asked = 0
	await page.route(isList, (route) => (++asked === 1 ? route.fulfill({ json: [poll] }) : FAIL[500](route)))
	await openApp(page, '/')
	await page.locator('.sv-vote-card', { hasText: poll.title }).waitFor()
	await until(() => asked === 2, 'silent: the list asks again at the deadline', 30000)
	await sleep(500)
	expectEqual([await page.locator('.sv-load-failed, .toastify').count(), await page.locator('.sv-vote-card').count()], [0, 1], 'silent: messages and cards')
}

const pollUrl = (id) => (url) => url.pathname.endsWith('/api/1.0/polls/' + id)

async function pollPage(world, poll, device, scheme, how) {
	const what = `poll ${device} ${how}`
	const page = await world.page(VOTER, device, scheme, `poll-${device}-${scheme}`)
	const g = await gate(page, pollUrl(poll.id), 'GET', how)
	await openApp(page, '/poll/' + poll.id)
	const box = notice(page, 'The poll could not be loaded.')
	await box.waitFor()
	expectEqual([await page.locator('.toastify').count(), await page.locator('.sv-head').count()], [0, 0], `${what}: a second message or parts of the poll`)
	await expectLayout(page, '.sv-page', what)
	await expectScheme(page, '.sv-page', scheme, what)
	await shot(page, '1-failed')
	await retries(page, g, box, what)
	await focused(page.locator('.sv-head__title'), `${what}: the title after success`)
	await page.locator('.vote-form').waitFor()

	// gone meanwhile: "Poll not found", no "Try again"
	await page.route(pollUrl(poll.id), (route) => route.fulfill({ status: 404, json: { error: 'x' } }))
	await page.reload()
	await page.locator('.sv-notice', { hasText: tr('Poll not found') }).waitFor()
	expectEqual(await page.locator('.sv-load-failed').count(), 0, `${what}: "Try again" on a poll that is gone`)
}

const vote = async (page, answer) => {
	await press(page, page.locator('.vote-form').getByText(answer, { exact: true }))
	await press(page, page.locator('.vote-form .sv-submit'))
	await press(page, page.locator('.sv-dialog__actions .sv-btn--primary'))
}

// Refused, and the poll cannot be loaded: the answers stay. Cast, and it cannot be loaded: no ballot any more.
async function ballot(world, poll) {
	const page = await world.page(OWNER, 'phone', 'light', 'ballot')
	const g = await gate(page, pollUrl(poll.id), 'GET', null)
	await openApp(page, '/poll/' + poll.id)
	await page.locator('.vote-form').waitFor()
	g.how = '500'
	const refuse = (route) => route.fulfill({ status: 403, json: { error: 'Nein' } })
	await page.route('**/vote', refuse)
	await vote(page, 'Ja')
	await page.locator('.toastify, [class*="_toast_"]', { hasText: tr('The poll could not be loaded.') }).first().waitFor()
	expectEqual([await page.locator('.sv-load-failed').count(), await page.locator('.vote-form input:checked').count()], [0, 1], 'refused vote: message in place of the ballot, answers')
	await page.unroute('**/vote', refuse)
	// the question is still open: the same vote once more
	await press(page, page.locator('.sv-dialog__actions .sv-btn--primary'))
	const box = notice(page, 'The poll could not be loaded.')
	await box.waitFor()
	expectEqual(await page.locator('.vote-form').count(), 0, 'vote cast: the old ballot')
	await shot(page, '1-after-vote')
	g.how = null
	await press(page, retryOf(box))
	await page.getByText(tr('You have already voted.')).waitFor()

	// closing works, loading fails while the dialog still fades out
	await press(page, page.getByRole('button', { name: tr('Close poll') }))
	const dialog = page.locator('.sv-confirm')
	await dialog.waitFor()
	await sleep(400)
	g.how = 'offline'
	await press(page, dialog.locator('.sv-dialog__actions').getByRole('button', { name: tr('Close'), exact: true }))
	await box.waitFor()
	expectEqual(await page.locator('.modal-mask').count(), 0, 'closed: the dialog')
	g.how = null
	await press(page, retryOf(box))
	await page.locator('.results-view').waitFor()
}

async function result(world, poll) {
	const page = await world.page(VOTER, 'tablet', 'dark', 'result')
	const g = await gate(page, (url) => url.pathname.endsWith(`/polls/${poll.id}/results`), 'GET', '500')
	await openApp(page, '/poll/' + poll.id)
	const box = notice(page, 'The result could not be loaded.')
	await box.waitFor()
	expectEqual([await page.locator('.sv-head').count(), await page.locator('.results-view, .sv-export').count()], [1, 0], 'result: head and parts of a result')
	await expectLayout(page, '.sv-page', 'result not loaded')
	await shot(page, '1-failed')
	await retries(page, g, box, 'result')
	await page.locator('.results-view').waitFor()
	await focused(page.locator('.sv-results-title'), 'result: its heading after success')
}

async function voters(world, device, scheme, how, keyboard) {
	const what = `voters ${device} ${how}${keyboard ? ' keyboard' : ''}`
	const page = await world.page(OWNER, device, scheme, `voters-${device}-${scheme}`)
	const g = await gate(page, isCount, 'POST', how)
	const wiz = await openWizard(page)
	const next = wiz.getByRole('button', { name: tr('Next: Options') })
	const foot = wiz.locator('.sv-wizfoot .sv-hint')
	const waits = tr('You can continue once the eligible voters have been counted.')
	const box = wiz.locator('.sv-count-failed')
	const reads = (text, when) => until(async () => (await foot.innerText()).trim() === text, `${what}: the reason at "Next" ${when}`, 5000, 50)
	await pickVoter(page, wiz, TEAM, tr('{name} (group)', { name: TEAM }))
	await box.getByText(tr('The eligible voters could not be counted.')).waitFor()
	await reads(waits, 'without a title')
	await wiz.locator('#sv-title').fill('E2E Zählen')
	await reads(waits, 'with a title')
	expectEqual([await wiz.getByText(tr('Counting eligible voters …')).count(), await page.locator('.toastify').count()], [0, 0], `${what}: still counting, or a second message`)
	expect(await next.isDisabled(), `${what}: "Next" is free without a count`)
	await wiz.locator('#sv-quorum').fill('150')
	await reads(tr('To continue, correct: {fields}.', { fields: `${tr('Eligible voters')}, ${tr('Minimum turnout')}` }), 'with another wrong field')
	await wiz.locator('#sv-quorum').fill('0')
	await expectLayout(page, '.sv-create', what)
	await retryOf(box).scrollIntoViewIfNeeded()
	await shot(page, '1-failed')
	await next.scrollIntoViewIfNeeded()
	await shot(page, '2-next')
	await retryOf(box).scrollIntoViewIfNeeded()
	const scrolled = () => wiz.evaluate((el) => { let a = el; while (a && a.scrollTop === 0) a = a.parentElement; return a ? a.scrollTop : 0 })
	const before = await scrolled()
	await retries(page, g, box, what, keyboard)
	await until(async () => (await shownVoterCount(wiz)) === 3, `${what}: counted`)
	await focused(wiz.locator('.sv-voters'), `${what}: the field after success`)
	await frame(wiz.locator('.sv-voters'), keyboard, what)
	await shot(page, keyboard ? '3-frame' : '3-no-frame')
	// the button and the reason at "Next" are gone, so at its end the dialog gets shorter by both, but it does not go back to the top
	await sleep(300)
	const after = await scrolled()
	expect(before > 100 && after > before - 130, `${what}: the dialog scrolled by itself`, [before, after])
	expectEqual(await page.locator('.vs__dropdown-menu').count(), 0, `${what}: a list opened by itself`)
	expectEqual(await foot.count(), 0, `${what}: a reason though all is done`)
	await press(page, next)
	await wiz.locator('#sv-opt-0').waitFor()
}

// Loading and saving on the admin page. Changes the access for real, so nothing else of this case runs beside it.
async function settings(world, device, scheme, how) {
	const what = `admin ${device} ${how}`
	const stored = () => api(ADMIN, 'GET', '/admin/settings')
	await api(ADMIN, 'POST', '/admin/settings', { restricted: true, groups: [TEAM], users: [] })
	const page = await world.page(ADMIN, device, scheme, `admin-${device}-${scheme}`)
	const get = await gate(page, isSettings, 'GET', 'hold')
	const post = await gate(page, isSettings, 'POST', null)
	const section = page.locator('.settings-section').filter({ hasText: tr('Himitsu – Access') }).first()
	const toggle = section.locator('.checkbox-radio-switch')
	await page.goto(ADMIN_PAGE)
	await section.locator('.sv-sk').waitFor()
	expectEqual(await toggle.count(), 0, `${what}: a switch before its state is known`)
	get.how = how
	get.free()
	const box = notice(page, 'The settings could not be loaded.')
	await box.waitFor()
	expectEqual(await toggle.count(), 0, `${what}: a switch though its state is unknown`)
	await expectLayout(page, '.settings-section', what)
	await shot(page, '1-load-failed')
	await retries(page, get, box, what)
	expect(await toggle.locator('input').isChecked(), `${what}: the switch does not show what is stored`)

	// a group taken away is not saved: it stays away on the page, the message is right below the field
	const unsaved = notice(page, 'Not saved')
	const groups = section.locator('.sv-admin__field').first()
	post.how = how
	await press(page, groups.locator('.vs__deselect'))
	await unsaved.waitFor()
	const below = async (el) => { const [a, b] = [await el.boundingBox(), await unsaved.boundingBox()]; return b.y - a.y - a.height }
	expect(await below(groups) >= 0 && await below(groups) <= 20, `${what}: "Not saved" is not below the groups`, await below(groups))
	expectEqual([await groups.locator('.vs__selected').count(), (await stored()).allowedGroups.length], [0, 1], `${what}: group on the page and stored`)
	await page.keyboard.press('Escape')
	await expectLayout(page, '.settings-section', `${what} not saved`)
	await shot(page, '2-groups-not-saved')
	await retries(page, post, unsaved, `${what} groups`, true)
	await section.locator('.sv-admin__status', { hasText: tr('Saved') }).waitFor({ timeout: 1500 })
	await focused(groups, `${what}: the field after success`)
	await frame(groups, true, `${what} groups`)
	await shot(page, '2-groups-frame')
	expectEqual((await stored()).allowedGroups.length, 0, `${what}: stored groups after "Try again"`)

	// the switch: off on the page, on in the store until "Try again"
	post.how = how
	await press(page, toggle.locator('.checkbox-content, label').first())
	await unsaved.waitFor()
	expect(await below(toggle) >= 0 && await below(toggle) <= 20, `${what}: "Not saved" is not below the switch`)
	expectEqual([await toggle.locator('input').isChecked(), (await stored()).restricted], [false, true], `${what}: switch on the page and stored`)
	await shot(page, '3-switch-not-saved')

	// an older saving that fails late does not take back the success of a newer one
	post.how = 'hold'
	post.asked = 0
	await press(page, toggle.locator('.checkbox-content, label').first())
	await until(() => post.asked === 1, `${what}: the older saving`)
	await sleep(200)
	const late = post.free
	post.how = null
	await press(page, toggle.locator('.checkbox-content, label').first())
	await unsaved.waitFor({ state: 'detached' })
	late()
	await sleep(300)
	expectEqual([await unsaved.count(), (await stored()).restricted], [0, false], `${what}: message and store after a late failure`)
}

// Fields longer than the window: "Not saved" is seen without scrolling, wherever one is, and every cross can be reached.
async function longLists(world, device, scheme) {
	const what = `long lists ${device}`
	const page = await world.page(ADMIN, device, scheme, `long-${device}-${scheme}`)
	const h = await start(page, { touch: page.e2eTouch })
	const many = (count, name) => Array.from({ length: count }, (_, i) => ({ id: `${name}-${i}`, label: `${name} für Quartiersentwicklung und Nachbarschaft ${i + 1}` }))
	const groups = many(12, 'Arbeitskreis')
	let bad = true
	// answered here, so nothing is changed on the server
	await page.route(isSettings, (route) => (route.request().method() === 'GET'
		? route.fulfill({ json: { restricted: true, groups, allowedGroups: groups, allowedUsers: many(40, 'Beauftragte') } })
		: bad ? FAIL[500](route) : route.fulfill({ json: {} })))
	await page.goto(ADMIN_PAGE)
	const fields = page.locator('.sv-admin__field')
	const crosses = (i) => fields.nth(i).locator('.vs__deselect')
	await crosses(1).nth(39).waitFor()
	const box = notice(page, 'Not saved')
	const reach = async (locator, name) => {
		const at = await h.reach(locator)
		expect(at.ok, `${what}, ${name}: not reachable (${at.why}, ratio ${at.ratio}${at.coveredBy ? ', covered by ' + at.coveredBy : ''})`)
		return at.steps
	}
	const inView = async (locator, name) => expectEqual(await reach(locator, name), 0, `${what}, ${name}: scrolling needed to see it`)
	/** Presses a cross where it is; the field must not move under the pointer. */
	const remove = async (i, cross, name) => {
		await reach(cross, name)
		const top = async () => Math.round((await fields.nth(i).boundingBox()).y)
		const before = await top()
		const b = await cross.boundingBox()
		if (page.e2eTouch) await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2)
		else await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
		await box.waitFor()
		await sleep(300)
		expect(Math.abs(await top() - before) <= 1, `${what}, ${name}: the field moved`, [before, await top()])
	}
	await remove(0, crosses(0).first(), 'first group')
	await inView(retryOf(box), 'the message after the first group')
	await shot(page, '1-first-group')
	await reach(crosses(0).last(), 'last group')
	await reach(crosses(1).nth(20), 'account in the middle')
	await inView(retryOf(box), 'the message among the accounts')
	await remove(1, crosses(1).nth(20), 'account in the middle')
	await inView(retryOf(box), 'the message after the account')
	await expectLayout(page, '.sv-admin', what)
	await shot(page, '2-account')
	if (!page.e2eTouch) {
		// by keyboard: what gets the focus is not behind the message
		for (let i = 0; i < 12; i++) {
			await page.keyboard.press(i < 4 ? 'Tab' : 'Shift+Tab')
			await sleep(120)
			const hidden = await page.evaluate(() => {
				const el = document.activeElement
				if (!el.closest('.sv-admin') || el.closest('.sv-load-failed') || el.tabIndex < 0 || el.matches('input')) return null
				const b = el.getBoundingClientRect()
				const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)
				return top && !el.contains(top) && top.closest('.sv-load-failed') ? el.getAttribute('aria-label') || el.className : null
			})
			expect(hidden === null, `${what}: focus behind the message`, hidden)
		}
	}
	await reach(crosses(1).last(), 'last account')
	await reach(page.locator('.sv-admin > .sv-notice--info'), 'the note at the end')
	await inView(retryOf(box), 'the message at the end')
	await shot(page, '3-end')
	bad = false
	const b = await retryOf(box).boundingBox()
	if (page.e2eTouch) await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2)
	else await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
	await box.waitFor({ state: 'detached' })
	await page.locator('.sv-admin__status .sv-chip', { hasText: tr('Saved') }).waitFor()
	const saved = await message(page.locator('.settings-section', { has: page.locator('.sv-admin') }))
	expectEqual([saved.ratio, saved.over], [1, []], `${what}, "Saved": share in view, what lies over it`)
	expectEqual([await crosses(0).count(), await crosses(1).count()], [11, 39], `${what}: entries left`)
}

export async function loadErrors(world) {
	const run = Date.now().toString(36)
	const make = (title) => world.poll(OWNER, { title: `E2E ${title} ${run}`, mode: 'simple_majority', options: ['Ja', 'Nein'] })
	const [open, voted, closed] = [await make('Laden'), await make('Stimme'), await make('Schluss')]
	await api(OWNER, 'POST', `/polls/${closed.id}/vote`, { payload: { optionId: closed.options[0].id } })
	await api(OWNER, 'POST', `/polls/${closed.id}/close`)
	const runs = [
		() => silent(world),
		() => list(world, open.title, 'phone', 'dark', 'offline'),
		() => list(world, open.title, 'laptop', 'light', '500'),
		() => afterCreate(world, open.title),
		() => pollPage(world, open, 'phone', 'dark', 'offline'),
		() => pollPage(world, open, 'laptop', 'light', '500'),
		() => ballot(world, voted),
		() => result(world, closed),
		() => voters(world, 'phone', 'dark', 'offline', true),
		() => voters(world, 'laptop', 'light', '500', true),
		() => voters(world, 'tablet', 'light', '500', true),
		() => voters(world, 'phone', 'light', '500', false),
		() => voters(world, 'laptop', 'dark', 'offline', false),
		() => longLists(world, 'laptop', 'light'),
		() => longLists(world, 'laptop200', 'dark'),
		() => longLists(world, 'tablet', 'dark'),
		() => longLists(world, 'phone', 'dark'),
		() => longLists(world, 'phoneLandscape', 'light'),
	]
	const failed = []
	const drain = async () => { for (let next; (next = runs.shift());) await next().catch((e) => failed.push(e)) }
	await Promise.all([drain(), drain(), drain()])
	try {
		await settings(world, 'laptop', 'light', '500')
		await settings(world, 'phone', 'dark', 'offline')
	} catch (e) {
		failed.push(e)
	} finally {
		await resetAccess().catch(() => {})
	}
	if (failed.length) throw new Error(failed.map((e) => String(e.message).split('\n')[0] + ' ' + (String(e.stack).match(/loadErrors\.mjs:\d+/g) || []).join(' ')).join(' || '))
}
