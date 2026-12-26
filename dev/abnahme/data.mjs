// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The plan of the acceptance data set (dev/abnahme/seed.mjs loads it): accounts, groups, polls, votes, the admin's
// access list. Pure and deterministic: the same plan on every run, so a second run finds what the first built.

import crypto from 'node:crypto'

/** 32 hex digits, as OIDC/Entra hand out account IDs. */
const hexId = (i) => crypto.createHash('sha256').update('himitsu-abnahme-' + i).digest('hex').slice(0, 32)

/** Deterministic pseudo random numbers (mulberry32) from a text. */
export function rng(seedText) {
	let a = crypto.createHash('sha256').update(seedText).digest().readUInt32LE(0)
	return () => {
		a = (a + 0x6d2b79f5) | 0
		let t = Math.imul(a ^ (a >>> 15), 1 | a)
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296
	}
}

const FIRST = ['Annemarie', 'Hans-Joachim', 'Özlem', 'Friederike', 'Karl-Heinz', 'Jürgen', 'Mareike', 'Bärbel', 'Konstantin', 'Dagmar', 'Sören', 'Henriette', 'Maximilian', 'Gülay', 'Wolfgang', 'Ludmila', 'Björn', 'Christiane', 'Ägidius', 'Theresa', 'Jean-Luc', 'Zofia', 'Ulrich', 'Leonie', 'Raphaël', 'Gesine', 'Mustafa', 'Hannelore', 'Pjotr', 'Svenja']
const LAST = ['Müller-Lüdenscheidt', 'Schäfer', 'Großkreutz', 'von Hohenstein-Ebersberg', 'Yılmaz', 'Weißenböck', 'Oberhäuser', 'Nguyễn', 'Kowalczyk', 'Brandstätter', 'Hüttenrauch', 'Zimmermann-Özdemir', 'Fröhlich', 'Pfannenstiel', 'de la Fuente Gómez', 'Kühnemund', 'Abendroth', 'Leutheusser-Schnarrenberger', 'Bäumler', 'Strauß']
const DEPT = ['Buchhaltung', 'Hausverwaltung Süd', 'Mitgliederbetreuung', 'Technischer Dienst', 'Aufsichtsrat', 'Quartiersarbeit', 'Bauabteilung', 'Rechnungsprüfung']

export const ACCOUNT_COUNT = 230
export const ACCOUNTS = Array.from({ length: ACCOUNT_COUNT }, (_, i) => ({
	id: hexId(i),
	name: `${FIRST[i % FIRST.length]} ${LAST[(i * 7 + Math.floor(i / FIRST.length)) % LAST.length]} – ${DEPT[i % DEPT.length]}`,
}))
/** Five hex accounts that create polls next to alice. */
export const OWNERS = ACCOUNTS.slice(0, 5).map((a) => a.id)

