# Himitsu — Design-Brief für open-design

**Für:** open-design (Design-Generator) · **Produkt:** Himitsu, eine Nextcloud-App für geheime Team-Abstimmungen · **Stand:** 2026-07-14 · **Version:** 0.5.2

> **Wie du das hier nutzt:** Du siehst den Code der App **nicht** — du arbeitest visuell. Grundlage für dich ist dieser Brief **plus die Screenshots**, die in der Checkliste (§8) aufgelistet sind. Liefere Design-Konzepte (Layout, Hierarchie, Komponenten, Iconografie, Microcopy, Mobile), **kein Code**. Die technische Umsetzung übernimmt danach eine Entwickler-Sitzung.

---

## 1. Was Himitsu ist — und was es *fühlen* soll

Teams in Nextcloud treffen Entscheidungen: Wer wird gewählt? Nehmen wir den Vorschlag an? Welcher Termin? Himitsu macht das **geheim** — Stimmen werden pseudonymisiert gespeichert (Token statt Name), niemand kann eine Stimme einer Person zuordnen.

Es gibt **7 Abstimmungsverfahren**, von simpel bis governance-lastig:
1. **Einfache Mehrheit** — meiste Stimmen gewinnt.
2. **Absolute Mehrheit** — >50 % nötig.
3. **Zweidrittelmehrheit** — ≥67 % nötig.
4. **Widerstandsabfrage** (systemisches Konsensieren) — pro Option Widerstand 0–10 vergeben; die Option mit dem geringsten Durchschnitt gewinnt.
5. **Konsent** — pro Option Zustimmung / Bedenken / Einspruch; ein einziger Einspruch blockiert.
6. **Mehrfachauswahl** — mehrere Optionen ankreuzen (optionale Obergrenze).
7. **Rangfolge** (Instant-Runoff / Präferenzwahl) — Optionen nach Präferenz sortieren.

