# Scan-Eingang

Web-App für das Handy: Gescannte Dokumente prüfen, To-Dos abarbeiten und nach Bestätigung im OneDrive ablegen.

- **Eingang:** neue Scans aus `OneDrive/Scans` mit Vorschlag für Dateiname, Ordner und To-Do
- **Zwei Orte:** optional zusätzlich eine Kopie in einem zweiten Ordner (z. B. Belege + Steuern)
- **EÜR (C105):** liegt der Zielordner unter „Business“, lässt sich der Beleg im selben Fenster in die EÜR-Excel buchen (`euer.js`, Datei je Jahr in `eurOrdner`). Gerechnet wird nur in Excel. Test: `tests/euer-c105-test.js` im Repo der Startseite.
- **Verträge (C102):** `vertraege.js` liest und ändert die Vertrags-Excel („Verträge ….xlsx“ im Ordner „Mitgliedschaften“, führend). Vertragsdateien öffnen sich im OneDrive (Spalte „Ablage“). Kündigungsfristen gehen 60 Tage vorher an die Startseite. **Kündigung (C242):** Knopf im geöffneten Vertrag, Enddatum steht als „Gekündigt zum …“ im Hinweis, Pflichtfrage zu Real Cash. Tests: `tests/vertraege-c102-test.js`, `tests/kuendigung-c242-test.js` im Repo der Startseite.
- **To-Dos:** Dokumente mit offener Aufgabe, nach Frist sortiert; nach „Erledigt“ ein Ablagevorschlag
- **Mehr:** Testmodus, Protokoll, Darstellung, Konto

## Wer macht was

| Teil | Wer |
|---|---|
| Scannen nach `OneDrive/Rüb-Verwaltung App/Büro/Scans` (vor dem Umzug: `OneDrive/Scans`), durchsuchbares PDF | ScanSnap |
| Lesen und Vorschlag (`Scans/_Scan-Eingang/vorschlaege.json`) | Claude über das bestehende Abo, siehe `CLAUDE-ANLEITUNG.md` |
| Prüfen, bestätigen, umbenennen, verschieben (`status.json`) | diese App |

Nichts wird ohne Bestätigung verschoben. Im **Testmodus** (Standard) wird gar nichts verschoben.
Korrekturen an Vorschlägen landen im Protokoll; Claude berücksichtigt sie beim nächsten Durchlauf.

## Datenschutz

Dieses Repository enthält **nur Programmcode, keine Dokumente oder Daten**.
Die App spricht nach der Microsoft-Anmeldung direkt mit dem eigenen OneDrive (Microsoft Graph).

## Einrichtung (einmalig)

1. **Umleitungs-URI ergänzen** – <https://entra.microsoft.com> → App-Registrierungen → *Real Cash* →
   Authentifizierung → Single-Page-Anwendung → URI hinzufügen: `https://rueb-verwaltung.github.io/scan-eingang/`
2. **GitHub Pages** – Repository → Settings → Pages → *Deploy from a branch* → `main` / `/ (root)`
3. **ScanSnap Home** – Profil: Speicherort `OneDrive\Rüb-Verwaltung App\Büro\Scans` (vor dem Ordnerumzug `OneDrive\Scans`), Dateiformat PDF, „durchsuchbares PDF“, Sprache Deutsch
4. **Auf dem Handy** – Seite öffnen → Teilen → **Zum Home-Bildschirm**

## Aufbau

| Datei | Inhalt |
|---|---|
| `config.js` | Anmeldung, Ordnerpfade |
| `speicher.js` | Anmeldung, OneDrive-Zugriff, Status speichern |
| `app.js`, `app.css` | Oberfläche (Gestaltung wie Real Cash) |
| `CLAUDE-ANLEITUNG.md` | Regeln für Claude: Namensmuster, Ordner, To-Do-Erkennung, Dateiformat |

## Scanner mit Handykamera (C133, C108)

