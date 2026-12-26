// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case layout: on a laptop, a tablet and a phone, light and dark, the list, the three wizard steps, a ballot of
// every kind (with its confirm dialog once), the results and the admin page: nothing runs past the screen
// sideways, every Himitsu button is at least 44 px high, and the background follows the colour scheme. The options
// include one long word, as German option texts often have. The ranked choice ballot also has long compounds: on the
// phone they break between syllables with a hyphen in the account's language; its confirm dialog shows the summary
// with a bold, flush heading and tight rows (Nextcloud's dt/dd styles do not leak in).

import { ADMIN, ADMIN_PAGE, TEAM, api, expect, expectEqual, expectLayout, expectScheme, openApp, press, runLanguage, tr } from '../lib/harness.mjs'
import { discardWizard, expectNoResultYet, fillBallot, openWizard, wizardStep1, wizardStep2, wizardStep3 } from '../lib/flows.mjs'

const RUN = Date.now().toString(36)
const LONG = ['Vorschlag A', 'Donaudampfschifffahrtsgesellschaftskapitänsmütze', 'Vorschlag C mit einer etwas längeren Beschreibung als die anderen']
// the ranked choice ballot: long German compounds that must hyphenate on the phone
const COMPOUND = 'Jahresabschlussfeier mit Kernarbeitszeitregelung und Arbeitgeberzuschuss'
const RANKED = [...LONG, COMPOUND]
// German syllables of the long words: a line may end inside one of these words only after a whole syllable
const SYLLABLES = {
	Jahresabschlussfeier: ['Jah', 'res', 'ab', 'schluss', 'fei', 'er'],
	Kernarbeitszeitregelung: ['Kern', 'ar', 'beits', 'zeit', 're', 'ge', 'lung'],
	Arbeitgeberzuschuss: ['Ar', 'beit', 'ge', 'ber', 'zu', 'schuss'],
	Donaudampfschifffahrtsgesellschaftskapitänsmütze: ['Do', 'nau', 'dampf', 'schiff', 'fahrts', 'ge', 'sell', 'schafts', 'ka', 'pi', 'täns', 'müt', 'ze'],
	// the words of LONG's third option (it shares the ballot)
	Vorschlag: ['Vor', 'schlag'], einer: ['ei', 'ner'], etwas: ['et', 'was'], längeren: ['län', 'ge', 'ren'],
	Grillabend: ['Grill', 'abend'], Garten: ['Gar', 'ten'], hinter: ['hin', 'ter'],
	Beschreibung: ['Be', 'schrei', 'bung'], anderen: ['an', 'de', 'ren'],
	// the case ballot: the poll's title and the options of its multiple choice
	Wohnungsbaugenossenschaft: ['Woh', 'nungs', 'bau', 'ge', 'nos', 'sen', 'schaft'],
	'Investitionsprogramm': ['In', 'ves', 'ti', 'ti', 'ons', 'pro', 'gramm'],
	Regenwasserzisterne: ['Re', 'gen', 'was', 'ser', 'zis', 'ter', 'ne'],
	Mitgliederwerkstatt: ['Mit', 'glie', 'der', 'werk', 'statt'],
	Gemeinschaftsgarten: ['Ge', 'mein', 'schafts', 'gar', 'ten'],
	Dachflächenphotovoltaikanlage: ['Dach', 'flä', 'chen', 'pho', 'to', 'vol', 'ta', 'ik', 'an', 'la', 'ge'],
	Elektrofahrräder: ['Elek', 'tro', 'fahr', 'rä', 'der'],
}
const APP_ROOT = '#content-vue'
const MODAL_ROOT = '.modal-container'

