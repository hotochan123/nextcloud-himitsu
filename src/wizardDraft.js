// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The draft of the create wizard: everything typed, picked or known about it, in one place. CreatePoll.vue holds it, the
// steps write into it. A step is gone while another one is shown, so what must outlast it stands here.

export function newDraft(now = Date.now()) {
	return {
		title: '',
		description: '',
		mode: 'simple_majority',
		sourceOptions: [], // own groups and Circles
		sourcesLoading: false,
		sourcesFailed: false, // they could not be loaded; stays until another try is answered
		selectedVoters: [], // picked groups, Circles and people: {type, id, name, label}
		peopleTerm: '', // what stands in the voter field, as typed
		votersLeft: false, // the voter field was left with text in it that is no entry yet
		voterCount: null, // distinct eligible voters of selectedVoters (null = unknown)
		counting: false, // the server is asked for voterCount
		countFailed: '', // why the voters could not be counted; stays until another try is answered
		excludedCount: 0, // accounts of selectedVoters that do not count (disabled or without access)
		// Shown 0–10, sent ×10 as thresholdPercent 0–100; '' while the field is empty.
		thresholdDisplay: 5,
		maxSelections: null, // the limit of multiple choice as typed, whatever happens to the options; null = empty: every option
		limitUnreadable: false, // its field holds something the browser cannot read as a number
		quorumPercent: 0, // as typed, '' while the field is empty or holds no number
		quorumUnreadable: false, // the field holds something the browser cannot read as a number
		closesAt: '', // datetime-local string, empty = no deadline
		deadlineUnfinished: false, // the field was left with only part of a date and time in it
		now, // the clock the deadline is held against
		options: ['', ''],
	}
}

/** The deadline so many days from now, as a datetime-local string. */
export function deadlineIn(days, now = Date.now()) {
	const d = new Date(now + days * 864e5)
	const p = n => String(n).padStart(2, '0')
	return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}
