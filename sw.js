// PROJECT 30 service worker — generated. Caches the app shell only; never caches API calls or data.
const VERSION = 'p30-b0ea8b2da4';
const SHELL = [
  "./",
  "./assets/botanical/goals.png",
  "./assets/botanical/home.png",
  "./assets/botanical/menu.png",
  "./assets/botanical/purchase.png",
  "./assets/botanical/reflect.png",
  "./assets/botanical/retry.png",
  "./assets/botanical/success.png",
  "./assets/botanical/tasks.png",
  "./assets/botanical/thinking.png",
  "./config.js",
  "./css/app.css",
  "./fonts/OFL-Heebo.txt",
  "./fonts/heebo-he-400.woff2",
  "./fonts/heebo-he-500.woff2",
  "./fonts/heebo-he-600.woff2",
  "./fonts/heebo-he-700.woff2",
  "./fonts/heebo-la-400.woff2",
  "./fonts/heebo-la-500.woff2",
  "./fonts/heebo-la-600.woff2",
  "./fonts/heebo-la-700.woff2",
  "./icons/apple-touch-icon.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/logo.svg",
  "./index.html",
  "./js/app.js",
  "./js/core/dates.js",
  "./js/core/finance.js",
  "./js/core/health.js",
  "./js/core/importer.js",
  "./js/core/insights.js",
  "./js/core/knowledge.js",
  "./js/core/model.js",
  "./js/core/plan.js",
  "./js/core/rules.js",
  "./js/data/backup.js",
  "./js/data/crypto.js",
  "./js/data/db.js",
  "./js/data/store.js",
  "./js/data/sync.js",
  "./js/screens/career.js",
  "./js/screens/common.js",
  "./js/screens/dashboard.js",
  "./js/screens/explain.js",
  "./js/screens/finance.js",
  "./js/screens/goaldoc.js",
  "./js/screens/goals.js",
  "./js/screens/health.js",
  "./js/screens/home.js",
  "./js/screens/import.js",
  "./js/screens/index.js",
  "./js/screens/knowledge.js",
  "./js/screens/more.js",
  "./js/screens/plan.js",
  "./js/screens/quickadd.js",
  "./js/screens/review.js",
  "./js/screens/smart.js",
  "./js/screens/suggestions.js",
  "./js/screens/tasks.js",
  "./js/ui.js",
  "./manifest.webmanifest"
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('message', (e) => { if (e.data === 'skipWaiting') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return; // Supabase & everything external: network only
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request).catch(() => caches.match('./index.html'))));
});