export async function layout(world) {
	const creator = 'e2e-voter'
	const ballots = []
	for (const [mode, extra] of [['simple_majority'], ['multiple_choice', { maxSelections: 2 }], ['resistance'], ['consent'], ['ranked_choice']]) {
		ballots.push(await world.poll(creator, { title: `E2E Layout ${mode} ${RUN}`, mode, options: mode === 'ranked_choice' ? RANKED : LONG, ...(extra || {}) }))
	}
	const res = await world.poll(creator, { title: `E2E Layout Ergebnis mit einem langen Titel, der umbrechen muss ${RUN}`, mode: 'ranked_choice', options: LONG })
	const ids = res.options.map((o) => o.id)
	await api(creator, 'POST', `/polls/${res.id}/vote`, { payload: { ranking: [ids[1], ids[0], ids[2]] } })
	await api('e2e-owner', 'POST', `/polls/${res.id}/vote`, { payload: { ranking: [ids[2], ids[0], ids[1]] } })
	// results with the winner badge next to ordinary option texts, and the resistance badge next to the long word
	// (created by e2e-owner: e2e-voter stays below 15 polls per run because of the create rate limit)
	const win = await world.poll('e2e-owner', { title: `E2E Layout Gewinner ${RUN}`, mode: 'simple_majority', options: ['Grillabend im Garten hinter dem Haus', 'Kino'] })
	const res2 = await world.poll('e2e-owner', { title: `E2E Layout Widerstand ${RUN}`, mode: 'resistance', options: LONG })
	for (const uid of ['e2e-owner', creator]) {
		await api(uid, 'POST', `/polls/${win.id}/vote`, { payload: { optionId: win.options[0].id } })
		await api(uid, 'POST', `/polls/${res2.id}/vote`, { payload: { scores: Object.fromEntries(res2.options.map((o, i) => [o.id, i === 1 ? 1 : 6])) } })
	}
	for (const poll of [res, win, res2]) await api(poll === res ? creator : 'e2e-owner', 'POST', `/polls/${poll.id}/close`)
	// the creator's own open poll after their vote: only the notice on the result
	await api(creator, 'POST', `/polls/${ballots[0].id}/vote`, { payload: { optionId: ballots[0].options[0].id } })
	// a tie between long option texts: both in the verdict, "Tied" chips beside them (voted by the two accounts with
	// the fewest votes per run, because of the vote rate limit)
	const tie = await world.poll('e2e-voter2', { title: `E2E Layout Gleichstand ${RUN}`, mode: 'simple_majority', options: LONG,
		voters: [{ type: 'group', id: TEAM }, { type: 'user', id: 'e2e-outsider' }] })
	await api('e2e-voter2', 'POST', `/polls/${tie.id}/vote`, { payload: { optionId: tie.options[1].id } })
	await api('e2e-outsider', 'POST', `/polls/${tie.id}/vote`, { payload: { optionId: tie.options[2].id } })
	await api('e2e-voter2', 'POST', `/polls/${tie.id}/close`)

	// a consent result with long proposals: passed, blocked and one passed with a concern (created by e2e-outsider, who
	// creates nothing else: create rate limit)
	const consent = await world.poll('e2e-outsider', { title: `E2E Layout Konsent-Ergebnis ${RUN}`, mode: 'consent', options: LONG,
		voters: ['e2e-outsider', 'e2e-owner', 'e2e-voter2'].map((id) => ({ type: 'user', id })) })
	await api('e2e-outsider', 'POST', `/polls/${consent.id}/vote`, { payload: { consent: Object.fromEntries(consent.options.map((o, i) => [o.id, ['yes', 'objection', 'reservation'][i]])) } })
	await api('e2e-outsider', 'POST', `/polls/${consent.id}/close`)

	// a runoff in three rounds with long names: option A (no vote) drops out, then a lot decides between two with one
	// vote each, then the compound wins
	const runoff = await world.poll('e2e-outsider', { title: `E2E Layout Los ${RUN}`, mode: 'ranked_choice', options: RANKED,
		voters: ['e2e-outsider', 'e2e-owner', 'e2e-voter2', 'e2e-voter'].map((id) => ({ type: 'user', id })) })
	for (const [uid, order] of [['e2e-outsider', [3, 0, 1, 2]], ['e2e-owner', [3, 0, 1, 2]], ['e2e-voter2', [1, 3, 0, 2]], ['e2e-voter', [2, 3, 0, 1]]]) {
		await api(uid, 'POST', `/polls/${runoff.id}/vote`, { payload: { ranking: order.map((i) => runoff.options[i].id) } })
	}
	await api('e2e-outsider', 'POST', `/polls/${runoff.id}/close`)

	// multiple choice with long options: one ahead (its badge beside or below the long name), and a tie for first place
	const choices = [`${LONG[1]} ${COMPOUND}`, LONG[1], LONG[2], 'Kino']
	const [most, shared] = await Promise.all([['Meiste Stimmen', [0]], ['Geteilter erster Platz', [0, 1]]].map(async ([title, second]) => {
		const poll = await world.poll('e2e-owner', { title: `E2E Layout ${title} ${RUN}`, mode: 'multiple_choice', maxSelections: 3, options: choices })
		for (const [uid, selected] of [['e2e-owner', [0, 1, 2]], ['e2e-voter2', second]]) {
			await api(uid, 'POST', `/polls/${poll.id}/vote`, { payload: { selected: selected.map((i) => poll.options[i].id) } })
		}
		await api('e2e-owner', 'POST', `/polls/${poll.id}/close`)
		return poll
	}))

	for (const device of ['laptop', 'tablet', 'phone']) {
		for (const scheme of ['light', 'dark']) {
			const page = await world.page('e2e-owner', device, scheme)
			await openApp(page, '/')
			await page.locator('.sv-vote-card').first().waitFor()
			await expectLayout(page, APP_ROOT, 'list')
			await expectScheme(page, APP_ROOT, scheme, 'list')

			const wiz = await openWizard(page)
			await expectLayout(page, MODAL_ROOT, 'wizard step 1')
			await expectScheme(page, '.sv-create', scheme, 'wizard')
			await wizardStep1(page, wiz, { title: 'E2E Layout Assistent', mode: 'consent', people: ['e2e-outsider'], count: 4 })
			await expectLayout(page, MODAL_ROOT, 'wizard step 2')
			await wizardStep2(page, wiz, LONG, 'consent')
			await wizardStep3(page, wiz, 'consent', LONG, false)
			await expectLayout(page, MODAL_ROOT, 'wizard step 3')
			await discardWizard(page, wiz)

			for (const poll of ballots) {
				await openApp(page, '/poll/' + poll.id)
				await page.locator('.vote-form').waitFor()
				await expectLayout(page, APP_ROOT, `ballot ${poll.mode}`)
				if (poll.mode === 'consent') {
					await fillBallot(page, poll, Object.fromEntries(LONG.map((text) => [text, 'yes'])))
					await press(page, page.locator('.vote-form .sv-submit'))
					await page.locator('.sv-dialog').waitFor()
					await expectLayout(page, APP_ROOT, 'confirm dialog')
					await press(page, page.locator('.sv-dialog').getByRole('button', { name: tr('Cancel') }))
				}
				if (poll.mode === 'ranked_choice') {
					await expectHyphenation(page, device)
					await press(page, page.locator('.vote-form').getByRole('button', { name: tr('This order is fine') }))
					await press(page, page.locator('.vote-form .sv-submit'))
					await page.locator('.sv-dialog').waitFor()
					await expectLayout(page, APP_ROOT, 'confirm dialog ranked')
					await expectSummary(page)
					await press(page, page.locator('.sv-dialog').getByRole('button', { name: tr('Cancel') }))
					await page.locator('.sv-dialog').waitFor({ state: 'detached' })
				}
			}
			await expectScheme(page, APP_ROOT, scheme, 'ballot')

			for (const [poll, what] of [[res, 'results ranked'], [win, 'results winner'], [res2, 'results resistance'], [tie, 'results tie'], [consent, 'results consent'], [most, 'results most votes'], [shared, 'results most votes shared'], [runoff, 'results runoff']]) {
				await openApp(page, '/poll/' + poll.id)
				await page.locator('.results-view').waitFor()
				await expectLayout(page, APP_ROOT, what)
				await expectNames(page, device, what, { tie: 2, winner: 1, resistance: 1, consent: 1 }[what.split(' ')[1]] || 0)
				if (poll === most || poll === shared) await expectShares(page, device, what, poll === most)
				if ([res, win, tie, runoff].includes(poll)) await expectFigures(page, device, what)
				if (poll === runoff) await expectRounds(page, what)
				if (poll === tie) {
					expectEqual(await page.locator('.results-view .sv-bar-row .sv-chip', { hasText: tr('Tied') }).count(), 2, `${page.e2eLabel} ${what}: chips`)
				}
			}
			await page.context().close()

			const voted = await world.page(creator, device, scheme)
			await openApp(voted, '/poll/' + ballots[0].id)
			await expectNoResultYet(voted, true, `${voted.e2eLabel} after the vote`)
			await expectLayout(voted, APP_ROOT, 'after the vote')
			await expectScheme(voted, APP_ROOT, scheme, 'after the vote')
			await voted.context().close()

			const admin = await world.page(ADMIN, device, scheme)
			await admin.goto(ADMIN_PAGE)
			const s = admin.locator('.settings-section').filter({ hasText: tr('Himitsu – Access') }).first()
			await s.waitFor()
			await s.evaluate((el) => el.setAttribute('data-e2e-root', ''))
			await expectLayout(admin, '[data-e2e-root]', 'admin page')
			await expectScheme(admin, '[data-e2e-root]', scheme, 'admin page')
			await admin.context().close()
		}
	}
}

