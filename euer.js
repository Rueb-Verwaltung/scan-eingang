/* Büro – EÜR (C105 Stufe 1): Einnahmenüberschussrechnung für das Gewerbe.
   Führend ist die Excel „<CFG.eurOrdner>/<Jahr> Business Buchhaltung.xlsx“. Die App liest daraus und trägt Zeilen ein,
   gerechnet wird nur in Excel. Belege aus dem Posteingang: Liegt der Zielordner unter „Business“, erscheinen die
   EÜR-Felder im selben Ablage-Fenster. Privates bleibt unberührt. Ohne Bestätigung wird nichts gebucht. */
"use strict";

const EUER_TAB = { aus: "Tabelle_Ausgaben", ein: "Tabelle_Einnahmen", kst: "Tabelle_Kostenstellen", art: "Tabelle_Kostenarten", schl: "Tabelle_Steuerschlüssel" };
// Spaltennamen je Richtung; Einnahmen haben weder Kostenart noch Anteil
const EUER_SP = {
  aus: { nr: "Belegnummer", datum: "Belegdatum", zahl: "Zahldatum", name: "Lieferant", text: "Buchungstext", kst: "Kostenstelle", art: "Kostenart", betrag: "Betrag brutto", satz: "Steuersatz", schl: "Steuerschlüssel", leist: "Leistungsdatum", anteil: "Anteil betrieblich", beleg: "Beleg", bem: "Bemerkung" },
  ein: { nr: "Rechnungsnummer", datum: "Rechnungsdatum", zahl: "Zahldatum", name: "Kunde", text: "Buchungstext", kst: "Kostenstelle", betrag: "Betrag brutto", satz: "Steuersatz", schl: "Steuerschlüssel", leist: "Leistungsdatum", beleg: "Beleg", bem: "Bemerkung" },
};
const EUER_ERGEBNIS = { aus: "Betriebsausgabe", ein: "Betriebseinnahme" };
const isoAusExcel = (n) => (typeof n === "number" && n > 0 ? new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 864e5).toISOString().slice(0, 10) : "");
const eurEu = (n) => (typeof n === "number" ? n.toLocaleString("de-DE", { style: "currency", currency: "EUR" }) : "–");
const prozentEu = (n) => (typeof n === "number" ? `${(n * 100).toLocaleString("de-DE", { maximumFractionDigits: 1 })} %` : "offen");
function zahlEu(t) {
  let s = String(t ?? "").replace(/[\s€%]/g, "").replace(/−/g, "-");
  if (!s) return null;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", "."); else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}
class EuerDoppelt extends Error {}
class EuerUnklar extends Error {}   // C162: geschrieben, aber nicht nachprüfbar – nie zum Nachtragen auffordern
const euerPause = (ms) => new Promise((ok) => setTimeout(ok, ms));

const EUER = {
  ordner: () => CFG.eurOrdner || "Rüb/Business/Buchhaltung",
  datei: (jahr) => `${EUER.ordner()}/${jahr} Business Buchhaltung.xlsx`,
  business: (pfad) => /(^|\/)business(\/|$)/i.test(String(pfad || "").trim()),
  async jahre() {
    const j = await graph(`${pfadUrl(EUER.ordner())}:/children?$select=name,file&$top=200`);
    return (j?.value || []).map((x) => /^(\d{4}) Business Buchhaltung\.xlsx$/i.exec(x.name)?.[1]).filter(Boolean).map(Number).sort((a, b) => b - a);
  },
  async mappe(jahr) {
    const el = await OD.element(EUER.datei(jahr));
    if (!el?.file) throw new Error(`Für ${jahr} gibt es noch keine EÜR-Datei („${jahr} Business Buchhaltung.xlsx“).`);
    return { id: el.id, webUrl: el.webUrl || "", url: `${GRAPH}/items/${encodeURIComponent(el.id)}/workbook` };
  },
  async tabelle(m, name) {
    const r = await graph(`${m.url}/tables/${encodeURIComponent(name)}/range?$select=address,values,formulas`);
    if (!r?.values) throw new Error(`Tabelle „${name}“ fehlt in der EÜR-Datei.`);
    const spalten = r.values[0].map(String);
    const zeilen = r.values.slice(1).map((w, i) => ({ nr: i, werte: Object.fromEntries(spalten.map((s, k) => [s, w[k]])), formeln: Object.fromEntries(spalten.map((s, k) => [s, (r.formulas?.[i + 1] || w)[k]])) }));
    const [blatt, bereich] = String(r.address || "").split("!"), kopf = /^\$?([A-Z]+)\$?(\d+):\$?([A-Z]+)/.exec(bereich || "");
    return { name, spalten, zeilen, blatt: (blatt || "").replace(/^'|'$/g, ""), kopf };
  },
  // Eine Zeile über ihre Adresse schreiben; null lässt die Zelle, wie sie ist (Formeln bleiben)
  async schreiben(m, t, nr, zeile) {
    if (!t.kopf) throw new Error("Die Stelle in der Excel ließ sich nicht bestimmen.");
    const n = +t.kopf[2] + 1 + nr;
    return graph(`${m.url}/worksheets/${encodeURIComponent(t.blatt)}/range(address='${t.kopf[1]}${n}:${t.kopf[3]}${n}')`, { method: "PATCH", body: { values: [zeile] } });
  },
  // Leere Startzeile einer frischen Tabelle zählt nicht als Buchung
  belegt: (t) => t.zeilen.filter((z) => (t.name === EUER_TAB.kst ? z.werte.Kostenstelle : z.werte["Betrag brutto"]) !== "" ),
  async laden(jahr) {
    const m = await EUER.mappe(jahr);
    const [aus, ein, kst, art, schl, ueb] = await Promise.all([EUER.tabelle(m, EUER_TAB.aus), EUER.tabelle(m, EUER_TAB.ein), EUER.tabelle(m, EUER_TAB.kst), EUER.tabelle(m, EUER_TAB.art), EUER.tabelle(m, EUER_TAB.schl).catch((e) => ({ fehler: e })),
      graph(`${m.url}/worksheets/${encodeURIComponent("Übersicht")}/range(address='A1:B40')?$select=values`)]);
    const u = {}; for (const [a, b] of ueb?.values || []) if (a) u[String(a).replace(/:\s*$/, "")] = b;
    // Dateien mit Steuerschlüssel: Satz und Kennzahlen rechnet Excel, die App trägt nur den Schlüssel ein
    const mitSchl = aus.spalten.includes("Steuerschlüssel");
    if (mitSchl && schl.fehler) throw schl.fehler;
    return { jahr, m, aus, ein, kst, art, schl: mitSchl ? schl : null, u };
  },
  // Neue Zeile anhängen. Rechenspalten übernehmen die Formel der ersten Zeile, damit nur Excel rechnet.
  async anhaengen(m, name, werte) {
    const t = await EUER.tabelle(m, name);
    const url = `${m.url}/tables/${encodeURIComponent(name)}`;
    const fremd = Object.keys(werte).filter((k) => !t.spalten.includes(k));
    if (fremd.length) throw new Error(`Spalte nicht gefunden: ${fremd.join(", ")}`);
    const leer = t.zeilen.length === 1 && !EUER.belegt(t).length;
    const rechnet = (s) => { const f = t.zeilen[0]?.formeln[s]; return s !== "Anteil betrieblich" && typeof f === "string" && f.startsWith("=") ? f : null; };
    const zeile = t.spalten.map((s) => (s in werte ? werte[s] : leer ? null : rechnet(s)));
    if (leer) { await EUER.schreiben(m, t, 0, zeile); return 0; }
    const r = await graph(`${url}/rows/add`, { method: "POST", body: { values: [zeile] } });
    return r?.index ?? t.zeilen.length;
  },
  // Eingaben → Excel-Zellen. Texte, die Excel als Formel lesen würde, werden als Text geschrieben.
  zellen(b) {
    const sp = EUER_SP[b.richtung], z = {};
    const text = (s) => { const x = String(s || "").trim(); return /^[=+\-@]/.test(x) || /^\d+$/.test(x) ? "'" + x : x; };
    for (const k of ["nr", "name", "text", "kst", "art", "schl", "beleg", "bem"]) if (sp[k] && b[k] !== undefined) z[sp[k]] = text(b[k]);
    for (const k of ["datum", "zahl", "leist"]) if (b[k] !== undefined) z[sp[k]] = b[k] ? excelDatum(b[k]) : "";
    if (b.betrag !== undefined) z[sp.betrag] = b.betrag;
    if (b.satz !== undefined) z[sp.satz] = b.satz;
    // Anteil leer = der Anteil der Kostenstelle gilt, auch wenn er später geändert wird
    if (sp.anteil && b.anteil !== undefined) z[sp.anteil] = b.anteil === null ? `=SUMIFS(${EUER_TAB.kst}[Standard-Anteil],${EUER_TAB.kst}[Kostenstelle],[@Kostenstelle])` : b.anteil;
    return z;
  },
  gleich(b, z) {
    const sp = EUER_SP[b.richtung], w = z.werte, s = (x) => String(x ?? "").trim().toLowerCase();
    if (Math.abs(Number(w[sp.betrag]) - b.betrag) > 0.004) return false;
    if (b.nr && s(w[sp.nr])) return s(b.nr) === s(w[sp.nr]);
    return s(w[sp.name]) === s(b.name) && isoAusExcel(w[sp.datum]) === b.datum && s(w[sp.text]) === s(b.text);
  },
  async buchen(b) {
    const jahr = +(b.zahl || b.datum).slice(0, 4), m = await EUER.mappe(jahr), name = EUER_TAB[b.richtung];
    if (EUER.belegt(await EUER.tabelle(m, name)).some((z) => EUER.gleich(b, z))) throw new EuerDoppelt("Steht schon in der EÜR, nicht noch einmal eingetragen.");
    if (b.neueKst) await EUER.kostenstelle(m, b.kst, b.anteil ?? 1);
    let schreibFehler = null;
    try { await EUER.anhaengen(m, name, EUER.zellen(b)); }
    catch (x) { if (x instanceof NichtAngemeldet) throw x; schreibFehler = x; }
    // Gegenprobe (C162): Entscheidend ist, was in der Excel steht. Microsoft antwortet manchmal mit einem Fehler, obwohl die Zeile
    // geschrieben ist, oder rechnet noch. Deshalb bis zu dreimal zurücklesen und die Zeile am Inhalt erkennen.
    let gelesen = false, zeile = null;
    for (let i = 0; i < 3; i++) {
      if (i) await euerPause(1500);
      try { const t = await EUER.tabelle(m, name); gelesen = true; zeile = EUER.belegt(t).find((z) => EUER.gleich(b, z)) || null; } catch { gelesen = false; continue; }
      if (zeile && typeof zeile.werte[EUER_ERGEBNIS[b.richtung]] === "number") break;
    }
    S.euer = null;
    if (zeile) return { jahr, nr: zeile.nr, hinweis: typeof zeile.werte[EUER_ERGEBNIS[b.richtung]] === "number" ? "" : "Excel hat das Ergebnis der Zeile noch nicht berechnet, bitte dort ansehen." };
    if (!gelesen) throw new EuerUnklar(`Ob die Buchung in der EÜR ${jahr} steht, ließ sich nicht prüfen. Bitte zuerst unter EÜR nachsehen, nicht gleich noch einmal eintragen.`);
    throw schreibFehler || new Error(`Die Zeile steht nicht in der EÜR ${jahr}.`);
  },
  async kostenstelle(m, name, anteil) {
    const t = await EUER.tabelle(m, EUER_TAB.kst);
    if (t.zeilen.some((z) => String(z.werte.Kostenstelle).trim().toLowerCase() === name.trim().toLowerCase())) throw new Error(`Die Kostenstelle „${name}“ gibt es schon.`);
    await EUER.anhaengen(m, EUER_TAB.kst, { Kostenstelle: name.trim(), "Standard-Anteil": anteil === null ? "" : anteil });
    S.euer = null;
  },
  // Bestehende Zeile ändern, nur wenn sie noch so dasteht wie angezeigt (sonst hat jemand in Excel gearbeitet)
  async aendern(m, name, alt, zellen) {
    const t = await EUER.tabelle(m, name), jetzt = t.zeilen[alt.nr];
    if (!jetzt || JSON.stringify(jetzt.werte) !== JSON.stringify(alt.werte)) throw new Error("Die Zeile wurde inzwischen in Excel geändert. Bitte neu laden.");
    await EUER.schreiben(m, t, alt.nr, t.spalten.map((s) => (s in zellen ? zellen[s] : null)));
    S.euer = null;
  },
};

/* ---------- Eingabefelder: gleich im Ablage-Fenster und unter EÜR ---------- */
const euerFelderHtml = (id) => `
  <div class="segment eu-richtung" role="group" aria-label="Art der Buchung"><button type="button" data-eu-r="aus" aria-pressed="true">Ausgabe</button><button type="button" data-eu-r="ein" aria-pressed="false">Einnahme</button></div>
  <div class="feldgruppe">
    <div class="feld"><label for="${id}-betrag">Betrag brutto</label><input id="${id}-betrag" data-eu="betrag" inputmode="text" placeholder="0,00" autocomplete="off" data-kein-diktat></div>
    <div class="feld"><label for="${id}-datum" data-eu-l="datum">Belegdatum</label><input type="date" id="${id}-datum" data-eu="datum"></div>
    <div class="feld"><label for="${id}-zahl">Bezahlt am</label><input type="date" id="${id}-zahl" data-eu="zahl"></div>
    <div class="feld block"><label for="${id}-name" data-eu-l="name">Lieferant</label><input id="${id}-name" data-eu="name" autocomplete="off" data-kein-diktat></div>
    <div class="feld block"><label for="${id}-text">Buchungstext</label><input id="${id}-text" data-eu="text" autocomplete="off"></div>
    <div class="feld block"><label for="${id}-nr" data-eu-l="nr">Belegnummer</label><input id="${id}-nr" data-eu="nr" autocomplete="off" data-kein-diktat></div>
    <div class="feld"><label for="${id}-kst">Kostenstelle</label><select id="${id}-kst" data-eu="kst"><option value="">bitte wählen</option></select></div>
    <div class="feld block" data-eu-f="neu" hidden><label for="${id}-neu">Name der neuen Kostenstelle</label><input id="${id}-neu" data-eu="neu" autocomplete="off"></div>
    <div class="feld" data-eu-f="art"><label for="${id}-art">Kostenart</label><select id="${id}-art" data-eu="art"><option value="">bitte wählen</option></select></div>
    <div class="feld block" data-eu-f="schl" hidden><label for="${id}-schl">Steuerschlüssel</label><select id="${id}-schl" data-eu="schl"><option value="">bitte wählen</option></select></div>
    <div class="feld" data-eu-f="leist" hidden><label for="${id}-leist">Leistung am, falls anderer Monat</label><input type="date" id="${id}-leist" data-eu="leist"></div>
    <div class="feld" data-eu-f="satz"><label for="${id}-satz">Umsatzsteuer</label><select id="${id}-satz" data-eu="satz"><option value="0.19">19 %</option><option value="0.07">7 %</option><option value="0">0 %</option></select></div>
    <div class="feld" data-eu-f="anteil"><label for="${id}-anteil">Betrieblicher Anteil in %</label><input id="${id}-anteil" data-eu="anteil" inputmode="decimal" placeholder="wie Kostenstelle" autocomplete="off" data-kein-diktat></div>
  </div>
  <p class="hinweis" data-eu-hinweis></p>`;

function euerFelder(el, { werte = {}, richtung = "aus" } = {}) {
  const f = (k) => $(`[data-eu="${k}"]`, el), beruehrt = new Set();
  let r = richtung, daten = null; const vorgabe = {};   // zuletzt Vorgegebenes; der Steuerschlüssel aus dem Beleg geht dem der letzten Buchung vor
  const setzen = (k, w) => { const x = f(k); if (x && w !== undefined && w !== null && w !== "" && !beruehrt.has(k)) x.value = w; };
  const hinweis = () => {
    const kst = f("kst").value, k = daten?.kst.zeilen.find((z) => z.werte.Kostenstelle === kst), leer = k && typeof k.werte["Standard-Anteil"] !== "number";
    $('[data-eu-f="neu"]', el).hidden = kst !== "+";
    for (const x of ["art", "anteil"]) $(`[data-eu-f="${x}"]`, el).hidden = r === "ein";
    f("anteil").placeholder = kst === "+" ? "100" : k && !leer ? `${String(Math.round(k.werte["Standard-Anteil"] * 1000) / 10).replace(".", ",")} (Kostenstelle)` : "wie Kostenstelle";
    const t = [], s = daten?.schl?.zeilen.find((z) => z.werte.Schlüssel === f("schl").value)?.werte;
    for (const x of ["schl", "leist"]) $(`[data-eu-f="${x}"]`, el).hidden = !daten?.schl;
    $('[data-eu-f="satz"]', el).hidden = !!daten?.schl;
    if (s?.["Steuer im Betrag"] === "geschuldet") {
      const st = Math.round((zahlEu(f("betrag").value) || 0) * s.Satz * 100) / 100;
      t.push(`Rechnungsbetrag ohne Steuer eintragen. ${st ? eurEu(st) : "Die"} Umsatzsteuer meldest du selbst${daten.u.Kleinunternehmer === "ja" ? ", als Kleinunternehmer ohne Vorsteuerabzug" : ""}.`);
    }
    if (!f("zahl").value) t.push("Ohne Zahldatum zählt die Buchung noch nicht (§ 11 EStG).");
    if (r === "aus" && leer && !f("anteil").value.trim()) t.push(`Für „${kst}“ ist noch kein betrieblicher Anteil festgelegt, die Buchung bleibt offen.`);
    if (r === "aus" && (zahlEu(f("betrag").value) || 0) < 0) t.push("Minusbetrag: Gutschrift, mindert die Ausgaben.");
    $("[data-eu-hinweis]", el).textContent = t.join(" ");
  };
  // Nur Schlüssel der gewählten Richtung; ein unpassender wird beim Wechsel geleert
  const schluessel = () => {
    if (!daten?.schl) return; const x = f("schl"), vor = x.value;
    x.innerHTML = `<option value="">bitte wählen</option>` + daten.schl.zeilen.map((z) => z.werte).filter((w) => w.Schlüssel && w["Für"] === (r === "ein" ? "Einnahme" : "Ausgabe")).map((w) => `<option value="${esc(w.Schlüssel)}">${esc(w.Schlüssel)}: ${esc(w.Bezeichnung)}</option>`).join("");
    x.value = vor; if (x.selectedIndex < 0) x.value = "";
  };
  const zeigen = () => {
    schluessel();
    $$("[data-eu-r]", el).forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.euR === r)));
    $('[data-eu-l="datum"]', el).textContent = EUER_SP[r].datum; $('[data-eu-l="name"]', el).textContent = EUER_SP[r].name; $('[data-eu-l="nr"]', el).textContent = EUER_SP[r].nr;
    hinweis();
  };
  $$("[data-eu-r]", el).forEach((b) => b.addEventListener("click", () => { r = b.dataset.euR; beruehrt.add("r"); zeigen(); }));
  for (const ev of ["input", "change"]) el.addEventListener(ev, (e) => { const k = e.target.dataset?.eu; if (!k) return; beruehrt.add(k); if (k === "name") wieZuletzt(); hinweis(); });
  // Kostenstelle, Kostenart und Steuersatz wie bei der letzten Buchung desselben Namens
  const wieZuletzt = () => {
    const n = f("name").value.trim().toLowerCase().split(/\s+/)[0]; if (!daten || n.length < 3) return;
    const sp = EUER_SP[r], z = EUER.belegt(daten[r]).reverse().find((x) => String(x.werte[sp.name]).toLowerCase().split(/\s+/)[0] === n); if (!z) return;
    setzen("kst", z.werte[sp.kst]); if (sp.art) setzen("art", z.werte[sp.art]); setzen("satz", String(z.werte[sp.satz])); setzen("schl", z.werte[sp.schl]);
    ausBeleg();
  };
  const ausBeleg = () => { if (vorgabe.schl && daten?.schl && r === "aus" && [...f("schl").options].some((o) => o.value === vorgabe.schl)) setzen("schl", vorgabe.schl); if (vorgabe.satz !== undefined) setzen("satz", vorgabe.satz); };
  const vorgeben = (w) => { if (w.richtung && !beruehrt.has("r")) r = w.richtung; Object.assign(vorgabe, w); schluessel(); for (const k of Object.keys(w)) if (k !== "richtung") setzen(k, w[k]); wieZuletzt(); zeigen(); };
  const listen = (d) => {
    daten = d; const kst = f("kst"), art = f("art"), vor = [kst.value, art.value];
    const opt = (liste) => `<option value="">bitte wählen</option>` + liste.map((x) => `<option>${esc(x)}</option>`).join("");
    kst.innerHTML = opt(EUER.belegt(d.kst).map((z) => z.werte.Kostenstelle)) + `<option value="+">+ Neue Kostenstelle …</option>`;
    art.innerHTML = opt(d.art.zeilen.map((z) => z.werte.Kostenart).filter(Boolean));
    if (vor[0]) kst.value = vor[0]; if (vor[1]) art.value = vor[1];
    zeigen();
  };
  zeigen();
  return {
    listen, vorgeben,
    bereit: () => !!daten,
    // Prüft die Eingaben; wirft eine verständliche Meldung
    lesen() {
      const w = (k) => f(k).value.trim(), betrag = zahlEu(w("betrag")), anteil = r === "ein" ? undefined : zahlEu(w("anteil"));
      const nein = (k, t) => { f(k).focus(); throw new Error("EÜR: " + t); };
      if (!daten) throw new Error("EÜR: Die Excel ist noch nicht gelesen. Kurz warten oder das Häkchen entfernen.");
      if (!betrag) nein("betrag", "Bitte den Betrag eintragen, z. B. 34,43.");
      if (!w("datum")) nein("datum", "Bitte das Belegdatum eintragen.");
      if (w("datum") > heuteIso() || w("zahl") > heuteIso()) nein(w("datum") > heuteIso() ? "datum" : "zahl", "Das Datum liegt in der Zukunft.");
      if (!w("name")) nein("name", `Bitte ${r === "ein" ? "den Kunden" : "den Lieferanten"} eintragen.`);
      if (!w("text")) nein("text", "Bitte einen Buchungstext eintragen.");
      if (!w("kst")) nein("kst", "Bitte eine Kostenstelle wählen.");
      if (w("kst") === "+" && !w("neu")) nein("neu", "Bitte den Namen der neuen Kostenstelle eintragen.");
      if (r === "aus" && !w("art")) nein("art", "Bitte eine Kostenart wählen.");
      if (daten.schl && !w("schl")) nein("schl", "Bitte einen Steuerschlüssel wählen.");
      if (w("leist") > heuteIso()) nein("leist", "Das Leistungsdatum liegt in der Zukunft.");
      if (Number.isNaN(anteil) || anteil < 0 || anteil > 100) nein("anteil", "Der Anteil muss zwischen 0 und 100 liegen.");
      return { richtung: r, betrag, datum: w("datum"), zahl: w("zahl"), name: w("name"), text: w("text"), nr: w("nr"), kst: w("kst") === "+" ? w("neu") : w("kst"), neueKst: w("kst") === "+",
        art: r === "aus" ? w("art") : undefined, ...(daten.schl ? { schl: w("schl"), leist: w("leist") } : { satz: Number(w("satz")) }), anteil: anteil === undefined || anteil === null ? anteil : anteil / 100 };
    },
  };
}

