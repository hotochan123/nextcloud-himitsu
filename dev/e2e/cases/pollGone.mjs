// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Case pollGone: a page left open over a poll that was deleted elsewhere, or that the account is no longer part of.
// Exporting, closing and deleting then show "Poll not found" in the app, with a message, no dialog and the keyboard focus
// on "All polls". An export that fails for another reason keeps the result, says why and can be tried again.

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { OUT, TEAM, api, expect, expectEqual, expectLayout, expectScheme, openApp, press, runLanguage, setMember, tr, until } from '../lib/harness.mjs'

const RUN = Date.now().toString(36)
const OWNER = 'e2e-owner'
const VOTER = 'e2e-voter'

async function shot(page, name) {
	if (process.env.HIMITSU_E2E_SHOTS !== '1') return
	mkdirSync(join(OUT, 'pollGone-shots'), { recursive: true })
	await page.screenshot({ path: join(OUT, 'pollGone-shots', `${runLanguage()}-${name}.png`) })
}

const toasts = (page, text) => page.locator('.toastify, [class*="_toast_"]', { hasText: text })
const toast = (page, text) => toasts(page, text).first().waitFor()
const exportLink = (page) => page.getByRole('link', { name: tr('Export result as CSV') })

export async function pollGone(world) {
	const make = async (title, closed) => {
		const poll = await world.poll(OWNER, { title: `E2E Weg ${title} ${RUN}`, mode: 'simple_majority', options: ['Ja', 'Nein'] })
		if (closed) {
			await api(OWNER, 'POST', `/polls/${poll.id}/vote`, { payload: { optionId: poll.options[0].id } })
			await api(OWNER, 'POST', `/polls/${poll.id}/close`)
		}
		return poll
	}
	const drop = (poll) => api(OWNER, 'DELETE', '/polls/' + poll.id)
	const openPoll = async (uid, device, scheme, poll) => {
		const page = await world.page(uid, device, scheme)
		await openApp(page, '/poll/' + poll.id)
		await page.locator('.sv-head').waitFor()
		page.downloads = 0
		page.on('download', () => page.downloads++)
		return page
	}
	// the app says that the poll is gone, and nothing of the poll is left
	const expectGone = async (page, url, message, what) => {
		await page.locator('.sv-notice', { hasText: tr('Poll not found') }).waitFor()
		await toast(page, message)
		expectEqual(page.url(), url, `${what}: address`)
		expectEqual(await page.locator('.sv-head, .sv-panel, .sv-owner, .sv-confirm, .modal-mask').count(), 0, `${what}: parts of the poll or a dialog`)
		const back = page.locator('.sv-backbtn')
		await until(() => back.evaluate((el) => el === document.activeElement), `${what}: focus on "All polls"`, 5000, 50)
		await page.waitForTimeout(500) // nothing takes the focus away afterwards
		expect(await back.evaluate((el) => el === document.activeElement), `${what}: the focus moved on`)
	}

	const exportGone = async (device, scheme, uid, poll, vanish, what) => {
		const page = await openPoll(uid, device, scheme, poll)
		const url = page.url()
		await exportLink(page).waitFor()
		await vanish()
		await press(page, exportLink(page))
		await expectGone(page, url, tr('The result could not be exported.'), what)
		expectEqual(page.downloads, 0, `${what}: downloads`)
		await expectLayout(page, '.sv-page', what)
		await expectScheme(page, '.sv-page', scheme, what)
		await shot(page, `export-${device}`)
	}

	const exportFails = async () => {
		const poll = await make('Fehler', true)
		const page = await openPoll(OWNER, 'phone', 'light', poll)
		const link = exportLink(page)
		await link.waitFor()
		const pattern = '**/results/export'
		const stays = async (message, what) => {
			await toast(page, message)
			expect(await link.isVisible() && await page.locator('.results-view').isVisible(), `${what}: the result is gone`)
			expectEqual(page.downloads, 0, `${what}: downloads`)
		}
		for (const [what, answer, message] of [
			['403', (r) => r.fulfill({ status: 403, json: { error: tr('No access to Himitsu') } }), tr('No access to Himitsu')],
			['500', (r) => r.fulfill({ status: 500, contentType: 'text/html', body: '<html>' }), tr('The result could not be exported.')],
			['offline', (r) => r.abort(), tr('The result could not be exported.')],
		]) {
			await page.route(pattern, answer)
			await press(page, link)
			await stays(message, what)
			await page.unroute(pattern, answer)
			// closed, so that the next message is a new one
			await press(page, toasts(page, message).locator('button, .toast-close').first())
			await until(async () => (await toasts(page, message).count()) === 0, 'the message is closed')
		}
		// slow: the link shows it without moving anything, a second press asks nothing more, and the file comes once
		// (held back until both presses are done, however long they take on a busy host)
		let asked = 0
		let answer
		const pressed = new Promise((resolve) => { answer = resolve })
		await page.route(pattern, async (r) => {
			asked++
			await pressed
			await r.continue()
		})
		const place = async () => { const b = await link.boundingBox(); return [b.x, b.y, b.height] }
		const before = await place()
		const download = page.waitForEvent('download')
		await press(page, link)
		await until(async () => (await link.getAttribute('aria-busy')) === 'true' && await link.locator('.sv-spin').count() === 1, 'the link shows that it works', 5000, 20)
		expectEqual(await place(), before, 'place and height of the link while it works')
		await shot(page, 'export-busy')
		await press(page, link)
		answer()
		expectEqual((await download).suggestedFilename(), tr('poll-%s.csv', [poll.id]), 'file name after the failed tries')
		await until(async () => (await link.getAttribute('aria-busy')) === null, 'the link is at rest again')
		await page.waitForTimeout(300)
		expectEqual([asked, page.downloads], [1, 1], 'requests and downloads after two presses')
	}

	/** Opens the dialog of `button`, deletes the poll elsewhere, confirms. */
	const dialogGone = async (device, scheme, closed, button, confirm) => {
		const what = `${button} (${closed ? 'closed' : 'open'} poll)`
		const poll = await make(what, closed)
		const page = await openPoll(OWNER, device, scheme, poll)
		const url = page.url()
		await press(page, page.locator('.sv-owner').getByRole('button', { name: tr(button) }))
		const box = page.locator('.sv-confirm')
		await box.waitFor()
		await until(() => page.evaluate(() => !!document.activeElement?.closest('.modal-mask')), 'the dialog takes the focus', 15000, 50)
		if (button === 'Close poll') {
			// another failure leaves everything as it is
			await page.route('**/close', (r) => r.fulfill({ status: 500, json: {} }))
			await press(page, box.locator('.sv-dialog__actions').getByRole('button', { name: tr(confirm), exact: true }))
			await toast(page, tr('The poll could not be closed.'))
			await page.waitForTimeout(500)
			expect(await box.isVisible() && await page.locator('.sv-head').isVisible(), `${what}: dialog or poll gone after an error 500`)
			await page.unroute('**/close')
		}
		await drop(poll)
		await press(page, box.locator('.sv-dialog__actions').getByRole('button', { name: tr(confirm), exact: true }))
		await expectGone(page, url, tr('This poll was already deleted.'), what)
		await shot(page, `${button.split(' ')[0]}-${closed ? 'closed' : 'open'}-${device}`)
		await page.keyboard.press('Enter')
		await page.waitForURL((u) => /\/apps\/himitsu\/?$/.test(u.pathname))
	}

	// "Delete poll" on an open poll asks for the votes first: no dialog opens over a poll that is gone
	const deleteGone = async () => {
		const poll = await make('Löschen', false)
		const page = await openPoll(OWNER, 'phone', 'dark', poll)
		const url = page.url()
		await drop(poll)
		await press(page, page.locator('.sv-owner').getByRole('button', { name: tr('Delete poll') }))
		await expectGone(page, url, tr('This poll was already deleted.'), 'delete without a dialog')
	}

	const deleted = await make('Export', true)
	const left = await make('Gruppe', true)
	try {
		await Promise.all([
			exportGone('phone', 'dark', OWNER, deleted, () => drop(deleted), 'export of a deleted poll'),
			exportGone('laptop', 'light', VOTER, left, () => setMember(VOTER, TEAM, false), 'export after leaving the group'),
			exportFails(),
		])
	} finally {
		await setMember(VOTER, TEAM, true)
	}
	await Promise.all([
		dialogGone('laptop', 'light', false, 'Close poll', 'Close'),
		dialogGone('tablet', 'dark', false, 'Delete poll', 'Delete'),
		dialogGone('phone', 'light', true, 'Delete poll', 'Send result and delete'),
		deleteGone(),
	])
}
