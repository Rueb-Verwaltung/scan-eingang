/* Scan-Eingang – Oberfläche.
   Bereiche: Post (Mails und Scans, Entwürfe, Gesendet) · Steuer · EÜR · Mehr. Aufgaben stehen gebündelt im Kalender. Alles Bedienbare unten (wie Real Cash).
   Nichts wird verschoben oder umbenannt ohne Bestätigung; im Testmodus gar nichts. */
"use strict";

const VERSION = "3.1";
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

const ICON = {
  eingang: "M4 13.5h4.5l1.5 2.5h4l1.5-2.5H20M4 13.5 6.5 5h11l2.5 8.5V19H4z",
  todos: "M4 6.5l1.5 1.5L8.5 5M11 7h9M4 12.5l1.5 1.5 3-3M11 13h9M11 19h9M5.5 19h.01",
  mehr: "M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4",
  pfeil: "M9 6l6 6-6 6",
  oeffnen: "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6",
  dokument: "M7 3.5h7l4 4V20.5H7zM14 3.5v4h4",
  frist: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7.5V12l3 2",
  warten: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8.5 12h.01M12 12h.01M15.5 12h.01",
  gut: "M5 12.5l4.5 4.5L19 7.5",
  anhang: "M19.5 11.5l-7.8 7.8a4.8 4.8 0 0 1-6.8-6.8l8.3-8.3a3.3 3.3 0 0 1 4.7 4.7l-8.2 8.2a1.8 1.8 0 0 1-2.6-2.6l7.4-7.4",
  archiv: "M3.5 4.5h17v4.5h-17zM5 9v10.5h14V9M10 13h4",
  ordner: "M3.5 6h6.5l2 2.5h8.5v11h-17z",
  papierkorb: "M4 7h16M9.5 7V4.5h5V7M6 7l1 13h10l1-13M10 11v5.5M14 11v5.5",
  suche: "M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM20 20l-4.8-4.8",
  antworten: "M10 7L4.5 12l5.5 5M5 12h9a6 6 0 0 1 6 6",
  weiter: "M14 7l5.5 5-5.5 5M19 12h-9a6 6 0 0 0-6 6",
  zurueck: "M15 5l-7 7 7 7",
};
const ic = (n, cls = "") => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON[n]}"/></svg>`;

const BEREICHE = [["post", "Post"], ["steuer", "Steuer"], ["euer", "EÜR"], ["vertraege", "Verträge"], ["mehr", "Mehr"]];
const aktuellerBereich = () => { const h = location.hash.slice(1); return BEREICHE.some(([x]) => x === h) ? h : "post"; };
// C149: „Eingang“ und „Post“ sind ein Menüpunkt. Alte Verweise auf #eingang (Startseite, Sprache, Anmeldung) öffnen Post › Eingang
function alteAdresse() { if (location.hash === "#eingang" || !location.hash) { if (LS.get("postOrdner", "eingang") !== "eingang") LS.set("postOrdner", "eingang"); history.replaceState(history.state, "", "#post"); } }

/* ---------- Hilfen ---------- */
const heuteIso = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const datumDe = (iso) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : "");
const zeitDe = (iso) => { try { return new Date(iso).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }); } catch { return ""; } };
const pfadSauber = (p) => String(p || "").trim().replace(/^\/+|\/+$/g, "");
const ordnerKurz = (p) => String(p || "").split("/").filter(Boolean).slice(-2).join(" › ");
const testmodus = () => S.status?.testmodus !== false;
const konto = () => LS.get("konto", null);
function fristKlasse(f) { if (!f) return ""; const h = heuteIso(); if (f < h) return "neg"; const in7 = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10); return f <= in7 ? "bald" : ""; }
function imTestGeprueft(id) { return (S.status?.protokoll || []).some((p) => p.id === id && p.test); }
// Ordner der Kopien zu einem Protokolleintrag: bei Scans am Eintrag, bei E-Mails je Teil (C263)
const kopieOrdner = (p) => [...new Set([p.zweitordner, ...(p.teile || []).map((t) => t.zweitordner)].filter(Boolean))];
function ordnerListe() {
  const set = new Set((S.vorschlaege?.ordner || []).map(MERK.neu));
  for (const p of S.status?.protokoll || []) { if (p.ordner && !p.todo) set.add(MERK.neu(p.ordner)); for (const k of kopieOrdner(p)) set.add(MERK.neu(k)); }
  return [...set].sort((a, b) => a.localeCompare(b, "de"));
}