/* ---------- Block im Ablage-Fenster des Posteingangs ---------- */
const euerBlockHtml = (id) => `<section class="eu-block" data-eu-block hidden>
  <h3 class="post-abschnitt">Business: EÜR</h3>
  <label class="post-alle"><input type="checkbox" data-eu-an> In die EÜR eintragen</label>
  <div data-eu-felder hidden>${euerFelderHtml(id)}</div></section>`;
// C190: Was der Beleg sonst noch hergibt. Leistungsdatum nur bei anderem Monat, Zukünftiges nimmt die EÜR nicht an
function ausBelegFelder(b) {
  if (!b) return {};
  const h = heuteIso(), s = BELEG.schluessel(b), e = { nr: b.nr };
  if (b.von && b.datum && b.von.slice(0, 7) !== b.datum.slice(0, 7) && b.von <= h) e.leist = b.von;
  if (b.zahlung.bezahlt && b.zahlung.datum && b.zahlung.datum <= h) e.zahl = b.zahlung.datum;
  if (s) { e.schl = s; e.satz = String(b.satz / 100); }
  else if (b.satz === 0 && !b.unsicher.includes("satz")) e.satz = "0";
  return e;
}
// ordner(): alle Zielordner im Fenster. Der Block erscheint nur, wenn einer unter „Business“ liegt.
function euerBlock(form, ordner, beiAenderung = () => {}) {
  const el = $("[data-eu-block]", form), an = $("[data-eu-an]", el), box = $("[data-eu-felder]", el), felder = euerFelder(box);
  let vorwahl = false, vonHand = false, geladen = false;
  const passt = () => ordner().some(EUER.business);
  const laden = async () => {
    if (geladen) return; geladen = true;
    try {
      const jahr = new Date().getFullYear(), jahre = await EUER.jahre();
      if (!jahre.length) throw new Error(`Keine EÜR-Datei in „${EUER.ordner()}“.`);
      felder.listen(await EUER.laden(jahre.includes(jahr) ? jahr : jahre[0])); felder.vorgeben({});
    } catch (e) { geladen = false; $("[data-eu-hinweis]", el).textContent = "EÜR nicht lesbar: " + (e.message || e); }
  };
  const folgen = () => {
    el.hidden = !passt();
    if (!el.hidden && !vonHand) an.checked = vorwahl;
    box.hidden = !an.checked;
    if (!el.hidden && an.checked) laden();
    beiAenderung();
  };
  an.addEventListener("change", () => { vonHand = true; folgen(); });
  for (const ev of ["input", "change"]) form.addEventListener(ev, (e) => { if (!el.contains(e.target)) folgen(); });
  folgen();
  return {
    folgen,
    aktiv: () => !el.hidden && an.checked,
    // Erkanntes aus Regel oder Claude vorbelegen; Handeingaben bleiben
    erkannt(v) {
      if (!v) return;
      const gut = v.typ === "gutschrift" || v.art === "G", betrag = Number(v.betrag) || 0;
      if (betrag || gut || v.typ === "rechnung" || v.art === "R") vorwahl = true;
      felder.vorgeben({ betrag: betrag ? (gut ? -Math.abs(betrag) : betrag).toLocaleString("de-DE", { minimumFractionDigits: 2, useGrouping: false }) : "", datum: /^\d{4}-\d{2}-\d{2}$/.test(v.datum || "") ? v.datum : "", name: v.absender || "", text: v.text || "", ...ausBelegFelder(v.beleg) });
      folgen();
    },
    lesen() {
      if (el.hidden || !an.checked) return null;
      try { return felder.lesen(); } catch (e) { const h = $("[data-eu-hinweis]", el); h.innerHTML = `<b class="neg">${esc(e.message)}</b>`; h.scrollIntoView({ block: "nearest" }); throw e; }
    },
  };
}
// Nach dem Ablegen buchen. Das Ablegen ist dann schon erledigt: Ein Fehler hier wird gemeldet, macht es aber nicht rückgängig.
async function euerNachAblage(b, pfad) {
  try { const r = await EUER.buchen({ ...b, beleg: pfad }); return { text: `in EÜR ${r.jahr} eingetragen`, fehler: r.hinweis ? `Abgelegt und in EÜR ${r.jahr} eingetragen. ${r.hinweis}` : "" }; }
  catch (e) { return { text: "", fehler: e instanceof EuerDoppelt || e instanceof EuerUnklar ? "Abgelegt. " + e.message : `Abgelegt, aber nicht in der EÜR: ${e.message || e} Bitte unter EÜR nachtragen.` }; }
}