/** Ranked choice: a sentence under each round in which an option drops out, none under the last; nearer to its own round. */
async function expectRounds(page, what) {
	const label = `${page.e2eLabel} ${what}`
	const rounds = await page.locator('.results-view .sv-round').evaluateAll((els) => els.map((el, i) => {
		const p = el.querySelector('.sv-round__out')
		const next = els[i + 1]?.querySelector('.sv-round__title')
		if (!p) return { text: '' }
		const box = p.getBoundingClientRect()
		return { text: p.textContent.trim(), above: box.top - p.previousElementSibling.getBoundingClientRect().bottom, below: next.getBoundingClientRect().top - box.bottom, hyphens: getComputedStyle(p).hyphens }
	}))
	const q = (option) => tr('“{option}”', { option })
	const lot = (out, other) => tr('{option} drops out: tied with {others}, decided by lot.', { option: q(out), others: q(other) })
	expectEqual(rounds.length, 3, `${label}: rounds`)
	expectEqual([rounds[0].text, rounds[2].text], [tr('{option} drops out.', { option: q(RANKED[0]) }), ''], `${label}: first and last round`)
	expect([lot(RANKED[1], RANKED[2]), lot(RANKED[2], RANKED[1])].includes(rounds[1].text), `${label}: the lot in round 2`, rounds[1].text)
	for (const r of rounds.slice(0, 2)) expect(r.hyphens === 'auto' && r.above >= 0 && r.above < r.below, `${label}: place of the sentence`, r)
}

