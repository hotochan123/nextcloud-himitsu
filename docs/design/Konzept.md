# Himitsu – Design-Konzept (Ergebnis von open-design)

> **Status:** _Vorlage / Gerüst._ open-design füllt diese Datei mit dem
> visuellen Konzept. Die Coding-Session liest danach **diese Datei + die
> Bilder in [`assets/`](assets/)** und setzt um.
>
> **Eingangs-Dokumente:** visueller Auftrag → [`../Design-Brief.md`](../Design-Brief.md),
> technische Leitplanken + Backlog → [`../UX-Uebergabe.md`](../UX-Uebergabe.md).
>
> **Ausfüll-Regel:** Wo eine Entscheidung offen ist (siehe Brief §7), den
> **empfohlenen Default annehmen** und die Annahme unten in §4 markieren
> (`⚠️ Annahme: …`) — nicht blockieren.

- **App-Version-Stand:** _(von open-design eintragen, z. B. 0.5.2)_
- **Erstellt am:** _(Datum eintragen)_
- **Werkzeug:** open-design

---

## 1. Designsystem / Tokens

> Nur **Abweichungen/Ergänzungen** zum Nextcloud-Designsystem festhalten.
> Bestehende NC-CSS-Variablen (`--color-primary-element`, `--color-border`,
> `--color-text-maxcontrast`, `--border-radius-*` …) weiter nutzen, nicht ersetzen.

| Aspekt | Vorschlag | Begründung |
| --- | --- | --- |
| Farb-Akzente | | |
| Abstände / Rhythmus | | |
| Radien | | |
| Typografie / Hierarchie | | |
| Badges (type / open / closed / voted / locked) | | |
| Zustände (hover / focus / disabled) | | |
| Icons / Symbolsprache | | |

**Reduced-Motion:** _(wie verhält sich das Konzept bei `prefers-reduced-motion: reduce`?)_

---

## 2. Pro Screen

> Je Screen: **Konzept** (was ändert sich visuell) · **Begründung** ·
> **Annahmen** · **Bild** (Dateiname in [`assets/`](assets/)).
> Reihenfolge = Priorität aus dem Brief; die Top-3 zuerst und am ausführlichsten.

### 2.1 Abstimmungsliste (`PollList`)
- **Konzept:**
- **Begründung:**
- **⚠️ Annahmen:**
- **Bild:** `assets/`

### 2.2 Neue Abstimmung anlegen (`CreatePoll`)
- **Konzept:**
- **Begründung:**
- **⚠️ Annahmen:**
- **Bild:** `assets/`

### 2.3 Abstimmungs-Detail – offen, vor Stimmabgabe
- **Konzept:**
- **Begründung:**
- **⚠️ Annahmen:**
- **Bild:** `assets/`

### 2.4 Abstimmungs-Detail – abgestimmt, Ergebnisse verborgen
> Zustand aus der Funktion „Ergebnisse verbergen": abgestimmt, aber Ergebnis
> erst nach Ende sichtbar (🔒-Hinweis). Wichtig, dass sich das **nicht wie ein Fehler** anfühlt.
- **Konzept:**
- **Begründung:**
- **⚠️ Annahmen:**
- **Bild:** `assets/`

### 2.5 Ergebnis-Ansicht (nach Ende / nach Stimmabgabe)
- **Konzept:**
- **Begründung:**
- **⚠️ Annahmen:**
- **Bild:** `assets/`

### 2.6 Bestätigungsdialog (z. B. Schließen/Löschen)
> Button-Leiste darf auf schmalen Screens nicht überlaufen (Brief §4.3 / §2).
- **Konzept:**
- **Begründung:**
- **⚠️ Annahmen:**
- **Bild:** `assets/`

### 2.7 Fehler- & Leerzustände
> „Abstimmung nicht gefunden", „Kein Zugriff", leere Liste. Ton = Du-Form,
> freundlich, kein System-Jargon.
- **Konzept:**
- **Begründung:**
- **⚠️ Annahmen:**
- **Bild:** `assets/`

---

## 3. Weitere Screens / Komponenten (optional)

_(alles, was open-design zusätzlich sinnvoll findet — je Eintrag Konzept + Begründung + Bild)_

---

## 4. Gesammelte offene Annahmen

> Alle `⚠️ Annahme`-Marken aus §2 hier gebündelt, damit die Coding-Session /
> der Mensch sie in einem Rutsch bestätigen oder verwerfen kann.

1.
2.

---

## 5. Bild-Index

| Datei in `assets/` | Screen | Kurzbeschreibung |
| --- | --- | --- |
| | | |
