// Lecture du QR à part de la page (Web Worker) : l'écran reste fluide pendant le scan.
// ZXing (rapide) dès qu'il est chargé ; jsQR en attendant, ou si ZXing ne se charge pas.
let zx = false, jq = false;
const OPT = { formats: ['QRCode'], tryHarder: true, maxNumberOfSymbols: 1 };
const ZX = 'https://cdn.jsdelivr.net/npm/zxing-wasm@2.2.0/dist/iife/reader/index.js';
const pret = fetch(ZX).then(r => { if (!r.ok) throw new Error('zxing ' + r.status); return r.blob(); }).then(async b => {
  importScripts(URL.createObjectURL(b));
  await ZXingWASM.readBarcodes(new ImageData(32, 32), OPT);   // charge le moteur
  zx = true;
}).catch(() => {});
try { importScripts('https://unpkg.com/jsqr@1.4.0/dist/jsQR.js'); jq = true; } catch (e) { pret.then(() => { if (!zx) postMessage({ mort: true }); }); }
onmessage = async e => {
  const n = e.data.n, d = new Uint8ClampedArray(e.data.b);
  let t = '';
  try {
    if (zx) { const r = await ZXingWASM.readBarcodes(new ImageData(d, n, n), OPT); t = r[0] ? r[0].text : ''; }
    else if (jq) { const r = jsQR(d, n, n, { inversionAttempts: 'dontInvert' }); t = r ? r.data : ''; }
  } catch (x) { zx = false; }
  postMessage({ t, m: zx ? 'zx' : 'jq' });
};
