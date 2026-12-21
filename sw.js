/* BeatPad service worker: cache the app so it loads offline. Bump VERSION when you change files. */
const VERSION = 'beatpad-v5.0.1';
const FILES = ['./', './index.html', './css/style.css', './js/dsp.js', './js/codec.js', './js/store.js', './js/instruments.js', './js/app.js',
  './lib/lame.min.js', './lib/peerjs.min.js', './lib/qrcode.js', './remote.html', './js/remote.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION && !k.startsWith('bp-')).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // Freesound, CDN etc. go straight to the network
  // Network first, so updates you push to GitHub arrive straight away; the cache is the offline fallback.
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request, {ignoreSearch: true}).then(hit => hit || caches.match('./index.html'))));
});