**Die drei Gefühle, die das Design tragen soll:**
- **Vertrauen / Anonymität** — sichtbar machen, dass die Stimme wirklich geheim ist (der Moment der Stimmabgabe, die „Ergebnisse verborgen"-Funktion).
- **Fairness / Klarheit** — jedes der 7 Verfahren muss ohne Vorwissen verständlich sein; niemand soll „blind" wählen.
- **Ruhe / Zugehörigkeit zu Nextcloud** — die App muss wie ein natürlicher Teil von Nextcloud wirken, nicht wie ein Fremdkörper.

---

## 2. Gestaltungs-Rahmen (bitte einhalten)

- **Nextcloud-Designsystem.** Die App lebt *innerhalb* von Nextcloud. Nutze das NC-Look-and-feel und die NC-Design-Tokens (siehe §3). Sie muss in **Light- und Dark-Theme** funktionieren — beide Modi immer mitdenken, Farben kommen aus Theme-Variablen, nicht aus festen Hex-Werten.
- **Barrierefreiheit (WCAG AA):** Textkontrast ≥ 4,5:1; **Farbe nie als einziger Informationsträger** (Gewinner, Status, Erfolg/Fehler brauchen zusätzlich Form/Icon/Text); sichtbare Fokuszustände; Touch-Ziele ≥ 44 px; Bedienelemente brauchen eine **sichtbare** Beschriftung, die sagt, *wozu* sie gehören.
- **Mobile first mitdenken.** Heute existiert **kein einziger** responsiver Breakpoint — alles ist ein zentrierter 720-px-Block. Auf dem Telefon (~320–390 px) brechen Dinge. Jeder Screen braucht eine bewusste schmale Variante.
- **Tonalität:** Deutsch, durchgängig **Du**, geschlechtergerecht („Wahlberechtigte" statt „Wähler"). Fachbegriffe (Konsent, Instant-Runoff, Quorum) für Laien erklären oder eindeutschen.
- **Bewegung sparsam.** Übergänge dezent halten und `prefers-reduced-motion` respektieren — d. h. für Nutzer:innen mit reduzierter Bewegung eine ruhige Variante ohne Balken-Fill-/Hover-/Aufklapp-Animationen mitdenken (heute ist nur die Aufklapp-Rotation abgedeckt, der Rest läuft immer).

---

## 3. Aktuelles Marken-/Token-Vokabular (Ist-Zustand)

Die App erbt das Nextcloud-Theme. Dies ist die Palette, in der du dich bewegst — und zugleich die Liste ihrer **Inkonsistenzen**, die du auflösen sollst.

**Genutzte Tokens (aus dem NC-Theme):**
- Flächen/Text: `--color-main-background`, `--color-main-text`, `--color-text-maxcontrast`, `--color-background-hover`, `--color-background-dark`
- Linien: `--color-border`, `--color-border-dark`
- Primär: `--color-primary-element`, `--color-primary-element-text`, `--color-primary-element-light`
- Semantisch: `--color-success` (grün), `--color-warning` (amber) — Fehler heute als hartes `#c33`
- Radius: `--border-radius`, `--border-radius-large` (~12 px), `--border-radius-pill` (~16 px)

**Aktuelle Typo (uneinheitlich):** Seiten-Titel 24 px/700 · Sektions-Titel 16–17 px/700 · Modal-Titel 18–21 px · Badges 12 px/500. → Bitte eine **klare, kleine Typo-Skala** definieren.

**Zu vereinheitlichen (visuelle Schulden):**
- **Ein Chip/Badge-System.** Aktuell sind Pill-Badges dreimal von Hand gebaut und driften auseinander (Status, Modus, „abgestimmt", „Ergebnisse verborgen", Ergebnis-Tags). Entwirf **eine** Chip-Familie mit klaren Varianten (neutral / Status / Erfolg / Fehler / hervorgehoben).
- **Ein Icon-System.** Heute ein Mischmasch: Text-Glyphen (`‹`, `+`, `↑`, `↓`), ein Inline-SVG-Chevron, mal ein 🔒-Emoji, mal ein Text-Badge für denselben Zustand. → durchgängiges Icon-Set (Material-Stil passend zu Nextcloud).
- **Semantische Farben aus Tokens**, keine festen Hex-Fallbacks; **kein fixes Weiß** auf farbigen Flächen (Kontrastrisiko im Light-Theme).
- **Ein Dialog-/Notice-Muster.** Bestätigungsdialoge und Hinweisboxen sind mehrfach leicht unterschiedlich gebaut (Radius/Padding/Farbe). → ein konsistentes Muster für Dialog, Info-Notice, Warn-Notice.

---

## 4. Die Screens (Ist → Problem → Ziel)

Für jeden Screen: was da ist, was gestalterisch stört, was du liefern sollst. Screenshots dazu siehe §8.

### 4.1 Übersicht (Startseite: Liste aller Abstimmungen)
- **Ist:** Titel „Abstimmungen" + Button „Neue Abstimmung". Zwei Sektionen: **Offen** (immer sichtbar) und **Abgeschlossen** (einklappbar, standardmäßig zu). Jede Abstimmung ist eine Karte: Titel + eine Reihe Badges (Modus, Status, ggf. „abgestimmt", „Ergebnisse verborgen"). Leerer Zustand mit Illustration + CTA.
- **Probleme:**
  - Beim Öffnen **blitzt** kurz „Noch keine Abstimmungen" auf (fehlender Ladezustand). Braucht einen sauberen Lade-/Skeleton-Zustand.
  - **Redundanter Status-Badge:** In der Sektion „Offen" trägt jede Karte nochmal „offen" — doppelt. Derweil fehlt die **wichtigste** Info: *wann schließt die Abstimmung?*
  - Zwei optisch **identische** Outline-Badges nebeneinander (Modus vs. „Ergebnisse verborgen") sind kaum unterscheidbar.
  - Bis zu 4 Badges + Titel in *einer* Zeile → auf dem Handy überläuft die Karte.
  - Keine Möglichkeit zu filtern/suchen („Wo muss *ich* noch abstimmen?").
  - **Microcopy:** Der zentrale Button heißt „Neue Abstimmung" (Substantiv), während sonst alle Aktionen Verben sind („Stimme abgeben", „Abstimmung schließen", „Erstellen"). Bricht die handlungsorientierte Linie.
- **Ziel:** Eine ruhige, scanbare Kartenliste. Ersetze den redundanten Status-Badge durch eine **relative Frist** („schließt in 2 Tagen" / „heute" / „ohne Frist"), bei naher Frist hervorgehoben. Klare Badge-Hierarchie (Modus dezent, „abgestimmt"/„verborgen"/„von dir" aussagekräftig). Karten, die auf dem Telefon sauber umbrechen (Titel volle Breite, Badges in zweite Zeile). Idee für eine **schlanke Filterzeile** („Alle" / „Noch offen für mich" / „Von mir erstellt"). Ladezustand statt Leer-Blitz.

### 4.2 Detailansicht einer Abstimmung
- **Ist:** Zurück-Link, Titel + Status-Badge, ggf. Frist, ein Panel, das je nach Situation zeigt: **Wahlformular**, **Ergebnisse**, „nicht wahlberechtigt", „bereits abgestimmt (Ergebnisse folgen)". Ersteller:in hat unten einen unscheinbaren „Abstimmung schließen"-Link. Schließen und Stimmabgabe haben Bestätigungsdialoge.
- **Probleme:**
  - „Nicht wahlberechtigt" wird als **satter Amber-Warnblock** gezeigt — es ist aber ein *neutraler* Zustand, kein Fehler. Wirkt fälschlich alarmierend, dazu weiß-auf-amber kontrastschwach.
  - Die einzige Verwaltungsaktion („schließen") ist die **visuell schwächste** Schaltfläche der Seite (fast ein Textlink) — obwohl sie endgültig ist. Untergewichtet.
  - Bei aktivierter Funktion „Ergebnisse verbergen" erscheinen **zwei fast gleiche** Sperr-Hinweise übereinander.
  - Langer Titel + Status-Badge: Badge schwebt mittig, Titel kann überlaufen (Mobile).
- **Ziel:** Klare Zonen (Kopf mit Titel/Status/Frist → Aktions-/Ergebnis-Panel → Owner-Aktionen). Neutraler Info-Stil für „nicht wahlberechtigt". „Schließen" als **bewusste, sichtbare** Owner-Aktion (stärker gewichtet, als eigener Bereich, evtl. oben beim Titel), mit passend ernster Bestätigung. Ein einziger, klarer „Ergebnisse verborgen"-Hinweis. Sauberer Kopf auf schmalen Screens.

### 4.3 Wahlformular (die eigentliche Stimmabgabe — 7 Verfahren)
- **Ist:** Je nach Modus: Radiobuttons, Checkboxen (mit Limit-Zähler), Widerstands-**Schieberegler** 0–10, Konsent-**Dropdown** je Option, oder Rangfolge-Liste mit `↑/↓`-Buttons. Danach ein Bestätigungsdialog „Verbindlich abstimmen" (Stimme ist unwiderruflich).
- **Probleme:**
  - **Kein Verfahren wird erklärt.** Rangfolge zeigt nur Nummern + Pfeile; Konsent verrät nicht, dass *Einspruch blockiert*; Widerstand erklärt die 0–10-Logik nur knapp. Nutzer wählen ohne die Regel zu kennen.
  - **Skalen-Widerspruch:** Beim Erstellen wird der Widerstands-Schwellwert als **„0–100"** eingegeben, abgestimmt und ausgewertet wird aber auf **„/ 10"**. Zwei Zahlenwelten für dieselbe Sache. (Rechnerisch intern korrekt — es ist ein reines Darstellungsproblem: **eine** Skala zeigen.)
  - **Ungewollte Default-Stimme:** Bei Widerstand/Konsent/Rangfolge lässt sich „Verbindlich abstimmen" drücken, **ohne irgendetwas berührt zu haben** — die (nicht neutralen) Voreinstellungen gehen dann als endgültige Stimme durch.
  - Regler und Dropdowns haben keine sichtbare Zuordnung zur Option (für Screenreader/Sprachsteuerung blind); Pfeil-Buttons ohne Beschriftung.
  - Bei erreichter Auswahl-Obergrenze werden Checkboxen nur **still** ausgegraut — ohne zu sagen warum.
  - Die **Buttonleiste des Bestätigungsdialogs** („Abbrechen" + „Verbindlich abstimmen") steht nebeneinander und überläuft auf schmalen Handys (~320 px) — ausgerechnet im kritischen Bestätigungsschritt. Betrifft **alle** Bestätigungsdialoge (Abstimmen, Schließen, Erstellen).
- **Ziel:** Pro Verfahren eine **kurze Erklärzeile** (was passiert, wie wird gewonnen). Eine **durchgängige Skala** für Widerstand (Empfehlung: überall 0–10, mit Mini-Legende „0 = kein Widerstand, 10 = Veto"). Das Absenden soll eine **bewusste Handlung** sein — unberührte Defaults entweder verhindern oder im Bestätigungsdialog **explizit zusammenfassen** („Du gibst allen Optionen Zustimmung"). Sichtbare Beschriftung/Zuordnung jedes Bedienelements. Klarer Hinweis, wenn ein Limit greift. Der Bestätigungsschritt soll das **Anonym & unwiderruflich** ruhig, aber deutlich vermitteln — und auf schmalen Screens sauber umbrechen (Buttons gestapelt/volle Breite, Primäraktion klar). Dieses Dialog-Muster gilt einheitlich für alle Bestätigungen.

### 4.4 Abstimmung erstellen (Formular)
- **Ist:** Titel, Beschreibung, Modus-Auswahl, Team-Auswahl (Gruppe/Circle), modusabhängige Felder (Widerstands-Schwelle, Mehrfachauswahl-Limit), Mindestbeteiligung (%), Frist (Datum/Uhrzeit), Schalter „Ergebnisse verbergen", Optionsliste (hinzufügen/entfernen).
- **Probleme:**
  - **Modus-Auswahl ohne Erklärung** der 7 Verfahren — die folgenreichste Entscheidung wird blind getroffen.
  - Das **Fristfeld** (natives Datum/Uhrzeit) und die Konsent-Dropdowns brechen **optisch** aus dem NC-Feld-Look aus (andere Höhe, Rundung, Fokusring) — wirken wie Fremdkörper.
  - Der deaktivierte „Erstellen"-Button nennt **keinen Grund** (fehlt Titel? Team? zu wenige Optionen?).
  - Missverständliche Microcopy: „(mindestens 2)" beim Mehrfachauswahl-Limit wird als Wähler-Pflicht gelesen; „Wähler" statt „Wahlberechtigte".
- **Ziel:** Unter dem Modus-Feld eine **Ein-Zeilen-Erklärung** des gewählten Verfahrens. Alle Felder im einheitlichen NC-Feld-Look (auch Datum/Dropdown). Der CTA soll führen: entweder Grund für „deaktiviert" zeigen oder Pflichtfelder klar markieren. Präzise, geschlechtergerechte Microcopy. Das Formular auf dem Telefon angenehm bedienbar (Touch-Größen, kein iOS-Zoom).

### 4.5 Ergebnisse
- **Ist:** Beteiligung (turnout) + ggf. Quorum, dann je Modus: Balken (Choice-Verfahren), Textzeilen (Widerstand/Konsent), Runden (Rangfolge). Gewinner grün hervorgehoben, „bestanden/nicht bestanden"-Tags.
- **Probleme:**
  - **Uneinheitliche Ergebnis-Sprache:** Balken normieren auf den Höchstwert (100 % = führend, *nicht* 100 % der Stimmen), während separat echte Prozente stehen — widersprüchlich lesbar. Prozente mal mit, mal ohne Leerzeichen vor „%".
  - Widerstand/Konsent bekommen **gar keine** Visualisierung (nur Zahlen), Mehrfachauswahl **kein** Gewinner-/Schwellen-Banner — uneinheitlich zu den anderen Modi.
  - Gewinner nur über **Farbe** markiert; „Quorum" heißt hier plötzlich anders als „Mindestbeteiligung" beim Erstellen.
  - Balkenwerte für Screenreader nicht erfassbar.
- **Ziel:** Eine **konsistente Ergebnis-Grammatik** über alle 7 Modi: gleiche Art, Gewinner/„bestanden" zu zeigen (Form + Icon + Text, nicht nur Farbe), einheitliche Prozent-Notation, eine sinnvolle Visualisierung auch für Widerstand/Konsent. Beteiligung/Quorum klar und **mit demselben Wort** wie beim Erstellen. Ruhige, vertrauenswürdige Ergebnis-Optik (hier zählt Glaubwürdigkeit).

### 4.6 Admin-Einstellungen
- **Ist:** Schalter „Zugriff beschränken" + Auswahl von Gruppen/Benutzer:innen, die die App sehen dürfen. Auto-Save mit einer kleinen Status-Textzeile.
- **Probleme:** Erfolgsmeldung „Gespeichert." verschwindet nie (wirkt wie feste Beschriftung); Status nur als unscheinbarer Text; kein klares „wird gespeichert / gespeichert / Fehler"-Feedback-Muster.
- **Ziel:** Ein sauberes, transientes Speicher-Feedback (klar sichtbar, verschwindet nach kurzer Zeit), ruhiges Admin-Layout im NC-Einstellungsstil.

### 4.7 Rand- & Leerzustände
- **Kein Zugriff** (App für den Nutzer gesperrt): heute eine karge Seite ohne Icon, ohne Link — eine Sackgasse. → freundlicher, gebrandeter Leerzustand mit Weg zurück (z. B. zur NC-Startseite).
- **Abstimmung nicht gefunden / Ladefehler:** braucht klare, einheitliche Leer-/Fehlerbilder statt weißer Fläche. **Microcopy-Bruch:** der aktuelle Text „**Sie** existiert nicht oder du hast keinen Zugriff …" liest sich am Satzanfang wie die Höflichkeitsanrede „Sie" (im selben Satz steht „du") → z. B. „Diese Abstimmung existiert nicht, oder du hast keinen Zugriff darauf."
- **Erste Nutzung (leere Liste):** einladender Empty-State (heute mit doppeltem, wortgleichem CTA — auf **einen** klaren CTA reduzieren).

---

## 5. Was du liefern sollst (Deliverables)

**Ausgabeform:** Liefere die Konzepte als annotierte Mockups (Wireframe- bzw. High-Fidelity-Beschreibung mit Layout, Hierarchie, Farbe/Token-Zuordnung und Beschriftungen) — plus, wenn dein Format es erlaubt, gerenderte Vorschauen. Wichtig ist, dass eine Entwickler:in daraus *ohne Rückfragen* umsetzen kann.

**Reihenfolge & Umfang:** Bitte **nicht** alle 7 Screens × Desktop/Mobile × Light/Dark auf einmal. Priorisiere: **zuerst** die drei meistgenutzten Flächen — Übersicht (§4.1), Wahlformular (§4.3), Ergebnisse (§4.5). Von jeder ein vollständiges Referenz-Mockup (Desktop **und** Mobile, mit Notiz zu Dark-Abweichungen); die übrigen Screens danach, gern als **Delta** zum Designsystem statt als Vollausführung.

1. **Ein konsolidiertes Mini-Designsystem** für Himitsu (auf NC-Tokens aufsetzend): Chip/Badge-Familie, Button-Hierarchie, Dialog- & Notice-Muster, Icon-Set, Typo-Skala, Statusfarben (mit AA-Kontrast, Light + Dark). **Das ist die Grundlage — zuerst liefern.**
2. **Überarbeitete Screens** (§4.1–4.7) als Mockups — **Desktop und Mobile**, **Light und Dark** — mit klarer visueller Hierarchie und den oben genannten Zielen, in der Priorisierung von oben.
3. **Badge-/Status-Strategie** und **relative-Zeit-Darstellung** für die Liste + Detail.
4. **Microcopy-Vorschläge** (deutsch, Du, geschlechtergerecht): Verfahrens-Erklärzeilen, Fehlermeldungen, Button-Labels, Bestätigungsdialoge.
5. Für jeden Vorschlag kurz das **Warum** (welches Problem aus §4 er löst), damit die Entwickler-Sitzung ihn richtig umsetzt.

---

## 6. Nicht Teil dieses Briefs (bleibt Entwicklung)

Diese Punkte sind **Code** und werden nach deinen Konzepten in einer Entwickler-Sitzung umgesetzt — bitte **nicht** hier lösen: Datenlade-/Fehlerbehandlung, ARIA-Verdrahtung, Reaktivitäts-Fixes, Server-seitige Zugriffsregeln, Debouncing, Routing/Deep-Links. Sie stehen vollständig im technischen Handoff `docs/UX-Uebergabe.md`. Deine Aufgabe ist das **visuelle & inhaltliche Konzept**; die Mechanik folgt danach.

---

## 7. Offene Entscheidungen (idealerweise vorab geklärt)

- **Widerstands-Skala:** überall **0–10** (Empfehlung) oder Ergebnis zusätzlich in %?
- **Frist in der Liste:** relative Zeit („in 2 Tagen"), absolute, oder beides?
- **Löschen:** Soll es (neben „Schließen") eine Löschen-Aktion für Ersteller:innen geben? Wenn ja, braucht sie ein eigenes, klar abgesetztes (destruktives) Muster.
- **Default-Stimme (Widerstand/Konsent/Rangfolge):** Interaktion erzwingen oder im Bestätigungsdialog zusammenfassen?
- **Ersteller:in ohne Stimmrecht:** eigener freundlicher Zustand für „das ist deine Abstimmung, du bist aber nicht stimmberechtigt".

**Wenn eine dieser Fragen bei Arbeitsbeginn ungeklärt ist:** blockiere nicht und rate nicht still — nimm die jeweils **empfohlene** Variante an (Widerstand → 0–10; Frist → relativ *und* absolut) und **markiere die Annahme sichtbar** im Konzept, damit sie leicht revidiert werden kann.

---

## 8. Screenshot-Checkliste (bitte open-design mitgeben)

open-design kann die App **nicht** selbst öffnen (sie liegt hinter dem Nextcloud-Login). Damit es den Ist-Zustand sieht, brauchst du Screenshots — je Ansicht möglichst **Light + Dark** und **Desktop + Handybreite (~375 px)**.

> **Nicht jeden Zustand kannst (oder musst) du fotografieren.** Zustände, die sich in deiner Instanz gerade nicht herstellen lassen (z. B. die **leere Liste**, weil schon Abstimmungen existieren, oder die **„Kein Zugriff"-Seite**) einfach **überspringen** — sie sind einfach genug, dass open-design sie allein aus dem Brief (§4.1, §4.7) gestalten kann. Priorität haben die **gefüllten, komplexen** Ansichten.

- [ ] Übersicht: **leere** Liste (Erstnutzung) — *optional, aus dem Brief gestaltbar; nur wenn leicht reproduzierbar*
- [ ] Übersicht: mit offenen **und** abgeschlossenen Abstimmungen (Abgeschlossen zu **und** aufgeklappt)
- [ ] Übersicht: eine Karte mit mehreren Badges (Modus + „Ergebnisse verborgen" + „abgestimmt")
- [ ] Erstellen-Formular: je einmal mit Modus **Widerstand** und **Mehrfachauswahl** (zeigt die Zusatzfelder), inkl. Fristfeld
- [ ] Erstellen-Formular: **deaktivierter** „Erstellen"-Button (unausgefüllter Zustand) — zeigt das „kein Grund genannt"-Problem
- [ ] Wahlformular: **alle 7 Modi** je einmal (Radio, Checkbox mit Limit, Widerstands-Slider, Konsent-Dropdown, Rangfolge)
- [ ] Wahlformular Mehrfachauswahl: Zustand **„Limit erreicht"** (übrige Checkboxen ausgegraut)
- [ ] Bestätigungsdialog „Verbindlich abstimmen" — auch **auf Handybreite** (zeigt die überlaufende Buttonleiste)
- [ ] Detail: Zustand **„bereits abgestimmt / Ergebnisse verborgen"** und Zustand **„nicht wahlberechtigt"**
- [ ] Ergebnisse: **alle relevanten Modi** — Choice-Balken, **Mehrfachauswahl**, Widerstand, Konsent, Rangfolge-Runden — inkl. Beteiligung/Quorum
- [ ] Detail als Ersteller:in: der „Abstimmung schließen"-Bereich + Bestätigungsdialog
- [ ] Admin-Einstellungen (Zugriff beschränkt an/aus)
- [ ] „Abstimmung nicht gefunden" (einfach: irgendeine nicht existierende ID in der URL aufrufen)
- [ ] „Kein Zugriff"-Seite — *optional, aus dem Brief gestaltbar; nur falls reproduzierbar*

*Tipp: Zusätzlich ein Screenshot einer beliebigen anderen Nextcloud-App im selben Theme hilft open-design, den NC-Look als „Marke" zu treffen.*

---

*Dieser Brief ist die design-orientierte Fassung des technischen Handoffs `docs/UX-Uebergabe.md`. Aus einem 14-Agenten-UX-Review destilliert; visuelle Befunde sind code-abgeleitet und sollten an den echten Screenshots verifiziert werden.*