// Groups: id and display name. The big one holds everyone of the data set (and alice, bob); carol stays out.
export const GROUPS = [
	{ id: 'abn-mitglieder', name: 'Mitgliederversammlung der Wohnungsbaugenossenschaft Süd eG', members: 'all' },
	{ id: 'abn-vorstand', name: 'Vorstand und Aufsichtsrat (gemeinsame Sitzung)', members: ['alice', ...ACCOUNTS.slice(0, 12).map((a) => a.id)] },
	{ id: 'abn-nord', name: 'Fachgruppe Quartiersentwicklung Nord – ohne alice', members: ACCOUNTS.slice(12, 40).map((a) => a.id) },
	{ id: 'abn-bau', name: 'Bauausschuss Sanierung Häuserblock Lindenstraße 12–28', members: ['alice', ...ACCOUNTS.slice(40, 70).map((a) => a.id)] },
	{ id: 'abn-finanz', name: 'Finanzausschuss und Rechnungsprüfungskommission', members: ['alice', ...ACCOUNTS.slice(70, 90).map((a) => a.id)] },
	{ id: 'abn-garten', name: 'Arbeitsgemeinschaft Gemeinschaftsgärten und Innenhofbegrünung', members: ACCOUNTS.slice(90, 120).map((a) => a.id) },
	{ id: 'abn-jugend', name: 'Jugendbeirat und Vertretung der Auszubildenden', members: ACCOUNTS.slice(120, 140).map((a) => a.id) },
	{ id: 'abn-senioren', name: 'Seniorenbeirat – Barrierefreiheit und Nachbarschaftshilfe', members: ACCOUNTS.slice(140, 170).map((a) => a.id) },
	{ id: 'abn-it', name: 'Arbeitskreis Digitalisierung, Datenschutz und IT-Sicherheit', members: ACCOUNTS.slice(170, 190).map((a) => a.id) },
	{ id: 'abn-energie', name: 'Energiewende-Initiative Photovoltaik und Wärmepumpen', members: ACCOUNTS.slice(190, 210).map((a) => a.id) },
	{ id: 'abn-kultur', name: 'Kulturkreis Sommerfest, Lesungen und Nachbarschaftscafé', members: ACCOUNTS.slice(210, 230).map((a) => a.id) },
	{ id: 'abn-redaktion', name: 'Redaktion der Mitgliederzeitschrift „Unser Quartier“', members: ACCOUNTS.slice(5, 25).map((a) => a.id) },
]
/** The admin's access list: every group above and 40 single hex accounts. carol and admin stay outside. */
export const ACCESS = { restricted: true, groups: GROUPS.map((g) => g.id), users: ACCOUNTS.slice(150, 190).map((a) => a.id) }

const MEMBERS = 'abn-mitglieder'
const DAY = 86400

