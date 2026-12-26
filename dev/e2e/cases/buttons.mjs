// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case buttons: every kind of Himitsu button has its own colours on laptop, tablet and phone, light and dark, at rest,
// under the mouse, with the focus and disabled (Nextcloud's core rule for every plain <button> has a higher
// specificity than a class and turned them all light blue), with enough contrast; every control is at least 44 px high.
// The dialogs "Close poll" and "Delete poll" show their whole labels, on a phone one below the other, and stay usable
// in low windows (phone sideways, laptop at zoom 200 %); the sticky filter bar stays usable over a list longer than the
// window. The pressed filter and the pressed consent answers stand out from their bar in dark mode. Those two are reached only by wheel or swipe (lib/human.mjs) and pressed only once fully in view.

import { api, expect, expectEqual, openApp, press, targetFindings, tr, until } from '../lib/harness.mjs'
import { answerDiscard, pickVoter } from '../lib/flows.mjs'
import { start } from '../lib/human.mjs'

const RUN = Date.now().toString(36)
const CLEAR = 'rgba(0, 0, 0, 0)'
// the values of src/css/designsystem.css: [background, text, outline]
const LOOK = {
	light: {
		primary: ['rgb(0, 105, 168)', 'rgb(255, 255, 255)', CLEAR], primaryHover: ['rgb(0, 86, 136)', 'rgb(255, 255, 255)', CLEAR],
		secondary: ['rgb(255, 255, 255)', 'rgb(28, 28, 28)', 'rgb(131, 136, 144)'], secondaryHover: ['rgb(241, 242, 244)', 'rgb(28, 28, 28)', 'rgb(131, 136, 144)'],
		tertiary: [CLEAR, 'rgb(0, 105, 168)', CLEAR], tertiaryHover: ['rgb(224, 238, 247)', 'rgb(0, 105, 168)', CLEAR],
		danger: [CLEAR, 'rgb(181, 42, 32)', 'rgb(196, 87, 76)'], dangerHover: ['rgb(251, 233, 231)', 'rgb(181, 42, 32)', 'rgb(196, 87, 76)'],
		solid: ['rgb(200, 53, 43)', 'rgb(255, 255, 255)', CLEAR], solidHover: ['rgb(173, 42, 33)', 'rgb(255, 255, 255)', CLEAR],
		page: 'rgb(255, 255, 255)',
	},
	dark: {
		primary: ['rgb(34, 119, 184)', 'rgb(255, 255, 255)', CLEAR], primaryHover: ['rgb(28, 102, 158)', 'rgb(255, 255, 255)', CLEAR],
		secondary: ['rgb(24, 24, 24)', 'rgb(233, 233, 234)', 'rgb(116, 119, 123)'], secondaryHover: ['rgb(38, 38, 38)', 'rgb(233, 233, 234)', 'rgb(116, 119, 123)'],
		tertiary: [CLEAR, 'rgb(77, 176, 234)', CLEAR], tertiaryHover: ['rgb(22, 48, 63)', 'rgb(77, 176, 234)', CLEAR],
		danger: [CLEAR, 'rgb(240, 133, 123)', 'rgb(184, 96, 90)'], dangerHover: ['rgb(48, 23, 21)', 'rgb(240, 133, 123)', 'rgb(184, 96, 90)'],
		solid: ['rgb(201, 63, 52)', 'rgb(255, 255, 255)', CLEAR], solidHover: ['rgb(176, 53, 43)', 'rgb(255, 255, 255)', CLEAR],
		page: 'rgb(24, 24, 24)',
	},
}

const lum = (rgb) => {
	const [r, g, b] = rgb.match(/[\d.]+/g).map(Number).map((c) => (c / 255 <= 0.03928 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4))
	return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05) }

const styleOf = (locator) => locator.evaluate((el) => {
	const c = getComputedStyle(el)
	return { look: [c.backgroundColor, c.color, c.borderTopColor], width: c.borderTopWidth, opacity: Number(c.opacity), ring: c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) >= 2, height: el.getBoundingClientRect().height }
})

