// App-Dateien immer zuerst frisch aus dem Netz, nur offline aus dem Cache.
// OneDrive-Inhalte und Anmeldung werden NIE zwischengespeichert (andere Herkunft).
const CACHE = "scan-eingang-v74";
importScripts("teilen-sw.js");
const DATEIEN = ["./", "teilen-sw.js", "index.html", "app.css", "config.js", "speicher.js", "verbund.js", "steuer.js", "euer.js", "vertraege.js", "beleg.js", "belegwissen.js", "regeln.js", "anzeige.js", "nachricht.js", "ordnerbaum.js", "entwurf.js", "lernen.js", "kamera.js", "scan-rechnen.js", "scan-seite.js", "scan-live.js", "scan-werker.js", "lesen-werker.js", "app.js", "fonts/barlow-400.woff2", "fonts/barlow-500.woff2", "fonts/barlow-600.woff2", "manifest.webmanifest", "icons/icon-192.png", "icons/logo.png"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(DATEIEN)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x.startsWith("scan-eingang-") && x !== CACHE).map((x) => caches.delete(x)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (TEILEN.passt(e.request)) { e.respondWith(TEILEN.annehmen(e.request)); return; }
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.includes("/vendor/ppocr/") && /\.(?:onnx|wasm|txt)$/.test(url.pathname)) return;   // Modelle hält lesen-werker.js in einem eigenen Speicher
  e.respondWith(fetch(e.request, { cache: "no-cache" }).then((res) => { const k = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, k)); return res; })
    .catch(() => caches.match(e.request, { ignoreSearch: true })));
});
