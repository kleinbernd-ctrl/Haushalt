// Fairloop Cloud Functions: Push-Mitteilungen über den Apple Push Notification Service (APNs).
//
// - Neue Ausschreibung (households/{hid}/market): sofort an die Angesprochenen
// - Neue Aufgabe (Log-Eintrag „Aufgabe angelegt“): gesammelt, höchstens alle paar Minuten eine Mitteilung pro Person
// - Vorschlag wartet auf Freigabe (households/{hid}/proposals): sofort an den Admin
// - Zwischen 21 und 8 Uhr (Zeitzone des Empfängers) wird nichts verschickt, sondern morgens nachgeholt
//
// Die Gerätekennungen (Tokens) und Einstellungen legt die App in users/{uid}.push ab.

const { onDocumentCreated } = require('firebase-functions/v2/firestore');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { onRequest } = require('firebase-functions/v2/https');
const { setGlobalOptions } = require('firebase-functions/v2');
const { defineSecret } = require('firebase-functions/params');
const functionsV1 = require('firebase-functions/v1'); // Auth-Auslöser „neues Konto“ gibt es nur in v1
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

// Texte für geänderte Aufgaben (pro Sprache)
const CHG = {
  de:  { t1: 'Aufgabe geändert', tN: n => n + ' Aufgaben geändert', b1: (b, x) => b + ' hat „' + x + '“ geändert.', bN: (b, l) => b + ' hat Aufgaben geändert: ' + l },
  swb: { t1: 'Aufgab gändert', tN: n => n + ' Aufgaba gändert', b1: (b, x) => b + ' hot „' + x + '“ gändert.', bN: (b, l) => b + ' hot Aufgaba gändert: ' + l },
  en:  { t1: 'Task changed', tN: n => n + ' tasks changed', b1: (b, x) => b + ' changed “' + x + '”.', bN: (b, l) => b + ' changed tasks: ' + l },
  es:  { t1: 'Tarea modificada', tN: n => n + ' tareas modificadas', b1: (b, x) => b + ' ha modificado «' + x + '».', bN: (b, l) => b + ' ha modificado tareas: ' + l },
  fr:  { t1: 'Tâche modifiée', tN: n => n + ' tâches modifiées', b1: (b, x) => b + ' a modifié « ' + x + ' ».', bN: (b, l) => b + ' a modifié des tâches : ' + l },
  it:  { t1: 'Attività modificata', tN: n => n + ' attività modificate', b1: (b, x) => b + ' ha modificato «' + x + '».', bN: (b, l) => b + ' ha modificato attività: ' + l },
  pt:  { t1: 'Tarefa alterada', tN: n => n + ' tarefas alteradas', b1: (b, x) => b + ' alterou “' + x + '”.', bN: (b, l) => b + ' alterou tarefas: ' + l },
  hr:  { t1: 'Zadatak promijenjen', tN: n => 'Promijenjenih zadataka: ' + n, b1: (b, x) => b + ' je promijenio/la „' + x + '“.', bN: (b, l) => b + ' je promijenio/la zadatke: ' + l },
  el:  { t1: 'Η εργασία άλλαξε', tN: n => n + ' εργασίες άλλαξαν', b1: (b, x) => 'Ο/Η ' + b + ' άλλαξε «' + x + '».', bN: (b, l) => 'Ο/Η ' + b + ' άλλαξε εργασίες: ' + l },
  ja:  { t1: 'タスクが変更されました', tN: n => n + ' 件のタスクが変更されました', b1: (b, x) => b + ' さんが「' + x + '」を変更しました。', bN: (b, l) => b + ' さんがタスクを変更しました：' + l },
  zh:  { t1: '任务已更改', tN: n => n + ' 个任务已更改', b1: (b, x) => b + ' 更改了“' + x + '”。', bN: (b, l) => b + ' 更改了任务：' + l }
};

exports.onTaskLog = onDocumentCreated({ document: 'households/{hid}/log/{logId}', secrets: SECRETS }, async (ev) => {
  const d = ev.data && ev.data.data();
  if (d && d.act === 'Erinnerung') {
    // „Erinnern“-Knopf: Push sofort an die eine Person
    await enqueue(ev.params.hid, {
      id: 'r' + ev.params.logId, type: 'remind', ts: Date.now(),
      to: String(d.detail || ''), name: String(d.what || 'Aufgabe'), byUid: d.uid || '', byName: d.by || ''
    });
    await flush(ev.params.hid);
    return;
  }
  if (!d || (d.act !== 'Aufgabe angelegt' && d.act !== 'Aufgabe geändert')) return;
  await enqueue(ev.params.hid, {
    id: 'l' + ev.params.logId, type: 'task', ts: Date.now(), chg: d.act === 'Aufgabe geändert',
    name: String(d.what || 'Aufgabe'), byUid: d.uid || '', byName: d.by || ''
  });
});

