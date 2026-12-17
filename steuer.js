/* Büro – Steuerakte je Jahr (Ausfüllhilfe für ELSTER).
   Claude schreibt „<CFG.steuer>/<Jahr>/steuerakte.json“ (Format rueb-steuer v1),
   die App schreibt nur „<Jahr>/antworten.json“ (Antworten auf offene Fragen).
   Keine Übermittlung an ELSTER: Werte werden im ELSTER-Portal übertragen. */
"use strict";

const STEUER = {
  ordner: () => CFG.steuer || "Steuer App",
  jahr: () => LS.get("steuerJahr", new Date().getFullYear() - (new Date().getMonth() < 2 ? 1 : 0)),
  async jahre() {
    const j = await graph(`${pfadUrl(STEUER.ordner())}:/children?$select=name,folder&$top=50`);
    return (j?.value || []).filter((x) => x.folder && /^\d{4}$/.test(x.name)).map((x) => +x.name).sort((a, b) => b - a);
  },
  async laden(jahr) {
    const [akte, antw] = await Promise.all([
      OD.jsonLesen(`${STEUER.ordner()}/${jahr}/steuerakte.json`),
      OD.jsonLesen(`${STEUER.ordner()}/${jahr}/antworten.json`).catch(() => null),
    ]);
    return { akte: akte?.daten || null, antworten: antw?.daten?.antworten || {}, etag: antw?.etag || null };
  },
  async antworten(jahr, antworten, etag) {
    await OD.ordnerSicher(`${STEUER.ordner()}/${jahr}`);
    return OD.jsonSchreiben(`${STEUER.ordner()}/${jahr}/antworten.json`, { format: "rueb-steuer-antworten", version: 1, jahr, antworten }, etag);
  },
};

const STATUS_TEXT = { sicher: "sicher", pruefen: "prüfen", fehlt: "fehlt" };
const eurSt = (n) => typeof n === "number" ? n.toLocaleString("de-DE", { style: "currency", currency: "EUR" }) : "–";

let steuerLaedt = false;
async function steuerLaden() {
  steuerLaedt = true;
  try {
    const jahr = STEUER.jahr();
    const [jahre, d] = await Promise.all([STEUER.jahre().catch(() => []), STEUER.laden(jahr)]);
    S.steuer = { jahr, jahre: [...new Set([jahr, ...jahre])].sort((a, b) => b - a), ...d };
  } catch (e) { S.steuer = { fehler: e.message }; fehler(e); }
  finally { steuerLaedt = false; if (aktuellerBereich() === "steuer") render(); }
}

/* Quellen (C49): nur Links auf amtliche Seiten, keine kopierten Volltexte. Ausgewählt für Vermietung, Arbeitnehmer, Handwerker. */
const GII = "https://www.gesetze-im-internet.de/";
const STEUER_QUELLEN = [
  ["Gesetze", [
    ["EStG – Einkommensteuergesetz", GII + "estg/index.html"],
    ["§ 21 EStG – Vermietung und Verpachtung", GII + "estg/__21.html"],
    ["§ 9 EStG – Werbungskosten", GII + "estg/__9.html"],
    ["§ 7 EStG – Abschreibung (AfA)", GII + "estg/__7.html"],
    ["§ 6 EStG – Bewertung (u. a. anschaffungsnahe Herstellungskosten)", GII + "estg/__6.html"],
    ["§ 35a EStG – Handwerker und haushaltsnahe Dienste", GII + "estg/__35a.html"],
    ["§ 82b EStDV – Erhaltungsaufwand verteilen", GII + "estdv_1955/__82b.html"],
    ["UStG – Umsatzsteuergesetz (§ 4 Nr. 12 Vermietung steuerfrei)", GII + "ustg_1980/__4.html"],
    ["AO – Abgabenordnung (§ 149 Abgabefristen)", GII + "ao_1977/__149.html"],
  ]],
  ["Verwaltung und Rechtsprechung", [
    ["Amtliches Einkommensteuer-Handbuch (EStR, EStH)", "https://esth.bundesfinanzministerium.de/"],
    ["Bundesfinanzministerium – BMF-Schreiben", "https://www.bundesfinanzministerium.de/"],
    ["Bundesfinanzhof – Entscheidungen", "https://www.bundesfinanzhof.de/"],
    ["ELSTER – Steuererklärung abgeben", "https://www.elster.de/"],
  ]],
];
const quellenHtml = () => `<details class="karte st-quellen"><summary>Quellen (Gesetze, Richtlinien, Urteile)</summary>
  ${STEUER_QUELLEN.map(([titel, liste]) => `<h3>${esc(titel)}</h3><ul class="liste">${liste.map(([t, u]) => `<li><a class="zeile" href="${esc(u)}" target="_blank" rel="noopener"><span class="zeile-haupt"><span class="zeile-titel">${esc(t)}</span><span class="zeile-sub"><span>${esc(new URL(u).hostname.replace(/^www\./, ""))}</span></span></span></a></li>`).join("")}</ul>`).join("")}
  <p class="hinweis">Amtliche Seiten, immer aktueller Stand. Claude nennt bei Auskünften die Fundstelle.</p></details>`;

