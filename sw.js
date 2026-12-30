// App-Dateien: siehe /sw-schnell.js.
// OneDrive-Inhalte und Anmeldung werden NIE zwischengespeichert (andere Herkunft).
const CACHE = "scan-eingang-v107";
importScripts("/sw-schnell.js");   // C196: sofort aus dem Speicher, Neues über ?v=
importScripts("/laden.js?v=1");   // C208: Video und Musik aus dem OneDrive in Teilstücken, nie zwischengespeichert
importScripts("teilen-sw.js");
const DATEIEN = ["./", "teilen-sw.js", "index.html", "app.css", "config.js", "speicher.js", "verbund.js", "steuer.js", "euer.js", "vertraege.js", "beleg.js", "belegwissen.js", "bestand.js", "regeln.js", "anzeige.js", "nachricht.js", "ordnerbaum.js", "ergaenzen.js", "entwurf.js", "lernen.js", "kamera.js", "scan-rechnen.js", "scan-seite.js", "scan-live.js", "scan-werker.js", "lesen-werker.js", "app.js", "fonts/barlow-400.woff2", "fonts/barlow-500.woff2", "fonts/barlow-600.woff2", "manifest.webmanifest", "icons/icon-192.png", "icons/logo.png"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(DATEIEN.map((d) => new Request(d, { cache: "reload" })))).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x.startsWith("scan-eingang-") && x !== CACHE).map((x) => caches.delete(x)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  if (RB_STROM.passt(e)) return RB_STROM.antworten(e);
  const url = new URL(e.request.url);
  if (TEILEN.passt(e.request)) { e.respondWith(TEILEN.annehmen(e.request)); return; }
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.includes("/vendor/ppocr/") && /\.(?:onnx|wasm|txt)$/.test(url.pathname)) return;   // Modelle hält lesen-werker.js in einem eigenen Speicher
  SCHNELL.antworten(e, CACHE);
});
