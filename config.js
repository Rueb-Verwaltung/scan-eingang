// Einstellungen für die Anmeldung bei Microsoft.
// Genutzt wird dieselbe App-Registrierung wie bei Real Cash. Dort muss zusätzlich
// die Umleitungs-URI dieser App eingetragen sein (siehe README.md).
window.SCAN_CONFIG = {
  clientId: "d6c8954f-e242-407e-a7d3-45919bc259c7",
  tenantId: "6340eda6-50c9-41ee-97fc-6651dae5e2a6",
  // Ordner im OneDrive (relativ zu „Dokumente“)
  eingang: "Scans",                                      // hier legt der ScanSnap ab
  offen: "Scans/_Offen",                                 // nur noch gelesen (alt); To-Dos bleiben im Scan-Ordner
  kalenderEingang: "Kalender App/Eingang",               // Aufgaben aus Büro und Post: Vorschlag „sofort“, der Kalender übernimmt ihn
  kalenderAnhaenge: "Kalender App/Anhänge",              // E-Mails (.eml), die an einer Aufgabe hängen und sonst nirgends abgelegt sind
  kalenderDatei: "Kalender App/kalender-daten.json",     // nur gelesen: Bereiche und Farben
  daten: "Scans/_Scan-Eingang",
  steuer: "Steuer App",                                  // Steuerakte je Jahr: <Jahr>/steuerakte.json (Claude), antworten.json (App)                          // Vorschläge von Claude und Status der App
  eurOrdner: "Rüb/Business/Buchhaltung",                 // EÜR je Jahr: „<Jahr> Business Buchhaltung.xlsx“ (führend, App liest und trägt ein)
  outlookOrdner: "Scan-Eingang",
  outlookKategorie: "Scan-Eingang",                      // Merker an übernommenen E-Mails im Posteingang                         // Outlook-Ordner, aus dem die App E-Mails abholt
};
