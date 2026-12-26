// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case accessLost: the admin takes the access to Himitsu away while somebody has the app open. The next request then shows
// "No access to Himitsu" in place of the whole app, the same page as after a reload: from the list, a poll, a vote, closing,
// deleting and the CSV export. Only the open wizard stays, says so and keeps its texts until it is closed. A refusal for
// another reason (voted already) leaves the app as it is.

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { ADMIN, OUT, TEAM, api, expect, expectEqual, expectLayout, expectScheme, openApp, press, resetAccess, runLanguage, tr, until } from '../lib/harness.mjs'
import { openWizard, pickVoter } from '../lib/flows.mjs'
import { start } from '../lib/human.mjs'

const RUN = Date.now().toString(36)
const OWNER = 'e2e-owner'
const VOTER = 'e2e-voter'

async function shot(page, name) {
	if (process.env.HIMITSU_E2E_SHOTS !== '1') return
	mkdirSync(join(OUT, 'accessLost-shots'), { recursive: true })
	await page.screenshot({ path: join(OUT, 'accessLost-shots', `${runLanguage()}-${page.e2eLabel}-${name}.png`) })
}

/** Everybody but the third voter (and the admin) loses the access. */
const takeAccess = () => api(ADMIN, 'POST', '/admin/settings', { restricted: true, groups: [], users: ['e2e-voter2'] })

const focused = (locator) => locator.evaluate((el) => el === document.activeElement)
const toasts = (page) => page.locator('.toastify, [class*="_toast_"]')
const card = (page) => page.locator('#himitsu-noaccess')
const look = (page) => card(page).evaluate((el) => [el, ...el.querySelectorAll('h2, p')].map((e) => {
	const r = e.getBoundingClientRect()
	const s = getComputedStyle(e)
	return [e.tagName, e.textContent.replace(/\s+/g, ''), ...[r.x, r.y, r.width, r.height].map(Math.round), s.color, s.backgroundColor, s.fontSize, s.fontWeight, s.borderRadius]
}))

/** "No access" stands alone in the window, with the focus and `messages` as the only messages. */
async function expectCard(page, scheme, messages, what) {
	await card(page).waitFor()
	await until(() => focused(card(page).locator('h2')), `${what}: focus on the heading`, 5000, 50)
	await page.waitForTimeout(500) // nothing comes up afterwards
	expect(await focused(card(page).locator('h2')), `${what}: the focus moved on`)
	expectEqual(await page.locator('.sv-page, .sv-dialog, .sv-create, .modal-mask, .sv-btn').count(), 0, `${what}: parts of the app beside "No access"`)
	expectEqual((await toasts(page).allInnerTexts()).map((s) => s.trim().split('\n')[0].trim()), messages, `${what}: messages`)
	await expectScheme(page, '#himitsu-noaccess', scheme, what)
	await shot(page, what.replace(/\W+/g, '-'))
}

