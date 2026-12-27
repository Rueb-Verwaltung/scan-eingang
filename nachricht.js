/* Büro – E-Mail wie in Outlook anzeigen (C163): Schrift, Farben, Bilder und Links der Nachricht, eine Scrollfläche.
   Fremdes HTML läuft in einem abgeschotteten Rahmen: keine Skripte, keine Formulare, keine fremden Stile oder Schriften,
   nur Bilder. Zählpixel (unsichtbare Bilder von 1–2 Pixeln) werden entfernt. Ohne HTML erscheint der Text mit klickbaren Links. */
"use strict";
const NACHRICHT = (() => {
  const REGEL = "default-src 'none'; img-src https: data: blob:; style-src 'unsafe-inline'";
  const REGEL_OHNE = "default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'";   // Entwürfe (C228): nichts aus dem Netz laden
  // Steht vor den Stilen der Mail: gilt nur, wo die Mail nichts eigenes vorgibt (Knöpfe behalten ihre Farbe)
  const STIL = `html{overflow-x:auto;overflow-y:hidden;background:#fff;color:#111}body{margin:0;padding:14px 16px 20px;font:16px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;overflow-wrap:break-word}a{color:#0a5fd0}`;
  const FEST = `html,body{height:auto!important;min-height:0!important}img{max-width:100%}.rb-eng{width:100%!important;max-width:100%!important;min-width:0!important}`;
  const LINK = /\bhttps?:\/\/[^\s<>"]+|\bwww\.[^\s<>"]+|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;
  const werbung = (t) => { MAIL_WERBUNG.lastIndex = 0; return t.length < 80 && t.replace(MAIL_WERBUNG, "").trim() === "" && t.trim() !== ""; };

  // Reiner Text: Adressen werden zu Links, alles andere bleibt maskiert
  function mitLinks(text) {
    let aus = "", ab = 0; const t = String(text || "");
    for (const m of t.matchAll(LINK)) {
      const wort = m[0].replace(/[.,;:!?)\]'*]+$/, ""), ziel = /^https?:/i.test(wort) ? wort : /^www\./i.test(wort) ? "https://" + wort : "mailto:" + wort;
      aus += esc(t.slice(ab, m.index)) + `<a href="${esc(ziel)}" target="_blank" rel="noopener noreferrer">${esc(wort)}</a>`; ab = m.index + wort.length;
    }
    return aus + esc(t.slice(ab));
  }
  const pixel = (i) => { const w = i.getAttribute("width") ?? i.style.width, h = i.getAttribute("height") ?? i.style.height, k = (x) => x !== null && x !== "" && !/%/.test(x) && parseFloat(x) <= 2; return k(w) && k(h); };

  function sauber(html, fremdeBilder = true) {
    const d = new DOMParser().parseFromString(html, "text/html");
    d.querySelectorAll("script,noscript,iframe,frame,object,embed,applet,base,meta,link,form > input,form > button,select,textarea,audio,video").forEach((e) => e.remove());
    d.querySelectorAll("*").forEach((e) => { for (const a of [...e.attributes]) if (/^on/i.test(a.name) || a.name === "srcset" || a.name === "ping") e.removeAttribute(a.name); });
    d.querySelectorAll("a[href],area[href]").forEach((a) => {
      const h = (a.getAttribute("href") || "").trim();
      if (/^(https?:|mailto:|tel:)/i.test(h)) { a.target = "_blank"; a.rel = "noopener noreferrer"; } else a.removeAttribute("href");
    });
    d.querySelectorAll("img").forEach((i) => {
      const s = (i.getAttribute("src") || "").trim();
      if (pixel(i)) { i.remove(); return; }
      if (/^cid:/i.test(s)) { i.dataset.cid = s.slice(4); i.removeAttribute("src"); }
      else if (/^http:/i.test(s)) i.src = s.replace(/^http:/i, "https:");
      else if (!/^(https:|data:image\/)/i.test(s)) i.removeAttribute("src");
    });
    d.querySelectorAll("div,p,span,a").forEach((e) => { if (e.isConnected && !e.querySelector("img") && werbung(e.textContent)) e.remove(); });
    const kopf = d.createElement("div");
    kopf.innerHTML = `<style>${STIL}</style>`; d.head.prepend(...kopf.childNodes);
    const ende = d.createElement("style"); ende.textContent = FEST; d.head.append(ende);
    const meta = (n, w) => { const m = d.createElement("meta"); m.setAttribute(n === "referrer" ? "name" : "http-equiv", n); m.setAttribute("content", w); d.head.prepend(m); };
    meta("referrer", "no-referrer"); meta("Content-Security-Policy", fremdeBilder ? REGEL : REGEL_OHNE);
    return "<!doctype html>" + d.documentElement.outerHTML;
  }

  // Höhe folgt dem Inhalt (gescrollt wird die ganze Ansicht). Feste Breiten über Bildschirmbreite werden auf die Breite
  // gesetzt, damit die Schrift lesbar bleibt; was dann noch übersteht, wird verkleinert statt abgeschnitten
  function einpassen(rahmen) {
    const d = rahmen.contentDocument, b = d?.body; if (!b) return;
    let geplant = 0;
    const messen = () => {
      geplant = 0; if (!rahmen.isConnected || !rahmen.clientWidth) return;
      const w = rahmen.clientWidth;
      d.querySelectorAll("img").forEach((i) => { if (i.offsetWidth >= w - 34 && i.style.height !== "auto") i.style.setProperty("height", "auto", "important"); });
      b.style.zoom = "";
      d.querySelectorAll(".rb-eng").forEach((e) => e.classList.remove("rb-eng"));
      if (d.documentElement.scrollWidth > w + 2) d.querySelectorAll("table,td,th,div,center").forEach((e) => { const v = [e.getAttribute("width") || "", e.style.width, e.style.minWidth].some((x) => /^\d+(\.\d+)?(px)?$/.test(x) && parseFloat(x) > w - 32); if (v || (e.tagName === "TABLE" && parseFloat(d.defaultView.getComputedStyle(e).width) > w)) e.classList.add("rb-eng"); });
      const breit = Math.max(b.scrollWidth, d.documentElement.scrollWidth);
      if (breit > w + 2) b.style.zoom = Math.max(0.5, w / breit).toFixed(3);
      rahmen.style.height = Math.ceil(Math.max(b.getBoundingClientRect().height, b.scrollHeight * (+b.style.zoom || 1)) + (d.documentElement.scrollWidth > w + 2 ? 16 : 0)) + "px";
    };
    const gleich = () => { geplant ||= requestAnimationFrame(messen); };
    messen();
    d.querySelectorAll("img").forEach((i) => { i.addEventListener("load", gleich); i.addEventListener("error", () => { if (!i.alt) i.style.display = "none"; gleich(); }); });
    const w = new ResizeObserver(gleich); w.observe(rahmen.parentElement); w.observe(b);
    rahmen.closest("dialog")?.addEventListener("close", () => w.disconnect(), { once: true });
  }
  // Dunkles Design wie in Outlook: helle, farblose Flächen werden dunkel, zu dunkle Schrift wird hell; Knöpfe und Bilder bleiben
  const rgb = (c) => { const z = String(c).match(/[\d.]+/g)?.map(Number) || [0, 0, 0, 0]; return z.length > 3 && z[3] < 0.1 ? null : z.slice(0, 3); };
  const hell = (c) => { const [r, g, b] = c.map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const kontrast = (a, b) => { const x = hell(a), y = hell(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const farblos = (c) => Math.max(...c) - Math.min(...c) < 40;
  const css = (c) => `rgb(${c.map(Math.round).join(",")})`;
  function abdunkeln(rahmen) {
    const d = rahmen.contentDocument, w = d.defaultView, grund = rgb(getComputedStyle(document.documentElement).backgroundColor) || [11, 11, 11];
    const drehen = (c) => { const h = (Math.max(...c) + Math.min(...c)) / 2; return grund.map((g) => g + (255 - h) * 0.55); };
    // Erst alles lesen, dann ändern: sonst erben Kinder schon umgerechnete Farben
    const alle = [d.documentElement, ...d.body.querySelectorAll("*")]; alle.splice(1, 0, d.body);
    const alt = alle.map((e) => { const s = w.getComputedStyle(e); return { e, bg: rgb(s.backgroundColor), farbe: rgb(s.color), rand: ["Top", "Right", "Bottom", "Left"].filter((k) => parseFloat(s[`border${k}Width`]) > 0).map((k) => [k, rgb(s[`border${k}Color`])]) }; });
    const flaeche = new Map();
    for (const x of alt) {
      let f = flaeche.get(x.e.parentElement) || grund;
      if (x.e === d.documentElement) { f = grund; x.e.style.setProperty("background", css(f), "important"); }
      else if (x.bg) { f = x.bg; if (farblos(f) && hell(f) > 0.4) { f = drehen(f); x.e.style.setProperty("background-color", css(f), "important"); } }
      flaeche.set(x.e, f);
      if (x.farbe) {
        let c = x.farbe; if (farblos(c) && kontrast(c, f) < 4.5) c = hell(f) > 0.3 ? [17, 17, 17] : [242, 241, 238];
        for (let i = 0; i < 12 && kontrast(c, f) < 4.5; i++) c = c.map((v) => hell(f) > 0.3 ? v * 0.85 : v + (255 - v) * 0.15);
        x.e.style.setProperty("color", css(c), "important");
      }
      for (const [k, c] of x.rand) if (c && farblos(c) && hell(c) > 0.4) x.e.style.setProperty(`border-${k.toLowerCase()}-color`, "#4a4a4a", "important");
    }
  }
  const dunkel = () => getComputedStyle(document.documentElement).colorScheme === "dark";
  async function eingebettete(m, rahmen) {
    const d = rahmen.contentDocument, offen = [...d.querySelectorAll("img[data-cid]")]; if (!offen.length) return;
    const norm = (x) => { let s = String(x || ""); try { s = decodeURIComponent(s); } catch { /* bleibt */ } return s.replace(/^<|>$/g, "").toLowerCase(); };
    try {
      for (const a of await OUTLOOK.eingebettete(m.id)) for (const i of offen) if (norm(i.dataset.cid) === norm(a.contentId)) i.src = `data:${/^image\/[\w.+-]+$/.test(a.contentType) ? a.contentType : "image/png"};base64,${a.contentBytes}`;
    } catch (e) { console.warn("Bilder in der E-Mail", e); }
  }
  // box füllen: HTML im Rahmen, sonst Text
  function zeigen(box, m, { fremdeBilder = true } = {}) {
    if (!m.html) { box.innerHTML = `<div class="post-text">${mitLinks(mailText(m.body?.content))}</div>`; return; }
    const r = document.createElement("iframe");
    r.className = "nachricht"; r.title = "Nachricht"; r.setAttribute("sandbox", "allow-same-origin allow-popups allow-popups-to-escape-sandbox");
    r.addEventListener("load", () => { if (dunkel()) { try { abdunkeln(r); } catch (e) { console.warn("Dunkle Ansicht", e); } } r.classList.add("da"); einpassen(r); eingebettete(m, r); }, { once: true });
    r.srcdoc = sauber(m.html, fremdeBilder); box.replaceChildren(r);
  }
  return { zeigen, mitLinks };
})();

/* Auswahl hinter der Taste „Aktion“ – für Mails und Scans gleich. l: [{ id, text, sub, ic, tu, haupt }] */
function aktionsMenue(titel, l) {
  const dlg = $("#dlg2");
  blattOeffnen(blattHtml(titel, `<div class="akt-liste">${l.map((x) => `<button type="button" class="akt${x.haupt ? " haupt" : ""}" id="${x.id}">${ic(x.ic)}<span><b>${esc(x.text)}</b>${x.sub ? `<small>${esc(x.sub)}</small>` : ""}</span></button>`).join("")}</div>`,
    `<button type="button" class="knopf" data-zu style="flex:1">Abbrechen</button>`, "aktform"), { dlg, klein: true });
  l.forEach((x) => $(`#${x.id}`, dlg).addEventListener("click", async () => {
    $$("button", dlg).forEach((b) => { b.disabled = true; });
    if (!x.offen) await schliessen(dlg);   // offen: Das nächste Fenster übernimmt denselben Platz
    try { await x.tu(); } catch (e) { fehler(e); if (x.offen && $("#aktform")) dlg.close(); }
  }));
}
// Schließen und abwarten, bis die Zurück-Geste (gemeinsam.js) fertig ist – sonst schließt sie das nächste Fenster gleich mit
const schliessen = (dlg) => new Promise((ok) => {
  if (!dlg?.open) { ok(); return; }
  let zeit = 0; const fertig = () => { clearTimeout(zeit); removeEventListener("popstate", nach); ok(); }, nach = () => setTimeout(fertig, 0);
  addEventListener("popstate", nach); zeit = setTimeout(fertig, 300); dlg.close();
});
