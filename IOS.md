# Fairloop als iOS-App bauen

Die Web-App bleibt wie bisher auf GitHub Pages. Capacitor packt dieselben Dateien in eine iOS-App.

## Einmalig auf dem Mac

1. Node.js (LTS) von nodejs.org installieren, Xcode aus dem App Store installieren und einmal starten.
2. Repo holen:
   ```
   git clone https://github.com/kleinbernd-ctrl/Haushalt.git
   cd Haushalt

   npm install
   ```
3. iOS-Projekt anlegen:
   ```
   npm run build
   npx cap add ios
   ```
4. Xcode öffnen: `npx cap open ios`
   - Links „App“ anklicken → Reiter **Signing & Capabilities** → **Team**: deinen Apple Account wählen.
   - Oben das eigene iPhone (per Kabel verbunden) als Ziel wählen und ▶ drücken.
   - Beim ersten Mal auf dem iPhone: Einstellungen → Allgemein → VPN & Geräteverwaltung → Entwickler vertrauen.
     Außerdem Einstellungen → Datenschutz & Sicherheit → Entwicklermodus einschalten.

## Nach jeder Änderung an index.html

```
npm run sync
```
Dann in Xcode erneut ▶.

## Hinweise

- Bundle-ID: `de.berndklein.fairloop` (in `capacitor.config.json`). Nach dem ersten Upload zu App Store Connect nicht mehr änderbar.
- `www/`, `node_modules/` werden nicht ins Repo eingecheckt. Der Ordner `ios/` schon.

## Einfachster Weg: `iOS-aktualisieren.command`

Doppelklick im Finder holt den neuesten Stand von `main`, installiert alles, trägt die
Berechtigungstexte für Kalender und Erinnerungen in die Info.plist ein und öffnet Xcode.
Danach in Xcode ▶ drücken.

## Passwörter-App (Associated Domains)

`iOS-aktualisieren.command` trägt `webcredentials:fairloop.org` in `App.entitlements` ein. Gegenstück auf der
Website: `.well-known/apple-app-site-association` (Team-ID `T4QD3M3TX4`, Bundle-ID `de.berndklein.fairloop`).
`.nojekyll` sorgt dafür, dass GitHub Pages den Ordner `.well-known` ausliefert.
Damit schlägt das iPhone in der App die gespeicherten Zugangsdaten für fairloop.org vor.

## Push-Mitteilungen

Einrichtung (Blaze, APNs-Schlüssel, Cloud Functions, Xcode-Capability): siehe [PUSH.md](PUSH.md).
