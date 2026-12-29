const API = 'https://script.google.com/macros/s/AKfycbyucbgQpaU7HIsJTEqrqOzJFXkVllUW2T8q-RSpg1Fc-WcHE6QRGN7CwCdtSvkcO3MC_w/exec';
const $ = id => document.getElementById(id);
const store = {
  get: () => { try { return localStorage.getItem('js4_cle') || ''; } catch (e) { return ''; } },
  set: v => { try { localStorage.setItem('js4_cle', v); } catch (e) {} }
};
let cle = store.get(), cur = '', audio = null;
const scannes = new Map();      // code -> {date, nom}  (déjà en stock)
// Partie « Colis » : consultation seule (rien n'est modifié). Historique gardé sur le téléphone.
let mode = (() => { try { return localStorage.getItem('js4_mode') || 'ret'; } catch (e) { return 'ret'; } })();
const vus = new Map((() => { try { return JSON.parse(localStorage.getItem('js4_vus') || '[]'); } catch (e) { return []; } })());
function garderVus() { try { localStorage.setItem('js4_vus', JSON.stringify([...vus.entries()].slice(-150))); } catch (e) {} }
const memo = new Map();         // code -> {r, t} : fiche déjà chargée (5 min) = affichage instantané
// Toutes les commandes gardées sur le téléphone : la fiche client s'affiche sans attendre le serveur.
const base = new Map();
(() => { try { const b = JSON.parse(localStorage.getItem('js4_base') || 'null'); if (b) remplirBase(b); } catch (e) {} })();
function remplirBase(b) {
  base.clear();
  (b.l || []).forEach(x => { const o = {}; b.champs.forEach((c, i) => { o[c] = x[i]; }); base.set(o.code, o); });
}
let baseT = 0;
async function chargerBase() {
  if (!cle || Date.now() - baseT < 60000) return;
  baseT = Date.now();
  try {
    const b = await api({ a: 'tout' });
    if (b && b.ok && b.l) { remplirBase(b); try { localStorage.setItem('js4_base', JSON.stringify(b)); } catch (e) {} }
  } catch (e) { baseT = 0; }
}
// Compteur du jour (gardé sur le téléphone) : code -> état ('att', 'ok', 'deja', 'ko') et heure du scan
let jour = (() => { try { return JSON.parse(localStorage.getItem('js4_jour') || 'null') || { d: '', c: {} }; } catch (e) { return { d: '', c: {} }; } })();
function duJour() { const d = maintenant().slice(0, 10); if (jour.d !== d) jour = { d, c: {} }; return jour; }
function marquer(code, etat) {
  const c = duJour().c, a = c[code];
  if (etat === null) delete c[code];
  else if (!(etat === 'deja' && a && a.e === 'ok')) c[code] = { e: etat, t: Date.now() };
  try { localStorage.setItem('js4_jour', JSON.stringify(jour)); } catch (e) {}
  compter();
}
function compter() {
  const j = duJour(), recus = new Set(), tous = new Set(Object.keys(j.c));
  tous.forEach(k => { if (j.c[k].e === 'ok') recus.add(k); });
  scannes.forEach((x, k) => { if (!x.attente && String(x.date || '').slice(0, 10) === j.d) { recus.add(k); tous.add(k); } });
  const n = { att: 0, deja: 0, ko: 0 };
  tous.forEach(k => { if (!recus.has(k)) n[j.c[k].e]++; });
  $('jScan').textContent = tous.size; $('jRecu').textContent = recus.size;
  const m = [n.att ? n.att + ' en cours' : '', n.deja ? n.deja + ' déjà en stock avant' : '', n.ko ? n.ko + ' non enregistré' + (n.ko > 1 ? 's' : '') : ''].filter(Boolean).join(' · ');
  $('jNote').textContent = m; $('jNote').style.display = m ? '' : 'none';
}
let file = Promise.resolve();   // envois au serveur, l'un après l'autre, en arrière-plan

function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function propre(c) { return String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
function maintenant() { const d = new Date(), p = n => String(n).padStart(2, '0'); return p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); }

