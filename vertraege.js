/* Büro – Verträge (C102): Verträge, Kredite, Mietverträge, offene Fragen und Beendetes.
   Führend ist eine Excel im OneDrive („Verträge ….xlsx“ in einem Ordner „Mitgliedschaften“). Die App liest sie und schreibt
   einzelne Zeilen zurück, gerechnet wird nur in Excel. Vertragsdateien bleiben im OneDrive: Die Spalte „Ablage“ nennt den Pfad.
   Lesen und Schreiben der Tabellen übernimmt EUER (euer.js). Keine Namen und keine Pfade im Code. */
"use strict";

const VT_TABELLEN = [
  { id: "vertraege", tab: "Vertraege", text: "Verträge", eins: "Vertrag", titel: "Vertrag", sub: ["Anbieter", "Für"], gruppe: "Bereich", betrag: "Betrag", kuerzel: "V" },
  { id: "kredite", tab: "Kredite", text: "Kredite", eins: "Kredit", titel: "Vertrag", sub: ["Bank"], gruppe: "Objekt", betrag: "Rate im Monat", kuerzel: "K" },
  { id: "miete", tab: "Mietvertraege", text: "Miete", eins: "Mietvertrag", titel: "Mieter", sub: ["Wohnung"], betrag: "Miete gesamt", kuerzel: "M" },
  { id: "klaeren", tab: "ZuKlaeren", text: "Klären", eins: "Frage", titel: "Zahlung", sub: ["Frage"], betrag: "Betrag", kuerzel: "Z", nur: ["Antwort"] },
  { id: "beendet", tab: "Beendet", text: "Beendet", eins: "Beendeter Vertrag", titel: "Vertrag", sub: ["Anbieter"], kuerzel: "B" },
];
const VT_DATUM = ["Beginn", "Läuft bis", "Kündigen bis", "Zinsbindung bis", "Laufzeit bis", "Frühestes Ende", "Nächste Staffel"];
const VT_EURO = ["Betrag", "Kosten pro Jahr", "Nennbetrag", "Rate im Monat", "Sondertilgung pro Jahr", "Zahlung pro Jahr", "Kaltmiete", "Nebenkosten", "Miete gesamt", "Einnahme pro Jahr", "Kaution", "Neue Kaltmiete"];
const VT_PROZENT = ["Sollzins"];
const VT_LANG = ["Hinweis", "Antwort", "Frage", "Vermutung"];
const VT_RHYTHMUS = ["monatlich", "vierteljährlich", "halbjährlich", "jährlich"];
const VT_MANDANT = "Mandant", VT_OHNE = "(ohne Mandant)";   // C169: Spalte ist freiwillig, ohne sie bleibt alles wie bisher
const VT_WARNTAGE = 60;   // so früh erscheint eine Kündigungsfrist auf der Startseite
const vtTage = (iso) => Math.round((Date.parse(iso + "T00:00:00Z") - Date.parse(heuteIso() + "T00:00:00Z")) / 864e5);
// Kündigung (C242): steht als fester Satz im Hinweis, damit die Excel keine neue Spalte braucht. Die alten Termine bleiben darin lesbar.
const VT_KUENDIGUNG = /Gekündigt zum (\d{2})\.(\d{2})\.(\d{4})(?: \(vorher: läuft bis (.*?), kündigen bis (.*?)\))?\.\s*/;
const vtArt = (id) => VT_TABELLEN.find((x) => x.id === id) || VT_TABELLEN[0];

