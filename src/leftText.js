// Text left in a field for groups and people (components/EntryPicker.vue) is no entry yet: the field then says so, the
// same in the create wizard and on the admin page.
import { t } from './l10n.js'

export const notAddedText = (text) =>
	t('himitsu', '“{text}” has not been added yet. Pick an entry from the list, or clear the field.', { text: text.trim() })

let pressed = false
if (typeof window !== 'undefined') {
	window.addEventListener('pointerdown', () => { pressed = true }, true)
	for (const kind of ['pointerup', 'pointercancel']) {
		window.addEventListener(kind, () => { pressed = false }, true)
	}
}

/**
 * For the event focusout of the box around the field: calls then() once the field was really left, so not when only the
 * browser window lost the focus, or for a cross in the field. After a press only once the click has arrived: the message
 * moves what stands below.
 */
export function whenLeft(event, then) {
	const box = event.currentTarget
	const check = () => {
		if (!box.contains(document.activeElement)) {
			then()
		}
	}
	if (pressed) {
		window.addEventListener('pointerup', () => setTimeout(check), { once: true })
	} else {
		setTimeout(check)
	}
}

/** Tells a screen reader what is wrong with the field; NcSelect has no way to pass this on to its input. */
export function describeInput(input, hint, hintId) {
	input?.setAttribute('aria-invalid', String(hint !== ''))
	if (hint) {
		input?.setAttribute('aria-describedby', hintId)
	} else {
		input?.removeAttribute('aria-describedby')
	}
}
