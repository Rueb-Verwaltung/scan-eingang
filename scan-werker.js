/* Büro – Scanner im Hintergrund: Kantensuche fürs Live-Bild und Aufbereitung ganzer Seiten, damit die Kamera flüssig bleibt.
   Alles auf dem Gerät und nur im Arbeitsspeicher. */
importScripts("kamera.js?v=10", "scan-rechnen.js?v=6", "scan-seite.js?v=5");
onmessage = async (e) => {
  const a = e.data;
  try {
    if (a.typ === "live") { const v = SCANRECHNEN.viereck(new Uint8ClampedArray(a.px), a.w, a.h, a.tipps); postMessage({ nr: a.nr, erg: v && { ecken: v.ecken.map(([x, y]) => [x / a.w, y / a.h]), sicher: v.sicher, flaeche: v.flaeche } }); return; }
    const erg = await SCANSEITE(a.auftrag); postMessage({ nr: a.nr, erg }, [erg.jpeg.buffer]);
  } catch (f) { postMessage({ nr: a.nr, fehler: String(f && f.message || f) }); }
};
