/* Büro – Texterkennung im Hintergrund (C194): PP-OCRv6 findet die Textstellen einer Seite und liest jede einzeln.
   Alles auf dem Gerät. Die Modelle (rund 37 MB) werden einmal geladen und bleiben in einem eigenen Speicher, auch über App-Updates hinweg. */
"use strict";
const SPEICHER = "texterkennung-1", ORT = new URL("vendor/ppocr/", location.href).href;
importScripts(ORT + "ort.wasm.min.js");
const DATEIEN = [["ort-wasm-simd-threaded.wasm", 14.8], ["PP-OCRv6_det_small.onnx", 9.9], ["PP-OCRv6_rec_small_latein.onnx", 12.3], ["zeichen.txt", 0.1]];
async function modelle(melden, nurLesen) {
  let fach = null; try { fach = await caches.open(SPEICHER); for (const k of await caches.keys()) if (k.startsWith("texterkennung-") && k !== SPEICHER) await caches.delete(k); } catch {}
  const summe = DATEIEN.reduce((a, d) => a + d[1], 0); let fertig = 0; const raus = [];
  for (const [name, mb] of DATEIEN) {
    if (nurLesen && /_det_/.test(name)) { raus.push(null); continue; }
    let r = null; try { r = await fach?.match(ORT + name); } catch {}
    if (!r) {
      melden(fertig / summe); r = await fetch(ORT + name); if (!r.ok) throw new Error("Texterkennung nicht ladbar: " + r.status);
      const teile = [], l = r.body.getReader(); let da = 0;
      for (;;) { const { done, value } = await l.read(); if (done) break; teile.push(value); da += value.length; melden(Math.min(1, (fertig + Math.min(mb, da / 1e6)) / summe)); }
      const b = new Blob(teile); try { await fach?.put(ORT + name, new Response(b)); } catch {}
      r = new Response(b);
    }
    fertig += mb; raus.push(await r.arrayBuffer());
  }
  return raus;
}
let bereit = null;
const laden = (melden, nurLesen = false) => (bereit ||= (async () => {
  const [wasm, det, rec, zeichen] = await modelle(melden, nurLesen);
  ort.env.wasm.numThreads = 1; ort.env.wasm.wasmPaths = ORT; ort.env.wasm.wasmBinary = wasm;
  const o = { executionProviders: ["wasm"] }, d = det && await ort.InferenceSession.create(new Uint8Array(det), o), r = await ort.InferenceSession.create(new Uint8Array(rec), o);
  return { d, r, z: ["", ...new TextDecoder().decode(zeichen).split("\n"), " "] };
})().catch((e) => { bereit = null; throw e; }));