/* ---------- Bereich „EÜR“ ---------- */
let euerLaedt = false;
async function euerLaden() {
  euerLaedt = true;
  try {
    const jahre = await EUER.jahre(), h = new Date().getFullYear();
    if (!jahre.length) { S.euer = { jahre, leer: true }; return; }
    let jahr = LS.get("euerJahr", h); if (!jahre.includes(jahr)) jahr = jahre.includes(h) ? h : jahre[0];
    S.euer = { jahre, ...(await EUER.laden(jahr)) };
  } catch (e) { S.euer = { fehler: e.message || String(e), jahre: [] }; fehler(e); }
  finally { euerLaedt = false; if (aktuellerBereich() === "euer") render(); }
}
function viewEuer() {
  if (!S.euer) { if (!euerLaedt) euerLaden(); return `<div class="karte"><p class="leer">EÜR wird aus Excel gelesen …</p></div>`; }
  const e = S.euer;
  if (e.fehler || e.leer) return `<div class="karte"><h2>EÜR</h2><p class="leer">${esc(e.fehler || `In „${EUER.ordner()}“ liegt noch keine EÜR-Datei.`)}</p><button type="button" class="knopf" id="eu-neu">Neu laden</button></div>`;
  const u = e.u, zahl = (k) => (typeof u[k] === "number" ? u[k] : 0);
  const offen = [["Ausgaben ohne Zahldatum, brutto", 1], ["Ausgaben ohne betrieblichen Anteil, brutto", 1], ["Einnahmen ohne Zahldatum, brutto", 1], ["Buchungen ohne gültige Kostenstelle", 0], ["Zahldatum in einem anderen Jahr", 0]].filter(([k]) => zahl(k));
  const alle = ["aus", "ein"].flatMap((r) => EUER.belegt(e[r]).map((z) => ({ r, z, datum: isoAusExcel(z.werte[EUER_SP[r].datum]), zahl: isoAusExcel(z.werte.Zahldatum) }))).sort((a, b) => b.datum.localeCompare(a.datum) || b.z.nr - a.z.nr);
  const zeile = (x) => { const w = x.z.werte, sp = EUER_SP[x.r], ohne = x.r === "aus" && !w[sp.anteil];
    return `<li><button type="button" class="zeile" data-eu-zeile="${x.r}.${x.z.nr}"><span class="zeile-haupt"><span class="zeile-titel">${esc(w[sp.name])}</span>
      <span class="zeile-sub"><span>${datumDe(x.datum)}</span><span>${esc(w[sp.kst] || "ohne Kostenstelle")}</span>${x.zahl ? "" : `<span class="chip-gelb">Zahldatum fehlt</span>`}${ohne ? `<span class="chip-gelb">Anteil offen</span>` : ""}</span></span>
      <span class="zeile-betrag num">${esc(eurEu(x.r === "aus" ? -w[sp.betrag] : w[sp.betrag]))}</span></button></li>`; };
  return `${e.jahre.length > 1 ? `<div class="segment" role="group" aria-label="Jahr" style="margin-bottom:10px">${e.jahre.slice(0, 4).map((j) => `<button type="button" data-eu-jahr="${j}" aria-pressed="${j === e.jahr}">${j}</button>`).join("")}</div>` : ""}
  <div class="karte"><div class="karte-kopf"><h2>EÜR ${e.jahr}</h2><span class="neben">${u.Kleinunternehmer === "ja" ? "Kleinunternehmer" : "mit Umsatzsteuer"}</span></div>
    <div class="rc-kacheln eu-kacheln"><div class="rc-kachel"><span>Einnahmen</span><b class="num">${eurEu(zahl("Einnahmen"))}</b></div><div class="rc-kachel"><span>Ausgaben</span><b class="num">${eurEu(zahl("Ausgaben"))}</b></div><div class="rc-kachel rc"><span>${zahl("Gewinn (+) / Verlust (-)") < 0 ? "Verlust" : "Gewinn"}</span><b class="num">${eurEu(zahl("Gewinn (+) / Verlust (-)"))}</b></div></div>
    ${offen.length ? `<ul class="liste eu-offen">${offen.map(([k, eur]) => `<li class="zeile"><span class="zeile-haupt">${esc(k)}</span><span class="zeile-betrag num chip-gelb">${eur ? eurEu(zahl(k)) : zahl(k)}</span></li>`).join("")}</ul><p class="hinweis">Diese Beträge sind im Ergebnis noch nicht enthalten.</p>` : ""}</div>
  <div class="karte"><div class="karte-kopf"><h2>Kostenstellen</h2><span class="neben">Ergebnis</span></div><ul class="liste">${EUER.belegt(e.kst).map((z) => `<li><button type="button" class="zeile" data-eu-kst="${z.nr}"><span class="zeile-haupt"><span class="zeile-titel">${esc(z.werte.Kostenstelle)}</span><span class="zeile-sub"><span class="${typeof z.werte["Standard-Anteil"] === "number" ? "" : "chip-gelb"}">Anteil ${prozentEu(z.werte["Standard-Anteil"])}</span></span></span><span class="zeile-betrag num">${eurEu(z.werte.Ergebnis)}</span></button></li>`).join("")}</ul></div>
  <div class="karte"><div class="karte-kopf"><h2>Buchungen</h2><span class="neben">${alle.length}</span></div>${alle.length ? `<ul class="liste">${alle.map(zeile).join("")}</ul>` : `<p class="leer">Noch keine Buchung.</p>`}</div>
  <div class="karte eu-knoepfe"><button type="button" class="knopf primaer" id="eu-buchen">Buchung erfassen</button><button type="button" class="knopf" id="eu-kst-neu">Kostenstelle hinzufügen</button>
    <div class="knopf-reihe"><button type="button" class="knopf" id="eu-excel">In Excel öffnen</button><button type="button" class="knopf" id="eu-neu">Neu laden</button></div></div>`;
}