// ── option texts ─────────────────────────────────────────────────────────
export const RANKED15 = [
	'Komplettsanierung der Fassade des Häuserblocks Lindenstraße 12–28 mit Wärmedämmverbundsystem, neuen dreifach verglasten Fenstern und begrünten Laubengängen, finanziert über ein KfW-Darlehen mit zwanzig Jahren Laufzeit',
	'Bau einer gemeinschaftlich genutzten Photovoltaikanlage auf allen Flachdächern des Quartiers einschließlich Batteriespeicher im Keller des Hauses Nummer 18 und Mieterstrommodell für alle Haushalte',
	'Umwandlung des ehemaligen Heizungskellers in einen Gemeinschaftsraum mit Küche, Werkstatt und Fahrradreparaturstation, offen für alle Mitglieder an sieben Tagen in der Woche',
	'Barrierefreier Umbau sämtlicher Hauseingänge mit Rampen, automatischen Türöffnern und Aufzügen in den Häusern 20, 22 und 24, damit ältere Mitglieder im Quartier wohnen bleiben können',
	'Neugestaltung der Innenhöfe als naturnahe Gemeinschaftsgärten mit Hochbeeten, Obstbäumen, Regenwasserzisternen und einem Spielplatz für Kinder unter zwölf Jahren',
	'Einrichtung eines genossenschaftlichen Carsharing-Angebots mit sechs Elektroautos, zwei Lastenrädern und Ladesäulen in der Tiefgarage, buchbar über die Mitglieder-App',
	'Ankauf des benachbarten Grundstücks Ahornweg 3 für den Neubau von 24 geförderten Wohnungen für Familien, Alleinerziehende und Auszubildende aus der Nachbarschaft',
	'Modernisierung der Bäder in den Altbauwohnungen aus den Fünfzigerjahren mit bodengleichen Duschen, neuen Leitungen und Lüftungsanlagen, Mieterhöhung höchstens acht Prozent',
	'Ausbau der Dachgeschosse in den Häusern 12 bis 16 zu zwölf zusätzlichen Kleinwohnungen für Studierende und Pflegekräfte mit gemeinsamem Dachgarten',
	'Gründung eines Nachbarschaftsfonds von 50 000 Euro jährlich für Härtefälle bei Mietrückständen, Umzugshilfen innerhalb der Genossenschaft und kleine Reparaturen in Eigenleistung',
	'Anschluss aller Gebäude an das Fernwärmenetz der Stadtwerke und Rückbau der Gasetagenheizungen bis Ende 2029, mit Übergangslösungen für Wohnungen ohne Anschlussmöglichkeit',
	'Digitalisierung der Mitgliederverwaltung mit Online-Abstimmungen, digitalem Schwarzen Brett, Schadensmeldungen per App und papierlosen Nebenkostenabrechnungen auf Wunsch',
	'Einstellung einer zusätzlichen Sozialarbeiterin in Vollzeit für Quartiersarbeit, Konfliktmoderation zwischen Nachbarn und Beratung bei Anträgen auf Wohngeld',
	'Rücklage für die Instandhaltung um zwei Millionen Euro erhöhen und dafür die Neubaupläne um drei Jahre verschieben, damit die Nutzungsentgelte stabil bleiben',
	'Keine größeren Investitionen in den nächsten fünf Jahren; stattdessen Tilgung der bestehenden Darlehen und Senkung der Nutzungsentgelte um durchschnittlich vier Prozent',
]
const RESIST12 = [
	'Sommerfest im Innenhof am ersten Samstag im Juli mit Live-Musik bis 22 Uhr',
	'Sommerfest im Stadtpark mit Grillplätzen, Hüpfburg und Flohmarkt der Kinder',
	'Gemeinsamer Ausflug mit zwei Reisebussen an den Bodensee einschließlich Schifffahrt',
	'Nachbarschaftsfrühstück an jedem ersten Sonntag im Monat im Gemeinschaftsraum',
	'Kulturabend mit Lesung, Kabarett und Ausstellung der Malgruppe in der Turnhalle',
	'Straßenfest gemeinsam mit den Nachbargenossenschaften in der gesperrten Lindenstraße',
	'Kein Fest in diesem Jahr, das Budget von 8 000 Euro geht in den Nachbarschaftsfonds',
	'Weihnachtsmarkt im Dezember mit Ständen der Mitglieder statt eines Sommerfests',
	'Kinder- und Jugendfest mit Fußballturnier, Kletterwand und Kinderdisco',
	'Interkulturelles Kochfest, bei dem jeder Haushalt ein Gericht aus seiner Heimat mitbringt',
	'Herbstfest mit Pflanzaktion im neuen Gemeinschaftsgarten und Kürbissuppe für alle',
	'Fest zum hundertjährigen Bestehen der Genossenschaft mit Festschrift und Empfang im Rathaus',
]
const CONSENT8 = [
	'Antrag 1: Die Hausordnung erlaubt künftig das Grillen mit Elektrogrills auf Balkonen und Terrassen.',
	'Antrag 2: Die Ruhezeiten an Sonn- und Feiertagen werden auf 12 bis 15 Uhr und ab 22 Uhr beschränkt.',
	'Antrag 3: Haustiere bis Katzengröße sind ohne gesonderte Genehmigung des Vorstands erlaubt.',
	'Antrag 4: Die Waschküchen werden über ein Buchungssystem in der Mitglieder-App vergeben.',
	'Antrag 5: Fahrräder dürfen nicht mehr in den Treppenhäusern abgestellt werden; dafür entstehen 80 überdachte Stellplätze.',
	'Antrag 6: Die Gästewohnung im Haus 14 kann von Mitgliedern bis zu vierzehn Nächte im Jahr gebucht werden.',
	'Antrag 7: Die Mitgliederversammlung findet künftig zusätzlich hybrid mit Videoübertragung statt.',
	'Antrag 8: Schriftliche Stimmabgabe ist bei allen Satzungsänderungen auch digital über Himitsu möglich.',
]
const MULTI20 = [
	'Hochbeete', 'Obstbäume', 'Bienenhotel', 'Kräuterspirale', 'Sandkasten', 'Tischtennisplatte', 'Boulebahn', 'Sitzbänke mit Lehne',
	'Trinkbrunnen', 'Fahrradbügel', 'Kompostanlage', 'Regenwasserzisterne', 'Pergola mit Weinreben', 'Grillplatz', 'Bücherschrank',
	'Schaukel für Kleinkinder', 'Beleuchtung der Wege mit Bewegungsmeldern', 'Insektenwiese statt Rasen', 'Überdachter Treffpunkt für Jugendliche', 'Werkzeugschuppen für Gartengeräte',
]
const SINGLE = [
	['Ja, wir stimmen dem Vorschlag in der vorliegenden Fassung zu', 'Nein, der Vorschlag soll vom Vorstand überarbeitet werden', 'Enthaltung'],
	['Angebot der Firma Hoch- und Tiefbau Brandstätter GmbH & Co. KG über 1,24 Mio. Euro', 'Angebot der Genossenschaftlichen Bauhütte Süd eG über 1,31 Mio. Euro mit fünf Jahren Gewährleistung', 'Angebot der Arbeitsgemeinschaft Sanierung Lindenstraße über 1,19 Mio. Euro', 'Ausschreibung wiederholen'],
	['Dienstag, 18:30 Uhr, im Gemeinschaftsraum', 'Donnerstag, 19:00 Uhr, als Videokonferenz', 'Samstag, 10:00 Uhr, in der Turnhalle der Grundschule am Lindenplatz'],
	['Weiter mit dem bisherigen Energieversorger (Festpreis bis 2028)', 'Wechsel zu den Stadtwerken mit Ökostrom aus der Region', 'Wechsel zur Bürgerenergiegenossenschaft Oberland eG'],
]
const RANK_SHORT = ['Fernwärme', 'Wärmepumpen je Haus', 'Pelletheizung im Quartier', 'Blockheizkraftwerk mit Biogas', 'Gasbrennwert bis 2035']

