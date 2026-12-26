// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// API scenarios of the Himitsu integration run (dev/it/run.sh starts the Nextcloud and passes its
// address, the passwords and the container name in the environment). Each check prints one line; the
// end is "==== <ok> ok / <failed> fehlgeschlagen ====" followed by " - <label>" per failure.
import http from 'node:http'
import { execFileSync, spawn } from 'node:child_process'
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
/** An open poll: neither the results nor the CSV for this user, and the refusal holds no figures. */
async function expectNoInterim(what, id, user) {
	for (const path of ['/results', '/results/export']) {
		const r = await api('GET', `/polls/${id}${path}`, user)
		check(`${what}: ${path} of an open poll refused to ${user} (403, only the reason)`, r.status === 403 && Object.keys(r.data || {}).join() === 'error', `HTTP ${r.status} ${r.text.slice(0, 200)}`)
	}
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

/** Runs closed-facts.php in the container; returns its result line. */
function closedFacts(...args) {
	const input = readFileSync(fileURLToPath(new URL('./closed-facts.php', import.meta.url)))
	let out = ''
	try {
		out = execFileSync('docker', ['exec', '-i', '-u', 'www-data', '-w', '/var/www/html', CONTAINER, 'php', '--', ...args], { input, encoding: 'utf8' })
	} catch (e) {
		out = `${e.stdout || ''} ${e.message.split('\n')[0]}`
	}
	return out.split('\n').find((l) => l.startsWith('CLOSED-FACTS')) || out.trim()
}
/** Runs orphans.php in the container; returns the rest of its result line. */
function orphans(...args) {
	const input = readFileSync(fileURLToPath(new URL('./orphans.php', import.meta.url)))
	let out = ''
	try {
		out = execFileSync('docker', ['exec', '-i', '-u', 'www-data', '-w', '/var/www/html', CONTAINER, 'php', '--', ...args], { input, encoding: 'utf8' })
	} catch (e) {
		out = `${e.stdout || ''} ${e.message.split('\n')[0]}`
	}
	return out.split('\n').find((l) => l.startsWith('ORPHANS'))?.slice(8) ?? out.trim()
}
const near = (at) => Number.isInteger(at) && Math.abs(at - Date.now() / 1000) < 60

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

	// 2. nobody gets results of an open poll
	let r = await api('GET', `/polls/${id1}/results`, 'voter1')
	check('results: hidden from voter1 before own vote (403)', r.status === 403, `HTTP ${r.status}`)
	r = await api('GET', `/polls/${id1}/results`, 'owner')
	check('results: hidden from owner without own vote (403)', r.status === 403, `HTTP ${r.status}`)
	r = await api('POST', `/polls/${id1}/vote`, 'voter1', { payload: { optionId: optA } })
	check('vote: voter1 votes (200)', r.status === 200, `HTTP ${r.status}`)
	if (r.status === 200) storedVotes++
	for (const u of ['voter1', 'voter2', 'owner']) {
		await expectNoInterim('results', id1, u)
	}

	// 3. a second vote is refused
	r = await api('POST', `/polls/${id1}/vote`, 'voter1', { payload: { optionId: optB } })
	check('vote: second vote of voter1 refused (403), not marked as "no access"', r.status === 403 && !('x-himitsu-access' in r.headers), `HTTP ${r.status} ${r.headers['x-himitsu-access']}`)
	check('language: the refusal speaks German to voter1', r.data?.error === 'Es wurde bereits abgestimmt', JSON.stringify(r.data))
	r = await createPoll('owner', { title: '  ' })
	check('language: an empty title is refused in English for owner (400)', r.status === 400 && r.data?.error === 'The title must not be empty', `HTTP ${r.status} ${JSON.stringify(r.data)}`)
	r = await createPoll('voter1', { title: '  ' })
	check('language: an empty title is refused in German for voter1 (400)', r.status === 400 && r.data?.error === 'Titel darf nicht leer sein', `HTTP ${r.status} ${JSON.stringify(r.data)}`)
	r = await api('POST', `/polls/${id1}/vote`, 'owner', { payload: { optionId: optB } })
	check('vote: owner votes (200)', r.status === 200, `HTTP ${r.status}`)
	if (r.status === 200) storedVotes++
	await expectNoInterim('results: after everybody else voted', id1, 'owner')

	// an older client still sends the switch of earlier versions, "off": ignored, and no answer names it
	const ph = await createPoll('owner', { title: 'IT verdeckt', hideResults: false })
	check('hidden: poll with the old hideResults: false created (201)', ph.status === 201, `HTTP ${ph.status}`)
	const idh = ph.data?.id
	r = await api('POST', `/polls/${idh}/vote`, 'voter1', { payload: { optionId: (await options(idh))[0] } })
	check('hidden: voter1 votes (200)', r.status === 200, `HTTP ${r.status}`)
	if (r.status === 200) storedVotes++
	await expectNoInterim('hidden', idh, 'voter1')
	await expectNoInterim('hidden', idh, 'owner')
	const answers = [ph.data, (await api('GET', `/polls/${idh}`, 'owner')).data, ...((await api('GET', '/polls', 'owner')).data || [])]
	check('hidden: no answer of the API names hideResults', answers.length > 2 && !answers.some((p) => 'hideResults' in p), JSON.stringify(ph.data))

	// 4. close by the creator
	r = await api('POST', `/polls/${id1}/close`, 'voter1')
	check('close: voter1 may not close (403)', r.status === 403, `HTTP ${r.status}`)
	r = await api('POST', `/polls/${id1}/close`, 'owner')
	const closedAt1 = r.data?.closedAt
	check('close: owner closes (200, status closed)', r.status === 200 && r.data?.status === 'closed', `HTTP ${r.status} ${r.data?.status}`)
	r = await api('POST', `/polls/${id1}/vote`, 'voter2', { payload: { optionId: optA } })
	check('close: vote after closing refused (403)', r.status === 403, `HTTP ${r.status}`)
	r = await api('GET', `/polls/${id1}/results`, 'voter2')
	check('close: results visible to voter2 after closing (200)', r.status === 200, `HTTP ${r.status}`)
	check('close: result counts both votes', r.data?.turnout?.voted === 2, JSON.stringify(r.data?.turnout))
	// one vote each: a tie, no winner
	check('tie: 1 to 1 names no winner and passes nothing', r.data?.outcome === 'tie' && r.data?.winnerOptionId === null && r.data?.passed === false, JSON.stringify(r.data))
	r = await api('POST', `/polls/${idh}/close`, 'owner')
	r = await api('GET', `/polls/${idh}/results`, 'voter1')
	check('hidden: results visible after closing (200)', r.status === 200, `HTTP ${r.status}`)

	// 6. CSV export
	r = await api('GET', `/polls/${id1}/results/export`, 'voter1')
	check('export: CSV for voter1 after closing (200, text/csv)', r.status === 200 && /^text\/csv/.test(r.headers['content-type'] || ''), `HTTP ${r.status} ${r.headers['content-type']}`)
	const lines = r.text.replace(/^﻿/, '').split(/\r\n/)
	check('export: CSV has header and one row per option', lines.includes('Modus;Einfache Mehrheit') && lines.includes('Option;Stimmen;Anteil der Stimmen (%)') && lines.includes('Apfel;1;50') && lines.includes('Birne;1;50'), lines.join(' | '))
	check('language: voter1 (de) gets German headers and file name', lines[0] === 'Titel;IT Hauptabstimmung' && /abstimmung-\d+\.csv/.test(r.headers['content-disposition'] || ''), `${lines[0]} ${r.headers['content-disposition']}`)
	check('tie: the CSV says so in German for voter1', lines.includes('Ergebnis;Gleichstand zwischen „Apfel“ und „Birne“ – keine Entscheidung. Jede davon hat 1 von 2 abgegebenen Stimmen (50 %)'), lines.join(' | '))
	r = await api('GET', `/polls/${id1}/results/export`, 'voter2')
	const linesEn = r.text.replace(/^\uFEFF/, '').split(/\r\n/)
	check('language: voter2 (en) gets English headers and file name', r.status === 200 && linesEn[0] === 'Title;IT Hauptabstimmung' && linesEn.includes('Option;Votes;Share of votes (%)') && /poll-\d+\.csv/.test(r.headers['content-disposition'] || ''), `${linesEn.join(' | ')} ${r.headers['content-disposition']}`)
	check('tie: the CSV says so in English for voter2', linesEn.includes('Result;Tie between “Apfel” and “Birne” – no decision. Each has 1 of 2 votes cast (50 %)'), linesEn.join(' | '))
	check('export: CSV names no user', !USERS.some((u) => r.text.includes(u)) && !r.text.includes('@example.test'))

	// 5. close by the background job at the deadline
	const pd = await createPoll('owner', { title: 'IT Frist', closesAt: Math.floor(Date.now() / 1000) + 20 })
	check('deadline: poll with a deadline in 20 s created (201)', pd.status === 201, `HTTP ${pd.status}`)
	const idd = pd.data?.id
	// its creator (owner) is an eligible voter; the creator of this one is not, and hears of the end all the same
	const pc = await createPoll('owner', { title: 'IT Frist ohne Stimme', closesAt: pd.data?.closesAt, voters: ['voter1', 'voter2', 'outsider'].map((id) => ({ type: 'user', id })) })
	check('deadline: poll of a creator who is not a voter created (201)', pc.status === 201, `HTTP ${pc.status} ${JSON.stringify(pc.data)}`)
	r = await api('POST', `/polls/${idd}/vote`, 'voter2', { payload: { optionId: (await options(idd))[1] } })
	if (r.status === 200) storedVotes++
	r = await api('GET', `/polls/${idd}/results`, 'voter2')
	check('deadline: results refused before it (403)', r.status === 403, `HTTP ${r.status}`)
	await sleep(Math.max(0, pd.data?.closesAt * 1000 - Date.now()) + 1500)
	// the deadline has passed and the job has not run (nobody is notified yet): closed all the same
	const early = await notificationsFor('voter1', idd)
	check('deadline: the job has not run yet', !early.some((n) => /ergebnis/i.test(n.subject)), JSON.stringify(early.map((n) => n.subject)))
	r = await api('POST', `/polls/${idd}/vote`, 'voter1', { payload: { optionId: (await options(idd))[0] } })
	check('deadline: a vote after it is refused before the job ran (403)', r.status === 403 && r.data?.error === 'Abstimmung ist bereits geschlossen', `HTTP ${r.status} ${JSON.stringify(r.data)}`)
	r = await api('GET', `/polls/${idd}`, 'voter1')
	check('deadline: the poll is closed at its deadline before the job ran', r.data?.status === 'closed' && r.data?.closedAt === pd.data?.closesAt, `${r.data?.status} ${r.data?.closedAt}`)
	r = await api('GET', '/polls', 'voter1')
	check('deadline: so is it in the list', r.data?.find((p) => p.id === idd)?.status === 'closed')
	r = await api('GET', `/polls/${idd}/results`, 'voter1')
	check('deadline: results visible before the job ran, without the late vote', r.status === 200 && r.data?.turnout?.voted === 1 && r.data?.turnout?.eligible === 3, `HTTP ${r.status} ${JSON.stringify(r.data?.turnout)}`)
	r = await api('GET', `/polls/${idd}/results/export`, 'voter1')
	check('deadline: the CSV says closed before the job ran', r.status === 200 && /Status;Geschlossen am /.test(r.text), `HTTP ${r.status}`)
	// somebody joins before the job runs: the result shown keeps its number
	occ('group:adduser', 'team', 'outsider')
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
			for (let i = 0; i < 2; i++) occ('background-job:execute', String(jobId), '--force-execute')
		} catch (e) {
			console.log(`background-job:execute failed: ${e.message.split('\n')[0]}`)
		}
	}
	r = await api('GET', `/polls/${idd}`, 'voter1')
	check('deadline: still closed after the background job', r.data?.status === 'closed', `status ${r.data?.status}`)
	check('deadline: the poll closed at its deadline, not when the job ran', r.data?.closedAt === r.data?.closesAt && r.data?.closesAt > 0, `${r.data?.closedAt} ${r.data?.closesAt}`)
	check('deadline: voter1 has the "results available" notification, once', (await notificationsFor('voter1', idd)).filter((n) => /ergebnis/i.test(n.subject)).length === 1 && (await notificationsFor('voter1', idd)).length === 1)
	r = await api('GET', `/polls/${idd}/results`, 'voter1')
	check('deadline: results visible to voter1 after the job (200), against the number of voters shown before it', r.status === 200 && r.data?.turnout?.eligible === 3, `HTTP ${r.status} ${JSON.stringify(r.data?.turnout)}`)
	for (const [id, title, who] of [[idd, 'IT Frist', 'who votes too'], [pc.data?.id, 'IT Frist ohne Stimme', 'who is not a voter']]) {
		const got = await notificationsFor('owner', id)
		check(`deadline: the creator ${who} hears of the end once, with the link`, got.length === 1 && got[0].subject === 'Poll ended – result available: ' + title && got[0].link.endsWith('/apps/himitsu/poll/' + id), JSON.stringify(got.map((n) => [n.subject, n.link])))
	}
	occ('group:removeuser', 'team', 'outsider')

	// 5b. a closed poll keeps when it closed and how many eligible voters it had
	{
		occ('user:setting', 'voter1', 'core', 'timezone', 'Pacific/Kiritimati') // UTC+14
		const pf = await createPoll('voter2', { title: 'IT Fakten', closesAt: Math.floor(Date.now() / 1000) + 10 * 86400, quorumPercent: 66 })
		const idf = pf.data?.id
		check('closed: an open poll has no closing time', pf.status === 201 && pf.data?.closedAt === null, `HTTP ${pf.status} ${JSON.stringify(pf.data?.closedAt)}`)
		const [optF] = await options(idf, 'voter2')
		for (const u of ['voter1', 'voter2']) {
			r = await api('POST', `/polls/${idf}/vote`, u, { payload: { optionId: optF } })
			if (r.status === 200) storedVotes++
		}
		r = await api('POST', `/polls/${idf}/close`, 'voter2')
		const at = r.data?.closedAt
		check('closed: by hand 10 days before the deadline: the time is now, the deadline stays', r.status === 200 && near(at) && r.data?.closesAt === pf.data?.closesAt, `${at} ${r.data?.closesAt}`)
		r = await api('GET', '/polls', 'voter1')
		check('closed: the list has the same time', r.data?.find((p) => p.id === idf)?.closedAt === at)
		const facts = async (what, eligible, reached) => {
			const res = await api('GET', `/polls/${idf}/results`, 'voter2')
			check(`closed: ${what}: 2 of ${eligible}, ${reached ? 'reached' : 'not reached'}`, res.data?.turnout?.voted === 2 && res.data?.turnout?.eligible === eligible && res.data?.quorum?.reached === reached, JSON.stringify([res.data?.turnout, res.data?.quorum]))
		}
		const csv = async () => (await api('GET', `/polls/${idf}/results/export`, 'voter1')).text.split(/\r\n/)
		await facts('right after closing', 3, true)
		r = await api('GET', `/polls/${idf}/results`, 'voter2')
		check('turnout: closed and reached: passed', r.data?.outcome === 'passed' && r.data?.winnerOptionId === optF, JSON.stringify(r.data))
		occ('group:adduser', 'team', 'outsider')
		await facts('after somebody joined the group', 3, true)
		const day = new Date(at * 1000).toLocaleDateString('de-DE', { timeZone: 'Pacific/Kiritimati', day: 'numeric', month: 'numeric', year: 'numeric' })
		let c = await csv()
		check('closed: the CSV names the day in the reader\'s time zone and the kept number', c.includes(`Status;Geschlossen am ${day}`) && c.some((l) => l.startsWith('Beteiligung;2 von 3 ')), c.join(' | '))
		// each reader's region, as on the page: voter2 reads English with British dates
		occ('user:setting', 'voter2', 'core', 'locale', 'en_GB')
		const british = new Date(at * 1000).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'numeric', year: 'numeric' })
		c = (await api('GET', `/polls/${idf}/results/export`, 'voter2')).text.split(/\r\n/)
		check('closed: the CSV writes the day in the reader\'s region', c.includes(`Status;Closed on ${british}`), c.join(' | '))
		await sleep(1100)
		const told = async () => (await notificationsFor('voter1', idf)).map((x) => [x.notification_id, x.datetime])
		const once = await told()
		r = await api('POST', `/polls/${idf}/close`, 'voter2')
		check('closed: closing again changes nothing', r.status === 200 && r.data?.closedAt === at, `HTTP ${r.status} ${r.data?.closedAt}`)
		const after = await told()
		check('closed: closing again tells nobody again', once.length === 1 && JSON.stringify(after) === JSON.stringify(once), JSON.stringify([once, after]))
		await facts('after closing again', 3, true)
		occ('group:removeuser', 'team', 'outsider')
		occ('group:removeuser', 'team', 'owner')
		occ('group:removeuser', 'team', 'voter1')
		await facts('after two left the group', 3, true)
		occ('group:adduser', 'team', 'owner')
		occ('group:adduser', 'team', 'voter1')

		// closed before the app kept both: today's number, "closed" without a date
		const l = closedFacts('forget', String(idf))
		check('closed: the poll now looks like one closed by an older version', l === 'CLOSED-FACTS ok', l)
		occ('group:adduser', 'team', 'outsider')
		await facts('older poll after somebody joined', 4, false)
		r = await api('GET', `/polls/${idf}/results`, 'voter2')
		check('turnout: closed and missed: not valid, no winner, the votes stay', r.data?.outcome === 'not_valid' && r.data?.passed === false && r.data?.winnerOptionId === null && r.data?.leadingOptionIds?.length === 0 && r.data?.counts?.[0]?.count === 2, JSON.stringify(r.data))
		r = await api('GET', `/polls/${idf}`, 'voter2')
		c = await csv()
		check('turnout: the CSV says "not valid"', c.includes('Ergebnis;Nicht gültig – Mindestbeteiligung nicht erreicht. Keine Option hat gewonnen oder ist angenommen') && c.some((l) => l === 'Mindestbeteiligung;66 % – nicht erreicht'), c.join(' | '))
		check('closed: an older poll shows no date', r.data?.closedAt === null && c.includes('Status;Geschlossen'), `${r.data?.closedAt} ${c.join(' | ')}`)
		occ('group:removeuser', 'team', 'outsider')
	}

	// 5c. multiple choice: the share of the participants, not of all choices; the most chosen option is marked, a tie is not
	{
		const pm = await createPoll('voter2', { title: 'IT Mehrfachauswahl', mode: 'multiple_choice', options: ['Apfel', 'Birne', 'Kirsche'] })
		const idm = pm.data?.id
		const [a, b, k] = await options(idm, 'voter2')
		// a second poll with a shared first place
		const pg = await createPoll('voter2', { title: 'IT Geteilter Platz', mode: 'multiple_choice', options: ['Apfel', 'Birne', 'Kirsche'] })
		const idg = pg.data?.id
		const [ga, gb] = await options(idg, 'voter2')
		for (const [id, u, selected] of [[idm, 'voter1', [a, b]], [idm, 'voter2', [b, a]], [idm, 'owner', [b]], [idg, 'voter1', [ga, gb]], [idg, 'voter2', [gb, ga]]]) {
			r = await api('POST', `/polls/${id}/vote`, u, { payload: { selected } })
			if (r.status === 200) storedVotes++
		}
		for (const id of [idm, idg]) await api('POST', `/polls/${id}/close`, 'voter2')
		const shared = (await api('GET', `/polls/${idg}/results`, 'voter2')).data
		const tieCsv = (await api('GET', `/polls/${idg}/results/export`, 'voter2')).text
		r = await api('GET', `/polls/${idm}/results`, 'voter2')
		check('multiple choice: a shared first place marks none, one vote more marks the option', shared?.mostChosenOptionId === null && r.data?.mostChosenOptionId === b, JSON.stringify([shared, r.data]))
		check('multiple choice: the CSV names the options that share the most votes', tieCsv.includes('\r\nResult;Several options share the most votes: “Apfel” and “Birne”, each with 2 of 2 (100 %)\r\n'), tieCsv)
		const oneCsv = (await api('GET', `/polls/${idm}/results/export`, 'voter1')).text
		check('multiple choice: the CSV names the option with the most votes', oneCsv.includes('\r\nErgebnis;Meiste Stimmen: „Birne“ mit 3 von 3 (100 %)\r\n'), oneCsv)
		const got = (r.data?.counts || []).map((c) => [c.optionId, c.count, c.percent])
		check('multiple choice: shares of the 3 participants', JSON.stringify(got) === JSON.stringify([[b, 3, 100], [a, 2, 66.7], [k, 0, 0]]) && r.data?.totalRespondents === 3 && r.data?.outcome === null, JSON.stringify(r.data))
		const rows = async (u) => (await api('GET', `/polls/${idm}/results/export`, u)).text.trim().split(/\r\n/).slice(-4).join(' | ')
		const [de, en] = [await rows('voter1'), await rows('voter2')]
		check('multiple choice: the German CSV', de === 'Option;Stimmen;Teilnehmende;Anteil der Teilnehmenden (%);Meiste Stimmen | Birne;3;3;100;ja | Apfel;2;3;66,7;nein | Kirsche;0;3;0;nein', de)
		// the region decides about the decimal mark, not the language: the same reader with a German region
		occ('user:setting', 'voter2', 'core', 'locale', 'de_DE')
		const enDe = await rows('voter2')
		occ('user:setting', 'voter2', 'core', 'locale', 'en_GB')
		check('numbers: an English text for a German region has the decimal comma', enDe.includes('Apfel;2;3;66,7;no'), enDe)
		check('multiple choice: the English CSV', en === 'Option;Votes;Participants;Share of participants (%);Most votes | Birne;3;3;100;yes | Apfel;2;3;66.7;no | Kirsche;0;3;0;no', en)
		// deleted: the notification is all that an account without an email address gets
		occ('user:setting', 'voter1', 'settings', 'email', '')
		for (const id of [idm, idg]) {
			r = await api('DELETE', `/polls/${id}`, 'voter2')
			check('multiple choice: deleted (200)', r.status === 200, `HTTP ${r.status}`)
			if (r.status === 200) storedVotes -= id === idm ? 3 : 2
		}
		for (const [u, id, said] of [
			['voter1', idm, 'Meiste Stimmen: „Birne“ mit 3 von 3 (100 %).'], ['voter2', idm, 'Most votes: “Birne” with 3 of 3 (100 %).'],
			['voter1', idg, 'Mehrere Optionen haben gleich viele Stimmen auf dem ersten Platz: „Apfel“ und „Birne“ mit je 2 von 2 (100 %).'], ['voter2', idg, 'Several options share the most votes: “Apfel” and “Birne”, each with 2 of 2 (100 %).'],
		]) {
			const got = (await notificationsFor(u, id)).map((n) => n.message || '')
			check(`multiple choice: the notification of the deleted poll says "${said}"`, got.some((m) => m.includes(said)), JSON.stringify(got))
			const mailed = u === 'voter2'
			check(`multiple choice: the notification promises ${mailed ? 'the mail to an account with an address' : 'no mail to an account without an address'}`,
				got.some((m) => m.includes(said)) && got.some((m) => /by email|per E-Mail/.test(m)) === mailed, JSON.stringify(got))
		}
		occ('user:setting', 'voter1', 'settings', 'email', 'voter1@example.test')
	}

	// 8. outsider
	const po = await createPoll('owner', { title: 'IT offen' })
	const ido = po.data?.id
	const optO = (await options(ido))[0]
	r = await api('GET', '/polls', 'outsider')
	check('outsider: list does not show team polls', r.status === 200 && !r.data.some((p) => [id1, idh, idd, ido].includes(p.id)))
	// every request about a poll the account is not part of answers exactly like one about a missing poll, whether
	// it is open or closed: no counting of polls, no telling which are open
	await request(MAIL, 'DELETE', '/api/v1/messages')
	const opt1 = (await options(id1))[0]
	const asOutsider = {
		show: (id) => api('GET', `/polls/${id}`, 'outsider'),
		vote: (id, optionId) => api('POST', `/polls/${id}/vote`, 'outsider', { payload: { optionId } }),
		'vote with a malformed ballot': (id) => api('POST', `/polls/${id}/vote`, 'outsider', { payload: { ranking: 'x' } }),
		results: (id) => api('GET', `/polls/${id}/results`, 'outsider'),
		export: (id) => api('GET', `/polls/${id}/results/export`, 'outsider'),
		close: (id) => api('POST', `/polls/${id}/close`, 'outsider'),
		'votes to lose': (id) => api('GET', `/polls/${id}/votes`, 'outsider'),
		delete: (id) => api('DELETE', `/polls/${id}`, 'outsider'),
	}
	for (const [what, ask] of Object.entries(asOutsider)) {
		const missing = await ask(99999999, optO)
		check(`outsider: ${what} of a missing poll (404)`, missing.status === 404 && missing.data?.error === 'Not found', `HTTP ${missing.status} ${missing.text.slice(0, 200)}`)
		for (const [state, id, optionId] of [['open', ido, optO], ['closed', id1, opt1]]) {
			r = await ask(id, optionId)
			check(`outsider: ${what} of an ${state} poll answers the same (404)`.replace('an closed', 'a closed'), r.status === 404 && r.text === missing.text, `HTTP ${r.status} ${r.text.slice(0, 200)}`)
		}
	}
	r = await api('GET', `/polls/${ido}`, 'owner')
	check('outsider: the open poll is still open after the refused requests', r.data?.status === 'open')
	r = await api('GET', `/polls/${id1}/results`, 'owner')
	check('outsider: the closed poll still has its 2 votes', r.status === 200 && r.data?.turnout?.voted === 2, `HTTP ${r.status} ${JSON.stringify(r.data?.turnout)}`)
	check('outsider: the refused requests send no mail', (await mails()).length === 0)

	// whoever is part of the poll still reads the reason
	r = await api('POST', `/polls/${ido}/close`, 'voter2')
	check('voter: close refused with the reason (403)', r.status === 403 && r.data?.error === 'Only the creator may close the poll', `HTTP ${r.status} ${JSON.stringify(r.data)}`)
	const pn = await createPoll('owner', { title: 'IT Ohne Ersteller', voters: ['voter1', 'voter2', 'outsider'].map((id) => ({ type: 'user', id })) })
	r = await api('POST', `/polls/${pn.data?.id}/vote`, 'owner', { payload: { optionId: (await options(pn.data?.id))[0] } })
	check('creator who is not a voter: vote refused with the reason (403)', r.status === 403 && r.data?.error === 'Not eligible to vote in this poll', `HTTP ${r.status} ${JSON.stringify(r.data)}`)
	r = await api('POST', `/polls/${pn.data?.id}/close`, 'owner')
	check('creator who is not a voter: closes the poll (200)', r.status === 200, `HTTP ${r.status}`)
	r = await api('GET', `/polls/${pn.data?.id}/results`, 'owner')
	check('creator who is not a voter: reads the result (200)', r.status === 200, `HTTP ${r.status}`)
	r = await api('DELETE', `/polls/${pn.data?.id}`, 'owner')
	check('creator who is not a voter: deletes the poll (200)', r.status === 200, `HTTP ${r.status}`)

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
	// owner (en) deletes; every mail has the day of closing in its reader's region and time zone
	for (const [u, locale, timeZone, text] of [['owner', 'en-US', 'UTC', 'Closed on'], ['voter2', 'en-GB', 'UTC', 'Closed on'], ['voter1', 'de-DE', 'Pacific/Kiritimati', 'Geschlossen am']]) {
		const m = got.find((x) => (x.To || []).some((t) => t.Address === `${u}@example.test`))
		const body = (await request(MAIL, 'GET', `/api/v1/message/${m?.ID}`)).data?.Text || ''
		const day = new Date(closedAt1 * 1000).toLocaleDateString(locale, { timeZone, day: 'numeric', month: 'numeric', year: 'numeric' })
		check(`delete: the mail to ${u} names the day of closing as ${locale}`, body.replace(/\s+/g, ' ').includes(`· ${text} ${day} ·`), body.slice(0, 600))
	}
	{
		const m = got.find((x) => (x.To || []).some((t) => t.Address === 'voter1@example.test'))
		const body = ((await request(MAIL, 'GET', `/api/v1/message/${m?.ID}`)).data?.Text || '').replace(/\s+/g, ' ')
		check('delete: the German mail has turnout and verdict with counts and decimal comma', body.includes('· Beteiligung: 2 von 3 (66,7 %)') && body.includes('Jede davon hat 1 von 2 abgegebenen Stimmen (50 %).') && body.includes('1 von 2 · 50 % · Gleichstand') && !body.includes('. ·'), body.slice(0, 900))
	}
	check('delete: each mail carries the CSV attachment', got.every((m) => m.Attachments === 1), got.map((m) => m.Attachments).join(','))
	const n2 = await notificationsFor('voter2', id1)
	check('delete: voter2 has the result notification', n2.length >= 1)
	check('language: voter2 (en) reads the notification in English', n2.some((n) => n.subject === 'Result (poll deleted): IT Hauptabstimmung' && (n.message || '').includes('Full result including CSV by email.')), JSON.stringify(n2.map((n) => [n.subject, n.message])))
	const n1 = await notificationsFor('voter1', id1)
	check('language: voter1 (de) reads the notification in German', n1.some((n) => n.subject === 'Ergebnis (Abstimmung gelöscht): IT Hauptabstimmung' && (n.message || '').includes('Vollständiges Ergebnis samt CSV per E-Mail.')), JSON.stringify(n1.map((n) => [n.subject, n.message])))
	check('tie: the notification names no winner (en, de)', n2.some((n) => (n.message || '').includes('Tie between “Apfel” and “Birne” – no decision.'))
		&& n1.some((n) => (n.message || '').includes('Gleichstand zwischen „Apfel“ und „Birne“ – keine Entscheidung.')), JSON.stringify([n1, n2].map((l) => l.map((n) => n.message))))

	// 8b. mixed voter list: groups and single people, duplicates, the minimum of 3
	const U = (id) => ({ type: 'user', id })
	const G = (id) => ({ type: 'group', id })
	r = await api('GET', '/sources/users?search=voter', 'owner')
	check('people: search finds voter1 and voter2 as accounts', r.status === 200
		&& ['voter1', 'voter2'].every((u) => r.data.some((x) => x.id === u && x.type === 'user')), JSON.stringify(r.data))
	r = await api('POST', '/voters/count', 'owner', { voters: [G('team'), U('outsider'), U('voter1')] })
	check('count: team + outsider + voter1 (already in team) = 4', r.status === 200 && r.data?.count === 4, JSON.stringify(r.data))
	r = await api('POST', '/voters/count', 'owner', { voters: [G('other')] })
	check('count: a group the creator is not in is refused (400, no count)', r.status === 400 && r.data?.count === undefined, `HTTP ${r.status}`)
	r = await api('POST', '/voters/count', 'owner', { voters: [U('nobody-here')] })
	check('count: an account the search does not find is refused (400)', r.status === 400, `HTTP ${r.status}`)
	r = await createPoll('owner', { title: 'IT Zu wenige', voters: [U('outsider'), U('voter1')] })
	check('minimum: two people are refused (400) with the reason', r.status === 400 && /at least 3/.test(r.data?.error || ''), `HTTP ${r.status} ${JSON.stringify(r.data)}`)
	r = await api('GET', '/polls', 'owner')
	check('minimum: the refused poll is not in the list', r.status === 200 && !r.data.some((p) => p.title === 'IT Zu wenige'))
	const pm = await createPoll('owner', { title: 'IT Gemischt', voters: [G('team'), U('outsider'), G('team')] })
	check('mixed: owner creates a poll for team + outsider (201)', pm.status === 201, `HTTP ${pm.status} ${JSON.stringify(pm.data)}`)
	const idm = pm.data?.id
	r = await api('GET', '/polls', 'outsider')
	check('mixed: outsider sees the poll in the list', r.status === 200 && r.data.some((p) => p.id === idm))
	const showm = await api('GET', `/polls/${idm}`, 'outsider')
	check('mixed: show names the two entries (team, outsider)', showm.status === 200 && showm.data?.isEligible === true
		&& JSON.stringify((showm.data.voters || []).map((v) => [v.type, v.id])) === JSON.stringify([['group', 'team'], ['user', 'outsider']]), JSON.stringify(showm.data?.voters))
	const [optM] = await options(idm, 'outsider')
	r = await api('POST', `/polls/${idm}/vote`, 'outsider', { payload: { optionId: optM } })
	check('mixed: outsider votes (200)', r.status === 200, `HTTP ${r.status}`)
	r = await api('POST', `/polls/${idm}/vote`, 'outsider', { payload: { optionId: optM } })
	check('mixed: second vote of outsider refused (403)', r.status === 403, `HTTP ${r.status}`)
	r = await api('POST', `/polls/${idm}/close`, 'owner')
	r = await api('GET', `/polls/${idm}/results`, 'outsider')
	check('mixed: turnout counts 4 eligible voters, 1 voted', r.status === 200 && r.data?.turnout?.eligible === 4 && r.data?.turnout?.voted === 1, JSON.stringify(r.data?.turnout))
	r = await api('GET', `/polls/${idm}`, 'blocked')
	check('mixed: an account not in the list gets 404', r.status === 404, `HTTP ${r.status}`)
	// 8c. the creator lists themselves: /sources offers the own account first, the server accepts it although
	// the people search never finds it, and a group the creator is in plus the own entry counts the creator once
	r = await api('GET', '/sources', 'owner')
	check('self: /sources starts with the own account (user, self)', r.status === 200 && r.data?.[0]?.type === 'user'
		&& r.data[0].id === 'owner' && r.data[0].self === true && r.data[0].label === 'IT owner', JSON.stringify(r.data?.[0]))
	r = await api('POST', '/voters/count', 'owner', { voters: [G('team'), U('owner')] })
	check('self: team (owner in it) + owner counts the owner once (3)', r.status === 200 && r.data?.count === 3, JSON.stringify(r.data))
	const ps = await createPoll('owner', { title: 'IT Selbst', voters: [U('owner'), U('outsider'), U('voter1')] })
	check('self: owner creates a poll for owner + outsider + voter1 (201)', ps.status === 201, `HTTP ${ps.status} ${JSON.stringify(ps.data)}`)
	const ids = ps.data?.id
	const shows = await api('GET', `/polls/${ids}`, 'owner')
	check('self: the owner is eligible and listed by name, without "Me"', shows.status === 200 && shows.data?.isEligible === true
		&& (shows.data.voters || []).some((v) => v.type === 'user' && v.id === 'owner' && v.label === 'IT owner' && v.self === undefined), JSON.stringify(shows.data?.voters))
	const [optS] = await options(ids, 'owner')
	r = await api('POST', `/polls/${ids}/vote`, 'owner', { payload: { optionId: optS } })
	check('self: owner votes (200)', r.status === 200, `HTTP ${r.status}`)
	r = await api('POST', `/polls/${ids}/vote`, 'owner', { payload: { optionId: optS } })
	check('self: second vote of owner refused (403)', r.status === 403, `HTTP ${r.status}`)
	r = await api('DELETE', `/polls/${ids}`, 'owner')
	check('self: owner deletes the poll (200)', r.status === 200, `HTTP ${r.status}`)
	r = await api('DELETE', `/polls/${idm}`, 'owner')
	check('mixed: owner deletes the closed poll (200)', r.status === 200, `HTTP ${r.status}`)
	{
		const vs = readFileSync(fileURLToPath(new URL('./voters-check.php', import.meta.url)))
		let o = ''
		try {
			o = execFileSync('docker', ['exec', '-i', '-u', 'www-data', '-w', '/var/www/html', CONTAINER, 'php', '--', String(idm)], { input: vs, encoding: 'utf8' })
		} catch (e) {
			o = `${e.stdout || ''} ${e.message.split('\n')[0]}`
		}
		const l = o.split('\n').find((x) => x.startsWith('VOTERS-CHECK')) || o.trim()
		check('mixed: delete leaves no row in himitsu_voters', l === 'VOTERS-CHECK 0', l)
	}

	// Switches the Circles app and waits until the web server knows (it keeps the list of enabled apps for some
	// seconds): voter1, who is in a team by then, is offered teams or not
	const circles = async (on) => {
		occ(on ? 'app:enable' : 'app:disable', 'circles')
		let offered = null
		for (let i = 0; i < 120; i++) {
			const s = await api('GET', '/sources', 'voter1')
			offered = s.status === 200 ? s.data.some((x) => x.type === 'circle') : null
			if (offered === on) break
			await sleep(250)
		}
		check(`circles: the web server knows that the app is ${on ? 'on' : 'off'}`, offered === on, String(offered))
	}

	// 8d. teams (Circles): accepted members count, see, get notified about and vote in a poll as group members do,
	// directly or through a group in the team; an invited account does not
	{
		const T = (id) => ({ type: 'circle', id })
		const team = JSON.parse(occ('circles:manage:create', '--type', 'user', '--output', 'json', 'voter1', 'IT Crew')).id
		const join = (type, id) => occ('circles:members:add', '--type', type, team, id)
		const accept = (id) => occ('circles:manage:join', '--type', 'user', team, id)
		const eligible = async (user, id) => (await api('GET', `/polls/${id}`, user)).data?.isEligible === true
		join('user', 'owner')
		r = await createPoll('voter1', { title: 'IT Team zu klein', voters: [T(team)] })
		check('team: two members are refused (400) with the count', r.status === 400 && /3/.test(r.data?.error || '') && /2/.test(r.data?.error || ''), `HTTP ${r.status} ${JSON.stringify(r.data)}`)
		join('group', 'other') // outsider
		occ('circles:manage:config', team, 'invite')
		join('user', 'voter2') // from now on only invited
		r = await api('GET', '/sources', 'voter1')
		check('team: /sources offers it to its owner', r.data?.some((x) => x.type === 'circle' && x.id === team && x.label === 'IT Crew'), JSON.stringify(r.data))
		r = await api('POST', '/voters/count', 'voter1', { voters: [T(team)] })
		check('team: owner, member and member through a group count, the invited one does not (3)', r.status === 200 && r.data?.count === 3, JSON.stringify(r.data))
		const pt = await createPoll('voter1', { title: 'IT Team', voters: [T(team)] })
		const idt = pt.data?.id
		check('team: a poll for the team alone is created (201)', pt.status === 201, `HTTP ${pt.status} ${JSON.stringify(pt.data)}`)
		const optT = (await options(idt, 'voter1'))[0]
		for (const u of ['owner', 'outsider']) {
			r = await api('GET', '/polls', u)
			check(`team: ${u} sees the poll in the list`, r.data?.some((p) => p.id === idt))
			check(`team: ${u} opens it and is eligible`, await eligible(u, idt))
			check(`team: ${u} is notified about the new poll`, (await notificationsFor(u, idt)).length === 1)
			r = await api('POST', `/polls/${idt}/vote`, u, { payload: { optionId: optT } })
			check(`team: ${u} votes (200)`, r.status === 200, `HTTP ${r.status} ${JSON.stringify(r.data)}`)
			r = await api('POST', `/polls/${idt}/vote`, u, { payload: { optionId: optT } })
			check(`team: second vote of ${u} refused (403)`, r.status === 403, `HTTP ${r.status}`)
		}
		r = await api('GET', '/polls', 'voter2')
		const seen = r.data?.some((p) => p.id === idt)
		r = await api('GET', `/polls/${idt}`, 'voter2')
		check('team: the invited account does not see it (list, 404) and is not notified', seen === false && r.status === 404 && (await notificationsFor('voter2', idt)).length === 0, `${seen} HTTP ${r.status}`)
		r = await api('POST', `/polls/${idt}/vote`, 'voter2', { payload: { optionId: optT } })
		check('team: the invited account cannot vote (404)', r.status === 404, `HTTP ${r.status}`)
		await expectNoInterim('team', idt, 'owner')

		// members count live while the poll is open
		join('user', 'blocked') // invited …
		check('team: whoever is invited is not yet eligible', !(await eligible('blocked', idt)))
		accept('blocked')
		check('team: whoever accepts the invitation is', await eligible('blocked', idt))
		occ('circles:manage:leave', '--type', 'user', team, 'blocked')
		r = await api('GET', `/polls/${idt}`, 'blocked')
		check('team: whoever leaves is not (404)', r.status === 404, `HTTP ${r.status}`)

		// closed by the background job, which has no user: the number of members is kept
		const pd = await createPoll('voter1', { title: 'IT Team Frist', voters: [T(team)], closesAt: Math.floor(Date.now() / 1000) + 20 })
		check('team: a poll with a deadline in 20 seconds (201)', pd.status === 201, `HTTP ${pd.status} ${JSON.stringify(pd.data)}`)
		await sleep(Math.max(0, pd.data?.closesAt * 1000 - Date.now()) + 1500)
		occ('background-job:execute', String(jobId), '--force-execute')
		r = await api('POST', `/polls/${idt}/close`, 'voter1')
		check('team: its creator closes the poll (200)', r.status === 200, `HTTP ${r.status}`)
		for (const u of ['owner', 'outsider']) {
			check(`team: ${u} is notified about the result`, (await notificationsFor(u, idt)).some((n) => n.subject.includes('IT Team') && /result/i.test(n.subject)), JSON.stringify((await notificationsFor(u, idt)).map((n) => n.subject)))
		}
		join('user', 'blocked')
		accept('blocked')
		for (const [what, id] of [['by hand', idt], ['by the background job', pd.data?.id]]) {
			r = await api('GET', `/polls/${id}/results`, 'owner')
			check(`team: closed ${what}, it keeps its 3 eligible voters when somebody joins`, r.status === 200 && r.data?.turnout?.eligible === 3 && (id !== idt || r.data?.turnout?.voted === 2), `HTTP ${r.status} ${JSON.stringify(r.data?.turnout)}`)
		}

		// without the Circles app everything else goes on
		await circles(false)
		r = await api('GET', '/polls', 'voter1')
		const shown = await api('GET', `/polls/${idt}`, 'voter1')
		check('team: without the Circles app list and poll still open for the creator (200)', r.status === 200 && r.data?.some((p) => p.id === idt) && shown.status === 200, `HTTP ${r.status} ${shown.status}`)
		await circles(true)
		for (const id of [idt, pd.data?.id]) {
			r = await api('DELETE', `/polls/${id}`, 'voter1')
			check('team: its creator deletes the poll (200)', r.status === 200, `HTTP ${r.status} ${JSON.stringify(r.data)}`)
		}
		occ('circles:manage:destroy', team)
	}

	// 8d2. what the wizard offers: the own account, then the groups, then the teams, each by the name shown
	{
		const groups = { z1: 'IT Zirkel', z2: 'IT Öffentlichkeit', z3: 'IT olm', z4: 'IT ärzte', z5: 'IT Betriebsrat' }
		for (const [gid, name] of Object.entries(groups)) {
			occ('group:add', '--display-name=' + name, gid)
			occ('group:adduser', gid, 'voter1')
		}
		const teams = ['IT Vorstand', 'IT übung', 'IT Arbeitskreis', 'IT Ämter'].map((name) => JSON.parse(occ('circles:manage:create', '--type', 'user', '--output', 'json', 'voter1', name)).id)
		r = await api('GET', '/sources', 'voter1')
		const offered = r.data?.map((x) => x.type + ':' + x.label).join()
		const wanted = ['user:IT voter1', 'group:IT ärzte', 'group:IT Betriebsrat', 'group:IT Öffentlichkeit', 'group:IT olm', 'group:IT Zirkel', 'group:team', 'circle:IT Ämter', 'circle:IT Arbeitskreis', 'circle:IT übung', 'circle:IT Vorstand'].join()
		check('sources: the own account, the groups and the teams, each sorted by name', offered === wanted, `HTTP ${r.status} ${offered}`)
		for (const id of teams) occ('circles:manage:destroy', id)
		for (const gid of Object.keys(groups)) occ('group:delete', gid)
	}

	// 8e. "New poll" and the reminder before the deadline: who hears of them, in which words, and how often
	const subjects = async (user, id) => (await notificationsFor(user, id)).map((n) => n.subject).sort()
	const closeDue = () => occ('background-job:execute', String(jobId), '--force-execute')
	{
		const now = Math.floor(Date.now() / 1000)
		const polls = {}
		for (const [key, title, closesAt] of [['soon', 'IT Erinnerung', now + 20 * 3600], ['later', 'IT Frist fern', now + 3 * 86400], ['none', 'IT ohne Frist', 0]]) {
			r = await createPoll('voter2', { title, closesAt })
			check(`notify: voter2 creates "${title}" (201)`, r.status === 201, `HTTP ${r.status} ${JSON.stringify(r.data)}`)
			polls[key] = r.data?.id
		}
		const id = polls.soon
		const heard = async (what, wanted) => {
			for (const [user, list] of Object.entries(wanted)) {
				const got = await subjects(user, id)
				check(`${what}: ${user} has ${list.length ? list.map((s) => `"${s}"`).join(' and ') : 'nothing'}`, JSON.stringify(got) === JSON.stringify([...list].sort()), JSON.stringify(got))
			}
		}
		const newPoll = { owner: ['New poll: IT Erinnerung'], voter1: ['Neue Abstimmung: IT Erinnerung'], voter2: [], outsider: [] }
		await heard('new poll', newPoll)
		const link = (await notificationsFor('owner', id))[0]?.link || ''
		check('new poll: the notification leads to the poll', link.endsWith(`/apps/himitsu/poll/${id}`), link)

		// owner has voted before the reminder: it goes to them all the same, so it does not tell who has voted
		r = await api('POST', `/polls/${id}/vote`, 'owner', { payload: { optionId: (await options(id))[0] } })
		check('reminder: owner votes before it (200)', r.status === 200, `HTTP ${r.status}`)
		const reminded = {
			owner: [...newPoll.owner, 'Poll closes soon: IT Erinnerung'],
			voter1: [...newPoll.voter1, 'Abstimmung läuft bald ab: IT Erinnerung'],
			voter2: ['Poll closes soon: IT Erinnerung'],
			outsider: [],
		}
		closeDue()
		await heard('reminder', reminded)
		closeDue()
		await heard('reminder: the second run reminds nobody again', reminded)
		r = await api('GET', `/polls/${id}`, 'owner')
		check('reminder: the poll stays open', r.data?.status === 'open', r.data?.status)
		for (const [what, other] of [['with a deadline in three days', polls.later], ['without a deadline', polls.none]]) {
			const got = await subjects('voter1', other)
			check(`reminder: none for a poll ${what}`, got.length === 1 && got[0].startsWith('Neue Abstimmung: '), JSON.stringify(got))
		}
		r = await api('POST', `/polls/${id}/close`, 'voter2')
		check('reminder: voter2 closes the poll (200)', r.status === 200, `HTTP ${r.status}`)
		await heard('reminder: gone once the poll is closed', {
			owner: ['Poll ended – result available: IT Erinnerung'],
			voter1: ['Abstimmung beendet – Ergebnis verfügbar: IT Erinnerung'],
			voter2: ['Poll ended – result available: IT Erinnerung'],
			outsider: [],
		})
		for (const p of Object.values(polls)) {
			r = await api('DELETE', `/polls/${p}`, 'voter2')
			check('notify: voter2 deletes the poll (200)', r.status === 200, `HTTP ${r.status}`)
		}
	}

	// 8e2. an open poll is deleted: its creator reads how many votes are lost, all eligible voters hear that it is gone,
	// in the same words whether they or anybody voted
	{
		await request(MAIL, 'DELETE', '/api/v1/messages')
		for (const voted of [2, 0]) {
			const title = `IT Abbruch ${voted}`
			const id = (await createPoll('voter2', { title })).data?.id
			const count = async (user) => { const c = await api('GET', `/polls/${id}/votes`, user); return `${c.status} ${c.text}` }
			check(`delete open (${voted}): nobody has voted yet`, (await count('voter2')) === '200 {"votes":0}', await count('voter2'))
			for (const u of ['owner', 'voter2'].slice(0, voted)) await api('POST', `/polls/${id}/vote`, u, { payload: { optionId: (await options(id, 'voter2'))[0] } })
			check(`delete open (${voted}): the creator reads the number of votes`, (await count('voter2')) === `200 {"votes":${voted}}`, await count('voter2'))
			check(`delete open (${voted}): a voter does not (403)`, (await count('owner')) === '403 {"error":"Not allowed"}', await count('owner'))
			const shown = await api('GET', `/polls/${id}`, 'voter2')
			const listed = (await api('GET', '/polls', 'voter2')).data?.find((p) => p.id === id)
			check(`delete open (${voted}): no count of votes anywhere else`, shown.status === 200 && listed && ![...Object.keys(shown.data), ...Object.keys(listed)].some((k) => /^(votes|count|turnout)/i.test(k)), Object.keys(shown.data || {}).join())
			await expectNoInterim(`delete open (${voted})`, id, 'voter2')
			r = await api('DELETE', `/polls/${id}`, 'voter2')
			check(`delete open (${voted}): deleted (200)`, r.status === 200, `HTTP ${r.status} ${JSON.stringify(r.data)}`)
			for (const [u, subject, message] of [
				['owner', 'Poll deleted before it ended: ', 'There is no result. Any votes already cast were deleted with it.'],
				['voter1', 'Abstimmung vor dem Ende gelöscht: ', 'Es gibt kein Ergebnis. Bereits abgegebene Stimmen wurden mitgelöscht.'],
			]) {
				const got = (await notificationsFor(u, id)).map((n) => [n.subject, n.message, n.link])
				check(`delete open (${voted}): ${u} hears of it, once and without a link`, JSON.stringify(got) === JSON.stringify([[subject + title, message, '']]), JSON.stringify(got))
			}
			const own = await subjects('voter2', id)
			check(`delete open (${voted}): the creator who deleted it hears nothing`, own.length === 0, own.join())
		}
		check('delete open: no mail', (await mails()).length === 0)
	}

	// 8f. a group's members change while its poll is open: they count as they are at closing, a vote cast stays
	{
		const make = async (title) => (await createPoll('voter2', { title, quorumPercent: 60 })).data?.id
		const vote = async (id, user) => (await api('POST', `/polls/${id}/vote`, user, { payload: { optionId: (await options(id, 'voter2'))[0] } })).status
		const polls = { three: await make('IT Wechsel drei'), four: await make('IT Wechsel vier') }
		const { three, four } = polls
		check('members: the outsider does not see the poll (404)', (await api('GET', `/polls/${three}`, 'outsider')).status === 404)
		for (const id of [three, four]) check('members: voter1 votes (200)', (await vote(id, 'voter1')) === 200)
		occ('group:adduser', 'team', 'outsider')
		occ('group:removeuser', 'team', 'voter1')
		r = await api('GET', '/polls', 'outsider')
		check('members: whoever joins has the polls in the list', [three, four].every((id) => r.data?.some((p) => p.id === id)))
		r = await api('GET', `/polls/${three}`, 'outsider')
		check('members: … and is eligible', r.status === 200 && r.data?.isEligible === true, `HTTP ${r.status}`)
		for (const id of [three, four]) check('members: … and votes (200)', (await vote(id, 'outsider')) === 200)
		check('members: whoever left after voting gets 404', (await api('GET', `/polls/${three}`, 'voter1')).status === 404)
		const closed = async (id, eligible, reached, outcome) => {
			const c = await api('POST', `/polls/${id}/close`, 'voter2')
			const d = (await api('GET', `/polls/${id}/results`, 'voter2')).data
			check(`members: closed with ${eligible} members: 2 of ${eligible}, minimum turnout ${reached ? 'reached' : 'missed'}`, c.status === 200 && d?.turnout?.voted === 2 && d?.turnout?.eligible === eligible && d?.quorum?.reached === reached && d?.outcome === outcome, JSON.stringify([c.status, d?.turnout, d?.quorum, d?.outcome]))
		}
		await closed(three, 3, true, 'passed')
		occ('group:adduser', 'team', 'voter1')
		r = await api('GET', `/polls/${four}`, 'voter1')
		check('members: whoever comes back has still voted', r.status === 200 && r.data?.hasVoted === true, `HTTP ${r.status} ${r.data?.hasVoted}`)
		check('members: … and cannot vote again (403)', (await vote(four, 'voter1')) === 403)
		await closed(four, 4, false, 'not_valid')
		occ('group:removeuser', 'team', 'outsider')
		for (const id of [three, four]) {
			r = await api('DELETE', `/polls/${id}`, 'voter2')
			check('members: voter2 deletes the poll (200)', r.status === 200, `HTTP ${r.status}`)
		}
	}

	// 8g. a server without the Circles app: everything but teams works, and a team's poll that closes meanwhile keeps
	// no wrong number of eligible voters
	{
		const team = JSON.parse(occ('circles:manage:create', '--type', 'user', '--output', 'json', 'voter1', 'IT Ohne Circles')).id
		for (const u of ['owner', 'outsider']) occ('circles:members:add', '--type', 'user', team, u)
		const TEAM = [{ type: 'circle', id: team }]
		const pt = await createPoll('voter1', { title: 'IT Team ohne Circles', voters: TEAM, closesAt: Math.floor(Date.now() / 1000) + 20 })
		check('no Circles: a team poll made before (201)', pt.status === 201, `HTTP ${pt.status} ${JSON.stringify(pt.data)}`)
		await circles(false)
		try {
			r = await api('GET', '/sources', 'voter1')
			check('no Circles: /sources offers the own account and groups only', r.status === 200 && JSON.stringify(r.data?.map((x) => [x.type, x.id])) === JSON.stringify([['user', 'voter1'], ['group', 'team']]), JSON.stringify(r.data))
			r = await api('POST', '/voters/count', 'voter1', { voters: [G('team'), U('outsider')] })
			check('no Circles: the voters are counted (4)', r.status === 200 && r.data?.count === 4, `HTTP ${r.status} ${JSON.stringify(r.data)}`)
			r = await createPoll('voter1', { title: 'IT Team unbekannt', voters: TEAM })
			check('no Circles: a poll for a team is refused (400)', r.status === 400, `HTTP ${r.status} ${JSON.stringify(r.data)}`)
			const pg = await createPoll('voter1', { title: 'IT Gruppe ohne Circles', voters: [G('team'), U('outsider')] })
			const id = pg.data?.id
			check('no Circles: a poll for a group and a person is created (201)', pg.status === 201, `HTTP ${pg.status} ${JSON.stringify(pg.data)}`)
			for (const u of ['owner', 'outsider']) {
				check(`no Circles: ${u} is notified`, (await subjects(u, id)).join() === 'New poll: IT Gruppe ohne Circles')
				r = await api('GET', '/polls', u)
				check(`no Circles: ${u} sees the poll in the list`, r.data?.some((p) => p.id === id))
				r = await api('POST', `/polls/${id}/vote`, u, { payload: { optionId: (await options(id, u))[0] } })
				check(`no Circles: ${u} votes (200)`, r.status === 200, `HTTP ${r.status}`)
			}
			r = await api('POST', `/polls/${id}/close`, 'voter1')
			check('no Circles: voter1 closes it (200)', r.status === 200, `HTTP ${r.status}`)
			r = await api('GET', `/polls/${id}/results`, 'outsider')
			check('no Circles: the result has 2 of 4', r.data?.turnout?.voted === 2 && r.data?.turnout?.eligible === 4, `HTTP ${r.status} ${JSON.stringify(r.data?.turnout)}`)
			r = await api('DELETE', `/polls/${id}`, 'voter1')
			check('no Circles: voter1 deletes it (200)', r.status === 200, `HTTP ${r.status}`)
			await sleep(Math.max(0, pt.data?.closesAt * 1000 - Date.now()) + 1500)
			closeDue()
		} finally {
			await circles(true)
		}
		r = await api('GET', `/polls/${pt.data?.id}/results`, 'owner')
		check('no Circles: the team poll closed meanwhile has its 3 eligible voters once Circles is back', r.status === 200 && r.data?.turnout?.eligible === 3, `HTTP ${r.status} ${JSON.stringify(r.data?.turnout)}`)
		r = await api('DELETE', `/polls/${pt.data?.id}`, 'voter1')
		check('no Circles: voter1 deletes the team poll (200)', r.status === 200, `HTTP ${r.status}`)
		occ('circles:manage:destroy', team)
	}

	// 9. user without app access
	r = await api('POST', '/admin/settings', 'voter1', { restricted: true, groups: [], users: [] })
	check('access: non-admin may not change the access setting', r.status === 403 || r.status === 401, `HTTP ${r.status}`)
	r = await api('POST', '/admin/settings', 'admin', { restricted: true, groups: ['team', 'rl'], users: [] })
	check('access: admin restricts the app to team and rl (200)', r.status === 200, `HTTP ${r.status}`)
	const blocked = [
		['GET', '/polls'], ['POST', '/polls'], ['GET', '/sources'], ['GET', `/polls/${ido}`],
		['POST', `/polls/${ido}/vote`], ['GET', `/polls/${ido}/results`],
		['GET', '/sources/users?search=voter'], ['POST', '/voters/count'],
		['GET', `/polls/${ido}/results/export`], ['POST', `/polls/${ido}/close`], ['GET', `/polls/${ido}/votes`], ['DELETE', `/polls/${ido}`],
	]
	for (const [m, p] of blocked) {
		const body = m === 'POST' ? (p === '/voters/count' ? { voters: [{ type: 'group', id: 'team2' }] } : p === '/polls' ? { title: 'x', description: '', mode: 'simple_majority', sourceType: 'group', sourceId: 'team2', options: ['a', 'b'] } : { payload: { optionId: optO } }) : undefined
		r = await api(m, p, 'blocked', body)
		check(`access: user without access refused on ${m} ${p.replace(/\d+/, '<id>')} (403, marked as "no access")`, r.status === 403 && r.headers['x-himitsu-access'] === 'none', `HTTP ${r.status} ${r.headers['x-himitsu-access']}`)
	}
	r = await api('GET', `/polls/${ido}`, 'voter1')
	check('access: allowed user still opens the poll (200)', r.status === 200, `HTTP ${r.status}`)
	r = await api('POST', '/admin/settings', 'admin', { restricted: false, groups: [], users: [] })
	check('access: admin lifts the restriction (200)', r.status === 200, `HTTP ${r.status}`)

	// 9a. the account search of the admin page answers by the name shown, umlauts as their plain letters
	{
		const names = { sort1: 'zorn Sortprobe', sort2: 'Östlund Sortprobe', sort3: 'Olm Sortprobe', sort4: 'Bach Sortprobe', sort5: 'Ärger Sortprobe', sort6: 'Arzt Sortprobe', sort7: 'Adler Sortprobe',
			// the same name but for a capital or an umlaut: the account decides
			sortA: 'Meyer Sortprobe', sortB: 'meyer Sortprobe', sort8: 'Müller Sortprobe', sort9: 'Muller Sortprobe' }
		for (const [uid, name] of Object.entries(names)) {
			execFileSync('docker', ['exec', '-u', 'www-data', '-e', `OC_PASS=${PASS}`, CONTAINER, 'php', 'occ', 'user:add', '--password-from-env', '--display-name=' + name, uid])
		}
		r = await api('GET', '/admin/users?search=sortprobe', 'admin')
		const order = r.data?.map((u) => u.label.split(' ')[0]).join()
		check('access: the account search is sorted by name', order === 'Adler,Ärger,Arzt,Bach,Meyer,meyer,Müller,Muller,Olm,Östlund,zorn', `HTTP ${r.status} ${order}`)
		for (const uid of Object.keys(names)) occ('user:delete', uid)
	}

	// 9b. only accounts that can vote count as eligible voters: enabled and allowed to use Himitsu
	{
		const limitTo = (...users) => api('POST', '/admin/settings', 'admin', { restricted: users.length > 0, groups: [], users })
		const count = async (what, voters, n, excluded) => {
			const c = await api('POST', '/voters/count', 'owner', { voters })
			check(`able: ${what}: ${n} count, ${excluded} do not`, c.status === 200 && c.data?.count === n && c.data?.excluded === excluded, `HTTP ${c.status} ${JSON.stringify(c.data)}`)
		}
		const turnout = async (what, id, voted, eligible, reached) => {
			const c = (await api('GET', `/polls/${id}/results`, 'voter1')).data
			check(`able: ${what}: ${voted} of ${eligible}, minimum turnout ${reached ? 'reached' : 'missed'}`, c?.turnout?.voted === voted && c?.turnout?.eligible === eligible && c?.quorum?.reached === reached, JSON.stringify([c?.turnout, c?.quorum]))
		}
		const voteAs = async (id, ...users) => {
			const [opt] = await options(id)
			for (const u of users) {
				r = await api('POST', `/polls/${id}/vote`, u, { payload: { optionId: opt } })
				check(`able: ${u} votes (200)`, r.status === 200, `HTTP ${r.status} ${JSON.stringify(r.data)}`)
			}
		}
		const VOTERS = [G('team'), U('outsider')]
		await count('nobody left out', VOTERS, 4, 0)
		const pq = await createPoll('owner', { title: 'IT Beteiligung', voters: VOTERS, quorumPercent: 60 })
		await voteAs(pq.data?.id, 'voter1', 'outsider')
		// the same list closed while everybody may use the app: its number stays 4 whatever follows
		const pa = await createPoll('owner', { title: 'IT Beteiligung alle', voters: VOTERS, quorumPercent: 60 })
		await voteAs(pa.data?.id, 'voter1', 'outsider')
		r = await api('POST', `/polls/${pa.data?.id}/close`, 'owner')
		await turnout('closed while everybody may use the app', pa.data?.id, 2, 4, false)

		// the reported case: a list of three of whom only one may use the app
		await limitTo('owner')
		await count('only the owner may use the app', [G('team')], 1, 2)
		r = await createPoll('owner', { title: 'IT Nur eine Person' })
		check('able: a poll only one person could vote in is refused (400) with the count', r.status === 400 && /at least 3/.test(r.data?.error || '') && /now: 1/.test(r.data?.error || ''), `HTTP ${r.status} ${JSON.stringify(r.data)}`)

		await limitTo('owner', 'voter1', 'outsider')
		await count('voter2 may not use the app', VOTERS, 3, 1)
		await turnout('closed before voter2 lost access', pa.data?.id, 2, 4, false)
		r = await api('GET', '/sources/users?search=voter', 'owner')
		check('able: the people search offers voter1 only', r.status === 200 && r.data?.some((x) => x.id === 'voter1') && !r.data?.some((x) => x.id === 'voter2'), JSON.stringify(r.data))
		r = await createPoll('owner', { title: 'IT Ausgesperrt', voters: [...VOTERS, U('voter2')] })
		check('able: a hand-made list with voter2 as a person is refused (400)', r.status === 400, `HTTP ${r.status} ${JSON.stringify(r.data)}`)
		const pj = await createPoll('owner', { title: 'IT Zugelassene Frist', voters: VOTERS, quorumPercent: 60, closesAt: Math.floor(Date.now() / 1000) + 20 })
		await voteAs(pj.data?.id, 'voter1', 'outsider')
		await sleep(Math.max(0, pj.data?.closesAt * 1000 - Date.now()) + 1500)
		occ('background-job:execute', String(jobId), '--force-execute')
		r = await api('POST', `/polls/${pq.data?.id}/close`, 'owner')
		check('able: owner closes the poll (200)', r.status === 200, `HTTP ${r.status}`)
		await limitTo()
		await turnout('closed by hand, kept after the limit is lifted', pq.data?.id, 2, 3, true)
		await turnout('closed by the background job, kept after the limit is lifted', pj.data?.id, 2, 3, true)
		check('able: voter2 heard nothing of the poll made and closed while locked out', (await notificationsFor('voter2', pj.data?.id)).length === 0)
		check('able: outsider is told about its result', (await notificationsFor('outsider', pj.data?.id)).length === 1)

		// a disabled account of the group
		occ('user:disable', 'voter2')
		await count('voter2 is disabled', VOTERS, 3, 1)
		await count('voter2 is disabled, the group alone', [G('team')], 2, 1)
		r = await createPoll('owner', { title: 'IT Deaktiviert zu klein' })
		check('able: a poll with two enabled accounts is refused (400)', r.status === 400 && /now: 2/.test(r.data?.error || ''), `HTTP ${r.status} ${JSON.stringify(r.data)}`)
		const pe = await createPoll('owner', { title: 'IT Deaktiviert', voters: VOTERS, quorumPercent: 60 })
		check('able: with the outsider there are three (201)', pe.status === 201, `HTTP ${pe.status} ${JSON.stringify(pe.data)}`)
		await voteAs(pe.data?.id, 'voter1', 'outsider')
		r = await api('POST', `/polls/${pe.data?.id}/close`, 'owner')
		check('able: owner closes the poll with the disabled account (200)', r.status === 200, `HTTP ${r.status}`)

		// the result mail and notification of a deleted poll: not to the disabled account
		const mailedFor = async (title, id) => {
			await request(MAIL, 'DELETE', '/api/v1/messages')
			const d = await api('DELETE', `/polls/${id}`, 'owner')
			let to = []
			for (let i = 0; i < 20; i++) {
				to = (await mails()).filter((m) => (m.Subject || '').includes(title)).flatMap((m) => (m.To || []).map((t) => t.Address.split('@')[0])).sort()
				if (to.length >= 3) break
				await sleep(500)
			}
			check(`able: "${title}" deleted, its result goes to owner, outsider and voter1 only`, d.status === 200 && to.join() === 'outsider,owner,voter1', `HTTP ${d.status} ${to.join()}`)
		}
		await mailedFor('IT Beteiligung', pq.data?.id)
		occ('user:enable', 'voter2')
		await count('voter2 is enabled again', VOTERS, 4, 0)
		await turnout('closed while voter2 was disabled, kept after enabling', pe.data?.id, 2, 3, true)
		check('able: voter2 heard nothing of the poll made and closed while disabled', (await notificationsFor('voter2', pe.data?.id)).length === 0)
		check('able: voter1 is told about its result', (await notificationsFor('voter1', pe.data?.id)).length === 1)
		check('able: voter2 got no result of the poll deleted while disabled', !(await notificationsFor('voter2', pq.data?.id)).some((n) => /deleted/.test(n.subject)))
		await limitTo('owner', 'voter1', 'outsider')
		await mailedFor('IT Zugelassene Frist', pj.data?.id)
		await mailedFor('IT Beteiligung alle', pa.data?.id)
		await limitTo()
		r = await api('DELETE', `/polls/${pe.data?.id}`, 'owner')
		check('able: owner deletes the last poll (200)', r.status === 200, `HTTP ${r.status}`)
	}

	// 10. rate limits (own user: the counters are per user and stay in Redis)
	const codes = []
	for (let i = 1; i <= 31; i++) {
		// rl has one member: the two people make the 3 eligible voters a poll needs
		codes.push((await createPoll('ratelimit', { title: `IT Limit ${i}`, voters: [{ type: 'group', id: 'rl' }, { type: 'user', id: 'voter1' }, { type: 'user', id: 'voter2' }] })).status)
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

	// 10a. the server takes only a complete, well-formed ballot of the poll's options (400 otherwise, the
	// person may still vote); a malformed ballot stored by an older version does not break the poll
	{
		const modes = {
			simple_majority: (o) => [{ optionId: o[0], extra: 'x'.repeat(5000) }, { optionId: o[0] }],
			absolute_majority: (o) => [{ optionId: String(o[0]) }, { optionId: o[1] }],
			two_thirds_majority: (o) => [{ optionId: 999999 }, { optionId: o[1] }],
			resistance: (o) => [{ scores: { [o[0]]: 10, ['0' + o[0]]: 10, ['00' + o[0]]: 10, [o[1]]: 0 } }, { scores: { [o[0]]: 10, [o[1]]: 0 } }],
			consent: (o) => [{ consent: { [o[0]]: 'objection', ['0' + o[0]]: 'objection', [o[1]]: 'yes' } }, { consent: { [o[0]]: 'objection', [o[1]]: 'yes' } }],
			multiple_choice: (o) => [{ selected: [o[0], o[0]] }, { selected: [o[0], o[1]] }],
			ranked_choice: (o) => [{ ranking: 'x' }, { ranking: [o[1], o[0]] }],
		}
		for (const [mode, ballots] of Object.entries(modes)) {
			const p = await createPoll('owner', { title: `IT Zettel ${mode}`, mode })
			const idb = p.data?.id
			const [bad, good] = ballots(await options(idb))
			r = await api('POST', `/polls/${idb}/vote`, 'voter1', { payload: bad })
			check(`ballot: ${mode} hand-made ballot refused (400)`, r.status === 400 && typeof r.data?.error === 'string', `HTTP ${r.status} ${JSON.stringify(r.data)}`)
			r = await api('POST', `/polls/${idb}/vote`, 'voter1', { payload: good })
			check(`ballot: ${mode} then the same person votes properly (200)`, r.status === 200, `HTTP ${r.status} ${JSON.stringify(r.data)}`)
			if (r.status === 200) storedVotes++
			await api('POST', `/polls/${idb}/close`, 'owner')
			r = await api('GET', `/polls/${idb}/results`, 'voter1')
			check(`ballot: ${mode} counts one vote`, r.status === 200 && r.data?.turnout?.voted === 1, JSON.stringify(r.data?.turnout))
		}
		// the resistance limit: stored as sent, 0 means 0, the default 5 only when it is missing
		for (const [sent, stored, outcome] of [[undefined, 50, 'passed'], [null, 50, 'passed'], [0, 0, 'rejected']]) {
			const what = `threshold ${sent === undefined ? 'missing' : sent}`
			const p = await createPoll('owner', { title: `IT Schwelle ${sent}`, mode: 'resistance', thresholdPercent: sent })
			check(`${what}: created with ${stored}`, p.status === 201 && p.data?.thresholdPercent === stored, `HTTP ${p.status} ${p.data?.thresholdPercent}`)
			const [a, b] = await options(p.data?.id)
			r = await api('POST', `/polls/${p.data?.id}/vote`, 'voter1', { payload: { scores: { [a]: 9, [b]: 1 } } })
			if (r.status === 200) storedVotes++
			await api('POST', `/polls/${p.data?.id}/close`, 'owner')
			r = await api('GET', `/polls/${p.data?.id}/results`, 'voter1')
			check(`${what}: an average of 1 is ${outcome}`, r.data?.outcome === outcome && r.data?.maxAverageResistanceAllowed === stored / 10, JSON.stringify(r.data))
		}
		r = await createPoll('owner', { title: 'IT Konsent leer', mode: 'consent', options: [' ', ''] })
		check('ballot: a consent poll without any option is refused (400)', r.status === 400, `HTTP ${r.status}`)
		r = await createPoll('owner', { title: 'IT Konsent eins', mode: 'consent', options: ['Antrag'] })
		check('ballot: a consent poll with one option is created (201)', r.status === 201, `HTTP ${r.status}`)

		// a broken ballot written straight into the table, as an older version could store it
		const pr = await createPoll('owner', { title: 'IT Kaputt', mode: 'ranked_choice' })
		const idr = pr.data?.id
		const [o1, o2] = await options(idr)
		r = await api('POST', `/polls/${idr}/vote`, 'voter2', { payload: { ranking: [o1, o2] } })
		check('broken: voter2 votes in the ranked poll (200)', r.status === 200, `HTTP ${r.status}`)
		const ins = `<?php
require_once '/var/www/html/lib/base.php';
$db = \\OC::$server->get(\\OCP\\IDBConnection::class);
$qb = $db->getQueryBuilder();
$qb->insert('himitsu_votes')->values([
    'id' => $qb->createNamedParameter(4294967296 + random_int(1, 1000000000), \\OCP\\DB\\QueryBuilder\\IQueryBuilder::PARAM_INT),
    'poll_id' => $qb->createNamedParameter((int)$argv[1], \\OCP\\DB\\QueryBuilder\\IQueryBuilder::PARAM_INT),
    'token_hash' => $qb->createNamedParameter(hash('sha256', 'broken-ballot')),
    'payload' => $qb->createNamedParameter('{"ranking":"x"}'),
])->executeStatement();
echo "BROKEN inserted\\n";
`
		let o = ''
		try {
			o = execFileSync('docker', ['exec', '-i', '-u', 'www-data', '-w', '/var/www/html', CONTAINER, 'php', '--', String(idr)], { input: ins, encoding: 'utf8' })
		} catch (e) {
			o = `${e.stdout || ''} ${e.message.split('\n')[0]}`
		}
		check('broken: a {"ranking":"x"} ballot is in the table', o.includes('BROKEN inserted'), o.trim())
		r = await api('POST', `/polls/${idr}/close`, 'owner')
		check('broken: owner closes the poll (200)', r.status === 200, `HTTP ${r.status}`)
		r = await api('GET', `/polls/${idr}/results`, 'voter2')
		check('broken: results still open (200) and count only the proper ballot', r.status === 200 && r.data?.turnout?.voted === 1 && r.data?.turnout?.invalid === 1 && r.data?.winnerOptionId === o1, `HTTP ${r.status} ${JSON.stringify(r.data?.turnout)}`)
		r = await api('GET', `/polls/${idr}/results/export`, 'voter2')
		check('broken: CSV export still works (200)', r.status === 200 && /^text\/csv/.test(r.headers['content-type'] || ''), `HTTP ${r.status}`)
		r = await api('DELETE', `/polls/${idr}`, 'owner')
		check('broken: owner still deletes the poll (200)', r.status === 200, `HTTP ${r.status} ${JSON.stringify(r.data)}`)
	}

	// 10b. votes under sequential ids, in the order of arrival, lose that order in the next background job run,
	// which rewrites the votes of every poll with votes not shuffled yet in random order
	const lv = readFileSync(fileURLToPath(new URL('./legacy-votes.php', import.meta.url)))
	const legacy = (...a) => {
		let o = ''
		try {
			o = execFileSync('docker', ['exec', '-i', '-u', 'www-data', '-w', '/var/www/html', CONTAINER, 'php', '--', ...a], { input: lv, encoding: 'utf8' })
		} catch (e) {
			o = `${e.stdout || ''} ${e.message.split('\n')[0]}`
		}
		return o.split('\n').find((x) => x.startsWith('LEGACY')) || `no LEGACY line: ${o.trim()}`
	}
	/** What the votes table holds: its columns, the unique index, and how many votes carry which mark. */
	const votesState = () => {
		const l = legacy('state')
		const m = l.match(/^LEGACY state (\S+) unique=(\w+) rows=(\d+) zero=(\d+) one=(\d+) other=(\d+) digest=(\w+)$/)
		return m ? { columns: m[1], unique: m[2], rows: +m[3], zero: +m[4], one: +m[5], other: +m[6], digest: m[7], line: l } : { line: l }
	}
	const runJob = () => {
		try {
			const jobs = JSON.parse(occ('background-job:list', '--class=OCA\\Himitsu\\BackgroundJob\\CloseExpiredPollsJob', '--output=json'))
			occ('background-job:execute', String(jobs[0]?.id), '--force-execute')
		} catch (e) {
			console.log(`background-job:execute failed: ${e.message.split('\n')[0]}`)
		}
	}
	{
		const seeded = legacy('seed', String(lim?.id ?? 0))
		check('legacy: 40 votes in the order of arrival seeded', seeded === 'LEGACY seeded 40', seeded)
		if (seeded === 'LEGACY seeded 40') storedVotes += 40
		runJob()
		const after = legacy('check')
		check('legacy: the background job removed the order (ids and physical order) of these votes, payloads kept', after === 'LEGACY ok', after)
	}

	// 10c. two votes of one person at the same moment, and a database error while a vote is stored: the log never
	// shows the account together with the ballot or its token, not even at its most talkative
	{
		const dv = readFileSync(fileURLToPath(new URL('./double-vote.php', import.meta.url)))
		const phpArgs = (a) => ['exec', '-i', '-u', 'www-data', '-w', '/var/www/html', CONTAINER, 'php', '--', ...a.map(String)]
		const double = (...a) => {
			try {
				return execFileSync('docker', phpArgs(a), { input: dv, encoding: 'utf8' }).split('\n').find((x) => x.startsWith('DOUBLE')) || 'no DOUBLE line'
			} catch (e) {
				return `${e.stdout || ''} ${e.message.split('\n')[0]}`
			}
		}
		/** The first vote in an open transaction: resolves once it is inserted; done resolves with the commit. */
		const hold = (...a) => new Promise((resolve, reject) => {
			const p = spawn('docker', phpArgs(['hold', ...a]), { stdio: ['pipe', 'pipe', 'inherit'] })
			let text = ''
			const done = new Promise((r2) => p.on('close', () => { r2(/DOUBLE committed/.test(text)); reject(new Error(`hold ended: ${text}`)) }))
			p.stdout.on('data', (c) => { text += c; if (/DOUBLE held/.test(text)) resolve({ done }) })
			p.stdin.end(dv)
		})
		const readLog = () => execFileSync('docker', ['exec', CONTAINER, 'cat', '/var/www/html/data/nextcloud.log'], { encoding: 'utf8', maxBuffer: 1 << 28 }).split('\n').filter(Boolean)
		const sqlite = occ('config:system:get', 'dbtype').trim().startsWith('sqlite')

		const dp = await createPoll('voter2', { title: 'IT Doppelstimme' })
		const id = dp.data?.id
		const [a, b] = await options(id, 'voter2')
		const tokens = ['voter1', 'voter2'].map((u) => double('token', id, u).split(' ')[2])
		check('double vote: poll and tokens ready', Number.isInteger(id) && tokens.every((t) => /^[0-9a-f]{64}$/.test(t || '')), JSON.stringify(tokens))
		const start = readLog().length
		occ('config:system:set', 'db.log_exceptions', '--value=true', '--type=boolean')
		occ('config:system:set', 'loglevel', '--value=0', '--type=integer')
		await sleep(2500) // the web server may keep the old config.php for two seconds
		try {
			let held = null
			let forced = true
			if (sqlite) {
				forced = double('trigger', id, 'voter1', a) === 'DOUBLE ok'
			} else {
				held = await hold(id, 'voter1', a, 3)
			}
			const t0 = Date.now()
			r = await api('POST', `/polls/${id}/vote`, 'voter1', { payload: { optionId: b } })
			const waited = Date.now() - t0
			if (sqlite) {
				forced = double('untrigger') === 'DOUBLE ok' && forced
			} else {
				forced = await held.done && waited > 1000
			}
			check('double vote: the second vote met the first one at the unique index', forced, `waited ${waited} ms`)
			check('double vote: the second vote gets the normal answer (403)', r.status === 403 && r.data?.error === 'Es wurde bereits abgestimmt', `HTTP ${r.status} ${r.text.slice(0, 200)}`)
			storedVotes++

			const broken = double('break')
			r = await api('POST', `/polls/${id}/vote`, 'voter2', { payload: { optionId: b } })
			const mended = double('mend')
			check('log: a database error while a vote is stored answers 500', broken === 'DOUBLE ok' && mended === 'DOUBLE ok' && r.status === 500, `${broken} ${mended} HTTP ${r.status}`)
			check('log: the error page names neither ballot nor token', !tokens.some((t) => r.text.includes(t)) && !/optionId/.test(r.text))
			r = await api('POST', `/polls/${id}/vote`, 'voter2', { payload: { optionId: b } })
			check('log: the same person votes once the database works again (200)', r.status === 200, `HTTP ${r.status} ${r.text.slice(0, 200)}`)
			if (r.status === 200) storedVotes++
		} finally {
			occ('config:system:set', 'loglevel', '--value=2', '--type=integer')
			occ('config:system:delete', 'db.log_exceptions')
		}
		const lines = readLog().slice(start).filter((l) => l.includes(`/polls/${id}/vote`))
		const entries = lines.map((l) => JSON.parse(l))
		check('log: the double vote and the database error left entries with the account', ['voter1', 'voter2'].every((u) => entries.some((e) => e.user === u && e.exception)), entries.map((e) => `${e.level} ${e.user} ${e.message}`.slice(0, 120)).join(' | '))
		const leaks = lines.filter((l) => /optionId/.test(l) || tokens.some((t) => l.includes(t.slice(0, 40))))
		check('log: no entry holds a ballot or a token', leaks.length === 0, `${leaks.length} of ${lines.length}: ${(leaks[0] || '').slice(0, 300)}`)
		r = await api('POST', `/polls/${id}/close`, 'voter2')
		r = await api('GET', `/polls/${id}/results`, 'voter2')
		const count = (o) => r.data?.counts?.find((x) => x.optionId === o)?.count
		check('double vote: the first vote counts, the second does not', r.data?.turnout?.voted === 2 && count(a) === 1 && count(b) === 1, JSON.stringify(r.data).slice(0, 400))
		runJob() // shuffles these two votes, see 11
	}

	// 10d. an account is deleted and its user id given away again. The id is all digits, which PHP turns into a number
	// as an array key.
	{
		const GONE = '4711'
		const addGone = () => {
			execFileSync('docker', ['exec', '-u', 'www-data', '-e', `OC_PASS=${PASS}`, CONTAINER, 'php', 'occ', 'user:add', '--password-from-env', '--display-name=IT Gone', '--group=team', GONE])
			occ('user:setting', GONE, 'core', 'lang', 'en')
		}
		const people = [GONE, 'voter1', 'owner'].map((id) => ({ type: 'user', id }))
		const vote = async (id, ...users) => {
			const [opt] = await options(id, users[0])
			for (const u of users) {
				const v = await api('POST', `/polls/${id}/vote`, u, { payload: { optionId: opt } })
				check(`gone: ${u} votes in poll ${id} (200)`, v.status === 200, `HTTP ${v.status} ${v.text.slice(0, 200)}`)
				if (v.status === 200) storedVotes++
			}
		}
		const turnout = async (id, u) => { const t = (await api('GET', `/polls/${id}/results`, u)).data?.turnout; return `${t?.voted} of ${t?.eligible}` }
		const entries = async (id) => ((await api('GET', `/polls/${id}`, 'voter2')).data?.voters || []).map((v) => v.id).join()
		addGone()
		await api('POST', '/admin/settings', 'admin', { restricted: false, groups: [], users: [GONE, 'voter1'] })

		const own = (await createPoll(GONE, { title: 'IT Verwaist offen' })).data?.id // team: owner, voter1, voter2, 4711
		const ownClosed = (await createPoll(GONE, { title: 'IT Verwaist zu' })).data?.id
		const single = (await createPoll('voter2', { title: 'IT Einzeln offen', voters: people })).data?.id
		const singleClosed = (await createPoll('voter2', { title: 'IT Einzeln zu', voters: people })).data?.id
		const group = (await createPoll('voter2', { title: 'IT Gruppe offen' })).data?.id
		const groupClosed = (await createPoll('voter2', { title: 'IT Gruppe zu' })).data?.id
		await vote(own, GONE, 'voter1')
		await vote(ownClosed, 'voter1')
		await vote(single, GONE)
		await vote(singleClosed, GONE, 'voter1')
		await vote(group, GONE)
		await vote(groupClosed, GONE)
		await api('POST', `/polls/${ownClosed}/close`, GONE)
		for (const id of [singleClosed, groupClosed]) await api('POST', `/polls/${id}/close`, 'voter2')
		r = await api('GET', '/admin/polls', 'admin')
		check('orphans: none while every creator exists', r.status === 200 && JSON.stringify(r.data) === '[]', `HTTP ${r.status} ${r.text.slice(0, 200)}`)

		runJob()
		const votesBefore = votesState()
		occ('user:delete', GONE)
		const votesAfter = votesState()
		check('gone: no stored vote changes, so two backups do not show whose it was', votesBefore.digest?.length === 64 && votesAfter.line === votesBefore.line, `${votesBefore.line} | ${votesAfter.line}`)

		// its open poll is closed and its voters read the result
		r = await api('GET', `/polls/${own}`, 'voter1')
		check('gone: its open poll is closed, now', r.data?.status === 'closed' && near(r.data?.closedAt), `${r.data?.status} ${r.data?.closedAt}`)
		check('gone: and says why, unlike one that was closed before', r.data?.endedWithAccount === true && (await api('GET', `/polls/${ownClosed}`, 'voter1')).data?.endedWithAccount === false, JSON.stringify(r.data))
		const why = (await notificationsFor('voter2', own)).map((n) => n.message).join()
		check('gone: so does the notification', why === 'The poll ended early because the account of its creator was deleted.', why)
		check('gone: with the number of voters from before', await turnout(own, 'voter2') === '2 of 4', await turnout(own, 'voter2'))
		r = await api('GET', `/polls/${own}/results/export`, 'voter2')
		check('gone: voters export its CSV (200)', r.status === 200 && /^text\/csv/.test(r.headers['content-type'] || ''), `HTTP ${r.status}`)
		check('gone: voters are told that it ended', (await notificationsFor('voter2', own)).map((n) => n.subject).join() === 'Poll ended – result available: IT Verwaist offen', JSON.stringify((await notificationsFor('voter2', own)).map((n) => n.subject)))
		r = await api('POST', `/polls/${own}/vote`, 'voter2', { payload: { optionId: (await options(own, 'voter2'))[0] } })
		check('gone: nobody votes in it any more (403)', r.status === 403, `HTTP ${r.status}`)

		// its entry leaves the voter lists, closed polls keep their numbers
		check('gone: out of the voter lists', await entries(single) === 'voter1,owner' && await entries(singleClosed) === 'voter1,owner', `${await entries(single)} | ${await entries(singleClosed)}`)
		check('gone: other people\'s open polls stay open', (await api('GET', `/polls/${single}`, 'voter2')).data?.status === 'open' && (await api('GET', `/polls/${group}`, 'voter2')).data?.status === 'open')
		check('gone: closed polls keep their numbers', await turnout(singleClosed, 'voter1') === '2 of 3' && await turnout(groupClosed, 'voter1') === '1 of 4' && await turnout(ownClosed, 'voter1') === '1 of 4', [await turnout(singleClosed, 'voter1'), await turnout(groupClosed, 'voter1'), await turnout(ownClosed, 'voter1')].join(' | '))
		await sleep(3500) // occ took it out; the web server keeps the app's settings for up to three seconds
		r = await api('GET', '/admin/settings', 'admin')
		check('gone: out of the accounts that may use Himitsu', JSON.stringify(r.data?.allowedUsers?.map((u) => u.id)) === '["voter1"]', JSON.stringify(r.data?.allowedUsers))
		await api('POST', '/admin/settings', 'admin', { restricted: false, groups: [], users: [] })

		// another person gets the user id and joins the same group
		addGone()
		r = await api('GET', '/polls', GONE)
		const seen = (id) => r.data?.find((p) => p.id === id)
		check('new account: owns nothing', r.status === 200 && r.data.length > 0 && !r.data.some((p) => p.isOwner), JSON.stringify(r.data?.filter((p) => p.isOwner)))
		check('new account: has voted nowhere', !r.data?.some((p) => p.hasVoted) && seen(group)?.hasVoted === false && seen(groupClosed)?.hasVoted === false && seen(own)?.hasVoted === false, JSON.stringify(r.data?.filter((p) => p.hasVoted).map((p) => p.title)))
		check('new account: the old single entries do not let it in', !seen(single) && !seen(singleClosed))
		for (const id of [single, singleClosed]) {
			r = await api('GET', `/polls/${id}`, GONE)
			check('new account: nor by the address (404)', r.status === 404, `HTTP ${r.status}`)
		}
		r = await api('DELETE', `/polls/${own}`, GONE)
		check('new account: cannot delete the old poll (403)', r.status === 403 && (await api('GET', `/polls/${own}`, 'voter1')).status === 200, `HTTP ${r.status}`)
		await vote(group, GONE)
		r = await api('POST', `/polls/${group}/vote`, GONE, { payload: { optionId: (await options(group, GONE))[0] } })
		check('new account: but only once (403)', r.status === 403, `HTTP ${r.status}`)
		await api('POST', `/polls/${group}/close`, 'voter2')
		check('gone: its vote still counts beside that of the new account', await turnout(group, 'voter2') === '2 of 4', await turnout(group, 'voter2'))

		// administrators: number and day only, and delete
		const legacyOrphan = (await createPoll('voter2', { title: 'IT Verwaist von früher' })).data?.id
		await vote(legacyOrphan, 'voter1')
		const l = orphans('orphan', String(legacyOrphan))
		check('orphans: a poll whose creator was deleted while Himitsu was off', l === 'ok', l)
		r = await api('GET', '/admin/polls', 'admin')
		check('orphans: an administrator sees number and day of creation, nothing else', r.status === 200 && JSON.stringify(r.data?.map((p) => [Object.keys(p).join(), p.id])) === JSON.stringify([own, ownClosed, legacyOrphan].map((id) => ['id,createdAt', id])) && r.data.every((p) => near(p.createdAt + 0) || p.createdAt > Date.now() / 1000 - 3600), r.text.slice(0, 400))
		for (const [m, p] of [['GET', '/admin/polls'], ['DELETE', `/admin/polls/${own}`]]) {
			r = await api(m, p, 'voter1')
			check(`orphans: ${m} refused to everybody else (403)`, r.status === 403, `HTTP ${r.status}`)
		}
		const owned = await api('DELETE', `/admin/polls/${groupClosed}`, 'admin')
		const missing = await api('DELETE', '/admin/polls/99999999', 'admin')
		check('orphans: a poll with a creator answers like a missing one (404) and stays', owned.status === 404 && missing.status === 404 && owned.text === missing.text && (await api('GET', `/polls/${groupClosed}`, 'voter2')).status === 200, `${owned.status} ${owned.text} | ${missing.status} ${missing.text}`)
		await request(MAIL, 'DELETE', '/api/v1/messages')
		for (const [id, title, votes, to] of [[own, 'IT Verwaist offen', 2, 'owner,voter1,voter2'], [legacyOrphan, 'IT Verwaist von früher', 1, 'owner,voter1,voter2']]) {
			r = await api('DELETE', `/admin/polls/${id}`, 'admin')
			check(`orphans: "${title}" deleted (200), the answer tells nothing`, r.status === 200 && r.text === '{"success":true}', `HTTP ${r.status} ${r.text.slice(0, 200)}`)
			if (r.status === 200) storedVotes -= votes
			let got = []
			for (let i = 0; i < 20; i++) {
				got = (await mails()).filter((m) => (m.Subject || '').includes(title)).flatMap((m) => (m.To || []).map((t) => t.Address.split('@')[0])).sort()
				if (got.length >= 3) break
				await sleep(500)
			}
			check(`orphans: "${title}": its result went to the voters first`, got.join() === to, got.join())
			check(`orphans: "${title}": and into their notifications`, (await notificationsFor('voter2', id)).map((n) => n.subject).join() === `Result (poll deleted): ${title}`, JSON.stringify((await notificationsFor('voter2', id)).map((n) => n.subject)))
			check(`orphans: "${title}" is gone (404)`, (await api('GET', `/polls/${id}`, 'voter1')).status === 404)
		}
		r = await api('GET', '/admin/polls', 'admin')
		check('orphans: only the third is left', JSON.stringify(r.data?.map((p) => p.id)) === JSON.stringify([ownClosed]), r.text.slice(0, 200))
		occ('user:delete', GONE)
		runJob() // shuffles the votes of this part, see 11
	}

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
	check('secrecy: himitsu_votes holds no user id, no time and no order (columns, values, row count, all shuffled, random ids)', line === 'VOTES-CHECK ok', line)

	// 12. new files on the database of the version before (the migration runs only with a new <version>), then the upgrade
	{
		const l = closedFacts('drop')
		check('upgrade: database without the columns for closing', l === 'CLOSED-FACTS ok', l)
		const before = await createPoll('voter2', { title: 'IT vor der Migration' })
		r = await api('POST', `/polls/${before.data?.id}/close`, 'voter2')
		check('upgrade: a poll still closes without them (200), without a time', r.status === 200 && r.data?.status === 'closed' && r.data?.closedAt === null, `HTTP ${r.status} ${JSON.stringify(r.data)}`)
		r = await api('GET', `/polls/${before.data?.id}/results`, 'voter2')
		check('upgrade: and shows its results (200)', r.status === 200 && r.data?.turnout?.eligible === 3, `HTTP ${r.status}`)

		// the votes table as an older version left it: created_at with times of casting, no needs_shuffle
		const OLD = 'created_at,id,payload,poll_id,token_hash'
		const NEW = 'id,needs_shuffle,payload,poll_id,token_hash'
		const v0 = votesState()
		const old = legacy('old')
		const v1 = votesState()
		check('upgrade: votes table of the version before, every vote with a time', old === `LEGACY old ${v0.rows}` && v1.columns === OLD && v1.unique === 'yes' && v1.other === v0.rows && v1.digest === v0.digest, `${old} | ${v0.line} | ${v1.line}`)
		const vp = await createPoll('voter2', { title: 'IT Stimme vor der Migration' })
		const vote = { payload: { optionId: (await options(vp.data?.id, 'voter2'))[0] } }
		r = await api('POST', `/polls/${vp.data?.id}/vote`, 'voter1', vote)
		check('upgrade: voting works before the migration (200)', r.status === 200, `HTTP ${r.status} ${JSON.stringify(r.data)}`)
		r = await api('POST', `/polls/${vp.data?.id}/vote`, 'voter1', vote)
		check('upgrade: a second vote is refused before the migration (403)', r.status === 403, `HTTP ${r.status}`)
		const v2 = votesState()
		check('upgrade: that vote carries the mark 1, not a time', v2.rows === v1.rows + 1 && v2.one === 1 && v2.other === v1.rows, v2.line)
		runJob()
		const v3 = votesState()
		check('upgrade: the background job shuffles before the migration too', v3.columns === OLD && v3.zero === v2.rows && v3.digest === v2.digest, v3.line)
		const old2 = legacy('old')
		check('upgrade: the votes have their times again', old2 === `LEGACY old ${v2.rows}` && votesState().other === v2.rows, old2)
		let up = ''
		try {
			occ('config:app:set', 'himitsu', 'installed_version', '--value=0.6.9')
			up = occ('upgrade')
		} catch (e) {
			up = `${e.stdout || ''} ${e.message.split('\n')[0]}`
		}
		check('upgrade: occ upgrade updates himitsu', /Updated <himitsu>/.test(up) && /Update successful/.test(up), up.trim().split('\n').slice(-4).join(' | '))
		r = await api('GET', `/polls/${before.data?.id}`, 'voter2')
		check('upgrade: the poll closed before it stays readable, without a time', r.status === 200 && r.data?.status === 'closed' && r.data?.closedAt === null, `HTTP ${r.status}`)
		const v4 = votesState()
		check('upgrade: created_at is gone, needs_shuffle there, the unique index holds', v4.columns === NEW && v4.unique === 'yes', v4.line)
		check('upgrade: every vote kept, same content, all marked as not shuffled yet', v4.rows === v2.rows && v4.digest === v2.digest && v4.one === v2.rows, v4.line)
		runJob()
		const v5 = votesState()
		check('upgrade: the next job run shuffles them all once, same number and content', v5.rows === v2.rows && v5.digest === v2.digest && v5.zero === v2.rows, v5.line)
		const shuffled = legacy('check')
		check('upgrade: neither ids nor physical order show the arrival any more', shuffled === 'LEGACY ok', shuffled)
		r = await api('POST', `/polls/${vp.data?.id}/vote`, 'voter1', vote)
		check('upgrade: who voted before it cannot vote again (403)', r.status === 403, `HTTP ${r.status}`)
		r = await api('POST', `/polls/${vp.data?.id}/vote`, 'voter2', vote)
		check('upgrade: others vote after it (200)', r.status === 200, `HTTP ${r.status} ${JSON.stringify(r.data)}`)
		await api('POST', `/polls/${vp.data?.id}/close`, 'voter2')
		r = await api('GET', `/polls/${vp.data?.id}/results`, 'voter1')
		check('upgrade: the result counts the votes from before and after', r.status === 200 && r.data?.turnout?.voted === 2, `HTTP ${r.status} ${JSON.stringify(r.data?.turnout)}`)
		const after = await createPoll('voter2', { title: 'IT nach der Migration' })
		r = await api('POST', `/polls/${after.data?.id}/close`, 'voter2')
		check('upgrade: a poll closed after it has its time', r.status === 200 && near(r.data?.closedAt), `HTTP ${r.status} ${JSON.stringify(r.data?.closedAt)}`)
		occ('group:adduser', 'team', 'outsider')
		r = await api('GET', `/polls/${after.data?.id}/results`, 'voter2')
		check('upgrade: and keeps its number of eligible voters', r.data?.turnout?.eligible === 3, JSON.stringify(r.data?.turnout))
	}

	// 13. removing the app keeps its data; the statements of docs/ADMIN.md remove them, and a new installation starts empty
	{
		const inside = (...cmd) => execFileSync('docker', ['exec', '-u', 'www-data', CONTAINER, ...cmd], { encoding: 'utf8' })
		const APPS = '/var/www/html/custom_apps/'
		const back = () => { inside('cp', '-a', '/tmp/himitsu-copy', APPS + 'himitsu'); occ('app:enable', 'himitsu') }
		inside('cp', '-a', APPS + 'himitsu', '/tmp/himitsu-copy')
		const full = orphans('tables')
		check('remove: four tables with rows before', /^options=[1-9]\d* polls=[1-9]\d* voters=[1-9]\d* votes=[1-9]\d*$/.test(full), full)
		occ('app:remove', 'himitsu')
		const gone = inside('sh', '-c', `test -e ${APPS}himitsu && echo there || echo gone`).trim()
		check('remove: the app is gone, every row stays', gone === 'gone' && orphans('tables') === full, `${gone} ${orphans('tables')}`)
		back()
		check('remove: installed again, the polls are back', orphans('tables') === full, orphans('tables'))
		occ('app:remove', 'himitsu')
		const doc = readFileSync(fileURLToPath(new URL('../../docs/ADMIN.md', import.meta.url)), 'utf8')
		const sql = (doc.match(/```sql\n([\s\S]*?)```/)?.[1] || '').split(';').map((s) => s.trim()).filter(Boolean)
		const ran = sql.map((s) => orphans('sql', s))
		check('remove: the documented statements run', sql.length > 0 && ran.every((x) => x === 'ok'), ran.join(' | '))
		check('remove: no table is left', orphans('tables') === '', orphans('tables'))
		await sleep(3500) // Nextcloud keeps the app config in memory for three seconds
		back()
		const fresh = orphans('tables')
		check('remove: a new installation creates empty tables', fresh === 'options=0 polls=0 voters=0 votes=0', fresh)
	}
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
