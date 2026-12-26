// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case groupsSorted: "Eligible voters" in the wizard lists the own account, then the groups, then the teams, "Allowed
// groups" on the admin page the groups, each sorted by the name shown: small and capital letters alike, umlauts as their
// plain letters. What is picked keeps the order it was picked in, on the admin page also after a reload; a removed group
// is back at its place in the list. Real groups and teams, answered by the server. Laptop light, phone dark.

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { ADMIN, ADMIN_PAGE, OUT, URL_BASE, api, expect, expectEqual, ocs, ocsCode, press, request, resetAccess, runLanguage, setMember, tr, until } from '../lib/harness.mjs'
import { atRest, openWizard } from '../lib/flows.mjs'

const OWNER = 'e2e-owner'
// ids against the order of the names, as Nextcloud answers by id
const GROUPS = { 'e2e-s1': 'Vorstand', 'e2e-s2': 'Öffentlichkeit', 'e2e-s3': 'olm-Freunde', 'e2e-s4': 'betriebsrat', 'e2e-s5': 'Ärzte', 'e2e-s6': 'Arbeitskreis' }
const SORTED = ['Arbeitskreis', 'Ärzte', 'betriebsrat', 'Öffentlichkeit', 'olm-Freunde', 'Vorstand']
const TEAMS = ['Übungsleitung', 'chor', 'Ämterrunde', 'Bühne']
const TEAMS_SORTED = ['Ämterrunde', 'Bühne', 'chor', 'Übungsleitung']

const circles = (method, path, body) => request(OWNER, method, `${URL_BASE}/ocs/v2.php/apps/circles${path}?format=json`, body, true)

async function shot(page, name) {
	if (process.env.HIMITSU_E2E_SHOTS !== '1') return
	mkdirSync(join(OUT, 'groupsSorted-shots'), { recursive: true })
	await page.screenshot({ path: join(OUT, 'groupsSorted-shots', `${runLanguage()}-${page.e2eLabel}-${name}.png`) })
}

/** One field: the entries of its open list among `known`, its chips, and picking and removing by name. */
function parts(page, field, known, on) {
	const input = field.locator('.vs__search input')
	const menu = page.locator('.vs__dropdown-menu')
	const texts = async (locator) => (await locator.allTextContents()).map((s) => s.replace(/\s+/g, ' ').trim())
	const option = (name) => menu.locator('.vs__dropdown-option').filter({ hasText: name }).first()
	const chips = () => texts(field.locator('.vs__selected'))
	return {
		chips,
		open: async () => { await press(page, input); await option(known[0]).waitFor() },
		close: async () => { await input.press('Escape'); await menu.waitFor({ state: 'detached' }) },
		listed: async () => (await texts(menu.locator('.vs__dropdown-option'))).filter((s) => known.includes(s)),
		first: async () => (await texts(menu.locator('.vs__dropdown-option')))[0],
		pick: async (name) => {
			// typed, as a person does in a list longer than the window
			await input.fill(name)
			await atRest(option(name), `${on}: "${name}"`)
			await press(page, option(name))
			await until(async () => (await chips()).includes(name), `${on}: "${name}" picked`)
		},
		remove: async (name) => {
			await press(page, field.locator('.vs__selected', { hasText: name }).locator('.vs__deselect'))
			await until(async () => !(await chips()).includes(name), `${on}: "${name}" removed`)
		},
	}
}

async function inWizard(world, device, scheme) {
	const on = `wizard, ${device} ${scheme}`
	const page = await world.page(OWNER, device, scheme, `wizard-${device}-${scheme}`)
	const wiz = await openWizard(page)
	const group = (name) => tr('{name} (group)', { name })
	const all = [...SORTED.map(group), ...TEAMS_SORTED.map((name) => tr('{name} (team)', { name }))]
	const p = parts(page, wiz.locator('.sv-voters'), all, on)
	await p.open()
	await until(async () => (await p.listed()).length === all.length, `${on}: all groups and teams offered`)
	expectEqual(await p.first(), tr('Me ({name})', { name: OWNER }), `${on}: the own account comes first`)
	expectEqual(await p.listed(), all, `${on}: groups, then teams, by name`)
	await shot(page, 'list')
	const picked = [group('Vorstand'), group('Ärzte')]
	for (const name of picked) await p.pick(name)
	expectEqual(await p.chips(), picked, `${on}: the picked ones keep their order`)
	await p.close()
	await p.remove(picked[1])
	await p.open()
	expectEqual(await p.listed(), all.filter((name) => name !== picked[0]), `${on}: the removed group is back at its place`)
	await p.close()
}

async function onAdminPage(world, device, scheme) {
	const on = `admin page, ${device} ${scheme}`
	await api(ADMIN, 'POST', '/admin/settings', { restricted: true, groups: [], users: [] })
	const page = await world.page(ADMIN, device, scheme, `admin-${device}-${scheme}`)
	const all = ['admin', ...SORTED].sort((a, b) => a.localeCompare(b, 'de', { sensitivity: 'base' }))
	expectEqual(all.slice(0, 3), ['admin', 'Arbeitskreis', 'Ärzte'], `${on}: the order wanted`)
	const visit = async () => {
		await page.goto(ADMIN_PAGE)
		const field = page.locator('.sv-admin__field').first()
		await field.locator('.vs__search input').waitFor()
		return parts(page, field, all, on)
	}
	const stored = (names) => until(async () => JSON.stringify((await api(ADMIN, 'GET', '/admin/settings')).allowedGroups.map((g) => g.label)) === JSON.stringify(names), `${on}: ${names.join(', ')} stored`)
	let p = await visit()
	await p.open()
	expectEqual(await p.listed(), all, `${on}: the groups by name`)
	await shot(page, 'list')
	const picked = ['Vorstand', 'betriebsrat']
	for (const name of picked) await p.pick(name)
	await stored(picked)
	p = await visit()
	expectEqual(await p.chips(), picked, `${on}: the picked ones keep their order after a reload`)
	await p.remove('betriebsrat')
	await p.open()
	expectEqual(await p.listed(), all.filter((name) => name !== 'Vorstand'), `${on}: the removed group is back at its place`)
	await p.close()
	await stored(['Vorstand'])
}

export async function groupsSorted(world) {
	const teams = []
	try {
		for (const [gid, name] of Object.entries(GROUPS)) {
			const r = await request(ADMIN, 'POST', ocs('/groups'), { groupid: gid, displayname: name }, true)
			expect([200, 102].includes(ocsCode(r)), `group ${gid} could not be created`, r.text.slice(0, 200))
			await setMember(OWNER, gid, true)
		}
		for (const name of TEAMS) {
			const r = await circles('POST', '/circles', { name })
			expect(ocsCode(r) === 200, `team ${name} could not be created`, r.text.slice(0, 200))
			teams.push(r.data.ocs.data.id)
		}
		for (const [device, scheme] of [['laptop', 'light'], ['phone', 'dark']]) {
			await inWizard(world, device, scheme)
			await onAdminPage(world, device, scheme)
		}
	} finally {
		for (const id of teams) await circles('DELETE', '/circles/' + id).catch(() => {})
		for (const gid of Object.keys(GROUPS)) await request(ADMIN, 'DELETE', ocs('/groups/' + gid)).catch(() => {})
		await resetAccess().catch(() => {})
	}
}
