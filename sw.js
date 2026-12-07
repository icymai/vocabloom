// Offline support ("service worker").
// It keeps a copy of the app's files on the phone, so the app opens without internet.
// When there IS internet, it always fetches the newest files first, so updates arrive by themselves.
// Your words are not stored here: they live in the browser's localStorage.

const CACHE = "vocab-app-v2";
const SLOW_MS = 4000;
const APP_FILES = [
  "./",
  "./index.html",
  "./style.css",
  "./app.js",
  "./manifest.webmanifest",
  "./themes/sea.svg",
  "./themes/starry-day.svg",
  "./themes/starry-night.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/apple-touch-icon.png",
];
const FONT_HOSTS = ["fonts.googleapis.com", "fonts.gstatic.com"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(APP_FILES)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  // The app's own files: newest from the internet; the saved copy when offline or when the internet stalls
  if (url.origin === self.location.origin) {
    const savedCopy = () =>
      caches.match(request)
        .then((exact) => exact || caches.match(request, { ignoreSearch: true }))
        .then((saved) => saved || (request.mode === "navigate" ? caches.match("./index.html") : undefined));
    const fresh = fetch(request).then((response) => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(request, copy));
      }
      return response;
    });
    const tooSlow = new Promise((resolve) => setTimeout(resolve, SLOW_MS))
      .then(savedCopy)
      .then((saved) => saved || fresh);   // nothing saved yet: keep waiting for the internet
    event.respondWith(
      Promise.race([fresh, tooSlow]).catch(() => savedCopy().then((saved) => saved || Response.error()))
    );
    event.waitUntil(fresh.catch(() => {}));   // a late answer is still saved for next time
    return;
  }

  // Fonts: use the saved copy if there is one, and refresh it in the background
  if (FONT_HOSTS.includes(url.hostname)) {
    event.respondWith(
      caches.open(CACHE).then((cache) =>
        cache.match(request).then((saved) => {
          const fresh = fetch(request)
            .then((response) => {
              if (response.ok || response.type === "opaque") cache.put(request, response.clone());
              return response;
            })
            .catch(() => saved);
          return saved || fresh;
        })
      )
    );
  }
  // Anything else (dictionary, translation) goes straight to the internet
});