Eingang → „Dokument scannen“. Alles läuft auf dem Gerät und nur im Arbeitsspeicher: nichts in der Galerie, nichts im Gerätespeicher, nichts im OneDrive, bevor ein Knopf gedrückt ist. **„In den Scan-Ordner“** (C240) legt PDF und Originalfotos ohne weitere Fragen in den Scan-Ordner. Mehr macht der Scanner nicht; Ablegen, E-Mail oder Aufgabe folgen aus der Liste unter „Aktion“. Den erkannten Text eines Scans im Scan-Ordner merkt sich das Gerät wie bei jedem ScanSnap-Dokument, damit er nicht zweimal gelesen wird. Wird die App vorher beendet, ist der Scan weg.

| Datei | Inhalt |
|---|---|
| `scan-live.js` | Oberfläche: Live-Rahmen, Aufnahme nur per Knopf, Serie, Seitenübersicht, Ecken anpassen |
| `scan-rechnen.js` | Rechenteil: Blatt finden (Kantenlinien und Papierfläche), Seitenverhältnis, gebogene Kanten glätten, jede Textzeile einzeln gerade ziehen |
| `scan-seite.js` | ein Foto → eine fertige Seite |
| `scan-werker.js` | dasselbe im Hintergrund-Prozess, damit die Kamera flüssig bleibt |
| `kamera.js` | Darstellung Farbe / S/W (jeder neue Scan beginnt mit Farbe: Papier weiß, Schrift satt, Farben bleiben), Retusche (Finger am Rand, DIN-Lochung, Knicke; im Zweifel bleibt alles stehen), Texterkennung, PDF |

Das PDF enthält nur die aufbereiteten Seiten mit Textebene. Die Originalfotos liegen unverändert im Unterordner „Original“ des bestätigten Ordners, mit demselben Namen wie das PDF („Name.jpg“, bei mehreren „Name - Foto 1.jpg“). Ging der Scan erst in den Eingang, ziehen die Fotos beim Ablegen mit um. Aufbereitet werden nur Form, Helligkeit und Farbe; Zeichen werden nie ergänzt. Ist ein Blatt nicht sicher erkannt, steht „Kanten prüfen“ an der Seite. Aufgenommen wird nur per Knopf, nie automatisch.
Ohne Kamerafreigabe öffnet der Auslöser ersatzweise die Kamera-App; ob diese das Foto selbst speichert, bestimmt das Handy.
Tests im Repo der Startseite: `tests/scanner-test.js` (ganzer Ablauf), `tests/scanner-szenen.js` (Testfotos mit bekannter Lösung).

## Verbund (ab 1.5, Datei `verbund.js`)

Schreibt `Rüb Cockpit/scan-eingang.json` für die Tagesansicht der Rüb-Startseite: neue Scans, To-Dos mit Frist (überfällig und die nächsten 14 Tage), To-Dos ohne Frist als Sammelhinweis. Geschrieben wird nur bei Änderungen oder an einem neuen Tag. Ohne `verbund.js` läuft die App unverändert.

## Datenerhalt ab Go-Live

Code-Änderungen dürfen Inhalte (Aufgaben, Termine, Listen, Status) nie verändern oder verlieren. Berechnungen und Anzeige dürfen jederzeit korrigiert werden, weil abgeleitete Werte nicht gespeichert werden.

1. **Nur ergänzen:** Felder werden hinzugefügt, nie umbenannt oder gelöscht. Beim Bearbeiten werden Einträge mit `Object.assign` geändert, nicht neu aufgebaut, damit unbekannte Felder erhalten bleiben.
2. **Datenformat:** `DATENFORMAT` in `speicher.js` zählt nur hoch, wenn sich der Aufbau ändert. Findet eine ältere App eine neuere Datei, speichert sie nicht und bittet um Neuladen.
3. **Tagessicherung:** Vor dem ersten Speichern einer Sitzung wird der bisherige Stand nach `<Datenordner>/Sicherung/<Name>-JJJJ-MM-TT.json` kopiert (Real Cash: neben die Datendatei).
4. **Test vor jedem Push:** `tests/datenerhalt-test.js` im Repo der Startseite (Kalender und Familie: Zusatzfelder bleiben, Sicherung entsteht, neuere Datei wird nicht überschrieben).

