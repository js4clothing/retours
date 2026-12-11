// Lecture QR rapide : détecteur natif si dispo, sinon jsQR sur le centre de l'image.
let stream = null, scanning = false, raf = 0, lastTick = 0, det = null, vu = '', vuT = 0;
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

async function lire(v) {
  if (det) {
    try { const r = await det.detect(v); if (r && r.length) return r[0].rawValue; return ''; } catch (e) { det = null; }
  }
  if (typeof jsQR !== 'function') return '';
  const vw = v.videoWidth, vh = v.videoHeight;
  if (!vw || !vh) return '';
  const s = Math.min(vw, vh) * 0.85, n = Math.min(640, Math.round(s));
  cv.width = n; cv.height = n;
  cx.drawImage(v, (vw - s) / 2, (vh - s) / 2, s, s, 0, 0, n, n);
  const d = cx.getImageData(0, 0, n, n);
  const r = jsQR(d.data, n, n, { inversionAttempts: 'dontInvert' });
  return r && r.data ? r.data : '';
}

async function boucle() {
  if (!scanning) return;
  const v = $('v'), now = performance.now();
  if (v.readyState >= 2 && now - lastTick > 90 && !busy) {
    lastTick = now;
    let txt = '';
    try { txt = await lire(v); } catch (e) {}
    // Même QR toujours devant la caméra : on ne le renvoie pas en boucle.
    const dejaVu = txt && txt === vu && now - vuT < 3000;
    if (txt) { vu = txt; vuT = now; }
    if (txt && scanning && !dejaVu) {
      last = '';
      $('vise').classList.add('lu'); setTimeout(() => $('vise').classList.remove('lu'), 400);
      envoyer(extraire(txt)).then(() => { vuT = performance.now(); });
    }
  }
  if (scanning) raf = requestAnimationFrame(boucle);
}

function majBouton() {
  const b = $('toggle');
  b.textContent = scanning ? '⏸ Arrêter le scan' : '▶️ Démarrer le scan';
  b.classList.toggle('stop', scanning);
}

async function demarrer() {
  try { beep(1, 1); } catch (e) {}
  const m = $('camMsg'); m.style.display = 'flex'; m.innerHTML = '<div>Ouverture de la caméra…</div>';
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
    const v = $('v'); v.srcObject = stream; await v.play();
    scanning = true; m.style.display = 'none'; $('cam').classList.add('on'); majBouton();
    raf = requestAnimationFrame(boucle);
  } catch (e) {
    arreter();
    m.innerHTML = '<div>Caméra refusée ou indisponible.<br>Autorise la caméra pour « Retours JS4 » dans Réglages, ou tape le code en dessous.</div>';
  }
}

function arreter() {
  scanning = false; cancelAnimationFrame(raf);
  if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
  $('v').srcObject = null; $('cam').classList.remove('on');
  const m = $('camMsg'); m.style.display = 'flex'; m.innerHTML = '<div>Scanner arrêté.<br>Touche « Démarrer le scan » pour reprendre.</div>';
  majBouton();
}

function ouvrirSetup(msg) { $('setup').style.display = 'block'; $('cleErr').textContent = msg || ''; $('cleIn').value = cle; }

$('toggle').onclick = () => { if (scanning) arreter(); else demarrer(); };
document.addEventListener('visibilitychange', () => { if (document.hidden && scanning) arreter(); });
$('okb').onclick = () => { const i = $('code'); last = ''; envoyer(i.value); i.value = ''; i.blur(); };
$('code').addEventListener('keydown', e => { if (e.key === 'Enter') $('okb').click(); });
$('cleBtn').onclick = () => ouvrirSetup('');
$('undo').onclick = async () => {
  if (!cur) return;
  const c = cur;
  try { await api({ a: 'annuler', code: c }); show('deja', '↩️ Scan annulé', c, 'Le colis revient dans le Suivi de retour.', '', false); last = ''; charger(); }
  catch (e) { show('err', '❌ Annulation impossible', c, String(e.message || e), '', true); }
};
$('cleOk').onclick = async () => {
  const v = $('cleIn').value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (v.length < 10) { $('cleErr').textContent = 'Clé trop courte.'; return; }
  cle = v; $('cleErr').textContent = 'Vérification…';
  try { await api({ a: 'liste' }); store.set(cle); $('setup').style.display = 'none'; charger(); }
  catch (e) { if (String(e.message) !== 'Clé incorrecte') $('cleErr').textContent = 'Pas de connexion, réessaie.'; }
};

if (!cle) ouvrirSetup(''); else charger();
