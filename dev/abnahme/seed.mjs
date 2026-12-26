// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Loads the acceptance data set (dev/abnahme/data.mjs) into the RUNNING dev stack of one namespace. Called by
// dev/abnahme/seed.sh, which checks the namespace and hands over the stack's address and passwords in the
// environment (never on a command line). Talks to that stack only: HTTP to its 127.0.0.1:<port> and redis-cli in
// ncf-<ns>-redis.
//
// Everything goes the way a user's request goes: accounts and groups through Nextcloud's provisioning API (admin),
// polls, votes, closing and the access list through Himitsu's own API with Basic auth of the person who does it,
// so tallies and tokens are the server's own and no vote is tied to an account anywhere. Nextcloud's rate limits
// (create 30/h, vote 60/h per account) are met by clearing the limiter's state in the stack's own Redis and
// retrying a 429; no app setting changes except the access list the plan names.
//
// Idempotent: a poll is known by its owner and title; a missing one is created, missing votes are cast again ("A
// vote has already been cast" counts as done), a poll the plan has closed is closed if it is still open. Nothing
// is deleted (deleting a poll with a result mails it to every voter).
//
// Ends with the figures, counted on the server, and the pages of factory.json "abnahme.pages" with their
// placeholders {poll:<key>} resolved (also written to dev/abnahme/.state/<ns>-pages.json). Exit 0 done, 1 a step failed.

import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { ACCESS, ACCOUNTS, GROUPS, POLLS, ballot } from './data.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const START = Date.now()
const NS = process.env.ABNAHME_NS || ''
const URL_BASE = (process.env.ABNAHME_URL || '').replace(/\/+$/, '')
const PASS = process.env.ABNAHME_PASS || ''
const ADMIN_PASS = process.env.ABNAHME_ADMIN_PASS || ''
const REDIS = `ncf-${NS}-redis`
const APP = URL_BASE + '/index.php/apps/himitsu/api/1.0'
const OCS = URL_BASE + '/ocs/v2.php/cloud'
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const info = (msg) => console.error(`  · ${msg} (${Math.round((Date.now() - START) / 1000)} s)`)
class SeedError extends Error {}
const fail = (msg) => { throw new SeedError(msg) }

if (!/^[a-z][a-z0-9]{1,11}$/.test(NS) || NS === 'try' || !/^http:\/\/127\.0\.0\.1:\d+$/.test(URL_BASE) || !PASS || !ADMIN_PASS) {
	console.error('abnahme seed: start me through dev/abnahme/seed.sh <ns>')
	process.exit(2)
}

/** Nextcloud's limiter state in this stack's Redis. */
function limiterReset() {
	// line by line: the keys hold backslashes (OC\Security\…), which xargs would eat
	execFileSync('docker', ['exec', REDIS, 'sh', '-c', 'redis-cli --no-auth-warning --scan --pattern "$1" | while IFS= read -r k; do redis-cli --no-auth-warning del "$k" >/dev/null; done', '_', '*RateLimiting*'], { stdio: 'ignore' })
}

