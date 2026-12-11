async function camera() {
  try { beep(1, 1); } catch (e) {}
  $('camMsg').innerHTML = '<div>Ouverture de la caméra…</div>';
  try {
    const hints = new Map();
    hints.set(ZXing.DecodeHintType.POSSIBLE_FORMATS, [ZXing.BarcodeFormat.CODE_128, ZXing.BarcodeFormat.CODE_39, ZXing.BarcodeFormat.EAN_13, ZXing.BarcodeFormat.ITF, ZXing.BarcodeFormat.QR_CODE]);
    reader = new ZXing.BrowserMultiFormatReader(hints, 250);
    await reader.decodeFromConstraints({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } }, 'v', res => {
      if (!res) return;
      $('vise').classList.add('lu'); setTimeout(() => $('vise').classList.remove('lu'), 400);
      envoyer(res.getText());
    });
    $('camMsg').style.display = 'none'; $('cam').classList.add('on');
  } catch (e) {
    $('camMsg').innerHTML = '<div>Caméra refusée ou indisponible.<br>Autorise la caméra pour « Retours JS4 » dans Réglages, ou tape le code en dessous.</div><button class="go" id="start2">Réessayer</button>';
    $('start2').onclick = camera;
  }
}

function ouvrirSetup(msg) { $('setup').style.display = 'block'; $('cleErr').textContent = msg || ''; $('cleIn').value = cle; }

$('start').onclick = camera;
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
