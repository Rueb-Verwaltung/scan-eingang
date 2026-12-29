/* Büro – Scanner mit Live-Kamera (C133): Rahmen in Echtzeit, Aufnahme nur per Knopf, Seiten in Serie, prüfen, bestätigen, ablegen.
   Fotos bleiben im Arbeitsspeicher: nichts in der Galerie, nichts im Gerätespeicher, nichts im OneDrive vor der Bestätigung. */
(function () {
  "use strict";
  const V = "?v=7", SUCH = 256;
  const warte = (ms) => new Promise((r) => setTimeout(r, ms));
  const icon = { zu: "M6 6l12 12M18 6L6 18", licht: "M13 3L6 13.5h5L10 21l8-11h-5.5z", bild: "M4 5h16v14H4zM4 16l5-5 4 4 2.5-2.5L20 17M15.5 9h.01", drehen: "M19 12a7 7 0 1 1-2.2-5.1M19 4v4h-4", links: "M15 5l-7 7 7 7", rechts: "M9 5l7 7-7 7", weg: "M4 7h16M9.5 7V4.5h5V7M6 7l1 13h10l1-13", kamera: "M4 8h3.5L9 5.5h6L16.5 8H20v11H4zM12 10a3.3 3.3 0 1 0 0 6.6 3.3 3.3 0 0 0 0-6.6z" };
  const svg = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icon[n]}"/></svg>`;

  /* ---------- Hintergrund-Prozesse ---------- */
  function werker() {
    let w = null, nr = 0; const offen = new Map();
    const platt = (grund) => { for (const o of offen.values()) o.fehl(new Error(grund)); offen.clear(); w?.terminate(); w = null; };
    return {
      ruf(daten, transfer) { return new Promise((ok, fehl) => {
        try { if (!w) { w = new Worker("scan-werker.js" + V); w.onmessage = (e) => { const o = offen.get(e.data.nr); offen.delete(e.data.nr); if (o) e.data.fehler ? o.fehl(new Error(e.data.fehler)) : o.ok(e.data.erg); }; w.onerror = () => platt("Hintergrund-Prozess nicht verfügbar"); } }
        catch (f) { fehl(f); return; }
        offen.set(++nr, { ok, fehl }); w.postMessage({ nr, ...daten }, transfer || []); }); },
      ende() { platt("beendet"); },
    };
  }

  function starten() {
    const live = werker(), rechner = werker();
    let seiten = [], ansicht = "kamera", bearbeitet = null, tauscht = null, strom = null, spur = null, takt = 0, beendet = false, zuNr = 0, ocrKette = Promise.resolve(), rechenKette = Promise.resolve();
    const dlg = document.createElement("dialog"); dlg.className = "scanner"; dlg.id = "scanner"; dlg.setAttribute("aria-label", "Dokument scannen");
    document.getElementById("dlg").before(dlg);   // vor den Blättern: „Zurück“ schließt immer das oberste zuerst
    const q = (s) => dlg.querySelector(s), qq = (s) => [...dlg.querySelectorAll(s)];

    /* ---------- Schließen und Zurück ---------- */
    async function beenden(ohneFrage) {
      if (beendet) return;
      if (!ohneFrage && seiten.length && !(await frage("Scan verwerfen?", `${seiten.length === 1 ? "Die aufgenommene Seite ist" : `Die ${seiten.length} aufgenommenen Seiten sind`} noch nicht abgelegt und ${seiten.length === 1 ? "geht" : "gehen"} verloren.`, { ja: "Verwerfen" }))) return;
      beendet = true; kameraAus(); live.ende(); rechner.ende(); seiten.forEach(freigeben); seiten = [];
      removeEventListener("beforeunload", warnen); document.removeEventListener("visibilitychange", sichtbar);
      if (dlg.open) dlg.close(); dlg.remove();
    }
    function zurueck() { if (ansicht === "seite") zeigeSeiten(); else if (ansicht === "kamera" && seiten.length) zeigeSeiten(); else beenden(); }
    dlg.addEventListener("cancel", (e) => { e.preventDefault(); zurueck(); });
    dlg.addEventListener("close", () => { if (beendet) return; setTimeout(() => { if (beendet) return; dlg.showModal(); zurueck(); }, 60); });   // Zurück-Geste: nie Seiten verlieren
    const warnen = (e) => { if (seiten.length) { e.preventDefault(); e.returnValue = ""; } };
    addEventListener("beforeunload", warnen);
    const sichtbar = () => { if (document.hidden) kameraAus(); else if (ansicht === "kamera" && !beendet) kameraAn(); };
    document.addEventListener("visibilitychange", sichtbar);
    const freigeben = (s) => { if (s.url) URL.revokeObjectURL(s.url); s.url = null; s.lauf = -1; };

    /* ---------- Seite im Hintergrund aufbereiten, danach Text erkennen ---------- */
    function rechnen(s) {
      const lauf = s.lauf = ++zuNr; s.stand = "laeuft"; s.text = null; s.woerter = []; s.ocrErg = null; kachel(s);
      s.fertig = rechenKette = rechenKette.catch(() => {}).then(async () => {
        if (s.lauf !== lauf) return;
        const auftrag = { blob: s.blob, ecken: s.ecken, hinweis: s.hinweis, hilfe: s.hilfe, modus: s.modus, glatt: s.glatt, dreh: s.dreh, hand: !!s.vonHand };
        let e; try { e = await rechner.ruf({ typ: "seite", auftrag }); } catch (f) { if (beendet) return; console.warn("Scanner im Vordergrund", f); await warte(30); e = await SCANSEITE(auftrag); }
        if (s.lauf !== lauf) return;
        if (s.url) URL.revokeObjectURL(s.url);
        Object.assign(s, { jpeg: e.jpeg, w: e.w, h: e.h, ecken: e.ecken, sicher: s.vonHand || e.sicher, schaerfe: e.schaerfe, dpi: e.dpi, geglaettet: e.geglaettet, weg: e.weg, stand: "fertig" });
        s.url = URL.createObjectURL(new Blob([e.jpeg], { type: "image/jpeg" })); kachel(s);
        if (LS.get("kameraText") !== "aus") textErkennen(s, lauf);
      }).catch((f) => { if (s.lauf === lauf) { s.stand = "fehler"; console.error(f); kachel(s); } });
    }
    function textErkennen(s, lauf) {
      s.ocr = ocrKette = ocrKette.catch(() => {}).then(async () => { if (s.lauf !== lauf) return;
        try { const o = await KAMERA.ocr(new Blob([s.jpeg], { type: "image/jpeg" }), null, ansicht === "kamera"); if (s.lauf === lauf) { s.text = o.text; s.woerter = o.woerter; s.ocrErg = o.stellen ? BELEG.ausOcr(o) : null; } } catch (f) { console.warn("OCR", f); } });
    }
    const entfernt = (w) => { const l = w ? [w.finger && "Finger", w.loecher && "Lochung", w.knicke && "Knick"].filter(Boolean) : []; return l.length ? `, entfernt: ${l.join(", ")}` : ""; };
    function neueSeite(blob, hinweis, hilfe) {
      const s = { blob, hinweis, hilfe, ecken: null, modus: seiten.length ? seiten[seiten.length - 1].modus : "digital", glatt: true, dreh: 0, stand: "laeuft", woerter: [] };
      if (tauscht) { const i = seiten.indexOf(tauscht); freigeben(tauscht); seiten[i] = s; tauscht = null; } else seiten.push(s);
      rechnen(s); return s;
    }

    /* ---------- Ansicht 1: Live-Kamera ---------- */
    function zeigeKamera() {
      ansicht = "kamera";
      dlg.innerHTML = `<div class="sc-bild"><video playsinline muted autoplay></video><svg class="sc-rahmen" preserveAspectRatio="xMidYMid meet"><polygon hidden /><g></g></svg><div class="sc-blitz"></div><div class="sc-fehler" hidden></div></div>
        <p class="sc-hinweis" role="status" aria-live="polite">Kamera startet …</p>
        <div class="sc-unten"><div class="sc-reihe"><button type="button" class="sc-knopf" data-k="licht" aria-pressed="false" hidden>${svg("licht")}Licht</button><button type="button" class="sc-knopf" data-k="datei">${svg("bild")}Foto wählen</button><button type="button" class="sc-knopf" data-k="zurueck" hidden>${svg("drehen")}Zurücksetzen</button></div>
        <div class="sc-reihe sc-haupt"><button type="button" class="sc-rund" data-k="zu" aria-label="Schließen">${svg("zu")}</button><button type="button" class="sc-ausloeser" data-k="foto" aria-label="Aufnehmen"><i></i></button><button type="button" class="sc-stapel" data-k="fertig" hidden aria-label="Seiten prüfen"><img alt=""><b></b></button></div></div>`;
      q('[data-k="zu"]').onclick = () => (tauscht ? (tauscht = null, zeigeSeiten()) : beenden());
      q('[data-k="fertig"]').onclick = () => { tauscht = null; zeigeSeiten(); };
      q('[data-k="foto"]').onclick = () => (strom ? ausloesen() : dateiWaehlen(true));
      q('[data-k="datei"]').onclick = () => dateiWaehlen(false);
      q('[data-k="licht"]').onclick = async (e) => { const b = e.currentTarget, an = b.getAttribute("aria-pressed") !== "true"; try { await spur.applyConstraints({ advanced: [{ torch: an }] }); b.setAttribute("aria-pressed", an); } catch { b.hidden = true; } };
      q('[data-k="zurueck"]').onclick = () => { hilfeWeg(); rahmen = null; hinweis("Randerkennung arbeitet wieder allein"); };
      q(".sc-bild").onclick = tippen;
      if (!dlg.open) dlg.showModal();
      hilfeWeg(); stapel(); kameraAn();
    }
    const hinweis = (t) => { const h = q(".sc-hinweis"); if (h && h.textContent !== t) h.textContent = t; };
    function stapel() { const b = q(".sc-stapel"); if (!b) return; b.hidden = !seiten.length; const l = [...seiten].reverse().find((s) => s.url); b.querySelector("img").src = l ? l.url : "data:image/gif;base64,R0lGODlhAQABAAAAACw="; b.querySelector("b").textContent = `Fertig · ${seiten.length}`; }
    async function kameraAn() {
      const marke = ++takt; stromAus();
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error(), { name: "NotFoundError" });
        const foto = "ImageCapture" in window && "takePhoto" in ImageCapture.prototype;   // Android: Vorschau klein, Foto voll. iPhone: Videobild selbst so groß wie möglich
        const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: foto ? 1920 : 4032 }, height: { ideal: foto ? 1440 : 3024 } } });
        if (marke !== takt || ansicht !== "kamera" || beendet) { s.getTracks().forEach((t) => t.stop()); return; }
        strom = s; spur = s.getVideoTracks()[0]; const v = q("video"); v.srcObject = s; await v.play().catch(() => {});
        const kann = spur.getCapabilities?.() || {}; if (kann.torch) q('[data-k="licht"]').hidden = false;
        if (kann.focusMode?.includes("continuous")) spur.applyConstraints({ advanced: [{ focusMode: "continuous" }] }).catch(() => {});
        hinweis("Blatt ins Bild halten"); schleife(marke);
      } catch (f) { if (marke !== takt || beendet) return; console.warn("Kamera", f); hinweis("");
        const b = q(".sc-fehler"); b.hidden = false; b.innerHTML = `<p><b>${f.name === "NotAllowedError" ? "Kamera ist nicht freigegeben." : "Die Live-Kamera ist hier nicht verfügbar."}</b></p><p>${f.name === "NotAllowedError" ? "In den Website-Einstellungen des Browsers die Kamera für rueb-verwaltung.github.io erlauben, dann neu öffnen." : ""} Der runde Knopf öffnet ersatzweise die Kamera-App. Je nach Handy speichert die Kamera-App das Foto dann zusätzlich in der Galerie.</p>`; }
    }
    function stromAus() { strom?.getTracks().forEach((t) => t.stop()); strom = spur = null; }
    function kameraAus() { takt++; stromAus(); }

    /* Mithelfen durch Tippen (C217). Tippen neben den Rahmen: diese Stelle gehört auch zum Blatt (z. B. hinter einer Falte).
       Tippen auf eine Ecke, oder wenn das nicht reicht: Ecken von Hand, sie wandern mit dem Bild mit. Gilt nur für das aktuelle Blatt. */
    let tipps = [], hand = null, punkte = [], eckenModus = false, bildJetzt = null;   // tipps: { p, uv }  hand: vier verfolgte Ecken { p, muster }  punkte: bisher getippte Ecken; alles in 0…1
    const RE = () => globalThis.SCANRECHNEN, EINS = [[0, 0], [1, 0], [1, 1], [0, 1]];
    function hilfeWeg() { tipps = []; hand = null; punkte = []; eckenModus = false; zeigeHilfe(); }
    function zeigeHilfe() {
      const g = q(".sc-rahmen g"), v = q("video"); if (!g) return; const VW = v.videoWidth || 1, VH = v.videoHeight || 1, l = hand ? hand.map((h) => h.p) : [...tipps.map((t) => t.p), ...punkte.map((h) => h.p)], r = Math.max(VW, VH) * 0.012;
      while (g.childNodes.length > l.length) g.lastChild.remove(); while (g.childNodes.length < l.length) g.append(document.createElementNS("http://www.w3.org/2000/svg", "circle"));
      l.forEach((p, i) => { const c = g.childNodes[i]; c.setAttribute("cx", p[0] * VW); c.setAttribute("cy", p[1] * VH); c.setAttribute("r", r); });
      q('[data-k="zurueck"]').hidden = !l.length && !eckenModus; q(".sc-rahmen polygon").classList.toggle("hand", !!hand);
    }
    const eckeMerken = (p) => ({ p, muster: bildJetzt && muster(bildJetzt, p), fehlt: 0 });
    function tippen(e) {
      const v = q("video"); if (!strom || knipst || !v?.videoWidth || !bildJetzt) return;
      const b = v.getBoundingClientRect(), VW = v.videoWidth, VH = v.videoHeight, k = Math.min(b.width / VW, b.height / VH), x = (e.clientX - b.left - (b.width - VW * k) / 2) / (VW * k), y = (e.clientY - b.top - (b.height - VH * k) / 2) / (VH * k);
      if (x < 0 || y < 0 || x > 1 || y > 1) return; const p = [x, y]; try { navigator.vibrate?.(15); } catch {}
      const weite = (a) => Math.hypot((a[0] - x) * VW, (a[1] - y) * VH) / Math.max(VW, VH), ecken = hand ? hand.map((h) => h.p) : rahmen;
      if (ecken) { let i = 0; ecken.forEach((a, j) => { if (weite(a) < weite(ecken[i])) i = j; });
        if (hand || eckenModus || weite(ecken[i]) < 0.05) { hand = ecken.map((a, j) => (hand && j !== i ? hand[j] : eckeMerken(j === i ? p : a.slice()))); tipps = []; eckenModus = false; rahmen = hand.map((h) => h.p); hinweis("Ecke gesetzt. Weitere Ecke antippen oder Knopf drücken"); }
        else if (RE().enthaelt(ecken, x, y)) hinweis("Das gehört schon zum Blatt. Fehlt ein Teil, dort antippen");
        else { tipps.push({ p, uv: null, neu: true, versuch: 0 }); hinweis("Wird geprüft …"); }
      } else if (eckenModus) { punkte.push(eckeMerken(p)); if (punkte.length === 4) { const mx = punkte.reduce((s, h) => s + h.p[0], 0) / 4, my = punkte.reduce((s, h) => s + h.p[1], 0) / 4, l = punkte.slice().sort((a, c) => Math.atan2(a.p[1] - my, a.p[0] - mx) - Math.atan2(c.p[1] - my, c.p[0] - mx)); let n = 0; l.forEach((h, i) => { if (h.p[0] + h.p[1] < l[n].p[0] + l[n].p[1]) n = i; }); hand = [0, 1, 2, 3].map((i) => l[(n + i) % 4]); punkte = []; eckenModus = false; rahmen = hand.map((h) => h.p); hinweis("Ecken gesetzt. Zum Aufnehmen Knopf drücken"); } else hinweis(`Ecke ${punkte.length} von 4 gesetzt. Nächste Ecke antippen`); }
      else { tipps = [{ p, uv: null, neu: true, versuch: 0 }]; hinweis("Wird geprüft …"); }
      weg = 0; hilfeBis = performance.now() + 2500; zeigeHilfe();
    }
    // Ecken von Hand folgen dem Bild: kleiner Bildausschnitt um die Ecke wird im nächsten Bild wiedergesucht
    const MU = 8;
    function muster(b, p) { const x0 = Math.round(p[0] * b.w), y0 = Math.round(p[1] * b.h), m = new Float32Array((2 * MU + 1) ** 2); let s = 0, n = 0; for (let y = -MU; y <= MU; y++) for (let x = -MU; x <= MU; x++) { const v = b.g[Math.min(b.h - 1, Math.max(0, y0 + y)) * b.w + Math.min(b.w - 1, Math.max(0, x0 + x))]; m[n++] = v; s += v; } s /= n; for (let i = 0; i < n; i++) m[i] -= s; return m; }
    function verfolgen(b, h) {
      let best = 1e9, bx = 0, by = 0; const px = h.p[0] * b.w, py = h.p[1] * b.h, W = 12;
      for (let dy = -W; dy <= W; dy++) for (let dx = -W; dx <= W; dx++) { const m = muster(b, [(px + dx) / b.w, (py + dy) / b.h]); let s = 0; for (let i = 0; i < m.length; i += 2) s += Math.abs(m[i] - h.muster[i]); s = s * 2 / m.length + 0.12 * Math.hypot(dx, dy); if (s < best) { best = s; bx = dx; by = dy; } }
      let kraft = 0; for (const v of h.muster) kraft += Math.abs(v); kraft /= h.muster.length;
      return { dx: bx, dy: by, gut: best < Math.max(7, kraft * 0.6) };
    }
    function handFolgen(b) {   // false: Blatt ist weg
      const l = hand || punkte, z = l.map((h) => (h.muster ? verfolgen(b, h) : { gut: false })), gut = z.filter((a) => a.gut), mitte = (k) => gut.map((a) => a[k]).sort((a, c) => a - c)[gut.length >> 1] || 0, mx = mitte("dx"), my = mitte("dy");
      l.forEach((h, i) => { const a = z[i], ok = a.gut && Math.hypot(a.dx - mx, a.dy - my) < 7; h.fehlt = ok ? 0 : h.fehlt + 1; h.p = [h.p[0] + (ok ? a.dx : mx) / b.w, h.p[1] + (ok ? a.dy : my) / b.h]; });
      return l.filter((h) => h.fehlt > 12).length < Math.max(2, l.length - 1);
    }

    // Ausgelöst wird nur von Hand (runder Knopf); die Schleife zeigt nur Rahmen und Hinweise
    let rahmen = null, ruhigSeit = 0, hilfeBis = 0, weg = 0, knipst = false, zuletzt = -1e9;
    async function schleife(marke) {
      const v = q("video"), poly = q(".sc-rahmen polygon"), sv = q(".sc-rahmen"); let c = null, g = null; weg = 0; rahmen = null; ruhigSeit = 0;
      while (marke === takt && !beendet) {
        const t0 = performance.now(), VW = v.videoWidth, VH = v.videoHeight;
        if (VW && !knipst && v.readyState >= 2) {
          const f = SUCH / Math.max(VW, VH), w = Math.round(VW * f), h = Math.round(VH * f);
          if (!c || c.width !== w || c.height !== h) { c = KAMERA.leinwand(w, h); g = c.getContext("2d", { willReadFrequently: true }); g.imageSmoothingQuality = "medium"; sv.setAttribute("viewBox", `0 0 ${VW} ${VH}`); }
          g.drawImage(v, 0, 0, w, h); const bild = g.getImageData(0, 0, w, h); let e = null;
          bildJetzt = { w, h, g: grau(bild.data, w * h) };
          if (hand || punkte.length) { if (!handFolgen(bildJetzt)) { hilfeWeg(); rahmen = null; hinweis("Blatt verloren. Randerkennung arbeitet wieder allein"); hilfeBis = performance.now() + 2000; } else { if (hand) { rahmen = hand.map((a) => a.p); malen(poly, VW, VH); poly.classList.remove("ruhig"); if (performance.now() > hilfeBis) hinweis("Ecken von Hand. Zum Aufnehmen Knopf drücken"); } zeigeHilfe(); } await warte(Math.max(25, 90 - (performance.now() - t0))); continue; }
          if (eckenModus && !rahmen) { await warte(90); continue; }
          const T = tipps.slice(), stellen = T.length ? T.map((t) => [t.p[0] * w, t.p[1] * h]) : undefined;
          try { e = await live.ruf({ typ: "live", px: bild.data.buffer, w, h, tipps: stellen }, [bild.data.buffer]); } catch { if (marke !== takt) return; const b2 = g.getImageData(0, 0, w, h), r = SCANRECHNEN.viereck(b2.data, w, h, stellen); e = r && { ecken: r.ecken.map(([x, y]) => [x / w, y / h]), sicher: r.sicher, flaeche: r.flaeche }; await warte(120); }
          if (marke !== takt) return;
          if (hand || punkte.length || knipst) continue;   // inzwischen getippt oder aufgenommen
          const jetzt = performance.now(), drin = e && T.every((t) => RE().enthaelt(e.ecken, t.p[0], t.p[1], 0.02)), neu = tipps.find((t) => t.neu && T.includes(t));
          if (neu) { if (drin) { neu.neu = false; hinweis("Erweitert. Fehlt noch etwas, dort antippen"); hilfeBis = jetzt + 2500; rahmen = null; }
            else if (++neu.versuch >= 4) { tipps = tipps.filter((t) => t !== neu); eckenModus = true; hinweis(rahmen ? "Kante hier nicht zu sehen. Bitte die fehlende Ecke antippen" : "Blatt nicht erkannt. Bitte die vier Ecken nacheinander antippen"); hilfeBis = jetzt + 6000; zeigeHilfe(); continue; }
            else continue; }
          const gut = e && drin && (T.length || (e.sicher && e.flaeche > 0.12));
          if (gut) {
            weg = 0; const weit = rahmen ? Math.max(...e.ecken.map((p, i) => Math.hypot(p[0] - rahmen[i][0], p[1] - rahmen[i][1]))) : 1;
            if (weit > 0.022) ruhigSeit = jetzt;
            const k = weit > 0.08 ? 1 : 0.45; rahmen = rahmen ? rahmen.map((p, i) => [p[0] + (e.ecken[i][0] - p[0]) * k, p[1] + (e.ecken[i][1] - p[1]) * k]) : e.ecken;
            malen(poly, VW, VH);
            if (tipps.length) { const hin = RE().homographie(rahmen, EINS), zurueck = RE().homographie(EINS, rahmen); tipps.forEach((t) => { if (t.uv) t.p = RE().anwenden(zurueck, ...t.uv); else if (!t.neu) t.uv = RE().anwenden(hin, ...t.p); }); zeigeHilfe(); }   // angetippte Stellen wandern mit dem Blatt mit
            poly.classList.toggle("ruhig", jetzt - ruhigSeit > 250);
            if (jetzt > hilfeBis) hinweis(jetzt - zuletzt < 1500 ? `Seite ${seiten.length} ist drin. Nächstes Blatt oder „Fertig“` : e.flaeche < 0.25 ? "Näher heran" : "Fehlt ein Teil? Dort antippen. Sonst Knopf drücken");
          } else if (++weg > (tipps.length ? 10 : 2)) { rahmen = null; ruhigSeit = 0; poly.setAttribute("hidden", ""); if (weg > 14 && (tipps.length || eckenModus)) hilfeWeg(); if (jetzt > hilfeBis) hinweis(seiten.length ? "Nächstes Blatt oder „Fertig“" : weg > 14 ? "Ganzes Blatt zeigen, am besten auf dunklem Untergrund" : "Blatt ins Bild halten"); }
        }
        await warte(Math.max(25, 110 - (performance.now() - t0)));
      }
    }
    const malen = (poly, VW, VH) => { poly.setAttribute("points", rahmen.map(([x, y]) => `${x * VW},${y * VH}`).join(" ")); poly.removeAttribute("hidden"); };
    const grau = (d, n) => { const g = new Float32Array(n); for (let i = 0, j = 0; i < n; i++, j += 4) g[i] = 0.3 * d[j] + 0.59 * d[j + 1] + 0.11 * d[j + 2]; return g; };
    // Foto mit anderem Seitenverhältnis als das Kamerabild: gleiche Mitte, nur mehr Rand
    function umrechnen(l, v, foto) { const rv = v.videoWidth / v.videoHeight; if (!foto || (rv > 1) !== (foto > 1)) return null; const kx = Math.min(1, rv / foto), ky = Math.min(1, foto / rv); return l.map(([x, y]) => [0.5 + (x - 0.5) * kx, 0.5 + (y - 0.5) * ky]); }
    async function ausloesen() {
      if (knipst || !strom) return; knipst = true; const v = q("video"), ecken = rahmen && rahmen.map((p) => p.slice()), hilfe = rahmen && (hand || tipps.some((t) => !t.neu)) ? { hand: !!hand, tipps: hand ? [] : tipps.filter((t) => !t.neu).map((t) => t.p.slice()) } : null; hinweis("Aufnahme …");
      try {
        const { blob, gleich, foto } = await aufnehmen(v); if (beendet || ansicht !== "kamera") return;
        const b = q(".sc-blitz"); b.classList.remove("an"); void b.offsetWidth; b.classList.add("an"); try { navigator.vibrate?.(35); } catch {}
        const tausch = !!tauscht; { const e2 = gleich ? ecken : hilfe && umrechnen(ecken, v, foto); neueSeite(blob, e2, e2 && hilfe ? { ...hilfe, tipps: gleich ? hilfe.tipps : umrechnen(hilfe.tipps, v, foto) } : null); hilfeWeg(); rahmen = null; } zuletzt = ruhigSeit = performance.now(); stapel(); if (tausch) zeigeSeiten();
      } catch (f) { console.error(f); hinweis("Aufnahme hat nicht geklappt. Bitte noch einmal."); } finally { knipst = false; }
    }
    async function aufnehmen(v) {   // volle Fotoauflösung, sonst das Videobild. Nichts davon wird gespeichert.
      const VW = v.videoWidth, VH = v.videoHeight;
      if ("ImageCapture" in window && "takePhoto" in ImageCapture.prototype && spur.readyState === "live") {
        try {
          const ic = new ImageCapture(spur), grenze = (p, ms) => Promise.race([p, warte(ms).then(() => { throw new Error("Zeit"); })]); let ein; try { const k = await grenze(ic.getPhotoCapabilities(), 1500); if (k.imageWidth?.max && k.imageHeight?.max) ein = { imageWidth: k.imageWidth.max, imageHeight: k.imageHeight.max }; } catch {}
          let blob; try { blob = await grenze(ic.takePhoto(ein), 5000); } catch (f) { if (!ein || f.message === "Zeit") throw f; blob = await grenze(ic.takePhoto(), 5000); }
          const b = await createImageBitmap(blob, { imageOrientation: "from-image" }), W = b.width, H = b.height; b.close();
          if (W * H >= VW * VH) return { blob, gleich: Math.abs(W / H / (VW / VH) - 1) < 0.02, foto: W / H };
        } catch (f) { console.warn("takePhoto", f); }
      }
      const c = KAMERA.leinwand(VW, VH); c.getContext("2d").drawImage(v, 0, 0); const j = await KAMERA.jpegVon(c, 0.95); c.width = c.height = 1; return { blob: new Blob([j], { type: "image/jpeg" }), gleich: true };
    }
    function dateiWaehlen(kamera) {
      const inp = document.createElement("input"); inp.type = "file"; inp.accept = "image/*"; if (kamera) inp.setAttribute("capture", "environment"); else inp.multiple = !tauscht;
      inp.addEventListener("change", () => { const l = [...inp.files]; if (!l.length || beendet) return; l.forEach((f) => neueSeite(f, null)); zeigeSeiten(); }, { once: true }); inp.click();
    }

    /* ---------- Ansicht 2: alle Seiten ---------- */
    function warnung(s) { return s.stand === "fehler" ? "Nicht lesbar" : s.stand !== "fertig" ? "" : !s.sicher ? "Kanten prüfen" : s.schaerfe !== null && s.schaerfe < 0.2 ? "Unscharf" : s.dpi < 130 ? "Zu weit weg" : ""; }
    const kachelInhalt = (s, i) => `${s.url ? `<img src="${s.url}" alt="Seite ${i + 1}">` : ""}${s.stand === "laeuft" ? `<span class="sc-dreh" role="status" aria-label="wird geglättet"></span>` : ""}<b>${i + 1}</b>${warnung(s) ? `<em>${warnung(s)}</em>` : ""}`;
    function kachel(s) { stapel(); const i = seiten.indexOf(s); if (ansicht === "seiten") { const k = q(`[data-s="${i}"]`); if (k) k.innerHTML = kachelInhalt(s, i); } else if (ansicht === "seite" && bearbeitet === s) seiteAuffrischen(); }
    function zeigeSeiten() {
      if (beendet) return; kameraAus(); bearbeitet = null; if (!seiten.length) { zeigeKamera(); return; } ansicht = "seiten";
      const modus = seiten.every((s) => s.modus === seiten[0].modus) ? seiten[0].modus : "";
      dlg.innerHTML = `<h2 class="sc-titel">${seiten.length === 1 ? "1 Seite" : seiten.length + " Seiten"}</h2><div class="sc-roll"><div class="sc-gitter">${seiten.map((s, i) => `<div class="sc-platz"><button type="button" class="sc-kachel" data-s="${i}">${kachelInhalt(s, i)}</button><button type="button" class="sc-weg" data-weg="${i}" aria-label="Seite ${i + 1} löschen">${svg("weg")}</button></div>`).join("")}</div></div>
        <div class="sc-unten"><p class="sc-hinweis" role="status">Antippen zum Prüfen, Mülleimer löscht nur diese Seite</p><div class="segment" role="group" aria-label="Darstellung">${[["digital", "Farbe"], ["dokument", "S/W"]].map(([m, n]) => `<button type="button" data-m="${m}" aria-pressed="${modus === m}">${n}</button>`).join("")}</div>
        <label class="ks-check"><input type="checkbox" id="sc-text" ${LS.get("kameraText") !== "aus" ? "checked" : ""}> Text erkennen (für Ordnervorschlag und Suche)</label>
        <div class="sc-reihe"><button type="button" class="knopf" data-k="mehr">${svg("kamera")}Seite</button><button type="button" class="knopf" data-k="weiter">Gleich ablegen</button></div>
        <div class="sc-reihe"><button type="button" class="knopf primaer" data-k="speichern">In den Scan-Ordner</button></div></div>`;
      qq(".sc-kachel").forEach((b) => { b.onclick = () => zeigeSeite(seiten[+b.dataset.s]); });
      qq(".sc-weg").forEach((b) => { b.onclick = () => seiteLoeschen(seiten[+b.dataset.weg]); });
      qq("[data-m]").forEach((b) => { b.onclick = () => { seiten.forEach((s) => { if (s.modus !== b.dataset.m) { s.modus = b.dataset.m; rechnen(s); } }); zeigeSeiten(); }; });
      q("#sc-text").onchange = (e) => { LS.set("kameraText", e.target.checked ? "an" : "aus"); if (e.target.checked) seiten.forEach((s) => { if (s.stand === "fertig" && s.text === null) textErkennen(s, s.lauf); }); };
      q('[data-k="mehr"]').onclick = () => zeigeKamera();
      q('[data-k="weiter"]').onclick = () => weiter("weiter"); q('[data-k="speichern"]').onclick = () => weiter("speichern");
    }

    async function seiteLoeschen(s) {
      const nr = seiten.indexOf(s) + 1, rest = seiten.length - 1; if (!nr) return;
      if (!(await frage("Seite löschen?", `Seite ${nr} wird aus diesem Scan entfernt.${rest ? ` ${rest === 1 ? "Die andere Seite bleibt" : `Die anderen ${rest} Seiten bleiben`} erhalten.` : ""}`, { ja: "Löschen" }))) return;
      const i = seiten.indexOf(s); if (i < 0 || beendet) return;
      freigeben(s); seiten.splice(i, 1); zeigeSeiten();
    }

    /* ---------- Ansicht 3: eine Seite ---------- */
    function zeigeSeite(s) {
      ansicht = "seite"; bearbeitet = s; const i = seiten.indexOf(s);
      dlg.innerHTML = `<h2 class="sc-titel">Seite ${i + 1} von ${seiten.length}</h2><div class="sc-roll sc-gross"></div>
        <div class="sc-unten"><p class="sc-hinweis" role="status"></p><div class="segment" role="group" aria-label="Ansicht"><button type="button" data-a="ergebnis" aria-pressed="true">Ergebnis</button><button type="button" data-a="ecken" aria-pressed="false">Ecken anpassen</button></div>
        <div class="sc-reihe sc-werk"><button type="button" data-k="links" ${i ? "" : "disabled"}>${svg("links")}Nach vorn</button><button type="button" data-k="rechts" ${i < seiten.length - 1 ? "" : "disabled"}>${svg("rechts")}Nach hinten</button><button type="button" data-k="drehen">${svg("drehen")}Drehen</button><button type="button" data-k="neu">${svg("kamera")}Neu</button><button type="button" data-k="weg">${svg("weg")}Löschen</button></div>
        <div class="sc-reihe"><button type="button" class="knopf" data-k="glatt" aria-pressed="${s.glatt}"></button><button type="button" class="knopf primaer" data-k="ok">Fertig</button></div></div>`;
      const tausche = (d) => { const j = i + d; [seiten[i], seiten[j]] = [seiten[j], seiten[i]]; zeigeSeite(s); };
      q('[data-k="links"]').onclick = () => tausche(-1); q('[data-k="rechts"]').onclick = () => tausche(1);
      q('[data-k="drehen"]').onclick = () => { s.dreh = (s.dreh + 90) % 360; rechnen(s); };
      q('[data-k="neu"]').onclick = () => { tauscht = s; zeigeKamera(); };
      q('[data-k="weg"]').onclick = () => seiteLoeschen(s);
      q('[data-k="glatt"]').onclick = () => { s.glatt = !s.glatt; rechnen(s); };
      let geaendert = false; const uebernimm = () => { if (geaendert) { geaendert = false; s.vonHand = true; rechnen(s); } };
      q('[data-k="ok"]').onclick = () => { uebernimm(); zeigeSeiten(); };
      qq("[data-a]").forEach((b) => { b.onclick = async () => { qq("[data-a]").forEach((x) => x.setAttribute("aria-pressed", x === b));
        if (b.dataset.a === "ergebnis") { uebernimm(); seiteAuffrischen(); return; }
        await s.fertig; if (bearbeitet !== s || q('[data-a="ecken"]')?.getAttribute("aria-pressed") !== "true") return; const c = await KAMERA.bildLaden(s.blob); if (bearbeitet !== s) return;
        const e = (s.ecken || [[0.04, 0.04], [0.96, 0.04], [0.96, 0.96], [0.04, 0.96]]).map(([x, y]) => [x * c.width, y * c.height]), W = c.width, H = c.height, platz = q(".sc-gross"); platz.innerHTML = `<div class="sc-ecken" style="aspect-ratio:${W}/${H};--sv:${W / H}"></div>`;
        KAMERA.eckenEditor(platz.firstChild, c, e, () => { geaendert = true; s.ecken = e.map(([x, y]) => [x / W, y / H]); }); hinweis("Ecken mit dem Finger auf das Blatt ziehen"); }; });
      seiteAuffrischen();
    }
    function seiteAuffrischen() {
      const s = bearbeitet, g = q('[data-k="glatt"]'); if (!s || !g) return; g.textContent = s.glatt ? "Optimieren: an" : "Optimieren: aus"; g.setAttribute("aria-pressed", s.glatt);
      if (q('[data-a="ergebnis"]').getAttribute("aria-pressed") !== "true") return;
      q(".sc-gross").innerHTML = `${s.url ? `<img src="${s.url}" alt="Ergebnis">` : ""}${s.stand === "laeuft" ? `<span class="sc-dreh"></span>` : ""}`;
      const w = warnung(s); hinweis(s.stand === "laeuft" ? "Wird geglättet …" : s.stand === "fehler" ? "Foto nicht lesbar. Bitte neu aufnehmen." : w === "Unscharf" ? "Wirkt unscharf. Besser neu aufnehmen." : w === "Zu weit weg" ? "Wenig Auflösung. Besser näher heran." : w ? "Kanten unsicher. Bitte „Ecken anpassen“ prüfen." : `${s.dpi} dpi${s.geglaettet ? ", geglättet" : ""}${entfernt(s.weg)}`);
    }

    /* ---------- PDF im Speicher bauen, dann in den Scan-Ordner (C240) oder zur Bestätigung vorlegen ---------- */
    let gesichert = null;   // schon begonnenes Hochladen: ein zweiter Versuch mit denselben Seiten lädt nur nach, was fehlt
    async function weiter(ziel) {
      const knopf = q(`[data-k="${ziel}"]`), alle = qq(".sc-unten button, .sc-unten input, .sc-gitter button"); if (!knopf || knopf.disabled) return;
      const sperren = (an) => alle.forEach((b) => { b.disabled = an; }), zwei = [q('[data-k="weiter"]'), q('[data-k="speichern"]')]; zwei.forEach((b) => { b.disabled = true; });
      const da = () => ansicht === "seiten" && !beendet && q(`[data-k="${ziel}"]`) === knopf;
      try {
        for (const [i, s] of seiten.entries()) { hinweis(`Seite ${i + 1} von ${seiten.length} wird geglättet …`); await s.fertig; if (!da()) return; }
        const k = seiten.findIndex((s) => s.stand !== "fertig"); if (k >= 0) { hinweis(`Seite ${k + 1} ist nicht lesbar. Bitte neu aufnehmen oder löschen.`); return; }
        const mitText = LS.get("kameraText") !== "aus";
        if (mitText) for (const [i, s] of seiten.entries()) { hinweis(`Text wird erkannt: Seite ${i + 1} von ${seiten.length} …`); await s.ocr; if (!da()) return; }
        hinweis("PDF wird erstellt …"); const vorn = seiten.map((s) => ({ jpeg: s.jpeg, w: s.w, h: s.h, woerter: mitText ? s.woerter : [] }));
        const pdf = await KAMERA.pdfBauen(vorn); if (!da()) return;   // die Originalfotos kommen unverändert in den Unterordner „Original“
        const text = mitText ? seiten.map((s) => s.text || "").join("\n") : "", fotos = seiten.map((s) => s.blob), beleg = mitText && seiten.every((s) => s.ocrErg) ? BELEG.ausBildSeiten(seiten.map((s) => s.ocrErg)) : undefined;
        if (ziel === "weiter") { hinweis(""); neuenScanPruefen(pdf, text, seiten.length, () => beenden(true), fotos, beleg); return; }
        const stand = seiten.map((s) => s.jpeg); if (!gesichert || gesichert.stand.length !== stand.length || gesichert.stand.some((j, i) => j !== stand[i])) gesichert = { stand, d: { neu: pdf, fotos, text, beleg } };
        sperren(true);   // während des Hochladens nichts mehr ändern
        try { await scanSichern(gesichert.d, hinweis); } catch (f) { console.error(f); sperren(false); hinweis("Noch nicht vollständig gespeichert: " + (f.message || f)); if (f instanceof NichtAngemeldet) fehler(f); return; }
        await beenden(true); await scanGesichert();
      } catch (f) { console.error(f); hinweis("PDF konnte nicht erstellt werden: " + (f.message || f)); } finally { zwei.forEach((b) => { b.disabled = false; }); }
    }

    zeigeKamera();
    return { seiten: () => seiten };
  }
  window.SCANNER = { starten };
})();
