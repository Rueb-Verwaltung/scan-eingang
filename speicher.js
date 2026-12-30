/* Scan-Eingang – Anmeldung und OneDrive.
   Alles läuft direkt zwischen Gerät und eigenem OneDrive (Microsoft Graph), kein anderer Server.
   Anmeldung übernommen aus Real Cash (OAuth 2.0 mit PKCE, ohne Zusatzbibliothek). */
"use strict";

const CFG = window.SCAN_CONFIG || {};
const LS = {
  get(k, d) { try { const v = localStorage.getItem("se." + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("se." + k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem("se." + k); } catch {} },
};
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const uid = () => Math.random().toString(36).slice(2, 10);

class NichtAngemeldet extends Error {}
class Konflikt extends Error {}

function jwtKonto(idToken) {
  try {
    let b = idToken.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    b += "=".repeat((4 - (b.length % 4)) % 4);
    const c = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b), (x) => x.charCodeAt(0))));
    const mail = c.preferred_username || c.email || c.upn || "";
    return mail || c.name ? { name: c.name || "", mail } : null;
  } catch { return null; }
}

/* ---------- Anmeldung ---------- */
const AUTH = {
  scope: "openid profile offline_access Files.ReadWrite Mail.ReadWrite Mail.Send",
  basis() { return `https://login.microsoftonline.com/${CFG.tenantId || "organizations"}/oauth2/v2.0`; },
  redirect() { return location.origin + location.pathname; },
  b64url(buf) { return btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); },
  async anmelden(prompt = "select_account") {
    const verifier = this.b64url(crypto.getRandomValues(new Uint8Array(48)));
    const challenge = this.b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
    const state = uid() + uid();
    LS.set("pkce", { verifier, state, hash: location.hash });
    const q = new URLSearchParams({
      client_id: CFG.clientId, response_type: "code", redirect_uri: this.redirect(), response_mode: "query",
      scope: this.scope, state, code_challenge: challenge, code_challenge_method: "S256", prompt,
    });
    location.assign(`${this.basis()}/authorize?${q}`);
  },
  async tokenAnfragen(params) {
    const res = await fetch(`${this.basis()}/token`, {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: CFG.clientId, scope: this.scope, ...params }),
    });
    const j = await res.json();
    if (!res.ok) throw new Error(j.error_description || j.error || "Anmeldung fehlgeschlagen");
    const t = { access: j.access_token, refresh: j.refresh_token, ablauf: Date.now() + (j.expires_in - 60) * 1000 };
    LS.set("token", t);
    const konto = jwtKonto(j.id_token);
    if (konto) LS.set("konto", konto);
    return t;
  },
  async rueckkehr() {
    const q = new URLSearchParams(location.search);
    if (!q.has("code") && !q.has("error")) return false;
    const pk = LS.get("pkce", null);
    LS.del("pkce");
    history.replaceState(null, "", this.redirect() + (pk?.hash || "#eingang"));
    if (q.has("error")) throw new Error(q.get("error_description") || q.get("error"));
    if (!pk || pk.state !== q.get("state")) throw new Error("Anmeldung ungültig – bitte erneut versuchen.");
    await this.tokenAnfragen({ grant_type: "authorization_code", code: q.get("code"), redirect_uri: this.redirect(), code_verifier: pk.verifier });
    LS.del("abgemeldet");
    return true;
  },
  async token() {
    const t = LS.get("token", null);
    if (!t) return null;
    if (t.access && Date.now() < t.ablauf) return t.access;
    if (!t.refresh) return null;
    try { return (await this.tokenAnfragen({ grant_type: "refresh_token", refresh_token: t.refresh })).access; }
    catch (e) { if (e instanceof TypeError || navigator.onLine === false) throw e; LS.del("token"); return null; }  // ohne Netz angemeldet bleiben
  },
  // Merker verhindert, dass die geteilte Anmeldung (anmeldung-teilen.js) gleich wieder ein Token übernimmt
  abmelden() { LS.del("token"); LS.del("konto"); LS.del("bestand"); LS.set("abgemeldet", Date.now()); location.hash = "#eingang"; location.reload(); },
  // Neu anmelden und Berechtigungen (z. B. „E-Mails senden“) erneut bestätigen lassen
  neuBestaetigen() { LS.del("token"); this.anmelden("consent"); },
};

// Robuste Anmeldung für alle Module (anmeldung-teilen.js, C136); ohne den Baustein gilt der Code oben
window.RB_ANMELDUNG?.haerten(AUTH, "se.", "#eingang");

/* ---------- Microsoft Graph ---------- */
const GRAPH = "https://graph.microsoft.com/v1.0/me/drive";
const op = (p) => (window.ORDNER ? ORDNER.pfad(p) : p);  // Speicherort nach Ordner-Umzug (ordner.js)
const pfadUrl = (pfad) => `${GRAPH}/root:/${op(pfad).split("/").filter(Boolean).map(encodeURIComponent).join("/")}`;

async function graph(url, { method = "GET", body, headers = {}, roh = false } = {}) {
  const tok = await AUTH.token();
  if (!tok) throw new NichtAngemeldet();
  const h = { Authorization: "Bearer " + tok, ...headers };
  if (body !== undefined && typeof body !== "string") { h["Content-Type"] = "application/json"; body = JSON.stringify(body); }
  const res = await fetch(url, { method, headers: h, body, cache: "no-store" });
  if (res.status === 401) { LS.del("token"); throw new NichtAngemeldet(); }
  if (roh) return res;
  if (res.status === 404) return null;
  if (res.status === 412) throw new Konflikt();
  if (!res.ok) {
    let msg = "";
    try { const j = await res.json(); msg = j.error?.code === "nameAlreadyExists" ? "Im Zielordner gibt es schon eine Datei mit diesem Namen." : j.error?.message || ""; } catch {}
    throw Object.assign(new Error(msg || `OneDrive-Fehler (${res.status})`), { status: res.status });
  }
  return res.status === 204 ? true : res.json();
}

