// Keeps public pages on the phone so they open with slow or no internet.
// Private pages are sent with "no-store" and are never saved here.
const CACHE = 'easymind-1';
const FILES = ['/app.css', '/app.js', '/icon.svg', '/manifest.webmanifest'];
const WAIT = 4000;

async function saveAll() {
  const cache = await caches.open(CACHE);
  await cache.addAll(FILES);
  const pages = await (await fetch('/offline.json')).json();
  // One at a time, so a slow connection is not flooded. Help comes first.
  for (const p of ['/help', ...pages.filter((x) => x !== '/help')]) {
    if (!(await cache.match(p))) await cache.add(p).catch(() => {});
  }
}
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then((c) => c.addAll([...FILES, '/help', '/']))); });
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('message', (e) => { if (e.data === 'save') e.waitUntil(saveAll().catch(() => {})); });

const PUBLIC = /^\/($|(learn|calm|help|places|talk|privacy|checkin|wellbeing)(\/|$)|app\.|icon|manifest)/;
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !PUBLIC.test(url.pathname)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const saved = await cache.match(url.pathname);
    const fresh = fetch(e.request).then((r) => {
      // Skip addresses with "?": they can show what someone picked.
      if (r.ok && !url.search && !(r.headers.get('Cache-Control') || '').includes('no-store')) e.waitUntil(cache.put(url.pathname, r.clone()));
      return r;
    });
    if (!saved) return fresh;
    e.waitUntil(fresh.catch(() => {}));
    return Promise.race([fresh.catch(() => saved), new Promise((ok) => setTimeout(ok, WAIT, saved))]);
  })());
});
