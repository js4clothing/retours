/* JS4C Retours : garde l'app dans le téléphone (ouverture immédiate, même sans réseau). À CHAQUE publication : changer V ici et les ?v= de index.html / app2.js,
   et envoyer sw.js en dernier. La nouvelle version est prise en entier ou pas du tout. Les appels à Google (Sheet, Ameex) ne passent jamais par ici. */
const V = 18, C = 'js4-retours-' + V, LIB = 'js4-retours-lib';
const F = ['style.css?v=' + V, 'app.js?v=' + V, 'app2.js?v=' + V, 'lecteur.js?v=' + V, 'icon-180.png?v=' + V, 'icon-192.png?v=' + V, 'manifest.webmanifest?v=' + V];
self.addEventListener('install', e => e.waitUntil((async () => {
  const page = await fetch('./?v=' + V, { cache: 'reload' }), t = await page.clone().text();
  if (!page.ok || t.indexOf('app2.js?v=' + V) < 0) throw new Error('page pas encore à jour');   // GitHub sert encore l'ancienne : on réessaiera
  const c = await caches.open(C);
  await c.addAll(F.map(f => new Request(f, { cache: 'reload' })));
  await c.put('./', new Response(t, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
  await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('js4-retours-') && x !== C && x !== LIB).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url), ici = new URL('./', self.registration.scope);
  if (r.method !== 'GET') return;
  if (u.origin === location.origin) {
    if (r.mode === 'navigate' && (u.pathname === ici.pathname || u.pathname === ici.pathname + 'index.html')) e.respondWith(caches.open(C).then(c => c.match('./')).then(m => m || fetch(r)));
    else if (u.pathname.indexOf(ici.pathname + 'control/') !== 0 && u.search) e.respondWith(caches.open(C).then(c => c.match(r)).then(m => m || fetch(r)));
    return;
  }
  if (/(^|\.)jsdelivr\.net$|^unpkg\.com$|^fonts\.(gstatic|googleapis)\.com$/.test(u.hostname))   // moteur de lecture du QR et polices : versions fixes
    e.respondWith(caches.open(LIB).then(c => c.match(u.href).then(m => m || fetch(u.href, { mode: 'cors', credentials: 'omit' }).then(x => { if (x.ok) c.put(u.href, x.clone()); return x; }))));
});
