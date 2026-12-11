importScripts('/offline-assets.js');
const cacheName = 'ledger-shell-mark2-' + self.SHELL_VERSION;
const shell = ['/index.html', '/manifest.json', '/expledge-statement-mark.svg', '/expledge-statement-180.png', '/expledge-statement-192.png', '/expledge-statement-512.png', ...self.SHELL_ASSETS.map(file => '/' + file)];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(shell)));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('ledger-shell-') && key !== cacheName).map(key => caches.delete(key)))));
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request).catch(() => caches.open(cacheName).then(cache => cache.match('/index.html'))));
  } else if (shell.includes(url.pathname)) {
    event.respondWith(caches.open(cacheName).then(async cache => await cache.match(url.pathname) || fetch(event.request)));
  }
});
