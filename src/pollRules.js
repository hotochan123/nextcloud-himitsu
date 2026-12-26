// Rules of the create wizard and the ballot, without Vue so they run under node:test.
// The wizard (CreatePoll.vue and its parts) and VoteForm.vue call these; keep their behaviour in one place.

import { t } from './l10n.js'
import { formatNumber } from './resultVerdict.js'

// Mode catalogue: group = card grouping (step 1), card = short card line,
// note = full rule for the info notice, kind = ballot look in the preview.
// The texts are getters so that they follow the language of the page (src/l10n.js).
export const MODES = [
	{ id: 'simple_majority', group: 'majority', kind: 'radio',
		get label() { return t('himitsu', 'Simple majority') },
		get card() { return t('himitsu', 'The option with the most votes wins.') },
		get note() { return t('himitsu', 'Every eligible voter picks one option; the one with the most votes wins.') } },
	{ id: 'absolute_majority', group: 'majority', kind: 'radio',
		get label() { return t('himitsu', 'Absolute majority') },
		get card() { return t('himitsu', 'More than 50 % of the votes needed.') },
		get note() { return t('himitsu', 'Passed when one option gets more than 50 % of all votes cast.') } },
	{ id: 'two_thirds_majority', group: 'majority', kind: 'radio',
		get label() { return t('himitsu', 'Two-thirds majority') },
		get card() { return t('himitsu', 'At least two thirds of the votes needed.') },
		get note() { return t('himitsu', 'Passed when one option gets at least two thirds of all votes.') } },
	{ id: 'multiple_choice', group: 'majority', kind: 'check',
		get label() { return t('himitsu', 'Multiple choice') },
		get card() { return t('himitsu', 'Several options can be picked at once.') },
		get note() { return t('himitsu', 'Eligible voters may tick several options (up to the limit, if one is set).') } },
	{ id: 'resistance', group: 'consensus', kind: 'slider',
		get label() { return t('himitsu', 'Resistance poll') },
		get card() { return t('himitsu', 'Resistance 0–10 per option; lowest average wins.') },
		get note() { return t('himitsu', 'Give each option a resistance from 0 (none) to 10 (veto); the lowest average wins.') } },
	{ id: 'consent', group: 'consensus', kind: 'consent',
		get label() { return t('himitsu', 'Consent') },
		get card() { return t('himitsu', 'Agree / concerns / objection — an objection blocks.') },
		get note() { return t('himitsu', 'Agree, concerns or objection per option. A single objection blocks the option.') } },
	{ id: 'ranked_choice', group: 'consensus', kind: 'ranked',
		get label() { return t('himitsu', 'Ranked choice') },
		get card() { return t('himitsu', 'Sort the options by preference (instant runoff).') },
		get note() { return t('himitsu', 'Sort the options by preference; instant runoff finds the one with the broadest support.') } },
]

export const SINGLE_CHOICE_MODES = ['simple_majority', 'absolute_majority', 'two_thirds_majority']

// ---- Create wizard --------------------------------------------------------

// Filled options as typed (not trimmed); empty rows are dropped on submit.
export function filledOptions(options) {
	return options.filter(o => o.trim().length > 0)
}

// A poll needs at least this many eligible voters, else the vote would not stay secret (server checks too).
export const MIN_ELIGIBLE_VOTERS = 3

// Step 1 is valid once the title is set and the voter list holds at least MIN_ELIGIBLE_VOTERS
// people (count = distinct eligible voters from POST /voters/count, null while unknown).
export function step1Valid(title, voters, count) {
	return title.trim().length > 0 && Array.isArray(voters) && voters.length > 0
		&& Number.isInteger(count) && count >= MIN_ELIGIBLE_VOTERS
}

// Everything typed or picked in the wizard as one text: a draft is begun once it differs from that of the untouched
// wizard. Blanks and empty option rows are nothing one could lose.
export function draftContent(d) {
	return JSON.stringify([
		d.title.trim(), d.description.trim(), d.mode, d.thresholdDisplay, d.maxSelections, d.limitUnreadable, voterEntries(d.selectedVoters),
		d.peopleTerm.trim(), d.quorumPercent, d.quorumUnreadable, d.closesAt, filledOptions(d.options),
	])
}

// The voter list as the server wants it: {type, id} per picked group, team or person.
export function voterEntries(selected) {
	return (selected || []).map(v => ({ type: v.type, id: v.id }))
}

// The name of a voter entry for lists: groups and teams marked as such, people by name, the creator's own
// account (self, only in the wizard's picker) as "Me (name)".
export function voterLabel(entry) {
	if (entry.self) {
		return t('himitsu', 'Me ({name})', { name: entry.label })
	}
	if (entry.type === 'group') {
		return t('himitsu', '{name} (group)', { name: entry.label })
	}
	if (entry.type === 'circle') {
		return t('himitsu', '{name} (team)', { name: entry.label })
	}
	return entry.label
}

// What the picker says when the people search failed (an axios error; without a response the server was not reached).
export function peopleSearchError(error) {
	return error?.response?.status === 429
		? t('himitsu', 'Too many searches in the last hour. Please try again later.')
		: t('himitsu', 'The search for people failed.')
}

