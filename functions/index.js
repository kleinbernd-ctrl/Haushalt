// Fairloop Cloud Functions: Push-Mitteilungen über den Apple Push Notification Service (APNs).
//
// - Neue Ausschreibung (households/{hid}/market): sofort an die Angesprochenen
// - Neue Aufgabe (Log-Eintrag „Aufgabe angelegt“): gesammelt, höchstens alle paar Minuten eine Mitteilung pro Person
// - Erinnerung (Log-Eintrag „Erinnerung“, 🔔 in der App): sofort an die zuständige Person
// - Zwischen 21 und 8 Uhr (Zeitzone des Empfängers) wird nichts verschickt, sondern morgens nachgeholt
//
// Die Gerätekennungen (Tokens) und Einstellungen legt die App in users/{uid}.push ab.

const { onDocumentCreated } = require('firebase-functions/v2/firestore');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { setGlobalOptions } = require('firebase-functions/v2');
const { defineSecret } = require('firebase-functions/params');
const admin = require('firebase-admin');
const http2 = require('http2');
const crypto = require('crypto');

// Muss zum Standort der Firestore-Datenbank passen (siehe PUSH.md): eur3 → europe-west1, nam5 → us-central1, europe-west3 → europe-west3
const REGION = 'europe-west3'; // Firestore-Standort des Projekts haushalt-bf7a1
const BUNDLE_ID = 'de.berndklein.fairloop';
const TASK_BATCH_MS = 3 * 60 * 1000; // so lange warten, ob noch weitere neue Aufgaben dazukommen
const MAX_AGE_MS = 36 * 3600 * 1000; // ältere Einträge verwerfen
const QUIET_FROM = 21, QUIET_TO = 8;

setGlobalOptions({ region: REGION, maxInstances: 3 });
admin.initializeApp();
const db = admin.firestore();

const APNS_KEY = defineSecret('APNS_KEY');       // Inhalt der .p8-Datei
const APNS_KEY_ID = defineSecret('APNS_KEY_ID'); // Key ID (10 Zeichen)
const APNS_TEAM_ID = defineSecret('APNS_TEAM_ID'); // Team ID (10 Zeichen)
const SECRETS = [APNS_KEY, APNS_KEY_ID, APNS_TEAM_ID];

/* ---------- Auslöser ---------- */

exports.onTaskLog = onDocumentCreated({ document: 'households/{hid}/log/{logId}', secrets: SECRETS }, async (ev) => {
  const d = ev.data && ev.data.data();
  if (d && d.act === 'Erinnerung') {
    if (!d.toUid || d.toUid === d.uid) return;
    await enqueue(ev.params.hid, {
      id: 'n' + ev.params.logId, type: 'nudge', ts: Date.now(),
      toUid: String(d.toUid), byUid: d.uid || '', byName: d.by || '', name: String(d.detail || 'Aufgabe')
    });
    await flush(ev.params.hid); // Erinnerungen sofort (nachts erst morgens)
    return;
  }
  if (!d || d.act !== 'Aufgabe angelegt') return;
  await enqueue(ev.params.hid, {
    id: 'l' + ev.params.logId, type: 'task', ts: Date.now(),
    name: String(d.what || 'Aufgabe'), byUid: d.uid || '', byName: d.by || ''
  });
});

exports.onJob = onDocumentCreated({ document: 'households/{hid}/market/{jobId}', secrets: SECRETS }, async (ev) => {
  const d = ev.data && ev.data.data();
  if (!d || d.status !== 'open') return;
  const hid = ev.params.hid;
  await enqueue(hid, {
    id: 'j' + ev.params.jobId, type: 'job', ts: Date.now(), jobId: ev.params.jobId,
    name: String((d.terms && d.terms.name) || 'Aufgabe'), byPid: d.by || '', to: Array.isArray(d.to) ? d.to : []
  });
  await flush(hid); // Ausschreibungen sofort
});

exports.flushPush = onSchedule({ schedule: 'every 5 minutes', secrets: SECRETS }, async () => {
  const qs = await db.collection('pushQueue').where('pending', '==', true).get();
  for (const doc of qs.docs) {
    try { await flush(doc.id); } catch (e) { console.error('flush', doc.id, e); }
  }
});

