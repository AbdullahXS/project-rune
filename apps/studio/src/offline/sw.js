// Rune Studio service worker. The build replaces the three constants below.
// It holds the application itself and nothing else: API responses are never cached.
const VERSION = "__VERSION__";
const FILES = self.__FILES__;
/** Too large to fetch for everybody: kept from their first use on. */
const LATER = self.__LATER__;
const CACHE = `rune-app-${VERSION}`;
/** Google Fonts used by designs. Shared with the exporters; kept across app updates. */
const FONT_CACHE = "rune-fonts-v1";
const FONT_HOSTS = ["fonts.googleapis.com", "fonts.gstatic.com"];

async function font(url) {
  const cache = await caches.open(FONT_CACHE);
  const hit = await cache.match(url, { ignoreVary: true });
  if (hit) return hit;
  // A CORS request, so the status is readable and failures are never cached.
  const response = await fetch(url, { mode: "cors", credentials: "omit" });
  if (response.ok) await cache.put(url, response.clone());
  return response;
}

async function later(request, path) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(path);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok && response.status === 200) await cache.put(path, response.clone());
  return response;
}

self.addEventListener("install", (event) => {
  // No skipWaiting: an open editor keeps the version it started with.
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(FILES.map((url) => new Request(url, { cache: "reload" })))),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("rune-app-") && key !== CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (FONT_HOSTS.includes(url.hostname)) {
    event.respondWith(font(request.url));
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) return;
  // Extensions' page: only the server's copy, with the server's header. Never a cached shell.
  if (url.pathname === "/extension-frame.html") return;

  if (request.mode === "navigate") {
    // Network first, so an update is picked up; the cached shell only when offline.
    event.respondWith(
      fetch(request).catch(async () => (await caches.match("/index.html")) ?? Response.error()),
    );
  } else if (FILES.includes(url.pathname)) {
    event.respondWith(caches.match(url.pathname).then((hit) => hit ?? fetch(request)));
  } else if (LATER.includes(url.pathname)) {
    event.respondWith(later(request, url.pathname));
  }
});
