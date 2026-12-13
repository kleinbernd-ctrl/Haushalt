/* Fairloop – Mehrsprachigkeit
   Die App ist auf Deutsch geschrieben. Diese Datei übersetzt die Oberfläche zur Laufzeit:
   Jeder angezeigte Text wird im Wörterbuch lang/<sprache>.json nachgeschlagen (genauer Treffer
   oder Vorlage mit Platzhaltern {0}, {1} …). Unbekannte Texte – z. B. Aufgabennamen oder
   Chat-Nachrichten – bleiben unverändert.
   Neue Texte in index.html: `node scripts/i18n-extract.js` aktualisiert lang/_quellen.json,
   `node scripts/i18n-check.js` zeigt, was in welcher Sprache noch fehlt. */
(function(){
 const LANGS=[['de','Deutsch'],['en','English'],['es','Español'],['fr','Français'],['it','Italiano'],['pt','Português'],['hr','Hrvatski'],['el','Ελληνικά'],['ja','日本語'],['zh','中文'],['swb','Schwäbisch']];
 const KEY='fl_lang';
 function detect(){
  try{const s=localStorage.getItem(KEY);if(s&&LANGS.some(l=>l[0]===s))return s}catch(e){}
  const list=(navigator.languages&&navigator.languages.length?navigator.languages:[navigator.language||'de']).map(x=>String(x).toLowerCase());
  for(const n of list){
   if(n.startsWith('de'))return 'de';
   for(const l of ['en','es','fr','it','pt','hr','el','ja','zh'])if(n.startsWith(l))return l;
   if(n.startsWith('bs')||n.startsWith('sr'))return 'hr';
  }
  return 'en';
 }
 let lang=detect();
 let exact=null,pats=[],ready=lang==='de';
 const orig=new WeakMap();   // Textknoten -> deutscher Originaltext
 const done=new WeakMap();   // Textknoten -> zuletzt gesetzte Übersetzung
 const ATTRS=['placeholder','title','aria-label','alt'];
 const norm=s=>String(s).replace(/\s+/g,' ').trim();
 const reEsc=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');

 function compile(dict){
  exact=new Map();pats=[];cache.clear();
  for(const k in dict){
   const v=dict[k];if(typeof v!=='string'||!v)continue;
   if(/\{\d+\}/.test(k)){
    const lit=k.replace(/\{\d+\}/g,''),nl=lit.replace(/[^A-Za-zÄÖÜäöüß]/g,'').length;
    if(nl<2)continue;
    const hole='(.*?)';
    const order=[];
    // Platzhalter direkt hinter einem Buchstaben sind Endungen („Aufgabe{1}“ → „Aufgaben“)
    const parts=k.split(/(\{\d+\})/);
    const src='^'+parts.map((p,i)=>{const m=p.match(/^\{(\d+)\}$/);if(m){order.push(+m[1]);return /[A-Za-zäöüß]$/.test(parts[i-1]||'')?'([a-zäöü]{0,3})':hole}return reEsc(p)}).join('')+'$';
    pats.push({re:new RegExp(src),order,v,w:nl});
   }else exact.set(k,v);
  }
  pats.sort((a,b)=>b.w-a.w);
 }
 // Übersetzt einen (bereits normalisierten) Text; null = unbekannt
 const cache=new Map();
 function look(s,depth){
  if(!s)return null;
  const e=exact.get(s);if(e!==undefined)return e;
  if(depth===0&&cache.has(s))return cache.get(s);
  const r=look2(s,depth);
  if(depth===0){if(cache.size>5000)cache.clear();cache.set(s,r)}
  return r;
 }
 function look2(s,depth){
  if(depth>5||!/[A-Za-zÄÖÜäöüß]{2}/.test(s))return null;
  // Erst Vorlagen mit viel festem Text, dann Zerlegen an Trennzeichen, zuletzt kurze Vorlagen wie „{0} Min“
  return tryPats(s,depth,true)||pieces(s,depth)||tryPats(s,depth,false);
 }
 function tryPats(s,depth,strong){
  for(const p of pats){
   if((p.w>=6)!==strong)continue;
   const m=p.re.exec(s);if(!m)continue;
   const vals=[];p.order.forEach((n,i)=>{const g=m[i+1];vals[n]=g});
   return p.v.replace(/\{(\d+)\}/g,(_,n)=>{const g=vals[+n];if(g==null)return '';const t=look(norm(g),depth+1);return t!=null?g.match(/^\s*/)[0]+t+g.match(/\s*$/)[0]:g});
  }
  return null;
 }
 // Zusammengesetzte Texte („30 Min, wöchentlich · alle“) stückweise übersetzen
 const SEP=/( · | – |, |: | \(|\)|·$)/;
 function pieces(s,depth){
  const ps=s.split(SEP);if(ps.length<2)return null;
  let hit=false;
  const out=ps.map((p,i)=>{if(i%2===1||!/[A-Za-zÄÖÜäöüß]{2}/.test(p))return p;const n=norm(p);const t=look(n,depth+1);if(t!=null){hit=true;return p.match(/^\s*/)[0]+t+p.match(/\s*$/)[0]}return p});
  return hit?out.join(''):null;
 }
 // Öffentlich: Text übersetzen (Zeile für Zeile, Leerraum am Rand bleibt)
 function T(s){
  if(lang==='de'||!exact||s==null)return s;
  s=String(s);
  if(s.indexOf('\n')>=0)return s.split('\n').map(T).join('\n');
  const n=norm(s);if(!n)return s;
  const t=look(n,0);if(t==null)return s;
  const lead=s.match(/^\s*/)[0],trail=s.match(/\s*$/)[0];
  return lead+t+trail;
 }
 function skipEl(el){
  for(let e=el;e&&e.nodeType===1;e=e.parentNode){
   const tn=e.tagName;
   if(tn==='SCRIPT'||tn==='STYLE'||tn==='TEXTAREA'||e.isContentEditable||e.hasAttribute('data-noi18n'))return true;
  }
  return false;
 }
 function doText(node){
  const cur=node.nodeValue;
  if(done.get(node)===cur)return;
  if(!/[A-Za-zÄÖÜäöüß]/.test(cur))return;
  if(skipEl(node.parentNode))return;
  orig.set(node,cur);
  const t=T(cur);
  if(t!==cur){done.set(node,t);node.nodeValue=t}else done.set(node,cur);
 }
 function doAttrs(el){
  if(el.nodeType!==1||skipEl(el))return;
  for(const a of ATTRS){
   if(!el.hasAttribute(a))continue;
   const v=el.getAttribute(a),k='data-i18n-'+a;
   if(el.getAttribute(k+'-t')===v)continue;
   const t=T(v);
   if(t!==v){el.setAttribute(k,v);el.setAttribute(k+'-t',t);el.setAttribute(a,t)}
  }
  if(el.tagName==='OPTGROUP'&&el.label){const t=T(el.label);if(t!==el.label)el.label=t}
 }
 function walkTree(root){
  if(!root)return;
  if(root.nodeType===3){doText(root);return}
  if(root.nodeType!==1&&root.nodeType!==11)return;
  if(root.nodeType===1){doAttrs(root);if(skipEl(root))return}
  const w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT);
  let n;while((n=w.nextNode())){if(n.nodeType===3)doText(n);else doAttrs(n)}
 }
 let obs=null;
 function observe(){
  if(obs||!document.body)return;
  obs=new MutationObserver(ms=>{
   if(lang==='de'||!exact)return;
   for(const m of ms){
    if(m.type==='characterData')doText(m.target);
    else if(m.type==='attributes')doAttrs(m.target);
    else m.addedNodes.forEach(walkTree);
   }
  });
  obs.observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:ATTRS});
 }
 function restoreAll(){
  if(!document.body)return;
  const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT);
  let n;while((n=w.nextNode())){
   if(n.nodeType===3){const o=orig.get(n);if(o!=null&&n.nodeValue===done.get(n))n.nodeValue=o;done.delete(n)}
   else for(const a of ATTRS){const k='data-i18n-'+a;if(n.hasAttribute(k)){if(n.getAttribute(a)===n.getAttribute(k+'-t'))n.setAttribute(a,n.getAttribute(k));n.removeAttribute(k);n.removeAttribute(k+'-t')}}
  }
 }
 // Datumsnamen (Arrays in index.html) einmal ersetzen
 const arrays=[];
 function regArray(arr){if(Array.isArray(arr)&&!arrays.some(x=>x.a===arr))arrays.push({a:arr,o:arr.slice()})}
 function applyArrays(){arrays.forEach(x=>{x.o.forEach((v,i)=>{x.a[i]=lang==='de'?v:T(v)})})}

 let loading=null;
 function load(l){
  if(l==='de'){exact=null;pats=[];ready=true;return Promise.resolve()}
  return loading=fetch('lang/'+l+'.json',{cache:'no-cache'}).then(r=>{if(!r.ok)throw new Error(r.status);return r.json()}).then(d=>{if(l!==lang)return;compile(d.t||d);ready=true}).catch(e=>{console.warn('i18n',l,e);ready=true});
 }
 function setHtmlLang(){try{document.documentElement.lang=lang==='swb'?'de':(lang==='zh'?'zh-Hans':lang)}catch(e){}}
 function translateAll(){applyArrays();if(lang!=='de'&&exact&&document.body)walkTree(document.body)}
 function start(){
  setHtmlLang();
  load(lang).then(()=>{observe();translateAll();if(window.I18N.onChange)try{window.I18N.onChange(lang)}catch(e){}});
 }
 async function setLang(l){
  if(!LANGS.some(x=>x[0]===l)||l===lang)return;
  try{localStorage.setItem(KEY,l)}catch(e){}
  restoreAll();
  lang=l;setHtmlLang();exact=null;pats=[];
  await load(l);
  observe();
  translateAll();
  if(window.I18N.onChange)try{window.I18N.onChange(l)}catch(e){}
 }
 window.I18N={T,setLang,regArray,LANGS,get lang(){return lang},get ready(){return ready},translateAll,
  // Sprache für Datumsformate
  get locale(){return {de:'de-DE',swb:'de-DE',en:'en-GB',es:'es-ES',fr:'fr-FR',it:'it-IT',pt:'pt-BR',hr:'hr-HR',el:'el-GR',ja:'ja-JP',zh:'zh-CN'}[lang]||'de-DE'}};
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
})();
