// Lecture QR rapide : lecteur.js (ZXing, à part : l'écran ne bloque jamais), sinon détecteur natif, sinon jsQR ici.
let stream = null, scanning = false, raf = 0, lastTick = 0, det = null, vu = '', vuT = 0, lecture = false;
const cv = document.createElement('canvas');
const cx = cv.getContext('2d', { willReadFrequently: true });
try {
  if ('BarcodeDetector' in window) BarcodeDetector.getSupportedFormats().then(f => { if (f.indexOf('qr_code') >= 0) det = new BarcodeDetector({ formats: ['qr_code'] }); }).catch(() => {});
} catch (e) {}

// Le QR peut contenir un lien ou du texte : on garde le code colis (lettres + chiffres, long).
function extraire(t) {
  t = String(t || '').trim();
  const m = t.toUpperCase().match(/[A-Z0-9]{12,}/g) || [];
  const bons = m.filter(x => /[0-9]/.test(x) && /[A-Z]/.test(x)).sort((a, b) => b.length - a.length);
  return bons[0] || t;
}

let ouvrier = null, attend = null;
function finLecture(t) { const f = attend; attend = null; if (f) f(t); }
function secours() {   // l'ouvrier ne marche pas sur ce téléphone : jsQR dans la page
  ouvrier = null; finLecture('');
  if (det || typeof jsQR === 'function') return;
  const s = document.createElement('script'); s.src = 'https://unpkg.com/jsqr@1.4.0/dist/jsQR.js'; document.head.appendChild(s);
}
try {
  ouvrier = new Worker('lecteur.js?v=18');
  ouvrier.onmessage = e => { if (e.data.mort) secours(); else finLecture(e.data.t); };
  ouvrier.onerror = secours;
} catch (e) { secours(); }

async function lire(v) {
  if (det && !ouvrier) {   // le détecteur de Chrome sur Mac est lent (0,3 s et plus) : seulement en secours
    try { const r = await det.detect(v); if (r && r.length) return r[0].rawValue; return ''; } catch (e) { det = null; secours(); }
  }
  if (!ouvrier && typeof jsQR !== 'function') return '';
  const vw = v.videoWidth, vh = v.videoHeight;
  if (!vw || !vh) return '';
  const s = Math.min(vw, vh) * (ouvrier ? 0.95 : 0.8), n = Math.min(ouvrier ? 720 : 480, Math.round(s));
  if (cv.width !== n) { cv.width = n; cv.height = n; }
  cx.drawImage(v, (vw - s) / 2, (vh - s) / 2, s, s, 0, 0, n, n);
  const d = cx.getImageData(0, 0, n, n);
  if (ouvrier) return new Promise(ok => { attend = ok; ouvrier.postMessage({ b: d.data.buffer, n }, [d.data.buffer]); });
  const r = jsQR(d.data, n, n, { inversionAttempts: 'dontInvert' });
  return r && r.data ? r.data : '';
}

async function boucle() {
  if (!scanning) return;
  const v = $('v'), now = performance.now();
  if (v.readyState >= 2 && now - lastTick > 30 && !lecture) {
    lastTick = now;
    let txt = '';
    lecture = true;
    try { txt = await lire(v); } catch (e) {}
    lecture = false;
    // Même QR toujours devant la caméra : on ne le renvoie pas en boucle.
    const dejaVu = txt && txt === vu && now - vuT < 2500;
    if (txt) { vu = txt; vuT = now; }
    if (txt && scanning && !dejaVu) {
      $('vise').classList.add('lu'); setTimeout(() => $('vise').classList.remove('lu'), 400);
      envoyer(extraire(txt));
    }
  }
  if (scanning) raf = requestAnimationFrame(boucle);
}

function majBouton() {
  const b = $('toggle');
  b.textContent = scanning ? '■ Arrêter le scan' : 'Démarrer le scan →';
  b.classList.toggle('stop', scanning);
}

async function demarrer() {
  try { beep(1, 1); } catch (e) {}
  const m = $('camMsg'); m.style.display = 'flex'; m.innerHTML = '<div>Ouverture de la caméra…</div>';
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
    const v = $('v'); v.srcObject = stream; await v.play();
    try { const p = stream.getVideoTracks()[0], c = p.getCapabilities ? p.getCapabilities() : {}; if ((c.focusMode || []).indexOf('continuous') >= 0) p.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {}); } catch (e) {}
    scanning = true; m.style.display = 'none'; $('cam').classList.add('on'); majBouton();
    raf = requestAnimationFrame(boucle);
    beep(600);   // petit bip : la caméra est prête et le son marche
  } catch (e) {
    arreter();
    m.innerHTML = '<div>Caméra refusée ou indisponible.<br>Autorise la caméra pour « Retours JS4 » dans Réglages, ou tape le code en dessous.</div>';
  }
}

