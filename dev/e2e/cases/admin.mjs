// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case admin: the admin restricts Himitsu to the group e2e-team on the admin settings page; the outsider is then
// locked out ("Kein Zugriff auf Himitsu" on a surface of its own, readable in light and dark, API 403) while the voter keeps the list; switching it off lets the
// outsider in again. The restriction is turned off afterwards even when the case fails.

import { ADMIN, ADMIN_PAGE, APP, API, TEAM, api, expect, expectEqual, ocs, ocsCode, press, request, resetAccess, targetFindings, tr, trn, until } from '../lib/harness.mjs'
import { openWizard, pickVoter, shownVoterCount } from '../lib/flows.mjs'
import { start } from '../lib/human.mjs'

async function section(page) {
	await page.goto(ADMIN_PAGE)
	const s = page.locator('#himitsu-admin-settings, .settings-section').filter({ hasText: tr('Himitsu – Access') }).first()
	await s.waitFor()
	return s
}

// Runs action, waits for the POST of the settings and then for the chip "Gespeichert" (shown for 2 s)
async function saving(page, s, action) {
	const done = page.waitForResponse((r) => r.url().includes('/api/1.0/admin/settings') && r.request().method() === 'POST')
	await action()
	expectEqual((await done).status(), 200, 'admin settings saved')
	await s.locator('.sv-admin__status', { hasText: tr('Saved') }).waitFor({ timeout: 1500 })
}

const switchOf = (s) => s.locator('.checkbox-radio-switch', { hasText: tr('Restrict access to selected groups/users') })
const switchOn = (s) => switchOf(s).locator('input').isChecked()

