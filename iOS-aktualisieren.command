#!/bin/zsh
# Fairloop iOS-App auf den neuesten Stand bringen: Doppelklick im Finder genügt.
cd "$(dirname "$0")"
LOG=ios-einrichten.log
exec > >(tee "$LOG") 2>&1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
echo "== Fairloop iOS-Aktualisierung $(date) =="
command -v npm >/dev/null || { echo "FEHLER: Node.js fehlt – bitte LTS von https://nodejs.org installieren."; open "https://nodejs.org/de/download"; exit 1; }
# Store-Version der nächsten Einreichung (bei jedem Update hochzählen)
STORE_VERSION=1.0.1
# aktuellen Zweig aktualisieren (main oder z. B. v1.0.1 zum Testen)
BR=$(git branch --show-current 2>/dev/null); [ -z "$BR" ] && BR=main
echo "Zweig: $BR"; git pull origin "$BR" || echo "(git pull übersprungen)"
npm install --no-audit --no-fund || { echo "FEHLER bei npm install"; exit 1; }
npm run build || { echo "FEHLER beim Build"; exit 1; }
if [ -d ios ]; then npx cap sync ios; else npx cap add ios; fi || { echo "FEHLER bei Capacitor"; exit 1; }
# App-Symbol (hell, dunkel, getönt) ins Xcode-Projekt kopieren
AI=ios/App/App/Assets.xcassets/AppIcon.appiconset
if [ -d resources/AppIcon ] && [ -d ios/App/App/Assets.xcassets ]; then
  rm -rf "$AI" && mkdir -p "$AI" && cp resources/AppIcon/* "$AI"/ && echo "App-Symbol aktualisiert"
fi
PL=ios/App/App/Info.plist
setkey(){ /usr/libexec/PlistBuddy -c "Set :$1 $2" "$PL" 2>/dev/null || /usr/libexec/PlistBuddy -c "Add :$1 string $2" "$PL"; }
setkey NSCalendarsFullAccessUsageDescription "Fairloop trägt deine Haushaltsaufgaben in den Kalender „Fairloop“ ein und hält ihn aktuell."
setkey NSCalendarsUsageDescription "Fairloop trägt deine Haushaltsaufgaben in den Kalender „Fairloop“ ein und hält ihn aktuell."
setkey NSRemindersFullAccessUsageDescription "Fairloop legt deine offenen Haushaltsaufgaben in der Erinnerungen-Liste „Fairloop“ an."
setkey NSRemindersUsageDescription "Fairloop legt deine offenen Haushaltsaufgaben in der Erinnerungen-Liste „Fairloop“ an."
setkey NSCameraUsageDescription "Fairloop nutzt die Kamera, wenn du ein Foto als Anleitung zu einer Aufgabe aufnimmst."
# Push-Mitteilungen: Gerätekennung von iOS an Capacitor weiterreichen (nur einmal einfügen)
AD=ios/App/App/AppDelegate.swift
if [ -f "$AD" ] && ! grep -q capacitorDidRegisterForRemoteNotifications "$AD"; then
  perl -0pi -e 's/\}\s*\z/\n    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {\n        NotificationCenter.default.post(name: .capacitorDidRegisterForRemoteNotifications, object: deviceToken)\n    }\n\n    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {\n        NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)\n    }\n}\n/' "$AD"
  echo "AppDelegate.swift für Push ergänzt"
fi
# App Check: App Attest auf dem iPhone, Debug-Anbieter im Simulator und bei Xcode-Debug-Builds (nur einmal einfügen)
if [ -f "$AD" ] && ! grep -q FairloopAppCheckFactory "$AD"; then
  perl -0pi -e 's/import Capacitor\n/import Capacitor\nimport FirebaseCore\nimport FirebaseAppCheck\n/' "$AD"
  perl -0pi -e 's/(didFinishLaunchingWithOptions[^{]*\{\n)/$1        AppCheck.setAppCheckProviderFactory(FairloopAppCheckFactory())\n        if FirebaseApp.app() == nil, FirebaseOptions.defaultOptions() != nil { FirebaseApp.configure() }\n/' "$AD"
  cat >> "$AD" <<'SW'

// App Check: echte Geräte über App Attest, Simulator und Debug-Builds über den Debug-Anbieter
// (der Debug-Token steht dann in der Xcode-Konsole → in Firebase unter App Check → Debug-Tokens eintragen)
class FairloopAppCheckFactory: NSObject, AppCheckProviderFactory {
    func createProvider(with app: FirebaseApp) -> AppCheckProvider? {
        #if targetEnvironment(simulator) || DEBUG
        return AppCheckDebugProvider(app: app)
        #else
        return AppAttestProvider(app: app)
        #endif
    }
}
SW
  echo "AppDelegate.swift für App Check ergänzt"
fi
if [ -f ios/App/App.xcodeproj/project.pbxproj ] && ! grep -q GoogleService-Info.plist ios/App/App.xcodeproj/project.pbxproj; then
  echo ">>> App Check: GoogleService-Info.plist fehlt im Xcode-Projekt. Datei aus der Firebase-Konsole (iOS-App de.berndklein.fairloop)"
  echo ">>> in Xcode links auf den Ordner „App“ ziehen, „Copy items if needed“ und Ziel „App“ anhaken."
fi
# Push-Fähigkeit (ersetzt „+ Capability → Push Notifications“ in Xcode)
ENT=ios/App/App/App.entitlements
PBX=ios/App/App.xcodeproj/project.pbxproj
if [ ! -f "$ENT" ]; then
  cat > "$ENT" <<'PL'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>aps-environment</key>
	<string>development</string>
</dict>
</plist>
PL
elif ! grep -q aps-environment "$ENT"; then
  /usr/libexec/PlistBuddy -c "Add :aps-environment string development" "$ENT"
fi
# Passwörter-App: Zugangsdaten von fairloop.org in der App anbieten und dort speichern (Associated Domains)
if ! grep -q associated-domains "$ENT"; then
  /usr/libexec/PlistBuddy -c "Add :com.apple.developer.associated-domains array" -c "Add :com.apple.developer.associated-domains:0 string webcredentials:fairloop.org" "$ENT" && echo "Associated Domains (webcredentials:fairloop.org) eingetragen"
fi
# App Attest für App Check (Release-Builds: production)
if ! grep -q appattest-environment "$ENT"; then
  /usr/libexec/PlistBuddy -c "Add :com.apple.developer.devicecheck.appattest-environment string production" "$ENT" && echo "App Attest eingetragen"
fi
if [ -f "$PBX" ] && ! grep -q CODE_SIGN_ENTITLEMENTS "$PBX"; then
  perl -pi -e 's/^(\s*)(PRODUCT_BUNDLE_IDENTIFIER = "?de\.berndklein\.fairloop"?;)/$1CODE_SIGN_ENTITLEMENTS = App\/App.entitlements;\n$1$2/' "$PBX"
  grep -q CODE_SIGN_ENTITLEMENTS "$PBX" && echo "Push-Fähigkeit eingetragen" || echo ">>> Bitte in Xcode: Signing & Capabilities → + Capability → Push Notifications"
fi

# Cloud Functions: Schlüssel einmalig hinterlegen, hochladen wenn sich functions/ geändert hat
KEY_ID=7QBY9ZD5TH; TEAM_ID=T4QD3M3TX4; KEY=~/Downloads/AuthKey_$KEY_ID.p8
FHASH=$(cat functions/index.js functions/package.json | shasum | cut -c1-12)
if [ "$(cat .functions-deployed 2>/dev/null)" != "$FHASH" ]; then
  echo "== Cloud Functions einrichten =="
  FB=(npx -y firebase-tools@latest)
  if $FB login && $FB use haushalt-bf7a1; then
    if [ ! -f .push-secrets-done ]; then
      if [ -f "$KEY" ]; then
        T=$(mktemp -d); printf %s "$KEY_ID" > "$T/kid"; printf %s "$TEAM_ID" > "$T/tid"
        $FB functions:secrets:set APNS_KEY --data-file "$KEY" && \
        $FB functions:secrets:set APNS_KEY_ID --data-file "$T/kid" && \
        $FB functions:secrets:set APNS_TEAM_ID --data-file "$T/tid" && touch .push-secrets-done
        rm -rf "$T"
      else
        echo ">>> $KEY fehlt – Push-Schlüssel nicht hinterlegt."
      fi
    fi
    if [ -f .push-secrets-done ]; then
      (cd functions && npm install --no-audit --no-fund) && $FB deploy --only functions --force && echo "$FHASH" > .functions-deployed \
        || echo ">>> FEHLER beim Hochladen der Cloud Functions (Details oben)"
    fi
  else
    echo ">>> Firebase-Anmeldung fehlgeschlagen – Cloud Functions übersprungen."
  fi
fi
/usr/libexec/PlistBuddy -c "Set :ITSAppUsesNonExemptEncryption false" "$PL" 2>/dev/null || /usr/libexec/PlistBuddy -c "Add :ITSAppUsesNonExemptEncryption bool false" "$PL"
# Sprachen der App (für die Anzeige im App Store und die iOS-Systemtexte)
/usr/libexec/PlistBuddy -c "Delete :CFBundleLocalizations" "$PL" 2>/dev/null
/usr/libexec/PlistBuddy -c "Add :CFBundleLocalizations array" "$PL"
i=0; for l in de en es fr it pt hr el ja zh-Hans; do /usr/libexec/PlistBuddy -c "Add :CFBundleLocalizations:$i string $l" "$PL"; i=$((i+1)); done
echo "Sprachen eingetragen: de en es fr it pt hr el ja zh-Hans"
PBX=ios/App/App.xcodeproj/project.pbxproj
sed -i '' -e "s/MARKETING_VERSION = [^;]*;/MARKETING_VERSION = $STORE_VERSION;/" -e 's/TARGETED_DEVICE_FAMILY = [^;]*;/TARGETED_DEVICE_FAMILY = 1;/' -e "s/CURRENT_PROJECT_VERSION = [^;]*;/CURRENT_PROJECT_VERSION = $(date +%Y%m%d%H%M);/" "$PBX"
echo "Store-Version $STORE_VERSION, Build $(date +%Y%m%d%H%M)"
echo "== Fertig, öffne Xcode =="
npx cap open ios
