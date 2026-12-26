// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case wizardDraft: the create wizard loses nothing that was typed. Untouched it closes at once; with anything in it the
// close button, "Cancel" and Escape ask first, and only "Discard" drops it. While the poll is being created nothing closes
// it: a failed request keeps every entry, a successful one shows the poll in the list. A name typed under "Eligible voters"
// but not picked is named at the field and holds step 1. While the voters are counted, nothing is called missing.

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { OUT, TEAM, expect, expectEqual, idsByTitle, press, runLanguage, sleep, tr, until } from '../lib/harness.mjs'
import { openWizard, pickVoter } from '../lib/flows.mjs'
import { start } from '../lib/human.mjs'

const RUN = Date.now().toString(36)
const GROUP = 'Mitgliederversammlung der Wohnungsbaugenossenschaft Süd eG'
const NAME = 'Annemarie Pfannenschmidt-Oberhuber'

async function shot(page, name) {
	if (process.env.HIMITSU_E2E_SHOTS !== '1') return
	const dir = join(OUT, 'wizard-draft-shots')
	mkdirSync(dir, { recursive: true })
	await page.screenshot({ path: join(dir, `${runLanguage()}-${page.e2eLabel}-${name}.png`) })
}

const question = (page) => page.getByRole('dialog', { name: tr('Discard draft?') })
const cross = (page) => page.locator('.sv-wizard .modal-container__close')
const opener = (page) => page.locator('.sv-header button', { hasText: tr('Start poll') })
const focused = (locator) => locator.evaluate((el) => el === document.activeElement)
const inWizard = (page, wiz) => until(() => wiz.evaluate((el) => el.closest('.modal-mask').contains(document.activeElement)), `${page.e2eLabel}: the wizard has the focus`)

async function gone(page, wiz, what) {
	await wiz.waitFor({ state: 'detached' })
	await until(() => focused(opener(page)), `${what}: focus back on "Start poll"`)
	expectEqual(await question(page).count(), 0, `${what}: the question is gone, too`)
}

/** Reaches a control by wheel or swipe, then presses it where it stands. */
async function reachPress(page, h, locator, what) {
	const r = await h.reach(locator)
	expect(r.ok, `${what}: not reachable`, r)
	await press(page, locator)
}

/** The question is open: both buttons wholly in view and free, "Keep editing" first and with the focus. */
async function asked(page, h, what) {
	const box = question(page)
	await box.waitFor()
	const keep = box.getByRole('button', { name: tr('Keep editing') })
	const drop = box.getByRole('button', { name: tr('Discard'), exact: true })
	await until(() => focused(keep), `${what}: focus on "Keep editing"`)
	for (const button of [keep, drop]) {
		const r = await h.reach(button)
		expect(r.ok && r.steps === 0, `${what}: a button of the question is not in view`, r)
		if (page.e2eTouch) expect((await button.boundingBox()).height >= 44, `${what}: button under 44 px`)
	}
	return { box, keep, drop }
}

async function draft(world, device, scheme) {
	const on = `${device} ${scheme}`
	const page = await world.page('e2e-owner', device, scheme)
	await page.route(/\/api\/1\.0\/sources$/, (r) => r.fulfill({ json: [{ type: 'group', id: 'g', label: GROUP }] }))
	await page.route('**/voters/count', (r) => r.fulfill({ json: { count: 12, excluded: 0 } }))
	const h = await start(page, { touch: page.e2eTouch })
	let wiz = await openWizard(page)
	const again = async () => { await press(page, opener(page)); await wiz.waitFor(); await inWizard(page, wiz) }
	const title = wiz.locator('#sv-title')
	const cancel = wiz.getByRole('button', { name: tr('Cancel') })

	// untouched: closes at once
	await inWizard(page, wiz)
	await press(page, cross(page))
	await gone(page, wiz, `${on}, untouched, close button`)
	await again()
	await reachPress(page, h, cancel, `${on}: Cancel`)
	await gone(page, wiz, `${on}, untouched, Cancel`)
	await again()
	await title.press('Escape')
	await gone(page, wiz, `${on}, untouched, Escape`)

	// begun: each way asks, each way back keeps everything
	await again()
	await title.fill('Sommerfest')
	await wiz.locator('#sv-desc').fill('Wo und wann?')
	const kept = async (what) => {
		await question(page).waitFor({ state: 'detached' })
		expectEqual([await title.inputValue(), await wiz.locator('#sv-desc').inputValue()], ['Sommerfest', 'Wo und wann?'], `${what}: what was typed`)
	}
	await title.press('Escape')
	let q = await asked(page, h, `${on}, Escape in the title`)
	await shot(page, 'question')
	await page.keyboard.press('Escape')
	await kept(`${on}, Escape twice`)
	await until(() => focused(title), `${on}: focus back in the title`)
	await press(page, cross(page))
	q = await asked(page, h, `${on}, close button`)
	await press(page, q.keep)
	await kept(`${on}, close button, Keep editing`)
	await reachPress(page, h, cancel, `${on}: Cancel`)
	q = await asked(page, h, `${on}, Cancel`)
	await press(page, q.box.locator('.sv-dialog__close'))
	await kept(`${on}, Cancel, close button of the question`)

	// from step 2, with the focus outside of any field
	await pickVoter(page, wiz, GROUP.slice(0, 12), GROUP)
	await reachPress(page, h, wiz.getByRole('button', { name: tr('Next: Options') }), `${on}: Next`)
	await wiz.locator('#sv-opt-0').fill('Garten')
	await wiz.getByRole('heading', { name: tr('Options') }).focus()
	await page.keyboard.press('Escape')
	q = await asked(page, h, `${on}, Escape in step 2`)
	await press(page, q.keep)
	await question(page).waitFor({ state: 'detached' })
	expectEqual(await wiz.locator('#sv-opt-0').inputValue(), 'Garten', `${on}: the option`)
	await press(page, cross(page))
	q = await asked(page, h, `${on}, close button in step 2`)
	await press(page, q.drop)
	await gone(page, wiz, `${on}, Discard`)
	await again()
	expectEqual(await title.inputValue(), '', `${on}: title after Discard`)
	await title.press('Escape')
	await gone(page, wiz, `${on}, untouched again`)
}

