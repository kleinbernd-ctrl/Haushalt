#!/bin/zsh
# Push-Mitteilungen einrichten: APNs-Schlüssel in Firebase hinterlegen und Cloud Functions hochladen.
# Doppelklick im Finder genügt. Voraussetzung: Blaze-Tarif aktiv, AuthKey_7QBY9ZD5TH.p8 im Ordner Downloads.
cd "$(dirname "$0")"
exec > >(tee push-einrichten.log) 2>&1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
echo "== Fairloop Push einrichten $(date) =="
command -v npm >/dev/null || { echo "FEHLER: Node.js fehlt – bitte LTS von https://nodejs.org installieren."; exit 1; }
git checkout main 2>/dev/null; git pull origin main || echo "(git pull übersprungen)"

KEY_ID=7QBY9ZD5TH
TEAM_ID=T4QD3M3TX4
KEY=~/Downloads/AuthKey_$KEY_ID.p8
[ -f "$KEY" ] || { echo "FEHLER: $KEY nicht gefunden. Bitte die .p8-Datei in den Ordner Downloads legen."; exit 1; }

FB=(npx -y firebase-tools@latest)
echo "== Anmeldung bei Firebase (Browser öffnet sich, falls nötig) =="
$FB login || { echo "FEHLER bei der Anmeldung"; exit 1; }
$FB use haushalt-bf7a1 || exit 1

echo "== Schlüssel hinterlegen =="
T=$(mktemp -d)
printf %s "$KEY_ID" > "$T/kid"; printf %s "$TEAM_ID" > "$T/tid"
$FB functions:secrets:set APNS_KEY --data-file "$KEY" || { rm -rf "$T"; echo "FEHLER bei APNS_KEY"; exit 1; }
$FB functions:secrets:set APNS_KEY_ID --data-file "$T/kid" || { rm -rf "$T"; exit 1; }
$FB functions:secrets:set APNS_TEAM_ID --data-file "$T/tid" || { rm -rf "$T"; exit 1; }
rm -rf "$T"

echo "== Cloud Functions hochladen (dauert beim ersten Mal einige Minuten) =="
(cd functions && npm install --no-audit --no-fund) || { echo "FEHLER bei npm install"; exit 1; }
$FB deploy --only functions --force || { echo "FEHLER beim Deploy – Details oben bzw. in push-einrichten.log"; exit 1; }

echo ""
echo "== Fertig. Bewahre $KEY an einem sicheren Ort auf (nicht ins Repo legen). =="
