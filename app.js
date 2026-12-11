const API = 'https://script.google.com/macros/s/AKfycbyucbgQpaU7HIsJTEqrqOzJFXkVllUW2T8q-RSpg1Fc-WcHE6QRGN7CwCdtSvkcO3MC_w/exec';
const $ = id => document.getElementById(id);
const store = {
  get: () => { try { return localStorage.getItem('js4_cle') || ''; } catch (e) { return ''; } },
  set: v => { try { localStorage.setItem('js4_cle', v); } catch (e) {} }
};
let cle = store.get(), cur = '', audio = null;
const scannes = new Map();      // code -> {date, nom}  (déjà en stock)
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
  const connu = scannes.get(code);
  if (connu) {
    beep(440, 250);
    show('deja', '⚠️ Déjà scanné', code, connu.nom || '', connu.date ? 'Le ' + connu.date : '', false);
    fiche(code);
    return;
  }
  scannes.set(code, { date: maintenant(), nom: '', attente: true });
  cur = code; beep(880, 140);
  show('ok', '✅ Scanné — en stock', code, '', 'Enregistrement dans le Sheet…', true);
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
      if (cur === code) { show('deja', '⚠️ Déjà scanné', code, qui, 'Le ' + r.date, false); fiche(code); }
    } else {
      scannes.set(code, { date: r.date || maintenant(), nom: qui }); dessiner();
      if (cur === code) { show('ok', '✅ Scanné — en stock', code, qui, r.suivi ? 'Retiré du Suivi de retour.' : 'Ce colis n’était pas dans le Suivi de retour.', true); fiche(code); }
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
async function fiche(code) {
  const n = ++ficheN, d = $('det');
  d.style.display = 'block';
  d.innerHTML = '<div class="dh">Fiche du colis</div><div class="dload">Chargement de la commande et du suivi Ameex…</div>';
  let r;
  try { r = await api({ a: 'detail', code }); } catch (e) { if (n === ficheN) d.innerHTML = '<div class="dh">Fiche du colis</div><div class="dload">Fiche indisponible (connexion).</div>'; return; }
  if (n !== ficheN) return;
  const L = (k, v) => v ? '<div class="dl"><span>' + k + '</span><b>' + esc(v) + '</b></div>' : '';
  const prod = [r.prod, r.variante].filter(Boolean).join(' · ');
  let h = '<div class="dh">Fiche du colis</div>' +
    L('N° colis', r.code) + L('Client', r.nom) + L('N° commande', r.cmd) + L('Produit', prod) + L('Prix', r.prix) + L('Ville', r.ville) +
    L('Date de commande', r.dateCmd) + L('Confirmée (colis créé chez Ameex)', dateFr(r.dateConfirm)) + L('Statut commande', r.statut) + L('Livraison', r.liv);
  if (!r.trouve) h += '<div class="dload">Commande introuvable dans Youcan-Orders.</div>';
  const s = r.suivi || [];
  h += '<div class="dh">Historique Ameex</div>';
  h += s.length ? '<div class="tl">' + s.map(e => '<div class="ev"><i style="background:' + esc(e.col || '#666') + '"></i><div><b>' + esc(e.n) + '</b><span>' + esc(dateFr(e.t)) + (e.v ? ' · ' + esc(e.v) : '') + '</span>' + (e.m ? '<em>' + esc(e.m) + '</em>' : '') + '</div></div>').join('') + '</div>'
    : '<div class="dload">Aucun historique Ameex pour ce code.</div>';
  d.innerHTML = h;
}

function dessiner() {
  const l = [...scannes.entries()].reverse().slice(0, 60);
  $('list').innerHTML = l.length ? l.map(([c, x]) => '<div class="row' + (x.attente ? ' att' : '') + '" data-c="' + esc(c) + '"><div><b>' + esc(c) + '</b><br>' + esc(x.nom || (x.attente ? 'Enregistrement…' : '')) + '</div><span>' + esc(x.date) + '</span></div>').join('') : '<div class="vide">Aucun colis scanné pour le moment.</div>';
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
