/* Büro – ein Foto wird eine fertige Seite: Ecken → glatt → aufbereitet → gedreht → JPEG. Seite und Hintergrund-Prozess nutzen dasselbe. */
globalThis.SCANSEITE = async function ({ blob, ecken, hinweis, hilfe, modus = "digital", glatt = true, dreh = 0, retusche = glatt, hand = !!ecken }) {
  const K = globalThis.KAMERA, R = globalThis.SCANRECHNEN;
  let c = await K.bildLaden(blob); const W = c.width, H = c.height, px = c.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, W, H).data; c.width = c.height = 1;
  let sicher = true, q = ecken && ecken.map(([x, y]) => [x * W, y * H]);
  if (!q) { const f = R.eckenFoto(px, W, H, hinweis, hilfe); q = f.ecken; sicher = f.sicher; if (f.tisch) { R.tischWeg(px, W, H, f.tisch); glatt = false; } }
  const g = R.glaetten(px, W, H, q, { glatt, hand: hand || !!(hilfe && hilfe.hand) }), schaerfe = R.schaerfe(g.px, g.w, g.h);
  const weg = retusche ? K.retusche(g.px, g.w, g.h, Math.min(g.w, g.h) / 210) : { finger: 0, loecher: 0 };
  c = K.leinwand(g.w, g.h); c.getContext("2d").putImageData(new ImageData(g.px, g.w, g.h), 0, 0);
  c = K.verbessern(c, modus, weg.stellen); delete weg.stellen;
  if (dreh) { const quer = dreh % 180 !== 0, d = K.leinwand(quer ? c.height : c.width, quer ? c.width : c.height), x = d.getContext("2d"); x.translate(d.width / 2, d.height / 2); x.rotate(dreh * Math.PI / 180); x.drawImage(c, -c.width / 2, -c.height / 2); c = d; }
  const jpeg = await K.jpegVon(c, 0.88), w = c.width, h = c.height; c.width = c.height = 1;
  return { jpeg, w, h, ecken: q.map(([x, y]) => [x / W, y / H]), sicher, schaerfe, dpi: g.info.dpi, weg, geglaettet: g.info.bogen > 0 || g.info.wellen > 0.002 };
};
