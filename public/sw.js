// Ofie service worker: offline app shell and demo cities.
// - Static build files (/_next/static) and demo climate files: cache first.
// - Pages: network first, falling back to the cached copy.
// - Climate for other places (/api/climate): cache after the first fetch.
const VERSION = "ofie-v0.1.0";
const SHELL = ["/", "/compare", "/about", "/manifest.webmanifest", "/icon.svg"];
const DEMO = ["accra", "delhi", "nairobi", "dhaka", "oslo"].map((c) => `/climate/${c}.json`);

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches
      .open(VERSION)
      .then((c) => c.addAll([...SHELL, ...DEMO]))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const cacheFirst = url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/climate/") || url.pathname.startsWith("/api/climate");
  if (cacheFirst) {
    e.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(VERSION).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
    return;
  }
  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(url.pathname, copy));
          return res;
        })
        .catch(() => caches.match(url.pathname).then((hit) => hit || caches.match("/"))),
    );
  }
});
