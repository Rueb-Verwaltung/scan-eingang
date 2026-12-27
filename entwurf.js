/* Büro – Entwürfe wie in Outlook (C153): Liste mit Suche und Filter, Empfänger, Betreff, Text und Anhänge bearbeiten,
   speichern, löschen, senden. Änderungen gehen in den Outlook-Entwurf; gesendet wird nur über „Senden …“ mit den Pflichtfragen.
   Der Text wird als einfacher Text bearbeitet, Absätze und Leerzeilen wie in Outlook (C228); Formatiertes erscheint zuerst im Original. Der zitierte Verlauf einer Antwort bleibt unverändert im Original erhalten. */
"use strict";
const ENTWURF = (() => {
  // HTML nur auswerten, nie in die Seite einsetzen (DOMParser führt nichts aus und lädt nichts)
  const lesen = (html) => new DOMParser().parseFromString(String(html || ""), "text/html");
  const BLOCK = /^(P|DIV|LI|TR|H[1-6]|BLOCKQUOTE|PRE|TABLE|UL|OL|HR)$/;
  // C228: Abstand eines Absatzes in Punkt [oben, unten]. Outlook zeigt <p> mit Abstand, außer die Mail stellt ihn ab (z. B. MsoNormal)
  const PUNKT = { pt: 1, px: 0.75, cm: 28.35, mm: 2.835, in: 72, em: 12, rem: 12, "": 0.75 };
  const punkt = (w) => { const m = /^(-?[\d.]+)([a-z]*)$/i.exec(String(w || "").trim()); return m ? parseFloat(m[1]) * (PUNKT[m[2].toLowerCase()] ?? 0) : null; };
  function abstandRegeln(doc) {
    const css = [...doc.querySelectorAll("style")].map((s) => s.textContent.replace(/<!--|-->/g, "")).join("\n");
    if (!css.trim()) return [];
    try { const b = new CSSStyleSheet(); b.replaceSync(css); return [...b.cssRules].filter((r) => r.selectorText && /margin/.test(r.style.cssText)); } catch { return []; }
  }
  function abstand(n, regeln) {
    if (!/^(P|UL|OL|H[1-6]|BLOCKQUOTE)$/.test(n.nodeName) || (/^[UO]L$/.test(n.nodeName) && n.parentElement?.closest("ul,ol"))) return [0, 0];
    const a = [12, 12], nimm = (s) => { const o = punkt(s.marginTop), u = punkt(s.marginBottom); if (o !== null) a[0] = o; if (u !== null) a[1] = u; };
    for (const r of regeln) { try { if (n.matches(r.selectorText)) nimm(r.style); } catch { /* unbekannter Selektor */ } }
    nimm(n.style); return a;
  }
  function textAus(knoten, regeln = []) {
    let t = "", luft = 0;   // luft = Abstand nach dem letzten Absatz
    const neueZeile = () => { if (t && !t.endsWith("\n")) t += "\n"; };
    // Sichtbarer Abstand wird eine Leerzeile, aber nie zusätzlich zu einer vorhandenen
    const leerzeile = (oben) => { if (Math.max(luft, oben) >= 5 && t && !/\n[ \t\u00a0]*\n$/.test(t)) t += "\n"; luft = 0; };
    const gehen = (k, pre) => {
      for (const n of k.childNodes) {
        if (n.nodeType === 3 && pre) { const x = n.nodeValue.replace(/\r\n?/g, "\n"); if (x) { if (luft && x.trim()) leerzeile(0); t += x; } }
        else if (n.nodeType === 3) { if (luft && /[^ \t\r\n]/.test(n.nodeValue)) { if (/[^\s]/.test(n.nodeValue)) leerzeile(0); else luft = 0; } const x = n.nodeValue.replace(/[ \t\r\n]+/g, " "); t += !t || t.endsWith("\n") ? x.replace(/^ /, "") : x; }
        else if (n.nodeType === 1 && !/^(STYLE|SCRIPT|HEAD|TITLE|META)$/.test(n.nodeName)) {
          if (n.nodeName === "BR") { luft = 0; t = t.replace(/ $/, "") + "\n"; continue; }
          const block = BLOCK.test(n.nodeName), ws = n.style?.whiteSpace || ""; if (block) neueZeile();
          const leer = !/\S/.test(n.textContent), [oben, unten] = block && !leer ? abstand(n, regeln) : [0, 0];
          if (oben) { const vor = luft; luft = Math.max(vor, oben); leerzeile(0); }
          gehen(n, ws ? /^(pre|break-spaces)/.test(ws) : pre || n.nodeName === "PRE"); if (block) neueZeile();
          if (unten) luft = Math.max(luft, unten);
        }
      }
    };
    gehen(knoten, false);
    return t.replace(/\u00a0/g, " ").replace(/[ \t]+\n/g, "\n").replace(/\s+$/, "").replace(/^\n+/, "");
  }
  // Beginn des zitierten Verlaufs (Outlook am PC, im Web, am Handy; Gmail)
  const VERLAUF = '#appendonsend, #divRplyFwdMsg, hr[tabindex="-1"], #mail-editor-reference-message-container, .gmail_quote';
  function zerlegen(body) {
    const inhalt = body?.content || "";
    if (String(body?.contentType || "").toLowerCase() !== "html") return { html: false, eigen: inhalt.replace(/\r\n/g, "\n").trimEnd(), verlauf: "", formatiert: false };
    const doc = lesen(inhalt), regeln = abstandRegeln(doc), marke = doc.querySelector(VERLAUF), r = doc.createRange();
    r.selectNodeContents(doc.body); if (marke) r.setEndBefore(marke);
    const oben = r.cloneContents(); let verlauf = "";
    if (marke) { const u = doc.createRange(); u.selectNodeContents(doc.body); u.setStartBefore(marke); verlauf = textAus(u.cloneContents(), regeln); }
    return { html: true, eigen: textAus(oben, regeln), verlauf, formatiert: !!oben.querySelector("img, table, b, strong, i, em, u, ul, ol, h1, h2, h3, h4, a[href^='http']") };
  }
  // Text als HTML-Block, Zeile für Zeile
  function alsBlock(doc, text) {
    const teil = doc.createElement("div"); teil.setAttribute("style", "font-family:Aptos,Calibri,Arial,sans-serif;font-size:11pt");
    for (const z of text.split("\n")) { const d = doc.createElement("div"); if (z.trim()) d.textContent = z.replace(/ {2}/g, " \u00a0"); else d.append(doc.createElement("br")); teil.append(d); }
    return teil;
  }
  // C228: Antwort über den von Outlook angelegten Verlauf setzen, nichts davon ändern
  function voranstellen(body, text) {
    if (String(body?.contentType || "").toLowerCase() !== "html") return { contentType: "text", content: `${text}\n\n${body?.content || ""}` };
    const doc = lesen(body.content), teil = alsBlock(doc, text); teil.append(doc.createElement("br")); doc.body.prepend(teil);
    return { contentType: "html", content: doc.documentElement.outerHTML };
  }
  // Der formatierte Teil über dem Verlauf, für die Ansicht im Original
  function eigenesHtml(body) {
    const doc = lesen(body.content), marke = doc.querySelector(VERLAUF);
    if (marke) { const r = doc.createRange(); r.selectNodeContents(doc.body); r.setStartBefore(marke); r.deleteContents(); }
    return doc.documentElement.outerHTML;
  }
  // Neuer Text in den Entwurf; alles ab dem zitierten Verlauf bleibt wie es ist
  function zusammensetzen(body, text) {
    if (String(body?.contentType || "").toLowerCase() !== "html") return { contentType: "text", content: text };
    const doc = lesen(body.content), marke = doc.querySelector(VERLAUF), r = doc.createRange();
    r.selectNodeContents(doc.body); if (marke) r.setEndBefore(marke);
    r.deleteContents();
    const teil = alsBlock(doc, text);
    if (marke) teil.append(doc.createElement("br"));
    doc.body.prepend(teil);
    return { contentType: "html", content: doc.documentElement.outerHTML };
  }
  /* Empfänger als Zeile: „Name <adresse>; …“ */
  const alsZeile = (liste) => (liste || []).map(({ emailAddress: e = {} }) => { const n = String(e.name || "").replace(/[<>;,"]/g, " ").trim(); return e.address ? (n && n.toLowerCase() !== e.address.toLowerCase() ? `${n} <${e.address}>` : e.address) : n; }).filter(Boolean).join("; ");
  function ausZeile(zeile) {
    const gut = [], falsch = [];
    for (const teil of String(zeile || "").split(/[;,\n]+/).map((x) => x.trim()).filter(Boolean)) {
      const m = /^(?:(.*?)\s*<\s*)?([^\s<>;,@]+@[^\s<>;,@]+\.[^\s<>;,@]{2,})\s*>?$/.exec(teil);
      if (m) gut.push({ emailAddress: { address: m[2], ...(m[1]?.trim() ? { name: m[1].trim() } : {}) } }); else falsch.push(teil);
    }
    return { gut, falsch };
  }

  /* ---------- Liste ---------- */
  function ansicht() {
    if (!S.post) return postSegment() + `<div class="karte"><p class="leer">Entwürfe werden gelesen …</p></div>`;
    const zeile = (m) => {
      const an = m.toRecipients?.[0]?.emailAddress || {}, namen = (m.attachments || []).filter((x) => !x.isInline).map((x) => x.name), mit = m.hasAttachments || namen.length;
      return `<li data-such="${esc(`${empfaenger(m)} ${an.address || ""} ${m.subject || ""} ${namen.join(" ")}`.toLowerCase())}" data-anhang="${mit ? 1 : 0}"><button class="zeile post-zeile" data-entwurf="${esc(m.id)}">${avatar(an.name, an.address)}<span class="zeile-haupt">
      <span class="post-z1"><span class="zeile-titel">${esc(empfaenger(m) || "(ohne Empfänger)")}</span><span class="post-zeit">${esc(kurzDatum(m.lastModifiedDateTime))}</span></span>
      <span class="post-betreff">${mit ? `<span class="post-klammer" title="Mit Anhang">${ic("anhang")}</span>` : ""}${esc(m.subject || "(ohne Betreff)")}</span>
      <span class="post-vorschau">${esc((m.bodyPreview || "").replace(/\s+/g, " ").slice(0, 160))}</span>
      ${namen.length ? `<span class="post-marken">${namen.slice(0, 2).map((n) => `<span class="post-marke">${esc(n)}</span>`).join("")}${namen.length > 2 ? `<span class="post-marke">+${namen.length - 2}</span>` : ""}</span>` : ""}</span></button></li>`;
    };
    return postSegment() + `<div class="post-werkzeug" data-unten="entwuerfe">
      <div class="segment post-filter" role="group" aria-label="Entwürfe filtern">${[["alle", "Alle"], ["anhang", "Mit Anhang"]].map(([w, t], i) => `<button type="button" data-post-filter="${w}" aria-pressed="${i === 0}">${t}</button>`).join("")}</div>
      <label class="post-suche">${ic("suche")}<input type="search" id="post-suche" placeholder="Empfänger, Betreff oder Datei suchen" aria-label="Entwürfe durchsuchen" autocomplete="off"></label></div>
      <div class="karte post-karte"><div class="karte-kopf"><h2>Entwürfe</h2><span class="neben">${S.post.length}</span></div>
      ${S.post.length ? postListe(S.post, "lastModifiedDateTime", zeile) : `<p class="leer">Keine Entwürfe.</p>`}
      <p class="leer" id="post-nichts" hidden>Nichts gefunden.</p>
      <p class="hinweis">Auch in Outlook angelegte Entwürfe erscheinen hier. Vor dem Senden fragt die App, ob eine Aufgabe zum Nachhaken abgelegt wird.</p>
      <p class="hinweis" id="post-stand" style="margin:8px 0 0">${postStandText()}</p>
      <button type="button" class="knopf" id="post-neu" style="margin-top:8px">Neu laden</button></div>`;
  }

  /* ---------- Ein Entwurf ---------- */
  const rest = new Map();   // nicht gespeicherte Eingaben, falls das Speichern beim Schließen scheitert
  async function oeffnen(id) {
    status("Entwurf wird geladen …");
    let m;
    try { m = await OUTLOOK.entwurfLesen(id); } catch (e) { fehler(e); return; }
    if (!m) { status("Entwurf nicht gefunden.", true); return; }
    $("#meldung").classList.remove("an");
    const teile = zerlegen(m.body), original = teile.formatiert && !rest.has(id), bcc = !!m.bccRecipients?.length;
    let alt = { an: alsZeile(m.toRecipients), cc: alsZeile(m.ccRecipients), bcc: alsZeile(m.bccRecipients), betreff: m.subject || "", text: teile.eigen };
    const start = { ...alt, ...(rest.get(id) || {}) };
    const kopfFeld = (fid, name, wert, extra = "") => feldText(fid, name, wert, `data-kein-diktat ${extra}`);
    const dlg = blattOeffnen(blattHtml("Entwurf", `
      <div class="feldgruppe">${kopfFeld("e-an", "An", start.an, 'inputmode="email" autocapitalize="off" placeholder="name@beispiel.de"')}${kopfFeld("e-cc", "Cc", start.cc, 'inputmode="email" autocapitalize="off"')}${bcc ? kopfFeld("e-bcc", "Bcc", start.bcc, 'inputmode="email" autocapitalize="off"') : ""}${kopfFeld("e-betreff", "Betreff", start.betreff)}</div>
      <div class="anh-kacheln ew-anh" id="p-anh" aria-label="Anhänge"${m.hasAttachments ? "" : " hidden"}><p class="hinweis">Anhänge werden gelesen …</p></div>
      ${original ? `<div class="ew-original" id="e-original"></div>` : ""}
      <textarea class="post-antwort ew-text" id="e-text" aria-label="Text" rows="${Math.min(16, Math.max(7, start.text.split("\n").length + 1))}"${original ? " readonly hidden" : ""}>${esc(start.text)}</textarea>
      ${teile.formatiert ? `<div id="e-format"><p class="hinweis">Dieser Text enthält Formatierungen, Links oder Bilder. Hier bearbeitet, wird er zu einfachem Text.</p>${rest.has(id) ? "" : `<button type="button" class="knopf-klein" id="e-trotzdem">Text trotzdem hier bearbeiten</button>`}</div>` : ""}
      ${teile.verlauf ? `<details class="ew-verlauf"><summary>Bisheriger Verlauf (geht unverändert mit)</summary><div class="post-text">${esc(mailText(teile.verlauf))}</div></details>` : ""}
      <div class="ew-dazu"><button type="button" class="knopf" id="e-datei">Datei anhängen</button>${S.eingang.length ? `<button type="button" class="knopf" id="e-scan">Scan anhängen</button>` : ""}<input type="file" id="e-dateien" multiple hidden></div>
      <div class="an-liste" id="e-scans" hidden></div>
      <div class="post-nebenaktionen">${m.webLink ? `<a class="knopf-text" href="${esc(m.webLink)}" target="_blank" rel="noopener">In Outlook öffnen</a>` : "<span></span>"}<button type="button" class="knopf-text gefahr" id="e-loeschen">${ic("papierkorb")}Löschen</button></div>
      <div class="post-nebenaktionen"><button type="button" class="knopf-text" id="e-verwerfen" hidden>Änderungen verwerfen</button></div>`,
    // Daumenzone: Senden unten; die Entscheidungen ploppen beim Senden auf (C130)
    `<button type="button" class="knopf knopf-zu" data-zu aria-label="Schließen">✕</button>
     <button type="button" class="knopf" id="e-speichern" disabled>Gespeichert</button>
     <button type="submit" class="knopf primaer" id="e-senden" style="flex:1">Senden …</button>`, "eform"));
    if (original) NACHRICHT.zeigen($("#e-original", dlg), { id: m.id, html: eigenesHtml(m.body) }, { fremdeBilder: false });
    const f = (x) => $(`#e-${x}`, dlg), form = $("#eform", dlg);
    const werte = () => ({ an: f("an").value.trim(), cc: f("cc").value.trim(), bcc: bcc ? f("bcc").value.trim() : "", betreff: f("betreff").value.trim(), text: f("text").value });
    const geaendert = (w) => Object.keys(alt).filter((k) => w[k] !== alt[k]);
    // Ausgangsstand so, wie ihn die Felder wiedergeben (Zeilenumbrüche, Leerzeichen) – sonst gälte Unverändertes als geändert
    const fuellen = (w) => { for (const k of Object.keys(alt)) if (f(k) && w[k] !== undefined) f(k).value = w[k]; };
    fuellen(alt); alt = werte(); if (rest.has(id)) fuellen(rest.get(id));
    let fertig = false, laeuft = false;
    const aktual = () => { const n = geaendert(werte()).length; f("speichern").disabled = !n || laeuft; f("speichern").textContent = n ? "Speichern" : "Gespeichert"; f("verwerfen").hidden = !n; };
    const sperren = (an) => { laeuft = an; f("senden").disabled = an; $$("#e-datei, #e-scan, #e-loeschen, .anh-weg", dlg).forEach((b) => { b.disabled = an; }); aktual(); };
    // Nur Geändertes an Outlook schicken; falsche Adressen halten an
    async function sichern(w) {
      const neu = geaendert(w); if (!neu.length) return;
      const felder = {};
      for (const [k, ziel, name] of [["an", "toRecipients", "An"], ["cc", "ccRecipients", "Cc"], ["bcc", "bccRecipients", "Bcc"]]) {
        if (!neu.includes(k)) continue;
        const e = ausZeile(w[k]); if (e.falsch.length) throw new Error(`${name}: „${e.falsch[0]}“ ist keine gültige E-Mail-Adresse.`);
        felder[ziel] = e.gut;
      }
      if (neu.includes("betreff")) felder.subject = w.betreff;
      if (neu.includes("text")) felder.body = zusammensetzen(m.body, w.text);
      await OUTLOOK.entwurfAendern(m.id, felder);
      Object.assign(m, felder); alt = { ...w }; rest.delete(m.id);
      const z = (S.post || []).find((x) => x.id === m.id);
      if (z) { Object.assign(z, felder, { lastModifiedDateTime: new Date().toISOString() }); if (felder.body) z.bodyPreview = w.text.slice(0, 200); delete z.body; }
    }
    const liste = () => { if (zeigtPost() && postOrdner() === "entwuerfe") render(); };
    form.addEventListener("input", aktual);
    f("trotzdem")?.addEventListener("click", (e) => { f("original")?.remove(); f("text").hidden = false; f("text").readOnly = false; e.currentTarget.remove(); f("text").focus(); });
    f("verwerfen").addEventListener("click", () => { fuellen(alt); rest.delete(m.id); aktual(); status("Änderungen verworfen"); });
    f("speichern").addEventListener("click", async () => {
      sperren(true);
      try { await sichern(werte()); status("Entwurf gespeichert"); } catch (e) { fehler(e); } finally { sperren(false); }
    });
    // Schließen (✕, daneben tippen, Zurück) speichert wie Outlook; scheitert es, bleiben die Eingaben bis zum nächsten Öffnen
    let zuletzt;
    zuletzt = werte();
    form.addEventListener("input", () => { zuletzt = werte(); }); f("verwerfen").addEventListener("click", () => { zuletzt = werte(); });
    dlg.addEventListener("close", async () => {
      if (fertig) return;
      if (geaendert(zuletzt).length) {
        try { await sichern(zuletzt); status("Entwurf gespeichert"); }
        catch (e) { rest.set(m.id, zuletzt); status(`Nicht gespeichert: ${e.message || e} Beim nächsten Öffnen sind Ihre Eingaben noch da.`, true); }
      }
      liste();
    }, { once: true });

    /* Anhänge: wirken sofort im Outlook-Entwurf */
    const merken = () => { const z = (S.post || []).find((x) => x.id === m.id), l = m._anh || []; m.hasAttachments = l.length > 0; if (z) { z.hasAttachments = m.hasAttachments; z.attachments = l.map((x) => ({ name: x.name, contentType: x.contentType, isInline: false })); } };
    const zeigen = async () => { await anhaengeZeigen(m, dlg, weg); merken(); };
    async function weg(a) {
      if (!(await frage("Anhang entfernen?", `„${a.name}“ wird aus dem Entwurf entfernt.`, { ja: "Entfernen" }))) return;
      sperren(true);
      try { await OUTLOOK.anhangEntfernen(m.id, a.id); status("Anhang entfernt"); await zeigen(); } catch (e) { fehler(e); } finally { sperren(false); }
    }
    async function dazu(namen, holen) {
      sperren(true); let n = 0;
      try { for (const x of namen) { status(`Anhang: ${x.name}`); const b = await holen(x); await OUTLOOK.anhangAnfuegen(m.id, b, x.name, b.type); n++; } status(n === 1 ? "Anhang angefügt" : `${n} Anhänge angefügt`); }
      catch (e) { fehler(e); }
      finally { await zeigen().catch(() => {}); sperren(false); }
    }
    f("datei").addEventListener("click", () => f("dateien").click());
    f("dateien").addEventListener("change", (e) => { const l = [...e.target.files]; e.target.value = ""; if (l.length) dazu(l, (x) => x); });
    f("scan")?.addEventListener("click", () => {
      const box = f("scans"); box.hidden = !box.hidden; if (box.hidden) return;
      box.innerHTML = S.eingang.map((x, i) => `<label class="an-zeile"><input type="checkbox" data-e-scan="${i}"> <span>${esc(x.name)}</span> <small>${groesseText(x.size)}</small></label>`).join("") + `<button type="button" class="knopf" id="e-scan-ok">Ausgewählte anhängen</button>`;
      const scans = S.eingang.slice();
      f("scan-ok").addEventListener("click", () => { const l = $$("[data-e-scan]", box).filter((x) => x.checked).map((x) => scans[+x.dataset.eScan]); if (!l.length) { status("Bitte einen Scan anhaken.", true); return; } box.hidden = true; dazu(l, (x) => OD.inhalt(x)); });
    });
    zeigen();

    f("loeschen").addEventListener("click", async () => {
      if (!(await frage("Entwurf löschen?", `„${m.subject || "(ohne Betreff)"}“ kommt in „Gelöschte Elemente“ und lässt sich dort in Outlook wiederherstellen.`, { ja: "Löschen" }))) return;
      sperren(true);
      try { await OUTLOOK.loeschen(m.id); fertig = true; rest.delete(m.id); S.post = (S.post || []).filter((x) => x.id !== m.id); dlg.close(); status("Entwurf gelöscht"); render(); } catch (e) { fehler(e); sperren(false); }
    });
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault(); if (laeuft) return;
      const w = werte(), ziel = ausZeile(w.an), kopie = [ausZeile(w.cc), ausZeile(w.bcc)], falsch = [ziel, ...kopie].flatMap((x) => x.falsch)[0];
      if (falsch) { f(["an", "cc", "bcc"].find((k) => ausZeile(w[k]).falsch.includes(falsch)))?.focus(); status(`„${falsch}“ ist keine gültige E-Mail-Adresse.`, true); return; }
      if (!ziel.gut.length) { status("Bitte einen Empfänger eintragen.", true); f("an").focus(); return; }
      const erster = ziel.gut[0].emailAddress, an = ziel.gut.map((x) => x.emailAddress.address).join(", ");
      const e = await sendenFragen({ betreff: w.betreff, an, vorschlag: mailOrdnerVorschlag(erster.address, erster.name, w.betreff) });
      if (!e) { status("Nicht gesendet."); return; }
      const { wahl, ordner, dateiname, ergaenzt } = e;
      sperren(true);
      let raus = false;
      try {
        await sichern(w);   // erst speichern, dann senden: verschickt wird genau, was hier steht
        // Kennzeichnung vor dem Senden: wandert mit in „Gesendet“ und erscheint dort als „nachhaken“
        if (wahl !== "keine") await OUTLOOK.kennzeichnen(m.id, wahl).catch(() => {});
        status("Wird gesendet …");
        const erg = await sendenUndAblegen(m, ordner, erster.address, dateiname);
        LERNEN.gesendet(m.id, an);
        raus = fertig = true; S.post = (S.post || []).filter((x) => x.id !== m.id);
        if (wahl !== "keine" && ergaenzt) await kalenderErgaenzen("Post", ergaenzt, [gesendetBezug(erg, m.subject)], erg.abgelegt ? `Abgelegt: ${erg.abgelegt.name} → ${erg.abgelegt.ordner}` : "");
        else if (wahl !== "keine") await kalenderSchreiben("Post", { titel: `Nachhaken: ${m.subject || "E-Mail"} (${an})`.slice(0, 140), datum: wahl, notiz: `Gesendet ${mailDatum(new Date().toISOString())} an ${an}${erg.abgelegt ? `\nAbgelegt: ${erg.abgelegt.name} → ${erg.abgelegt.ordner}` : ""}`, ...(gesendetBezug(erg, m.subject) ? { bezug: gesendetBezug(erg, m.subject) } : {}) });
        dlg.close(); status(sendText(wahl, erg, ordner, ergaenzt), !!(ordner && !erg.abgelegt)); render();
      } catch (err) {
        if (raus) { dlg.close(); render(); status(`Gesendet, aber die Aufgabe kam nicht in den Kalender: ${err.message || err}`, true); }
        else { fehler(err); sperren(false); }
      }
    });
    aktual();
  }
  return { ansicht, oeffnen, zerlegen, zusammensetzen, voranstellen, ausZeile, alsZeile };
})();
