/* Büro – Anzeige von Dokumenten in der App (C148): Vorschau der ersten Seite und Vollbild für PDF, Bilder und Text.
   Nur lesend, alles bleibt im Speicher des Geräts. Zurück (Geste oder Taste) schließt das Vollbild wie jedes Blatt. */
"use strict";
const ANZEIGE = (() => {
  const MAX_PIXEL = 8e6;   // je Seite; darüber leeren iPhones die Zeichenfläche
  const STUFEN = [1, 1.5, 2, 3];
  const art = (name, typ) => {
    const e = (/\.([a-z0-9]{2,5})$/i.exec(name || "") || [])[1]?.toLowerCase() || "", t = String(typ || "").toLowerCase();
    if (e === "pdf" || (!e && /pdf/.test(t))) return "pdf";
    if (/^(jpe?g|png|gif|webp|bmp|heic|heif)$/.test(e) || (!e && /^image\//.test(t))) return "bild";
    if (/^(txt|csv|eml)$/.test(e)) return "text";
    return "";
  };
  // Videos und Ton spielt der gemeinsame Medien-Player (C118, medien.js der Startseite)
  const laeuft = (name, typ) => { const x = { name: name || "", typ }; return !!window.RB_MEDIEN && !art(name, typ) && (RB_MEDIEN.istVideo(x) || RB_MEDIEN.istTon(x)); };
  async function pdfOeffnen(blob) {
    const lib = await REGELN.pdfBibliothek();
    return lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false }).promise;
  }
  async function malen(seite, breite) {
    const eins = seite.getViewport({ scale: 1 }), dichte = Math.min(devicePixelRatio || 1, 3);
    let s = (breite / eins.width) * dichte;
    s = Math.min(s, Math.sqrt(MAX_PIXEL / (eins.width * eins.height)));
    const vp = seite.getViewport({ scale: s }), c = document.createElement("canvas");
    c.width = Math.max(1, Math.floor(vp.width)); c.height = Math.max(1, Math.floor(vp.height));
    await seite.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
    return c;
  }
  const textAus = async (name, blob) => { const roh = await blob.text(); if (!/\.eml$/i.test(name)) return roh; const t = REGELN.emlText(roh); return [t.datum, t.text].filter(Boolean).join("\n\n"); };
  const bildEl = (blob) => new Promise((ok, nein) => {
    const url = URL.createObjectURL(blob), i = new Image();
    i.onload = () => { i.dataset.url = url; ok(i); }; i.onerror = () => { URL.revokeObjectURL(url); nein(new Error("Dieses Bildformat kann das Gerät nicht anzeigen.")); };
    i.alt = ""; i.src = url;
  });

  // Vorschau in „box“: erste Seite, Seitenzahl. Antippen öffnet das Vollbild.
  async function vorschau(box, { name, typ, holen, extern, id, titel }) {
    const a = art(name, typ), flaeche = box.querySelector(".dv-bild"), text = box.querySelector(".dv-text");
    box.addEventListener("click", () => vollbild({ name, typ, holen, extern, id, titel: titel?.() }));   // titel(): aktueller Dateiname
    if (laeuft(name, typ)) { text.textContent = "Antippen zum Abspielen"; return; }
    try {
      if (!a) { text.textContent = "Keine Vorschau für dieses Format – antippen zum Öffnen"; return; }
      const blob = await holen();
      let seiten = 0;
      if (a === "pdf") {
        const doc = await pdfOeffnen(blob);
        try { seiten = doc.numPages; const c = await malen(await doc.getPage(1), 260); flaeche.replaceChildren(c); } finally { doc.destroy(); }
      } else if (a === "bild") flaeche.replaceChildren(await bildEl(blob));
      else { const p = document.createElement("span"); p.className = "dv-auszug"; p.textContent = (await textAus(name, blob)).slice(0, 700); flaeche.replaceChildren(p); }
      text.textContent = `${seiten ? `${seiten} ${seiten === 1 ? "Seite" : "Seiten"} · ` : ""}Antippen für Vollbild`;
    } catch (e) { console.warn("Vorschau", e); text.textContent = "Vorschau nicht möglich – antippen zum Öffnen"; }
  }

  // Word, Excel, PowerPoint und Ähnliches wandelt OneDrive in ein PDF um (C165)
  const OFFICE = /\.(docx?|docm|rtf|odt|xlsx?|xlsm|ods|pptx?|ppsx?|odp)$/i;
  // aktionen (C163): { loeschen, aktion } – dann Zurückpfeil und Zoom oben, unten Papierkorb und Taste „Aktion“. Gibt das Fenster zurück.
  function vollbild({ name, typ, holen, extern, id, aktionen, titel, vorspann, ersatz }) {
    const medium = laeuft(name, typ), abspielen = () => RB_MEDIEN.zeigen([{ name, typ, holen, id, webUrl: extern }]);
    if (medium && !aktionen) return abspielen();
    const dlg = document.createElement("dialog"); dlg.className = "anzeige"; dlg.setAttribute("aria-label", name);
    dlg.innerHTML = `<div class="az-kopf"><b></b><span class="az-seite"></span></div><div class="az-flaeche" tabindex="0"><p class="az-info">Dokument wird geladen …</p></div>
      <div class="az-leiste"><button type="button" class="knopf primaer" data-az="zu">Schließen</button><button type="button" class="knopf" data-az="kleiner" aria-label="Verkleinern">−</button><button type="button" class="knopf" data-az="groesser" aria-label="Vergrößern">+</button></div>`;
    if (aktionen) {
      const kopf = dlg.querySelector(".az-kopf"), fuss = dlg.querySelector(".az-leiste"), z = dlg.querySelector("[data-az=zu]"); dlg.classList.add("mit-aktion");
      z.className = "l-zurueck"; z.setAttribute("aria-label", "Zurück"); z.innerHTML = ic("zurueck"); kopf.prepend(z);
      // C165: wie eine Mail – Absenderzeile scrollt mit, Seitenzahl und Zoom schweben unten rechts über dem Dokument
      const schwebe = document.createElement("div"), innen = document.createElement("div"); schwebe.className = "az-schwebe"; schwebe.append(innen); innen.append(dlg.querySelector(".az-seite"), ...fuss.querySelectorAll("[data-az]")); fuss.before(schwebe);
      fuss.className = "blatt-leiste"; fuss.innerHTML = `<div class="l-fuss"><button type="button" class="knopf knopf-rot" id="az-loeschen" aria-label="Scan löschen">${ic("papierkorb")}</button><button type="button" class="knopf primaer" id="az-aktion">Aktion</button></div>`;
      fuss.querySelector("#az-loeschen").addEventListener("click", aktionen.loeschen); fuss.querySelector("#az-aktion").addEventListener("click", aktionen.aktion);
    }
    dlg.querySelector("b").textContent = titel || name;
    // Vor den Blättern einhängen: Die Zurück-Geste schließt immer das letzte offene Fenster im Dokument
    if (aktionen) $("#dlg").before(dlg); else document.body.append(dlg);
    dlg.showModal();
    const flaeche = dlg.querySelector(".az-flaeche"), inhalt = document.createElement("div"); inhalt.className = "az-inhalt"; inhalt.append(...flaeche.childNodes);
    if (vorspann) { const v = document.createElement("div"); v.className = "az-vorspann"; v.innerHTML = vorspann; flaeche.append(v); }
    flaeche.append(inhalt);
    const anzeige = dlg.querySelector(".az-seite"), kn = (n) => dlg.querySelector(`[data-az=${n}]`);
    let stufe = 1, doc = null, zu = false, waechter = null, uhr = 0; const urls = [];
    let setzen = () => {};
    // z: 1 bis 5. x, y: Stelle auf dem Bildschirm, die stehen bleibt. Scharf gezeichnet wird, sobald die Finger ruhen
    const zoom = (z, x, y) => {
      z = Math.max(1, Math.min(5, z)); const r = flaeche.getBoundingClientRect(); x ??= r.left + flaeche.clientWidth / 2; y ??= r.top + flaeche.clientHeight / 2;
      const aendern = () => { stufe = z; flaeche.style.setProperty("--zoom", z); };
      if (z === stufe) aendern(); else RB_MEDIEN.stelleHalten(flaeche, inhalt.querySelectorAll(".az-blatt,.az-text"), x, y, aendern);
      flaeche.style.touchAction = z > 1 ? "none" : "";   // vergrößert verschiebt RB_MEDIEN.schieben, sonst scrollt der Browser
      kn("kleiner").disabled = z <= 1; kn("groesser").disabled = z >= STUFEN.at(-1);
      clearTimeout(uhr); uhr = setTimeout(() => setzen(), 120);
    };
    zoom(1);
    kn("zu").addEventListener("click", () => dlg.close());
    kn("kleiner").addEventListener("click", () => zoom(STUFEN.findLast((s) => s < stufe - .01) || 1)); kn("groesser").addEventListener("click", () => zoom(STUFEN.find((s) => s > stufe + .01) || stufe));
    flaeche.addEventListener("dblclick", (e) => zoom(stufe > 1 ? 1 : 2, e.clientX, e.clientY));
    // Zwei Finger zoomen nur das Dokument, vergrößert verschiebt ein Finger frei (C258, medien.js)
    RB_MEDIEN.schieben(flaeche, { nah: () => stufe > 1, stufe: () => stufe, zoom });
    dlg.addEventListener("gesturestart", (e) => e.preventDefault());   // iOS: nicht die ganze Seite zoomen
    dlg.addEventListener("close", () => { zu = true; clearTimeout(uhr); waechter?.disconnect(); doc?.destroy(); urls.forEach((u) => URL.revokeObjectURL(u)); dlg.remove(); });
    const nichtMoeglich = (text, blob) => {
      const p = document.createElement("p"); p.className = "az-info"; p.textContent = text + " ";
      const l = document.createElement("a"); l.className = "knopf"; l.rel = "noopener";
      if (extern) { l.href = extern; l.target = "_blank"; l.textContent = "In OneDrive öffnen"; } else if (blob) { const u = URL.createObjectURL(blob); urls.push(u); l.href = u; l.download = name; l.textContent = "Datei herunterladen"; }
      inhalt.replaceChildren(p, ...(l.href ? [l] : []));
    };
    (async () => {
    let blob = null;
    try {
      if (medium) { const k = document.createElement("button"); k.type = "button"; k.className = "knopf"; k.textContent = "Abspielen"; k.addEventListener("click", abspielen); inhalt.replaceChildren(k); return; }
      let a = art(name, typ);
      // Was die App nicht selbst zeigen kann, liefert OneDrive: Office als PDF mit allen Seiten, sonst ein Bild der ersten Seite
      const bildDavon = async () => { const u = ersatz && await ersatz.bild().catch(() => null); if (!u || zu) return false; const i = new Image(); i.alt = ""; i.className = "az-blatt"; if (u instanceof Blob) { urls.push(URL.createObjectURL(u)); i.src = urls.at(-1); } else i.src = u; await i.decode(); if (!zu) inhalt.replaceChildren(i); return true; };
      if (!a && ersatz && OFFICE.test(name)) { inhalt.firstElementChild.textContent = "Dokument wird umgewandelt …"; blob = await ersatz.pdf().catch((e) => { console.warn("Umwandeln", e); return null; }); if (zu) return; if (blob) a = "pdf"; }
      if (!a && ersatz) { if (await bildDavon().catch(() => false)) { const h = document.createElement("p"); h.className = "az-info"; h.textContent = "Nur die erste Seite. "; const l = document.createElement("a"); l.className = "knopf"; l.href = extern; l.target = "_blank"; l.rel = "noopener"; l.textContent = "In OneDrive öffnen"; h.append(l); inhalt.append(h); return; } if (zu) return; }
      if (!a && extern) return nichtMoeglich("Dieses Format lässt sich hier nicht anzeigen.");
      blob ||= await holen(); if (zu) return;
      if (!a) return nichtMoeglich("Dieses Format lässt sich hier nicht anzeigen.", blob);
      if (a === "bild") { let i; try { i = await bildEl(blob); } catch (e) { if (await bildDavon().catch(() => false) || zu) return; throw e; } urls.push(i.dataset.url); i.className = "az-blatt"; if (!zu) inhalt.replaceChildren(i); return; }
      if (a === "text") { const p = document.createElement("pre"); p.className = "az-text"; p.innerHTML = NACHRICHT.mitLinks(await textAus(name, blob)); if (!zu) inhalt.replaceChildren(p); return; }
      doc = await pdfOeffnen(blob); if (zu) { doc.destroy(); return; }
      const blaetter = [];
      for (let n = 1; n <= doc.numPages; n++) { const b = document.createElement("div"); b.className = "az-blatt"; b.dataset.n = n; blaetter.push(b); }
      const erste = (await doc.getPage(1)).getViewport({ scale: 1 }); if (zu) return;
      blaetter.forEach((b) => { b.style.aspectRatio = `${erste.width} / ${erste.height}`; });
      inhalt.replaceChildren(...blaetter);
      // Nur Seiten in Sichtnähe zeichnen, entfernte wieder freigeben
      const nah = new Set();
      const zeichnen = async (b) => {
        const z = stufe; if (b.dataset.z === String(z)) return; b.dataset.z = z;
        try {
          const s = await doc.getPage(+b.dataset.n), vp = s.getViewport({ scale: 1 }); b.style.aspectRatio = `${vp.width} / ${vp.height}`;
          const c = await malen(s, b.clientWidth || innerWidth);
          if (!zu && nah.has(b) && b.dataset.z === String(z)) b.replaceChildren(c);
        } catch (e) { if (!zu) { console.warn("Seite", e); b.textContent = `Seite ${b.dataset.n} kann nicht angezeigt werden.`; } }
      };
      setzen = () => nah.forEach(zeichnen);
      waechter = new IntersectionObserver((l) => l.forEach((x) => { if (x.isIntersecting) { nah.add(x.target); zeichnen(x.target); } else { nah.delete(x.target); x.target.replaceChildren(); delete x.target.dataset.z; } }), { root: flaeche, rootMargin: "100% 0px" });
      blaetter.forEach((b) => waechter.observe(b));
      const zaehlen = () => { const m = flaeche.getBoundingClientRect().top + flaeche.clientHeight / 2; const i = blaetter.findIndex((b) => b.getBoundingClientRect().bottom >= m); anzeige.textContent = `Seite ${(i < 0 ? blaetter.length : i + 1)} von ${blaetter.length}`; };
      flaeche.addEventListener("scroll", zaehlen, { passive: true }); zaehlen();
    } catch (e) { console.warn("Anzeige", e); if (!zu) nichtMoeglich(blob ? "Das Dokument kann hier nicht angezeigt werden." : `Das Dokument konnte nicht geladen werden (${e.message || e}).`, blob); }
    })();
    return dlg;
  }
  const vorschauHtml = (id, name) => `<button type="button" class="doc-vorschau" id="${id}" aria-label="Dokument im Vollbild anzeigen: ${esc(name)}"><span class="dv-bild"></span><span class="dv-text">Vorschau wird geladen …</span></button>`;
  return { art, vorschau, vorschauHtml, vollbild };
})();
