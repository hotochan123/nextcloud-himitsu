/**
 * What the list of a picker of groups and people (components/EntryPicker.vue) offers: only what can still be picked,
 * and what an empty list says when that is because everything is picked already.
 */
import { t } from './l10n.js'

/** Kind and id: a group and a person may have the same id. */
export const entryKey = (entry) => `${entry.type || ''}:${entry.id}`

const keysOf = (entries) => new Set(entries.map(entryKey))

/** Does the name of an entry hold the text? */
export function nameHas(entry, text) {
	return (entry.label || '').toLocaleLowerCase().includes(text.toLocaleLowerCase())
}

/** The entries not picked yet. hit(entry): matched the search one just picked from; those come first. */
export function stillToPick(entries, picked, hit = null) {
	const gone = keysOf(picked)
	const left = entries.filter((e) => !gone.has(entryKey(e)))
	return hit ? [...left.filter(hit), ...left.filter((e) => !hit(e))] : left
}

/** What a search says that finds only entries picked already, '' = it found none of them. */
export function pickedText(entries, picked, hit) {
	const gone = keysOf(picked)
	const found = entries.filter((e) => gone.has(entryKey(e)) && hit(e))
	if (!found.length) {
		return ''
	}
	return found.length === 1
		? t('himitsu', 'Already selected: {name}', { name: found[0].label })
		: t('himitsu', 'All matches are already selected.')
}