const VERTRAG = {
  // Datei finden: gemerkte Kennung, sonst Suche im OneDrive. Bei mehreren Treffern lieber melden als raten.
  async mappe() {
    const als = (el) => ({ id: el.id, webUrl: el.webUrl || "", url: `${GRAPH}/items/${encodeURIComponent(el.id)}/workbook` });
    const id = LS.get("vertragDatei", "");
    if (id) { const el = await graph(`${GRAPH}/items/${encodeURIComponent(id)}?$select=id,name,file,webUrl`); if (el?.file) return als(el); LS.del("vertragDatei"); }
    const r = await graph(`${GRAPH}/root/search(q='Verträge')?$select=id,name,file,webUrl,parentReference&$top=200`);
    const treffer = [];
    for (const x of (r?.value || []).filter((y) => y.file && /^Verträge .+\.xlsx$/i.test((y.name || "").normalize("NFC")))) {
      const el = await graph(`${GRAPH}/items/${encodeURIComponent(x.id)}?$select=id,name,file,webUrl,parentReference`);   // die Suche liefert den Pfad nicht immer mit
      let pfad = el?.parentReference?.path || ""; try { pfad = decodeURIComponent(pfad); } catch {}
      if (el?.file && /\/Mitgliedschaften$/i.test(pfad) && !/\/0 Sicherung/i.test(pfad)) treffer.push(el);
    }
    if (!treffer.length) throw new Error("Die Vertrags-Excel wurde nicht gefunden („Verträge ….xlsx“ im Ordner „Mitgliedschaften“). Eine neue Datei findet OneDrive manchmal erst nach einiger Zeit.");
    if (treffer.length > 1) throw new Error(`Es gibt ${treffer.length} Vertrags-Dateien in Ordnern „Mitgliedschaften“. Bitte nur eine behalten.`);
    LS.set("vertragDatei", treffer[0].id);
    return als(treffer[0]);
  },
  // Enddatum einer eingetragenen Kündigung, sonst ""
  gekuendigt: (z) => { const m = VT_KUENDIGUNG.exec(String(z.werte.Hinweis ?? "")); return m ? `${m[3]}-${m[2]}-${m[1]}` : ""; },
  abgelaufen: (z) => { const e = VERTRAG.gekuendigt(z); return !!e && e < heuteIso(); },
  // Zellen für eine Kündigung zum Tag „ende“; ende "" nimmt sie zurück und stellt die alten Termine wieder her
  kuendigungZellen(z, ende) {
    const hinweis = String(z.werte.Hinweis ?? ""), alt = VT_KUENDIGUNG.exec(hinweis), rest = hinweis.replace(VT_KUENDIGUNG, "").trim(), zellen = {};
    const text = (s) => VERTRAG.anzeige(s, z.werte[s]) || "–", vorher = alt ? [alt[4] ?? "–", alt[5] ?? "–"] : [text("Läuft bis"), text("Kündigen bis")];
    const zurueck = (t) => { const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(t); return m ? excelDatum(`${m[3]}-${m[2]}-${m[1]}`) : t === "–" ? "" : t; };
    const setze = (s, w) => { if (s in z.werte && !VERTRAG.formel(z, s)) zellen[s] = w; };
    setze("Läuft bis", ende ? excelDatum(ende) : zurueck(vorher[0]));
    setze("Kündigen bis", ende ? "" : zurueck(vorher[1]));
    zellen.Hinweis = ende ? `Gekündigt zum ${datumDe(ende)} (vorher: läuft bis ${vorher[0]}, kündigen bis ${vorher[1]}). ${rest}`.trim() : VERTRAG.zelle("Hinweis", rest);
    return zellen;
  },
  zeilen: (t) => t.zeilen.filter((z) => String(z.werte["Nr."] ?? "").trim()),
  // C169: Die Mandanten stehen nur in der Excel, die App sammelt sie aus allen Tabellen
  mandant: (z) => String(z.werte[VT_MANDANT] ?? "").trim(),
  mandanten: (d) => [...new Set(VT_TABELLEN.flatMap((x) => VERTRAG.zeilen(d[x.id]).map(VERTRAG.mandant)).filter(Boolean))].sort((a, b) => a.localeCompare(b, "de", { numeric: true })),
  // Gewählter Mandant, "" = alle. Eine Auswahl, die es in der Excel nicht mehr gibt, gilt nicht.
  auswahl(d, art) { const w = LS.get("vertragMandant", ""); return d[art.id].spalten.includes(VT_MANDANT) && (w === VT_OHNE || VERTRAG.mandanten(d).includes(w)) ? w : ""; },
  async laden() {
    const m = await VERTRAG.mappe(), t = await Promise.all(VT_TABELLEN.map((x) => EUER.tabelle(m, x.tab)));
    const d = { m, ...Object.fromEntries(VT_TABELLEN.map((x, i) => [x.id, t[i]])) };
    VERTRAG.fristenMerken(d);
    return d;
  },
  fristen: (d) => VERTRAG.zeilen(d.vertraege).filter((z) => !VERTRAG.gekuendigt(z)).map((z) => ({ nr: String(z.werte["Nr."]), zeile: z.nr, titel: String(z.werte.Vertrag), anbieter: String(z.werte.Anbieter || ""), datum: isoAusExcel(z.werte["Kündigen bis"]) }))
    .filter((x) => x.datum).sort((a, b) => a.datum.localeCompare(b.datum)),
  // Fristen für die Startseite: auf dem Gerät gemerkt, damit sie auch ohne Öffnen der Verträge gemeldet werden
  fristenMerken(d) { LS.set("vertragFristen", { tag: heuteIso(), liste: VERTRAG.fristen(d).map(({ nr, titel, datum }) => ({ nr, titel, datum })) }); },
  async fristenFuerStart() {
    const g = LS.get("vertragFristen", null);
    if (g?.tag === heuteIso() || VERTRAG.versucht) return g?.liste || [];
    VERTRAG.versucht = true;   // höchstens ein Versuch je Start, auch wenn es die Datei nicht gibt
    try { const m = await VERTRAG.mappe(); VERTRAG.fristenMerken({ vertraege: await EUER.tabelle(m, "Vertraege") }); }
    catch (e) { console.warn("Vertragsfristen", e); return g?.liste || []; }
    return LS.get("vertragFristen", { liste: [] }).liste;
  },
  formel: (z, s) => typeof z?.formeln[s] === "string" && z.formeln[s].startsWith("="),
  // Eingabe → Excel-Zelle. Texte, die Excel als Formel oder Zahl lesen würde, werden als Text geschrieben.
  zelle(s, eingabe) {
    const x = String(eingabe ?? "").trim();
    if (!x) return "";
    if (VT_DATUM.includes(s)) return excelDatum(x);
    if (VT_EURO.includes(s) || VT_PROZENT.includes(s)) {
      const n = zahlEu(x); if (n === null || Number.isNaN(n)) throw new Error(`${s}: Bitte eine Zahl eintragen, z. B. 34,43.`);
      return VT_PROZENT.includes(s) ? Math.round(n * 1e4) / 1e6 : n;
    }
    return /^[=+\-@]/.test(x) || /^[\d.,\s/]+$/.test(x) ? "'" + x : x;
  },
  eingabe(s, w) {
    if (w === "" || w === null || w === undefined) return "";
    if (VT_DATUM.includes(s)) return isoAusExcel(w);
    if (typeof w === "number" && (VT_EURO.includes(s) || VT_PROZENT.includes(s))) return String(VT_PROZENT.includes(s) ? Math.round(w * 1e6) / 1e4 : w).replace(".", ",");
    return String(w);
  },
  anzeige(s, w) {
    if (w === "" || w === null || w === undefined) return "";
    if (VT_DATUM.includes(s)) return typeof w === "number" ? datumDe(isoAusExcel(w)) : String(w);
    if (typeof w === "number" && VT_EURO.includes(s)) return eurEu(w);
    if (typeof w === "number" && VT_PROZENT.includes(s)) return `${(w * 100).toLocaleString("de-DE", { maximumFractionDigits: 3 })} %`;
    return String(w);
  },
  async neu(art, zellen) {
    const m = S.vertraege.m, t = await EUER.tabelle(m, art.tab);
    const s = (x) => String(x ?? "").replace(/^'/, "").trim().toLowerCase();
    if (VERTRAG.zeilen(t).some((z) => [art.titel, ...art.sub, ...(t.spalten.includes(VT_MANDANT) ? [VT_MANDANT] : [])].every((k) => s(z.werte[k]) === s(zellen[k])))) throw new Error("Diesen Eintrag gibt es schon.");
    const hoch = Math.max(0, ...t.zeilen.map((z) => +(/(\d+)$/.exec(z.werte["Nr."])?.[1] || 0)));
    const alle = { ...zellen, "Nr.": art.kuerzel + String(hoch + 1).padStart(2, "0") }, erste = t.zeilen[0];
    // Rechenspalten übernehmen die Formel der ersten Zeile, damit nur Excel rechnet
    const zeile = t.spalten.map((k) => (k in alle ? alle[k] : VERTRAG.formel(erste, k) && k !== "Datei" ? erste.formeln[k] : null));
    await graph(`${m.url}/tables/${encodeURIComponent(art.tab)}/rows/add`, { method: "POST", body: { values: [zeile] } });
  },
};

let vertragLaedt = false;
async function vertragLaden() {
  vertragLaedt = true;
  try { S.vertraege = await VERTRAG.laden(); }
  catch (e) { S.vertraege = { fehler: e.message || String(e) }; fehler(e); }
  finally { vertragLaedt = false; if (aktuellerBereich() === "vertraege") { render(); auftragAusfuehren(); } }
}
// Sprachbefehl „Vertrag Handy 25 Euro monatlich“: Formular vorausgefüllt, eingetragen wird erst mit „Eintragen“
function vertragAuftrag(a) {
  if (aktuellerBereich() !== "vertraege") { location.hash = "#vertraege"; return; }
  if (!S.vertraege || S.vertraege.fehler || blattOffen()) return;   // wird nach dem Laden erneut aufgerufen
  sessionStorage.removeItem("rb.auftrag");
  LS.set("vertragArt", "vertraege"); render();
  const rhythmus = { monat: "monatlich", quartal: "vierteljährlich", halbjahr: "halbjährlich", jahr: "jährlich" }[a.intervall] || "monatlich";
  vertragFormular(vtArt("vertraege"), undefined, { Vertrag: a.name || "", Betrag: a.betrag ? String(a.betrag).replace(".", ",") : "", Rhythmus: rhythmus });
  status("Vertrag vorbereitet – bitte prüfen und eintragen");
}

function viewVertraege() {
  if (!S.vertraege) { if (!vertragLaedt) vertragLaden(); return `<div class="karte"><p class="leer">Verträge werden aus Excel gelesen …</p></div>`; }
  const d = S.vertraege;
  if (d.fehler) return `<div class="karte"><h2>Verträge</h2><p class="leer">${esc(d.fehler)}</p><button type="button" class="knopf" id="vt-laden">Neu laden</button></div>`;
  const art = vtArt(LS.get("vertragArt", "vertraege")), mandanten = VERTRAG.mandanten(d), gewaehlt = VERTRAG.auswahl(d, art);
  const passt = (z) => !gewaehlt || VERTRAG.mandant(z) === (gewaehlt === VT_OHNE ? "" : gewaehlt);
  const saemtlich = VERTRAG.zeilen(d[art.id]).filter(passt), vorbei = art.id === "vertraege" ? saemtlich.filter(VERTRAG.abgelaufen) : [];
  const alle = saemtlich.filter((z) => !vorbei.includes(z)), mitFilter = d[art.id].spalten.includes(VT_MANDANT) && mandanten.length > 0;
  const summe = (s) => alle.reduce((a, z) => a + (typeof z.werte[s] === "number" ? z.werte[s] : 0), 0);
  const kopf = { vertraege: ["Kosten pro Jahr", "Kosten"], kredite: ["Zahlung pro Jahr", "Zahlungen"], miete: ["Einnahme pro Jahr", "Einnahmen"] }[art.id];
  const jahr = kopf && summe(kopf[0]);
  const zeile = (z) => { const w = z.werte, ende = art.id === "vertraege" ? VERTRAG.gekuendigt(z) : "", frist = art.id === "vertraege" && !ende ? isoAusExcel(w["Kündigen bis"]) : "", tage = frist ? vtTage(frist) : null;
    const marken = [
      mitFilter && !gewaehlt ? `<span class="${VERTRAG.mandant(z) ? "" : "chip-gelb"}">${esc(VERTRAG.mandant(z) || "Mandant fehlt")}</span>` : "",
      ende ? `<span class="chip-gelb">${ende < heuteIso() ? "beendet" : "gekündigt zum"} ${datumDe(ende)}</span>` : "",
      frist ? `<span class="${tage <= VT_WARNTAGE ? "chip-gelb" : ""}">${tage < 0 ? "Frist war" : "kündigen bis"} ${datumDe(frist)}</span>` : "",
      art.id === "klaeren" && w.Antwort ? `<span>Antwort: ${esc(w.Antwort)}</span>` : "",
      "Ablage" in w && !w.Ablage ? `<span class="chip-gelb">Vertrag fehlt</span>` : ""].join("");
    const such = Object.entries(w).filter(([k]) => k !== "Ablage" && k !== "Datei").map(([k, x]) => VERTRAG.anzeige(k, x)).join(" ").toLowerCase();
    return `<li data-vt-such="${esc(such)}"><button type="button" class="zeile" data-vt="${z.nr}"><span class="zeile-haupt"><span class="zeile-titel">${esc(w[art.titel])}</span>
      <span class="zeile-sub">${art.sub.map((s) => (w[s] ? `<span>${esc(w[s])}</span>` : "")).join("")}${marken}</span></span>
      ${art.betrag && typeof w[art.betrag] === "number" ? `<span class="zeile-betrag num"><span class="b1">${eurEu(w[art.betrag])}</span>${w.Rhythmus ? `<br><span class="b2">${esc(w.Rhythmus)}</span>` : ""}</span>` : ""}</button></li>`; };
  const gruppen = []; for (const z of alle) { const g = art.gruppe ? String(z.werte[art.gruppe]) : art.text; let x = gruppen.find((y) => y.g === g); if (!x) gruppen.push((x = { g, l: [] })); x.l.push(z); }
  if (vorbei.length) gruppen.push({ g: "Gekündigt und abgelaufen", l: vorbei });   // zählt nicht mehr in den Summen
  const naechste = art.id === "vertraege" ? VERTRAG.fristen(d).filter((x) => x.datum >= heuteIso() && passt(d.vertraege.zeilen[x.zeile])).slice(0, 3) : [];
  return `<div class="segment vt-arten" role="group" aria-label="Art" style="margin-bottom:10px">${VT_TABELLEN.map((x) => `<button type="button" data-vt-art="${x.id}" aria-pressed="${x === art}">${x.text}</button>`).join("")}</div>
  ${kopf ? `<div class="karte"><div class="karte-kopf"><h2>${kopf[1]}</h2><span class="neben">${alle.length} ${alle.length === 1 ? "Eintrag" : "Einträge"}</span></div>
    <div class="rc-kacheln vt-kacheln"><div class="rc-kachel"><span>im Monat</span><b class="num">${eurEu(jahr / 12)}</b></div><div class="rc-kachel"><span>im Jahr</span><b class="num">${eurEu(jahr)}</b></div></div></div>` : ""}
  ${naechste.length ? `<div class="karte"><h2>Nächste Kündigungstermine</h2><ul class="liste">${naechste.map((x) => `<li><button type="button" class="zeile" data-vt="${x.zeile}"><span class="zeile-haupt"><span class="zeile-titel">${esc(x.titel)}</span><span class="zeile-sub"><span>${esc(x.anbieter)}</span></span></span><span class="zeile-betrag num"><span class="b1 ${vtTage(x.datum) <= VT_WARNTAGE ? "chip-gelb" : ""}">${datumDe(x.datum)}</span><br><span class="b2">in ${vtTage(x.datum)} Tagen</span></span></button></li>`).join("")}</ul></div>` : ""}
  <div class="wz-zeile" data-unten="vertraege-${art.id}-${esc(gewaehlt)}"><label class="post-suche vt-suche">${ic("suche")}<input type="search" id="vt-suche" placeholder="Suchen" aria-label="In dieser Liste suchen" autocomplete="off" data-kein-diktat></label>${mitFilter ? `<select id="vt-mandant" class="feld-klein" aria-label="Mandant">${["", ...mandanten, VT_OHNE].map((x) => `<option value="${esc(x)}"${x === gewaehlt ? " selected" : ""}>${esc(x || "Alle Mandanten")}</option>`).join("")}</select>` : ""}</div>
  ${gruppen.length ? gruppen.map((x) => `<div class="karte" data-vt-gruppe><div class="karte-kopf"><h2>${esc(x.g)}</h2><span class="neben">${x.l.length}</span></div><ul class="liste">${x.l.map(zeile).join("")}</ul></div>`).join("") : `<div class="karte"><p class="leer">Noch kein Eintrag.</p></div>`}
  <p class="leer" id="vt-nichts" hidden>Nichts gefunden.</p>
  <div class="karte eu-knoepfe">${art.nur ? "" : `<button type="button" class="knopf primaer" id="vt-neu">${esc(art.eins)} hinzufügen</button>`}
    <div class="knopf-reihe"><button type="button" class="knopf" id="vt-excel">In Excel öffnen</button><button type="button" class="knopf" id="vt-laden">Neu laden</button></div></div>`;
}

// Alle Angaben einer Zeile; die Vertragsdatei öffnet sich im OneDrive
function vertragOeffnen(art, nr) {
  const t = S.vertraege[art.id], z = t.zeilen[nr], w = z.werte, pfad = String(w.Ablage || "").trim();
  const felder = t.spalten.filter((s) => !["Datei", "Ablage", art.titel].includes(s) && VERTRAG.anzeige(s, w[s]) !== "");
  const dlg = blattOeffnen(blattHtml(esc(w[art.titel]), `${"Ablage" in w ? `<p class="hinweis" id="vt-datei">${pfad ? "Datei wird im OneDrive gesucht …" : "Zu diesem Eintrag ist keine Datei hinterlegt."}</p>` : ""}<dl class="vt-angaben">${felder.map((s) => `<div><dt>${esc(s)}</dt><dd>${esc(VERTRAG.anzeige(s, w[s]))}</dd></div>`).join("")}</dl>${art.id === "vertraege" && "Hinweis" in w ? `<button type="button" class="knopf" id="vt-kuendigung">${VERTRAG.gekuendigt(z) ? "Kündigung ändern" : "Kündigung eintragen"}</button>` : ""}`,
    `<button type="button" class="knopf" data-zu>Schließen</button><button type="submit" class="knopf ${pfad ? "" : "primaer"}" id="vt-aendern">${art.nur ? "Beantworten" : "Ändern"}</button>${pfad ? `<a class="knopf primaer vt-link" id="vt-link" aria-disabled="true">Öffnen</a>` : ""}`, "vtform"));
  $("#vtform", dlg).addEventListener("submit", (ev) => { ev.preventDefault(); vertragFormular(art, nr); });
  $("#vt-kuendigung", dlg)?.addEventListener("click", () => kuendigungFormular(art, z));
  if (!pfad) return;
  // Adresse vorher holen und als echten Link zeigen: Safari blockiert Fenster, die erst nach einer Abfrage aufgehen
  const text = $("#vt-datei", dlg), link = $("#vt-link", dlg);
  const nicht = (t) => { if (text.isConnected) { text.innerHTML = `<b class="neg">${esc(t)}</b>`; link.remove(); $("#vt-aendern", dlg).classList.add("primaer"); } };
  graph(`${pfadUrl(pfad)}?$select=name,folder,webUrl`).then((el) => {
    if (!text.isConnected) return;
    if (!el?.webUrl || !/^https:\/\//.test(el.webUrl)) { nicht(`Datei nicht gefunden, verschoben oder umbenannt? ${pfad}`); return; }
    Object.assign(link, { href: el.webUrl, target: "_blank", rel: "noopener", textContent: el.folder ? "Ordner öffnen" : "Vertrag öffnen" });
    link.removeAttribute("aria-disabled"); text.textContent = el.name || "";
  }).catch((e) => nicht(e.message || "Datei nicht erreichbar."));
}

// Kündigung (C242): Enddatum in die Excel, dazu die Pflichtfrage, ob sich Real Cash ändert.
// Real Cash bleibt Herr seiner Daten: Bei „Ja“ öffnet sich dort der passende Posten mit Enddatum, gesichert wird dort.
function kuendigungFormular(art, z) {
  const alt = VERTRAG.gekuendigt(z), w = z.werte; let rc = "";
  const betrag = typeof w.Betrag === "number" ? `${eurEu(w.Betrag)} ${esc(w.Rhythmus || "")}` : "";
  const dlg = blattOeffnen(blattHtml(`Kündigung: ${esc(w[art.titel])}`, `<div class="feldgruppe"><div class="feld"><label for="vk-ende">Vertrag endet am</label><input type="date" id="vk-ende" value="${alt}"></div></div>
    ${alt ? `<p class="hinweis">Feld leeren nimmt die Kündigung zurück.</p>` : ""}
    <p id="vk-frage" style="margin:14px 0 8px"><b>Ändert sich etwas in Finanzen?</b>${betrag ? ` Im Vertrag stehen ${betrag}.` : ""}</p>
    <div class="segment" role="group" aria-labelledby="vk-frage"><button type="button" data-vk-rc="ja" aria-pressed="false">Ja</button><button type="button" data-vk-rc="nein" aria-pressed="false">Nein</button></div>
    <p class="hinweis" id="vk-text"></p><p class="blatt-meldung" role="alert"></p>`,
    `<button type="button" class="knopf" data-zu>Abbrechen</button><button type="submit" class="knopf primaer" id="vk-ok">${testmodus() ? "Test: " : ""}Sichern</button>`, "vkform"));
  const ende = $("#vk-ende", dlg), ok = $("#vk-ok", dlg);
  const text = () => { $(".blatt-meldung", dlg).textContent = ""; $("#vk-text", dlg).textContent = rc === "ja" ? (ende.value ? "Danach öffnet sich Finanzen beim passenden Posten mit diesem Enddatum. Dort noch „Sichern“, dann fällt der Betrag nach dem Enddatum heraus." : "Danach öffnet sich Finanzen beim passenden Posten ohne Enddatum. Dort noch „Sichern“.") : rc === "nein" ? "Finanzen bleibt, wie es ist." : ""; };
  $$("[data-vk-rc]", dlg).forEach((b) => b.addEventListener("click", () => { rc = b.dataset.vkRc; $$("[data-vk-rc]", dlg).forEach((x) => x.setAttribute("aria-pressed", String(x === b))); text(); }));
  ende.addEventListener("input", text);
  $("#vkform", dlg).addEventListener("submit", async (ev) => {
    ev.preventDefault();
    try {
      if (!ende.value && !alt && !ende.validity.badInput) { ende.focus(); throw new Error("Bitte das Datum eintragen, an dem der Vertrag endet."); }
      if (ende.validity.badInput || ende.value && !/^20\d{2}-/.test(ende.value)) { ende.focus(); throw new Error("Bitte das Datum prüfen."); }
      if (!rc) throw new Error("Bitte angeben, ob sich in Finanzen etwas ändert.");
      if (testmodus()) { status("Testmodus: nichts geändert.", true); return; }
      ok.disabled = true;
      if (ende.value !== alt) {
        await EUER.aendern(S.vertraege.m, art.tab, z, VERTRAG.kuendigungZellen(z, ende.value));
        // Gemerkte Frist sofort anpassen, sonst mahnt die Startseite heute noch
        const g = LS.get("vertragFristen", null);
        if (g) { g.liste = g.liste.filter((x) => x.nr !== String(w["Nr."])); LS.set("vertragFristen", g); }
      }
      // Das Schließen nimmt den Verlaufseintrag des Blatts zurück (gemeinsam.js); erst danach weitergehen, sonst bricht der Wechsel ab
      const zurueck = new Promise((fertig) => { addEventListener("popstate", fertig, { once: true }); setTimeout(fertig, 500); });
      dlg.close(); S.vertraege = null;
      if (rc === "ja") {
        sessionStorage.setItem("rb.auftrag", JSON.stringify({ modul: "realcash", art: "vertragsende", zeit: Date.now(), name: String(w[art.titel] || ""), anbieter: String(w.Anbieter || ""), betrag: typeof w.Betrag === "number" ? w.Betrag : 0, rhythmus: String(w.Rhythmus || ""), ende: ende.value }));
        await VERBUND.schreiben().catch((e) => console.warn("Cockpit", e));
        await zurueck;
        location.href = "/realcash/#plan";
        return;
      }
      status(ende.value ? "Kündigung eingetragen" : "Kündigung zurückgenommen"); render();
    } catch (x) { fehler(x); ok.disabled = false; }
  });
}

function vertragFormular(art, nr, vorgabe = {}) {
  const t = S.vertraege[art.id], z = nr === undefined ? null : t.zeilen[nr], vorlage = z || t.zeilen[0];
  const spalten = art.nur || t.spalten.filter((s) => s !== "Nr." && s !== "Datei" && !VERTRAG.formel(vorlage, s)).sort((a, b) => (b === VT_MANDANT) - (a === VT_MANDANT));
  const filter = VERTRAG.auswahl(S.vertraege, art);
  if (!z && filter && filter !== VT_OHNE) vorgabe = { [VT_MANDANT]: filter, ...vorgabe };
  const feld = (s, i) => {
    const id = `vt-f${i}`, w = z ? VERTRAG.eingabe(s, z.werte[s]) : vorgabe[s] || "", breit = VT_DATUM.includes(s) || VT_EURO.includes(s) || VT_PROZENT.includes(s) || s === "Rhythmus" ? "" : " block";
    const text = s === "Ablage" ? "Pfad der Datei im OneDrive" : VT_PROZENT.includes(s) ? `${s} in %` : s;
    const ein = VT_LANG.includes(s) ? `<textarea id="${id}" data-vt-f="${esc(s)}" rows="3">${esc(w)}</textarea>`
      : s === "Rhythmus" ? `<select id="${id}" data-vt-f="${esc(s)}"><option value=""></option>${[...new Set([...VT_RHYTHMUS, w].filter(Boolean))].map((x) => `<option${x === w ? " selected" : ""}>${esc(x)}</option>`).join("")}</select>`
      : `<input id="${id}" data-vt-f="${esc(s)}" ${VT_DATUM.includes(s) ? 'type="date"' : VT_EURO.includes(s) || VT_PROZENT.includes(s) ? 'inputmode="decimal"' : ""} autocomplete="off" data-kein-diktat value="${esc(w)}"${s === art.gruppe ? ' list="vt-gruppen"' : s === VT_MANDANT ? ' list="vt-mandanten"' : ""}>`;
    return `<div class="feld${breit}"><label for="${id}">${esc(text)}</label>${ein}</div>`;
  };
  const gruppen = art.gruppe ? [...new Set(VERTRAG.zeilen(t).map((x) => String(x.werte[art.gruppe])))] : [];
  const dlg = blattOeffnen(blattHtml(z ? esc(z.werte[art.titel]) : `${esc(art.eins)} hinzufügen`, `${art.nur && z ? `<p>${esc(z.werte.Frage)}</p>` : ""}<div class="feldgruppe">${spalten.map(feld).join("")}</div>
    <datalist id="vt-gruppen">${gruppen.map((g) => `<option value="${esc(g)}">`).join("")}</datalist><datalist id="vt-mandanten">${VERTRAG.mandanten(S.vertraege).map((g) => `<option value="${esc(g)}">`).join("")}</datalist><p class="blatt-meldung" role="alert"></p>`,
    `<button type="button" class="knopf" data-zu>Abbrechen</button><button type="submit" class="knopf primaer" id="vt-ok">${testmodus() ? "Test: " : ""}${z ? "Sichern" : "Eintragen"}</button>`, "vfform"));
  $("#vfform", dlg).addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const ok = $("#vt-ok", dlg);
    try {
      const zellen = {};
      // Nur wirklich geänderte Felder schreiben, alles andere bleibt in Excel unberührt
      for (const el of $$("[data-vt-f]", dlg)) { const s = el.dataset.vtF; if (!z || el.value.trim() !== VERTRAG.eingabe(s, z.werte[s]).trim()) zellen[s] = VERTRAG.zelle(s, el.value); }
      const hin = (s) => $$("[data-vt-f]", dlg).find((x) => x.dataset.vtF === s)?.focus();
      for (const s of [art.titel, art.gruppe]) if (s && s in zellen && !zellen[s]) { hin(s); throw new Error(`Bitte „${s}“ ausfüllen.`); }
      if (zellen.Betrag && "Rhythmus" in t.zeilen[0].werte && !$('[data-vt-f="Rhythmus"]', dlg)?.value) { hin("Rhythmus"); throw new Error("Bitte den Rhythmus wählen, sonst rechnet Excel den Betrag als jährlich."); }
      if (!Object.keys(zellen).length) { dlg.close(); return; }
      if (testmodus()) { status("Testmodus: nichts geändert.", true); return; }
      ok.disabled = true;
      if (z) await EUER.aendern(S.vertraege.m, art.tab, z, zellen); else await VERTRAG.neu(art, zellen);
      dlg.close(); status(z ? "Gesichert" : "Eingetragen"); S.vertraege = null; render();
    } catch (x) { fehler(x); ok.disabled = false; }
  });
}

