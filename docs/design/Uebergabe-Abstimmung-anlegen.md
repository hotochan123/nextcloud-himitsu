# Übergabe — Abstimmung anlegen (3-Schritt-Flow)

**Produkt:** Himitsu (Nextcloud) · **Referenz-Mockup:** `himitsu-erstellen.html` · **Designsystem:** `himitsu-designsystem.html` · **Stand:** 2026-07-15

Diese Übergabe beschreibt das **visuelle & inhaltliche Konzept** für das Anlegen einer neuen Abstimmung, damit es ohne Rückfragen umgesetzt werden kann. Backend, Persistenz, ARIA-Verdrahtung im Detail, Routing und Reaktivität bleiben Entwicklung (siehe [Nicht Teil dieser Übergabe](#8-nicht-teil-dieser-übergabe)). Alle Farben kommen aus **NC-Theme-Variablen** (Light **und** Dark), Touch-Ziele ≥ 44 px, Kontrast ≥ 4,5:1, Microcopy deutsch, **Du**, geschlechtergerecht.

> **Offene Entscheidungen (Brief §7), angenommen & sichtbar markiert:** Widerstands-Schwelle wird als Skala **0–10** eingegeben (identisch zur Stimmabgabe, nicht 0–100). Frist wird **relativ + absolut** angezeigt. Beide sind im UI als „Annahme"-Chip gekennzeichnet und leicht revidierbar.

---

## 1. Warum dieser Flow (welche Brief-Probleme er löst)

| Brief-Problem (§4.4) | Lösung im Konzept |
|---|---|
| Formular wächst zu weit in die Länge | **3 Schritte**: Eckdaten → Optionen → Vorschau. Optionen auf eigenem Schritt. |
| Modus-Auswahl ohne Erklärung (blind) | Modus als **erklärte Auswahl-Karten** + zusammenfassende Info-Notice + **Live-Vorschau** des Verfahrens vor dem Erstellen. |
| Skalen-Widerspruch 0–100 ↔ /10 | Widerstands-Schwelle **überall 0–10**. |
| Datum/Dropdown brechen aus NC-Look aus | Alle Felder im einheitlichen `.input`-Look, inkl. `datetime-local` und `select`. |
| Deaktivierter „Erstellen"-Button ohne Grund | Pro Schritt **Validierung mit Begründung**; „Weiter"/„Erstellen" erst frei, wenn der Schritt gültig ist. |
| „Wähler", „(mindestens 2)" missverständlich | „**Wahlberechtigte**"; „(mindestens 2)" klar auf die Optionen bezogen. |

---

## 2. Flow & Navigation

Drei Schritte in **einem** Screen (kein Seitenwechsel/Reload):

1. **Eckdaten** — Titel, Beschreibung, Modus (+ modusabhängiges Feld), Team, Mindestbeteiligung, Frist, „Ergebnisse verbergen".
2. **Optionen** — Optionsliste (hinzufügen/entfernen/**sortieren**).
3. **Vorschau & erstellen** — Live-Ballot-Vorschau + Einstellungs-Zusammenfassung + „Abstimmung erstellen".

**Stepper** (oben): zeigt aktiven Schritt (Primärfarbe), erledigte Schritte mit **Häkchen** (nicht nur Farbe), Verbindungslinien werden bei Fortschritt eingefärbt. Auf ≤ 560 px werden die Schritt-Titel ausgeblendet (nur Nummern/Häkchen).

**Regeln:**
- Vorwärts nur über „Weiter", und nur wenn der aktuelle Schritt gültig ist.
- Rückwärts über „Zurück" oder Klick auf einen bereits freigeschalteten Stepper-Schritt (`unlocked`-Zustand merken; nie zu einem noch nicht erreichten Schritt springen).
- Beim Schrittwechsel Fokus auf die Schritt-Überschrift setzen (`tabindex="-1"`). **Kein** `scrollIntoView` (bricht die eingebettete Vorschau).

---

## 3. Schritt 1 — Eckdaten

**Felder (Reihenfolge = Umsetzungsreihenfolge):**

- **Titel** `input[type=text]`, Pflicht. Platzhalter „Worüber wird abgestimmt?".
- **Beschreibung** `textarea`, optional.
- **Abstimmungsmodus** (Pflicht) — Radio-Karten, gruppiert:
  - *Mehrheitsentscheid:* Einfache Mehrheit · Absolute Mehrheit · Zweidrittelmehrheit · Mehrfachauswahl
  - *Konsens & Präferenz:* Widerstandsabfrage · Konsent · Rangfolge
  - Jede Karte = `<label>` mit Radio + Titel + Ein-Zeilen-Regel. Ganze Karte klickbar (≥ 44 px). Ausgewählte Karte: Rahmen `--color-primary` + Tint `--color-primary-element-light`.
  - Darunter eine **Info-Notice**, die Titel + ausführliche Regel des gewählten Modus zeigt (Text siehe [§7 Microcopy](#7-microcopy-verfahrens-erklärungen)).
- **Modusabhängiges Feld** (nur sichtbar beim passenden Modus):
  - *Widerstandsabfrage* → „Höchster erlaubter Ø-Widerstand", `number` 0–10 (Annahme-Chip §7).
  - *Mehrfachauswahl* → „Maximal wählbare Optionen", `number` ≥ 1. Hilfetext: „…bis zu dieser Anzahl ankreuzen (nicht: müssen so viele wählen)."
- **Team (Gruppe/Circle)** (Pflicht) — `select` im NC-Look, Icon `users`. Hilfe: „Nur Mitglieder dieses Teams sind wahlberechtigt und sehen die Abstimmung."
- **Mindestbeteiligung** — `number` 0–100, „0 = keine Vorgabe". **Dasselbe Wort** wie in den Ergebnissen.
- **Frist (optional)** — `datetime-local` im NC-Look + **Schnellwahl-Chips** „In 24 Std." / „In 3 Tagen" / „In 1 Woche" (setzen den Wert). Darunter **Vorschau relativ + absolut**: „Schließt in 5 Tagen · 19.7.2026, 23:00".
- **Ergebnisse verbergen** — Toggle (`role="switch"`, `aria-checked`). Klick auf Label **und** Schalter togglen (große Trefferfläche). Beschriftung: „Ergebnisse erst nach Ende der Abstimmung zeigen"; Hilfe: „Standardmäßig sehen Wahlberechtigte die Ergebnisse, sobald sie selbst abgestimmt haben."

**Validierung Schritt 1 (`v1`):** gültig, wenn **Titel** ≠ leer **und Team** gewählt. Sonst „Weiter: Optionen" deaktiviert + Grund: „Titel und Team sind nötig, um fortzufahren."

---

## 4. Schritt 2 — Optionen

- Liste aus Zeilen `.opt-row`: **Griff** (Sortieren) · **Eingabefeld** · **Entfernen**.
- „**Option hinzufügen**" hängt eine Zeile an, fokussiert deren Eingabe.
- **Entfernen** bis **Minimum 2** möglich (darunter blockiert).
- **Sortieren — zwei gleichwertige Wege (beide umsetzen):**
  - **Zeiger:** Drag & Drop am Griff. Ziehen startet über den Griff (Griff = fokussierbarer `button`); die gezogene Zeile bekommt `.dragging` (halbtransparent, gestrichelter `--color-primary`-Umriss); Einfügeposition nach vertikaler Cursor-Mitte.
  - **Tastatur:** Griff mit Tab anspringen, mit **↑ / ↓** verschieben; Fokus bleibt nach dem Verschieben am Griff.
- Nach **jeder** Umsortierung / Hinzufügen / Entfernen **neu nummerieren**: `placeholder`, `aria-label` der Eingabe („Option N"), `aria-label` von Griff („Option N verschieben") und Entfernen-Button („Option N entfernen").
- Hilfszeile erklärt beide Sortier-Wege. Bei Modus *Rangfolge* zusätzlich eine neutrale Notice: die Reihenfolge hier ist nur die **Startanzeige**; die Wahlberechtigten sortieren beim Abstimmen selbst.

**Validierung Schritt 2 (`v2`):** gültig, wenn **≥ 2 Optionen** ausgefüllt (nicht-leer). Sonst „Weiter: Vorschau" deaktiviert + Grund: „Mindestens 2 Optionen ausfüllen."

---

## 5. Schritt 3 — Vorschau & erstellen

Zwei Spalten (unter 520 px gestapelt):

**a) „Ansicht der Wahlberechtigten"** — rendert den **echten Stimmzettel** des gewählten Modus aus den eingegebenen Daten:

| Modus | Vorschau-Darstellung |
|---|---|
| Einfache / Absolute / Zweidrittelmehrheit | Radio-Liste der Optionen |
| Mehrfachauswahl | Checkbox-Liste + Zeile „Du kannst bis zu N Optionen wählen." |
| Widerstandsabfrage | Slider-Zeilen 0/10 mit Legende „0 = kein Widerstand · 10 = Veto" |
| Konsent | Pro Option Segment-Control Zustimmung / Bedenken / Einspruch (mit Icons) |
| Rangfolge | Nummerierte Liste mit Rang-Badges + ↑/↓ (deaktivierte Enden) |

- Oben in der Vorschau: Titel + Info-Notice mit Verfahrens-Regel. Unten ein **deaktivierter** „Verbindlich abstimmen"-Button (nur Optik).
- **Pflicht-Hinweis über der Vorschau:** *„Nur zur Kontrolle — es wird noch nichts gespeichert. Erst ‚Abstimmung erstellen' legt sie verbindlich an."*
- Optionstexte beim Rendern **escapen** (kein HTML-Injection aus Nutzereingaben).

**b) „Zusammenfassung"** — Definitionsliste: Modus · Team · Frist (relativ + absolut oder „Ohne Frist") · Mindestbeteiligung („N %" oder „keine") · Ergebnisse („erst nach Ende" / „nach eigener Stimme") · Anzahl Optionen.

**Aktion:** „Abstimmung erstellen" (Primär). Schritt 3 ist nur erreichbar, wenn Schritt 1 + 2 gültig sind → Button ist hier immer aktiv. Nach Klick: in der echten App anlegen und zur Detailseite; im Prototyp Erfolgs-Notice.

---

## 6. Barrierefreiheit & Verhalten

- **Touch-Ziele ≥ 44 px:** alle Buttons, Griff, Entfernen, Modus-Karten, Frist-Chips, Eingaben.
- **Sichtbare Labels** für jedes Feld; Pflichtfelder mit `*` (+ `sr-only` „Pflichtfeld").
- **Sortieren tastaturbedienbar** (↑/↓), Namen aktualisieren sich mit der Position → Screenreader sagen korrekte Reihenfolge an.
- **Fokus** sichtbar (2 px Outline `--color-primary`); Schrittwechsel setzt Fokus auf die Überschrift.
- **`prefers-reduced-motion`** respektieren (keine Übergänge/Shimmer erzwingen).
- **`color-scheme`** an `data-theme` koppeln, damit der native Datums-Dialog im Dark-Theme dunkel ist.

**Dark-Abweichungen:** Stepper aktiv `--color-primary-element` #2277b8, erledigt `--ok-bg/--ok-line`; Primärtaste #2277b8 (Weiß darauf ≥ 4,5:1); Vorschau-Fläche `--color-background-dark` #202020, eingebettete Ballot-Karten `--color-main-background` #181818; gewählte Modus-Karte Tint #16303f. Keine festen Hex, kein fixes Weiß auf Farbflächen.

---

## 7. Microcopy (Verfahrens-Erklärungen)

Info-Notice je Modus (Du, geschlechtergerecht):

- **Einfache Mehrheit:** „Alle Wahlberechtigten wählen eine Option; die mit den meisten Stimmen gewinnt."
- **Absolute Mehrheit:** „Angenommen, wenn eine Option mehr als 50 % aller abgegebenen Stimmen erhält."
- **Zweidrittelmehrheit:** „Angenommen, wenn eine Option mindestens 67 % aller Stimmen erhält."
- **Mehrfachauswahl:** „Wahlberechtigte dürfen mehrere Optionen ankreuzen (bis zum Limit, falls eins gesetzt ist)."
- **Widerstandsabfrage:** „Pro Option Widerstand 0 (kein) bis 10 (Veto) vergeben; der geringste Durchschnitt gewinnt."
- **Konsent:** „Je Option Zustimmung, Bedenken oder Einspruch. Ein einziger Einspruch blockiert die Option."
- **Rangfolge:** „Optionen nach Präferenz sortieren; per Instant-Runoff wird die mehrheitsfähigste ermittelt."

Weitere Labels: CTA „Weiter: Optionen" / „Weiter: Vorschau" / „Abstimmung erstellen"; Sortier-Hilfe „Reihenfolge ändern: am Griff ziehen — oder den Griff mit Tab anspringen und mit ↑ / ↓ verschieben."

---

## 8. Nicht Teil dieser Übergabe

Bleibt Entwicklung: Server-seitiges Anlegen/Speichern, Validierung gegen echte Gruppen/Circles, ARIA-Live-Feintuning, echte Drag-Persistenz der Reihenfolge im Datenmodell, Routing/Deep-Links, Fehler-/Ladezustände der API. Die Vorschau ist rein clientseitig und speichert nichts.

## 9. Offene Punkte für die Entwickler-Session

- **Löschen-Aktion** für Ersteller:innen (Brief §7) — hier nicht enthalten; falls gewünscht, eigenes destruktives Muster.
- **Drag-Persistenz:** Soll die manuelle Reihenfolge serverseitig gespeichert werden (relevant v. a. für die Startanzeige bei Rangfolge)?
- **Team-Vorauswahl:** aktuelles Team als Default vorbelegen?
