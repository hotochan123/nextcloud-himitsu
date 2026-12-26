#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Browser tests of Himitsu. Started by dev/e2e/run.sh inside the Playwright container; see dev/e2e/README.md.
//
//   wizard   the creator builds one poll per mode in the three-step wizard; the API confirms each
//   list     the poll list: sections, chips, filters, search, as creator, voter and outsider
//   vote     voting in all seven modes on laptop, tablet and phone; confirm dialog, limits, results,
//            hidden results, an outsider on a direct link, a voter who leaves the group with the ballot open
//   close    closing (dialog), results after closing, the closed section, CSV export, deleting
//   deadline a page left open past the deadline turns closed by itself, also under an open dialog; a late vote is refused
//            and the page shows the results; list and results of a poll whose deadline has just passed
//   admin    the admin page restricts access to a group; the outsider is locked out and let in again
//   ableVoters  with restricted access the wizard counts, names and offers only accounts that can vote
//   adminChips  12 long groups and 40 accounts on the admin page: the fields grow, nothing overlaps, every cross reached by wheel
//   layout   list, wizard, every ballot, results and the admin page on laptop, tablet and phone, light and
//            dark: nothing runs past the screen sideways, the background follows the scheme
//   reach    the confirm dialog of a ranked choice with 15 long options, reached only by wheel and swipe on laptop
//            (also at zoom 200 %), tablet and phone (also sideways), light and dark: title and buttons in view
//   sliders  a finger that lands on each of 12 resistance sliders and scrolls changes no value, on phone and tablet;
//            a tap, a sideways drag, a click and the arrow keys do
//   presets  consent and resistance start without answers: the button is locked until every option has one, the note
//            leads to the open option, 0 can be set by finger, mouse and keyboard, nothing moves while answering
//   ranking  a ranked choice is locked until the voter has moved an option or confirmed the order: phone dark by finger,
//            laptop light by mouse and by keyboard alone; nothing moves when it unlocks, the focus stays where one goes on
//   ballot   the ballot reads and works cleanly: a long ranking sorted by finger keeps the moved option in view (phone,
//            tablet), the confirm dialog holds the keyboard focus (laptop, also at zoom 200 %), title, options, values and
//            motions wrap well on the phone, multiple choice at its limit gives the reason once
//   ballotLimit  5 of 20 options picked in the middle of the list: the reason for the grey ones stays in view, covers neither the
//            row just picked, the last option, the button nor the focus; all devices, light and dark, only wheel and swipe
//   consentOne  consent on a single proposal, from the wizard (phone) to the vote and the result; changing the method
//            afterwards asks for two options and locks the preview; 51 options are refused with the reason (laptop)
//   buttons  colours (at rest, hover, focus, disabled), contrast and 44 px of every kind of button and control on laptop,
//            tablet and phone, light and dark; the close and delete dialogs show their whole labels, also in low windows;
//            the sticky filter bar over a long list
//   peopleSearch  the people search of the wizard fails (offline, server error, rate limit): the list says so and offers
//            "Try again", the own groups stay; phone dark, laptop light
//   orphans  24 polls of a deleted account on the admin page, every device, light and dark: the last one reached by wheel and
//            swipe, the dialog, Escape, deleting one after the other, the failed list, nothing without such polls
//   pollGone  a page left open over a poll that is gone: export, close and delete show "Poll not found"; an export that fails
//            otherwise keeps the result
//   accessLost  the admin takes the access away while the app is open: list, poll page, vote, close, delete and export show the page
//            "No access" as after a reload; the open wizard keeps its texts until it is closed; another 403 changes nothing
//   sourcesFailed  the own groups and teams of the wizard fail (500, offline), come late or the access is gone: said below the field
//            at once, nothing locked, "Try again"; the open list says that they are loading, then they appear by themselves
//   sourcesLong  the same with 14 people with long names in the open list: nobody is hidden behind the line that says so, every
//            message is reached by wheel and swipe; laptop, tablet, phone (also sideways)
//   sourcesStay  nobody in the open list moves when they come or fail: list above and below the field, scrolled or not
//   loadErrors  list, poll page, result, admin settings (loading and saving) and the count of the voters fail (error 500, offline): the
//            page says so with "Try again", which works; what is there stays; the timer's own reload stays silent
//   savedPlace  "Saving…" and "Saved" on the admin page stand at what was changed (switch, groups, accounts), whole in the window
//            also beside 12 groups and 40 accounts or an open list, and move nothing; every device, light and dark
//   deleteOpen  deleting an open poll: the dialog names the votes lost (0, 1, 2, unknown), opens once and complete, Cancel and
//            Escape; both buttons reached by wheel and swipe on every device, light and dark, also in a very low window
//   smallDialogs  the vote, close, delete (poll page and admin page) and discard dialogs look alike on every device: a box in the
//            middle, the close button level with the title, a long text scrolls inside; Cancel, the X and Escape give the focus back,
//            also while the dialog fades in and to a button the click did not focus; what accounts without an address get
//   voterField  the voter field of the wizard and the two of the admin page with long names: chips, typed text, name and focus
//            frame, Escape, and a list that stays inside the window, on phone, tablet (both also sideways) and laptop
//   pickerChosen  the same three fields offer only what can still be picked: double click, several people from one search,
//            what the list says when all is picked, Escape; phone and laptop, the wizard also on a tablet
//   searchReplaced  another name typed over a searched one, Enter before the answer: nobody of the earlier search is offered or
//            picked in the wizard and on the admin page, own groups stay, the list keeps its height; phone and laptop, the wizard also on a tablet
//   wizardLook  the wizard with long names and 12 options on every device: the head with the close button stays and hides what
//            scrolls, the buttons keep their place, one calendar symbol, summary, badge and syllables of the preview
//   wizardLimits  what the server would refuse is said at the field and locks the next step: every field of step 1 at once on
//            phone, tablet and laptop, a poll exactly at the limits
//   wizardValues  the values of the turnout field, a date typed in part, 101 voters, a deadline that passes in the preview
//   maxOptions  the typed limit of multiple choice stays while options come and go; step 2 says when there are fewer; 1 and 51
//            are named at the field; laptop and tablet light, phone dark
//   wizardEnd  step 2 with 15 and 50 options and the preview end where their content ends: scrolled on by wheel and finger, title,
//            close button and last button stay in view
//   history      the browser's own ways: from one poll straight to another, back and reload with a begun draft
//   wizardDraft  a begun wizard asks before it closes, on every device; nothing closes it while the poll is being created; a name
//            typed but not picked is named and holds step 1; nothing is called missing while the voters are counted
//   adminSearch  the account search of the admin page fails (offline, server error): the list says so and offers "Try again"
//   adminLeft  a name typed but not picked is named below the two fields of the admin page as in the wizard, clear of "Saved"
//            and "Not saved"; what their lists say without a hit; phone dark, laptop light
//   groupsSorted  own groups and teams with real names on the server: the wizard and the admin page list them by the name shown,
//            what is picked keeps its order; laptop light, phone dark
//   keyboard every page and dialog by keys alone, laptop light and phone dark: after each action the focus is where one goes
//            on, in view; the cross of a picked name leads to the search row of its field
//   urls     both URL forms (/apps/himitsu/ and /index.php/apps/himitsu/): list, a poll, Back, reload, a direct
//            link and an unknown path, laptop light and phone dark
//   storeshots  only on request (HIMITSU_E2E_ONLY=storeshots): the App Store pictures, laptop light and dark,
//            into <outputs>/store/<lang>/ (docs/RELEASE.md)
//
// Every case runs once per language: English, German "Du" (de), German "Sie" (de_DE) (HIMITSU_E2E_LANGS, default
// "en,de,de_DE"): the run
// sets the language of all test accounts and the browser locale, and the cases name texts through tr() (harness).
//
// Output: "ok <case> [<lang>]" or "FAIL <case> [<lang>]: <message>" per case, then "E2E <ok>/<failed>" over all
// languages. Exit 0 / 1 (2: no browser, no accounts, no login). Knobs: HIMITSU_E2E_ONLY=a,b (cases),
// HIMITSU_E2E_LANGS=en,de,de_DE, HIMITSU_E2E_TIMEOUT (s per case, default 180, the cases in SLOW two or three times that), HIMITSU_E2E_SELFTEST=fail|overflow
// (proves that a red case turns the run red).