// Son choisi : « Scanner de caisse » (bip carré ~2,7 kHz, adouci par un filtre). Même famille pour les autres cas.
function note(freq, debut, duree, vol, forme, lp) {
  const t = audio.currentTime + 0.01 + debut, o = audio.createOscillator(), g = audio.createGain();
  o.type = forme || 'square'; o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.004);
  g.gain.setValueAtTime(vol, t + Math.max(0.005, duree * 0.6));
  g.gain.exponentialRampToValueAtTime(0.0001, t + duree);
  let fin = o;
  if (lp) { const f = audio.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; o.connect(f); fin = f; }
  fin.connect(g); g.connect(audio.destination); o.start(t); o.stop(t + duree + 0.03);
}
const SONS = {
  ok:     () => note(2730, 0, 0.13, 0.5, 'square', 5000),                                           // bip de caisse
  deja:   () => { note(2730, 0, 0.07, 0.45, 'square', 5000); note(2730, 0.12, 0.07, 0.45, 'square', 5000); }, // bip-bip
  err:    () => note(620, 0, 0.42, 0.5, 'square', 2200),                                            // buzz grave
  annule: () => note(1800, 0, 0.09, 0.4, 'square', 4000)                                            // petit bip
};
// Le son doit toujours sortir. L'iPhone coupe le moteur audio (« interrupted ») quand la caméra s'ouvre, à l'écran verrouillé ou pendant
// un appel, et le bouton silencieux le coupe aussi. Donc : réveil à chaque toucher (comme JS4C Control), et second chemin (<audio>) si le premier dort.
const Moteur = window.AudioContext || window.webkitAudioContext;
let lecteurSon = null, pretSon = false;
const fichiers = {};
function wav(notes) {   // [[fréquence, début, durée], …] -> petit fichier son, même bip que SONS
  const sr = 22050, n = Math.ceil(sr * (Math.max(...notes.map(x => x[1] + x[2])) + 0.05)), d = new DataView(new ArrayBuffer(44 + n * 2));
  const txt = (p, s) => { for (let k = 0; k < s.length; k++) d.setUint8(p + k, s.charCodeAt(k)); };
  txt(0, 'RIFF'); d.setUint32(4, 36 + n * 2, true); txt(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true);
  d.setUint32(24, sr, true); d.setUint32(28, sr * 2, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true); txt(36, 'data'); d.setUint32(40, n * 2, true);
  notes.forEach(([f, t0, dur]) => { for (let k = 0; k < dur * sr; k++) {
    const t = k / sr, e = Math.min(1, t / 0.004, (dur - t) / 0.02), w = 2 * Math.PI * f * t;
    d.setInt16(44 + 2 * (Math.floor(t0 * sr) + k), 32767 * 0.6 * e * (Math.sin(w) + (f < 3000 ? Math.sin(3 * w) / 6 : 0)) / 1.17, true);
  } });
  return URL.createObjectURL(new Blob([d.buffer], { type: 'audio/wav' }));
}
const NOTES = { ok: [[2730, 0, 0.13]], deja: [[2730, 0, 0.07], [2730, 0.12, 0.07]], err: [[620, 0, 0.42]], annule: [[1800, 0, 0.09]], vide: [[20, 0, 0]] };
function secoursSon(type) {
  lecteurSon = lecteurSon || new Audio();
  lecteurSon.src = fichiers[type] = fichiers[type] || wav(NOTES[type]);
  return lecteurSon.play();
}
function reveiller() {
  try { if (navigator.audioSession && navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback'; } catch (e) {}   // iPhone : même en mode silencieux
  try {
    if (!Moteur) return;
    if (!audio || audio.state === 'closed') audio = new Moteur();
    if (audio.state !== 'running') { const p = audio.resume(); if (p && p.catch) p.catch(() => {}); }
  } catch (e) {}
}
function toucher() {   // un vrai toucher : le téléphone autorise le son
  reveiller();
  if (!pretSon) { pretSon = true; try { secoursSon('vide').catch(() => { pretSon = false; }); } catch (e) { pretSon = false; } }
}
['pointerdown', 'touchend', 'click', 'keydown'].forEach(x => document.addEventListener(x, toucher, { passive: true, capture: true }));
document.addEventListener('visibilitychange', () => { if (!document.hidden && audio) reveiller(); });
function beep(f) {
  const type = f >= 800 ? 'ok' : f >= 500 ? 'annule' : f >= 400 ? 'deja' : f >= 100 ? 'err' : 'vide';
  reveiller();
  if (type === 'vide') return;
  try { navigator.vibrate && navigator.vibrate(type === 'ok' ? 60 : [80, 60, 80]); } catch (e) {}
  const second = () => { try { secoursSon(type).catch(() => { if (audio) audio.resume().then(() => SONS[type]()).catch(() => {}); }); } catch (e) {} };
  if (!audio || audio.state !== 'running') { second(); return; }
  const a = audio, t = a.currentTime;
  try { SONS[type](); } catch (e) { second(); return; }
  setTimeout(() => {   // « running » mais figé (arrive sur iPhone après la caméra) : on refait un moteur neuf
    if (a !== audio || a.currentTime !== t) return;
    try { a.close(); } catch (e) {}
    audio = null; second(); reveiller();
  }, 250);
}

function show(cls, t, c, i, m, undo) {
  const r = $('res'); r.className = cls; r.style.display = 'block';
  r.style.animation = 'none'; void r.offsetWidth; r.style.animation = '';
  r.querySelector('.t').textContent = t; r.querySelector('.c').textContent = c || '';
  r.querySelector('.i').textContent = i || ''; r.querySelector('.m').textContent = m || '';
  $('undo').style.display = undo ? 'inline-block' : 'none';
}

let enCours = 0;   // envois pas encore finis
async function api(body) { enCours++; try { return await api1(body); } finally { enCours--; } }
async function api1(body) {
  body.k = cle;
  const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (j && j.cle === false) { ouvrirSetup('Clé incorrecte. Recolle la bonne clé.'); throw new Error('Clé incorrecte'); }
  return j;
}

// Réponse immédiate à l'écran, enregistrement dans le Sheet en arrière-plan.
function envoyer(brut) {
  const code = propre(brut);
  if (!code) return;
  if (mode === 'col') { consulter(code); return; }
  const connu = scannes.get(code);
  if (connu) {
    if (!connu.attente) marquer(code, 'deja');
    beep(440, 250);
    show('deja', '⚠️ Déjà reçu au stock', code, connu.nom || '', connu.date ? 'Le ' + connu.date : '', false);
    fiche(code);
    return;
  }
  scannes.set(code, { date: maintenant(), nom: '', attente: true, t: Date.now() }); marquer(code, 'att');
  cur = code; beep(880, 140);
  show('ok', '✅ Retourné au stock — Reçu', code, '', 'Enregistrement dans le Sheet…', true);
  dessiner(); cacherFiche();
  file = file.then(() => api({ a: 'scan', code })).then(r => {
    const qui = [r.nom, r.prod].filter(Boolean).join(' — ');
    if (!scannes.has(code)) return;   // annulé entre-temps
    if (!r.ok) {
      scannes.delete(code); marquer(code, 'ko'); dessiner(); beep(220, 300);
      show('err', '❌ ' + (r.msg || 'Code inconnu'), code, 'Ce colis n’a pas été mis en stock.', '', false);
      if (cur === code && !ouvert) fiche(code);
    } else if (r.deja) {
      scannes.set(code, { date: r.date, nom: qui, t: Date.now() }); marquer(code, 'deja'); dessiner();
      if (cur === code) { show('deja', '⚠️ Déjà reçu au stock', code, qui, 'Le ' + r.date, false); if (!ouvert) fiche(code); }
    } else {
      scannes.set(code, { date: r.date || maintenant(), nom: qui, t: Date.now() }); marquer(code, 'ok'); dessiner();
      if (cur === code) { show('ok', '✅ Retourné au stock — Reçu', code, qui, r.suivi ? 'Marqué « Reçu » dans le Suivi de retour.' : 'Reçu au stock (ce colis n’était pas dans le Suivi de retour).', true); if (!ouvert) fiche(code); }
    }
  }).catch(e => {
    scannes.delete(code); marquer(code, 'ko'); dessiner();
    if (String(e.message) === 'Clé incorrecte') return;
    beep(220, 300);
    show('err', '❌ Pas de connexion', code, 'Ce colis n’est PAS enregistré. Rescanne-le.', '', false);
  });
}

// Fiche complète du colis : commande (Sheet) + historique Ameex depuis le 1er jour. Chargée en arrière-plan.
let ficheN = 0, ouvert = '';   // ouvert = code de la ligne de la liste dont la fiche est dépliée
const boite = $('det'), TETE = '<div class="dh fermer" role="button" aria-label="Fermer la fiche">Fiche du colis<span>Fermer ▴</span></div>';
function ligneDe(code) { return [...$('list').children].find(e => e.dataset.c === code); }
function replier() { $('list').querySelectorAll('.ouv').forEach(e => { e.classList.remove('ouv'); e.setAttribute('aria-expanded', 'false'); }); ouvert = ''; $('res').after(boite); }
function dateFr(t) { const m = String(t || '').match(/^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}:\d{2}))?/); return m ? m[3] + '/' + m[2] + '/' + m[1] + (m[4] ? ' ' + m[4] : '') : String(t || ''); }
function cacherFiche() { ficheN++; boite.style.display = 'none'; replier(); }
// Toucher une ligne : la fiche s'ouvre juste dessous. Toucher encore : elle se referme, la liste redevient comme avant.
function basculer(code) {
  const l = ligneDe(code); if (!l) return;
  if (ouvert === code) { cacherFiche(); return; }
  const haut = l.getBoundingClientRect().top;
  cacherFiche(); ouvert = code;
  l.classList.add('ouv'); l.setAttribute('aria-expanded', 'true'); l.after(boite);
  fiche(code, true);
  window.scrollBy(0, l.getBoundingClientRect().top - haut);   // la ligne touchée ne bouge pas sous le doigt
}
function consulter(code) {
  beep(880, 140); cur = '';
  $('res').style.display = 'none';
  const avant = vus.get(code); vus.delete(code);
  const b = base.get(code);
  vus.set(code, { date: maintenant(), nom: (avant && avant.nom) || (b ? [b.nom, b.prod].filter(Boolean).join(' — ') : '') }); garderVus(); dessiner();
  fiche(code);
}
// Étapes de livraison Ameex, d'après l'historique
function etapes(s) {
  const a = s.map(e => String(e.n || '').toLowerCase());
  const has = re => a.some(x => re.test(x));
  const fin = a.length ? a[a.length - 1] : '';
  const livre = /livr[ée]/.test(fin) && !/non/.test(fin);
  const ko = /refus|annul|retour|injoignable|pas command|incorrect/.test(fin);
  const E = [['Créé', has(/nouveau|attente/) || a.length > 0], ['Ramassé', has(/ramass/)], ['Expédié', has(/exp[ée]di|voyage|re[çc]u/)],
    ['En distribution', has(/distribution/)], [livre ? 'Livré' : ko ? 'Non livré' : 'Livré', livre || ko]];
  return '<div class="et">' + E.map((e, i) => '<div class="' + (e[1] ? (i === 4 && ko ? 'x' : 'f') : '') + '">' + e[0] + '</div>').join('') + '</div>';
}
function rendreFiche(r) {
  const L = (k, v) => v ? '<div class="dl"><span>' + k + '</span><b>' + esc(v) + '</b></div>' : '';
  const tel = String(r.tel || '').replace(/[^0-9+]/g, '');
  const attente = r.suivi === null, s = r.suivi || [];
  let h = TETE;
  if (!r.actuel && r.liv) { r = Object.assign({}, r, { actuel: r.liv }); }
  if (r.actuel) h += '<div class="st" style="--sc:' + esc(r.actuelCol || '#fff') + '"><b>' + esc(r.actuel) + '</b><span>' + esc(dateFr(r.actuelDate || '')) + '</span></div>';
  if (s.length) h += etapes(s);
  h += L('N° colis', r.code) + L('Client', r.nom) +
    (tel ? '<div class="dl"><span>Téléphone</span><b><a href="tel:' + esc(tel) + '">' + esc(r.tel) + '</a></b></div>' : '') +
    L('Ville', r.ville) + L('Adresse', r.adresse) + L('Article', r.prod) + L('Taille', r.variante) + L('Prix', r.prix) + L('N° commande', r.cmd) +
    L('Date de commande', dateFr(r.dateCmd)) + L('Date de confirmation', dateFr(r.dateConfirm)) + L('Statut commande', r.statut);
  if (!r.trouve && !r.ameex) h += '<div class="dload">Colis introuvable chez Ameex et dans Youcan-Orders.</div>';
  h += '<div class="dh">Historique Ameex</div>';
  h += attente ? '<div class="dload">Chargement de l’historique Ameex…</div>' : s.length ? '<div class="tl">' + s.map(e => '<div class="ev"><i style="background:' + esc(e.col || '#666') + '"></i><div><b>' + esc(e.n) + '</b><span>' + esc(dateFr(e.t)) + (e.v ? ' · ' + esc(e.v) : '') + '</span>' + (e.m ? '<em>' + esc(e.m) + '</em>' : '') + '</div></div>').join('') + '</div>'
    : '<div class="dload">Aucun historique Ameex pour ce code.</div>';
  return h;
}
async function fiche(code, ligne) {
  if (!ligne) replier();
  const n = ++ficheN, d = boite;
  d.style.display = 'block';
  const m = memo.get(code);
  if (m && Date.now() - m.t < 300000) { d.innerHTML = rendreFiche(m.r); return; }
  const b = base.get(code);
  if (b) {   // affichage immédiat depuis le téléphone, puis l'historique Ameex arrive
    d.innerHTML = rendreFiche(Object.assign({ trouve: true, suivi: null }, b));
    let s;
    try { s = await api({ a: 'suivi', code }); } catch (e) { if (n === ficheN) d.innerHTML = rendreFiche(Object.assign({ trouve: true, suivi: [] }, b)) + '<div class="dload">Historique indisponible (connexion).</div>'; return; }
    const r = Object.assign({ trouve: true }, b, { suivi: s.suivi || [], dateConfirm: s.dateConfirm || '', actuel: s.actuel || b.liv, actuelCol: s.actuelCol, actuelDate: s.actuelDate });
    if (s.ok !== false) memo.set(code, { r, t: Date.now() });
    if (n === ficheN) d.innerHTML = rendreFiche(r);
    return;
  }
  d.innerHTML = TETE + '<div class="dload">Chargement de la commande et du suivi Ameex…</div>';
  let r;
  try { r = await api({ a: 'detail', code }); } catch (e) { if (n === ficheN) d.innerHTML = TETE + '<div class="dload">Fiche indisponible (connexion).</div>'; return; }
  if (r && r.ok !== false) memo.set(code, { r, t: Date.now() });
  const v = vus.get(code);
  if (v && !v.nom && (r.nom || r.prod)) { v.nom = [r.nom, r.prod].filter(Boolean).join(' — '); garderVus(); if (mode === 'col') dessiner(); }
  if (n !== ficheN) return;
  d.innerHTML = rendreFiche(r);
}