// The answers of a consent poll, for the ballot and its preview: value as sent, tone = the colour of the one given.
export const CONSENT_ANSWERS = [
	{ value: 'yes', icon: 'check', tone: 'ok', get label() { return t('himitsu', 'Agree') } },
	{ value: 'reservation', icon: 'minus', tone: 'warn', get label() { return t('himitsu', 'Concerns') } },
	{ value: 'objection', icon: 'block', tone: 'bad', get label() { return t('himitsu', 'Objection') } },
]

// The server's limits for the options of a poll (PollService::createPoll): consent works on a single proposal,
// every other method needs a choice.
export const MAX_OPTIONS = 50
export function minOptions(mode) {
	return mode === 'consent' ? 1 : 2
}

// The server's limits for the texts of a poll and its voter list (PollService::createPoll, Constants::MAX_VOTER_ENTRIES).
export const MAX_TITLE = 255
export const MAX_DESCRIPTION = 2000
export const MAX_OPTION = 500
export const MAX_VOTER_ENTRIES = 100

// How many characters a text has too many, counted as the server does: without the white space PHP's trim() takes
// off, and in code points (an emoji is one character, not two).
export function excess(text, max) {
	return Math.max(0, [...text.replace(/^[ \t\n\r\0\x0B]+|[ \t\n\r\0\x0B]+$/g, '')].length - max)
}

// What is wrong with the option in row i: 'long', 'surplus' (filled, but past the most a poll may have) or null.
export function optionProblem(options, i) {
	if (options[i].trim() === '') {
		return null
	}
	if (excess(options[i], MAX_OPTION) > 0) {
		return 'long'
	}
	return filledOptions(options.slice(0, i)).length >= MAX_OPTIONS ? 'surplus' : null
}

// What keeps step 2 from being done: 'few', 'many', 'long' or null. Only filled options count.
export function optionsProblem(options, mode) {
	const filled = filledOptions(options)
	if (filled.length < minOptions(mode)) {
		return 'few'
	}
	if (filled.length > MAX_OPTIONS) {
		return 'many'
	}
	return filled.some(o => excess(o, MAX_OPTION) > 0) ? 'long' : null
}

// The option rows for a mode: at least as many as it needs, what is typed stays.
export function optionRows(options, mode) {
	return options.concat(Array(Math.max(0, minOptions(mode) - options.length)).fill(''))
}

// The selection limit a poll allows by itself: every option, at least 2, at most as many as a poll may have.
export function maxSelectable(optionCount) {
	return Math.min(MAX_OPTIONS, Math.max(2, optionCount))
}

// The selection limit that counts for these options, clamped to [2, maxSelectable]. Only the preview and the poll
// created use it; the field keeps the number typed. null = none typed: every option.
export function clampMaxSelections(value, optionCount) {
	if (value === null) {
		return maxSelectable(optionCount)
	}
	const n = Number(value) || 2
	return Math.min(Math.max(2, n), maxSelectable(optionCount))
}

// Typed selection limit: null = none (empty, not a number), else the whole number,
// however many options there are yet.
export function parseMaxSelectionsInput(v) {
	const trimmed = String(v).trim()
	if (trimmed === '') {
		return null
	}
	const n = Math.floor(Number(trimmed))
	return Number.isFinite(n) ? n : null
}

// What is wrong with a selection limit, whatever the options are: the text for its field, '' = nothing.
export function selectionLimitProblem(max) {
	if (max === null) {
		return ''
	}
	if (max < 2) {
		return t('himitsu', 'Multiple choice must allow at least 2 options.')
	}
	return max > MAX_OPTIONS ? t('himitsu', 'A poll has at most 50 options.') : ''
}

// What step 2 says when a typed limit is above the number of options, '' = nothing. Below two options the step is
// not done anyway and says that.
export function fewerOptionsNote(max, optionCount) {
	return max !== null && optionCount >= 2 && optionCount < max
		? t('himitsu', 'You allowed at most {max} options, but there are only {count}. All of them may be ticked.', { max, count: optionCount })
		: ''
}

// What the wizard says below the limit. While fewer options are filled in than may be ticked, their number says nothing.
export function selectionLimitHint(max, optionCount) {
	if (max === null) {
		return t('himitsu', 'Empty = all options may be ticked.')
	}
	return optionCount < max
		? t('himitsu', 'Eligible voters may tick up to {max} options (they do not have to pick that many).', { max })
		: t('himitsu', 'Eligible voters may tick up to {max} of {count} options (they do not have to pick that many).', { max, count: optionCount })
}

// Highest allowed average resistance as typed (0–10, at most one decimal: the server stores tenths).
// An empty field is '' and refused, so it never turns into another limit unnoticed.
export function thresholdValid(value) {
	return typeof value === 'number' && value >= 0 && value <= 10
		&& Math.abs(value * 10 - Math.round(value * 10)) < 1e-9
}

// What decides a resistance poll, told before the vote; limit = the highest allowed average (0–10).
export function resistanceRule(limit) {
	return t('himitsu', 'The option with the lowest average wins if it is not above {threshold}.', { threshold: formatNumber(limit, 1) })
}