/* ---------- Warteschlange ---------- */

async function enqueue(hid, item) {
  item.sent = [];
  await db.collection('pushQueue').doc(hid).set(
    { pending: true, items: admin.firestore.FieldValue.arrayUnion(item) }, { merge: true });
}

function localHour(tz, now) {
  try {
    return +new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: tz || 'Europe/Berlin' }).format(now);
  } catch (e) { return now.getUTCHours() + 1; }
}

async function flush(hid) {
  const now = Date.now();
  const hh = await db.collection('households').doc(hid).get();
  if (!hh.exists) { await db.collection('pushQueue').doc(hid).delete(); return; }
  const H = hh.data(), people = H.people || [], members = H.members || [];
  const pByUid = {}, uidByPid = {};
  people.forEach(p => { if (p.uid) { pByUid[p.uid] = p; uidByPid[p.id] = p.uid; } });

  // Empfänger-Daten laden
  const users = {};
  await Promise.all(members.map(async uid => {
    const u = await db.collection('users').doc(uid).get();
    if (u.exists && u.data().hid === hid) users[uid] = u.data();
  }));

  // Ausschreibungen, die schon weg sind, nicht mehr melden
  const jobOpen = {};
  const q0 = await db.collection('pushQueue').doc(hid).get();
  const jobIds = [...new Set(((q0.exists && q0.data().items) || []).filter(i => i.type === 'job').map(i => i.jobId))];
  await Promise.all(jobIds.map(async id => {
    const j = await db.collection('households').doc(hid).collection('market').doc(id).get();
    jobOpen[id] = j.exists && j.data().status === 'open';
  }));

  // In einer Transaktion festlegen, wer was bekommt, und als verschickt markieren (keine doppelten Mitteilungen)
  const out = []; // {uid, title, body, kind}
  await db.runTransaction(async tx => {
    out.length = 0;
    const ref = db.collection('pushQueue').doc(hid), snap = await tx.get(ref);
    if (!snap.exists) return;
    let items = (snap.data().items || []).filter(i => now - i.ts < MAX_AGE_MS && !(i.type === 'job' && jobOpen[i.jobId] === false));
    const lastTask = {}; // pro Autor: Zeit der neuesten neuen Aufgabe
    items.forEach(i => { if (i.type === 'task') lastTask[i.byUid] = Math.max(lastTask[i.byUid] || 0, i.ts); });

    for (const uid of Object.keys(users)) {
      const u = users[uid], push = u.push || {}, prefs = push.prefs || {};
      if (!push.tokens || !Object.keys(push.tokens).length) continue;
      const h = localHour(push.tz, new Date(now));
      if (h >= QUIET_FROM || h < QUIET_TO) continue;
      const me = pByUid[uid];

      // Ausschreibungen
      if (prefs.job !== false) items.filter(i => i.type === 'job' && !i.sent.includes(uid)).forEach(i => {
        const authorUid = uidByPid[i.byPid];
        const forMe = !i.to.length || (me && i.to.includes(me.id));
        if (authorUid === uid || !forMe) { i.sent.push(uid); return; }
        const by = (people.find(p => p.id === i.byPid) || {}).name || 'Jemand';
        out.push({ uid, kind: 'job', title: 'Neue Ausschreibung', body: by + ' schreibt „' + i.name + '“ aus. Wer zuerst übernimmt, bekommt sie.' });
        i.sent.push(uid);
      });

      // Erinnerungen: nur an die zuständige Person
      items.filter(i => i.type === 'nudge' && !i.sent.includes(uid)).forEach(i => {
        if (i.toUid === uid && prefs.nudge !== false) {
          out.push({ uid, kind: 'nudge', title: '🔔 Erinnerung', body: (i.byName || 'Jemand') + ' erinnert dich: „' + i.name + '“ ist dran.' });
        }
        i.sent.push(uid);
      });

      // Neue Aufgaben, gesammelt pro Autor
      const byAuthor = {};
      items.filter(i => i.type === 'task' && !i.sent.includes(uid)).forEach(i => {
        if (i.byUid === uid || prefs.task === false) { i.sent.push(uid); return; }
        if (now - lastTask[i.byUid] < TASK_BATCH_MS) return; // es kommen evtl. noch mehr
        (byAuthor[i.byUid] = byAuthor[i.byUid] || []).push(i);
      });
      Object.values(byAuthor).forEach(list => {
        const by = list[0].byName || 'Jemand', n = list.length, names = list.map(i => i.name);
        out.push({
          uid, kind: 'task',
          title: n === 1 ? 'Neue Aufgabe' : n + ' neue Aufgaben',
          body: by + (n === 1 ? ' hat „' + names[0] + '“ angelegt.' : ' hat neue Aufgaben angelegt: ' + names.slice(0, 4).join(', ') + (n > 4 ? ' …' : ''))
        });
        list.forEach(i => i.sent.push(uid));
      });
    }

    // Erledigt ist ein Eintrag, wenn ihn alle bekommen haben (oder nicht bekommen sollen)
    const all = Object.keys(users).filter(uid => users[uid].push && users[uid].push.tokens && Object.keys(users[uid].push.tokens).length);
    items = items.filter(i => !all.every(uid => i.sent.includes(uid)));
    tx.set(ref, { items, pending: items.length > 0 });
  });

  for (const m of out) {
    try { await sendToUser(m.uid, users[m.uid], m); } catch (e) { console.error('send', m.uid, e); }
  }
}

