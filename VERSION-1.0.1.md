# Version 1.0.1 – was außerhalb des Codes zu tun ist

Web-Version 18.61. Die Schritte in dieser Reihenfolge abarbeiten.

## 1. Firestore-Regeln (Punkt 19, nötig für 22)

Die Regeln liegen jetzt im Repo: `firestore.rules`.

1. Firebase-Konsole → Firestore → Regeln: die aktuellen Regeln kopieren und irgendwo sichern.
2. Am Mac: `npm run deploy:rules`.
3. Kurz testen: anmelden, abhaken, Chat, Einladen per Code (zweites Konto).

Neu darin: Nur der Ersteller (`owner`) darf einen Haushalt löschen. Ältere Haushalte bekommen das erste Konto
als Ersteller (die App trägt das beim nächsten Öffnen selbst ein).

## 2. Cloud Functions (Punkt 24)

Neu: `countSignup` (zählt neue Konten pro Tag in `stats/_signups`), `visit` zählt gesicherte Gast-Konten.
`iOS-aktualisieren.command` lädt die Functions automatisch hoch, weil sich `functions/` geändert hat –
oder von Hand: `npm run deploy:functions`.

## 3. Start ohne Konto (Punkt 22)

Firebase-Konsole → Authentication → Sign-in method → **Anonym** muss aktiviert sein (ist es für den Testmodus
schon). Optional: unter Authentication → Einstellungen die automatische Bereinigung anonymer Konten
**nicht** einschalten, sonst verlieren Gäste ihre Daten.

## 4. App Check (Punkt 18) – erst nur „Überwachen“

**iPhone-App**

1. Firebase-Konsole → Projekteinstellungen → App hinzufügen → iOS, Bundle-ID `de.berndklein.fairloop`.
   `GoogleService-Info.plist` herunterladen und in Xcode links auf den Ordner **App** ziehen
   („Copy items if needed“ und Ziel **App** anhaken). Das Skript erinnert daran, solange die Datei fehlt.
2. Firebase-Konsole → App Check → Apps → iOS-App → **App Attest** registrieren (Team-ID `T4QD3M3TX4`).
3. `iOS-aktualisieren.command` ergänzt `AppDelegate.swift` (App Attest, im Simulator/Debug der Debug-Anbieter)
   und die Berechtigung `App Attest`. In Xcode einmal im Simulator starten, in der Konsole nach
   „App Check debug token“ suchen und den Token unter App Check → Apps → ⋮ → Debug-Tokens verwalten eintragen.

**Web (fairloop.org)**

1. Google Cloud → reCAPTCHA Enterprise → Schlüssel erstellen (Website, Domain `fairloop.org`).
2. Firebase-Konsole → App Check → Web-App → reCAPTCHA Enterprise mit diesem Schlüssel registrieren.
3. In `index.html` den Websiteschlüssel bei `APPCHECK_WEB_KEY` eintragen.

**Erzwingen** (App Check → APIs → Cloud Firestore → Erzwingen) erst, wenn in den App-Check-Messwerten fast alle
Anfragen „verifiziert“ sind – also wenn fast alle Nutzer die iPhone-App 1.0.1 haben. Version 1.0 schickt
keinen Nachweis und würde sonst ausgesperrt.

## 5. App Store

`iOS-aktualisieren.command` setzt die Store-Version jetzt aus `STORE_VERSION` (1.0.1) und aktualisiert den
Zweig, auf dem du gerade bist (zum Testen z. B. `v1.0.1`, sonst `main`). Danach wie gewohnt archivieren,
hochladen und in App Store Connect Version 1.0.1 anlegen.