const OD = {
  // Dateien (keine Ordner) eines Ordners, neueste zuerst
  async dateien(pfad) {
    const sel = "id,name,file,size,webUrl,lastModifiedDateTime,createdDateTime";
    let url = `${pfadUrl(pfad)}:/children?$select=${sel}&$top=200`, alle = [];
    while (url) {
      const j = await graph(url);
      if (!j) return [];
      alle = alle.concat(j.value.filter((i) => i.file));
      url = j["@odata.nextLink"] || null;
    }
    return alle.sort((a, b) => String(b.createdDateTime).localeCompare(String(a.createdDateTime)));
  },
  // Unterordner eines Ordners (für den Ordnerbaum); "" = oberste Ebene, null = Ordner gibt es nicht
  async unterordner(pfad) {
    const p = op(pfad || "").split("/").filter(Boolean).join("/");
    let url = (p ? `${pfadUrl(p)}:/children` : `${GRAPH}/root/children`) + "?$select=id,name,folder&$top=200", alle = [];
    while (url) {
      const j = await graph(url);
      if (!j) return null;
      alle = alle.concat(j.value.filter((i) => i.folder));
      url = j["@odata.nextLink"] || null;
    }
    return alle.filter((i) => !/^0 Sicherung/i.test(i.name)).map((i) => ({ name: i.name, leer: i.folder.childCount === 0 })).sort((a, b) => a.name.localeCompare(b.name, "de", { numeric: true }));
  },
  async element(pfad) { return graph(`${pfadUrl(pfad)}?$select=id,name,folder,file,eTag`); },
  // Ordner anlegen, falls er fehlt (auch mehrere Ebenen); gibt die ID zurück
  async ordnerSicher(pfad) {
    pfad = op(pfad);   // neue Ordner im gemeinsamen Hauptordner anlegen (C139)
    const da = await this.element(pfad);
    if (da) { if (!da.folder) throw new Error(`„${pfad}“ ist kein Ordner.`); return da.id; }
    const teile = pfad.split("/").filter(Boolean), name = teile.pop();
    const elternUrl = teile.length ? `${pfadUrl(teile.join("/"))}:/children` : `${GRAPH}/root/children`;
    if (teile.length) await this.ordnerSicher(teile.join("/"));
    const neu = await graph(elternUrl, { method: "POST", body: { name, folder: {}, "@microsoft.graph.conflictBehavior": "fail" } });
    return neu.id;
  },
  async ordnerId(pfad) {
    const e = await this.element(pfad);
    if (!e || !e.folder) throw new Error(`Ordner „${pfad}“ gibt es im OneDrive nicht.`);
    return e.id;
  },
  // Verschieben und/oder umbenennen. Vorhandene Dateien werden nie überschrieben.
  async verschieben(id, zielId, name) {
    return graph(`${GRAPH}/items/${encodeURIComponent(id)}?@microsoft.graph.conflictBehavior=fail`, {
      method: "PATCH", body: { name, parentReference: { id: zielId } },
    });
  },
  // C165: Anzeige für Formate, die der Browser nicht kennt – Umwandlung in PDF bzw. Bild der ersten Seite
  alsPdf(id) { return OUTLOOK.roh(`${GRAPH}/items/${encodeURIComponent(id)}/content?format=pdf`); },
  // Bild der ersten Seite: mit Anmeldung (laden.js, C208), sonst über die alte Adresse. Ergebnis: Blob, Adresse oder null = gibt es nicht
  async bildVon(id) {
    try { return await window.RB_LADEN.bild(id, "c1600x2264"); } catch (e) { if (e.anmelden) throw new NichtAngemeldet(); }
    const j = await graph(`${GRAPH}/items/${encodeURIComponent(id)}/thumbnails?select=c1600x2264`), adr = j?.value?.[0]?.c1600x2264?.url, r = adr && await fetch(adr).catch(() => null);
    return r?.ok ? r.blob() : r === null ? adr : null;   // Abruf gesperrt: Als Bild anzeigen darf der Browser es trotzdem
  },
  // In den Papierkorb von OneDrive (dort wiederherstellbar)
  async loeschen(id) { return graph(`${GRAPH}/items/${encodeURIComponent(id)}`, { method: "DELETE" }); },
  // Kopie in einen zweiten Ordner. OneDrive kopiert im Hintergrund; danach wird geprüft, ob die Kopie angekommen ist.
  async kopieren(id, zielId, name, zielPfad) {
    const res = await graph(`${GRAPH}/items/${encodeURIComponent(id)}/copy?@microsoft.graph.conflictBehavior=fail`, {
      method: "POST", body: { parentReference: { driveId: await this.driveId(), id: zielId }, name }, roh: true,
    });
    if (res.status === 409) throw new Error(`Im zweiten Ordner gibt es schon „${name}“.`);
    if (!res.ok) throw new Error(`Kopie in den zweiten Ordner fehlgeschlagen (${res.status}).`);
    for (let i = 0; i < 10; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      if (await this.element(`${zielPfad}/${name}`)) return true;
    }
    throw new Error(`Die Kopie in „${zielPfad}“ ist noch nicht angekommen. Bitte später im OneDrive nachsehen.`);
  },
  async driveId() {
    if (!this._driveId) this._driveId = (await graph(`${GRAPH}?$select=id`)).id;
    return this._driveId;
  },
  // Inhalt einer Datei als File (für E-Mail-Anhänge)
  async inhalt(d) {
    const res = await window.RB_LADEN.datei({ id: d.id });
    if (!res.ok) throw new Error(`„${d.name}“ konnte nicht gelesen werden.`);
    const blob = await res.blob();
    return new File([blob], d.name, { type: d.file?.mimeType || blob.type || "application/octet-stream" });
  },
  // Datei in einen Ordner hochladen. Gleichnamige Dateien werden nicht überschrieben (OneDrive hängt eine Nummer an).
  // Bis 4 MB in einem Stück, größere in Teilen über eine Upload-Sitzung.
  async hochladen(ordner, datei, fortschritt = () => {}) {
    const ziel = `${pfadUrl(ordner + "/" + datei.name)}`;
    if (datei.size <= 4 * 1024 * 1024) {
      const tok = await AUTH.token();
      if (!tok) throw new NichtAngemeldet();
      const res = await fetch(`${ziel}:/content?@microsoft.graph.conflictBehavior=rename`, {
        method: "PUT", headers: { Authorization: "Bearer " + tok, "Content-Type": datei.type || "application/octet-stream" }, body: datei,
      });
      if (!res.ok) throw new Error(`„${datei.name}“ konnte nicht hochgeladen werden (${res.status}).`);
      fortschritt(1);
      return res.json();
    }
    const sitzung = await graph(`${ziel}:/createUploadSession`, { method: "POST", body: { item: { "@microsoft.graph.conflictBehavior": "rename" } } });
    const teil = 320 * 1024 * 16; // 5 MB, Vielfaches von 320 KiB
    let ergebnis = null;
    for (let start = 0; start < datei.size; start += teil) {
      const ende = Math.min(start + teil, datei.size);
      // Die Upload-Adresse enthält ihre eigene Berechtigung: kein Anmelde-Token mitschicken
      let res = null, f = null;
      try { res = await fetch(sitzung.uploadUrl, { method: "PUT", headers: { "Content-Range": `bytes ${start}-${ende - 1}/${datei.size}` }, body: datei.slice(start, ende) }); } catch (e) { f = e; }
      // C208: Nimmt OneDrive die Teilstück-Adresse gar nicht an, geht die Datei in einem Stück mit Anmeldung
      if (!start && (f || [401, 403].includes(res.status)) && navigator.onLine !== false) {
        res = await window.RB_LADEN.ganzHochladen(`${ziel}:/content?@microsoft.graph.conflictBehavior=rename`, datei);
        if (res.ok) { fortschritt(1); return res.json(); }
      } else if (f) throw f;
      if (!res.ok && res.status !== 202) throw new Error(`„${datei.name}“ konnte nicht hochgeladen werden (${res.status}).`);
      if (res.status === 200 || res.status === 201) ergebnis = await res.json();
      fortschritt(ende / datei.size);
    }
    return ergebnis;
  },
  // JSON-Datei lesen; gibt { daten, etag } oder null
  async jsonLesen(pfad) {
    const meta = await graph(`${pfadUrl(pfad)}?select=id,eTag,@microsoft.graph.downloadUrl`);
    if (!meta) return null;
    const res = await window.RB_LADEN.datei(meta);
    if (!res.ok) throw new Error(`„${pfad}“ konnte nicht geladen werden (${res.status})`);
    const text = await res.text();
    try { return { daten: JSON.parse(text), etag: meta.eTag, text }; }
    catch { throw new Error(`„${pfad}“ ist keine gültige JSON-Datei.`); }
  },
  // Datensicherung: einmal je Sitzung vor dem ersten Speichern den bisherigen Stand nach
  // „<Ordner>/Sicherung/<Name>-JJJJ-MM-TT.json“ kopieren. Gibt es die Datei des Tages schon, bleibt sie.
  // Fehler blockieren das Speichern nicht, werden aber gemeldet (TAGESSICHERUNG in /familie/nachholen.js, C246).
  async sichern(pfad, text) {
    const tag = new Date().toLocaleDateString("sv"), schl = pfad + tag;
    if (!text) return;
    if (OD._gesichert?.[schl]) { window.TAGESSICHERUNG?.da("Büro"); return; }   // auch wenn ein gleichzeitiges Speichern gesichert hat
    try {
      const teile = pfad.split("/"), name = teile.pop().replace(/\.json$/, "");
      const ordner = [...teile, "Sicherung"].join("/");
      await this.ordnerSicher(ordner).catch((e) => { if (e.status !== 409) throw e; });   // 409: anderes Gerät hat ihn gerade angelegt
      const da = await graph(`${pfadUrl(`${ordner}/${name}-${tag}.json`)}:/content?@microsoft.graph.conflictBehavior=fail`, { method: "PUT", body: text, headers: { "Content-Type": "application/json" } })
        .catch((e) => { if (e.status === 409 || e instanceof Konflikt) return true; throw e; });   // Sicherung des Tages gibt es schon
      if (!da) throw new Error("Speicherort nicht gefunden (404)");
    } catch (e) { window.TAGESSICHERUNG?.fehlt("Büro", e); return; }
    window.TAGESSICHERUNG?.da("Büro");
    (OD._gesichert ||= {})[schl] = true;
  },
  async jsonSchreiben(pfad, daten, etag) {
    const h = etag ? { "If-Match": etag } : {};
    const m = await graph(`${pfadUrl(pfad)}:/content`, { method: "PUT", body: JSON.stringify(daten, null, 1), headers: { ...h, "Content-Type": "application/json" } });
    return m.eTag;
  },
};

