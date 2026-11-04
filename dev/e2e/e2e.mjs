#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Browser tests of Himitsu. Started by dev/e2e/run.sh inside the Playwright container; see dev/e2e/README.md.
//
//   wizard   the creator builds one poll per mode in the three-step wizard; the API confirms each
//   list     the poll list: sections, chips, filters, search, as creator, voter and outsider
//   vote     voting in all seven modes on laptop, tablet and phone; confirm dialog, limits, results,
//            hidden results, an outsider on a direct link
//   close    closing (dialog), results after closing, the closed section, CSV export, deleting
//   admin    the admin page restricts access to a group; the outsider is locked out and let in again
//   layout   list, wizard, every ballot, results and the admin page on laptop, tablet and phone, light and
//            dark: nothing runs past the screen sideways, the background follows the scheme
//   storeshots  only on request (HIMITSU_E2E_ONLY=storeshots): the App Store pictures, laptop light and dark,
//            into <outputs>/store/<lang>/ (docs/RELEASE.md)
//
// Every case runs once per language, English first, then German (HIMITSU_E2E_LANGS, default "en,de"): the run
// sets the language of all test accounts and the browser locale, and the cases name texts through tr() (harness).
//
// Output: "ok <case> [<lang>]" or "FAIL <case> [<lang>]: <message>" per case, then "E2E <ok>/<failed>" over all
// languages. Exit 0 / 1 (2: no browser, no accounts, no login). Knobs: HIMITSU_E2E_ONLY=a,b (cases),
// HIMITSU_E2E_LANGS=en,de, HIMITSU_E2E_TIMEOUT (s per case, default 180), HIMITSU_E2E_SELFTEST=fail|overflow
// (proves that a red case turns the run red).

import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ACCOUNTS, ADMIN, ADMIN_PASS, OUT, SELFTEST, URL_BASE, World, detectPageBase, expect, login, provision, resetAccess, useLanguage } from './lib/harness.mjs'
import { wizard } from './cases/wizard.mjs'
import { list } from './cases/list.mjs'
import { vote } from './cases/vote.mjs'
import { close } from './cases/close.mjs'
import { admin } from './cases/admin.mjs'
import { layout } from './cases/layout.mjs'
import { storeshots } from './cases/storeshots.mjs'

const CASES = { wizard, list, vote, close, admin, layout, storeshots }
// cases that run only when HIMITSU_E2E_ONLY names them (not part of the check)
const ON_REQUEST = ['storeshots']
const only = (process.env.HIMITSU_E2E_ONLY || '').split(',').map((s) => s.trim()).filter(Boolean)
const limit = Math.max(10, Number(process.env.HIMITSU_E2E_TIMEOUT) || 180) * 1000
const langs = (process.env.HIMITSU_E2E_LANGS || 'en,de').split(',').map((s) => s.trim()).filter(Boolean)

if (!URL_BASE || !ADMIN_PASS) {
	console.error('HIMITSU_E2E_URL and HIMITSU_E2E_ADMIN_PASS are not set: start dev/e2e/run.sh, not this file')
	process.exit(2)
}
for (const lang of langs) {
	if (!['en', 'de'].includes(lang)) {
		console.error(`unknown language "${lang}" (languages: en, de)`)
		process.exit(2)
	}
}
for (const name of only) {
	if (!CASES[name]) {
		console.error(`unknown case "${name}" (cases: ${Object.keys(CASES).join(', ')})`)
		process.exit(2)
	}
}

const { chromium } = await import(process.env.HIMITSU_E2E_PW || 'playwright-core')
let browser
try {
	browser = await chromium.launch()
} catch (e) {
	console.error('chromium did not start: ' + e.message.split('\n')[0])
	process.exit(2)
}
const auth = {}
try {
	await detectPageBase()
	await provision()
	await resetAccess()
	for (const uid of [...Object.keys(ACCOUNTS), ADMIN]) auth[uid] = await login(browser, uid)
} catch (e) {
	console.error('accounts or login failed: ' + String(e.message || e).split('\n')[0])
	await browser.close()
	process.exit(2)
}

const report = []
let ok = 0
let failed = 0
let first = true
for (const lang of langs) {
	try {
		await useLanguage(lang)
	} catch (e) {
		console.error(`language ${lang} could not be set: ` + String(e.message || e).split('\n')[0])
		await browser.close()
		process.exit(2)
	}
	for (const [name, fn] of Object.entries(CASES)) {
		if (only.length ? !only.includes(name) : ON_REQUEST.includes(name)) continue
		const label = `${name} [${lang}]`
		const world = new World(browser, `${name}-${lang}`, auth)
		const started = Date.now()
		let error = null
		let timer
		const selftest = SELFTEST === 'fail' && first
		first = false
		try {
			await Promise.race([
				(async () => {
					await fn(world)
					const appErrors = world.appErrors()
					expect(appErrors.length === 0, `errors of the client in the console: ${appErrors[0]}`)
					if (selftest) expect(false, 'self-test: this case is meant to fail')
				})(),
				new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`case took longer than ${limit / 1000} s`)), limit) }),
			])
		} catch (e) {
			error = e
		} finally {
			clearTimeout(timer)
		}
		const secs = Math.round((Date.now() - started) / 1000)
		if (error) {
			failed++
			const msg = String(error.message || error).split('\n')[0]
			console.log(`FAIL ${label}: ${msg}`)
			await world.screenshots()
			const errs = world.pages.flatMap((p) => p.e2eErrors.map((m) => `${p.e2eLabel}: ${m}`))
			report.push({ case: name, lang, ok: false, secs, message: String(error.stack || error), pageErrors: errs })
		} else {
			ok++
			console.log(`ok ${label} (${secs} s)`)
			report.push({ case: name, lang, ok: true, secs })
		}
		await world.close()
	}
}
await resetAccess().catch((e) => console.error('could not turn the access restriction off: ' + e.message))
await browser.close()
writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, '\t') + '\n')
console.log(`E2E ${ok}/${failed}`)
process.exit(failed ? 1 : 0)
