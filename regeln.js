/* Büro – Regeln ohne Claude (kein Verbrauch).
   Lernt aus euren bisherigen Ablagen (status.json: protokoll, mailOrdner; vorschlaege.json) und schlägt für bekannte
   Absender sofort Ordner, Dateinamen und eine Handlungsempfehlung vor. Abgelegt wird erst nach Bestätigung.
   Text kommt aus der Datei selbst: E-Mail-Kopf (.eml) bzw. Textebene des durchsuchbaren PDFs (pdf.js, nur bei Bedarf geladen).
   Fristen erkennen Regeln nicht – das macht Claude beim nächsten Lauf; ein Vorschlag von Claude ersetzt die Regel. */
(function () {
  const CACHE = "se.regeltext";   // Text je Datei-ID (gekürzt), damit nicht jedes Mal neu geladen wird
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

  // Regeln aus der Vergangenheit: je Absender der zuletzt bestätigte Ordner und Name
  function lernen(status, vorschlaege) {
    const regeln = new Map();
    const vListe = (vorschlaege && vorschlaege.vorschlaege) || [];
    const nachId = new Map(vListe.map((v) => [v.id, v]));
    const dazu = (absender, r) => {
      const k = norm(absender); if (k.length < 4 || /^(rub|rueb)\b/.test(k)) return;
      regeln.set(k, { ...r, absender, schluessel: k });   // spätere Einträge überschreiben frühere = zuletzt gilt
    };
    for (const e of (status && status.protokoll) || []) {
      if (e.test || e.mail || e.todo || !e.ordner || String(e.ordner).startsWith("Scans")) continue;
      const v = nachId.get(e.id);
      const absender = e.absender || (v && v.absender);
      if (absender) dazu(absender, { ordner: e.ordner, zweitordner: e.zweitordner || "", ...zerlegeName(e.nach), zuletzt: String(e.zeit || "").slice(0, 10) });
    }
    const adressen = (status && status.mailOrdner) || {};
    return { regeln, adressen };
  }

  async function downloadUrl(id) {
    const meta = await graph(`${GRAPH}/items/${encodeURIComponent(id)}?select=id,@microsoft.graph.downloadUrl`);
    return meta && meta["@microsoft.graph.downloadUrl"];
  }
  let pdfjs = null;
  async function pdfText(url) {
    if (!pdfjs) {
      pdfjs = await import("./vendor/pdfjs/pdf.min.mjs");
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("vendor/pdfjs/pdf.worker.min.mjs", location.href).href;
    }
    const doc = await pdfjs.getDocument({ url, isEvalSupported: false }).promise;
    let text = "";
    for (let i = 1; i <= Math.min(doc.numPages, 2) && text.length < MAX_TEXT; i++) {
      const seite = await (await doc.getPage(i)).getTextContent();
      text += seite.items.map((x) => x.str).join(" ") + "\n";
    }
    doc.destroy();
    return text.slice(0, MAX_TEXT);
  }
  // E-Mail (.eml): Kopfzeilen und Anfang des Textes
  function emlText(roh) {
    const kopf = roh.split(/\r?\n\r?\n/)[0].replace(/\r?\n[ \t]+/g, " ");
    const feld = (n) => { const m = new RegExp("^" + n + ":\\s*(.+)$", "im").exec(kopf); return m ? m[1].trim() : ""; };
    const deco = (s) => s.replace(/=\?utf-8\?q\?(.+?)\?=/gi, (_, x) => { try { return decodeURIComponent(x.replace(/_/g, " ").replace(/=([0-9A-F]{2})/gi, "%$1")); } catch { return x; } })
      .replace(/=\?utf-8\?b\?(.+?)\?=/gi, (_, x) => { try { return decodeURIComponent(escape(atob(x))); } catch { return x; } });
    return { von: deco(feld("From")), betreff: deco(feld("Subject")), datum: feld("Date"), text: (deco(feld("From")) + "\n" + deco(feld("Subject")) + "\n" + roh.slice(kopf.length, kopf.length + MAX_TEXT)) };
  }
  async function textVon(d) {
    let cache = {}; try { cache = JSON.parse(localStorage.getItem(CACHE) || "{}"); } catch {}
    if (cache[d.id]) return cache[d.id];
    const e = endung(d.name).toLowerCase();
    if (![".pdf", ".eml"].includes(e) || d.size > 15e6) return null;
    const url = await downloadUrl(d.id); if (!url) return null;
    let erg;
    if (e === ".eml") { const roh = await (await fetch(url)).text(); erg = emlText(roh.slice(0, 60000)); }
    else erg = { text: await pdfText(url) };
    // Cache klein halten: nur die letzten 40 Dateien
    const ids = Object.keys(cache); if (ids.length > 40) delete cache[ids[0]];
    cache[d.id] = erg; try { localStorage.setItem(CACHE, JSON.stringify(cache)); } catch {}
    return erg;
  }

  // erstes Datum im Text (TT.MM.JJJJ), sonst Datum der E-Mail bzw. der Datei
  function datumAus(info, d) {
    const m = /\b(\d{1,2})\.(\d{1,2})\.(20\d{2})\b/.exec(info.text || "");
    if (m && +m[2] >= 1 && +m[2] <= 12 && +m[1] >= 1 && +m[1] <= 31) return `${m[3]}-${("0" + m[2]).slice(-2)}-${("0" + m[1]).slice(-2)}`;
    const md = info.datum && new Date(info.datum); if (md && !isNaN(md)) return md.toISOString().slice(0, 10);
    return String(d.createdDateTime || isoHeute()).slice(0, 10);
  }

  function vorschlag(d, info, gelernt) {
    if (!info || !gelernt) return null;
    const t = " " + norm(info.text) + " ", von = norm(info.von);
    let treffer = null;
    // 1. E-Mail-Adresse oder Domain, die schon einmal abgelegt wurde (Post → „In OneDrive ablegen“)
    const adr = (/[\w.+-]+@[\w.-]+/.exec(info.von || "") || [""])[0].toLowerCase();
    if (adr) {
      const ordner = gelernt.adressen[adr] || gelernt.adressen["@" + adr.split("@")[1]];
      if (ordner) treffer = { ordner, absender: info.von.replace(/<.*>/, "").replace(/"/g, "").trim() || adr, thema: info.betreff || "", art: "", person: "", grund: "E-Mail-Absender" };
    }
    // 2. bekannter Absender im Text (längster Name gewinnt)
    if (!treffer) {
      let best = null;
      for (const r of gelernt.regeln.values()) {
        if ((von && von.includes(r.schluessel)) || t.includes(" " + r.schluessel + " ")) if (!best || r.schluessel.length > best.schluessel.length) best = r;
      }
      if (best) treffer = { ...best, grund: "Absender" };
    }
    if (!treffer) return null;
    const datum = datumAus(info, d);
    const thema = (treffer.thema || "Schreiben").replace(/[\\/:*?"<>|#%]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
    const dateiname = `${datum} ${treffer.art ? treffer.art + " " : ""}${thema}${treffer.person ? " - " + treffer.person : ""}${endung(d.name)}`;
    const kurz = treffer.ordner.split("/").slice(-2).join(" › ");
    return {
      id: d.id, datei: d.name, quelle: "regel", datum, absender: treffer.absender, art: treffer.art, person: treffer.person,
      dateiname, zielordner: treffer.ordner, zweitordner: treffer.zweitordner || "", todo: null, sicherheit: "mittel",
      empfehlung: `Ablegen in „${kurz}“ – wie zuletzt bei ${treffer.absender}. Fristen sind noch nicht geprüft: im Zweifel öffnen oder auf Claude warten.`,
      hinweis: `Vorschlag aus euren bisherigen Ablagen (${treffer.grund} „${treffer.absender}“), ohne Claude. Claudes nächster stündlicher Lauf ersetzt ihn, falls er etwas anderes oder eine Frist findet.`,
    };
  }

  // Für alle Scans ohne Claude-Vorschlag: Regelvorschläge erzeugen (nacheinander, damit das Handy nicht stockt)
  async function anwenden(dateien, status, vorschlaege, istVorschlag, fertig) {
    const gelernt = lernen(status, vorschlaege);
    if (!gelernt.regeln.size && !Object.keys(gelernt.adressen).length) return {};
    const erg = {};
    for (const d of dateien) {
      if (istVorschlag(d)) continue;
      try { const info = await textVon(d); const v = vorschlag(d, info, gelernt); if (v) { erg[d.id] = v; fertig && fertig(erg); } }
      catch (e) { console.warn("Regel", d.name, e); }
    }
    return erg;
  }

  window.REGELN = { lernen, vorschlag, anwenden, zerlegeName, emlText, datumAus };
})();
