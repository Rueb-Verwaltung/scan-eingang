/* Büro – Ordner im OneDrive (C146).
   MERK: gemerkte Ordner (je Absender, aus dem Protokoll, aus Claudes Vorschlägen) über ihre feste OneDrive-Kennung verfolgen.
         Wird ein Ordner verschoben oder umbenannt, zeigen Vorschläge auf den neuen Ort. Gibt es den alten Pfad noch
         (oder wieder), gilt er weiter. Die Kennungen stehen in status.json („ordnerIds“, Pfad klein → Kennung).
   BAUM: die echte Ordnerstruktur als Baum, sofort offen. Antippen wählt und klappt auf, der Pfeil klappt nur.
         Darunter die vorhandenen Dateien des gewählten Ordners als Namensvorlage (C160). */
"use strict";
const ordnerKlein = (p) => pfadSauber(p).toLowerCase();
const gleicherOrdner = (a, b) => ordnerKlein(op(pfadSauber(a))) === ordnerKlein(op(pfadSauber(b)));

const MERK = (() => {
  const PAUSE = 10 * 60e3, MAX = 400;
  let { umzug = {}, fehlt = [], stand = 0 } = LS.get("ordnerMerk", {}), laeuft = null;
  // Aktueller Ort eines gemerkten Pfads; der genaueste bekannte Ordner entscheidet, Unterordner ziehen mit
  function neu(pfad) {
    const p = pfadSauber(pfad), teile = p.split("/");
    for (let n = teile.length; n > 0; n--) {
      const ziel = umzug[teile.slice(0, n).join("/").toLowerCase()];
      if (ziel) return [ziel, ...teile.slice(n)].join("/");
    }
    return p;
  }
  // Alle gemerkten Ordner samt übergeordneten; „Scans“ und die App-Ordner verfolgt ordner.js
  function gemerkte() {
    const m = new Map(), dazu = (pfad) => {
      const teile = pfadSauber(pfad).split("/").filter(Boolean);
      if (!teile.length || /^scans$/i.test(teile[0])) return;
      for (let n = teile.length; n > 0; n--) { const p = teile.slice(0, n).join("/"); if (!m.has(p.toLowerCase())) m.set(p.toLowerCase(), p); }
    };
    const s = S.status || {}, v = S.vorschlaege || {};
    Object.values(s.mailOrdner || {}).forEach(dazu);
    Object.values(s.gewohnheiten || {}).forEach((g) => (g.letzte || []).forEach((x) => dazu(x.ordner)));   // C155
    for (const x of [...(s.protokoll || []).slice().reverse(), ...Object.values(s.todos || {}), ...(v.vorschlaege || [])]) { dazu(x.ordner); dazu(x.zielordner); dazu(x.zweitordner); (x.teile || []).forEach((t) => dazu(t.ordner)); }
    (v.ordner || []).forEach(dazu);
    return [...m].slice(0, MAX);
  }
  // Viele Ordner auf einmal nachsehen (nur lesend); Map: Schlüssel → Antwort
  async function stapel(anfragen) {
    const erg = new Map(), pakete = [];
    for (let i = 0; i < anfragen.length; i += 20) pakete.push(anfragen.slice(i, i + 20));
    await Promise.all(pakete.map(async (pk) => {
      const j = await graph("https://graph.microsoft.com/v1.0/$batch", { method: "POST", body: { requests: pk.map(([, url], i) => ({ id: String(i), method: "GET", url })) } });
      for (const r of j?.responses || []) erg.set(pk[+r.id][0], r);
    }));
    return erg;
  }
  const adresse = (p) => `/me/drive/root:/${op(p).split("/").filter(Boolean).map(encodeURIComponent).join("/")}?$select=id,folder`;
  function ortVon(d) {
    const ab = String(d?.parentReference?.path || "").split("root:");
    if (!d?.folder || !d.name || ab.length < 2) return "";
    let eltern = ab.slice(1).join("root:"); try { eltern = decodeURIComponent(eltern); } catch { /* Name mit % */ }
    const ort = pfadSauber(`${eltern}/${d.name}`);
    return /^0 Sicherung/i.test(ort) ? "" : ort;
  }
  async function pruefen() {
    const liste = gemerkte(), ids = S.status.ordnerIds || {}, neueIds = {}, neuerUmzug = {}, weg = [];
    const da = await stapel(liste.map(([k, p]) => [k, adresse(p)]));
    const suchen = [];
    for (const [k] of liste) {
      const r = da.get(k);
      if (r?.status === 200 && r.body?.folder) { if (ids[k] !== r.body.id) neueIds[k] = r.body.id; }
      else if (r?.status === 404) { if (ids[k]) suchen.push([k, `/me/drive/items/${encodeURIComponent(ids[k])}?$select=id,name,folder,parentReference`]); else weg.push(k); }
      else if (umzug[k]) neuerUmzug[k] = umzug[k];   // gestört: bisheriges Wissen behalten
    }
    const gefunden = await stapel(suchen);
    for (const [k] of suchen) {
      const r = gefunden.get(k), ort = r?.status === 200 ? ortVon(r.body) : "";
      if (ort) { neuerUmzug[k] = ort; if (ids[ordnerKlein(ort)] !== ids[k]) neueIds[ordnerKlein(ort)] = ids[k]; }
      else if (r?.status !== 200 && r?.status !== 404 && umzug[k]) neuerUmzug[k] = umzug[k];
    }
    const anders = JSON.stringify(Object.entries(neuerUmzug).sort()) !== JSON.stringify(Object.entries(umzug).sort());
    umzug = neuerUmzug; fehlt = weg; stand = Date.now();
    LS.set("ordnerMerk", { umzug, fehlt, stand });
    const mailAlt = Object.values(S.status.mailOrdner || {}).some((p) => neu(p) !== pfadSauber(p));
    if ((Object.keys(neueIds).length || mailAlt) && !S.nurLesen) await statusAendern((s) => {
      s.ordnerIds = { ...(s.ordnerIds || {}), ...neueIds };
      if (s.mailOrdner) s.mailOrdner = Object.fromEntries(Object.entries(s.mailOrdner).map(([a, p]) => [a, neu(p)]));
    }).catch((e) => console.warn("Ordner merken", e));
    return anders;
  }
  // Höchstens alle 10 Minuten; sofort, wenn ein neuer Ordner noch keine Kennung hat. true = Vorschläge haben sich geändert
  function abgleich(sofort = false) {
    if (!S.status) return Promise.resolve(false);
    const ids = S.status.ordnerIds || {};
    if (!sofort && Date.now() - stand < PAUSE && gemerkte().every(([k]) => ids[k] || fehlt.includes(k) || umzug[k])) return laeuft || Promise.resolve(false);
    return (laeuft ||= pruefen().catch((e) => { console.warn("Ordner abgleichen", e); return false; }).finally(() => { laeuft = null; }));
  }
  // Gibt es den Ordner? Wenn nicht: wurde er verschoben? → { pfad, da, verschoben }
  async function nachsehen(pfad) {
    const p = pfadSauber(pfad);
    if (await ordnerDa(p)) return { pfad: p, da: true, verschoben: false };
    if (S.status?.ordnerIds?.[ordnerKlein(p)]) await abgleich(true);
    const n = neu(p);
    return n !== p && (await ordnerDa(n)) ? { pfad: n, da: true, verschoben: true } : { pfad: p, da: false, verschoben: false };
  }
  // Vor dem Ablegen: Ist der Ordner inzwischen umgezogen, kommt der neue Ort ins Feld und wird noch einmal bestätigt
  async function feldStimmt(...felder) {
    for (const f of felder) {
      if (!f || !pfadSauber(f.value) || f.readOnly) continue;
      const r = await nachsehen(f.value);
      if (!r.verschoben) continue;
      f.value = r.pfad; f.dispatchEvent(new Event("input", { bubbles: true }));
      status(`Der Ordner wurde verschoben oder umbenannt und liegt jetzt unter „${r.pfad}“. Bitte prüfen und nochmal tippen.`, true);
      return false;
    }
    return true;
  }
  const vorschlag = (v) => { if (!v) return v; const z = v.zielordner && neu(v.zielordner), w = v.zweitordner && neu(v.zweitordner); return z === v.zielordner && w === v.zweitordner ? v : { ...v, zielordner: z, zweitordner: w }; };
  // Status, wie ihn die Regeln zum Lernen brauchen: mit den heutigen Orten
  const statusHeute = () => ({ ...S.status, protokoll: (S.status?.protokoll || []).map((e) => ({ ...e, ordner: e.ordner && neu(e.ordner), zweitordner: e.zweitordner && neu(e.zweitordner) })),
    mailOrdner: Object.fromEntries(Object.entries(S.status?.mailOrdner || {}).map(([a, p]) => [a, neu(p)])) });
  return { neu, abgleich, nachsehen, feldStimmt, vorschlag, statusHeute, ortVon };
})();