/* ---------- Outlook: Ordner „Scan-Eingang“ ----------
   E-Mails, die dort liegen, holt die App ab: Anhänge als einzelne Dateien nach „Scans“,
   E-Mails ohne Anhang als .eml. Danach wandert die E-Mail in den Unterordner „Übernommen“. */
const MAIL = "https://graph.microsoft.com/v1.0/me";
const MAX_POST = 2000;
// Alle Seiten einer Mail-Liste holen (bis Obergrenze); Ergebnis trägt .gekuerzt, wenn mehr da wäre
async function seitenweise(url, max) {
  const alle = []; let naechste = url;
  while (naechste && alle.length < max) {
    const j = await graph(naechste);
    alle.push(...(j?.value || []));
    naechste = j?.["@odata.nextLink"] || null;
  }
  const l = alle.slice(0, max); l.gekuerzt = !!naechste || alle.length > max; return l;
}
const OUTLOOK = {
  async ordner(name, elternId = null) {
    const basis = elternId ? `${MAIL}/mailFolders/${encodeURIComponent(elternId)}/childFolders` : `${MAIL}/mailFolders`;
    const j = await graph(`${basis}?$filter=${encodeURIComponent(`displayName eq '${name.replace(/'/g, "''")}'`)}&$select=id,displayName`);
    if (j?.value?.length) return j.value[0].id;
    return (await graph(basis, { method: "POST", body: { displayName: name } })).id;
  },
  // Posteingang direkt: die letzten E-Mails zur Auswahl, ohne sie vorher verschieben zu müssen
  // Ganzer Posteingang (seitenweise, Obergrenze MAX_POST), damit App und Outlook übereinstimmen
  async posteingang(anzahl = MAX_POST) {
    return seitenweise(`${MAIL}/mailFolders/inbox/messages?$select=id,subject,from,receivedDateTime,hasAttachments,categories,isRead,flag,bodyPreview&$expand=attachments($select=name,contentType,isInline)&$top=100&$orderby=receivedDateTime desc`, anzahl);
  },
  // Gesendete E-Mails (auch aus Outlook selbst) mit Nachhak-Markierung (Outlook-Kennzeichnung)
  async gesendet(anzahl = MAX_POST) {
    return seitenweise(`${MAIL}/mailFolders/sentitems/messages?$select=id,subject,toRecipients,sentDateTime,conversationId,flag,bodyPreview,webLink&$top=100&$orderby=sentDateTime desc`, anzahl);
  },
  // Entwürfe (C128): auch in Outlook oder von Claude angelegte – prüfen und aus der App senden
  async entwuerfe(anzahl = MAX_POST) {
    return seitenweise(`${MAIL}/mailFolders/drafts/messages?$select=id,subject,toRecipients,ccRecipients,lastModifiedDateTime,hasAttachments,bodyPreview,webLink&$expand=attachments($select=name,contentType,isInline)&$top=100&$orderby=lastModifiedDateTime desc`, anzahl);
  },
  async entwurfLesen(id) {
    return graph(`${MAIL}/messages/${encodeURIComponent(id)}?$select=id,subject,toRecipients,ccRecipients,bccRecipients,lastModifiedDateTime,hasAttachments,body,isDraft,webLink,internetMessageId`);   // Text im Original (HTML), damit beim Speichern nichts verloren geht
  },
  // C153: Entwurf ändern (nur die übergebenen Felder) und Anhang entfernen
  async entwurfAendern(id, felder) {
    const m = await graph(`${MAIL}/messages/${encodeURIComponent(id)}`, { method: "PATCH", body: felder });
    if (!m) throw new Error("Den Entwurf gibt es in Outlook nicht mehr.");
    return m;
  },
  async anhangEntfernen(id, aid) { return graph(`${MAIL}/messages/${encodeURIComponent(id)}/attachments/${encodeURIComponent(aid)}`, { method: "DELETE" }); },
  // Antwort als Entwurf anlegen und zurückgeben (zum Senden mit Ablage-Kopie)
  async antwortEntwurf(id, text, alle = false) {
    // C228: Text selbst einsetzen – im Feld „comment“ gehen Absätze und Leerzeilen verloren
    const res = await graph(`${MAIL}/messages/${encodeURIComponent(id)}/${alle ? "createReplyAll" : "createReply"}`, { method: "POST", body: {}, roh: true });
    if (res.status === 403) throw new Error("Kein Schreibzugriff auf E-Mails. Bitte unter Mehr › „Neu anmelden“ tippen.");
    if (!res.ok) throw new Error(`Entwurf nicht gespeichert (${res.status})`);
    const e = await res.json();
    if (!e?.id) throw new Error("Entwurf nicht gespeichert.");
    try {
      const body = e.body?.content ? e.body : (await this.entwurfLesen(e.id))?.body;
      if (!body) throw new Error("Die angelegte Antwort ist nicht lesbar.");
      await this.entwurfAendern(e.id, { body: ENTWURF.voranstellen(body, text) });
    } catch (err) {
      await this.loeschen(e.id).catch(() => {});   // keine leere Antwort in den Entwürfen liegen lassen
      throw new Error(`Antwort nicht gespeichert: ${err.message || err}`);
    }
    return e;
  },
  /* C131: Anhänge der Original-Mail in die Antwort (Entwurf) übernehmen – Outlook lässt sie beim Antworten weg.
     Bis 3 MB direkt, größere über eine Upload-Sitzung (Graph-Grenze je Anfrage). Gibt die Anzahl zurück. */
  async anhaengeKopieren(quelleId, zielId, liste) {
    const q = encodeURIComponent(quelleId), z = encodeURIComponent(zielId);
    for (const a of liste || []) {
      if ((a.size || 0) < 3000000) {
        const voll = await graph(`${MAIL}/messages/${q}/attachments/${encodeURIComponent(a.id)}`);
        if (!voll?.contentBytes) throw new Error(`Anhang „${a.name}“ konnte nicht gelesen werden.`);
        const res = await graph(`${MAIL}/messages/${z}/attachments`, { method: "POST", roh: true, body: { "@odata.type": "#microsoft.graph.fileAttachment", name: voll.name || a.name, contentType: voll.contentType || a.contentType || "application/octet-stream", contentBytes: voll.contentBytes } });
        if (!res.ok) throw new Error(`Anhang „${a.name}“ nicht übernommen (${res.status})`);
        continue;
      }
      const blob = await this.roh(`${MAIL}/messages/${q}/attachments/${encodeURIComponent(a.id)}/$value`);
      await this.anhangHochladen(zielId, blob, a.name, a.contentType || blob.type);
    }
    return (liste || []).length;
  },
  async anhangHochladen(zielId, blob, name, typ) {
    const sitzung = await graph(`${MAIL}/messages/${encodeURIComponent(zielId)}/attachments/createUploadSession`, { method: "POST", body: { AttachmentItem: { attachmentType: "file", name, size: blob.size, contentType: typ || "application/octet-stream" } } });
    if (!sitzung?.uploadUrl) throw new Error(`Anhang „${name}“ nicht übernommen.`);
    const STUECK = 10 * 327680;  // Vielfaches von 320 KiB, unter 4 MB je Anfrage
    for (let start = 0; start < blob.size; start += STUECK) {
      const ende = Math.min(start + STUECK, blob.size);
      // Upload-URL ist vorab berechtigt: ohne Authorization-Kopf senden
      const res = await fetch(sitzung.uploadUrl, { method: "PUT", headers: { "Content-Type": "application/octet-stream", "Content-Range": `bytes ${start}-${ende - 1}/${blob.size}` }, body: blob.slice(start, ende) });
      if (!res.ok) throw new Error(`Anhang „${name}“ nicht übernommen (${res.status})`);
    }
  },
  // C147: neue E-Mail als Entwurf und Dateien daran hängen (Antwort auf einen Scan)
  async neuerEntwurf(an, betreff, text) {
    const e = await graph(`${MAIL}/messages`, { method: "POST", body: { subject: betreff, body: { contentType: "Text", content: text }, toRecipients: an.map((address) => ({ emailAddress: { address } })) } });
    if (!e?.id) throw new Error("Entwurf nicht angelegt.");
    return e;
  },
  // C155: Weiterleitung als Entwurf (Anhänge und Verlauf übernimmt Outlook)
  async weiterleitenEntwurf(id, an = []) {
    const e = await graph(`${MAIL}/messages/${encodeURIComponent(id)}/createForward`, { method: "POST", body: an.length ? { toRecipients: an } : {} });
    if (!e?.id) throw new Error("Weiterleitung nicht angelegt.");
    return e;
  },
  async anhangAnfuegen(zielId, blob, name, typ) {
    if (blob.size >= 3000000) return this.anhangHochladen(zielId, blob, name, typ);
    const daten = await new Promise((ok, nein) => { const l = new FileReader(); l.onload = () => ok(String(l.result).split(",")[1] || ""); l.onerror = () => nein(new Error(`„${name}“ konnte nicht gelesen werden.`)); l.readAsDataURL(blob); });
    const res = await graph(`${MAIL}/messages/${encodeURIComponent(zielId)}/attachments`, { method: "POST", roh: true, body: { "@odata.type": "#microsoft.graph.fileAttachment", name, contentType: typ || "application/octet-stream", contentBytes: daten } });
    if (!res.ok) throw new Error(`Anhang „${name}“ nicht übernommen (${res.status}).`);
  },
  // Gesendete Fassung in „Gesendet“ wiederfinden (gleiche Internet-Message-ID); Outlook braucht dafür ein paar Sekunden
  async gesendeteSuchen(internetMessageId, versuche = 6) {
    if (!internetMessageId) return null;
    const f = `internetMessageId eq '${String(internetMessageId).replace(/'/g, "''")}'`;
    for (let i = 0; i < versuche; i++) {
      const j = await graph(`${MAIL}/mailFolders/sentitems/messages?$filter=${encodeURIComponent(f)}&$select=id,webLink,sentDateTime`);
      if (j?.value?.[0]) return j.value[0];
      await new Promise((r) => setTimeout(r, 1500));
    }
    return null;
  },
  async entwurfSenden(id) {
    const res = await graph(`${MAIL}/messages/${encodeURIComponent(id)}/send`, { method: "POST", roh: true });
    const nein = (text) => Object.assign(new Error(text), { abgelehnt: res.status >= 400 && res.status < 500 && res.status !== 408 });
    if (res.status === 403) throw nein("Senden nicht erlaubt. Bitte unter Mehr › „Neu anmelden“ tippen und „E-Mails senden“ bestätigen.");
    if (!res.ok) throw nein(`E-Mail nicht gesendet (${res.status})`);
  },
  // Kam nach dem Senden schon eine Antwort im selben Verlauf?
  async antwortDa(m) {
    if (!m.conversationId) return false;
    const f = `conversationId eq '${String(m.conversationId).replace(/'/g, "''")}'`;
    const j = await graph(`${MAIL}/mailFolders/inbox/messages?$filter=${encodeURIComponent(f)}&$select=id,receivedDateTime&$top=10`);
    return (j?.value || []).some((x) => x.receivedDateTime > m.sentDateTime);
  },
  // Outlook-Kennzeichnung setzen: datum "JJJJ-MM-TT" = nachhaken bis; null = entfernen; "erledigt" = abgeschlossen
  async kennzeichnen(id, datum) {
    const flag = datum === "erledigt" ? { flagStatus: "complete" } : datum ? { flagStatus: "flagged", startDateTime: { dateTime: new Date().toISOString().slice(0, 10) + "T08:00:00", timeZone: "Europe/Berlin" }, dueDateTime: { dateTime: datum + "T08:00:00", timeZone: "Europe/Berlin" } } : { flagStatus: "notFlagged" };
    return graph(`${MAIL}/messages/${encodeURIComponent(id)}`, { method: "PATCH", body: { flag } });
  },
  // html: zusätzlich die gestaltete Fassung für die Anzeige (C163); Regeln und Lernen arbeiten weiter mit dem Text
  async lesen(id, html = false) {
    const pfad = `${MAIL}/messages/${encodeURIComponent(id)}`;
    const bunt = html ? graph(`${pfad}?$select=id,body`, { headers: { Prefer: 'outlook.body-content-type="html"' } }).catch((e) => { console.warn("HTML-Fassung", e); return null; }) : null;
    const m = await graph(`${MAIL}/messages/${encodeURIComponent(id)}?$select=id,subject,from,toRecipients,ccRecipients,receivedDateTime,hasAttachments,categories,body,isRead,webLink`, { headers: { Prefer: 'outlook.body-content-type="text"' } });
    const b = m && bunt ? (await bunt)?.body : null; if (/^html$/i.test(b?.contentType || "") && b.content) m.html = b.content;
    if (m && !m.isRead) graph(`${MAIL}/messages/${encodeURIComponent(id)}`, { method: "PATCH", body: { isRead: true } }).catch(() => {});
    return m;
  },
  // Anhänge (ohne eingebettete Bilder) zum Öffnen
  async anhaenge(id, alleArten = false) {
    const a = await graph(`${MAIL}/messages/${encodeURIComponent(id)}/attachments?$select=id,name,contentType,size,isInline`);
    return (a?.value || []).filter((x) => (alleArten || x["@odata.type"] === "#microsoft.graph.fileAttachment") && !x.isInline);
  },
  // Bilder im Text (cid:) samt Kennung und Inhalt
  async eingebettete(id) {
    const pfad = `${MAIL}/messages/${encodeURIComponent(id)}/attachments`, a = await graph(`${pfad}?$select=id,name,contentType,size,isInline`);
    const l = (a?.value || []).filter((x) => (x.isInline || /^image\//i.test(x.contentType || "")) && (x.size || 0) < 10 * 1048576).slice(0, 40);
    return (await Promise.all(l.map((x) => graph(`${pfad}/${encodeURIComponent(x.id)}`).catch(() => null)))).filter((x) => x?.contentId && x.contentBytes);
  },
  anhang(mid, aid) { return this.roh(`${MAIL}/messages/${encodeURIComponent(mid)}/attachments/${encodeURIComponent(aid)}/$value`); },
  // Antwort nicht senden, sondern als Entwurf in Outlook ablegen
  async entwurf(id, text, alle = false, anhaenge = []) {
    const d = await this.antwortEntwurf(id, text, alle);
    if (anhaenge.length) await this.anhaengeKopieren(id, d.id, anhaenge);  // C131: mit Original-Anhängen
  },
  // C231: wie „Als Entwurf“ anlegen und dann senden, sonst verliert der Empfänger Absätze und Leerzeilen
  async antworten(id, text, alle = false) {
    const e = await this.antwortEntwurf(id, text, alle);
    try { await this.entwurfSenden(e.id); } catch (err) {
      // Klar abgelehnt: Entwurf wieder weg, der Text steht noch im Feld. Sonst ist offen, ob die Mail raus ist.
      if (err.abgelehnt) { await this.loeschen(e.id).catch(() => {}); throw err; }
      if (err instanceof NichtAngemeldet) throw err;
      throw new Error("Unklar, ob die Antwort gesendet wurde. Bitte vor dem nächsten Versuch unter „Gesendet“ und „Entwürfe“ nachsehen.");
    }
  },
  async archivieren(id) { return graph(`${MAIL}/messages/${encodeURIComponent(id)}/move`, { method: "POST", body: { destinationId: "archive" } }); },
  // Löschen = in „Gelöschte Elemente“ verschieben (in Outlook wiederherstellbar)
  async loeschen(id) { return graph(`${MAIL}/messages/${encodeURIComponent(id)}/move`, { method: "POST", body: { destinationId: "deleteditems" } }); },
  // Ablage im OneDrive: E-Mail als .eml und/oder Anhänge einzeln in den bestätigten Ordner; gibt die Dateinamen zurück
  async ablegen(mail, ordner, { eml = true, anhaenge = true } = {}) {
    const datum = String(mail.receivedDateTime || "").slice(0, 10), namen = [];
    if (anhaenge && mail.hasAttachments) {
      const a = await graph(`${MAIL}/messages/${encodeURIComponent(mail.id)}/attachments?$select=id,name,contentType,size,isInline`);
      for (const anh of (a?.value || []).filter((x) => x["@odata.type"] === "#microsoft.graph.fileAttachment" && !x.isInline)) {
        const blob = await this.roh(`${MAIL}/messages/${encodeURIComponent(mail.id)}/attachments/${encodeURIComponent(anh.id)}/$value`);
        const datei = new File([blob], sichererName(`${datum} ${anh.name}`.slice(0, 150), anh.name), { type: anh.contentType || blob.type });
        const erg = await OD.hochladen(ordner, datei);
        namen.push(erg?.name || datei.name);
      }
    }
    if (eml) {
      const blob = await this.roh(`${MAIL}/messages/${encodeURIComponent(mail.id)}/$value`);
      const name = sichererName(`${datum} ${mail.subject || "E-Mail"}`.slice(0, 120), "x.eml").replace(/(\.[a-z0-9]{1,5})?$/i, ".eml");
      const erg = await OD.hochladen(ordner, new File([blob], name, { type: "message/rfc822" }));
      namen.push(erg?.name || name);
    }
    return namen;
  },
  // Einzelteile für die Ablage (C121): E-Mail als .eml bzw. ein Anhang als Datei
  async emlDatei(mail, name) { const blob = await this.roh(`${MAIL}/messages/${encodeURIComponent(mail.id)}/$value`); return new File([blob], name, { type: "message/rfc822" }); },
  async anhangDatei(mail, anh, name) { const blob = await this.roh(`${MAIL}/messages/${encodeURIComponent(mail.id)}/attachments/${encodeURIComponent(anh.id)}/$value`); return new File([blob], name, { type: anh.contentType || blob.type }); },
  async mails() {
    const id = await this.ordner(CFG.outlookOrdner);
    const j = await graph(`${MAIL}/mailFolders/${encodeURIComponent(id)}/messages?$select=id,subject,from,receivedDateTime,hasAttachments&$top=50&$orderby=receivedDateTime desc`);
    return { ordnerId: id, mails: j?.value || [] };
  },
  async roh(url) {
    const res = await graph(url, { roh: true });
    if (!res.ok) throw new Error(`Outlook-Fehler (${res.status})`);
    return res.blob();
  },
  // Eine E-Mail übernehmen; gibt die Namen der hochgeladenen Dateien zurück
  async uebernehmen(mail, ordnerId) {
    const datum = String(mail.receivedDateTime || "").slice(0, 10);
    const namen = [];
    if (mail.hasAttachments) {
      const a = await graph(`${MAIL}/messages/${encodeURIComponent(mail.id)}/attachments?$select=id,name,contentType,size,isInline`);
      for (const anh of (a?.value || []).filter((x) => x["@odata.type"] === "#microsoft.graph.fileAttachment" && !x.isInline)) {
        const blob = await this.roh(`${MAIL}/messages/${encodeURIComponent(mail.id)}/attachments/${encodeURIComponent(anh.id)}/$value`);
        const datei = new File([blob], sichererName(anh.name, anh.name), { type: anh.contentType || blob.type });
        await OD.hochladen(CFG.eingang, datei);
        namen.push(datei.name);
      }
    }
    if (!namen.length) {
      const blob = await this.roh(`${MAIL}/messages/${encodeURIComponent(mail.id)}/$value`);
      const name = sichererName(`${datum} ${mail.subject || "E-Mail"}`.slice(0, 120), "x.eml");
      await OD.hochladen(CFG.eingang, new File([blob], name, { type: "message/rfc822" }));
      namen.push(name);
    }
    if (ordnerId) {
      const uebernommen = await this.ordner("Übernommen", ordnerId);
      await graph(`${MAIL}/messages/${encodeURIComponent(mail.id)}/move`, { method: "POST", body: { destinationId: uebernommen } });
    } else {
      // aus dem Posteingang: E-Mail bleibt liegen, bekommt nur die Kategorie als Merker
      const kat = [...new Set([...(mail.categories || []), CFG.outlookKategorie])];
      await graph(`${MAIL}/messages/${encodeURIComponent(mail.id)}`, { method: "PATCH", body: { categories: kat } });
    }
    return namen;
  },
};

/* ---------- Daten der App ----------
   vorschlaege.json schreibt nur Claude, status.json schreibt nur die App.
   So können sich beide nie gegenseitig überschreiben. */
const DATEI_VORSCHLAEGE = () => `${CFG.daten}/vorschlaege.json`;
const DATEI_STATUS = () => `${CFG.daten}/status.json`;
/* ---------- Datenerhalt ab Go-Live ----------
   DATENFORMAT zählt nur hoch, wenn sich der Aufbau der Datei ändert (nur ergänzen, nie umbenennen).
   Findet eine ältere App eine neuere Datei, speichert sie nicht – sonst gingen neue Felder verloren. */
const DATENFORMAT = 1;
const NEUERE_DATEN = "Deine Daten wurden mit einer neueren App-Version gespeichert. Bitte die App neu laden (Seite aktualisieren), dann klappt das Speichern wieder.";
const zuNeu = (d) => Number(d?.version || 1) > DATENFORMAT;
const statusLeer = () => ({ version: 1, testmodus: true, todos: {}, protokoll: [] });

/* ---------- Excel: Zeile in eine Tabelle eintragen (nur nach Bestätigung) ----------
   werte: { Spaltenüberschrift: Wert }. Datum als "JJJJ-MM-TT" wird zum Excel-Datum, Zahlen bleiben Zahlen.
   Spalten, die nicht genannt sind, bleiben leer (Formeln der Tabelle rechnet Excel selbst). */
const excelDatum = (iso) => (Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 864e5;
const EXCEL = {
  async zeile({ datei, blatt, werte = {}, oben = true, markieren = "" }) {
    const el = await OD.element(datei);
    if (!el || !el.file) throw new Error(`Excel-Datei „${datei}“ gibt es im OneDrive nicht.`);
    const wb = `${GRAPH}/items/${encodeURIComponent(el.id)}/workbook`;
    const ws = `${wb}/worksheets/${encodeURIComponent(blatt)}`;
    const tabs = await graph(`${ws}/tables?$select=name`);
    if (!tabs?.value?.length) throw new Error(`Auf dem Blatt „${blatt}“ gibt es keine Excel-Tabelle.`);
    const tUrl = `${wb}/tables/${encodeURIComponent(tabs.value[0].name)}`;
    const spalten = (await graph(`${tUrl}/columns?$select=name`)).value.map((c) => c.name);
    const fremd = Object.keys(werte).filter((k) => !spalten.includes(k));
    if (fremd.length) throw new Error(`Spalte nicht gefunden: ${fremd.join(", ")}`);
    const zeile = spalten.map((n) => {
      const w = werte[n];
      if (w === undefined || w === null) return null;
      return typeof w === "string" && /^\d{4}-\d{2}-\d{2}$/.test(w) ? excelDatum(w) : w;
    });
    const r = await graph(`${tUrl}/rows/add`, { method: "POST", body: oben ? { index: 0, values: [zeile] } : { values: [zeile] } });
    // Neue Zeile so färben wie die Legende (z. B. „vorerfasst, noch nicht bestätigt“)
    if (markieren) {
      try {
        const fill = await graph(`${ws}/range(address='${markieren}')/format/fill`);
        if (fill?.color && !/^#?FFFFFF$/i.test(fill.color)) {
          const rng = await graph(`${tUrl}/rows/itemAt(index=${r.index ?? 0})/range?$select=address`);
          const adr = String(rng.address).split("!").pop();
          await graph(`${ws}/range(address='${adr}')/format/fill`, { method: "PATCH", body: { color: fill.color } });
        }
      } catch { /* Färben ist nur Komfort */ }
    }
    return true;
  },
};

// Aktionen, die Claude vorschlägt und die App nach Bestätigung ausführt
const AKTIONEN = {
  excelZeile: { titel: (a) => a.titel || `Zeile in „${a.blatt}“ eintragen`, ausfuehren: (a) => EXCEL.zeile(a) },
};

const S = { eingang: [], offen: [], vorschlaege: null, regel: {}, status: null, statusEtag: null, geladenUm: 0, laeufe: [] };

async function allesLaden() {
  await window.ORDNER?.klaeren(await AUTH.token());
  const [eingang, offen, vor, st, lauf] = await Promise.all([
    OD.dateien(CFG.eingang), OD.dateien(CFG.offen), OD.jsonLesen(DATEI_VORSCHLAEGE()), OD.jsonLesen(DATEI_STATUS()),
    OD.jsonLesen(`${CFG.daten}/scan-laeufe.json`).catch(() => null),   // nur lesen: wann Claude zuletzt nachgesehen hat
  ]);
  S.laeufe = Array.isArray(lauf?.daten?.laeufe) ? lauf.daten.laeufe : [];
  // To-Dos liegen im Scan-Ordner selbst und sind im Status gemerkt; „_Offen“ wird nur noch gelesen (ältere Ablage)
  const todos = { ...(st?.daten?.todos || {}) };
  S.eingang = eingang.filter((d) => !todos[d.id]);
  S.offen = [...eingang.filter((d) => todos[d.id]), ...offen.filter((d) => !eingang.some((e) => e.id === d.id))];
  S.vorschlaege = vor?.daten || { version: 1, stand: null, ordner: [], vorschlaege: [] };
  S.status = { ...statusLeer(), ...(st?.daten || {}) };
  S.statusEtag = st?.etag || null;
  S.statusText = st?.text || null;
  S.nurLesen = zuNeu(S.status);
  S.geladenUm = Date.now();
}

// Status ändern und speichern; hat das andere Gerät inzwischen gespeichert, neu laden und erneut anwenden
async function statusAendern(mutator) {
  for (let versuch = 0; versuch < 3; versuch++) {
    if (S.nurLesen) throw new Error(NEUERE_DATEN);
    const kopie = structuredClone(S.status);
    mutator(kopie);
    try {
      if (!S.statusEtag) await OD.ordnerSicher(CFG.daten);
      else await OD.sichern(DATEI_STATUS(), S.statusText);
      S.statusEtag = await OD.jsonSchreiben(DATEI_STATUS(), kopie, S.statusEtag);
      window.TAGESSICHERUNG?.gespeichert("Büro");
      S.status = kopie;
      S.statusText = JSON.stringify(kopie, null, 1);
      return;
    } catch (e) {
      if (!(e instanceof Konflikt)) throw e;
      const st = await OD.jsonLesen(DATEI_STATUS());
      S.status = { ...statusLeer(), ...(st?.daten || {}) };
      S.statusEtag = st?.etag || null;
      S.statusText = st?.text || null;
      S.nurLesen = zuNeu(S.status);
    }
  }
  throw new Error("Speichern nicht möglich – bitte neu laden.");
}

function vorschlagFuer(datei) {
  const l = S.vorschlaege?.vorschlaege || [];
  // Claudes Vorschlag geht vor; sonst der Regelvorschlag aus bisherigen Ablagen (nur im Speicher, nie in OneDrive)
  // Verschobene Ordner: der Vorschlag zeigt auf den heutigen Ort (C146)
  return MERK.vorschlag(l.find((v) => v.id === datei.id) || l.find((v) => v.datei === datei.name) || S.regel?.[datei.id] || null);
}

// Dateinamen für OneDrive bereinigen; Endung der Originaldatei bleibt erhalten
function sichererName(name, original) {
  const endung = (original.match(/\.[A-Za-z0-9]{2,5}$/) || [".pdf"])[0];
  let n = String(name || "").replace(/[\\/:*?"<>|#%]/g, " ").replace(/\s+/g, " ").trim();
  n = n.replace(/\.[A-Za-z0-9]{2,5}$/, "").replace(/[. ]+$/, "");
  return (n || original.replace(/\.[^.]+$/, "")) + endung.toLowerCase();
}
