// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The plumbing of the browser tests: devices, test accounts (provisioning API), login, the app API (Basic auth,
// as dev/it/scenarios.mjs uses it), waiting without fixed pauses, the layout check (nothing runs past the screen
// sideways), the colour-scheme check and the CSV parser. Runs inside the Playwright container (dev/e2e/run.sh),
// never on the host.

import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'

export const URL_BASE = (process.env.HIMITSU_E2E_URL || '').replace(/\/+$/, '')
export const ADMIN = process.env.HIMITSU_E2E_ADMIN || 'admin'
export const ADMIN_PASS = process.env.HIMITSU_E2E_ADMIN_PASS || ''
export const OUT = process.env.HIMITSU_E2E_OUT || '/tmp/himitsu-e2e'
export const SELFTEST = process.env.HIMITSU_E2E_SELFTEST || ''
// The app's page as Nextcloud links it: without index.php when the web server rewrites (the client's router
// takes its base from the opened path, so both forms work; the case urls opens both). Set by detectPageBase().
export let APP = URL_BASE + '/index.php/apps/himitsu'
export const API = URL_BASE + '/index.php/apps/himitsu/api/1.0'
export const ADMIN_PAGE = URL_BASE + '/index.php/settings/admin/additional'

export const DEVICES = {
	laptop: { viewport: { width: 1366, height: 768 } },
	tablet: { viewport: { width: 820, height: 1180 }, hasTouch: true },
	phone: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 },
	// only for the case reach: a phone held sideways, and a laptop at browser zoom 200 % (large text)
	phoneLandscape: { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 },
	// only for the case voterField: a tablet held sideways
	tabletLandscape: { viewport: { width: 1232, height: 800 }, hasTouch: true },
	laptop200: { viewport: { width: 683, height: 384 }, deviceScaleFactor: 2 },
}

// The test accounts: uid -> groups. TEAM is the group the polls are for.
export const TEAM = 'e2e-team'
export const ACCOUNTS = {
	'e2e-owner': [TEAM],
	'e2e-voter': [TEAM],
	'e2e-voter2': [TEAM], // a poll needs 3 eligible voters
	'e2e-outsider': ['e2e-other'],
}
const PASS = randomBytes(15).toString('base64').replace(/[/+=]/g, 'x') + 'aA1!'
export const passwordOf = (uid) => (uid === ADMIN ? ADMIN_PASS : PASS)

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export class CheckError extends Error {}

export function expect(cond, label, detail) {
	if (!cond) throw new CheckError(label + (detail === undefined ? '' : ': ' + JSON.stringify(detail).slice(0, 300)))
}

export function expectEqual(actual, wanted, label) {
	const a = JSON.stringify(actual)
	const w = JSON.stringify(wanted)
	if (a !== w) throw new CheckError(`${label}: got ${a.slice(0, 200)}, wanted ${w.slice(0, 200)}`)
}

/** Polls fn until it returns something truthy (or throws on time-out with the last value). */
export async function until(fn, label, ms = 15000, every = 200) {
	const end = Date.now() + ms
	let last
	for (;;) {
		try {
			last = await fn()
			if (last) return last
		} catch (e) {
			last = e.message
		}
		if (Date.now() > end) throw new CheckError('timed out: ' + label + (last === undefined ? '' : ' (last: ' + String(JSON.stringify(last)).slice(0, 200) + ')'))
		await sleep(every)
	}
}

const basic = (uid) => 'Basic ' + Buffer.from(uid + ':' + passwordOf(uid)).toString('base64')

/** A request as uid; returns { status, data, text }. Never throws on an HTTP status. */
export async function request(uid, method, url, body, form = false) {
	const headers = { Authorization: basic(uid), 'OCS-APIRequest': 'true', Accept: 'application/json' }
	let payload
	if (body !== undefined) {
		if (form) {
			headers['Content-Type'] = 'application/x-www-form-urlencoded'
			payload = new URLSearchParams(body).toString()
		} else {
			headers['Content-Type'] = 'application/json'
			payload = JSON.stringify(body)
		}
	}
	const r = await fetch(url, { method, headers, body: payload })
	const text = await r.text()
	let data = null
	try { data = JSON.parse(text) } catch {}
	return { status: r.status, data, text }
}