/** The button gets the colours of `kind` (after its transition), with enough contrast; returns its style. */
async function expectLook(locator, scheme, kind, what) {
	const want = LOOK[scheme][kind]
	let s
	await until(async () => { s = await styleOf(locator); return JSON.stringify(s.look) === JSON.stringify(want) }, `${what}: colours of "${kind}"`, 2500, 60)
		.catch(() => expectEqual(s.look, want, `${what}: colours of "${kind}"`))
	const ground = want[0] === CLEAR ? LOOK[scheme].page : want[0]
	expect(contrast(want[1], ground) >= 4.5, `${what} ${kind}: text under 4.5:1`, contrast(want[1], ground))
	if (want[2] !== CLEAR) expect(contrast(want[2], ground) >= 3, `${what} ${kind}: outline under 3:1`, contrast(want[2], ground))
	expectEqual(s.width, '1px', `${what} ${kind}: outline width`)
	return s
}

/** The pressed button of a segmented bar: text at least 4.5:1, in dark mode its outline at least 3:1 to the bar and no other button like it. */
async function expectPressed(page, button, scheme, what) {
	await until(async () => (await button.getAttribute('aria-pressed')) === 'true', `${what}: pressed`)
	if (!page.e2eTouch) await page.mouse.move(1, 1)
	const bar = await button.evaluate((b) => getComputedStyle(b.closest('.sv-seg')).backgroundColor)
	let s
	await until(async () => {
		s = (await styleOf(button)).look
		return s[0] !== CLEAR && contrast(s[0], s[1]) >= 4.5 && (scheme === 'light' || (s[2] !== CLEAR && contrast(s[2], bar) >= 3))
	}, `${what}: stands out`, 2500, 60).catch(() => expect(false, `${what}: the pressed button does not stand out from ${bar}`, s))
}

/** At rest, under the mouse (laptop), with the focus, with the keyboard focus (ring): the button keeps its colours and size. */
async function expectStates(page, locator, scheme, kind, what) {
	if (!page.e2eTouch) await page.mouse.move(1, 1) // the last click may have left the mouse over this very button
	const rest = await expectLook(locator, scheme, kind, `${what} at rest`)
	if (!page.e2eTouch) {
		await locator.hover()
		await expectLook(locator, scheme, kind + 'Hover', `${what} under the mouse`)
		await page.mouse.move(1, 1)
	}
	await locator.focus()
	await page.keyboard.press('Shift') // the keyboard is in use: the focus shows its ring
	await page.keyboard.press('Shift+Tab')
	await page.keyboard.press('Tab')
	const s = await expectLook(locator, scheme, kind, `${what} with keyboard focus`)
	expect(await locator.evaluate((el) => el === document.activeElement) && s.ring, `${what}: no focus ring`, s)
	expectEqual(s.height, rest.height, `${what}: height with focus`)
	await locator.evaluate((el) => el.blur())
}

async function expectTargets(page, root, what) {
	const small = await targetFindings(page, root)
	expect(small.length === 0, `${what}: a control is smaller than 44 px`, small)
}

/** Clicks or taps a control that is already fully in view. */
async function pressInView(page, locator) {
	const b = await locator.boundingBox()
	if (page.e2eTouch) await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2)
	else await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
}

/** Opens a dialog of the poll page, checks labels, places and colours of its buttons and cancels it. */
async function dialog(page, h, scheme, opener, label, kind, stacked, what) {
	const open = page.locator('.sv-owner').getByRole('button', { name: opener })
	const reached = await h.reach(open)
	expect(reached.ok, `${what}: "${opener}" not reachable by wheel or swipe`, reached)
	await pressInView(page, open)
	const box = page.locator('.sv-confirm')
	await box.waitFor()
	await page.waitForTimeout(400) // the modal's fade-in
	const cancel = box.getByRole('button', { name: tr('Cancel'), exact: true })
	const main = box.locator('.sv-dialog__actions').getByRole('button', { name: label, exact: true })
	for (const [el, name] of [[cancel, 'Cancel'], [main, label]]) {
		const r = await h.reach(el)
		expect(r.ok, `${what} dialog: "${name}" not reachable by wheel or swipe`, r)
		const cut = await el.evaluate((b) => {
			const range = document.createRange()
			range.selectNodeContents(b)
			const t = range.getBoundingClientRect(), r = b.getBoundingClientRect()
			return { cut: b.scrollWidth > b.clientWidth + 1 || t.left < r.left || t.right > r.right || t.top < r.top || t.bottom > r.bottom || r.left < 0 || r.right > innerWidth, dots: [b, ...b.querySelectorAll('*')].some((e) => getComputedStyle(e).textOverflow === 'ellipsis' && e.scrollWidth > e.clientWidth) }
		})
		expect(!cut.cut && !cut.dots, `${what} dialog: the label "${name}" is cut off`, cut)
	}
	const [c, m] = [await cancel.boundingBox(), await main.boundingBox()]
	if (stacked) expect(m.y + m.height <= c.y && Math.abs(m.width - c.width) < 1 && Math.abs(m.x - c.x) < 1, `${what} dialog: buttons not one below the other at full width`, { c, m })
	else expect(Math.abs(m.y - c.y) < 1 && c.x + c.width <= m.x, `${what} dialog: buttons not side by side`, { c, m })
	await expectTargets(page, '.modal-mask', `${what} dialog`)
	await expectStates(page, cancel, scheme, 'secondary', `${what} dialog Cancel`)
	await expectStates(page, main, scheme, kind, `${what} dialog "${label}"`)
	const r = await h.reach(cancel)
	expect(r.ok, `${what} dialog: Cancel after scrolling`, r)
	await pressInView(page, cancel)
	await box.waitFor({ state: 'detached' })
}