export async function accessLost(world) {
	const make = async (title, closed) => {
		const poll = await world.poll(OWNER, { title: `E2E Zugriff ${title} ${RUN}`, mode: 'simple_majority', options: ['Ja', 'Nein'] })
		if (closed) {
			await api(OWNER, 'POST', `/polls/${poll.id}/vote`, { payload: { optionId: poll.options[0].id } })
			await api(OWNER, 'POST', `/polls/${poll.id}/close`)
		}
		return poll
	}
	const openPoll = async (uid, device, scheme, poll) => {
		const page = await world.page(uid, device, scheme)
		await openApp(page, '/poll/' + poll.id)
		await page.locator('.sv-head').waitFor()
		page.downloads = 0
		page.on('download', () => page.downloads++)
		return page
	}
	const owner = (page, name) => page.locator('.sv-owner').getByRole('button', { name: tr(name) })
	const confirm = (page, name) => page.locator('.sv-confirm .sv-dialog__actions').getByRole('button', { name: tr(name), exact: true })
	const chooseAndConfirm = async (page) => {
		await press(page, page.locator('.vote-form label.sv-opt').first())
		await press(page, page.locator('.sv-submit'))
		const cast = page.locator('.sv-dialog__actions .sv-btn--primary')
		await cast.waitFor()
		return cast
	}
	const open = await make('offen', false)
	const voted = await make('zweimal', false)
	const done = await make('beendet', true)

	try {
		// voted elsewhere meanwhile: another 403, the page shows where the poll stands
		const twice = await openPoll(VOTER, 'laptop', 'light', voted)
		const castTwice = await chooseAndConfirm(twice)
		await api(VOTER, 'POST', `/polls/${voted.id}/vote`, { payload: { optionId: voted.options[1].id } })
		await press(twice, castTwice)
		await twice.locator('.sv-until-end', { hasText: tr('You have already voted.') }).waitFor()
		expectEqual(await card(twice).count(), 0, 'a second vote: "No access"')

		// everything is open before the access goes
		const [back, list, ballot, closing, deletingOpen, deletingDone, exporting] = await Promise.all([
			openPoll(VOTER, 'laptop', 'dark', open),
			world.page(VOTER, 'phone', 'light').then(async (page) => { await openApp(page); return page }),
			openPoll(VOTER, 'phone', 'dark', open),
			openPoll(OWNER, 'laptop', 'light', open),
			openPoll(OWNER, 'phone', 'light', open),
			openPoll(OWNER, 'tablet', 'dark', done),
			openPoll(OWNER, 'tablet', 'light', done),
		])
		const cast = await chooseAndConfirm(ballot)
		await press(closing, owner(closing, 'Close poll'))
		await press(deletingDone, owner(deletingDone, 'Delete poll'))
		await confirm(closing, 'Close').waitFor()
		await confirm(deletingDone, 'Send result and delete').waitFor()
		const entry = list.locator(`[data-poll="${open.id}"]`)
		await (await start(list, { touch: true })).reach(entry)

		await takeAccess()
		await press(back, back.locator('.sv-backbtn'))
		await expectCard(back, 'dark', [], 'back to the list')
		await press(list, entry)
		await expectCard(list, 'light', [], 'open a poll')
		await press(ballot, cast)
		await expectCard(ballot, 'dark', [tr('Your vote could not be saved.')], 'vote')
		await press(closing, confirm(closing, 'Close'))
		await expectCard(closing, 'light', [tr('The poll could not be closed.')], 'close')
		await press(deletingOpen, owner(deletingOpen, 'Delete poll'))
		await expectCard(deletingOpen, 'light', [tr('The poll could not be deleted.')], 'delete an open poll')
		await press(deletingDone, confirm(deletingDone, 'Send result and delete'))
		await expectCard(deletingDone, 'dark', [tr('The poll could not be deleted.')], 'delete a closed poll')
		await press(exporting, exporting.getByRole('link', { name: tr('Export result as CSV') }))
		await expectCard(exporting, 'light', [tr('The result could not be exported.')], 'export')
		expectEqual(exporting.downloads, 0, 'downloads without access')

		// the same page as after a reload
		for (const page of [back, ballot, deletingDone]) {
			const live = await look(page)
			await page.reload()
			await card(page).waitFor()
			expectEqual(live, await look(page), `${page.e2eLabel}: "No access" beside the one after a reload`)
		}

		// nothing was changed, and with the access back a reload shows the app
		await resetAccess()
		expectEqual((await api(VOTER, 'GET', '/polls/' + open.id)).hasVoted, false, 'the refused vote')
		expectEqual([(await api(OWNER, 'GET', '/polls/' + open.id)).status, (await api(OWNER, 'GET', '/polls/' + done.id)).status], ['open', 'closed'], 'the polls')
		await back.reload()
		await back.locator('.sv-header').waitFor()

		await wizards(world)
	} finally {
		await resetAccess().catch(() => {})
	}
}

const OPTIONS = Array.from({ length: 12 }, (_, i) => `Vorschlag ${i + 1}: Gemeinschaftsgarten hinter dem Haus`)
const TITLE = 'Was machen wir mit der freien Fläche?'
const TEXT = 'Bis zum Sommer soll feststehen, was dort entsteht.'