/** Count and share ("1 of 2 · 50 %") stand below the name on a phone, beside it elsewhere. */
async function expectFigures(page, device, what) {
	const rows = await page.locator('.results-view .sv-bar-row').evaluateAll((els) => els.map((el) => {
		const [name, pct] = ['.sv-br-name', '.sv-br-pct'].map((s) => el.querySelector(s).getBoundingClientRect())
		return { below: pct.top >= name.bottom, beside: pct.left >= name.right }
	}))
	expect(rows.length > 0 && rows.every((r) => (device === 'phone' ? r.below : r.beside)), `${page.e2eLabel} ${what}: place of the figures`, rows)
}

/** Multiple choice: the figures in their place; the badge only on a single most chosen option. */
async function expectShares(page, device, what, marked) {
	const label = `${page.e2eLabel} ${what}`
	const view = page.locator('.results-view')
	expectEqual([await view.locator('.sv-win-badge').count(), await view.locator('.is-win').count()], marked ? [1, 1] : [0, 0], `${label}: marks`)
	expectEqual((await view.innerText()).includes(tr('Several options share the most votes, so none is highlighted.')), !marked, `${label}: says why none is highlighted`)
	const rows = await view.locator('.sv-bar-row').evaluateAll((els) => els.map((el) => {
		return { fill: el.querySelector('.sv-fill').getBoundingClientRect().width / el.querySelector('.sv-track').getBoundingClientRect().width }
	}))
	await expectFigures(page, device, what)
	expect(Math.abs(rows[0].fill - 1) < 0.01 && rows.at(-1).fill === 0, `${label}: bars as long as the share`, rows)
}