/** The app API (path below /api/1.0) as uid; throws on a status of 300 and above unless ok says otherwise. */
export async function api(uid, method, path, body) {
	const r = await request(uid, method, API + path, body)
	if (r.status >= 300) throw new Error(`${uid} ${method} ${path} -> ${r.status} ${r.text.slice(0, 200)}`)
	return r.data
}

export const ocs = (path) => URL_BASE + '/ocs/v2.php/cloud' + path + (path.includes('?') ? '&' : '?') + 'format=json'
export const ocsCode = (r) => r.data?.ocs?.meta?.statuscode

/** Pretty URLs: an anonymous GET of /apps/himitsu/ reaches Nextcloud (401 or a redirect) instead of a 404. */
export async function detectPageBase() {
	const r = await fetch(URL_BASE + '/apps/himitsu/', { redirect: 'manual' })
	if (r.status !== 404) APP = URL_BASE + '/apps/himitsu'
}

/** Groups and accounts of ACCOUNTS through the provisioning API; existing accounts get the run's password. */
export async function provision() {
	const groups = new Set(Object.values(ACCOUNTS).flat())
	for (const g of groups) {
		const r = await request(ADMIN, 'POST', ocs('/groups'), { groupid: g }, true)
		expect([200, 102].includes(ocsCode(r)), `group ${g} could not be created`, r.text.slice(0, 200))
	}
	for (const [uid, gs] of Object.entries(ACCOUNTS)) {
		let r = await request(ADMIN, 'POST', ocs('/users'), { userid: uid, password: PASS, displayName: uid }, true)
		if (ocsCode(r) === 102) {
			r = await request(ADMIN, 'PUT', ocs('/users/' + uid), { key: 'password', value: PASS }, true)
		}
		expect(ocsCode(r) === 200, `account ${uid} could not be created`, r.text.slice(0, 200))
		await request(ADMIN, 'PUT', ocs('/users/' + uid), { key: 'language', value: 'en' }, true)
		for (const g of gs) {
			r = await request(ADMIN, 'POST', ocs('/users/' + uid + '/groups'), { groupid: g }, true)
			expect(ocsCode(r) === 200, `account ${uid} could not join ${g}`, r.text.slice(0, 200))
		}
	}
}

/**
 * The app's limit on creating polls (30 per hour and account) has to be off, or a run ends with 429 somewhere in
 * the middle. 31 requests without a title: each counts for the limit and none makes a poll.
 */
export async function expectNoCreateLimit() {
	for (let i = 1; i <= 31; i++) {
		const r = await request(ADMIN, 'POST', API + '/polls', { title: '', description: '', mode: 'simple_majority', options: [] })
		expect(r.status !== 429, `the rate limit on creating polls is on (request ${i} got 429); turn it off: `
			+ 'occ config:system:set ratelimit.protection.enabled --value=false --type=boolean')
		expect(r.status === 400, `a poll without a title: HTTP ${r.status} instead of 400`, r.text.slice(0, 200))
	}
}

/** Puts an account into a group or takes it out (a case that takes it out puts it back). */
export async function setMember(uid, group, member) {
	const r = await request(ADMIN, member ? 'POST' : 'DELETE', ocs('/users/' + uid + '/groups'), { groupid: group }, true)
	expect(ocsCode(r) === 200, `${uid} could not ${member ? 'join' : 'leave'} ${group}`, r.text.slice(0, 200))
}

// ---- language of a run -----------------------------------------------------------------------------------
// e2e.mjs runs every case once per language (HIMITSU_E2E_LANGS, default "en,de,de_DE"). The cases name visible
// texts by their English source text through tr() / trn(); in a German pass these give the text of l10n/<lang>.json
// (de = "Deutsch (Du)", de_DE = "Deutsch (Förmlich: Sie)"), so a German text the app does not ship fails the case. Placeholders: {name} as in the client, %s / %1$s / %% as in PHP.

const L10N_DIR = process.env.HIMITSU_E2E_L10N || new URL('../../../l10n', import.meta.url).pathname
const TABLES = Object.fromEntries(['de', 'de_DE'].map((lang) => [lang, JSON.parse(readFileSync(`${L10N_DIR}/${lang}.json`, 'utf8')).translations]))

