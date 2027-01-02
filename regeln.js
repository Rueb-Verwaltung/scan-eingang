/* Büro – Regeln ohne Claude (kein Verbrauch).
   Lernt aus euren bisherigen Ablagen (status.json: protokoll, mailOrdner; vorschlaege.json) und schlägt für bekannte
   Absender sofort Ordner, Dateinamen und eine Handlungsempfehlung vor. Abgelegt wird erst nach Bestätigung.
   Text kommt aus der Datei selbst: E-Mail-Kopf (.eml) bzw. Textebene des durchsuchbaren PDFs (pdf.js, nur bei Bedarf geladen).
   Dazu ein Stichwortkatalog (KATALOG): Dokumentart, Ordner, To-Do, Frist und Betrag – ganz ohne Claude.
   Claude bleibt Rückfall: ein Vorschlag von Claude ersetzt die Regel. */
(function () {
  const CACHE = "se.regeltext4";   // Text je Datei-ID (gekürzt), damit nicht jedes Mal neu geladen wird
  const MAX_TEXT = 6000;
  const norm = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9@.]+/g, " ").trim();
  const endung = (n) => (String(n).match(/\.[A-Za-z0-9]{2,5}$/) || [""])[0];
  const isoHeute = () => new Date().toISOString().slice(0, 10);

  // „2026-12-10 R Hundesteuer - Rüb, Peter.pdf“ → { art: "R", thema: "Hundesteuer", person: "Rüb, Peter" }
  function zerlegeName(n) {
    let s = String(n || "").replace(/\.[A-Za-z0-9]{2,5}$/, "").replace(/^\d{4}-\d{2}-\d{2}\s+/, "");
    let art = ""; const a = /^([RGLSZ])\s+(.+)$/.exec(s); if (a) { art = a[1]; s = a[2]; }
    let person = ""; const p = /^(.+?)\s+-\s+(Rüb,\s+.+)$/.exec(s); if (p) { s = p[1]; person = p[2]; }
    return { art, thema: s.trim(), person };
  }

  // Regeln aus der Vergangenheit: je Absender der zuletzt bestätigte Ordner und Name; weitere Namen desselben Absenders in „formen“ (C260)
  function lernen(status, vorschlaege) {
    const regeln = new Map();
    const vListe = (vorschlaege && vorschlaege.vorschlaege) || [];
    const nachId = new Map(vListe.map((v) => [v.id, v]));
    const dazu = (absender, r, statt) => {
      const k = norm(absender); if (k.length < 4 || /^(rub|rueb)\b/.test(k)) return;
      const formen = window.BESTAND ? window.BESTAND.formMerken(regeln.get(k)?.formen || [], r, absender, statt) : [r];
      regeln.set(k, { ...r, absender, schluessel: k, formen });   // spätere Einträge überschreiben frühere = zuletzt gilt
    };
    for (const e of (status && status.protokoll) || []) {
      if (e.test || e.mail || !e.ordner || String(e.ordner).startsWith("Scans")) continue;
      const v = nachId.get(e.id);
      const absender = e.absender || (v && v.absender);
      // Umbenannt, obwohl der Vorschlag zum Text passte: eine Berichtigung, der alte Name gilt nicht mehr. Passte er nicht, war es ein anderes Thema, und beide bleiben.
      // Einträge vor C260 sagen das nicht; für sie gilt wie bisher nur der letzte Name.
      const statt = e.berichtigt !== false && e.geaendert?.dateiname?.[0] ? zerlegeName(e.geaendert.dateiname[0]) : null, tag = (/^\d{4}-\d{2}(?:-\d{2})?/.exec(e.nach || "") || [String(e.zeit || "").slice(0, 10)])[0];
      if (absender) dazu(absender, { ordner: e.ordner, zweitordner: e.zweitordner || "", ...zerlegeName(e.nach), tag, zuletzt: String(e.zeit || "").slice(0, 10) }, statt);
    }
    const adressen = (status && status.mailOrdner) || {};
    return { regeln, adressen, bestand: window.BESTAND ? window.BESTAND.themen() : [] };   // bestand: Themen aus dem Archiv (C224)
  }

  let pdfjs = null;
  async function pdfBibliothek() {
    if (!pdfjs) {
      pdfjs = await import("./vendor/pdfjs/pdf.min.mjs");
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("vendor/pdfjs/pdf.worker.min.mjs", location.href).href;
    }
    return pdfjs;
  }
  // Text der ersten Seiten für die Regeln, dazu der ausgelesene Beleg (beleg.js) aus allen Seiten
  async function pdfLesen(url, wahl) {
    await pdfBibliothek();
    const doc = await pdfjs.getDocument({ ...(typeof url === "string" ? { url } : { data: url }), isEvalSupported: false }).promise;
    let text = "";
    for (let i = 1; i <= Math.min(doc.numPages, 2) && text.length < MAX_TEXT; i++) {
      const seite = await (await doc.getPage(i)).getTextContent();
      text += seite.items.map((x) => x.str + (x.hasEOL ? "\n" : " ")).join("").replace(/[ \t]+/g, " ") + "\n";
    }
    let beleg = null;
    try { beleg = await BELEG.ausPdf(doc, wahl); } catch (e) { console.warn("Beleg", e); }
    doc.destroy();
    return { text: text.slice(0, MAX_TEXT), beleg };
  }
  // C145: Textteil einer .eml entschlüsseln (Quoted-Printable, Base64, Zeichensatz); reiner Text vor HTML
  function mimeText(roh, tiefe = 0) {
    const m = /\r?\n\r?\n/.exec(roh); if (!m) return { art: "", text: "" };
    const kopf = roh.slice(0, m.index).replace(/\r?\n[ \t]+/g, " "), rumpf = roh.slice(m.index + m[0].length);
    const feld = (n) => (new RegExp("^" + n + ":\\s*(.+)$", "im").exec(kopf) || ["", ""])[1].trim();
    const typ = feld("Content-Type") || "text/plain", grenze = /boundary="?([^";]+)"?/i.exec(typ);
    if (/^multipart\//i.test(typ) && grenze && tiefe < 5) {
      const teile = rumpf.split("--" + grenze[1].trim()).slice(1).filter((x) => !x.startsWith("--")).map((x) => mimeText(x.replace(/^[ \t]*\r?\n/, "\n").replace(/^\n(?=[^\r\n])/, ""), tiefe + 1)).filter((x) => x.text.trim());
      return teile.find((x) => x.art === "plain") || teile[0] || { art: "", text: "" };
    }
    if (!/^text\/(plain|html)/i.test(typ) || /attachment/i.test(feld("Content-Disposition"))) return { art: "", text: "" };
    const kodierung = feld("Content-Transfer-Encoding").toLowerCase(), satz = (/charset="?([^";\s]+)/i.exec(typ) || [])[1] || "utf-8";
    let text = rumpf;
    try {
      let bin = null;
      if (kodierung === "base64") { const b = rumpf.replace(/[^A-Za-z0-9+/]/g, ""); bin = atob(b.length % 4 === 1 ? b.slice(0, -1) : b); }
      else if (kodierung === "quoted-printable") bin = rumpf.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
      if (bin !== null && !/[^\x00-\xff]/.test(bin)) text = new TextDecoder(satz).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
    } catch { /* unbekannter Zeichensatz: Text roh lassen */ }
    const html = /^text\/html/i.test(typ);
    if (html) text = new DOMParser().parseFromString(text.replace(/<(style|script)[\s\S]*?<\/\1>/gi, "").replace(/<(br|\/p|\/div|\/tr|\/li|\/h\d)[^>]*>/gi, "$&\n"), "text/html").body.textContent;
    return { art: html ? "html" : "plain", text };
  }
  // E-Mail (.eml): Kopfzeilen und Anfang des Textes
  function emlText(roh) {
    const kopf = roh.split(/\r?\n\r?\n/)[0].replace(/\r?\n[ \t]+/g, " ");
    const feld = (n) => { const m = new RegExp("^" + n + ":\\s*(.+)$", "im").exec(kopf); return m ? m[1].trim() : ""; };
    const deco = (s) => s.replace(/=\?utf-8\?q\?(.+?)\?=/gi, (_, x) => { try { return decodeURIComponent(x.replace(/_/g, " ").replace(/=([0-9A-F]{2})/gi, "%$1")); } catch { return x; } })
      .replace(/=\?utf-8\?b\?(.+?)\?=/gi, (_, x) => { try { return decodeURIComponent(escape(atob(x))); } catch { return x; } });
    return { von: deco(feld("From")), betreff: deco(feld("Subject")), datum: feld("Date"), text: (deco(feld("From")) + "\n" + deco(feld("Subject")) + "\n" + (mimeText(roh).text || roh.slice(kopf.length)).slice(0, MAX_TEXT)) };
  }
  // C194: Text aus dem Bild gelesen – zum Dokument merken, damit es nur einmal gelesen wird
  function textMerken(id, erg) {
    let cache = {}; try { cache = JSON.parse(localStorage.getItem(CACHE) || "{}"); } catch {}
    cache[id] = { ...erg, text: String(erg.text || "").slice(0, MAX_TEXT), bild: true }; try { localStorage.setItem(CACHE, JSON.stringify(cache)); } catch {}
    return cache[id];
  }
  async function textVon(d) {
    let cache = {}; try { cache = JSON.parse(localStorage.getItem(CACHE) || "{}"); } catch {}
    if (cache[d.id]) return cache[d.id];
    const e = endung(d.name).toLowerCase();
    if (![".pdf", ".eml"].includes(e) || d.size > 15e6) return null;
    const res = await window.RB_LADEN.datei({ id: d.id }); if (!res.ok) return null;
    let erg;
    if (e === ".eml") { const roh = await res.text(); erg = emlText(roh.slice(0, 60000)); }
    else erg = await pdfLesen(new Uint8Array(await res.arrayBuffer()));
    // Cache klein halten: nur die letzten 40 Dateien
    const ids = Object.keys(cache); if (ids.length > 40) delete cache[ids[0]];
    cache[d.id] = erg; try { localStorage.setItem(CACHE, JSON.stringify(cache)); } catch {}
    return erg;
  }

  // erstes Datum im Text (TT.MM.JJJJ), sonst Datum der E-Mail bzw. der Datei
  function datumAus(info, d) {
    // erstes Datum im Text, das keine Frist ist („bis zum …“, „fällig am …“); sonst das Datum der Mail oder Datei
    const m = [...String(info.text || "").matchAll(/\b(\d{1,2})\.(\d{1,2})\.(20\d{2})\b/g)].find((x) => !/(?:\bbis(?:\s+(?:spätestens|zum|am))*|fällig(?:\s+(?:am|zum))?|spätestens(?:\s+(?:am|zum|bis))*)\s*$/i.test(info.text.slice(Math.max(0, x.index - 40), x.index)));
    if (m && +m[2] >= 1 && +m[2] <= 12 && +m[1] >= 1 && +m[1] <= 31) return `${m[3]}-${("0" + m[2]).slice(-2)}-${("0" + m[1]).slice(-2)}`;
    const md = info.datum && new Date(info.datum); if (md && !isNaN(md)) return md.toISOString().slice(0, 10);
    return String(d.createdDateTime || isoHeute()).slice(0, 10);
  }


  /* ── Katalog: Dokumentart, Ordner, To-Do und Frist aus Stichwörtern – funktioniert auch ohne gelernte Absender ──
     Reihenfolge = Vorrang (Mahnung vor Rechnung, Bescheid vor Vertrag …). „ordner“ sind Stichwörter, die im Pfad
     eines vorhandenen Ordners vorkommen sollen; gefunden wird der Ordner mit den meisten Treffern. */
  const KATALOG = [
    { id: "mahnung", name: "Mahnung", art: "R", wort: /\b(mahnung|zahlungserinnerung|letzte erinnerung|inkasso|mahngebuhr)/, ordner: ["rechnung", "finanz"], todo: "Mahnung – sofort bezahlen oder klären", tage: 3, dringend: true },
    { id: "lohn", name: "Lohnabrechnung", art: "G", wort: /\b(lohnabrechnung|gehaltsabrechnung|entgeltabrechnung|verdienstabrechnung|lohnsteuerbescheinigung)/, ordner: ["gehalt", "lohn", "einkommen"] },
    { id: "kontoauszug", name: "Kontoauszug", art: "Z", wort: /\b(kontoauszug|rechnungsabschluss|depotauszug|kontostand)/, ordner: ["bank", "konto"] },
    { id: "steuerbescheid", name: "Steuerbescheid", art: "S", wort: /\b(steuerbescheid|bescheid fur 20\d\d uber|einkommensteuer|festsetzung|finanzamt)/, ordner: ["steuer"], todo: "Bescheid prüfen (Einspruch bis)", einspruch: true },
    { id: "grundsteuer", name: "Grundsteuer", art: "S", wort: /\b(grundsteuer|grundsteuerwert|grundsteuermessbetrag)/, ordner: ["grundsteuer", "steuer", "immobil"], todo: "Bescheid prüfen (Einspruch bis)", einspruch: true },
    { id: "bescheid", name: "Bescheid", art: "Z", wort: /\b(bescheid|rechtsbehelfsbelehrung|widerspruch einlegen)/, ordner: ["behord", "bescheid"], todo: "Bescheid prüfen (Widerspruch/Einspruch bis)", einspruch: true },
    { id: "nebenkosten", name: "Nebenkostenabrechnung", art: "R", wort: /\b(nebenkostenabrechnung|betriebskostenabrechnung|heizkostenabrechnung|nebenkosten|betriebskosten)/, ordner: ["nebenkosten", "betriebskosten", "immobil", "vermiet"], todo: "Abrechnung prüfen", tage: 14 },
    { id: "spende", name: "Zuwendungsbestätigung", art: "S", wort: /\b(zuwendungsbestatigung|spendenbescheinigung|spendenquittung)/, ordner: ["spende", "steuer"] },
    { id: "gutschrift", name: "Gutschrift", art: "G", wort: /\b(gutschrift|erstattung|ruckerstattung)/, ordner: ["rechnung", "finanz"] },
    { id: "kuendigung", name: "Kündigung", art: "L", wort: /\b(kundigung|kundigungsbestatigung|vertragsende)/, ordner: ["vertrag"], todo: "Kündigung prüfen", tage: 7 },
    { id: "preiserhoehung", name: "Preisänderung", art: "L", wort: /\b(preiserhohung|preisanpassung|beitragsanpassung|anderung der preise|neue preise|beitragserhohung)/, ordner: ["vertrag", "versicherung"], todo: "Preisänderung prüfen (Sonderkündigung?)", tage: 14 },
    { id: "versicherung", name: "Versicherung", art: "L", wort: /\b(versicherungsschein|police|versicherungsnummer|beitragsrechnung|versicherung)/, ordner: ["versicherung"] },
    { id: "arzt", name: "Arzt", art: "Z", wort: /\b(befund|arztbrief|rezept|praxis dr|krankenkasse|heilbehandlung|privatliquidation)/, ordner: ["gesundheit", "arzt", "krank"] },
    { id: "schule", name: "Schule", art: "Z", wort: /\b(schule|kindergarten|kita|elternbrief|zeugnis|klassenfahrt)/, ordner: ["schule", "kinder", "kita"] },
    { id: "angebot", name: "Angebot", art: "Z", wort: /\b(angebot|kostenvoranschlag|gultig bis|bindefrist)/, ordner: ["angebot", "bau", "handwerk"], todo: "Angebot prüfen", tage: 14 },
    { id: "vertrag", name: "Vertrag", art: "L", wort: /\b(vertrag|vertragsbestatigung|auftragsbestatigung|allgemeine geschaftsbedingungen)/, ordner: ["vertrag"], todo: "Vertrag prüfen", tage: 14 },
    { id: "lieferschein", name: "Lieferschein", art: "Z", wort: /\b(lieferschein|lieferung erfolgt)/, ordner: ["rechnung", "einkauf"] },
    { id: "rechnung", name: "Rechnung", art: "R", wort: /\b(rechnung|rechnungsnummer|rechnungsbetrag|zahlbar|faellig|fallig|bitte uberweisen|iban)/, ordner: ["rechnung", "finanz"], todo: "Rechnung bezahlen", tage: 14 },
  ];
  const MONATE = { januar: 1, februar: 2, marz: 3, april: 4, mai: 5, juni: 6, juli: 7, august: 8, september: 9, oktober: 10, november: 11, dezember: 12 };
  const iso = (j, m, t) => `${j}-${("0" + m).slice(-2)}-${("0" + t).slice(-2)}`;
  const plusTage = (isoD, n) => { const d = new Date(isoD + "T12:00:00"); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  const plusMonat = (isoD) => { const [j, m, t] = isoD.split("-").map(Number); const ende = new Date(j, m + 1, 0).getDate(); const d = new Date(j, m, Math.min(t, ende), 12); return d.toISOString().slice(0, 10); };
  // Wochenende/Feiertag: Frist endet am nächsten Werktag (§ 108 Abs. 3 AO) – hier nur Sa/So berücksichtigt
  const werktag = (isoD) => { let d = new Date(isoD + "T12:00:00"); while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10); };
  // alle Daten im (normalisierten) Text: 12.01.2027, 12.1.27, 12. Januar 2027
  function datenIn(t) {
    const erg = [];
    for (const m of t.matchAll(/(?:^|[^0-9])(\d{1,2})\.(\d{1,2})\.(20\d{2}|\d{2})(?![0-9])/g)) {
      const j = m[3].length === 2 ? 2000 + +m[3] : +m[3];
      if (+m[2] >= 1 && +m[2] <= 12 && +m[1] >= 1 && +m[1] <= 31) erg.push({ pos: m.index, iso: iso(j, +m[2], +m[1]) });
    }
    for (const m of t.matchAll(/(?:^|[^0-9])(\d{1,2})\.?\s+(januar|februar|marz|april|mai|juni|juli|august|september|oktober|november|dezember)\s+(20\d{2})/g))
      erg.push({ pos: m.index, iso: iso(+m[3], MONATE[m[2]], +m[1]) });
    return erg.sort((a, b) => a.pos - b.pos);
  }
  // Text für den Katalog: klein, ohne Akzente, Punkte bleiben (für Daten und Beträge)
  const katNorm = (s) => String(s || "").toLowerCase().replace(/ä/g, "a").replace(/ö/g, "o").replace(/ü/g, "u").replace(/ß/g, "ss")
    .normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[ \t\r\n]+/g, " ");
  // Betrag: „Rechnungsbetrag 1.234,56 €“, „zu zahlen: 89,90 EUR“, sonst der größte Euro-Betrag
  function betragIn(t) {
    const zahl = (s) => +s.replace(/\./g, "").replace(",", ".");
    const m = /(rechnungsbetrag|gesamtbetrag|endbetrag|zu zahlen|zahlbetrag|offener betrag|gesamtsumme|summe brutto|brutto)[^0-9]{0,25}(\d{1,3}(?:\.\d{3})*,\d{2})/.exec(t);
    if (m) return zahl(m[2]);
    let max = 0;
    for (const x of t.matchAll(/(\d{1,3}(?:\.\d{3})*,\d{2})\s*(?:€|eur)/g)) max = Math.max(max, zahl(x[1]));
    return max || null;
  }
  // Fälligkeit: „zahlbar bis 15.01.2027“, „fällig am …“, „innerhalb von 14 Tagen“, „gültig bis …“
  function faelligIn(t, belegDatum) {
    const daten = datenIn(t);
    const nach = (re) => { const m = re.exec(t); if (!m) return null; const d = daten.find((x) => x.pos >= m.index && x.pos - m.index < 60); return d ? d.iso : null; };
    const bis = nach(/(zahlbar bis|zahlbar am|fallig am|fallig zum|fallig bis|zahlungsziel|zahlungsfrist|spatestens (?:bis )?(?:zum|am)|bitte bis|gultig bis|bindefrist|abbuchung am|lastschrift am|wird am)/);
    if (bis) return { frist: bis, grund: "laut Schreiben" };
    // C144: „Bitte überweisen Sie den Betrag bis zum 24.12.2026“ – nur im selben Satz mit dem Zahlen und nicht bei Zeiträumen („vom … bis zum …“)
    const z = /(?:uberweis|begleich|bezahl|zahlen|zahlbar|zahlung|einzahl|entricht|betrag)((?:[^.!?]|\.(?=\d)){0,110}?) (?:bis (?:spatestens )?zum|bis spatestens(?: am)?|spatestens bis(?: zum)?)(?= \d)/.exec(t);
    if (z && !/\b(?:vom|von|ab|zeitraum)\b.{0,12}?\b\d{1,2}\.(?:\d{1,2}\.| ?[a-z])/.test(z[1])) { const ende = z.index + z[0].length, d = daten.find((x) => x.pos >= ende && x.pos - ende < 3); if (d) return { frist: d.iso, grund: "laut Schreiben" }; }
    const n = /(?:innerhalb (?:von )?|binnen )(\d{1,3}) tag/.exec(t) || /zahlbar (?:in|nach) (\d{1,3}) tag/.exec(t) || /(\d{1,3}) tage netto/.exec(t);
    if (n && belegDatum) return { frist: plusTage(belegDatum, +n[1]), grund: `${n[1]} Tage ab Belegdatum` };
    if (/sofort (?:fallig|zahlbar)|ohne abzug sofort/.test(t) && belegDatum) return { frist: plusTage(belegDatum, 7), grund: "sofort fällig" };
    return null;
  }
  const lastschrift = (t) => /(lastschrift|abgebucht|bankeinzug|wird (?:von ihrem konto )?eingezogen|sepa-mandat|mandatsreferenz)/.test(t);

  /* C224: Lohn- und Gehaltsabrechnungen am Aufbau erkennen, nicht nur an der Überschrift. Viele heißen „Abrechnung der Brutto/Netto-Bezüge“
     und nennen eine Krankenkasse; dann gewann bisher „Arzt“. Verlangt „Abrechnung“ und mindestens vier typische Felder (verträgt Lesefehler). */
  const LOHN_FELDER = [/brutto ?\/ ?netto/, /(?:gehalts|lohn|entgelt|verdienst) ?abrechnung/, /lohnart/, /personal ?-? ?(?:nr|nummer)/, /steuer ?-? ?brutto/, /sv ?-? ?brutto/, /gesamt ?-? ?brutto/, /netto ?-? ?(?:verdienst|entgelt|lohn)/, /auszahlungsbetrag/, /steuerklasse|\bst\.? ?kl\b/, /(?:sv|sozialversicherungs) ?-? ?(?:nr|nummer)/, /krankenkasse/, /solidaritatszuschlag|kirchensteuer/];
  const lohnblatt = (text) => { const t = katNorm(text); return /abrechnung/.test(t) && LOHN_FELDER.filter((f) => f.test(t)).length >= 4; };
  // Abrechnungsmonat „für Dezember 2026“, „Abrechnungsmonat: Nov 2026“; sonst der Monat des Datums
  function lohnMonat(text, datum) {
    const m = /(?:bezuge ?|abrechnung ?|abrechnungsmonat ?:? ?|monat ?:? ?)(?:fur ?)?(?:den ?)?(?:monat ?)?(jan|feb|mar|apr|mai|jun|jul|aug|sep|okt|nov|dez)[a-z]*\.? ?(20\d\d)/.exec(katNorm(text));
    return m ? `${m[2]}-${("0" + (["jan", "feb", "mar", "apr", "mai", "jun", "jul", "aug", "sep", "okt", "nov", "dez"].indexOf(m[1]) + 1)).slice(-2)}` : String(datum || "").slice(0, 7);
  }
  // Arbeitgeber: erste Firma im Text; der Hersteller des Lohnprogramms („© … Nachdruck verboten“) zählt nicht
  function arbeitgeber(text) {
    for (const z of String(text || "").split("\n")) {
      if (/©|\(c\)|copyright|nachdruck|lizenz/i.test(z)) continue;
      const m = /(?:^|[^A-Za-zÄÖÜäöüß])([A-ZÄÖÜ][A-Za-zÄÖÜäöüß&.\- ]{1,50}?\s(?:GmbH|mbH|AG|KG|OHG|SE|UG|e\. ?V\.)(?:\s?[&+]\s?Co\.?\s?(?:KG|OHG))?)(?![A-Za-zÄÖÜäöüß])/.exec(z.replace(/\s+/g, " "));
      if (m) return m[1].trim();
    }
    return "";
  }
  // Jahresordner („…/2026“): der zum Abrechnungsjahr passende, sonst der Ordner darüber
  function jahresOrdner(pfad, jahr, ordner) {
    const m = /^(.+)\/(20\d\d)$/.exec(pfad), oben = m ? m[1] : pfad;
    return m && m[2] === jahr ? pfad : (ordner || []).find((o) => o === `${oben}/${jahr}`) || oben;
  }
  // Ordner einer Person („Rüb, Vorname“): Steht der Vorname im Dokument?
  function personPasst(pfad, t) {
    return pfad.split("/").some((teil) => { const m = /^[^,]+, (.+)$/.exec(teil.trim()); return !!m && katNorm(m[1]).split(/[^a-z]+/).some((n) => n.length > 2 && new RegExp(`(?:^|[^a-z])${n}(?![a-z])`).test(t)); });
  }

  // Ordner aus vorhandenen Pfaden wählen (meiste Stichwort-Treffer; bei Gleichstand die Person im Text, dann der kürzere Pfad)
  function ordnerFuer(stichwoerter, ordner, text = "") {
    let best = null, punkte = 0; const t = text ? katNorm(text) : "";
    for (const o of ordner || []) {
      const p = katNorm(o); if (/^scans\b/.test(p)) continue;
      let n = stichwoerter.reduce((s, w, i) => s + (p.includes(w) ? (stichwoerter.length - i) : 0), 0);
      if (n && t && personPasst(o, t)) n += 0.5;
      if (n > punkte || (n === punkte && n && o.length < best.length)) { best = o; punkte = n; }
    }
    return best || "";
  }

  // Katalog anwenden: gibt Art, To-Do, Frist, Betrag zurück (oder null)
  function erkennen(info, belegDatum) {
    const t = " " + katNorm((info.betreff || "") + " " + (info.text || "")) + " ";
    const beleg = info.beleg || null;
    const lohn = lohnblatt(t);
    let regel = lohn ? KATALOG.find((k) => k.id === "lohn") : KATALOG.find((k) => k.wort.test(t));
    // C190: Ist ein Beleg ausgelesen, zählt er. Ein Stichwort irgendwo im Text („ohne Mahnung in Verzug“, „Azure-Gutschrift 0“,
    // „Vertrag: 123“) macht daraus nichts anderes; Besonderes wie Mahnung oder Versicherung muss oben im Dokument stehen.
    if (beleg && !lohn) {
      // Fußzeilen- und Kleingedrucktes-Wörter zählen auch im Kopf nicht („Finanzamt Musterstadt“, „ohne Mahnung in Verzug“)
      const kopf = " " + katNorm((info.betreff || "") + " " + String(info.text || "").slice(0, 500)).replace(/\b(?:ohne|keine[rn]?|nach) (?:\w+ ){0,2}mahnung(?:en)?\b|\b(?:finanzamt|festsetzung|bescheid|versicherung|police|kontostand|nebenkosten|betriebskosten)\b/g, " ") + " ";
      regel = (beleg.art === "rechnung" && KATALOG.find((k) => !/^(gutschrift|rechnung|vertrag|kuendigung|angebot|lieferschein|preiserhoehung)$/.test(k.id) && k.wort.test(kopf))) || KATALOG.find((k) => k.id === beleg.art);
    }
    if (!regel) return null;
    const betrag = beleg ? (beleg.euro === null ? null : Math.abs(beleg.euro)) : ["rechnung", "mahnung", "nebenkosten", "gutschrift"].includes(regel.id) ? betragIn(t) : null;
    let frist = null, todo = null, hinweis = "", fristImText = false;
    if (regel.einspruch && belegDatum) {
      // Bekanntgabe am 4. Tag nach Aufgabe zur Post (§ 122 Abs. 2 Nr. 1 AO, seit 2025), Einspruch 1 Monat (§ 355 Abs. 1 AO)
      frist = werktag(plusMonat(werktag(plusTage(belegDatum, 4))));
      todo = regel.todo;
      hinweis = "Frist geschätzt: Bekanntgabe 4 Tage nach Bescheiddatum (§ 122 Abs. 2 AO) + 1 Monat (§ 355 AO). Maßgeblich ist die Rechtsbehelfsbelehrung.";
    } else if (regel.id === "rechnung" && beleg?.zahlung.bezahlt) {
      hinweis = `Laut Beleg schon bezahlt${beleg.zahlung.datum ? ` am ${beleg.zahlung.datum.split("-").reverse().join(".")}` : ""}.`;
    } else if (regel.id === "rechnung" && beleg?.zahlung.auto && beleg.zahlung.art !== "Lastschrift") {
      hinweis = `Wird automatisch abgebucht (${beleg.zahlung.art}), es ist nichts zu überweisen.`;
    } else if (regel.todo) {
      const f = beleg?.faellig ? { frist: beleg.faellig, grund: "laut Schreiben" } : faelligIn(t, belegDatum); fristImText = !!f;
      if (regel.id === "rechnung" && lastschrift(t) && !/(mahnung|ruckstand)/.test(t)) {
        todo = "Abbuchung kontrollieren"; frist = f ? f.frist : (belegDatum ? plusTage(belegDatum, 14) : ""); hinweis = "Wird per Lastschrift eingezogen – nur Kontoauszug prüfen.";
      } else {
        frist = f ? f.frist : (belegDatum ? plusTage(regel.dringend ? isoHeute() : belegDatum, regel.tage || 14) : "");
        todo = regel.todo; hinweis = f ? `Frist ${f.grund}.` : `Keine Frist im Text gefunden – Vorschlag: ${regel.tage || 14} Tage.`;
      }
      if (frist && frist < isoHeute() && !regel.dringend) { hinweis += " Frist liegt schon in der Vergangenheit."; }
    }
    if (todo && betrag) todo += ` (${betrag.toLocaleString("de-DE", { minimumFractionDigits: 2 })} €)`;
    return { regel, art: regel.art, betrag, todo: todo ? { text: todo, frist: frist || "" } : null, hinweis, fristImText, dringend: !!regel.dringend };
  }

  // Absender ohne Lernregel: erste Zeile mit GmbH/AG/Amt … oder E-Mail-Name
  function absenderRaten(info) {
    if (info.von) return info.von.replace(/<.*>/, "").replace(/"/g, "").trim();
    const firma = /(?:^|\n)\s*((?:[A-ZÄÖÜ][\wÄÖÜäöüß&.\-]*\s){0,4}?(?:[A-ZÄÖÜ][\wÄÖÜäöüß&.\-]*)\s(?:GmbH(?:\s&\sCo\.\sKG)?|AG|KG|OHG|GbR|SE|e\.\s?V\.|mbH))(?=[\s,.]|$)/.exec(String(info.text || "").replace(/[ \t]+/g, " "));
    if (firma) return firma[1].replace(/\s+/g, " ").trim().slice(0, 50);
    const amt = /\b((?:Finanzamt|Landratsamt|Stadtwerke|Stadt|Gemeinde|Sparkasse|Volksbank|Praxis Dr\.)\s[A-ZÄÖÜ][\wäöüß\-]+)/.exec(info.text || "");
    if (amt) return amt[1];
    const zeilen = String(info.text || "").split(/\n|\s{3,}/).map((z) => z.trim()).filter(Boolean).slice(0, 40);
    const z = zeilen.find((x) => x.length < 70 && /\b(GmbH|AG|KG|e\.\s?V\.|SE|mbH|Stadtwerke|Finanzamt|Landratsamt|Stadt|Gemeinde|Versicherung|Bank|Sparkasse|Praxis|Dr\.)/.test(x));
    return z ? z.replace(/\s*[,·|].*$/, "").slice(0, 50) : "";
  }

  // C195: Was über den Lieferanten schon bekannt ist, bessert die Auslese nach
  const gelernterBeleg = (b) => typeof BELEGWISSEN === "undefined" ? b : BELEGWISSEN.anwenden(b);
  function vorschlag(d, info, gelernt, ordnerListe) {
    if (!info || !gelernt) return null;
    const lohn = lohnblatt(info.text);   // C224: eine Gehaltsabrechnung ist nie ein Rechnungsbeleg
    const beleg = lohn ? null : gelernterBeleg(info.beleg !== undefined ? info.beleg : info.von ? null : BELEG.ausText(info.text));
    info = { ...info, beleg };
    const t = " " + norm(info.text) + " ", von = norm(info.von);
    let treffer = null;
    // 1. E-Mail-Adresse oder Domain, die schon einmal abgelegt wurde (Post → „In OneDrive ablegen“)
    const adr = (/[\w.+-]+@[\w.-]+/.exec(info.von || "") || [""])[0].toLowerCase();
    if (adr) {
      const ordner = gelernt.adressen[adr] || gelernt.adressen["@" + adr.split("@")[1]];
      if (ordner) treffer = { ordner, absender: info.von.replace(/<.*>/, "").replace(/"/g, "").trim() || adr, thema: info.betreff || info.thema || "", art: "", person: "", grund: "E-Mail-Absender" };
    }
    // 2. bekannter Absender im Text (längster Name gewinnt)
    if (!treffer) {
      let best = null;
      for (const r of gelernt.regeln.values()) {
        if ((von && von.includes(r.schluessel)) || t.includes(" " + r.schluessel + " ")) if (!best || r.schluessel.length > best.schluessel.length) best = r;
      }
      // C260: Welcher der Namen dieses Absenders passt zu diesem Schreiben?
      const wahl = best && window.BESTAND ? window.BESTAND.formWaehlen(best.formen, `${info.betreff || ""} ${info.thema || ""} ${info.text}`, best.absender) : null;
      if (best) treffer = { ...best, ...(wahl ? wahl.form : {}), wahl, grund: "Absender" };
    }
    // C224: Auf der Abrechnung stehen auch Krankenkasse und Bank. Deren gelernter Ordner gilt nicht, solange es einen Ordner für Abrechnungen gibt
    const lohnWorte = KATALOG.find((k) => k.id === "lohn").ordner;
    if (lohn && treffer && !ordnerFuer(lohnWorte, [treffer.ordner]) && ordnerFuer(lohnWorte, ordnerListe)) treffer = null;
    // C224: Kein Absender gelernt? Dann zählt, wo Schreiben zum selben Thema im Archiv liegen; erst danach das allgemeine Stichwort
    const wie = !treffer && !lohn && window.BESTAND ? window.BESTAND.finde(`${info.betreff || ""} ${info.text}`, gelernt.bestand, (o) => personPasst(o, katNorm(info.text))) : null;
    const datum = info.belegtag || (beleg && !beleg.unsicher.includes("datum") && beleg.datum) || datumAus(info, d);
    const kat = erkennen(info, datum);
    if (!treffer && !kat && !wie) return null;
    const absender = (lohn && arbeitgeber(info.text)) || (treffer ? treffer.absender : (!info.von && beleg?.lieferant) || absenderRaten(info));
    // Rechnung oder Gutschrift steht im Beleg; das zuletzt Gelernte gilt nur für andere Arten
    const art = lohn ? "" : wie && wie.art ? (beleg && beleg.art === "gutschrift" ? "G" : wie.art) : beleg && /^[RG]?$/.test((treffer && treffer.art) || "") && kat ? kat.art : (treffer && treffer.art) || (kat && kat.art) || "";
    const ordnerKat = kat ? ordnerFuer(kat.regel.ordner, ordnerListe, lohn ? info.text : "") : "";
    const monat = lohn ? lohnMonat(info.text, datum) : "", ziel = (treffer && treffer.ordner) || (wie && wie.ordner) || ordnerKat;
    const zielordner = ziel && (lohn || wie || (treffer?.wahl && !treffer.wahl.letzte)) ? jahresOrdner(ziel, (monat || datum).slice(0, 4), ordnerListe) : ziel;
    // C260: Betrag neu einsetzen, alte Nummern und Monate weglassen. Nicht sicher gelesen: lieber keiner als der alte
    const betragNeu = beleg ? ((beleg.unsicher.includes("betrag") && !beleg.betragKlar) || !beleg.betrag ? null : { wert: beleg.betrag, waehrung: beleg.waehrung }) : kat?.betrag ? { wert: kat.betrag, waehrung: "EUR" } : null;
    const ausName = treffer && treffer.wahl ? window.BESTAND.themaRein(treffer, datum, info.text, [], betragNeu) : treffer && treffer.thema;
    const roh = (lohn && absender) || ausName || (wie && window.BESTAND.themaFuer(wie, datum, info.text, ordnerListe, betragNeu)) || [kat && kat.regel.name, absender].filter(Boolean).join(" ") || "Schreiben";
    const thema = roh.replace(/[\\/:*?"<>|#%]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
    const person = (treffer && treffer.person) || "";
    const dateiname = lohn ? `${monat} ${thema}${endung(d.name)}` : `${wie && wie.monat ? datum.slice(0, 7) : datum} ${art ? art + " " : ""}${thema}${person ? " - " + person : ""}${endung(d.name)}`;
    const kurz = zielordner ? zielordner.split("/").slice(-2).join(" › ") : "";
    const todo = kat && kat.todo;
    const teile = [];
    if (kat) teile.push(`Erkannt: ${kat.regel.name}${kat.betrag ? `, ${kat.betrag.toLocaleString("de-DE", { minimumFractionDigits: 2 })} €` : ""}.`);
    if (todo) teile.push(`To-Do: ${todo.text}${todo.frist ? " bis " + todo.frist.split("-").reverse().join(".") : ""}.`);
    if (kurz) teile.push(`Ablegen in „${kurz}“${treffer ? ` – wie zuletzt bei ${treffer.absender}` : wie ? ` – wie bei „${wie.wie}“${wie.n > 1 ? ` (${wie.n}× dort)` : ""}` : " – Ordner nach Stichwort"}.`);
    else teile.push("Keinen passenden Ordner gefunden – bitte wählen.");
    if (wie && wie.unsicher) teile.push(`Ähnliches liegt auch in „${wie.oder.split("/").slice(-2).join(" › ")}“ – bitte prüfen.`);
    const vorbild = lohn ? null : treffer ? treffer.wahl && treffer : wie, offen = !lohn && treffer?.wahl && !treffer.wahl.belegt && treffer.wahl.andere.length > 0;
    if (vorbild && !betragNeu && window.BESTAND.hatBetrag(vorbild.thema)) teile.push("Betrag nicht sicher gelesen – bitte im Dateinamen ergänzen.");
    if (offen) teile.push(`Von diesem Absender gibt es mehrere Namen, zuletzt „${thema}“ – bitte prüfen.`);
    if (kat && kat.hinweis) teile.push(kat.hinweis);
    return {
      id: d.id, datei: d.name, quelle: "regel", datum, absender, art, person, betrag: kat ? kat.betrag : null, typ: kat ? kat.regel.id : "", typName: kat ? kat.regel.name : "", fachhinweis: (kat && kat.hinweis) || "",
      dateiname, zielordner, zweitordner: (treffer && treffer.zweitordner) || "", todo: todo || null, beleg, gelernt: !!treffer, fristImText: !!(kat && kat.fristImText),
      namePasst: !lohn && !!treffer?.wahl?.belegt,
      sicherheit: (wie && wie.unsicher) || offen ? "niedrig" : treffer && kat ? "hoch" : "mittel", dringend: kat ? kat.dringend : false,
      empfehlung: teile.join(" "),
      hinweis: `Vorschlag aus ${[treffer && `euren Ablagen (${treffer.grund} „${treffer.absender}“)`, wie && `eurem Archiv („${wie.wie}“)`, kat && `dem Stichwortkatalog (${kat.regel.name})`].filter(Boolean).join(" und ")}, ohne Claude. Claude kann bei Bedarf nachprüfen.`,
    };
  }

  /* C145: E-Mail nach denselben Regeln auswerten wie einen Scan. Gelesen werden der Mailtext (ohne zitierten Verlauf) und
     die Textebene der PDF-Anhänge; Beipackzettel (AGB, Datenschutz …) zählen nicht. „holen(anhang)“ liefert den Blob.
     Ergebnis: haupt = Vorschlag für Ordner und Aufgabe, namen = Dateiname je Anhang-ID. Nichts wird gespeichert. */
  const ZITAT = /^\s*(?:-{2,}\s*(?:urspr|original|weitergeleitet)|_{10,}|am .{5,120} schrieb|von: .+|from: .+|on .{5,120} wrote:|>)/im;
  const ohneZitat = (s) => { const t = String(s || ""), m = ZITAT.exec(t); return m && t.slice(0, m.index).trim().length > 20 ? t.slice(0, m.index) : t; };
  const BEIPACK = /(\bagb\b|bedingungen|datenschutz|widerruf|merkblatt|informationsblatt|flyer|prospekt)/i;
  async function mail(m, anhaenge, holen, gelernt, ordnerListe, bildLesen = null) {
    const abs = (m.from && m.from.emailAddress) || {}, von = `${abs.name || ""} <${abs.address || ""}>`;
    const basis = { von, betreff: m.subject || "", datum: m.receivedDateTime };
    const tag = String(m.receivedDateTime || "").slice(0, 10);
    // Bei der Mail selbst zählt der Empfangstag als Belegdatum, nicht das erste Datum im Text
    const text = /^\s*(?:wg|fw|fwd)\s*:/i.test(m.subject || "") ? String((m.body && m.body.content) || "") : ohneZitat(m.body && m.body.content);   // Weitergeleitet: das Zitat ist der Inhalt
    const eigen = vorschlag({ id: m.id, name: "x.eml", createdDateTime: m.receivedDateTime }, { ...basis, text: text.slice(0, MAX_TEXT), belegtag: tag }, gelernt, ordnerListe);
    // Eine IBAN allein (Signatur) macht aus einer Mail noch keine Rechnung
    const schwach = eigen && eigen.typ === "rechnung" && !eigen.gelernt && !/(rechnung|zahlbar|fällig|überweis)/i.test(`${m.subject || ""} ${text}`);
    const namen = {}, belege = [], texte = {}, ausgelesen = {}; let ungelesen = 0;
    const pdfs = (anhaenge || []).filter((a) => /\.pdf$/i.test(a.name) || /pdf/i.test(a.contentType || "")).filter((a) => !BEIPACK.test(String(a.name).replace(/_/g, " ")));
    // Erst alles lesen, dann zusammenführen: E-Rechnung (XML) neben dem PDF, Euro-Betrag im Zahlungsbeleg neben der Dollar-Rechnung
    const xml = (anhaenge || []).filter((a) => /\.xml$/i.test(a.name) && (a.size || 0) < 5e6).slice(0, 4), fotos = bildLesen ? (anhaenge || []).filter((a) => /\.(jpe?g|png|webp)$/i.test(a.name) && !a.isInline).slice(0, 3) : [];
    for (const a of xml) { try { const b = BELEG.ausXml(await (await holen(a)).text()); if (b) ausgelesen[a.id] = b; } catch (e) { console.warn("E-Rechnung", a.name, e); } }
    for (const [i, a] of [...pdfs, ...fotos].entries()) {
      if (i >= 4 || (a.size || 0) > 10e6) { ungelesen++; continue; }
      try {
        const foto = fotos.includes(a), blob = await holen(a);
        let erg = foto ? { text: "", beleg: null } : await pdfLesen(new Uint8Array(await blob.arrayBuffer()), { absender: von });
        if (erg.text.trim().length < 20 && !erg.beleg) { if (!bildLesen) { ungelesen++; continue; } erg = await bildLesen(blob, a); if (erg.text.trim().length < 20) { if (!foto) ungelesen++; continue; } }   // Bild-PDF ohne Textebene
        texte[a.id] = erg.text; if (erg.beleg && !lohnblatt(erg.text)) ausgelesen[a.id] = erg.beleg;
      } catch (e) { ungelesen++; console.warn("Regel Anhang", a.name, e); }
    }
    const lx = xml.filter((a) => ausgelesen[a.id]), lp = [...pdfs, ...fotos].filter((a) => ausgelesen[a.id]);
    for (const a of lp) {
      const p = ausgelesen[a.id], x = lx.find((y) => ausgelesen[y.id].nr === p.nr) || (lx.length === 1 && lp.length === 1 && Math.abs(Math.abs(ausgelesen[lx[0].id].betrag) - Math.abs(p.betrag)) < 0.06 ? lx[0] : null);
      if (x) ausgelesen[a.id] = ausgelesen[x.id] = BELEG.verbinden(ausgelesen[x.id], p);
    }
    const textBeleg = Object.values(ausgelesen).some((b) => b.euro === null) ? BELEG.ausText(text) : null;
    for (const b of Object.values(ausgelesen)) if (b.euro === null && b.art === "rechnung") {   // „Charged €18.50 using 1 USD = …“ steht oft nur in der Mail
      const e = BELEG.euroIn(text); if (e && BELEG.betraege(text).some((x) => Math.abs((x.wert ?? x) - Math.abs(b.betrag)) < 0.005)) { b.euro = e; b.unsicher = b.unsicher.filter((u) => u !== "betrag"); b.hinweise = b.hinweise.filter((h) => !/^Rechnung in /.test(h)); b.zahlung = { ...b.zahlung, art: b.zahlung.art || "Karte", bezahlt: true }; }
    }
    for (const b of Object.values(ausgelesen)) if (b.euro === null) {
      const q = [...Object.values(ausgelesen), textBeleg].find((y) => y && y !== b && y.euro !== null && y.waehrung === b.waehrung && Math.abs(y.betrag) === Math.abs(b.betrag));
      if (q) { b.euro = Math.abs(q.euro) * Math.sign(b.betrag); b.unsicher = b.unsicher.filter((u) => u !== "betrag"); b.hinweise = b.hinweise.filter((h) => !/^Rechnung in /.test(h)); if (q.zahlung.bezahlt) b.zahlung = q.zahlung; }
    }
    for (const k of Object.keys(ausgelesen)) ausgelesen[k] = gelernterBeleg(ausgelesen[k]);
    for (const a of [...lx.filter((x) => !lp.some((p) => ausgelesen[p.id] === ausgelesen[x.id])), ...pdfs, ...fotos]) {
      if (texte[a.id] === undefined && !ausgelesen[a.id]) continue;
      const v = vorschlag({ id: a.id, name: a.name, createdDateTime: m.receivedDateTime }, { ...basis, betreff: "", thema: m.subject || "", text: texte[a.id] || "", beleg: ausgelesen[a.id] || null }, gelernt, ordnerListe);
      if (v) { belege.push({ ...v, anhang: a.name }); if (!Object.values(namen).includes(v.dateiname)) namen[a.id] = v.dateiname; }
    }
    // Vorrang: Beleg mit echter Frist, dann Beleg mit Aufgabe, dann die Mail selbst
    const wert = (v) => (v.todo ? 2 : 0) + (v.fristImText ? 2 : 0) + (v.betrag ? 1 : 0) + (v.beleg ? 3 : 0) + (v.anhang ? 0.5 : 0);
    const haupt = [...belege, schwach ? null : eigen].filter(Boolean).sort((x, y) => wert(y) - wert(x))[0] || null;
    return { haupt, namen, ungelesen, texte, belege: ausgelesen };
  }

  // Für alle Scans ohne Claude-Vorschlag: Regelvorschläge erzeugen (nacheinander, damit das Handy nicht stockt)
  async function anwenden(dateien, status, vorschlaege, istVorschlag, fertig, ordnerListe) {
    const gelernt = lernen(status, vorschlaege);
    const erg = {};
    for (const d of dateien) {
      if (istVorschlag(d)) continue;
      try { const info = await textVon(d); const v = vorschlag(d, info, gelernt, ordnerListe); if (v) { erg[d.id] = v; fertig && fertig(erg); } }
      catch (e) { console.warn("Regel", d.name, e); }
    }
    return erg;
  }

  window.REGELN = { pdfBibliothek, textVon, textMerken, lernen, vorschlag, anwenden, mail, zerlegeName, emlText, datumAus, erkennen, ordnerFuer, KATALOG, BEIPACK };
})();
