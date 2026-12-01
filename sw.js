// Mandate service worker: lets the game install and run offline.
// Bump VERSION whenever files change so phones pick up the new build.
const VERSION = "mandate-v101";
const SHELL = ["./", "index.html", "rules.js","bot.js", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "icons/apple-touch-icon.png"];

self.addEventListener("install", e => {
  // cache: "reload" skips the browser's HTTP cache (GitHub Pages lets it keep files 10 minutes), so a new
  // version never saves an old copy of the page
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== "fonts" && k !== "media").map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // Google Fonts: serve the saved copy, refresh it in the background
  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    e.respondWith(caches.open("fonts").then(async c => {
      const hit = await c.match(req);
      const net = fetch(req).then(r => { if (r.ok || r.type === "opaque") c.put(req, r.clone()); return r; }).catch(() => hit);
      return hit || net;
    }));
    return;
  }
  if (url.origin !== location.origin) return;
  // Music: the app fetches the whole file once; keep it in its own cache (kept across versions) so it plays offline
  if (url.pathname.includes("/music/")) {
    if (req.headers.has("range")) return;
    e.respondWith(caches.open("media").then(async c => (await c.match(req, { ignoreSearch: true })) ||
      fetch(req).then(r => { if (r.ok && r.status === 200) c.put(req, r.clone()); return r; })));
    return;
  }
  // The page itself: try the network first so updates arrive, fall back to the saved copy offline
  if (req.mode === "navigate") {
    e.respondWith(fetch(req.url, { cache: "no-cache", credentials: "same-origin" }).then(r => { if (r.ok) { const copy = r.clone(); caches.open(VERSION).then(c => c.put("index.html", copy)); } return r; })
      .catch(() => caches.match("index.html")));
    return;
  }
  // Code (rules.js, bot.js): network first, so it always matches the page; saved copy offline
  if (/\.js$/.test(url.pathname)) {
    e.respondWith(fetch(req, { cache: "no-cache" }).then(r => { if (r.ok) { const copy = r.clone(); caches.open(VERSION).then(c => c.put(req, copy)); } return r; })
      .catch(() => caches.match(req)));
    return;
  }
  // Everything else (icons, manifest): saved copy first
  e.respondWith(caches.match(req).then(hit => hit || fetch(req)));
});

// Turn notifications: show what the game server sends; a tap opens (or focuses) the game
self.addEventListener("push", e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) {}
  e.waitUntil(self.registration.showNotification(d.title || "Mandate", {
    body: d.body || "It's your turn.", tag: d.tag || "mandate", renotify: true,
    icon: "icons/icon-192.png", badge: "icons/icon-192.png", data: { url: d.url || "./" } }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "./";
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(cs => {
    for (const c of cs) if ("focus" in c) return (c.navigate ? c.navigate(url) : Promise.resolve(c)).then(w => (w || c).focus()).catch(() => c.focus());
    return self.clients.openWindow(url);
  }));
});