// Minimum turnout as typed: whole percent from 0 to 100; an empty field ('') means none, as 0 does.
export function quorumValid(value) {
	return value === '' || (Number.isInteger(value) && value >= 0 && value <= 100)
}

// datetime-local string -> Unix seconds (0 = no deadline).
export function closesAtSeconds(datetimeLocal) {
	if (!datetimeLocal) {
		return 0
	}
	const ts = new Date(datetimeLocal).getTime()
	return Number.isNaN(ts) ? 0 : Math.floor(ts / 1000)
}

// What is wrong with a datetime-local string: 'past' (the server wants a second after now), 'unreadable' (a year of
// five digits, say) or null. Empty = no deadline.
export function deadlineProblem(datetimeLocal, nowMs) {
	if (!datetimeLocal) {
		return null
	}
	const ts = new Date(datetimeLocal).getTime()
	if (Number.isNaN(ts)) {
		return 'unreadable'
	}
	return Math.floor(ts / 1000) <= Math.floor(nowMs / 1000) ? 'past' : null
}

// The body of POST /polls from the wizard's fields.
export function buildCreatePayload(form) {
	return {
		title: form.title,
		description: form.description,
		mode: form.mode,
		voters: voterEntries(form.selectedVoters),
		options: filledOptions(form.options),
		// Display 0–10 -> stored 0–100 (step 1 lets only a thresholdValid value through); other modes have none.
		thresholdPercent: form.mode === 'resistance' ? Math.round(form.thresholdDisplay * 10) : 0,
		maxSelections: form.mode === 'multiple_choice' ? clampMaxSelections(form.maxSelections, filledOptions(form.options).length) : 0,
		quorumPercent: Number(form.quorumPercent),
		closesAt: closesAtSeconds(form.closesAt),
	}
}

// ---- Ballot ----------------------------------------------------------------

// Effective limit: the set limit, else all options.
export function effectiveMax(maxSelections, optionCount) {
	return maxSelections > 0 ? maxSelections : optionCount
}

// Is there a real limit (smaller than the number of options)?
export function hasSelectionLimit(maxSelections, optionCount) {
	return maxSelections > 0 && maxSelections < optionCount
}

// The options of a consent or resistance ballot without an answer yet, in the order of optionIds. An answer the
// voter did not give is null, never a preset "Agree" or 0; 0 is an answer. Other modes have no answer per option.
export function openOptions(mode, state, optionIds) {
	const answers = { consent: state.consent, resistance: state.resistance }[mode]
	return answers ? optionIds.filter(id => (answers[id] ?? null) === null) : []
}

// state = { singleChoice, multiChoice, resistance, consent, ranking, rankingDecided }
// A ranking starts in the order of the options, so it counts only once the voter moved one or confirmed that order.
export function canSubmitVote(mode, state, maxSelections, optionIds) {
	if (SINGLE_CHOICE_MODES.includes(mode)) {
		return state.singleChoice !== null
	}
	if (mode === 'multiple_choice') {
		return state.multiChoice.length > 0 && state.multiChoice.length <= effectiveMax(maxSelections, optionIds.length)
	}
	if (mode === 'ranked_choice') {
		return state.rankingDecided === true
	}
	return openOptions(mode, state, optionIds).length === 0
}

// Whether the voter has answered anything yet; a ranking counts once its order was chosen.
export function ballotStarted(mode, state, optionIds) {
	if (SINGLE_CHOICE_MODES.includes(mode)) {
		return state.singleChoice !== null
	}
	switch (mode) {
	case 'multiple_choice':
		return state.multiChoice.length > 0
	case 'resistance':
	case 'consent':
		return openOptions(mode, state, optionIds).length < optionIds.length
	case 'ranked_choice':
		return state.rankingDecided === true
	}
	return false
}

// Milliseconds until an open page asks the server again, because its poll closes at the deadline; null = never.
// The server decides: a device clock that is ahead asks every 30 s, it does not close anything itself.
export function msUntilReload(poll, nowMs) {
	if (poll?.status !== 'open' || !poll.closesAt) {
		return null
	}
	const left = poll.closesAt * 1000 - nowMs
	if (left >= 2 ** 31 - 1000) {
		// longer than a browser timer can wait (24.8 days)
		return null
	}
	return left > 0 ? left + 1000 : 30000
}

// The same for an open list: the first of its polls to ask for again; null = never.
export function msUntilListReload(polls, nowMs) {
	const waits = polls.map(p => msUntilReload(p, nowMs)).filter(ms => ms !== null)
	return waits.length ? Math.min(...waits) : null
}

// The payload of POST /polls/<id>/vote for a mode.
export function buildVotePayload(mode, state) {
	switch (mode) {
	case 'simple_majority':
	case 'absolute_majority':
	case 'two_thirds_majority':
		return { optionId: state.singleChoice }
	case 'multiple_choice':
		return { selected: state.multiChoice }
	case 'resistance':
		return { scores: state.resistance }
	case 'consent':
		return { consent: state.consent }
	case 'ranked_choice':
		return { ranking: state.ranking }
	}
	return {}
}