import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ACCOUNTS, ADMIN, ADMIN_PASS, OUT, SELFTEST, URL_BASE, World, detectPageBase, expect, expectNoCreateLimit, login, provision, resetAccess, useLanguage } from './lib/harness.mjs'
import { wizard } from './cases/wizard.mjs'
import { list } from './cases/list.mjs'
import { vote } from './cases/vote.mjs'
import { close } from './cases/close.mjs'
import { deadline } from './cases/deadline.mjs'
import { verdict } from './cases/verdict.mjs'
import { admin, adminChips, ableVoters } from './cases/admin.mjs'
import { layout } from './cases/layout.mjs'
import { storeshots } from './cases/storeshots.mjs'
import { reach } from './cases/reach.mjs'
import { sliders } from './cases/sliders.mjs'
import { presets } from './cases/presets.mjs'
import { ranking } from './cases/ranking.mjs'
import { ballot, ballotLimit } from './cases/ballot.mjs'
import { urls } from './cases/urls.mjs'
import { buttons } from './cases/buttons.mjs'
import { peopleSearch } from './cases/peopleSearch.mjs'
import { voterField } from './cases/voterField.mjs'
import { pickerChosen } from './cases/pickerChosen.mjs'
import { searchReplaced } from './cases/searchReplaced.mjs'
import { wizardLook } from './cases/wizardLook.mjs'
import { wizardEnd } from './cases/wizardEnd.mjs'
import { wizardLimits, wizardValues } from './cases/wizardLimits.mjs'
import { maxOptions } from './cases/maxOptions.mjs'
import { wizardDraft } from './cases/wizardDraft.mjs'
import { adminSearch } from './cases/adminSearch.mjs'
import { adminLeft } from './cases/adminLeft.mjs'
import { consentOne } from './cases/consentOne.mjs'
import { orphans } from './cases/orphans.mjs'
import { deleteOpen } from './cases/deleteOpen.mjs'
import { smallDialogs } from './cases/smallDialogs.mjs'
import { pollGone } from './cases/pollGone.mjs'
import { loadErrors } from './cases/loadErrors.mjs'
import { savedPlace } from './cases/savedPlace.mjs'
import { listBack } from './cases/listBack.mjs'
import { history } from './cases/history.mjs'
import { keyboard } from './cases/keyboard.mjs'
import { groupsSorted } from './cases/groupsSorted.mjs'
import { accessLost } from './cases/accessLost.mjs'
import { sourcesFailed, sourcesLong, sourcesStay } from './cases/sourcesFailed.mjs'