// L'app reste dans le téléphone (sw.js) et s'ouvre tout de suite ; une nouvelle version s'installe seule, jamais pendant un scan ou un envoi.
let nouvelle = false, majApp = () => {};
function recharger() {
  if (!nouvelle || scanning || enCours || $('code').value || $('setup').style.display === 'block') return;
  nouvelle = false; location.reload();
}
if ('serviceWorker' in navigator) {
  let avant = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (avant) { nouvelle = true; recharger(); } avant = true; });
  navigator.serviceWorker.register('sw.js').then(x => { majApp = () => { x.update().catch(() => {}); }; }).catch(() => {});
}

function arreter() {
  scanning = false; cancelAnimationFrame(raf);
  if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
  $('v').srcObject = null; $('cam').classList.remove('on');
  const m = $('camMsg'); m.style.display = 'flex'; m.innerHTML = '<div>Scanner arrêté.<br>Touche le carré rouge pour reprendre.</div>';
  majBouton(); recharger();
}

function ouvrirSetup(msg) { $('setup').style.display = 'block'; $('cleErr').textContent = msg || ''; $('cleIn').value = cle; }

$('toggle').onclick = () => { if (scanning) arreter(); else demarrer(); };
$('camMsg').onclick = () => { if (!scanning) demarrer(); };
document.addEventListener('visibilitychange', () => { if (document.hidden && scanning) arreter(); });
$('okb').onclick = () => { const i = $('code'); envoyer(i.value); i.value = ''; i.blur(); };
$('code').addEventListener('keydown', e => { if (e.key === 'Enter') $('okb').click(); });
$('cleBtn').onclick = () => ouvrirSetup('');
// Toucher un colis de la liste = ouvrir sa fiche dessous ; toucher encore = la refermer
$('list').addEventListener('click', e => { const r = e.target.closest('.row'); if (r && r.dataset.c) basculer(r.dataset.c); });
boite.addEventListener('click', e => { if (e.target.closest('.fermer')) cacherFiche(); });
// Annulation immédiate à l'écran, envoi au Sheet en arrière-plan (dans l'ordre des scans).
$('undo').onclick = () => {
  if (!cur) return;
  const c = cur, avant = scannes.get(c);
  const etat = duJour().c[c];
  cur = ''; scannes.delete(c); marquer(c, null); cacherFiche(); dessiner(); beep(600, 120);
  show('deja', '↩️ Scan annulé', c, 'Le colis repasse « À retourner » dans le Suivi de retour.', 'Mise à jour du Sheet…', false);
  file = file.then(() => api({ a: 'annuler', code: c })).then(() => {
    const m = $('res').querySelector('.m');
    if ($('res').querySelector('.c').textContent === c && m.textContent === 'Mise à jour du Sheet…') m.textContent = 'Sheet mis à jour.';
  }).catch(e => {
    if (avant) { scannes.set(c, avant); if (etat) marquer(c, etat.e); dessiner(); }
    beep(220, 300);
    show('err', '❌ Annulation non enregistrée', c, 'Le colis reste en stock. Réessaie.', String(e.message || e), false);
  });
};
$('cleOk').onclick = async () => {
  const v = $('cleIn').value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (v.length < 10) { $('cleErr').textContent = 'Clé trop courte.'; return; }
  cle = v; $('cleErr').textContent = 'Vérification…';
  try { await api({ a: 'liste' }); store.set(cle); $('setup').style.display = 'none'; charger(); chargerBase(); }
  catch (e) { if (String(e.message) !== 'Clé incorrecte') $('cleErr').textContent = 'Pas de connexion, réessaie.'; }
};

// Deux parties : Retours (mise en stock) / Colis (fiche client, consultation seule)
function appliquerMode() {
  const col = mode === 'col';
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.m === mode));
  $('titre').textContent = col ? 'Colis JS4' : 'Retours JS4';
  $('aide').textContent = col ? 'Scanne un colis pour voir toute sa fiche client et son suivi Ameex. Rien n’est modifié.' : 'Scanne un colis retourné : il passe « Retourné au stock » et « Reçu » dans le Sheet.';
  $('jour').style.display = col ? 'none' : '';
  $('titreListe').textContent = col ? 'Derniers colis consultés' : 'Colis reçus au stock';
  $('res').style.display = 'none'; cacherFiche(); cur = '';
  dessiner();
}
$('tabs').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || b.dataset.m === mode) return;
  mode = b.dataset.m; try { localStorage.setItem('js4_mode', mode); } catch (er) {}
  appliquerMode();
});
appliquerMode();
if (!cle) ouvrirSetup(''); else { charger(); chargerBase(); }
// Liste des commandes tenue à jour : à l'ouverture, au retour dans l'app et toutes les 3 min.
document.addEventListener('visibilitychange', () => { if (!document.hidden) { chargerBase(); majApp(); recharger(); } });
setInterval(() => { if (!document.hidden) { compter(); baseT = 0; chargerBase(); recharger(); } }, 180000);
