// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// What the create wizard shows of its draft (wizardDraft.js) before the poll exists: when it closes, the summary and
// the texts of the ballot preview.
import { getCanonicalLocale } from '@nextcloud/l10n'
import { n, t } from './l10n.js'
import { MODES, clampMaxSelections, filledOptions } from './pollRules.js'
import { formatNumber } from './resultVerdict.js'

/** The entry of the mode catalogue for a mode. */
export const modeOf = (id) => MODES.find(m => m.id === id) || MODES[0]

/** The deadline as {rel, abs}: how far away and when; null = none, or one that cannot be read. */
export function deadlinePreview(closesAt, now) {
	if (!closesAt) {
		return null
	}
	const d = new Date(closesAt)
	if (Number.isNaN(d.getTime())) {
		return null
	}
	const diff = d.getTime() - now
	const day = 864e5
	const hour = 36e5
	let rel
	if (diff < 0) {
		rel = t('himitsu', 'in the past')
	} else if (diff < hour) {
		rel = t('himitsu', 'in under 1 h')
	} else if (diff < day) {
		rel = t('himitsu', 'in {hours} h', { hours: Math.round(diff / hour) })
	} else {
		rel = n('himitsu', 'in %n day', 'in %n days', Math.round(diff / day))
	}
	const abs = d.toLocaleString(getCanonicalLocale(), { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
	return { rel, abs }
}

// The limit that will count, as the ballot says it: only one below the number of options is one.
function limitValue(draft) {
	const total = filledOptions(draft.options).length
	const count = clampMaxSelections(draft.maxSelections, total)
	return count < total ? t('himitsu', '{count} of {total}', { count, total }) : t('himitsu', 'all')
}

/** The rows of the summary in step 3: [name, value]. */
export function summaryRows(draft) {
	const deadline = deadlinePreview(draft.closesAt, draft.now)
	return [
		[t('himitsu', 'Method'), modeOf(draft.mode).label],
		...(draft.mode === 'resistance' ? [[t('himitsu', 'Highest allowed average resistance'), formatNumber(draft.thresholdDisplay, 1) + ' / 10']] : []),
		...(draft.mode === 'multiple_choice' ? [[t('himitsu', 'Maximum number of options to pick'), limitValue(draft)]] : []),
		[t('himitsu', 'Eligible voters'), draft.selectedVoters.length ? draft.selectedVoters.map(v => v.label).join(', ') + ' (' + (draft.voterCount ?? '…') + ')' : '—'],
		[t('himitsu', 'Deadline'), deadline ? `${deadline.rel} · ${deadline.abs}` : t('himitsu', 'No deadline')],
		[t('himitsu', 'Minimum turnout'), draft.quorumPercent > 0 ? draft.quorumPercent + ' %' : t('himitsu', 'none')],
		[t('himitsu', 'Results'), t('himitsu', 'only after the end')],
		[t('himitsu', 'Options'), String(filledOptions(draft.options).length)],
	]
}

/** The options of the ballot preview; while none is filled in, "Option 1", "Option 2" … for the rows there are. */
export function previewOptions(options) {
	const filled = filledOptions(options).map(o => o.trim())
	return filled.length ? filled : options.map((_, i) => t('himitsu', 'Option {number}', { number: i + 1 }))
}

/** What the preview of a multiple choice says first; as on the ballot, a limit counts only below the number of options. */
export function multiChoiceLead(maxSelections, options) {
	const count = filledOptions(options).length
	const max = clampMaxSelections(maxSelections, count)
	return max < count
		? t('himitsu', 'You can pick up to {max} options.', { max })
		: t('himitsu', 'Pick one or more options.')
}
