/* Büro – Belege für die Buchhaltung auslesen (C190), ohne KI und nur auf dem Gerät.
   Reihenfolge: 1. E-Rechnung (XML nach EN 16931: CII/ZUGFeRD oder UBL/XRechnung), einzeln oder im PDF eingebettet,
   2. Text des Dokuments mit Lage der Wörter (Beschriftung und Wert stehen oft in getrennten Spalten),
   3. Rechenprobe Netto + Umsatzsteuer = Brutto. Was nicht sicher ist, steht in „unsicher“, was auffällt in „hinweise“.
   Ergebnis: { art, nr, datum, von, bis, netto, ust, satz, brutto, betrag, waehrung, euro, lieferant, ustid, zahlung, bezug, probe, quelle, unsicher, hinweise, weitere } */
"use strict";
const BELEG = (() => {
  const MAX_SEITEN = 12;
  const rund = (n) => Math.round(n * 100) / 100;
  const glatt = (s) => String(s || "").replace(/[‐‑‒–—−]/g, "-").replace(/\u00a0|\u202f/g, " ").replace(/[ \t]+/g, " ").trim();

  /* ---------- Beträge ---------- */
  const W = "€|EUR|US\\$|\\$|USD|CHF|£|GBP";
  const ZAHL = "\\d{1,3}(?:[.' ]\\d{3})+,\\d{2}|\\d{1,3}(?:[,']\\d{3})+\\.\\d{2}|\\d+[.,]\\d{2}";
  const BETRAG = new RegExp(`(\\()?\\s?(-\\s?)?(${W})?\\s?(\\()?(-\\s?)?(?<![\\d.,])(${ZAHL})(?![\\d%]|[.,]\\d|\\s?%|\\s?(?:Uhr|kWh|m³|km)\\b)\\s?(\\))?(-(?![\\s\\d]))?\\s?(${W})?`, "gi");
  const waehrung = (s) => !s ? "" : /€|eur/i.test(s) ? "EUR" : /\$|usd/i.test(s) ? "USD" : /chf/i.test(s) ? "CHF" : "GBP";
  const zahl = (s) => { const n = s.replace(/[^\d]/g, ""); return +n / 100; };
  // Abgebuchter Euro-Betrag bei Rechnung in fremder Währung
  function euroIn(text) { const e = /(?:charged|belastet|entspricht|umgerechnet|equivalent|eur-?betrag)\D{0,25}(?:€|eur)?\s?(\d[\d.,]*[.,]\d{2})\s?(?:€|eur)?[^\n]{0,40}(?:€|eur|=)/i.exec(text); return e ? zahl(e[1]) : null; }
  function betraege(s) {
    return [...String(s).matchAll(BETRAG)].map((m) => {
      const minus = !!(m[2] || m[5] || m[8] || ((m[1] || m[4]) && m[7]));
      return { pos: m.index, wert: (minus ? -1 : 1) * zahl(m[6]), w: waehrung(m[3] || m[9]) };
    });
  }

  /* ---------- Datumsangaben: 24.12.2026, 24/12/2026, 24-12-26, 2026-12-24, 24. Dezember 2026, Dec 24, 2026 ---------- */
  const MON = { jan: 1, feb: 2, mar: 3, "mär": 3, mrz: 3, apr: 4, may: 5, mai: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, okt: 10, nov: 11, dec: 12, dez: 12 };
  const NAME = "jan|feb|mar|mär|mrz|apr|may|mai|jun|jul|aug|sep|oct|okt|nov|dec|dez";
  const DATUM = new RegExp(`(?<!\\d)(?:(20\\d{2})-(\\d{2})-(\\d{2})|(\\d{1,2})([./-])(\\d{1,2})\\5(20\\d{2}|\\d{2})|(\\d{1,2})\\.?\\s(${NAME})[a-zä]*\\.?\\s(20\\d{2})|(${NAME})[a-z]*\\.?\\s(\\d{1,2}),?\\s(20\\d{2}))(?!\\d)`, "gi");
  const iso = (j, m, t) => +m >= 1 && +m <= 12 && +t >= 1 && +t <= 31 ? `${j}-${String(m).padStart(2, "0")}-${String(t).padStart(2, "0")}` : "";
  function daten(s, us = false) {
    const erg = [];
    for (const m of String(s).matchAll(DATUM)) {
      let d = "", unklar = false;
      if (m[1]) d = iso(m[1], m[2], m[3]);
      else if (m[4]) {
        const j = m[7].length === 2 ? "20" + m[7] : m[7]; let t = m[4], mo = m[6];
        // „12/24/2026“ geht nur amerikanisch; bei „03/04/2026“ entscheidet die Sprache des Belegs
        if (m[5] === "/" && (+mo > 12 || (us && +t <= 12))) { [t, mo] = [mo, t]; }
        unklar = m[5] === "/" && us && +t <= 12 && t !== mo;
        d = iso(j, mo, t);
      } else if (m[8]) d = iso(m[10], MON[m[9].toLowerCase()], m[8]);
      else d = iso(m[13], MON[m[11].toLowerCase()], m[12]);
      if (d) erg.push({ pos: m.index, ende: m.index + m[0].length, iso: d, unklar });
    }
    return erg;
  }

  /* ---------- Zeilen: Wörter nach ihrer Lage auf der Seite zusammensetzen ---------- */
  function zeilenAus(items) {
    const z = [];
    for (const i of items) {
      if (!i.str?.trim()) continue;
      const x = i.transform[4], y = i.transform[5], h = Math.abs(i.height || i.transform[3]) || 9;
      let r = z.find((q) => Math.abs(q.y - y) <= Math.min(3.5, h * 0.4));
      if (r?.l.some((q) => q.s === i.str && Math.abs(q.x - x) < 1.5)) continue;   // Fettschrift durch doppelten Druck
      if (!r) z.push(r = { y, l: [] });
      r.l.push({ s: i.str, x, w: i.width || 0, h });
    }
    return z.sort((a, b) => b.y - a.y).map((r) => {
      const zellen = [];
      for (const i of r.l.sort((a, b) => a.x - b.x)) {
        const v = zellen[zellen.length - 1], luecke = v ? i.x - (v.x + v.w) : 0;
        if (v && luecke < Math.max(6, i.h * 0.9)) { v.s += (luecke > 1 && !/\s$/.test(v.s) ? " " : "") + i.s; v.w = i.x + i.w - v.x; } else zellen.push({ ...i });
      }
      return zellen.map((c) => ({ s: glatt(c.s), x: c.x })).filter((c) => c.s);
    }).filter((r) => r.length);
  }
  const zeilenText = (t) => String(t || "").split(/\r?\n/).map((r) => r.split(/\t| {2,}/).map((s) => ({ s: glatt(s), x: null })).filter((c) => c.s)).filter((r) => r.length);

  /* ---------- Suche: Beschriftung, dann Wert dahinter, sonst darunter ---------- */
  // nimmt(text) liefert den Wert oder ""; geliefert wird der erste Treffer mit der Stelle
  function hinter(zeilen, wort, nimmt, darunter = true) {
    for (let i = 0; i < zeilen.length; i++) {
      for (let k = 0; k < zeilen[i].length; k++) {
        const c = zeilen[i][k], m = wort.exec(c.s); if (!m) continue;
        for (const s of [c.s.slice(m.index + m[0].length), ...zeilen[i].slice(k + 1, k + 3).map((q) => q.s)]) { const w = nimmt(s); if (w) return { wert: w, zeile: i }; }
        // Steht darunter nur Text einer anderen Spalte, zählt die Zeile danach
        const j = i + 1 + (c.x !== null && zeilen[i + 1] && zeilen[i + 2] && !zeilen[i + 1].some((q) => Math.abs(q.x - c.x) <= 160) ? 1 : 0);
        if (darunter && zeilen[j]) {
          const u = zeilen[j], lx = c.x + m.index * 4.5;   // „Kunden-Nr. Beleg-Nr.“ in einer Zelle: Lage der Beschriftung schätzen
          const nah = c.x === null ? u : [...u].sort((a, b) => Math.abs(a.x - lx) - Math.abs(b.x - lx));
          for (const q of nah) { if (c.x !== null && Math.abs(q.x - c.x) > 160) continue; const w = nimmt(q.s); if (w) return { wert: w, zeile: j }; }
        }
      }
    }
    return null;
  }
  const erster = (liste, f) => { for (const x of liste) { const r = f(x); if (r) return r; } return null; };

  const NR = [/steuerrechnungs-?nummer/i, /gutschrifts?-?\s?(?:nummer|nr\.?)|credit note (?:number|no\.?|#)/i, /(?<![a-zäöü]|ersetzt )rechnungs?\s?-?\s?(?:nummer|nr\.?|no\.?)(?![a-z])/i, /invoice\s?(?:number|no\.?|nr\.?|#|id)/i, /(?<![a-zäöü])beleg\s?-?(?:nummer|nr\.?)(?![a-z])/i, /receipt\s?(?:number|no\.?|#)/i, /(?<![a-zäöü])abrechnungs-?nummer/i, /(?<![a-zäöü])re(?:ch)?\.?\s?-?\s?(?:nummer|nr\.?)(?![a-z])/i, /(?:schluss|abschlags|teil|jahres|sammel|monats)rechnungs?\s?-?\s?(?:nummer|nr\.?)(?![a-z])/i];
  const nummer = (s) => {
    const m = /^[\s:.#]*([A-Z0-9]+(?:\s?[-/.]\s?[A-Z0-9]+)*)/i.exec(s); if (!m) return "";
    const w = m[1].replace(/\s/g, " ").trim();
    return /\d/.test(w) && w.length >= 3 && w.length <= 32 && !nurDatum(w) ? w : "";
  };
  const nurDatum = (w) => { const d = daten(w)[0]; return !!d && d.pos === 0 && d.ende === w.length; };
  // Bloßes „Rechnung“ als Beschriftung („Rechnung | 2026123456“): nur wenn die Zelle ganz aus der Nummer besteht
  const NR_KNAPP = /(?<![a-zäöü-])(?:rechnung|invoice)(?![a-zäöü])/i;
  const nummerGanz = (s) => { const m = /^[\s:.#]*(?:-\s)?((?=(?:[^\d]*\d){4})[A-Z0-9]+(?:[-/.][A-Z0-9]+)*)\s?\)?[.,]?$/i.exec(s); return m && m[1].length <= 32 && !nurDatum(m[1]) ? m[1] : ""; };
  // Nummer ohne Beschriftung im Kopf („INV00001234“) und „Rechnung“ mit „Nr. 01/2026“ in der Zeile darunter
  function nummerImKopf(zeilen) {
    for (const [i, r] of zeilen.slice(0, 30).entries()) {
      if (r.length === 1 && /^rechnung$/i.test(r[0].s)) { const m = /^nr\.?\s*:?\s*(.+)$/i.exec(zeilen[i + 1]?.[0]?.s || ""), n = m && nummer(m[1]); if (n) return { wert: n, zeile: i + 1 }; }
      const j = r.findIndex((q) => /^rechnung$/i.test(q.s)), m2 = j >= 0 && /^nr\.?\s*:?\s*(.+)$/i.exec(r[j + 1]?.s || ""), n2 = m2 && nummer(m2[1]); if (n2) return { wert: n2, zeile: i };
      const c = i < 6 && r.find((q) => /^(?:INV|RE|RG)-?\d{5,}$/i.test(q.s)); if (c) return { wert: c.s, zeile: i, kopf: true };
    }
    return null;
  }
  const TAG = [/(?<![a-zäöü])re(?:ch)?\.\s?-?\s?datum|steuerrechnungsdatum|gutschrifts?datum|credit note date/i, /rechnungs-?\s?(?:\+\s?lieferdatum|datum)|quittungsdatum|datum der rechnung|invoice date|date of issue|ausstellungsdatum|erstellungsdatum/i, /belegdatum|(?<![a-zäöü])beleg vom/i];
  const TAG2 = [/druckdatum|abschlussdatum/i, /(?<![a-zäöü])rechnung.{0,40}?\bvom\b/i, /^(?:datum|date)\b(?!-)/i, /^vom\b/i, /bestellung aufgegeben(?: am)?/i];
  const GUTSCHRIFT = /^(?:korrigierte )?(?:gutschrift|gutschriftsanzeige|rechnungskorrektur|korrekturrechnung|storno-?\s?rechnung|stornierung|credit note|credit memo)\b/i;

  // Gesamtbetrag: je genauer die Beschriftung, desto mehr zählt sie
  const SUMME = [
    [130, /^beitragsforderung(?![a-zäöüß])/i],
    [100, /zu bezahlen|zu zahlen(?:der betrag|de summe)?|zahlbetrag|zahlungsbetrag|rechnungsendbetrag|endbetrag|amount (?:due|paid)|total due|offener betrag|fälliger betrag|gesamtforderung/i],
    [95, /gesamtbetrag|gesamtsumme|rechnungsbetrag|rechnungssumme|bruttobetrag|bruttosumme|gesamt\s?brutto|summe\s?brutto|gesamtpreis|gesamtbeitrag|beitragssumme|betrag (?:eur |in eur )?inkl\.? (?:mwst|ust)|grand total|invoice total|total amount|gutschrift gesamt|gutschriftsbetrag|gesamt \(?inkl/i],
    [70, /(?:^|[^a-zäöü-])(?:total|gesamt|summe|endsumme)(?![a-zäöü])/i],
  ];
  const NETTO = /netto|vor steuer|ohne (?:ust|mwst|umsatz|mehrwert|steuer)|zzgl|exkl|excl|zwischensumme|sub-?total|summe leistungen|zahlungen|anzahlung|bisher|steuerbetrag|rabatt|discount|(?:ust|mwst|steuer|vat|tax)\.?\s?gesamt|versand|shipping/i;
  const STEUERWORT = /\b(?:mwst|ust|umsatzsteuer|mehrwertsteuer|vat|tax|steuern?)\b/i;

  // Rechenprobe: zwei Beträge des Belegs, die zusammen den Gesamtbetrag ergeben und zum Steuersatz passen
  function probe(brutto, alle, saetze) {
    const B = Math.abs(brutto), da = new Set(alle.map((a) => Math.round(Math.abs(a.wert) * 100))), c = Math.round(B * 100);
    const passt = (ziel) => {
      for (const s of saetze) for (const t of da) { const n = ziel - t; if (t > 0 && n > t && (da.has(n) || da.has(n + 1) || da.has(n - 1)) && Math.abs(t - n * s / 100) <= Math.max(1.5, ziel * 1e-4)) return { netto: rund(n / 100), ust: rund(t / 100), satz: s }; }
      return null;
    };
    const eins = passt(c); if (eins) return eins;
    if (saetze.includes(19) && saetze.includes(7)) {   // Beleg mit zwei Steuersätzen
      const paare = (s) => [...da].filter((t) => t > 0).flatMap((t) => [...da].filter((n) => n > t && Math.abs(t - n * s / 100) <= 1.5).map((n) => ({ n, t })));
      const sieben = paare(7);
      for (const a of paare(19)) for (const b of sieben) if (Math.abs(a.n + a.t + b.n + b.t - c) <= 1) return { netto: rund((a.n + b.n) / 100), ust: rund((a.t + b.t) / 100), satz: null, gemischt: true };
    }
    return null;
  }

  /* ---------- Lieferant ---------- */
  const FORM = "GmbH(?:\\s?&\\s?Co\\.?\\s?KG(?:aA)?)?|gGmbH|mbH|KGaA|AG|KG|OHG|GbR|SE|UG(?:\\s\\(haftungsbeschränkt\\))?|e\\.\\s?K\\.|e\\.\\s?V\\.|eG|S\\.?\\s?[àa]\\s?r\\.?\\s?l\\.?|S\\.\\s?A\\.|S\\.R\\.L\\.|SASU|Inc\\.?|LLC|Ltd\\.?|Limited|PBC|B\\.V\\.|Corp\\.?";
  const FIRMA = new RegExp(`((?:[A-ZÄÖÜ0-9][\\wÄÖÜäöüß&.'+-]*,?\\s(?:(?:und|&|of|für|der|the)\\s)?){1,5}?)(${FORM})(?![\\wäöü])`, "g");
  // Kleingeschriebene Marke am Anfang einer Zelle („muster eServices GmbH · Straße 1“) gehört zum Namen
  const KLEIN = new RegExp(`^((?!(?:der|die|das|den|dem|des|ein|eine|einer|durch|von|vom|an|bei|mit|zu|zur|zum|für|und|oder|im|in|auf|ist|sind|dein|deine|ihr|ihre|unser|unsere|the|by|to|of|from)\\s)[a-zäöü][\\wäöüß&.-]*\\s(?:[\\wÄÖÜäöüß&.-]+\\s){0,3}?)(${FORM})(?=\\s*(?:[·•|,*]|$))`);
  function firmen(s) { const k = KLEIN.exec(String(s)); if (k) return [(k[1] + k[2]).replace(/\s+/g, " ").trim()]; return [...String(s).matchAll(FIRMA)].map((m) => (m[1] + m[2]).replace(/\s+/g, " ").replace(/^.*Niederlassung der /, "").replace(/^(?:Vorstand|Von|An|Firma|Verkauft von|Rechnungsservice|Copyright|Sitz)\s/, "").replace(/[\s,-]+$/, "").trim()).filter((f) => !/^(?:HR[AB]\b|Amtsgericht|Dienststel|GmbH\b|AG\b|KG\b|Co\b)/.test(f)); }
  // „Verkauft von …“ und „Verkäufer:“ nennen den Lieferanten auch ohne Rechtsform, manchmal über zwei Zeilen
  const KEIN_NAME = /ust-?\s?id|umsatzsteuer|datum|rechnung|quittung|zahl|liefer|adresse|käufer|telefon|e-?mail|https?:|www\.|^\/|^[\W\d]*$/i;
  function verkaeufer(zeilen) {
    for (let i = 0; i < Math.min(zeilen.length, 40); i++) for (const c of zeilen[i]) {
      const auftrag = /im namen und (?:auf|für) rechnung (?:von|der)\s+([A-ZÄÖÜ][^.(,]{1,50}?)\s*[.(,]/i.exec(c.s); if (auftrag) return auftrag[1].trim();
      const m = /^(?:verkauft von|verkauf durch|sold by|verkäufer(?:\/-?in)?)\s*:?\s*(.*)$/i.exec(c.s); if (!m) continue;
      let n = m[1].trim(), k = i + 1; const naechste = () => { const q = zeilen[k++]?.find((d) => c.x === null || Math.abs(d.x - c.x) < 40)?.s || ""; return q && !KEIN_NAME.test(q) && q.length < 70 && !/\d{3}/.test(q) ? q : ""; };
      if (!n) n = naechste(); if (!n || KEIN_NAME.test(n)) continue;
      if (/^(?:verkauft von|sold by)/i.test(c.s) && !/,\s?niederlassung/i.test(n) && zeilen[k]?.length === 1) n = (n + " " + naechste()).trim();
      n = (firmen(n)[0] || n).replace(/,\s?(?:zweig)?niederlassung.*$/i, "").replace(/[\s,;:-]+$/, ""); if (n.length > 2) return n;
    }
    return "";
  }
  // Absenderzeile im Briefkopf oder Anschriftenfeld: „Name - Straße 5 - 12345 Ort“
  function absenderzeile(zeilen) {
    for (const [i, r] of zeilen.slice(0, 20).entries()) for (const [k, c] of r.entries()) {
      const s = c.s + (r.length > 1 && k === 0 && /^[A-ZÄÖÜ]/.test(c.s) && !/\d/.test(c.s) && r.slice(1).some((q) => /^(?:[A-Z]{1,2}[- ])?\d{5} [A-ZÄÖÜ]/.test(q.s)) ? " - " + r.slice(1).map((q) => q.s).join(" - ") : "");
      if (!/(?<!\d)(?:[A-Z]{1,2}[- ]?)?\d{5} [A-ZÄÖÜ][\wäöüßÄÖÜ]/.test(s) || /iban|leistungsempfänger|kunde|bankverbindung|blz/i.test(s) || /(?:empfänger|kunde|adresse|anschrift|bill to)\s*:?$/i.test(zeilen[i - 1]?.[k]?.s || "")) continue;
      const teile = s.split(/\s*[•·|*;\uE000-\uF8FF]+\s*|\s+-\s+|,\s+/), bis = teile.findIndex((t) => /\d|^postfach/i.test(t)); if (bis < 1) continue;
      let n = teile.slice(0, bis).join(" ").replace(/\s+/g, " ").trim(); if (n.includes(" / ")) n = n.split(" / ").find((q) => firmen(q).length) || n;
      if (/^(?:deutschland|germany|österreich|austria|schweiz|niederlande|frankreich)$/i.test(n)) continue;
      if (n.length < 3 || n.length > 70 || KEIN_NAME.test(n) || /^(?:herrn?|frau|familie|fam\.|eheleute)\b/i.test(n)) continue;
      return n;
    }
    return "";
  }
  // Freiberufler ohne Rechtsform: Name ganz oben, darunter „Straße 9, 12345 Ort“ in einer Zeile
  function kopfName(zeilen) {
    for (let i = 1; i < Math.min(zeilen.length, 5); i++) if (/^[A-ZÄÖÜ][^,\d]{2,40} \d+\s?[a-z]?, (?:[A-Z]{1,2}-)?\d{5} [A-ZÄÖÜ]/.test(zeilen[i][0].s)) { const n = zeilen[0][0].s; return /^[A-ZÄÖÜ][^\d:]{3,50}$/.test(n) && !KEIN_NAME.test(n) && !/^(?:herrn?|frau|familie|eheleute|an)\b/i.test(n) ? n : ""; }
    return "";
  }
  // Steht derselbe Name im Beleg ohne zerrissene Wörter, gilt diese Schreibweise
  function lieferantAus(zeilen, absender) {
    const l = lieferantRoh(zeilen, absender); if (!l) return l;
    const dicht = (s) => s.replace(/\s/g, "").toLowerCase(), gleich = zeilen.flatMap((r) => r.flatMap((c) => firmen(c.s))).filter((f) => dicht(f) === dicht(l.name)).sort((a, b) => a.length - b.length)[0];
    return gleich && gleich.length < l.name.length && /[a-zäöüß] [a-zäöüß]/.test(l.name) ? { ...l, name: gleich } : l;
  }
  function lieferantRoh(zeilen, absender) {
    const v = verkaeufer(zeilen); if (v) return { name: v, sicher: true };
    const direkt = hinter(zeilen, /verkauft von|verkäufer\s?:|sold by|rechnungssteller\s?:?/i, (s) => firmen(s)[0] || "", false);
    if (direkt) return { name: direkt.wert, sicher: true };
    // Bescheide: „Stadt Musterstadt“ im Briefkopf, bei Texterkennung oft ohne Lücke vor der Straße
    const amt = zeilen.slice(0, 12).flat().map((c) => /^(?:Stadt|Gemeinde|Landkreis|Landratsamt|Verwaltungsgemeinschaft)\s[A-ZÄÖÜ][a-zäöüß-]{2,}/.exec(c.s)?.[0]).find(Boolean); if (amt && /bescheid|kassenzeichen|abgabe|az\.|aktenzeichen|gebühr/i.test(zeilen.flat().map((c) => c.s).join(" "))) return { name: amt, sicher: true };
    const kopf = absenderzeile(zeilen);
    if (kopf) {   // steht der volle Firmenname im Beleg, gilt er statt der Kurzform („muster-shop.de“)
      const worte = kopf.toLowerCase().split(/[^a-zäöüß0-9]+/).filter((w) => w.length > 3 && !/^(?:gmbh|shop|versicherung|online)$/.test(w));
      const voll = firmen(kopf)[0] || zeilen.flatMap((r) => r.flatMap((c) => firmen(c.s))).find((f) => worte.some((w) => f.toLowerCase().split(/[^a-zäöüß0-9]+/)[0] === w)) || zeilen.flat().flatMap((c) => firmen(c.s)).find((f) => worte[0]?.length > 5 && kopf.toLowerCase().startsWith(worte[0]) && f.toLowerCase().startsWith(worte[0].slice(0, 5)));
      return { name: voll && voll.length >= kopf.length - 3 ? voll : firmen(kopf)[0] ? kopf : voll || kopf, sicher: true };
    }
    const punkte = new Map(), ab = glatt(absender).toLowerCase();
    zeilen.forEach((r, i) => r.forEach((c, k) => {
      for (const f of firmen(c.s)) {
        const p = punkte.get(f) || { n: 0, p: 0 };
        if (!p.n) p.p += i < 5 ? 5 : i < 15 ? 3 : 0;
        if (p.n < 3) p.p += 1;
        if (zeilen.slice(i, i + 8).some((q) => q.some((d) => /ust-?\s?id|umsatzsteuer-?id|vat (?:id|no|number)|steuer-?nr/i.test(d.s)))) p.p += 2;
        // Empfänger, Banken und Registerstellen sind nicht der Lieferant
        if (/(?:rechnungsempfänger|leistungsempfänger|kunde|bill to|lieferadresse|rechnung an)\s*:?$/i.test(zeilen[i - 1]?.[k]?.s || "")) p.p -= 6;
        if (/\b(?:bank|sparkasse|stiftung|versand|dhl|adac)\b/i.test(f) || /bank\b|\bing-diba\b|\bparibas\b/i.test(f)) p.p -= 5;
        if (ab && f.toLowerCase().split(/\s/).some((w) => w.length > 3 && ab.includes(w))) p.p += 4;
        p.n++; punkte.set(f, p);
      }
    }));
    const l = [...punkte].sort((a, b) => b[1].p - a[1].p)[0];
    if (l && l[1].p > 0) return { name: l[0], sicher: l[1].p >= 5 };
    const arzt = zeilen.slice(0, 12).flat().find((c) => /^(?:Prof\.\s?)?Dr\.\s?(?:med\.|[A-ZÄÖÜ])/.test(c.s) && !/\d/.test(c.s) && c.s.length < 50); if (arzt) return { name: arzt.s, sicher: false };
    const name = kopfName(zeilen); if (name) return { name, sicher: false };
    // Letzter Ausweg: genau eine eigene Internetadresse im Beleg, bleibt „prüfen“
    const netz = [...new Set([...zeilen.map((r) => r.map((c) => c.s).join(" ")).join("\n").toLowerCase().matchAll(/(?:@|www\.)([a-z0-9äöü-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,6})\b/g)].map((m) => m[1].split(".").slice(-2).join(".")).filter((d) => !/^(?:gmail|gmx|web|t-online|outlook|hotmail|icloud|yahoo|freenet|aol|amazon|paypal|ebay|klarna|tcpdf|fpdf|dompdf|wkhtmltopdf|adobe)\./.test(d)))];
    return netz.length === 1 ? { name: netz[0], sicher: false } : null;
  }

  /* ---------- Leistungszeitraum ---------- */
  function zeitraum(zeilen, us) {
    const spanne = (s) => {
      const d = daten(s, us), erg = [];
      for (let i = 0; i + 1 < d.length; i++) if (/^\s*(?:-|bis(?: zum)?|to|until)\s*$/i.test(s.slice(d[i].ende, d[i + 1].pos)) && d[i].iso <= d[i + 1].iso) erg.push([d[i].iso, d[i + 1].iso]);
      const m = new RegExp(`(${NAME})[a-z]*\\.?\\s(\\d{1,2})\\s?-\\s?(${NAME})[a-z]*\\.?\\s(\\d{1,2}),?\\s(20\\d{2})`, "i").exec(s);   // „Dec 17 - Jan 17, 2027“
      if (m) { const a = MON[m[1].toLowerCase()], b = MON[m[3].toLowerCase()]; erg.push([iso(+m[5] - (a > b ? 1 : 0), a, m[2]), iso(m[5], b, m[4])]); }
      return erg;
    };
    const text = zeilen.map((r) => r.map((c) => c.s).join(" "));
    for (const t of text) if (/zeitraum|service period|billing period|leistung vom/i.test(t)) { const s = spanne(t); if (s.length) return s[0]; }
    const alle = text.flatMap(spanne);
    // Zeitraum über zwei Zeilen: „06/10/2026-“ und darunter „05/11/2026“
    zeilen.forEach((r, i) => { const c = r.find((q) => /\d\s?-$/.test(q.s)), a = c && daten(c.s, us).pop(), u = c && zeilen[i + 1]?.find((q) => c.x === null || Math.abs(q.x - c.x) < 40), b = u && daten(u.s, us)[0]; if (a && b && b.pos === 0 && a.iso <= b.iso) alle.push([a.iso, b.iso]); });
    if (alle.length) return [alle.map((x) => x[0]).sort()[0], alle.map((x) => x[1]).sort().pop()];
    const tag = hinter(zeilen, /leistungsdatum|lieferdatum|leistungstag|delivery date/i, (s) => daten(s, us)[0]?.iso || "", false);
    return tag ? [tag.wert, tag.wert] : null;
  }

  /* ---------- Bezahlt oder wie wird bezahlt ---------- */
  function zahlungAus(text, us) {
    const nahe = (re) => { const m = re.exec(text); if (!m) return null; const d = daten(text.slice(Math.max(0, m.index - 60), m.index + m[0].length + 40), us)[0]; return { datum: d ? d.iso : "" }; };
    const wie = /paypal/i.test(text) ? "PayPal" : /google pay|apple pay|kreditkarte|hinterlegte karte|\bvisa\b|mastercard|telecash|girocard|kartenzahlung|zahlungsmethode/i.test(text) ? "Karte" : /lastschrift|bankeinzug|mandatsreferenz|abgebucht|eingezogen/i.test(text) ? "Lastschrift" : "";
    const b = nahe(/(?:wurde |am |on )[^\n]{0,40}20\d{2}[^\n]{0,60}(?:belastet|bezahlt|abgebucht)|dankend erhalten|betrag (?:bereits )?erhalten|bereits (?:bezahlt|beglichen)|bezahlt am|autorisierung erfolgt|kassenbon|tse-?\s?signatur|date paid|paid on/i);
    if (b) return { art: wie || "bezahlt", bezahlt: true, datum: b.datum };
    if (/keine\s(?:weiteren\s)?zahlungen erforderlich|zahlungsreferenznummer/i.test(text)) return { art: wie || "bezahlt", bezahlt: true, datum: "" };
    const wahl = /zahlungs(?:art|weise|methode|mittel):?\s*(paypal|kreditkarte|klarna|google pay|apple pay|amazon pay|sofort\w*|visa|mastercard)/i.exec(text);
    if (wahl) return { art: /paypal/i.test(wahl[1]) ? "PayPal" : /klarna/i.test(wahl[1]) ? "Klarna" : "Karte", bezahlt: false, auto: true, datum: "" };
    if (/karte wird belastet|kreditkarte hinterlegt|hinterlegten? (?:karte|google pay|paypal|zahlungs)/i.test(text)) return { art: wie || "Karte", bezahlt: false, auto: true, datum: "" };
    if (/lastschrift|wird abgebucht|bankeinzug|eingezogen|mandatsreferenz/i.test(text)) return { art: "Lastschrift", bezahlt: false, auto: true, datum: "" };
    return { art: /überweis|zahlbar|\biban\b/i.test(text) ? "Überweisung" : "", bezahlt: false, datum: "" };
  }

  /* ---------- Aus Zeilen ---------- */
  function ausZeilen(zeilen, { absender = "" } = {}) {
    const text = zeilen.map((r) => r.map((c) => c.s).join(" ")).join("\n"), unsicher = [], hinweise = [];
    if (text.length < 15) return null;
    const us = /\binvoice|receipt\b/i.test(text) && !/rechnung/i.test(text);
    const alle = zeilen.flatMap((r, i) => r.flatMap((c) => betraege(c.s).map((b) => ({ ...b, i }))));
    const haupt = alle.map((a) => a.w).filter(Boolean), n = (w) => haupt.filter((x) => x === w).length;
    const w0 = ["EUR", "USD", "CHF", "GBP"].sort((a, b) => n(b) - n(a))[0], docW = n(w0) ? w0 : /\((?:eur|€)\)|\beuro?\b/i.test(text) ? "EUR" : "";
    const saetze = [...new Set([...text.matchAll(/(\d{1,2})(?:[.,]0{1,2})?\s?%/g)].map((m) => +m[1]).filter((s) => s === 19 || s === 7 || (s >= 5 && s <= 27)))].sort((a, b) => (b === 19) - (a === 19) || (b === 7) - (a === 7));

    // Abrechnung mit Abschlägen: Was zählt, ist das Guthaben oder die Nachzahlung
    const abrechnung = /schlussrechnung|(?:betriebs|neben|heiz)kostenabrechnung|jahres(?:ab)?rechnung|verbrauchsabrechnung|abschlagszahlung|abschläge|zu berücksichtigende zahlungen/i.test(text);
    const geld = (s) => { const b = betraege(s)[0]; return b && b.wert ? b : ""; };
    const saldo = abrechnung && (hinter(zeilen, /^(?:ihr |deine? )?(?:guthaben|erstattungsbetrag|auszahlungsbetrag|beitragsgutschrift)(?![a-zäöüß])/i, geld, false) || hinter(zeilen, /^(?:ihre )?(?:nachzahlung|restforderung|rechnungssaldo)(?![a-zäöüß])|noch zu zahlen/i, geld, false));
    const guthaben = saldo && /guthaben|erstattung|auszahlung|beitragsgutschrift/i.test(zeilen[saldo.zeile].map((c) => c.s).join(" "));

    // Gesamtbetrag
    let best = null;
    zeilen.forEach((r, i) => r.forEach((c, k) => {
      for (const [p, re] of SUMME) {
        const m = re.exec(c.s); if (!m || NETTO.test(c.s.replace(/inkl\.?\s?(?:\w+\.?\s?){0,3}(?:mwst|ust|steuer|vat|tax)\w*\.?/i, ""))) continue;
        let b = [...betraege(c.s.slice(m.index)), ...r.slice(k + 1).flatMap((q) => betraege(q.s))];
        if (!b.length && c.s.length < 45 && r.length === 1 && zeilen[i + 1]?.length === 1 && /^\D{0,5}[\d.,()\s-]+\D{0,5}$/.test(zeilen[i + 1][0].s)) b = betraege(zeilen[i + 1][0].s);
        b = b.filter((x) => x.wert); if (!b.length) continue;
        const x = b.sort((q, y) => Math.abs(y.wert) - Math.abs(q.wert))[0], pr = probe(x.wert, alle, saetze);
        const punkte = p + (pr ? 25 : 0) + (abrechnung && /^rechnungs(?:end)?betrag\s?:?$/i.test(c.s) ? 40 : 0) + Math.min(4, alle.filter((a) => Math.abs(a.wert) === Math.abs(x.wert)).length) + i / 1000;
        if (!best || punkte > best.punkte) best = { ...x, punkte, pr };
        break;
      }
    }));
    let brutto = best ? best.wert : null, pr = best?.pr || null;
    if (saldo && !pr) for (const a of alle) { const q = a.wert > 0 && probe(a.wert, alle, saetze); if (q && (!pr || a.wert > brutto)) { brutto = a.wert; pr = q; } }
    if (brutto === null && !saldo) {
      const max = alle.filter((a) => a.w).sort((a, b) => Math.abs(b.wert) - Math.abs(a.wert))[0];
      if (max) { brutto = max.wert; best = max; pr = probe(brutto, alle, saetze); if (!pr) unsicher.push("betrag"); }
    }
    let netto = pr?.netto ?? null, ust = pr?.ust ?? null, satz = pr ? pr.satz : null, gerechnet = false;
    const ohneSteuer = /reverse.?charge|steuerschuldnerschaft|§\s?13b|§\s?19 (?:abs\.? ?1 )?ustg|kleinunternehmer|umsatzsteuerfrei|(?:vat|ust|mwst|tax)\.?\s?\(?0(?:[.,]0+)?\s?%/i.test(text);
    if (!pr && brutto !== null) {
      const s = saetze.filter((x) => x === 19 || x === 7);
      if (ohneSteuer || (!STEUERWORT.test(text) && !s.length)) { satz = 0; netto = brutto; ust = 0; }
      else if (s.length === 1 && STEUERWORT.test(text)) { satz = s[0]; netto = rund(Math.abs(brutto) / (1 + satz / 100)); ust = rund(Math.abs(brutto) - netto); gerechnet = true; hinweise.push(`Netto und Steuer mit ${satz} % aus dem Gesamtbetrag gerechnet, im Beleg nicht gefunden.`); }
      else unsicher.push("satz");
    }
    const w = best?.w || saldo?.wert?.w || docW;

    // Art: nur Überschrift, Nummer, Vorzeichen oder Guthaben zählen, nicht das bloße Wort „Gutschrift“ im Text
    const kopf = zeilen.some((r) => r.some((c) => GUTSCHRIFT.test(c.s) && c.s.length < 45) && !r.some((c) => betraege(c.s).length));
    const gutNr = hinter(zeilen, NR[1], nummer, false);
    const gut = !!(kopf && (gutNr || !/(?<![a-zäöü])rechnungs?-?\s?(?:nummer|nr)/i.test(text) || /rechnungskorrektur|storno|korrekturrechnung/i.test(text) || (zeilen.slice(0, 25).some((r) => r.some((c) => GUTSCHRIFT.test(c.s) && c.s.length < 45))))) || !!gutNr || (brutto !== null && brutto < 0) || !!guthaben;
    const istBeleg = /rechnung|invoice|receipt|quittung|kassenbon|kassenbeleg|kundenbeleg|tse-?\s?(?:signatur|transaktion|serien)|terminalbeleg|barverkauf|beleg-?\s?(?:nr|nummer|datum)|zu bezahlen|liquidation|gutschrift|credit note|storno/i.test(text);
    if (!istBeleg || (brutto === null && !saldo)) return null;

    // Nummer und Datum
    const nrListe = gut && !guthaben ? NR : NR.filter((x) => x !== NR[1]);
    let vorgang = null;   // Reisebestätigung: Vorgangsnummer als Notbehelf, bleibt „prüfen“
    const nr = erster(nrListe, (re) => hinter(zeilen, re, nummer)) || hinter(zeilen, NR_KNAPP, nummerGanz) || nummerImKopf(zeilen) || (vorgang = hinter(zeilen, /(?:vorgangs|buchungs)-?nummer|kassenzeichen\s*:?/i, nummer));
    if (!nr || vorgang) unsicher.push("nr");
    const tagIn = (s) => { const d = daten(s, us)[0]; return d && (d.pos < 12 || /^[\s:]*[A-ZÄÖÜ][^\d,]{1,25}, (?:den )?$/.test(s.slice(0, d.pos))) ? d : ""; };
    let tag = erster(gut ? TAG : [/steuerrechnungsdatum/i, ...TAG.slice(1)], (re) => hinter(zeilen, re, tagIn))?.wert;
    // „Rechnung Nr.: 12345 | 02.12.2026“: Datum als eigene Zelle neben der Nummer
    if (!tag && nr && (nr.kopf || zeilen[nr.zeile].some((q) => /rechnung|beleg|invoice/i.test(q.s)))) { const c = zeilen[nr.zeile].find((q) => nurDatum(q.s)); if (c) tag = daten(c.s, us)[0]; }
    // Brief ohne Beschriftung: „Musterstadt, 23.07.2026“, danach „vom …“ und „Datum: …“
    if (!tag) for (const r of zeilen.slice(0, 80)) { const c = r.find((q) => /^[A-ZÄÖÜ][\wÄÖÜäöüß .()-]{2,40}, (?:den )?\d/.test(q.s) && daten(q.s, us).length === 1); if (c) { tag = daten(c.s, us)[0]; break; } }
    // „Musterstadt 02.12.2026“ ohne Komma, mit oder ohne Kürzel des Bearbeiters
    if (!tag) for (const r of zeilen.slice(0, 40)) { const c = r.find((q) => /^[A-ZÄÖÜ][a-zäöüß-]{3,} \d{1,2}\.\d{1,2}\.20\d{2}[a-z]{0,3}$/.test(q.s) && !/datum|zeitraum/i.test(q.s)); if (c) { tag = daten(c.s, us)[0]; break; } }
    tag ||= erster(TAG2, (re) => hinter(zeilen, re, tagIn))?.wert;
    if (!tag) { tag = zeilen.slice(0, 12).flatMap((r) => r.filter((c) => nurDatum(c.s)).map((c) => daten(c.s, us)[0]))[0] || zeilen.flatMap((r) => r.flatMap((c) => /fällig|zahlbar|bis (?:zum|spätestens)|due/i.test(c.s) ? [] : daten(c.s, us).slice(0, 1)))[0]; unsicher.push("datum"); }
    else if (tag.unklar) { unsicher.push("datum"); hinweise.push("Tag und Monat sind bei diesem Datum nicht eindeutig."); }

    const lief = lieferantAus(zeilen, absender); if (!lief?.sicher) unsicher.push("lieferant");
    if (!saldo && /ihr anteil/i.test(text)) unsicher.push("betrag");   // Umlage: Gesamtkosten und eigener Anteil stehen nebeneinander
    const raum = zeitraum(zeilen, us), zahlung = zahlungAus(text, us);
    const faellig = hinter(zeilen, /fällig (?:am|zum|bis)|zahlbar bis(?: zum)?|date due|due date/i, (s) => daten(s, us)[0]?.iso || "", false)?.wert || "";
    const ustid = (/(?:ust-?\s?[il]d(?:ent)?|umsatzsteuer-?id|vat)[^\n]{0,30}?\b((?:DE|LU|IE|FR|NL|ATU?|EU|GB|IT|ES|PL|BE|DK|SE|FI|CZ) ?[0-9A-Z]{8,12})\b/i.exec(text) || [])[1]?.replace(/\s/g, "") || "";
    const bezug = gut && !guthaben ? (hinter(zeilen, /(?<![a-zäöü])rechnungs?\s?-?\s?(?:nummer|nr\.?)|zu(?:r)? rechnung|original invoice/i, nummer, false)?.wert || "") : "";

    const betrag = Math.abs(saldo ? saldo.wert.wert : brutto) * (gut ? -1 : 1);
    let euro = !w || w === "EUR" ? betrag : null, klar = false;   // klar (C260): fremde Währung, Betrag selbst aber sicher gelesen
    if (euro === null) {
      const e = euroIn(text);
      if (e) euro = (gut ? -1 : 1) * e;
      else { klar = !unsicher.includes("betrag"); unsicher.push("betrag"); hinweise.push(`Rechnung in ${w}: Für die EÜR zählt der abgebuchte Euro-Betrag laut Kontoauszug.`); }
    }
    if (/\boss\b|one[- ]stop[- ]shop/i.test(text) && ust) { unsicher.push("satz"); hinweise.push("Die Steuer läuft über das EU-Verfahren One-Stop-Shop (§§ 18i, 18j UStG), das für Verkäufe an Privatkunden gilt. Steuerschlüssel und Vorsteuerabzug prüfen."); }
    if (saldo) hinweise.push(`Abrechnung über ${eur(brutto)}, davon ${gut ? "Guthaben" : "noch offen"} ${eur(Math.abs(betrag))}.`);
    if (pr?.gemischt) { unsicher.push("satz"); hinweise.push("Zwei Steuersätze: In der EÜR je Satz eine Buchung anlegen."); }
    if (/keine gültige umsatzsteuerrechnung|unverbindliche informationskopie/i.test(text)) hinweise.push("Dieses PDF ist nur eine Informationskopie. Für den Vorsteuerabzug gilt allein die elektronische Rechnung (XML).");
    return { betragKlar: klar, art: gut ? "gutschrift" : "rechnung", nr: nr?.wert || "", datum: tag?.iso || "", faellig, von: raum?.[0] || "", bis: raum?.[1] || "", netto, ust, satz, brutto: brutto === null ? null : Math.abs(brutto), betrag, waehrung: w || "EUR", euro,
      lieferant: lief?.name || "", ustid, zahlung, bezug: bezug === nr?.wert ? "" : bezug, probe: pr ? true : gerechnet || satz === 0 ? null : false, quelle: "text", unsicher: [...new Set(unsicher)], hinweise };
  }
  const eur = (n) => Number(n).toLocaleString("de-DE", { style: "currency", currency: "EUR" });

  // Ein PDF kann mehrere Rechnungen enthalten (z. B. eine Bestellung bei zwei Händlern)
  function ausSeiten(seiten, wahl) {
    const b = ausSeitenRoh(seiten, wahl); if (b) b.zeilen = seiten.flat().slice(0, 90).map((r) => r.map((c) => c.s.slice(0, 90)));   // für das Lieferantenwissen
    return b;
  }
  function ausSeitenRoh(seiten, wahl) {
    const nrVon = (z) => erster([NR[0], NR[2], NR[3]], (re) => hinter(z, re, nummer, false))?.wert || "";
    const gruppen = [];
    for (const z of seiten) {
      const nr = nrVon(z), v = gruppen[gruppen.length - 1], neu = z.slice(0, 4).some((r) => r.some((c) => /^(?:rechnung|invoice)$/i.test(c.s)));
      if (v && !(nr && v.nr && nr !== v.nr && neu && v.neu)) { v.z.push(...z); v.nr ||= nr; } else gruppen.push({ nr, neu, z: [...z] });
    }
    const l = gruppen.map((g) => ausZeilen(g.z, wahl)).filter(Boolean);
    if (l.length < 2) return ausZeilen(seiten.flat(), wahl);
    const b = l[0]; b.weitere = l.slice(1);
    b.hinweise = [`Das PDF enthält ${l.length} Rechnungen: ${l.map((x) => `${x.lieferant || x.nr} ${eur(Math.abs(x.betrag))}`).join(", ")}. Hier steht die erste, jede ist eine eigene Buchung.`, ...b.hinweise];
    return b;
  }
  const ausText = (t, wahl) => ausZeilen(zeilenText(t), wahl);

  /* ---------- E-Rechnung (XML) ---------- */
  function ausXml(xml) {
    const s = String(xml || ""); if (!/CrossIndustryInvoice|<(?:\w+:)?(?:Invoice|CreditNote)[\s>]/.test(s) || /<!DOCTYPE/i.test(s)) return null;
    const doc = new DOMParser().parseFromString(s.replace(/^\uFEFF/, ""), "text/xml"); if (doc.querySelector("parsererror")) return null;
    const kind = (e, n) => [...(e?.children || [])].find((c) => c.localName === n);
    const weg = (e, p) => p.split("/").reduce((a, n) => a && kind(a, n), e), txt = (e, p) => (p ? weg(e, p) : e)?.textContent.trim() || "";
    const z = (t) => t === "" ? null : rund(+t), w = doc.documentElement, d102 = (t) => /^\d{8}$/.test(t) ? `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6)}` : t.slice(0, 10);
    let r;
    if (w.localName === "CrossIndustryInvoice") {
      const k = weg(w, "ExchangedDocument"), h = weg(w, "SupplyChainTradeTransaction"), v = weg(h, "ApplicableHeaderTradeAgreement/SellerTradeParty"), a = weg(h, "ApplicableHeaderTradeSettlement"), sum = weg(a, "SpecifiedTradeSettlementHeaderMonetarySummation");
      const steuer = [...(a?.children || [])].filter((c) => c.localName === "ApplicableTradeTax"), zr = weg(a, "BillingSpecifiedPeriod"), liefer = txt(h, "ApplicableHeaderTradeDelivery/ActualDeliverySupplyChainEvent/OccurrenceDateTime/DateTimeString");
      r = { typ: txt(k, "TypeCode"), nr: txt(k, "ID"), datum: d102(txt(k, "IssueDateTime/DateTimeString")), lieferant: txt(v, "Name") || txt(v, "SpecifiedLegalOrganization/TradingBusinessName"),
        ustid: [...(v?.children || [])].filter((c) => c.localName === "SpecifiedTaxRegistration").map((c) => kind(c, "ID")).find((c) => c?.getAttribute("schemeID") === "VA")?.textContent.trim() || "",
        waehrung: txt(a, "InvoiceCurrencyCode"), netto: z(txt(sum, "TaxBasisTotalAmount")), ust: z(txt(sum, "TaxTotalAmount")), brutto: z(txt(sum, "GrandTotalAmount")), offen: z(txt(sum, "DuePayableAmount")),
        saetze: steuer.map((t) => z(txt(t, "RateApplicablePercent"))), kat: steuer.map((t) => txt(t, "CategoryCode")), von: d102(txt(zr, "StartDateTime/DateTimeString") || liefer), bis: d102(txt(zr, "EndDateTime/DateTimeString") || liefer),
        faellig: d102(txt(a, "SpecifiedTradePaymentTerms/DueDateDateTime/DateTimeString")), bezug: txt(a, "InvoiceReferencedDocument/IssuerAssignedID"), zahl: txt(a, "SpecifiedTradeSettlementPaymentMeans/TypeCode"),
        leistung: [...(h?.children || [])].filter((c) => c.localName === "IncludedSupplyChainTradeLineItem").map((c) => txt(c, "SpecifiedTradeProduct/Name")) };
    } else {
      const v = weg(w, "AccountingSupplierParty/Party"), sum = weg(w, "LegalMonetaryTotal"), tt = weg(w, "TaxTotal"), kat = [...(tt?.children || [])].filter((c) => c.localName === "TaxSubtotal").map((c) => weg(c, "TaxCategory")), liefer = txt(w, "Delivery/ActualDeliveryDate");
      r = { typ: w.localName === "CreditNote" ? "381" : txt(w, "InvoiceTypeCode"), nr: txt(w, "ID"), datum: txt(w, "IssueDate"), lieferant: txt(v, "PartyLegalEntity/RegistrationName") || txt(v, "PartyName/Name"), ustid: txt(v, "PartyTaxScheme/CompanyID"),
        waehrung: txt(w, "DocumentCurrencyCode"), netto: z(txt(sum, "TaxExclusiveAmount")), ust: z(txt(tt, "TaxAmount")), brutto: z(txt(sum, "TaxInclusiveAmount")), offen: z(txt(sum, "PayableAmount")), saetze: kat.map((k) => z(txt(k, "Percent"))), kat: kat.map((k) => txt(k, "ID")),
        von: txt(w, "InvoicePeriod/StartDate") || liefer, bis: txt(w, "InvoicePeriod/EndDate") || liefer, faellig: txt(w, "DueDate") || txt(w, "PaymentMeans/PaymentDueDate"), bezug: txt(w, "BillingReference/InvoiceDocumentReference/ID"), zahl: txt(w, "PaymentMeans/PaymentMeansCode"),
        leistung: [...w.children].filter((c) => /^(?:Invoice|CreditNote)Line$/.test(c.localName)).map((c) => txt(c, "Item/Name")) };
    }
    if (!r.nr || r.brutto === null) return null;
    const gut = r.typ === "381" || r.brutto < 0, hinweise = [], unsicher = [], ein = new Set(r.saetze.filter((x) => x !== null)), satz = ein.size === 1 ? [...ein][0] : ein.size ? null : 0;
    const stimmt = r.netto !== null && Math.abs(r.netto + (r.ust || 0) - r.brutto) < 0.02;
    if (!stimmt) { unsicher.push("betrag"); hinweise.push("Netto und Umsatzsteuer ergeben nicht den Gesamtbetrag der E-Rechnung."); }
    if (ein.size > 1) { unsicher.push("satz"); hinweise.push("Mehrere Steuersätze: In der EÜR je Satz eine Buchung anlegen."); }
    // Rundung auf den Zahlbetrag (BT-114) mitnehmen, Anzahlungen dagegen nicht
    const zahlbar = r.offen && Math.abs(Math.abs(r.offen) - Math.abs(r.brutto)) <= 0.05 ? r.offen : r.brutto;
    const wa = r.waehrung || "EUR", betrag = Math.abs(zahlbar) * (gut ? -1 : 1);
    if (wa !== "EUR") { unsicher.push("betrag"); hinweise.push(`Rechnung in ${wa}: Für die EÜR zählt der abgebuchte Euro-Betrag laut Kontoauszug.`); }
    const z58 = /^(?:49|59)$/.test(r.zahl), karte = /^(?:48|54|55|68)$/.test(r.zahl);
    return { betragKlar: stimmt, art: gut ? "gutschrift" : "rechnung", nr: r.nr, datum: r.datum, faellig: r.faellig, von: r.von, bis: r.bis, netto: r.netto === null ? null : Math.abs(r.netto), ust: Math.abs(r.ust || 0), satz, brutto: Math.abs(r.brutto), betrag, waehrung: wa, euro: wa === "EUR" ? betrag : null,
      lieferant: r.lieferant, ustid: r.ustid, zahlung: { art: z58 ? "Lastschrift" : karte ? "Karte" : r.zahl ? "Überweisung" : "", bezahlt: r.offen === 0, auto: z58 || karte, datum: "" }, bezug: r.bezug, probe: stimmt, quelle: "xml", leistung: [...new Set(r.leistung.filter(Boolean))].slice(0, 3).join(", ").slice(0, 100), umkehr: r.kat.includes("AE"), unsicher, hinweise };
  }

  /* ---------- PDF ---------- */
  // doc = geöffnetes pdf.js-Dokument. Eine eingebettete E-Rechnung geht vor, fehlende Angaben ergänzt der Text
  async function ausPdf(doc, wahl) {
    const seiten = [];
    for (let i = 1; i <= Math.min(doc.numPages, MAX_SEITEN); i++) seiten.push(zeilenAus((await (await doc.getPage(i)).getTextContent()).items));
    const t = ausSeiten(seiten, wahl);
    let x = null;
    try { for (const a of Object.values((await doc.getAttachments()) || {})) { if (a.content?.length < 5e6 && (x = ausXml(new TextDecoder().decode(a.content)))) break; } } catch (e) { console.warn("E-Rechnung im PDF", e); }
    return verbinden(x, t);
  }
  // Die XML ist maßgeblich; aus dem Text kommen nur Angaben, die ihr fehlen
  function verbinden(x, t) {
    if (!x || !t) return x || t;
    const e = { ...x, zeilen: t.zeilen };
    for (const k of ["von", "bis", "faellig", "ustid", "lieferant", "bezug"]) if (!e[k]) e[k] = t[k];
    if (!e.zahlung.art || t.zahlung.bezahlt) e.zahlung = t.zahlung;
    if (e.euro === null && t.euro !== null) { e.euro = t.euro; e.unsicher = e.unsicher.filter((u) => u !== "betrag"); }
    if (Math.abs(Math.abs(x.betrag) - Math.abs(t.betrag)) > 0.01 && Math.abs(x.brutto - (t.brutto ?? x.brutto)) > 0.01) e.hinweise = [...e.hinweise, `Im PDF steht ein anderer Betrag (${eur(t.brutto)}) als in der E-Rechnung. Maßgeblich ist die E-Rechnung.`];
    if (t.nr && t.nr !== e.nr) e.hinweise = [...e.hinweise, `Im PDF steht die Belegnummer ${t.nr}, in der E-Rechnung ${e.nr}.`];
    return e;
  }

  /* ---------- Bild-PDF und Fotos: Texterkennung auf dem Gerät, nur auf Knopfdruck ---------- */
  // Eine erkannte Seite als Zeilen: Zeilenstücke (PP-OCRv6) oder einzelne Wörter (Tesseract)
  const ausOcr = (o, f) => zeilenAus(o.stellen ? KAMERA.stellenFuer(o.stellen, 595 / o.w) : o.woerter.map((w) => ({ str: w.text, width: (w.x1 - w.x0) * f, height: (w.y1 - w.y0) * f, transform: [1, 0, 0, 1, w.x0 * f, -w.y1 * f] })));
  function ausBildSeiten(seiten) {
    const beleg = ausSeiten(seiten);
    if (beleg) { beleg.quelle = "ocr"; beleg.hinweise.unshift("Aus einem Bild gelesen: bitte Betrag, Datum und Nummer mit dem Dokument vergleichen."); }
    return beleg;
  }
  async function ausBild(blob, name, fortschritt) {
    const seiten = [], texte = [];
    const lesen = async (c, breite) => { const o = await KAMERA.ocr(c, fortschritt); texte.push(o.text); seiten.push(ausOcr(o, breite / c.width)); };
    if (/\.pdf$/i.test(name) || /pdf/.test(blob.type)) {
      const doc = await (await REGELN.pdfBibliothek()).getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false }).promise;
      try {
        for (let i = 1; i <= Math.min(doc.numPages, 3); i++) {
          const s = await doc.getPage(i), eins = s.getViewport({ scale: 1 }), vp = s.getViewport({ scale: Math.min(3, 2000 / eins.width) }), c = KAMERA.leinwand(Math.floor(vp.width), Math.floor(vp.height));
          await s.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise; await lesen(c, eins.width);
        }
      } finally { doc.destroy(); }
    } else {
      // Foto wie beim Scanner aufbereiten (Blatt ausschneiden, gerade ziehen, aufhellen); gelingt das nicht, das Foto selbst lesen
      let c = null;
      try { const s = await KAMERA.seiteAufbereiten(blob), o = await KAMERA.ocr(new Blob([s.jpeg], { type: "image/jpeg" }), fortschritt); if (o.text.trim().length >= 40) { texte.push(o.text); seiten.push(ausOcr(o, 595 / s.w)); c = s; } } catch (e) { console.warn("Foto aufbereiten", e); }
      if (!c) { const b = await createImageBitmap(blob, { imageOrientation: "from-image" }), f = Math.min(1, 2400 / Math.max(b.width, b.height)); c = KAMERA.leinwand(Math.round(b.width * f), Math.round(b.height * f)); c.getContext("2d").drawImage(b, 0, 0, c.width, c.height); b.close?.(); await lesen(c, 595); }
    }
    return { text: texte.join("\n"), beleg: ausBildSeiten(seiten) };
  }

  /* ---------- Für die EÜR ---------- */
  // Schlüssel nur bei eindeutigem Satz; ausländische Rechnung ohne Steuer kann § 13b UStG sein, das entscheidet Peter
  function schluessel(b) {
    if (!b || b.unsicher.includes("satz") || b.satz === null) return "";
    if (b.satz === 19) return "V19"; if (b.satz === 7) return "V7";
    return "";
  }
  return { ausPdf, ausXml, ausText, ausBild, ausOcr, ausBildSeiten, euroIn, ausZeilen, zeilenAus, verbinden, schluessel, betraege, daten };
})();
