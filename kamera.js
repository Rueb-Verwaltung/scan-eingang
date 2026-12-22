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
     Es wird nur Helligkeit und Farbe verändert, nie ein Zeichen ergänzt. modus: digital | dokument (schwarzweiß) | farbe */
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
    // Lücken (Logo, Foto) von außen nach innen mit der Papierfarbe ringsum füllen
    let rand = []; for (let p = 0; p < n; p++) if (!bekannt[p] && nachbarn(p).some((q) => bekannt[q])) rand.push(p);
    while (rand.length) { const neu = [], werte = rand.map((p) => { const q = nachbarn(p).filter((z) => bekannt[z]); return K.map((e) => q.reduce((s, z) => s + e[z], 0) / q.length); });
      rand.forEach((p, i) => { K.forEach((e, c) => { e[p] = werte[i][c]; }); bekannt[p] = 1; }); for (const p of rand) for (const q of nachbarn(p)) if (!bekannt[q]) { bekannt[q] = 2; neu.push(q); } neu.forEach((q) => { bekannt[q] = 0; }); rand = neu; }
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
  function verbessern(canvas, modus) {
    const W = canvas.width, H = canvas.height, g = canvas.getContext("2d", { willReadFrequently: true }), bild = g.getImageData(0, 0, W, H), d = bild.data, n = W * H, bg = papierkarte(d, W, H);
    const N = new Float32Array(n), C = new Float32Array(n);   // N: Helligkeit (1 = Papier), C: Farbigkeit
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const p = y * W + x, i = p * 4, b = bg(x, y), R = Math.min(1.15, d[i] / b[0]), G = Math.min(1.15, d[i + 1] / b[1]), B = Math.min(1.15, d[i + 2] / b[2]);
      N[p] = 0.299 * R + 0.587 * G + 0.114 * B; C[p] = Math.max(R, G, B) - Math.min(R, G, B); d[i] = Math.min(255, R * 222); d[i + 1] = Math.min(255, G * 222); d[i + 2] = Math.min(255, B * 222); }
    if (modus === "farbe") { for (let i = 0; i < n * 4; i++) { if (i % 4 === 3) continue; const v = d[i] / 222 / 0.95; d[i] = v >= 1 ? 255 : Math.pow(v, 1.2) * 255; } }
    else {
      // Wenig Licht: Bildrauschen auf dem Papier messen und vor dem Schärfen glätten, Schriftkanten bleiben
      let zN = 0, sN = 0; for (let y = 2; y < H - 2; y += 5) for (let x = 2; x < W - 2; x += 5) { const p = y * W + x; if (N[p] < 0.75) continue; zN++; sN += Math.abs(N[p] - (N[p - 1] + N[p + 1] + N[p - W] + N[p + W]) / 4); }
      const koernig = zN && sN / zN > 0.022;
      if (koernig) for (let lauf = 0; lauf < 2; lauf++) { const A = N.slice(); for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const p = y * W + x, a = A[p]; let s = a, z = 1; for (const q of [p - 1, p + 1, p - W, p + W, p - W - 1, p - W + 1, p + W - 1, p + W + 1]) if (Math.abs(A[q] - a) < 0.24) { s += A[q]; z++; } N[p] = s / z; } }
      const WEISS = koernig ? 0.76 : modus === "digital" ? 0.8 : 0.84, SCHWARZ = modus === "digital" ? 0.34 : 0.32, farbig = modus === "digital";
      const T = new Uint8ClampedArray(n);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const p = y * W + x; let s = N[p];
        if (x && y && x < W - 1 && y < H - 1) s += 0.7 * (s - (N[p - 1] + N[p + 1] + N[p - W] + N[p + W] + N[p - W - 1] + N[p - W + 1] + N[p + W - 1] + N[p + W + 1] + s) / 9);   // Schärfen
        const v = (s - SCHWARZ) / (WEISS - SCHWARZ); T[p] = v >= 1 ? 255 : v <= 0 ? 0 : Math.pow(v, 1.35) * 255; }
      // Farbe über 3×3 gemittelt entscheiden: Farbsäume an schwarzer Schrift zählen nicht
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const p = y * W + x, i = p * 4; let a = 0;
        if (farbig && C[p] > 0.1 && x && y && x < W - 1 && y < H - 1) { const c = (C[p] + C[p - 1] + C[p + 1] + C[p - W] + C[p + W]) / 5; a = Math.min(1, Math.max(0, (c - 0.13) / 0.12)); }
        for (let c = 0; c < 3; c++) { let f = 0; if (a) { const v = d[i + c] / 222; f = v > 0.93 ? 255 : Math.pow(Math.max(0, (v - 0.04) / 0.89), 1.15) * 255; } d[i + c] = T[p] * (1 - a) + f * a; } }
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const p = y * W + x; if (d[p * 4 + 1] > 170) continue;   // Staub: einzelne dunkle Punkte
        let nb = 0; for (const q of [p - 1, p + 1, p - W, p + W, p - W - 1, p - W + 1, p + W - 1, p + W + 1]) if (d[q * 4 + 1] < 205) nb++; if (nb <= 1) d[p * 4] = d[p * 4 + 1] = d[p * 4 + 2] = 255; }
      randreste(d, W, H);
    }
    const r = Math.round(W * 0.006); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { if (y >= r && y < H - r && x === r) x = W - r; const i = (y * W + x) * 4; d[i] = d[i + 1] = d[i + 2] = 255; }
    g.putImageData(bild, 0, 0);
    return begradigen(canvas);
  }
  // Tischkante, Blattschatten: was am Bildrand beginnt und im schmalen Randstreifen bleibt, wird weiß. Reicht es weiter hinein (Balken, Bild), bleibt es.
  function randreste(d, W, H) {
    const tief = Math.round(W * 0.035), start = Math.round(W * 0.008), n = W * H, m = new Uint8Array(n), dunkel = (p) => d[p * 4] < 236 || d[p * 4 + 1] < 236 || d[p * 4 + 2] < 236;
    const seiten = [[(x, y) => y, 0], [(x, y) => H - 1 - y, 0], [(x, y) => x, 0], [(x, y) => W - 1 - x, 0]];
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
  async function ocr(canvas, fortschritt) {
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
        const groesse = Math.max(4, (w.y1 - w.y0) * k * 0.9), breite = (w.x1 - w.x0) * k, soll = 0.5 * groesse * w.text.length || 1;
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

  globalThis.KAMERA = { leinwand, bildLaden, eckenFinden, homographie, entzerren, verbessern, schraeglage, ocr, pdfBauen, jpegVon, eckenEditor, originalSeite, jpegInfo };
})();
