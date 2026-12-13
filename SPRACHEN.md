# Sprachen

Fairloop ist auf Deutsch geschrieben. Die anderen Sprachen kommen aus `lang/<code>.json`:
`en` Englisch, `es` Spanisch, `fr` Französisch, `it` Italienisch, `pt` Portugiesisch (Brasilien), `hr` Kroatisch,
`el` Griechisch, `ja` Japanisch, `zh` Chinesisch (vereinfacht), `swb` Schwäbisch.

- `i18n.js` übersetzt die Oberfläche beim Anzeigen: Jeder Text wird im Wörterbuch nachgeschlagen,
  variable Teile (Namen, Zahlen, Daten) stehen dort als `{0}`, `{1}` … Unbekannte Texte bleiben deutsch.
- Die Sprache stellt man unter **Einstellungen → Sprache** um (auch auf der Anmeldeseite).
  Beim ersten Start wird die Gerätesprache genommen (Deutsch → Deutsch, sonst Englisch).
- Nicht übersetzt: Neuigkeiten („Neu in Version …“, werden in anderen Sprachen nicht angezeigt),
  Impressum/Nutzungsbedingungen/Datenschutz (rechtlich gilt die deutsche Fassung), Entwicklerbereich,
  Chat-Nachrichten und Einträge der Einkaufsliste.
- Push-Mitteilungen der Cloud Functions nutzen `users/{uid}.push.lang` (Texte in `functions/index.js`).

## Neue oder geänderte Texte

```
npm install
npm run i18n        # sammelt alle Texte nach lang/_quellen.json und zeigt, was je Sprache fehlt
node scripts/i18n-check.js --list   # zeigt die fehlenden Texte einzeln
```

Fehlende Einträge in den `lang/*.json` ergänzen (Schlüssel = deutscher Text). Platzhalter `{0}` … müssen
in der Übersetzung erhalten bleiben; Endungen wie „Aufgabe{1}“ (→ „Aufgaben“) einfach weglassen.
