/* Büro – aus Peters Arbeit mit E-Mails lernen (C155), ohne KI.
   Gemerkt wird je Absender und Art (Beleg, Mahnung, Sonstiges), was zuletzt getan wurde: ablegen, Aufgabe, weiterleiten,
   archivieren, löschen. Daraus wird ein Vorschlag als Knopf an der E-Mail. Von allein passiert nie etwas.
   Belege von Anbietern, die hier noch nie bearbeitet wurden: Die App sucht im OneDrive den neuesten Beleg desselben
   Anbieters und schlägt dessen Ordner und Namensformat vor (nur lesend).
   Gespeichert in status.json › gewohnheiten: Schlüssel → { name, letzte: [{ tu, ordner, teile, aufgabe, bereich, archiv, an, zeit, m }], vorlage, vorlagen, aus }
   vorlagen (C260): die letzten Namen desselben Anbieters, ältester zuerst; vorlage bleibt der letzte davon */
"use strict";
const LERNEN = (() => {
  const MAX_LETZTE = 5, MAX_EINTRAEGE = 300, TAG = 864e5;
  const PLATTFORM = /^(?:stripe|paypal|paddle|fastspring|klarna|sumup|lexoffice|lexware|sevdesk|zendesk|amazonses|sendgrid|mailgun)$/;
  const RECHTSFORM = /[,\s]+(?:inc|pbc|llc|ltd|limited|gmbh(?:\s*&\s*co\.?\s*kg)?|mbh|ag|kg|ohg|gbr|se|corp|corporation|company|s\.?a\.?r\.?l|b\.?v|ug)\.?(?=$|[\s,])/gi;
  const klein = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, "");
  const nameOhneForm = (n) => String(n || "").replace(/["']/g, "").replace(RECHTSFORM, "").replace(/\s+/g, " ").trim();

  /* ---------- Wer und was ---------- */
  function artVon(m) {
    const b = String(m?.subject || "").toLowerCase();
    if (/mahnung|zahlungserinnerung|payment (?:failed|overdue)|past due/.test(b)) return "mahnung";
    if (/(?<!be)rechnung|invoice|\breceipt\b|\bbeleg|quittung|gutschrift|credit note|\brg\b|zahlungsbest(?:ä|ae)tigung/.test(b)) return "beleg";
    return "sonst";
  }
  // „mail.anthropic.com“ → „anthropic“; bei Zahlungsdiensten (Stripe …) zählt der Anbietername, bei Freemail die Adresse
  function anbieter(a) {
    const adr = String(a?.address || "").trim().toLowerCase(); if (!adr.includes("@")) return null;
    const name = nameOhneForm(a.name);
    if (FREEMAIL.test(adr)) return { id: adr, wort: "", name: name || adr };
    const t = adr.split("@")[1].split("."), kern = t.length > 2 && /^(?:co|com|ac|org)$/.test(t[t.length - 2]) ? t[t.length - 3] : t[t.length - 2] || t[0];
    if (PLATTFORM.test(kern)) { const w = klein(name); return w.length > 2 ? { id: w, wort: w, name } : { id: adr, wort: "", name: adr }; }
    return { id: klein(kern) || adr, wort: klein(kern), name: klein(name).includes(klein(kern)) ? name : kern.replace(/^./, (c) => c.toUpperCase()) };
  }
  // In der Liste ist nur der Textanfang da; er reicht, um bei „WG:“ den ursprünglichen Absender zu finden
  const absenderVon = (m) => echterAbsender(m.body ? m : { ...m, body: { content: m.bodyPreview || "" } }, m.from?.emailAddress || {});
  // C190: Selbst weitergeleitete Belege: Statt der eigenen Adresse zählt der Lieferant aus dem Beleg
  const kurzName = (n) => nameOhneForm(n).replace(/\s+(?:Deutschland|Germany|Europe|Niederlassung.*|S\.? ?à.*)$/i, "").trim();
  function lieferant(b) {
    const w = klein(b?.lieferant); if (w.length < 3) return null;
    const bekannt = Object.entries(S.status?.gewohnheiten || {}).filter(([k, g]) => k.endsWith("|beleg") && !k.includes("@") && w.includes(k.split("|")[0]) && g.letzte?.length).sort((x, y) => y[0].length - x[0].length)[0];
    if (bekannt) { const id = bekannt[0].split("|")[0]; return { id, wort: id, name: bekannt[1].vorlage?.rest || bekannt[1].name }; }
    const name = kurzName(b.lieferant); return klein(name).length > 2 ? { id: klein(name), wort: klein(name), name } : null;
  }
  function schluessel(m, absender = absenderVon(m)) {
    if (absender?.lieferant) return { art: "beleg", wer: absender.lieferant, id: `${absender.lieferant.id}|beleg` };
    const w = anbieter(absender); if (!w) return null;
    const art = artVon(m);
    return { art, wer: w, id: art === "sonst" ? `${String(absender.address).toLowerCase()}|sonst` : `${w.id}|${art}` };
  }

  /* ---------- Merken ---------- */
  // „2026-12-07 R 13,34€ Microsoft.pdf“ → { betrag: true, rest: "Microsoft", tag: "2026-12-07" }
  const NAME = /^(\d{4}-\d{2}-\d{2}) ([RG]) (?:\d[\d.]*,\d{2}\s*[€$]\s*)?(.+?)\.pdf$/i;
  function vorlageAus(name) {
    const m = NAME.exec(String(name || "")); if (!m) return null;
    const rest = m[3].replace(/ (?:Zahlungsbeleg|\d)$/i, "").trim();
    return rest ? { betrag: /^\S+ [RG] \d[\d.]*,\d{2}\s*[€$]/.test(name), rest, tag: m[1] } : null;
  }
  const alsForm = (v) => ({ ...v, thema: v.rest });   // so erwartet es bestand.js
  // In den Status schreiben (innerhalb von statusAendern). e = { tu, ordner, teile, aufgabe, bereich, archiv, an, namen, ersetzt }
  function eintragen(s, m, absender, e) {
    const k = schluessel(m, absender); if (!k) return;
    const alle = s.gewohnheiten = { ...(s.gewohnheiten || {}) }, g = { ...(alle[k.id] || {}), name: k.art === "sonst" ? (absender || absenderVon(m)).name || k.wer.name : k.wer.name };
    const { namen = [], ersetzt = [], ...tat } = e, letzte = (g.letzte || []).slice(), vor = letzte[letzte.length - 1];
    const neu = { ...tat, zeit: new Date().toISOString(), m: m.internetMessageId || m.conversationId || m.id };
    // Erst weitergeleitet oder abgelegt, dann weggeräumt: das ist eine Bearbeitung, nicht zwei
    if (vor && vor.m === neu.m && neu.tu === "archiv" && vor.tu !== "archiv") letzte[letzte.length - 1] = { ...vor, archiv: true };
    else letzte.push(neu);
    g.letzte = letzte.slice(-MAX_LETZTE);
    const l = namen.map((n, i) => [vorlageAus(n), ersetzt[i] ? vorlageAus(ersetzt[i]) : null]).filter(([v]) => v); if (l.length) g.vorlage = l[0][0];
    let formen = (g.vorlagen || (alle[k.id]?.vorlage ? [alle[k.id].vorlage] : [])).map(alsForm);
    for (const [v, statt] of l.reverse()) formen = BESTAND.formMerken(formen, alsForm(v), g.name, statt && alsForm(statt));   // der erste Anhang zuletzt: er gilt wie bisher
    if (l.length) g.vorlagen = formen.map(({ thema, ...v }) => v);
    alle[k.id] = g;
    const ids = Object.keys(alle);
    if (ids.length > MAX_EINTRAEGE) ids.sort((a, b) => String(alle[a].letzte?.at(-1)?.zeit).localeCompare(String(alle[b].letzte?.at(-1)?.zeit))).slice(0, ids.length - MAX_EINTRAEGE).forEach((x) => delete alle[x]);
  }
  // Lernen darf die eigentliche Aktion nie stören
  const merken = (m, absender, e) => schluessel(m, absender) ? statusAendern((s) => eintragen(s, m, absender, e)).then(() => { if (zeigtPost() && postOrdner() === "eingang" && !blattOffen()) postNeuZeichnen(); }).catch((x) => console.warn("Lernen", x)) : Promise.resolve();

  /* ---------- Vorschlagen ---------- */
  const gleich = (a, b) => a.tu === b.tu && ordnerKlein(a.ordner || "") === ordnerKlein(b.ordner || "") && (a.an || "") === (b.an || "") && !!a.aufgabe === !!b.aufgabe;
  function fuer(m, absender) {
    const k = schluessel(m, absender); if (!k) return null;
    const g = S.status?.gewohnheiten?.[k.id];
    if (g?.aus) return null;
    const l = g?.letzte || [], z = l[l.length - 1];
    if (z) {
      const n = l.filter((x) => gleich(x, z)).length;
      // Wegräumen erst vorschlagen, wenn es zweimal hintereinander so war
      if ((z.tu === "archiv" || z.tu === "loeschen") && !(l.length > 1 && gleich(l[l.length - 2], z))) return null;
      return { ...z, ordner: z.ordner ? MERK.neu(z.ordner) : "", vorlage: g.vorlage || null, vorlagen: g.vorlagen || null, n, quelle: "gelernt", art: k.art, wer: k.wer };
    }
    const a = k.art === "beleg" && m.hasAttachments ? archiv[k.wer.wort]?.treffer : null;
    return a ? { tu: "ablage", ordner: MERK.neu(a.ordner), teile: "anhang", archiv: true, vorlage: a.vorlage, n: 0, quelle: "archiv", beispiel: a.beispiel, art: k.art, wer: k.wer } : null;
  }
  const grund = (v) => v.quelle === "archiv" ? `wie der ${v.wer.name}-Beleg vom ${datumDe(v.beispiel.slice(0, 10))}` : v.n > 1 ? `${v.n}× so gemacht` : "wie zuletzt";
  const text = (v) => ({ ablage: `Ablegen in „${ordnerKurz(v.ordner)}“${v.aufgabe ? " + Aufgabe" : ""}`, aufgabe: "Als Aufgabe", weiter: `Weiterleiten an ${v.an}`, archiv: "Archivieren", loeschen: "Löschen" })[v.tu] || "";
  const SYMBOL = { ablage: "ordner", aufgabe: "todos", weiter: "antworten", archiv: "archiv", loeschen: "papierkorb" };
  function knopf(m) {
    const v = fuer(m); if (!v || !text(v)) return "";
    return `<button type="button" class="lern-knopf" data-lern="${esc(m.id)}">${ic(SYMBOL[v.tu])}<span><b>${esc(text(v))}</b><small>Vorschlag: ${esc(grund(v))}</small></span></button>`;
  }

  /* ---------- Neue Anbieter: neuester Beleg im OneDrive ---------- */
  let archiv = LS.get("lernArchiv", {}), sucht = false;
  async function suchen(wort) {
    const j = await graph(`${GRAPH}/root/search(q='${encodeURIComponent(wort)}')?$select=id,name,file,parentReference&$top=100`);
    const l = (j?.value || []).filter((d) => d.file && NAME.test(d.name) && klein(NAME.exec(d.name)[3]).includes(wort)).sort((a, b) => b.name.localeCompare(a.name));
    for (const d of l.slice(0, 4)) {
      if (!d.parentReference?.id) continue;
      const o = await graph(`${GRAPH}/items/${encodeURIComponent(d.parentReference.id)}?$select=id,name,folder,parentReference`), ordner = MERK.ortVon(o);
      if (ordner && !/^scans(?:\/|$)/i.test(ordner)) return { ordner, beispiel: d.name.replace(/\.pdf$/i, ""), vorlage: vorlageAus(d.name) };
    }
    return null;
  }
  // Höchstens 5 Anbieter je Durchgang; Treffer gelten einen Tag, „nichts gefunden“ sechs Stunden. true = neue Vorschläge
  async function nachschlagen(mails) {
    if (sucht || !S.status) return false;
    const offen = new Set();
    for (const m of mails || []) {
      if (!m.hasAttachments || artVon(m) !== "beleg") continue;
      const k = schluessel(m); if (!k || k.wer.wort.length < 3 || S.status.gewohnheiten?.[k.id]) continue;
      const a = archiv[k.wer.wort]; if (!a || Date.now() - a.stand > (a.treffer ? TAG : TAG / 4)) offen.add(k.wer.wort);
    }
    if (!offen.size) return false;
    sucht = true; let neu = false;
    try {
      for (const w of [...offen].slice(0, 5)) {
        try { const treffer = await suchen(w); if (JSON.stringify(treffer) !== JSON.stringify(archiv[w]?.treffer || null)) neu = true; archiv[w] = { stand: Date.now(), treffer }; }
        catch (e) { console.warn("Beleg suchen", e); }
      }
      archiv = Object.fromEntries(Object.entries(archiv).sort((a, b) => b[1].stand - a[1].stand).slice(0, 80)); LS.set("lernArchiv", archiv);
    } finally { sucht = false; }
    return neu;
  }

  /* ---------- Dateiname für Belege: Datum, R/G, Betrag, Anbieter/Inhalt ---------- */
  const MON = { jan: 1, feb: 2, mar: 3, "mär": 3, apr: 4, may: 5, mai: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, okt: 10, nov: 11, dec: 12, dez: 12 };
  function datumAus(t) {
    const iso = (j, mo, d) => +mo >= 1 && +mo <= 12 && +d >= 1 && +d <= 31 ? `${j}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}` : "";
    const m = /(?:rechnungsdatum|belegdatum|ausstellungsdatum|invoice date|date of issue|date paid|date due)[^0-9a-zäöü]{0,12}([^\n]{6,30})/i.exec(t); if (!m) return "";
    let x = /^(\d{1,2})\.(\d{1,2})\.(20\d{2})/.exec(m[1]); if (x) return iso(x[3], x[2], x[1]);
    x = /^(20\d{2})-(\d{2})-(\d{2})/.exec(m[1]); if (x) return iso(x[1], x[2], x[3]);
    x = /^([a-z]{3})[a-z]*\.? (\d{1,2}),? (20\d{2})/i.exec(m[1]); if (x && MON[x[1].toLowerCase()]) return iso(x[3], MON[x[1].toLowerCase()], x[2]);
    x = /^(\d{1,2})\.? ([a-zä]{3})[a-zä]*\.? (20\d{2})/i.exec(m[1]); if (x && MON[x[2].toLowerCase()]) return iso(x[3], MON[x[2].toLowerCase()], x[1]);
    return "";
  }
  function betragAus(t) {
    const zahl = "(\\d{1,3}(?:[.,\\s]\\d{3})*[.,]\\d{2})(?!\\d)", de = (z) => { const n = z.replace(/\s/g, ""), cent = n.slice(-2), ganz = n.slice(0, -3).replace(/[.,]/g, ""); return (+`${ganz}.${cent}`).toLocaleString("de-DE", { minimumFractionDigits: 2 }); };
    // Vorrang: tatsächlich gezahlt/fällig, dann Gesamtbetrag; „Subtotal“ zählt nicht
    for (const wort of ["amount paid|amount due|total due|zu zahlen(?:der betrag)?|zahlbetrag|rechnungsbetrag", "gesamtbetrag|endbetrag|gesamtsumme|grand total", "(?<![a-z-])total(?! excl)"]) {
      const m = new RegExp(`(?:${wort})[^0-9€$]{0,30}(€|eur|\\$|usd)?\\s*${zahl}\\s*(€|eur|\\$|usd)?`, "i").exec(t);
      if (m) return de(m[2]) + (/\$|usd/i.test(m[1] || m[3] || "") ? "$" : "€");
    }
    return "";
  }
  // passt: hier landen Anhänge, bei denen der gelernte Name zum Inhalt passt (C260).
  // texte: Anhang-Kennung → Text des PDFs. Ergebnis: Anhang-Kennung → Name (nur für PDFs, nur bei bekanntem Format)
  function belegNamen(m, anhaenge, texte, v, wer, belege = {}, weitergeleitet = false, passt = new Set()) {
    const muster = v?.vorlage || ((artVon(m) === "beleg" || Object.keys(belege).length) && Object.values(S.status?.gewohnheiten || {}).some((g) => g.vorlage?.betrag) && wer ? { betrag: true, rest: wer.name } : null), eigen = (b) => weitergeleitet && b && !b.unsicher.includes("lieferant") && kurzName(b.lieferant) ? { betrag: true, rest: kurzName(b.lieferant) } : null;
    const pdfs = (anhaenge || []).filter((a) => (/\.pdf$/i.test(a.name) && texte?.[a.id]) || (belege[a.id] && /\.(?:jpe?g|png|webp)$/i.test(a.name))), quittung = (a) => /receipt|quittung|zahlungsbeleg/i.test(a.name), erg = {}, weg = new Set();
    for (const a of pdfs.slice().sort((x, y) => quittung(x) - quittung(y))) {
      const b = belege[a.id], art = muster || eigen(b); if (!art) continue;
      const t = texte[a.id] || "", tag = (b && !b.unsicher.includes("datum") && b.datum) || datumAus(t) || String(m.receivedDateTime || "").slice(0, 10);
      // C260: mehrere Namen je Anbieter – der passende zum Inhalt; alte Nummern und Monate fallen weg
      const inhalt = `${m.subject || ""} ${t}`, wahl = v?.vorlage && muster === v.vorlage ? BESTAND.formWaehlen((v.vorlagen?.length ? v.vorlagen : [v.vorlage]).map(alsForm), inhalt, v.wer?.name) : null, form = wahl?.form || art;
      if (wahl?.belegt) passt.add(a.id);
      const gelesen = b ? Math.abs(b.betrag).toLocaleString("de-DE", { minimumFractionDigits: 2 }) + ({ EUR: "€", USD: "$", GBP: "£" }[b.waehrung] || b.waehrung) : betragAus(t), betrag = form.betrag ? gelesen : "";
      // Steht der Betrag an anderer Stelle oder in anderer Schreibweise („Hausrat 13,34 EUR“), wird er dort neu eingesetzt
      const geld = form.betrag ? null : b ? { wert: b.betrag, waehrung: b.waehrung || "EUR" } : gelesen ? { wert: +gelesen.replace(/[^\d,]/g, "").replace(",", "."), waehrung: gelesen.endsWith("$") ? "USD" : "EUR" } : null;
      const rest = wahl ? BESTAND.themaRein(form, tag, inhalt, [], geld) || wer?.name || form.rest : form.rest;
      const gut = b ? b.art === "gutschrift" : /gutschrift|credit note/i.test(`${m.subject || ""} ${t.slice(0, 250)}`);
      const zusatz = quittung(a) && pdfs.length > 1 ? " Zahlungsbeleg" : "";
      const n = sichererName(`${tag} ${gut ? "G" : "R"} ${betrag ? betrag + " " : ""}${rest}${zusatz}${/\.[a-z]+$/i.exec(a.name)[0].toLowerCase()}`, a.name);
      if (!weg.has(n)) { weg.add(n); erg[a.id] = n; }
    }
    // Die E-Rechnung heißt wie ihr PDF
    for (const a of (anhaenge || []).filter((x) => /\.xml$/i.test(x.name) && belege[x.id])) { const p = pdfs.find((x) => belege[x.id] === belege[a.id]); if (p && erg[p.id]) erg[a.id] = erg[p.id].replace(/\.pdf$/i, ".xml"); }
    return erg;
  }

  /* ---------- Annehmen ---------- */
  async function annehmen(id) {
    const kurz = (S.post || []).find((x) => x.id === id), v = kurz && fuer(kurz); if (!v) return;
    const weg = (t) => { S.post = (S.post || []).filter((x) => x.id !== id); status(t); render(); };
    try {
      if (v.tu === "loeschen") {
        if (!(await frage("E-Mail löschen?", `„${kurz.subject || "(ohne Betreff)"}“ kommt in „Gelöschte Elemente“ und lässt sich dort in Outlook wiederherstellen.`, { ja: "Löschen" }))) return;
        await OUTLOOK.loeschen(id); weg("Gelöscht"); merken(kurz, undefined, { tu: "loeschen" }); return;
      }
      if (v.tu === "archiv") { await OUTLOOK.archivieren(id); weg("Archiviert"); merken(kurz, undefined, { tu: "archiv" }); return; }
      if (v.tu === "weiter") { await weiterleiten(kurz, v.an); return; }
      status("E-Mail wird geladen …");
      const m = await OUTLOOK.lesen(id); if (!m) { status("E-Mail nicht gefunden.", true); return; }
      kurz.isRead = true; $("#meldung").classList.remove("an");
      mailErledigen(m, m.from?.emailAddress || {}, v.tu === "aufgabe" ? "aufgabe" : "ablage", weg, (t) => { status(t); render(); });
    } catch (e) { fehler(e); }
  }
  // Weiterleiten: Entwurf in Outlook mit allen Anhängen, bearbeitet und gesendet wird im Entwurfsfenster
  const unterwegs = new Map();   // Entwurf → ursprüngliche E-Mail, damit beim Senden der Empfänger gelernt wird
  async function weiterleiten(m, an = "") {
    status("Weiterleitung wird vorbereitet …");
    const e = await OUTLOOK.weiterleitenEntwurf(m.id, an ? ENTWURF.ausZeile(an).gut : []);
    unterwegs.set(e.id, m);
    await ENTWURF.oeffnen(e.id);
  }
  function gesendet(entwurfId, an) {
    const m = unterwegs.get(entwurfId); if (!m) return;
    unterwegs.delete(entwurfId); return merken(m, undefined, { tu: "weiter", an });
  }

  /* ---------- Mehr › Gelernte Vorschläge ---------- */
  const ART = { beleg: "Belege", mahnung: "Mahnungen", sonst: "" };
  function mehrHtml() {
    const l = Object.entries(S.status?.gewohnheiten || {}).filter(([, g]) => g.letzte?.length).sort((a, b) => String(b[1].letzte.at(-1).zeit).localeCompare(String(a[1].letzte.at(-1).zeit)));
    return `<div class="gruppe"><h2>Gelernte Vorschläge</h2>
      ${l.length ? `<details class="anleitung"><summary class="eintrag"><span class="e-text">${l.length} Absender<span class="e-sub">Was die App aus Ihrer Bearbeitung gelernt hat</span></span>${ic("pfeil", "pfeil")}</summary>
      ${l.map(([k, g]) => { const z = g.letzte.at(-1), art = ART[k.split("|").pop()]; return `<button class="eintrag" data-lern-aus="${esc(k)}"><span class="e-text">${esc(g.name)}${art ? ` · ${art}` : ""}<span class="e-sub">${esc(text({ ...z, ordner: z.ordner ? MERK.neu(z.ordner) : "" }))}</span></span><span class="e-wert">${g.aus ? "Aus" : "An"}</span></button>`; }).join("")}</details>`
      : `<div class="eintrag"><span class="e-text">Noch nichts gelernt<span class="e-sub">Nach der ersten bearbeiteten E-Mail steht hier, was die App beim nächsten Mal vorschlägt.</span></span></div>`}</div>`;
  }
  function binden(main) {
    $$("[data-lern]", main).forEach((b) => b.addEventListener("click", () => annehmen(b.dataset.lern)));
    $$("[data-lern-aus]", main).forEach((b) => b.addEventListener("click", async () => {
      const k = b.dataset.lernAus; let aus = false;
      try { await statusAendern((s) => { const g = s.gewohnheiten?.[k]; if (!g) return; aus = !g.aus; s.gewohnheiten = { ...s.gewohnheiten, [k]: { ...g, aus } }; }); $(".e-wert", b).textContent = aus ? "Aus" : "An"; status(aus ? "Wird nicht mehr vorgeschlagen" : "Wird wieder vorgeschlagen"); }
      catch (e) { fehler(e); }
    }));
  }
  return { lieferant, text, symbol: (v) => SYMBOL[v.tu], artVon, anbieter, vorlageAus, betragAus, datumAus, eintragen, merken, fuer, grund, text, knopf, nachschlagen, belegNamen, weiterleiten, gesendet, mehrHtml, binden };
})();
