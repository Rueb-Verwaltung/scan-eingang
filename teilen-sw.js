// Teilen-Menü (Web Share Target): geteilte Dateien im Cache „scan-geteilt“ ablegen,
// die App lädt sie nach der Anmeldung in den Scan-Eingang hoch. Wird auch vom Service Worker der Startseite genutzt.
const TEILEN = {
  passt(req) { return req.method === "POST" && new URL(req.url).pathname.endsWith("/scan-eingang/teilen"); },
  async annehmen(req) {
    const ziel = new URL("./#geteilt", new URL(req.url).href.replace(/teilen$/, "")).href;
    try {
      const form = await req.formData();
      const c = await caches.open("scan-geteilt");
      let i = 0;
      for (const f of form.getAll("dateien")) {
        if (!(f instanceof File) || !f.size) continue;
        await c.put(new Request(`/scan-geteilt/${Date.now()}-${i++}`), new Response(f, { headers: { "Content-Type": f.type || "application/octet-stream", "X-Name": encodeURIComponent(f.name || "geteilt") } }));
      }
    } catch (e) { /* nichts geteilt */ }
    return Response.redirect(ziel, 303);
  },
};
