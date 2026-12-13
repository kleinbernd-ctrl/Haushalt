// Zeigt je Sprache, welche Texte aus lang/_quellen.json noch nicht übersetzt sind.
// Aufruf: node scripts/i18n-check.js [--list]
const fs = require('fs'), path = require('path');
const dir = path.join(__dirname, '..', 'lang');
const src = JSON.parse(fs.readFileSync(path.join(dir, '_quellen.json'), 'utf8'));
const list = process.argv.includes('--list');
for (const f of fs.readdirSync(dir).filter(f => /^[a-z]+\.json$/.test(f))) {
  const t = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).t || {};
  const miss = src.filter(k => !t[k]);
  const bad = Object.keys(t).filter(k => { const a = (k.match(/\{\d+\}/g) || []).sort().join(), b = (t[k].match(/\{\d+\}/g) || []); return b.some(x => !a.includes(x)); });
  console.log(f.padEnd(9), 'fehlt:', String(miss.length).padStart(4), ' Platzhalter falsch:', bad.length);
  if (list) { miss.forEach(k => console.log('   -', k)); bad.forEach(k => console.log('   !', k, '→', t[k])); }
}
