// Translations of the client: thin wrappers around @nextcloud/l10n.
//
// Every visible text goes through t('himitsu', '<English source>') or n('himitsu', '<singular>', '<plural>', count);
// the German texts live in l10n/de.json (see dev/l10n/build.mjs). Placeholders are filled without HTML escaping
// and without sanitising: Vue escapes every {{ }} and attribute itself, and no translated text is rendered with
// v-html, so a poll title such as "Tom & Jerry <b>" shows exactly as typed.
// Only string literals as source texts: src/l10n.test.js collects them to check l10n/de.json.

import { getLanguage, translate, translatePlural } from '@nextcloud/l10n'

const RAW = { escape: false, sanitize: false }

export function t(app, text, vars) {
	return translate(app, text, vars, undefined, RAW)
}

export function n(app, singular, plural, count, vars) {
	return translatePlural(app, singular, plural, count, vars, RAW)
}

/** Makes t and n callable in every template of the Vue app. */
export function installL10n(app) {
	app.config.globalProperties.t = t
	app.config.globalProperties.n = n
	return app
}

/**
 * The account's language as a BCP 47 tag for a `lang` attribute (de, de-DE, en): the browser hyphenates typed
 * option texts in it (`hyphens: auto`). Nextcloud gives `de-DE`; an underscore form is turned into a hyphen.
 */
export function languageTag() {
	return (getLanguage() || 'en').replace(/_/g, '-')
}