const leinwand = (w, h) => new OffscreenCanvas(w, h), stift = (c) => c.getContext("2d", { willReadFrequently: true });
function tensor(c, mitte, breite) {
  const w = c.width, h = c.height, p = stift(c).getImageData(0, 0, w, h).data, n = w * h, a = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) a[k * n + i] = (p[i * 4 + 2 - k] / 255 - mitte[k]) / breite[k];
  return new ort.Tensor("float32", a, [1, 3, h, w]);
}
// Textstellen: zusammenhängende Flächen der Trefferkarte, um den beim Training abgezogenen Rand erweitert
async function stellen(m, c) {
  const f = Math.min(1, 1600 / Math.max(c.width, c.height)), mass = (x) => Math.max(32, Math.round(x * f / 32) * 32), w = mass(c.width), h = mass(c.height), k = leinwand(w, h); stift(k).drawImage(c, 0, 0, w, h);
  const p = (await m.d.run({ [m.d.inputNames[0]]: tensor(k, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]) }))[m.d.outputNames[0]].data, da = new Uint8Array(w * h), st = new Int32Array(w * h), l = [];
  for (let s = 0; s < w * h; s++) {
    if (da[s] || p[s] < 0.3) continue;
    let n = 0, x0 = w, x1 = 0, y0 = h, y1 = 0, su = 0, z = 0; st[n++] = s; da[s] = 1;
    const hin = (r) => { if (!da[r] && p[r] >= 0.3) { da[r] = 1; st[n++] = r; } };
    while (n) {
      const q = st[--n], x = q % w, y = (q / w) | 0; su += p[q]; z++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x) hin(q - 1); if (x < w - 1) hin(q + 1); if (y) hin(q - w); if (y < h - 1) hin(q + w);
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1; if (z < 12 || su / z < 0.5 || bh < 3) continue;
    const u = bw * bh * 1.6 / (2 * (bw + bh)), sx = c.width / w, sy = c.height / h;
    l.push({ x0: Math.max(0, (x0 - u) * sx), y0: Math.max(0, (y0 - u) * sy), x1: Math.min(c.width, (x1 + 1 + u) * sx), y1: Math.min(c.height, (y1 + 1 + u) * sy) });
  }
  return l;
}
function ausschnitt(c, s, kopf = false) {
  const b = s.x1 - s.x0, h = s.y1 - s.y0, w = Math.min(3200, Math.max(16, Math.round(b * 48 / h))), k = leinwand(w, 48), g = stift(k); g.imageSmoothingQuality = "high";
  if (kopf) { g.translate(w, 48); g.rotate(Math.PI); } g.drawImage(c, s.x0, s.y0, b, h, 0, 0, w, 48); g.resetTransform();
  return tensor(k, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5]);
}
async function zeileLesen(m, x) {
  const o = (await m.r.run({ [m.r.inputNames[0]]: x }))[m.r.outputNames[0]], T = o.dims[1], K = o.dims[2], D = o.data; let vor = 0, text = "", su = 0, n = 0;
  for (let t = 0; t < T; t++) { let i = 0, best = -1; for (let j = 0, q = t * K; j < K; j++, q++) if (D[q] > best) { best = D[q]; i = j; } if (i && i !== vor) { text += m.z[i] ?? ""; su += best; n++; } vor = i; }
  return { text: text.trim(), sicher: n ? su / n : 0 };
}
// Kurz Platz machen, sonst kommen die Antworten der Helfer erst am Ende an
const luft = () => new Promise((ok) => { const k = new MessageChannel(); k.port1.onmessage = () => { k.port1.close(); ok(); }; k.port2.postMessage(0); });
const stelleLesen = (m, c, s, kopf) => zeileLesen(m, ausschnitt(c, s, kopf));
// Helfer: dieselbe Datei noch einmal, liest nur Zeilen. So arbeiten bis zu drei Prozessorkerne mit; ohne Helfer geht es nur langsamer
let helfer = null;
function helferHolen() {
  if (helfer) return helfer;
  const kerne = navigator.hardwareConcurrency || 2, n = kerne >= 4 && (navigator.deviceMemory || 8) >= 4 ? 2 : kerne >= 3 ? 1 : 0; helfer = [];
  for (let i = 0; i < n; i++) try {
    const w = new Worker(location.href), h = { offen: null }; helfer.push(h);
    const aus = () => { h.tot = true; h.offen?.(null); h.offen = null; try { w.terminate(); } catch {} };
    w.onerror = (e) => { e.preventDefault?.(); aus(); }; w.onmessage = (e) => { if (e.data.was) return; if (e.data.fehler) { aus(); return; } h.offen?.(e.data.erg); h.offen = null; };
    h.lesen = (x) => h.tot ? Promise.resolve(null) : new Promise((ok) => { h.offen = ok; w.postMessage({ nr: 1, zeile: x.data, breite: x.dims[3] }); });
  } catch { break; }
  return helfer;
}
const drehen = (c, grad) => { const q = grad % 180 !== 0, d = leinwand(q ? c.height : c.width, q ? c.width : c.height), g = stift(d); g.translate(d.width / 2, d.height / 2); g.rotate(grad * Math.PI / 180); g.drawImage(c, -c.width / 2, -c.height / 2); return d; };
async function lesen(blob, melden, sanft) {
  const m = await laden((a) => melden("laden", a)); melden("lesen", 0);
  const b = await createImageBitmap(blob); let c = leinwand(b.width, b.height), grad = 0; stift(c).drawImage(b, 0, 0); b.close();
  let l = await stellen(m, c);
  // Quer oder auf dem Kopf fotografiert: Lage der Textstellen, dann Probe an vier kurzen Zeilen
  const hoch = l.filter((s) => s.y1 - s.y0 > 1.5 * (s.x1 - s.x0)).length;
  if (l.length > 3 && hoch > l.length * 0.6) { grad = 90; c = drehen(c, 90); l = await stellen(m, c); }
  const lang = (s) => Math.abs((s.x1 - s.x0) / (s.y1 - s.y0) - 6), probe = [...l].sort((x, y) => lang(x) - lang(y)).slice(0, 4); let auf = 0, kopf = 0;
  for (const s of probe) { auf += (await stelleLesen(m, c, s)).sicher; kopf += (await stelleLesen(m, c, s, true)).sicher; }
  if (probe.length && kopf > auf * 1.1) { grad += 180; c = drehen(c, 180); l = await stellen(m, c); }
  // Längste Zeilen zuerst, jeder freie Kern nimmt sich die nächste
  const plan = l.map((s, i) => i).sort((a, b) => (l[b].x1 - l[b].x0) / (l[b].y1 - l[b].y0) - (l[a].x1 - l[a].x0) / (l[a].y1 - l[a].y0)), texte = []; let fertig = 0;
  const bahn = async (h) => { while (plan.length) { const i = plan.shift(); let t; if (h) { t = await h.lesen(ausschnitt(c, l[i])); if (!t) { plan.unshift(i); return; } } else { t = await stelleLesen(m, c, l[i]); await luft(); } texte[i] = t; melden("lesen", ++fertig / l.length); } };
  await Promise.all([bahn(null), ...(l.length > 8 && !sanft ? helferHolen() : []).map(bahn)]); await bahn(null);
  const erg = l.map((s, i) => ({ ...s, ...texte[i] })).filter((t) => t.text && t.sicher > 0.5);
  return { stellen: erg, w: c.width, h: c.height, grad };
}
let kette = Promise.resolve();
onmessage = (e) => { const { nr, blob, zeile, breite, sanft } = e.data; kette = kette.then(async () => {
  if (zeile) { try { postMessage({ nr, erg: await zeileLesen(await laden(() => {}, true), new ort.Tensor("float32", zeile, [1, 3, 48, breite])) }); } catch (f) { postMessage({ nr, fehler: String(f && f.message || f) }); } return; }
  try { let vor = 0; const erg = await lesen(blob, (was, a) => { const t = Date.now(); if (a === 0 || a === 1 || t - vor > 150) { vor = t; postMessage({ nr, was, a }); } }, sanft); postMessage({ nr, erg }); }
  catch (f) { postMessage({ nr, fehler: String(f && f.message || f) }); } }); };