/**
 * Option names of a result: a badge stands beside its name when both fit on one line, else below it, and the name then
 * has the whole width up to the figure; the winner's check mark is level with the first line; on the phone at least
 * `below` badges are below their names, and in German no line ends inside a syllable.
 */
async function expectNames(page, device, what, below) {
	const label = `${page.e2eLabel} ${what}`
	const names = await page.locator('.results-view').locator('.sv-br-text, .sv-consent-head .sv-t-h3').evaluateAll((els) => els.map((el) => {
		const box = el.closest('.sv-br-head, .sv-consent-head')
		const badge = box.querySelector('.sv-win-badge, .sv-chip')
		const ico = el.querySelector('.sv-win-ico')
		const pct = box.querySelector('.sv-br-pct')
		const range = document.createRange()
		range.selectNodeContents([...el.childNodes].find((n) => n.nodeType === Node.TEXT_NODE && n.data.trim()))
		const lines = [...range.getClientRects()].filter((r) => r.width > 0)
		const t = el.getBoundingClientRect()
		const b = badge && badge.getBoundingClientRect()
		const i = ico && ico.getBoundingClientRect()
		const p = pct && pct.getBoundingClientRect()
		const h = box.getBoundingClientRect()
		// the room for name and badge: up to the figure when that stands beside them
		const right = p && p.left >= box.querySelector('.sv-br-name').getBoundingClientRect().right ? p.left - 8 : h.right
		return {
			name: el.textContent.trim().slice(0, 20),
			lines: new Set(lines.map((r) => Math.round(r.top))).size,
			badge: !b ? 'none' : b.top >= t.bottom ? 'below' : b.left >= t.right && b.top < t.bottom && b.bottom > t.top ? 'beside' : 'over',
			badgeLeft: b ? b.left - h.left : 0,
			width: right - t.left - t.width,
			fits: b ? t.width + 10 + b.width <= right - h.left : null,
			icon: i ? Math.abs((i.top + i.bottom) / 2 - (lines[0].top + lines[0].bottom) / 2) : 0,
			iconGap: i ? lines[0].left - i.right : 7,
		}
	}))
	for (const n of names) {
		expect(n.badge !== 'over', `${label}: a badge lies over the name`, n)
		if (n.lines > 1) expect(n.badge !== 'beside' && n.width <= 1.5, `${label}: a badge or a gap takes width from a wrapped name`, n)
		if (n.badge === 'below') expect(!n.fits && n.badgeLeft <= 1, `${label}: a badge below its name although both fit on one line, or not flush left`, n)
		expect(n.icon <= 1.5 && n.iconGap >= 6 && n.iconGap <= 8, `${label}: the check mark is not level with the first line`, n)
	}
	if (device === 'phone') expect(names.filter((n) => n.badge === 'below').length >= below, `${label}: fewer than ${below} badges below their names`, names)
	if (device === 'laptop' && below) expect(names.some((n) => n.badge === 'beside'), `${label}: no badge beside its name`, names)
	const verdict = page.locator('.results-view .sv-verdict')
	if (await verdict.count()) expectEqual(await verdict.evaluate((el) => getComputedStyle(el).hyphens), 'auto', `${label}: hyphens of the verdict`)
	if (device === 'phone' && runLanguage() !== 'en') await expectSyllables(page, '.results-view .sv-br-text, .results-view .sv-consent-head .sv-t-h3', label)
}

