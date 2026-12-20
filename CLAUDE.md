# Fairloop (Repo „Haushalt“)

Haushalts-App, die Aufgaben fair nach Zeit verteilt: Aufgaben abhaken, erledigte Minuten pro Person auswerten,
Einkaufsliste, Chat, Ausschreibungen u. a. Genutzt vom Vier-Personen-Haushalt Bernd, Qingxia, Sebastian, Linda.

- Web-App: GitHub Pages, Domain `fairloop.org` (siehe `CNAME`)
- iOS-App: dieselben Dateien, verpackt mit Capacitor (Bundle-ID `de.berndklein.fairloop`)
- Daten und Anmeldung: Firebase (Projekt `haushalt-bf7a1`, Firestore + Auth, Firebase-JS 10.12.2 compat per CDN)
- Push: Cloud Functions in `functions/` → APNs

Sprache im Projekt: Deutsch (Code-Kommentare, Commits, Doku, Oberfläche).

## Aufbau

| Datei / Ordner | Inhalt |
|---|---|
| `index.html` | Die ganze App in einer Datei: HTML, CSS und JavaScript (ca. 3 200 Zeilen) |
| `sw.js` | Service Worker (offline-Start). Neue Dateien, die offline gebraucht werden, in `FILES` eintragen |
| `i18n.js`, `lang/*.json` | Übersetzungen, siehe [SPRACHEN.md](SPRACHEN.md) |
| `functions/` | Cloud Functions für Push, siehe [PUSH.md](PUSH.md) |
| `scripts/build-www.js` | kopiert die Web-Dateien nach `www/` für Capacitor. Neue Dateien hier ergänzen |
| `iOS-aktualisieren.command` | Doppelklick auf dem Mac: Pull, Build, Info.plist/Entitlements, Functions-Deploy, öffnet Xcode |
| `datenschutz.html` | Datenschutzerklärung |
| `firestore.rules` | Firestore-Regeln (`npm run deploy:rules`), Tests liefen im Emulator |
| `.well-known/` | Apple App Site Association (Passwörter-App) |

`www/` und `node_modules/` sind nicht eingecheckt.

## Bei jeder Änderung an der App

1. In `index.html` `APP_VERSION` hochzählen (z. B. `'18.44'` → `'18.45'`).
2. Im `CHANGELOG` direkt darunter vorne einen Eintrag für die neue Version ergänzen: kurze Sätze auf Deutsch,
   aus Sicht der Nutzer („Abhaken vibriert jetzt …“). Diese Texte erscheinen in der App als „Neu in Version …“.
3. Commit-Nachricht im Stil `Version 18.45: <was sich ändert>`.
4. Neue oder geänderte Oberflächentexte: `npm run i18n` und fehlende Einträge in `lang/*.json` ergänzen.
5. `DATA_VERSION` nur ändern, wenn sich die Datenstruktur in Firestore ändert.

Nach dem Push auf `main` ist die Web-App über GitHub Pages sofort live. Die iOS-App bekommt den Stand erst
über `iOS-aktualisieren.command` bzw. `npm run sync` und ▶ in Xcode.

## Befehle

```
npm install
npm run build              # www/ erzeugen
npm run sync               # build + npx cap sync ios
npm run ios                # build + sync + Xcode öffnen
npm run i18n               # Texte sammeln, fehlende Übersetzungen anzeigen
npm run deploy:functions   # Cloud Functions hochladen
npm run deploy:rules       # Firestore-Regeln hochladen
```

## Weitere Anleitungen

- [IOS.md](IOS.md): iOS-App bauen, Signieren, Associated Domains
- [PUSH.md](PUSH.md): Push-Mitteilungen, Firebase Blaze, APNs-Schlüssel, Firestore-Regeln
- [SPRACHEN.md](SPRACHEN.md): Übersetzungen
- [VERSION-1.0.1.md](VERSION-1.0.1.md): Konsolen-Schritte für 1.0.1 (Regeln, App Check, Functions)

## Nicht ins Repo

APNs-Schlüssel (`AuthKey_*.p8`), Logs (`*-einrichten.log`) und die Marker `.functions-deployed`, `.push-secrets-done`.
