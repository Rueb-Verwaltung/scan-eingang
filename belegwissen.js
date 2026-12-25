/* Büro – Lieferantenwissen (C195): Die App merkt sich je Lieferant, wo Nummer, Datum und Betrag stehen und wie die Nummer aufgebaut ist.
   Gelernt wird nur aus Werten, die von Hand bestätigt (EÜR) oder korrigiert wurden. Gespeichert in status.json unter „belegwissen“ (OneDrive).
   Je Lieferant: { name, ids, n, serie, zuletzt, satz, felder: { nr|datum|betrag: { anker, ort, korr, formen?, kuerzen? } } }
   ort: "zelle" = Beschriftung und Wert in einer Zelle, "rechts" = Wert in der Nachbarzelle, "unten" = Wert in der Zeile darunter */
"use strict";
const BELEGWISSEN = (() => {
  const MAX = 300, FELDER = ["nr", "datum", "betrag"];
  const klein = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, " ").trim();
  const eng = (s) => klein(s).replace(/ /g, ""), knapp = (s) => String(s || "").replace(/\s+/g, "").toUpperCase();
  const alle = () => S.status?.belegwissen || {};
  // Aufbau einer Nummer: Ziffer 9, Buchstabe A, Rest wie er ist
  const form = (s) => knapp(s).replace(/[A-ZÄÖÜ]/g, "A").replace(/\d/g, "9");
  const ZU_ZIFFER = { O: "0", Q: "0", D: "0", I: "1", L: "1", "|": "1", Z: "2", S: "5", G: "6", B: "8" }, ZU_BUCHSTABE = { 0: "O", 1: "I", 2: "Z", 5: "S", 6: "G", 8: "B" };
  // Text in eine bekannte Form bringen: verwechselte Zeichen (0/O, 1/I, 5/S, 8/B) nach der Stelle entscheiden
  function anpassen(s, f) {
    const t = knapp(s); if (t.length !== f.length) return "";
    let e = "", neu = 0;
    for (let i = 0; i < f.length; i++) {
      let c = t[i];
      if (f[i] === "9") { if (!/\d/.test(c)) { c = ZU_ZIFFER[c]; neu++; } } else if (f[i] === "A") { if (!/[A-ZÄÖÜ]/.test(c)) { c = ZU_BUCHSTABE[c]; neu++; } } else if (c !== f[i]) { if (/[A-Z0-9]/.test(c)) return ""; c = f[i]; neu++; }
      if (!c) return ""; e += c;
    }
    return neu <= Math.max(1, Math.floor(f.length / 4)) ? e : "";
  }
  function abstand(a, b) {
    if (Math.abs(a.length - b.length) > 4) return 9;
    let v = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) { const z = [i]; for (let j = 1; j <= b.length; j++) z[j] = Math.min(v[j] + 1, z[j - 1] + 1, v[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); v = z; }
    return v[b.length];
  }
  const aehnlich = (a, b) => a === b || (Math.min(a.length, b.length) >= 5 && abstand(a, b) <= Math.floor(Math.max(a.length, b.length) / 6) + (b.length >= 9 ? 1 : 0));

  /* ---------- Wer ist der Lieferant? USt-IdNr. vor Name; auch ein früher falsch gelesener Name führt hin ---------- */
  const kennungen = (b) => [b.ustid && "u:" + knapp(b.ustid), eng(b.lieferant).length > 3 && "n:" + eng(b.lieferant)].filter(Boolean);
  function finden(b, wissen = alle()) {
    const l = Object.entries(wissen).filter(([k]) => k !== "_gesperrt"), n = eng(b.lieferant), ust = b.ustid && "u:" + knapp(b.ustid);
    // Auf Marktplätzen steht bei vielen Händlern dieselbe USt-IdNr. der Plattform: Ein sicher gelesener anderer Name geht vor
    const fremd = (w) => n.length > 3 && !b.unsicher?.includes("lieferant") && !aehnlich(n, eng(w.name)) && !w.ids?.includes("n:" + n);
    for (const k of kennungen(b)) { const t = l.filter(([, w]) => w.ids?.includes(k) && !(k === ust && fremd(w)) && (k === ust || !ust || aehnlich(n, eng(w.name)) || !w.ids.some((x) => x.startsWith("u:")))); if (t.length === 1) return { id: t[0][0], w: t[0][1] }; }
    if (n.length > 6) { const t = l.filter(([, w]) => aehnlich(n, eng(w.name))); if (t.length === 1) return { id: t[0][0], w: t[0][1] }; }
    // Name nicht erkannt: steht genau ein bekannter Lieferant im Kopf des Belegs?
    if (!b.lieferant && !b.ustid) { const kopf = eng((b.zeilen || []).slice(0, 15).flat().join(" ")), t = l.filter(([, w]) => eng(w.name).length > 6 && kopf.includes(eng(w.name))); if (t.length === 1) return { id: t[0][0], w: t[0][1] }; }
    return null;
  }

  /* ---------- Werte an der gelernten Stelle suchen ---------- */
  const isoIn = (s) => BELEG.daten(s)[0]?.iso || "", betraegeIn = (s) => BELEG.betraege(s).map((x) => x.wert).filter((x) => x);
  const woerterVon = (s) => { const w = String(s).split(/\s+/).filter(Boolean), l = [...w]; for (let n = 2; n <= 4; n++) for (let i = 0; i + n <= w.length; i++) l.push(w.slice(i, i + n).join(" ")); return l; };
  function werte(feld, s, wie) {
    if (feld === "datum") return [isoIn(s)].filter(Boolean);
    if (feld === "betrag") return betraegeIn(s).slice(-1);
    for (const f of wie.formen || []) for (const t of woerterVon(s)) {
      const x = t.replace(/^[#:.\s]+|[#:.,;\s]+$/g, ""), p = wie.genau ? form(x) === f && knapp(x) : anpassen(x, f) || (wie.kuerzen && anpassen(knapp(x).slice(0, -wie.kuerzen), f)); if (p) return [p];
    }
    return [];
  }
  function anDerStelle(feld, b, wie) {
    const z = b.zeilen || []; if (!wie?.anker) return "";
    for (const [i, r] of z.entries()) for (const [k, c] of r.entries()) {
      const wortweise = c.split(/(?<=\s)/); let kopf = "", rest = null;
      if (wie.ort === "zelle") { for (let n = 0; n < wortweise.length; n++) { kopf += wortweise[n]; if (aehnlich(eng(kopf), wie.anker)) rest = c.slice(kopf.length); } if (rest === null) continue; }
      else if (!aehnlich(eng(c), wie.anker)) continue;
      const stellen = wie.ort === "zelle" ? [rest] : wie.ort === "rechts" ? r.slice(k + 1, k + 3) : [...(z[i + 1] || []).slice(k, k + 1), ...(z[i + 1] || [])];
      for (const s of stellen) { const w = werte(feld, s, wie)[0]; if (w) return w; }
    }
    return "";
  }

  // Beleg mit dem Gelernten nachbessern. Ergebnis ist eine Kopie; „roh“ hält fest, was ohne Wissen gelesen wurde
  function anwenden(b) {
    if (!b || b.wissen || b.quelle === "xml") return b;
    const t = finden(b); if (!t) return b;
    const { w } = t, e = { ...b, unsicher: [...b.unsicher], hinweise: [...b.hinweise], roh: { nr: b.nr, datum: b.datum, betrag: b.betrag, lieferant: b.lieferant }, wissen: { id: t.id, n: w.n, serie: w.serie, felder: [] } };
    const sicher = (k) => { e.unsicher = e.unsicher.filter((x) => x !== k); }, nimm = (k, x) => { if (e[k] !== x) e.wissen.felder.push(k); e[k] = x; sicher(k); };
    nimm("lieferant", w.name);
    const f = w.felder || {};
    // Verwechselte Zeichen gibt es nur bei Texterkennung: In einem digitalen PDF gilt die Nummer, wie sie dasteht.
    // Hat fast jede Nummer eine andere Form (z. B. zufällige Zeichen), sagt die Form nichts aus
    if (f.nr?.formen?.length) {
      const bild = b.quelle === "ocr", frei = f.nr.formen.length >= 3 || (f.nr.formen.length === 2 && w.n <= 2);
      const passt = f.nr.formen.includes(form(b.nr)) || (frei && !!b.nr), da = anDerStelle("nr", b, { ...f.nr, genau: !bild || frei }), glatt = bild && !frei && b.nr && f.nr.formen.map((x) => anpassen(b.nr, x)).find(Boolean);
      if (da && (f.nr.korr || !passt || b.unsicher.includes("nr"))) nimm("nr", da);
      else if (!passt && glatt) { nimm("nr", glatt); if (w.n < 2) e.unsicher.push("nr"); }
      else if (!passt && w.n >= 2) { if (!e.unsicher.includes("nr")) e.unsicher.push("nr"); e.hinweise.push(`Die Belegnummer sieht anders aus als sonst bei ${w.name}.`); }
    }
    const tag = f.datum && (f.datum.korr || !b.datum || b.unsicher.includes("datum")) ? anDerStelle("datum", b, f.datum) : ""; if (tag) nimm("datum", tag);
    // Geht Netto + Steuer = Brutto auf, bleibt der gelesene Betrag, außer er musste hier schon einmal korrigiert werden
    const geld = f.betrag && b.waehrung === "EUR" && (f.betrag.korr || (b.probe !== true && b.unsicher.includes("betrag"))) ? Math.abs(+anDerStelle("betrag", b, f.betrag) || 0) : 0;
    if (geld && Math.abs(geld - Math.abs(b.betrag)) > 0.004) { nimm("betrag", geld * (b.art === "gutschrift" ? -1 : 1)); e.brutto = geld; if (e.euro !== null) e.euro = e.betrag; e.netto = null; e.ust = null; e.probe = null; }
    if (typeof w.satz === "number" && b.unsicher.includes("satz") && b.satz === null) { e.satz = w.satz; e.hinweise.push(`Steuersatz ${w.satz} % wie zuletzt bei ${w.name}, im Beleg nicht gefunden.`); sicher("satz"); }
    return e;
  }

  /* ---------- Lernen ---------- */
  // Wo steht der bestätigte Wert? Beschriftung davor in der Zelle, links daneben oder darüber
  function ortVon(feld, b, wert) {
    const ziel = feld === "nr" ? knapp(wert) : wert, z = b.zeilen || [], gut = (s) => /[a-z]{3}/.test(klein(s)) && !/^(?:eur|euro|usd|chf|gbp|in eur)$/.test(klein(s)) && eng(s).length <= 40; let erst = null;
    const trifft = (s) => feld === "datum" ? isoIn(s) === ziel : feld === "betrag" ? betraegeIn(s).some((x) => Math.abs(Math.abs(x) - Math.abs(ziel)) < 0.005)
      : woerterVon(s).some((t) => { const k = knapp(t).replace(/^[#:.]+|[#:.,;]+$/g, ""); return k === ziel || (k.length >= 5 && k.length === ziel.length && abstand(k, ziel) <= 2) || (ziel.length >= 6 && k.startsWith(ziel) && k.length <= ziel.length + 2); });
    // Beim Betrag zählt die letzte Fundstelle (Endsumme), sonst die erste
    for (const [i, r] of (feld === "betrag" ? [...z.entries()].reverse() : z.entries())) for (const [k, c] of r.entries()) {
      if (!trifft(c)) continue;
      const w = c.split(/(?<=\s)/); let n = w.length; while (n > 0 && !trifft(w.slice(n - 1).join(""))) n--;
      const davor = w.slice(0, Math.max(0, n - 1)).join("");
      if (gut(davor)) return { anker: eng(davor), ort: "zelle" };
      if (k && gut(r[k - 1])) return { anker: eng(r[k - 1]), ort: "rechts" };
      const oben = z[i - 1]?.[k] || ""; if (gut(oben) && !erst) erst = { anker: eng(oben), ort: "unten" };
    }
    return erst;
  }
  // werte: { nr, datum, betrag, name, satz } wie bestätigt. s = Kopie des Status (in statusAendern)
  function lernen(s, b, ein) {
    const name = String(ein?.name || "").trim(); if (!b || eng(name).length < 3) return;
    const wissen = s.belegwissen = { ...(s.belegwissen || {}) }, roh = b.roh || b;
    // Der bestätigte Name entscheidet, sonst käme der Beleg eines anderen in ein fremdes Profil
    let id = Object.keys(wissen).find((k) => eng(wissen[k].name) === eng(name)) || eng(name).slice(0, 40);
    const w = { n: 0, serie: 0, ids: [], ...(wissen[id] || {}), name }, felder = { ...(w.felder || {}) };
    const ids = new Set([...w.ids, "n:" + eng(name), ...(b.ustid ? ["u:" + knapp(b.ustid)] : []), ...(eng(roh.lieferant).length > 3 ? ["n:" + eng(roh.lieferant)] : [])]);
    // Kennung schon bei einem anderen Lieferanten (z. B. die eigene USt-IdNr.): sie taugt nicht zum Erkennen
    const gesperrt = new Set(wissen._gesperrt?.ids || []);
    for (const [k, x] of Object.entries(wissen)) if (k !== id && k !== "_gesperrt") for (const i of ids) if (x.ids?.includes(i) && i !== "n:" + eng(name)) { gesperrt.add(i); wissen[k] = { ...x, ids: x.ids.filter((y) => y !== i) }; }
    w.ids = [...ids].filter((i) => !gesperrt.has(i)).slice(-12); if (gesperrt.size) wissen._gesperrt = { ids: [...gesperrt].slice(-50) };
    const gleich = (k, a) => k === "betrag" ? Math.abs(Math.abs(+a || 0) - Math.abs(+ein[k] || 0)) < 0.005 : k === "nr" ? knapp(a) === knapp(ein[k]) : a === ein[k];
    let richtig = eng(b.lieferant) === eng(name);
    for (const k of FELDER) {
      if (!ein[k]) continue;
      if (!gleich(k, b[k])) richtig = false;
      const alt = felder[k] || {}, ort = b.waehrung !== "EUR" && k === "betrag" ? null : ortVon(k, b, ein[k]), neu = { ...alt, ...(ort || {}) };
      // Einmal falsch gelesen: ab jetzt geht die gelernte Stelle vor. Führt sie selbst daneben, gilt sie nicht mehr
      if (!gleich(k, roh[k])) { if (ort) neu.korr = true; else { delete neu.korr; if (b.wissen?.felder.includes(k)) { delete neu.anker; delete neu.ort; } } }
      else if (b.wissen?.felder.includes(k) && !gleich(k, b[k])) delete neu.korr;
      if (k === "nr") {
        neu.formen = [...new Set([form(ein.nr), ...(alt.formen || [])])].slice(0, 4);
        const lang = knapp(roh.nr).length - knapp(ein.nr).length; if (lang > 0 && lang <= 2 && knapp(roh.nr).startsWith(knapp(ein.nr))) neu.kuerzen = lang;
      }
      felder[k] = neu;
    }
    if (typeof ein.satz === "number") w.satz = ein.satz;
    w.felder = felder; w.n++; w.serie = richtig ? w.serie + 1 : 0; w.zuletzt = new Date().toISOString().slice(0, 10); wissen[id] = w;
    const k = Object.keys(wissen).filter((x) => x !== "_gesperrt"); if (k.length > MAX) k.sort((x, y) => String(wissen[x].zuletzt).localeCompare(String(wissen[y].zuletzt))).slice(0, k.length - MAX).forEach((x) => delete wissen[x]);
  }
  // Eine Zeile für die Anzeige
  function stand(b) {
    const w = b?.wissen; if (!w) return "";
    return `Bekannter Lieferant: ${w.n}× bestätigt${w.serie > 1 ? `, zuletzt ${w.serie}× ohne Korrektur` : ""}.${w.felder.length ? ` Nach Gelerntem ergänzt: ${w.felder.map((k) => ({ nr: "Nummer", datum: "Datum", betrag: "Betrag", lieferant: "Name" })[k]).join(", ")}.` : ""}`;
  }
  return { anwenden, lernen, finden, stand, form, anpassen };
})();