## Speicherort im OneDrive

Alle App-Ordner liegen unter „Rüb-Verwaltung App“ (Unterordner Startseite, Kalender, Familie, Real Cash, Büro, Büro/Scans = Zielordner des ScanSnap, Büro/Steuer, KI-Gedächtnis). Der Code nennt weiter die alten Pfade (z. B. „Kalender App/…“); `/ordner.js` lenkt sie um, sobald der neue Ordner existiert. Jeder Ordner wird einzeln geprüft, angelegt oder verschoben wird nichts. Test: `tests/ordner-test.js` im Repo der Startseite.

## Regeln und Handlungsempfehlung (ab 2.3)

- Für Scans von **bekannten Absendern** schlägt die App sofort Ordner und Dateinamen vor – ohne Claude, ohne Verbrauch. Gelernt wird aus euren bisherigen Ablagen (Protokoll in `status.json`, gemerkte E-Mail-Absender aus der Post).
- Gelesen wird die Textebene des durchsuchbaren PDFs (pdf.js, `vendor/pdfjs`, Apache-2.0) bzw. der Kopf einer `.eml`. ScanSnap muss „durchsuchbares PDF“ erzeugen.
- Jeder Vorschlag zeigt oben eine **Handlungsempfehlung** („Was tun, bis wann, wohin danach“). Es wird nichts verschoben, bevor ihr im Prüfen-Blatt bestätigt.
- Regeln erkennen keine Fristen. Claude liest stündlich von 7 bis 22 Uhr (jeweils :07) neue Scans, prüft Fristen und ersetzt den Regelvorschlag.

## Post-Ansicht (ab 2.2)

Posteingang mit Initialen-Kreis je Absender, Tagesgruppen (Heute, Gestern, Diese Woche, Dieser Monat, Älter), Suche nach Absender/Betreff und Filter Alle/Ungelesen/Mit Anhang (filtert ohne Neuladen). Ungelesene: fett und roter Ring. Geöffnete E-Mail: Absenderkopf, vier Aktionskacheln (In OneDrive ablegen, Archivieren, Als Aufgabe, Zu den Scans), Text, Anhänge, darunter „In Outlook öffnen“ und „Löschen“ abgesetzt, dann Antworten.

## E-Mails im OneDrive ablegen und löschen (ab 2.1)

In „Post“ hat jede E-Mail zusätzlich **In OneDrive ablegen** und **Löschen**.

- **Ablegen:** Ordner wird vorgeschlagen (zuletzt für diesen Absender, sonst für seine Domain, sonst ein bekannter Ordner, dessen Name in Absender oder Betreff vorkommt) und muss **immer bestätigt** werden: Der Knopf nennt den Ordner, vorher wird geprüft, ob er existiert; fehlt er, wird nur nach Rückfrage angelegt. Abgelegt werden die E-Mail als `JJJJ-MM-TT Betreff.eml` und/oder die Anhänge einzeln (`JJJJ-MM-TT Name`), vorhandene Dateien werden nie überschrieben. Optional (Standard: an) danach in Outlook archivieren. Der Ordner wird in `status.json` unter `mailOrdner` (Adresse und `@domain`) gemerkt und gilt auf allen Geräten; die Ablage steht im Protokoll (`mail: true`).
- **Löschen:** nach Rückfrage in „Gelöschte Elemente“ (in Outlook wiederherstellbar).

## iPhone-Feinschliff (2.4, C57)
- Am Handy heißt das Hochlade-Feld „Datei hinzufügen“ statt „hierher ziehen“.
- Eingang und Mehr zeigen, wann Claude zuletzt nachgesehen hat. Die Angabe stammt aus `scan-laeufe.json`, die die App nur liest. Ruht die Automatik länger als zwei Tage, steht das dort.
- Die leere To-Do-Liste erklärt, wie To-Dos entstehen.
- Die Anleitung „E-Mails von Hand übernehmen“ ist eingeklappt.