function euerBuchungOeffnen(r, nr) {
  const e = S.euer, z = r ? e[r].zeilen[nr] : null, sp = z && EUER_SP[r], w = z?.werte;
  const dlg = blattOeffnen(blattHtml(z ? "Buchung" : "Buchung erfassen", `${euerFelderHtml("eb")}
    ${w?.[sp.bem] ? `<p class="hinweis">${esc(w[sp.bem])}</p>` : ""}
    ${w?.[sp.beleg] ? `<button type="button" class="knopf" id="eb-beleg">Beleg öffnen</button>` : ""}<p class="blatt-meldung" role="alert"></p>`,
    `<button type="button" class="knopf" data-zu>Abbrechen</button><button type="submit" class="knopf primaer" id="eb-ok">${testmodus() ? "Test: " : ""}${z ? "Ändern" : "Eintragen"}</button>`, "ebform"));
  const form = $("#ebform", dlg), felder = euerFelder(form, { richtung: r || "aus" });
  felder.listen(e);
  if (z) {
    const fest = typeof z.formeln[sp.anteil] === "string" && z.formeln[sp.anteil].startsWith("=");
    const setz = { betrag: String(w[sp.betrag]).replace(".", ","), datum: isoAusExcel(w[sp.datum]), zahl: isoAusExcel(w[sp.zahl]), name: w[sp.name], text: w[sp.text], nr: String(w[sp.nr]), kst: w[sp.kst], art: sp.art ? w[sp.art] : "", satz: String(w[sp.satz]), schl: w[sp.schl], leist: isoAusExcel(w[sp.leist]), anteil: sp.anteil && !fest && w[sp.anteil] !== "" ? String(Math.round(w[sp.anteil] * 1000) / 10).replace(".", ",") : "" };
    felder.vorgeben(setz);
    $(".eu-richtung", form).hidden = true;
    $("#eb-beleg", dlg)?.addEventListener("click", async () => { try { const el = await graph(`${pfadUrl(w[sp.beleg])}?$select=webUrl`); if (!el?.webUrl) throw new Error("Beleg nicht gefunden, verschoben oder umbenannt?"); window.open(el.webUrl, "_blank", "noopener"); } catch (x) { fehler(x); } });
  }
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const ok = $("#eb-ok", dlg);
    try {
      const b = felder.lesen();
      if (testmodus()) { status("Testmodus: nichts eingetragen.", true); return; }
      ok.disabled = true;
      let text = "Eingetragen";
      if (!z) { const x = await EUER.buchen(b); text = `In EÜR ${x.jahr} eingetragen${x.hinweis ? ". " + x.hinweis : ""}`; LS.set("euerJahr", x.jahr); }
      else {
        const alt = { ...b, neueKst: false }, zjahr = +(b.zahl || "").slice(0, 4);
        if (b.neueKst) await EUER.kostenstelle(e.m, b.kst, b.anteil ?? 1);
        // Gezahlt in einem anderen Jahr: zählt dort (§ 11 EStG), hier bleibt nur der Hinweis
        if (zjahr && zjahr !== e.jahr) { try { await EUER.buchen({ ...alt, beleg: w[sp.beleg] || "" }); } catch (x) { if (!(x instanceof EuerDoppelt)) throw x; } alt.bem = `${w[sp.bem] ? w[sp.bem] + " " : ""}Gezahlt ${zjahr}, zählt dort.`; text = `Zählt in EÜR ${zjahr}`; } else text = "Geändert";
        await EUER.aendern(e.m, EUER_TAB[r], z, EUER.zellen(alt));
      }
      dlg.close(); status(text); S.euer = null; render();
    } catch (x) { fehler(x); ok.disabled = false; }
  });
}
function euerKostenstelleOeffnen(nr) {
  const e = S.euer, z = nr === undefined ? null : e.kst.zeilen[nr], a = z?.werte["Standard-Anteil"];
  const dlg = blattOeffnen(blattHtml(z ? esc(z.werte.Kostenstelle) : "Kostenstelle hinzufügen", `<div class="feldgruppe">
    ${z ? "" : feldText("ek-name", "Name", "", 'placeholder="z. B. Podcast"')}
    <div class="feld"><label for="ek-anteil">Betrieblicher Anteil in %</label><input id="ek-anteil" inputmode="decimal" autocomplete="off" data-kein-diktat value="${z ? (typeof a === "number" ? String(Math.round(a * 1000) / 10).replace(".", ",") : "") : "100"}"></div></div>
    <p class="hinweis">Gilt für alle Buchungen dieser Kostenstelle ohne eigenen Anteil. Unter 100 %, wenn etwas auch privat oder für die Vermietung genutzt wird. Die Aufteilung muss begründet sein.</p><p class="blatt-meldung" role="alert"></p>`,
    `<button type="button" class="knopf" data-zu>Abbrechen</button><button type="submit" class="knopf primaer" id="ek-ok">${testmodus() ? "Test: " : ""}Sichern</button>`, "ekform"));
  $("#ekform", dlg).addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const name = $("#ek-name", dlg)?.value.trim(), p = zahlEu($("#ek-anteil", dlg).value), ok = $("#ek-ok", dlg);
    if (!z && !name) { $("#ek-name", dlg).focus(); status("Bitte einen Namen eintragen.", true); return; }
    if (Number.isNaN(p) || p < 0 || p > 100) { $("#ek-anteil", dlg).focus(); status("Der Anteil muss zwischen 0 und 100 liegen.", true); return; }
    if (testmodus()) { status("Testmodus: nichts geändert.", true); return; }
    ok.disabled = true;
    try {
      if (z) await EUER.aendern(e.m, EUER_TAB.kst, z, { "Standard-Anteil": p === null ? "" : p / 100 }); else await EUER.kostenstelle(e.m, name, p === null ? null : p / 100);
      dlg.close(); status(z ? "Anteil gesichert" : `„${name}“ angelegt`); S.euer = null; render();
    } catch (x) { fehler(x); ok.disabled = false; }
  });
}
function euerBinden(main) {
  $$("[data-eu-jahr]", main).forEach((b) => b.addEventListener("click", () => { LS.set("euerJahr", +b.dataset.euJahr); S.euer = null; render(); }));
  $$("[data-eu-zeile]", main).forEach((b) => b.addEventListener("click", () => { const [r, n] = b.dataset.euZeile.split("."); euerBuchungOeffnen(r, +n); }));
  $$("[data-eu-kst]", main).forEach((b) => b.addEventListener("click", () => euerKostenstelleOeffnen(+b.dataset.euKst)));
  $("#eu-buchen", main)?.addEventListener("click", () => euerBuchungOeffnen());
  $("#eu-kst-neu", main)?.addEventListener("click", () => euerKostenstelleOeffnen());
  $("#eu-neu", main)?.addEventListener("click", () => { S.euer = null; render(); });
  $("#eu-excel", main)?.addEventListener("click", () => { const u = S.euer?.m?.webUrl; if (u) window.open(u, "_blank", "noopener"); else status("Kein Link zur Excel gefunden.", true); });
}
