#!/bin/zsh
# Fairloop iOS-App auf den neuesten Stand bringen: Doppelklick im Finder genügt.
cd "$(dirname "$0")"
LOG=ios-einrichten.log
exec > >(tee "$LOG") 2>&1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
echo "== Fairloop iOS-Aktualisierung $(date) =="
command -v npm >/dev/null || { echo "FEHLER: Node.js fehlt – bitte LTS von https://nodejs.org installieren."; open "https://nodejs.org/de/download"; exit 1; }
git checkout main 2>/dev/null; git pull origin main || echo "(git pull übersprungen)"
npm install --no-audit --no-fund || { echo "FEHLER bei npm install"; exit 1; }
npm run build || { echo "FEHLER beim Build"; exit 1; }
if [ -d ios ]; then npx cap sync ios; else npx cap add ios; fi || { echo "FEHLER bei Capacitor"; exit 1; }
PL=ios/App/App/Info.plist
setkey(){ /usr/libexec/PlistBuddy -c "Set :$1 $2" "$PL" 2>/dev/null || /usr/libexec/PlistBuddy -c "Add :$1 string $2" "$PL"; }
setkey NSCalendarsFullAccessUsageDescription "Fairloop trägt deine Haushaltsaufgaben in den Kalender „Fairloop“ ein und hält ihn aktuell."
setkey NSCalendarsUsageDescription "Fairloop trägt deine Haushaltsaufgaben in den Kalender „Fairloop“ ein und hält ihn aktuell."
setkey NSRemindersFullAccessUsageDescription "Fairloop legt deine offenen Haushaltsaufgaben in der Erinnerungen-Liste „Fairloop“ an."
setkey NSRemindersUsageDescription "Fairloop legt deine offenen Haushaltsaufgaben in der Erinnerungen-Liste „Fairloop“ an."
# Push-Mitteilungen: Gerätekennung von iOS an Capacitor weiterreichen (nur einmal einfügen)
AD=ios/App/App/AppDelegate.swift
if [ -f "$AD" ] && ! grep -q capacitorDidRegisterForRemoteNotifications "$AD"; then
  perl -0pi -e 's/\}\s*\z/\n    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {\n        NotificationCenter.default.post(name: .capacitorDidRegisterForRemoteNotifications, object: deviceToken)\n    }\n\n    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {\n        NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)\n    }\n}\n/' "$AD"
  echo "AppDelegate.swift für Push ergänzt"
fi
if ! grep -rq "aps-environment" ios/App/App/*.entitlements 2>/dev/null; then
  echo ""
  echo ">>> EINMALIG IN XCODE: App → Signing & Capabilities → „+ Capability“ → „Push Notifications“ hinzufügen."
  echo ""
fi
echo "== Fertig, öffne Xcode =="
npx cap open ios