// ── polls ────────────────────────────────────────────────────────────────
// key: stable name (pages and figures use it); owner; mode; status open|closed; voters: list for the API;
// votes: how many hex accounts vote (from voterFrom on); alice: whether alice votes.
const P = []
const add = (p) => P.push({ voterFrom: 5, votes: 0, alice: false, closesIn: 0, description: '', thresholdPercent: 0, maxSelections: 0, quorumPercent: 0, ...p })
const group = (id) => [{ type: 'group', id }]
const desc = (topic) => `Liebe Mitglieder,\n\nder Vorstand bittet um eure Stimme zum Thema „${topic}“. Die Unterlagen liegen seit vier Wochen im Mitgliederbereich aus und wurden in zwei Informationsabenden vorgestellt.\n\nDie Abstimmung ist geheim: niemand, auch nicht der Vorstand, kann sehen, wer wie abgestimmt hat. Bei Fragen wendet euch bitte an die Geschäftsstelle in der Lindenstraße 20 (Montag bis Donnerstag, 9 bis 16 Uhr).`

// The scenes the pages name.
add({ key: 'rang', owner: 'alice', mode: 'ranked_choice', status: 'open', voters: group(MEMBERS), options: RANKED15, closesIn: 14 * DAY,
	title: 'Investitionsprogramm 2027–2031: Rangfolge der fünfzehn Vorschläge aus der Mitgliederwerkstatt für die Sanierung, den Neubau und die Quartiersarbeit der Wohnungsbaugenossenschaft Süd' })
add({ key: 'widerstand', owner: OWNERS[0], mode: 'resistance', status: 'open', voters: group(MEMBERS), options: RESIST12, thresholdPercent: 40, closesIn: 6 * DAY,
	title: 'Systemisches Konsensieren: Wie feiern wir das Jubiläumsjahr der Genossenschaft? Zwölf Vorschläge aus dem Kulturkreis' })
add({ key: 'konsent', owner: OWNERS[1], mode: 'consent', status: 'open', voters: group(MEMBERS), options: CONSENT8,
	title: 'Konsent zur neuen Hausordnung 2027: acht Änderungsanträge der Arbeitsgruppe Zusammenleben' })
add({ key: 'mehrfach', owner: 'alice', mode: 'multiple_choice', status: 'open', voters: group(MEMBERS), options: MULTI20, maxSelections: 5, closesIn: 2 * DAY,
	title: 'Gestaltung der Innenhöfe: Welche fünf Elemente wünscht ihr euch am meisten für die Gemeinschaftsgärten?' })
