/* Büro – Scanner mit Live-Kamera (C133): Rahmen in Echtzeit, automatisch auslösen, Seiten in Serie, prüfen, bestätigen, ablegen.
   Fotos bleiben im Arbeitsspeicher: nichts in der Galerie, nichts im Gerätespeicher, nichts im OneDrive vor der Bestätigung. */
(function () {
  "use strict";
  const V = "?v=1", SUCH = 256, RUHIG_MS = 650;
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
      const lauf = s.lauf = ++zuNr; s.stand = "laeuft"; s.text = null; s.woerter = []; kachel(s);
      s.fertig = rechenKette = rechenKette.catch(() => {}).then(async () => {
        if (s.lauf !== lauf) return;
        const auftrag = { blob: s.blob, ecken: s.ecken, hinweis: s.hinweis, modus: s.modus, glatt: s.glatt, dreh: s.dreh };
        let e; try { e = await rechner.ruf({ typ: "seite", auftrag }); } catch (f) { if (beendet) return; console.warn("Scanner im Vordergrund", f); await warte(30); e = await SCANSEITE(auftrag); }
        if (s.lauf !== lauf) return;
        if (s.url) URL.revokeObjectURL(s.url);
        Object.assign(s, { jpeg: e.jpeg, w: e.w, h: e.h, ecken: e.ecken, sicher: s.vonHand || e.sicher, schaerfe: e.schaerfe, dpi: e.dpi, geglaettet: e.geglaettet, stand: "fertig" });
        s.url = URL.createObjectURL(new Blob([e.jpeg], { type: "image/jpeg" })); kachel(s);
        if (LS.get("kameraText") !== "aus") textErkennen(s, lauf);
      }).catch((f) => { if (s.lauf === lauf) { s.stand = "fehler"; console.error(f); kachel(s); } });
    }
    function textErkennen(s, lauf) {
      s.ocr = ocrKette = ocrKette.catch(() => {}).then(async () => { if (s.lauf !== lauf) return;
        try { const o = await KAMERA.ocr(new Blob([s.jpeg], { type: "image/jpeg" })); if (s.lauf === lauf) { s.text = o.text; s.woerter = o.woerter; } } catch (f) { console.warn("OCR", f); } });
    }
    function neueSeite(blob, hinweis) {
      const s = { blob, hinweis, ecken: null, modus: LS.get("scanModus") || "digital", glatt: true, dreh: 0, stand: "laeuft", woerter: [] };
      if (tauscht) { const i = seiten.indexOf(tauscht); freigeben(tauscht); seiten[i] = s; tauscht = null; } else seiten.push(s);
      rechnen(s); return s;
    }

    /* ---------- Ansicht 1: Live-Kamera ---------- */
    function zeigeKamera() {
      ansicht = "kamera"; const auto = LS.get("scanAuto") !== "aus";
      dlg.innerHTML = `<div class="sc-bild"><video playsinline muted autoplay></video><svg class="sc-rahmen" preserveAspectRatio="xMidYMid meet"><polygon hidden /></svg><div class="sc-blitz"></div><div class="sc-fehler" hidden></div></div>
        <p class="sc-hinweis" role="status" aria-live="polite">Kamera startet …</p>
        <div class="sc-unten"><div class="sc-reihe"><button type="button" class="sc-knopf" data-k="auto" aria-pressed="${auto}">Automatisch</button><button type="button" class="sc-knopf" data-k="licht" aria-pressed="false" hidden>${svg("licht")}Licht</button><button type="button" class="sc-knopf" data-k="datei">${svg("bild")}Foto wählen</button></div>
        <div class="sc-reihe sc-haupt"><button type="button" class="sc-rund" data-k="zu" aria-label="Schließen">${svg("zu")}</button><button type="button" class="sc-ausloeser" data-k="foto" aria-label="Aufnehmen"><i></i></button><button type="button" class="sc-stapel" data-k="fertig" hidden aria-label="Seiten prüfen"><img alt=""><b></b></button></div></div>`;
      q('[data-k="zu"]').onclick = () => (tauscht ? (tauscht = null, zeigeSeiten()) : beenden());
      q('[data-k="fertig"]').onclick = () => { tauscht = null; zeigeSeiten(); };
      q('[data-k="foto"]').onclick = () => (strom ? ausloesen() : dateiWaehlen(true));
      q('[data-k="datei"]').onclick = () => dateiWaehlen(false);
      q('[data-k="auto"]').onclick = (e) => { const an = e.currentTarget.getAttribute("aria-pressed") !== "true"; e.currentTarget.setAttribute("aria-pressed", an); LS.set("scanAuto", an ? "an" : "aus"); };
      q('[data-k="licht"]').onclick = async (e) => { const b = e.currentTarget, an = b.getAttribute("aria-pressed") !== "true"; try { await spur.applyConstraints({ advanced: [{ torch: an }] }); b.setAttribute("aria-pressed", an); } catch { b.hidden = true; } };
      if (!dlg.open) dlg.showModal();
      stapel(); kameraAn();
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

    // Zustand der Automatik: erst wieder auslösen, wenn sich nach der letzten Aufnahme etwas bewegt hat
    let rahmen = null, ruhigSeit = 0, bereit = true, letzte = null, knipst = false;
    async function schleife(marke) {
      const v = q("video"), poly = q(".sc-rahmen polygon"), sv = q(".sc-rahmen"), knopf = q(".sc-ausloeser"); let c = null, g = null, weg = 0; rahmen = null; ruhigSeit = 0;
      while (marke === takt && !beendet) {
        const t0 = performance.now(), VW = v.videoWidth, VH = v.videoHeight;
        if (VW && !knipst && v.readyState >= 2) {
          const f = SUCH / Math.max(VW, VH), w = Math.round(VW * f), h = Math.round(VH * f);
          if (!c || c.width !== w || c.height !== h) { c = KAMERA.leinwand(w, h); g = c.getContext("2d", { willReadFrequently: true }); g.imageSmoothingQuality = "medium"; sv.setAttribute("viewBox", `0 0 ${VW} ${VH}`); }
          g.drawImage(v, 0, 0, w, h); const bild = g.getImageData(0, 0, w, h), sig = signatur(bild.data, w, h); let e = null;
          try { e = await live.ruf({ typ: "live", px: bild.data.buffer, w, h }, [bild.data.buffer]); } catch { if (marke !== takt) return; const b2 = g.getImageData(0, 0, w, h), r = SCANRECHNEN.viereck(b2.data, w, h); e = r && { ecken: r.ecken.map(([x, y]) => [x / w, y / h]), sicher: r.sicher, flaeche: r.flaeche }; await warte(120); }
          if (marke !== takt) return;
          const jetzt = performance.now(), gut = e && e.sicher && e.flaeche > 0.12;
          if (letzte && !bereit && unterschied(sig, letzte.sig) > 9) bereit = true;
          if (gut) {
            weg = 0; const weit = rahmen ? Math.max(...e.ecken.map((p, i) => Math.hypot(p[0] - rahmen[i][0], p[1] - rahmen[i][1]))) : 1;
            if (weit > 0.022) ruhigSeit = jetzt;
            if (letzte && !bereit && Math.max(...e.ecken.map((p, i) => Math.hypot(p[0] - letzte.ecken[i][0], p[1] - letzte.ecken[i][1]))) > 0.09) bereit = true;
            const k = weit > 0.08 ? 1 : 0.45; rahmen = rahmen ? rahmen.map((p, i) => [p[0] + (e.ecken[i][0] - p[0]) * k, p[1] + (e.ecken[i][1] - p[1]) * k]) : e.ecken;
            poly.setAttribute("points", rahmen.map(([x, y]) => `${x * VW},${y * VH}`).join(" ")); poly.removeAttribute("hidden");
            const auto = LS.get("scanAuto") !== "aus", ruhe = jetzt - ruhigSeit; knopf.style.setProperty("--ruhe", auto && bereit ? Math.min(1, ruhe / RUHIG_MS) : 0); poly.classList.toggle("ruhig", ruhe > 250);
            hinweis(!bereit && auto ? `Seite ${seiten.length} ist drin. Nächstes Blatt hinlegen oder „Fertig“` : e.flaeche < 0.25 ? "Näher heran" : auto ? "Ruhig halten …" : "Kanten erkannt. Aufnehmen");
            if (auto && bereit && ruhe > RUHIG_MS && e.flaeche >= 0.25) { await ausloesen(sig); if (marke !== takt) return; }
          } else if (++weg > 2) { rahmen = null; ruhigSeit = 0; bereit = bereit || weg > 4; poly.setAttribute("hidden", ""); knopf.style.setProperty("--ruhe", 0); hinweis(seiten.length ? "Nächstes Blatt oder „Fertig“" : weg > 14 ? "Ganzes Blatt zeigen, am besten auf dunklem Untergrund" : "Blatt ins Bild halten"); }
        }
        await warte(Math.max(25, 110 - (performance.now() - t0)));
      }
    }
    function signatur(px, w, h) { const o = new Float32Array(192); for (let j = 0; j < 16; j++) for (let i = 0; i < 12; i++) { let s = 0, n = 0; for (let y = (j * h / 16) | 0; y < ((j + 1) * h / 16 | 0); y += 2) for (let x = (i * w / 12) | 0; x < ((i + 1) * w / 12 | 0); x += 2) { s += px[(y * w + x) * 4 + 1]; n++; } o[j * 12 + i] = s / (n || 1); } return o; }
    function unterschied(a, b) { const d = Array.from(a, (v, i) => v - b[i]), m = d.slice().sort((x, y) => x - y)[96]; return d.reduce((s, v) => s + Math.abs(v - m), 0) / 192; }   // gleichmäßige Belichtungsänderung zählt nicht
    async function ausloesen(sig) {
      if (knipst || !strom) return; knipst = true; const v = q("video"), ecken = rahmen && rahmen.map((p) => p.slice()); hinweis("Aufnahme …");
      try {
        const { blob, gleich } = await aufnehmen(v); if (beendet || ansicht !== "kamera") return;
        const b = q(".sc-blitz"); b.classList.remove("an"); void b.offsetWidth; b.classList.add("an"); try { navigator.vibrate?.(35); } catch {}
        const tausch = !!tauscht; neueSeite(blob, gleich ? ecken : null); bereit = false; ruhigSeit = performance.now();
        if (!sig) { const c = KAMERA.leinwand(120, 160), g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(v, 0, 0, 120, 160); sig = signatur(g.getImageData(0, 0, 120, 160).data, 120, 160); }
        letzte = { sig, ecken: ecken || [[9, 9], [9, 9], [9, 9], [9, 9]] }; stapel(); if (tausch) zeigeSeiten();
      } catch (f) { console.error(f); hinweis("Aufnahme hat nicht geklappt. Bitte noch einmal."); } finally { knipst = false; }
    }
    async function aufnehmen(v) {   // volle Fotoauflösung, sonst das Videobild. Nichts davon wird gespeichert.
      const VW = v.videoWidth, VH = v.videoHeight;
      if ("ImageCapture" in window && "takePhoto" in ImageCapture.prototype && spur.readyState === "live") {
        try {
          const ic = new ImageCapture(spur), grenze = (p, ms) => Promise.race([p, warte(ms).then(() => { throw new Error("Zeit"); })]); let ein; try { const k = await grenze(ic.getPhotoCapabilities(), 1500); if (k.imageWidth?.max && k.imageHeight?.max) ein = { imageWidth: k.imageWidth.max, imageHeight: k.imageHeight.max }; } catch {}
          let blob; try { blob = await grenze(ic.takePhoto(ein), 5000); } catch (f) { if (!ein || f.message === "Zeit") throw f; blob = await grenze(ic.takePhoto(), 5000); }
          const b = await createImageBitmap(blob, { imageOrientation: "from-image" }), W = b.width, H = b.height; b.close();
          if (W * H >= VW * VH) return { blob, gleich: Math.abs(W / H / (VW / VH) - 1) < 0.02 };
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
      dlg.innerHTML = `<h2 class="sc-titel">${seiten.length === 1 ? "1 Seite" : seiten.length + " Seiten"}</h2><div class="sc-roll"><div class="sc-gitter">${seiten.map((s, i) => `<button type="button" class="sc-kachel" data-s="${i}">${kachelInhalt(s, i)}</button>`).join("")}</div></div>
        <div class="sc-unten"><p class="sc-hinweis" role="status">Seite antippen zum Prüfen, Drehen oder Verschieben</p><div class="segment" role="group" aria-label="Darstellung">${[["digital", "Wie digital"], ["dokument", "Schwarzweiß"], ["farbe", "Foto"]].map(([m, n]) => `<button type="button" data-m="${m}" aria-pressed="${modus === m}">${n}</button>`).join("")}</div>
        <label class="ks-check"><input type="checkbox" id="sc-text" ${LS.get("kameraText") !== "aus" ? "checked" : ""}> Text erkennen (für Ordnervorschlag und Suche)</label>
        <div class="sc-reihe"><button type="button" class="knopf" data-k="mehr">${svg("kamera")}Seite</button><button type="button" class="knopf primaer" data-k="weiter">Weiter zur Ablage</button></div></div>`;
      qq(".sc-kachel").forEach((b) => { b.onclick = () => zeigeSeite(seiten[+b.dataset.s]); });
      qq("[data-m]").forEach((b) => { b.onclick = () => { LS.set("scanModus", b.dataset.m); seiten.forEach((s) => { if (s.modus !== b.dataset.m) { s.modus = b.dataset.m; rechnen(s); } }); zeigeSeiten(); }; });
      q("#sc-text").onchange = (e) => { LS.set("kameraText", e.target.checked ? "an" : "aus"); if (e.target.checked) seiten.forEach((s) => { if (s.stand === "fertig" && s.text === null) textErkennen(s, s.lauf); }); };
      q('[data-k="mehr"]').onclick = () => { bereit = false; zeigeKamera(); };
      q('[data-k="weiter"]').onclick = weiter;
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
      q('[data-k="neu"]').onclick = () => { tauscht = s; bereit = true; letzte = null; zeigeKamera(); };
      q('[data-k="weg"]').onclick = async () => { if (await frage("Seite löschen?", `Seite ${i + 1} wird aus diesem Scan entfernt.`, { ja: "Löschen" })) { freigeben(s); seiten.splice(seiten.indexOf(s), 1); zeigeSeiten(); } };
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
      const s = bearbeitet, g = q('[data-k="glatt"]'); if (!s || !g) return; g.textContent = s.glatt ? "Glätten: an" : "Glätten: aus"; g.setAttribute("aria-pressed", s.glatt);
      if (q('[data-a="ergebnis"]').getAttribute("aria-pressed") !== "true") return;
      q(".sc-gross").innerHTML = `${s.url ? `<img src="${s.url}" alt="Ergebnis">` : ""}${s.stand === "laeuft" ? `<span class="sc-dreh"></span>` : ""}`;
      const w = warnung(s); hinweis(s.stand === "laeuft" ? "Wird geglättet …" : s.stand === "fehler" ? "Foto nicht lesbar. Bitte neu aufnehmen." : w === "Unscharf" ? "Wirkt unscharf. Besser neu aufnehmen." : w === "Zu weit weg" ? "Wenig Auflösung. Besser näher heran." : w ? "Kanten unsicher. Bitte „Ecken anpassen“ prüfen." : `${s.dpi} dpi${s.geglaettet ? ", Wölbung geglättet" : ""}`);
    }

    /* ---------- PDF im Speicher bauen und zur Bestätigung vorlegen ---------- */
    async function weiter() {
      const knopf = q('[data-k="weiter"]'); if (!knopf || knopf.disabled) return; knopf.disabled = true;
      const da = () => ansicht === "seiten" && !beendet && q('[data-k="weiter"]') === knopf;
      try {
        for (const [i, s] of seiten.entries()) { hinweis(`Seite ${i + 1} von ${seiten.length} wird geglättet …`); await s.fertig; if (!da()) return; }
        const k = seiten.findIndex((s) => s.stand !== "fertig"); if (k >= 0) { hinweis(`Seite ${k + 1} ist nicht lesbar. Bitte neu aufnehmen oder löschen.`); return; }
        const mitText = LS.get("kameraText") !== "aus";
        if (mitText) for (const [i, s] of seiten.entries()) { hinweis(`Text wird erkannt: Seite ${i + 1} von ${seiten.length} …`); await s.ocr; if (!da()) return; }
        hinweis("PDF wird erstellt …"); const vorn = seiten.map((s) => ({ jpeg: s.jpeg, w: s.w, h: s.h, woerter: mitText ? s.woerter : [] })), hinten = [];
        for (const s of seiten) hinten.push(await KAMERA.originalSeite(s.blob));   // Originalfotos unverändert als Nachweis
        const pdf = await KAMERA.pdfBauen(vorn.concat(hinten)); if (!da()) return;
        hinweis(""); neuenScanPruefen(pdf, mitText ? seiten.map((s) => s.text || "").join("\n") : "", seiten.length, () => beenden(true));
      } catch (f) { console.error(f); hinweis("PDF konnte nicht erstellt werden: " + (f.message || f)); } finally { knopf.disabled = false; }
    }

    zeigeKamera();
    return { seiten: () => seiten };
  }
  window.SCANNER = { starten };
})();
