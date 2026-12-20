// Kopiert die Web-App-Dateien nach www/, damit Capacitor sie in die iOS-App packt.
// Die Web-App auf GitHub Pages bleibt davon unberührt.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const out = path.join(root, 'www');
const files = [
  'index.html', 'datenschutz.html', 'manifest.json', 'intro.mp4',
  'icon-192.png', 'icon-512.png', 'icon-maskable.png', 'apple-touch-icon.png', 'qrcode.js', 'logo.png', 'logo-dark.png', 'i18n.js', 'app-store-badge-de.svg'
];

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out);
for (const f of files) {
  const src = path.join(root, f);
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(out, f));
  else console.warn('fehlt:', f);
}
// Sprachdateien
fs.mkdirSync(path.join(out, 'lang'));
for (const f of fs.readdirSync(path.join(root, 'lang'))) if (/^[a-z]+\.json$/.test(f)) fs.copyFileSync(path.join(root, 'lang', f), path.join(out, 'lang', f));
console.log('www/ gebaut mit', fs.readdirSync(out).length, 'Dateien');

// iPhone-Startbildschirm: leere Fläche in Systemfarbe (hell weiß, dunkel schwarz) statt des Capacitor-Logos,
// damit der Übergang zur Startanimation nicht aufblinkt
const assets = path.join(root, 'ios/App/App/Assets.xcassets');
if (fs.existsSync(assets)) {
  const splash = path.join(assets, 'Splash.imageset');
  fs.rmSync(splash, { recursive: true, force: true });
  fs.cpSync(path.join(root, 'resources/Splash'), splash, { recursive: true });
  console.log('Startbildschirm aktualisiert');
}