export let LANG = 'en'

function fill(text, vars = {}, count) {
	let i = 0
	const list = Array.isArray(vars) ? vars : []
	return text
		.replace(/%n/g, String(count))
		.replace(/%(?:(\d)\$)?s|%%/g, (m, pos) => (m === '%%' ? '%' : String(list[pos ? Number(pos) - 1 : i++])))
		.replace(/\{(\w+)\}/g, (m, key) => (Array.isArray(vars) || !(key in vars) ? m : String(vars[key])))
}

/** The text of an English source text in the language of the run. */
export function tr(source, vars) {
	if (LANG === 'en') return fill(source, vars)
	const de = TABLES[LANG][source]
	if (typeof de !== 'string') throw new Error(`no German text for "${source}" in l10n/${LANG}.json`)
	return fill(de, vars)
}

/** The plural text of an English source text in the language of the run. */
export function trn(singular, plural, count, vars) {
	if (LANG === 'en') return fill(count === 1 ? singular : plural, vars, count)
	const de = TABLES[LANG][`_${singular}_::_${plural}_`]
	if (!Array.isArray(de)) throw new Error(`no German plural for "${singular}" in l10n/${LANG}.json`)
	return fill(de[count === 1 ? 0 : 1], vars, count)
}

/** Switches the run to lang: the language of every test account and the locale of the browser. */
export async function useLanguage(lang) {
	LANG = lang
	for (const uid of [...Object.keys(ACCOUNTS), ADMIN]) {
		const r = await request(ADMIN, 'PUT', ocs('/users/' + uid), { key: 'language', value: lang }, true)
		expect(ocsCode(r) === 200, `language of ${uid} could not be set to ${lang}`, r.text.slice(0, 200))
	}
}

const browserLocale = () => (LANG === 'en' ? 'en-US' : 'de-DE')

/** The language of the run (en, de, de_DE). */
export const runLanguage = () => LANG

/** Turns the admin's access restriction off (also after a red admin case). */
export async function resetAccess() {
	await api(ADMIN, 'POST', '/admin/settings', { restricted: false, groups: [], users: [] })
}

/** Logs uid in once through the login page and returns the storage state. */
export async function login(browser, uid) {
	const ctx = await browser.newContext({ ...DEVICES.laptop, locale: 'en-US' })
	try {
		const page = await ctx.newPage()
		await page.goto(URL_BASE + '/index.php/login')
		await page.locator('#user').fill(uid)
		await page.locator('#password').fill(passwordOf(uid))
		await page.locator('#password').press('Enter')
		await page.waitForURL((u) => !u.pathname.includes('/login'), { timeout: 30000 })
		return await ctx.storageState()
	} finally {
		await ctx.close()
	}
}

/** A case's world: its contexts, pages and polls, closed and deleted afterwards. */
/**
 * Whether a page error or console message comes from Himitsu's client: raised in one of its bundles
 * (`/himitsu/js/`) or a Vue / @nextcloud/vue warning. Failed requests (`Failed to load resource`) are not:
 * several cases provoke 403/404 answers on purpose.
 */
export function isAppError(text, where) {
	if (/^Failed to load resource/.test(text)) return false
	return /\/himitsu\/js\//.test(where) || /\[Vue warn\]|\[Nc[A-Z]\w*\]|@nextcloud\/vue/.test(text)
}

export class World {
	constructor(browser, name, auth) {
		this.browser = browser
		this.name = name
		this.auth = auth
		this.contexts = []
		this.pages = []
		this.polls = []
	}

