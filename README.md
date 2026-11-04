# Himitsu — geheime Team-Abstimmungen für Nextcloud

## Funktionsumfang

- Abstimmungsmodi: einfache Mehrheit, absolute Mehrheit, Zweidrittelmehrheit,
  Widerstandsabfrage (systemisches Konsensieren), Konsent, Mehrfachauswahl,
  Rangfolge (Instant-Runoff)
- Wahlberechtigte werden aus einer Nextcloud-Gruppe oder einem Circle bezogen
- Stimmen werden ohne Nutzer-ID gespeichert; ein HMAC-Token (serverseitiges
  Nextcloud-Secret) verhindert Mehrfachabstimmung, ohne die Stimme einer
  Person zuordenbar zu machen
- Benachrichtigungen: neue Abstimmung, Fristerinnerung und „Ergebnis verfügbar"
  nach Schließung
- CSV-Export der Ergebnisse; beim Löschen einer abgeschlossenen Abstimmung wird
  das aggregierte Ergebnis vorher an alle Wahlberechtigten verteilt (E-Mail +
  In-App-Benachrichtigung)
- Dreistufiger Assistent zum Anlegen (Eckdaten → Optionen → Live-Vorschau)
- Sprachen: Englisch und Deutsch, nach der Spracheinstellung des eigenen
  Nextcloud-Kontos (Oberfläche, Admin-Seite, Fehlermeldungen,
  Benachrichtigungen, Ergebnis-Mail und CSV-Kopfzeilen); „Deutsch (Sie)“ zeigt
  dieselben deutschen Texte, jede andere Sprache Englisch

## Installation (Entwicklungsumgebung)

1. Ordner nach `nextcloud/apps/himitsu` kopieren
2. Frontend bauen:
   ```bash
   cd apps/himitsu
   npm install
   npm run build
   ```
3. App aktivieren:
   ```bash
   php occ app:enable himitsu
   ```
   Dabei wird automatisch die Migration ausgeführt und legt die drei Tabellen
   `himitsu_polls`, `himitsu_options`, `himitsu_votes` an.

## Tests

| Was | Befehl |
|---|---|
| JS-Unit-Tests | `npm test` |
| PHP-Unit-Tests | PHPUnit mit `tests/phpunit.xml` (Factory-Check `php-unit`) |
| Integration (API auf SQLite, PostgreSQL, MariaDB, MySQL) | `DB=all dev/it/run.sh`, siehe `dev/it/README.md` |
| Browser-E2E (Playwright; Laptop, Tablet, Handy; hell und dunkel; Englisch und Deutsch) | `dev/e2e/run.sh`, siehe `dev/e2e/README.md` |

Übersetzungen: Quelltexte sind englisch (`t('himitsu', …)` im Client, `$l->t()` auf dem Server), die deutschen
Texte stehen in `l10n/de.json`; danach `node dev/l10n/build.mjs` (schreibt `de.js` und die `de_DE`-Kopie).
`npm test` prüft, dass jeder Quelltext übersetzt ist.

## Sicherheit & Anonymität (Bedrohungsmodell)

Die Anonymität der Stimmen beruht darauf, dass in `himitsu_votes` **keine
Nutzer-ID** steht, sondern nur ein Token `HMAC(pollId + ':' + uid)`, gebildet
mit dem serverseitigen Nextcloud-Secret. Das Token verhindert Mehrfachabstimmung
und ist nicht umkehrbar.

Was das schützt und was **nicht**:

- ✅ **Andere Teilnehmende und die Ersteller:in** können einzelne Stimmen keiner
  Person zuordnen — sie sehen nur aggregierte Ergebnisse.
- ✅ **Reiner Datenbank-Zugriff ohne das Instanz-Secret** erlaubt keine
  Zuordnung (das Token ist ein Hash).
- ⚠️ **Server-Administrator:innen mit gleichzeitigem Zugriff auf die Datenbank
  UND das Instanz-Secret** (`config.php` → `secret`) können für jede
  wahlberechtigte UID das Token nachrechnen und so Stimmen deanonymisieren.
  Das ist prinzipbedingt: Ein deterministisches Token ist nötig, um
  Doppelabstimmung zu verhindern. Wer der Server-Administration nicht vertraut,
  hat keine kryptografisch verifizierbare Wahlgeheimnis-Garantie.
- ⚠️ Bei **sehr kleinen Wahlgruppen** oder **einstimmigen Ergebnissen** lässt
  das aggregierte Ergebnis ohnehin Rückschlüsse zu (inhärent, nicht behebbar).

Zugriffsschutz der API:

- Ergebnisse (`/results`) sind nur für **Beteiligte** (Wahlberechtigte oder
  Ersteller:in) und erst nach **Schließung** bzw. **eigener Stimmabgabe** abrufbar.
- `create` und `vote` sind pro Nutzer ratenbegrenzt; Titel-/Options-Länge und
  Options-Anzahl sind serverseitig begrenzt.

## Circles-Unterstützung

Die Circle-Integration ist ein optionales Soft-Dependency (`class_exists`-Check).
Ist die `circles`-App nicht installiert, stehen nur Nextcloud-Gruppen als
Wahlberechtigten-Quelle zur Verfügung — die App funktioniert trotzdem.

## Offene Punkte / nächste Schritte

- Feinere Rechte (z. B. wer darf Abstimmungen in einer Gruppe erstellen)
- PDF-Export der Ergebnisse (CSV-Export ist umgesetzt)
