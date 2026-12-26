// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case maxOptions: the limit of multiple choice stays as typed. Typed before the options, it is still there after five of
// them, after all but two were removed and after new ones were typed; step 2 says when there are fewer than allowed and
// locks nothing. 1 and 51 stay in the field, which says what is wrong and holds "Next"; deleted, the field stays empty, which means
// every option. Left alone, it is empty and says so, the summary says "all" and the poll created allows all five. Both steps are longer than the
// window: field, texts and "Next" are reached by wheel or finger only. Laptop and tablet light, phone dark.

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { OUT, TEAM, api, expect, expectEqual, expectLayout, idsByTitle, press, runLanguage, tr, until } from '../lib/harness.mjs'
import { atRest, openWizard, pickVoter, wizardStep1, wizardStep2, wizardStep3 } from '../lib/flows.mjs'
import { start } from '../lib/human.mjs'

const RUN = Date.now().toString(36)
const NAMES = ['Montag, 11. Januar', 'Dienstag, 12. Januar', 'Mittwoch, 13. Januar', 'Donnerstag, 14. Januar', 'Freitag, 15. Januar']
const text = async (locator) => (await locator.innerText()).replace(/\s+/g, ' ').trim()

async function shot(page, name) {
	if (process.env.HIMITSU_E2E_SHOTS !== '1') return
	const dir = join(OUT, 'max-options-shots')
	mkdirSync(dir, { recursive: true })
	await page.screenshot({ path: join(dir, `${runLanguage()}-${page.e2eLabel}-${name}.png`) })
}

