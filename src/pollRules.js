// Rules of the create wizard and the ballot, without Vue so they run under node:test.
// CreatePoll.vue and VoteForm.vue call these; keep their behaviour in one place.

import { t } from './l10n.js'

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
		get note() { return t('himitsu', 'Eligible voters may tick several options (up to the set limit).') } },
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

// Step 1 is valid once title and team are set.
export function step1Valid(title, source) {
	return title.trim().length > 0 && !!source
}

// Step 2 is valid once at least two options are filled.
export function step2Valid(options) {
	return filledOptions(options).length >= 2
}

// Upper bound of the selection limit: at least 2, at most the number of options.
export function maxSelectable(optionCount) {
	return Math.max(2, optionCount)
}

// Selection limit clamped to [2, maxSelectable].
export function clampMaxSelections(value, optionCount) {
	const n = Number(value) || 2
	return Math.min(Math.max(2, n), maxSelectable(optionCount))
}

// Typed selection limit: null = keep the current value (empty while typing, not a number),
// else the whole number capped at maxSelectable (the lower bound applies on submit).
export function parseMaxSelectionsInput(v, optionCount) {
	const trimmed = String(v).trim()
	if (trimmed === '') {
		return null
	}
	const n = Math.floor(Number(trimmed))
	if (!Number.isFinite(n)) {
		return null
	}
	return Math.min(n, maxSelectable(optionCount))
}

// Quorum in percent, 0–100; nonsense becomes 0.
export function clampQuorum(v) {
	return Math.max(0, Math.min(100, Number(v) || 0))
}

// datetime-local string -> Unix seconds (0 = no deadline).
export function closesAtSeconds(datetimeLocal) {
	if (!datetimeLocal) {
		return 0
	}
	const ts = new Date(datetimeLocal).getTime()
	return Number.isNaN(ts) ? 0 : Math.floor(ts / 1000)
}

// The body of POST /polls from the wizard's fields.
export function buildCreatePayload(form) {
	return {
		title: form.title,
		description: form.description,
		mode: form.mode,
		sourceType: form.selectedSource.type,
		sourceId: form.selectedSource.id,
		options: filledOptions(form.options),
		// Display 0–10 -> stored 0–100 (the tally divides by 10).
		thresholdPercent: (Number(form.thresholdDisplay) || 0) * 10,
		maxSelections: form.mode === 'multiple_choice' ? clampMaxSelections(form.maxSelections, filledOptions(form.options).length) : 0,
		quorumPercent: form.quorumPercent,
		closesAt: closesAtSeconds(form.closesAt),
		hideResults: form.hideResults,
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

// state = { singleChoice, multiChoice, resistance, consent, ranking }
export function canSubmitVote(mode, state, maxSelections, optionCount) {
	if (SINGLE_CHOICE_MODES.includes(mode)) {
		return state.singleChoice !== null
	}
	if (mode === 'multiple_choice') {
		return state.multiChoice.length > 0 && state.multiChoice.length <= effectiveMax(maxSelections, optionCount)
	}
	return true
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