async function send(url, init) {
	for (let attempt = 0; ; attempt++) {
		let r
		try {
			r = await fetch(url, init)
		} catch (err) {
			if (attempt < 4) { await sleep(500 * (attempt + 1)); continue }
			throw err
		}
		const text = await r.text()
		let data = null
		try { data = JSON.parse(text) } catch { /* not JSON */ }
		if (r.status === 429 && attempt < 10) {
			limiterReset()
			await sleep(300)
			continue
		}
		return { status: r.status, data, text }
	}
}
// App passwords of this run: Nextcloud checks a login password with a slow hash on every request, an app password
// with a fast one, so thousands of votes take seconds instead of minutes. Removed again at the end of the run.
const TOKENS = new Map()
const auth = (user) => 'Basic ' + Buffer.from(`${user}:${TOKENS.get(user) || (user === 'admin' ? ADMIN_PASS : PASS)}`).toString('base64')
function headers(user, body) {
	return { Authorization: auth(user), 'OCS-APIRequest': 'true', Accept: 'application/json', 'Accept-Language': 'de-DE,de;q=0.9', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }
}
/** Himitsu's API as `user`; `ok` lists statuses besides 2xx that the caller handles. */
async function api(user, method, p, body, ok = []) {
	const r = await send(APP + p, { method, headers: headers(user, body), body: body === undefined ? undefined : JSON.stringify(body) })
	if ((r.status < 200 || r.status >= 300) && !ok.includes(r.status)) fail(`${user.slice(0, 8)} ${method} ${p} -> ${r.status} ${r.text.slice(0, 200)}`)
	return r
}
/** Provisioning API as admin; returns ocs.data, or null for a status in `ok`. */
async function ocs(method, p, body, ok = []) {
	const r = await send(`${OCS}${p}${p.includes('?') ? '&' : '?'}format=json`, { method, headers: headers('admin', body), body: body === undefined ? undefined : JSON.stringify(body) })
	const code = r.data?.ocs?.meta?.statuscode
	if (r.status === 200 && (code === 200 || code === 100)) return r.data.ocs.data
	if (ok.includes(code ?? r.status)) return null
	return fail(`admin ${method} ${p} -> ${r.status}/${code} ${r.text.slice(0, 200)}`)
}

async function pool(n, items, fn) {
	let next = 0
	await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
		while (next < items.length) {
			const i = next++
			await fn(items[i], i)
		}
	}))
}

// ── accounts and groups ──────────────────────────────────────────────────
async function accounts() {
	const have = new Set((await ocs('GET', '/groups?search=abn-&limit=100')).groups)
	for (const g of GROUPS) {
		if (!have.has(g.id)) await ocs('POST', '/groups', { groupid: g.id, displayname: g.name })
		else await ocs('PUT', `/groups/${g.id}`, { key: 'displayname', value: g.name })
	}
	const groupsOf = new Map()
	for (const g of GROUPS) {
		const members = g.members === 'all' ? ['alice', 'bob', ...ACCOUNTS.map((a) => a.id)] : g.members
		for (const m of members) groupsOf.set(m, [...(groupsOf.get(m) || []), g.id])
	}
	// what is there already: display names, and the members of each group
	const existing = new Map()
	for (let offset = 0; ; offset += 500) {
		const users = (await ocs('GET', `/users/details?limit=500&offset=${offset}`)).users
		for (const [id, u] of Object.entries(users)) existing.set(id, u.displayname)
		if (Object.keys(users).length < 500) break
	}
	const members = new Map()
	for (const g of GROUPS) members.set(g.id, new Set((await ocs('GET', `/groups/${encodeURIComponent(g.id)}/users`)).users))
	const missingGroups = (uid) => (groupsOf.get(uid) || []).filter((g) => !members.get(g).has(uid))
	// a stack brought up again has a new password for alice: then the accounts of the data set get it too
	const probe = existing.has(ACCOUNTS[0].id) ? await send(`${OCS}/user?format=json`, { headers: headers(ACCOUNTS[0].id) }) : null
	const newPassword = probe?.status === 401
	let created = 0
	await pool(16, ACCOUNTS, async (a) => {
		if (newPassword && existing.has(a.id)) await ocs('PUT', `/users/${a.id}`, { key: 'password', value: PASS })
		if (!existing.has(a.id)) {
			await ocs('POST', '/users', { userid: a.id, password: PASS, displayName: a.name, groups: groupsOf.get(a.id) || [] })
			created++
			return
		}
		if (existing.get(a.id) !== a.name) await ocs('PUT', `/users/${a.id}`, { key: 'displayname', value: a.name })
		for (const g of missingGroups(a.id)) await ocs('POST', `/users/${a.id}/groups`, { groupid: g })
	})
	for (const u of ['alice', 'bob']) for (const g of missingGroups(u)) await ocs('POST', `/users/${u}/groups`, { groupid: g })
	info(`${ACCOUNTS.length} Konten mit Hex-ID (${created} neu), ${GROUPS.length} Gruppen`)
}