add({ key: 'abgestimmt', owner: OWNERS[2], mode: 'simple_majority', status: 'open', voters: group(MEMBERS), options: SINGLE[3], votes: 120, alice: true,
	title: 'Wahl des Stromanbieters für den Allgemeinstrom aller Häuser ab dem 1. Januar 2027 (Ergebnis erst nach dem Ende)' })
add({ key: 'eigene', owner: 'alice', mode: 'absolute_majority', status: 'open', options: SINGLE[2], closesIn: 21 * DAY,
	voters: ACCOUNTS.slice(100, 190).map((a) => ({ type: 'user', id: a.id })),
	title: 'Termin der außerordentlichen Mitgliederversammlung zur Satzungsänderung – Abstimmung der neunzig Delegierten aus allen Häusern' })
add({ key: 'ergebnis-rang', owner: 'alice', mode: 'ranked_choice', status: 'closed', voters: group(MEMBERS), options: RANKED15, votes: 200, alice: true,
	title: 'Abgeschlossen: Investitionsprogramm 2022–2026 – Rangfolge der fünfzehn Vorschläge (Stichwahl in mehreren Runden)' })
add({ key: 'ergebnis-widerstand', owner: OWNERS[0], mode: 'resistance', status: 'closed', voters: group(MEMBERS), options: RESIST12, votes: 200, thresholdPercent: 40, alice: true,
	title: 'Abgeschlossen: Systemisches Konsensieren zum Sommerfest des vergangenen Jahres mit zwölf Vorschlägen' })
add({ key: 'ergebnis-konsent', owner: OWNERS[1], mode: 'consent', status: 'closed', voters: group(MEMBERS), options: CONSENT8, votes: 200,
	title: 'Abgeschlossen: Konsent zur Hausordnung 2025 mit acht Änderungsanträgen der Arbeitsgruppe Zusammenleben' })
add({ key: 'zweidrittel', owner: OWNERS[3], mode: 'two_thirds_majority', status: 'closed', voters: group(MEMBERS), options: SINGLE[0], votes: 200, quorumPercent: 50, alice: true,
	title: 'Abgeschlossen: Satzungsänderung § 14 Absatz 3 – Zweidrittelmehrheit und Quorum von fünfzig Prozent erforderlich' })

// Closed polls of every mode, 200 votes each.
const CLOSED_TOPICS = [
	['simple_majority', 'Vergabe der Dacharbeiten Lindenstraße 12–28 an einen der drei Anbieter aus der Ausschreibung', SINGLE[1]],
	['simple_majority', 'Termin der ordentlichen Mitgliederversammlung im Frühjahr', SINGLE[2]],
	['absolute_majority', 'Zustimmung zum Jahresabschluss und zur Entlastung des Vorstands für das Geschäftsjahr', SINGLE[0]],
	['two_thirds_majority', 'Satzungsänderung zur Einführung digitaler Mitgliederversammlungen', SINGLE[0]],
	['multiple_choice', 'Welche Angebote soll der Gemeinschaftsraum bekommen? Bis zu fünf Nennungen', MULTI20.slice(0, 12)],
	['ranked_choice', 'Rangfolge der Heizungsvarianten für den Altbaubestand nach der kommunalen Wärmeplanung', RANK_SHORT],
	['consent', 'Konsent zum Leitbild „Gemeinsam wohnen, gemeinsam entscheiden“ in der überarbeiteten Fassung', CONSENT8.slice(0, 3)],
	['resistance', 'Widerstandsabfrage zur Gestaltung des Vorplatzes vor der Geschäftsstelle', RESIST12.slice(0, 6)],
]
for (const [i, [mode, topic, options]] of CLOSED_TOPICS.concat(CLOSED_TOPICS.slice(0, 6)).entries()) {
	if (P.filter((p) => p.status === 'closed').length >= 18) break
	add({ key: `zu-${i + 1}`, owner: i % 2 ? 'alice' : OWNERS[i % 5], mode, status: 'closed', voters: group(MEMBERS), options, votes: 200, alice: i % 2 === 0,
		maxSelections: mode === 'multiple_choice' ? 5 : 0, thresholdPercent: mode === 'resistance' ? 30 : 0, description: desc(topic),
		title: `Abgeschlossen ${2025 - (i % 3)}: ${topic}` })
}

