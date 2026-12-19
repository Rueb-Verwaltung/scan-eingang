/* Büro – Kamera-Scan (Prototyp, C98)
   Foto aufnehmen → Blattkanten automatisch finden (von Hand verschiebbar) → gerade ziehen → Kontrast „Dokument“
   → Texterkennung auf dem Gerät (Tesseract, Deutsch, nichts geht an fremde Server) → PDF mit unsichtbarer Textebene
   → Originalfoto unverändert als letzte Seite → Upload in den Scan-Ordner. Danach greifen dieselben Regeln wie beim ScanSnap.
   Alles läuft im Browser; Bilder werden nirgends zwischengespeichert. */
(function () {
  const MAX_ARBEIT = 4096;    // längste Seite, mit der gerechnet wird (volle Handy-Auflösung)
  const AUS_BREITE = 2480;    // Breite der fertigen Seite (300 dpi bei A4, wie ein Scanner)
  const SUCH = 480;           // Bildgröße für die Kantensuche

  /* ---------- Bild laden ---------- */
  async function bildLaden(datei) {
    let quelle;
    try { quelle = await createImageBitmap(datei, { imageOrientation: "from-image" }); }
    catch { quelle = await new Promise((ok, fehl) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fehl; i.src = URL.createObjectURL(datei); }); }
    const w = quelle.width, h = quelle.height, f = Math.min(1, MAX_ARBEIT / Math.max(w, h));
    const c = document.createElement("canvas"); c.width = Math.round(w * f); c.height = Math.round(h * f);
    c.getContext("2d").drawImage(quelle, 0, 0, c.width, c.height);
    quelle.close?.();
    return c;
  }

  /* ---------- Kanten finden: hellste große Fläche (Papier) → vier Ecken ---------- */
  function eckenFinden(canvas) {
    const f = SUCH / Math.max(canvas.width, canvas.height);
    const w = Math.max(8, Math.round(canvas.width * f)), h = Math.max(8, Math.round(canvas.height * f));
    const c = document.createElement("canvas"); c.width = w; c.height = h;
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
    const c = document.createElement("canvas"); c.width = W; c.height = H; c.getContext("2d").putImageData(aus, 0, 0);
    return c;
  }

  /* ---------- Aufbereitung wie ein Scanner ----------
     1. Papierhelligkeit je Bildbereich schätzen (Text herausgefiltert) und herausrechnen → Schatten, Falten, Lichtverlauf weg
     2. leicht schärfen  3. Tonkurve: Papier reinweiß, Schrift satt schwarz, Kantenglättung bleibt
     4. Staubpunkte entfernen  5. Schräglage gerade drehen  6. schmaler weißer Rand gegen Kantenreste */
  const lum = (d, i) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  function hintergrund(L, W, H) {
    const F = 8, w = Math.ceil(W / F), h = Math.ceil(H / F);
    let k = new Float32Array(w * h);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = ((y / F) | 0) * w + ((x / F) | 0); if (L[y * W + x] > k[i]) k[i] = L[y * W + x]; }
    // Maximum über 7×7 Kacheln (≈ 56 px): Schrift verschwindet, Papier bleibt
    const max = (q, r) => { const o = new Float32Array(w * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let m = 0; for (let dy = -r; dy <= r; dy++) { const yy = y + dy; if (yy < 0 || yy >= h) continue; for (let dx = -r; dx <= r; dx++) { const xx = x + dx; if (xx >= 0 && xx < w && q[yy * w + xx] > m) m = q[yy * w + xx]; } } o[y * w + x] = m; } return o; };
    const glatt = (q) => { const o = new Float32Array(w * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0, n = 0; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const yy = y + dy, xx = x + dx; if (yy >= 0 && yy < h && xx >= 0 && xx < w) { s += q[yy * w + xx]; n++; } } o[y * w + x] = s / n; } return o; };
    k = glatt(glatt(max(k, 3)));
    return (x, y) => { const fx = Math.min(w - 1.001, Math.max(0, x / F - 0.5)), fy = Math.min(h - 1.001, Math.max(0, y / F - 0.5)), x0 = fx | 0, y0 = fy | 0, ax = fx - x0, ay = fy - y0, x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
      return Math.max(30, (k[y0 * w + x0] * (1 - ax) + k[y0 * w + x1] * ax) * (1 - ay) + (k[y1 * w + x0] * (1 - ax) + k[y1 * w + x1] * ax) * ay); };
  }
  function verbessern(canvas, modus) {
    const W = canvas.width, H = canvas.height, g = canvas.getContext("2d", { willReadFrequently: true });
    const bild = g.getImageData(0, 0, W, H), d = bild.data, n = W * H;
    const L = new Float32Array(n); for (let p = 0; p < n; p++) L[p] = lum(d, p * 4);
    const bg = hintergrund(L, W, H);
    const N = new Float32Array(n);   // 0 = schwarz, 1 = Papier
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) N[y * W + x] = Math.min(1.2, L[y * W + x] / bg(x, y));
    if (modus === "farbe") {
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const p = y * W + x, i = p * 4, f = 255 / bg(x, y) * 1.02;
        for (let c = 0; c < 3; c++) { let v = d[i + c] * f / 255; v = v > 0.93 ? 1 : Math.pow(Math.max(0, v / 0.93), 1.25); d[i + c] = Math.round(v * 255); } }
    } else {
      const S = new Float32Array(n);   // Schärfen (Unscharf-Maske 3×3)
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const p = y * W + x;
        if (x === 0 || y === 0 || x === W - 1 || y === H - 1) { S[p] = N[p]; continue; }
        const m = (N[p - 1] + N[p + 1] + N[p - W] + N[p + W] + N[p - W - 1] + N[p - W + 1] + N[p + W - 1] + N[p + W + 1] + N[p]) / 9;
        S[p] = N[p] + 0.6 * (N[p] - m); }
      const WEISS = 0.86, SCHWARZ = 0.32;
      for (let p = 0; p < n; p++) { let v = (S[p] - SCHWARZ) / (WEISS - SCHWARZ); v = v >= 1 ? 1 : v <= 0 ? 0 : Math.pow(v, 1.35); L[p] = v * 255; }
      // Staubpunkte: einzelne dunkle Pixel ohne dunkle Nachbarn → weiß
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const p = y * W + x; if (L[p] > 160) continue;
        let nb = 0; for (const q of [p - 1, p + 1, p - W, p + W, p - W - 1, p - W + 1, p + W - 1, p + W + 1]) if (L[q] < 200) nb++;
        if (nb <= 1) L[p] = 255; }
      for (let p = 0; p < n; p++) { const i = p * 4; d[i] = d[i + 1] = d[i + 2] = L[p]; }
    }
    // schmaler weißer Rand (1 %) gegen Reste der Tischkante
    const r = Math.round(W * 0.01);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (x < r || y < r || x >= W - r || y >= H - r) { const i = (y * W + x) * 4; d[i] = d[i + 1] = d[i + 2] = 255; }
    g.putImageData(bild, 0, 0);
    return begradigen(canvas);
  }
  // Schräglage aus den Textzeilen bestimmen (Projektionsprofil, ±4°) und gerade drehen
  function schraeglage(canvas) {
    const f = Math.min(1, 900 / canvas.width), w = Math.round(canvas.width * f), h = Math.round(canvas.height * f);
    const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(canvas, 0, 0, w, h);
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
    const c = document.createElement("canvas"); c.width = canvas.width; c.height = canvas.height;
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
    const c = document.createElement("canvas"); c.width = bmp.width; c.height = bmp.height; c.getContext("2d").drawImage(bmp, 0, 0); bmp.close?.();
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
  const jpegVon = (canvas, q = 0.82) => new Promise((ok) => canvas.toBlob(async (b) => ok(new Uint8Array(await b.arrayBuffer())), "image/jpeg", q));

  /* ---------- Ecken von Hand verschieben ---------- */
  function eckenEditor(box, canvas, ecken, aendern) {
    box.innerHTML = `<div class="ks-bild"><canvas></canvas><svg class="ks-rahmen"></svg>${ecken.map((_, i) => `<span class="ks-ecke" data-i="${i}"></span>`).join("")}</div>`;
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
      e.preventDefault(); g.setPointerCapture(e.pointerId); g.classList.add("aktiv");
      const r = anzeige.getBoundingClientRect(), i = +g.dataset.i;
      const bewegen = (ev) => { ecken[i] = [Math.max(0, Math.min(canvas.width, (ev.clientX - r.left) / r.width * canvas.width)), Math.max(0, Math.min(canvas.height, (ev.clientY - r.top) / r.height * canvas.height))]; zeichnen(); aendern && aendern(); };
      const los = () => { g.classList.remove("aktiv"); g.removeEventListener("pointermove", bewegen); g.removeEventListener("pointerup", los); g.removeEventListener("pointercancel", los); };
      g.addEventListener("pointermove", bewegen); g.addEventListener("pointerup", los); g.addEventListener("pointercancel", los);
    }));
    zeichnen();
  }

  window.KAMERA = { bildLaden, eckenFinden, homographie, entzerren, verbessern, schraeglage, ocr, pdfBauen, jpegVon, eckenEditor, originalSeite, jpegInfo };
})();
