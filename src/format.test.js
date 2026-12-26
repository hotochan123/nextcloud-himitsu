import { test, beforeEach, afterEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { formatDeadline } from './format.js'
import { useEnglish, useGerman } from './testL10n.js'

// Fixed clock: Wednesday 4 Nov 2026, 10:00 local time. Deadlines are built in the same
// local time zone, so the cases hold in any TZ.
const NOW = new Date(2026, 10, 4, 10, 0, 0)
const at = (...args) => Math.floor(new Date(...args).getTime() / 1000)

beforeEach(() => {
	useGerman()
	mock.timers.enable({ apis: ['Date'], now: NOW })
})
afterEach(() => {
	useEnglish()
	mock.timers.reset()
})

test('German: closed without deadline', () => {
	assert.deepEqual(formatDeadline(0, 'closed'), { label: 'Geschlossen', tone: 'neutral', icon: 'check-circle' })
	assert.deepEqual(formatDeadline(null, 'closed'), { label: 'Geschlossen', tone: 'neutral', icon: 'check-circle' })
	assert.deepEqual(formatDeadline(0, 'closed', null), { label: 'Geschlossen', tone: 'neutral', icon: 'check-circle' })
})

test('German: closed before the time was stored: no date, not the deadline', () => {
	assert.equal(formatDeadline(at(2026, 9, 31, 18, 0), 'closed', null).label, 'Geschlossen')
})

test('German: closed shows the day it closed with year, with or without a deadline', () => {
	assert.equal(formatDeadline(at(2026, 11, 31, 18, 0), 'closed', at(2026, 9, 31, 18, 0)).label, 'Geschlossen am 31.10.2026')
	assert.deepEqual(formatDeadline(0, 'closed', at(2026, 9, 31, 18, 0)), { label: 'Geschlossen am 31.10.2026', tone: 'neutral', icon: 'check-circle' })
})

test('German: closed at an invalid time', () => {
	assert.equal(formatDeadline(0, 'closed', Number.MAX_VALUE).label, 'Geschlossen')
})

test('German: open without deadline', () => {
	assert.deepEqual(formatDeadline(0, 'open'), { label: 'Ohne Frist', tone: 'neutral', icon: 'clock' })
	assert.deepEqual(formatDeadline(null, 'open'), { label: 'Ohne Frist', tone: 'neutral', icon: 'clock' })
})

test('German: open with an invalid deadline counts as none', () => {
	assert.deepEqual(formatDeadline(Number.MAX_VALUE, 'open'), { label: 'Ohne Frist', tone: 'neutral', icon: 'clock' })
})

test('German: deadline passed', () => {
	assert.deepEqual(formatDeadline(at(2026, 10, 4, 9, 59), 'open'), { label: 'Frist abgelaufen', tone: 'warn', icon: 'clock' })
	assert.equal(formatDeadline(at(2026, 10, 4, 10, 0), 'open').label, 'Frist abgelaufen')
})

test('German: closes today: time with leading zeros, warn', () => {
	assert.deepEqual(formatDeadline(at(2026, 10, 4, 18, 5), 'open'), { label: 'Schließt heute · 18:05', tone: 'warn', icon: 'clock' })
})

test('German: closes tomorrow: short date, warn', () => {
	assert.deepEqual(formatDeadline(at(2026, 10, 5, 0, 30), 'open'), { label: 'Schließt morgen · 5.11.', tone: 'warn', icon: 'clock' })
})

test('German: closes in 2 to 6 days: day count, neutral', () => {
	assert.deepEqual(formatDeadline(at(2026, 10, 7, 9, 0), 'open'), { label: 'Schließt in 3 Tagen · 7.11.', tone: 'neutral', icon: 'clock' })
	assert.equal(formatDeadline(at(2026, 10, 6, 9, 0), 'open').label, 'Schließt in 2 Tagen · 6.11.')
	assert.equal(formatDeadline(at(2026, 10, 10, 23, 0), 'open').label, 'Schließt in 6 Tagen · 10.11.')
})

test('German: closes in 7 days or later: date with year, neutral', () => {
	assert.deepEqual(formatDeadline(at(2026, 10, 11, 9, 0), 'open'), { label: 'Schließt am 11.11.2026', tone: 'neutral', icon: 'clock' })
	assert.equal(formatDeadline(at(2027, 0, 2, 9, 0), 'open').label, 'Schließt am 2.1.2027')
})

test('English: closed, no deadline, passed', () => {
	useEnglish()
	assert.equal(formatDeadline(0, 'closed').label, 'Closed')
	assert.equal(formatDeadline(at(2026, 11, 31, 18, 0), 'closed', at(2026, 9, 31, 18, 0)).label, 'Closed on 10/31/2026')
	assert.equal(formatDeadline(0, 'open').label, 'No deadline')
	assert.equal(formatDeadline(at(2026, 10, 4, 9, 59), 'open').label, 'Deadline passed')
})

test('English: today, tomorrow, in n days (singular and plural), later', () => {
	useEnglish()
	assert.equal(formatDeadline(at(2026, 10, 4, 18, 5), 'open').label, 'Closes today · 18:05')
	assert.equal(formatDeadline(at(2026, 10, 5, 0, 30), 'open').label, 'Closes tomorrow · 11/5')
	assert.equal(formatDeadline(at(2026, 10, 7, 9, 0), 'open').label, 'Closes in 3 days · 11/7')
	assert.equal(formatDeadline(at(2026, 10, 11, 9, 0), 'open').label, 'Closes on 11/11/2026')
})

test('German and English: the plural of the day count', async () => {
	const { n } = await import('./l10n.js')
	useGerman()
	assert.equal(n('himitsu', 'Closes in %n day · {date}', 'Closes in %n days · {date}', 1, { date: '5.11.' }), 'Schließt in 1 Tag · 5.11.')
	useEnglish()
	assert.equal(n('himitsu', 'Closes in %n day · {date}', 'Closes in %n days · {date}', 1, { date: '11/5' }), 'Closes in 1 day · 11/5')
})
