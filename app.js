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
    return;
  }
  scannes.set(code, { date: maintenant(), nom: '', attente: true });
  cur = code; beep(880, 140);
  show('ok', '✅ Scanné — en stock', code, '', 'Enregistrement dans le Sheet…', true);
  dessiner();
  file = file.then(() => api({ a: 'scan', code })).then(r => {
    const qui = [r.nom, r.prod].filter(Boolean).join(' — ');
    if (!scannes.has(code)) return;   // annulé entre-temps
    if (!r.ok) {
      scannes.delete(code); dessiner(); beep(220, 300);
      show('err', '❌ ' + (r.msg || 'Code inconnu'), code, 'Ce colis n’a pas été mis en stock.', '', false);
    } else if (r.deja) {
      scannes.set(code, { date: r.date, nom: qui }); dessiner();
      if (cur === code) show('deja', '⚠️ Déjà scanné', code, qui, 'Le ' + r.date, false);
    } else {
      scannes.set(code, { date: r.date || maintenant(), nom: qui }); dessiner();
      if (cur === code) show('ok', '✅ Scanné — en stock', code, qui, r.suivi ? 'Retiré du Suivi de retour.' : 'Ce colis n’était pas dans le Suivi de retour.', true);
    }
  }).catch(e => {
    scannes.delete(code); dessiner();
    if (String(e.message) === 'Clé incorrecte') return;
    beep(220, 300);
    show('err', '❌ Pas de connexion', code, 'Ce colis n’est PAS enregistré. Rescanne-le.', '', false);
  });
}

function dessiner() {
  const l = [...scannes.entries()].reverse().slice(0, 60);
  $('list').innerHTML = l.length ? l.map(([c, x]) => '<div class="row' + (x.attente ? ' att' : '') + '"><div><b>' + esc(c) + '</b><br>' + esc(x.nom || (x.attente ? 'Enregistrement…' : '')) + '</div><span>' + esc(x.date) + '</span></div>').join('') : '<div class="vide">Aucun colis scanné pour le moment.</div>';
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