async function onDevice(world, device, scheme) {
	const on = `${device} ${scheme}`
	const title = `E2E Höchstzahl ${device} ${RUN}`
	const page = await world.page('e2e-owner', device, scheme)
	const h = await start(page, { touch: page.e2eTouch })
	const wiz = await openWizard(page)
	const next = wiz.locator('.sv-wizfoot .sv-btn--primary')
	const reason = wiz.locator('.sv-wizfoot .sv-hint--warn')
	const step = (n) => wiz.locator('.sv-step').nth(n - 1)
	const method = (m) => wiz.locator(`.sv-mode-card:has(input[value="${m}"])`)
	const field = wiz.locator('#sv-maxsel')
	const said = wiz.locator('#sv-maxsel-hint')
	const note = wiz.locator('.sv-fewer')
	const may = (max) => tr('Eligible voters may tick up to {max} options (they do not have to pick that many).', { max })
	const fewer = (max, count) => tr('You allowed at most {max} options, but there are only {count}. All of them may be ticked.', { max, count })
	const reach = async (locator, what) => {
		const r = await h.reach(locator)
		expect(r.ok, `${on}: ${what} not reachable by wheel or swipe`, r)
	}
	const noted = async (wanted, what) => {
		await until(async () => ((await note.count()) ? await text(note) : null) === wanted, `${on}: ${what}: step 2 says "${wanted}"`, 5000, 50)
		expectEqual(((await wiz.locator('[role="status"]').textContent()) || '').trim(), wanted ?? '', `${on}: ${what}: what a screen reader hears`)
	}
	// the dialog stays put while a hint comes or goes below "Next"
	const top = () => page.locator('.modal-container').evaluate((el) => el.getBoundingClientRect().top)
	const add = async (i, value) => {
		if (!(await wiz.locator('#sv-opt-' + i).count())) await press(page, wiz.locator('.sv-opts__add'))
		await wiz.locator('#sv-opt-' + i).fill(value)
	}

	const close = page.locator('.modal-container__close')
	await until(async () => (await close.boundingBox())?.width >= 43.5, `${on}: dialog open`)
	await atRest(close, `${on}: dialog`)
	await press(page, method('multiple_choice'))
	await wiz.locator('#sv-title').fill(title)
	await pickVoter(page, wiz, TEAM, tr('{name} (group)', { name: TEAM }))
	await until(() => next.isEnabled(), `${on}: "Next" enabled`)

	const none = tr('Empty = all options may be ticked.')
	expectEqual([await field.inputValue(), await text(said)], ['', none], `${on}: the field left alone`)

	// out of range: kept, named, locked
	const low = tr('Multiple choice must allow at least 2 options.'), high = tr('A poll has at most 50 options.')
	for (const [value, wrong] of [['1', low], ['50', null], ['51', high], ['0', low], ['2', null]]) {
		await field.fill(value)
		await until(async () => (await text(said)) === (wrong ?? may(value)), `${on}: ${value}: the text at the field`, 5000, 50)
		expectEqual([await field.inputValue(), await field.getAttribute('aria-invalid'), await next.isEnabled()], [value, String(!!wrong), !wrong], `${on}: ${value}: field, marked as wrong, "Next"`)
		expectEqual(await reason.count() ? await text(reason) : null, wrong && tr('To continue, correct: {fields}.', { fields: tr('Maximum number of options to pick') }), `${on}: ${value}: the reason at "Next"`)
		if (value !== '51') continue
		await expectLayout(page, '.sv-create', 'a limit of 51')
		expect(await wiz.evaluate((el) => el.scrollHeight > innerHeight), `${on}: step 1 fits the window (too short for this case)`)
		await reach(next, '"Next" of step 1')
		await reach(field, 'the field')
		await reach(said, 'the text at the field')
		await shot(page, '1-51')
		// the hidden field of another method holds nothing
		await press(page, method('consent'))
		await until(() => next.isEnabled(), `${on}: "Next" enabled in consent`)
		await press(page, method('multiple_choice'))
		await until(() => next.isDisabled(), `${on}: "Next" locked again in multiple choice`)
		expectEqual(await field.inputValue(), '51', `${on}: the number after another method`)
	}

	// a number that is deleted is gone, its reason too
	for (const value of ['51', '1', '4']) {
		await field.fill(value)
		await field.fill('')
		await until(async () => (await text(said)) === none && next.isEnabled(), `${on}: ${value} deleted: no reason left, "Next" enabled`, 5000, 50)
		expectEqual(await field.inputValue(), '', `${on}: ${value} deleted: the field is empty`)
		if (value === '51') await shot(page, '1b-deleted')
		await field.evaluate((el) => el.blur())
		expectEqual([await field.inputValue(), await text(said)], ['', none], `${on}: ${value} deleted and left`)
	}

	// 3 before any option
	await field.fill('3')
	await field.evaluate((el) => el.blur())
	expectEqual([await field.inputValue(), await text(said)], ['3', may(3)], `${on}: 3 without an option`)
	await shot(page, '2-three')
	await press(page, next)
	const before = await top()
	await add(0, NAMES[0])
	await noted(null, 'one option')
	await add(1, NAMES[1])
	await noted(fewer(3, 2), 'two options')
	expectEqual(await top(), before, `${on}: the dialog moved when the note came`)
	await press(page, wiz.locator('.sv-opts__add'))
	const three = await top()
	await add(2, NAMES[2])
	await noted(null, 'three options')
	expectEqual(await top(), three, `${on}: the dialog moved when the note went`)
	expect(await next.isEnabled(), `${on}: the note locks "Next"`)
	for (const i of [3, 4]) await add(i, NAMES[i])
	await noted(null, 'five options')
	await press(page, step(1))
	expectEqual(await field.inputValue(), '3', `${on}: 3 after five options`)
	await press(page, step(2))

	// removed down to two, then typed again
	for (let left = 5; left > 2; left--) await press(page, wiz.getByRole('button', { name: tr('Remove option {number}', { number: left }), exact: true }))
	await noted(fewer(3, 2), 'two options left')
	await reach(note, 'the note')
	await shot(page, '3-note')
	await press(page, next)
	expectEqual(await text(wiz.locator('.sv-pv-legend--lead')), tr('Pick one or more options.'), `${on}: the preview with two options`)
	await press(page, step(1))
	expectEqual(await field.inputValue(), '3', `${on}: 3 after options were removed`)
	await press(page, step(2))
	for (const i of [2, 3, 4]) await add(i, NAMES[i])
	await noted(null, 'typed again')

	// a list longer than the window
	const many = device === 'tablet' ? 18 : 12
	await press(page, step(1))
	await field.fill('20')
	await press(page, step(2))
	for (let i = 5; i < many; i++) await add(i, 'Ersatztermin ' + (i - 4))
	await noted(fewer(20, many), 'many options')
	expect(await wiz.evaluate((el) => el.scrollHeight > innerHeight), `${on}: step 2 fits the window (too short for this case)`)
	await reach(wiz.locator('#sv-opt-0'), 'the first option')
	await reach(note, 'the note below many options')
	await reach(next, '"Next" of step 2')
	await expectLayout(page, '.sv-create', 'the note below many options')
	await shot(page, '4-many')
	for (let left = many; left > 5; left--) await press(page, wiz.getByRole('button', { name: tr('Remove option {number}', { number: left }), exact: true }))
	await press(page, step(1))
	await field.fill('3')
	await press(page, step(2))
	await press(page, next)
	expectEqual(await text(wiz.locator('.sv-pv-legend--lead')), tr('You can pick up to {max} options.', { max: 3 }), `${on}: the preview with five options`)
	expect((await text(wiz.locator('.sv-summary'))).includes(tr('{count} of {total}', { count: 3, total: 5 })), `${on}: the summary names the limit`)
	await shot(page, '5-preview')
	await press(page, next)
	await wiz.waitFor({ state: 'detached' })
	const id = (await idsByTitle('e2e-owner'))[title]
	expect(id, `${on}: the poll is not in the API list`)
	world.track('e2e-owner', id)
	const poll = await api('e2e-owner', 'GET', '/polls/' + id)
	expectEqual([poll.maxSelections, poll.options.map((o) => o.text)], [3, NAMES], `${on}: the poll as the server has it`)
}

/** Nobody touches the field: every option may be ticked, and each step says so. */
async function leftAlone(world) {
	const title = `E2E Ohne Höchstzahl ${RUN}`
	const page = await world.page('e2e-owner', 'laptop', 'light')
	const wiz = await openWizard(page)
	await wizardStep1(page, wiz, { title, mode: 'multiple_choice' })
	await wizardStep2(page, wiz, NAMES)
	const row = wiz.locator('.sv-summary > *', { hasText: tr('Maximum number of options to pick') }).first()
	expect((await text(wiz.locator('.sv-summary'))).includes(`${tr('Maximum number of options to pick')} ${tr('all')}`), 'left alone: the summary says "all"', await text(row))
	expectEqual(await text(wiz.locator('.sv-pv-legend--lead')), tr('Pick one or more options.'), 'left alone: the preview')
	await wizardStep3(page, wiz, 'multiple_choice', NAMES)
	const id = (await idsByTitle('e2e-owner'))[title]
	world.track('e2e-owner', id)
	expectEqual((await api('e2e-owner', 'GET', '/polls/' + id)).maxSelections, 5, 'left alone: the poll allows all five')
}

export async function maxOptions(world) {
	await leftAlone(world)
	await onDevice(world, 'laptop', 'light')
	await onDevice(world, 'tablet', 'light')
	await onDevice(world, 'phone', 'dark')
}