/** Four groups and people as eligible voters: rows and crosses at least 44 px, the field grows and covers nothing. */
async function expectPicker(page, wiz, what) {
	const input = wiz.locator('input#sv-voters')
	await input.fill('e2e')
	await page.locator('.vs__dropdown-option', { hasText: 'e2e-voter2' }).first().waitFor()
	await expectTargets(page, 'body', `${what}: list`)
	for (const who of ['e2e-team', 'e2e-voter2', 'e2e-outsider', 'e2e-owner']) await pickVoter(page, wiz, who, who)
	await expectTargets(page, '.modal-mask', `${what}: chips`)
	const m = await wiz.locator('.sv-voters').evaluate((f) => {
		const box = (e) => { const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom } }
		return { frame: box(f.querySelector('.vs__dropdown-toggle')), chips: [...f.querySelectorAll('.vs__selected')].map(box), hint: box(f.querySelector('.sv-hint')) }
	})
	expect(m.chips.length >= 4, `${what}: chips shown`, m.chips.length)
	const out = m.chips.filter((c) => c.bottom > m.frame.bottom || c.top < m.frame.top || c.left < m.frame.left || c.right > m.frame.right)
	expect(!out.length && m.frame.bottom <= m.hint.top, `${what}: a chip leaves the field, or the field covers the hint below`, m)
}