/** The summary of the confirm dialog: bold heading flush with the rows, no padding from Nextcloud, rows ≤ 8 px apart. */
async function expectSummary(page) {
	const m = await page.locator('.sv-dialog__summary').evaluate((dl) => {
		const dt = dl.querySelector('dt')
		const dds = [...dl.querySelectorAll('dd')]
		const cs = getComputedStyle(dt)
		const gaps = dds.slice(1).map((dd, i) => Math.round(dd.getBoundingClientRect().top - dds[i].getBoundingClientRect().bottom))
		return {
			weight: Number(cs.fontWeight),
			indent: Math.abs(dt.getBoundingClientRect().left - dds[0].getBoundingClientRect().left),
			padding: [dt, ...dds].map((el) => getComputedStyle(el).padding).filter((p) => p !== '0px'),
			gaps,
		}
	})
	const what = `${page.e2eLabel} confirm summary`
	expect(m.weight >= 700, `${what}: "Your choice" is not bold`, m)
	expect(m.indent <= 1, `${what}: "Your choice" is indented against the rows`, m)
	expect(m.padding.length === 0, `${what}: dt/dd keep a padding`, m)
	expect(m.gaps.length > 0 && m.gaps.every((g) => g <= 8), `${what}: rows more than 8 px apart`, m)
}

/*
 * The ranked choice ballot hyphenates option texts in the account's language: lang on .vote-form is the account
 * language, the labels have hyphens: auto, and on the phone (German run) a line ends inside a long word only after a
 * whole syllable (the browser's hyphen), never in the middle of one ("Jahresabschlussfe|ier").
 */
async function expectHyphenation(page, device) {
	const lang = runLanguage() === 'de_DE' ? 'de-DE' : runLanguage()
	expectEqual(await page.locator('.vote-form').getAttribute('lang'), lang, `${page.e2eLabel} ranked ballot: lang`)
	const hyphens = await page.locator('.vote-form .sv-lbl').first().evaluate((el) => getComputedStyle(el).hyphens)
	expectEqual(hyphens, 'auto', `${page.e2eLabel} ranked ballot: hyphens of an option text`)
	if (device !== 'phone' || runLanguage() === 'en') return
	const breaks = await expectSyllables(page, '.vote-form .sv-lbl', `${page.e2eLabel} ranked ballot`)
	expect(breaks.length > 0, `${page.e2eLabel} ranked ballot: no long word breaks on the phone (test text too short?)`, breaks)
}

/** Every line of the texts at `selector` that ends inside a word ends after a whole German syllable; returns these breaks. */
export async function expectSyllables(page, selector, label, more = {}) {
	const breaks = await page.locator(selector).evaluateAll((els) => els.flatMap((el) => {
		const node = [...el.childNodes].find((n) => n.nodeType === Node.TEXT_NODE && n.data.trim())
		const text = node.textContent
		const out = []
		let last = null
		for (let i = 0; i < text.length; i++) {
			const range = document.createRange()
			range.setStart(node, i)
			range.setEnd(node, i + 1)
			// the last non-empty box: a char right after a line break also reports an empty box at the line's end
			const rects = [...range.getClientRects()].filter((r) => r.width > 0)
			if (!rects.length) continue
			const top = Math.round(rects[rects.length - 1].top)
			if (last !== null && top > last + 2 && !/\s/.test(text[i]) && !/[\s\-]/.test(text[i - 1])) {
				const start = text.lastIndexOf(' ', i) + 1
				const end = text.indexOf(' ', i)
				out.push({ word: text.slice(start, end < 0 ? undefined : end), at: i - start })
			}
			last = top
		}
		return out
	}))
	const shown = breaks.map((b) => b.word.slice(0, b.at) + '|' + b.word.slice(b.at))
	for (const b of breaks) {
		const syl = more[b.word] || SYLLABLES[b.word]
		const ok = syl && syl.some((_, k) => k > 0 && syl.slice(0, k).join('').length === b.at)
		expect(ok, `${label}: a word breaks inside a syllable, not hyphenated`, shown)
	}
	return shown
}