const CASES = { wizard, list, vote, close, deadline, verdict, admin, adminChips, ableVoters, layout, reach, sliders, presets, ranking, ballot, ballotLimit, buttons, urls, consentOne, peopleSearch, voterField, pickerChosen, searchReplaced, wizardLook, wizardLimits, wizardValues, wizardEnd, maxOptions, wizardDraft, adminSearch, adminLeft, orphans, deleteOpen, smallDialogs, pollGone, storeshots, loadErrors, savedPlace, listBack, history, accessLost, sourcesFailed, sourcesLong, sourcesStay, groupsSorted, keyboard }
// cases that run only when HIMITSU_E2E_ONLY names them (not part of the check)
const ON_REQUEST = ['storeshots']
if (process.argv[2] === '--list') { // the cases of the check, one per line, for nc-factory's checks.mjs
	for (const name of Object.keys(CASES)) if (!ON_REQUEST.includes(name)) console.log(name)
	process.exit(0)
}
const only = (process.env.HIMITSU_E2E_ONLY || '').split(',').map((s) => s.trim()).filter(Boolean)
const limit = Math.max(10, Number(process.env.HIMITSU_E2E_TIMEOUT) || 180) * 1000
// layout walks every page six times (three devices, light and dark): about 65 s alone, over 180 s on a busy host
// orphans visits the admin page on eight screens: about 110 s on a busy host
// wizardLook types 12 options per device and scrolls the way a finger does: about 100 s
// voterField opens twelve pages, three at a time: about 65 s alone, over 360 s on a busy host
// listBack walks a long list on three devices at once, by wheel and swipe: about 90 s
// wizardLimits scrolls three devices the way a person does, wizardValues picks 101 entries, maxOptions
// types 12 to 18 options on three devices and scrolls them
// smallDialogs opens six dialogs on six screens and waits for each fade: about 65 s alone, 120 s with others beside it
// buttons walks five devices, light and dark: about 95 s alone, over 180 s with nine runs side by side; vote, reach and
// loadErrors: 100 to 130 s then
// accessLost opens twelve pages and fills four wizards: about 65 s alone
// adminLeft waits for "Saved" to go three times on two devices
// keyboard walks the whole app by Tab, eight pages, three at a time
const SLOW = { layout: 2, buttons: 2, vote: 2, reach: 2, loadErrors: 2, savedPlace: 2, listBack: 2, wizardLook: 2, wizardLimits: 2, wizardValues: 2, wizardEnd: 2, maxOptions: 3, wizardDraft: 2, orphans: 2, voterField: 3, pickerChosen: 2, smallDialogs: 2, accessLost: 2, sourcesFailed: 2, sourcesLong: 2, sourcesStay: 2, adminLeft: 2, keyboard: 2 }
const langs = (process.env.HIMITSU_E2E_LANGS || 'en,de,de_DE').split(',').map((s) => s.trim()).filter(Boolean)

if (!URL_BASE || !ADMIN_PASS) {
	console.error('HIMITSU_E2E_URL and HIMITSU_E2E_ADMIN_PASS are not set: start dev/e2e/run.sh, not this file')
	process.exit(2)
}
for (const lang of langs) {
	if (!['en', 'de', 'de_DE'].includes(lang)) {
		console.error(`unknown language "${lang}" (languages: en, de, de_DE)`)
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
	await expectNoCreateLimit()
	for (const uid of [...Object.keys(ACCOUNTS), ADMIN]) auth[uid] = await login(browser, uid)
} catch (e) {
	console.error('accounts, login or rate limit: ' + String(e.message || e).split('\n')[0])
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
		const caseLimit = limit * (SLOW[name] || 1)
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
				new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`case took longer than ${caseLimit / 1000} s`)), caseLimit) }),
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
