// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case admin: the admin restricts Himitsu to the group e2e-team on the admin settings page; the outsider is then
// locked out ("Kein Zugriff auf Himitsu", API 403) while the voter keeps the list; switching it off lets the
// outsider in again. The restriction is turned off afterwards even when the case fails.

import { ADMIN, ADMIN_PAGE, APP, API, TEAM, api, expect, expectEqual, press, request, resetAccess, tr, until } from '../lib/harness.mjs'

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
