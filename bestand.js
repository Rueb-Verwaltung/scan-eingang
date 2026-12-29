/* Büro – aus dem vorhandenen Archiv lernen (C224), ohne KI, nur lesend.
   Die Dateinamen im Archiv sind das Wissen: „2025-01-03 R Hundesteuer.pdf“ sagt, dass ein Schreiben über Hundesteuer dorthin gehört
   und wie es heißt. Steht ein solches Thema im Text eines neuen Scans, schlägt die App denselben Ordner und Namen vor („wie bei …“).
   Warum nicht die Volltextsuche von OneDrive: Sie findet zu einem Thema vor allem Kontoauszüge, weil dort jeder Zahlungsempfänger steht.
   Rangfolge (regeln.js): gelernter Absender vor Archiv vor allgemeinem Stichwort. Gelesen werden nur Dateinamen der bekannten Ordner,
   höchstens einmal am Tag; das Ergebnis bleibt auf dem Gerät. Verschoben oder umbenannt wird nichts. */
"use strict";
const BESTAND = (() => {
  const TAG = 864e5, MAX_ORDNER = 400, KOPF = 500;
  const NAME = /^(20\d{2}(?:-\d{2}(?:[-.]\d{2})?)?)\s+(?:([RGLSZ])\s+)?(.+)\.(?:pdf|jpe?g|png|eml)$/i;
  // Wörter, die nichts über den Ablageort sagen
  const LEER = new Set("rechnung rechnungen abrechnung schlussrechnung gutschrift beleg belege kopie scan dokument schreiben brief anlage anhang anderung anderungsrechnung korrektur bestatigung bescheid antrag vertrag versicherung steuer steuern neue neuer neues fur und der die das den dem des vom von zum zur mit ohne inkl inklusive uber nach bei service original unterschrieben ausgefullt januar februar marz april juni juli august september oktober november dezember".split(" "));
  // Steht so etwas nur im alten Namen und nicht im neuen Schreiben, war das alte ein Sonderfall und taugt schlechter als Muster
  const SONDER = /schlussrechnung|korrektur|anderungsrechnung|storno|gutschrift|kundigung|mahnung|ersatzlieferung/;
  const GLEICH = [[/^kfz/, "kraftfahrzeug"], [/^kraftfahrzeug/, "kfz"]];
  const norm = (s) => String(s || "").toLowerCase().replace(/ß/g, "ss").normalize("NFKD").replace(/[̀-ͯ]/g, "");
  const eng = (s) => norm(s).replace(/[^a-z0-9]+/g, "");
  // „Muster, Anna & Bernd“ im Pfad → muster, anna, bernd: Namen von Personen sind kein Thema
  function personen(ordner) {
    const p = new Set();
    for (const o of ordner || []) for (const teil of String(o).split("/")) if (/^[^\s,]+, \S/.test(teil)) norm(teil).split(/[^a-z]+/).forEach((w) => w.length > 2 && p.add(w));
    return p;
  }
  // „Kfz-Steuer“ bleibt ein Wort; Zahlen, Füllwörter und Personen fallen weg, „tele24“ bleibt
  const worte = (thema, pers) => [...new Set(norm(thema).split(/[^a-z0-9-]+/).map((w) => w.replace(/-/g, "")).filter((w) => w.length > 3 && !(/\d/.test(w) && w.replace(/\d/g, "").length < 3) && !LEER.has(w) && !pers.has(w)))];

  // Dateinamen → Themen. dateien = [{ name, ordner }]
  function lernen(dateien, ordner) {
    const pers = personen(ordner || dateien.map((d) => d.ordner)), alle = new Map();
    for (const d of dateien || []) {
      const m = NAME.exec(d.name); if (!m || /^scans(?:\/|$)/i.test(d.ordner)) continue;
      let w = worte(m[3], pers);
      if (!w.length) {   // „2020-03-23 Vertrag.pdf“ im Ordner „Musterfirma“: dann ist der Ordner das Thema
        const ort = d.ordner.split("/").reverse().find((o) => !/^20\d\d$/.test(o)) || "";
        w = worte(ort, pers); if (!w.length) continue;
      }
      const k = w.slice().sort().join(" ") + "|" + d.ordner, alt = alle.get(k), tag = m[1].replace(".", "-");
      if (!alt) alle.set(k, { w, ordner: d.ordner, n: 1, tag, art: (m[2] || "").toUpperCase(), name: m[3] });
      else { alt.n++; const s = SONDER.test(eng(m[3])), sAlt = SONDER.test(eng(alt.name)); if (s === sAlt ? tag > alt.tag : sAlt) Object.assign(alt, { tag, art: (m[2] || "").toUpperCase(), name: m[3] }); }
    }
    return [...alle.values()];
  }

  // Passt ein Thema aus dem Archiv zum Text? → { ordner, art, thema, wie, n, monat, unsicher, oder } oder null
  function finde(text, themen, personPasst = () => false) {
    if (!themen?.length || String(text || "").trim().length < 20) return null;
    const t = norm(text), ganz = eng(t), kopf = eng(t.slice(0, KOPF)), einzeln = new Set(t.split(/[^a-z0-9]+/));
    const nurKopf = /kontoauszug|depotauszug|umsatzubersicht/.test(kopf);   // im Rumpf stehen dort fremde Zahlungen
    const zahl = new Map(); for (const x of themen) for (const w of x.w) zahl.set(w, (zahl.get(w) || 0) + 1);
    const steht = (w, wo) => [w, ...GLEICH.filter(([re]) => re.test(w)).map(([re, neu]) => w.replace(re, neu))].some((v) => (v.length > 5 ? wo.includes(v) : wo === ganz ? einzeln.has(v) : einzeln.has(v) && wo.includes(v)));
    const treffer = [];
    for (const x of themen) {
      const da = x.w.filter((w) => steht(w, nurKopf ? kopf : ganz)); if (da.length < (x.w.length > 2 ? Math.ceil(x.w.length * 2 / 3) : x.w.length)) continue;
      const oben = da.filter((w) => steht(w, kopf)).length;
      if (da.length === 1 && !oben && (x.n < 2 || da[0].length < 8)) continue;   // ein einzelnes Wort irgendwo im Text reicht nicht
      const punkte = da.reduce((s, w) => s + Math.min(w.length, 14) * Math.log(2 + themen.length / zahl.get(w)), 0) * (oben ? 1.5 : 1) * (1 + Math.min(x.n, 5) / 20) * (personPasst(x.ordner) ? 1.25 : 1) * (ganz.includes((SONDER.exec(eng(x.name)) || [""])[0]) ? 1 : 0.5);
      treffer.push({ x, punkte });
    }
    if (!treffer.length) return null;
    treffer.sort((a, b) => b.punkte - a.punkte || (b.x.tag > a.x.tag ? 1 : -1));
    const { x, punkte } = treffer[0], anderer = treffer.find((y) => y.x.ordner !== x.ordner && y.punkte > punkte * 0.85);
    return { ordner: x.ordner, art: x.art, thema: x.name.replace(/\s*\(\d+\)$|\s+\d$/, "").trim(), tag: x.tag, wie: `${x.tag} ${x.art ? x.art + " " : ""}${x.name}`, n: x.n, monat: x.tag.length === 7, unsicher: !!anderer, oder: anderer ? anderer.x.ordner : "" };
  }
  // Jahreszahl im Namen mitführen: „Abrechnung Waldwerke 2019“ (abgelegt 2020) → im Jahr 2027 „… 2026“
  // Lange Nummern (Rechnungsnummer, Kennwort) gelten nur für das alte Schreiben, Namen von Personen nur, wenn sie auch im neuen stehen
  function themaFuer(b, datum, text = "", ordner = []) {
    const pers = personen(ordner), da = new Set(norm(text).split(/[^a-z]+/));
    return b.thema.replace(/\b(20\d{2})\b/, (j) => (Math.abs(+b.tag.slice(0, 4) - +j) <= 1 ? String(+j + +datum.slice(0, 4) - +b.tag.slice(0, 4)) : j))
      .split(" ").filter((w) => !/\d{5}/.test(w) && !/^(passwort|kennwort|pin)$/i.test(w) && !norm(w).split(/[^a-z]+/).some((x) => pers.has(x) && !da.has(x))).join(" ").replace(/[\s,&-]+$/, "").trim() || b.thema;
  }

  /* ---------- Laden: Dateinamen der bekannten Ordner ---------- */
  let stand = LS.get("bestand", null), laeuft = null;
  async function namen(pfad) {
    const l = []; let url = `${pfadUrl(pfad)}:/children?$select=name,file&$top=200`;
    for (let i = 0; url && i < 10; i++) { const j = await graph(url); if (!j) break; for (const d of j.value || []) if (d.file && NAME.test(d.name)) l.push({ name: d.name, ordner: pfad }); url = j["@odata.nextLink"]; }
    return l;
  }
  // true = neues Wissen, die Vorschläge lohnen einen zweiten Blick
  function laden(ordner) {
    const liste = (ordner || []).filter((o) => !/^scans(?:\/|$)/i.test(o)).slice(0, MAX_ORDNER), zeichen = liste.join("|").length + ":" + liste.length;
    if (!liste.length || (stand && stand.zeichen === zeichen && Date.now() - stand.zeit < TAG)) return Promise.resolve(false);
    return (laeuft ||= (async () => {
      const alle = [], offen = liste.slice(); let fehler = 0;
      await Promise.all(Array.from({ length: 4 }, async () => { while (offen.length) { const o = offen.shift(); try { alle.push(...await namen(o)); } catch (e) { if (e instanceof NichtAngemeldet) throw e; fehler++; } } }));
      if (fehler > liste.length / 4) return false;   // Störung: lieber den alten Stand behalten
      const vorher = JSON.stringify(stand?.themen || []); stand = { zeit: Date.now(), zeichen, themen: lernen(alle, liste) };
      LS.set("bestand", stand); return JSON.stringify(stand.themen) !== vorher;
    })().finally(() => { laeuft = null; }));
  }
  return { lernen, finde, themaFuer, laden, themen: () => stand?.themen || [] };
})();
window.BESTAND = BESTAND;