	/** A fresh page of uid on a device and colour scheme. */
	async page(uid, device = 'laptop', scheme = 'light', label = '') {
		const ctx = await this.browser.newContext({
			...DEVICES[device],
			colorScheme: scheme,
			locale: browserLocale(),
			acceptDownloads: true,
			storageState: this.auth[uid],
		})
		this.contexts.push(ctx)
		const page = await ctx.newPage()
		page.setDefaultTimeout(15000)
		page.e2eLabel = label || `${uid}-${device}-${scheme}`
		page.e2eTouch = !!DEVICES[device].hasTouch
		page.e2eErrors = []
		// Errors of the app's own client (uncaught exceptions and console errors or Vue warnings from its bundles):
		// any of them fails the case (see appErrors)
		page.e2eAppErrors = []
		page.on('pageerror', (e) => {
			page.e2eErrors.push(e.message)
			if (isAppError(e.message, e.stack || '')) page.e2eAppErrors.push(e.message)
		})
		page.on('console', (m) => {
			if (m.type() === 'error') page.e2eErrors.push('console: ' + m.text())
			if ((m.type() === 'error' || m.type() === 'warning') && isAppError(m.text(), m.location().url || '')) {
				page.e2eAppErrors.push(`console ${m.type()}: ${m.text()}`)
			}
		})
		page.on('response', (r) => { if (r.status() >= 400) page.e2eErrors.push(`HTTP ${r.status()} ${r.request().method()} ${r.url()}`) })
		if (SELFTEST === 'console') {
			// The self-test of the console check: every page logs one Vue warning
			await page.addInitScript(() => console.warn('[Vue warn]: e2e self-test'))
		}
		if (SELFTEST === 'overflow') {
			// The self-test of the layout check: one element wider than any screen inside each checked root
			// (added again whenever a re-render drops it)
			await page.addInitScript(() => setInterval(() => {
				for (const root of document.querySelectorAll('.sv-page, .sv-create, [data-e2e-root]')) {
					if (!root.querySelector(':scope > .e2e-wide')) {
						const d = document.createElement('div')
						d.className = 'e2e-wide'
						d.style.cssText = 'width:200vw;height:4px;background:red'
						root.appendChild(d)
					}
				}
			}, 100))
		}
		this.pages.push(page)
		return page
	}

	/** The app errors of all pages of this case, labelled by page. */
	appErrors() {
		return this.pages.flatMap((p) => p.e2eAppErrors.map((m) => `${p.e2eLabel}: ${m}`))
	}

	/** Creates a poll through the API as uid and keeps it for the clean-up. Returns the poll as GET shows it. */
	async poll(uid, fields) {
		const created = await api(uid, 'POST', '/polls', {
			description: '',
			sourceType: 'group',
			sourceId: TEAM,
			thresholdPercent: 50,
			maxSelections: 0,
			quorumPercent: 0,
			closesAt: 0,
			...fields,
		})
		const id = created.id ?? created.poll?.id
		expect(id, 'create answered without an id', created)
		this.track(uid, id)
		return api(uid, 'GET', '/polls/' + id)
	}

	track(uid, id) {
		if (!this.polls.some((p) => p.id === id)) this.polls.push({ uid, id })
	}

	async screenshots() {
		const dir = join(OUT, this.name)
		mkdirSync(dir, { recursive: true })
		let i = 0
		for (const p of this.pages) {
			i++
			await p.screenshot({ path: join(dir, `${i}-${p.e2eLabel}.png`), fullPage: true, timeout: 5000 }).catch(() => {})
		}
	}

	async close() {
		for (const c of this.contexts) await c.close().catch(() => {})
		for (const p of this.polls) await request(p.uid, 'DELETE', API + '/polls/' + p.id).catch(() => {})
	}
}

/** A click with a mouse, a tap on a touch device. */
export async function press(page, locator) {
	if (page.e2eTouch) await locator.tap()
	else await locator.click()
}

/** Opens a path of the app (/, /poll/<id>) and waits until the Vue app has rendered its page. */
export async function openApp(page, path = '/') {
	await page.goto(APP + path)
	await page.locator('#content-vue .sv-page').waitFor()
	await page.locator('.sv-page .sv-center, .sv-list[aria-hidden="true"]').first().waitFor({ state: 'detached' }).catch(() => {})
}

/** All ids of the poll titles in the API list of uid. */
export async function idsByTitle(uid) {
	const list = await api(uid, 'GET', '/polls')
	return Object.fromEntries(list.map((p) => [p.title, p.id]))
}

/*
 * Layout check in the page: nothing scrolls sideways (neither the document nor a scroll box on the way from the
 * page to `root` or inside it) and no visible element of `root` reaches past the left or right edge of the
 * viewport. An element cut off by an ancestor inside `root` with overflow hidden/clip that is itself on screen
 * counts as contained (text cut with an ellipsis). Returns a list of findings.
 */