// Open polls of every mode, for several groups; some with votes in, alice voted in a few.
const OPEN_TOPICS = [
	['simple_majority', 'abn-vorstand', 'Vorsitz der gemeinsamen Sitzung von Vorstand und Aufsichtsrat im kommenden Quartal', SINGLE[2]],
	['absolute_majority', 'abn-bau', 'Freigabe des zweiten Bauabschnitts der Sanierung Lindenstraße mit Mehrkosten von 180 000 Euro', SINGLE[0]],
	['two_thirds_majority', 'abn-finanz', 'Aufnahme eines Darlehens über 2,4 Millionen Euro bei der Genossenschaftsbank für den Ankauf Ahornweg 3', SINGLE[0]],
	['multiple_choice', MEMBERS, 'Welche Themen sollen auf die Tagesordnung der nächsten Mitgliederversammlung? Mehrfachnennung möglich', MULTI20.slice(5, 15)],
	['ranked_choice', 'abn-bau', 'Rangfolge der Heizungsvarianten für die Häuser 20 bis 24 nach dem Gutachten des Ingenieurbüros', RANK_SHORT],
	['consent', 'abn-vorstand', 'Konsent zur Geschäftsordnung des Vorstands mit den Änderungen aus der Klausurtagung', CONSENT8.slice(3, 6)],
	['resistance', 'abn-finanz', 'Widerstandsabfrage: Wie verwenden wir den Überschuss des Geschäftsjahres?', RESIST12.slice(4, 10)],
	['simple_majority', MEMBERS, 'Name für den neuen Gemeinschaftsraum im ehemaligen Heizungskeller des Hauses Nummer 18', ['Lindentreff', 'Kesselhaus', 'Quartierswohnzimmer', 'Zum Alten Heizkeller']],
	['simple_majority', 'abn-nord', 'Sprecherin oder Sprecher der Fachgruppe Quartiersentwicklung Nord für die nächsten zwei Jahre', ACCOUNTS.slice(12, 16).map((a) => a.name)],
	['absolute_majority', 'abn-nord', 'Stellungnahme der Fachgruppe zum Bebauungsplan Nordtangente in der vorliegenden Fassung', SINGLE[0]],
	['multiple_choice', 'abn-nord', 'Welche Projekte soll die Fachgruppe Nord im kommenden Jahr vorrangig angehen?', MULTI20.slice(8, 16)],
	['consent', 'abn-nord', 'Konsent zum Arbeitsprogramm der Fachgruppe Quartiersentwicklung Nord', CONSENT8.slice(0, 2)],
	['two_thirds_majority', MEMBERS, 'Satzungsänderung: Erhöhung der Pflichtanteile von zwei auf drei Geschäftsanteile für neue Mitglieder', SINGLE[0]],
	['absolute_majority', MEMBERS, 'Beitritt der Genossenschaft zum Bündnis für bezahlbares Wohnen in der Region Oberland', SINGLE[0]],
	['multiple_choice', 'abn-bau', 'Welche Bodenbeläge sollen bei der Modernisierung der Treppenhäuser zur Auswahl stehen?', ['Linoleum', 'Naturstein', 'Kautschuk', 'Terrazzo', 'Eichenparkett geölt', 'Fliesen in Holzoptik']],
	['ranked_choice', 'abn-finanz', 'Rangfolge der Banken für die Anschlussfinanzierung des Neubaus am Ahornweg', ['Genossenschaftsbank Oberland eG', 'Sparkasse Südland', 'Umweltbank für nachhaltiges Bauen', 'Förderbank des Landes']],
	['simple_majority', 'abn-finanz', 'Wahl der Prüfungsgesellschaft für den Jahresabschluss des kommenden Geschäftsjahres', SINGLE[1].slice(0, 3)],
	['resistance', 'abn-bau', 'Widerstandsabfrage zur Farbgestaltung der Fassade der Häuser 12 bis 16', ['Altweiß mit grauen Faschen', 'Ocker mit weißen Fensterrahmen', 'Hellgrün', 'Sandstein', 'Taubenblau']],
	['consent', MEMBERS, 'Konsent zum Datenschutzkonzept der neuen Mitglieder-App einschließlich Schadensmeldung per Foto', CONSENT8.slice(6, 8)],
	['simple_majority', 'abn-vorstand', 'Ort der Klausurtagung von Vorstand und Aufsichtsrat im Frühjahr', ['Tagungshaus am See', 'Geschäftsstelle Lindenstraße', 'Bildungszentrum der Genossenschaftsverbände']],
]
const NOT_ALICE = new Set(['abn-nord'])
for (const [i, [mode, grp, topic, options]] of OPEN_TOPICS.entries()) {
	const withVotes = i < 8 && !NOT_ALICE.has(grp)
	// the owner picks the group in the wizard, so they are a member of it
	const members = grp === MEMBERS ? ['alice', ...OWNERS] : GROUPS.find((g) => g.id === grp).members
	const hexMembers = members.filter((m) => m !== 'alice')
	const owner = i % 3 === 0 && members.includes('alice') ? 'alice' : hexMembers[i % Math.min(5, hexMembers.length)]
	const size = grp === MEMBERS ? 232 : (GROUPS.find((g) => g.id === grp).members.length)
	const voterFrom = grp === MEMBERS ? 5 : grp === 'abn-vorstand' ? 0 : ACCOUNTS.findIndex((a) => a.id === GROUPS.find((g) => g.id === grp).members.find((m) => m !== 'alice'))
	add({ key: `offen-${i + 1}`, owner, mode, status: 'open', voters: group(grp), options, voterFrom,
		votes: withVotes ? Math.min(40 + i * 10, size - 3) : 0, alice: withVotes && i % 2 === 0,
		maxSelections: mode === 'multiple_choice' ? 3 : 0, thresholdPercent: mode === 'resistance' ? 50 : 0,
		closesIn: [0, 2 * DAY, 21 * DAY][i % 3], description: i % 2 ? desc(topic) : '',
		title: topic })
}
// a closed poll has exactly 200 votes: alice's included
for (const p of P) if (p.status === 'closed' && p.alice) p.votes = 199
for (const p of P) if (!p.description) p.description = desc(p.title.replace(/^Abgeschlossen[^:]*: /, '').slice(0, 90))