function dessiner() {
  const src = mode === 'col' ? vus : scannes;
  const l = [...src.entries()].reverse().slice(0, 60);
  if (ouvert) $('res').after(boite);   // la fiche dépliée est remise sous sa ligne après le dessin
  $('list').innerHTML = l.length ? l.map(([c, x]) => '<div class="row' + (x.attente ? ' att' : '') + '" role="button" aria-expanded="false" data-c="' + esc(c) + '"><div><b>' + esc(c) + '</b><br>' + esc(x.nom || (x.attente ? 'Enregistrement…' : '')) + '</div><span>' + (mode === 'ret' && !x.attente ? '<strong class="recu">Reçu</strong><br>' : '') + esc(x.date) + '</span></div>').join('') : '<div class="vide">' + (mode === 'col' ? 'Aucun colis consulté pour le moment.' : 'Aucun colis scanné pour le moment.') + '</div>';
  if (ouvert) { const o = ligneDe(ouvert); if (o) { o.classList.add('ouv'); o.setAttribute('aria-expanded', 'true'); o.after(boite); } else cacherFiche(); }
  compter();
}

async function charger() {
  if (!cle) return;
  const debut = Date.now();
  try {
    const r = await api({ a: 'liste' });
    const l = (r.liste || []).slice().reverse();
    const enCours = [...scannes.entries()].filter(([, x]) => x.attente || x.t >= debut);   // scannés pendant le chargement
    scannes.clear();
    l.forEach(x => scannes.set(propre(x.code), { date: x.date, nom: x.nom }));
    enCours.forEach(([c, x]) => { if (!scannes.has(c)) scannes.set(c, x); });
    // Liste complète pour aujourd'hui : un colis annulé depuis un autre téléphone ne compte plus.
    const j = duJour();
    if (r.liste && (l.length < 60 || String(l[0].date).slice(0, 10) !== j.d)) Object.keys(j.c).forEach(k => { if (j.c[k].e === 'ok' && j.c[k].t < debut && !scannes.has(k)) delete j.c[k]; });
    dessiner();
  } catch (e) { if (!scannes.size) $('list').innerHTML = '<div class="vide">Liste indisponible (connexion).</div>'; }
}