## Gemeinsame Ansicht „Eingang“ (C147)
- Ein Menüpunkt „Post“ (C149) mit Eingang, Entwürfe, Gesendet; `#eingang` bleibt als Adresse gültig. „Eingang“ zeigt Mails (Outlook-Posteingang) und Scans (OneDrive) in einer Liste nach Zeit, mit Filter Alle/Mails/Scans und Suche.
- Unter dem Symbol steht die Kategorie: „Mail“ (Outlook-Posteingang) oder „Scan“ (alles aus dem Scan-Ordner). Scans tragen ein schwarzes Dokumentsymbol. Beides steht nicht im Dateinamen.
- Scan öffnen › „Per E-Mail antworten“: Adresse aus dem Dokument als Vorschlag, Datei als Anhang, danach „Vor dem Senden“ (Aufgabe, Ablage).
- Mails und Scans öffnen sich im Vollbild wie in Outlook (`nachricht.js`, `anzeige.js`, C163/C165): Name oben, ganzes Dokument scrollbar, unten Papierkorb und „Aktion“. Office-Dateien wandelt OneDrive in PDF um, unbekannte Bildformate liefert es als Bild; sonst Link zu OneDrive. Im Ablagefenster bleibt die Vorschau der ersten Seite (C148). Anhänge in Mails stehen als Symbole und öffnen sich ebenso im Vollbild.

## Ordnerbaum und verschobene Ordner (C146, `ordnerbaum.js`)
- Unter jedem Ordnerfeld steht die echte OneDrive-Struktur als Baum, sofort offen (beim zweiten Ordner auf Knopfdruck). Name antippen wählt und klappt auf, der Pfeil klappt nur.
- Gemerkte Ordner werden über ihre OneDrive-Kennung verfolgt: `status.json` › `ordnerIds` (Pfad klein → Kennung, nur ergänzt). Gibt es den gemerkten Pfad noch, gilt er; fehlt er, sucht die App den Ordner über die Kennung. Abgleich höchstens alle 10 Minuten, nur lesend.
- Wird ein Ordner verschoben, während ein Fenster offen ist, kommt der neue Ort ins Feld und muss noch einmal bestätigt werden.

## Dateiname vor dem Senden bestätigen (C158)
- Wird eine gesendete E-Mail abgelegt, zeigt „Vor dem Senden“ neben dem Ordner auch den Dateinamen (Vorschlag: Datum + Betreff). Ohne Haken „Dateiname geprüft und richtig“ oder eigene Änderung wird nicht gesendet. Gilt für Antworten, Entwürfe und „Per E-Mail antworten“.

## Vorhandene Dateien im gewählten Ordner (C160)
- Unter dem Ordnerbaum stehen die Dateien des gewählten Ordners, neueste zuerst (höchstens 100), nur lesend. Antippen übernimmt den Namen als Vorlage ins Namensfeld; Datum und Endung des eigenen Dokuments bleiben. Beim Senden muss der übernommene Name noch bestätigt werden (C158).

## Datum in den Listen (C159)
- Eingang, Entwürfe und Gesendet zeigen immer Wochentag und Datum („Mo 21.12.“), heute zusätzlich die Uhrzeit, ab etwa zehn Monaten mit Jahr.

## Entwürfe bearbeiten (C153, `entwurf.js`)
- Liste mit Suche, Filter „Mit Anhang“ und Dateinamen. Im Entwurf: An, Cc, Betreff, Text, Anhänge ansehen, anfügen (Gerät oder Scan) und entfernen, löschen, senden.
- Schließen speichert Änderungen in den Outlook-Entwurf, wie in Outlook. Es werden nur geänderte Felder geschrieben. Der zitierte Verlauf bleibt im Original; formatierter Text ist bis zur Bestätigung gesperrt.

