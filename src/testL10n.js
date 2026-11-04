// Test helper: switch the client's translations between English (no bundle) and German (l10n/de.json),
// the way Nextcloud does on a page (OC.L10N.register + the locale of the account).

import { readFileSync } from 'node:fs'
import { register, setLanguage, setLocale, unregister } from '@nextcloud/l10n'

export const GERMAN = JSON.parse(readFileSync(new URL('../l10n/de.json', import.meta.url), 'utf8'))

export function useGerman() {
	unregister('himitsu')
	register('himitsu', GERMAN.translations)
	setLanguage('de')
	setLocale('de')
}

export function useEnglish() {
	unregister('himitsu')
	setLanguage('en')
	setLocale('en_US')
}