async function wizards(world) {
	const lost = (wiz) => wiz.locator('.sv-create__head [role="alert"]')
	const reason = tr('The poll can no longer be created. The text stays here to be copied until this window is closed.')

	const prepare = async (device, scheme) => {
		const page = await world.page(OWNER, device, scheme)
		const h = await start(page, { touch: page.e2eTouch })
		const go = async (locator, what) => {
			const r = await h.reach(locator)
			expect(r.ok, `${page.e2eLabel}: ${what} not reachable`, r)
			await press(page, locator)
		}
		const wiz = await openWizard(page)
		await wiz.locator('#sv-title').fill(TITLE)
		await wiz.locator('#sv-desc').fill(TEXT)
		await pickVoter(page, wiz, TEAM, tr('{name} (group)', { name: TEAM }))
		const next = wiz.getByRole('button', { name: tr('Next: Options') })
		await until(() => next.isEnabled(), `${page.e2eLabel}: step 1 done`)
		await go(next, 'Next: Options')
		for (let i = 0; i < OPTIONS.length; i++) {
			if (i > 1) await wiz.locator('.sv-opts__add').click()
			await wiz.locator(`#sv-opt-${i}`).fill(OPTIONS[i])
		}
		return { page, h, go, wiz }
	}
	/** The line in the head and the reason beside the locked button, seen at the end of the step. */
	const says = async ({ page, h, wiz }, scheme, step) => {
		const what = `${page.e2eLabel}, step ${step}`
		const hint = wiz.locator('.sv-wizfoot .sv-hint')
		const r = await h.reach(hint)
		expect(r.ok, `${what}: the reason is not in view`, r)
		expectEqual((await hint.innerText()).trim(), reason, `${what}: the reason`)
		const head = await h.reach(lost(wiz))
		expect(head.ok && head.steps === 0, `${what}: the head does not say it at the end of the step`, head)
		expectEqual((await lost(wiz).innerText()).trim(), tr('No access to Himitsu'), `${what}: the head`)
		expect(await lost(wiz).evaluate((el) => {
			const [a, x] = [el, el.closest('.modal-container').querySelector('.modal-container__close')].map((e) => e.getBoundingClientRect())
			return a.right <= x.left || a.top >= x.bottom || a.bottom <= x.top
		}), `${what}: the line runs below the close button`)
		expectEqual(await wiz.getByRole('button', { name: tr('Try again') }).count(), 0, `${what}: "Try again"`)
		await expectLayout(page, '.sv-create', what)
		await expectScheme(page, '.sv-create', scheme, what)
		await shot(page, `wizard-${step}`)
	}
	/** Every text of steps 1 and 2 is there, can be reached and selected. */
	const keepsTexts = async ({ page, go, wiz }) => {
		const text = (locator) => locator.evaluate((el) => { el.focus(); el.select(); return [el.disabled, String(getSelection()) || el.value.slice(el.selectionStart, el.selectionEnd)] })
		await go(wiz.locator('.sv-step').nth(0), 'step 1')
		expectEqual([await text(wiz.locator('#sv-title')), await text(wiz.locator('#sv-desc'))], [[false, TITLE], [false, TEXT]], `${page.e2eLabel}: title and description`)
		expectEqual(await wiz.locator('.sv-voters .vs__selected').count(), 1, `${page.e2eLabel}: the voters`)
		await go(wiz.locator('.sv-step').nth(1), 'step 2')
		for (let i = 0; i < OPTIONS.length; i++) expectEqual(await text(wiz.locator(`#sv-opt-${i}`)), [false, OPTIONS[i]], `${page.e2eLabel}: option ${i + 1}`)
	}
	/** Closing asks first; only then comes "No access". */
	const leaves = async ({ page, wiz }, scheme) => {
		const question = page.getByRole('dialog', { name: tr('Discard draft?') })
		const cross = page.locator('.sv-wizard .modal-container__close')
		await press(page, cross)
		await press(page, question.getByRole('button', { name: tr('Keep editing') }))
		await question.waitFor({ state: 'detached' })
		expect(await wiz.isVisible() && await card(page).count() === 0, `${page.e2eLabel}: the wizard is gone after "Keep editing"`)
		await press(page, cross)
		await press(page, question.getByRole('button', { name: tr('Discard'), exact: true }))
		await expectCard(page, scheme, [], `${page.e2eLabel} after the wizard`)
	}

	const RUNS = [['laptop', 'light'], ['phone', 'dark'], ['phoneLandscape', 'light']]
	const ready = await Promise.all(RUNS.map(async ([device, scheme]) => {
		const run = await prepare(device, scheme)
		await run.go(run.wiz.getByRole('button', { name: tr('Next: Preview') }), 'Next: Preview')
		return run
	}))
	const counting = await prepare('tablet', 'dark')
	const untouched = await world.page(OWNER, 'laptop', 'dark')
	await openApp(untouched)

	await takeAccess()
	await Promise.all(ready.map(async (run, i) => {
		const [, scheme] = RUNS[i]
		const create = run.wiz.getByRole('button', { name: tr('Create poll') })
		await run.go(create, 'Create poll')
		await lost(run.wiz).waitFor()
		await until(() => run.wiz.getByRole('heading', { name: tr('Preview & create') }).evaluate((el) => el === document.activeElement), `${run.page.e2eLabel}: focus in the wizard`)
		await says(run, scheme, 3)
		expect(await create.isDisabled(), `${run.page.e2eLabel}: "Create poll" is free`)
		await keepsTexts(run)
		await says(run, scheme, 2)
		await leaves(run, scheme)
	}))

	// found out while the voters are counted: step 2 stays within reach
	const { page, wiz, go } = counting
	await go(wiz.locator('.sv-step').nth(0), 'step 1')
	await go(wiz.locator('.sv-voters .vs__deselect'), 'the cross of the group')
	await press(page, wiz.locator('input#sv-voters'))
	await wiz.locator('input#sv-voters').fill(TEAM)
	const option = page.locator('.vs__dropdown-menu .vs__dropdown-option', { hasText: TEAM }).first()
	await press(page, option)
	await lost(wiz).waitFor()
	await wiz.locator('input#sv-voters').fill('Anne')
	await page.locator('.sv-picker__none', { hasText: tr('No access to Himitsu') }).waitFor()
	expectEqual(await page.locator('.sv-voters__failed').count(), 0, 'people search without access: "Try again"')
	await wiz.locator('input#sv-voters').press('Escape')
	await says(counting, 'dark', 1)
	await keepsTexts(counting)
	await leaves(counting, 'dark')

	// opened only afterwards: it says so, and closes at once
	await press(untouched, untouched.locator('.sv-header button', { hasText: tr('Start poll') }))
	await lost(untouched.locator('.sv-create')).waitFor()
	await press(untouched, untouched.locator('.sv-wizard .modal-container__close'))
	await expectCard(untouched, 'dark', [], 'an untouched wizard')
}