/* ---------- Ansicht ---------- */
function render() {
  if (!S.status) return;
  if (typeof VERBUND !== "undefined") VERBUND.bald();
  alteAdresse();
  const b = aktuellerBereich();
  $(".nav").hidden = false;
  $$(".nav a").forEach((a) => (a.dataset.b === b ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  $("#titel").textContent = BEREICHE.find(([x]) => x === b)[1];
  const main = $("#inhalt");
  if (zeigtPost() && S.post && S.postVon !== postOrdner()) S.post = null;   // anderer Outlook-Ordner als der geladene
  main.innerHTML = (b === "post" ? viewPost : b === "steuer" ? viewSteuer : b === "euer" ? viewEuer : b === "vertraege" ? viewVertraege : viewMehr)();
  if (zeigtPost() && !S.post && !postLaedt && !S.postFehler) postLaden();
  binde(main);
  untenLegen(main);
  const such = $("#werkzeug input[type=search]");
  if (such?.value) such.dispatchEvent(new Event("input"));   // stehen gebliebener Suchbegriff gilt auch für die neue Liste
  standAktuell();
  masse();
}
function masse() {
  const r = document.documentElement.style, w = $("#werkzeug");
  r.setProperty("--nav-h", $(".nav").offsetHeight + "px");
  r.setProperty("--werkzeug-h", w.hidden ? "0px" : w.offsetHeight + "px");
}
// Suche und Filter in die Leiste über dem Menü legen (C122). Wird dort gerade getippt, bleibt das Feld stehen,
// sonst ginge beim Neuzeichnen die Tastatur zu.
function untenLegen(main) {
  const w = $("#werkzeug"), neu = $("[data-unten]", main), alt = w.firstElementChild;
  if (neu && alt && alt.dataset.unten === neu.dataset.unten && $("input:focus", alt)) neu.remove();
  else w.replaceChildren(...(neu ? [neu] : []));
  w.hidden = !neu;
}
addEventListener("resize", masse);

function testBanner() {
  return testmodus() ? `<div class="karte test-banner"><b>Testmodus</b><span>Die App zeigt nur an, was passieren würde. Es wird nichts verschoben oder umbenannt. Ausschalten unter Mehr.</span></div>` : "";
}

// Am PC das Ablagefeld zum Hineinziehen, am Handy nur zwei Knöpfe, damit die Liste früh beginnt
const HOCHLADEN = `<input type="file" id="ablage-datei" multiple hidden>
  <div class="ablage" id="ablage"><span class="ablage-text"><b>Dateien hierher ziehen</b><span>PDF, Fotos, E-Mails (.eml, .msg), Office-Dateien</span></span></div>
  <div class="knopf-reihe"><button type="button" class="knopf primaer" id="kamera-scan">Dokument scannen</button><button type="button" class="knopf" id="ablage-waehlen">Datei hinzufügen</button></div>`;
// Alte To-Dos (vor der Bündelung im Kalender): Aufgabe steht im Kalender, Datei wartet hier aufs Ablegen
function abzulegenHtml() {
  if (!S.offen.length) return "";
  return `<div class="karte"><div class="karte-kopf"><h2>Noch abzulegen</h2><span class="neben">${S.offen.length}</span></div><ul class="liste">${S.offen.map((d) => { const t = todoDaten(d); return `<li><button class="zeile" data-todo="${esc(d.id)}">
      ${mitKategorie(SCAN_SYMBOL, "Scan")}
      <span class="zeile-haupt"><span class="zeile-titel">${esc(t.dateiname || d.name)}</span>
      <span class="zeile-sub"><span>Aufgabe im Kalender</span>${t.zielordner ? `<span>→ ${esc(ordnerKurz(t.zielordner))}</span>` : ""}</span></span>
      ${ic("pfeil", "pfeil")}</button></li>`; }).join("")}</ul>
    <p class="hinweis">Die Aufgabe dazu steht im Kalender. Hier nur noch ablegen, wenn sie erledigt ist.</p></div>`;
}
/* C147: Eine Ansicht für Mails und Scans. Unter dem Symbol steht die Kategorie: Mail = Posteingang (Outlook),
   Scan = alles aus dem Scan-Ordner (OneDrive), egal ob Scanner, Handy oder Datei. Passt damit genau zum Filter.
   Gespeichert wird weiter getrennt in Outlook und OneDrive. */
const mitKategorie = (symbol, art) => `<span class="ein-symbol">${symbol}<span class="ein-kat">${art}</span></span>`;
const SCAN_SYMBOL = `<span class="post-avatar scan-symbol" aria-hidden="true"><svg viewBox="0 0 24 24"><path class="blatt-f" d="M6 2.5h8.5L19 7v14.5H6z"/><path class="linien" d="M14 3v4.5h4.5M9 12h7M9 15h7M9 18h4.5"/></svg></span>`;
const EIN_FILTER = [["alle", "Alle"], ["mail", "Mails"], ["scan", "Scans"]];
const einFilter = () => { const f = LS.get("einFilter", "alle"); return EIN_FILTER.some(([w]) => w === f) ? f : "alle"; };
function scanZeile(d) {
  const v = vorschlagFuer(d);
  const such = `${v?.absender || ""} ${v?.dateiname || ""} ${d.name} scan`.toLowerCase();
  const marken = [];
  if (v?.todo) marken.push(`<span class="post-marke ${fristKlasse(v.todo.frist)}">To-Do${v.todo.frist ? " bis " + datumDe(v.todo.frist) : ""}</span>`);
  if (v?.quelle === "regel") marken.push(`<span class="post-marke">Regel</span>`);
  if (v?.sicherheit === "niedrig") marken.push(`<span class="post-marke chip-gelb">unsicher</span>`);
  if (!v) marken.push(`<span class="post-marke">Wartet auf Claude</span>`);
  if (imTestGeprueft(d.id)) marken.push(`<span class="post-marke">im Test geprüft</span>`);
  return `<li data-art="scan" data-such="${esc(such)}"><button class="zeile post-zeile" ${v ? "data-pruefen" : "data-wartet"}="${esc(d.id)}">${mitKategorie(SCAN_SYMBOL, "Scan")}<span class="zeile-haupt">
      <span class="post-z1"><span class="zeile-titel">${esc(v?.absender || (v ? ordnerKurz(v.zielordner) : "") || "Noch nicht gelesen")}</span><span class="post-zeit">${esc(kurzDatum(d.createdDateTime))}</span></span>
      <span class="post-betreff">${esc(v?.dateiname || d.name)}</span>
      ${v ? `<span class="post-vorschau">${esc(empfehlungText(v).replace(/^(.+?\.)\s.*$/s, "$1"))}</span>` : ""}
      ${marken.length ? `<span class="post-marken">${marken.join("")}</span>` : ""}</span></button></li>`;
}
function viewEingang() {
  const f = einFilter(), scans = S.eingang, mails = S.post || [], neu = mails.filter((m) => !m.isRead).length;
  const zahl = { alle: S.post ? mails.length + scans.length : "", mail: S.post ? mails.length : "", scan: scans.length };
  const eintraege = [
    ...(f === "scan" ? [] : mails.map((m) => ({ zeit: m.receivedDateTime, html: () => mailZeile(m) }))),
    ...(f === "mail" ? [] : scans.map((d) => ({ zeit: d.createdDateTime, html: () => scanZeile(d) }))),
  ].sort((x, y) => (Date.parse(y.zeit) || 0) - (Date.parse(x.zeit) || 0));
  const wartend = f !== "mail" && scans.some((d) => !vorschlagFuer(d));
  const mailStand = f === "scan" ? "" : S.postFehler ? `<p class="hinweis" id="ein-mailfehler">Die Mails konnten nicht gelesen werden, gezeigt werden nur die Scans. „Neu laden“ versucht es erneut.</p>` : !S.post ? `<p class="hinweis">Posteingang wird gelesen …</p>` : "";
  const leer = f === "mail" ? "Der Posteingang ist leer." : f === "scan" ? `Keine neuen Scans im Ordner „${op(CFG.eingang)}“.` : "Alles erledigt: keine Mails und keine neuen Scans.";
  return testBanner() + postSegment() + HOCHLADEN + `<div class="post-werkzeug" data-unten="eingang-${f}">
      <div class="segment" role="group" aria-label="Mails und Scans filtern">${EIN_FILTER.map(([w, t]) => `<button type="button" data-ein-filter="${w}" aria-pressed="${f === w}">${t}${zahl[w] === "" ? "" : ` ${zahl[w]}`}</button>`).join("")}</div>
      <label class="post-suche">${ic("suche")}<input type="search" id="post-suche" placeholder="Absender, Betreff oder Datei suchen" aria-label="Eingang durchsuchen" autocomplete="off"></label></div>
    ${f === "mail" && mails.length ? `<div class="post-werkzeug ein-werkzeug">${postFilterHtml(neu)}</div>` : ""}
    <div class="karte post-karte"><div class="karte-kopf"><h2>${f === "mail" ? "Mails" : f === "scan" ? "Scans" : "Mails und Scans"}</h2><span class="neben">${f !== "scan" && neu ? `${neu} ungelesen · ` : ""}${eintraege.length}</span></div>
    ${mailStand}${eintraege.length ? postListe(eintraege, "zeit", (e) => e.html()) : mailStand ? "" : `<p class="leer">${esc(leer)}</p>`}
    <p class="leer" id="post-nichts" hidden>Nichts gefunden.</p>
    ${wartend ? `<p class="hinweis">${S.regelLaeuft ? "Regeln prüfen gerade bekannte Absender … " : ""}Bekannte Absender erkennt die App selbst (Regel). Den Rest liest Claude: Mo–Fr stündlich 7–22 Uhr, Sa/So um 10 und 18 Uhr. ${esc(claudeStand())}</p>` : ""}
    ${f === "scan" ? "" : `<p class="hinweis" id="post-stand" style="margin:8px 0 0">${postStandText()}</p>`}
    <button type="button" class="knopf" id="ein-neu" style="margin-top:8px">Neu laden</button></div>` + (f === "mail" ? "" : abzulegenHtml());
}

function todoDaten(d) {
  const t = S.status.todos?.[d.id];
  const v = vorschlagFuer(d);
  // Leere Felder eines To-Dos füllt ein neuerer Vorschlag von Claude (z. B. zweiter Ordner)
  if (t) return { ...t, zielordner: MERK.neu(t.zielordner) || v?.zielordner || "", zweitordner: MERK.neu(t.zweitordner) || v?.zweitordner || "" };
  return { text: v?.todo?.text || "", frist: v?.todo?.frist || "", dateiname: v?.dateiname || d.name, zielordner: v?.zielordner || "", zweitordner: v?.zweitordner || "", zusammenfassung: v?.zusammenfassung || "" };
}


// Wann hat Claude zuletzt nachgesehen? (scan-laeufe.json, nur Zeit und Anzahl, keine Inhalte)
function claudeStand(jetzt = new Date()) {
  const l = (S.laeufe || []).map((x) => new Date(x.zeit)).filter((d) => !isNaN(d)).sort((a, b) => b - a)[0];
  if (!l) return "Die Automatik ist noch nicht gelaufen.";
  const std = (jetzt - l) / 36e5, uhr = l.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  if (std < 20) return `Zuletzt nachgesehen um ${uhr} Uhr.`;
  return `Zuletzt nachgesehen am ${l.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" })} um ${uhr} Uhr${std > 50 ? " – die Automatik scheint zu ruhen" : ""}.`;
}
function viewMehr() {
  const k = konto(), st = S.vorschlaege?.stand;
  const prot = (S.status.protokoll || []).slice(-15).reverse();
  return `
  <div class="gruppe"><h2>Verarbeitung</h2>
    <button class="eintrag" id="m-test"><span class="e-text">Testmodus<span class="e-sub">${testmodus() ? "An: es wird nichts verschoben" : "Aus: Bestätigen verschiebt und benennt um"}</span></span><span class="e-wert">${testmodus() ? "An" : "Aus"}</span></button>
    <div class="eintrag"><span class="e-text">Vorschläge von Claude<span class="e-sub">${st ? "zuletzt erstellt " + esc(zeitDe(st)) : "noch keine"} · ${esc(claudeStand())} Sofort: im Claude-Chat „Scans verarbeiten“ schreiben.</span></span></div>
    <button class="eintrag" id="m-laden"><span class="e-text">Neu laden</span>${ic("pfeil", "pfeil")}</button>
  </div>
  <div class="gruppe"><h2>E-Mails</h2>
    <button class="eintrag" id="outlook-holen"><span class="e-text">Aus Outlook holen<span class="e-sub">Mails als Datei in den Scan-Ordner übernehmen</span></span></button>
    <div class="eintrag"><span class="e-text">Outlook-Ordner „${esc(CFG.outlookOrdner)}“<span class="e-sub">„Aus Outlook holen“ zeigt die letzten E-Mails aus dem Posteingang zur Auswahl; nichts muss verschoben werden. Übernommene E-Mails bleiben im Posteingang und erhalten die Kategorie „${esc(CFG.outlookKategorie)}“. Wer lieber verschiebt: E-Mails im Ordner „${esc(CFG.outlookOrdner)}“ werden ohne Auswahl übernommen. Anhänge kommen als einzelne Dateien, E-Mails ohne Anhang als .eml. Danach liegt die E-Mail in „${esc(CFG.outlookOrdner)}/Übernommen“. Den Ordner legt die App beim ersten Abholen selbst an.</span></span></div>
    <details class="anleitung"><summary class="eintrag"><span class="e-text">E-Mails von Hand übernehmen<span class="e-sub">PC, Browser, Handy</span></span>${ic("pfeil", "pfeil")}</summary>
    <div class="eintrag"><span class="e-text">Outlook am PC<span class="e-sub">E-Mail aus Outlook auf den Desktop ziehen (wird zur .msg- bzw. .eml-Datei), dann diese Datei ins Hochlade-Feld ziehen. Anhänge bleiben in der E-Mail enthalten.</span></span></div>
    <div class="eintrag"><span class="e-text">Outlook im Browser<span class="e-sub">E-Mail öffnen → ⋯ → Speichern unter (.eml) → Datei ins Hochlade-Feld ziehen.</span></span></div>
    <div class="eintrag"><span class="e-text">Handy<span class="e-sub">Anhang öffnen → Teilen → In Dateien sichern, dann hier „Auswählen“. Ganze E-Mail: Drucken → mit zwei Fingern aufziehen → als PDF teilen.</span></span></div>
    </details>
  </div>
  ${LERNEN.mehrHtml()}
  <div class="gruppe"><h2>Ordner im OneDrive</h2>
    <div class="eintrag"><span class="e-text">Eingang (Zielordner ScanSnap)<span class="e-sub">${esc(op(CFG.eingang))}</span></span></div>
    <div class="eintrag"><span class="e-text">Aufgaben<span class="e-sub">stehen im Kalender, mit Verweis auf die abgelegte Datei</span></span></div>
    <div class="eintrag"><span class="e-text">Vorschläge und Protokoll<span class="e-sub">${esc(op(CFG.daten))}</span></span></div>
  </div>
  <div class="gruppe"><h2>Protokoll</h2>
    ${prot.length ? prot.map((p) => `<div class="eintrag"><span class="e-text">${esc(p.nach || p.von)}<span class="e-sub">${esc(zeitDe(p.zeit))} · ${p.erledigt ? "erledigt, " : ""}${p.todo && !p.kalender ? "zu den To-Dos" : "nach " + esc(ordnerKurz(p.ordner))}${p.kalender ? " + Aufgabe im Kalender" : ""}${kopieOrdner(p).map((k) => " + Kopie in " + esc(ordnerKurz(k))).join("")}${p.test ? " · Test, nicht ausgeführt" : ""}${p.wer ? " · " + esc(p.wer) : ""}</span></span></div>`).join("") : `<div class="eintrag"><span class="e-text leise">Noch nichts abgelegt.</span></div>`}
  </div>
  <div class="gruppe"><h2>Darstellung</h2>
    <div class="seg-feld"><div class="segment" id="m-design">${[["dunkel", "Dunkel"], ["hell", "Hell"], ["automatisch", "Wie System"]].map(([w, t]) => `<button type="button" data-w="${w}" aria-pressed="${LS.get("design", "dunkel") === w}">${t}</button>`).join("")}</div></div>
  </div>
  <div class="gruppe"><h2>Konto</h2>
    <div class="eintrag"><span class="e-text">${esc(k?.name || "Angemeldet")}<span class="e-sub">${esc(k?.mail || "")}</span></span></div>
    <button class="eintrag" id="m-neu"><span class="e-text">Neu anmelden<span class="e-sub">Berechtigungen bestätigen, z. B. „E-Mails senden“</span></span></button>
    <button class="eintrag gefahr" id="m-ab"><span class="e-text">Abmelden</span></button>
  </div>
  <p class="fuss">Büro (Scan-Eingang) ${VERSION}</p>`;
}

/* ---------- Blätter ---------- */
const blattHtml = (titel, inhalt, leiste, formId = "bform") =>
  `<form class="blatt-form" id="${formId}" novalidate>
    <header class="blatt-titel"><h2 id="dlg-titel">${titel}</h2></header>
    <div class="blatt-inhalt">${inhalt}</div>
    <footer class="blatt-leiste">${leiste}</footer>
  </form>`;
function blattOeffnen(html, { dlg = $("#dlg"), klein = false, voll = false, hoch = false } = {}) {
  dlg.className = "blatt" + (hoch ? " hoch" : "") + (klein ? " klein" : "") + (voll ? " lesen" : "");
  dlg.innerHTML = html;
  $$("[data-zu]", dlg).forEach((b) => b.addEventListener("click", () => dlg.close()));
  ordnerWahlAnbinden(dlg);
  if (!dlg.open) dlg.showModal();
  return dlg;
}

// Jedes Ordnerfeld bekommt den Ordnerbaum (ordnerbaum.js): beim Hauptordner sofort offen, beim zweiten Ordner auf Knopfdruck
function ordnerWahlAnbinden(dlg) {
  $$('input[list="ordnerliste"]', dlg).forEach((inp) => { const feld = inp.closest(".feld"); if (feld && !inp._baum) BAUM.anhaengen(inp, feld, !/-zweit$/.test(inp.id)); });
}
const blattOffen = () => $("#dlg").open || $("#dlg2").open;
for (const id of ["dlg", "dlg2"]) { const d = document.getElementById(id); d.addEventListener("click", (e) => { if (e.target === d) d.close(); }); }
function frage(titel, text, { ja = "Ja" } = {}) {
  return new Promise((fertig) => {
    const dlg = $("#dlg2"); let antwort = false;
    blattOeffnen(blattHtml(titel, `<p style="margin:4px 4px 8px;color:var(--text-2)">${esc(text)}</p>`,
      `<button type="button" class="knopf" data-zu>Abbrechen</button><button type="submit" class="knopf primaer">${esc(ja)}</button>`, "frform"), { dlg, klein: true });
    $("#frform").addEventListener("submit", (e) => { e.preventDefault(); antwort = true; dlg.close(); });
    dlg.addEventListener("close", () => fertig(antwort), { once: true });
  });
}

const ordnerDatalist = () => `<datalist id="ordnerliste">${ordnerListe().map((o) => `<option value="${esc(o)}">`).join("")}</datalist>`;
// Handlungsempfehlung: von Claude/Regel geliefert, sonst aus To-Do und Ordner gebildet
function empfehlungText(v) {
  if (!v) return "";
  if (v.empfehlung) return String(v.empfehlung);
  const ziel = ordnerKurz(v.zielordner || "");
  if (v.todo) return `${v.todo.text || "Erledigen"}${v.todo.frist ? " bis " + datumDe(v.todo.frist) : ""}${ziel ? ` – Aufgabe in den Kalender, Datei nach „${ziel}“` : ""}.`;
  return ziel ? `Ablegen in „${ziel}“${v.zweitordner ? " (plus Kopie)" : ""}.` : "Ordner wählen.";
}
const feldText = (id, label, wert, extra = "") =>
  `<div class="feld block"><label for="${id}">${label}</label><input id="${id}" name="${id}" value="${esc(wert)}" autocomplete="off" ${extra}></div>`;
function infoBlock(v) {
  if (!v) return "";
  const zeilen = [["Absender", v.absender], ["Datum", datumDe(v.datum)], ["Person", v.person], ["Art", { R: "Rechnung", G: "Gutschrift", L: "Lieferschein", S: "Sonstiges", Z: "Zertifikat" }[v.art] || v.art]].filter(([, w]) => w);
  return `<div class="feldgruppe">
    ${v.zusammenfassung ? `<div class="feld block"><span class="lbl">Inhalt</span><span>${esc(v.zusammenfassung)}</span></div>` : ""}
    ${zeilen.map(([l, w]) => `<div class="feld"><span class="lbl">${l}</span><span class="wert">${esc(w)}</span></div>`).join("")}
    ${v.hinweis || v.sicherheit === "niedrig" ? `<div class="feld block"><span class="lbl chip-gelb-text">${v.quelle === "regel" ? "Hinweis" : "Hinweis von Claude"}</span><span>${esc(v.hinweis || "Claude ist sich bei diesem Vorschlag unsicher.")}</span></div>` : ""}
  </div>`;
}

/* ---------- Aktionen: Claude schlägt vor, die App führt nach Bestätigung aus ---------- */
const aktionen = (v) => (Array.isArray(v?.aktionen) ? v.aktionen : []);
function aktionErledigt(id, nr) {
  return (S.status?.protokoll || []).some((p) => p.id === id && !p.test && (p.aktionen || []).some((x) => x.nr === nr && x.ok));
}
function wertDe(w) {
  if (typeof w === "number") return w.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (typeof w === "string" && /^\d{4}-\d{2}-\d{2}$/.test(w)) return datumDe(w);
  return String(w ?? "");
}
function aktionenHtml(v, d) {
  const l = aktionen(v);
  if (!l.length) return "";
  return `<div class="gruppen-titel">Erledigt die App mit</div>
    <div class="feldgruppe">${l.map((a, nr) => {
      const typ = AKTIONEN[a.art], fertig = aktionErledigt(d.id, nr);
      const werte = Object.entries(a.werte || {}).filter(([, w]) => w !== null && w !== "");
      return `<div class="aktion">
        <div class="feld"><label for="a-${nr}">${esc(typ ? typ.titel(a) : `Unbekannte Aktion „${a.art}“`)}</label>
          <input type="checkbox" id="a-${nr}" data-aktion="${nr}" ${typ && !fertig ? "checked" : "disabled"}></div>
        ${fertig ? `<p class="aktion-info pos">Schon erledigt.</p>` : ""}
        ${a.datei ? `<p class="aktion-info">${esc(ordnerKurz(a.datei))}${a.blatt ? ` · ${esc(a.blatt)}` : ""}</p>` : ""}
        ${werte.length ? `<dl class="aktion-werte">${werte.map(([k, w]) => `<dt>${esc(k)}</dt><dd>${esc(wertDe(w))}</dd>`).join("")}</dl>` : ""}
      </div>`;
    }).join("")}</div>`;
}
const aktionenGewaehlt = (dlg) => $$("[data-aktion]", dlg).filter((c) => c.checked && !c.disabled).map((c) => +c.dataset.aktion);
async function aktionenAusfuehren(v, nrs, test) {
  const erg = [];
  for (const nr of nrs) {
    const a = aktionen(v)[nr], typ = AKTIONEN[a?.art];
    if (!typ) continue;
    const titel = typ.titel(a);
    if (test) { erg.push({ nr, art: a.art, titel, ok: true }); continue; }
    try { await typ.ausfuehren(a); erg.push({ nr, art: a.art, titel, ok: true }); }
    catch (e) { erg.push({ nr, art: a.art, titel, ok: false, fehler: String(e.message || e) }); }
  }
  return erg;
}
const aktionenMeldung = (erg) => {
  const f = erg.filter((x) => !x.ok);
  return f.length ? `Nicht erledigt: ${f.map((x) => `${x.titel} (${x.fehler})`).join("; ")}` : "";
};

// Eingang: Vorschlag prüfen und ablegen oder zu den To-Dos nehmen
// Inhalt nur einmal laden: Vorschau und Vollbild teilen sich die Datei; nach einem Fehler neuer Versuch
const scanQuelle = (d) => ({ name: d.name, typ: d.file?.mimeType, extern: d.webUrl || "", id: d.id, holen: () => (d._inhalt ||= OD.inhalt(d).catch((e) => { d._inhalt = null; throw e; })) });
// C194: Scans und Fotos ohne Textebene liest das Gerät beim Öffnen selbst; die Datei bleibt unverändert.
// Ergebnis: neuer Vorschlag, null (nichts Bekanntes) oder false (nicht nötig). Läuft je Dokument nur einmal.
function scanText(d) {
  const alt = vorschlagFuer(d);
  if ((alt && alt.quelle !== "regel") || (d.size || 0) > 15e6 || !/\.(pdf|jpe?g|png|webp|hei[cf])$/i.test(d.name)) return Promise.resolve(false);
  return (d._ocr ||= (async () => {
    const da = await REGELN.textVon(d);
    if (da && (da.bild || da.beleg || (da.text || "").trim().length >= 20)) return false;
    d._liest = 0; d._fortschritt?.();
    const melden = (a, was) => { d._liest = a; d._laedt = was === "laden"; d._fortschritt?.(); }, blob = await scanQuelle(d).holen();
    let erg;
    try { erg = await BELEG.ausBild(blob, d.name, melden); }
    catch (e) {   // HEIC kann nicht jeder Browser öffnen: dann das Bild, das OneDrive daraus macht
      if (/\.pdf$/i.test(d.name)) throw e;
      const bild = await OD.bildVon(d.id); if (!(bild instanceof Blob)) throw e;
      erg = await BELEG.ausBild(bild, "bild.jpg", melden);
    }
    const info = REGELN.textMerken(d.id, erg); d._gelesen = info.text.trim().length >= 20;
    const v = d._gelesen ? REGELN.vorschlag(d, info, REGELN.lernen(MERK.statusHeute(), S.vorschlaege), ordnerListe()) : null;
    if (v) { S.regel[d.id] = v; if (!blattOffen()) render(); }
    return v ? vorschlagFuer(d) : null;
  })().catch((e) => { d._ocr = null; throw e; }).finally(() => { d._liest = undefined; }));
}
// C163: Scan wie eine Mail öffnen – Dokument groß, unten Papierkorb und Aktion. Ablegen öffnet das bisherige Fenster.
function scanOeffnen(d) {
  const v = vorschlagFuer(d) || {};
  scanText(d).catch((e) => console.warn("Texterkennung", d.name, e));   // schon beim Ansehen beginnen
  const titel = v.dateiname || d.name, unter = [titel === d.name ? "" : d.name, d.size ? groesseText(d.size) : ""].filter(Boolean).join(" · ");
  d._ansicht = ANZEIGE.vollbild({ ...scanQuelle(d), titel, ersatz: { pdf: () => OD.alsPdf(d.id), bild: () => OD.bildVon(d.id) },
    vorspann: `<div class="post-absender">${SCAN_SYMBOL}<div class="post-absender-text"><b>${esc(v.absender || "Scan")}</b><span>${esc(unter)}</span></div><span class="post-zeit">${esc(mailDatum(d.createdDateTime))}</span></div>`, aktionen: {
    loeschen: () => scanLoeschen(d),
    aktion: () => { const v = vorschlagFuer(d) || {}, emp = v.zielordner ? empfehlungText(v) : ""; aktionsMenue("Aktion", [
      { id: "sa-ablegen", text: "Ablegen", sub: emp && `Vorschlag: ${emp}`, ic: "ordner", haupt: !!emp, tu: () => pruefen(d) },
      { id: "sa-antworten", text: "Per E-Mail antworten", ic: "antworten", tu: () => scanAntworten(d, v, true) },
      { id: "sa-aufgabe", text: "Als Aufgabe", sub: "mit Ablage", ic: "todos", tu: () => { pruefen(d); const h = $("#p-hat"); if (!h.checked) h.click(); $("#p-text").scrollIntoView({ block: "center" }); } },
    ]); },
  } });
}
async function scanLoeschen(d) {
  if (testmodus()) { status("Testmodus: nichts gelöscht. Ausschalten unter Mehr.", true); return; }
  if (!(await frage("Scan löschen?", `„${d.name}“ kommt in den Papierkorb von OneDrive und lässt sich dort wiederherstellen.`, { ja: "Löschen" }))) return;
  try {
    const fotos = await originaleVon(d.name).catch(() => []);
    await OD.loeschen(d.id);
    for (const f of fotos) await OD.loeschen(f.id).catch((e) => console.warn("Originalfoto", e));
    await schliessen(d._ansicht); status("Gelöscht"); await neuLaden();
  } catch (e) { fehler(e); }
}
// Oberer Teil des Prüffensters: Empfehlung und was im Dokument erkannt wurde
const pruefEmpfehlung = (v) => v.zielordner || v.todo ? `<div class="empfehlung"><span class="lbl">Empfehlung${v.quelle === "regel" ? " (Regel, ohne Claude)" : " von Claude"}</span><p>${esc(empfehlungText(v))}</p><span class="klein">Es passiert nichts, bis du unten bestätigst.</span></div>` : "";
const pruefInfo = (v) => `<div class="gruppen-titel">${v.quelle === "regel" ? "Erkannt per Regel" : "Inhalt laut Claude"}</div>${infoBlock(v)}${v.beleg ? `<div class="empfehlung" style="margin-top:8px"><span class="lbl">Beleg</span>${belegHtml(v.beleg)}</div>${korrekturHtml(v.beleg)}` : ""}`;
// C195: Falsch Gelesenes berichtigen; daraus lernt die App für den nächsten Beleg dieses Lieferanten. Mit EÜR-Buchung zählen deren Felder
const korrekturHtml = (b) => `<details class="p-korrektur" id="p-korr"><summary>Etwas falsch gelesen?</summary><div class="feldgruppe">
  ${feldText("p-k-name", "Lieferant", b.lieferant)}${feldText("p-k-nr", "Belegnummer", b.nr, "data-kein-diktat")}
  <div class="feld"><label for="p-k-datum">Belegdatum</label><input type="date" id="p-k-datum" value="${esc(b.datum)}"></div>
  ${feldText("p-k-betrag", "Betrag brutto", Math.abs(b.betrag || 0).toLocaleString("de-DE", { minimumFractionDigits: 2, useGrouping: false }), 'inputmode="decimal" data-kein-diktat')}</div>
  <p class="hinweis">Die App merkt sich das für den nächsten Beleg dieses Lieferanten.</p></details>`;
// Was wurde bestätigt? EÜR-Buchung oder eine Korrektur von Hand; sonst nichts, dann wird auch nichts gelernt
function belegBestaetigt(euerWerte, form, beruehrt) {
  if (euerWerte) return { nr: euerWerte.nr, datum: euerWerte.datum, betrag: euerWerte.betrag, name: euerWerte.name, satz: { V19: 19, V7: 7 }[euerWerte.schl] ?? (typeof euerWerte.satz === "number" ? Math.round(euerWerte.satz * 100) : undefined) };
  if (![...beruehrt].some((x) => /^p-k-/.test(x))) return null;
  const w = (k) => $("#p-k-" + k, form)?.value.trim() || "";
  return { nr: w("nr"), datum: w("datum"), betrag: zahlEu(w("betrag")) || 0, name: w("name") };
}
function pruefen(d) {
  let v = vorschlagFuer(d) || {};
  const hatTodo = !!v.todo;
  const html = blattHtml("Prüfen", `
    ${ANZEIGE.vorschauHtml("p-vorschaubild", d.name)}
    <p class="hinweis" id="p-ocr" role="status" hidden></p>
    <div id="p-empf">${pruefEmpfehlung(v)}</div>
    <button type="button" class="knopf" id="p-mail" style="margin:4px 0">${ic("antworten", "k-icon")}Per E-Mail antworten</button>
    <p class="vorschau">Original: ${esc(d.name)}</p>
    <div id="p-info">${!vorschlagFuer(d) ? `<p class="hinweis">Claude hat dieses Dokument noch nicht gelesen. Sie können es trotzdem schon selbst ablegen.</p>` : pruefInfo(v)}</div>
    ${aktionenHtml(v, d)}
    <div class="gruppen-titel">Aufgabe im Kalender</div>
    <div class="feldgruppe">
      <div class="feld"><label for="p-hat">Es gibt etwas zu tun</label><input type="checkbox" id="p-hat" ${hatTodo ? "checked" : ""}></div>
      <div id="p-todo" ${hatTodo ? "" : "hidden"}>
        ${ERGAENZEN.schalterHtml()}
        <div id="p-neu">
        ${feldText("p-text", "Was ist zu tun?", v.todo?.text || "")}
        <div class="feld"><label for="p-frist">Frist</label><input type="date" id="p-frist" value="${esc(v.todo?.frist || "")}"></div>
        <div id="p-bereich-feld"></div>
        </div>
        ${ERGAENZEN.feldHtml()}
      </div>
    </div>
    <div class="gruppen-titel" id="p-ablage-titel">Ablage</div>
    <div class="feldgruppe">
      ${feldText("p-name", "Dateiname", v.dateiname || d.name)}
      ${feldText("p-ordner", "Ordner", v.zielordner || "", 'list="ordnerliste" placeholder="Ordner wählen oder eingeben"')}
      ${feldText("p-zweit", "Zusätzlich als Kopie in (optional)", v.zweitordner || "", 'list="ordnerliste" placeholder="leer lassen = nur ein Ort"')}
    </div>${ordnerDatalist()}
    ${euerBlockHtml("pe")}
    <p class="vorschau" id="p-vorschau"></p>`,
    `<button type="button" class="knopf" data-zu>Abbrechen</button><button type="submit" class="knopf primaer" id="p-ok"></button>`, "pform");
  const dlg = blattOeffnen(html);
  ANZEIGE.vorschau($("#p-vorschaubild", dlg), scanQuelle(d));
  const kopieText = () => { const z = pfadSauber($("#p-zweit").value); return z ? ` Kopie in „${z}“.` : ""; };
  let euer = null, erg = null;
  const aktual = () => {
    const todo = $("#p-hat").checked;
    $("#p-todo").hidden = !todo;
    $("#p-ok").textContent = (testmodus() ? "Test: " : "") + (todo ? "Ablegen + Aufgabe" : "Ablegen") + (euer?.aktiv() ? " + EÜR" : "");
    const name = sichererName($("#p-name").value, d.name);
    const n = aktionenGewaehlt(dlg).length, akt = n ? ` Dazu ${n === 1 ? "1 Aktion" : n + " Aktionen"} wie oben.` : "";
    $("#p-vorschau").textContent = `Wird umbenannt in „${name}“ und verschoben nach „${$("#p-ordner").value || "–"}“.${kopieText()}${akt}`
      + (todo ? erg?.aktiv() ? ` Die gewählte Aufgabe im Kalender wird ergänzt, mit Verweis auf die Datei.` : ` Die Aufgabe kommt in den Kalender, mit Verweis auf die Datei.` : "");
  };
  $$("input", dlg).forEach((i) => i.addEventListener("input", aktual));
  $("#p-hat").addEventListener("change", aktual);
  erg = ERGAENZEN.binden($("#p-todo", dlg), { laden: offeneAufgaben, geaendert: (an) => { $("#p-neu", dlg).hidden = an; aktual(); },
    suche: () => ({ stark: `${v.absender || ""} ${v.dateiname || d.name} ${$("#p-text", dlg).value}`, schwach: v.zusammenfassung }),
    text: () => [$("#p-text", dlg).value.trim(), v.zusammenfassung].filter(Boolean).join("\n") || `Unterlage: ${$("#p-name", dlg).value}` });
  $("#p-mail", dlg)?.addEventListener("click", () => scanAntworten(d, v));
  aktual();
  euer = euerBlock($("#pform"), () => [$("#p-ordner").value, $("#p-zweit").value], aktual);
  // Buchungstext bei Belegen: Leistung oder Lieferant mit Zeitraum
  const euerText = () => v.zusammenfassung || (v.beleg ? belegText(v.beleg) : "");
  euer.erkannt({ ...v, text: euerText() });
  // C194: Vorschlag aus dem gelesenen Bild nachreichen; was schon von Hand geändert ist, bleibt
  const form = $("#pform"), beruehrt = new Set(), merke = (e) => beruehrt.add(e.target.id);
  form.addEventListener("input", merke); form.addEventListener("change", merke);
  // Berichtigtes Belegdatum auch im Dateinamen, solange der nicht von Hand geändert ist
  form.addEventListener("change", (e) => { const n = $("#p-name", form); if (e.target.id === "p-k-datum" && e.target.value && !beruehrt.has("p-name") && !n.readOnly) n.value = n.value.replace(/^\d{4}-\d{2}-\d{2}/, e.target.value); });
  const ocr = $("#p-ocr", form), stand = () => { if (d._liest !== undefined) { ocr.hidden = false; ocr.textContent = `${d._laedt ? "Texterkennung wird einmalig geladen (rund 37 MB)" : "Text im Bild wird gelesen"} … ${Math.round(d._liest * 100)} %`; } };
  d._fortschritt = stand; stand();
  scanText(d).then((neu) => {
    if (!form.isConnected) return;
    if (neu === null) { ocr.hidden = false; ocr.textContent = d._gelesen ? "Text im Bild gelesen, aber nichts Bekanntes erkannt. Bitte selbst einordnen." : "Im Bild wurde kein lesbarer Text gefunden. Bitte selbst einordnen."; return; }
    if (!neu) return;
    ocr.hidden = false; ocr.textContent = "Text im Bild gelesen. Bitte die Angaben mit dem Dokument vergleichen.";
    const schonDa = v.zielordner === neu.zielordner && v.dateiname === neu.dateiname && !!v.beleg === !!neu.beleg; v = neu; if (schonDa) return;
    $("#p-empf", form).innerHTML = pruefEmpfehlung(v); $("#p-info", form).innerHTML = pruefInfo(v);
    const setzen = (id, wert) => { const f = $("#" + id, form); if (f && wert && !beruehrt.has(id)) { f.value = wert; f._baum?.folgen(); } };
    setzen("p-name", v.dateiname); setzen("p-ordner", v.zielordner); setzen("p-zweit", v.zweitordner);
    if (v.todo) { setzen("p-text", v.todo.text); setzen("p-frist", v.todo.frist); if (!beruehrt.has("p-hat")) $("#p-hat", form).checked = true; }
    euer.folgen(); euer.erkannt({ ...v, text: euerText() }); aktual();
  }).catch((e) => { console.warn("Texterkennung", d.name, e); if (form.isConnected) { ocr.hidden = false; ocr.textContent = "Der Text im Bild konnte nicht gelesen werden. Bitte selbst einordnen."; } });
  kalenderBereiche().then((l) => { const f = $("#p-bereich-feld", dlg); if (f) f.outerHTML = bereichWahl("p-bereich", l, bereichRaten(`${v.zielordner || ""} ${v.dateiname || d.name} ${v.absender || ""}`, l)); });
  $("#pform").addEventListener("submit", async (e) => {
    e.preventDefault();
    const todo = $("#p-hat").checked;
    const ein = {
      dateiname: sichererName($("#p-name").value, d.name), zielordner: pfadSauber($("#p-ordner").value), zweitordner: pfadSauber($("#p-zweit").value),
      todo: todo ? { text: $("#p-text").value.trim(), frist: $("#p-frist").value, bereich: $("#p-bereich")?.value || "" } : null,
    };
    if (todo && erg.aktiv()) { const r = erg.lesen(); if (!r) return; ein.todo = { text: r.titel, frist: r.faellig, bereich: r.bereich, ergaenzt: r }; }
    if (!ein.zielordner) { $("#p-ordner").focus(); status("Bitte einen Ordner angeben.", true); return; }
    if (ein.zweitordner && gleicherOrdner(ein.zweitordner, ein.zielordner)) { $("#p-zweit").focus(); status("Der zweite Ordner ist derselbe wie der erste.", true); return; }
    if (todo && !ein.todo.text) { $("#p-text").focus(); status("Bitte eintragen, was zu tun ist.", true); return; }
    try { ein.euer = euer.lesen(); } catch (err) { status(err.message, true); return; }
    ein.beleg = v.beleg ? belegBestaetigt(ein.euer, form, beruehrt) : null;
    const knopf = $("#p-ok"); knopf.disabled = true;
    try {
      if (!(await MERK.feldStimmt($("#p-ordner"), $("#p-zweit")))) { knopf.disabled = false; return; }
      await uebernehmen(d, v, ein, aktionenGewaehlt(dlg));
      await schliessen(dlg); d._ansicht?.close();
    } catch (err) { fehler(err); knopf.disabled = false; }
  });
}

// Abweichungen vom Vorschlag festhalten: daraus lernt Claude beim nächsten Mal
function abweichungen(v, ein) {
  const a = {};
  if ((v.dateiname || "") !== ein.dateiname) a.dateiname = [v.dateiname || "", ein.dateiname];
  if (!gleicherOrdner(v.zielordner, ein.zielordner)) a.zielordner = [v.zielordner || "", ein.zielordner];
  if (!gleicherOrdner(v.zweitordner, ein.zweitordner)) a.zweitordner = [v.zweitordner || "", ein.zweitordner || ""];
  if (!!v.todo !== !!ein.todo) a.todo = [!!v.todo, !!ein.todo];
  else if (v.todo && ein.todo && !ein.todo.ergaenzt && (v.todo.text !== ein.todo.text || (v.todo.frist || "") !== ein.todo.frist)) a.todoText = [v.todo, ein.todo];
  return Object.keys(a).length ? a : undefined;
}

async function uebernehmen(d, v, ein, nrs = []) {
  const test = testmodus();
  // Seit der Bündelung: immer ablegen; ein To-Do wird Aufgabe im Kalender mit Verweis auf die Datei
  const zielPfad = ein.zielordner;
  // Erst alle Ordner prüfen, dann handeln – auch im Test
  const zielId = await OD.ordnerId(zielPfad);
  const zweitId = ein.zweitordner ? await OD.ordnerId(ein.zweitordner) : null;
  let kopieFehler = null, originalFehler = null;
  if (!test) {
    await OD.verschieben(d.id, zielId, ein.dateiname);
    originalFehler = await originaleMitnehmen(d.name, zielPfad, ein.dateiname);
    if (zweitId) { try { await OD.kopieren(d.id, zweitId, ein.dateiname, ein.zweitordner); } catch (e) { kopieFehler = e; } }
  }
  const erg = await aktionenAusfuehren(v, nrs, test);
  let aufgabeFehler = null;
  if (ein.todo && !test) {
    const bezug = { art: "datei", id: d.id, name: ein.dateiname, ordner: ein.zielordner };
    try { await (ein.todo.ergaenzt ? kalenderErgaenzen("Büro", ein.todo.ergaenzt, [bezug]) : kalenderAufgabe(ein.todo.text, ein.todo.frist, ein.todo.bereich, bezug, v.zusammenfassung)); } catch (e) { aufgabeFehler = e; }
  }
  await statusAendern((s) => {
    s.protokoll.push({ zeit: new Date().toISOString(), id: d.id, von: d.name, nach: ein.dateiname, absender: v?.absender || undefined, ordner: zielPfad, zweitordner: ein.zweitordner && !kopieFehler ? ein.zweitordner : undefined, todo: !!ein.todo, kalender: ein.todo && !aufgabeFehler && !test ? true : undefined, ergaenzt: ein.todo?.ergaenzt && !aufgabeFehler && !test ? true : undefined, test, wer: konto()?.name || "", geaendert: abweichungen(v, ein), berichtigt: (v?.dateiname || "") !== ein.dateiname ? !!v?.namePasst : undefined, aktionen: erg.length ? erg : undefined });
    if (s.protokoll.length > 500) s.protokoll = s.protokoll.slice(-500);
    if (ein.beleg && !test) try { BELEGWISSEN.lernen(s, v.beleg, ein.beleg); } catch (e) { console.warn("Lieferantenwissen", e); }   // Lernen darf das Ablegen nie stören
  });
  // C260: Was eben gelernt wurde, gilt sofort für die übrigen Scans dieses Absenders
  if (!test && v?.absender) (S.regelAlt ||= new Set()).add(v.absender);
  const aFehler = aktionenMeldung(erg);
  const buchung = ein.euer && !test ? await euerNachAblage(ein.euer, `${EUER.business(zielPfad) || !ein.zweitordner ? zielPfad : ein.zweitordner}/${ein.dateiname}`) : null;
  if (buchung?.fehler) status(buchung.fehler, true);
  else if (aufgabeFehler) status("Abgelegt, aber die Aufgabe kam nicht in den Kalender: " + (aufgabeFehler.message || aufgabeFehler), true);
  else if (kopieFehler) fehler(kopieFehler);
  else if (originalFehler) status(`Abgelegt, aber das Originalfoto liegt noch in „${CFG.eingang}/Original“: ` + (originalFehler.message || originalFehler), true);
  else if (aFehler) status("Abgelegt. " + aFehler, true);
  else status(test ? "Test: nichts verschoben" : buchung ? `Abgelegt, ${buchung.text}` : ein.todo ? (ein.todo.ergaenzt ? "Abgelegt, Aufgabe wird ergänzt" : "Abgelegt, Aufgabe im Kalender") : erg.length ? "Abgelegt und erledigt" : zweitId ? "Abgelegt, Kopie angelegt" : "Abgelegt");
  await neuLaden();
}

// Alte To-Dos: Aufgabe steht im Kalender, hier nur noch die Datei ablegen
function todoBlatt(d) {
  const t = todoDaten(d), v = vorschlagFuer(d);
  const html = blattHtml("Ablegen", `
    ${ANZEIGE.vorschauHtml("t-vorschaubild", d.name)}
    ${t.zusammenfassung ? `<p class="vorschau">${esc(t.zusammenfassung)}</p>` : ""}
    ${t.text ? `<p class="vorschau">Aufgabe im Kalender: ${esc(t.text)}</p>` : ""}
    <input type="hidden" id="t-text" value="${esc(t.text || "")}"><input type="hidden" id="t-frist" value="${esc(t.frist || "")}">
    ${aktionenHtml(v, d)}
    <div class="gruppen-titel">Ablage</div>
    <div class="feldgruppe">
      ${feldText("t-name", "Dateiname", t.dateiname || d.name)}
      ${feldText("t-ordner", "Ordner", t.zielordner || "", 'list="ordnerliste" placeholder="Ordner wählen oder eingeben"')}
      ${feldText("t-zweit", "Zusätzlich als Kopie in (optional)", t.zweitordner || "", 'list="ordnerliste" placeholder="leer lassen = nur ein Ort"')}
    </div>${ordnerDatalist()}`,
    `<button type="button" class="knopf" data-zu>Abbrechen</button><button type="submit" class="knopf primaer">${testmodus() ? "Test: " : ""}Ablegen</button>`, "tform");
  const dlg = blattOeffnen(html);
  ANZEIGE.vorschau($("#t-vorschaubild", dlg), scanQuelle(d));
  const werte = () => ({ text: $("#t-text").value.trim(), frist: $("#t-frist").value, dateiname: sichererName($("#t-name").value, d.name), zielordner: pfadSauber($("#t-ordner").value), zweitordner: pfadSauber($("#t-zweit").value) });
  $("#tform").addEventListener("submit", async (e) => {
    e.preventDefault();
    const w = werte();
    if (!w.zielordner) { $("#t-ordner").focus(); status("Bitte einen Ordner für die Ablage angeben.", true); return; }
    if (w.zweitordner && gleicherOrdner(w.zweitordner, w.zielordner)) { $("#t-zweit").focus(); status("Der zweite Ordner ist derselbe wie der erste.", true); return; }
    if (!(await MERK.feldStimmt($("#t-ordner"), $("#t-zweit")))) return;
    const test = testmodus();
    const nrs = aktionenGewaehlt(dlg);
    const aText = nrs.length ? ` Außerdem: ${nrs.map((nr) => AKTIONEN[aktionen(v)[nr].art].titel(aktionen(v)[nr])).join(", ")}.` : "";
    if (!(await frage("Ablegen?", `„${w.dateiname}“ wird nach „${w.zielordner}“ verschoben${w.zweitordner ? `, eine Kopie kommt nach „${w.zweitordner}“` : ""}.${aText}${test ? " Testmodus: Es wird nichts verändert." : ""}`, { ja: test ? "Test ausführen" : "Ablegen" }))) return;
    try {
      const zielId = await OD.ordnerId(w.zielordner);
      const zweitId = w.zweitordner ? await OD.ordnerId(w.zweitordner) : null;
      let kopieFehler = null;
      if (!test) {
        await OD.verschieben(d.id, zielId, w.dateiname);
        if (zweitId) { try { await OD.kopieren(d.id, zweitId, w.dateiname, w.zweitordner); } catch (e) { kopieFehler = e; } }
      }
      const erg = await aktionenAusfuehren(v, nrs, test);
      await statusAendern((s) => {
        if (!test) delete s.todos[d.id];
        s.protokoll.push({ zeit: new Date().toISOString(), id: d.id, von: d.name, nach: w.dateiname, absender: v?.absender || undefined, ordner: w.zielordner, zweitordner: w.zweitordner && !kopieFehler ? w.zweitordner : undefined, todo: false, erledigt: true, aufgabe: w.text, test, wer: konto()?.name || "", aktionen: erg.length ? erg : undefined });
      });
      dlg.close();
      const aFehler = aktionenMeldung(erg);
      if (kopieFehler) fehler(kopieFehler); else if (aFehler) status("Abgelegt. " + aFehler, true); else status(test ? "Test: nichts verändert" : "Abgelegt");
      await neuLaden();
    } catch (err) { fehler(err); }
  });
}

/* ---------- Bedienung ---------- */
async function hochladen(dateien) {
  dateien = [...dateien].filter((f) => f.size > 0);
  if (!dateien.length) { status("Keine Datei erkannt. E-Mails bitte erst als Datei speichern (siehe Mehr).", true); return; }
  let ok = 0;
  for (const [i, f] of dateien.entries()) {
    try {
      await OD.hochladen(CFG.eingang, f, (anteil) => status(`Hochladen ${i + 1}/${dateien.length}: ${f.name} ${Math.round(anteil * 100)} %`));
      ok++;
    } catch (e) { fehler(e); }
  }
  if (ok) { status(`${ok} Datei${ok === 1 ? "" : "en"} hochgeladen`); await neuLaden(); }
}
// Ziehen und Ablegen: auf dem Feld und überall im Fenster
addEventListener("dragover", (e) => { if (!S.status) return; e.preventDefault(); $("#ablage")?.classList.add("ueber"); });
addEventListener("dragleave", (e) => { if (!e.relatedTarget) $("#ablage")?.classList.remove("ueber"); });
addEventListener("drop", (e) => {
  if (!S.status) return;
  e.preventDefault(); $("#ablage")?.classList.remove("ueber");
  if (!zeigtPost() || postOrdner() !== "eingang") location.hash = "#eingang";
  hochladen(e.dataTransfer?.files || []);
});

async function mailsUebernehmen(mails, ordnerId) {
  let n = 0;
  for (const [i, m] of mails.entries()) {
    status(`E-Mail ${i + 1}/${mails.length}: ${m.subject || "(ohne Betreff)"}`);
    n += (await OUTLOOK.uebernehmen(m, ordnerId)).length;
  }
  status(`${mails.length} E-Mail${mails.length === 1 ? "" : "s"} übernommen, ${n} Datei${n === 1 ? "" : "en"} im Eingang`);
  await neuLaden();
}
const mailDatum = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" }) + " " + d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }); };
async function ausOutlookHolen(knopf) {
  const beschriftung = knopf.innerHTML;
  knopf.disabled = true; knopf.textContent = "Outlook wird gelesen …";
  try {
    // 1. was im Ordner „Scan-Eingang“ liegt, kommt wie bisher automatisch
    const { ordnerId, mails } = await OUTLOOK.mails();
    if (mails.length) await mailsUebernehmen(mails, ordnerId);
    // 2. Posteingang zur Auswahl
    const liste = await OUTLOOK.posteingang();
    if (!liste.length) { status("Der Posteingang ist leer."); return; }
    const schon = (m) => (m.categories || []).includes(CFG.outlookKategorie);
    const zeilen = liste.map((m, i) => `<label class="mail-zeile${schon(m) ? " schon" : ""}">
        <input type="checkbox" name="m" value="${i}">
        <span class="e-text">${esc(m.subject || "(ohne Betreff)")}
          <span class="e-sub">${esc(m.from?.emailAddress?.name || m.from?.emailAddress?.address || "")} · ${esc(mailDatum(m.receivedDateTime))}${m.hasAttachments ? " · mit Anhang" : ""}${schon(m) ? " · schon übernommen" : ""}</span></span>
      </label>`).join("");
    const dlg = blattOeffnen(blattHtml("Aus dem Posteingang",
      `<p class="mail-hinweis">Antippen, was in den Eingang soll. Anhänge kommen als einzelne Dateien, E-Mails ohne Anhang als .eml. Die E-Mail bleibt im Posteingang und erhält die Kategorie „${esc(CFG.outlookKategorie)}“.</p>
       <div class="feldgruppe">${zeilen}</div>`,
      `<button type="button" class="knopf" data-zu>Abbrechen</button><button type="submit" class="knopf primaer" id="mw-ok">Übernehmen</button>`, "mwform"));
    const gewaehlt = () => $$("input[name=m]:checked", dlg).map((x) => liste[+x.value]);
    dlg.addEventListener("change", () => { const n = gewaehlt().length; $("#mw-ok").textContent = n ? `${n} übernehmen` : "Übernehmen"; });
    $("#mwform").addEventListener("submit", async (e) => {
      e.preventDefault(); const wahl = gewaehlt(); if (!wahl.length) { status("Bitte mindestens eine E-Mail anhaken.", true); return; } dlg.close();
      try { await mailsUebernehmen(wahl, null); } catch (err) { fehler(err); }
    });
  } catch (e) {
    if (/403|Access|denied/i.test(e.message)) fehler(new Error("Kein Zugriff auf Outlook. Bitte unter Mehr › „Neu anmelden“ den Zugriff auf E-Mails bestätigen."));
    else fehler(e);
  } finally { knopf.disabled = false; knopf.innerHTML = beschriftung; }
}

/* ---------- Post: Posteingang lesen, antworten, weitergeben ---------- */
let postLaedt = false;
// Abgleich mit Outlook (C116): beim Öffnen, beim Zurückkehren in die App, bei Netz und jede Minute,
// solange „Post“ sichtbar ist. Still = im Hintergrund, Liste nur neu zeichnen, wenn sich etwas geändert hat
// (Suche, Filter und Scrollstand bleiben). Kein Abruf, wenn die App nicht sichtbar ist.
const POST_TAKT = 60 * 1000;
const postSpur = (l) => (l || []).map((m) => [m.id, m.isRead ? 1 : 0, (m.categories || []).join(","), m.flag?.flagStatus || "", m.antwort ? 1 : 0, m.subject || ""].join("|")).join("\n");
async function postLaden(still = false) {
  if (postLaedt) return;
  postLaedt = true;
  const ordner = postOrdner();
  let neu = null, fehlgeschlagen = false;
  try {
    if (ordner === "gesendet") {
      neu = await OUTLOOK.gesendet();
      // Bei markierten Mails nachsehen, ob schon eine Antwort kam
      await Promise.all(neu.filter((m) => m.flag?.flagStatus === "flagged").map(async (m) => { try { m.antwort = await OUTLOOK.antwortDa(m); } catch {} }));
    } else if (ordner === "entwuerfe") neu = await OUTLOOK.entwuerfe();
    else neu = await OUTLOOK.posteingang();
  }
  catch (e) {
    fehlgeschlagen = true;
    if (!still) S.postFehler = true;   // nicht endlos neu versuchen; „Neu laden“, Bereichswechsel und der Minutentakt setzen zurück
    if (!still) { S.post = null; if (/403|Access|denied/i.test(e.message)) fehler(new Error("Kein Zugriff auf Outlook. Bitte unter Mehr › „Neu anmelden“ tippen.")); else fehler(e); }
  }
  finally {
    postLaedt = false;
    if (!fehlgeschlagen && ordner === postOrdner()) {
      const geaendert = !S.post || postSpur(S.post) !== postSpur(neu);
      S.post = neu; S.postVon = ordner; S.postStand = Date.now(); S.postFehler = false;
      if (zeigtPost()) { if (!still || geaendert) postNeuZeichnen(); else postStandZeigen(); }
      if (ordner === "eingang") LERNEN.nachschlagen(neu).then((da) => { if (da && zeigtPost() && postOrdner() === "eingang" && !blattOffen()) postNeuZeichnen(); });   // C155
    } else if (zeigtPost() && (!still || !S.post)) postNeuZeichnen();
    auftragAusfuehren();
  }
}
// Neu zeichnen, ohne dass Suche, Filter oder Scrollstand verloren gehen
function postNeuZeichnen() {
  const q = $("#post-suche")?.value || "", f = $("[data-post-filter][aria-pressed=true]")?.dataset.postFilter, y = scrollY;
  render();
  const feld = $("#post-suche");
  if (f) $(`[data-post-filter="${f}"]`)?.click();
  if (feld && q) { feld.value = q; feld.dispatchEvent(new Event("input")); }
  scrollTo(0, y);
}
function postStandZeigen() {
  const el = $("#post-stand"); if (el && S.postStand) el.textContent = "Abgeglichen mit Outlook um " + new Date(S.postStand).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
}
function postAbgleich() {
  if (document.hidden || !S.status || !zeigtPost() || blattOffen() || navigator.onLine === false) return;
  postLaden(!!S.post || !!S.postFehler);
}
setInterval(postAbgleich, POST_TAKT);
// Sprachbefehl (C60): „Post von Stadtwerke erledigt“ → passende E-Mail archivieren, nur nach Rückfrage.
// Mehrere Treffer: Liste gefiltert zeigen, der Mensch wählt.
function auftragAusfuehren() {
  let a = null;
  try { a = JSON.parse(sessionStorage.getItem("rb.auftrag") || "null"); } catch { a = null; }
  if (!a || a.modul !== "buero" || Date.now() - (a.zeit || 0) > 10 * 60e3) return;
  if (a.art === "vertrag") return vertragAuftrag(a);
  if (einFilter() === "scan") { LS.set("einFilter", "alle"); if (zeigtPost()) render(); }   // sonst wären die Mails ausgeblendet
  if (!zeigtPost() || postOrdner() !== "eingang") { LS.set("postOrdner", "eingang"); if (location.hash !== "#post") location.hash = "#post"; else { S.post = null; render(); } return; }
  if (!S.post) return;   // wird nach dem Laden erneut aufgerufen
  sessionStorage.removeItem("rb.auftrag");
  const q = String(a.suche || "").toLowerCase().split(/\s+/).filter((w) => w.length > 2);
  const treffer = S.post.filter((m) => { const t = `${m.from?.emailAddress?.name || ""} ${m.from?.emailAddress?.address || ""} ${m.subject || ""}`.toLowerCase(); return q.length && q.every((w) => t.includes(w)); });
  if (!treffer.length) { status(`Keine E-Mail zu „${a.suche}“ im Posteingang.`, true); return; }
  if (treffer.length > 1) {
    const feld = $("#post-suche"); if (feld) { feld.value = a.suche; feld.dispatchEvent(new Event("input")); }
    status(`${treffer.length} E-Mails passen zu „${a.suche}“ – bitte die richtige öffnen und archivieren.`);
    return;
  }
  const m = treffer[0], von = m.from?.emailAddress?.name || m.from?.emailAddress?.address || "";
  frage("E-Mail archivieren?", `„${m.subject || "(ohne Betreff)"}“ von ${von} kommt ins Archiv (in Outlook jederzeit wieder auffindbar).`, { ja: "Archivieren" }).then(async (ja) => {
    if (!ja) return;
    try { await OUTLOOK.archivieren(m.id); S.post = S.post.filter((x) => x.id !== m.id); render(); status("Archiviert"); } catch (e) { fehler(e); }
  });
}
document.addEventListener("rb-auftrag", () => setTimeout(auftragAusfuehren, 50));
const postOrdner = () => LS.get("postOrdner", "eingang");
const zeigtPost = () => aktuellerBereich() === "post";
const postStandText = () => (S.postStand && S.post ? `Abgeglichen mit Outlook um ${new Date(S.postStand).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}` : "");
// Post-Darstellung: Initialen-Kreis, kurzes Datum, Tagesgruppen
const initialen = (name, adresse) => { const t = String(name || adresse || "?").replace(/["'(<].*$/, "").trim().split(/[\s.@_-]+/).filter(Boolean); return ((t[0]?.[0] || "?") + (t.length > 1 ? t[t.length - 1][0] : "")).toUpperCase(); };
const farbton = (s) => { let h = 0; for (const c of String(s || "")) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
const avatar = (name, adresse, gross) => `<span class="post-avatar${gross ? " gross" : ""}" style="--ton:${farbton(adresse || name)}" aria-hidden="true">${esc(initialen(name, adresse))}</span>`;
const tagAb = (iso) => { const d = new Date(iso); if (isNaN(d)) return null; const h = new Date(); h.setHours(0, 0, 0, 0); const t = new Date(d); t.setHours(0, 0, 0, 0); return Math.round((h - t) / 864e5); };
// Immer Wochentag und Datum, heute zusätzlich die Uhrzeit (C159)
function kurzDatum(iso) {
  const d = new Date(iso), n = tagAb(iso); if (n === null) return "";
  const tag = `${d.toLocaleDateString("de-DE", { weekday: "short" }).replace(".", "")} ${d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", ...(n > 300 ? { year: "2-digit" } : {}) })}`;
  return n <= 0 ? `${tag} ${d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}` : tag;
}
const tagGruppe = (iso) => { const n = tagAb(iso); return n === null ? "Älter" : n <= 0 ? "Heute" : n === 1 ? "Gestern" : n < 7 ? "Diese Woche" : n < 31 ? "Dieser Monat" : "Älter"; };
function postListe(mails, datumFeld, zeile) {
  let letzte = "", html = "";
  for (const m of mails) { const g = tagGruppe(m[datumFeld]); if (g !== letzte) { html += `<li class="post-gruppe" aria-hidden="true">${g}</li>`; letzte = g; } html += zeile(m); }
  return `<ul class="liste post-liste">${html}</ul>`;
}
const postFilterHtml = (ungelesen) => `<div class="segment post-filter" role="group" aria-label="Mails filtern">${[["alle", "Alle"], ["ungelesen", `Ungelesen${ungelesen ? ` ${ungelesen}` : ""}`], ["anhang", "Mit Anhang"]].map(([w, t], i) => `<button type="button" data-post-filter="${w}" aria-pressed="${i === 0}">${t}</button>`).join("")}</div>`;
const postSegment = () => `<div class="segment" role="group" aria-label="Ordner" style="margin-bottom:10px">${[["eingang", "Eingang"], ["entwuerfe", "Entwürfe"], ["gesendet", "Gesendet"]].map(([w, t]) => `<button type="button" data-post-ordner="${w}" aria-pressed="${postOrdner() === w}">${t}</button>`).join("")}</div>`;
const plusTageIso = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const empfaenger = (m) => (m.toRecipients || []).map((r) => r.emailAddress?.name || r.emailAddress?.address).filter(Boolean).join(", ");
function nachhakStatus(m) {
  const f = m.flag || {};
  if (f.flagStatus === "complete") return "erledigt";
  if (f.flagStatus !== "flagged") return "";
  const bis = String(f.dueDateTime?.dateTime || "").slice(0, 10);
  if (m.antwort) return "Antwort da";
  return bis ? `nachhaken ${bis.slice(8, 10)}.${bis.slice(5, 7)}.` : "nachhaken";
}
function viewGesendet() {
  if (!S.post) return postSegment() + `<div class="karte"><p class="leer">Gesendete E-Mails werden gelesen …</p></div>`;
  const offen = S.post.filter((m) => m.flag?.flagStatus === "flagged");
  const zeile = (m) => { const st = nachhakStatus(m), an = m.toRecipients?.[0]?.emailAddress || {}; return `<li data-such="${esc(`${empfaenger(m)} ${m.subject || ""}`.toLowerCase())}"><button class="zeile post-zeile" data-gesendet="${esc(m.id)}">${avatar(an.name, an.address)}<span class="zeile-haupt">
      <span class="post-z1"><span class="zeile-titel">${esc(empfaenger(m) || "(ohne Empfänger)")}</span><span class="post-zeit">${esc(kurzDatum(m.sentDateTime))}</span></span>
      <span class="post-betreff">${esc(m.subject || "(ohne Betreff)")}</span>
      ${st ? `<span class="post-marken"><span class="post-marke${m.antwort ? " gut" : ""}">${esc(st)}</span></span>` : ""}</span></button></li>`; };
  return postSegment() + (offen.length ? `<div class="karte"><div class="karte-kopf"><h2>Warte auf Antwort</h2><span class="neben">${offen.length}</span></div><ul class="liste post-liste">${offen.map(zeile).join("")}</ul></div>` : "") +
    `<div class="karte"><div class="karte-kopf"><h2>Gesendet</h2><span class="neben">${S.post.length}</span></div>
    ${S.post.length ? postListe(S.post, "sentDateTime", zeile) : `<p class="leer">Keine gesendeten E-Mails.</p>`}
    <p class="hinweis">Auch in Outlook gesendete E-Mails erscheinen hier. Nachhaken setzt die Outlook-Kennzeichnung und legt eine Aufgabe im Kalender an – statt BCC an sich selbst.</p>
    <p class="hinweis" id="post-stand" style="margin:8px 0 0">${S.postStand ? `Abgeglichen mit Outlook um ${new Date(S.postStand).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}` : ""}</p>${S.post.gekuerzt ? `<p class="hinweis">Es werden die neuesten ${S.post.length} E-Mails gezeigt, ältere nur in Outlook.</p>` : ""}
    <button type="button" class="knopf" id="post-neu" style="margin-top:8px">Neu laden</button></div>`;
}
// Alle Aufgaben laufen im Kalender zusammen: Vorschlag „sofort“ – der Kalender übernimmt ihn beim nächsten Öffnen ohne Rückfrage
async function kalenderSchreiben(von, eintrag) {
  const vs = { format: "rueb-vorschlag", version: 1, sammlung: "eintraege", von, titel: eintrag.titel, sofort: true, eintraege: [{ mitHaken: true, ...eintrag }] };
  await OD.ordnerSicher?.(CFG.kalenderEingang);
  await graph(`${pfadUrl(`${CFG.kalenderEingang}/${new Date().toISOString().replace(/[:.]/g, "-")}.json`)}:/content`, { method: "PUT", body: JSON.stringify(vs), headers: { "Content-Type": "application/json" } });
}
/* C204: Bestehende Aufgabe ergänzen. Gelesen wird die Kalender-Datei nur; die Ergänzung geht wie jede Aufgabe über den Eingang.
   Eigenes Format (ergaenzen.js), damit eine ältere Kalender-Fassung daraus keine neue Aufgabe macht. */
async function offeneAufgaben() {
  const j = await OD.jsonLesen(CFG.kalenderDatei);
  if (!Array.isArray(j?.daten?.aufgaben)) throw new Error("Kalender-Datei nicht gefunden");
  return j.daten.aufgaben.filter((a) => a && a.id && a.titel && !a.erledigt);
}
async function kalenderErgaenzen(von, r, unterlagen, zusatz = "") {
  const e = ERGAENZEN.eintrag(r, { text: [r.text, zusatz].filter(Boolean).join("\n"), unterlagen });
  await OD.ordnerSicher?.(CFG.kalenderEingang);
  await graph(`${pfadUrl(`${CFG.kalenderEingang}/${new Date().toISOString().replace(/[:.]/g, "-")} ${e.kennung.slice(0, 6)}.json`)}:/content`, { method: "PUT", body: JSON.stringify(ERGAENZEN.datei(von, [e])), headers: { "Content-Type": "application/json" } });
}
// Bereich im Kalender aus dem obersten Ablageordner
function kalenderAufgabe(text, frist, bereich, bezug, notiz) {
  return kalenderSchreiben("Büro", { titel: String(text).slice(0, 140), datum: frist || "", bereich: bereich || "", notiz: notiz || "", bezug });
}
// Nachhaken: nur Link zur gesendeten E-Mail in Outlook (sie bleibt dort in „Gesendet“)
const mailBezug = (m) => ({ art: "mail", url: m.webLink || "", titel: m.subject || "E-Mail" });
// Nachhaken: Kennzeichnung in Outlook + Aufgabe im Kalender (sofort übernommen)
async function nachhakAufgabe(m, datum, an, bezug = mailBezug(m), ergaenzt = null) {
  if (ergaenzt) return kalenderErgaenzen("Post", ergaenzt, [bezug]);
  await kalenderSchreiben("Post", { titel: `Nachhaken: ${m.subject || "E-Mail"}${an ? ` (${an})` : ""}`.slice(0, 140), datum, notiz: `Gesendet ${mailDatum(m.sentDateTime || m.receivedDateTime)}`, ...(bezug ? { bezug } : {}) });
}
/* ---------- C128 Grundsatz: Vor jedem Senden wird entschieden, ob eine Aufgabe abgelegt wird ----------
   Nichts ist vorgewählt; ohne Wahl wird nicht gesendet. Gilt für Antworten und Entwürfe. */
const AUFGABE_WAHL = [["3", "3 Tage"], ["7", "1 Woche"], ["14", "2 Wochen"], ["datum", "Datum"], ["keine", "Keine"]];
const aufgabeWahlHtml = () => `<div class="aw" id="aw"><span class="aw-frage">Aufgabe ablegen? <small>vor dem Senden wählen</small></span>
  <div class="segment aw-seg" role="group" aria-label="Aufgabe ablegen">${AUFGABE_WAHL.map(([w, t]) => `<button type="button" data-aw="${w}" aria-pressed="false">${t}</button>`).join("")}</div>
  <input type="date" id="aw-datum" class="aw-datum" aria-label="Aufgabe fällig am" hidden>
  <div id="aw-art" class="feldgruppe" hidden></div></div>`;
// C204: Mit Frist lässt sich statt einer neuen auch eine bestehende Aufgabe ergänzen; die Frist ist dann ihr neues Datum
function aufgabeWahlBinden(dlg, { betreff = "", an = "" } = {}) {
  let erg = null;   // entsteht erst mit der Frist: vorher ist im Fenster nichts vorgewählt (C128)
  const anlegen = () => { const el = $("#aw-art", dlg); el.innerHTML = ERGAENZEN.schalterHtml() + ERGAENZEN.feldHtml(); return ERGAENZEN.binden(el, { laden: offeneAufgaben, suche: () => ({ stark: `${betreff} ${an}` }), text: () => `Gesendet an ${an || "–"}: ${betreff || "E-Mail"}` }); };
  const folgen = () => { const w = aufgabeWahl(dlg), mit = !!w && w !== "keine"; $("#aw-art", dlg).hidden = !mit; if (mit) (erg ||= anlegen()).setzeDatum(w); };
  $("#aw-datum", dlg).addEventListener("change", folgen);
  $$("[data-aw]", dlg).forEach((b) => b.addEventListener("click", () => {
    $$("[data-aw]", dlg).forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    const d = $("#aw-datum", dlg); d.hidden = b.dataset.aw !== "datum";
    if (!d.hidden && !d.value) d.value = plusTageIso(7);
    $("#aw", dlg).classList.remove("fehlt"); folgen();
  }));
  return () => (erg?.aktiv() ? erg : null);
}
// null = noch nicht gewählt · "keine" · sonst Fälligkeit "JJJJ-MM-TT"
function aufgabeWahl(dlg) {
  const w = $("[data-aw][aria-pressed=true]", dlg)?.dataset.aw;
  if (!w) return null;
  if (w === "keine") return "keine";
  if (w === "datum") return $("#aw-datum", dlg).value || null;
  return plusTageIso(+w);
}
function aufgabeFehlt(dlg) {
  const el = $("#aw", dlg); el.classList.add("fehlt"); el.scrollIntoView({ block: "nearest" });
  status("Bitte zuerst wählen: Aufgabe ablegen oder „Keine“.", true);
}
const datumKurz = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;
/* C129: Beim Senden ebenso Pflichtwahl „In OneDrive ablegen?“ – Ordner vorgeschlagen (wie bei der Ablage), immer bestätigt */
// Dateiname ist Pflicht: Vorschlag aus dem Betreff, muss abgehakt oder selbst geändert werden
const ablageWahlHtml = (v, betreff) => `<div class="aw" id="ab"><span class="aw-frage">In OneDrive ablegen? <small>vor dem Senden wählen</small></span>
  <div class="segment aw-seg" role="group" aria-label="In OneDrive ablegen">${[["ja", "Ablegen"], ["nein", "Nicht ablegen"]].map(([w, t]) => `<button type="button" data-ab="${w}" aria-pressed="false">${t}</button>`).join("")}</div>
  <div id="ab-feld" hidden>${feldText("ab-ordner", "Ordner", v.pfad || "", 'list="ordnerliste" placeholder="Ordner wählen oder eingeben"')}${v.pfad ? `<p class="hinweis aw-hinweis">Vorschlag ${esc(v.grund)} – bitte prüfen</p>` : ""}
    ${feldText("ab-name", "Dateiname der E-Mail", emlNameFuer(betreff), 'enterkeyhint="done"')}
    <label class="post-alle" id="ab-name-zeile"><input type="checkbox" id="ab-name-ok"> Dateiname geprüft und richtig</label></div></div>`;
function ablageWahlBinden(dlg) {
  // Selbst geänderter Name gilt als bestätigt; das Feld zeigt danach genau den Namen, der gespeichert wird
  const name = $("#ab-name", dlg), ok = $("#ab-name-ok", dlg);
  name.addEventListener("input", () => { ok.checked = false; });
  name.addEventListener("change", () => { name.value = emlNameSauber(name.value); ok.checked = !!name.value; if (ok.checked) $("#ab", dlg).classList.remove("fehlt"); });
  ok.addEventListener("change", () => { if (ok.checked) $("#ab", dlg).classList.remove("fehlt"); });
  $$("[data-ab]", dlg).forEach((b) => b.addEventListener("click", () => {
    $$("[data-ab]", dlg).forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    $("#ab-feld", dlg).hidden = b.dataset.ab !== "ja";
    $("#ab", dlg).classList.remove("fehlt");
  }));
}
// null = nicht gewählt (oder kein Ordner) · "" = nicht ablegen · sonst Ordnerpfad
function ablageWahl(dlg) {
  const w = $("[data-ab][aria-pressed=true]", dlg)?.dataset.ab;
  if (!w) return null;
  if (w === "nein") return "";
  return pfadSauber($("#ab-ordner", dlg).value || "") || null;
}
// Bestätigter Dateiname der E-Mail · "" = leer oder noch nicht bestätigt
const ablageName = (dlg) => $("#ab-name-ok", dlg).checked ? emlNameSauber($("#ab-name", dlg).value) : "";
function ablageNameFehlt(dlg) {
  const el = $("#ab", dlg), name = $("#ab-name", dlg), leer = !emlNameSauber(name.value); el.classList.add("fehlt");
  $("#ab-name-zeile", dlg).scrollIntoView({ block: "nearest" });
  status(leer ? "Bitte einen Dateinamen für die E-Mail eingeben." : "Bitte den Dateinamen der E-Mail bestätigen oder ändern.", true);
  if (leer) name.focus();
}
function ablageFehlt(dlg) {
  const el = $("#ab", dlg); el.classList.add("fehlt"); el.scrollIntoView({ block: "nearest" });
  const ja = $("[data-ab=ja][aria-pressed=true]", dlg);
  status(ja ? "Bitte den Ordner für die Ablage angeben." : "Bitte zuerst wählen: in OneDrive ablegen oder nicht.", true);
  if (ja) $("#ab-ordner", dlg).focus();
}
/* C131: Beim Antworten Pflichtwahl „Anhänge der Original-Mail mitschicken?“ – Outlook lässt sie beim Antworten weg.
   Nichts vorgewählt; bei „Mitschicken“ sind alle angehakt und einzeln abwählbar. */
const anhangWahlHtml = (liste) => `<div class="aw" id="an"><span class="aw-frage">Anhänge der Original-Mail mitschicken? <small>${liste.length} ${liste.length === 1 ? "Anhang" : "Anhänge"} · vor dem Senden wählen</small></span>
  <div class="segment aw-seg" role="group" aria-label="Anhänge mitschicken">${[["ja", "Mitschicken"], ["nein", "Nicht mitschicken"]].map(([w, t]) => `<button type="button" data-an="${w}" aria-pressed="false">${t}</button>`).join("")}</div>
  <div id="an-liste" class="an-liste" hidden>${liste.map((a, i) => `<label class="an-zeile"><input type="checkbox" data-an-i="${i}" checked> <span>${esc(a.name)}</span> <small>${groesseText(a.size)}</small></label>`).join("")}</div></div>`;
function anhangWahlBinden(dlg) {
  $$("[data-an]", dlg).forEach((b) => b.addEventListener("click", () => {
    $$("[data-an]", dlg).forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    $("#an-liste", dlg).hidden = b.dataset.an !== "ja";
    $("#an", dlg).classList.remove("fehlt");
  }));
}
// null = nicht gewählt (oder „Mitschicken“ ohne Haken) · [] = nicht mitschicken · sonst die gewählten Anhänge
function anhangWahl(dlg, liste) {
  const w = $("[data-an][aria-pressed=true]", dlg)?.dataset.an;
  if (!w) return null;
  if (w === "nein") return [];
  const gew = $$("[data-an-i]", dlg).filter((x) => x.checked).map((x) => liste[+x.dataset.anI]);
  return gew.length ? gew : null;
}
function anhangFehlt(dlg) {
  const el = $("#an", dlg); el.classList.add("fehlt"); el.scrollIntoView({ block: "nearest" });
  status($("[data-an=ja][aria-pressed=true]", dlg) ? "Bitte mindestens einen Anhang anhaken oder „Nicht mitschicken“ wählen." : "Bitte zuerst wählen: Anhänge mitschicken oder nicht.", true);
}
async function ordnerDa(pfad) { let e = null; try { e = await OD.element(pfad); } catch { e = null; } return !!(e && e.folder); }
const emlNameFuer = (betreff) => sichererName(`${plusTageIso(0)} ${betreff || "E-Mail"}`.slice(0, 120), "x.eml").replace(/(\.[a-z0-9]{1,5})?$/i, ".eml");
// Eingegebener Name: nur unerlaubte Zeichen weg, Endung immer .eml; leer bleibt leer
const emlNameSauber = (name) => {
  const n = String(name || "").trim().replace(/(\.eml)+$/i, "").slice(0, 150);
  return n.replace(/[\\/:*?"<>|#%.\s]/g, "") ? sichererName(`${n}.eml`, "x.eml") : "";
};
// Gesendete E-Mail als .eml ablegen und den Ordner für diese Adresse/Domain merken
async function gesendetAblegen(ordner, datei, adresse) {
  await OD.ordnerSicher(ordner);
  const erg = await OD.hochladen(ordner, datei);
  const adr = String(adresse || "").toLowerCase(), dom = adr.includes("@") && !FREEMAIL.test(adr) ? "@" + adr.split("@")[1] : "";
  await statusAendern((s) => {
    s.mailOrdner = { ...(s.mailOrdner || {}), ...(adr ? { [adr]: ordner } : {}), ...(dom ? { [dom]: ordner } : {}) };
    s.protokoll.push({ zeit: new Date().toISOString(), id: "gesendet:" + (erg?.id || datei.name), von: datei.name, nach: erg?.name || datei.name, ordner, todo: false, test: false, wer: konto()?.name || "", mail: true });
  }).then(() => { MERK.abgleich(); }, () => {});
  return { id: erg?.id || "", name: erg?.name || datei.name, ordner };
}
// Senden eines Entwurfs mit Kopie: vorher eine Fassung sichern, danach die echte aus „Gesendet“ ablegen
async function sendenUndAblegen(entwurf, ordner, adresse, dateiname) {
  const name = dateiname || emlNameFuer(entwurf.subject);
  const vorab = ordner ? await OUTLOOK.emlDatei(entwurf, name) : null;
  await OUTLOOK.entwurfSenden(entwurf.id);
  const gesendet = await OUTLOOK.gesendeteSuchen(entwurf.internetMessageId, ordner ? 6 : 2).catch(() => null);
  if (!ordner) return { gesendet, abgelegt: null, fehler: "" };
  try {
    const datei = gesendet ? await OUTLOOK.emlDatei(gesendet, name).catch(() => vorab) : vorab;
    return { gesendet, abgelegt: await gesendetAblegen(ordner, datei, adresse), fehler: "" };
  } catch (e) { return { gesendet, abgelegt: null, fehler: e.message || String(e) }; }
}
// Bezug der Nachhak-Aufgabe: abgelegte .eml, sonst Link zur gesendeten Mail in Outlook
const gesendetBezug = (erg, betreff) => erg.abgelegt ? { art: "mail", id: erg.abgelegt.id, name: erg.abgelegt.name, ordner: erg.abgelegt.ordner, titel: betreff || "E-Mail" }
  : erg.gesendet?.webLink ? { art: "mail", url: erg.gesendet.webLink, titel: betreff || "E-Mail" } : null;
const sendText = (wahl, erg, ordner, ergaenzt) => ["Gesendet", wahl === "keine" ? "ohne Aufgabe" : ergaenzt ? `„${ergaenzt.titel}“ wird ergänzt, fällig ${datumKurz(wahl)}` : `Aufgabe am ${datumKurz(wahl)}`,
  ordner ? (erg?.abgelegt ? `abgelegt als „${erg.abgelegt.name}“ in „${erg.abgelegt.ordner}“` : `Ablage fehlgeschlagen: ${erg?.fehler || "unbekannt"}`) : "ohne Ablage"].join(" – ");
/* C130: Die zwei Entscheidungen ploppen beim Tippen auf „Senden“ auf – ohne sie wird nicht gesendet.
   C131: Bei Antworten auf Mails mit Anhängen zuerst die Frage „Anhänge mitschicken?“; nurAnhaenge = nur diese Frage (Entwurf).
   Ergebnis: { wahl, ordner, dateiname, anhaenge, ergaenzt } oder null (abgebrochen); ergaenzt = bestehende Aufgabe (C204) oder null. */
function sendenFragen({ betreff, an, vorschlag, anhaenge = [], nurAnhaenge = false }) {
  return new Promise((fertig) => {
    const dlg = $("#dlg2"); let ergebnis = null, neuBestaetigt = "", erg = null;
    const mitAnh = anhaenge.length > 0;
    blattOeffnen(blattHtml(nurAnhaenge ? "Als Entwurf speichern" : "Vor dem Senden",
      `${ordnerDatalist()}<p class="post-kopf">„${esc(betreff || "(ohne Betreff)")}“ an ${esc(an || "–")}</p>${mitAnh ? anhangWahlHtml(anhaenge) : ""}${nurAnhaenge ? "" : aufgabeWahlHtml() + ablageWahlHtml(vorschlag || {}, betreff)}<p class="hinweis" id="sf-hinweis" hidden></p>`,
      `<button type="button" class="knopf" data-zu>Abbrechen</button><button type="submit" class="knopf primaer" id="sf-senden">${nurAnhaenge ? "Entwurf speichern" : "Senden"}</button>`, "sfform"), { dlg });
    if (mitAnh) anhangWahlBinden(dlg);
    if (!nurAnhaenge) { erg = aufgabeWahlBinden(dlg, { betreff, an }); ablageWahlBinden(dlg); }
    $("#sfform", dlg).addEventListener("submit", async (e) => {
      e.preventDefault();
      const anh = mitAnh ? anhangWahl(dlg, anhaenge) : [];
      if (!anh) return anhangFehlt(dlg);
      if (nurAnhaenge) { ergebnis = { anhaenge: anh }; dlg.close(); return; }
      let wahl = aufgabeWahl(dlg), ergaenzt = null;
      if (!wahl) return aufgabeFehlt(dlg);
      if (wahl !== "keine" && erg()) { ergaenzt = erg().lesen(); if (!ergaenzt) return; wahl = ergaenzt.faellig || wahl; }
      const ordner = ablageWahl(dlg);
      if (ordner === null) return ablageFehlt(dlg);
      const dateiname = ordner ? ablageName(dlg) : "";
      if (ordner && !dateiname) return ablageNameFehlt(dlg);
      if (ordner && neuBestaetigt !== ordner && !(await MERK.feldStimmt($("#ab-ordner", dlg)))) return;
      if (ordner && neuBestaetigt !== ordner && !(await ordnerDa(ordner))) {
        neuBestaetigt = ordner;
        const h = $("#sf-hinweis", dlg); h.hidden = false; h.textContent = `Ordner „${ordner}“ gibt es noch nicht – er wird beim Senden angelegt. Zum Senden nochmal tippen.`;
        $("#sf-senden", dlg).textContent = "Ordner anlegen + senden";
        return;
      }
      ergebnis = { wahl, ordner, dateiname, anhaenge: anh, ergaenzt }; dlg.close();
    });
    dlg.addEventListener("close", () => fertig(ergebnis), { once: true });
  });
}
function gesendetOeffnen(id) {
  const m = S.post.find((x) => x.id === id); if (!m) return;
  const an = empfaenger(m), st = nachhakStatus(m);
  const dlg = blattOeffnen(blattHtml(esc(m.subject || "(ohne Betreff)"),
    `<p class="post-kopf">An ${esc(an)} · ${esc(mailDatum(m.sentDateTime))}${st ? ` · ${esc(st)}` : ""}</p>
     <div class="l-nachricht" id="g-nachricht"><div class="post-text">${esc(m.bodyPreview || "")}</div></div>
     <h3 style="margin:14px 2px 6px;font-size:15px">Nachhaken in</h3>
     <div class="feldgruppe" id="g-art">${ERGAENZEN.schalterHtml()}${ERGAENZEN.feldHtml()}</div>
     <div class="post-aktionen">${[[3, "3 Tagen"], [7, "1 Woche"], [14, "2 Wochen"], [30, "1 Monat"]].map(([n, t]) => `<button type="button" class="knopf" data-nach="${n}">${t}</button>`).join("")}</div>
     <div class="post-aktionen">
       ${m.flag?.flagStatus === "flagged" ? `<button type="button" class="knopf" id="g-erledigt">Erledigt</button><button type="button" class="knopf" id="g-weg">Nicht mehr nachhaken</button>` : ""}
       ${m.webLink ? `<a class="knopf" href="${esc(m.webLink)}" target="_blank" rel="noopener">In Outlook öffnen</a>` : ""}
     </div>`, `<button type="button" class="knopf primaer" data-zu id="g-zu" style="flex:1">Schließen</button><button type="button" class="knopf primaer" id="g-ergaenzen" hidden>Nachhaken</button>`, "gform"), { voll: true });
  lesenKopf(dlg);
  OUTLOOK.lesen(id, true).then((voll) => { const box = $("#g-nachricht", dlg); if (voll?.body && box) NACHRICHT.zeigen(box, voll); }).catch((e) => console.warn("Gesendete Mail", e));
  const fertig = (t) => { dlg.close(); status(t); render(); };
  const nachhaken = async (datum, ergaenzt = null) => {
    await OUTLOOK.kennzeichnen(m.id, datum);
    m.flag = { flagStatus: "flagged", dueDateTime: { dateTime: datum + "T08:00:00" } };
    await nachhakAufgabe(m, datum, an, undefined, ergaenzt);
    fertig(`Nachhaken am ${datumKurz(datum)} – ${ergaenzt ? `„${ergaenzt.titel}“ wird ergänzt` : "Aufgabe im Kalender"}`);
  };
  // C204: Neue Aufgabe wie bisher mit einem Tipp; beim Ergänzen setzt der Knopf die Frist, bestätigt wird unten
  const erg = ERGAENZEN.binden($("#g-art", dlg), { laden: offeneAufgaben, suche: () => ({ stark: `${m.subject || ""} ${an}`, schwach: m.bodyPreview }),
    text: () => `Nachhaken, gesendet ${mailDatum(m.sentDateTime)} an ${an}: ${m.subject || "E-Mail"}`,
    geaendert: (ja) => { $("#g-ergaenzen", dlg).hidden = !ja; $("#g-zu", dlg).classList.toggle("primaer", !ja); $("#g-zu", dlg).style.flex = ja ? "" : "1"; if (!ja) $$("[data-nach]", dlg).forEach((x) => x.removeAttribute("aria-pressed")); } });
  let gewaehlt = "";
  $$("[data-nach]", dlg).forEach((b) => b.addEventListener("click", async () => {
    const datum = plusTageIso(+b.dataset.nach);
    if (erg.aktiv()) { gewaehlt = datum; $$("[data-nach]", dlg).forEach((x) => x.setAttribute("aria-pressed", String(x === b))); erg.setzeDatum(datum); return; }
    try { await nachhaken(datum); } catch (e) { fehler(e); }
  }));
  $("#g-ergaenzen", dlg).addEventListener("click", async (ev) => {
    const r = erg.lesen(); if (!r) return;
    if (!gewaehlt && !r.datum) { status("Bitte wählen, wann nachgehakt wird.", true); return; }
    const knopf = ev.currentTarget; knopf.disabled = true;
    try { await nachhaken(r.faellig || gewaehlt, r); } catch (e) { fehler(e); knopf.disabled = false; }
  });
  $("#g-erledigt", dlg)?.addEventListener("click", async () => { try { await OUTLOOK.kennzeichnen(m.id, "erledigt"); m.flag = { flagStatus: "complete" }; fertig("Erledigt"); } catch (e) { fehler(e); } });
  $("#g-weg", dlg)?.addEventListener("click", async () => { try { await OUTLOOK.kennzeichnen(m.id, null); m.flag = { flagStatus: "notFlagged" }; fertig("Nachhaken entfernt"); } catch (e) { fehler(e); } });
}
function mailZeile(m) { const f = m.from?.emailAddress || {}, scan = (m.categories || []).includes(CFG.outlookKategorie);
    return `<li data-art="mail" data-such="${esc(`${f.name || ""} ${f.address || ""} ${m.subject || ""}`.toLowerCase())}" data-ungelesen="${m.isRead ? 0 : 1}" data-anhang="${m.hasAttachments ? 1 : 0}"><button class="zeile post-zeile${m.isRead ? "" : " ungelesen"}" data-mail="${esc(m.id)}">${mitKategorie(avatar(f.name, f.address), "Mail")}<span class="zeile-haupt">
      <span class="post-z1"><span class="zeile-titel">${esc(f.name || f.address || "")}</span><span class="post-zeit">${esc(kurzDatum(m.receivedDateTime))}</span></span>
      <span class="post-betreff">${m.hasAttachments ? `<span class="post-klammer" title="Mit Anhang">${ic("anhang")}</span>` : ""}${esc(m.subject || "(ohne Betreff)")}</span>
      <span class="post-vorschau">${esc((m.bodyPreview || "").replace(/\s+/g, " ").slice(0, 160))}</span>
      ${scan ? `<span class="post-marken"><span class="post-marke">im Scan-Eingang</span></span>` : ""}</span></button>${LERNEN.knopf(m)}</li>`;
}
function viewPost() {
  if (postOrdner() === "gesendet") return viewGesendet();
  if (postOrdner() === "entwuerfe") return ENTWURF.ansicht();
  return viewEingang();
}
// Mail-Text ohne Werbezeilen der Mail-Apps („Von Outlook für Android gesendet“, „Get Outlook for iOS“ …)
const MAIL_WERBUNG = /^\s*(von|gesendet von|get|sent from)\s+(meinem\s+)?(outlook|iphone|ipad|samsung|android|mail für windows)[^\n]*$/gim;
const mailText = (t) => String(t || "").replace(MAIL_WERBUNG, "").replace(/(<https?:\/\/aka\.ms\/[^>]+>)/g, "").replace(/\n{3,}/g, "\n\n").trim();
const ANTWORTEN = new Map();
// Zurückpfeil links neben dem Betreff (Vollbild)
function lesenKopf(dlg) {
  const b = document.createElement("button"); b.type = "button"; b.className = "l-zurueck"; b.setAttribute("aria-label", "Zurück"); b.innerHTML = ic("zurueck");
  b.addEventListener("click", () => dlg.close()); $(".blatt-titel", dlg).prepend(b);
}
async function mailOeffnen(id) {
  const kurz = S.post.find((x) => x.id === id);
  status("E-Mail wird geladen …");
  let m;
  try { m = await OUTLOOK.lesen(id, true); } catch (e) { fehler(e); return; }
  if (!m) { status("E-Mail nicht gefunden.", true); return; }
  if (kurz) kurz.isRead = true;
  $("#meldung").classList.remove("an");
  const absender = m.from?.emailAddress || {};
  // Andere Empfänger (für „Allen antworten“): alle außer Absender und dem eigenen Konto
  const ich = String(LS.get("konto", null)?.mail || "").toLowerCase();
  const weitere = [...(m.toRecipients || []), ...(m.ccRecipients || [])].filter((r) => { const a = String(r.emailAddress?.address || "").toLowerCase(); return a && a !== ich && a !== String(absender.address || "").toLowerCase(); });
  // C163: Vollbild wie Outlook – Betreff oben fest, darunter eine Scrollfläche, unten Papierkorb und Aktion
  const wer = esc(absender.name || absender.address || "");
  const dlg = blattOeffnen(blattHtml(esc(m.subject || "(ohne Betreff)"),
    `<div class="post-absender">${avatar(absender.name, absender.address, true)}<div class="post-absender-text"><b>${wer}</b><span>${esc(absender.address || "")}</span></div><span class="post-zeit">${esc(mailDatum(m.receivedDateTime))}</span></div>
     ${m.hasAttachments ? `<button type="button" class="knopf-text l-anh" id="p-zu-anh">${ic("anhang")}Zu den Anhängen</button>` : ""}
     <div class="l-antwort">
       <h3 class="post-abschnitt">${ic("antworten")}Antwort an ${wer}</h3>
       ${m.hasAttachments ? `<p class="hinweis" style="margin:0 2px 6px">Beim Senden fragt die App, ob die Anhänge der Original-Mail mitgehen.</p>` : ""}
       <textarea class="post-antwort" id="p-text" aria-label="Antwort" placeholder="Antwort schreiben …"></textarea>
       ${weitere.length ? `<label class="post-alle"><input type="checkbox" id="p-alle"> Allen antworten (auch ${esc(weitere.slice(0, 3).map((r) => r.emailAddress?.name || r.emailAddress?.address).join(", "))}${weitere.length > 3 ? " …" : ""})</label>` : ""}
     </div>
     <div class="l-nachricht" id="p-nachricht"></div>
     ${m.hasAttachments ? `<h3 class="post-abschnitt">${ic("anhang")}Anhänge</h3><div class="anh-kacheln" id="p-anh"><p class="hinweis">Anhänge werden gelesen …</p></div>` : ""}`,
    `<div class="l-fuss l-lesen"><button type="button" class="knopf knopf-rot" id="p-loeschen" aria-label="E-Mail löschen">${ic("papierkorb")}</button><button type="button" class="knopf primaer" id="p-aktion">Aktion</button></div>
     <div class="l-fuss l-schreiben"><button type="button" class="knopf knopf-zu" id="p-lesen" aria-label="Antwort schließen, zurück zur Nachricht">✕</button><button type="button" class="knopf" id="p-entwurf">Als Entwurf</button><button type="submit" class="knopf primaer">Senden …</button></div>`, "pform"), { voll: true });
  lesenKopf(dlg);
  NACHRICHT.zeigen($("#p-nachricht", dlg), m);
  // Angefangene Antwort überlebt das Schließen der Mail (bis die App neu geladen wird)
  const feld = $("#p-text", dlg); feld.value = ANTWORTEN.get(m.id) || "";
  feld.addEventListener("input", () => { if (feld.value.trim()) ANTWORTEN.set(m.id, feld.value); else ANTWORTEN.delete(m.id); });
  const antworten = (an, alle) => { dlg.classList.toggle("schreibt", an); if (alle !== undefined && $("#p-alle", dlg)) $("#p-alle", dlg).checked = alle; $(".blatt-inhalt", dlg).scrollTop = 0; if (an) feld.focus(); };
  $("#p-lesen", dlg).addEventListener("click", () => antworten(false));
  $("#p-zu-anh", dlg)?.addEventListener("click", () => $("#p-anh", dlg)?.scrollIntoView({ block: "center", behavior: "smooth" }));
  if (m.hasAttachments) anhaengeZeigen(m, dlg);
  const fertig = (text) => { ANTWORTEN.delete(m.id); dlg.close(); status(text); render(); };
  // C121: Ablegen, Aufgabe und Archivieren laufen durch denselben Ablauf – jeweils anders vorbelegt
  const erledigt = (text) => { S.post = S.post.filter((x) => x.id !== m.id); fertig(text); };
  const nurAblage = (text) => fertig(text);
  const weiter = async (an) => { await schliessen(dlg); await LERNEN.weiterleiten(m, an); };
  const loeschen = async () => {
    if (!(await frage("E-Mail löschen?", `„${m.subject || "(ohne Betreff)"}“ kommt in „Gelöschte Elemente“ und lässt sich dort in Outlook wiederherstellen.`, { ja: "Löschen" }))) return;
    try { await OUTLOOK.loeschen(m.id); S.post = S.post.filter((x) => x.id !== m.id); fertig("Gelöscht"); LERNEN.merken(m, undefined, { tu: "loeschen" }); } catch (e) { fehler(e); }
  };
  $("#p-loeschen", dlg).addEventListener("click", loeschen);
  $("#p-aktion", dlg).addEventListener("click", () => {
    const erledigen = (modus) => () => mailErledigen(m, absender, modus, erledigt, nurAblage), v = kurz && LERNEN.fuer(kurz);
    // Gelernter Vorschlag (C155) steht oben; Löschen hat unten schon seinen Papierkorb
    const lern = { ablage: erledigen("ablage"), aufgabe: erledigen("aufgabe"), weiter: () => weiter(v?.an), archiv: async () => { await OUTLOOK.archivieren(m.id); erledigt("Archiviert"); LERNEN.merken(m, undefined, { tu: "archiv" }); } }[v?.tu];
    aktionsMenue("Aktion", [
      ...(lern ? [{ id: "p-vorschlag", text: LERNEN.text(v), sub: `Vorschlag: ${LERNEN.grund(v)}`, ic: LERNEN.symbol(v), haupt: true, offen: v.tu === "ablage" || v.tu === "aufgabe", tu: lern }] : []),
      { id: "p-antworten", text: "Antworten", ic: "antworten", tu: () => antworten(true, false) },
      ...(weitere.length ? [{ id: "p-antworten-alle", text: "Allen antworten", ic: "antworten", tu: () => antworten(true, true) }] : []),
      { id: "p-weiter", text: "Weiterleiten", ic: "weiter", tu: () => weiter() },
      { id: "p-ablage", text: "Ablegen / Archivieren", ic: "ordner", offen: true, tu: erledigen("ablage") },
      { id: "p-aufgabe", text: "Als Aufgabe", ic: "todos", offen: true, tu: erledigen("aufgabe") },
    ]);
  });
  $("#pform").addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = $("#p-text", dlg).value.trim();
    if (!text) { $("#p-text", dlg).focus(); status("Bitte zuerst die Antwort schreiben.", true); return; }
    const w = await sendenFragen({ betreff: `AW: ${m.subject || ""}`, an: absender.name || absender.address, vorschlag: mailOrdnerVorschlag(absender.address, absender.name, m.subject), anhaenge: await originalAnhaenge(m) });
    if (!w) { status("Nicht gesendet."); return; }
    const { wahl, ordner, dateiname, anhaenge, ergaenzt } = w;
    try {
      const alle = !!$("#p-alle", dlg)?.checked;
      let erg = null;
      // Mit Ablage oder Anhängen (C131): Antwort als Entwurf anlegen, Anhänge übernehmen, senden, ggf. .eml ablegen
      if (ordner || anhaenge.length) {
        const entwurf = await OUTLOOK.antwortEntwurf(m.id, text, alle);
        if (!entwurf?.id) throw new Error("Antwort nicht angelegt.");
        if (anhaenge.length) { status(`Anhänge werden übernommen (${anhaenge.length}) …`); await OUTLOOK.anhaengeKopieren(m.id, entwurf.id, anhaenge); }
        if (ordner) erg = await sendenUndAblegen(entwurf, ordner, absender.address, dateiname);
        else await OUTLOOK.entwurfSenden(entwurf.id);
      } else await OUTLOOK.antworten(m.id, text, alle);
      if (wahl !== "keine") {
        await OUTLOOK.kennzeichnen(m.id, wahl).catch(() => {});
        await nachhakAufgabe({ ...m, sentDateTime: new Date().toISOString() }, wahl, absender.name || absender.address || "", (erg && gesendetBezug(erg, m.subject)) || mailBezug(m), ergaenzt);
      }
      fertig(sendText(wahl, erg, ordner, ergaenzt).replace(/^Gesendet/, anhaenge.length ? `Antwort mit ${anhaenge.length === 1 ? "1 Anhang" : anhaenge.length + " Anhängen"} gesendet` : "Antwort gesendet"));
    } catch (err) { fehler(err); }
  });
  $("#p-entwurf", dlg).addEventListener("click", async () => {
    const text = $("#p-text", dlg).value.trim();
    // C131: auch beim Entwurf fragen, ob die Original-Anhänge mitgehen
    const liste = await originalAnhaenge(m);
    let anhaenge = [];
    if (liste.length) {
      const w = await sendenFragen({ betreff: `AW: ${m.subject || ""}`, an: absender.name || absender.address, anhaenge: liste, nurAnhaenge: true });
      if (!w) { status("Nicht gespeichert."); return; }
      anhaenge = w.anhaenge;
    }
    try { await OUTLOOK.entwurf(m.id, text, !!$("#p-alle", dlg)?.checked, anhaenge); fertig(anhaenge.length ? `Entwurf mit ${anhaenge.length === 1 ? "1 Anhang" : anhaenge.length + " Anhängen"} in Outlook gespeichert` : "Entwurf in Outlook gespeichert"); } catch (err) { fehler(err); }
  });
}
/* ---------- E-Mail im OneDrive ablegen: Ordner wird vorgeschlagen, aber immer bestätigt ---------- */
// Vorschlag: zuletzt für diesen Absender, sonst für seine Domain (gemerkt in der Statusdatei, gilt für alle Geräte)
function mailOrdnerVorschlag(adresse, name, betreff) {
  const a = String(adresse || "").toLowerCase(), map = MERK.statusHeute().mailOrdner;
  if (map[a]) return { pfad: map[a], grund: "zuletzt für diesen Absender" };
  const dom = a.includes("@") ? "@" + a.split("@")[1] : "";
  if (dom && !FREEMAIL.test(dom) && map[dom]) return { pfad: map[dom], grund: `zuletzt für ${dom.slice(1)}` };
  // sonst: bekannter Ordner, dessen Name in Absender oder Betreff vorkommt (z. B. „Stadtwerke“, „Hausrat“)
  const text = ` ${String(name || "")} ${a.split("@")[1] || ""} ${String(betreff || "")} `.toLowerCase();
  const treffer = ordnerListe().map((o) => ({ o, w: o.split("/").filter(Boolean).pop().toLowerCase() }))
    .filter((x) => x.w.length > 3 && text.includes(x.w)).sort((x, y) => y.w.length - x.w.length)[0];
  if (treffer) return { pfad: treffer.o, grund: `weil „${treffer.o.split("/").pop()}“ passt` };
  return { pfad: "", grund: "" };
}
const MIKRO_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg>';
// Gesprochenen Ordner einem bekannten Ordner zuordnen: die meisten gemeinsamen Wörter (auch Wortanfänge) gewinnen
function ordnerAusSprache(text) {
  const norm = (x) => String(x).toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss");
  const woerter = norm(text).split(/[^a-z0-9]+/).filter((w) => w.length > 2);
  if (!woerter.length) return "";
  let best = "", wert = 0;
  for (const o of ordnerListe()) {
    const teile = norm(o).split(/[^a-z0-9]+/).filter((w) => w.length > 2);
    let w = 0;
    for (const g of woerter) if (teile.some((t) => t === g)) w += 2; else if (teile.some((t) => t.length > 3 && (t.startsWith(g.slice(0, 5)) || g.startsWith(t.slice(0, 5))))) w += 1;
    if (w > wert || (w === wert && w && o.length > best.length)) { wert = w; best = o; }
  }
  return wert ? best : "";
}
// Bildchen je Anhang: Dateiart als Symbol mit Kürzel, Fotos als Vorschaubild
function anhangArt(name, typ) {
  const e = (/\.([a-z0-9]{1,5})$/i.exec(name || "") || [])[1] || "";
  const E = e.toUpperCase(), t = String(typ || "");
  if (/^(jpe?g|png|gif|heic|heif|webp|bmp|tiff?)$/i.test(e) || /^image\//.test(t)) return { k: "bild", t: E || "BILD" };
  if (E === "PDF" || /pdf/.test(t)) return { k: "pdf", t: "PDF" };
  if (/^(docx?|odt|rtf|txt)$/i.test(e)) return { k: "text", t: E };
  if (/^(xlsx?|xlsm|ods|csv)$/i.test(e)) return { k: "tabelle", t: E };
  if (/^(eml|msg)$/i.test(e)) return { k: "mail", t: E };
  if (/^(zip|7z|rar)$/i.test(e)) return { k: "archiv", t: E };
  return { k: "datei", t: E || "DATEI" };
}
const anhangBild = (name, typ) => { const a = anhangArt(name, typ); return `<span class="anh-bild anh-${a.k}" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 2.5h8.5l4 4V21.5H6z M14.5 2.5v4h4"/></svg><b>${esc(a.t.slice(0, 4))}</b></span>`; };
const groesseText = (b) => b > 1048576 ? `${(b / 1048576).toLocaleString("de-DE", { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round((b || 0) / 1024))} KB`;

// Bereiche aus dem Kalender (Mehr › Bereiche und Farben); nur gelesen
async function kalenderBereiche() {
  if (S.kBereiche) return S.kBereiche;
  try { const j = await OD.jsonLesen(CFG.kalenderDatei); S.kBereiche = Array.isArray(j?.daten?.bereiche) ? j.daten.bereiche.filter((b) => b && b.name) : []; }
  catch { S.kBereiche = []; }
  return S.kBereiche;
}
// Bereich raten: Wörter aus dem Bereichsnamen (ab 4 Zeichen), die in Ordner, Betreff oder Absender vorkommen
function bereichRaten(text, liste) {
  const n = (x) => String(x || "").toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss");
  const t = n(text), tw = t.split(/[^a-z0-9]+/).filter((x) => x.length > 4);
  let best = "", wert = 0;
  for (const b of liste) { const w = n(b.name).split(/[^a-z0-9]+/).filter((x) => x.length > 3 && !/^(immobilie|sonstiges|strasse|privat)$/.test(x)).filter((x) => t.includes(x) || tw.some((y) => x.startsWith(y))).length; if (w > wert) { wert = w; best = b.name; } }
  return best;
}
const bereichWahl = (id, liste, wert) => `<div class="feld"><label for="${id}">Bereich</label><select id="${id}"><option value="">ohne Bereich</option>${liste.map((b) => `<option ${b.name === wert ? "selected" : ""}>${esc(b.name)}</option>`).join("")}${wert && !liste.some((b) => b.name === wert) ? `<option selected>${esc(wert)}</option>` : ""}</select></div>`;

/* C145: An sich selbst weitergeleitete Mails („WG: …“): Es zählt der ursprüngliche Absender aus dem Text.
   Eigene Mails ohne Original haben keine Adresse – sonst würde ein Ordner für alles Weitergeleitete gelernt. */
const FREEMAIL = /@(?:outlook|hotmail|live|msn|gmail|googlemail|gmx|web|t-online|icloud|me|yahoo|freenet|aol|posteo|mailbox)\.[a-z.]+$/i;
function echterAbsender(m, absender) {
  const k = konto() || {}, klein = (x) => String(x || "").trim().toLowerCase();
  const eigen = (klein(k.mail) && klein(absender.address) === klein(k.mail)) || (klein(k.name) && klein(absender.name) === klein(k.name));
  if (/^\s*(?:wg|fw|fwd)\s*:/i.test(m.subject || "")) {
    const v = /^[ \t>*]*(?:von|from):[* \t]*(.*?)[ \t]*[<\[](?:mailto:)?([^<>\[\]\s]+@[^<>\[\]\s]+)[>\]]/im.exec(m.body?.content || "");
    if (v) return { name: v[1].replace(/["']/g, "").trim() || v[2], address: v[2] };
  }
  return eigen ? { name: absender.name, address: "" } : absender;
}
// Mail und PDF-Anhänge nach denselben Regeln lesen wie Scans (ohne Claude, nur lesend)
const mailGelernt = () => { const g = REGELN.lernen(MERK.statusHeute(), S.vorschlaege); return { ...g, bestand: [], adressen: Object.fromEntries(Object.entries(g.adressen).filter(([x]) => !(x.startsWith("@") && FREEMAIL.test(x)))) }; };
// Ein Anhang wird je geöffneter Mail nur einmal geladen: Auslesen, Vorschau und Vollbild teilen sich den Inhalt
const anhangHolen = (m, a) => (a._inhalt ||= OUTLOOK.anhang(m.id, a.id).catch((e) => { a._inhalt = null; throw e; }));
async function mailAuswerten(m, anh, bildLesen = null) {
  if (!window.REGELN?.mail) return null;
  if (!m._regel || bildLesen) m._regel = await REGELN.mail({ ...m, from: { emailAddress: echterAbsender(m, m.from?.emailAddress || {}) } }, anh, (a) => anhangHolen(m, a), mailGelernt(), ordnerListe(), bildLesen);
  return m._regel;
}
// Ausgelesener Beleg (beleg.js) als kleine Übersicht; „prüfen“ steht an Unsicherem
const belegText = (b) => (b.leistung || `${b.art === "gutschrift" ? "Gutschrift" : "Rechnung"} ${b.lieferant}${b.von && b.bis > b.von ? ` ${datumDe(b.von)} bis ${datumDe(b.bis)}` : ""}`).replace(/\s+/g, " ").trim().slice(0, 120);
function belegHtml(b) {
  const w = (n) => n === null ? "" : `${n.toLocaleString("de-DE", { minimumFractionDigits: 2 })} ${b.waehrung === "EUR" ? "€" : b.waehrung}`, unsicher = (k) => b.unsicher.includes(k) ? ` <em>prüfen</em>` : "";
  const z = [["Lieferant", b.lieferant, "lieferant"], ["Belegnummer", b.nr, "nr"], ["Belegdatum", b.datum && datumDe(b.datum), "datum"], ["Leistung", b.von && (b.bis > b.von ? `${datumDe(b.von)} bis ${datumDe(b.bis)}` : datumDe(b.von)), ""],
    ["Netto + USt", b.ust ? `${w(b.netto)} + ${w(b.ust)}${b.satz ? ` (${b.satz} %)` : ""}` : b.satz === 0 ? "keine Umsatzsteuer ausgewiesen" : "", "satz"], ["Betrag in Euro", b.waehrung !== "EUR" && b.euro !== null ? `${Math.abs(b.euro).toLocaleString("de-DE", { minimumFractionDigits: 2 })} €` : "", "betrag"], ["Zu Rechnung", b.bezug, ""]];
  const herkunft = b.quelle === "xml" ? "Werte aus der E-Rechnung (XML)" : b.probe ? "Netto und Steuer ergeben den Gesamtbetrag" : "";
  const wissen = BELEGWISSEN.stand(b);
  return `<dl class="bg-felder">${z.filter(([, x, k]) => x || (k && b.unsicher.includes(k) && k !== "satz")).map(([l, x, k]) => `<div><dt>${l}</dt><dd>${esc(x || "nicht gefunden")}${k ? unsicher(k) : ""}</dd></div>`).join("")}</dl>${herkunft ? `<p class="bg-probe">✓ ${herkunft}</p>` : ""}${wissen ? `<p class="bg-probe">✓ ${esc(wissen)}</p>` : ""}${b.hinweise.map((x) => `<p class="bg-hinweis">${esc(x)}</p>`).join("")}`;
}
/* C121: Eine E-Mail erledigen – in einem Ablauf: je Teil (E-Mail, jeder Anhang) „Ablegen“ oder „Nicht ablegen“ mit eigenem Ordner (C241),
   Aufgabe im Kalender (die E-Mail hängt als .eml an), in Outlook archivieren. modus: "ablage" | "aufgabe" | "archiv" */
async function mailErledigen(m, absender, modus, nachArchiv, nachOhneArchiv) {
  absender = echterAbsender(m, absender);
  // C155: Was bei diesem Absender und dieser Art zuletzt getan wurde, geht dem allgemeinen Ordner je Absender vor
  const g0 = LERNEN.fuer(m, absender), v = g0?.ordner ? { pfad: g0.ordner, grund: LERNEN.grund(g0) } : mailOrdnerVorschlag(absender.address, absender.name, m.subject);
  const dlg = $("#dlg2");
  let anh = m._anh;
  if (!anh && m.hasAttachments) { try { anh = m._anh = await OUTLOOK.anhaenge(m.id); } catch { anh = []; } }
  anh = anh || [];
  const bereiche = await kalenderBereiche();
  const datum = String(m.receivedDateTime || "").slice(0, 10);
  const emlName = sichererName(`${datum} ${m.subject || "E-Mail"}`.slice(0, 120), "x.eml").replace(/(\.[a-z0-9]{1,5})?$/i, ".eml");
  const teile = [{ art: "mail", name: emlName, groesse: 0 }, ...anh.map((x) => ({ art: "anhang", anh: x, name: sichererName(`${datum} ${x.name}`.slice(0, 150), x.name), groesse: x.size }))];
  const ablage = modus === "ablage";
  const vorab = (t) => ablage && !(g0?.tu === "ablage" && anh.length && (g0.teile === "anhang" ? t.art === "mail" : g0.teile === "mail" ? t.art === "anhang" : false));
  const hinweisTeile = ablage && g0?.tu === "ablage" && !!g0.teile && anh.length > 0;   // nur Hinweis, nichts vorgewählt
  const aufVorab = modus === "aufgabe" || (ablage && !!g0?.aufgabe);
  const titel = modus === "aufgabe" ? "Als Aufgabe" : "Ablegen / Archivieren";
  const absText = absender.name || absender.address || "";
  blattOeffnen(blattHtml(titel, `
    ${ordnerDatalist()}
    <div class="empfehlung" id="a-empf"><span class="lbl">Auswertung</span><p>Mail und Anhänge werden gelesen …</p></div>
    <h3 class="post-abschnitt">${ic("anhang")}Was wird abgelegt?</h3>
    <ul class="ablage-teile">${[...teile.keys()].sort((x, y) => (teile[x].art === "mail") - (teile[y].art === "mail")).map((i) => { const t = teile[i], mail = t.art === "mail", n = mail ? "E-Mail selbst" : t.anh.name; return `<li class="ablage-teil" data-teil-karte="${i}">
      <button type="button" class="teil-ansehen" data-ansehen="${i}" aria-label="${esc(n)} ansehen"><span class="dv-bild">${anhangBild(mail ? "x.eml" : t.anh.name, t.anh?.contentType)}</span><span class="dv-text" hidden></span><small>Ansehen</small></button>
      <div class="teil-rechts"><span class="teil-text"><b>${esc(n)}</b><small>${mail ? "als .eml, mit allen Anhängen" : groesseText(t.groesse)}${hinweisTeile ? ` · Vorschlag: ${vorab(t) ? "ablegen" : "nicht ablegen"}` : ""}</small></span>
      <div class="teil-wahl" role="radiogroup" aria-label="${esc(n)}: ablegen?"><label><input type="radio" name="a-tu-${i}" data-teil="${i}">Ablegen</label><label><input type="radio" name="a-tu-${i}" data-nicht="${i}" ${ablage ? "" : "checked"}>Nicht ablegen</label></div></div>
      <div class="teil-ordner" data-to="${i}" hidden><label class="teil-lbl" for="a-tn-${i}">Dateiname</label><textarea rows="1" class="teil-feld teil-name" id="a-tn-${i}" data-tn="${i}" data-kein-diktat spellcheck="false">${esc(t.name)}</textarea>
        <label class="teil-lbl" for="a-tf-${i}">Ordner im OneDrive</label><div class="a-ordner-reihe"><input type="text" class="teil-feld" id="a-tf-${i}" data-tf="${i}" value="${esc(v.pfad)}" list="ordnerliste" data-ansicht="ordner" data-kein-diktat autocomplete="off" placeholder="unten antippen, eingeben oder sagen">${window.RB_SPRACHE?.kannHoeren ? `<button type="button" class="a-mikro" data-mikro="${i}" aria-label="Ordner sagen">${MIKRO_SVG}</button>` : ""}</div>
        <p class="hinweis teil-pruef" data-pruef="${i}"></p>${mail ? "" : `
        <label class="teil-lbl" for="a-tk-${i}">Zusätzlich als Kopie in (optional)</label><input type="text" class="teil-feld" id="a-tk-${i}" data-tk="${i}" list="ordnerliste" data-ansicht="ordner" data-kein-diktat autocomplete="off" placeholder="leer lassen = nur ein Ort">
        <p class="hinweis teil-pruef" data-pruef-k="${i}" hidden></p>`}</div>
    </li>`; }).join("")}</ul>
    ${euerBlockHtml("ae")}
    <h3 class="post-abschnitt">${ic("todos")}Aufgabe im Kalender</h3>
    <label class="post-alle"><input type="checkbox" id="a-auf" ${aufVorab ? "checked" : ""}> Aufgabe daraus machen – die E-Mail hängt an</label>
    <p class="hinweis a-haengt" id="a-haengt" hidden></p>
    <div class="feldgruppe" id="a-auf-felder" ${aufVorab ? "" : "hidden"}>
      ${ERGAENZEN.schalterHtml()}
      <div id="a-neu">
      ${feldText("a-titel", "Name der Aufgabe", `${m.subject || "E-Mail"}${absText ? ` (${absText})` : ""}`.slice(0, 140), 'maxlength="140"')}
      <div class="feld block"><label for="a-notiz">Notiz</label><textarea id="a-notiz" rows="3" placeholder="Was ist zu tun, worauf achten?"></textarea></div>
      <div class="feld"><label for="a-frist">Frist</label><input type="date" id="a-frist"></div>
      ${bereichWahl("a-bereich", bereiche, g0?.bereich || bereichRaten(`${v.pfad} ${m.subject || ""} ${absText}`, bereiche))}
      </div>
      ${ERGAENZEN.feldHtml()}
    </div>
    <h3 class="post-abschnitt">${ic("archiv")}Outlook</h3>
    <label class="post-alle"><input type="checkbox" id="a-archiv" ${g0?.quelle === "gelernt" && g0.archiv === false ? "" : "checked"}> In Outlook archivieren (aus dem Posteingang)</label>`,
    `<button type="button" class="knopf" data-zu>Abbrechen</button><button type="submit" class="knopf primaer" id="a-ok">OK</button>`, "aform"), { dlg, hoch: true });
  const ok = $("#a-ok", dlg), felder = $$("[data-tf]", dlg), feldVon = (i) => $(`[data-tf="${i}"]`, dlg);
  const mailVon = `E-Mail von ${absText} vom ${mailDatum(m.receivedDateTime)}`;
  const erg = ERGAENZEN.binden($("#a-auf-felder", dlg), { laden: offeneAufgaben, geaendert: (an) => { $("#a-neu", dlg).hidden = an; },
    suche: () => ({ stark: `${m.subject || ""} ${absText}`, schwach: String(m.body?.content || m.bodyPreview || "").replace(/<style[\s\S]*?<\/style>|<[^>]+>/gi, " ").slice(0, 3000) }),
    text: () => `${mailVon}: ${m.subject || "(ohne Betreff)"}` });
  const nameVon = (t, i) => sichererName($(`[data-tn="${i}"]`, dlg).value.replace(/\s+/g, " ").trim() || t.name, t.name);
  const gewaehlt = () => teile.map((t, i) => ({ ...t, name: nameVon(t, i), i })).filter((t) => $(`[data-teil="${t.i}"]`, dlg).checked);
  const ordnerVon = (t) => pfadSauber(feldVon(t.i).value);
  // C263: Anhänge auf Wunsch zusätzlich als Kopie in einen zweiten Ordner. Die E-Mail selbst nicht, sie wird nur einmal abgelegt
  const kopieFeld = (i) => $(`[data-tk="${i}"]`, dlg), kopieVon = (t) => pfadSauber(kopieFeld(t.i)?.value || "");
  const offeneTeile = () => teile.map((_, i) => i).filter((i) => !$(`[name="a-tu-${i}"]:checked`, dlg));
  // C190: Jedes Dokument vor dem Ablegen ansehen; das Vollbild trägt den Namen, unter dem es gespeichert wird
  const inhalt = (t) => t.art === "mail" ? OUTLOOK.emlDatei(m, emlName) : anhangHolen(m, t.anh);
  $$("[data-ansehen]", dlg).forEach((b) => {
    const t = teile[+b.dataset.ansehen], q = { name: t.art === "mail" ? emlName : t.anh.name, typ: t.anh?.contentType, holen: () => inhalt(t), titel: () => nameVon(t, +b.dataset.ansehen) };
    if (t.anh?.["@odata.type"] && t.anh["@odata.type"] !== "#microsoft.graph.fileAttachment") { b.disabled = true; $("small", b).textContent = "nur in Outlook"; return; }
    if (t.art !== "mail" && /^(pdf|bild)$/.test(ANZEIGE.art(q.name, q.typ)) && (t.groesse || 0) < 10e6 && vorab(t) && !REGELN.BEIPACK.test(q.name)) { ANZEIGE.vorschau(b, q); return; }   // AGB, Merkblätter und nicht Angehaktes erst beim Antippen laden
    b.addEventListener("click", () => ANZEIGE.vollbild({ ...q, titel: q.titel() }));
  });
  const wachsen = (f) => { f.style.height = "auto"; f.style.height = f.scrollHeight + 2 + "px"; };
  $$(".teil-name", dlg).forEach((f) => { f.addEventListener("input", () => wachsen(f)); f.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); f.blur(); } }); });
  let euer = null, zuletzt = "";   // zuletzt von Hand gewählter Ordner: Vorgabe für den nächsten Teil
  const laeufe = {}, uhren = {};
  // C241: Name und Ordner stehen beim Teil selbst, die Leiste über dem OK-Knopf (C161) ist entfallen
  const namenZeigen = () => {
    $$(".teil-name", dlg).forEach(wachsen);
    // Was an der Aufgabe hängen wird, wie beim Speichern unten: E-Mail (abgelegt oder als eigene Kopie), dazu abgelegte Anhänge
    const g = gewaehlt(), haengt = $("#a-haengt", dlg), dran = [g.find((t) => t.art === "mail")?.name || emlName, ...g.filter((t) => t.art !== "mail").map((t) => t.name)];
    haengt.hidden = !$("#a-auf", dlg).checked;
    haengt.textContent = `Hängt an: ${dran.join(", ")}`;
  };
  const pruefen = async (i) => {
    const feld = feldVon(i), pruef = $(`[data-pruef="${i}"]`, dlg), nr = laeufe[i] = (laeufe[i] || 0) + 1;
    if (!feld || !$(`[data-teil="${i}"]`, dlg).checked) return;   // Fenster zu oder Teil abgewählt
    const pfad = pfadSauber(feld.value);
    feld._baum?.folgen(); euer?.folgen(); pruef.classList.remove("neg");
    if (kopieFeld(i)?.value) kopiePruefen(i);   // derselbe Ordner wie die Kopie?
    if (!pfad) { pruef.textContent = "Bitte Ordner wählen"; return; }
    pruef.textContent = "Ordner wird geprüft …";
    const r = await MERK.nachsehen(pfad);
    if (nr !== laeufe[i]) return;
    if (r.verschoben) { feld.value = r.pfad; feld._baum?.folgen(); euer?.folgen(); pruef.textContent = `Der Ordner wurde verschoben oder umbenannt, jetzt: ${r.pfad}`; return; }
    pruef.classList.toggle("neg", !r.da);
    pruef.textContent = (v.pfad && v.grund && pfad === pfadSauber(v.pfad) ? `Vorschlag ${v.grund} – bitte prüfen. ` : "") + (r.da ? "Ordner vorhanden" : `Ordner fehlt: ${pfad} – wird nach Rückfrage angelegt`);
  };
  const kopiePruefen = async (i) => {
    const feld = kopieFeld(i), pruef = $(`[data-pruef-k="${i}"]`, dlg), nr = laeufe["k" + i] = (laeufe["k" + i] || 0) + 1;
    if (!feld) return;
    const pfad = pfadSauber(feld.value), gleich = pfad && gleicherOrdner(pfad, feldVon(i).value);
    pruef.hidden = !pfad; pruef.classList.toggle("neg", !!gleich);
    pruef.textContent = gleich ? "Das ist derselbe Ordner wie oben" : "Ordner wird geprüft …";
    if (!pfad || gleich) return;
    const r = await MERK.nachsehen(pfad);
    if (nr !== laeufe["k" + i]) return;
    if (r.verschoben) { feld.value = r.pfad; feld._baum?.folgen(); euer?.folgen(); pruef.textContent = `Der Ordner wurde verschoben oder umbenannt, jetzt: ${r.pfad}`; return; }
    pruef.classList.toggle("neg", !r.da);
    pruef.textContent = r.da ? "Ordner vorhanden" : `Ordner fehlt: ${pfad} – wird nach Rückfrage angelegt`;
  };
  // Vorschlag aus der Auswertung in alle Ordnerfelder, die noch niemand angefasst hat
  const ordnerVorschlagen = (pfad, grund) => {
    v.pfad = pfad; v.grund = grund;
    felder.forEach((f) => { if (!beruehrt.has(f)) { f.value = pfad; pruefen(+f.dataset.tf); } });
  };
  const aktual = () => {
    const g = gewaehlt(), auf = $("#a-auf", dlg).checked, arch = $("#a-archiv", dlg).checked;
    $$("[data-to]", dlg).forEach((x) => { x.hidden = !$(`[data-teil="${x.dataset.to}"]`, dlg).checked; });
    $("#a-auf-felder", dlg).hidden = !auf;
    const offen = offeneTeile().length, kopien = g.filter(kopieVon).length;
    const teileText = [g.length ? `${g.length === 1 ? "1 Teil" : g.length + " Teile"} ablegen` : "", kopien ? `${kopien} ${kopien === 1 ? "Kopie" : "Kopien"}` : "", euer?.aktiv() ? "EÜR" : "", auf ? "Aufgabe" : "", arch ? "archivieren" : ""].filter(Boolean);
    ok.textContent = offen ? `Noch ${offen} ${offen === 1 ? "Angabe" : "Angaben"} nötig` : teileText.length ? teileText.join(" + ").replace(/^./, (c) => c.toUpperCase()) : "Bitte etwas wählen";
    namenZeigen();
  };
  $$("[data-nicht]", dlg).forEach((c) => c.addEventListener("change", aktual));
  $$("[data-teil]", dlg).forEach((c) => c.addEventListener("change", () => {
    const i = +c.dataset.teil, f = feldVon(i);
    aktual(); $(`[data-teil-karte="${i}"]`, dlg).classList.remove("fehlt");
    if (zuletzt && !beruehrt.has(f)) { f.value = zuletzt; beruehrt.add(f); }
    if (!f._baum) BAUM.anhaengen(f, f.closest(".a-ordner-reihe"));
    const k = kopieFeld(i); if (k && !k._baum) BAUM.anhaengen(k, k, false);
    pruefen(i);
  }));
  $$("[data-nicht]", dlg).forEach((c) => c.addEventListener("change", () => $(`[data-teil-karte="${c.dataset.nicht}"]`, dlg).classList.remove("fehlt")));
  $("#a-auf", dlg).addEventListener("change", aktual);
  $("#a-archiv", dlg).addEventListener("change", aktual);
  felder.forEach((f) => {
    const i = +f.dataset.tf;
    f.addEventListener("input", () => { zuletzt = pfadSauber(f.value); clearTimeout(uhren[i]); uhren[i] = setTimeout(() => pruefen(i), 400); });
    f.addEventListener("change", () => pruefen(i));
  });
  $$("[data-tk]", dlg).forEach((f) => {
    const i = +f.dataset.tk;
    f.addEventListener("input", () => { aktual(); clearTimeout(uhren["k" + i]); uhren["k" + i] = setTimeout(() => kopiePruefen(i), 400); });
    f.addEventListener("change", () => kopiePruefen(i));
  });
  $$("[data-mikro]", dlg).forEach((b) => b.addEventListener("click", async () => {
    const gesagt = await window.RB_SPRACHE.diktat({ titel: "Ordner sagen", hinweis: "z. B. „Gebäudeversicherung“ oder „Steuer 2026“", sofort: true });
    if (!gesagt) return;
    const treffer = ordnerAusSprache(gesagt), f = feldVon(b.dataset.mikro);
    f.value = treffer || gesagt; f.dispatchEvent(new Event("input", { bubbles: true }));
    if (!treffer) status(`Kein bekannter Ordner zu „${gesagt}“ – bitte prüfen`, true);
  }));
  // C145: Was schon von Hand geändert wurde, überschreibt die Auswertung nicht
  const beruehrt = new Set();
  $("#aform", dlg).addEventListener("input", (e) => beruehrt.add(e.target));
  $("#aform", dlg).addEventListener("change", (e) => beruehrt.add(e.target));
  for (const ev of ["input", "change"]) $("#aform", dlg).addEventListener(ev, namenZeigen);
  const setzen = (el, wert) => { if (el && wert && !beruehrt.has(el)) { el.value = wert; return true; } return false; };
  let gelesen = null, lieferant = null, belegNamen = {}, namePasst = new Set();   // aus dem Beleg, wenn die Mail selbst weitergeleitet wurde
  aktual();
  euer = euerBlock($("#aform", dlg), () => gewaehlt().flatMap((t) => [ordnerVon(t), kopieVon(t)]), aktual);
  euer.erkannt({ datum, absender: absText, text: m.subject || "" });
  const auswerten = (bildLesen) => mailAuswerten(m, anh, bildLesen).then((erg) => {
    const form = $("#aform", dlg), box = form && $("#a-empf", form);
    if (!box || !box.isConnected || !dlg.contains(felder[0])) return;   // Fenster inzwischen zu oder anderes offen
    const h = erg?.haupt, bl = h?.beleg || null, n = erg?.ungelesen || 0; gelesen = bl;
    const rest = n ? `<p class="bg-hinweis">${n === 1 ? "1 PDF-Anhang" : n + " PDF-Anhänge"} nicht auswertbar (z. B. Scan ohne Texterkennung).${bildLesen ? " Bitte selbst ansehen." : ""}</p>` : "";
    const ocr = !bildLesen && (n || (!bl && anh.some((x) => /\.(jpe?g|png|webp)$/i.test(x.name) && !x.isInline))) ? `<button type="button" class="knopf-klein" id="a-ocr">Text im Bild erkennen</button>` : "";
    const lbl = `<span class="lbl">Erkannt (Regel, ohne Claude)</span>`;
    const zeigen = (html) => {
      box.innerHTML = lbl + html + rest + ocr;
      $("#a-ocr", box)?.addEventListener("click", () => {
        box.innerHTML = `<span class="lbl">Auswertung</span><p>Text wird auf dem Gerät gelesen …</p>`; 
        auswerten((blob, x) => BELEG.ausBild(blob, x.name, (a) => { const p = $("p", box); if (p) p.textContent = `Text wird auf dem Gerät gelesen … ${Math.round(a * 100)} %`; }));
      });
    };
    // Eigene Weiterleitung oder Freemail: Ordner und Name richten sich nach dem Lieferanten im Beleg
    lieferant = bl && !bl.unsicher.includes("lieferant") && (!absender.address || FREEMAIL.test(absender.address)) ? LERNEN.lieferant(bl) : null;
    const wie = g0 || !lieferant ? g0 : LERNEN.fuer(m, { lieferant });
    namePasst = new Set();
    belegNamen = LERNEN.belegNamen(m, anh, erg?.texte, wie, lieferant || (FREEMAIL.test(absender.address || "") && bl ? null : LERNEN.anbieter(absender)), erg?.belege, !!lieferant, namePasst);
    teile.forEach((t, i) => { if (t.anh && belegNamen[t.anh.id]) setzen($(`[data-tn="${i}"]`, dlg), belegNamen[t.anh.id]); });
    if (!h) { zeigen("<p>Nichts Bekanntes erkannt – bitte selbst einordnen.</p>"); return; }
    // Ordner: gelernte Adresse geht vor, dann gelernter Absender, dann Ordnername, dann Stichwort
    if (wie?.ordner && !g0?.ordner) ordnerVorschlagen(wie.ordner, `wie zuletzt bei ${lieferant.name}`);
    else if (h.zielordner && !g0?.ordner && (!v.pfad || (h.gelernt && /^weil/.test(v.grund)))) ordnerVorschlagen(h.zielordner, h.gelernt ? `wie zuletzt bei ${h.absender}` : "nach Stichwort");
    teile.forEach((t, i) => { if (t.anh && erg.namen[t.anh.id] && !belegNamen[t.anh.id]) setzen($(`[data-tn="${i}"]`, dlg), sichererName(erg.namen[t.anh.id], t.anh.name)); });
    const eigeneAdr = !absender.address || FREEMAIL.test(absender.address), von = (eigeneAdr && bl?.lieferant) || absText;
    if (h.todo) {
      setzen($("#a-titel", dlg), `${h.todo.text}${von ? ` – ${von}` : ""}`.slice(0, 140));
      setzen($("#a-frist", dlg), h.todo.frist);
      // Aufgabe nur vorwählen, wenn Frist oder Betrag wirklich im Text stehen – sonst nur vorbereitet (Werbung nennt oft „Angebot“)
      const auf = $("#a-auf", dlg);
      if ((h.fristImText || h.betrag) && (h.anhang || h.typ !== "angebot") && !beruehrt.has(auf) && !(wie?.art === "beleg" && !wie.aufgabe && (wie.quelle === "gelernt" || !h.fristImText))) auf.checked = true;
    }
    // Buchungstext: Betreff, außer er sagt nichts („Rg“, „WG: Rechnung“) – dann Leistung oder Zeitraum aus dem Beleg
    const leer = !(m.subject || "").replace(/^\s*(?:(?:wg|fw|fwd|aw|re)\s*:\s*)+/i, "").replace(/\b(?:rg|rechnung|beleg|invoice|receipt|gutschrift|ihre?|your|neue?)\b\.?|[\d\W_]+/gi, "").trim();
    euer.erkannt({ ...h, absender: bl?.lieferant || absText, text: bl && (bl.leistung || leer) ? belegText(bl) : m.subject || "" });
    const satz = [`Erkannt: ${h.typName || "bekannter Absender"}${h.betrag ? `, ${h.betrag.toLocaleString("de-DE", { minimumFractionDigits: 2 })} €` : bl ? `, ${Math.abs(bl.betrag).toLocaleString("de-DE", { minimumFractionDigits: 2 })} ${bl.waehrung}` : ""}${h.anhang && anh.length > 1 ? ` (aus „${h.anhang}“)` : ""}.`,
      h.todo ? `To-Do: ${h.todo.text}${h.todo.frist ? " bis " + h.todo.frist.split("-").reverse().join(".") : ""}.` : "", h.fachhinweis || ""].filter(Boolean).join(" ");
    zeigen(`<p>${esc(satz)}</p>${bl ? belegHtml(bl) : ""}`);
    aktual();
  }).catch((e) => { console.warn("Regel Mail", e); const p = $("#a-empf p", dlg); if (p) p.textContent = "Anhänge konnten nicht gelesen werden – bitte selbst einordnen."; });
  auswerten();
  $("#aform", dlg).addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const offen = offeneTeile();
    if (offen.length) {
      offen.forEach((i) => $(`[data-teil-karte="${i}"]`, dlg).classList.add("fehlt"));
      const erste = $(".ablage-teil.fehlt", dlg); erste.scrollIntoView({ block: "center" }); $("input[type=radio]", erste).focus({ preventScroll: true });
      status("Bitte bei jedem Teil „Ablegen“ oder „Nicht ablegen“ wählen.", true); return;
    }
    const g = gewaehlt().map((t) => ({ ...t, ordner: ordnerVon(t), kopie: kopieVon(t) }));
    let auf = $("#a-auf", dlg).checked ? { titel: $("#a-titel", dlg).value.trim(), notiz: $("#a-notiz", dlg).value.trim(), frist: $("#a-frist", dlg).value, bereich: $("#a-bereich", dlg).value } : null;
    const archiv = $("#a-archiv", dlg).checked;
    if (!g.length && !auf && !archiv && !euer?.aktiv()) { status("Bitte etwas wählen: Teile ablegen, Aufgabe anlegen, EÜR oder archivieren.", true); return; }
    const ohne = g.find((t) => !t.ordner);
    if (ohne) { status(`Bitte einen Ordner wählen für „${ohne.name}“.`, true); feldVon(ohne.i).scrollIntoView({ block: "center" }); feldVon(ohne.i).focus({ preventScroll: true }); return; }
    const doppelt = g.find((t) => t.kopie && gleicherOrdner(t.kopie, t.ordner));
    if (doppelt) { status(`Der Ordner für die Kopie von „${doppelt.name}“ ist derselbe wie der erste.`, true); kopieFeld(doppelt.i).scrollIntoView({ block: "center" }); kopieFeld(doppelt.i).focus({ preventScroll: true }); return; }
    if (auf && erg.aktiv()) { const r = erg.lesen(); if (!r) return; auf = { titel: r.titel, frist: r.faellig, bereich: r.bereich, ergaenzt: r }; }
    if (auf && !auf.titel) { $("#a-titel", dlg).focus(); status("Bitte der Aufgabe einen Namen geben.", true); return; }
    let buchung = null;
    try { buchung = euer.lesen(); } catch (err) { status(err.message, true); return; }
    ok.disabled = true;
    // Ordner prüfen; umgezogene neu bestätigen, fehlende nach einer Rückfrage anlegen
    if (g.length && !(await MERK.feldStimmt(...g.flatMap((t) => [feldVon(t.i), t.kopie ? kopieFeld(t.i) : null])))) { ok.disabled = false; return; }
    const ordner = [...new Set(g.flatMap((t) => [t.ordner, t.kopie]).filter(Boolean))], fehlen = [];
    for (const o of ordner) { let e = null; try { e = await OD.element(o); } catch { e = null; } if (!(e && e.folder)) fehlen.push(o); }
    if (fehlen.length) { if (!(await frage("Ordner anlegen?", `${fehlen.map((o) => `„${o}“`).join(", ")} gibt es im OneDrive noch nicht. Neu anlegen?`, { ja: "Anlegen" }))) return; }
    else dlg.close();
    try {
      status("Wird erledigt …");
      for (const o of fehlen) await OD.ordnerSicher(o);
      const abgelegt = [], ohneKopie = [];
      for (const t of g) {
        const datei = t.art === "mail" ? await OUTLOOK.emlDatei(m, t.name) : await OUTLOOK.anhangDatei(m, t.anh, t.name);
        const erg = await OD.hochladen(t.ordner, datei);
        const ab = { art: t.art, id: erg?.id || "", name: erg?.name || datei.name, ordner: t.ordner };
        abgelegt.push(ab);
        // Scheitert nur die Kopie, läuft alles Übrige weiter; gemeldet wird es am Ende
        if (t.kopie) { ab.kopieZiel = t.kopie; try { ab.kopie = { ordner: t.kopie, name: (await OD.hochladen(t.kopie, datei))?.name || datei.name }; } catch (e) { console.warn("Kopie", e); ohneKopie.push(`„${ab.name}“ in „${t.kopie}“`); } }
      }
      if (auf) {
        // Die E-Mail hängt an: abgelegte .eml nutzen, sonst eigene Kopie im Kalender-Ordner
        let eml = abgelegt.find((x) => x.art === "mail");
        if (!eml) { await OD.ordnerSicher(CFG.kalenderAnhaenge); const erg = await OD.hochladen(CFG.kalenderAnhaenge, await OUTLOOK.emlDatei(m, emlName)); eml = { id: erg?.id || "", name: erg?.name || emlName, ordner: CFG.kalenderAnhaenge }; }
        const bezug = { art: "mail", id: eml.id, name: eml.name, ordner: eml.ordner, titel: m.subject || "E-Mail" }, wohin = abgelegt.length ? `Abgelegt: ${abgelegt.map((x) => `${x.name} → ${x.ordner}${x.kopie ? ` (Kopie: ${x.kopie.ordner})` : ""}`).join("; ")}` : "";
        // C157: einzeln abgelegte Anhänge hängen ebenfalls an der Aufgabe
        const anlagen = abgelegt.filter((x) => x.art !== "mail" && x.id).map((x) => ({ art: "datei", id: x.id, name: x.name, ordner: x.ordner }));
        if (auf.ergaenzt) await kalenderErgaenzen("Post", auf.ergaenzt, [bezug, ...anlagen], wohin);
        else await kalenderSchreiben("Post", { titel: auf.titel.slice(0, 140), datum: auf.frist, bereich: auf.bereich, notiz: [auf.notiz && `${auf.notiz}\n`, mailVon, wohin].filter(Boolean).join("\n"), bezug, anlagen });
      }
      const adr = lieferant ? "" : String(absender.address || "").toLowerCase(), dom = adr.includes("@") && !FREEMAIL.test(adr) ? "@" + adr.split("@")[1] : "";
      // Gemerkt wird der häufigste Ordner; bei Gleichstand der des ersten Anhangs, denn er ist das eigentliche Dokument
      const oft = (o) => abgelegt.filter((x) => x.ordner === o).length;
      const haupt = [...abgelegt].sort((x, y) => oft(y.ordner) - oft(x.ordner) || (x.art === "mail") - (y.art === "mail"))[0]?.ordner || "";
      const mitMail = abgelegt.some((x) => x.art === "mail"), mitAnh = abgelegt.some((x) => x.art === "anhang");
      const tat = abgelegt.length ? { tu: "ablage", ordner: haupt, teile: mitMail && mitAnh ? "alles" : mitAnh ? "anhang" : "mail", aufgabe: !!auf, bereich: auf?.bereich || "", archiv, namen: abgelegt.filter((x) => x.art === "anhang").map((x) => x.name),
          ersetzt: g.filter((t) => t.art === "anhang").map((t) => (namePasst.has(t.anh.id) && belegNamen[t.anh.id] !== t.name ? belegNamen[t.anh.id] : null)) }
        : auf ? { tu: "aufgabe", aufgabe: true, bereich: auf.bereich, archiv } : { tu: "archiv" };
      if (abgelegt.length || auf) await statusAendern((s) => {
        if (haupt) s.mailOrdner = { ...(s.mailOrdner || {}), ...(adr ? { [adr]: haupt } : {}), ...(dom ? { [dom]: haupt } : {}) };
        s.protokoll.push({ zeit: new Date().toISOString(), id: "mail:" + m.id, von: m.subject || "E-Mail", nach: abgelegt.map((x) => x.name).join(", "), ordner: haupt || undefined, teile: abgelegt.length ? abgelegt.map((x) => ({ name: x.name, ordner: x.ordner, zweitordner: x.kopie?.ordner })) : undefined, kalender: auf ? true : undefined, ergaenzt: auf?.ergaenzt ? true : undefined, archiviert: archiv || undefined, todo: false, test: false, wer: konto()?.name || "", mail: true });
        LERNEN.eintragen(s, m, lieferant ? { lieferant } : absender, tat);
        if (gelesen && buchung) try { BELEGWISSEN.lernen(s, gelesen, belegBestaetigt(buchung)); } catch (e) { console.warn("Lieferantenwissen", e); }
      }).then(() => { MERK.abgleich(); });
      // Beleg in der EÜR ist der Anhang im Business-Ordner, sonst die E-Mail selbst
      // C263: Liegt nur die Kopie im Business-Ordner, ist sie der Beleg; kam sie nicht an, die erste Ablage
      const belege = abgelegt.flatMap((x) => EUER.business(x.ordner) ? [x] : EUER.business(x.kopieZiel || "") ? [{ ...x, ...x.kopie }] : []);
      const beleg = buchung && belege.sort((a, b) => (a.art === "mail") - (b.art === "mail"))[0];
      const eu = beleg ? await euerNachAblage(buchung, `${beleg.ordner}/${beleg.name}`) : null;
      const kopien = abgelegt.filter((x) => x.kopie).length;
      const text = [abgelegt.length ? `${abgelegt.length === 1 ? "1 Teil" : abgelegt.length + " Teile"} abgelegt` : "", kopien ? `${kopien} ${kopien === 1 ? "Kopie" : "Kopien"}` : "", auf ? (auf.ergaenzt ? "Aufgabe wird ergänzt" : "Aufgabe im Kalender") : "", eu?.text || "", archiv ? "archiviert" : ""].filter(Boolean).join(", ");
      if (archiv) { await OUTLOOK.archivieren(m.id); if (tat.tu === "archiv") LERNEN.merken(m, absender, tat); nachArchiv(text); } else nachOhneArchiv(text);
      const probleme = [ohneKopie.length ? `Abgelegt, aber die Kopie fehlt: ${ohneKopie.join(", ")}. Bitte im OneDrive von Hand kopieren.` : "", eu?.fehler || ""].filter(Boolean);
      if (probleme.length) status(probleme.join(" "), true);
    } catch (e) { fehler(e); }
  });
}
// C131: Anhänge der Original-Mail (ohne eingebettete Bilder); schon gelesene wiederverwenden
async function originalAnhaenge(m) {
  if (!m.hasAttachments) return [];
  if (!m._anh) { try { m._anh = await OUTLOOK.anhaenge(m.id); } catch { m._anh = null; return []; } }
  return m._anh || [];
}
// entfernen = beim Entwurf (C153): Knopf je Anhang zum Entfernen, alle Arten zeigen (auch Links und angehängte Mails)
async function anhaengeZeigen(m, dlg, entfernen = null) {
  const box = $("#p-anh", dlg);
  let liste;
  try { liste = m._anh = await OUTLOOK.anhaenge(m.id, !!entfernen); } catch (e) { box.innerHTML = `<p class="hinweis">Anhänge konnten nicht gelesen werden.</p>`; return; }
  if (entfernen) { box.hidden = !liste.length; if (!liste.length) { box.innerHTML = ""; return; } }
  if (!liste.length) { box.previousElementSibling?.remove(); box.remove(); return; }
  const kachel = (a, i) => `<button type="button" class="anh-kachel" data-anh="${i}" title="${esc(a.name)} öffnen">${anhangBild(a.name, a.contentType)}<span class="anh-name">${esc(a.name)}</span><small>${groesseText(a.size)}</small></button>`;
  box.innerHTML = liste.map((a, i) => entfernen ? `<div class="anh-huelle">${kachel(a, i)}<button type="button" class="anh-weg" data-anh-weg="${i}" aria-label="${esc(a.name)} entfernen">✕</button></div>` : kachel(a, i)).join("");
  $$("[data-anh-weg]", box).forEach((b) => b.addEventListener("click", () => entfernen(liste[+b.dataset.anhWeg])));
  const istDatei = (x) => !x["@odata.type"] || x["@odata.type"] === "#microsoft.graph.fileAttachment";
  // Fotos: echtes Vorschaubild statt Symbol (nur kleine Dateien)
  liste.forEach(async (a, i) => {
    if (!istDatei(a) || anhangArt(a.name, a.contentType).k !== "bild" || (a.size || 0) > 4 * 1048576 || /heic|heif|tiff?/i.test(a.name)) return;
    try {
      const blob = await OUTLOOK.anhang(m.id, a.id); const url = URL.createObjectURL(blob);
      const bild = $(`[data-anh="${i}"] .anh-bild`, box); if (bild) { bild.classList.add("foto"); bild.style.backgroundImage = `url("${url}")`; }
    } catch { /* Symbol bleibt */ }
  });
  // Antippen zeigt den Anhang im Vollbild (C148); was sich nicht anzeigen lässt, kann dort heruntergeladen werden
  $$("[data-anh]", box).forEach((b) => b.addEventListener("click", () => {
    const x = liste[+b.dataset.anh];
    if (!istDatei(x)) { status("Diesen Anhang (Link oder angehängte E-Mail) zeigt nur Outlook an.", true); return; }
    const quelle = (y) => ({ name: y.name, typ: y.contentType, holen: () => anhangHolen(m, y) });
    // Fotos, Videos und Ton im Medien-Player (C118), alle aus dieser Mail zum Durchwischen; PDF und Text wie bisher
    const medien = window.RB_MEDIEN ? liste.filter((y) => istDatei(y) && RB_MEDIEN.istMedium({ name: y.name || "", typ: y.contentType })) : [];
    if (medien.includes(x)) return RB_MEDIEN.zeigen(medien.map(quelle), medien.indexOf(x));
    ANZEIGE.vollbild(quelle(x));
  }));
}

/* ---------- Teilen-Menü: Dateien aus anderen Apps (Service Worker legt sie im Cache „scan-geteilt“ ab) ---------- */
async function geteilteHochladen() {
  if (!("caches" in window)) return;
  const c = await caches.open("scan-geteilt");
  const keys = await c.keys();
  if (!keys.length) return;
  const dateien = [];
  for (const k of keys) {
    const r = await c.match(k);
    const name = decodeURIComponent(r.headers.get("X-Name") || "geteilt");
    dateien.push(new File([await r.blob()], name, { type: r.headers.get("Content-Type") || "" }));
  }
  for (const k of keys) await c.delete(k);
  if (location.hash === "#geteilt") history.replaceState(null, "", "#eingang");
  await hochladen(dateien);
}

function binde(main) {
  LERNEN.binden(main);
  $$("[data-mail]", main).forEach((b) => b.addEventListener("click", () => mailOeffnen(b.dataset.mail)));
  $("#post-neu", main)?.addEventListener("click", () => { S.post = null; S.postFehler = false; render(); });
  $("#ein-neu", main)?.addEventListener("click", () => { S.post = null; S.postFehler = false; neuLaden(); });
  $$("[data-ein-filter]", main).forEach((b) => b.addEventListener("click", () => { if (einFilter() === b.dataset.einFilter) return; LS.set("einFilter", b.dataset.einFilter); postNeuZeichnen(); }));
  $$("[data-wartet]", main).forEach((b) => b.addEventListener("click", () => { const d = S.eingang.find((x) => x.id === b.dataset.wartet); if (d) scanOeffnen(d); }));
  const postFiltern = () => {
    const q = ($("#post-suche")?.value || "").trim().toLowerCase(), f = $("[data-post-filter][aria-pressed=true]")?.dataset.postFilter || "alle";
    let sichtbar = 0;
    $$(".post-liste", main).forEach((ul) => { let gruppe = null, inGruppe = 0;
      const abschliessen = () => { if (gruppe) gruppe.hidden = !inGruppe; };
      [...ul.children].forEach((li) => {
        if (li.classList.contains("post-gruppe")) { abschliessen(); gruppe = li; inGruppe = 0; return; }
        const zeigen = (!q || (li.dataset.such || "").includes(q)) && (f === "alle" || (f === "ungelesen" ? li.dataset.ungelesen === "1" : li.dataset.anhang === "1"));
        li.hidden = !zeigen; if (zeigen) { inGruppe++; sichtbar++; }
      }); abschliessen(); });
    const nichts = $("#post-nichts", main); if (nichts) nichts.hidden = sichtbar > 0;
  };
  $("#post-suche", main)?.addEventListener("input", postFiltern);
  $$("[data-post-filter]", main).forEach((b) => b.addEventListener("click", () => { $$("[data-post-filter]").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); postFiltern(); }));
  steuerBinden(main);
  euerBinden(main);
  vertragBinden(main);
  $$("[data-post-ordner]", main).forEach((b) => b.addEventListener("click", () => { if (postOrdner() === b.dataset.postOrdner) return; LS.set("postOrdner", b.dataset.postOrdner); S.post = null; render(); }));
  $$("[data-gesendet]", main).forEach((b) => b.addEventListener("click", () => gesendetOeffnen(b.dataset.gesendet)));
  $$("[data-entwurf]", main).forEach((b) => b.addEventListener("click", () => ENTWURF.oeffnen(b.dataset.entwurf)));
  $("#outlook-holen", main)?.addEventListener("click", (e) => ausOutlookHolen(e.currentTarget));
  $("#kamera-scan", main)?.addEventListener("click", () => SCANNER.starten());
  $("#ablage-waehlen", main)?.addEventListener("click", () => $("#ablage-datei", main).click());
  $("#ablage-datei", main)?.addEventListener("change", (e) => hochladen(e.target.files));
  $$("[data-pruefen]", main).forEach((b) => b.addEventListener("click", () => { const d = S.eingang.find((x) => x.id === b.dataset.pruefen); if (d) scanOeffnen(d); }));
  $$("[data-todo]", main).forEach((b) => b.addEventListener("click", () => { const d = S.offen.find((x) => x.id === b.dataset.todo); if (d) todoBlatt(d); }));
  $("#m-test", main)?.addEventListener("click", async () => {
    const an = testmodus();
    if (an && !(await frage("Testmodus ausschalten?", "Danach werden Dateien beim Bestätigen wirklich umbenannt und verschoben – für Peter und Jana.", { ja: "Ausschalten" }))) return;
    try { await statusAendern((s) => { s.testmodus = !an; }); status(an ? "Testmodus aus" : "Testmodus an"); render(); } catch (e) { fehler(e); }
  });
  $("#m-laden", main)?.addEventListener("click", () => neuLaden());
  $("#m-ab", main)?.addEventListener("click", () => AUTH.abmelden());
  $("#m-neu", main)?.addEventListener("click", () => AUTH.neuBestaetigen());
  $$("#m-design button", main).forEach((b) => b.addEventListener("click", () => { LS.set("design", b.dataset.w); window.RB_THEMA?.setzen(b.dataset.w); design(); render(); }));
}

/* ---------- Scanner (C133): scan-live.js nimmt auf und glättet; hier wird bestätigt und abgelegt ----------
   Bis zur Bestätigung liegt das PDF nur im Arbeitsspeicher: nicht auf dem Gerät, nicht im OneDrive. */
/* Originalfotos eines Handy-Scans: unverändert in den Unterordner „Original“ neben dem PDF, gleicher Name.
   Ein Foto: „Name.jpg“, mehrere: „Name - Foto 1.jpg“ … */
const ORIGINAL = "Original";
const ohneEndung = (n) => String(n || "").replace(/\.[^.]+$/, "");
function originalName(pdfName, blob, i, anzahl) {
  const art = { "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heif" }[blob.type] || (/\.(png|webp|heic|heif)$/i.exec(blob.name || "") || [, "jpg"])[1].toLowerCase();
  return `${ohneEndung(pdfName)}${anzahl > 1 ? ` - Foto ${i + 1}` : ""}.${art}`;
}
async function originaleHochladen(d, ordner, pdfName, melden) {
  const n = d.fotos.length; d.fotosDa = d.fotosDa || 0; if (d.fotosDa >= n) return;
  try {
    const ziel = `${ordner}/${ORIGINAL}`; await OD.ordnerSicher(ziel);
    for (let i = d.fotosDa; i < n; i++) {
      const b = d.fotos[i]; melden(`Originalfoto ${i + 1} von ${n} wird abgelegt …`);
      const erg = await OD.hochladen(ziel, new File([b], originalName(pdfName, b, i, n), { type: b.type || "image/jpeg" })); if (!erg) throw new Error("keine Bestätigung vom OneDrive");
      d.fotosDa = i + 1;
    }
  } catch (e) { if (e instanceof NichtAngemeldet) throw e; throw new Error(`Das PDF ist abgelegt, aber ${n - d.fotosDa} von ${n} Originalfotos fehlen noch. Bitte noch einmal antippen. (${e.message || e})`); }
}
// Scan lag erst im Eingang: seine Originalfotos ziehen mit um und bekommen den neuen Namen. Gibt einen Fehler zurück, statt die Ablage zu stoppen.
async function originaleVon(name) {
  if (!/ Kamera-Scan \d{4}/.test(name || "")) return [];
  const kern = ohneEndung(name);
  return (await OD.dateien(`${CFG.eingang}/${ORIGINAL}`)).filter((f) => { const k = ohneEndung(f.name); return k === kern || (k.startsWith(kern + " - Foto ") && /^\d+$/.test(k.slice(kern.length + 8))); });
}
async function originaleMitnehmen(alt, ordner, neu) {
  try {
    const kern = ohneEndung(alt), l = await originaleVon(alt);
    if (!l.length) return null;
    const ziel = await OD.ordnerSicher(`${ordner}/${ORIGINAL}`);
    for (const f of l) await OD.verschieben(f.id, ziel, ohneEndung(neu) + f.name.slice(kern.length));
    return null;
  } catch (e) { return e; }
}
/* C147: Aus einem Scan per E-Mail antworten. Empfänger aus dem Text ist nur ein Vorschlag; gesendet wird erst nach
   dem Fenster „Vor dem Senden“ (Aufgabe, Ablage). Das Schreiben selbst bleibt im Eingang, bis es abgelegt ist. */
const MAIL_ADR = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/gi;
function scanAntworten(d, v, direkt = false) {
  const andere = S.eingang.filter((x) => x.id !== d.id), betreff = (v.dateiname || d.name).replace(/\.[a-z0-9]{2,5}$/i, "").replace(/^\d{4}-\d{2}-\d{2}\s+/, "");
  const dlg = blattOeffnen(blattHtml("Per E-Mail antworten", `
    <div class="feldgruppe">${feldText("s-an", "An", "", 'type="email" multiple inputmode="email" list="s-adr" placeholder="name@beispiel.de"')}${feldText("s-betreff", "Betreff", betreff)}</div><datalist id="s-adr"></datalist>
    <p class="hinweis" id="s-hinweis">Adresse wird im Dokument gesucht …</p>
    <textarea class="post-antwort" id="s-text" rows="9" aria-label="Text">${esc(`Sehr geehrte Damen und Herren,\n\n\n\nGruß\n${konto()?.name || ""}`)}</textarea>
    <h3 class="post-abschnitt">${ic("anhang")}Anhänge</h3>
    <div class="an-liste">${[d, ...andere].map((x, i) => `<label class="an-zeile"${i > 5 ? " data-mehr hidden" : ""}><input type="checkbox" data-s-datei="${esc(x.id)}" ${i ? "" : "checked"}> <span>${esc(x.name)}</span> <small>${groesseText(x.size)}</small></label>`).join("")}</div>
    ${andere.length > 5 ? `<button type="button" class="knopf-klein" id="s-mehr">Weitere ${andere.length - 5} Dateien zeigen</button>` : ""}`,
    `<button type="button" class="knopf knopf-zu" id="s-zurueck" aria-label="Zurück">‹</button><button type="button" class="knopf" id="s-entwurf">Entwurf</button><button type="submit" class="knopf primaer" id="s-senden">Senden …</button>`, "sform"));
  $("#s-zurueck", dlg).addEventListener("click", () => direkt ? dlg.close() : pruefen(d));
  $("#s-mehr", dlg)?.addEventListener("click", (e) => { $$("[data-mehr]", dlg).forEach((x) => { x.hidden = false; }); e.currentTarget.remove(); });
  scanText(d).catch(() => {}).then(() => REGELN.textVon(d)).then((t) => {
    const ich = String(konto()?.mail || "").toLowerCase(), adr = [...new Set((`${t?.von || ""} ${t?.text || ""}`.match(MAIL_ADR) || []).map((x) => x.toLowerCase()))].filter((x) => x !== ich);
    const feld = $("#s-an", dlg), h = $("#s-hinweis", dlg); if (!feld || !h) return;
    $("#s-adr", dlg).innerHTML = adr.map((x) => `<option value="${esc(x)}">`).join("");
    if (adr.length && !feld.value) feld.value = adr[0];
    h.textContent = !adr.length ? "Im Dokument wurde keine E-Mail-Adresse gefunden." : `Adresse aus dem Dokument gelesen – bitte prüfen.${adr.length > 1 ? ` Weitere: ${adr.slice(1, 4).join(", ")}` : ""}`;
  }).catch(() => { const h = $("#s-hinweis", dlg); if (h) h.textContent = "Das Dokument konnte nicht nach einer Adresse durchsucht werden."; });
  const lesen = () => {
    const an = $("#s-an", dlg).value.split(/[;,\s]+/).filter(Boolean), text = $("#s-text", dlg).value.trim(), titel = $("#s-betreff", dlg).value.trim();
    const falsch = an.find((x) => x.replace(MAIL_ADR, "") !== "");
    if (!an.length || falsch) { status(falsch ? `„${falsch}“ ist keine gültige E-Mail-Adresse.` : "Bitte einen Empfänger eintragen.", true); $("#s-an", dlg).focus(); return null; }
    if (!titel) { status("Bitte einen Betreff eintragen.", true); $("#s-betreff", dlg).focus(); return null; }
    return { an, text, titel, dateien: $$("[data-s-datei]", dlg).filter((x) => x.checked).map((x) => S.eingang.find((y) => y.id === x.dataset.sDatei)).filter(Boolean) };
  };
  const knoepfe = (aus) => $$(".blatt-leiste button", dlg).forEach((b) => { b.disabled = aus; });
  // Alle Dateien lesen, bevor in Outlook etwas entsteht; ein halber Entwurf wird benannt statt still liegen gelassen
  const anlegen = async (e) => {
    const teile = [];
    for (const x of e.dateien) { status(`Datei wird gelesen: ${x.name}`); teile.push(await OD.inhalt(x)); }
    status("Entwurf wird angelegt …");
    const entwurf = await OUTLOOK.neuerEntwurf(e.an, e.titel, e.text);
    try { for (const t of teile) { status(`Anhang: ${t.name}`); await OUTLOOK.anhangAnfuegen(entwurf.id, t, t.name, t.type); } }
    catch (err) { throw new Error(`${err.message} Nicht gesendet; der unvollständige Entwurf liegt unter Post › Entwürfe.`); }
    return entwurf;
  };
  $("#s-entwurf", dlg).addEventListener("click", async () => {
    const e = lesen(); if (!e) return;
    knoepfe(true);
    try { await anlegen(e); if (S.postVon === "entwuerfe") S.post = null; dlg.close(); status("Entwurf gespeichert, siehe Post › Entwürfe"); } catch (err) { knoepfe(false); fehler(err); }
  });
  $("#sform", dlg).addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const e = lesen(); if (!e) return;
    const an = e.an.join(", ");
    const w = await sendenFragen({ betreff: e.titel, an, vorschlag: v.zielordner ? { pfad: v.zielordner, grund: "wie das Schreiben" } : mailOrdnerVorschlag(e.an[0], v.absender, e.titel) });
    if (!w) { status("Nicht gesendet."); return; }
    knoepfe(true);
    let erg, entwurf;
    try {
      entwurf = await anlegen(e);
      status("Wird gesendet …");
      if (w.wahl !== "keine") await OUTLOOK.kennzeichnen(entwurf.id, w.wahl).catch(() => {});
    } catch (err) { knoepfe(false); fehler(err); return; }
    try { erg = await sendenUndAblegen(entwurf, w.ordner, e.an[0], w.dateiname); }
    catch (err) { dlg.close(); fehler(new Error(`${err.message || err} – der Entwurf liegt unter Post › Entwürfe.`)); return; }
    let ohneAufgabe = false;
    if (w.wahl !== "keine") {
      const bezug = gesendetBezug(erg, e.titel);
      try { if (w.ergaenzt) await kalenderErgaenzen("Post", w.ergaenzt, [bezug]); else await kalenderSchreiben("Post", { titel: `Nachhaken: ${e.titel} (${an})`.slice(0, 140), datum: w.wahl, notiz: `Gesendet ${mailDatum(new Date().toISOString())} an ${an}`, ...(bezug ? { bezug } : {}) }); }
      catch { ohneAufgabe = true; }
    }
    pruefen(d);   // Das Schreiben ist noch nicht abgelegt. Fenster offen lassen: Schließen und gleich wieder Öffnen löst die Zurück-Geste aus
    status(ohneAufgabe ? "Gesendet, aber die Aufgabe konnte nicht angelegt werden." : `${sendText(w.wahl, erg, w.ordner, w.ergaenzt)}. Jetzt noch das Schreiben ablegen.`, ohneAufgabe || !!(w.ordner && !erg.abgelegt));
  });
}
/* C240: Neuer Scan in den Scan-Ordner, ohne dass schon etwas entschieden wird. Dort greifen Regeln und Claude wie beim ScanSnap;
   Ablegen, E-Mail und Aufgabe folgen später aus der Liste. Ein zweiter Versuch lädt nur nach, was noch fehlt. */
async function scanSichern(d, melden) {
  if (!d.imEingang) {
    const jetzt = new Date(), name = `${heuteIso()} Kamera-Scan ${String(jetzt.getHours()).padStart(2, "0")}${String(jetzt.getMinutes()).padStart(2, "0")}.pdf`;
    const erg = await OD.hochladen(CFG.eingang, new File([d.neu], name, { type: "application/pdf" }), (a) => melden(`Hochladen ${Math.round(a * 100)} %`));
    d.imEingang = erg?.name || name;
    if (erg?.id && d.beleg !== undefined) REGELN.textMerken(erg.id, { text: d.text || "", beleg: d.beleg });   // schon gelesen, nicht noch einmal lesen
  }
  await originaleHochladen(d, CFG.eingang, d.imEingang, melden);
}
async function scanGesichert() {
  if (einFilter() === "mail") LS.set("einFilter", "alle");   // sonst wäre der neue Scan ausgeblendet
  status("Liegt im Scan-Ordner. Antippen für Ablegen, E-Mail oder Aufgabe."); await neuLaden();
}

/* ---------- Meldungen ---------- */
function status(t, istFehler = false) {
  const el = $("#meldung");
  el.textContent = t; el.classList.toggle("fehler", istFehler); el.classList.add("an");
  const blatt = $("dialog[open] .blatt-meldung"); if (blatt) { blatt.textContent = t; blatt.classList.toggle("neg", istFehler); }   // die Meldung unten liegt hinter dem Vollbild-Scanner
  clearTimeout(status.t);
  if (window.RB_MELDUNG) RB_MELDUNG.unten(el, t, istFehler); else status.t = setTimeout(() => el.classList.remove("an"), istFehler ? 6000 : 2200);
}
function fehler(e) {
  console.error(e);
  if (e instanceof NichtAngemeldet) { zeigeLogin("Die Anmeldung ist abgelaufen. Bitte erneut anmelden."); return; }
  status(e.message || String(e), true);
}
function standAktuell() {
  const n = S.eingang.length, o = S.offen.length;
  $("#stand").textContent = `${n} ${n === 1 ? "Scan" : "Scans"} · ${o} offen`;
}

/* ---------- Darstellung ---------- */
// Touch-Geräte zusätzlich per Skript erkennen (manche melden keinen groben Zeiger)
document.documentElement.classList.toggle("touch", matchMedia("(pointer: coarse)").matches || (navigator.maxTouchPoints > 0 && !matchMedia("(hover: hover)").matches));
function design() {
  const d = LS.get("design", "dunkel"), root = document.documentElement;
  if (d === "dunkel") root.setAttribute("data-theme", "dark");
  else if (d === "hell") root.setAttribute("data-theme", "light");
  else if (window.RB_THEMA) RB_THEMA.anwenden(); else root.removeAttribute("data-theme");
  const dunkel = d === "dunkel" || (d === "automatisch" && matchMedia("(prefers-color-scheme: dark)").matches);
  $('meta[name="theme-color"]').setAttribute("content", dunkel ? "#151515" : "#ffffff");
}
design();

/* ---------- Start ---------- */
function zeigeLogin(text) {
  $("#stand").textContent = ""; $(".nav").hidden = true; $("#werkzeug").hidden = true; masse();
  $("#inhalt").innerHTML = `<div class="login">
    <img src="icons/icon-192.png" alt="" width="72" height="72" style="border-radius:18px;margin:0 auto 18px;display:block">
    <h2>Anmelden</h2>
    <p>${esc(text || "Mit dem Microsoft-Konto anmelden. Die Scans kommen direkt aus dem OneDrive.")}</p>
    <button class="knopf primaer" id="btn-login">Mit Microsoft anmelden</button></div>`;
  $("#btn-login").addEventListener("click", () => AUTH.anmelden());
}
async function neuLaden() {
  try { await allesLaden(); render(); regelnAnwenden(); ordnerAbgleichen(); bestandLernen(); }
  catch (e) { if (e instanceof NichtAngemeldet) zeigeLogin(); else fehler(e); }
}
// Regeln: für Scans ohne Claude-Vorschlag sofort einen Vorschlag aus bisherigen Ablagen bilden (kein Verbrauch, nichts wird bewegt)
async function regelnAnwenden() {
  if (!window.REGELN) return;
  if (S.regelLaeuft) { S.regelNochmal = true; return; }   // der laufende Durchgang kennt das eben Gelernte noch nicht
  for (const [id, r] of Object.entries(S.regel)) if (S.regelAlt?.has(r.absender)) delete S.regel[id];
  S.regelAlt = null;
  const ids = new Set(S.eingang.map((d) => d.id));
  for (const id of Object.keys(S.regel)) if (!ids.has(id)) delete S.regel[id];
  const l = S.vorschlaege?.vorschlaege || [];
  const istClaude = (d) => l.some((v) => v.id === d.id || v.datei === d.name);
  const offen = S.eingang.filter((d) => !istClaude(d) && !S.regel[d.id]);
  if (!offen.length) return;
  S.regelLaeuft = true;
  const neuZeichnen = () => { if (zeigtPost() && postOrdner() === "eingang" && !blattOffen()) postNeuZeichnen(); };
  try { await REGELN.anwenden(offen, MERK.statusHeute(), S.vorschlaege, istClaude, (erg) => { Object.assign(S.regel, erg); neuZeichnen(); }, ordnerListe()); }
  catch (e) { console.warn("Regeln", e); }
  finally { S.regelLaeuft = false; neuZeichnen(); }
  if (S.regelNochmal) { S.regelNochmal = false; return regelnAnwenden(); }
}
// Verschobene oder umbenannte Ordner erkennen (C146); ändert sich ein Vorschlag, wird neu gezeichnet
async function ordnerAbgleichen() {
  if (!(await MERK.abgleich())) return;
  S.regel = {}; if (!blattOffen()) render(); regelnAnwenden();
}
// C224: Themen aus den Dateinamen im Archiv lernen (nur lesend, höchstens einmal am Tag); gibt es Neues, Scans noch einmal ansehen
async function bestandLernen() {
  if (!S.eingang?.length) return;
  try { if (!(await BESTAND.laden(ordnerListe()))) return; } catch (e) { console.warn("Archiv", e); return; }
  while (S.regelLaeuft) await new Promise((r) => setTimeout(r, 200));   // sonst schriebe der laufende Durchgang noch Vorschläge ohne Archiv
  S.regel = {}; if (!blattOffen()) render(); regelnAnwenden();
}
async function start() {
  $("#stand").textContent = "Laden …";
  try {
    await AUTH.rueckkehr();
    if (!LS.get("token", null)) { zeigeLogin(); return; }
    await allesLaden();
    render();
    regelnAnwenden(); ordnerAbgleichen(); bestandLernen();
    geteilteHochladen().catch(fehler);
  } catch (e) {
    if (e instanceof NichtAngemeldet) zeigeLogin();
    else if (e instanceof TypeError || navigator.onLine === false) ohneNetz();
    else zeigeLogin("Fehler: " + (e.message || e));
  }
}
// Ohne Netz: angemeldet bleiben, nicht zur Anmeldung schicken; sobald Netz da ist, neu starten
function ohneNetz() {
  $("#stand").textContent = "Offline";
  $("#inhalt").innerHTML = `<div class="login"><h2>Kein Netz</h2>
    <p>Das Büro arbeitet direkt mit OneDrive und dem Postfach (ablegen, verschieben, Post). Das geht nur mit Netz. Sie bleiben angemeldet. Sobald wieder Netz da ist, lädt das Büro von selbst.</p>
    <p>Notizen und Aufgaben können Sie ohne Netz im Kalender oder in Familie eintragen. Sie werden später nachgetragen.</p></div>`;
}
addEventListener("online", () => { if (!S.status) start(); });

addEventListener("hashchange", () => { S.postFehler = false; render(); scrollTo(0, 0); auftragAusfuehren(); });
// Beim Zurückkehren in die App frisch laden (nicht, solange ein Blatt offen ist)
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && S.status && !blattOffen() && Date.now() - S.geladenUm > 60 * 1000) neuLaden();
  if (!document.hidden) { postAbgleich(); BAUM.auffrischen(); }
});
addEventListener("online", postAbgleich);
if (!location.hash) alteAdresse();
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
start();
