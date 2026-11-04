# Himitsu — UX-Übergabe an die Design-Session

**App:** Himitsu (geheime Team-Abstimmungen für Nextcloud) · **Version:** 0.5.2 · **Stand:** 2026-07-14
**Auftrag:** „Ich möchte das UX etwas verfeinern." Diese Übergabe ist das Briefing für eine design-fokussierte Folgesitzung (»opendesign«).

---

## 0. Wie diese Übergabe entstand — und ihre Grenzen

Grundlage ist ein 14-Agenten-Fan-out über den kompletten Frontend-Code: **8 Inventar-Leser** (je UI-Fläche) + **6 UX-Kritiker** (Visuelle Hierarchie, Barrierefreiheit, Interaktion/Feedback, Microcopy, Responsive, Informationsarchitektur). Jede Aussage trägt eine `datei:zeile`-Referenz zum Nachschlagen.

**Vorbehalte, bitte ernst nehmen:**
- Die Analyse ist **code-basiert**, nicht aus gerendertem UI. Kontraste, iOS-Zoom, Screenreader-Ansagen etc. sind **abgeleitet, nicht gemessen** — vor dem Umsetzen am echten Bild/Gerät gegenprüfen.
- Mehrere Befunde tauchen aus verschiedenen Blickwinkeln auf (z. B. „PollList hat keinen Ladezustand" fiel 3 Kritikern auf). Solche Mehrfachnennungen sind unten **entdoppelt** und gelten als besonders belastbar.

---

## 1. Kontext in 60 Sekunden

Himitsu erstellt geheime Abstimmungen für Nextcloud-Gruppen/Circles in **7 Modi**: einfache / absolute / Zweidrittelmehrheit, Widerstandsabfrage (systemisches Konsensieren), Konsent, Mehrfachauswahl, Rangfolge (Instant-Runoff). Stimmen werden pseudonymisiert (HMAC-Token statt User-ID) gespeichert. Zuletzt neu (0.5.x): Modus-Badges, Admin-Zugriffssteuerung, Offen/Abgeschlossen-Trennung mit Einklapp-Bereich, Mehrfachauswahl-Limit, Frist + Auto-Close, Quorum, Benachrichtigungen, CSV-Export, Bestätigungsdialoge, und **„Ergebnisse bis Ende verbergen"** (`hideResults`).

---

## 2. Technische Leitplanken (bitte respektieren)

| Thema | Regel |
|---|---|
| Framework | Vue **3** Options API + **@nextcloud/vue 9** + vue-router 4 (seit Factory-Job 306; vorher Vue 2.7 + @nextcloud/vue 8). |
| Reaktivität | Vue 3: `arr[i] = x` und neue Objekt-Schlüssel sind reaktiv; kein `this.$set` mehr. |
| Toasts | Über [src/toast.js](../src/toast.js) → globale `OCP.Toast`. **`@nextcloud/dialogs` ist NICHT installiert** und darf nicht neu gebündelt werden (Bundle-Bloat). `showSuccess/showError/apiError` nutzen. |
| Ergebnis-Zugriff | **Serverseitig erzwungen** in `denyResultsAccess()` ([lib/Controller/PollApiController.php:187](../lib/Controller/PollApiController.php#L187)). `canSeeResults` im Client **spiegelt** das nur. UI-Umbauten ändern keinen Zugriff — aber sie müssen zum Server-Gate passen, sonst zeigt die UI etwas an, das der Endpunkt mit 403 verweigert. |
| Widerstands-Skala | Server rechnet `thresholdPercent / 10` (0–100 → 0–10), [lib/Service/TallyService.php:94-97](../lib/Service/TallyService.php#L94). Die Auszählung ist **korrekt** — nicht „reparieren". Das Problem ist rein die **angezeigte** Skala (siehe D1). |
| Build/Deploy | `npm run build` (Webpack). `occ upgrade` **nur bei neuer Migration** nötig. Cheat-Sheet unten (§8). |

**Bewusste Entscheidungen — sehen aus wie Bugs, sind aber gewollt:**
- Der Abgeschlossen-Bereich ist ein **natives `<details>/<summary>`** (Screenreader-/Tastatur-Semantik gratis, deshalb *kein* manuelles `aria-expanded`), [PollList.vue:43-51](../src/views/PollList.vue#L43).
- Bei `hideResults` sieht **auch die Ersteller:in** bewusst keinen Live-Zwischenstand (Fairness). Das ist Absicht — siehe aber Owner-Sonderfall F5.

---

## 3. Flächen-Landkarte (Inventar)

| Fläche | Datei | Einstieg / Route | Kernzustände |
|---|---|---|---|
| Übersicht | [src/views/PollList.vue](../src/views/PollList.vue) | `/` (Start) | Leer · Offen-Sektion · Abgeschlossen (einklappbar) · Erstellen-Modal. **Kein Lade-/Fehlerzustand.** |
| Detail | [src/views/PollDetail.vue](../src/views/PollDetail.vue) | `/poll/:id` | Laden (Spinner) · Nicht gefunden · Ergebnisse · Wahlformular · „nicht wahlberechtigt" · „bereits abgestimmt" · Schließen-Bestätigung. |
| Wahlformular | [src/components/VoteForm.vue](../src/components/VoteForm.vue) | in Detail eingebettet | 7 Modi (Radio / Checkbox+Limit / Slider / Select / Rangfolge) · Bestätigungsdialog · Submit-Spinner. |
| Erstellen | [src/components/CreatePoll.vue](../src/components/CreatePoll.vue) | Modal aus Übersicht | Formular mit modusabhängigen Feldern · Optionsliste · `hideResults`-Schalter. |
| Ergebnisse | [src/components/ResultsView.vue](../src/components/ResultsView.vue) | in Detail eingebettet | Balken (choice), Textzeilen (resistance/consent), Runden (ranked), Beteiligung/Quorum. |
| Admin | [src/views/AdminSettings.vue](../src/views/AdminSettings.vue) | Admin-Einstellungen | Zugriff auf Gruppen/User beschränken · Auto-Save mit Inline-Status. |
| Shell/Routing | [src/App.vue](../src/App.vue), [src/main.js](../src/main.js), [templates/noaccess.php](../templates/noaccess.php) | — | Nur `/` + `/poll/:id`, kein Catch-all. `noaccess` ist eine Sackgasse ohne Link. |

Datenfluss: [src/api.js](../src/api.js). Es gibt eine ungenutzte `remove()`-Funktion (Löschen) ohne UI-Einstieg (siehe F6).

---

## 4. Design-Sprache heute

**Genutzt:** NC-Komponenten (`NcButton`, `NcModal`, `NcTextField/TextArea/Select`, `NcCheckboxRadioSwitch`, `NcEmptyContent`, `NcLoadingIcon`), NC-CSS-Tokens (`--color-*`, `--border-radius*`), scoped CSS je Komponente, `.sv-*`-Klassenpräfix, Seitenrahmen `max-width: 720px`.

**Wiederkehrende Schwächen der visuellen Sprache (Konsolidierungs-Potenzial):**
- **Pill/Chip dreifach handgeschrieben**: `.sv-badge` (PollList + PollDetail) und `.sv-tag` (ResultsView) sind praktisch identisch, driften aber auseinander. Jede Änderung an drei Stellen. → **eine** Chip-Klasse.
- **Confirm-Dialog dupliziert**: `.sv-confirm/__title/__text/__actions` ist in [VoteForm.vue:280-296](../src/components/VoteForm.vue#L280) und [PollDetail.vue:242-258](../src/views/PollDetail.vue#L242) **wortgleich kopiert**; ebenso `.sv-page` und der `.sv-badge`-Satz.
- **Hartkodierte Hex-Fallbacks** (`#2d7d46`, `#c1861a`, `#c33`) und **fest verdrahtetes `#fff`** auf Farbflächen streuen über vier Dateien — statt `var(--color-*-text)`. Auf hellen Themes Kontrastrisiko.
- **Native Controls selbst gestylt** (`datetime-local`, `<select>`, `range`) brechen optisch aus dem NC-Feld-Look aus (Höhe, Fokusring, Radius).
- **Kein Icon-System**: Zurück-`‹`, `+`, Rang-`↑/↓` sind Textglyphen, das Chevron ist Inline-SVG, `hideResults` mal Text-Badge, mal 🔒-Emoji. Uneinheitlich.
- **Typo-Skala ad-hoc**: Modal-Titel 21px vs. 18px, Sektions-Titel 16px vs. 17px — nicht bedeutungstragend, nur zufällig.
- **`prefers-reduced-motion`** deckt nur die Chevron-Rotation ab; Balken- und Hover-Transitions laufen weiter.

---

## 5. Top-Empfehlungen (wenn wenig Zeit)

In Reihenfolge des spürbaren Nutzerwerts:

1. **Ladezustand + Fehlerbehandlung in der Übersicht** — beim Öffnen blitzt bei *jedem* Aufruf „Noch keine Abstimmungen" auf, und ein Ladefehler ist optisch nicht von „wirklich leer" zu unterscheiden. PollDetail macht es schon richtig; PollList ist der Ausreißer. (B1, Aufwand: klein)
2. **Widerstands-Skala vereinheitlichen** — Ersteller:in tippt „0–100", alle anderen sehen „/ 10". Verwirrend, obwohl der Server korrekt umrechnet. Reines Präsentationsproblem. (D1, klein–mittel)
3. **Frist in die Karten holen** — für offene Abstimmungen ist „wann schließt sie?" die wichtigste Info; sie liegt im Payload, wird aber nirgends gezeigt. Nutzer muss jede Abstimmung einzeln öffnen. Dafür den **redundanten Status-Badge** (Sektion sagt schon „Offen") ersetzen. (F2 + Konsistenz A1, mittel)
4. **Barrierefreiheits-Pass für die Voting-Controls** — Slider, Konsent-Select und Rang-Buttons haben *keinen* zugänglichen Namen; für Screenreader ist die Stimmabgabe teils blind. Alles kleine `aria-label`-Ergänzungen. (C1–C3, klein)
5. **Kontrast: weiße Schrift auf Warn-Amber** unterschreitet AA (~3,1:1) bei wichtigen Statusmeldungen. Auf dunklen Text umstellen. (C4, klein)
6. **Ungewollte Default-Stimme verhindern** — bei Konsent/Widerstand/Rangfolge kann man ohne jede Interaktion „Verbindlich abstimmen" drücken und gibt die (nicht neutralen) Defaults als unwiderrufliche Stimme ab. (F… „Interaktion erzwingen", mittel)
7. **Chip- und Confirm-Dialog-Duplikate konsolidieren** — zahlt auf alle folgenden Änderungen ein. (Refactor R1/R2, mittel)

---

## 6. Vollständiger Backlog nach Thema

> Legende Aufwand: **S** klein · **M** mittel · **L** groß. Priorität aus Schweregrad × Häufigkeit.

### A — Konsistenz & Redundanz
- **A1 (hoch)** Redundanter Status-Badge: Karten in Sektion „Offen"/„Abgeschlossen" tragen zusätzlich „offen"/„geschlossen". Entfernen; Platz für Frist (F2) nutzen. [PollList.vue:32-34,72-74](../src/views/PollList.vue#L32) · S
- **A2 (mittel)** Zwei optisch **identische** Outline-Badges nebeneinander (`.sv-badge.type` = `.sv-badge.locked`): „Widerstandsabfrage" und „Ergebnisse verborgen" kaum unterscheidbar. Schloss-Glyph oder dezente Einfärbung. [PollList.vue:221-242](../src/views/PollList.vue#L221) · S
- **A3 (mittel)** `hideResults`-Badge nur in der Offen-Liste; fehlt bei geschlossenen Karten. (Für geschlossene ist die Info aber ohnehin moot — bewusst entscheiden.) [PollList.vue:31](../src/views/PollList.vue#L31) · S
- **A4 (mittel)** „Nicht wahlberechtigt" als voller Amber-**Warn**block — ist aber ein neutraler Zustand, kein Fehler. `.sv-notice--info` existiert bereits. [PollDetail.vue:37-39](../src/views/PollDetail.vue#L37) · S
- **A5 (niedrig)** Uneinheitliche Typo-Skala (21/18/17/16px). Kleine Skala festlegen, Ausreißer angleichen. · S
- **A6 (niedrig)** Doppelter Primär-CTA im Leerzustand (Header-Button + EmptyContent-Aktion, wortgleich). Im Leerzustand nur einen zeigen. [PollList.vue:5,14](../src/views/PollList.vue#L5) · S
- **A7 (niedrig)** Ungestylter Badge bei unerwartetem `status` (nur `.open/.closed` definiert). Fallback-Stil ergänzen. · S

### B — Zustände & Feedback
- **B1 (hoch)** PollList: **kein Ladezustand** (Leer-Flash) und **kein Fehlerhandling** (stumme leere Liste bei Netzwerkfehler, unbehandelte Rejection). `loading`-Flag + try/catch + `showError`, EmptyContent erst bei `!loading`. [PollList.vue:131-138](../src/views/PollList.vue#L131) · S
- **B2 (mittel)** CreatePoll: `getSources()` in `created()` **ohne** try/catch — schlägt es fehl, bleibt „Team" leer, „Erstellen" ewig deaktiviert, keine Erklärung. try/catch + `:loading` am Select. [CreatePoll.vue:166-169](../src/components/CreatePoll.vue#L166) · S
- **B3 (mittel)** AdminSettings: Settings-Fetch **ohne** Fehlerbehandlung → stummes Default-Formular (Admin hält „leer" für „keine Beschränkung"). [AdminSettings.vue:68-78](../src/views/AdminSettings.vue#L68) · S
- **B4 (niedrig)** AdminSettings: „Gespeichert." verschwindet nie (kein Timeout); wirkt nach kurzer Zeit wie feste Beschriftung. Nach ~3 s leeren. · S
- **B5 (niedrig)** AdminSettings: Auto-Save **ohne Debounce** + keine Serialisierung → Request-Spam, Status flackert, Races. `save()` ~400 ms debouncen (searchTimer-Muster ist schon da). [AdminSettings.vue:19,32,80-98](../src/views/AdminSettings.vue#L80) · M
- **B6 (niedrig)** Erstellen-Modal ist während `submitting` per Esc/Backdrop schließbar (Abbrechen-Button ist gesperrt — inkonsistent). Führt zu „Erfolgstoast, aber Abstimmung fehlt in Liste". `@busy` hochspiegeln → `:can-close="!busy"`. [PollList.vue:83](../src/views/PollList.vue#L83) · S — dasselbe Modal-can-close-Thema auch im Vote-Dialog ([VoteForm.vue:62 vs 69](../src/components/VoteForm.vue#L62)).

### C — Barrierefreiheit
- **C1 (hoch)** Widerstands-**Slider** ohne zugänglichen Namen. `:aria-label="opt.text + ' – Widerstand 0…10'"` + `:aria-valuetext`. [VoteForm.vue:30](../src/components/VoteForm.vue#L30) · S
- **C2 (hoch)** Konsent-**Select** ohne zugänglichen Namen. `:aria-label="opt.text"`. [VoteForm.vue:39](../src/components/VoteForm.vue#L39) · S
- **C3 (hoch)** Rang-**Buttons** nur `↑/↓`. `:aria-label="optionText(id) + ' nach oben/unten verschieben'"` + optional `aria-live` für neue Position. [VoteForm.vue:52-53](../src/components/VoteForm.vue#L52) · S
- **C4 (hoch)** **Kontrast**: weißer Text auf `--color-warning` (~3,1:1 < AA 4,5:1) bei `.sv-notice` und `.sv-winner.fail`. Dunkler Text. [PollDetail.vue:271](../src/views/PollDetail.vue#L271), [ResultsView.vue:149](../src/components/ResultsView.vue#L149) · S
- **C5 (mittel)** Radio-/Checkbox-Gruppen ohne `role="radiogroup"/"group"` + Name. Titel als Prop an VoteForm reichen, als `aria-label` nutzen. [VoteForm.vue:4](../src/components/VoteForm.vue#L4) · M
- **C6 (mittel)** Admin-Statuszeile ohne `aria-live` → Speicher-/Fehlerstatus wird nicht angesagt. `role="status"` / `aria-live`. [AdminSettings.vue:40](../src/views/AdminSettings.vue#L40) · S
- **C7 (mittel)** Mehrfachauswahl-Zähler „(n/X)" ohne Live-Region; Deaktivierung weiterer Checkboxen ohne Ansage. `aria-live="polite"`. [VoteForm.vue:13](../src/components/VoteForm.vue#L13) · S
- **C8 (mittel)** Mehrere „Entfernen"-Buttons ohne Optionsbezug. `:aria-label="'Option ' + (i+1) + ' entfernen'"`. [CreatePoll.vue:68](../src/components/CreatePoll.vue#L68) · S
- **C9 (mittel)** `NcModal`s ohne `name` → Screenreader sagt nur „Dialog". `name="…"` je Aktion (ggf. redundante interne `<h3>` entfernen). · S
- **C10 (niedrig)** Balken sind reine `<div>` ohne `role="progressbar"/aria-valuenow`; Gewinner nur per **Farbe** signalisiert. [ResultsView.vue:19-21,139-141](../src/components/ResultsView.vue#L19) · M
- **C11 (niedrig)** Status-Badges/Notices ohne `aria-live` → Statuswechsel nach Vote/Close werden nicht angekündigt. · S

### D — Microcopy & Verständlichkeit (Du-Form)
- **D1 (hoch)** **Widerstands-Skala widerspricht sich**: Erstellung „(0-100)", Abstimmung/Ergebnis „/ 10". Server rechnet korrekt um — **nur die Anzeige** vereinheitlichen (beide auf 0–10 *oder* Ergebnis zusätzlich in %). [CreatePoll.vue:23](../src/components/CreatePoll.vue#L23) vs [VoteForm.vue:30](../src/components/VoteForm.vue#L30) · S–M
- **D2 (mittel)** „Mindestbeteiligung" (Erstellen) vs. „Quorum" (Ergebnis) — ein Konzept, zwei Wörter. Durchgängig „Mindestbeteiligung". · S
- **D3 (mittel)** „**Sie** existiert nicht …" am Satzanfang liest sich wie Höflichkeitsanrede (Bruch der Du-Linie). → „Diese Abstimmung existiert nicht, oder du hast keinen Zugriff darauf." [PollDetail.vue:11](../src/views/PollDetail.vue#L11) · S
- **D4 (mittel)** „(mindestens 2)" beim Mehrfachauswahl-Hinweis wird als **Wähler-Pflicht** missverstanden (gemeint: Obergrenze). Klammer entfernen/umformulieren. [CreatePoll.vue:33-35](../src/components/CreatePoll.vue#L33) · S
- **D5 (mittel)** „**Wähler**" (generisches Maskulinum) neben sonst durchgängigem „Wahlberechtigte". Angleichen. [CreatePoll.vue:34](../src/components/CreatePoll.vue#L34) · S
- **D6 (mittel)** Rangfolge ohne Anleitung; „Instant-Runoff" bleibt unerklärt. Kurze Erklärzeile + „Rangfolge (Präferenzwahl)". [VoteForm.vue:48-56](../src/components/VoteForm.vue#L48) · S
- **D7 (niedrig)** Konsent: dass **Einspruch blockiert**, steht nirgends. Kurzhinweis wie beim Widerstand. [VoteForm.vue:36-44](../src/components/VoteForm.vue#L36) · S
- **D8 (niedrig)** CTA „Neue Abstimmung" ist Substantiv, sonst alles Verben. → „Abstimmung erstellen" / „+ Neue Abstimmung". · S

### E — Responsive & Mobile (es gibt aktuell **keinen einzigen** Breakpoint)
- **E1 (hoch)** Badge-Kette kann auf ~320–375px den Titel wegdrücken / horizontal überlaufen (kein `flex-wrap`, Badges `flex-shrink:0`). Media Query <500px: Karte umbrechen, Badges wrappen. [PollList.vue:209-213](../src/views/PollList.vue#L209) · S
- **E2 (mittel)** Native `<select>`/`datetime-local` ohne `font-size` → **iOS-Zoom** beim Fokus; Höhe ~30–36px < 44px-Touchziel. `font-size:16px` + `min-height:44px`. · S
- **E3 (mittel)** Modal-Aktionsleisten (`flex-end`, kein wrap): „Abbrechen" + „Verbindlich abstimmen" überläuft auf ~320px — ausgerechnet im Bestätigungsschritt. Unter ~380px `column-reverse` + volle Breite. Betrifft alle drei Confirm-Leisten. · S
- **E4 (niedrig)** Detail-Kopf: Badge schwebt mittig an mehrzeiligem Titel; langer Titel ohne `overflow-wrap`. `align-items:flex-start` + `overflow-wrap:anywhere`. [PollDetail.vue:206-216](../src/views/PollDetail.vue#L206) · S

### F — Informationsarchitektur & Flows
- **F1 (hoch)** = B1 (Leer-Flash) — hier aus IA-Sicht bestätigt.
- **F2 (hoch)** **Frist/Restzeit fehlt in der Liste** — wichtigste Entscheidungsinfo, muss jede Abstimmung einzeln geöffnet werden. Relativzeit-Formatter („schließt in 2 Tagen"/„heute"/„ohne Frist"), Status-Badge dafür opfern. Auch in PollDetail zusätzlich zur absoluten Zeit. [PollList.vue:26-39](../src/views/PollList.vue#L26) · M
- **F3 (mittel)** Keine **Filter/Sortierung/Suche** — „wo muss ich noch abstimmen?" nicht auffindbar, obwohl `hasVoted`/`isOwner` im Payload sind. Schlanke Chip-Filterzeile („Noch offen für mich" / „Von mir erstellt"), optional Titel-Suche (clientseitig). · M
- **F4 (mittel)** Ersteller:innen finden **eigene** Abstimmungen nicht wieder; „Schließen" ist als `tertiary` unten versteckt. „von dir"-Badge in der Liste + Schließen sichtbarer (secondary, oben). [PollDetail.vue:53-55](../src/views/PollDetail.vue#L53) · S
- **F5 (mittel)** **Owner-nicht-wahlberechtigt** sieht auf der *eigenen* offenen Abstimmung „Du bist nicht wahlberechtigt." Eigenen freundlichen Owner-Zweig **vor** dem `!isEligible`-Zweig einführen. (Design-Frage Q3: darf die Ersteller:in dann den Live-Stand sehen? → Server-Gate müsste mitziehen.) [PollDetail.vue:37-39,106-120](../src/views/PollDetail.vue#L37) · M
- **F6 (mittel)** **Ungewollte Default-Stimme** bei Konsent/Widerstand/Rangfolge (`canSubmit` = `true`, Defaults nicht neutral, Abgabe unwiderruflich). Interaktion erzwingen oder im Bestätigungsdialog die Default-Wahl explizit zusammenfassen. [VoteForm.vue:118-126](../src/components/VoteForm.vue#L118) · M
- **F7 (mittel)** Modus-Auswahl **ohne Erklärung** der 7 Verfahren (nur resistance/multiple_choice zeigen Zusatzfelder). Einzeiler pro Modus unter dem Select (`mode → Kurzbeschreibung`, im `.sv-hint`-Stil). [CreatePoll.vue:9-13](../src/components/CreatePoll.vue#L9) · M
- **F8 (niedrig)** **Löschen** (`api.remove`) existiert, hat aber **keinen UI-Einstieg**. Entweder Owner-Aktion mit Bestätigung ergänzen — *oder* toten Pfad aus [api.js:15](../src/api.js#L15) entfernen. (Design-Frage Q4.) · S
- **F9 (niedrig)** Router ohne Catch-all/404; `noaccess`-Screen ist Sackgasse ohne Link; „Erstellen" nur Modal-State (nicht deep-linkbar, Browser-Zurück schließt es nicht). [main.js:11-15](../src/main.js#L11), [noaccess.php](../templates/noaccess.php) · S–M
- **F10 (niedrig)** Detail-Zustandsfehler: (a) Nicht-404-Ladefehler → Blank-Screen (nur Back-Link), nur flüchtiger Toast; (b) ein **Ergebnis-404** im selben try wie `getPoll()` kaschiert fälschlich das ganze Detail als „nicht gefunden". `loadResults()` aus dem Poll-try lösen. [PollDetail.vue:142-161](../src/views/PollDetail.vue#L142) · S
- **F11 (niedrig)** Abgelaufene Frist bei noch offenem Status wird nicht als solche markiert (Wahlformular bleibt aktiv; Absicherung nur serverseitig). Redundante Sperr-Texte bei `hideResults && voted` (🔒-Zeile + Info-Notice fast gleich). · S

### R — Übergreifende Refactors (zahlen auf alles ein)
- **R1** **Eine** Chip-Klasse statt `.sv-badge`×2 + `.sv-tag` (Basis + Modifier `ok/fail/type/status/voted/locked`); Text-auf-Farbe durchgängig `var(--color-primary-element-text)` statt `#fff`.
- **R2** `.sv-confirm`-Block und `.sv-page` in **eine geteilte Quelle** (gemeinsame SCSS-Datei oder Wrapper-Komponente `SvConfirmDialog`) — beseitigt die wortgleiche Kopie in VoteForm/PollDetail.
- **R3** **Relativzeit-Formatter** als kleines Util (Sekunden-Diff → „in 2 Tagen"), von PollList (F2) und PollDetail geteilt.
- **R4** **Native Controls** an NC-Feldmetrik angleichen (`min-height ~44px`, gleicher Radius/Fokusring) — oder `NcDateTimePickerNative` prüfen.
- **R5** `prefers-reduced-motion` vervollständigen (auch Balken-/Hover-Transitions).
- **R6** i18n ist in den Templates vorbereitet (`/** @var \OCP\IL10N $l */`) aber **ungenutzt** — alle Microcopy ist hartkodiert deutsch. Falls Mehrsprachigkeit je gewünscht: hier ansetzen. (Aktuell bewusst DE-only? → Q5.)

---

## 7. Offene Design-Fragen an den Nutzer (vor Umsetzung klären)

- **Q1 — Widerstands-Skala (D1):** Erstellen auf 0–10 umstellen (konsistent mit dem Abstimmen) *oder* Ergebnis zusätzlich in % zeigen? Empfehlung: **überall 0–10**.
- **Q2 — Badges/Frist (F2, A1):** Status-Badge in der Liste durch relative Frist ersetzen — ok? Relative *oder* absolute Zeit (oder beides)?
- **Q3 — Owner-Zwischenstand (F5):** Soll die Ersteller:in einer Abstimmung, in der sie selbst nicht stimmberechtigt ist, den Live-Zwischenstand sehen dürfen? (Erfordert Anpassung des **Server-Gates**, nicht nur UI.)
- **Q4 — Löschen (F8):** Löschen-Aktion anbieten (mit Bestätigung) oder bewusst weglassen und `api.remove` entfernen?
- **Q5 — Sprache (R6):** Bleibt die App bewusst Deutsch-only, oder soll i18n aktiviert werden?
- **Q6 — Default-Stimme (F6):** Für Konsent/Widerstand/Rangfolge Interaktion *erzwingen* oder nur im Dialog *zusammenfassen*?

---

## 8. Änderungen ausrollen (Cheat-Sheet)

```bash
APP=/pfad/zu/nextcloud/apps/himitsu   # an eure Installation anpassen
cd "$APP"
# node_modules kann zwischen Sitzungen fehlen:
[ -d node_modules ] || npm install --no-audit --no-fund
npm run build                       # Webpack; 2 Asset-Size-Warnungen sind bekannt/ok
# Version bump in appinfo/info.xml (sed 's#<version>x#<version>y#')
# NUR bei neuer Migration:
docker exec -u www-data <nextcloud-container> php occ upgrade
```

- **Lazy Chunks:** PollList/PollDetail werden als async-Chunks gebündelt. Neue Strings **nicht** in `himitsu-main.js` suchen, sondern in `js/himitsu-src_views_*_vue.js`.
- **Nach dem Deploy:** Nutzer braucht **Strg+F5** (Hard-Reload), sonst greift der alte Bundle.
- **Paket:** `tar --exclude=himitsu/node_modules --exclude=himitsu/.git --exclude='*.map' -czf nextcloud/himitsu-<ver>.tar.gz himitsu`
- **Container:** `<nextcloud-container>` (App), `<db-container>` (Postgres; Tabellen-Präfix `oc_himitsu_*`).

---

*Erstellt aus einem 14-Agenten-Review (8 Inventar + 6 Kritik). Rohmaterial mit allen Einzelbefunden liegt im Workflow-Journal der Session. Befunde sind code-abgeleitet — am gerenderten UI gegenprüfen.*
