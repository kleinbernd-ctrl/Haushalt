// Sammelt alle deutschen Oberflächentexte aus index.html (für die Übersetzungen in lang/).
// Aufruf: node scripts/i18n-extract.js   → schreibt lang/_quellen.json
// Variable Teile (Namen, Zahlen …) werden zu Platzhaltern {0}, {1} …
// Nicht übersetzt werden: Neuigkeiten (CHANGELOG), Rechtstexte (viewLegal), Entwicklerbereich.
const fs = require('fs');
const acorn = require('acorn');
const walk = require('acorn-walk');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const OUT = process.argv[3] || path.join(ROOT, 'lang', '_quellen.json');
const html = fs.readFileSync(process.argv[2] || path.join(ROOT, 'index.html'), 'utf8');
// die eigentliche App ist das längste eingebettete <script> (davor steht ein kurzes Start-Skript)
const src = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(x => x[1]).sort((a, b) => b.length - a.length)[0];
const ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'script' });

const HOLE = '\u0001'; // Platzhalter für einfachen Ausdruck (Text)
const BRK = '\u0002';  // Ausdruck, der HTML erzeugt -> Textgrenze
const MAYBE = '\u0003'; // Variable, die mal HTML, mal Text enthält -> beide Varianten

const htmlFns = new Set();
const htmlVars = new Set();
function hasTagLit(node) {
  let f = false;
  walk.full(node, n => {
    if (n.type === 'TemplateLiteral' && n.quasis.some(q => /<\/?[a-z]/i.test(q.value.cooked))) f = true;
    if (n.type === 'Literal' && typeof n.value === 'string' && /<\/?[a-z]/i.test(n.value)) f = true;
    if (n.type === 'CallExpression' && n.callee.type === 'Identifier' && htmlFns.has(n.callee.name)) f = true;
  });
  return f;
}
// Funktionen, die HTML liefern (Fixpunkt)
const fnBodies = [];
walk.full(ast, n => {
  if (n.type === 'FunctionDeclaration' && n.id) fnBodies.push([n.id.name, n.body]);
  if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && n.init && /Function/.test(n.init.type)) fnBodies.push([n.id.name, n.init.body]);
});
for (let it = 0; it < 6; it++) for (const [nm, b] of fnBodies) {
  if (htmlFns.has(nm)) continue;
  let ret = false;
  walk.full(b, n => { if ((n.type === 'ReturnStatement' && n.argument && hasTagLit(n.argument))) ret = true; });
  if (b.type !== 'BlockStatement' && hasTagLit(b)) ret = true;
  if (ret) htmlFns.add(nm);
}
// Variablen, denen HTML zugewiesen wird
walk.full(ast, n => {
  if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && n.init && hasTagLit(n.init)) htmlVars.add(n.id.name);
  if (n.type === 'AssignmentExpression' && n.left.type === 'Identifier' && hasTagLit(n.right)) htmlVars.add(n.left.name);
});
function producesHtml(node) {
  if (node.type === 'Identifier' && htmlVars.has(node.name)) return 'maybe';
  let found = false;
  if (hasTagLit(node)) return true;
  walk.full(node, n => {
    if (n.type === 'TemplateLiteral' && n.quasis.some(q => /<\/?[a-z]/i.test(q.value.cooked))) found = true;
    if (n.type === 'Literal' && typeof n.value === 'string' && /<\/?[a-z]/i.test(n.value)) found = true;
    if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && n.callee.property.name === 'join') found = true;
  });
  return found;
}
function mark(node) { const r = producesHtml(node); return r === 'maybe' ? MAYBE : r ? BRK : HOLE; }
const out = new Map();
function addSeq(seq) { // seq: String mit HOLE/BRK/MAYBE
  if (seq.includes(MAYBE)) { addSeq(seq.split(MAYBE).join(HOLE)); addSeq(seq.split(MAYBE).join(BRK)); return; }
  const inHtml = /<\/?[a-z][^>]*>?/i.test(seq);
  // HTML-Tags entfernen -> Segmente
  const noTags = seq.replace(/<script[\s\S]*?<\/script>/g, BRK).replace(/<style[\s\S]*?<\/style>/g, BRK);
  // Attribute extrahieren
  const attrRe = /\b(placeholder|title|aria-label|alt|data-tip)="([^"]*)"/g;
  let a; while ((a = attrRe.exec(noTags))) addText(a[2], true);
  let body = noTags;
  const gt = body.indexOf('>'), lt = body.indexOf('<');
  if (gt >= 0 && (lt < 0 || gt < lt)) body = body.slice(gt + 1);
  else if (lt < 0 && /^"?\s*[a-z-]+="|^"\s*$|^"[ >\/]/.test(body)) body = '';
  const llt = body.lastIndexOf('<'), lgt = body.lastIndexOf('>');
  if (llt >= 0 && llt > lgt) body = body.slice(0, llt);
  if (/[a-z-]+="[^"]*$/.test(body)) body = body.replace(/\s[a-z-]+="[^"]*$/, '');
  const parts = body.split(/<[^>]*>/).join(BRK).split(BRK);
  for (const p of parts) addText(p, inHtml);
}
function decode(s) { return s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'"); }
function addText(t0, inHtml) {
  if (/\n/.test(t0)) t0.split(/\n+/).forEach(x => addText1(x, inHtml));
  addText1(t0, inHtml);
}
function addText1(t, inHtml) {
  t = decode(t).replace(/\s+/g, ' ').trim();
  if (!t) return;
  const letters = t.replace(new RegExp(HOLE, 'g'), '');
  if (!/[A-Za-zÄÖÜäöüß]{2,}/.test(letters)) return;
  if (!looksLikeUi(letters, t, inHtml)) return;
  let k = 0; const s = t.replace(new RegExp(HOLE, 'g'), () => '{' + (k++) + '}');
  if (/^\{\d+\}$/.test(s)) return;
  out.set(s, (out.get(s) || 0) + 1);
}
const WORDS = new Set('oder und du dich dir alle ab bis von für mit ohne aus an am im in keine keiner heute morgen gestern offen erledigt geplant gemessen einmalig täglich wöchentlich monatlich pausiert verknüpft gesperrt neu fällig frei aus ein jeder jede niemand jemand ich wir ihr sie mir mich uns noch schon nie immer selbst gesamt alle offen'.split(' '));
function looksLikeUi(l, raw, inHtml) {
  if (/^[a-z][a-zA-Z0-9_-]*$/.test(l) && !/[äöüß]/.test(l)) { // Bezeichner/CSS – außer deutsche Wörter im Text
    if (!(WORDS.has(l) || (inHtml && /^[a-z]{2,}$/.test(l) && !/^(div|span|btn|sm|pri|link|icon|row|sp|box|muted|small|tag|warn|on|off|true|false|none|auto|wide|danger|soft)$/.test(l)))) return false;
  }
  if ((/[.#>\[\]=_]/.test(l) || (/[:-]/.test(l) && !/ /.test(l))) && /^[#.\[]?[a-z0-9_-]+([ .#>:\[\]=-][a-z0-9_-]*)*$/.test(l) && !/[äöüß]/.test(l)) return false;
  if (/^(https?:|mailto:|data:|\/)/.test(l)) return false;
  if (/[{};]\s*$/.test(l) && /:/.test(l) && !/[äöüß ]/.test(l.replace(/; /g,''))) return false;
  if (/^[A-Z_]+$/.test(l)) return false;
  if (/^[#.]\S+$/.test(l)) return false;
  if (/^[A-Z-]+[:;]/.test(l) || /^[A-Z][A-Z-]+(:|$)/.test(l)) return false;
  if (/^[a-z]+\/[a-z-]+$/.test(l) || /^[\w-]+(,[\w.#-]+)+$/.test(l)) return false;
  if (/^Capacitor|^PushNotifications|^LocalNotifications|^sms:|^@/.test(l)) return false;
  if (/^["'=]/.test(raw)) return false;
  if (/^(application|text|image|video)\//.test(l)) return false;
  if (/\b(function|return|const|var|let)\b/.test(l)) return false;
  if (/^[\w.-]+\.(png|jpg|mp4|js|json|html|css|ics|csv)$/i.test(l)) return false;
  return true;
}
function seqOf(node) {
  // liefert String-Sequenz oder null
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node.type === 'TemplateLiteral') {
    let s = '';
    node.quasis.forEach((q, i) => {
      s += q.value.cooked;
      if (i < node.expressions.length) s += mark(node.expressions[i]);
    });
    return s;
  }
  if (node.type === 'BinaryExpression' && node.operator === '+') {
    const l = seqOf(node.left), r = seqOf(node.right);
    const L = l !== null ? l : mark(node.left);
    const R = r !== null ? r : mark(node.right);
    if (l === null && r === null) return null;
    return L + R;
  }
  return null;
}
const seen = new Set();
const SKIP_FN = new Set(['viewLegal', 'viewDev', 'viewFbList']);
const SKIP_VAR = new Set(['CHANGELOG', 'O']);
function skipped(anc) { return anc.some(a => (a.type === 'FunctionDeclaration' && a.id && SKIP_FN.has(a.id.name)) || (a.type === 'VariableDeclarator' && a.id.name && SKIP_VAR.has(a.id.name))); }
walk.fullAncestor(ast, (node, ancestors) => {
  if (seen.has(node)) return;
  if ((node.type === 'TemplateLiteral' || node.type === 'Literal' || node.type === 'BinaryExpression') && skipped(ancestors)) return;
  let s = null;
  if (node.type === 'BinaryExpression' && node.operator === '+') {
    const parent = ancestors[ancestors.length - 2];
    if (parent && parent.type === 'BinaryExpression' && parent.operator === '+') return; // nur äußerste Kette
    s = seqOf(node);
    if (s !== null) { const mk = n => { if (n.type === 'BinaryExpression' && n.operator === '+') { seen.add(n); mk(n.left); mk(n.right); } else if (n.type === 'Literal') seen.add(n); }; mk(node); }
  } else if (node.type === 'TemplateLiteral' || (node.type === 'Literal' && typeof node.value === 'string')) {
    s = seqOf(node);
  }
  if (s === null) return;
  // Property-Keys, Vergleiche mit Kennungen auslassen
  addSeq(s);
  // Bei Templates zusätzlich jede Quasi einzeln (falls Ausdrücke anders aufgelöst werden)
  if (node.type === 'TemplateLiteral') node.quasis.forEach(q => addSeq(q.value.cooked));
});
const arr = [...out.keys()].sort();
// Statisches HTML im <body>
const body = html.slice(html.indexOf('<body'), html.indexOf('<script>', html.indexOf('<body')));
addSeq(body);
fs.writeFileSync(OUT, JSON.stringify([...out.keys()].sort(), null, 1) + '\n');
console.log(out.size, 'Texte ->', path.relative(ROOT, OUT));