export const POLLS = P

/** The ballot of voter number `n` in poll `p`, given the option ids in plan order. */
export function ballot(p, optionIds, n) {
	const r = rng(`${p.key}#${n}`)
	// a bias so that results have a clear but not unanimous shape
	const pick = () => {
		const w = optionIds.map((_, i) => 1 / (1 + i * 0.6) + r() * 0.5)
		let s = w.reduce((a, b) => a + b, 0) * r()
		for (let i = 0; i < w.length; i++) { s -= w[i]; if (s <= 0) return i }
		return w.length - 1
	}
	switch (p.mode) {
	case 'simple_majority': case 'absolute_majority': case 'two_thirds_majority':
		return { optionId: optionIds[pick()] }
	case 'multiple_choice': {
		const max = p.maxSelections || optionIds.length
		const k = 1 + Math.floor(r() * max)
		const s = new Set()
		while (s.size < k) s.add(optionIds[pick()])
		return { selected: [...s] }
	}
	case 'ranked_choice': {
		const order = optionIds.map((id, i) => ({ id, w: r() * (1 + i * 0.25) })).sort((a, b) => a.w - b.w).map((x) => x.id)
		// complete rankings only: the server refuses a ballot that does not rank every option once
		return { ranking: order }
	}
	case 'resistance':
		return { scores: Object.fromEntries(optionIds.map((id, i) => [id, Math.max(0, Math.min(10, Math.round(r() * 6 + i * 0.4 - 1)))])) }
	case 'consent':
		return { consent: Object.fromEntries(optionIds.map((id) => { const x = r(); return [id, x < 0.7 ? 'yes' : x < 0.92 ? 'reservation' : 'objection'] })) }
	}
	throw new Error('unknown mode ' + p.mode)
}