function vertragBinden(main) {
  const art = vtArt(LS.get("vertragArt", "vertraege"));
  $$("[data-vt-art]", main).forEach((b) => b.addEventListener("click", () => { LS.set("vertragArt", b.dataset.vtArt); render(); }));
  $("#vt-mandant", main)?.addEventListener("change", (e) => { LS.set("vertragMandant", e.target.value); render(); });
  $$("[data-vt]", main).forEach((b) => b.addEventListener("click", () => vertragOeffnen(art, +b.dataset.vt)));
  $("#vt-neu", main)?.addEventListener("click", () => vertragFormular(art));
  $("#vt-laden", main)?.addEventListener("click", () => { S.vertraege = null; render(); });
  $("#vt-excel", main)?.addEventListener("click", () => { const u = S.vertraege?.m?.webUrl; if (u) window.open(u, "_blank", "noopener"); else status("Kein Link zur Excel gefunden.", true); });
  $("#vt-suche", main)?.addEventListener("input", (e) => {
    const q = e.target.value.trim().toLowerCase().split(/\s+/).filter(Boolean); let n = 0;
    for (const k of $$("[data-vt-gruppe]", main)) { let g = 0; for (const li of $$("[data-vt-such]", k)) { li.hidden = !q.every((x) => li.dataset.vtSuch.includes(x)); if (!li.hidden) g++; } k.hidden = !g; n += g; }
    $("#vt-nichts", main).hidden = n > 0;
  });
}
