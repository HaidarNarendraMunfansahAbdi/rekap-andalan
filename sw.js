// Service Worker PWA Rekap Andalan: cache app shell untuk akses luring tanpa meng-cache request ke GAS.
'use strict';

const CACHE_NAME = 'rekap-andalan-shell-v13';
const APP_SHELL = [
  './',
  './index.html',
  './event.html',
  './dashboard.html',
  './juri.html',
  './livescore.html',
  './stopwatch.html',
  './manifest.json',
  './data/preset-paskaraksa.json',
  './data/golden-paskaraksa.json',
  './img/logo.png',
  './img/favicon.ico',
  './img/favicon-16.png',
  './img/favicon-32.png',
  './img/apple-touch-icon.png',
  './img/icon-192.png',
  './img/icon-512.png',
  './img/icon-maskable-512.png',
  './css/style.css',
  './js/config.js',
  './js/api.js',
  './js/db-sync.js',
  './js/auth.js',
  './js/landing.js',
  './js/event.js',
  './js/wilayah.js',
  './js/tab-overview.js',
  './js/tab-peserta.js',
  './js/tab-setting.js',
  './js/omr-scanner.js',
  './js/tab-rekap-nilai.js',
  './js/tab-rekap-juara.js',
  './js/livescore.js',
  './js/stopwatch.js'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.addAll(APP_SHELL);
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.filter(function (k) { return k !== CACHE_NAME; })
          .map(function (k) { return caches.delete(k); })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

function isGasHost(url) {
  return url.hostname === 'script.google.com' || url.hostname.indexOf('googleusercontent.com') !== -1;
}

self.addEventListener('fetch', function (event) {
  const req = event.request;
  // Jangan pernah meng-cache POST atau permintaan non-GET (termasuk mutasi ke GAS)
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (isGasHost(url)) return;
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).then(function (res) {
        if (res && res.status === 200 && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then(function (c) { c.put(req, copy); }).catch(function () {});
        }
        return res;
      }).catch(function () {
        return caches.match(req, { ignoreSearch: true }).then(function (cached) {
          return cached || caches.match('./index.html');
        });
      })
    );
    return;
  }

  // Aset statis same-origin: sajikan dari cache lebih dulu, perbarui di latar belakang
  event.respondWith(
    caches.match(req).then(function (cached) {
      const networkFetch = fetch(req).then(function (res) {
        if (res && res.status === 200 && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then(function (c) { c.put(req, copy); }).catch(function () {});
        }
        return res;
      }).catch(function () {
        return cached;
      });
      return cached || networkFetch;
    })
  );
});
