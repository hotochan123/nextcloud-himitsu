// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Opens every page of factory.json "abnahme.pages" (resolved by the seed) in its role and checks that the data set
// is there: no error page, the plan's text visible, and how much taller than the window the page's longest
// scroll area is. Runs inside the Playwright container (dev/abnahme/pages-check.sh), never on the host. It only
// looks: it votes, closes and saves nothing, so the figures of the seed stay as they are.
// One line per page: ok|FAIL <page>: <scroll height>/<window height> <note>; last line PAGES <ok>/<all>.
// A shot of each page goes to $ABNAHME_OUT.

import fs from 'node:fs'
import { GROUPS, OWNERS, POLLS, RANKED15 } from './data.mjs'

const { chromium } = await import(process.env.ABNAHME_PW)
const URL_BASE = process.env.ABNAHME_URL
const PASS = process.env.ABNAHME_PASS
const ADMIN_PASS = process.env.ABNAHME_ADMIN_PASS
const OUT = process.env.ABNAHME_OUT || '/tmp'
const { pages } = JSON.parse(fs.readFileSync(process.env.ABNAHME_PAGES, 'utf8'))

const LAPTOP = { viewport: { width: 1366, height: 768 } }
const title = (key) => POLLS.find((p) => p.key === key).title.slice(0, 50)
// The list shows the first open polls and folds the rest behind "Show more" (newest first): any open title will do.
const anyOpen = new RegExp(POLLS.filter((p) => p.status === 'open').map((p) => p.title.slice(0, 40).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'))

// What each page must show (a text of the plan), who opens it, and whether it has to be longer than the window.
const PLAN = {
	liste: { user: 'alice', text: [anyOpen], tall: true },
	rang: { user: 'alice', text: [title('rang'), RANKED15[14].slice(0, 50)], tall: true },
	widerstand: { user: 'alice', text: [title('widerstand')], tall: true },
	konsent: { user: 'alice', text: [title('konsent')], tall: true },
	mehrfach: { user: 'alice', text: [title('mehrfach')], tall: true },
	abgestimmt: { user: 'alice', text: [title('abgestimmt'), /You have already voted\.|(Du hast|Sie haben) bereits abgestimmt\./] },
	eigene: { user: 'alice', text: [title('eigene')], tall: true },
	'ergebnis-rang': { user: 'alice', text: [title('ergebnis-rang')], tall: true },
	'ergebnis-widerstand': { user: 'alice', text: [title('ergebnis-widerstand')], tall: true },
	'ergebnis-konsent': { user: 'alice', text: [title('ergebnis-konsent')], tall: true },
	zweidrittel: { user: 'alice', text: [title('zweidrittel')] },
	hex: { user: OWNERS[0], text: [anyOpen], tall: true },
	'ohne-zugriff': { user: 'carol', text: [/No access to Himitsu|Kein Zugriff auf Himitsu/] },
	admin: { user: 'admin', text: [GROUPS[0].name], tall: true },
}

async function login(browser, user) {
	const ctx = await browser.newContext({ ...LAPTOP, locale: 'de-DE' })
	const page = await ctx.newPage()
	await page.goto(URL_BASE + '/index.php/login')
	await page.locator('#user').fill(user)
	await page.locator('#password').fill(user === 'admin' ? ADMIN_PASS : PASS)
	await page.locator('#password').press('Enter')
	await page.waitForURL((u) => !u.pathname.includes('/login'), { timeout: 30000 })
	const state = await ctx.storageState()
	await ctx.close()
	return state
}

/** The tallest scroll area of the page (the document or a box with overflow auto/scroll), and the window height. */
function measure() {
	let best = { h: document.scrollingElement.scrollHeight, name: 'document' }
	for (const el of document.querySelectorAll('*')) {
		const s = getComputedStyle(el)
		if (!/(auto|scroll)/.test(s.overflowY) || el.clientHeight < 100) continue
		if (el.scrollHeight > el.clientHeight + 4 && el.scrollHeight > best.h) best = { h: el.scrollHeight, name: el.tagName.toLowerCase() + (el.id ? '#' + el.id : el.classList[0] ? '.' + el.classList[0] : '') }
	}
	return { ...best, win: window.innerHeight }
}

const browser = await chromium.launch()
const states = {}
let ok = 0
let all = 0
for (const p of pages) {
	all++
	const plan = PLAN[p.id]
	if (!plan) { console.log(`FAIL ${p.id}: no plan in pages-check.mjs`); continue }
	if (!states[plan.user]) states[plan.user] = await login(browser, plan.user)
	const ctx = await browser.newContext({ ...LAPTOP, locale: 'de-DE', storageState: states[plan.user] })
	const page = await ctx.newPage()
	const problems = []
	const errors = []
	page.on('pageerror', (e) => errors.push(e.message.split('\n')[0]))
	page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 160)) })
	try {
		const res = await page.goto(URL_BASE + p.path, { waitUntil: 'load', timeout: 30000 })
		if (!res || res.status() >= 400) problems.push('HTTP ' + (res && res.status()))
		await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {})
		if (page.url().includes('/login')) problems.push('login page')
		for (const t of plan.text) {
			const loc = page.getByText(t, { exact: false }).locator('visible=true').first()
			await loc.waitFor({ state: 'visible', timeout: 15000 }).catch(() => problems.push('text missing: ' + String(t).slice(0, 40)))
		}
		const body = await page.locator('body').innerText()
		if (/Internal Server Error|Interner Serverfehler|Poll not found|Abstimmung nicht gefunden|Page not found|Seite nicht gefunden/i.test(body)) problems.push('error page')
		if (errors.length) problems.push('console: ' + errors.slice(0, 2).join(' | '))
		const m = await page.evaluate(measure)
		if (plan.tall && m.h <= m.win) problems.push('not longer than the window')
		await page.screenshot({ path: `${OUT}/${p.id}.png` })
		const line = `${p.id} (${plan.user.slice(0, 8)}): ${m.h}/${m.win} px (${m.name})`
		if (problems.length) console.log(`FAIL ${line} ${problems.join('; ')}`)
		else { ok++; console.log(`ok ${line}`) }
	} catch (err) {
		console.log(`FAIL ${p.id}: ${err.message.split('\n')[0]}`)
	}
	await ctx.close()
}
await browser.close()
console.log(`PAGES ${ok}/${all}`)
process.exit(ok === all ? 0 : 1)