// ── polls ────────────────────────────────────────────────────────────────
/** Poll id and option ids (plan order) of each plan poll, creating the missing ones. */
async function polls() {
	const byOwner = new Map()
	for (const p of POLLS) byOwner.set(p.owner, [...(byOwner.get(p.owner) || []), p])
	const ids = {}
	let created = 0
	await pool(4, [...byOwner.keys()], async (owner) => {
		const mine = new Map((await api(owner, 'GET', '/polls')).data.filter((x) => x.isOwner).map((x) => [x.title, x]))
		for (const p of byOwner.get(owner)) {
			let poll = mine.get(p.title)
			if (!poll) {
				poll = (await api(owner, 'POST', '/polls', {
					title: p.title, description: p.description, mode: p.mode, options: p.options, voters: p.voters,
					thresholdPercent: p.thresholdPercent, maxSelections: p.maxSelections, quorumPercent: p.quorumPercent,
					closesAt: p.closesIn > 0 ? Math.floor(Date.now() / 1000) + p.closesIn : 0,
				})).data
				created++
			}
			const full = (await api(owner, 'GET', `/polls/${poll.id}`)).data
			const options = [...full.options].sort((a, b) => a.position - b.position).map((o) => o.id)
			if (options.length !== p.options.length) fail(`poll ${p.key}: ${options.length} options, the plan has ${p.options.length}`)
			ids[p.key] = { id: poll.id, status: full.status, options }
		}
	})
	info(`${POLLS.length} Abstimmungen (${created} neu)`)
	return ids
}

async function votes(ids) {
	const tasks = []
	for (const p of POLLS) {
		if (ids[p.key].status !== 'open') continue
		for (let n = 0; n < p.votes; n++) tasks.push({ p, uid: ACCOUNTS[p.voterFrom + n].id, n })
		if (p.alice) tasks.push({ p, uid: 'alice', n: -1 })
	}
	let cast = 0
	let had = 0
	await pool(16, tasks, async ({ p, uid, n }) => {
		const r = await api(uid, 'POST', `/polls/${ids[p.key].id}/vote`, { payload: ballot(p, ids[p.key].options, n) }, [403])
		if (r.status === 403) {
			if (!/already been cast|bereits abgestimmt/i.test(r.data?.error || '')) fail(`vote ${p.key} as ${uid.slice(0, 8)}: ${r.text.slice(0, 200)}`)
			had++
		} else cast++
	})
	info(`${cast} Stimmen abgegeben, ${had} waren schon da`)
	let closed = 0
	for (const p of POLLS) {
		if (p.status === 'closed' && ids[p.key].status === 'open') {
			await api(p.owner, 'POST', `/polls/${ids[p.key].id}/close`)
			ids[p.key].status = 'closed'
			closed++
		}
	}
	info(`${closed} Abstimmungen geschlossen`)
}

async function tokens(users) {
	await pool(16, users, async (u) => {
		const r = await send(URL_BASE + '/ocs/v2.php/core/getapppassword?format=json', { headers: headers(u) })
		const t = r.data?.ocs?.data?.apppassword
		if (r.status !== 200 || !t) fail(`app password of ${u.slice(0, 8)}: ${r.status} ${r.text.slice(0, 200)}`)
		TOKENS.set(u, t)
	})
	info(`${users.length} App-Passwörter für diesen Lauf`)
}
async function dropTokens() {
	await pool(16, [...TOKENS.keys()], async (u) => {
		await send(URL_BASE + '/ocs/v2.php/core/apppassword?format=json', { method: 'DELETE', headers: headers(u) })
		TOKENS.delete(u)
	})
}

async function access() {
	await api('admin', 'POST', '/admin/settings', ACCESS)
	info(`Zugriff beschränkt auf ${ACCESS.groups.length} Gruppen und ${ACCESS.users.length} Konten`)
}

