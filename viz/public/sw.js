const CACHE_FAMILY = `lua-internals-lab:${encodeURIComponent(new URL(self.registration.scope).pathname)}:`;
const CACHE = `${CACHE_FAMILY}__HASH__`;
const ASSETS = __ASSETS__;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys
        .filter((key) => key.startsWith(CACHE_FAMILY) && key !== CACHE)
        .map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    event.respondWith(
      caches.open(CACHE).then((cache) => fetch(request).then((response) => {
        if (response.ok) void cache.put(new URL("./index.html", self.registration.scope), response.clone());
        return response;
      }).catch(() => cache.match(new URL("./index.html", self.registration.scope), { ignoreVary: true }))),
    );
    return;
  }
  event.respondWith(
    caches.open(CACHE).then((cache) => cache.match(request, { ignoreVary: true }).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          void cache.put(request, copy);
        }
        return response;
      }).catch(() => {
        if (request.mode === "navigate")
          return cache.match(new URL("./index.html", self.registration.scope), { ignoreVary: true });
        throw new Error("Offline resource not cached");
      });
    })),
  );
});
