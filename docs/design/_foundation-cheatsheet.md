# Himitsu Foundation — Umsetzungs-Cheatsheet (für Restyle-Agenten)

Das Design-System liegt jetzt als Code vor. **Nutze diese Bausteine, erfinde keine neuen.**
Referenz-Mockups: `docs/design/himitsu-designsystem.html`. Foundation-CSS: `src/css/designsystem.css` (global geladen).

## Icons
`import SvIcon from '<relativer Pfad>/SvIcon.vue'` und `<SvIcon name="lock" />`.
Verfügbare `name`s: `lock check check-circle clock alert info close up down chevron drag plus search calendar users ballot ballot-check block minus trophy eye-off spinner`.
Icons sind dekorativ (aria-hidden). Standalone-Icon-Buttons brauchen `aria-label` + `title` am Button.

## Klassen (alle global, `sv-` Präfix)
- **Typo:** `sv-t-page sv-t-h2 sv-t-h3 sv-t-body sv-t-sm` · Zahlen/Prozente/Skalen immer `sv-num` (monospace, tabellarisch).
- **Chips (eine Familie, immer Icon+Text):** `sv-chip` + `sv-chip--{mode,lock,ok,warn,bad,info,accent,neutral,count}`.
  - Modus = `--mode` (dezent, Outline). „Ergebnisse verborgen" = `--lock` (gestrichelt + `eye-off`). „Abgestimmt" = `--ok` + `check`. „Offen für dich" = `--info` + `ballot`. „Von dir" = `--accent` + `users`. Frist nah = `--warn` + `clock`. Geschlossen = `--neutral` + `check-circle`.
- **Buttons (≥44px):** `sv-btn` + `sv-btn--{primary,secondary,tertiary,danger,danger-solid,block}` · `sv-iconbtn` (+ `sv-iconbtn--plain`).
- **Notice (4 Töne, Icon + `<b>Titel</b>` + Text):** `sv-notice sv-notice--{info,warn,error,neutral}`; Icon bekommt `extra-class="sv-ico"` → `<SvIcon name="info" extra-class="sv-ico" />` als erstes Kind, dann `<div><b>Titel</b>Text</div>`.
- **Felder:** `sv-field` > `<label>` + `sv-input`/`sv-select` (+ `sv-select-wrap` mit chevron/calendar-Icon) + `sv-hint` (`sv-hint--warn` für Blocker-Grund).
- **Dialog:** `sv-dialog` > `sv-dialog__head` (`sv-dialog__title` + Close-`sv-iconbtn`) > `sv-dialog__body` > optional `sv-dialog__summary` (dl/dt/dd) > `sv-dialog__actions` (Buttons stapeln <480px automatisch).
- **Liste:** `sv-vote-card` > `sv-vc-title` + `sv-vc-row` (Chips).
- **Option:** `sv-opt` (+ `is-disabled`) mit `sv-lbl`. Widerstand: `sv-slider-opt` (`sv-so-top`/`sv-so-name`/`sv-so-val`, `sv-range`, `sv-ticks`, `sv-legend`). Konsent/Filter: `sv-seg` (+ `sv-seg--filter`), Buttons `sv-k-ok/sv-k-warn/sv-k-bad`, `aria-pressed`. Suche: `sv-filterbar` > `sv-search`.
- **Ergebnis:** `sv-bar-row` (+ `is-win`) > `sv-br-head`(`sv-br-name`/`sv-br-pct sv-num`) + `sv-track`>`sv-fill`. Gewinner: `sv-win-badge` (trophy + Wort). Konsent: `sv-kbar` (`sv-s-ok/warn/bad`) + `sv-klegend`.
- **Laden:** `sv-sk` (Skeleton-Blöcke). **Utility:** `sv-sr-only`.

## Microcopy (Du-Form, geschlechtergerecht, handlungsorientiert)
| Kontext | Nachher |
|---|---|
| Haupt-CTA | **Abstimmung starten** (Verb, nicht „Neue Abstimmung") |
| Frist (Liste) | **Schließt in 2 Tagen · 30.7.** (relativ + kurz-absolut) |
| Nicht wählbar | neutral: „Du bist hier nicht stimmberechtigt — das ist kein Fehler." |
| Widerstand | „0 = kein Widerstand · 10 = Veto. Geringster Durchschnitt gewinnt." |
| Konsent | „Ein einziger Einspruch blockiert die Option." |
| Mehrfachauswahl | „Du kannst bis zu 2 Optionen wählen · 2 / 2 gewählt" |
| CTA deaktiviert | Grund nennen: „Bitte gib einen Titel ein und füge mind. 2 Optionen hinzu." |
| Rollenwort | **Wahlberechtigte** (nicht „Wähler") |
| Nicht gefunden | „Diese Abstimmung existiert nicht, oder du hast keinen Zugriff darauf." (NICHT „Sie existiert…") |
| Admin-Save | „Wird gespeichert…" → „Gespeichert" (blendet nach ~2s aus) |
| Abstimmen-Bestätigung | „Deine Stimme wird **anonym** gespeichert (Token statt Name) und kann danach **nicht mehr geändert** werden." |

## HARTE Leitplanken (Verstoß = kaputt)
1. **Vue 2.7 Options API.** Nie `arr[i] = x` → `this.$set(arr, i, val)` oder `splice()`. Reaktivität beachten.
2. **Toasts nur über `src/toast.js`** (→ globales `OCP.Toast`). **`@nextcloud/dialogs` ist NICHT installiert — nicht importieren.**
3. **Keine Logik-/API-/Payload-Änderung.** Nur Markup, Klassen, Microcopy, sichtbare Labels und *neue Erklär-Notices* hinzufügen. Vote-Payload-Form, Event-Namen, Props, Routing unverändert.
4. **Ergebnis-Sichtbarkeit bleibt serverseitig erzwungen.** Client-`canSeeResults` spiegelt nur — Logik nicht aufweichen.
5. **Widerstands-Skala:** Speicherung bleibt 0–100 (Tally rechnet `thresholdPercent/10`). Falls ein Feld den Schwellwert zeigt/setzt: **Anzeige 0–10**, beim Senden `×10`, beim Anzeigen `/10`. Tally/TallyService NICHT anfassen.
6. **Keine neuen npm-Abhängigkeiten.** Nur `@nextcloud/vue`, vorhandene Imports, `SvIcon`.
7. Bestehende `sv-*`-Klassen in scoped `<style>`, die jetzt von der Foundation abgedeckt sind, dürfen entfernt werden. Verbleibende component-spezifische Styles im scoped `<style>` lassen. Keine Foundation-Klassen redefinieren.
8. Icons/Status **nie allein über Farbe** — immer Icon + Wort. Touch-Ziele ≥44px (Foundation erledigt das, wenn du die Klassen nutzt).
