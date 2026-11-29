# Push-Mitteilungen einrichten (einmalig)

Was wohin gehört:

| Mitteilung | Wo sie entsteht |
|---|---|
| Täglich, wenn eine Aufgabe ansteht | lokal auf dem iPhone |
| Überfällige Aufgaben | lokal auf dem iPhone |
| Montags eine Wochenübersicht | lokal auf dem iPhone |
| Neue Aufgaben, neue Ausschreibungen | Cloud Functions (Ordner `functions/`) → Apple Push (APNs) |

Die lokalen Erinnerungen funktionieren ohne die folgenden Schritte. Die folgenden Schritte braucht es nur für die Push-Mitteilungen.

## 1. Firebase auf den Blaze-Tarif umstellen

Firebase-Konsole → Projekt `haushalt-bf7a1` → unten links **Upgrade** → **Blaze**.
Danach unter **Nutzung und Abrechnung → Budgets** einen Budget-Alarm von 1 € anlegen.

## 2. APNs-Schlüssel bei Apple erzeugen

1. developer.apple.com → **Certificates, Identifiers & Profiles** → **Keys** → **+**
2. Name z. B. „Fairloop Push“, Häkchen bei **Apple Push Notifications service (APNs)**, dann **Continue** → **Register**
3. **Download** der Datei `AuthKey_XXXXXXXXXX.p8`. Das geht nur ein einziges Mal, also die Datei sicher aufbewahren und nicht ins Repo legen.
4. Notieren: **Key ID** (10 Zeichen, steht im Dateinamen) und **Team ID** (oben rechts unter deinem Namen bzw. unter „Membership“).

## 3. Standort der Datenbank prüfen

Firebase-Konsole → **Firestore Database** → oben steht der Standort. Danach in `functions/index.js` die Zeile `const REGION = …` setzen:

| Firestore-Standort | REGION |
|---|---|
| `eur3` (Europa, multiregional) | `europe-west1` |
| `nam5` (USA, multiregional) | `us-central1` |
| einzelne Region, z. B. `europe-west3` | genau diese, z. B. `europe-west3` |

## 4./5. Alles Weitere: `iOS-aktualisieren.command` doppelklicken

Das Skript holt den neuen Stand, installiert das Push-Plugin, ergänzt `AppDelegate.swift`, trägt die Push-Fähigkeit ins Xcode-Projekt ein, hinterlegt einmalig den Schlüssel (`~/Downloads/AuthKey_7QBY9ZD5TH.p8`) in Firebase und lädt die Cloud Functions hoch, wenn sie sich geändert haben. Beim ersten Mal öffnet sich der Browser für die Firebase-Anmeldung. Danach in Xcode ▶ und in Fairloop unter Einstellungen → iPhone-App „Speichern und synchronisieren“.

## 6. Firestore-Regeln prüfen

- Jedes Konto muss in seinem eigenen Dokument `users/{uid}` das Feld `push` schreiben dürfen. Wenn die Regel dort nur bestimmte Felder erlaubt, muss `push` ergänzt werden.
- Die Sammlung `pushQueue` nutzen nur die Cloud Functions. Für Apps braucht es dafür **keine** Regel.

## Testen

Zweites Konto (z. B. im Browser) → Aufgaben → Ausschreiben. Die Mitteilung kommt nach wenigen Sekunden aufs iPhone.
Neue Aufgaben werden etwa 3–8 Minuten gesammelt und dann als eine Mitteilung verschickt.
Zwischen 21 und 8 Uhr wird nichts verschickt.
Fehler stehen in der Firebase-Konsole unter **Functions → Protokolle**.