// Vorschlag wartet auf Freigabe (z. B. geänderte Zeit): Push an den Admin, wenn er ein eigenes Konto hat
const PROP = {
  de:  { t: 'Freigabe nötig', b: (b, x) => b + ' möchte etwas ändern: ' + x },
  swb: { t: 'Freigab nedig', b: (b, x) => b + ' möcht ebbes ändra: ' + x },
  en:  { t: 'Approval needed', b: (b, x) => b + ' wants to change something: ' + x },
  es:  { t: 'Aprobación pendiente', b: (b, x) => b + ' quiere cambiar algo: ' + x },
  fr:  { t: 'Validation requise', b: (b, x) => b + ' souhaite modifier quelque chose : ' + x },
  it:  { t: 'Approvazione necessaria', b: (b, x) => b + ' vuole modificare qualcosa: ' + x },
  pt:  { t: 'Aprovação necessária', b: (b, x) => b + ' quer alterar algo: ' + x },
  hr:  { t: 'Potrebno odobrenje', b: (b, x) => b + ' želi nešto promijeniti: ' + x },
  el:  { t: 'Απαιτείται έγκριση', b: (b, x) => 'Ο/Η ' + b + ' θέλει να αλλάξει κάτι: ' + x },
  ja:  { t: '承認が必要です', b: (b, x) => b + ' さんが変更を希望しています：' + x },
  zh:  { t: '需要批准', b: (b, x) => b + ' 想要更改：' + x }
};
exports.onProposal = onDocumentCreated({ document: 'households/{hid}/proposals/{propId}', secrets: SECRETS }, async (ev) => {
  const d = ev.data && ev.data.data();
  if (!d || d.status !== 'open') return;
  const hid = ev.params.hid, hh = await db.collection('households').doc(hid).get();
  const adm = hh.exists && hh.data().admin;
  if (!adm || !adm.on || !adm.person) return;
  const s = (d.summary || [])[0] || {};
  await enqueue(hid, {
    id: 'p' + ev.params.propId, type: 'prop', ts: Date.now(), to: adm.person,
    name: String(s.what || '') + (d.time && s.detail ? ' (' + s.detail + ')' : ''), byUid: d.uid || '', byName: d.by || ''
  });
  await flush(hid);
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
  // Texte der Mitteilungen je nach App-Sprache (users/{uid}.push.lang)
  const TX = {
    de:  { remindT: 'Erinnerung', remindB: (b, x) => b + ' erinnert dich an „' + x + '“. Schon erledigt? Dann bitte abhaken.', someone: 'Jemand', task1: 'Neue Aufgabe', taskN: n => n + ' neue Aufgaben', made1: (b, x) => b + ' hat „' + x + '“ angelegt.', madeN: (b, l) => b + ' hat neue Aufgaben angelegt: ' + l, job: 'Neue Ausschreibung', jobBody: (b, x) => b + ' schreibt „' + x + '“ aus. Wer zuerst übernimmt, bekommt sie.' },
    swb: { remindT: 'Erinnerong', remindB: (b, x) => b + ' erinnert di an „' + x + '“. Scho gmacht? No bitte abhaka.', someone: 'Ebber', task1: 'Neue Aufgab', taskN: n => n + ' neue Aufgaba', made1: (b, x) => b + ' hot „' + x + '“ aglegt.', madeN: (b, l) => b + ' hot neue Aufgaba aglegt: ' + l, job: 'Neue Ausschreibung', jobBody: (b, x) => b + ' schreibt „' + x + '“ aus. Wer zerscht zugreift, kriegt se.' },
    en:  { remindT: 'Reminder', remindB: (b, x) => b + ' reminds you about “' + x + '”. Already done? Then please check it off.', someone: 'Someone', task1: 'New task', taskN: n => n + ' new tasks', made1: (b, x) => b + ' added “' + x + '”.', madeN: (b, l) => b + ' added new tasks: ' + l, job: 'New request', jobBody: (b, x) => b + ' is looking for someone to do “' + x + '”. First to accept gets it.' },
    es:  { remindT: 'Recordatorio', remindB: (b, x) => b + ' te recuerda «' + x + '». ¿Ya está hecho? Entonces márcalo.', someone: 'Alguien', task1: 'Nueva tarea', taskN: n => n + ' tareas nuevas', made1: (b, x) => b + ' ha creado «' + x + '».', madeN: (b, l) => b + ' ha creado tareas nuevas: ' + l, job: 'Nueva solicitud', jobBody: (b, x) => b + ' busca a alguien para «' + x + '». Quien acepte primero se la queda.' },
    fr:  { remindT: 'Rappel', remindB: (b, x) => b + ' te rappelle « ' + x + ' ». Déjà fait ? Alors coche-le.', someone: 'Quelqu’un', task1: 'Nouvelle tâche', taskN: n => n + ' nouvelles tâches', made1: (b, x) => b + ' a créé « ' + x + ' ».', madeN: (b, l) => b + ' a créé de nouvelles tâches : ' + l, job: 'Nouvelle demande', jobBody: (b, x) => b + ' cherche quelqu’un pour « ' + x + ' ». Le premier qui accepte l’obtient.' },
    it:  { remindT: 'Promemoria', remindB: (b, x) => b + ' ti ricorda «' + x + '». Già fatto? Allora spuntalo.', someone: 'Qualcuno', task1: 'Nuova attività', taskN: n => n + ' nuove attività', made1: (b, x) => b + ' ha creato «' + x + '».', madeN: (b, l) => b + ' ha creato nuove attività: ' + l, job: 'Nuova richiesta', jobBody: (b, x) => b + ' cerca qualcuno per «' + x + '». Chi accetta per primo se la prende.' },
    pt:  { remindT: 'Lembrete', remindB: (b, x) => b + ' lembra você de “' + x + '”. Já fez? Então marque.', someone: 'Alguém', task1: 'Nova tarefa', taskN: n => n + ' novas tarefas', made1: (b, x) => b + ' criou “' + x + '”.', madeN: (b, l) => b + ' criou novas tarefas: ' + l, job: 'Novo pedido', jobBody: (b, x) => b + ' procura alguém para “' + x + '”. Quem aceitar primeiro fica com ela.' },
    hr:  { remindT: 'Podsjetnik', remindB: (b, x) => b + ' te podsjeća na „' + x + '“. Već obavljeno? Onda označi.', someone: 'Netko', task1: 'Novi zadatak', taskN: n => 'Novih zadataka: ' + n, made1: (b, x) => b + ' je dodao/la „' + x + '“.', madeN: (b, l) => b + ' je dodao/la nove zadatke: ' + l, job: 'Novi zahtjev', jobBody: (b, x) => b + ' traži nekoga za „' + x + '“. Tko prvi prihvati, preuzima.' },
    el:  { remindT: 'Υπενθύμιση', remindB: (b, x) => 'Ο/Η ' + b + ' σου θυμίζει «' + x + '». Έγινε ήδη; Τότε τσέκαρέ το.', someone: 'Κάποιος', task1: 'Νέα εργασία', taskN: n => n + ' νέες εργασίες', made1: (b, x) => 'Ο/Η ' + b + ' πρόσθεσε «' + x + '».', madeN: (b, l) => 'Ο/Η ' + b + ' πρόσθεσε νέες εργασίες: ' + l, job: 'Νέο αίτημα', jobBody: (b, x) => 'Ο/Η ' + b + ' ψάχνει κάποιον για «' + x + '». Όποιος δεχτεί πρώτος, την αναλαμβάνει.' },
    ja:  { remindT: 'リマインダー', remindB: (b, x) => b + ' さんから「' + x + '」のリマインダーです。終わっていたらチェックしてください。', someone: '誰か', task1: '新しいタスク', taskN: n => '新しいタスク ' + n + ' 件', made1: (b, x) => b + ' さんが「' + x + '」を追加しました。', madeN: (b, l) => b + ' さんが新しいタスクを追加しました：' + l, job: '新しい依頼', jobBody: (b, x) => b + ' さんが「' + x + '」をやってくれる人を探しています。最初に受けた人が担当します。' },
    zh:  { remindT: '提醒', remindB: (b, x) => b + ' 提醒你完成“' + x + '”。已经完成了？请打勾。', someone: '有人', task1: '新任务', taskN: n => n + ' 个新任务', made1: (b, x) => b + ' 创建了“' + x + '”。', madeN: (b, l) => b + ' 创建了新任务：' + l, job: '新的求助', jobBody: (b, x) => b + ' 正在找人完成“' + x + '”。先接受的人负责。' }
  };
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
      const L = TX[push.lang] || TX.de;

      // Ausschreibungen
      if (prefs.job !== false) items.filter(i => i.type === 'job' && !i.sent.includes(uid)).forEach(i => {
        const authorUid = uidByPid[i.byPid];
        const forMe = !i.to.length || (me && i.to.includes(me.id));
        if (authorUid === uid || !forMe) { i.sent.push(uid); return; }
        const by = (people.find(p => p.id === i.byPid) || {}).name || L.someone;
        out.push({ uid, kind: 'job', title: L.job, body: L.jobBody(by, i.name) });
        i.sent.push(uid);
      });

      // Erinnerungen an eine bestimmte Person
      items.filter(i => i.type === 'remind' && !i.sent.includes(uid)).forEach(i => {
        if (uidByPid[i.to] === uid && i.byUid !== uid) out.push({ uid, kind: 'remind', title: L.remindT, body: L.remindB(i.byName || L.someone, i.name) });
        i.sent.push(uid);
      });

      // Vorschläge, die auf Freigabe warten: nur an den Admin
      items.filter(i => i.type === 'prop' && !i.sent.includes(uid)).forEach(i => {
        const X = PROP[push.lang] || PROP.de;
        if (uidByPid[i.to] === uid && i.byUid !== uid) out.push({ uid, kind: 'prop', title: X.t, body: X.b(i.byName || L.someone, i.name) });
        i.sent.push(uid);
      });

      // Neue Aufgaben, gesammelt pro Autor
      const byAuthor = {}, C = CHG[push.lang] || CHG.de;
      items.filter(i => i.type === 'task' && !i.sent.includes(uid)).forEach(i => {
        if (i.byUid === uid || prefs.task === false) { i.sent.push(uid); return; }
        if (now - lastTask[i.byUid] < TASK_BATCH_MS) return; // es kommen evtl. noch mehr
        { const key = i.byUid + (i.chg ? '|c' : '|n'); (byAuthor[key] = byAuthor[key] || []).push(i); }
      });
      Object.values(byAuthor).forEach(list => {
        const by = list[0].byName || L.someone, names = [...new Set(list.map(i => i.name))], n = names.length, chg = !!list[0].chg;
        const nl = names.slice(0, 4).join(', ') + (n > 4 ? ' …' : '');
        out.push(chg ? {
          uid, kind: 'task',
          title: n === 1 ? C.t1 : C.tN(n),
          body: n === 1 ? C.b1(by, names[0]) : C.bN(by, nl)
        } : {
          uid, kind: 'task',
          title: n === 1 ? L.task1 : L.taskN(n),
          body: n === 1 ? L.made1(by, names[0]) : L.madeN(by, nl)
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

// Besucherzähler: index.html ruft diese Adresse bei jedem Seitenaufruf bzw. App-Start auf.
// Gespeichert wird nur die Anzahl je Tag (Zeitzone Berlin) in stats/_visits, getrennt nach web/app.
// Keine IP-Adresse, keine Gerätekennung. Der Entwicklerbereich liest stats/_visits mit aus.
exports.visit = onRequest({ cors: true, invoker: 'public', memory: '128MiB' }, async (req, res) => {
  if (req.method !== 'POST' && req.method !== 'GET') { res.status(405).end(); return; }
  // Gast-Konto wurde mit E-Mail gesichert: nur Zähler in stats/_signups
  if (req.query.ev === 'secured') {
    try {
      await db.collection('stats').doc('_signups').set({ secured: admin.firestore.FieldValue.increment(1) }, { merge: true });
      res.status(204).end();
    } catch (e) { console.error('secured', e); res.status(500).end(); }
    return;
  }
  const src = req.query.s === 'app' ? 'app' : 'web';
  const day = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' }); // JJJJ-MM-TT
  const inc = admin.firestore.FieldValue.increment(1);
  try {
    await db.collection('stats').doc('_visits').set(
      { total: inc, [src]: inc, days: { [day]: { v: inc, [src]: inc } }, lastVisit: Date.now() },
      { merge: true });
    res.status(204).end();
  } catch (e) {
    console.error('visit', e);
    res.status(500).end();
  }
});

// Registrierungszähler: jedes neue Konto (mit E-Mail oder als Gast ohne Konto) erhöht nur einen Tageszähler
// in stats/_signups. Keine Nutzer-ID, keine E-Mail, keine Gerätedaten – reine Zählung, deshalb auch ohne
// Statistik-Zustimmung. Der Entwicklerbereich zeigt „Neue Konten pro Tag“.
exports.countSignup = functionsV1.region(REGION).auth.user().onCreate(async (user) => {
  const day = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  const inc = admin.firestore.FieldValue.increment(1);
  const guest = !(user.providerData && user.providerData.length) && !user.email;
  const kind = guest ? 'guests' : 'email';
  await db.collection('stats').doc('_signups').set(
    { total: inc, [kind]: inc, days: { [day]: { n: inc, [guest ? 'g' : 'e']: inc } } },
    { merge: true });
});
