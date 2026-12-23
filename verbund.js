/* Scan-Eingang – Verbund mit der Rüb-Startseite.
   Eigenständig: Ohne diese Datei läuft Scan-Eingang unverändert weiter.
   Schreibt „Rüb Cockpit/scan-eingang.json“ (Format „rueb-cockpit“ 1): neue Scans als Hinweis,
   To-Dos mit Frist (überfällig und die nächsten 14 Tage), To-Dos ohne Frist als Sammelhinweis,
   Kündigungsfristen aus den Verträgen (60 Tage im Voraus).
   Geschrieben wird nur, wenn sich der Inhalt geändert hat oder ein neuer Tag begonnen hat. */
"use strict";

const VERBUND = {
  pfad: "Rüb Cockpit/scan-eingang.json",
  link: "https://rueb-verwaltung.github.io/scan-eingang/",
  tage: 14,
  // Kündigungsfristen aus der Vertrags-Excel, 60 Tage im Voraus (C102)
  vertragsfristen(liste) {
    return (liste || []).filter((x) => x.datum >= heuteIso() && vtTage(x.datum) <= VT_WARNTAGE).map((x) => ({ id: "v:" + x.nr, art: "hinweis", titel: `Kündigungsfrist: ${x.titel}`, datum: x.datum, person: "", bereich: "Verträge", link: this.link + "#vertraege" }));
  },
  eintraege() {
    const h = heuteIso(), bis = new Date(Date.now() + this.tage * 864e5).toISOString().slice(0, 10), e = [];
    let ohneFrist = 0;
    for (const d of S.offen) {
      const t = todoDaten(d);
      if (!t.frist) { ohneFrist++; continue; }
      if (t.frist > bis) continue;
      e.push({ id: d.id, art: "todo", titel: t.text || t.dateiname || d.name, datum: t.frist, person: "", link: this.link + "#todos" });
    }
    if (ohneFrist) e.push({ id: "ohne-frist", art: "hinweis", titel: `${ohneFrist} ${ohneFrist === 1 ? "To-Do" : "To-Dos"} ohne Frist`, datum: h, person: "", link: this.link + "#todos" });
    if (S.eingang.length) e.push({ id: "eingang", art: "hinweis", titel: `${S.eingang.length} ${S.eingang.length === 1 ? "neuer Scan" : "neue Scans"} zu prüfen`, datum: h, person: "", link: this.link + "#eingang" });
    return e.sort((a, b) => a.datum.localeCompare(b.datum));
  },
  async schreiben() {
    if (!S.status) return;
    const e = [...this.eintraege(), ...this.vertragsfristen(await VERTRAG.fristenFuerStart())].sort((a, b) => a.datum.localeCompare(b.datum)), sig = heuteIso() + JSON.stringify(e);
    if (LS.get("cockpitSig", "") === sig) return;
    await OD.jsonSchreiben(this.pfad, { format: "rueb-cockpit", version: 1, modul: "scan-eingang", name: "Büro", link: this.link,
      stand: new Date().toISOString(), tage: this.tage, eintraege: e });
    LS.set("cockpitSig", sig);
  },
  // Nach jedem Neuzeichnen: kurz warten, dann bei Änderung schreiben. Fehler stören die App nicht.
  bald() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.schreiben().catch((e) => console.warn("Cockpit", e)), 3000);
  },
};
