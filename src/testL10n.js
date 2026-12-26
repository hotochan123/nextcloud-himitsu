// Test helper: switch the client's translations between English (no bundle), German (l10n/de.json, "Deutsch (Du)")
// and formal German (l10n/de_DE.json, "Deutsch (Förmlich: Sie)"), the way Nextcloud does on a page
// (OC.L10N.register + the locale of the account).

import { readFileSync } from 'node:fs'
import { register, setLanguage, setLocale, unregister } from '@nextcloud/l10n'

export const GERMAN = JSON.parse(readFileSync(new URL('../l10n/de.json', import.meta.url), 'utf8'))
export const GERMAN_FORMAL = JSON.parse(readFileSync(new URL('../l10n/de_DE.json', import.meta.url), 'utf8'))

// lang as Nextcloud writes it into <html lang> (de, de-DE), locale as in the account settings (de, de_DE)
function use(lang, locale, bundle) {
	unregister('himitsu')
	register('himitsu', bundle.translations)
	setLanguage(lang)
	setLocale(locale)
}

export function useGerman() {
	use('de', 'de', GERMAN)
}

export function useGermanFormal() {
	use('de-DE', 'de_DE', GERMAN_FORMAL)
}

export function useEnglish() {
	unregister('himitsu')
	setLanguage('en')
	setLocale('en_US')
}