/* ---------- APNs ---------- */

let jwtCache = { token: '', at: 0 };
function apnsJwt() {
  if (jwtCache.token && Date.now() - jwtCache.at < 40 * 60 * 1000) return jwtCache.token;
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = b64({ alg: 'ES256', kid: APNS_KEY_ID.value().trim() });
  const body = b64({ iss: APNS_TEAM_ID.value().trim(), iat: Math.floor(Date.now() / 1000) });
  const sig = crypto.sign('sha256', Buffer.from(head + '.' + body),
    { key: APNS_KEY.value().replace(/\\n/g, '\n'), dsaEncoding: 'ieee-p1363' }).toString('base64url');
  jwtCache = { token: head + '.' + body + '.' + sig, at: Date.now() };
  return jwtCache.token;
}

function apnsSend(host, token, payload) {
  return new Promise((resolve) => {
    const client = http2.connect('https://' + host);
    client.on('error', e => resolve({ status: 0, reason: String(e) }));
    const req = client.request({
      ':method': 'POST', ':path': '/3/device/' + token,
      authorization: 'bearer ' + apnsJwt(), 'apns-topic': BUNDLE_ID,
      'apns-push-type': 'alert', 'apns-priority': '10', 'content-type': 'application/json'
    });
    let status = 0, data = '';
    req.on('response', h => { status = h[':status']; });
    req.on('data', c => { data += c; });
    req.on('end', () => { client.close(); let reason = ''; try { reason = JSON.parse(data).reason; } catch (e) { } resolve({ status, reason }); });
    req.on('error', e => { client.close(); resolve({ status: 0, reason: String(e) }); });
    req.end(JSON.stringify(payload));
  });
}

const HOSTS = { prod: 'api.push.apple.com', dev: 'api.sandbox.push.apple.com' };

async function sendToUser(uid, u, m) {
  const tokens = (u.push && u.push.tokens) || {};
  const payload = { aps: { alert: { title: m.title, body: m.body }, sound: 'default', 'thread-id': m.kind }, kind: m.kind };
  const upd = {};
  for (const [tok, info] of Object.entries(tokens)) {
    // Aus Xcode gestartete Apps nutzen die Sandbox, TestFlight/App Store die Produktion
    let env = (info && info.env) || 'prod';
    let r = await apnsSend(HOSTS[env], tok, payload);
    if (r.status === 400 && r.reason === 'BadDeviceToken') {
      env = env === 'prod' ? 'dev' : 'prod';
      r = await apnsSend(HOSTS[env], tok, payload);
      if (r.status === 200) upd['push.tokens.' + tok + '.env'] = env;
    }
    if (r.status === 410 || (r.status === 400 && r.reason === 'BadDeviceToken')) upd['push.tokens.' + tok] = admin.firestore.FieldValue.delete();
    else if (r.status !== 200) console.warn('APNs', r.status, r.reason);
  }
  if (Object.keys(upd).length) await db.collection('users').doc(uid).update(upd);
}
