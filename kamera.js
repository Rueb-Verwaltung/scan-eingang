/* Büro – Kamera-Scan: Aufbereitung, Texterkennung, PDF (C98/C107)
   Foto aufnehmen → Blattkanten automatisch finden (von Hand verschiebbar) → gerade ziehen → Kontrast „Dokument“
   → Texterkennung auf dem Gerät (Tesseract, Deutsch, nichts geht an fremde Server) → PDF mit unsichtbarer Textebene
   → Originalfoto unverändert als letzte Seite → Upload in den Scan-Ordner. Danach greifen dieselben Regeln wie beim ScanSnap.
   Alles läuft im Browser; Bilder werden nirgends zwischengespeichert. */
(function () {
  const MAX_ARBEIT = 4096;    // längste Seite, mit der gerechnet wird (volle Handy-Auflösung)
  const AUS_BREITE = 2480;    // Breite der fertigen Seite (300 dpi bei A4, wie ein Scanner)
  const SUCH = 480;           // Bildgröße für die Kantensuche

  // Leinwand: auf der Seite <canvas>, im Hintergrund-Prozess (Worker) OffscreenCanvas
  const leinwand = (w, h) => { if (typeof document === "undefined") return new OffscreenCanvas(w, h); const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };

  /* ---------- Bild laden ---------- */
  async function bildLaden(datei) {
    let quelle;
    try { quelle = await createImageBitmap(datei, { imageOrientation: "from-image" }); }
    catch { quelle = await new Promise((ok, fehl) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fehl; i.src = URL.createObjectURL(datei); }); }
    const w = quelle.width, h = quelle.height, f = Math.min(1, MAX_ARBEIT / Math.max(w, h));
    const c = leinwand(Math.round(w * f), Math.round(h * f));
    c.getContext("2d").drawImage(quelle, 0, 0, c.width, c.height);
    quelle.close?.();
    return c;
  }

  /* ---------- Kanten finden: hellste große Fläche (Papier) → vier Ecken ---------- */
  function eckenFinden(canvas) {
    const f = SUCH / Math.max(canvas.width, canvas.height);
    const w = Math.max(8, Math.round(canvas.width * f)), h = Math.max(8, Math.round(canvas.height * f));
    const c = leinwand(w, h);
    const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(canvas, 0, 0, w, h);
    const px = g.getImageData(0, 0, w, h).data, n = w * h;
    const grau = new Float32Array(n);
    for (let i = 0; i < n; i++) { const r = px[i * 4], gg = px[i * 4 + 1], b = px[i * 4 + 2]; grau[i] = 0.299 * r + 0.587 * gg + 0.114 * b - 0.35 * (Math.max(r, gg, b) - Math.min(r, gg, b)); }
    // Otsu-Schwelle
    const hist = new Array(256).fill(0); for (const v of grau) hist[Math.max(0, Math.min(255, v | 0))]++;
    let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
    let sB = 0, wB = 0, best = 0, schwelle = 128;
    for (let i = 0; i < 256; i++) { wB += hist[i]; if (!wB) continue; const wF = n - wB; if (!wF) break; sB += i * hist[i];
      const mB = sB / wB, mF = (sum - sB) / wF, z = wB * wF * (mB - mF) ** 2; if (z > best) { best = z; schwelle = i; } }
    // größte zusammenhängende helle Fläche
    const marke = new Int32Array(n), stapel = new Int32Array(n);
    let groesste = 0, groesseMax = 0, nr = 0;
    for (let s = 0; s < n; s++) {
      if (marke[s] || grau[s] <= schwelle) continue;
      nr++; let sp = 0, groesse = 0; stapel[sp++] = s; marke[s] = nr;
      while (sp) { const p = stapel[--sp]; groesse++; const x = p % w, y = (p / w) | 0;
        for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1])
          if (q >= 0 && !marke[q] && grau[q] > schwelle) { marke[q] = nr; stapel[sp++] = q; } }
      if (groesse > groesseMax) { groesseMax = groesse; groesste = nr; }
    }
    const anteil = groesseMax / n;
    const rand = (r) => [[r, r], [1 - r, r], [1 - r, 1 - r], [r, 1 - r]].map(([x, y]) => [x * canvas.width, y * canvas.height]);
    if (anteil < 0.12 || anteil > 0.97) return { ecken: rand(0.04), sicher: false };
    // Ecken = Extrempunkte entlang der Diagonalen
    let tl = [0, 0, Infinity], tr = [0, 0, -Infinity], br = [0, 0, -Infinity], bl = [0, 0, Infinity];
    for (let p = 0; p < n; p++) { if (marke[p] !== groesste) continue; const x = p % w, y = (p / w) | 0;
      if (x + y < tl[2]) tl = [x, y, x + y]; if (x + y > br[2]) br = [x, y, x + y];
      if (x - y > tr[2]) tr = [x, y, x - y]; if (x - y < bl[2]) bl = [x, y, x - y]; }
    const ecken = [tl, tr, br, bl].map(([x, y]) => [(x + 0.5) / f, (y + 0.5) / f]);
    return { ecken, sicher: anteil > 0.2 };
  }

  /* ---------- Perspektive: Homographie Ziel-Rechteck → Viereck im Foto ---------- */
  function homographie(von, nach) {   // von/nach: je 4 Punkte; liefert 3x3 (h33 = 1)
    const A = [], b = [];
    for (let i = 0; i < 4; i++) { const [x, y] = von[i], [u, v] = nach[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v); }
    for (let c = 0; c < 8; c++) {   // Gauß mit Pivotsuche
      let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
      for (let r = 0; r < 8; r++) { if (r === c) continue; const k = A[r][c] / A[c][c]; for (let j = c; j < 8; j++) A[r][j] -= k * A[c][j]; b[r] -= k * b[c]; }
    }
    return b.map((v, i) => v / A[i][i]).concat(1);
  }
  const abst = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  function entzerren(canvas, ecken) {
    const breiteQ = Math.max(abst(ecken[0], ecken[1]), abst(ecken[3], ecken[2])), hoeheQ = Math.max(abst(ecken[0], ecken[3]), abst(ecken[1], ecken[2]));
    let verh = hoeheQ / breiteQ;
    // Schräg fotografiert wirkt ein Blatt gestaucht: alles zwischen 1,15 und 1,65 wird A4 hoch, 0,6–0,87 A4 quer
    if (verh > 1.15 && verh < 1.65) verh = Math.SQRT2; else if (verh > 0.6 && verh < 0.87) verh = 1 / Math.SQRT2;
    const W = Math.min(AUS_BREITE, Math.round(breiteQ * 1.15)) || AUS_BREITE, H = Math.round(W * verh);
    const Hm = homographie([[0, 0], [W, 0], [W, H], [0, H]], ecken);
    const sw = canvas.width, sh = canvas.height;
    const src = canvas.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, sw, sh).data;
    const aus = new ImageData(W, H), d = aus.data;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const z = Hm[6] * x + Hm[7] * y + 1, u = (Hm[0] * x + Hm[1] * y + Hm[2]) / z, v = (Hm[3] * x + Hm[4] * y + Hm[5]) / z;
      const x0 = Math.max(0, Math.min(sw - 2, u | 0)), y0 = Math.max(0, Math.min(sh - 2, v | 0)), fx = Math.min(1, Math.max(0, u - x0)), fy = Math.min(1, Math.max(0, v - y0));
      const i00 = (y0 * sw + x0) * 4, i10 = i00 + 4, i01 = i00 + sw * 4, i11 = i01 + 4, o = (y * W + x) * 4;
      for (let k = 0; k < 3; k++) d[o + k] = (src[i00 + k] * (1 - fx) + src[i10 + k] * fx) * (1 - fy) + (src[i01 + k] * (1 - fx) + src[i11 + k] * fx) * fy;
      d[o + 3] = 255;
    }
    const c = leinwand(W, H); c.getContext("2d").putImageData(aus, 0, 0);
    return c;
  }

  /* ---------- Aufbereitung: soll aussehen, als wäre das Dokument digital gekommen ----------
     1. Papierfarbe je Bildbereich schätzen und herausrechnen → Schatten, Falten, Lichtverlauf, Farbstich weg
     2. leicht schärfen  3. Tonkurve: Papier reinweiß, Schrift satt, Farben (Logo, Stempel, Unterschrift) bleiben
     4. Staubpunkte und Kantenreste entfernen  5. Schräglage gerade drehen
     Es wird nur Helligkeit und Farbe verändert, nie ein Zeichen ergänzt. modus: digital (Farbe, Standard) | dokument (S/W) */
  function papierkarte(d, W, H) {   // Papierfarbe (R, G, B) in Kacheln zu 8 Bildpunkten
    const F = 8, w = Math.ceil(W / F), h = Math.ceil(H / F), n = w * h, k = [0, 1, 2].map(() => new Float32Array(n)), hell = new Float32Array(n);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = ((y / F) | 0) * w + ((x / F) | 0), p = (y * W + x) * 4, l = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2]; if (l > hell[i]) { hell[i] = l; k[0][i] = d[p]; k[1][i] = d[p + 1]; k[2][i] = d[p + 2]; } }
    // hellste Kachel im Umkreis von 3: Schrift verschwindet, Papier bleibt
    const quer = new Int32Array(n), best = new Int32Array(n);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let b = y * w + x; for (let q = Math.max(0, x - 3); q <= Math.min(w - 1, x + 3); q++) if (hell[y * w + q] > hell[b]) b = y * w + q; quer[y * w + x] = b; }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let b = quer[y * w + x]; for (let q = Math.max(0, y - 3); q <= Math.min(h - 1, y + 3); q++) if (hell[quer[q * w + x]] > hell[b]) b = quer[q * w + x]; best[y * w + x] = b; }
    let K = k.map((q) => Float32Array.from(best, (b) => q[b])); const L = Float32Array.from(best, (b) => hell[b]);
    // Papier wächst nur über weiche Übergänge; ein harter Sprung ist eine gefüllte Fläche (Logo, Foto) oder ein harter Schatten
    const papier = new Uint8Array(n), st = []; const hoch = Array.from(L).sort((a, b) => a - b)[(n * 0.8) | 0]; for (let p = 0; p < n; p++) if (L[p] >= hoch) { papier[p] = 1; st.push(p); }
    const nachbarn = (p) => { const x = p % w, o = []; if (x) o.push(p - 1); if (x < w - 1) o.push(p + 1); if (p >= w) o.push(p - w); if (p < n - w) o.push(p + w); return o; };
    while (st.length) { const p = st.pop(); for (const q of nachbarn(p)) if (!papier[q] && L[q] > L[p] * 0.93) { papier[q] = 1; st.push(q); } }
    const ton = [0, 1, 2].map((c) => { const v = []; for (let p = 0; p < n; p += 3) if (papier[p]) v.push(K[c][p] / L[p]); v.sort((a, b) => a - b); return v[v.length >> 1] || 1; });
    const bekannt = new Uint8Array(n); for (let p = 0; p < n; p++) { if (papier[p]) { bekannt[p] = 1; continue; }   // harter Schatten: gleicher Farbton wie Papier, nicht zu dunkel
      const a = K.map((q, c) => q[p] / L[p] / ton[c]); if (Math.max(...a) - Math.min(...a) < 0.12 && L[p] > hoch * 0.42) bekannt[p] = 1; }
    // Lücken (Logo, Foto) von außen nach innen mit der Papierfarbe ringsum füllen, danach ausgleichen (sonst wird die Farbfläche fleckig)
    const luecke = []; for (let p = 0; p < n; p++) if (!bekannt[p]) luecke.push(p);
    let rand = []; for (let p = 0; p < n; p++) if (!bekannt[p] && nachbarn(p).some((q) => bekannt[q])) rand.push(p);
    while (rand.length) { const neu = [], werte = rand.map((p) => { const q = nachbarn(p).filter((z) => bekannt[z]); return K.map((e) => q.reduce((s, z) => s + e[z], 0) / q.length); });
      rand.forEach((p, i) => { K.forEach((e, c) => { e[p] = werte[i][c]; }); bekannt[p] = 1; }); for (const p of rand) for (const q of nachbarn(p)) if (!bekannt[q]) { bekannt[q] = 2; neu.push(q); } neu.forEach((q) => { bekannt[q] = 0; }); rand = neu; }
    if (luecke.length < n * 0.5) for (let lauf = 0; lauf < 120; lauf++) for (let i = 0; i < luecke.length; i++) { const p = luecke[lauf & 1 ? luecke.length - 1 - i : i], x = p % w, a = x ? p - 1 : p + 1, b = x < w - 1 ? p + 1 : p - 1, c = p >= w ? p - w : p + w, e = p < n - w ? p + w : p - w; for (const q of K) q[p] += 1.6 * ((q[a] + q[b] + q[c] + q[e]) / 4 - q[p]); }
    const glatt = (q) => { const o = new Float32Array(n); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0, z = 0; for (let b = Math.max(0, y - 2); b <= Math.min(h - 1, y + 2); b++) for (let a = Math.max(0, x - 2); a <= Math.min(w - 1, x + 2); a++) { s += q[b * w + a]; z++; } o[y * w + x] = s / z; } return o; };
    K = K.map((q) => glatt(glatt(q)));
    const fein = schattenkarte(d, W, H, ton, hoch), o = [0, 0, 0];
    return (x, y) => { const fx = Math.min(w - 1.001, Math.max(0, x / F - 0.5)), fy = Math.min(h - 1.001, Math.max(0, y / F - 0.5)), x0 = fx | 0, y0 = fy | 0, a = fx - x0, b = fy - y0, p = y0 * w + x0, r = x0 < w - 1 ? 1 : 0, u = y0 < h - 1 ? w : 0;
      for (let c = 0; c < 3; c++) { const q = K[c]; o[c] = Math.max(24, (q[p] * (1 - a) + q[p + r] * a) * (1 - b) + (q[p + u] * (1 - a) + q[p + u + r] * a) * b); } fein(x, y, o); return o; };
  }
  // Scharfer Schatten (Handy, Hand, Arm bei Licht von oben): Papierhelligkeit in Kacheln zu 4 Bildpunkten, die der Schattenkante genau folgt.
  // Schließen (erst aufhellen, dann gleich weit zurück) entfernt Schrift bis 32 Bildpunkte Strichstärke, lässt die Schattenkante aber an ihrem Platz.
  // Gilt nur, wo der Farbton dem Papier entspricht und es heller als Druckfarbe ist; Logos und Flächen behalten die grobe Karte.
  function schattenkarte(d, W, H, ton, hoch) {
    const F = 4, R = 4, w = Math.ceil(W / F), h = Math.ceil(H / F), n = w * h, L = new Float32Array(n), k = [0, 1, 2].map(() => new Float32Array(n));
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = ((y / F) | 0) * w + ((x / F) | 0), p = (y * W + x) * 4, l = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2]; if (l > L[i]) { L[i] = l; k[0][i] = d[p]; k[1][i] = d[p + 1]; k[2][i] = d[p + 2]; } }
    const zug = (q, vz) => { const lauf = (e, sx, sy) => { const o = new Float32Array(n); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let m = -1e9; for (let a = -R; a <= R; a++) { const X = x + a * sx, Y = y + a * sy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const v = e[Y * w + X] * vz; if (v > m) m = v; } o[y * w + x] = m * vz; } return o; }; return lauf(lauf(q, 1, 0), 0, 1); };
    const weich = (q) => { const o = new Float32Array(n); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0, z = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const X = x + a, Y = y + b; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; s += q[Y * w + X]; z++; } o[y * w + x] = s / z; } return o; };
    const K = k.map((q) => zug(zug(q, 1), -1)), G = new Float32Array(n);
    for (let p = 0; p < n; p++) { const l = 0.299 * K[0][p] + 0.587 * K[1][p] + 0.114 * K[2][p], a = K.map((q, c) => q[p] / (l || 1) / ton[c]); G[p] = l > hoch * 0.3 && Math.max(...a) - Math.min(...a) < 0.12 ? 1 : 0; }
    const A = K.map(weich), g = weich(zug(G, -1));   // Abstand zu Logos und Flächen
    return (x, y, o) => { const fx = Math.min(w - 1.001, Math.max(0, x / F - 0.375)), fy = Math.min(h - 1.001, Math.max(0, y / F - 0.375)), x0 = fx | 0, y0 = fy | 0, a = fx - x0, b = fy - y0, p = y0 * w + x0;
      const m = (q) => (q[p] * (1 - a) + q[p + 1] * a) * (1 - b) + (q[p + w] * (1 - a) + q[p + w + 1] * a) * b, v = m(g); if (v <= 0) return; for (let c = 0; c < 3; c++) o[c] = Math.max(24, o[c] * (1 - v) + m(A[c]) * v); };
  }
  /* ---------- Retusche: was nicht zum Dokument gehört ----------
     Finger: hautfarbene, runde Fläche, die vom Blattrand hereinragt. Lochung: mindestens zwei runde Löcher von 4–8 mm übereinander, 80 mm Abstand (DIN), nahe am Rand.
     Beides wird mit der Papierfarbe gefüllt. Bewusst eng gefasst: im Zweifel bleibt alles stehen. mm = Bildpunkte je Millimeter. */
  function retusche(px, W, H, mm) {
    const f = Math.max(1, Math.round(mm / 2.5)), w = (W / f) | 0, h = (H / f) | 0, m = mm / f, n = w * h, R = new Float32Array(n), G = new Float32Array(n), B = new Float32Array(n), erg = { finger: 0, loecher: 0 };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let a = 0, b = 0, c = 0, z = 0; for (let v = 0; v < f; v++) for (let u = 0; u < f; u++) { const p = ((y * f + v) * W + x * f + u) * 4; a += px[p]; b += px[p + 1]; c += px[p + 2]; z++; } const o = y * w + x; R[o] = a / z; G[o] = b / z; B[o] = c / z; }
    // Papierton: helles Viertel des Blatts
    const L = R.map((v, p) => 0.3 * v + 0.59 * G[p] + 0.11 * B[p]), hell = Float32Array.from(L).sort()[(n * 0.75) | 0], q = [0, 0, 0]; let z = 0; for (let p = 0; p < n; p += 3) if (L[p] > hell) { q[0] += R[p]; q[1] += G[p]; q[2] += B[p]; z++; }
    const pr = q[0] / z, pg = q[1] / z, pb = q[2] / z, fuellen = new Uint8Array(n);
    const flaechen = (M) => { const da = new Uint8Array(n), aus = []; for (let p0 = 0; p0 < n; p0++) { if (!M[p0] || da[p0]) continue; const t = [p0]; da[p0] = 1; let x0 = w, x1 = 0, y0 = h, y1 = 0; for (let i = 0; i < t.length; i++) { const p = t[i], x = p % w, y = (p / w) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; for (const s of [x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (s >= 0 && s < n && M[s] && !da[s]) { da[s] = 1; t.push(s); } } aus.push({ t, x0, x1, y0, y1 }); } return aus; };
    const dehnen = (M, r, an) => { const lauf = (E, sx, sy) => { const o = new Uint8Array(n); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = an ? 0 : 1; for (let k = -r; k <= r; k++) { const X = klemm(x + k * sx, 0, w - 1), Y = klemm(y + k * sy, 0, h - 1); if (!!E[Y * w + X] === an) { v = an ? 1 : 0; break; } } o[y * w + x] = v; } return o; }; return lauf(lauf(M, 1, 0), 0, 1); };
    // Finger
    let haut = new Uint8Array(n); for (let p = 0; p < n; p++) { const r = R[p] / pr, g = G[p] / pg, b = B[p] / pb, s = (r - b) / (r || 1); haut[p] = r > 0.2 && r < 1.25 && r > g * 1.06 && g > b * 0.98 && g > r * 0.45 && s > 0.14 && s < 0.68 ? 1 : 0; }
    const r1 = Math.max(1, Math.round(1.2 * m)); haut = dehnen(dehnen(dehnen(haut, 1, true), 1 + r1, false), r1, true);
    for (const a of flaechen(haut)) {
      const mmF = a.t.length / m / m, rand = 1.5 * m, seiten = [[a.x0 <= rand, (p) => p % w], [a.x1 >= w - 1 - rand, (p) => w - 1 - p % w], [a.y0 <= rand, (p) => (p / w) | 0], [a.y1 >= h - 1 - rand, (p) => h - 1 - ((p / w) | 0)]].filter((s) => s[0]);
      if (!seiten.length || mmF < 50 || mmF > 2600) continue;
      const quer = seiten[0][1] === undefined ? 0 : seiten.map(([, tief]) => { const breite = new Map(); let t = 0; for (const p of a.t) { const d = tief(p); breite.set(d, (breite.get(d) || 0) + 1); if (d > t) t = d; } const am = (k) => breite.get(Math.round(k)) || 0; return { t: t / m, fuss: Math.max(am(rand), am(t * 0.35)) / m, spitze: am(t * 0.93) / m, mitte: am(t * 0.5) / m }; }).sort((p, s) => s.t - p.t)[0];
      const kasten = (a.x1 - a.x0 + 1) * (a.y1 - a.y0 + 1);
      if (quer.t < 5 || quer.t > 70 || quer.fuss < 6 || quer.fuss > 40 || quer.spitze > 0.8 * Math.max(quer.fuss, quer.mitte) || a.t.length > 0.95 * kasten) continue;   // Balken und Farbflächen im Briefkopf sind eckig und bleiben
      const M = new Uint8Array(n); for (const p of a.t) M[p] = 1; const D = dehnen(M, Math.max(2, Math.round(1.6 * m)), true); for (let p = 0; p < n; p++) if (D[p]) fuellen[p] = 1; erg.finger++; (erg.stellen ||= []).push([a.x0 / w, a.y0 / h, a.x1 / w, a.y1 / h]);
    }
    // Lochung: Umgebung hell, Inneres deutlich anders als Papier
    const anders = new Uint8Array(n); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { if (x > 24 * m && x < w - 24 * m) continue; const p = y * w + x, l = L[p] / hell, c = Math.max(R[p] / pr, G[p] / pg, B[p] / pb) - Math.min(R[p] / pr, G[p] / pg, B[p] / pb); anders[p] = l < 0.72 || c > 0.2 ? 1 : 0; }
    const rund = flaechen(anders).filter((a) => { const b = (a.x1 - a.x0 + 1) / m, d = (a.y1 - a.y0 + 1) / m, voll = a.t.length / m / m / (b * d); return b > 3.8 && b < 8.5 && d > 3.8 && d < 8.5 && b / d > 0.78 && b / d < 1.28 && voll > 0.68 && voll < 0.9; }).map((a) => ({ a, x: (a.x0 + a.x1) / 2 / m, y: (a.y0 + a.y1) / 2 / m }));
    const treffer = rund.filter((l) => { const s = Math.min(l.x, w / m - l.x); return s > 6 && s < 20 && rund.some((k) => { const d = Math.abs(k.y - l.y); return k !== l && Math.abs(k.x - l.x) < 4 && d > 73 && d < 87; }); });
    for (const l of treffer) { const r = Math.ceil(1.1 * m); for (let y = Math.max(0, l.a.y0 - r); y <= Math.min(h - 1, l.a.y1 + r); y++) for (let x = Math.max(0, l.a.x0 - r); x <= Math.min(w - 1, l.a.x1 + r); x++) if (((x / m - l.x) / ((l.a.x1 - l.a.x0) / 2 / m + 1)) ** 2 + ((y / m - l.y) / ((l.a.y1 - l.a.y0) / 2 / m + 1)) ** 2 <= 1) fuellen[y * w + x] = 1; erg.loecher++; }
    if (erg.finger || erg.loecher) {   // je Zeile mit dem hellen Papier daneben füllen, damit der Schattenausgleich danach stimmt
      for (let y = 0; y < h; y++) { let von = -1; for (let x = 0; x <= w; x++) { const an = x < w && fuellen[y * w + x]; if (an && von < 0) von = x; if (!an && von >= 0) {
        const farbe = (a, b) => { let best = -1; for (let k = Math.max(0, a); k < Math.min(w, b); k++) { const p = y * w + k; if (!fuellen[p] && (best < 0 || L[p] > L[best])) best = p; } return best < 0 ? null : [R[best], G[best], B[best]]; }, li = farbe(von - Math.round(6 * m), von), re = farbe(x, x + Math.round(6 * m)), A = li || re || [pr, pg, pb], Z = re || li || [pr, pg, pb];
        for (let k = von; k < x; k++) { const t = (k - von + 0.5) / (x - von), c = A.map((v, i) => v * (1 - t) + Z[i] * t); for (let v = 0; v < f; v++) for (let u = 0; u < f; u++) { const p = ((y * f + v) * W + k * f + u) * 4; px[p] = c[0]; px[p + 1] = c[1]; px[p + 2] = c[2]; } } von = -1; } } }
    }
    erg.knicke = knicke(px, W, H, mm);
    return erg;
  }
  /* Knicke (Brieffalten): dünne graue Linie, die von Blattrand zu Blattrand läuft; gedruckte Linien und Zeilen enden vorher.
     Es wird nur die Abdunklung des Knicks herausgerechnet (Median entlang der Linie), Schrift darauf bleibt stehen. */
  function knicke(px, W, H, mm) {
    let zahl = 0;
    for (const quer of [false, true]) {
      const A = quer ? H : W, Q = quer ? W : H, f = Math.max(1, Math.round(mm / 3)), a = (A / f) | 0, q = (Q / f) | 0, m = mm / f, L = new Float32Array(a * q), ort = quer ? (x, y) => (x * W + y) * 4 : (x, y) => (y * W + x) * 4;
      for (let y = 0; y < q; y++) for (let x = 0; x < a; x++) { let s = 0, z = 0; for (let v = 0; v < f; v++) for (let u = 0; u < f; u += 2) { const p = ort(x * f + u, y * f + v); s += px[p] * 0.3 + px[p + 1] * 0.59 + px[p + 2] * 0.11; z++; } L[y * a + x] = s / z; }
      const d1 = Math.max(2, Math.round(1.4 * m)), K = new Float32Array(a * q);   // wie viel dunkler als beide Seiten daneben
      for (let y = d1; y < q - d1; y++) for (let x = 0; x < a; x++) { const p = y * a + x, o = Math.min(L[p - d1 * a], L[p + d1 * a]); const v = 1 - L[p] / (o || 1); K[p] = v > 0.62 ? 0.02 : klemm(v, 0, 0.12); }   // sehr dunkel ist Schrift, kein Knick
      const r0 = Math.round(4 * m);
      for (let nr = 0; nr < 5; nr++) {
        const D = new Float32Array(a * q), Z = new Int8Array(a * q); for (let x = 0; x < a; x++) for (let y = r0; y < q - r0; y++) { let b = -1e9, z = 0; if (!x) b = 0; else for (let d = -1; d <= 1; d++) { const v = D[(y + d) * a + x - 1] - (d ? 0.012 : 0); if (v > b) { b = v; z = d; } } D[y * a + x] = b + K[y * a + x]; Z[y * a + x] = z; }
        let y = r0; for (let k = r0; k < q - r0; k++) if (D[k * a + a - 1] > D[y * a + a - 1]) y = k;
        const weg = new Int32Array(a); for (let x = a - 1; x >= 0; x--) { weg[x] = y; y = klemm(y + Z[y * a + x], r0, q - r0 - 1); }
        // Der Knick ist nach dem Glätten fast gerade: robuste Kurve durch den Pfad, damit er nicht an Textzeilen daneben hängen bleibt
        const kurve = () => { const g = 5, bas = (x) => { const u = 2 * x / (a - 1) - 1; return [1, u, u * u, u ** 3, u ** 4].slice(0, g); }; let k = [q / 2, 0, 0, 0, 0], ge = Float32Array.from(weg, (y2, x) => 0.01 + Math.max(K[y2 * a + x], 0) * (x < 0.09 * a || x > 0.91 * a ? 3 : 1));
          const g0 = ge.slice(); for (let it = 0; it < 14; it++) { const M = Array.from({ length: g }, () => new Array(g + 1).fill(0)); for (let x = 0; x < a; x++) { const p = bas(x); for (let i = 0; i < g; i++) { for (let j = 0; j < g; j++) M[i][j] += ge[x] * p[i] * p[j]; M[i][g] += ge[x] * p[i] * weg[x]; } } for (let i = 1; i < g; i++) M[i][i] += a * 1e-5 * i * i;
            for (let c = 0; c < g; c++) { let p = c; for (let i = c + 1; i < g; i++) if (Math.abs(M[i][c]) > Math.abs(M[p][c])) p = i; [M[c], M[p]] = [M[p], M[c]]; for (let i = 0; i < g; i++) if (i !== c) { const v = M[i][c] / (M[c][c] || 1e-9); for (let j = c; j <= g; j++) M[i][j] -= v * M[c][j]; } } k = M.map((z, i) => z[g] / (z[i] || 1e-9));
            const s = Math.max(0.7, 1.5 * m * (1 - it / 10)); for (let x = 0; x < a; x++) { const u = (weg[x] - bas(x).reduce((v, b, i) => v + b * k[i], 0)) / s; ge[x] = g0[x] / (1 + u * u) ** 2; } }
          return (x) => bas(x).reduce((v, b, i) => v + b * k[i], 0); }, kf = kurve(); const eng = Math.max(1, Math.round(0.6 * m));
        for (let x = 0; x < a; x++) { const y2 = kf(x); if (Math.abs(weg[x] - y2) > eng) weg[x] = klemm(Math.round(y2), r0, q - r0 - 1); }
        const da = (x) => { let v = 0; for (let d = -1; d <= 1; d++) v = Math.max(v, K[(weg[x] + d) * a + x]); return v > 0.035 ? 1 : 0; }, anteil = (von, bis) => { let s = 0; for (let x = von; x < bis; x++) s += da(x); return s / (bis - von); }, e = Math.round(0.8 * m), rand = Math.round(6 * m);
        if (anteil(e, a - e) < 0.8 || anteil(e, e + rand) < 0.75 || anteil(a - e - rand, a - e) < 0.75) break;
        const tiefst = (von, bis) => { let s = 0; for (let x = von; x < bis; x++) { let lo = 1e9, hi = 1; for (let d = -r0 + 1; d < r0; d++) { const v = L[(weg[x] + d) * a + x]; if (v < lo) lo = v; if (v > hi) hi = v; } if (lo < 0.4 * hi) s++; } return s / (bis - von); }, gedruckt = tiefst(e, e + rand) > 0.5 || tiefst(a - e - rand, a - e) > 0.5;   // am freien Rand so dunkel wie Druckfarbe: Linie gehört zum Dokument
        for (let x = 0; x < a; x++) for (let d = -d1 - 1; d <= d1 + 1; d++) K[(weg[x] + d) * a + x] = 0;
        if (gedruckt) continue;
        // fein: Lage je Abschnitt, dann Abdunklung je Abstand zur Linie
        const R = Math.round(2.2 * mm), B = Math.round(4 * mm), nb = Math.ceil(A / B), lum = (x, y2) => { const p = ort(klemm(x | 0, 0, A - 1), klemm(y2 | 0, 0, Q - 1)); return px[p] * 0.3 + px[p + 1] * 0.59 + px[p + 2] * 0.11; }, med = (l) => l.sort((u, v) => u - v)[l.length >> 1];
        const grob = (x) => { const v = klemm(x / f - 0.5, 0, a - 1.001), i = v | 0; return (weg[i] + (weg[i + 1] - weg[i]) * (v - i) + 0.5) * f; }, papier = (x) => { const g2 = grob(x), v = []; for (let d = R; d <= 2 * R; d += 3) v.push(lum(x, g2 - d), lum(x, g2 + d)); v.sort((u, w2) => u - w2); return v[(v.length * 0.8) | 0] || 1; };
        const profil = (von, bis, lage) => { const xs = []; for (let x = Math.max(0, von); x < Math.min(A, bis); x += Math.max(2, Math.round((bis - von) / 90))) xs.push([x, papier(x), lage(x)]); const o = []; for (let d = -R; d <= R; d++) o.push(med(xs.map(([x, p, l]) => lum(x, l + d) / p))); return o; };
        const lagen = []; for (let b = 0; b < nb; b++) { const P = profil((b - 2) * B, (b + 3) * B, grob); let s = 0, z = 1e-6; const tief = Math.min(...P.slice(Math.round(R - 0.9 * mm), Math.round(R + 0.9 * mm) + 1)); P.forEach((v, i) => { if (Math.abs(i - R) > 0.9 * mm) return; const g2 = Math.max(0, 1 - v - (1 - tief) * 0.5); s += g2 * (i - R); z += g2; }); lagen.push(s / z); }
        const glatt = lagen.map((_, i) => med([lagen[i - 3], lagen[i - 2], lagen[i - 1], lagen[i], lagen[i + 1], lagen[i + 2], lagen[i + 3]].filter((v) => v !== undefined))), lage = (x) => { const v = klemm(x / B - 0.5, 0, nb - 1.001), i = v | 0, j = Math.min(nb - 1, i + 1); return grob(x) + glatt[i] + (glatt[j] - glatt[i]) * (v - i); };
        const ganz = profil(0, A, lage); if (Math.min(...ganz) < 0.3 || Math.min(...ganz) > 0.97) continue;   // tiefschwarz über die ganze Breite: gedruckt, bleibt
        const T = []; for (let b = 0; b < nb; b++) T.push(profil((b - 2.5) * B, (b + 3.5) * B, lage).map((v, i) => klemm(0.7 * v + 0.3 * ganz[i], 0.3, 1)));
        // Rest für zitternde Stellen: im schmalen Band graue Bildpunkte, die waagrecht zusammenhängen (Knick), nicht aber Schrift und ihre Kanten
        const BR = Math.round(1.1 * mm), nr2 = 2 * BR + 1, V = new Float32Array(A * nr2), oben = new Int32Array(A), blatt = new Float32Array(A), dunkel = 0.72 * Math.min(...ganz), rein = new Uint8Array(A * nr2);
        for (let x = 0; x < A; x++) { oben[x] = Math.round(lage(x)) - BR; blatt[x] = x % 8 ? blatt[x - 1] : papier(x); for (let k = 0; k < nr2; k++) V[x * nr2 + k] = lum(x, oben[x] + k) / blatt[x]; }
        const hw = Math.round(1.3 * mm); for (let k = 0; k < nr2; k++) for (let x = 0; x < A; x++) { const v = V[x * nr2 + k]; if (v < dunkel || v > 0.985) continue; let grau = 0, z = 0; for (let u = Math.max(0, x - hw); u <= Math.min(A - 1, x + hw); u += 2) { z++; const s = k + oben[x] - oben[u]; for (let d = -2; d <= 2; d++) { const e2 = klemm(s + d, 0, nr2 - 1); if (V[u * nr2 + e2] < 0.93) { grau++; break; } } } if (grau < 0.75 * z) continue;
          let schrift = false; for (let u = Math.max(0, x - 2); u <= Math.min(A - 1, x + 2) && !schrift; u++) for (let d = -2; d <= 2; d++) if (V[u * nr2 + klemm(k + d, 0, nr2 - 1)] < dunkel) { schrift = true; break; } if (!schrift) rein[x * nr2 + k] = 1; }
        for (let x = 0; x < A; x++) { const l = lage(x), v = klemm(x / B - 0.5, 0, nb - 1.001), i = v | 0, j = Math.min(nb - 1, i + 1), t = v - i, y0 = Math.ceil(l - R + 1), y1 = Math.floor(l + R - 1);
          for (let y2 = Math.max(0, y0); y2 <= Math.min(Q - 1, y1); y2++) { const o = y2 - l + R, k = o | 0, g2 = o - k, w = (T[i][k] * (1 - g2) + T[i][k + 1] * g2) * (1 - t) + (T[j][k] * (1 - g2) + T[j][k + 1] * g2) * t, p = ort(x, y2); const kr = y2 - oben[x], w3 = kr >= 0 && kr < nr2 && rein[x * nr2 + kr] ? Math.min(w, V[x * nr2 + kr]) : w; if (w3 < 0.995) for (let c = 0; c < 3; c++) px[p + c] = Math.min(255, px[p + c] / w3); } }
        zahl++;
      }
    }
    return zahl;
  }
  const klemm = (v, a, b) => Math.min(b, Math.max(a, v));

  function verbessern(canvas, modus, stellen) {   // stellen: wo die Retusche einen Finger entfernt hat (0…1)
    const W = canvas.width, H = canvas.height, g = canvas.getContext("2d", { willReadFrequently: true }), bild = g.getImageData(0, 0, W, H), d = bild.data, n = W * H, bg = papierkarte(d, W, H);
    const N = new Float32Array(n), C = new Float32Array(n);   // N: Helligkeit (1 = Papier), C: Farbigkeit
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const p = y * W + x, i = p * 4, b = bg(x, y), R = Math.min(1.15, d[i] / b[0]), G = Math.min(1.15, d[i + 1] / b[1]), B = Math.min(1.15, d[i + 2] / b[2]);
      N[p] = 0.299 * R + 0.587 * G + 0.114 * B; C[p] = Math.max(R, G, B) - Math.min(R, G, B); d[i] = Math.min(255, R * 222); d[i + 1] = Math.min(255, G * 222); d[i + 2] = Math.min(255, B * 222); }
    // Wenig Licht: Bildrauschen auf dem Papier messen und vor dem Schärfen glätten, Schriftkanten bleiben
    let zN = 0, sN = 0; for (let y = 2; y < H - 2; y += 5) for (let x = 2; x < W - 2; x += 5) { const p = y * W + x; if (N[p] < 0.75) continue; zN++; sN += Math.abs(N[p] - (N[p - 1] + N[p + 1] + N[p - W] + N[p + W]) / 4); }
    const koernig = zN && sN / zN > 0.022;
    if (koernig) for (let lauf = 0; lauf < 2; lauf++) { const A = N.slice(); for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const p = y * W + x, a = A[p]; let s = a, z = 1; for (const q of [p - 1, p + 1, p - W, p + W, p - W - 1, p - W + 1, p + W - 1, p + W + 1]) if (Math.abs(A[q] - a) < 0.24) { s += A[q]; z++; } N[p] = s / z; } }
    const WEISS = koernig ? 0.76 : modus === "digital" ? 0.8 : 0.84, SCHWARZ = modus === "digital" ? 0.34 : 0.32, farbig = modus === "digital";
    const T = new Uint8ClampedArray(n), S = new Float32Array(n);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const p = y * W + x; let s = N[p];
      if (x && y && x < W - 1 && y < H - 1) s += 0.7 * (s - (N[p - 1] + N[p + 1] + N[p - W] + N[p + W] + N[p - W - 1] + N[p - W + 1] + N[p + W - 1] + N[p + W + 1] + s) / 9);   // Schärfen
      S[p] = s; const v = (s - SCHWARZ) / (WEISS - SCHWARZ); T[p] = v >= 1 ? 255 : v <= 0 ? 0 : Math.pow(v, 1.35) * 255; }
    feinschrift(N, S, T, W, H, stellen);
    // Farbe über 3×3 gemittelt entscheiden: Farbsäume an schwarzer Schrift zählen nicht
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const p = y * W + x, i = p * 4; let a = 0;
      if (farbig && C[p] > 0.1 && x && y && x < W - 1 && y < H - 1) { const c = (C[p] + C[p - 1] + C[p + 1] + C[p - W] + C[p + W]) / 5; a = Math.min(1, Math.max(0, (c - 0.13) / 0.12)); }
      for (let c = 0; c < 3; c++) { let f = 0; if (a) { const v = d[i + c] / 222; f = v > 0.93 ? 255 : Math.pow(Math.max(0, (v - 0.04) / 0.89), 1.15) * 255; } d[i + c] = T[p] * (1 - a) + f * a; } }
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const p = y * W + x; if (d[p * 4 + 1] > 170) continue;   // Staub: einzelne dunkle Punkte
      let nb = 0; for (const q of [p - 1, p + 1, p - W, p + W, p - W - 1, p - W + 1, p + W - 1, p + W + 1]) if (d[q * 4 + 1] < 205) nb++; if (nb <= 1) d[p * 4] = d[p * 4 + 1] = d[p * 4 + 2] = 255; }
    randreste(d, W, H);
    const r = Math.round(W * 0.006); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { if (y >= r && y < H - r && x === r) x = W - r; const i = (y * W + x) * 4; d[i] = d[i + 1] = d[i + 2] = 255; }
    g.putImageData(bild, 0, 0);
    return begradigen(canvas);
  }
  // Feine Schrift (C217): dünne Striche verschwimmen im Foto mit dem Papier und wären nach der festen Tonkurve blass oder weg.
  // Deshalb örtlich messen: wie dunkel ist der dunkelste Strich im Umkreis von 1 mm gegen das Papier daneben? Daran richtet sich, was satt wird.
  // Nur Striche schmaler als etwa 2,5 mm; Flächen, Schatten und Rauschen heben sich so nicht ab. Es wird nie etwas heller.
  function feinschrift(N, S, T, W, H, stellen = []) {
    const F = 4, w = Math.ceil(W / F), h = Math.ceil(H / F), n = w * h, mm = Math.min(W, H) / 210 / F, hell = new Float32Array(n), tief = new Float32Array(n).fill(9);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const p = y * W + x, i = ((y / F) | 0) * w + ((x / F) | 0); if (N[p] > hell[i]) hell[i] = N[p]; if (S[p] < tief[i]) tief[i] = S[p]; }
    const zug = (q, r, vz) => { const lauf = (e, sx, sy) => { const o = new Float32Array(n); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let m = -1e9; for (let a = -r; a <= r; a++) { const X = x + a * sx, Y = y + a * sy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const v = e[Y * w + X] * vz; if (v > m) m = v; } o[y * w + x] = m * vz; } return o; }; return lauf(lauf(q, 1, 0), 0, 1); };
    const weich = (q) => { const o = new Float32Array(n); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0, z = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const X = x + a, Y = y + b; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; s += q[Y * w + X]; z++; } o[y * w + x] = s / z; } return o; };
    const r = Math.max(1, Math.round(1.25 * mm)), P = weich(zug(zug(hell, r, 1), r, -1)), M = weich(zug(P.map((v, i) => v - tief[i]), Math.max(1, Math.round(mm)), 1));
    // Bildrauschen je Feld von 64 Bildpunkten (dunkle Lagen rauschen stärker): so tief schwankt das leere Papier selbst. Was darunter liegt, ist kein Strich
    const E = 16, ew = Math.ceil(w / E), eh = Math.ceil(h / E), R0 = new Float32Array(ew * eh);
    for (let v = 0; v < eh; v++) for (let u = 0; u < ew; u++) { const l = []; for (let y = v * E; y < Math.min(h, (v + 1) * E); y++) for (let x = u * E; x < Math.min(w, (u + 1) * E); x++) l.push(P[y * w + x] - tief[y * w + x]); l.sort((a, b) => a - b); R0[v * ew + u] = l[(l.length * 0.4) | 0]; }
    const ab = new Float32Array(n); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const u = (x / E) | 0, v = (y / E) | 0, l = []; for (let b = Math.max(0, v - 1); b <= Math.min(eh - 1, v + 1); b++) for (let a = Math.max(0, u - 1); a <= Math.min(ew - 1, u + 1); a++) l.push(R0[b * ew + a]); l.sort((a, b) => a - b); ab[y * w + x] = klemm(3.2 * l[l.length >> 2], 0.1, 0.3); }
    // Falten nicht mit verstärken: eine Linie, die links und rechts bis in den freien Blattrand läuft, ist ein Knick (Gedrucktes endet vorher)
    const falte = new Float32Array(n).fill(1);
    for (const [x0, y0, x1, y1] of stellen) for (let y = Math.max(0, Math.floor(y0 * h - 5 * mm)); y < Math.min(h, y1 * h + 5 * mm); y++) for (let x = Math.max(0, Math.floor(x0 * w - 5 * mm)); x < Math.min(w, x1 * w + 5 * mm); x++) falte[y * w + x] = 0;   // Schattenreste um einen entfernten Finger ebenso wenig
    for (const quer of [false, true]) { const A = quer ? h : w, Q = quer ? w : h, ort = quer ? (a, q) => a * w + q : (a, q) => q * w + a, da = (a, q) => { for (let d = -1; d <= 1; d++) { if (q + d < 0 || q + d >= Q) continue; const i = ort(a, q + d); if (P[i] - tief[i] > 0.05) return 1; } return 0; };
      const streifen = (von, bis) => { const o = []; for (let q = 0; q < Q; q++) { let s = 0; for (let a = von; a < bis; a++) s += da(a, q); if (s >= 0.7 * (bis - von)) o.push(q); } return o; }, e0 = Math.ceil(A * 0.009), e1 = Math.round(A * 0.04), li = streifen(e0, e1), re = streifen(A - e1, A - e0), breit = Math.round(1.6 * mm);
      if (li.length > Q * 0.15 || re.length > Q * 0.15) continue;
      for (const l of li) for (const r2 of re) { if (Math.abs(l - r2) > A * 0.02) continue; let s = 0; for (let a = e0; a < A - e0; a++) { const q = Math.round(l + (r2 - l) * a / A); s += da(a, q) || da(a, q - 2) || da(a, q + 2); } if (s < 0.6 * (A - 2 * e0)) continue;
        for (let a = 0; a < A; a++) for (let d = -breit; d <= breit; d++) { const q = Math.round(l + (r2 - l) * a / A) + d; if (q >= 0 && q < Q) falte[ort(a, q)] = 0; } } }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const p = y * W + x; if (!T[p]) continue;
      const fx = Math.min(w - 1.001, Math.max(0, x / F - 0.375)), fy = Math.min(h - 1.001, Math.max(0, y / F - 0.375)), x0 = fx | 0, y0 = fy | 0, a = fx - x0, b = fy - y0, i = y0 * w + x0, an = (q) => (q[i] * (1 - a) + q[i + 1] * a) * (1 - b) + (q[i + w] * (1 - a) + q[i + w + 1] * a) * b;
      const m = an(M), g = ab[i]; if (m <= g || !falte[i]) continue; const papier = an(P); if (papier < 0.7) continue;
      const t = klemm(((papier - S[p]) / m - 0.32) / 0.45, 0, 1), v = 255 * (1 - Math.min(1, (m - g) / (0.6 * g)) * Math.min(1, (papier - 0.7) / 0.1) * t); if (v < T[p]) T[p] = v; }
  }
  // Tischkante, Blattschatten: was am Bildrand beginnt und im schmalen Randstreifen bleibt, wird weiß. Reicht es weiter hinein (Balken, Bild), bleibt es.
  function randreste(d, W, H) {
    const tief = Math.round(W * 0.035), start = Math.round(W * 0.008), n = W * H, m = new Uint8Array(n), dunkel = (p) => d[p * 4] < 236 || d[p * 4 + 1] < 236 || d[p * 4 + 2] < 236;
    const nah = (x, y) => Math.min(x, y, W - 1 - x, H - 1 - y), seiten = [[nah], [nah], [nah], [nah]];   // Abstand zum nächsten Rand: Reste dürfen auch um die Ecke laufen
    seiten.forEach(([abstand], s) => { const L = s < 2 ? W : H, pos = (a, t) => s === 0 ? t * W + a : s === 1 ? (H - 1 - t) * W + a : s === 2 ? a * W + t : a * W + W - 1 - t;
      for (let a = 0; a < L; a++) for (let t = 0; t <= start; t++) { const p0 = pos(a, t); if (m[p0] || !dunkel(p0)) continue;
        const st = [p0], teil = []; let bleibt = false; m[p0] = 1;
        while (st.length) { const p = st.pop(), x = p % W, y = (p / W) | 0; teil.push(p); if (abstand(x, y) > tief) { bleibt = true; continue; }
          for (const q of [x ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y ? p - W : -1, y < H - 1 ? p + W : -1]) if (q >= 0 && !m[q] && dunkel(q)) { m[q] = 1; st.push(q); } }
        if (!bleibt) for (const p of teil) d[p * 4] = d[p * 4 + 1] = d[p * 4 + 2] = 255; } });
  }
  // Schräglage aus den Textzeilen bestimmen (Projektionsprofil, ±4°) und gerade drehen
  function schraeglage(canvas) {
    const f = Math.min(1, 900 / canvas.width), w = Math.round(canvas.width * f), h = Math.round(canvas.height * f);
    const c = leinwand(w, h); const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(canvas, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h).data, px = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4] < 140) px.push(x - w / 2, y - h / 2);
    if (px.length < 200) return 0;
    let best = 0, bestWert = -1;
    for (let a = -4; a <= 4.001; a += 0.1) {
      const s = Math.sin(a * Math.PI / 180), co = Math.cos(a * Math.PI / 180), bins = new Float32Array(h * 2);
      for (let i = 0; i < px.length; i += 2) { const b = Math.round(px[i + 1] * co - px[i] * s + h); if (b >= 0 && b < bins.length) bins[b]++; }
      let wert = 0; for (let i = 1; i < bins.length; i++) wert += (bins[i] - bins[i - 1]) ** 2;
      if (wert > bestWert) { bestWert = wert; best = a; }
    }
    return Math.round(best * 10) / 10;
  }
  function begradigen(canvas) {
    const a = schraeglage(canvas);
    if (Math.abs(a) < 0.15) return canvas;
    const c = leinwand(canvas.width, canvas.height);
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    g.translate(c.width / 2, c.height / 2); g.rotate(-a * Math.PI / 180); g.imageSmoothingQuality = "high"; g.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
    c.schraeg = a;
    return c;
  }

  /* ---------- Originalfoto unverändert als letzte Seite ----------
     JPEG: die Originalbytes werden 1:1 eingebettet (nichts neu komprimiert); Drehung aus den EXIF-Daten → /Rotate.
     Andere Formate (HEIC/PNG): volle Auflösung, JPEG Qualität 95. */
  function jpegInfo(b) {
    if (b[0] !== 0xFF || b[1] !== 0xD8) return null;
    let i = 2, w = 0, h = 0, komp = 3, dreh = 0;
    while (i < b.length - 9) {
      if (b[i] !== 0xFF) { i++; continue; }
      const m = b[i + 1], len = (b[i + 2] << 8) | b[i + 3];
      if (m === 0xE1 && b[i + 4] === 0x45 && b[i + 5] === 0x78 && b[i + 6] === 0x69 && b[i + 7] === 0x66) {   // „Exif“
        const t = i + 10, le = b[t] === 0x49, u16 = (o) => le ? b[o] | (b[o + 1] << 8) : (b[o] << 8) | b[o + 1], u32 = (o) => le ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0 : ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
        const ifd = t + u32(t + 4), anz = u16(ifd);
        for (let e = 0; e < anz; e++) { const o = ifd + 2 + e * 12; if (u16(o) === 0x0112) { const or = u16(o + 8); dreh = { 3: 180, 6: 90, 8: 270 }[or] || 0; } }
      }
      if (m >= 0xC0 && m <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(m)) { h = (b[i + 5] << 8) | b[i + 6]; w = (b[i + 7] << 8) | b[i + 8]; komp = b[i + 9]; break; }
      if (m === 0xD9 || m === 0xDA) break;
      i += 2 + len;
    }
    return w && h ? { w, h, komp, dreh } : null;
  }
  async function originalSeite(datei) {
    const bytes = new Uint8Array(await datei.arrayBuffer()), info = jpegInfo(bytes);
    if (info && (info.komp === 3 || info.komp === 1)) return { jpeg: bytes, w: info.w, h: info.h, grau: info.komp === 1, drehen: info.dreh, woerter: [], original: true };
    const bmp = await createImageBitmap(datei, { imageOrientation: "from-image" });
    const c = leinwand(bmp.width, bmp.height); c.getContext("2d").drawImage(bmp, 0, 0); bmp.close?.();
    return { jpeg: await jpegVon(c, 0.95), w: c.width, h: c.height, drehen: 0, woerter: [], original: true };
  }

  /* ---------- Texterkennung auf dem Gerät ---------- */
  let werker = null;
  function skript(src) { return new Promise((ok, fehl) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => fehl(new Error("Texterkennung konnte nicht geladen werden.")); document.head.appendChild(s); }); }
  // C194: PP-OCRv6 im Hintergrund (lesen-werker.js). Kann das Gerät das nicht, liest wie bisher Tesseract.
  let leser = null, leserAus = false, leserNr = 0; const leserOffen = new Map();
  function leserEnde(grund) { for (const o of leserOffen.values()) o.fehl(new Error(grund)); leserOffen.clear(); leser?.terminate(); leser = null; }
  function lesenGut(blob, fortschritt, sanft) {
    return new Promise((ok, fehl) => {
      if (!leser) {
        leser = new Worker("lesen-werker.js?v=1");
        leser.onmessage = ({ data: x }) => { const o = leserOffen.get(x.nr); if (!o) return; o.lebt(); if (x.was) { o.fortschritt?.(x.a, x.was); return; } leserOffen.delete(x.nr); o.fertig(); x.fehler ? o.fehl(new Error(x.fehler)) : o.ok(x.erg); };
        leser.onerror = (e) => { e.preventDefault?.(); leserEnde("Hintergrund-Prozess nicht verfügbar"); };
      }
      const nr = ++leserNr; let uhr; const fertig = () => clearTimeout(uhr), lebt = () => { fertig(); uhr = setTimeout(() => leserEnde("Texterkennung antwortet nicht"), 90000); };
      leserOffen.set(nr, { ok, fehl, fortschritt, lebt, fertig }); lebt(); leser.postMessage({ nr, blob, sanft });
    });
  }
  // Ergebnis: text, woerter (Lage im Bild wie übergeben, für die Textebene im PDF), stellen (Zeilenstücke für die Belegauslese), w
  // sanft: nur ein Prozessorkern, damit nebenher das Kamerabild flüssig bleibt
  async function ocr(bild, fortschritt, sanft = false) {
    if (!leserAus) {
      try {
        const e = await lesenGut(bild instanceof Blob ? bild : new Blob([await jpegVon(bild, 0.92)], { type: "image/jpeg" }), fortschritt, sanft), woerter = [];
        const zurueck = (x, y) => e.grad === 90 ? [y, e.w - x] : e.grad === 180 ? [e.w - x, e.h - y] : e.grad === 270 ? [e.h - y, x] : [x, y];
        for (const s of e.stellen) { const br = (s.x1 - s.x0) / s.text.length; let i = 0; for (const t of s.text.split(" ")) { if (t) { const [a, b] = zurueck(s.x0 + i * br, s.y0), [c, d] = zurueck(s.x0 + (i + t.length) * br, s.y1); woerter.push({ text: t, x0: Math.min(a, c), y0: Math.min(b, d), x1: Math.max(a, c), y1: Math.max(b, d) }); } i += t.length + 1; } }
        const stellen = e.stellen.map((s) => { const h = s.y1 - s.y0; return { str: s.text, x0: s.x0, x1: s.x1, y: s.y1 - h * 0.2, h: h * 0.62 }; }), f = 595 / e.w;
        const text = BELEG.zeilenAus(stellenFuer(stellen, f)).map((r) => r.map((x) => x.s).join("  ")).join("\n");
        return { text, woerter, stellen, w: e.w, gut: true };
      } catch (e) { leserAus = true; console.warn("Texterkennung, weiter mit Tesseract", e); }
    }
    return ocrEinfach(bild, fortschritt);
  }
  // Ein Foto im Hintergrund aufbereiten (scan-werker.js); geht das nicht, im Vordergrund
  function seiteAufbereiten(blob) {
    return new Promise((ok, fehl) => {
      const w = new Worker("scan-werker.js?v=8"), ende = (f, x) => { clearTimeout(uhr); w.terminate(); f(x); }, uhr = setTimeout(() => ende(fehl, new Error("Aufbereitung antwortet nicht")), 60000);
      w.onmessage = (e) => e.data.fehler ? ende(fehl, new Error(e.data.fehler)) : ende(ok, e.data.erg); w.onerror = (e) => { e.preventDefault?.(); ende(fehl, new Error("Hintergrund-Prozess nicht verfügbar")); };
      w.postMessage({ nr: 1, typ: "seite", auftrag: { blob } });
    }).catch((e) => { console.warn("Foto aufbereiten", e); return SCANSEITE({ blob }); });
  }
  // Zeilenstücke in der Form, die beleg.js auch aus einem PDF bekommt (Seitenbreite 595)
  const stellenFuer = (l, f) => l.map((s) => ({ str: s.str, width: (s.x1 - s.x0) * f, height: s.h * f, transform: [1, 0, 0, 1, s.x0 * f, -s.y * f] }));
  async function ocrEinfach(canvas, fortschritt) {
    if (!window.Tesseract) await skript("vendor/tesseract/tesseract.min.js");
    const basis = new URL("vendor/tesseract/", location.href).href;
    if (!werker) werker = await Tesseract.createWorker("deu", 1, {
      workerPath: basis + "worker.min.js", corePath: basis + "core", langPath: basis + "lang", gzip: true, workerBlobURL: false,
      logger: (m) => fortschritt && m.status === "recognizing text" && fortschritt(m.progress),
    });
    const { data } = await werker.recognize(canvas, {}, { text: true, blocks: true });
    const woerter = [];
    for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) for (const w of l.words || [])
      if (w.text && w.text.trim() && w.confidence > 30) woerter.push({ text: w.text.trim(), x0: w.bbox.x0, y0: w.bbox.y0, x1: w.bbox.x1, y1: w.bbox.y1 });
    return { text: data.text || "", woerter };
  }

  /* ---------- PDF bauen: Bild je Seite + unsichtbare Textebene (durchsuchbar, für Regeln und Claude lesbar) ---------- */
  const latin1 = (s) => { const a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a[i] = c < 256 ? c : 63; } return a; };
  const pdfStr = (s) => "(" + s.replace(/[\\()]/g, (z) => "\\" + z).replace(/[\r\n]/g, " ").replace(/[€]/g, "\x80").replace(/[„“”]/g, '"').replace(/[‚‘’]/g, "'").replace(/[–—]/g, "-") + ")";
  // Zeichenbreiten von Helvetica (in 1/1000 der Schriftgröße, ab Leerzeichen). Nur mit den echten Breiten endet jedes Wort an seinem Platz;
  // sonst ragt es in die Lücke und klebt beim Lesen am nächsten („bis zum24.12.“ – die Frist ging verloren).
  const HELV = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584], HELV_UML = { "Ä": 667, "Ö": 778, "Ü": 722, "ß": 611 };
  const helvBreite = (s) => { let b = 0; for (const c of s) b += HELV[c.charCodeAt(0) - 32] || HELV_UML[c] || 556; return b / 1000; };
  async function pdfBauen(seiten) {   // seiten: [{ jpeg: Uint8Array, w, h, woerter, drehen?, grau? }]
    const teile = [], offs = [];
    let laenge = 0;
    const raus = (x) => { const b = typeof x === "string" ? latin1(x) : x; teile.push(b); laenge += b.length; };
    const obj = (nr, kopf, strom) => { offs[nr] = laenge; raus(`${nr} 0 obj\n${kopf}\n`); if (strom) { raus("stream\n"); raus(strom); raus("\nendstream\n"); } raus("endobj\n"); };
    raus("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
    const n = seiten.length, seitenNr = seiten.map((_, i) => 4 + i * 3);
    obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
    obj(2, `<< /Type /Pages /Kids [${seitenNr.map((x) => x + " 0 R").join(" ")}] /Count ${n} >>`);
    obj(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    seiten.forEach((s, i) => {
      const nr = seitenNr[i], PW = 595.28, PH = +(PW * s.h / s.w).toFixed(2), k = PW / s.w;
      let inhalt = `q ${PW} 0 0 ${PH} 0 0 cm /Im0 Do Q\nBT 3 Tr\n`;
      for (const w of s.woerter || []) {
        const groesse = Math.max(4, (w.y1 - w.y0) * k * 0.9), breite = (w.x1 - w.x0) * k, soll = groesse * helvBreite(w.text) || 1;
        inhalt += `/F0 ${groesse.toFixed(1)} Tf ${(100 * breite / soll).toFixed(0)} Tz 1 0 0 1 ${(w.x0 * k).toFixed(1)} ${(PH - w.y1 * k + groesse * 0.15).toFixed(1)} Tm ${pdfStr(w.text)} Tj\n`;
      }
      inhalt += "ET";
      const strom = latin1(inhalt);
      obj(nr, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}]${s.drehen ? ` /Rotate ${s.drehen}` : ""} /Resources << /XObject << /Im0 ${nr + 1} 0 R >> /Font << /F0 3 0 R >> >> /Contents ${nr + 2} 0 R >>`);
      obj(nr + 1, `<< /Type /XObject /Subtype /Image /Width ${s.w} /Height ${s.h} /ColorSpace /${s.grau ? "DeviceGray" : "DeviceRGB"} /BitsPerComponent 8 /Filter /DCTDecode /Length ${s.jpeg.length} >>`, s.jpeg);
      obj(nr + 2, `<< /Length ${strom.length} >>`, strom);
    });
    const anzahl = 4 + n * 3, xref = laenge;
    let x = `xref\n0 ${anzahl}\n0000000000 65535 f \n`;
    for (let i = 1; i < anzahl; i++) x += String(offs[i]).padStart(10, "0") + " 00000 n \n";
    raus(x + `trailer\n<< /Size ${anzahl} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(teile, { type: "application/pdf" });
  }
  const jpegVon = async (canvas, q = 0.82) => {
    const b = canvas.convertToBlob ? await canvas.convertToBlob({ type: "image/jpeg", quality: q }) : await new Promise((ok) => canvas.toBlob(ok, "image/jpeg", q));
    return new Uint8Array(await b.arrayBuffer());
  };

  /* ---------- Ecken von Hand verschieben ---------- */
  function eckenEditor(box, canvas, ecken, aendern) {
    box.innerHTML = `<div class="ks-bild"><canvas></canvas><svg class="ks-rahmen"></svg>${ecken.map((_, i) => `<span class="ks-ecke" data-i="${i}"></span>`).join("")}<canvas class="ks-lupe" width="240" height="240" hidden></canvas></div>`;
    const lupe = box.querySelector(".ks-lupe"), lg = lupe.getContext("2d"), zoom = (i) => {   // Ausschnitt unter dem Finger, damit er die Ecke nicht verdeckt
      const [x, y] = ecken[i], r = Math.max(canvas.width, canvas.height) * 0.035; lupe.hidden = false; lupe.classList.toggle("rechts", x < canvas.width / 2);
      lg.fillStyle = "#000"; lg.fillRect(0, 0, 240, 240); lg.drawImage(canvas, x - r, y - r, 2 * r, 2 * r, 0, 0, 240, 240); lg.strokeStyle = "#f2645f"; lg.lineWidth = 3; lg.beginPath();
      for (const n of [(i + 3) % 4, (i + 1) % 4]) { lg.moveTo(120, 120); lg.lineTo(120 + (ecken[n][0] - x) * 120 / r, 120 + (ecken[n][1] - y) * 120 / r); } lg.stroke(); };
    const anzeige = box.querySelector("canvas"), svg = box.querySelector("svg"), griff = [...box.querySelectorAll(".ks-ecke")];
    const f = Math.min(1, 900 / Math.max(canvas.width, canvas.height));
    anzeige.width = Math.round(canvas.width * f); anzeige.height = Math.round(canvas.height * f);
    anzeige.getContext("2d").drawImage(canvas, 0, 0, anzeige.width, anzeige.height);
    svg.setAttribute("viewBox", `0 0 ${canvas.width} ${canvas.height}`); svg.setAttribute("preserveAspectRatio", "none");
    const zeichnen = () => {
      svg.innerHTML = `<polygon points="${ecken.map((p) => p.join(",")).join(" ")}" />`;
      griff.forEach((g, i) => { g.style.left = (ecken[i][0] / canvas.width * 100) + "%"; g.style.top = (ecken[i][1] / canvas.height * 100) + "%"; });
    };
    griff.forEach((g) => g.addEventListener("pointerdown", (e) => {
      e.preventDefault(); g.setPointerCapture(e.pointerId); g.classList.add("aktiv"); zoom(+g.dataset.i);
      const r = anzeige.getBoundingClientRect(), i = +g.dataset.i;
      const bewegen = (ev) => { ecken[i] = [Math.max(0, Math.min(canvas.width, (ev.clientX - r.left) / r.width * canvas.width)), Math.max(0, Math.min(canvas.height, (ev.clientY - r.top) / r.height * canvas.height))]; zeichnen(); zoom(i); aendern && aendern(); };
      const los = () => { lupe.hidden = true; g.classList.remove("aktiv"); g.removeEventListener("pointermove", bewegen); g.removeEventListener("pointerup", los); g.removeEventListener("pointercancel", los); };
      g.addEventListener("pointermove", bewegen); g.addEventListener("pointerup", los); g.addEventListener("pointercancel", los);
    }));
    zeichnen();
  }

  globalThis.KAMERA = { leinwand, bildLaden, eckenFinden, homographie, entzerren, verbessern, retusche, schraeglage, ocr, seiteAufbereiten, stellenFuer, pdfBauen, jpegVon, eckenEditor, originalSeite, jpegInfo };
})();