export async function layoutFindings(page, root) {
	return page.evaluate(({ root, labels }) => {
		const vw = document.documentElement.clientWidth
		const out = []
		const de = document.documentElement
		if (de.scrollWidth > vw + 1) out.push(`document scrolls sideways (${de.scrollWidth} > ${vw})`)
		const top = document.querySelector(root)
		if (!top) return [`no ${root}`]
		const name = (el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '')
		const visible = (el, r) => {
			if (r.width <= 1 || r.height <= 1) return false
			const cs = getComputedStyle(el)
			return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) !== 0
		}
		const scrollsSideways = (el) => {
			const ox = getComputedStyle(el).overflowX
			return (ox === 'auto' || ox === 'scroll') && el.scrollWidth > el.clientWidth + 1
		}
		for (let a = top; a && a !== document.documentElement; a = a.parentElement) {
			if (scrollsSideways(a)) out.push(`${name(a)} scrolls sideways (${a.scrollWidth} > ${a.clientWidth})`)
		}
		const clipped = (el) => {
			for (let a = el.parentElement; a && a !== top.parentElement; a = a.parentElement) {
				const cs = getComputedStyle(a)
				if (['hidden', 'clip'].includes(cs.overflowX)) {
					const ar = a.getBoundingClientRect()
					if (ar.left >= -1 && ar.right <= vw + 1) return true
				}
				if (cs.position === 'fixed') break
			}
			return false
		}
		for (const el of top.querySelectorAll('*')) {
			if (out.length >= 8) break
			if (el.closest('svg') && el.tagName.toLowerCase() !== 'svg') continue
			const r = el.getBoundingClientRect()
			if (!visible(el, r)) continue
			if (scrollsSideways(el)) out.push(`${name(el)} scrolls sideways (${el.scrollWidth} > ${el.clientWidth})`)
			if ((r.right > vw + 1 || r.left < -1) && !clipped(el)) out.push(`${name(el)} at ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}×${Math.round(r.height)}`)
		}
		// Fixed labels (chips, badges, percentages, buttons, step titles) may wrap between words but never inside
		// one ("Gewin|ner"): a line change after a character that is no space or hyphen is a finding.
		for (const el of top.querySelectorAll(labels)) {
			if (out.length >= 8) break
			if (!visible(el, el.getBoundingClientRect())) continue
			const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
			let prevTop = null
			let prevChar = ''
			for (let node = walker.nextNode(); node; node = walker.nextNode()) {
				const text = node.textContent
				for (let i = 0; i < text.length; i++) {
					if (/\s/.test(text[i])) { prevChar = ' '; continue }
					const range = document.createRange()
					range.setStart(node, i)
					range.setEnd(node, i + 1)
					const rect = range.getClientRects()[0]
					if (!rect) continue
					if (prevTop !== null && rect.top > prevTop + 2 && !/[\s\-–/]/.test(prevChar)) {
						out.push(`${name(el)} "${el.textContent.trim().slice(0, 30)}" breaks inside a word`)
						break
					}
					prevTop = rect.top
					prevChar = text[i]
				}
			}
		}
		return out
	}, { root, labels: LABELS })
}

// The fixed labels whose words must stay whole (see layoutFindings)
const LABELS_LIST = ['.sv-chip', '.sv-win-badge', '.sv-br-pct', '.sv-btn', '.sv-seg button', '.sv-pv-seg__item', '.sv-step__title', '.sv-admin__status']
const LABELS = LABELS_LIST.join(', ')

let shot = 0
export async function expectLayout(page, root, what) {
	if (process.env.HIMITSU_E2E_SHOTS === '1') {
		await sleep(300)
		mkdirSync(join(OUT, 'shots'), { recursive: true })
		await page.screenshot({ path: join(OUT, 'shots', `${String(++shot).padStart(3, '0')}-${page.e2eLabel}-${what.replace(/[^\w-]+/g, '_')}.png`) })
	}
	// transitions (modal opening, step change) settle within a second; real overflow stays and is reported
	let f = []
	const end = Date.now() + 2000
	for (;;) {
		f = await layoutFindings(page, root)
		if (f.length === 0 || Date.now() > end) break
		await sleep(200)
	}
	expect(f.length === 0, `${page.e2eLabel} ${what}: runs past the screen or breaks a label inside a word`, f)
	const small = await targetFindings(page, root)
	expect(small.length === 0, `${page.e2eLabel} ${what}: a control is smaller than 44 px`, small)
}

