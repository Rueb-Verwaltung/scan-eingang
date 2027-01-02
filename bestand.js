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
  /* ---------- Name für das neue Schreiben aus einem alten Namen (C224, C260) ----------
     Betrag, Rechnungsnummer, Datum und Monat galten nur für das alte Schreiben. Der Betrag wird neu eingesetzt, wenn er sicher gelesen ist;
     das übrige fällt weg. Eine lange Nummer bleibt nur, wenn sie auch im neuen Schreiben steht (Vertrags- oder Kundennummer). */
  const WAEHRUNG = "€|\\$|£|(?:EUR|USD|GBP|CHF)(?![a-z])", ZEICHEN = { EUR: "€", USD: "$", GBP: "£" };
  // Ohne Währung zählt eine Zahl mit zwei Nachkommastellen nur als Betrag, wenn keine Einheit folgt („65,50 qm“, „3,25 Prozent“)
  const EINHEIT = "%|°|(?:qm|m²|m2|m³|m3|qkm|km|cm|mm|m|ha|ar|kwh|mwh|kw|kwp|wh|w|kg|g|t|l|ml|gb|mb|tb|std|stunden|h|uhr|prozent|stk|stück|tage?)(?![a-zäöüß0-9])";
  const BETRAG = `(?<![\\d.,])(?:(?:${WAEHRUNG})\\s*\\d{1,3}(?:\\.?\\d{3})*(?:,\\d{2})?(?![\\d,])(?:(\\s*)(${WAEHRUNG}))?|\\d{1,3}(?:\\.?\\d{3})*,\\d{2}(?!\\d)(?:(\\s*)(${WAEHRUNG})|(?!\\s*(?:${EINHEIT})))|(?:\\d{1,3}(?:\\.\\d{3})+|\\d+)(\\s*)(${WAEHRUNG}))`;
  const MONATE = "januar|februar|märz|maerz|april|mai|juni|juli|august|september|oktober|november|dezember", KURZ = "jan|feb|mär|mrz|apr|jun|jul|aug|sept?|okt|nov|dez";
  const MONAT = `(?<![a-zäöüß])(?:(?:${MONATE})(?![a-zäöüß-])(?:\\s+20\\d{2}(?!\\d))?|(?:${KURZ})\\.?\\s+20\\d{2}(?!\\d))`;
  const hatBetrag = (thema) => new RegExp(BETRAG, "i").test(String(thema || "").normalize("NFC"));
  // betrag = { wert, waehrung } oder null. ordner nur beim Archiv: Namen von Personen gelten dort nur, wenn sie auch im neuen Schreiben stehen
  function themaRein(b, datum, text = "", ordner = [], betrag = null) {
    const pers = personen(ordner), da = new Set(norm(text).split(/[^a-z]+/)), glatt = eng(text), WEG = "\u0001"; let erster = true;
    const zahl = betrag ? Math.abs(betrag.wert).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "", code = betrag?.waehrung || "EUR";
    let s = String(b.thema || "").normalize("NFC").replace(new RegExp(BETRAG, "gi"), (alt, l1, w1, l2, w2, l3, w3) => {
      if (!zahl || !erster) return ` ${WEG} `; erster = false;
      const vorn = new RegExp(`^(?:${WAEHRUNG})`, "i").exec(alt)?.[0]; if (vorn) return `${vorn.toUpperCase() === code ? vorn : ZEICHEN[code] || code}${/^\D+\s/.test(alt) ? " " : ""}${zahl}`;
      const w = w1 || w2 || w3, zeichen = w && w.toUpperCase() === code ? w : ZEICHEN[code] || code;
      return `${zahl}${w ? (l1 ?? l2 ?? l3 ?? "") + zeichen : code === "EUR" ? "" : " " + zeichen}`;
    });
    s = s.replace(/(?<![a-zäöüß])(?:passwort|kennwort|pin)(?![a-zäöüß])(?:\s+\S*\d\S*)?/gi, ` ${WEG} `).replace(/(?<!\d)\d{1,2}\.\d{1,2}\.(?:20\d{2}|\d{2})?(?!\d)/g, ` ${WEG} `).replace(new RegExp(MONAT, "gi"), ` ${WEG} `);
    s = s.split(/\s+/).map((w) => {
      const j = /^(\D{0,2})(20\d{2})(\D{0,2})$/.exec(w);   // „Abrechnung Waldwerke 2019“ (abgelegt 2020) → im Jahr 2027 „… 2026“
      if (j) { const von = +String(b.tag || "").slice(0, 4); return von && Math.abs(von - +j[2]) <= 1 ? j[1] + (+j[2] + +datum.slice(0, 4) - von) + j[3] : w; }
      if (zahl && w.includes(zahl)) return w;
      if (/^\d+,\d+\D*$/.test(w)) return w;   // Fläche, Prozentsatz
      const lang = w.replace(/\D/g, "").length > 3 || /^(?:re|rg|inv|rnr)[-_.]?\d+$/i.test(w);
      return lang && !(eng(w).length > 3 && glatt.includes(eng(w))) ? WEG : w;
    }).join(" ");
    // „Nr.“, „vom“, „bis“ vor einer weggefallenen Angabe fallen mit weg
    const davor = new RegExp(`(^|\\s)(?:(?:rechnungs?|beleg|kunden|vertrags)?-?(?:nr|nummer)|no|re|rg|vom|bis|zum|für|ab|im|seit|und|-|–)\\.?:?\\s+(?=${WEG})`, "gi");
    for (let alt = ""; alt !== s;) { alt = s; s = s.replace(davor, "$1").replace(new RegExp(`${WEG}\\s+${WEG}`, "g"), WEG); }
    return s.split(WEG).join(" ").split(/\s+/).filter((w) => w && !/^[()[\]]+$/.test(w) && !norm(w).split(/[^a-z]+/).some((x) => pers.has(x) && !da.has(x))).join(" ").replace(/^[\s,&–-]+|[\s,&–-]+$/g, "");
  }
  const themaFuer = (b, datum, text, ordner, betrag) => themaRein(b, datum, text, ordner, betrag) || b.thema;

  /* ---------- Mehrere Namen je Absender (C260) ----------
     Eine Versicherung schickt „Hausrat“ und „Haftpflicht“. Gemerkt werden beide; welcher Name passt, entscheiden die Wörter im neuen Schreiben. */
  const MAX_FORMEN = 8;
  // Wörter eines Namens, an denen man das Thema erkennt: ohne Füllwörter, Absender, Betrag, Nummern, Monat, Jahr –
  // gereinigt wie der Vorschlag selbst, damit sich beide wiedererkennen
  function merkmale(thema, absender = "", person = "") {
    const ab = new Set(norm(absender).split(/[^a-z0-9]+/)), roh = themaRein({ thema }, "") + " " + String(person || "").replace(/^[^,]*,/, "");
    return [...new Set(norm(roh).split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !/^20\d\d$/.test(w) && (/[a-z]/.test(w) || w.length > 3) && !LEER.has(w) && !ab.has(w)))];
  }
  const formKennung = (f, absender) => merkmale(f.thema, absender, f.person).sort().join(" ");
  // formen: ältester zuerst, der letzte ist der zuletzt bestätigte
  function formMerken(formen, f, absender, statt) {
    const k = formKennung(f, absender), alt = statt ? formKennung(statt, absender) : k, neu = !formen.some((x) => formKennung(x, absender) === k);
    return [...formen.filter((x) => { const kx = formKennung(x, absender); return kx !== k && !(neu && kx === alt); }), f].slice(-MAX_FORMEN);
  }
  // Der zuletzt bestätigte Name gilt, außer ein älterer hat mehr eigene Wörter im Text. belegt: mindestens ein Wort des Themas steht im Schreiben;
  // der Name einer Person genügt dafür nicht, er steht in jeder Anschrift
  function formWaehlen(formen, text, absender) {
    const t = norm(text), glatt = eng(t), einzeln = new Set(t.split(/[^a-z0-9]+/)), steht = (w) => (w.length > 5 ? glatt.includes(w) : einzeln.has(w));
    const m = formen.map((f) => merkmale(f.thema, absender, f.person)), nur = (a, b) => m[a].filter((w) => !m[b].includes(w) && steht(w)).length;
    let i = formen.length - 1; for (let k = i - 1; k >= 0; k--) if (nur(k, i) > nur(i, k)) i = k;
    return { form: formen[i], belegt: i >= 0 && merkmale(formen[i].thema, absender).some(steht), letzte: i === formen.length - 1, andere: formen.filter((_, k) => k !== i) };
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
  return { lernen, finde, themaFuer, themaRein, hatBetrag, formMerken, formWaehlen, laden, themen: () => stand?.themen || [] };
})();
window.BESTAND = BESTAND;