function viewSteuer() {
  if (!S.steuer) { if (!steuerLaedt) steuerLaden(); return `<div class="karte"><p class="leer">Steuerakte wird gelesen …</p></div>`; }
  const st = S.steuer, a = st.akte;
  const jahre = (st.jahre || [st.jahr]).slice(0, 4);
  const kopf = `<div class="segment" role="group" aria-label="Steuerjahr" style="margin-bottom:10px">${jahre.map((j) => `<button type="button" data-st-jahr="${j}" aria-pressed="${j === st.jahr}">${j}</button>`).join("")}</div>`;
  if (!a) return kopf + `<div class="karte"><h2>Steuerjahr ${st.jahr}</h2>
    <p class="leer">Noch keine Steuerakte.</p>
    <p class="hinweis">Claude legt sie im OneDrive unter „${esc(STEUER.ordner())}/${st.jahr}“ an und füllt sie aus Scans, Kontoauszügen und den Excel-Registern. Belege, die du scannst, merkt Claude dafür vor.</p></div>` + quellenHtml();
  const zeilen = (a.anlagen || []).flatMap((x) => x.zeilen || []);
  const zahl = (s) => zeilen.filter((z) => z.status === s).length;
  const fragen = (a.fragen || []).filter((f) => !(f.id in st.antworten));
  const beantwortet = (a.fragen || []).filter((f) => f.id in st.antworten);
  const frageHtml = (f) => {
    const id = `sf-${esc(f.id)}`, w = st.antworten[f.id]?.wert ?? "";
    let feld;
    if (f.art === "janein") feld = `<div class="segment" role="group">${["ja", "nein"].map((o) => `<button type="button" data-st-ja="${esc(f.id)}" data-wert="${o}" aria-pressed="${w === o}">${o === "ja" ? "Ja" : "Nein"}</button>`).join("")}</div>`;
    else if (f.art === "wahl") feld = `<select id="${id}" data-st-feld="${esc(f.id)}"><option value=""></option>${(f.optionen || []).map((o) => `<option ${o === w ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>`;
    else feld = `<input id="${id}" data-st-feld="${esc(f.id)}" ${f.art === "zahl" ? 'inputmode="decimal"' : ""} value="${esc(w)}" placeholder="${f.art === "zahl" ? "0,00" : "Antwort"}">`;
    return `<li class="st-frage"><label for="${id}"><b>${esc(f.frage)}</b>${f.hilfe ? `<span class="hinweis">${esc(f.hilfe)}</span>` : ""}</label>${feld}</li>`;
  };
  const zeileHtml = (z, ai, zi) => `<li><button type="button" class="zeile" data-st-zeile="${ai}.${zi}"><span class="zeile-haupt">
      <span class="zeile-titel">${esc(z.text)}</span>
      <span class="zeile-sub">${z.zeile ? `<span>Zeile ${esc(z.zeile)}</span>` : ""}<span class="st-status st-${esc(z.status || "pruefen")}">${esc(STATUS_TEXT[z.status] || "prüfen")}</span>${(z.quelle || []).length ? `<span>${z.quelle.length} Beleg${z.quelle.length === 1 ? "" : "e"}</span>` : ""}</span></span>
      <span class="zeile-betrag num">${esc(z.betragText || eurSt(z.betrag))}</span></button></li>`;
  return kopf + `
  <div class="karte"><div class="karte-kopf"><h2>Steuerjahr ${st.jahr}</h2><span class="neben">Stand ${esc(String(a.stand || "").split("-").reverse().join("."))}</span></div>
    <p class="hinweis" style="margin-top:0">${esc(a.veranlagung || "")}${a.veranlagung ? " · " : ""}${zahl("sicher")} sicher · ${zahl("pruefen")} prüfen · ${zahl("fehlt")} fehlen · ${fragen.length} Fragen offen</p>
    ${a.hinweis ? `<p class="hinweis">${esc(a.hinweis)}</p>` : ""}
    <button type="button" class="knopf" id="st-druck" style="margin-top:6px">Ausfüllhilfe drucken / PDF</button></div>
  ${fragen.length ? `<div class="karte"><div class="karte-kopf"><h2>Offene Fragen</h2><span class="neben">${fragen.length}</span></div><ul class="liste st-fragen">${fragen.map(frageHtml).join("")}</ul>
    <button type="button" class="knopf primaer" id="st-sichern" style="width:100%;margin-top:8px">Antworten sichern</button></div>` : ""}
  ${(a.anlagen || []).map((x, ai) => `<div class="karte"><div class="karte-kopf"><h2>${esc(x.anlage ? "Anlage " + x.anlage : x.titel)}</h2><span class="neben">${esc(x.anlage ? x.titel || "" : "")}</span></div>
    <ul class="liste">${(x.zeilen || []).map((z, zi) => zeileHtml(z, ai, zi)).join("")}</ul></div>`).join("")}
  ${(a.fristen || []).length ? `<div class="karte"><h2>Fristen</h2><ul class="liste">${a.fristen.map((f) => `<li class="zeile"><span class="zeile-haupt"><span class="zeile-titel">${esc(f.titel)}</span></span><span class="neben">${esc(String(f.datum).split("-").reverse().join("."))}</span></li>`).join("")}</ul></div>` : ""}
  ${beantwortet.length ? `<details class="karte"><summary>Beantwortet (${beantwortet.length})</summary><ul class="liste st-fragen">${beantwortet.map(frageHtml).join("")}</ul>
    <button type="button" class="knopf" id="st-sichern2" style="width:100%;margin-top:8px">Änderungen sichern</button></details>` : ""}
  <p class="hinweis" style="margin:12px 4px">Ausfüllhilfe, keine Übermittlung: Werte im ELSTER-Portal eintragen, Lohndaten dort per Belegabruf übernehmen. Verantwortlich bleibt ihr; bei Unsicherheit Steuerberater fragen.</p>
  ${quellenHtml()}`;
}

function steuerZeileOeffnen(ai, zi) {
  const z = S.steuer.akte.anlagen[ai].zeilen[zi];
  const dlg = blattOeffnen(blattHtml(esc(z.text), `
    <p class="post-kopf">${z.zeile ? `Zeile ${esc(z.zeile)} · ` : ""}${esc(STATUS_TEXT[z.status] || "prüfen")} · <b>${esc(z.betragText || eurSt(z.betrag))}</b></p>
    ${z.notiz ? `<p style="white-space:pre-wrap">${esc(z.notiz)}</p>` : ""}
    ${(z.rechtsgrundlage || "") ? `<p class="hinweis">Grundlage: ${esc(z.rechtsgrundlage)}</p>` : ""}
    ${(z.quelle || []).length ? `<ul class="liste">${z.quelle.map((q, i) => `<li><button type="button" class="zeile" data-st-beleg="${i}"><span class="zeile-haupt"><span class="zeile-titel">${esc(q.name || String(q.pfad).split("/").pop())}</span>${q.betrag != null ? `<span class="zeile-sub"><span>${esc(eurSt(q.betrag))}</span></span>` : ""}</span><span class="neben">Öffnen</span></button></li>`).join("")}</ul>` : `<p class="hinweis">Noch kein Beleg zugeordnet.</p>`}`,
    `<button type="button" class="knopf primaer" data-zu style="flex:1">Schließen</button>`, "stzform"));
  $$("[data-st-beleg]", dlg).forEach((b) => b.addEventListener("click", async () => {
    const q = z.quelle[+b.dataset.stBeleg];
    try {
      const el = await graph(`${pfadUrl(q.pfad)}?$select=webUrl`);
      if (!el?.webUrl) throw new Error("Beleg nicht gefunden – verschoben oder umbenannt?");
      window.open(el.webUrl, "_blank", "noopener");
    } catch (e) { fehler(e); }
  }));
}

async function steuerAntwortenSichern(main) {
  const st = S.steuer, neu = { ...st.antworten }, um = new Date().toISOString();
  $$("[data-st-feld]", main).forEach((f) => { const w = f.value.trim(); if (w) neu[f.dataset.stFeld] = { wert: w, um }; else if (f.dataset.stFeld in neu && f.closest("details")) delete neu[f.dataset.stFeld]; });
  $$("[data-st-ja][aria-pressed='true']", main).forEach((b) => { neu[b.dataset.stJa] = { wert: b.dataset.wert, um }; });
  try {
    st.etag = await STEUER.antworten(st.jahr, neu, st.etag);
    st.antworten = neu;
    status("Antworten gesichert – Claude rechnet sie ein");
    render();
  } catch (e) {
    if (e instanceof Konflikt) { status("Jemand anderes hat gerade geantwortet – neu geladen", true); S.steuer = null; render(); }
    else fehler(e);
  }
}

function steuerDruck() {
  const st = S.steuer, a = st.akte;
  const w = window.open("", "_blank");
  if (!w) { status("Druckfenster wurde blockiert", true); return; }
  const zeilen = (x) => (x.zeilen || []).map((z) => `<tr><td>${esc(z.zeile || "")}</td><td>${esc(z.text)}${z.kz ? ` <small>(Kz ${esc(z.kz)})</small>` : ""}</td><td class="r">${esc(z.betragText || eurSt(z.betrag))}</td><td>${esc(STATUS_TEXT[z.status] || "prüfen")}</td><td>${esc((z.quelle || []).map((q) => q.name || String(q.pfad).split("/").pop()).join(", "))}</td></tr>`).join("");
  w.document.write(`<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>Ausfüllhilfe Steuer ${st.jahr}</title>
    <style>body{font:12px/1.4 system-ui,sans-serif;margin:20px;color:#111}h1{font-size:18px}h2{font-size:14px;margin:18px 0 6px}table{width:100%;border-collapse:collapse}td,th{border-bottom:1px solid #ccc;padding:4px 6px;text-align:left;vertical-align:top}.r{text-align:right;white-space:nowrap}small{color:#666}</style></head><body>
    <h1>Ausfüllhilfe Einkommensteuer ${st.jahr}</h1><p>${esc(a.veranlagung || "")} · Stand ${esc(a.stand || "")}. Keine Übermittlung; Werte im ELSTER-Portal eintragen.</p>
    ${(a.anlagen || []).map((x) => `<h2>${esc(x.anlage ? "Anlage " + x.anlage : "")} ${esc(x.titel || "")}</h2><table><thead><tr><th>Zeile</th><th>Eintrag</th><th class="r">Betrag</th><th>Status</th><th>Belege</th></tr></thead><tbody>${zeilen(x)}</tbody></table>`).join("")}
    </body></html>`);
  w.document.close(); w.focus(); setTimeout(() => w.print(), 300);
}

function steuerBinden(main) {
  $$("[data-st-jahr]", main).forEach((b) => b.addEventListener("click", () => { LS.set("steuerJahr", +b.dataset.stJahr); S.steuer = null; render(); }));
  $$("[data-st-zeile]", main).forEach((b) => b.addEventListener("click", () => { const [ai, zi] = b.dataset.stZeile.split(".").map(Number); steuerZeileOeffnen(ai, zi); }));
  $$("[data-st-ja]", main).forEach((b) => b.addEventListener("click", () => { $$(`[data-st-ja="${CSS.escape(b.dataset.stJa)}"]`, main).forEach((x) => x.setAttribute("aria-pressed", x === b)); }));
  $("#st-sichern", main)?.addEventListener("click", () => steuerAntwortenSichern(main));
  $("#st-sichern2", main)?.addEventListener("click", () => steuerAntwortenSichern(main));
  $("#st-druck", main)?.addEventListener("click", () => steuerDruck());
}
