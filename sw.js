// N42° Staff Portal service worker: makes the site installable and loads the app shell fast.
// Live data (Firebase, Google) always comes from the network.
const CACHE = "n42-shell-v21";
const SHELL = ["./", "index.html", "css/styles.css", "js/app.js", "js/store.js", "js/config.js", "js/calendar.js", "js/tour.js", "js/binder.js",
  "manifest.webmanifest", "assets/icons/icon-192.png", "assets/icons/icon-512.png"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return; // never touch Firebase/Google traffic
  // Network first so updates on GitHub show up right away; fall back to the cache when offline.
  e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; })
    .catch(() => caches.match(e.request).then((m) => m || caches.match("index.html"))));
});
