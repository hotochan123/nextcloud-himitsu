// Deadline formatting for the list and detail chips.
// closesAt = Unix seconds (as sent by CreatePoll) or null/0 = no deadline.
// closedAt = Unix seconds when the poll closed, or null = not known (closed before this was stored).
// Returns { label, tone, icon }; tone sets the chip colour (warn = close or past).
// Dates follow the Nextcloud locale of the page (de: 5.11. / 4.11.2026, en-US: 11/5 / 11/4/2026).

import { getCanonicalLocale } from '@nextcloud/l10n'
import { n, t } from './l10n.js'

function pad(v) {
	return v < 10 ? '0' + v : '' + v
}

function shortDate(d, withYear) {
	const opts = withYear ? { day: 'numeric', month: 'numeric', year: 'numeric' } : { day: 'numeric', month: 'numeric' }
	return new Intl.DateTimeFormat(getCanonicalLocale(), opts).format(d)
}

/** A point in time (Unix seconds) as a day with its year, as the account writes dates. */
export function formatDay(seconds) {
	return shortDate(new Date(seconds * 1000), true)
}

function hhmm(d) {
	return pad(d.getHours()) + ':' + pad(d.getMinutes())
}

// Whole calendar days from today to the target day (0 = today, 1 = tomorrow).
function calendarDaysUntil(target, now) {
	const a = new Date(now.getFullYear(), now.getMonth(), now.getDate())
	const b = new Date(target.getFullYear(), target.getMonth(), target.getDate())
	return Math.round((b.getTime() - a.getTime()) / 86400000)
}

export function formatDeadline(closesAt, status, closedAt = null) {
	if (status === 'closed') {
		// never the planned deadline: a poll can be closed by hand before it
		if (!closedAt) {
			return { label: t('himitsu', 'Closed'), tone: 'neutral', icon: 'check-circle' }
		}
		const d = new Date(closedAt * 1000)
		return {
			label: Number.isNaN(d.getTime()) ? t('himitsu', 'Closed') : t('himitsu', 'Closed on {date}', { date: shortDate(d, true) }),
			tone: 'neutral',
			icon: 'check-circle',
		}
	}
	if (!closesAt) {
		return { label: t('himitsu', 'No deadline'), tone: 'neutral', icon: 'clock' }
	}
	const d = new Date(closesAt * 1000)
	if (Number.isNaN(d.getTime())) {
		return { label: t('himitsu', 'No deadline'), tone: 'neutral', icon: 'clock' }
	}
	const now = new Date()
	const diffMs = d.getTime() - now.getTime()
	if (diffMs <= 0) {
		return { label: t('himitsu', 'Deadline passed'), tone: 'warn', icon: 'clock' }
	}
	const days = calendarDaysUntil(d, now)
	let label
	if (days === 0) {
		label = t('himitsu', 'Closes today · {time}', { time: hhmm(d) })
	} else if (days === 1) {
		label = t('himitsu', 'Closes tomorrow · {date}', { date: shortDate(d, false) })
	} else if (days < 7) {
		label = n('himitsu', 'Closes in %n day · {date}', 'Closes in %n days · {date}', days, { date: shortDate(d, false) })
	} else {
		label = t('himitsu', 'Closes on {date}', { date: shortDate(d, true) })
	}
	return { label, tone: days <= 1 ? 'warn' : 'neutral', icon: 'clock' }
}
