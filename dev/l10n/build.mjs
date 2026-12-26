#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Writes the translation files Nextcloud loads from the two files to edit:
//   l10n/de.json     "Deutsch (Du)", informal; l10n/de.js gets the same texts for the client (OC.L10N.register)
//   l10n/de_DE.json  "Deutsch (Förmlich: Sie)", formal; l10n/de_DE.js likewise
// Both JSON files are rewritten in the canonical format. They must hold the same keys: Nextcloud falls back to
// English (not to de) for a text missing in de_DE.json. src/l10n.test.js checks keys, placeholders and the Sie form.
// Run after editing either file: node dev/l10n/build.mjs

import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const L10N = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'l10n')

/** The content of l10n/<lang>.js for a parsed de.json. */
export function jsFile(bundle) {
	return 'OC.L10N.register(\n\t"himitsu",\n\t' + JSON.stringify(bundle.translations, null, '\t').replace(/\n/g, '\n\t')
		+ ',\n\t' + JSON.stringify(bundle.pluralForm) + '\n);\n'
}

/** The content of l10n/<lang>.json for a parsed de.json (sorted keys, tabs). */
export function jsonFile(bundle) {
	return JSON.stringify(bundle, null, '\t') + '\n'
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	let count = 0
	for (const lang of ['de', 'de_DE']) {
		const bundle = JSON.parse(readFileSync(join(L10N, lang + '.json'), 'utf8'))
		writeFileSync(join(L10N, lang + '.json'), jsonFile(bundle))
		writeFileSync(join(L10N, lang + '.js'), jsFile(bundle))
		count = Object.keys(bundle.translations).length
	}
	console.log(`l10n: ${count} German texts in de and de_DE (formal)`)
}
