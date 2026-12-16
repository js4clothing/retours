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
  ok:     () => note(2730, 0, 0.13, 0.22, 'square', 5000),                                           // bip de caisse
  deja:   () => { note(2730, 0, 0.07, 0.2, 'square', 5000); note(2730, 0.12, 0.07, 0.2, 'square', 5000); }, // bip-bip
  err:    () => note(620, 0, 0.42, 0.24, 'square', 2200),                                            // buzz grave
  annule: () => note(1800, 0, 0.09, 0.18, 'square', 4000),                                           // petit bip
  vide:   () => note(20, 0, 0.02, 0.0002, 'sine')
};
function beep(f) {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume();
    const type = f >= 800 ? 'ok' : f >= 500 ? 'annule' : f >= 400 ? 'deja' : f >= 100 ? 'err' : 'vide';
    SONS[type]();
    if (type !== 'vide') { try { navigator.vibrate && navigator.vibrate(type === 'ok' ? 60 : [80, 60, 80]); } catch (e) {} }
  } catch (e) {}
}

function show(cls, t, c, i, m, undo) {
  const r = $('res'); r.className = cls; r.style.display = 'block';
  r.style.animation = 'none'; void r.offsetWidth; r.style.animation = '';
  r.querySelector('.t').textContent = t; r.querySelector('.c').textContent = c || '';
  r.querySelector('.i').textContent = i || ''; r.querySelector('.m').textContent = m || '';
  $('undo').style.display = undo ? 'inline-block' : 'none';
}

async function api(body) {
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
    beep(440, 250);
    show('deja', '⚠️ Déjà reçu au stock', code, connu.nom || '', connu.date ? 'Le ' + connu.date : '', false);
    fiche(code);
    return;
  }
  scannes.set(code, { date: maintenant(), nom: '', attente: true });
  cur = code; beep(880, 140);
  show('ok', '✅ Retourné au stock — Reçu', code, '', 'Enregistrement dans le Sheet…', true);
  dessiner(); cacherFiche();
  file = file.then(() => api({ a: 'scan', code })).then(r => {
    const qui = [r.nom, r.prod].filter(Boolean).join(' — ');
    if (!scannes.has(code)) return;   // annulé entre-temps
    if (!r.ok) {
      scannes.delete(code); dessiner(); beep(220, 300);
      show('err', '❌ ' + (r.msg || 'Code inconnu'), code, 'Ce colis n’a pas été mis en stock.', '', false);
      if (cur === code) fiche(code);
    } else if (r.deja) {
      scannes.set(code, { date: r.date, nom: qui }); dessiner();
      if (cur === code) { show('deja', '⚠️ Déjà reçu au stock', code, qui, 'Le ' + r.date, false); fiche(code); }
    } else {
      scannes.set(code, { date: r.date || maintenant(), nom: qui }); dessiner();
      if (cur === code) { show('ok', '✅ Retourné au stock — Reçu', code, qui, r.suivi ? 'Marqué « Reçu » dans le Suivi de retour.' : 'Reçu au stock (ce colis n’était pas dans le Suivi de retour).', true); fiche(code); }
    }
  }).catch(e => {
    scannes.delete(code); dessiner();
    if (String(e.message) === 'Clé incorrecte') return;
    beep(220, 300);
    show('err', '❌ Pas de connexion', code, 'Ce colis n’est PAS enregistré. Rescanne-le.', '', false);
  });
}

// Fiche complète du colis : commande (Sheet) + historique Ameex depuis le 1er jour. Chargée en arrière-plan.
let ficheN = 0;
function dateFr(t) { const m = String(t || '').match(/^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}:\d{2}))?/); return m ? m[3] + '/' + m[2] + '/' + m[1] + (m[4] ? ' ' + m[4] : '') : String(t || ''); }
function cacherFiche() { ficheN++; $('det').style.display = 'none'; }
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
  let h = '<div class="dh">Fiche du colis</div>';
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
async function fiche(code) {
  const n = ++ficheN, d = $('det');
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
  d.innerHTML = '<div class="dh">Fiche du colis</div><div class="dload">Chargement de la commande et du suivi Ameex…</div>';
  let r;
  try { r = await api({ a: 'detail', code }); } catch (e) { if (n === ficheN) d.innerHTML = '<div class="dh">Fiche du colis</div><div class="dload">Fiche indisponible (connexion).</div>'; return; }
  if (r && r.ok !== false) memo.set(code, { r, t: Date.now() });
  const v = vus.get(code);
  if (v && !v.nom && (r.nom || r.prod)) { v.nom = [r.nom, r.prod].filter(Boolean).join(' — '); garderVus(); if (mode === 'col') dessiner(); }
  if (n !== ficheN) return;
  d.innerHTML = rendreFiche(r);
}

function dessiner() {
  const src = mode === 'col' ? vus : scannes;
  const l = [...src.entries()].reverse().slice(0, 60);
  $('list').innerHTML = l.length ? l.map(([c, x]) => '<div class="row' + (x.attente ? ' att' : '') + '" data-c="' + esc(c) + '"><div><b>' + esc(c) + '</b><br>' + esc(x.nom || (x.attente ? 'Enregistrement…' : '')) + '</div><span>' + (mode === 'ret' && !x.attente ? '<strong class="recu">Reçu</strong><br>' : '') + esc(x.date) + '</span></div>').join('') : '<div class="vide">' + (mode === 'col' ? 'Aucun colis consulté pour le moment.' : 'Aucun colis scanné pour le moment.') + '</div>';
}

async function charger() {
  if (!cle) return;
  try {
    const r = await api({ a: 'liste' });
    const l = (r.liste || []).slice().reverse();
    const enCours = [...scannes.entries()].filter(([, x]) => x.attente);
    scannes.clear();
    l.forEach(x => scannes.set(propre(x.code), { date: x.date, nom: x.nom }));
    enCours.forEach(([c, x]) => { if (!scannes.has(c)) scannes.set(c, x); });
    dessiner();
  } catch (e) { if (!scannes.size) $('list').innerHTML = '<div class="vide">Liste indisponible (connexion).</div>'; }
}