/** The page "No access": heading and text stand on an opaque surface with at least 4.5:1, inside the window. */
async function expectCard(page, scheme) {
	const card = page.locator('#himitsu-noaccess')
	await card.waitFor()
	const m = await card.evaluate((el) => {
		const lum = (rgb) => { const [r, g, b] = rgb.match(/[\d.]+/g).map(Number).map((c) => (c / 255 <= 0.03928 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
		const ground = getComputedStyle(el).backgroundColor
		const r = el.getBoundingClientRect()
		return { ground, lum: lum(ground), left: r.left, right: innerWidth - r.right, top: r.top, bottom: innerHeight - r.bottom,
			texts: [...el.querySelectorAll('h2, p')].map((t) => { const [x, y] = [lum(getComputedStyle(t).color), lum(ground)].sort((a, b) => b - a); return (x + 0.05) / (y + 0.05) }) }
	})
	expect(/^rgb\(/.test(m.ground) && (scheme === 'dark' ? m.lum < 0.2 : m.lum > 0.8), `${page.e2eLabel}: "No access" has no ${scheme} surface`, m)
	expect(m.texts.length === 2 && m.texts.every((c) => c >= 4.5), `${page.e2eLabel}: "No access" text under 4.5:1`, m)
	expect(m.left >= 8 && m.right >= 8 && m.top >= 58 && m.bottom >= 0, `${page.e2eLabel}: the "No access" card touches the edge`, m)
}

export async function admin(world) {
	try {
		const page = await world.page(ADMIN, 'laptop', 'light')
		const s = await section(page)
		expect(!(await switchOn(s)), 'restriction is on at the start')
		await saving(page, s, () => press(page, switchOf(s).locator('.checkbox-content, label').first()))
		await s.locator('.sv-admin').waitFor()
		const groups = s.locator('.sv-admin__field').first()
		await press(page, groups.locator('.vs__dropdown-toggle'))
		await groups.locator('input').fill(TEAM)
		await saving(page, s, () => page.locator('.vs__dropdown-option', { hasText: new RegExp('^\\s*' + TEAM + '\\s*$') }).first().click())
		await until(async () => { const r = await api(ADMIN, 'GET', '/admin/settings'); return r.restricted && r.allowedGroups.some((g) => g.id === TEAM) }, 'API shows the group as allowed')
		await page.keyboard.press('Escape')

		// after a reload the page shows what is stored
		const s2 = await section(page)
		expect(await switchOn(s2), 'restriction off after a reload')
		await s2.locator('.sv-admin__field').first().getByText(TEAM, { exact: true }).waitFor()

		const outsider = await world.page('e2e-outsider', 'phone', 'light')
		await outsider.goto(APP + '/')
		await outsider.locator('#himitsu-noaccess', { hasText: tr('No access to Himitsu') }).waitFor()
		expect(await outsider.locator('.sv-page').count() === 0, 'outsider sees the app while locked out')
		expectEqual((await request('e2e-outsider', 'GET', API + '/polls')).status, 403, 'outsider API while locked out')
		await expectCard(outsider, 'light')
		for (const [device, scheme] of [['phone', 'dark'], ['laptop', 'light'], ['laptop', 'dark']]) {
			const p = await world.page('e2e-outsider', device, scheme)
			await p.goto(APP + '/')
			await expectCard(p, scheme)
		}
		const voter = await world.page('e2e-voter', 'laptop', 'light')
		await voter.goto(APP + '/')
		await voter.locator('#content-vue .sv-header').waitFor()

		// switch off: everyone in again
		await saving(page, s2, () => press(page, switchOf(s2).locator('.checkbox-content, label').first()))
		await until(async () => !(await api(ADMIN, 'GET', '/admin/settings')).restricted, 'API shows the restriction off')
		await outsider.goto(APP + '/')
		await outsider.locator('#content-vue .sv-header').waitFor()
		expectEqual((await request('e2e-outsider', 'GET', API + '/polls')).status, 200, 'outsider API after switching off')
	} finally {
		await resetAccess().catch(() => {})
	}
}

// ---- only accounts that can vote count (job 715) -------------------------------------------------------------
// The admin allows only the owner and the voter: the wizard counts 2 of the 3 accounts of TEAM, says that 1 does not
// count and why, keeps "Next" locked with the reason, and the people search does not offer the outsider. With the
// outsider allowed instead of left out, it is offered and the third voter unlocks "Next"; without a limit there is
// no such line. On the phone the line stays inside the screen.
export async function ableVoters(world) {
	const allow = (...users) => api(ADMIN, 'POST', '/admin/settings', { restricted: users.length > 0, groups: [], users })
	const left = (n) => trn('%n account does not count: disabled or without access to Himitsu.', '%n accounts do not count: disabled or without access to Himitsu.', n)
	const team = tr('{name} (group)', { name: TEAM })
	try {
		for (const [device, scheme] of [['laptop', 'dark'], ['phone', 'light']]) {
			const on = `${device} ${scheme}`
			await allow('e2e-owner', 'e2e-voter')
			const page = await world.page('e2e-owner', device, scheme)
			let wiz = await openWizard(page)
			const line = () => wiz.locator('.sv-voter-excluded')
			const next = () => wiz.getByRole('button', { name: tr('Next: Options') })
			await wiz.locator('#sv-title').fill('E2E Zugelassen')
			await pickVoter(page, wiz, TEAM, team)
			await until(async () => (await shownVoterCount(wiz)) === 2, `${on}: 2 of 3 accounts of the group count`)
			expectEqual((await line().innerText()).trim(), left(1), `${on}: the line on accounts that do not count`)
			await wiz.getByText(tr('At least 3 eligible voters are needed so that the vote stays secret.')).waitFor()
			expect(await next().isDisabled(), `${on}: "Next" enabled with two people who can vote`)
			const box = await line().boundingBox()
			expect(box.x >= 0 && box.x + box.width <= page.viewportSize().width, `${on}: the line runs past the screen`, box)

			// the people search: the outsider may not use the app
			const input = wiz.locator('input#sv-voters')
			const search = async () => {
				const answer = page.waitForResponse((r) => r.url().includes('/sources/users'))
				await press(page, input)
				await input.fill('e2e-outsider')
				return (await answer).json()
			}
			expectEqual(await search(), [], `${on}: people search for the outsider`)
			expectEqual(await page.locator('.vs__dropdown-menu .vs__dropdown-option', { hasText: 'e2e-outsider' }).count(), 0, `${on}: the outsider in the picker`)
			const none = page.locator('.vs__dropdown-menu .sv-picker__none')
			await until(async () => (await none.innerText()).trim() === tr('Nobody found. Only people who may use Himitsu are offered.'), `${on}: the empty list says who is offered`)
			const full = await none.evaluate((el) => { const r = el.getBoundingClientRect(); const m = el.closest('.vs__dropdown-menu').getBoundingClientRect(); return r.left >= m.left && r.right <= m.right && r.right <= innerWidth })
			expect(full, `${on}: the text of the empty list is cut off`)
			await input.press('Escape')

			// let in, they are found and make the third
			await allow('e2e-owner', 'e2e-voter', 'e2e-outsider')
			await input.fill('')
			let answer
			const held = new Promise((resolve) => { answer = resolve })
			await page.route('**/voters/count', async (route) => { await held; await route.continue() })
			await pickVoter(page, wiz, 'e2e-outsider', 'e2e-outsider')
			// while the server counts, the line stays, so the fields below do not jump
			await wiz.getByText(tr('Counting eligible voters …')).waitFor()
			expectEqual((await line().allInnerTexts()).map((s) => s.trim()), [left(1)], `${on}: the line while counting`)
			answer()
			await until(async () => (await shownVoterCount(wiz)) === 3, `${on}: 3 accounts can vote`)
			expectEqual((await line().innerText()).trim(), left(1), `${on}: the line stays for the one left out`)
			await until(() => next().isEnabled(), `${on}: "Next" enabled with three people who can vote`)

			// two left out: the plural; no limit: no line
			await allow('e2e-owner')
			wiz = await openWizard(page)
			await pickVoter(page, wiz, TEAM, team)
			await until(async () => (await shownVoterCount(wiz)) === 1, `${on}: only the owner counts`)
			expectEqual((await line().innerText()).trim(), left(2), `${on}: two accounts do not count`)
			await allow()
			wiz = await openWizard(page)
			await pickVoter(page, wiz, TEAM, team)
			await until(async () => (await shownVoterCount(wiz)) === 3, `${on}: all three count without a limit`)
			expectEqual(await line().count(), 0, `${on}: the line without anyone left out`)
		}
	} finally {
		await resetAccess().catch(() => {})
	}
}

// ---- many chips (job 702) ---------------------------------------------------------------------------------
// 12 groups with long German names and 40 single accounts (32-digit hex IDs as OIDC hands them out; the page shows
// the ID of an account it does not know): both fields grow with their chips, every chip lies inside its field, the
// fields and the notice below do not overlap and no field is wider than its column. The last chip of each field is
// reached by mouse wheel only (lib/human.mjs) and its remove cross is fully in view and not covered; in dark (last) the
// cross of the last account is then clicked and removes exactly that account. On the phone (touch) every label and
// cross stays inside its chip and no cross lies under the dropdown arrow.
const LONG_GROUPS = [
	'Mitgliederversammlung der Wohnungsbaugenossenschaft Süd eG',
	'Vorstand und Aufsichtsrat (gemeinsame Sitzung)',
	'Fachgruppe Quartiersentwicklung Nord',
	'Bauausschuss Sanierung Häuserblock Lindenstraße 12–28',
	'Finanzausschuss und Rechnungsprüfungskommission',
	'Arbeitsgemeinschaft Gemeinschaftsgärten und Innenhofbegrünung',
	'Jugendbeirat und Vertretung der Auszubildenden',
	'Seniorenbeirat – Barrierefreiheit und Nachbarschaftshilfe',
	'Arbeitskreis Digitalisierung, Datenschutz und IT-Sicherheit',
	'Energiewende-Initiative Photovoltaik und Wärmepumpen',
	'Kulturkreis Sommerfest, Lesungen und Nachbarschaftscafé',
	'Redaktion der Mitgliederzeitschrift „Unser Quartier“',
]
const groupId = (i) => `e2e-chips-${String(i + 1).padStart(2, '0')}`
const HEX_USERS = Array.from({ length: 40 }, (_, i) => (i + 1).toString(16).padStart(2, '0').repeat(16))

async function chipGroups(create) {
	for (const [i, name] of LONG_GROUPS.entries()) {
		const r = create
			? await request(ADMIN, 'POST', ocs('/groups'), { groupid: groupId(i), displayname: name }, true)
			: await request(ADMIN, 'DELETE', ocs('/groups/' + groupId(i)))
		if (create) expect([200, 102].includes(ocsCode(r)), `group ${groupId(i)} could not be created`, r.text.slice(0, 200))
	}
}

/** Boxes of both fields, their chips and the notice below them. */
function fieldBoxes(s) {
	return s.evaluate((sec) => {
		const box = (e) => { const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, height: r.height } }
		const column = box(sec.querySelector('.sv-admin'))
		const fields = [...sec.querySelectorAll('.sv-admin__field')].map((f) => ({
			frame: box(f.querySelector('.vs__dropdown-toggle')),
			label: box(f.querySelector('.select__label') || f.querySelector('.vs__dropdown-toggle')),
			chips: [...f.querySelectorAll('.vs__selected')].map(box),
		}))
		return { column, fields, notice: box(sec.querySelector('.sv-admin .sv-notice')) }
	})
}

/** Reaches the control like a person and fails unless it is fully in view and its middle is not covered. */
async function reachOk(h, locator, what) {
	const r = await h.reach(locator)
	expect(r.ok, `${what}: not reachable by wheel (${r.why}, ratio ${r.ratio}${r.coveredBy ? ', covered by ' + r.coveredBy : ''})`, r)
}

export async function adminChips(world) {
	try {
		await chipGroups(true)
		await api(ADMIN, 'POST', '/admin/settings', { restricted: true, groups: LONG_GROUPS.map((_, i) => groupId(i)), users: HEX_USERS })
		for (const scheme of ['light', 'dark']) {
			const where = `laptop ${scheme}`
			const page = await world.page(ADMIN, 'laptop', scheme)
			const h = await start(page)
			const s = await section(page)
			await s.locator('.sv-admin__field').nth(1).locator('.vs__selected').nth(HEX_USERS.length - 1).waitFor()
			const b = await fieldBoxes(s)
			expectEqual(b.fields.map((f) => f.chips.length).join('/'), `${LONG_GROUPS.length}/${HEX_USERS.length}`, `${where} chips shown`)
			for (const [n, f] of b.fields.entries()) {
				expect(f.frame.height > 100, `${where} field ${n + 1} does not grow with its chips (height ${f.frame.height})`)
				expect(f.frame.left >= b.column.left - 1 && f.frame.right <= b.column.right + 1, `${where} field ${n + 1} wider than its column`, { frame: f.frame, column: b.column })
				const out = f.chips.filter((c) => c.left < f.frame.left - 0.5 || c.right > f.frame.right + 0.5 || c.top < f.frame.top - 0.5 || c.bottom > f.frame.bottom + 0.5)
				expectEqual(out.length, 0, `${where} chips outside field ${n + 1}`)
			}
			expect(b.fields[0].frame.bottom <= b.fields[1].label.top, `${where} the groups field overlaps the accounts field`, b)
			expect(b.fields[1].frame.bottom <= b.notice.top, `${where} the accounts field overlaps the notice`, b)

			for (const [n, what] of [[0, 'last group'], [1, 'last account']]) {
				const chips = s.locator('.sv-admin__field').nth(n).locator('.vs__selected')
				await reachOk(h, chips.last().locator('.vs__deselect'), `${where} remove cross of the ${what}`)
			}
			if (scheme === 'dark') {
				const cross = s.locator('.sv-admin__field').nth(1).locator('.vs__selected').last().locator('.vs__deselect')
				await reachOk(h, cross, `${where} remove cross of the last account`)
				const box = await cross.boundingBox()
				const done = page.waitForResponse((r) => r.url().includes('/api/1.0/admin/settings') && r.request().method() === 'POST')
				await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
				expectEqual((await done).status(), 200, 'admin settings saved')
				await until(async () => {
					const r = await api(ADMIN, 'GET', '/admin/settings')
					return r.allowedUsers.length === HEX_USERS.length - 1 && !r.allowedUsers.some((u) => u.id === HEX_USERS.at(-1))
				}, 'API shows the last account removed and the others kept')
			}
			await page.context().close()
		}
		// phone 390×844 (touch): a long word that does not fit wraps inside its chip, so text and cross stay in the
		// chip and no cross reaches under the dropdown arrow; the last group's cross is reached by finger swipe
		const phone = await world.page(ADMIN, 'phone', 'light')
		const hp = await start(phone, { touch: true })
		const sp = await section(phone)
		await sp.locator('.sv-admin__field').first().locator('.vs__selected').nth(LONG_GROUPS.length - 1).waitFor()
		expectEqual(await targetFindings(phone, '.settings-section:has(.sv-admin)'), [], 'phone: switch and fields at least 44 px high')
		const bad = await sp.evaluate((sec) => {
			const out = []
			for (const f of sec.querySelectorAll('.sv-admin__field')) {
				const act = f.querySelector('.vs__actions').getBoundingClientRect()
				for (const c of f.querySelectorAll('.vs__selected')) {
					const chip = c.getBoundingClientRect()
					for (const part of [c.querySelector('.sv-picker__label'), c.querySelector('.vs__deselect')]) {
						const r = part.getBoundingClientRect()
						if (r.left < chip.left - 0.5 || r.right > chip.right + 0.5 || r.top < chip.top - 0.5 || r.bottom > chip.bottom + 0.5) out.push(`outside its chip: ${c.innerText.trim().slice(0, 40)}`)
					}
					const x = c.querySelector('.vs__deselect').getBoundingClientRect()
					if (x.right > act.left && x.left < act.right && x.bottom > act.top && x.top < act.bottom) out.push(`cross under the arrow: ${c.innerText.trim().slice(0, 40)}`)
				}
			}
			return out
		})
		expectEqual(bad.join('; '), '', 'phone light chips')
		await reachOk(hp, sp.locator('.sv-admin__field').first().locator('.vs__selected').last().locator('.vs__deselect'), 'phone light remove cross of the last group')
		await phone.context().close()
	} finally {
		await resetAccess().catch(() => {})
		await chipGroups(false).catch(() => {})
	}
}
