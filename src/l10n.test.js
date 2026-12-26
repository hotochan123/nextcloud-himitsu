import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { jsFile, jsonFile } from '../dev/l10n/build.mjs'
import { languageTag, n, t } from './l10n.js'
import { GERMAN, GERMAN_FORMAL, useEnglish, useGerman, useGermanFormal } from './testL10n.js'

const ROOT = new URL('..', import.meta.url).pathname

function files(dir, ext) {
	return readdirSync(join(ROOT, dir)).flatMap((name) => {
		const path = join(dir, name)
		if (statSync(join(ROOT, path)).isDirectory()) return files(path, ext)
		return ext.some((e) => name.endsWith(e)) && !name.endsWith('.test.js') && name !== 'testL10n.js' ? [path] : []
	})
}

function withoutComments(s) {
	return s
		.replace(/<!--[\s\S]*?-->/g, '')
		.replace(/\/\*[\s\S]*?\*\//g, '')
		.replace(/(^|\s)\/\/.*$/gm, '$1')
		.replace(/^\s*\*.*$/gm, '')
}

const STR = String.raw`'((?:[^'\\]|\\.)*)'`
const unquote = (s) => s.replace(/\\(.)/g, '$1')

/** Every source text in the code: t('himitsu', '…') and n('himitsu', '…', '…') in src/, $l->t('…') / ->n('…', '…') in lib/ and templates/. */
function sourceTexts() {
	const found = new Map()
	const add = (key, where) => found.set(key, [...(found.get(key) || []), where])
	for (const f of files('src', ['.js', '.vue'])) {
		const s = withoutComments(readFileSync(join(ROOT, f), 'utf8'))
		for (const m of s.matchAll(new RegExp(String.raw`\bt\('himitsu',\s*` + STR, 'g'))) add(unquote(m[1]), f)
		for (const m of s.matchAll(new RegExp(String.raw`\bn\('himitsu',\s*` + STR + String.raw`,\s*` + STR, 'g'))) add(`_${unquote(m[1])}_::_${unquote(m[2])}_`, f)
	}
	for (const f of [...files('lib', ['.php']), ...files('templates', ['.php'])]) {
		const s = withoutComments(readFileSync(join(ROOT, f), 'utf8'))
		for (const m of s.matchAll(new RegExp(String.raw`->t\(\s*` + STR, 'g'))) add(unquote(m[1]), f)
		for (const m of s.matchAll(new RegExp(String.raw`->n\(\s*` + STR + String.raw`,\s*` + STR, 'g'))) add(`_${unquote(m[1])}_::_${unquote(m[2])}_`, f)
	}
	return found
}

const BUNDLES = { 'de.json': GERMAN, 'de_DE.json': GERMAN_FORMAL }
const missingIn = (bundle, keys) => keys.filter((k) => {
	const v = bundle.translations[k]
	return Array.isArray(v) ? v.length !== 2 || v.some((x) => !x) : !v
})

test('every source text in the code has a German text in l10n/de.json and l10n/de_DE.json', () => {
	const keys = [...sourceTexts().keys()]
	for (const [file, bundle] of Object.entries(BUNDLES)) assert.deepEqual(missingIn(bundle, keys), [], file)
})

test('de.json and de_DE.json cover the same texts (Nextcloud falls back to English, not de, for a gap in de_DE)', () => {
	const de = Object.keys(GERMAN.translations).sort()
	const formal = Object.keys(GERMAN_FORMAL.translations).sort()
	assert.deepEqual(formal.filter((k) => !de.includes(k)), [], 'only in de_DE.json')
	assert.deepEqual(de.filter((k) => !formal.includes(k)), [], 'only in de.json')
	assert.deepEqual(missingIn(GERMAN_FORMAL, de), [], 'empty or wrong-shaped texts in de_DE.json')
	assert.equal(GERMAN_FORMAL.pluralForm, GERMAN.pluralForm)
})

// Words of the informal address ("Deutsch (Du)"); none of them may appear in "Deutsch (Sie)".
const DU = /(?<![\p{L}])(du|dich|dir|dein\p{L}*|euch|euer|eure\p{L}*)(?![\p{L}])/iu
const texts = (v) => (Array.isArray(v) ? v : [v])

test('de_DE.json addresses people formally: no du, dich, dir, dein…, euch, euer, eure…', () => {
	const hits = Object.entries(GERMAN_FORMAL.translations).flatMap(([k, v]) => texts(v).filter((x) => DU.test(x)).map((x) => `${k} → ${x}`))
	assert.deepEqual(hits, [])
})

test('every informal text of de.json has its own formal text in de_DE.json', () => {
	const same = Object.entries(GERMAN.translations)
		.filter(([, v]) => texts(v).some((x) => DU.test(x)))
		.filter(([k, v]) => JSON.stringify(GERMAN_FORMAL.translations[k]) === JSON.stringify(v))
		.map(([k]) => k)
	assert.deepEqual(same, [])
})

test('the formal texts keep the placeholders of the informal ones', () => {
	const ph = (s) => [...s.matchAll(/\{[a-z]+\}|%n|%(?:\d\$)?s|%%/g)].map((m) => m[0]).sort().join(' ')
	const bad = Object.entries(GERMAN.translations).filter(([k, v]) => {
		const f = texts(GERMAN_FORMAL.translations[k] ?? [])
		return texts(v).some((x, i) => f[i] === undefined || ph(x) !== ph(f[i]))
	}).map(([k]) => k)
	assert.deepEqual(bad, [])
})

test('an account with "Deutsch (Sie)" sees the formal texts, one with "Deutsch (Du)" the informal ones', () => {
	useGermanFormal()
	assert.equal(t('himitsu', 'Open for you'), 'Offen für Sie')
	assert.equal(t('himitsu', 'You have already voted.'), 'Sie haben bereits abgestimmt.')
	assert.equal(t('himitsu', 'You can pick up to {max} options.', { max: 3 }), 'Sie können bis zu 3 Optionen wählen.')
	assert.equal(n('himitsu', 'in %n day', 'in %n days', 2), 'in 2 Tagen')
	for (const [voted, sentence] of [[0, '0 von 3 Wahlberechtigten haben abgestimmt'], [1, '1 von 3 Wahlberechtigten hat abgestimmt'], [2, '2 von 3 Wahlberechtigten haben abgestimmt']]) {
		assert.equal(t('himitsu', '{count} of {total}', { count: voted, total: 3 }) + ' ' + n('himitsu', 'eligible voters has voted', 'eligible voters have voted', voted), sentence)
	}
	useGerman()
	assert.equal(t('himitsu', 'Open for you'), 'Offen für dich')
	assert.equal(t('himitsu', 'You have already voted.'), 'Du hast bereits abgestimmt.')
	useEnglish()
})

test('l10n/de.json holds no text the code does not use', () => {
	const used = sourceTexts()
	assert.deepEqual(Object.keys(GERMAN.translations).filter((k) => !used.has(k)), [])
})

test('de.js matches de.json and de_DE.js matches de_DE.json (node dev/l10n/build.mjs)', () => {
	const read = (f) => readFileSync(join(ROOT, 'l10n', f), 'utf8')
	assert.equal(read('de.json'), jsonFile(GERMAN), 'de.json is not formatted by build.mjs')
	assert.equal(read('de.js'), jsFile(GERMAN))
	assert.equal(read('de_DE.json'), jsonFile(GERMAN_FORMAL), 'de_DE.json is not formatted by build.mjs')
	assert.equal(read('de_DE.js'), jsFile(GERMAN_FORMAL))
})

test('source texts are string literals only', () => {
	const bad = []
	for (const f of files('src', ['.js', '.vue'])) {
		const s = withoutComments(readFileSync(join(ROOT, f), 'utf8'))
		for (const m of s.matchAll(/\b[tn]\('himitsu',\s*[^'\s]/g)) bad.push(`${f}: ${m[0]}`)
		for (const m of s.matchAll(/\b(?:t|n|translate|translatePlural)\((?!'himitsu')['"`]/g)) bad.push(`${f}: ${m[0]}`)
	}
	for (const f of [...files('lib', ['.php']), ...files('templates', ['.php'])]) {
		const s = withoutComments(readFileSync(join(ROOT, f), 'utf8'))
		for (const m of s.matchAll(/->[tn]\(\s*[^'\s)]/g)) bad.push(`${f}: ${m[0]}`)
	}
	assert.deepEqual(bad, [])
})

// The German words of the old hard-coded texts: outside comments they may only appear in l10n/.
const GERMAN_WORDS = ['Abstimmung', 'Stimme', 'Ergebnis', 'Option hinzufügen', 'Schließt', 'Frist']


test('no German text left in the code (Vue, JS, PHP), comments and log lines aside', () => {
	const hits = []
	for (const f of [...files('src', ['.js', '.vue']), ...files('lib', ['.php']), ...files('templates', ['.php'])]) {
		const lines = withoutComments(readFileSync(join(ROOT, f), 'utf8')).split('\n')
		lines.forEach((line, i) => {
			if (/logger->/.test(line) || /^\s*'(?:uid|msg|exception)'/.test(line)) return
			for (const w of GERMAN_WORDS) if (line.includes(w)) hits.push(`${f}:${i + 1} ${w}: ${line.trim()}`)
		})
	}
	assert.deepEqual(hits, [])
})

test('placeholders keep user text as typed: no HTML escaping, no sanitising (Vue escapes itself)', () => {
	useEnglish()
	const title = 'Tom & Jerry <b>x</b> "q"'
	assert.equal(t('himitsu', 'Move “{option}” up', { option: title }), `Move “${title}” up`)
	useGerman()
	assert.equal(t('himitsu', 'Move “{option}” up', { option: title }), `„${title}“ nach oben`)
	assert.equal(n('himitsu', '“{option}” wins after %n round.', '“{option}” wins after %n rounds.', 3, { option: title }), `„${title}“ setzt sich nach 3 Runden durch.`)
	useEnglish()
})

test('plurals in English and German', () => {
	useEnglish()
	assert.equal(n('himitsu', 'in %n day', 'in %n days', 1), 'in 1 day')
	assert.equal(n('himitsu', 'in %n day', 'in %n days', 2), 'in 2 days')
	useGerman()
	assert.equal(n('himitsu', 'in %n day', 'in %n days', 1), 'in 1 Tag')
	assert.equal(n('himitsu', 'in %n day', 'in %n days', 2), 'in 2 Tagen')
	useEnglish()
})

test('German texts keep their placeholders', () => {
	const ph = (s) => [...s.matchAll(/\{[a-z]+\}|%n|%(?:\d\$)?s|%%/g)].map((m) => m[0]).sort()
	const bad = []
	for (const [k, v] of Object.entries(GERMAN.translations)) {
		const keys = k.startsWith('_') ? k.slice(1, -1).split('_::_') : [k]
		const vals = Array.isArray(v) ? v : [v]
		vals.forEach((x, i) => {
			const src = keys[Math.min(i, keys.length - 1)]
			if (JSON.stringify(ph(src).filter((p) => p !== '%n')) !== JSON.stringify(ph(x).filter((p) => p !== '%n'))) bad.push(k)
		})
	}
	assert.deepEqual(bad, [])
})

test('German quotes open with „ and close with “', () => {
	const bad = Object.values(BUNDLES).flatMap((b) => Object.values(b.translations).flatMap(texts)).filter((x) => x.includes('"') || (x.match(/„/g) || []).length !== (x.match(/“/g) || []).length)
	assert.deepEqual(bad, [])
})

test('one word per thing: minimum turnout, team and pseudonymous, in the app, the store text and both languages', () => {
	const info = readFileSync(join(ROOT, 'appinfo/info.xml'), 'utf8').split('\n').filter((l) => !l.trim().startsWith('<'))
	const shown = [...Object.keys(GERMAN.translations), ...Object.values(BUNDLES).flatMap((b) => Object.values(b.translations).flatMap(texts)), ...info]
	assert.deepEqual(shown.filter((x) => /quorum|circle|kreis|anonym/i.test(x.replace(/https?:\S+/g, ''))), [])
})

test('languageTag gives the account language as a lang attribute (hyphenation of option texts)', () => {
	useGerman()
	assert.equal(languageTag(), 'de')
	useGermanFormal()
	assert.equal(languageTag(), 'de-DE')
	useEnglish()
	assert.equal(languageTag(), 'en')
})