const BAUM = (() => {
  const FRISCH = 60e3, speicher = new Map(), offeneBaeume = new Set();
  function kinder(pfad) {
    const k = ordnerKlein(pfad), alt = speicher.get(k);
    if (alt && Date.now() - alt.zeit < FRISCH) return alt.liste;
    const liste = OD.unterordner(pfad).catch((e) => { speicher.delete(k); throw e; });
    speicher.set(k, { zeit: Date.now(), liste });
    return liste;
  }
  // C160: Dateien im gewählten Ordner, neueste zuerst (Datum im Namen geht vor)
  const DATUM = /^\d{4}-\d{2}-\d{2}/, MAX_DATEIEN = 100;
  const dateiZeit = (d) => (d.name.match(DATUM) || [String(d.createdDateTime || "").slice(0, 10)])[0];
  // Name der vorhandenen Datei als Vorlage: Datum und Endung des eigenen Dokuments bleiben
  function nachVorlage(vorlage, bisher) {
    const endung = (String(bisher).match(/\.[a-z0-9]{2,5}$/i) || [""])[0], datum = (String(bisher).match(DATUM) || [""])[0];
    const stamm = vorlage.replace(/\.[a-z0-9]{2,5}$/i, "");
    return (datum ? stamm.replace(DATUM, datum) : stamm) + endung;
  }
  // Welches Namensfeld gehört zu diesem Ordnerfeld? Bei mehreren angehakten Teilen einer Mail keins
  function namensFeld(inp) {
    const form = inp.closest("form"); if (!form) return null;
    if (inp.dataset.tf !== undefined) return $(`[data-tn="${inp.dataset.tf}"]`, form);
    if (inp.id !== "a-ordner") return $(`#${inp.id.split("-")[0]}-name`, form);
    const teile = $$("[data-teil]:checked", form).map((c) => c.dataset.teil).filter((i) => { const f = $(`[data-tf="${i}"]`, form); return !f || f.hidden || !f.value.trim(); });
    return teile.length === 1 ? $(`[data-tn="${teile[0]}"]`, form) : null;
  }
  // Baum unter ein Ordnerfeld hängen; offen = sofort zeigen, sonst hinter einem Knopf (z. B. zweiter Ordner)
  // ansicht „ordner“ (C189): wie im OneDrive ein Ordner nach dem anderen, mit Weg nach oben, Unterordnern und Dateien
  function anhaengen(inp, nach, offen = true, ansicht = inp.dataset.ansicht || "baum") {
    const box = document.createElement("div"); box.className = "ordner-wahl";
    box.innerHTML = `${offen ? "" : `<button type="button" class="knopf-klein ob-auf" aria-expanded="false">Ordner auswählen ›</button>`}
      <div class="ob"${offen ? "" : " hidden"}><p class="ob-info" role="status" hidden></p><div class="ob-baum" role="group" aria-label="Ordner im OneDrive"><p class="leise">Ordner werden gelesen …</p></div><div class="ob-dateien" hidden></div></div>`;
    nach.after(box);
    const feld = $(".ob", box), baum = $(".ob-baum", box), info = $(".ob-info", box), dateien = $(".ob-dateien", box), auf = $(".ob-auf", box);
    const aufgeklappt = new Set();
    if (ansicht === "ordner") feld.classList.add("ob-einzeln");
    let gewaehlt = null, lauf = 0, gestartet = false, hier = "", alleDateien = false;
    const WENIGE = 5;
    const sagen = (t) => { info.textContent = t || ""; info.hidden = !t; };
    let dateiLauf = 0;
    async function dateienZeigen(da = true) {
      const nr = ++dateiLauf, pfad = pfadSauber(op(pfadSauber(inp.value)));
      if (!da || !pfad) { dateien.hidden = true; dateien.innerHTML = ""; return; }
      const kopf = `<p class="ob-dateien-kopf">Vorhandene Dateien in „${esc(pfad.split("/").pop())}“`;
      dateien.hidden = false; dateien.innerHTML = `${kopf}</p><p class="leise">Dateien werden gelesen …</p>`;
      let liste;
      try { liste = await OD.dateien(pfad); } catch { if (nr === dateiLauf) dateien.innerHTML = `${kopf}</p><p class="leise">Dateien konnten nicht gelesen werden.</p>`; return; }
      if (nr !== dateiLauf) return;
      if (!liste.length) { dateien.innerHTML = `${kopf}</p><p class="leise">Noch keine Dateien.</p>`; return; }
      liste = [...liste].sort((a, b) => dateiZeit(b).localeCompare(dateiZeit(a)) || a.name.localeCompare(b.name, "de", { numeric: true }));
      dateien.innerHTML = `${kopf} (${liste.length}) <small>Antippen übernimmt den Namen als Vorlage</small></p>
        <ul class="ob-dateiliste">${liste.slice(0, ansicht === "ordner" && !alleDateien ? WENIGE : MAX_DATEIEN).map((d) => `<li><button type="button" class="ob-datei" data-ob-datei="${esc(d.name)}">${esc(d.name)}</button></li>`).join("")}</ul>${ansicht === "ordner" && !alleDateien && liste.length > WENIGE ? `<button type="button" class="ob-mehr" data-ob-alle>Alle ${liste.length} Dateien zeigen</button>` : liste.length > MAX_DATEIEN ? `<p class="leise">Die neuesten ${MAX_DATEIEN} werden gezeigt.</p>` : ""}`;
    }
    dateien.addEventListener("click", (e) => {
      if (e.target.closest("[data-ob-alle]")) { alleDateien = true; dateienZeigen(); return; }
      const kn = e.target.closest("[data-ob-datei]"); if (!kn) return;
      const ziel = namensFeld(inp);
      if (!ziel) { status("Bitte genau einen Teil anhaken, dann lässt sich der Name übernehmen.", true); return; }
      if (ziel.readOnly) return;
      ziel.value = nachVorlage(kn.dataset.obDatei, ziel.value);
      ziel.dispatchEvent(new Event("input", { bubbles: true }));
      ziel.scrollIntoView({ block: "center" });
      status("Name als Vorlage übernommen. Bitte prüfen und anpassen.");
    });
    async function ebene(pfad, tiefe) {
      const liste = await kinder(pfad);
      if (!liste) { aufgeklappt.delete(ordnerKlein(pfad)); return tiefe ? "" : `<p class="leise">Keine Ordner gefunden.</p>`; }
      if (!liste.length) return tiefe ? `<p class="leise ob-leer" style="--e:${tiefe}">Keine Unterordner</p>` : `<p class="leise">Keine Ordner gefunden.</p>`;
      const teile = await Promise.all(liste.map(async (o) => {
        const p = pfad ? `${pfad}/${o.name}` : o.name, k = ordnerKlein(p), ist = aufgeklappt.has(k) && !o.leer;
        const innen = ist ? await ebene(p, tiefe + 1) : "";
        return `<li><div class="ob-zeile${k === gewaehlt ? " gewaehlt" : ""}" style="--e:${tiefe}">${o.leer ? `<span class="ob-pfeil"></span>` : `<button type="button" class="ob-pfeil" data-ob-klapp="${esc(p)}" aria-expanded="${ist}" aria-label="${esc(o.name)} ${ist ? "zuklappen" : "aufklappen"}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button>`}
          <button type="button" class="ob-name" data-ob="${esc(p)}"${k === gewaehlt ? ' aria-current="true"' : ""}>${ic("ordner")}<span>${esc(o.name)}</span></button></div>${innen}</li>`;
      }));
      return `<ul>${teile.join("")}</ul>`;
    }
    async function einOrdner() {
      let liste = await kinder(hier);
      while (!liste && hier) { hier = hier.split("/").slice(0, -1).join("/"); liste = await kinder(hier); }
      const teile = hier.split("/").filter(Boolean), da = ordnerKlein(hier) === gewaehlt && hier;
      const weg = ["", ...teile].slice(0, teile.length ? -1 : 1).map((n, i) => `<button type="button" data-ob="${esc(teile.slice(0, i).join("/"))}">${esc(n || "OneDrive")}</button>`).join(`<span aria-hidden="true">›</span>`);
      return `${teile.length ? `<nav class="ob-weg" aria-label="Übergeordnete Ordner">${weg}</nav>` : ""}
        <div class="ob-zeile ob-hier${da ? " gewaehlt" : ""}"><span class="ob-name" ${da ? 'aria-current="true"' : ""}>${ic("ordner")}<span>${esc(teile.at(-1) || "OneDrive")}</span>${da ? "<small>Ablage hier</small>" : ""}</span></div>
        ${liste?.length ? `<ul>${liste.map((o) => `<li><div class="ob-zeile"><button type="button" class="ob-name" data-ob="${esc(hier ? `${hier}/${o.name}` : o.name)}">${ic("ordner")}<span>${esc(o.name)}</span><svg class="ob-rein" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button></div></li>`).join("")}</ul>` : hier ? "" : `<p class="leise">Keine Ordner gefunden.</p>`}`;
    }
    async function zeichnen(hin = false) {
      const nr = ++lauf; let html;
      try { html = ansicht === "ordner" ? await einOrdner() : await ebene("", 0); } catch (e) { if (nr === lauf) baum.innerHTML = `<p class="leise">Ordner konnten nicht gelesen werden. <button type="button" class="knopf-klein" data-ob-neu>Nochmal</button></p>`; return; }
      if (nr !== lauf) return;
      const a = document.activeElement, fokus = baum.contains(a) ? (a.dataset.ob !== undefined ? `[data-ob="${CSS.escape(a.dataset.ob)}"]` : a.dataset.obKlapp !== undefined ? `[data-ob-klapp="${CSS.escape(a.dataset.obKlapp)}"]` : "") : "";
      const oben = baum.scrollTop;
      baum.innerHTML = html; baum.scrollTop = oben;
      if (fokus) $(fokus, baum)?.focus({ preventScroll: true });
      if (hin) { const z = $(".gewaehlt", baum); if (z) baum.scrollTop += z.getBoundingClientRect().top - baum.getBoundingClientRect().top - 52; }   // nur im Baum rollen, nicht das Blatt
    }
    // Zum Ordner im Feld aufklappen; fehlt er, bis zur letzten vorhandenen Ebene
    async function folgen() {
      if (feld.hidden) return;
      const ziel = pfadSauber(op(pfadSauber(inp.value)));
      if (gestartet && ordnerKlein(ziel) === (gewaehlt ?? "")) return;
      gestartet = true; gewaehlt = ordnerKlein(ziel); sagen(""); let da = true;
      const teile = ziel.split("/").filter(Boolean);
      hier = ziel; alleDateien = false;
      try {
        const ebenen = await Promise.all(teile.map((_, i) => kinder(teile.slice(0, i).join("/"))));
        if (gewaehlt !== ordnerKlein(ziel)) return;
        for (let i = 0; i < teile.length; i++) {
          if (!ebenen[i]?.some((o) => o.name.toLowerCase() === teile[i].toLowerCase())) { sagen(`„${teile[i]}“ gibt es ${i ? `in „${teile[i - 1]}“` : "im OneDrive"} nicht.`); da = false; hier = teile.slice(0, i).join("/"); break; }
          if (i < teile.length - 1) aufgeklappt.add(ordnerKlein(teile.slice(0, i + 1).join("/")));
        }
      } catch { /* zeichnen meldet die Störung */ }
      dateienZeigen(da);
      zeichnen(true);
    }
    const klappen = async (p) => {
      const k = ordnerKlein(p);
      if (aufgeklappt.has(k)) { aufgeklappt.delete(k); return zeichnen(); }
      aufgeklappt.add(k);
      // Ordner inzwischen weg (verschoben, umbenannt, gelöscht): Struktur frisch lesen
      const l = await kinder(p).catch(() => undefined);
      if (l === null) { speicher.clear(); aufgeklappt.delete(k); sagen("Die Ordner im OneDrive haben sich geändert. Hier ist der neue Stand."); }
      return zeichnen();
    };
    baum.addEventListener("click", (e) => {
      const kn = e.target.closest("button"); if (!kn) return;
      if (kn.dataset.obNeu !== undefined) { speicher.clear(); return zeichnen(true); }
      if (kn.dataset.obKlapp !== undefined) return klappen(kn.dataset.obKlapp);
      if (inp.readOnly) return;
      const p = kn.dataset.ob, k = ordnerKlein(p), schon = k === gewaehlt;
      gewaehlt = k; sagen("");
      if (ansicht === "ordner") {   // hineingehen heißt auswählen
        hier = p; alleDateien = false;
        inp.value = p; inp.dispatchEvent(new Event("input", { bubbles: true }));
        dateienZeigen(!!p); zeichnen().then(() => { if (box.getBoundingClientRect().top < 0) box.scrollIntoView({ block: "start" }); });
        return;
      }
      if (!schon) { inp.value = p; inp.dispatchEvent(new Event("input", { bubbles: true })); dateienZeigen(); }
      if (schon || !aufgeklappt.has(k)) klappen(p); else zeichnen();
    });
    let uhr; inp.addEventListener("input", () => { clearTimeout(uhr); uhr = setTimeout(folgen, 500); });
    auf?.addEventListener("click", () => { feld.hidden = !feld.hidden; auf.setAttribute("aria-expanded", String(!feld.hidden)); auf.textContent = feld.hidden ? "Ordner auswählen ›" : "Ordner ausblenden"; folgen(); });
    inp._baum = { folgen, auffrischen: () => { if (!feld.hidden) { zeichnen(); if (!dateien.hidden) dateienZeigen(); } }, box };
    offeneBaeume.add(inp);
    folgen();
    return inp._baum;
  }
  // Zurück in der App: vielleicht wurde im OneDrive etwas verschoben
  function auffrischen() {
    speicher.clear();
    for (const inp of offeneBaeume) inp.isConnected ? inp._baum.auffrischen() : offeneBaeume.delete(inp);
  }
  return { anhaengen, auffrischen };
})();