/*
 * Touch targets: every visible control of Himitsu inside `root` is at least 44 px high, a square one (icon button,
 * wizard step, a dialog's X) also 44 px wide, on every device (Nextcloud's own button rule of 34 px must not win).
 * The rows and chip crosses of the group and people pickers count too, not the arrow of their field (the whole field
 * opens the list). Returns findings
 * "<control> <w>×<h>".
 */
const TARGETS = ['.sv-btn', '.sv-iconbtn', '.sv-seg button', '.sv-step', '.sv-range', '.sv-export', '.sv-input', '.sv-opt', '.sv-mode-card',
	'.sv-collapse__summary', '.sv-vote-card', '.sv-touch .vs__dropdown-toggle', '.sv-touch .vs__deselect', '.vs__dropdown-option', '.sv-touch .checkbox-radio-switch__content', '.modal-container__close'].join(', ')
export async function targetFindings(page, root) {
	return page.evaluate(({ root, targets }) => {
		const top = document.querySelector(root)
		if (!top) return [`no ${root}`]
		const out = []
		for (const el of top.querySelectorAll(targets)) {
			const r = el.getBoundingClientRect()
			const cs = getComputedStyle(el)
			if (r.width <= 1 || r.height <= 1 || cs.visibility === 'hidden' || cs.display === 'none') continue
			const square = el.matches('.sv-iconbtn, .sv-step, .modal-container__close, .vs__deselect')
			if (r.height < 43.5 || (square && r.width < 43.5)) {
				const label = (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 30)
				out.push(`${el.tagName.toLowerCase()}.${el.classList[0] || ''} "${label}" ${Math.round(r.width)}×${Math.round(r.height)}`)
			}
		}
		return out
	}, { root, targets: TARGETS })
}

/** Relative luminance of the first opaque background behind `selector` (body as the last resort). */
export async function backgroundLuminance(page, selector) {
	return page.evaluate((selector) => {
		let el = document.querySelector(selector) || document.body
		for (; el; el = el.parentElement) {
			const m = getComputedStyle(el).backgroundColor.match(/rgba?\(([^)]+)\)/)
			if (!m) continue
			const [r, g, b, a = 1] = m[1].split(',').map((x) => Number(x.trim()))
			if (a < 0.5) continue
			const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }
			return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
		}
		return 1
	}, selector)
}

export async function expectScheme(page, selector, scheme, what) {
	const l = await backgroundLuminance(page, selector)
	if (scheme === 'dark') expect(l < 0.2, `${page.e2eLabel} ${what}: background not dark`, l.toFixed(3))
	else expect(l > 0.8, `${page.e2eLabel} ${what}: background not light`, l.toFixed(3))
}

/** Rows of a CSV with ";" as the separator and "…" quoting (the result export); a BOM is dropped. */
export function csvRows(text) {
	const rows = []
	let row = []
	let cell = ''
	let quoted = false
	const s = text.replace(/^﻿/, '')
	for (let i = 0; i < s.length; i++) {
		const c = s[i]
		if (quoted) {
			if (c === '"' && s[i + 1] === '"') { cell += '"'; i++ } else if (c === '"') quoted = false
			else cell += c
		} else if (c === '"') quoted = true
		else if (c === ';') { row.push(cell); cell = '' } else if (c === '\n' || c === '\r') {
			if (c === '\r' && s[i + 1] === '\n') i++
			row.push(cell); rows.push(row); row = []; cell = ''
		} else cell += c
	}
	if (cell !== '' || row.length) { row.push(cell); rows.push(row) }
	return rows
}

/** Reads a Playwright download into a Buffer. */
export async function downloadBytes(download) {
	const stream = await download.createReadStream()
	const chunks = []
	for await (const c of stream) chunks.push(c)
	return Buffer.concat(chunks)
}
