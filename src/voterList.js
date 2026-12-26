// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The voter list of the create wizard: loads what can be picked and counts who that is. Writes into the draft
// (wizardDraft.js), so an answer also arrives while another step is shown.
import { t } from './l10n.js'
import { voterEntries, voterLabel } from './pollRules.js'
import { apiError } from './toast.js'
import { votersExcess } from './wizardHints.js'

/** draft: the reactive one, or the page would not follow. access.lost: no other try is offered any more. */
export function voterList(draft, api, access) {
	let asked = 0
	return {
		// The own groups and Circles. Without them people can still be searched for and picked, so a failure locks nothing.
		async load() {
			draft.sourcesLoading = true
			try {
				const { data } = await api.getSources()
				// the own account comes first from the server (self), then the own groups and Circles
				draft.sourceOptions = data.map(s => ({ id: s.id, type: s.type, name: s.label, label: voterLabel(s), self: !!s.self }))
				draft.sourcesFailed = false
			} catch (e) {
				draft.sourcesFailed = !access.lost
			} finally {
				draft.sourcesLoading = false
			}
		},
		// How many distinct people the list holds; only the answer to the last question counts.
		async count() {
			const question = ++asked
			draft.voterCount = null
			draft.counting = false
			// excludedCount keeps its value until the answer is there, so the fields below do not jump
			if (!draft.selectedVoters.length || votersExcess(draft)) {
				draft.excludedCount = 0
				draft.countFailed = ''
				return
			}
			draft.counting = true
			try {
				const { data } = await api.countVoters(voterEntries(draft.selectedVoters))
				if (question === asked) {
					draft.voterCount = data.count
					draft.excludedCount = data.excluded || 0
					draft.countFailed = ''
				}
			} catch (e) {
				if (question === asked) {
					draft.excludedCount = 0
					draft.countFailed = access.lost ? '' : apiError(e, t('himitsu', 'The eligible voters could not be counted.'))
				}
			} finally {
				if (question === asked) {
					draft.counting = false
				}
			}
		},
		// The access was taken away: no failure offers another try, and text left in the field no longer holds the step.
		giveUp() {
			draft.countFailed = ''
			draft.sourcesFailed = false
			draft.votersLeft = false
		},
	}
}

export const sourcesFailedText = () => t('himitsu', 'Your groups and teams could not be loaded.')

/** Why the open list lacks the own groups and Circles, '' = it has them. */
export function sourcesMissing(draft, lost) {
	if (lost) {
		return ''
	}
	if (draft.sourcesLoading) {
		return t('himitsu', 'Loading groups and teams …')
	}
	return draft.sourcesFailed ? sourcesFailedText() : ''
}

/** What the open list says without an entry. It says why someone may be missing: the search leaves out who may not use Himitsu. */
export function emptyListText(draft, { lost, pending }) {
	if (lost) {
		return t('himitsu', 'No access to Himitsu')
	}
	if (draft.peopleTerm.trim() !== '') {
		return pending
			? t('himitsu', 'Searching …')
			: t('himitsu', 'Nobody found. Only people who may use Himitsu are offered.')
	}
	const hint = t('himitsu', 'Type a name to search for people.')
	return draft.sourceOptions.some(o => o.type !== 'user')
		? t('himitsu', 'All groups are already selected.') + ' ' + hint
		: hint
}

/** What the field offers: own groups and Circles plus the people found, without duplicates. */
export function voterOptions(own, found, foundFirst) {
	const seen = new Set()
	return (foundFirst ? [...found, ...own] : [...own, ...found]).filter(o => {
		const key = o.type + ':' + o.id
		return seen.has(key) ? false : seen.add(key)
	})
}
