// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// What the create wizard says is wrong or missing, from its draft (wizardDraft.js). Every text is '' when there is
// nothing to say.
import { n, t } from './l10n.js'
import { notAddedText } from './leftText.js'
import {
	MAX_DESCRIPTION,
	MAX_OPTION,
	MAX_TITLE,
	MAX_VOTER_ENTRIES,
	MIN_ELIGIBLE_VOTERS,
	deadlineProblem,
	excess,
	minOptions,
	optionProblem,
	optionsProblem,
	quorumValid,
	selectionLimitProblem,
	step1Valid,
	thresholdValid,
} from './pollRules.js'

function tooLong(text, max) {
	const count = excess(text, max)
	return count ? n('himitsu', '%n character too many (at most {max}).', '%n characters too many (at most {max}).', count, { max }) : ''
}

/** Entries of the voter list past the most the server takes. */
export const votersExcess = (draft) => Math.max(0, draft.selectedVoters.length - MAX_VOTER_ENTRIES)

function votersHint(draft) {
	const count = votersExcess(draft)
	if (count) {
		return n('himitsu', '%n entry too many (at most {max}). A group counts as one entry.', '%n entries too many (at most {max}). A group counts as one entry.', count, { max: MAX_VOTER_ENTRIES })
	}
	return draft.votersLeft ? notAddedText(draft.peopleTerm) : ''
}

function deadlineHint(draft) {
	const problem = deadlineProblem(draft.closesAt, draft.now)
	if (problem === 'past') {
		return t('himitsu', 'This deadline is in the past. Pick a later time.')
	}
	return problem === 'unreadable' || draft.deadlineUnfinished
		? t('himitsu', 'Enter the whole date and time, the year with four digits.')
		: ''
}

function limitHint(draft) {
	return draft.limitUnreadable ? t('himitsu', 'Enter a whole number from 2 to 50.') : selectionLimitProblem(draft.maxSelections)
}

/** What is wrong with each field of step 1. The limits of a method count only in it; their field is hidden otherwise. */
export function basicsHints(draft) {
	return {
		title: tooLong(draft.title, MAX_TITLE),
		description: tooLong(draft.description, MAX_DESCRIPTION),
		threshold: draft.mode !== 'resistance' || thresholdValid(draft.thresholdDisplay)
			? ''
			: t('himitsu', 'Enter a number from 0 to 10, with at most one decimal place.'),
		limit: draft.mode === 'multiple_choice' ? limitHint(draft) : '',
		voters: votersHint(draft),
		quorum: !draft.quorumUnreadable && quorumValid(draft.quorumPercent) ? '' : t('himitsu', 'Enter a whole number from 0 to 100.'),
		deadline: deadlineHint(draft),
	}
}

/** The names of the fields of step 1 that are wrong, from top to bottom; hints = basicsHints(draft). */
export function wrongFields(draft, hints) {
	return [
		[hints.title, t('himitsu', 'Title')],
		[hints.description, t('himitsu', 'Description')],
		[hints.threshold, t('himitsu', 'Highest allowed average resistance')],
		[hints.limit, t('himitsu', 'Maximum number of options to pick')],
		[hints.voters || draft.countFailed, t('himitsu', 'Eligible voters')],
		[hints.quorum, t('himitsu', 'Minimum turnout')],
		[hints.deadline, t('himitsu', 'Deadline')],
	].filter(([wrong]) => wrong).map(([, name]) => name)
}

/** Title and eligible voters are set. */
const basicsSet = (draft) => step1Valid(draft.title, draft.selectedVoters, draft.voterCount)

/** Step 1 is done (step 2 checks the options). */
export function basicsDone(draft, hints) {
	return basicsSet(draft) && wrongFields(draft, hints).length === 0
}

/** Why step 1 is not done, next to its locked button; '' also while only the count of the voters is still open. */
export function basicsHint(draft, hints) {
	const wrong = wrongFields(draft, hints)
	const set = basicsSet(draft)
	if (set && !wrong.length) {
		return ''
	}
	if (draft.selectedVoters.length > 0 && draft.voterCount !== null && draft.voterCount < MIN_ELIGIBLE_VOTERS) {
		return t('himitsu', 'At least 3 eligible voters are needed so that the vote stays secret.')
	}
	const titled = draft.title.trim() !== ''
	if (draft.countFailed && !hints.voters && (!titled || wrong.length === 1)) {
		return t('himitsu', 'You can continue once the eligible voters have been counted.')
	}
	if (wrong.length && (votersExcess(draft) || (titled && (set || draft.counting || draft.countFailed || draft.votersLeft)))) {
		return t('himitsu', 'To continue, correct: {fields}.', { fields: wrong.join(', ') })
	}
	return titled && draft.counting ? '' : t('himitsu', 'Title and eligible voters are needed to continue.')
}

/** What is wrong with each option, shown below its row. */
export function optionHints(options) {
	return options.map((text, i) => {
		switch (optionProblem(options, i)) {
		case 'long':
			return tooLong(text, MAX_OPTION)
		case 'surplus':
			return t('himitsu', 'Too many options (max. 50)')
		}
		return ''
	})
}

/** Why step 2 is not done, next to its locked button. */
export function optionsHint(options, mode) {
	switch (optionsProblem(options, mode)) {
	case 'many':
		return t('himitsu', 'Too many options (max. 50)')
	case 'long': {
		const wrong = optionHints(options).flatMap((hint, i) => hint ? [t('himitsu', 'Option {number}', { number: i + 1 })] : [])
		return t('himitsu', 'To continue, correct: {fields}.', { fields: wrong.join(', ') })
	}
	case 'few':
		return minOptions(mode) === 1
			? t('himitsu', 'Fill in at least 1 option.')
			: t('himitsu', 'Fill in at least 2 options.')
	}
	return ''
}