export async function buttons(world) {
	const owner = 'e2e-owner'
	const make = (uid, title, mode, options = ['Ja', 'Nein', 'Enthaltung']) => world.poll(uid, { title: `E2E Knöpfe ${title} ${RUN}`, mode, options })
	const [ranked, consent, resistance, done] = [await make(owner, 'Rangfolge', 'ranked_choice'), await make(owner, 'Konsent', 'consent'),
		await make(owner, 'Widerstand', 'resistance'), await make(owner, 'Ende', 'simple_majority')]
	await api(owner, 'POST', `/polls/${done.id}/vote`, { payload: { optionId: done.options[0].id } })
	await api(owner, 'POST', `/polls/${done.id}/close`)
	// a list longer than every window
	for (let i = 0; i < 12; i++) await make(i % 2 ? 'e2e-voter' : 'e2e-voter2', `Liste ${i + 1}: Mitgliederversammlung der Wohnungsbaugenossenschaft`, 'simple_majority')

	const run = async (device, scheme) => {
		const page = await world.page(owner, device, scheme)
		const what = `${device} ${scheme}`
		const h = await start(page, { touch: page.e2eTouch })
		const low = device === 'phoneLandscape' || device === 'laptop200'

		if (!low) {
			// the list: main action, "Show … more", and the wizard with its disabled main action
			await openApp(page, '/')
			await page.locator('.sv-vote-card').first().waitFor()
			await expectTargets(page, '.sv-page', `${what} list`)
			await expectStates(page, page.locator('.sv-header .sv-btn'), scheme, 'primary', `${what} "Start poll"`)
			await pressInView(page, page.locator('.sv-header .sv-btn'))
			const wiz = page.locator('.sv-create')
			await wiz.waitFor()
			await page.waitForTimeout(400)
			await expectTargets(page, '.modal-mask', `${what} wizard`)
			const next = await expectLook(wiz.locator('.sv-wizfoot .sv-btn--primary'), scheme, 'primary', `${what} locked "Next"`)
			expect(next.opacity < 0.7, `${what}: the locked main action looks like an open one`, next)
			await expectStates(page, wiz.locator('.sv-wizfoot .sv-btn--tertiary'), scheme, 'tertiary', `${what} wizard Cancel`)
			await expectLook(wiz.locator('.sv-quickset .sv-btn').first(), scheme, 'secondary', `${what} quick deadline`)
			await expectPicker(page, wiz, `${what} voter picker`)
			const back = await wiz.locator('.sv-wizfoot > .sv-btn').boundingBox()
			expect(back.height < 46, `${what} wizard: Cancel is stretched beside the hint under "Next"`, back)
			// voters are picked: the wizard asks first
			await press(page, wiz.locator('.sv-wizfoot > .sv-btn'))
			await answerDiscard(page, wiz)

			for (const poll of [ranked, consent, resistance]) {
				await openApp(page, '/poll/' + poll.id)
				await page.locator('.vote-form').waitFor()
				await expectTargets(page, '.sv-page', `${what} ballot ${poll.mode}`)
			}
			await expectLook(page.locator('.sv-submit'), scheme, 'primary', `${what} locked "Cast binding vote"`)
			await openApp(page, '/poll/' + consent.id)
			for (const [i, answer] of ['Agree', 'Concerns', 'Objection'].entries()) {
				const button = page.locator('.sv-consent-field').nth(i).getByRole('button', { name: tr(answer), exact: true })
				await press(page, button)
				await expectPressed(page, button, scheme, `${what} consent "${answer}"`)
			}
			await openApp(page, '/poll/' + ranked.id)
			// a ranking is locked until its order is chosen
			const fine = page.locator('.vote-form').getByRole('button', { name: tr('This order is fine') })
			await expectStates(page, fine, scheme, 'secondary', `${what} "This order is fine"`)
			await press(page, fine)
			await expectStates(page, page.locator('.sv-submit'), scheme, 'primary', `${what} "Cast binding vote"`)
			await expectStates(page, page.locator('.sv-opt .sv-iconbtn:enabled').first(), scheme, 'secondary', `${what} arrow`)
			await expectStates(page, page.locator('.sv-owner .sv-btn--danger').last(), scheme, 'danger', `${what} "Delete poll"`)
		}

		await openApp(page, '/poll/' + ranked.id)
		await dialog(page, h, scheme, tr('Close poll'), tr('Close'), 'primary', device === 'phone', `${what} close`)
		await openApp(page, '/poll/' + done.id)
		await page.locator('.sv-export').waitFor()
		await expectTargets(page, '.sv-page', `${what} result`)
		await dialog(page, h, scheme, tr('Delete poll'), tr('Send result and delete'), 'solid', true, `${what} delete`)

		// the filter bar over the end of the list: in view without scrolling back, not covered, and it works
		await openApp(page, '/')
		await page.locator('.sv-vote-card').first().waitFor()
		const more = page.locator('.sv-section:not(.sv-collapse) .sv-more .sv-btn--secondary')
		const first = await h.reach(more)
		expect(first.ok, `${what} list: "Show … more" not reachable by wheel or swipe`, first)
		await expectLook(more, scheme, 'secondary', `${what} "Show … more"`)
		await pressInView(page, more)
		const cards = page.locator('.sv-section:not(.sv-collapse) .sv-vote-card')
		await until(async () => (await cards.count()) >= 15, `${what} list: the rest of the list`)
		const bottom = await h.reach(cards.last())
		expect(bottom.ok && bottom.steps > 0, `${what} list: its end not reached by wheel or swipe, or the list is shorter than the window`, bottom)
		const filter = page.locator('.sv-seg--filter')
		for (const el of [...await filter.locator('button').all(), page.locator('.sv-search input')]) {
			const r = await h.reach(el)
			expect(r.ok && r.steps === 0, `${what} list: a control of the sticky filter bar is out of view or covered`, r)
		}
		const mine = filter.getByRole('button', { name: tr('By you') })
		await pressInView(page, mine)
		await until(async () => (await mine.getAttribute('aria-pressed')) === 'true', `${what} list: "By you" pressed`)
		await expectPressed(page, mine, scheme, `${what} filter "By you"`)
		await page.context().close()
	}
	// at most three browsers' worth of pages at once
	const runs = ['laptop', 'tablet', 'phone', 'phoneLandscape', 'laptop200'].flatMap((d) => ['light', 'dark'].map((s) => [d, s]))
	await Promise.all([0, 1, 2].map(async () => { for (let r = runs.shift(); r; r = runs.shift()) await run(...r) }))
}
