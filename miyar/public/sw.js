// يخزّن هيكل التطبيق (لا بيانات) ليفتح فوراً ودون إنترنت. البيانات في IndexedDB.
// الاستراتيجية: من الذاكرة أولاً (فتح فوري حتى مع شبكة ضعيفة) ثم يُحدَّث الملف في الخلفية لتظهر النسخة الجديدة في الفتحة التالية.
const V = 'miyar-shell-v7';
const SHELL = ['/', '/app.js', '/ui.js', '/icons.js', '/print.js', '/engine.js', '/style.css', '/sw-register.js', '/boot-guard.js', '/shared/core.js', '/manifest.webmanifest', '/fonts/plex-ar-400.woff2', '/fonts/plex-ar-600.woff2', '/fonts/plex-lat-400.woff2', '/fonts/plex-lat-600.woff2'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return; // لا نخزّن ردود API أبداً
  e.respondWith(caches.open(V).then(async (c) => {
    const hit = await c.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request).then((r) => { if (r.ok) c.put(e.request, r.clone()); return r; });
    if (hit) { net.catch(() => {}); return hit; } // فوراً من الذاكرة، والتحديث في الخلفية
    return net.catch(() => new Response('غير متصل', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }));
  }));
});