// ── figures and pages ────────────────────────────────────────────────────
async function figures(ids) {
	const list = (await api('alice', 'GET', '/polls')).data
	const byStatus = {}
	const byMode = {}
	for (const x of list) {
		byStatus[x.status] = (byStatus[x.status] || 0) + 1
		byMode[x.mode] = byMode[x.mode] || { open: 0, closed: 0 }
		byMode[x.mode][x.status]++
	}
	const turnout = {}
	await pool(6, POLLS.filter((p) => p.status === 'closed'), async (p) => {
		turnout[p.key] = (await api(p.owner, 'GET', `/polls/${ids[p.key].id}/results`)).data.turnout.voted
	})
	const show = async (key) => (await api(POLLS.find((p) => p.key === key).owner, 'GET', `/polls/${ids[key].id}`)).data
	const rang = await show('rang')
	const widerstand = await show('widerstand')
	const eigene = await show('eigene')
	const users = (await ocs('GET', '/users?limit=500')).users
	const settings = (await api('admin', 'GET', '/admin/settings')).data
	const carol = await api('carol', 'GET', '/polls', undefined, [403])
	const votedCounts = Object.values(turnout)
	const allTitles = POLLS.map((p) => p.title)
	const f = {
		'Abstimmungen, die alice sieht': list.length,
		'davon je Status': Object.entries(byStatus).map(([s, n]) => `${s} ${n}`).join(', '),
		'je Modus (offen/abgeschlossen)': Object.entries(byMode).map(([m, c]) => `${m} ${c.open}/${c.closed}`).join(', '),
		'Abstimmungen im Datensatz': POLLS.length,
		'kürzester / längster Titel (Zeichen)': `${Math.min(...allTitles.map((t) => t.length))} / ${Math.max(...allTitles.map((t) => t.length))}`,
		'abgeschlossene: Stimmen je Abstimmung': `${votedCounts.length} Abstimmungen, min ${Math.min(...votedCounts)}, max ${Math.max(...votedCounts)}`,
		'offene Rangfolge: Optionen / längste (Zeichen)': `${rang.options.length} / ${Math.max(...rang.options.map((o) => o.text.length))}`,
		'offene Widerstandsabfrage: Optionen': widerstand.options.length,
		'eigene (alice): Wahlberechtigte einzeln': eigene.voters.length,
		'Konten mit 32-stelliger Hex-ID': users.filter((u) => /^[0-9a-f]{32}$/.test(u)).length,
		'Abstimmungen mit Hex-Besitzer': POLLS.filter((p) => /^[0-9a-f]{32}$/.test(p.owner)).length,
		'Admin: beschränkt / Gruppen / Konten': `${settings.restricted} / ${settings.allowedGroups.length} / ${settings.allowedUsers.length}`,
		'carol (ohne Zugriff): /polls': carol.status,
	}
	console.log('\nAbnahme-Datensatz Himitsu (Stack ' + NS + ')')
	for (const [k, v] of Object.entries(f)) console.log(`  ${k}: ${v}`)
	return f
}

function resolvePages(ids) {
	const conf = JSON.parse(fs.readFileSync(path.join(ROOT, 'factory.json'), 'utf8'))
	return (conf.abnahme?.pages || []).map((p) => ({ ...p, path: p.path.replace(/\{poll:([a-z0-9-]+)\}/g, (m, key) => String(ids[key]?.id ?? fail(`page ${p.id}: no poll ${key}`))) }))
}

async function main() {
	await accounts()
	await access()
	await tokens(['alice', 'carol', ...ACCOUNTS.map((a) => a.id)])
	let ids
	let f
	try {
		ids = await polls()
		await votes(ids)
		f = await figures(ids)
	} finally {
		await dropTokens()
	}
	const pages = resolvePages(ids)
	fs.mkdirSync(path.join(ROOT, 'dev', 'abnahme', '.state'), { recursive: true })
	fs.writeFileSync(path.join(ROOT, 'dev', 'abnahme', '.state', `${NS}-pages.json`), JSON.stringify({ figures: f, polls: Object.fromEntries(Object.entries(ids).map(([k, v]) => [k, v.id])), pages }, null, '\t') + '\n')
	console.log('\nSeiten (' + URL_BASE + '):')
	for (const p of pages) console.log(`  ${p.id}: ${p.path}`)
	console.log(`\nDauer: ${Math.round((Date.now() - START) / 1000)} s`)
}

main().catch((err) => {
	console.error('abnahme seed: ' + (err instanceof SeedError ? err.message : err.stack || err.message))
	process.exit(1)
})