async function leftText(world, device, scheme) {
	const on = `${device} ${scheme}, left text`
	const page = await world.page('e2e-owner', device, scheme)
	await page.route(/\/api\/1\.0\/sources$/, (r) => r.fulfill({ json: [{ type: 'group', id: 'g', label: GROUP }] }))
	await page.route('**/sources/users?*', (r) => r.fulfill({ json: [{ id: 'annemarie', label: NAME }] }))
	await page.route('**/voters/count', (r) => r.fulfill({ json: { count: 12, excluded: 0 } }))
	const h = await start(page, { touch: page.e2eTouch })
	const wiz = await openWizard(page)
	const input = wiz.locator('input#sv-voters')
	const next = wiz.getByRole('button', { name: tr('Next: Options') })
	const hint = wiz.locator('#sv-voters-hint')
	const foot = wiz.locator('.sv-wizfoot .sv-hint')
	const text = 'Annemarie Pfannen'
	await wiz.locator('#sv-title').fill('Sommerfest')
	await pickVoter(page, wiz, GROUP.slice(0, 12), GROUP)
	await until(() => next.isEnabled(), `${on}: Next free`)

	const type = async () => {
		await press(page, input)
		await input.fill('')
		await input.pressSequentially(text)
		await sleep(400)
		expectEqual(await hint.count(), 0, `${on}: a warning while typing`)
	}
	const warned = async (what) => {
		await hint.waitFor()
		expectEqual((await hint.innerText()).trim(), tr('“{text}” has not been added yet. Pick an entry from the list, or clear the field.', { text }), `${on}, ${what}: the warning`)
		expectEqual([await input.getAttribute('aria-invalid'), await input.getAttribute('aria-describedby')], ['true', 'sv-voters-hint'], `${on}, ${what}: the field for a screen reader`)
		expect(await next.isDisabled(), `${on}, ${what}: Next is free`)
		expectEqual((await foot.innerText()).trim(), tr('To continue, correct: {fields}.', { fields: tr('Eligible voters') }), `${on}, ${what}: beside Next`)
		const r = await h.reach(hint)
		expect(r.ok, `${on}, ${what}: warning not in view`, r)
	}

	// straight from the field to "Next": step 1 stays, the text too
	await type()
	await reachPress(page, h, next, `${on}: Next`)
	await warned('Next')
	await shot(page, 'left-text')
	expectEqual([await input.inputValue(), await wiz.locator('#sv-title').count()], [text, 1], `${on}: text and step after Next`)
	// picked
	await press(page, input)
	const option = page.locator('.vs__dropdown-option', { hasText: NAME })
	await option.waitFor()
	await sleep(400)
	await press(page, option)
	await hint.waitFor({ state: 'detached' })
	await until(() => next.isEnabled(), `${on}: Next free after picking`)
	// another button straight from the field gets its click, though the warning moves it
	await type()
	await reachPress(page, h, wiz.getByRole('button', { name: tr('In 3 days') }), `${on}: In 3 days`)
	await until(async () => (await wiz.locator('#sv-closesat').inputValue()) !== '', `${on}: the deadline is set`)
	await warned('In 3 days')
	// cleared
	await input.fill('')
	await hint.waitFor({ state: 'detached' })
	await until(() => next.isEnabled(), `${on}: Next free after clearing`)
	expect((await input.getAttribute('aria-invalid')) !== 'true', `${on}: the cleared field counts as wrong`)
	await reachPress(page, h, next, `${on}: Next`)
	await wiz.locator('#sv-opt-0').waitFor()
}

