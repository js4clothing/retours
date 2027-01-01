/* JS4C Control : garde le chargeur dans le telephone, pour ouvrir l'app meme si l'adresse est introuvable. Changer C si la liste change. */
const C='js4c-control-2',F=['./','manifest.webmanifest','icon-180.png','icon-192.png','icon-512.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.addAll(F.map(f=>new Request(f,{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('js4c-control-')&&x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{const r=e.request,u=new URL(r.url);
  if(r.method!=='GET'||u.origin!==location.origin)return;            // Google et le reste : jamais touches
  const k=r.mode==='navigate'?'./':r;
  e.respondWith(caches.open(C).then(c=>c.match(k,{ignoreSearch:true}).then(m=>{
    const n=fetch(r).then(x=>{if(x.ok&&!x.redirected)c.put(k,x.clone());return x});
    if(m){e.waitUntil(n.catch(()=>{}));return m}
    return n})))});
