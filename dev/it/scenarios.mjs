// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// API scenarios of the Himitsu integration run (dev/it/run.sh starts the Nextcloud and passes its
// address, the passwords and the container name in the environment). Each check prints one line; the
// end is "==== <ok> ok / <failed> fehlgeschlagen ====" followed by " - <label>" per failure.
import http from 'node:http'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const BASE = process.env.HIMITSU_IT_URL
const MAIL = process.env.HIMITSU_IT_MAIL
const CONTAINER = process.env.HIMITSU_IT_CONTAINER
const PASS = process.env.HIMITSU_IT_PASS
const ADMIN_PASS = process.env.HIMITSU_IT_ADMIN_PASS
const USERS = (process.env.HIMITSU_IT_USERS || '').split(/\s+/).filter(Boolean)
if (!BASE || !MAIL || !CONTAINER || !PASS || !ADMIN_PASS || USERS.length === 0) {
	console.error('Error: HIMITSU_IT_URL, HIMITSU_IT_MAIL, HIMITSU_IT_CONTAINER, HIMITSU_IT_PASS, HIMITSU_IT_ADMIN_PASS and HIMITSU_IT_USERS are required')
	process.exit(2)
}
const API = '/index.php/apps/himitsu/api/1.0'

let ok = 0
const failed = []
function check(label, cond, detail = '') {
	if (cond) {
		ok++
		console.log(`ok   ${label}`)
	} else {
		failed.push(label)
		console.log(`FAIL ${label}${detail ? ` (${detail})` : ''}`)
	}
}

// node:http instead of fetch: fetch (undici) overwrites the Host header, and Nextcloud only trusts
// "localhost" (trusted_domains of the throwaway instance).
function request(base, method, path, { user, body, headers = {} } = {}) {
	const url = new URL(path, base)
	const payload = body === undefined ? undefined : JSON.stringify(body)
	const h = { Host: url.hostname === new URL(BASE).hostname ? 'localhost' : url.host, 'OCS-APIRequest': 'true', Accept: 'application/json', ...headers }
	if (user) {
		h.Authorization = 'Basic ' + Buffer.from(`${user}:${user === 'admin' ? ADMIN_PASS : PASS}`).toString('base64')
	}
	if (payload !== undefined) {
		h['Content-Type'] = 'application/json'
		h['Content-Length'] = Buffer.byteLength(payload)
	}
	return new Promise((resolve, reject) => {
		const req = http.request(url, { method, headers: h }, (res) => {
			const chunks = []
			res.on('data', (c) => chunks.push(c))
			res.on('end', () => {
				const text = Buffer.concat(chunks).toString('utf8')
				let data = null
				try { data = JSON.parse(text) } catch { /* CSV or HTML */ }
				resolve({ status: res.statusCode, headers: res.headers, text, data })
			})
		})
		req.on('error', reject)
		req.setTimeout(60000, () => req.destroy(new Error(`timeout ${method} ${path}`)))
		if (payload !== undefined) req.write(payload)
		req.end()
	})
}
const api = (method, path, user, body) => request(BASE, method, API + path, { user, body })
const occ = (...args) => execFileSync('docker', ['exec', '-u', 'www-data', CONTAINER, 'php', 'occ', ...args], { encoding: 'utf8' })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function createPoll(user, extra = {}) {
	return api('POST', '/polls', user, {
		title: 'IT poll',
		description: '',
		mode: 'simple_majority',
		sourceType: 'group',
		sourceId: 'team',
		options: ['Apfel', 'Birne'],
		...extra,
	})
}
async function options(id, user = 'owner') {
	return (await api('GET', `/polls/${id}`, user)).data.options.map((o) => o.id)
}
async function notificationsFor(user, pollId) {
	const r = await request(BASE, 'GET', '/ocs/v2.php/apps/notifications/api/v2/notifications?format=json', { user })
	const list = r.data?.ocs?.data ?? []
	return list.filter((n) => n.app === 'himitsu' && n.object_type === 'poll' && n.object_id === String(pollId))
}
async function mails() {
	const r = await request(MAIL, 'GET', '/api/v1/messages?limit=500')
	return r.data?.messages ?? []
}

// accepted votes that are still in the database (deleted polls drop theirs)
let storedVotes = 0