## Aus der Bearbeitung lernen (C155, `lernen.js`)
Ohne KI. Je Absender und Art (Beleg, Mahnung, Sonstiges) merkt sich die App in `status.json › gewohnheiten` die letzten fünf Bearbeitungen und zeigt daraus einen Vorschlag als Knopf an der E-Mail: ablegen, Aufgabe, weiterleiten, archivieren, löschen. Archivieren und Löschen erst nach zwei gleichen Bearbeitungen in Folge. Bei Belegen neuer Anbieter wird im OneDrive der neueste Beleg desselben Anbieters gesucht (nur lesend) und dessen Ordner und Namensformat vorgeschlagen. Ablegen, Löschen und Weiterleiten werden immer bestätigt. Abschalten je Absender unter Mehr › Gelernte Vorschläge.

## Aus Umbenennungen lernen (C260, `bestand.js`, `regeln.js`, `lernen.js`)
Ohne KI, für Scans und Mail-Belege. Aus dem bestätigten Dateinamen bleibt das Thema. Der Betrag wird neu eingesetzt, wenn er sicher gelesen ist, sonst weggelassen (mit Hinweis). Rechnungsnummern, Datum und Monat fallen weg, lange Nummern bleiben nur, wenn sie auch im neuen Schreiben stehen; eine Jahreszahl wandert mit. Je Absender merkt sich die App bis zu acht Namen und wählt nach den Wörtern im Text; passt keiner, gilt der letzte, als unsicher gekennzeichnet. Passte der Vorschlag zum Text und wurde trotzdem umbenannt, ersetzt der neue Name den alten (`protokoll › berichtigt`). Scans mit Aufgabe lehren ebenfalls. Gespeichert wird zusätzlich nur `berichtigt` und `gewohnheiten › vorlagen`.

## Bestehende Aufgabe ergänzen (C204, `ergaenzen.js`)
Überall, wo eine Aufgabe entsteht (Scan, Mail, Nachhaken, vor dem Senden), gibt es den Umschalter „Neue Aufgabe / Bestehende ergänzen“, Vorgabe ist „Neue Aufgabe“. Die offenen Aufgaben werden nur gelesen; geschrieben wird eine Datei `rueb-ergaenzung` in den Eingang des Kalenders, der sie beim nächsten Öffnen anwendet. Beim Nachhaken und Senden ist die gewählte Frist das neue Datum. Einzelheiten im README des Kalenders.

## Je Teil eine Angabe (C241, ersetzt C161)
Im Fenster „Ablegen / Archivieren“ verlangt die App für die E-Mail und jeden Anhang eine Angabe: „Ablegen“ oder „Nicht ablegen“. Nichts ist vorgewählt, ein gelernter Vorschlag steht nur als Hinweis dabei; ohne alle Angaben passiert nichts. Bei „Ablegen“ öffnen sich direkt beim Teil Dateiname und Ordnerstruktur, vorbelegt mit dem Vorschlag oder dem zuletzt von Hand gewählten Ordner. Den gemeinsamen Ordner, „Anderer Ordner“ und die Leiste über dem OK-Knopf (C161) gibt es nicht mehr. Über „Als Aufgabe“ steht „Nicht ablegen“ schon fest, weil es dort um die Aufgabe geht. Für den Absender gemerkt wird der häufigste Ordner, bei Gleichstand der des Anhangs.

## Gegenprobe nach dem Buchen (C162)
Nach dem Schreiben liest die App die EÜR-Tabelle bis zu dreimal zurück und erkennt die Zeile am Inhalt. Steht sie da, gilt sie als eingetragen, auch wenn Microsoft einen Fehler gemeldet hat. „Bitte nachtragen“ erscheint nur, wenn die Zeile nachweislich fehlt. Ist die Excel nicht lesbar, sagt die Meldung das und warnt vor dem doppelten Eintragen.
