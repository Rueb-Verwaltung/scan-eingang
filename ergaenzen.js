/* Bestehende Aufgabe ergänzen (C204) – dieselbe Datei in Kalender und Büro (ein Test prüft die Gleichheit).
   Baustein für die Fenster: Umschalter „Neue Aufgabe / Bestehende ergänzen“, Liste der offenen Aufgaben mit Suche,
   danach Datum und Ergänzungstext. Gewählt wird immer von Hand; passende Aufgaben stehen nur oben.
   Das Büro schreibt nie in die Kalender-Datei. Es legt eine Übergabedatei in den Eingang des Kalenders:
     { format: "rueb-ergaenzung", version: 1, von, eintraege: [{ kennung, id, titel, bisher, datum?, am, text, unterlagen: [] }] }
   Eigenes Format statt „rueb-vorschlag“: Eine ältere Kalender-Fassung lässt die Datei dadurch liegen, statt daraus eine
   neue Aufgabe zu machen. Zugeordnet wird nur über id; kennung sorgt dafür, dass jede Ergänzung genau einmal wirkt. */
const ERGAENZEN = (() => {
  "use strict";
  const FORMAT = "rueb-ergaenzung", VERSION = 1, MAX = 30;
  const istDatum = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || "");
  const WT = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
  const lesbar = (d) => (istDatum(d) ? `${WT[new Date(d + "T12:00:00Z").getUTCDay()]} ${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : "ohne Datum");
  const heuteTag = () => new Date().toLocaleDateString("sv");

  /* ---------- Passende Aufgaben: Wortvergleich, ohne KI ---------- */
  const klein = (t) => String(t || "").toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss");
  const FUELL = new Set("nachhaken email mail aufgabe bitte ihre ihrer ihnen unser unsere sehr geehrte geehrter damen herren gruss gruesse freundlichen freundliche vielen dank diese dieser dieses eine einen einer eines oder auch noch nicht wird werden wurde haben hatte sind sein fuer ueber unter nach beim durch wegen gesendet abgelegt info scan gmbh http https".split(" "));
  const woerter = (t) => new Set(klein(t).split(/[^a-z0-9]+/).filter((w) => w.length > 3 && !FUELL.has(w) && !/^(19|20)\d\d$/.test(w)));
  const kommtVor = (w, menge) => { if (menge.has(w)) return true; if (w.length > 5) for (const m of menge) if (m.length > 5 && (m.startsWith(w) || w.startsWith(m))) return true; return false; };
  // Betreff und Absender zählen mehr als der Text, der Titel der Aufgabe mehr als Notiz und Bereich
  function passende(liste, suche, max = 3) {
    const stark = woerter(suche?.stark), schwach = woerter(suche?.schwach);
    if (!stark.size && !schwach.size) return [];
    return liste.map((a) => {
      let p = 0;
      const titel = woerter(a.titel);
      for (const w of titel) p += kommtVor(w, stark) ? 3 : kommtVor(w, schwach) ? 1 : 0;
      for (const w of woerter(`${a.notiz || ""} ${a.bereich || ""}`)) if (!titel.has(w) && kommtVor(w, stark)) p += 1;
      return { a, p };
    }).filter((x) => x.p >= 3).sort((x, y) => y.p - x.p || nachDatum(x.a, y.a)).slice(0, max).map((x) => x.a);
  }
  const nachDatum = (a, b) => (a.faellig || "9999").localeCompare(b.faellig || "9999") || String(a.titel).localeCompare(String(b.titel), "de");

  /* ---------- Oberfläche ---------- */
  const schalterHtml = (neu = "Neue Aufgabe", da = "Bestehende ergänzen") => `<div class="segment eg-schalter" role="group" aria-label="${neu} oder ${da}">
    <button type="button" data-eg="neu" aria-pressed="true">${neu}</button><button type="button" data-eg="da" aria-pressed="false">${da}</button></div>`;
  const feldHtml = () => `<div class="eg" hidden></div>`;

  /* el    Bereich mit Umschalter und Feld
     opt   laden() → offene Aufgaben · suche() → { stark, schwach } · text() → Vorschlag für den Ergänzungstext
           datum: vorgegebene Frist (Nachhaken, Senden) · geaendert(an) · gezeichnet() · immer: ohne Umschalter */
  function binden(el, opt) {
    const box = el.querySelector(".eg"), finde = (s) => box.querySelector(s);
    let an = false, liste = null, wahl = null, q = "", text = null, datum = null, vorgabe = opt.datum || "", nr = 0;
    const gezeichnet = () => opt.gezeichnet?.(), kn = uid();   // eigene ids: zwei Fenster können übereinander offen sein

    const zeile = (a) => { const ueber = istDatum(a.faellig) && a.faellig < heuteTag();
      return `<li><button type="button" class="zeile" data-eg-id="${esc(a.id)}"><span class="zeile-haupt"><span class="zeile-titel">${esc(a.titel)}</span>
        <span class="zeile-sub"><span${ueber ? ' class="neg"' : ""}>${lesbar(a.faellig)}</span>${a.rhythmus ? "<span>wiederholt sich</span>" : ""}${a.bereich ? `<span>${esc(a.bereich)}</span>` : ""}${a.person ? `<span>${esc(a.person)}</span>` : ""}</span></span></button></li>`; };
    const gruppe = (titel, l) => (l.length ? `<li class="eg-kopf">${titel}</li>${l.map(zeile).join("")}` : "");
    function listeZeigen() {
      const ul = finde(".eg-liste"); if (!ul) return;
      const teile = klein(q).split(/\s+/).filter(Boolean);
      if (teile.length) {
        const treffer = liste.filter((a) => { const t = klein(`${a.titel} ${a.bereich || ""} ${a.person || ""} ${a.notiz || ""}`); return teile.every((w) => t.includes(w)); }).sort(nachDatum);
        ul.innerHTML = gruppe(treffer.length > MAX ? `${MAX} von ${treffer.length} Treffern` : "Treffer", treffer.slice(0, MAX)) || `<li class="eg-leer">Keine offene Aufgabe gefunden.</li>`;
      } else {
        const oben = passende(liste, opt.suche?.()), rest = liste.filter((a) => !oben.includes(a)).sort(nachDatum);
        ul.innerHTML = gruppe("Passt vielleicht", oben) + gruppe(rest.length > MAX ? `Offene Aufgaben (${MAX} von ${rest.length}, weitere über die Suche)` : "Offene Aufgaben", rest.slice(0, MAX))
          || `<li class="eg-leer">Es gibt keine offene Aufgabe.</li>`;
      }
      ul.querySelectorAll("[data-eg-id]").forEach((b) => b.addEventListener("click", () => { wahl = liste.find((a) => a.id === b.dataset.egId); datum = null; zeichnen(); box.scrollIntoView({ block: "nearest" }); }));
    }
    function datumZeigen() {
      const neu = finde(".eg-datum").value, alt = wahl.faellig || "", anders = !!neu && neu !== alt;
      finde(".eg-stand").innerHTML = anders ? `bisher ${lesbar(alt)} → <b>neu ${lesbar(neu)}</b>` : alt ? `Datum bleibt ${lesbar(alt)}` : "Bleibt ohne Datum";
      finde(".eg-serie").hidden = !(anders && wahl.rhythmus);
    }
    function zeichnen() {
      if (!an) { box.hidden = true; return; }
      box.hidden = false;
      if (!liste) { box.innerHTML = `<p class="hinweis eg-hinweis" role="status">Aufgaben werden geladen …</p>`; return; }
      if (!wahl) {
        box.innerHTML = `<input type="search" class="eg-suche" placeholder="Aufgabe suchen" aria-label="Offene Aufgabe suchen" value="${esc(q)}" autocomplete="off" enterkeyhint="search" data-kein-diktat>
          <ul class="liste eg-liste"></ul><p class="hinweis eg-hinweis">Eben erst angelegte Aufgaben stehen hier, sobald der Kalender einmal geöffnet war.</p>`;
        const s = finde(".eg-suche");
        s.addEventListener("input", (e) => { e.stopPropagation(); q = s.value; listeZeigen(); });
        s.addEventListener("change", (e) => e.stopPropagation());
        s.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); s.blur(); } });
        // Offene Tastatur: Suchfeld nach oben, damit die Treffer darunter sichtbar bleiben
        s.addEventListener("focus", () => setTimeout(() => s.isConnected && s.scrollIntoView({ block: "start" }), 250));
        listeZeigen(); return;
      }
      if (text === null) text = opt.text?.() || "";
      if (datum === null) datum = vorgabe || wahl.faellig || "";
      box.innerHTML = `<div class="eg-wahl"><span class="eg-titel"><small>Wird ergänzt</small><b>${esc(wahl.titel)}</b>${wahl.bereich || wahl.person ? `<small>${esc([wahl.bereich, wahl.person].filter(Boolean).join(" · "))}</small>` : ""}</span><button type="button" class="knopf-klein eg-andere">Andere</button></div>
        <div class="feld"><label for="eg-d-${kn}">Fällig</label><input type="date" id="eg-d-${kn}" class="eg-datum" value="${esc(datum)}"></div>
        <p class="eg-stand" role="status"></p>
        <p class="eg-serie" hidden>Achtung: Diese Aufgabe wiederholt sich. Mit dem neuen Datum verschiebt sich die ganze Serie.</p>
        <div class="feld block"><label for="eg-t-${kn}">Was kommt dazu?</label><textarea id="eg-t-${kn}" class="eg-text" rows="3">${esc(text)}</textarea></div>
        <p class="hinweis eg-hinweis">Wird mit dem heutigen Datum unten an die Notiz angehängt. Alles andere an der Aufgabe bleibt.</p>`;
      finde(".eg-andere").addEventListener("click", () => { wahl = null; datum = null; zeichnen(); });
      for (const ev of ["input", "change"]) finde(".eg-datum").addEventListener(ev, () => { datum = finde(".eg-datum").value; datumZeigen(); });
      finde(".eg-text").addEventListener("input", () => { text = finde(".eg-text").value; });
      datumZeigen(); gezeichnet();
    }
    async function laden() {
      const lauf = ++nr; liste = null; zeichnen();
      try { const l = await opt.laden(); if (lauf !== nr) return; liste = l; if (wahl) wahl = l.find((a) => a.id === wahl.id) || null; datum = null; zeichnen(); }
      catch (e) {
        if (lauf !== nr) return;
        console.warn("Aufgaben laden", e);
        box.innerHTML = `<p class="eg-fehler" role="alert">Die Aufgaben aus dem Kalender konnten nicht geladen werden.${opt.immer ? "" : " „Neue Aufgabe“ geht weiter."}</p><button type="button" class="knopf-klein eg-nochmal">Erneut versuchen</button>`;
        finde(".eg-nochmal").addEventListener("click", laden);
      }
    }
    function umschalten(ja) {
      if (an === ja) return;
      an = ja;
      el.querySelectorAll("[data-eg]").forEach((b) => b.setAttribute("aria-pressed", String((b.dataset.eg === "da") === an)));
      opt.geaendert?.(an);
      if (an && !liste) laden(); else zeichnen();
    }
    el.querySelectorAll("[data-eg]").forEach((b) => b.addEventListener("click", () => umschalten(b.dataset.eg === "da")));
    if (opt.immer) umschalten(true);
    return {
      aktiv: () => an, laden,
      // Frist aus „Nachhaken in …“ oder „Vor dem Senden“: gilt als neues Datum, bleibt aber änderbar
      setzeDatum(d) { vorgabe = d || ""; if (!vorgabe) return; datum = vorgabe; const f = an && wahl && finde(".eg-datum"); if (f) { f.value = datum; datumZeigen(); gezeichnet(); } },
      // null = noch keine Aufgabe gewählt (Hinweis erscheint); datum nur, wenn es geändert wurde
      lesen() {
        if (!wahl) { status(liste ? "Bitte wählen, welche Aufgabe ergänzt wird." : "Bitte zuerst eine Aufgabe wählen oder auf „Neue Aufgabe“ umschalten.", true); box.scrollIntoView({ block: "nearest" }); return null; }
        const bisher = wahl.faellig || "", neu = istDatum(datum) ? datum : "";
        return { id: wahl.id, titel: wahl.titel, bereich: wahl.bereich || "", bisher, ...(neu && neu !== bisher ? { datum: neu } : {}), faellig: neu || bisher, text: String(text || "").trim() };
      },
    };
  }
  // Eine Ergänzung, wie sie im Eingang liegt und der Kalender sie anwendet
  const eintrag = (r, { text = r.text, unterlagen = [] } = {}) => ({ kennung: uid() + uid(), id: r.id, titel: r.titel, bisher: r.bisher, ...(r.datum ? { datum: r.datum } : {}), am: heuteTag(), text,
    unterlagen: unterlagen.filter((b) => b && (b.id || b.url)) });
  const datei = (von, eintraege) => ({ format: FORMAT, version: VERSION, von, eintraege });
  return { FORMAT, VERSION, schalterHtml, feldHtml, binden, eintrag, datei, passende, lesbar, istDatum };
})();