async function creating(world, device, scheme) {
	const on = `${device} ${scheme}, creating`
	const page = await world.page('e2e-owner', device, scheme)
	const wiz = await openWizard(page)
	const name = `E2E Entwurf ${RUN} ${device} ${runLanguage()}`
	await inWizard(page, wiz)
	await wiz.locator('#sv-title').fill(name)
	await pickVoter(page, wiz, TEAM, tr('{name} (group)', { name: TEAM }))
	const next = wiz.getByRole('button', { name: tr('Next: Options') })
	await until(() => next.isEnabled(), `${on}: Next free`)
	await press(page, next)
	await wiz.locator('#sv-opt-0').fill('Garten')
	await wiz.locator('#sv-opt-1').fill('Saal')
	await press(page, wiz.getByRole('button', { name: tr('Next: Preview') }))
	const create = wiz.locator('.sv-wizfoot .sv-btn--primary')
	let sent = 0
	for (const works of [false, true]) {
		const what = `${on}, ${works ? 'works' : 'fails'}`
		let release
		const held = new Promise((resolve) => { release = resolve })
		await page.route(/\/api\/1\.0\/polls$/, async (route) => {
			if (route.request().method() !== 'POST') return route.continue()
			sent++
			await held
			return works ? route.continue() : route.abort('internetdisconnected')
		})
		await press(page, create)
		await wiz.getByText(tr('Creating …')).waitFor()
		for (let i = 0; i < 2; i++) {
			await page.keyboard.press('Escape')
			await sleep(400)
		}
		expect(await wiz.isVisible() && !(await question(page).count()), `${what}: Escape did something while creating`)
		expectEqual(await cross(page).count(), 0, `${what}: a close button while creating`)
		expect(await wiz.locator('.sv-step').evaluateAll((els) => els.every((el) => el.disabled)), `${what}: a step is open while creating`)
		await shot(page, works ? 'creating' : 'creating-first')
		release()
		if (works) break
		await until(() => focused(create), `${what}: focus back on "Create poll"`)
		await cross(page).waitFor()
		const summary = await wiz.innerText()
		expect([name, 'Garten', 'Saal'].every((s) => summary.includes(s)), `${what}: what was entered`, summary)
		await page.unroute(/\/api\/1\.0\/polls$/)
	}
	await wiz.waitFor({ state: 'detached' })
	await page.locator('.sv-vote-card', { hasText: name }).waitFor()
	world.track('e2e-owner', (await idsByTitle('e2e-owner'))[name])
	expectEqual([sent, await question(page).count()], [2, 0], `${on}: requests, and a question after success`)
}

async function counting(world, device, scheme) {
	const on = `${device} ${scheme}, counting`
	const page = await world.page('e2e-owner', device, scheme)
	let release
	await page.route('**/voters/count', async (route) => {
		await new Promise((resolve) => { release = resolve })
		await route.fulfill({ json: { count: 12, excluded: 0 } })
	})
	const wiz = await openWizard(page)
	const next = wiz.getByRole('button', { name: tr('Next: Options') })
	const foot = wiz.locator('.sv-wizfoot .sv-hint')
	const missing = tr('Title and eligible voters are needed to continue.')
	await pickVoter(page, wiz, TEAM, tr('{name} (group)', { name: TEAM }))
	await wiz.getByText(tr('Counting eligible voters …')).waitFor()
	expectEqual((await foot.innerText()).trim(), missing, `${on}: without a title`)
	await wiz.locator('#sv-title').fill('Sommerfest')
	await until(async () => (await foot.count()) === 0, `${on}: nothing is called missing`)
	expect(await next.isDisabled(), `${on}: Next is free before the answer`)
	await wiz.locator('#sv-quorum').fill('150')
	expectEqual((await foot.innerText()).trim(), tr('To continue, correct: {fields}.', { fields: tr('Minimum turnout') }), `${on}: another field is wrong`)
	await wiz.locator('#sv-quorum').fill('0')
	await until(async () => release && (await foot.count()) === 0, `${on}: the request`)
	release()
	await until(() => next.isEnabled(), `${on}: Next free after the answer`)
}

export async function wizardDraft(world) {
	// independent pages, three at a time
	const runs = [
		() => draft(world, 'phone', 'dark'),
		() => draft(world, 'laptop', 'light'),
		() => draft(world, 'phoneLandscape', 'light'),
		() => draft(world, 'tablet', 'dark'),
		() => draft(world, 'laptop200', 'dark'),
		() => leftText(world, 'phone', 'dark'),
		() => leftText(world, 'laptop', 'light'),
		() => creating(world, 'laptop', 'light'),
		() => creating(world, 'phone', 'dark'),
		() => counting(world, 'laptop', 'dark'),
	]
	const failed = []
	await Promise.all([0, 1, 2].map(async () => { for (let run; (run = runs.shift());) await run().catch((e) => failed.push(e)) }))
	if (failed.length) throw new Error(failed.map((e) => String(e.message).split('\n')[0] + ' ' + (String(e.stack).match(/wizardDraft\.mjs:\d+/g) || []).join(' ')).join(' || '))
}
