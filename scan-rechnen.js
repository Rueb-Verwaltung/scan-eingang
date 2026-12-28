/* Büro – Scanner-Rechenteil (C133 Live-Kanten, C108 Glätten)
   Nur Mathematik, keine Oberfläche; läuft auf der Seite und im Hintergrund-Prozess (scan-werker.js). Alles auf dem Gerät.
   Weg eines Fotos: Kantenlinien suchen → bestes Viereck → Kanten fein nachfahren (auch gebogene) → Fläche glatt ziehen
   → Neigung der Textzeilen messen → Restwellen herausrechnen → einmal sauber abtasten. */
(function () {
  const klemm = (v, a, b) => v < a ? a : v > b ? b : v;
  const abst = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

  /* ---------- Kleine Bildhelfer (Float32, eine Ebene) ---------- */
  function ebenen(px, n) {   // Helligkeit und Farbigkeit
    const L = new Float32Array(n), S = new Float32Array(n);
    for (let i = 0, j = 0; i < n; i++, j += 4) { const r = px[j], g = px[j + 1], b = px[j + 2]; L[i] = 0.299 * r + 0.587 * g + 0.114 * b; S[i] = Math.max(r, g, b) - Math.min(r, g, b); }
    return { L, S };
  }
  const LOG = new Float32Array(256); for (let i = 0; i < 256; i++) LOG[i] = 255 * Math.log(1 + i / 24) / Math.log(1 + 255 / 24);
  const schattenfest = (L) => Float32Array.from(L, (v) => LOG[v | 0]);   // gleiche Kante im Schatten und im Licht gleich stark
  function weich(q, w, h) {   // Gauß 1-4-6-4-1
    const t = new Float32Array(w * h), o = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const z = y * w, a = q[z + Math.max(0, x - 2)], b = q[z + Math.max(0, x - 1)], c = q[z + x], d = q[z + Math.min(w - 1, x + 1)], e = q[z + Math.min(w - 1, x + 2)]; t[z + x] = (a + 4 * b + 6 * c + 4 * d + e) / 16; }
    for (let y = 0; y < h; y++) { const a = Math.max(0, y - 2) * w, b = Math.max(0, y - 1) * w, c = y * w, d = Math.min(h - 1, y + 1) * w, e = Math.min(h - 1, y + 2) * w; for (let x = 0; x < w; x++) o[c + x] = (t[a + x] + 4 * t[b + x] + 6 * t[c + x] + 4 * t[d + x] + t[e + x]) / 16; }
    return o;
  }
  function extrem(q, w, h, r, max) {   // Maximum/Minimum über (2r+1)², gleitend (van Herk): Aufwand unabhängig von r
    const f = max ? Math.max : Math.min, leer = max ? -1e9 : 1e9, k = 2 * r + 1;
    const lauf = (ein, aus, n, m, sn, sm) => { const L = n + 2 * r + k, a = new Float32Array(L), v = new Float32Array(L), z = new Float32Array(L);
      for (let j = 0; j < m; j++) { a.fill(leer); for (let i = 0, p = j * sm; i < n; i++, p += sn) a[i + r] = ein[p];
        for (let i = 0; i < L; i++) v[i] = i % k ? f(v[i - 1], a[i]) : a[i];
        for (let i = L - 1; i >= 0; i--) z[i] = i % k === k - 1 || i === L - 1 ? a[i] : f(z[i + 1], a[i]);
        for (let i = 0, p = j * sm; i < n; i++, p += sn) aus[p] = f(z[i], v[i + k - 1]); } };
    const t = new Float32Array(w * h), o = new Float32Array(w * h); lauf(q, t, w, h, 1, w); lauf(t, o, h, w, w, 1); return o;
  }
  const schliessen = (q, w, h, r) => extrem(extrem(q, w, h, r, true), w, h, r, false);   // dunkle Schrift auf hellem Papier verschwindet
  function steigung(q, w, h, gx, gy, faktor) {   // Sobel; behält je Bildpunkt die stärkere Ebene
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const p = y * w + x;
      const a = q[p - w - 1], b = q[p - w], c = q[p - w + 1], d = q[p - 1], e = q[p + 1], f = q[p + w - 1], g = q[p + w], i = q[p + w + 1];
      const sx = (c + 2 * e + i - a - 2 * d - f) * faktor / 4, sy = (f + 2 * g + i - a - 2 * b - c) * faktor / 4;
      if (sx * sx + sy * sy > gx[p] * gx[p] + gy[p] * gy[p]) { gx[p] = sx; gy[p] = sy; } }
  }

  /* ---------- Kantenlinien (Hough mit Richtungsstimmen) ---------- */
  function linien(gx, gy, w, h, anzahl) {
    const n = w * h, M = new Float32Array(n), kand = [];
    for (let p = 0; p < n; p++) M[p] = Math.hypot(gx[p], gy[p]);
    for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) { const p = y * w + x, m = M[p]; if (m < 3) continue;
      const ax = Math.abs(gx[p]), ay = Math.abs(gy[p]), s = ax > 2.4 * ay ? 1 : ay > 2.4 * ax ? w : gx[p] * gy[p] > 0 ? w + 1 : w - 1;
      if (m >= M[p - s] && m > M[p + s]) kand.push(p); }
    if (kand.length < 40) return { linien: [], schwelle: 10 };
    const st = kand.map((p) => M[p]).sort((a, b) => a - b), schwelle = klemm(st[(st.length * 0.75) | 0], 5, 26);
    const T = 180, R = Math.ceil(Math.hypot(w, h)), B = 2 * R + 1, A = new Float32Array(T * B), co = [], si = [];
    for (let t = 0; t < T; t++) { co[t] = Math.cos(t * Math.PI / T); si[t] = Math.sin(t * Math.PI / T); }
    for (const p of kand) { const m = Math.min(M[p], schwelle) / schwelle; if (m < 0.35) continue;
      const x = p % w, y = (p / w) | 0, t0 = Math.round(Math.atan2(gy[p], gx[p]) * T / Math.PI);
      for (let k = -4; k <= 4; k++) { const t = ((t0 + k) % T + T) % T, r = Math.round(x * co[t] + y * si[t]) + R; A[t * B + r] += m * (1 - Math.abs(k) / 6); } }
    // benachbarte Abstände zusammenziehen, dann Gipfel
    const G = new Float32Array(T * B); for (let t = 0; t < T; t++) for (let r = 1; r < B - 1; r++) G[t * B + r] = A[t * B + r] + 0.6 * (A[t * B + r - 1] + A[t * B + r + 1]);
    const mindest = Math.min(w, h) * 0.12, gipfel = [];
    for (let t = 0; t < T; t++) for (let r = 2; r < B - 2; r++) { const v = G[t * B + r]; if (v < mindest) continue;
      if (v >= G[t * B + r - 1] && v > G[t * B + r + 1]) gipfel.push([v, t, r - R]); }
    gipfel.sort((a, b) => b[0] - a[0]);
    const aus = [];
    for (const [v, t, r] of gipfel) {
      if (aus.some((l) => { let dt = Math.abs(l.t - t), rr = r; if (dt > 90) { dt = 180 - dt; rr = -r; }
        if (dt > 7) return false; const cx = w / 2, cy = h / 2, a = r - cx * co[t] - cy * si[t], b = l.r - cx * co[l.t] - cy * si[l.t]; return Math.abs((rr === r ? a : -a) - b) < 5; })) continue;
      aus.push({ t, r, v, c: co[t], s: si[t] }); if (aus.length >= anzahl) break;
    }
    return { linien: aus, schwelle };
  }
  const schnitt = (a, b) => { const d = a.c * b.s - a.s * b.c; return Math.abs(d) < 1e-6 ? null : [(a.r * b.s - b.r * a.s) / d, (a.c * b.r - b.c * a.r) / d]; };
  const flaeche = (q) => { let s = 0; for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
  function sortieren(q) {   // im Uhrzeigersinn, beginnend links oben
    const mx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, my = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
    const s = q.slice().sort((a, b) => Math.atan2(a[1] - my, a[0] - mx) - Math.atan2(b[1] - my, b[0] - mx));
    let k = 0, best = Infinity; s.forEach((p, i) => { const v = p[0] + p[1]; if (v < best) { best = v; k = i; } });
    return [0, 1, 2, 3].map((i) => s[(k + i) % 4]);
  }

  /* Wie gut liegt eine Strecke auf einer echten Kante? 0…1, dazu Vorzeichen (innen heller = +) */
  function halt(gx, gy, w, h, a, b, schwelle, tol, E) {
    const len = abst(a, b), n = klemm(Math.round(len / 5), 12, 48), nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len;   // zeigt nach innen (Uhrzeigersinn)
    let s = 0, plus = 0, z = 0, stufe = 0, m = 0; const ab = tol + 4;
    for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
      if (x < 1 || y < 1 || x > w - 2 || y > h - 2) { z++; continue; }
      let best = 0; for (let o = -tol; o <= tol; o++) { const xx = Math.round(x + nx * o), yy = Math.round(y + ny * o); if (xx < 1 || yy < 1 || xx > w - 2 || yy > h - 2) continue;
        const p = yy * w + xx, v = gx[p] * nx + gy[p] * ny; if (Math.abs(v) > Math.abs(best)) best = v; }
      s += Math.min(1, Math.abs(best) / schwelle); plus += best > 0 ? 1 : 0;
      if (E) { const xi = Math.round(x + nx * ab), yi = Math.round(y + ny * ab), xa = Math.round(x - nx * ab), ya = Math.round(y - ny * ab); if (xi >= 0 && yi >= 0 && xa >= 0 && ya >= 0 && xi < w && xa < w && yi < h && ya < h) { const p = yi * w + xi, q = ya * w + xa; stufe += Math.max(E.L[p] - E.L[q], 0.8 * (E.S[q] - E.S[p])); m++; } } }
    return { stufe: m ? klemm(stufe / m / 25, 0, 1) : 0, wert: s / n, innenHell: n > z ? plus / (n - z) : 0, draussen: z / n };
  }
  function bewerten(q, gx, gy, w, h, schwelle, E) {
    const F = flaeche(q) / (w * h); if (F < 0.07) return null;
    const seiten = [], tol = Math.max(2, Math.round(Math.max(w, h) * 0.008)); let sum = 0, min = 1, hell = 0, verl = 0, stufe = 0;
    for (let i = 0; i < 4; i++) {
      const a = q[i], b = q[(i + 1) % 4], l = abst(a, b); if (l < Math.min(w, h) * 0.18) return null;
      const s = halt(gx, gy, w, h, a, b, schwelle, tol, E); stufe += s.stufe / 4; seiten.push(s); sum += s.wert; min = Math.min(min, s.wert); hell += s.innenHell;
      // läuft die Kante über die Ecke hinaus weiter, ist es eher eine Tischkante oder Tabellenlinie
      const e = Math.min(0.12, 14 / l), v = [b[0] + (b[0] - a[0]) * e, b[1] + (b[1] - a[1]) * e], u = [a[0] - (b[0] - a[0]) * e, a[1] - (b[1] - a[1]) * e];
      verl += halt(gx, gy, w, h, b, v, schwelle, 1).wert + halt(gx, gy, w, h, u, a, schwelle, 1).wert;
    }
    for (let i = 0; i < 4; i++) { const p = q[(i + 3) % 4], a = q[i], n = q[(i + 1) % 4], c = ((p[0] - a[0]) * (n[0] - a[0]) + (p[1] - a[1]) * (n[1] - a[1])) / (abst(p, a) * abst(n, a)); if (Math.abs(c) > 0.62) return null; }
    const mittel = sum / 4;
    return { ecken: q, mittel, min, wert: 0.6 * mittel + 0.4 * min + 0.2 * (hell / 4) + 0.45 * Math.sqrt(F) + 0.35 * stufe - 0.03 * verl, stufe, hell: hell / 4, flaeche: F };
  }
  /* Zweite Quelle: die Papierfläche selbst. Findet auch Blätter mit gebogenen Kanten, an denen gerade Linien scheitern.
     a) heller als die Umgebung (Otsu)  b) zusammenhängend, bis eine Kante sie begrenzt (unabhängig von Licht und Schatten) */
  function groessteFlaeche(ok, w, h, amRand = false) {   // größte Fläche ohne nennenswerten Kontakt zum Bildrand, Löcher (Schrift) gefüllt
    const n = w * h, m = new Int32Array(n), st = new Int32Array(n); let nr = 0, gr = 0, gn = 0;
    for (let s = 0; s < n; s++) { if (m[s] || !ok[s]) continue; nr++; let sp = 0, g = 0, rand = 0; st[sp++] = s; m[s] = nr;
      while (sp) { const p = st[--sp], x = p % w; g++; if (x < 2 || x > w - 3 || p < 2 * w || p >= n - 2 * w) rand++; if (x > 0 && !m[p - 1] && ok[p - 1]) { m[p - 1] = nr; st[sp++] = p - 1; } if (x < w - 1 && !m[p + 1] && ok[p + 1]) { m[p + 1] = nr; st[sp++] = p + 1; } if (p >= w && !m[p - w] && ok[p - w]) { m[p - w] = nr; st[sp++] = p - w; } if (p < n - w && !m[p + w] && ok[p + w]) { m[p + w] = nr; st[sp++] = p + w; } }
      if (g > gr && (amRand || rand < (w + h) * 0.2)) { gr = g; gn = nr; } }
    if (gr < n * 0.02) return null;
    const M = new Uint8Array(n).fill(1); let sp = 0; const raus = (p) => { if (M[p] && m[p] !== gn) { M[p] = 0; st[sp++] = p; } };
    for (let x = 0; x < w; x++) { raus(x); raus(n - w + x); } for (let y = 0; y < h; y++) { raus(y * w); raus(y * w + w - 1); }
    while (sp) { const p = st[--sp], x = p % w; if (x > 0) raus(p - 1); if (x < w - 1) raus(p + 1); if (p >= w) raus(p - w); if (p < n - w) raus(p + w); }
    return M;
  }
  function papierflaeche(M, K, w, h, dick, schw) {   // K: Kantenstärke, bereits auf die Umgebung ausgedehnt   // Maske → vier Ecken, Deckung mit dem Viereck, Anteil des Umrisses auf echten Kanten
    if (!M) return null; const n = w * h; let gr = 0, um = 0, kant = 0;
    for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) { const p = y * w + x; if (!M[p]) continue; gr++; if (M[p - 1] && M[p + 1] && M[p - w] && M[p + w]) continue; um++; if (K[p] > schw) kant++; }
    if (gr < n * 0.06) return null;
    const deckung = (v) => { let a = 0, b = 0; for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) { let drin = true; for (let i = 0; i < 4 && drin; i++) { const A = v[i], B = v[(i + 1) % 4]; if ((B[0] - A[0]) * (y - A[1]) - (B[1] - A[1]) * (x - A[0]) < 0) drin = false; } const r = M[y * w + x]; if (drin && r) a++; if (drin || r) b++; } return b ? a / b : 0; };
    // Ecken = äußerste Punkte in vier Richtungen; die passende Drehung liefert die beste Deckung
    let best = null; for (const wi of [0, 15, 30, -15, -30]) { const c = Math.cos(wi * Math.PI / 180), s = Math.sin(wi * Math.PI / 180), e = [[0, 0, -1e9], [0, 0, -1e9], [0, 0, -1e9], [0, 0, -1e9]];
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (M[y * w + x]) { const u = x * c + y * s, v = y * c - x * s, q = [-u - v, u - v, u + v, v - u]; for (let i = 0; i < 4; i++) if (q[i] > e[i][2]) e[i] = [x, y, q[i]]; }
      const ecken = e.map((v) => [v[0], v[1]]), wert = deckung(ecken); if (!best || wert > best.wert + 0.004) best = { ecken, wert }; }
    const mx = best.ecken.reduce((s, p) => s + p[0], 0) / 4, my = best.ecken.reduce((s, p) => s + p[1], 0) / 4;
    if (dick) best.ecken = best.ecken.map(([x, y]) => { const l = Math.hypot(x - mx, y - my) || 1; return [x + (x - mx) / l * dick, y + (y - my) / l * dick]; });
    return { ecken: sortieren(best.ecken), wert: best.wert, deckung, kontur: um ? kant / um : 0 };
  }
  function hell(L, S, w, h) { const n = w * h, q = new Float32Array(n), hist = new Float64Array(256); for (let p = 0; p < n; p++) { q[p] = klemm(L[p] - 0.6 * S[p], 0, 255); hist[q[p] | 0]++; }
    let sum = 0, sB = 0, wB = 0, best = 0, t = 128; for (let i = 0; i < 256; i++) sum += i * hist[i];
    for (let i = 0; i < 256; i++) { wB += hist[i]; if (!wB) continue; const wF = n - wB; if (!wF) break; sB += i * hist[i]; const z = wB * wF * (sB / wB - (sum - sB) / wF) ** 2; if (z > best) { best = z; t = i; } }
    return Uint8Array.from(q, (v) => v > t ? 1 : 0); }
  /* Gefaltete Blätter (C217): Jede Lage ist für sich eine glatte Fläche, die Falte dazwischen sieht aus wie ein Blattrand.
     Vom gefundenen Teil aus kommen Nachbarflächen dazu, die direkt anliegen, dieselbe Papierfarbe haben und nicht Tisch sind (Kontakt zum Bildrand),
     solange zusammen wieder ein Blatt entsteht. tipps: angetippte Stellen [x, y], die sicher zum Blatt gehören. */
  const enthaelt = (q, x, y, rand = 0) => { for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4]; if (((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / (abst(a, b) || 1) < -rand) return false; } return true; };
  function lagen(px, w, h, grob, fein, L0, q, tipps) {
    const n = w * h, D0 = Math.max(4, Math.round(Math.max(w, h) / 40)), fl0 = q ? flaeche(q) : 0, klein = n * 0.015, lab = new Int32Array(n), st = new Int32Array(n), weite = new Uint8Array(n); let best = null;
    const inQ = enthaelt;
    const anSeite = (v, p) => { let m = 1e9; for (let i = 0; i < 4; i++) { const A = v[i], B = v[(i + 1) % 4]; m = Math.min(m, Math.abs((B[0] - A[0]) * (p[1] - A[1]) - (B[1] - A[1]) * (p[0] - A[0])) / (abst(A, B) || 1)); } return m; };
    // erst die groben Kanten (ohne Schrift), dann die feinen, verdickt gegen Lücken (helles Blatt auf hellem Tisch)
    for (const [e, stufen] of [[0, [2.6, 4, 6, 9, 14]], [2, [1.8, 2.6, 3.6, 5, 8]], [4, [1.8, 2.6, 3.6, 5]]]) { const G = e ? extrem(fein, w, h, e, true) : grob, nah = extrem(e ? fein : grob, w, h, e + 2, true), D = D0 + e; for (const s of stufen) {
      lab.fill(0); const F = [null];
      for (let a = 0; a < n; a++) { if (lab[a] || G[a] >= s) continue; const nr = F.length, o = { g: 0, rand: 0, r: 0, gr: 0, b: 0, l: 0, drin: 0, an: new Map() }; let sp = 0; st[sp++] = a; lab[a] = nr;
        while (sp) { const p = st[--sp], x = p % w, y = (p / w) | 0; o.g++; if (x < 2 || x > w - 3 || y < 2 || y > h - 3) o.rand++; o.r += px[p * 4]; o.gr += px[p * 4 + 1]; o.b += px[p * 4 + 2]; o.l += L0[p]; if (q && (p & 3) === 0 && inQ(q, x, y)) o.drin += 4;
          if (x > 0 && !lab[p - 1] && G[p - 1] < s) { lab[p - 1] = nr; st[sp++] = p - 1; } if (x < w - 1 && !lab[p + 1] && G[p + 1] < s) { lab[p + 1] = nr; st[sp++] = p + 1; } if (y > 0 && !lab[p - w] && G[p - w] < s) { lab[p - w] = nr; st[sp++] = p - w; } if (y < h - 1 && !lab[p + w] && G[p + w] < s) { lab[p + w] = nr; st[sp++] = p + w; } }
        const sum = o.r + o.gr + o.b || 1; o.r /= sum; o.gr /= sum; o.b /= sum; o.l /= o.g; F.push(o); }
      const wahl = new Set(), muss = []; let ref = null;
      for (const [x, y] of tipps || []) { let nr = 0; for (let d = 0; d <= D && !nr; d++) for (let i = -d; i <= d && !nr; i++) for (const [a, b] of [[i, -d], [i, d], [-d, i], [d, i]]) { const X = Math.round(x + a), Y = Math.round(y + b); if (X >= 0 && Y >= 0 && X < w && Y < h && lab[Y * w + X]) { nr = lab[Y * w + X]; break; } } if (nr) { muss.push(nr); wahl.add(nr); } }
      if (muss.length < (tipps || []).length || muss.some((nr) => F[nr].rand > (w + h) * 0.25)) continue;   // auf den Tisch getippt
      F.forEach((o, nr) => { if (o && o.g >= klein && (o.drin > 0.6 * o.g || (o.drin > 0.55 * fl0 && o.rand < (w + h) * 0.06))) { wahl.add(nr); if (!ref || o.g > ref.g) ref = o; } });
      if (!ref) { if (!muss.length) continue; ref = F[muss[0]]; }
      const passt = (o) => o.rand < (w + h) * 0.06 && Math.abs(o.r - ref.r) + Math.abs(o.gr - ref.gr) + Math.abs(o.b - ref.b) < 0.05 && Math.min(o.l, ref.l) > 0.22 * Math.max(o.l, ref.l);
      if (!muss.length && !F.some((o, nr) => o && o.g >= klein && !wahl.has(nr) && passt(o))) continue;   // nichts zum Anfügen
      // Flächen bis zur Mitte der Kante wachsen lassen; wo sich zwei treffen, liegen sie aneinander
      let front = []; weite.fill(0); for (let p = 0; p < n; p++) if (lab[p] && F[lab[p]].g >= klein) weite[p] = 1; else lab[p] = 0;
      for (let p = 0; p < n; p++) if (lab[p]) { const x = p % w; if ((x > 0 && !lab[p - 1]) || (x < w - 1 && !lab[p + 1]) || (p >= w && !lab[p - w]) || (p + w < n && !lab[p + w])) front.push(p); }
      for (let d = 1; d <= D && front.length; d++) { const neu = []; for (const p of front) { const x = p % w, a = lab[p]; for (const k of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w < n ? p + w : -1]) { if (k < 0) continue; const b = lab[k]; if (!b) { lab[k] = a; weite[k] = d + 1; neu.push(k); }
          else if (b !== a && weite[p] + weite[k] <= D + 3) { const A = F[a], B = F[b]; if (L0[p] < 0.6 * Math.min(A.l, B.l)) continue;   // dunkler Spalt: zwei getrennte Blätter
            A.an.set(b, (A.an.get(b) || 0) + 0.5); B.an.set(a, (B.an.get(a) || 0) + 0.5); } } } front = neu; }
      const pruefen = () => { const M = new Uint8Array(n); for (let p = 0; p < n; p++) M[p] = wahl.has(lab[p]) && weite[p] <= 3 + e ? 1 : 0;
        const c = papierflaeche(groessteFlaeche(extrem(extrem(M, w, h, D, true), w, h, D, false), w, h, true), nah, w, h, 1, Math.min(5, s)); if (!c || c.wert < (muss.length ? 0.8 : 0.9)) return;
        const fl = flaeche(c.ecken); if (q && fl < fl0 * (muss.length ? 0.9 : 1.1)) return; if ((tipps || []).some((t) => !inQ(c.ecken, t[0], t[1]) && anSeite(c.ecken, t) > D)) return;
        if (q && !muss.length) { let gleich = 0; for (let i = 0; i < 4; i++) { const A = q[i], B = q[(i + 1) % 4]; if (Math.max(anSeite(c.ecken, [A[0] * 0.8 + B[0] * 0.2, A[1] * 0.8 + B[1] * 0.2]), anSeite(c.ecken, [A[0] * 0.2 + B[0] * 0.8, A[1] * 0.2 + B[1] * 0.8])) < Math.max(w, h) * 0.05) gleich++; } if (gleich < 2) return; }   // ein größeres Blatt darunter ist keine weitere Lage
        c.guete = c.wert + 0.1 * c.kontur + 0.6 * Math.sqrt(fl / n); if (!best || c.guete > best.guete) best = c; };
      const start = wahl.size; if (muss.length) pruefen();
      for (let runde = 0; runde < 8; runde++) { let b = 0, bw = 0; for (const a of wahl) for (const [k, v] of F[a].an) { if (wahl.has(k) || !passt(F[k])) continue; const z = v / Math.sqrt(Math.min(F[a].g, F[k].g)); if (z > 0.45 && z > bw) { bw = z; b = k; } } if (!b) break; wahl.add(b); pruefen(); }
      if (best && best.wert > 0.96 && wahl.size > start) break;
    } if (best) break; }
    return best && { ecken: best.ecken, mittel: 0.7, min: 0.5, strafe: 0, flaeche: flaeche(best.ecken) / n, gebogen: true, lagen: true, sicher: best.wert > 0.9 && best.kontur > 0.6 };
  }
  /* Bestes Blatt-Viereck in einem kleinen Bild (RGBA). Liefert Ecken in Bildpunkten dieses Bildes. */
  function viereck(px, w, h, tipps) {
    const n = w * h, { L: L0, S } = ebenen(px, n), L = schattenfest(L0), r = Math.max(2, Math.round(Math.max(w, h) / 75));
    const zu = schliessen(L, w, h, r), E = { L: weich(zu, w, h), S: weich(extrem(extrem(S, w, h, r, false), w, h, r, true), w, h) };
    const schrift = new Uint8Array(n); for (let p = 0; p < n; p++) schrift[p] = zu[p] - L[p] > 26 ? 1 : 0;
    
    // Sieht das Innere aus wie Papier, und hört die Schrift an der Kante auf?
    let KI = null, KR = null, KS = 15;
    // Liegt fast überall direkt hinter der Kante Tisch? Dann endet das Blatt dort. Ein schmaler Spalt zum nächsten Blatt sieht sonst aus wie Schrift, die weiterläuft.
    const tischDahinter = (auf, s) => { const auswaerts = (a, d) => s === 0 ? auf(a, -d / hoch) : s === 1 ? auf(1 + d / breit, a) : s === 2 ? auf(a, 1 + d / hoch) : auf(-d / breit, a);
      const mass = (u0, v0, u1, v1) => { const p = auf(u0, v0), q = auf(u1, v1); return p < 0 || q < 0 ? 0 : Math.hypot(p % w - q % w, (p / w | 0) - (q / w | 0)); }, breit = mass(0.1, 0.5, 0.9, 0.5) / 0.8, hoch = mass(0.5, 0.1, 0.5, 0.9) / 0.8; if (!breit || !hoch) return false;
      let da = 0, z = 0; for (let i = 0; i < 40; i++) { const a = 0.04 + 0.92 * i / 39, innen = auswaerts(a, -5); if (innen < 0) continue; z++; if ([2, 3, 4].every((d) => { const p = auswaerts(a, d); return p >= 0 && E.L[innen] - L[p] > 26; })) da++; }
      return z > 30 && da > 0.9 * z; };
    const nachpruefen = (q) => { const auf = (u, v) => { const o = [q[0][0] + (q[1][0] - q[0][0]) * u, q[0][1] + (q[1][1] - q[0][1]) * u], m = [q[3][0] + (q[2][0] - q[3][0]) * u, q[3][1] + (q[2][1] - q[3][1]) * u], x = Math.round(o[0] + (m[0] - o[0]) * v), y = Math.round(o[1] + (m[1] - o[1]) * v); return x < 1 || y < 1 || x > w - 2 || y > h - 2 ? -1 : y * w + x; };
      let k = 0, z = 0; for (let i = 0; i < 18; i++) for (let j = 0; j < 18; j++) { const p = auf(0.08 + 0.84 * i / 17, 0.08 + 0.84 * j / 17); if (p < 0) continue; z++; if (KI[p] > KS * 0.8) k++; }
      let aussen = 0; for (let s = 0; s < 4; s++) { let ta = 0, na = 0, ti = 0; for (let i = 0; i < 26; i++) for (let j = 1; j <= 5; j++) { const a = 0.06 + 0.88 * i / 25, d = 0.012 + j * 0.014, pa = s === 0 ? auf(a, -d) : s === 1 ? auf(1 + d, a) : s === 2 ? auf(a, 1 + d) : auf(-d, a), pi = s === 0 ? auf(a, d * 2) : s === 1 ? auf(1 - d * 2, a) : s === 2 ? auf(a, 1 - d * 2) : auf(d * 2, a); if (pa >= 0) { na++; if (pi >= 0 && Math.abs(E.L[pa] - E.L[pi]) < 14) ta += schrift[pa]; } if (pi >= 0) ti += schrift[pi]; }
        if (na > 40 && ti > 6 && !tischDahinter(auf, s)) aussen = Math.max(aussen, Math.min(1, ta / na / 0.12) * Math.min(1, ti / na / 0.12)); }
      return 1.6 * Math.max(0, k / (z || 1) - 0.07) + 0.4 * aussen; };
    let best = null;
    for (const art of [1, 0]) {   // 1: Schrift ausgeblendet, 0: roh (weißes Blatt auf weißem Tisch: nur feine Schattenlinie)
      const gx = new Float32Array(n), gy = new Float32Array(n);
      steigung(art ? E.L : weich(L, w, h), w, h, gx, gy, 1); steigung(art ? E.S : weich(S, w, h), w, h, gx, gy, 0.8);
      const { linien: Li, schwelle } = linien(gx, gy, w, h, 22);
      if (art) { KI = new Float32Array(n); for (let p = 0; p < n; p++) KI[p] = Math.hypot(gx[p], gy[p]); KS = 15; }
      const rand = [{ t: 0, r: 1, c: 1, s: 0 }, { t: 0, r: w - 2, c: 1, s: 0 }, { t: 90, r: 1, c: 0, s: 1 }, { t: 90, r: h - 2, c: 0, s: 1 }];
      const alle = Li.concat(rand), paare = [], mitte = (l) => l.r - w / 2 * l.c - h / 2 * l.s, liste = [];
      for (let i = 0; i < alle.length; i++) for (let j = i + 1; j < alle.length; j++) {
        const a = alle[i], b = alle[j]; let dt = Math.abs(a.t - b.t), u = false; if (dt > 90) { dt = 180 - dt; u = true; }
        if (dt > 32 || (i >= Li.length && j >= Li.length)) continue;
        if (Math.abs(mitte(a) - (u ? -1 : 1) * mitte(b)) < Math.min(w, h) * 0.2) continue;
        paare.push([a, b, a.t]); }
      for (let i = 0; i < paare.length; i++) for (let j = i + 1; j < paare.length; j++) {
        const A = paare[i], C = paare[j]; let dt = Math.abs(A[2] - C[2]); if (dt > 90) dt = 180 - dt; if (dt < 50) continue;
        const e = [schnitt(A[0], C[0]), schnitt(A[0], C[1]), schnitt(A[1], C[1]), schnitt(A[1], C[0])];
        if (e.some((p) => !p || p[0] < -w * 0.06 || p[1] < -h * 0.06 || p[0] > w * 1.06 || p[1] > h * 1.06)) continue;
        const b = bewerten(sortieren(e), gx, gy, w, h, schwelle, E); if (b) liste.push(b);
      }
      liste.sort((a, b) => b.wert - a.wert);
      for (const b of liste.slice(0, 60)) { if (best && b.wert <= best.wert) break; b.strafe = nachpruefen(b.ecken); b.wert -= b.strafe; if (!best || b.wert > best.wert) best = b; }
      if (best && best.min > 0.75 && best.hell > 0.8 && best.strafe < 0.05) break;   // eindeutig: zweiter Durchgang unnötig
    }
    // Papierflächen: bei klarem Umriss haben sie Vorrang, die Linien verfeinern nur
    { const gx = new Float32Array(n), gy = new Float32Array(n), eng = schliessen(L, w, h, 1); steigung(weich(eng, w, h), w, h, gx, gy, 1); steigung(weich(S, w, h), w, h, gx, gy, 0.8); KR = new Float32Array(n); for (let p = 0; p < n; p++) KR[p] = Math.max(Math.hypot(gx[p], gy[p]), KI[p]); }
    let P = null; const nah = extrem(KR, w, h, 2, true), nimm = (M, dick, K = nah, schw = 7) => { const c = papierflaeche(M, K, w, h, dick, schw); if (!c || c.wert < 0.85 || c.kontur < 0.8) return; c.strafe = nachpruefen(c.ecken); if (c.strafe > 0.3) return; c.guete = c.wert + 0.1 * c.kontur + 0.12 * Math.sqrt(flaeche(c.ecken) / n) - c.strafe; if (!P || c.guete > P.guete) P = c; };
    nimm(groessteFlaeche(hell(weich(schliessen(L0, w, h, r), w, h), E.S, w, h), w, h), 0);
    // Lücken in schwachen Kanten (weiß auf weiß) schließen: Kanten um e Bildpunkte verdicken, Ecken danach um e nach außen
    if (!P || P.wert < 0.95) { const glatter = weich(KR, w, h); for (const e of [0, 2, 4, 6]) { const V = e ? extrem(glatter, w, h, e, true) : KR, K = extrem(glatter, w, h, e + 3, true); for (const s of e ? [1.8, 2.6, 3.6, 5, 8] : [5, 8, 13]) nimm(groessteFlaeche(Uint8Array.from(V, (v) => v < s ? 1 : 0), w, h), 2 + e * 1.3, K, Math.min(5, s)); if (P && P.wert > 0.95) break; } }
    const ganz = (v) => { const grob = weich(KI, w, h), fein = weich(KR, w, h); for (let i = 0; i < 3; i++) { const g = lagen(px, w, h, grob, fein, L0, v && v.ecken, i ? null : tipps); if (!g) break; v = g; } return v; };
    if (P) { const fern = !best || Math.max(...best.ecken.map((e, i) => abst(e, P.ecken[i]))) > Math.max(w, h) * 0.017;
      if (fern) return ganz({ ecken: P.ecken, mittel: 0.7, min: 0.5, strafe: P.strafe, flaeche: flaeche(P.ecken) / n, gebogen: true, sicher: P.wert > 0.9 && P.strafe < 0.12 }); }
    if (!best) return tipps ? ganz(null) : null;
    best.sicher = !!P && best.mittel > 0.62 && best.min > 0.36 && best.strafe < 0.15;   // Linien und Papierfläche müssen übereinstimmen
    return ganz(best);
  }

  /* ---------- Perspektive ---------- */
  function homographie(von, nach) {
    const A = [], b = [];
    for (let i = 0; i < 4; i++) { const [x, y] = von[i], [u, v] = nach[i]; A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u); A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v); }
    return loesen(A, b).concat(1);
  }
  function loesen(A, b) {   // Gauß mit Pivotsuche
    const n = b.length;
    for (let c = 0; c < n; c++) { let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]]; const d = A[c][c] || 1e-12;
      for (let r = 0; r < n; r++) { if (r === c) continue; const k = A[r][c] / d; if (!k) continue; for (let j = c; j < n; j++) A[r][j] -= k * A[c][j]; b[r] -= k * b[c]; } }
    return b.map((v, i) => v / (A[i][i] || 1e-12));
  }
  const anwenden = (H, x, y) => { const z = H[6] * x + H[7] * y + H[8]; return [(H[0] * x + H[1] * y + H[2]) / z, (H[3] * x + H[4] * y + H[5]) / z]; };

  /* Wahres Seitenverhältnis (Höhe/Breite) aus der Perspektive: Brennweite aus den Fluchtpunkten, sonst typische Handykamera */
  function verhaeltnis(q, w, h) {
    const H = homographie([[0, 0], [1, 0], [1, 1], [0, 1]], q.map(([x, y]) => [x - w / 2, y - h / 2]));
    const a = [H[0], H[3], H[6]], b = [H[1], H[4], H[7]], typisch = Math.max(w, h) * 0.75;
    let f = typisch; const nn = a[2] * b[2], f2 = -(a[0] * b[0] + a[1] * b[1]) / nn;
    if (Math.abs(nn) * typisch * typisch > 0.004 * Math.hypot(a[0], a[1]) * Math.hypot(b[0], b[1]) && f2 > 0) f = klemm(Math.sqrt(f2), typisch * 0.75, typisch * 1.7);
    const la = Math.hypot(a[0] / f, a[1] / f, a[2]), lb = Math.hypot(b[0] / f, b[1] / f, b[2]);
    let v = lb / la;
    for (const n of [Math.SQRT2, 1 / Math.SQRT2]) if (Math.abs(v / n - 1) < 0.1) return n;   // DIN A
    return klemm(v, 0.12, 8);
  }

  /* ---------- Kanten fein nachfahren, auch gebogen ----------
     Quer zu jeder Seite wird an vielen Stellen die stärkste Kante gesucht; ein glatter Weg (Dynamische Programmierung) verbindet sie. */
  const LEG = [(x) => 1, (x) => x, (x) => (3 * x * x - 1) / 2, (x) => (5 * x ** 3 - 3 * x) / 2, (x) => (35 * x ** 4 - 30 * x * x + 3) / 8, (x) => (63 * x ** 5 - 70 * x ** 3 + 15 * x) / 8];
  const LEGF = [1, 2, 3, 4, 5, 6].map((n) => (x) => { let a = 1, b = x; for (let k = 1; k < n; k++) [a, b] = [b, ((2 * k + 1) * x * b - k * a) / (k + 1)]; return b; });
  const LEGA = [(x) => 0, (x) => 1, (x) => 3 * x, (x) => (15 * x * x - 3) / 2, (x) => (140 * x ** 3 - 60 * x) / 8, (x) => (315 * x ** 4 - 210 * x * x + 15) / 8];
  function anpassen(xs, ys, grad, ws) {   // robuste Kurve (Legendre) durch Punkte, Ausreißer verlieren Gewicht
    const m = grad + 1; let g = ws ? ws.slice() : xs.map(() => 1), k = null, streu = 0;
    for (let it = 0; it < 6; it++) {
      const A = Array.from({ length: m }, () => new Array(m).fill(0)), b = new Array(m).fill(0);
      xs.forEach((x, i) => { const P = LEG.slice(0, m).map((f) => f(x)); for (let r = 0; r < m; r++) { b[r] += g[i] * P[r] * ys[i]; for (let c = 0; c < m; c++) A[r][c] += g[i] * P[r] * P[c]; } });
      for (let r = 0; r < m; r++) A[r][r] += 1e-3 * (1 + r);
      k = loesen(A, b); const res = xs.map((x, i) => Math.abs(ys[i] - k.reduce((s, c, j) => s + c * LEG[j](x), 0)));
      streu = Math.max(0.35, 1.48 * res.slice().sort((p, q) => p - q)[res.length >> 1]);
      g = res.map((r, i) => { const u = r / (4 * streu); return (ws ? ws[i] : 1) * (u >= 1 ? 0 : (1 - u * u) ** 2); });
    }
    return { k, streu, anteil: g.filter((v) => v > 0.1).length / g.length };
  }
  function nachfahren(L, w, h, ecken, band, mitRest) {
    const N = 72, aus = [];
    for (let s = 0; s < 4; s++) {
      const a = ecken[s], b = ecken[(s + 1) % 4], len = abst(a, b), nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len, R = Math.max(6, Math.round(len * band)), B = 2 * R + 1;
      const K = new Float32Array(N * B), t = [];
      for (let i = 0; i < N; i++) { t[i] = 0.015 + 0.97 * i / (N - 1); const x = a[0] + (b[0] - a[0]) * t[i], y = a[1] + (b[1] - a[1]) * t[i], tx = (b[0] - a[0]) / len, ty = (b[1] - a[1]) / len;
        const wert = (o) => { let z = 0; for (let k = -2; k <= 2; k++) { const xx = klemm(x + nx * o + tx * k * 1.5, 0, w - 1.01), yy = klemm(y + ny * o + ty * k * 1.5, 0, h - 1.01), x0 = xx | 0, y0 = yy | 0, fx = xx - x0, fy = yy - y0, p = y0 * w + x0; z += (L[p] * (1 - fx) + L[p + 1] * fx) * (1 - fy) + (L[p + w] * (1 - fx) + L[p + w + 1] * fx) * fy; } return z / 5; };
        for (let o = -R; o <= R; o++) { const xx = x + nx * o, yy = y + ny * o; K[i * B + o + R] = xx < 2 || yy < 2 || xx > w - 3 || yy > h - 3 ? 0 : wert(o + 1.5) - wert(o - 1.5); } }
      let beste = null;
      for (const vz of [1, -1]) {   // Papier heller als Umgebung oder umgekehrt
        const D = new Float32Array(N * B), Z = new Int16Array(N * B), schr = Math.max(2, Math.round(R * 0.14));
        for (let i = 0; i < N; i++) for (let j = 0; j < B; j++) { let m = 0, z = 0; if (i) { m = -1e9; for (let d = -schr; d <= schr; d++) { const k = j + d; if (k < 0 || k >= B) continue; const v = D[(i - 1) * B + k] - Math.abs(d) * 1.2; if (v > m) { m = v; z = k; } } }
          D[i * B + j] = m + klemm(vz * K[i * B + j], -4, 24) - 0.04 * Math.abs(j - R) * 24 / R; Z[i * B + j] = z; }
        let j = 0; for (let k = 1; k < B; k++) if (D[(N - 1) * B + k] > D[(N - 1) * B + j]) j = k;
        const w2 = D[(N - 1) * B + j] * (vz > 0 ? 1.15 : 1), o = new Array(N); for (let i = N - 1; i >= 0; i--) { o[i] = j - R; j = Z[i * B + j]; }
        if (!beste || w2 > beste.wert) beste = { wert: w2, o, st: o.map((v, i) => Math.max(0, vz * K[i * B + v + R])) };
      }
      const st = beste.st.slice().sort((p, q) => p - q)[N >> 1], x = t.map((v) => 2 * v - 1), gew = beste.st.map((v) => klemm(v / Math.max(4, st), 0.05, 1));
      const kurve = anpassen(x, beste.o, 5, gew), gerade = anpassen(x, beste.o, 1, gew);
      const grund = (v) => kurve.k.reduce((sum, c, j) => sum + c * LEG[j](2 * v - 1), 0), rest = !mitRest ? () => 0 : kantenRest(beste.o.map((v, i) => v - grund(t[i])), gew);
      const wert = (v) => grund(v) + rest((v - 0.015) / 0.97 * (N - 1));
      const gut = st > 3 && kurve.anteil > 0.6 && kurve.streu < Math.max(1.6, len * 0.003);
      aus.push({ a, b, nx, ny, len, gut, anteil: kurve.anteil, wert, staerke: st, gerade: gerade.k, bogen: gut ? Math.max(...t.map((v) => Math.abs(wert(v) - wert(0) * (1 - v) - wert(1) * v))) / len : 0 });
    }
    return aus;
  }
  // Was die Grundkurve nicht trifft (Knicke, Brieffalten): Median gegen Ausreißer, dann weich. Nur wenn es zusammenhängt, nicht bei Zittern.
  function kantenRest(d, g) {
    const n = d.length, m = d.map((_, i) => { const a = []; for (let k = -2; k <= 2; k++) if (d[i + k] !== undefined) a.push(d[i + k]); return a.sort((p, q) => p - q)[a.length >> 1]; });
    const o = m.map((_, i) => { let s = 0, z = 1e-6; for (let k = -4; k <= 4; k++) { if (m[i + k] === undefined) continue; const w = Math.exp(-k * k / 5) * g[i + k]; s += w * m[i + k]; z += w; } return s / z; });
    const e = (a) => a.reduce((s, v) => s + v * v, 0) / n, zittern = e(m.map((v, i) => v - o[i])); if (e(o) < 0.3 || e(o) < 1.5 * zittern) return () => 0;
    return (x) => { x = klemm(x, 0, n - 1.001); const i = x | 0, f = x - i; return o[i] * (1 - f) + o[i + 1] * f; };
  }
  const punktAuf = (s, t) => { const o = s.gut ? s.wert(t) : 0; return [s.a[0] + (s.b[0] - s.a[0]) * t + s.nx * o, s.a[1] + (s.b[1] - s.a[1]) * t + s.ny * o]; };
  function geradeSchnitt(p, q, r, s) { const d = (p[0] - q[0]) * (r[1] - s[1]) - (p[1] - q[1]) * (r[0] - s[0]); if (Math.abs(d) < 1e-6) return null;
    const a = p[0] * q[1] - p[1] * q[0], b = r[0] * s[1] - r[1] * s[0]; return [(a * (r[0] - s[0]) - (p[0] - q[0]) * b) / d, (a * (r[1] - s[1]) - (p[1] - q[1]) * b) / d]; }
  function feinEcken(seiten, ecken, grenze) {
    return ecken.map((e, i) => { const vor = seiten[(i + 3) % 4], nach = seiten[i]; const p = geradeSchnitt(punktAuf(vor, 0.93), punktAuf(vor, 0.995), punktAuf(nach, 0.005), punktAuf(nach, 0.07)); return p && abst(p, e) < grenze ? p : e; });
  }

  function verkleinern(px, W, H, ziel) {   // Flächenmittel, RGBA → RGBA
    const f = Math.min(1, ziel / Math.max(W, H)); if (f === 1) return { px, w: W, h: H, f: 1 };
    const w = Math.max(8, Math.round(W * f)), h = Math.max(8, Math.round(H * f)), aus = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) { const y0 = (y * H / h) | 0, y1 = Math.max(y0 + 1, ((y + 1) * H / h) | 0), sy = Math.max(1, ((y1 - y0) / 3) | 0);
      for (let x = 0; x < w; x++) { const x0 = (x * W / w) | 0, x1 = Math.max(x0 + 1, ((x + 1) * W / w) | 0), sx = Math.max(1, ((x1 - x0) / 3) | 0); let r = 0, g = 0, b = 0, n = 0;
        for (let v = y0; v < y1; v += sy) for (let u = x0; u < x1; u += sx) { const p = (v * W + u) * 4; r += px[p]; g += px[p + 1]; b += px[p + 2]; n++; }
        const o = (y * w + x) * 4; aus[o] = r / n; aus[o + 1] = g / n; aus[o + 2] = b / n; aus[o + 3] = 255; } }
    return { px: aus, w, h, f: w / W };
  }

  /* Ecken in einem großen Foto: grob im kleinen Bild, dann fein. hinweis = Ecken aus der Live-Vorschau (0…1) */
  // Papier im ganzen Foto: alles außer großen dunklen Flächen, die vom Bildrand hereinreichen (Tisch). Für angeschnittene Blätter.
  function papierImFoto(k) {
    const w = k.w, h = k.h, n = w * h, { L, S } = ebenen(k.px, n), r = Math.max(2, Math.round(Math.max(w, h) / 60)), M = groessteFlaeche(hell(weich(schliessen(L, w, h, r), w, h), S, w, h), w, h, true) || new Uint8Array(n), tisch = new Uint8Array(n), da = new Uint8Array(n);
    for (let p0 = 0; p0 < n; p0++) { const x0 = p0 % w, y0 = (p0 / w) | 0; if (M[p0] || da[p0] || (x0 && y0 && x0 < w - 1 && y0 < h - 1)) continue;
      const teil = [p0]; da[p0] = 1; for (let i = 0; i < teil.length; i++) { const p = teil[i], x = p % w; for (const q of [x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (q >= 0 && q < n && !M[q] && !da[q]) { da[q] = 1; teil.push(q); } }
      if (teil.length > n * 0.015) for (const p of teil) tisch[p] = 1; }
    let papier = 0, m = [0, 0, 0]; for (let p = 0; p < n; p++) if (M[p]) { papier++; for (let c = 0; c < 3; c++) m[c] += k.px[p * 4 + c]; }
    return { M, tisch: extrem(tisch, w, h, 2, true), w, h, anteil: papier / n, farbe: m.map((v) => v / (papier || 1)) };
  }
  // Tisch im Foto mit Papierfarbe überdecken, bevor die Seite aufbereitet wird
  function tischWeg(px, W, H, t) {
    for (let y = 0; y < H; y++) { const o = Math.min(t.h - 1, (y * t.h / H) | 0) * t.w; for (let x = 0; x < W; x++) if (t.tisch[o + Math.min(t.w - 1, (x * t.w / W) | 0)]) { const i = (y * W + x) * 4; px[i] = t.farbe[0]; px[i + 1] = t.farbe[1]; px[i + 2] = t.farbe[2]; } }
  }
  function eckenFoto(px, W, H, hinweis, hilfe) {   // hilfe (C217): { tipps, hand } – in der Kamera angetippt; dann gilt der gezeigte Rahmen
    const k = verkleinern(px, W, H, 360), tipps = hilfe && hilfe.tipps && hilfe.tipps.length ? hilfe.tipps.map(([x, y]) => [x * k.w, y * k.h]) : undefined; let v = hilfe && hilfe.hand ? null : viereck(k.px, k.w, k.h, tipps);
    if (hilfe && hinweis) { const nah = v && Math.max(...v.ecken.map((p, i) => abst(p, [hinweis[i][0] * k.w, hinweis[i][1] * k.h]))) < Math.max(k.w, k.h) * 0.06; v = { ...(nah ? v : { ecken: hinweis.map(([x, y]) => [x * k.w, y * k.h]), mittel: 0.7 }), sicher: true }; }
    let ecken = v && (v.sicher || !hinweis) ? v.ecken.map(([x, y]) => [x * W / k.w, y * H / k.h]) : hinweis ? hinweis.map(([x, y]) => [x * W, y * H]) : null, sicher = !!(v && v.sicher);
    if (!sicher && !hinweis) {   // Viereck unsicher und kleiner als das sichtbare Papier: Blatt ist angeschnitten → ganzes Foto nehmen, Tisch entfernen
      const t = papierImFoto(k); let drin = 0, ges = 0;
      if (v) for (let y = 0; y < k.h; y += 2) for (let x = 0; x < k.w; x += 2) if (t.M[y * k.w + x]) { ges++; let in4 = true; for (let i = 0; i < 4 && in4; i++) { const A = v.ecken[i], B = v.ecken[(i + 1) % 4]; if ((B[0] - A[0]) * (y - A[1]) - (B[1] - A[1]) * (x - A[0]) < 0) in4 = false; } if (in4) drin++; }
      if (t.anteil > 0.2 && (!v || v.mittel < 0.4 || drin < 0.8 * ges)) return { ecken: [[0, 0], [W - 1, 0], [W - 1, H - 1], [0, H - 1]], sicher: false, tisch: t };
    }
    if (!ecken || (!sicher && !hinweis && v.mittel < 0.4)) { const r = 0.04; return { ecken: [[r, r], [1 - r, r], [1 - r, 1 - r], [r, 1 - r]].map(([x, y]) => [x * W, y * H]), sicher: false }; }
    const m = verkleinern(px, W, H, 1300), L = weich(schattenfest(ebenen(m.px, m.w * m.h).L), m.w, m.h);
    let e = ecken.map(([x, y]) => [x * m.w / W, y * m.h / H]);
    for (const band of v && v.gebogen ? [0.12, 0.12] : [0.035, 0.02]) e = feinEcken(nachfahren(L, m.w, m.h, e, band), e, Math.max(m.w, m.h) * (v && v.gebogen ? 0.012 : 0.05));
    if (flaeche(e) > 0.6 * flaeche(ecken) * (m.w * m.h) / (W * H)) ecken = e.map(([x, y]) => [klemm(x * W / m.w, 0, W - 1), klemm(y * H / m.h, 0, H - 1)]);
    return { ecken, sicher };
  }

  /* ---------- Glatt ziehen ----------
     Karte Ausgabe (u, v in 0…1) → Foto. Stufe 1: gebogene Blattkanten (Coons-Fläche). Stufe 2: Neigung der Textzeilen. */
  function kantenKarte(px, W, H, ecken, mitRest, hand) {
    const m = verkleinern(px, W, H, 1300), L = weich(schattenfest(ebenen(m.px, m.w * m.h).L), m.w, m.h), sk = [m.w / W, m.h / H];
    const e = ecken.map(([x, y]) => [x * sk[0], y * sk[1]]), eng = nachfahren(L, m.w, m.h, e, 0.07, mitRest), weit = nachfahren(L, m.w, m.h, e, 0.17, mitRest), guete = (s) => (s.gut ? 1 : 0.3) * s.staerke * s.anteil, seiten = eng.map((s, i) => guete(weit[i]) > 1.25 * guete(s) ? weit[i] : s), Hi = homographie(e, [[0, 0], [1, 0], [1, 1], [0, 1]]);
    // Abweichung jeder Seite vom Geraden, im flachen Blatt gemessen; an den Ecken null
    const kurven = seiten.map((s, i) => { if (!s.gut || s.bogen < 0.0035) return () => 0;
      const xs = [], ys = []; for (let j = 0; j <= 40; j++) { const p = anwenden(Hi, ...punktAuf(s, 0.02 + 0.96 * j / 40)); const [t, d] = i === 0 ? [p[0], p[1]] : i === 1 ? [p[1], p[0] - 1] : i === 2 ? [p[0], p[1] - 1] : [p[1], p[0]]; xs.push(2 * t - 1); ys.push(d * 1000); }
      if (xs[0] > xs[40]) { xs.reverse(); ys.reverse(); }   // untere und linke Kante laufen rückwärts
      const f = (t) => { const z = (2 * t - 1); let j = 0; while (j < 39 && xs[j + 1] < z) j++; const a = (z - xs[j]) / (xs[j + 1] - xs[j] || 1); return (ys[j] + (ys[j + 1] - ys[j]) * a) / 1000; }, f0 = f(0), f1 = f(1);
      const innen = (t) => (i === 0 || i === 3 ? 1 : -1) * f(t); let tief = 0; for (let j = 0; j <= 20; j++) tief = Math.max(tief, innen(j / 20));   // weit nach innen heißt: Linie im Blatt statt Blattrand, es würde Inhalt abgeschnitten
      if (!hand && tief < 0.065 && Math.max(innen(0), innen(1)) < 0.05 && Math.max(Math.abs(f0), Math.abs(f1)) < 0.14) return (t) => f(klemm(t, 0, 1));   // automatisch gefundene Ecken liegen bei gefalteten Blättern oft daneben: dann gilt die Kante, nicht die Ecke
      if (Math.max(Math.abs(f0), Math.abs(f1)) > 0.02) return () => 0;   // Ecken wurden von Hand anders gesetzt
      return (t) => f(klemm(t, 0, 1)) - f0 * (1 - t) - f1 * t; });
    return { kurven, gut: seiten.map((s) => s.gut), bogen: Math.max(...seiten.map((s) => s.bogen)) };
  }
  function karteBauen(ecken, kurven, wellen) {
    const Hm = homographie([[0, 0], [1, 0], [1, 1], [0, 1]], ecken), [o, r, u, l] = kurven;
    return (x, y) => { for (const w of wellen) y += w(x, y); const X = x + (1 - x) * l(y) + x * r(y), Y = y + (1 - y) * o(x) + y * u(x); return anwenden(Hm, X, Y); };
  }
  function abtasten(px, sw, sh, karte, W, H) {   // Karte auf einem Gitter, dazwischen linear; bilinear aus dem Foto
    const G = 16, gw = Math.ceil(W / G) + 1, gh = Math.ceil(H / G) + 1, X = new Float32Array(gw * gh), Y = new Float32Array(gw * gh), aus = new Uint8ClampedArray(W * H * 4);
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) { const p = karte(i * G / W, j * G / H); X[j * gw + i] = p[0]; Y[j * gw + i] = p[1]; }
    for (let y = 0; y < H; y++) { const j = (y / G) | 0, b = y / G - j;
      for (let i = 0; i < gw - 1; i++) { const p = j * gw + i, x0 = X[p] * (1 - b) + X[p + gw] * b, x1 = X[p + 1] * (1 - b) + X[p + gw + 1] * b, y0 = Y[p] * (1 - b) + Y[p + gw] * b, y1 = Y[p + 1] * (1 - b) + Y[p + gw + 1] * b;
        for (let k = 0, x = i * G; k < G && x < W; k++, x++) { const a = k / G, u = klemm(x0 + (x1 - x0) * a, 0, sw - 1.001), v = klemm(y0 + (y1 - y0) * a, 0, sh - 1.001), uu = u | 0, vv = v | 0, fx = u - uu, fy = v - vv, q = (vv * sw + uu) * 4, z = q + sw * 4, o = (y * W + x) * 4;
          const g00 = (1 - fx) * (1 - fy), g10 = fx * (1 - fy), g01 = (1 - fx) * fy, g11 = fx * fy;
          aus[o] = px[q] * g00 + px[q + 4] * g10 + px[z] * g01 + px[z + 4] * g11 + 0.5; aus[o + 1] = px[q + 1] * g00 + px[q + 5] * g10 + px[z + 1] * g01 + px[z + 5] * g11 + 0.5; aus[o + 2] = px[q + 2] * g00 + px[q + 6] * g10 + px[z + 2] * g01 + px[z + 6] * g11 + 0.5; aus[o + 3] = 255; } } }
    return aus;
  }
  function tinte(px, w, h) {   // Schrift = deutlich dunkler als das Papier ringsum
    const { L } = ebenen(px, w * h), bg = weich(schliessen(L, w, h, 9), w, h), T = new Uint8Array(w * h); for (let p = 0; p < T.length; p++) T[p] = L[p] < bg[p] * 0.76 ? 1 : 0; return T;
  }
  const zeilenschaerfe = (T, w, h) => { let s = 0, vor = 0, n = 0; for (let y = 0; y < h; y++) { let z = 0; for (let x = (w * 0.03) | 0; x < w * 0.97; x++) z += T[y * w + x]; s += (z - vor) ** 2; vor = z; n += z; } return n ? s / n : 0; };
  function neigungen(T, w, h) {   // örtliche Steigung der Zeilen je Kachel
    const KW = Math.round(w / 9), KH = Math.round(w / 12), aus = [];
    for (let y0 = (h * 0.015) | 0; y0 + KH < h * 0.985; y0 += KH >> 1) for (let x0 = (w * 0.02) | 0; x0 + KW < w * 0.98; x0 += KW >> 1) {
      const P = []; for (let y = y0; y < y0 + KH; y++) for (let x = x0; x < x0 + KW; x++) if (T[y * w + x]) P.push(x - x0 - KW / 2, y - y0);
      const n = P.length / 2; if (n < KW * KH * 0.02 || n > KW * KH * 0.4) continue;
      const O = Math.ceil(KW * 0.2) + 2, bins = new Float32Array(KH + 2 * O), wert = (s) => { bins.fill(0); for (let i = 0; i < P.length; i += 2) { const b = P[i + 1] - s * P[i] + O, k = b | 0, f = b - k; bins[k] += 1 - f; bins[k + 1] += f; } let z = 0; for (let i = 1; i < bins.length; i++) z += (bins[i] - bins[i - 1]) ** 2; return z / n; };
      let best = 0, bw = -1, sum = 0, m = 0; for (let s = -0.32; s <= 0.3201; s += 0.02) { const v = wert(s) * (1 - 0.35 * Math.abs(s)); sum += v; m++; if (v > bw) { bw = v; best = s; } }
      for (let s = best - 0.016, e = best + 0.0161; s <= e; s += 0.004) { const v = wert(s) * (1 - 0.35 * Math.abs(s)); if (v > bw) { bw = v; best = s; } }
      const sich = bw / (sum / m) - 1; if (sich > 0.35 && Math.abs(best) < 0.31) aus.push({ x: (x0 + KW / 2) / w * 2 - 1, y: (y0 + KH / 2) / h * 2 - 1, s: best, g: Math.min(2, sich) * Math.min(1, n / (KW * KH * 0.08)) });
    }
    return aus;
  }
  function wellenModell(N, w, h) {   // glatte Verschiebung y → y + D(x, y), deren Steigung zu den Zeilen passt
    if (N.length < 6) return null;
    const xs = N.map((n) => n.x), ys = N.map((n) => n.y), breit = Math.max(...xs) - Math.min(...xs), hoch = Math.max(...ys) - Math.min(...ys);
    const gx = N.length < 14 || breit < 0.7 ? 1 : N.length < 40 ? 3 : 5, gy = N.length < 30 || hoch < 0.6 ? 0 : N.length < 80 ? 1 : 2, B = [];
    for (let i = 1; i <= gx; i++) for (let j = 0; j <= gy; j++) B.push([i, j]);
    const m = B.length; let g = N.map((n) => n.g), k = null;
    for (let it = 0; it < 8; it++) {
      const A = Array.from({ length: m }, () => new Array(m).fill(0)), b = new Array(m).fill(0);
      N.forEach((n, z) => { const P = B.map(([i, j]) => LEGA[i](n.x) * LEG[j](n.y)); for (let r = 0; r < m; r++) { b[r] += g[z] * P[r] * n.s; for (let c = 0; c < m; c++) A[r][c] += g[z] * P[r] * P[c]; } });
      const G = g.reduce((a, v) => a + v, 0); B.forEach(([i, j], r) => { A[r][r] += G * 0.004 * i ** 2 * (1 + 3 * j) + 1e-9; });
      k = loesen(A, b); const res = N.map((n) => Math.abs(n.s - B.reduce((a, [i, j], r) => a + k[r] * LEGA[i](n.x) * LEG[j](n.y), 0)));
      const st = Math.max(0.006, 1.48 * res.slice().sort((p, q) => p - q)[res.length >> 1]); g = res.map((r, i) => { const u = r / (4 * st); return N[i].g * (u >= 1 ? 0 : (1 - u * u) ** 2); });
    }
    const f = w / (2 * h);   // Steigung in Bildpunkten → Anteil der Blatthöhe (x läuft −1…1)
    const D = (x, y) => { x = klemm(2 * x - 1, -1, 1); y = klemm(2 * y - 1, -1, 1); let s = 0; for (let r = 0; r < m; r++) s += k[r] * LEG[B[r][0]](x) * LEG[B[r][1]](y); return s * f; };
    let max = 0; for (let y = 0; y <= 1; y += 0.1) for (let x = 0; x <= 1; x += 0.05) max = Math.max(max, Math.abs(D(x, y)));
    return max > 0.15 ? null : { D, max };
  }

  /* Feinstufe: jede Textzeile und jede waagrechte Linie einzeln verfolgen, dann alle zusammen gerade ziehen.
     Punkte einer Zeile: c + D(x, c) = y. D glatt in x (Legendre) und in der Höhe (Dreiecksfunktionen); c ist je Zeile frei. */
  function zeilenFinden(T0, w, h) {
    const T = T0.slice(), lang = Math.round(w * 0.045);
    for (let x = 0; x < w; x++) for (let y = 0, a = 0; y <= h; y++) if (y === h || !T[y * w + x]) { if (y - a > lang) for (let k = a; k < y; k++) for (let d = -1; d <= 1; d++) if (x + d >= 0 && x + d < w && (d === 0 || T0[k * w + x + d])) T[k * w + x + d] = 0; a = y + 1; }   // senkrechte Linien trennen Kästen
    const Z = new Uint8Array(w * h), luecke = Math.round(w * 0.018);
    for (let y = 0; y < h; y++) { let l = -1e9; for (let x = 0; x < w; x++) if (T[y * w + x]) { if (x - l <= luecke) for (let k = Math.max(0, l); k < x; k++) Z[y * w + k] = 1; Z[y * w + x] = 1; l = x; } }
    const da = new Uint8Array(w * h), aus = [], st = [];
    for (let p0 = 0; p0 < w * h; p0++) { if (!Z[p0] || da[p0]) continue; const teil = []; st.push(p0); da[p0] = 1; let x0 = w, x1 = 0, y0 = h, y1 = 0;
      while (st.length) { const p = st.pop(), x = p % w, y = (p / w) | 0; teil.push(p); if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; for (const q of [x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (q >= 0 && q < w * h && Z[q] && !da[q]) { da[q] = 1; st.push(q); } }
      if (x1 - x0 < w * 0.1 || teil.length / (x1 - x0 + 1) > w * 0.035 || y1 < h * 0.012 || y0 > h * 0.988) continue;   // zu kurz, zu dick (Bild, Logo) oder Blattkante
      const B = Math.max(10, Math.round(w * 0.022)), nk = Math.ceil((x1 - x0 + 1) / B), S = Array.from({ length: nk }, () => ({ s: 0, n: 0, sp: new Map() }));
      for (const p of teil) if (T[p]) { const x = p % w, y = (p / w) | 0, k = S[((x - x0) / B) | 0]; k.s += y; k.n++; const u = k.sp.get(x); if (u === undefined || y > u) k.sp.set(x, y); }
      const P = []; S.forEach((k, i) => { if (k.sp.size < B * 0.4) return; const u = [...k.sp.values()].sort((a, b) => a - b); P.push([x0 + (i + 0.5) * B, 0.5 * u[(u.length * 0.5) | 0] + 0.5 * k.s / k.n]); });   // Grundlinie und Schwerpunkt gemittelt
      if (P.length >= 4) aus.push({ P, breit: x1 - x0, linie: teil.length / (x1 - x0 + 1) < 5 });
    }
    return aus;
  }
  function feinModell(Z, w, h, halt) {
    let n = 0; Z.forEach((z) => { n += z.P.length; }); if (Z.length < 4 || n < 40) return null;
Z = [...Z, ...halt.map((P) => ({ P, rand: true }))];   // Blattkanten halten die Ränder, wo kein Text steht
    const GX = 6, KY = klemm(Math.round(Z.length / 3), 3, 11), M = GX * KY, hut = (y) => { const v = klemm(y / h, 0, 0.9999) * (KY - 1), i = v | 0; return [i, 1 - v + i, v - i]; }, X = (x) => 2 * x / w - 1;
    const g = Z.map((z) => z.P.map(() => z.linie ? 3 : z.rand ? 0.3 : 1)); let k = new Float64Array(M), C = Z.map((z) => z.P.reduce((a, p) => a + p[1], 0) / z.P.length), streu = 0;
    const D = (x, y) => { const [i, a, b] = hut(y); let s = 0; const u = X(x); for (let q = 0; q < GX; q++) s += LEGF[q](u) * (k[i * GX + q] * a + k[Math.min(KY - 1, i + 1) * GX + q] * b); return s; };
    for (let it = 0; it < 10; it++) {
      const A = Array.from({ length: M }, () => new Array(M).fill(0)), b = new Array(M).fill(0);
      Z.forEach((z, l) => { const [i, a, c] = hut(C[l]), R = z.P.map(([x]) => { const u = X(x), o = []; for (let q = 0; q < GX; q++) { const v = LEGF[q](u); o.push(v * a, v * c); } return o; }), m = new Array(2 * GX).fill(0); let ym = 0, gs = 1e-9;
        z.P.forEach((p, e) => { const ge = g[l][e]; gs += ge; ym += ge * p[1]; R[e].forEach((v, q) => { m[q] += ge * v; }); }); ym /= gs; for (let q = 0; q < m.length; q++) m[q] /= gs;
        const ort = (q) => Math.min(KY - 1, i + (q & 1)) * GX + (q >> 1);
        z.P.forEach((p, e) => { const ge = g[l][e], r = R[e].map((v, q) => v - m[q]); for (let q = 0; q < r.length; q++) { const oq = ort(q); b[oq] += ge * r[q] * (p[1] - ym); for (let s = 0; s < r.length; s++) A[oq][ort(s)] += ge * r[q] * r[s]; } }); });
      const G = n / KY; for (let q = 0; q < GX; q++) { const s = G * (0.0006 * (q + 1) ** 4 + 0.002), u = G * 0.012 * (q + 1) ** 2;   // ruhig in x, benachbarte Höhen ähnlich
        for (let j = 0; j < KY; j++) { A[j * GX + q][j * GX + q] += s + 1e-6; if (j && j < KY - 1) { const I = [(j - 1) * GX + q, j * GX + q, (j + 1) * GX + q], c = [1, -2, 1]; for (let e = 0; e < 3; e++) for (let f2 = 0; f2 < 3; f2++) A[I[e]][I[f2]] += u * c[e] * c[f2]; } } }
      k = loesen(A, b); const rest = [];
      Z.forEach((z, l) => { let s = 0, gs = 1e-9; const v = z.P.map((p) => p[1] - D(p[0], C[l])); v.forEach((q, e) => { s += g[l][e] * q; gs += g[l][e]; }); const m = s / gs; C[l] = m; z.r = v.map((q) => q - m); if (!z.rand) rest.push(...z.r.map(Math.abs)); });
      rest.sort((a, b2) => a - b2); streu = Math.max(0.4, 1.48 * rest[rest.length >> 1]);
      Z.forEach((z, l) => { if (!z.rand) z.r.forEach((q, e) => { const u = q / (4.5 * streu); g[l][e] = (z.linie ? 3 : 1) * (Math.abs(u) >= 1 ? 0 : (1 - u * u) ** 2); }); });
    }
    let max = 0; for (let y = 0; y <= 1; y += 0.05) for (let x = 0; x <= 1; x += 0.05) max = Math.max(max, Math.abs(D(x * w, y * h)) / h);
    return max > 0.06 || !(max >= 0) ? null : { D: (x, y) => D(klemm(x, 0, 1) * w, klemm(y, 0, 1) * h) / h, max };
  }
  // Wie krumm sind die Zeilen noch? Mittlere Abweichung von der Waagrechten, über alle Zeilen (robust)
  function krumm(Z) { const a = []; for (const z of Z) { const m = z.P.map((p) => p[1]).sort((p, q) => p - q)[z.P.length >> 1]; let s = 0; const N = z.P.length, x = z.P.map((p) => p[0]), mx = x.reduce((p, q) => p + q, 0) / N; let sx = 0, sy = 0; for (const p of z.P) { sx += (p[0] - mx) ** 2; sy += (p[0] - mx) * klemm(p[1] - m, -12, 12); s += Math.min(12, Math.abs(p[1] - m)); } a.push(s / N + Math.abs(sy / sx) * z.breit / 2); } a.sort((p, q) => p - q); return a.length ? a.reduce((p, q) => p + q, 0) / a.length : 0; }

  /* Ganze Seite: Foto (RGBA) + Ecken → flache Seite. glatt=false: nur Perspektive. */
  function glaetten(px, W, H, ecken, { breite = 2480, glatt = true, hand = false } = {}) {
    const q1 = Math.max(abst(ecken[0], ecken[1]), abst(ecken[3], ecken[2])), verh = verhaeltnis(ecken, W, H), info = { bogen: 0, wellen: 0, dpi: 0 };
    const lang = Math.max(q1, Math.max(abst(ecken[0], ecken[3]), abst(ecken[1], ecken[2])) / verh);
    let AW = Math.max(300, Math.min(verh < 1 ? Math.round(breite * Math.SQRT2) : breite, Math.round(lang * 1.15))), AH = Math.round(AW * verh);
    if (AH > 5200) { AW = Math.round(AW * 5200 / AH); AH = 5200; }
    info.dpi = Math.round(lang / (verh < 1 ? 297 : 210) * 25.4);
    const nichts = () => 0; let kurven = [nichts, nichts, nichts, nichts]; const wellen = [];
    if (glatt) {
      const vb = verh < 1 ? 1270 : 900, vh = Math.round(vb * verh), kl = verkleinern(px, W, H, 2000), ek = ecken.map(([x, y]) => [x * kl.w / W, y * kl.h / H]);
      const probe = (k, w) => tinte(abtasten(kl.px, kl.w, kl.h, karteBauen(ek, k, w), vb, vh), vb, vh);
      const T00 = probe(kurven, []), start = zeilenschaerfe(T00, vb, vh);
      const kk = kantenKarte(px, W, H, ecken, false, hand), kn = kk.bogen >= 0.0035 ? kantenKarte(px, W, H, ecken, true, hand) : null;
      // Rechte und linke Kante gelten immer, mit Knicken: die Zeilen verraten nicht, ob die Spalten gerade stehen
      if (kn) for (const i of [1, 3]) kk.kurven[i] = kn.kurven[i];
      const nullen = [nichts, kk.kurven[1], nichts, kk.kurven[3]], T0 = kn ? probe(nullen, []) : T00;
      // Ein Weg: Kanten → grobe Wellen → Feinstufe je Zeile. Jeder Schritt wird nachgemessen und nur behalten, wenn die Zeilen gerader oder schärfer werden.
      const weg = (kurven, T, halt, bogen) => {
        let wert = zeilenschaerfe(T, vb, vh), wellen = [], gross = 0;
        for (let i = 0; i < 3; i++) {
          const m = wellenModell(neigungen(T, vb, vh), vb, vh); if (!m || m.max < 0.0006) break;
          const neu = [m.D, ...wellen], T2 = probe(kurven, neu), w2 = zeilenschaerfe(T2, vb, vh); if (w2 < wert * 1.01) break;
          wellen = neu; T = T2; wert = w2; gross = Math.max(gross, m.max);
        }
        // Blattkante oben/unten: wo liegt sie nach den Wellen? y suchen, das auf die Kante führt
        const kante = (ziel) => Array.from({ length: 24 }, (_, i) => { const x = (i + 0.5) / 24; let y = ziel; for (let n = 0; n < 8; n++) { let v = y; for (const w of wellen) v += w(x, v); y -= v - ziel; } return [x * vb, y * vh]; });
        let Z = zeilenFinden(T, vb, vh), kr = krumm(Z);
        for (let i = 0; i < 5; i++) {
          const h = [halt[0] && kante(0), halt[2] && kante(1)].filter(Boolean); let n = null;
          for (const stuetze of h.length ? [h, []] : [[]]) {   // passt die Kante nicht zu den Zeilen, zählt nur der Text
            const m = feinModell(Z, vb, vh, stuetze); if (!m || m.max < 0.0002) continue;
            const neu = [m.D, ...wellen], T2 = probe(kurven, neu), Z2 = zeilenFinden(T2, vb, vh), k2 = krumm(Z2), w2 = zeilenschaerfe(T2, vb, vh);
            if (k2 <= kr * 0.97 && Z2.length >= Z.length * 0.8 && w2 >= wert * 0.97) { n = { neu, T2, Z2, k2, w2, max: m.max }; break; }
          }
          if (!n) break; const { neu, T2, Z2, k2, w2 } = n, m = n;
          const fertig = k2 > kr * 0.92; wellen = neu; T = T2; Z = Z2; kr = k2; wert = Math.max(wert, w2); gross = Math.max(gross, m.max); if (fertig) break;
        }
        return { kurven, wellen, wert, bogen, gross, kr };
      };
      let bester = null; const nimm = (w, vorzug) => { if (!bester || w.wert > bester.wert * vorzug) bester = w; };
      if (kk.bogen >= 0.0035) { const Tk = probe(kk.kurven, []), Tn = probe(kn.kurven, []), fein = zeilenschaerfe(Tn, vb, vh) > zeilenschaerfe(Tk, vb, vh) * 1.02; nimm(fein ? weg(kn.kurven, Tn, kn.gut, kn.bogen) : weg(kk.kurven, Tk, kk.gut, kk.bogen), 1); if (bester.wert < start * 1.5) nimm(weg(nullen, T0, [], 0), 1.03); }
      else nimm(weg(nullen, T0, kk.gut, 0), 1);
      kurven = bester.kurven; wellen.push(...bester.wellen); info.bogen = bester.bogen; info.wellen = bester.gross; info.krumm = bester.kr; const wert = bester.wert;
      info.gewinn = start ? wert / start : 1;
    }
    const karte = karteBauen(ecken, kurven, wellen);
    return { px: abtasten(px, W, H, karte, AW, AH), w: AW, h: AH, karte, info };
  }

  /* Schärfe 0…1: wie steil sind die Schriftkanten? Verwackelt/unscharf liegt niedrig. */
  function schaerfe(px, w, h) {
    const a = [], x0 = (w * 0.08) | 0, x1 = (w * 0.92) | 0;
    for (let y = (h * 0.08) | 0; y < h * 0.92; y += 7) for (let x = x0; x < x1; x++) { const p = (y * w + x) * 4 + 1, d = Math.abs(px[p + 12] - px[p - 12]); if (d > 45) a.push(Math.max(Math.abs(px[p + 4] - px[p]), Math.abs(px[p] - px[p - 4])) / d); }
    if (a.length < 300) return null; a.sort((p, q) => p - q); return a[(a.length * 0.7) | 0];
  }

  globalThis.SCANRECHNEN = { viereck, eckenFoto, enthaelt, tischWeg, glaetten, verhaeltnis, schaerfe, verkleinern, homographie, anwenden };
})();
