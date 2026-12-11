const API = 'https://script.google.com/macros/s/AKfycbyucbgQpaU7HIsJTEqrqOzJFXkVllUW2T8q-RSpg1Fc-WcHE6QRGN7CwCdtSvkcO3MC_w/exec';
const $ = id => document.getElementById(id);
const store = {
  get: () => { try { return localStorage.getItem('js4_cle') || ''; } catch (e) { return ''; } },
  set: v => { try { localStorage.setItem('js4_cle', v); } catch (e) {} }
};
let cle = store.get(), busy = false, last = '', lastT = 0, cur = '', reader = null, audio = null;

function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function beep(f, ms) {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = f; g.gain.value = 0.25; o.connect(g); g.connect(audio.destination);
    o.start(); o.stop(audio.currentTime + (ms || 160) / 1000);
  } catch (e) {}
  try { navigator.vibrate && navigator.vibrate(120); } catch (e) {}
}

function show(cls, t, c, i, m, undo) {
  const r = $('res'); r.className = cls; r.style.display = 'block';
  r.querySelector('.t').textContent = t; r.querySelector('.c').textContent = c || '';
  r.querySelector('.i').textContent = i || ''; r.querySelector('.m').textContent = m || '';
  $('undo').style.display = undo ? 'block' : 'none';
}

async function api(body) {
  body.k = cle;
  const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (j && j.cle === false) { ouvrirSetup('Clé incorrecte. Recolle la bonne clé.'); throw new Error('Clé incorrecte'); }
  return j;
}

async function envoyer(code) {
  code = String(code || '').trim();
  if (!code || busy) return;
  const n = Date.now();
  if (code === last && n - lastT < 4000) return;
  last = code; lastT = n; busy = true;
  show('att', 'Enregistrement…', code, '', '', false);
  try {
    const r = await api({ a: 'scan', code });
    cur = r.code || '';
    const qui = [r.nom, r.prod].filter(Boolean).join(' — ');
    if (!r.ok) { beep(220, 300); show('err', '❌ ' + (r.msg || 'Erreur'), r.code, '', '', false); }
    else if (r.deja) { beep(440, 250); show('deja', '⚠️ Déjà scanné le ' + r.date, r.code, qui, 'Ce colis est déjà compté dans le stock.', false); }
    else { beep(880, 160); show('ok', '✅ Bien reçu — en stock', r.code, qui, r.suivi ? 'Retiré du Suivi de retour.' : 'Ce colis n’était pas dans le Suivi de retour.', true); charger(); }
  } catch (e) {
    if (String(e.message) !== 'Clé incorrecte') { beep(220, 300); show('err', '❌ Pas de connexion', code, 'Vérifie internet puis réessaie.', String(e.message || e), false); last = ''; }
  }
  busy = false;
}

async function charger() {
  if (!cle) return;
  try {
    const r = await api({ a: 'liste' });
    const l = r.liste || [];
    $('list').innerHTML = l.length ? l.map(x => '<div class="row"><div><b>' + esc(x.code) + '</b><br>' + esc(x.nom) + '</div><span>' + esc(x.date) + '</span></div>').join('') : '<div class="vide">Aucun colis scanné pour le moment.</div>';
  } catch (e) { $('list').innerHTML = '<div class="vide">Liste indisponible (connexion).</div>'; }
}

