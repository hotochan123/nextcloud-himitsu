#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Writes the translation files Nextcloud loads from l10n/de.json, the one file to edit:
//   l10n/de.js      the same German texts for the client (OC.L10N.register)
//   l10n/de_DE.json, l10n/de_DE.js   a copy for "Deutsch (Förmlich: Sie)", so that those accounts see German too
// Run after editing l10n/de.json: node dev/l10n/build.mjs   (src/l10n.test.js checks that the files match)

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
	const bundle = JSON.parse(readFileSync(join(L10N, 'de.json'), 'utf8'))
	writeFileSync(join(L10N, 'de.js'), jsFile(bundle))
	writeFileSync(join(L10N, 'de_DE.json'), jsonFile(bundle))
	writeFileSync(join(L10N, 'de_DE.js'), jsFile(bundle))
	console.log(`l10n: ${Object.keys(bundle.translations).length} German texts in de and de_DE`)
}
