# Himitsu im App Store veröffentlichen

Himitsu erreicht Nextcloud-Instanzen nur über den App Store von Nextcloud. Diese Seite beschreibt, was vor dem
ersten Release einmal nötig ist, wie ein Release abläuft und was die Prüfungen davor abdecken. Gebaut, geprüft
und vorbereitet wird ein Release von der Entwicklungs-Werkbank (nc-factory), veröffentlicht wird es nur auf das
Wort der Betreiberin bzw. des Betreibers.

## Einmalig vor dem ersten Release

1. **Schlüssel und Zertifikat.** Einen privaten RSA-Schlüssel (4096 Bit) und eine Zertifikatsanfrage mit
   `CN=himitsu` erzeugen:
   `openssl req -nodes -newkey rsa:4096 -keyout himitsu.key -out himitsu.csr -subj "/CN=himitsu"`.
   Den Schlüssel nur im Geheimnis-Ordner des Servers ablegen (nie in ein Repo) und offline sichern: Geht er
   verloren, muss das Zertifikat neu beantragt und widerrufen werden.
2. **Zertifikat beantragen.** Die `himitsu.csr` als Pull Request an
   [nextcloud/app-certificate-requests](https://github.com/nextcloud/app-certificate-requests) schicken. Das
   ausgestellte `himitsu.crt` neben den Schlüssel legen.
3. **Öffentliches Repo.** Das leere Repo `hotochan123/nextcloud-himitsu` auf GitHub anlegen. Es bekommt nur
   Release-Stände; Website, Fehlermeldungen und Store-Bilder in `appinfo/info.xml` zeigen dorthin.
4. **App registrieren.** Auf [apps.nextcloud.com](https://apps.nextcloud.com) mit dem Zertifikat und der
   Signatur des App-Namens registrieren (`echo -n "himitsu" | openssl dgst -sha512 -sign himitsu.key | openssl base64`).
5. **Store-Token** (einmal für alle Apps): API-Token der Kontoseite von apps.nextcloud.com neben die Schlüssel legen.

## Ablauf eines Releases

1. `/factory release himitsu` in der Werkbank: wählt die Version (neue Funktionen: nächste Minor-Version, nur
   Fehlerbehebungen: Patch), fasst `## [Unreleased]` aus `CHANGELOG.md` zu einem Versions-Abschnitt zusammen,
   lässt alle Checks und einen Review-Durchgang über alles seit dem letzten Release laufen, setzt `<version>` in
   `appinfo/info.xml` und `package.json`, taggt `v<Version>` und legt das Archiv auf der Try-Instanz bereit.
2. Auf der Try-Instanz hineinschauen.
3. Im Dashboard der Werkbank „Veröffentlichen“ drücken: signieren (in einem Wegwerf-Container ohne Netz),
   öffentliches Repo, GitHub-Release mit dem Archiv, Upload in den App Store.
4. Auf den eigenen Nextcloud-Instanzen unter „Apps“ „Aktualisieren“ klicken.

Lehnt der Store ab, steht der Grund im Dashboard. Typische Gründe: Zertifikat und Schlüssel passen nicht
zusammen, eine Store-Bild-Adresse ist nicht erreichbar (das öffentliche Repo hat `docs/screenshots/` noch nicht),
die Version gibt es im Store schon. Nach der Korrektur „Veröffentlichen“ erneut drücken.

## Was in jeder Runde geprüft wird

Der Check `store-archive` (`dev/store/check.sh`, nach `npm run build`) stellt das Archiv so zusammen, wie der
Release es ausliefert (Ordner aus `release.ship` in `factory.json`, ohne Source-Maps), und weist Schlüssel,
Links und `node_modules` darin ab. Dann signiert er es mit einem **Wegwerf**-Zertifikat einer Wegwerf-CA (nie
mit dem echten Schlüssel) in einem Wegwerf-Container, dessen Wurzelzertifikat er durch die Wegwerf-CA ersetzt,
und lässt `occ integrity:check-app` prüfen. Gegenproben: eine veränderte und eine zusätzliche Datei müssen
gemeldet werden, und mit der echten Nextcloud-Wurzel muss das Wegwerf-Zertifikat abgelehnt werden. So zeigt
der Check, dass das Archiv signierbar ist und Nextcloud es nach dem Signieren ohne Befund annimmt.

## Store-Bilder neu erzeugen

```
HIMITSU_E2E_ONLY=storeshots HIMITSU_E2E_LANGS=en dev/e2e/run.sh
```

startet ein Wegwerf-Nextcloud mit Wegwerf-Konten, legt Beispiel-Abstimmungen an und schreibt acht Bilder
(Laptop 1366×768, hell und dunkel) in `<Ausgabeordner>/store/en/` (Ordner steht am Ende auf stderr). Die Bilder
nach `docs/screenshots/` kopieren und ansehen: keine echten Namen, keine Adressen. Welche davon der Store zeigt,
steht in den `<screenshot>`-Zeilen von `appinfo/info.xml` (das erste ist das Titelbild).
