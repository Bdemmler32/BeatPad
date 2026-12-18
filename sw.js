/* BeatPad service worker: cache the app so it loads offline. Bump VERSION when you change files. */
const VERSION = 'beatpad-v3.0.0';
const FILES = ['./', './index.html', './css/style.css', './js/dsp.js', './js/codec.js', './js/store.js', './js/app.js',
  './lib/lame.min.js', './lib/peerjs.min.js', './lib/qrcode.js', './remote.html', './js/remote.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // Freesound, CDN etc. go straight to the network
  e.respondWith(caches.open(VERSION).then(async cache => {
    const hit = await cache.match(e.request, {ignoreSearch: true});
    const net = fetch(e.request).then(r => { if (r.ok) cache.put(e.request, r.clone()); return r; }).catch(() => hit);
    return hit || net; // stale-while-revalidate
  }));
});