async function main() {
	// voter1 uses Nextcloud in German, everyone else in English (default_language en)
	occ('user:setting', 'voter1', 'core', 'lang', 'de')

	// 1. create and see
	const p1 = await createPoll('owner', { title: 'IT Hauptabstimmung' })
	check('create: owner creates a poll for group team (201)', p1.status === 201, `HTTP ${p1.status}`)
	const id1 = p1.data?.id
	const list1 = await api('GET', '/polls', 'voter1')
	check('create: voter1 sees the poll in the list', list1.status === 200 && list1.data.some((p) => p.id === id1))
	const show1 = await api('GET', `/polls/${id1}`, 'voter1')
	check('create: voter1 opens the poll (200, eligible, not owner)', show1.status === 200 && show1.data.isEligible === true && show1.data.isOwner === false)
	check('create: poll has its two options', show1.data?.options?.length === 2)
	const [optA, optB] = await options(id1)

	// 2. results hidden until own vote or closing
	let r = await api('GET', `/polls/${id1}/results`, 'voter1')
	check('results: hidden from voter1 before own vote (403)', r.status === 403, `HTTP ${r.status}`)
	r = await api('GET', `/polls/${id1}/results`, 'owner')
	check('results: hidden from owner without own vote (403)', r.status === 403, `HTTP ${r.status}`)
	r = await api('POST', `/polls/${id1}/vote`, 'voter1', { payload: { optionId: optA } })
	check('vote: voter1 votes (200)', r.status === 200, `HTTP ${r.status}`)
	if (r.status === 200) storedVotes++
	r = await api('GET', `/polls/${id1}/results`, 'voter1')
	check('results: visible to voter1 after own vote (200)', r.status === 200, `HTTP ${r.status}`)
	check('results: count shows the one vote', r.data?.turnout?.voted === 1 && r.data?.turnout?.eligible === 3, JSON.stringify(r.data?.turnout))
	r = await api('GET', `/polls/${id1}/results`, 'voter2')
	check('results: still hidden from voter2 who has not voted (403)', r.status === 403, `HTTP ${r.status}`)
	r = await api('GET', `/polls/${id1}/results/export`, 'voter2')
	check('export: refused before closing and own vote (403)', r.status === 403, `HTTP ${r.status}`)

	// 3. a second vote is refused
	r = await api('POST', `/polls/${id1}/vote`, 'voter1', { payload: { optionId: optB } })
	check('vote: second vote of voter1 refused (403)', r.status === 403, `HTTP ${r.status}`)
	check('language: the refusal speaks German to voter1', r.data?.error === 'Es wurde bereits abgestimmt', JSON.stringify(r.data))
	r = await createPoll('owner', { title: '  ' })
	check('language: an empty title is refused in English for owner (400)', r.status === 400 && r.data?.error === 'The title must not be empty', `HTTP ${r.status} ${JSON.stringify(r.data)}`)
	r = await createPoll('voter1', { title: '  ' })
	check('language: an empty title is refused in German for voter1 (400)', r.status === 400 && r.data?.error === 'Titel darf nicht leer sein', `HTTP ${r.status} ${JSON.stringify(r.data)}`)
	r = await api('GET', `/polls/${id1}/results`, 'voter1')
	check('vote: second vote not counted', r.data?.turnout?.voted === 1)
	r = await api('POST', `/polls/${id1}/vote`, 'owner', { payload: { optionId: optB } })
	check('vote: owner votes (200)', r.status === 200, `HTTP ${r.status}`)
	if (r.status === 200) storedVotes++

	// hidden results: not even after the own vote
	const ph = await createPoll('owner', { title: 'IT verdeckt', hideResults: true })
	check('hidden: poll with hideResults created (201)', ph.status === 201, `HTTP ${ph.status}`)
	const idh = ph.data?.id
	r = await api('POST', `/polls/${idh}/vote`, 'voter1', { payload: { optionId: (await options(idh))[0] } })
	check('hidden: voter1 votes (200)', r.status === 200, `HTTP ${r.status}`)
	if (r.status === 200) storedVotes++
	r = await api('GET', `/polls/${idh}/results`, 'voter1')
	check('hidden: results refused after own vote while open (403)', r.status === 403, `HTTP ${r.status}`)

	// 4. close by the creator
	r = await api('POST', `/polls/${id1}/close`, 'voter1')
	check('close: voter1 may not close (403)', r.status === 403, `HTTP ${r.status}`)
	r = await api('POST', `/polls/${id1}/close`, 'owner')
	check('close: owner closes (200, status closed)', r.status === 200 && r.data?.status === 'closed', `HTTP ${r.status} ${r.data?.status}`)
	r = await api('POST', `/polls/${id1}/vote`, 'voter2', { payload: { optionId: optA } })
	check('close: vote after closing refused (403)', r.status === 403, `HTTP ${r.status}`)
	r = await api('GET', `/polls/${id1}/results`, 'voter2')
	check('close: results visible to voter2 after closing (200)', r.status === 200, `HTTP ${r.status}`)
	check('close: result counts both votes', r.data?.turnout?.voted === 2, JSON.stringify(r.data?.turnout))
	r = await api('POST', `/polls/${idh}/close`, 'owner')
	r = await api('GET', `/polls/${idh}/results`, 'voter1')
	check('hidden: results visible after closing (200)', r.status === 200, `HTTP ${r.status}`)

	// 6. CSV export
	r = await api('GET', `/polls/${id1}/results/export`, 'voter1')
	check('export: CSV for voter1 after closing (200, text/csv)', r.status === 200 && /^text\/csv/.test(r.headers['content-type'] || ''), `HTTP ${r.status} ${r.headers['content-type']}`)
	const lines = r.text.replace(/^﻿/, '').split(/\r\n/)
	check('export: CSV has header and one row per option', lines.includes('Option;Stimmen') && lines.includes('Apfel;1') && lines.includes('Birne;1'), lines.join(' | '))
	check('language: voter1 (de) gets German headers and file name', lines[0] === 'Titel;IT Hauptabstimmung' && /abstimmung-\d+\.csv/.test(r.headers['content-disposition'] || ''), `${lines[0]} ${r.headers['content-disposition']}`)
	r = await api('GET', `/polls/${id1}/results/export`, 'voter2')
	const linesEn = r.text.replace(/^\uFEFF/, '').split(/\r\n/)
	check('language: voter2 (en) gets English headers and file name', r.status === 200 && linesEn[0] === 'Title;IT Hauptabstimmung' && linesEn.includes('Option;Votes') && /poll-\d+\.csv/.test(r.headers['content-disposition'] || ''), `${linesEn.join(' | ')} ${r.headers['content-disposition']}`)
	check('export: CSV names no user', !USERS.some((u) => r.text.includes(u)) && !r.text.includes('@example.test'))

	// 5. close by the background job at the deadline
	const pd = await createPoll('owner', { title: 'IT Frist', closesAt: Math.floor(Date.now() / 1000) + 5 })
	check('deadline: poll with a deadline in 5 s created (201)', pd.status === 201, `HTTP ${pd.status}`)
	const idd = pd.data?.id
	r = await api('POST', `/polls/${idd}/vote`, 'voter2', { payload: { optionId: (await options(idd))[1] } })
	if (r.status === 200) storedVotes++
	await sleep(7000)
	let jobId = null
	try {
		const jobs = JSON.parse(occ('background-job:list', '--class=OCA\\Himitsu\\BackgroundJob\\CloseExpiredPollsJob', '--output=json'))
		jobId = jobs[0]?.id ?? null
	} catch (e) {
		console.log(`background-job:list failed: ${e.message.split('\n')[0]}`)
	}
	check('deadline: CloseExpiredPollsJob is registered', jobId !== null)
	if (jobId !== null) {
		try {
			occ('background-job:execute', String(jobId), '--force-execute')
		} catch (e) {
			console.log(`background-job:execute failed: ${e.message.split('\n')[0]}`)
		}
	}
	r = await api('GET', `/polls/${idd}`, 'voter1')
	check('deadline: background job closed the poll', r.data?.status === 'closed', `status ${r.data?.status}`)
	check('deadline: voter1 has the "results available" notification', (await notificationsFor('voter1', idd)).length === 1)
	r = await api('GET', `/polls/${idd}/results`, 'voter1')
	check('deadline: results visible to voter1 after the deadline (200)', r.status === 200, `HTTP ${r.status}`)

	// 8. outsider
	const po = await createPoll('owner', { title: 'IT offen' })
	const ido = po.data?.id
	const optO = (await options(ido))[0]
	r = await api('GET', '/polls', 'outsider')
	check('outsider: list does not show team polls', r.status === 200 && !r.data.some((p) => [id1, idh, idd, ido].includes(p.id)))
	r = await api('GET', `/polls/${ido}`, 'outsider')
	check('outsider: show refused (404)', r.status === 404, `HTTP ${r.status}`)
	r = await api('POST', `/polls/${ido}/vote`, 'outsider', { payload: { optionId: optO } })
	check('outsider: vote refused (403)', r.status === 403, `HTTP ${r.status}`)
	r = await api('GET', `/polls/${id1}/results`, 'outsider')
	check('outsider: results of a closed poll refused (403)', r.status === 403, `HTTP ${r.status}`)
	r = await api('GET', `/polls/${id1}/results/export`, 'outsider')
	check('outsider: export refused (403)', r.status === 403, `HTTP ${r.status}`)
	r = await api('POST', `/polls/${ido}/close`, 'outsider')
	check('outsider: close refused (403)', r.status === 403, `HTTP ${r.status}`)
	r = await api('DELETE', `/polls/${ido}`, 'outsider')
	check('outsider: delete refused (403)', r.status === 403, `HTTP ${r.status}`)
	r = await api('GET', `/polls/${ido}`, 'owner')
	check('outsider: poll still open after the refused requests', r.data?.status === 'open')

	// 7. delete with result mail and notification
	await request(MAIL, 'DELETE', '/api/v1/messages')
	r = await api('DELETE', `/polls/${id1}`, 'voter1')
	check('delete: voter1 may not delete (403)', r.status === 403, `HTTP ${r.status}`)
	check('delete: a refused delete sends no mail', (await mails()).length === 0)
	r = await api('DELETE', `/polls/${id1}`, 'owner')
	check('delete: owner deletes the closed poll with votes (200)', r.status === 200, `HTTP ${r.status}`)
	if (r.status === 200) storedVotes -= 2
	r = await api('GET', `/polls/${id1}`, 'owner')
	check('delete: poll is gone (404)', r.status === 404, `HTTP ${r.status}`)
	let got = []
	for (let i = 0; i < 20; i++) {
		got = (await mails()).filter((m) => (m.Snippet || '').includes('IT Hauptabstimmung'))
		if (got.length >= 3) break
		await sleep(500)
	}
	const to = got.map((m) => (m.To || []).map((t) => t.Address))
	check('delete: one result mail per eligible voter', got.length === 3
		&& ['owner', 'voter1', 'voter2'].every((u) => to.some((a) => a.length === 1 && a[0] === `${u}@example.test`)), JSON.stringify(to))
	check('delete: each mail has one recipient only, no Cc/Bcc', got.every((m) => (m.To || []).length === 1 && (m.Cc || []).length === 0 && (m.Bcc || []).length === 0))
	const subjectOf = (u) => got.find((m) => (m.To || []).some((t) => t.Address === `${u}@example.test`))?.Subject
	check('delete: voter1 (de) gets the German subject "Ergebnis: <title> (Abstimmung wurde gelöscht)"', subjectOf('voter1') === 'Ergebnis: IT Hauptabstimmung (Abstimmung wurde gelöscht)', JSON.stringify(subjectOf('voter1')))
	check('delete: owner and voter2 (en) get the English subject "Result: <title> (poll was deleted)"', ['owner', 'voter2'].every((u) => subjectOf(u) === 'Result: IT Hauptabstimmung (poll was deleted)'), got.map((m) => JSON.stringify(m.Subject)).join(','))
	check('delete: each mail carries the CSV attachment', got.every((m) => m.Attachments === 1), got.map((m) => m.Attachments).join(','))
	const n2 = await notificationsFor('voter2', id1)
	check('delete: voter2 has the result notification', n2.length >= 1)
	check('language: voter2 (en) reads the notification in English', n2.some((n) => n.subject === 'Result (poll deleted): IT Hauptabstimmung' && (n.message || '').includes('Full result including CSV by email.')), JSON.stringify(n2.map((n) => [n.subject, n.message])))
	const n1 = await notificationsFor('voter1', id1)
	check('language: voter1 (de) reads the notification in German', n1.some((n) => n.subject === 'Ergebnis (Abstimmung gelöscht): IT Hauptabstimmung' && (n.message || '').includes('Vollständiges Ergebnis samt CSV per E-Mail.')), JSON.stringify(n1.map((n) => [n.subject, n.message])))

	// 9. user without app access
	r = await api('POST', '/admin/settings', 'voter1', { restricted: true, groups: [], users: [] })
	check('access: non-admin may not change the access setting', r.status === 403 || r.status === 401, `HTTP ${r.status}`)
	r = await api('POST', '/admin/settings', 'admin', { restricted: true, groups: ['team', 'rl'], users: [] })
	check('access: admin restricts the app to team and rl (200)', r.status === 200, `HTTP ${r.status}`)
	const blocked = [
		['GET', '/polls'], ['POST', '/polls'], ['GET', '/sources'], ['GET', `/polls/${ido}`],
		['POST', `/polls/${ido}/vote`], ['GET', `/polls/${ido}/results`],
	]
	for (const [m, p] of blocked) {
		const body = m === 'POST' ? (p === '/polls' ? { title: 'x', description: '', mode: 'simple_majority', sourceType: 'group', sourceId: 'team2', options: ['a', 'b'] } : { payload: { optionId: optO } }) : undefined
		r = await api(m, p, 'blocked', body)
		check(`access: user without access refused on ${m} ${p.replace(/\d+/, '<id>')} (403)`, r.status === 403, `HTTP ${r.status}`)
	}
	r = await api('GET', `/polls/${ido}`, 'voter1')
	check('access: allowed user still opens the poll (200)', r.status === 200, `HTTP ${r.status}`)
	r = await api('POST', '/admin/settings', 'admin', { restricted: false, groups: [], users: [] })
	check('access: admin lifts the restriction (200)', r.status === 200, `HTTP ${r.status}`)

	// 10. rate limits (own user: the counters are per user and stay in Redis)
	const codes = []
	for (let i = 1; i <= 31; i++) {
		codes.push((await createPoll('ratelimit', { title: `IT Limit ${i}`, sourceId: 'rl' })).status)
	}
	check('rate limit: 30 creates within the hour accepted (201)', codes.slice(0, 30).every((c) => c === 201), codes.join(','))
	check('rate limit: the 31st create refused (429)', codes[30] === 429, `HTTP ${codes[30]}`)
	const lim = (await api('GET', '/polls', 'ratelimit')).data?.find((p) => p.title === 'IT Limit 1')
	const optL = lim ? (await options(lim.id, 'ratelimit'))[0] : 0
	const vcodes = []
	for (let i = 1; i <= 61; i++) {
		vcodes.push((await api('POST', `/polls/${lim?.id}/vote`, 'ratelimit', { payload: { optionId: optL } })).status)
	}
	if (vcodes[0] === 200) storedVotes++
	check('rate limit: first vote accepted (200)', vcodes[0] === 200, `HTTP ${vcodes[0]}`)
	check('rate limit: votes 2 to 60 refused as repeat votes (403)', vcodes.slice(1, 60).every((c) => c === 403), [...new Set(vcodes.slice(1, 60))].join(','))
	check('rate limit: the 61st vote request refused (429)', vcodes[60] === 429, `HTTP ${vcodes[60]}`)

	// 11. ballot secrecy in the database
	const script = readFileSync(fileURLToPath(new URL('./votes-check.php', import.meta.url)))
	let out = ''
	try {
		const emails = USERS.map((u) => `${u}@example.test`)
		out = execFileSync('docker', ['exec', '-i', '-u', 'www-data', '-w', '/var/www/html', CONTAINER, 'php', '--', String(storedVotes), ...USERS, 'admin', ...emails], { input: script, encoding: 'utf8' })
	} catch (e) {
		out = `${e.stdout || ''} ${e.message.split('\n')[0]}`
	}
	const line = out.split('\n').find((l) => l.startsWith('VOTES-CHECK')) || `no VOTES-CHECK line: ${out.trim().split('\n').pop()}`
	check('secrecy: himitsu_votes holds no user id (columns, values, row count)', line === 'VOTES-CHECK ok', line)
}

try {
	await main()
} catch (e) {
	console.log(`ABBRUCH ${e.stack || e}`)
	failed.push(`scenarios aborted: ${String(e.message || e).split('\n')[0]}`)
}
console.log(`==== ${ok} ok / ${failed.length} fehlgeschlagen ====`)
for (const f of failed) console.log(` - ${f}`)
process.exit(failed.length ? 1 : 0)
