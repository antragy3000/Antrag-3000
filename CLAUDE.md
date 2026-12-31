# Antrag 3000 – Projektgedächtnis

## Was diese Anwendung ist
Desktop-Anwendung (Tauri) für freischaffende Künstler:innen und kleine Teams
(1–5 Personen) zur Recherche, Verwaltung und Vorbereitung von
Fördermittel-Anträgen für Kunst-/Kulturprojekte (DACH-Region plus dort
nutzbare internationale Förderungen).

## Unverhandelbare Grundprinzipien
1. DATENSOUVERÄNITÄT: Sensible Daten (Name, Adresse, IBAN, Budget,
   Kostenfinanzplan, Steuerangaben, Projektbeschriebe) werden AUSSCHLIESSLICH
   lokal gespeichert, verschlüsselt mit einem Nutzerpasswort. Sie verlassen
   das Gerät NIE über eine Netzwerkverbindung. Kein Feature darf das aufweichen.
2. ZWEI DATENEBENEN, strikt getrennt:
   - Lokale Ebene (sensibel): verschlüsselte lokale Datenbank.
   - Sync-Ebene (unkritisch): Förder-Datenbank, Merklisten, Status-Anzeigen,
     Deadlines/Kalender. Liegt auf einer Synology NAS, Zugriff über
     HTTPS + mTLS (Client-Zertifikat).
3. Verlorenes lokales Passwort = Daten per Design nicht wiederherstellbar.
   Dafür existiert eine "Neu aufsetzen"-Funktion (lokale DB zurücksetzen
   und neu eingeben).
4. AUSNAHME NUR FÜR DISPO 3000 – „Stufe 2, team-verschlüsselt“ (vom Nutzer
   freigegeben am 29.11.2026): Dispo kennt drei Stufen statt zwei. Stufe 2
   (Kontakte, Abwesenheitsgründe, Termin-Entwürfe, Dispoplan-Versionen und
   Kommentare, Abendberichte …) darf auf den Server, aber AUSSCHLIESSLICH als
   Ende-zu-Ende-verschlüsselter Block (Team-Schlüssel, AES-256-GCM, nur die
   Planungsrechner haben ihn; der Server sieht nur Zeichensalat). Die Stufe
   jedes Feldes steht fest im Code (Positivliste, neue Felder sind Stufe 1),
   ein Wächter-Test prüft bei jedem Bau, dass nichts aus Stufe 1/2 im Klartext
   gesendet wird. Stufe 1 (Honorare, Gagen, Verträge, Bankdaten, interne
   Notizen, Probenberichte) verlässt das Gerät weiterhin NIE. Diese Ausnahme
   gilt nicht für Antrag 3000 oder Papierkram 3000.
   Ergänzung „Briefkasten“ (vom Nutzer freigegeben am 30.11.2026): Ein
   Abendbericht, den die Abendspielleitung über ihren Web-Link schreibt,
   darf statt mit dem Team-Schlüssel mit dem BRIEFKASTEN-Schlüssel des Plans
   verschlüsselt sein – im Browser des Handys, mit dem Standardverfahren
   HPKE (RFC 9180). Der Link trägt nur den öffentlichen Teil; den privaten
   Teil hat nur der Planungsrechner (Stufe 1, verlässt das Gerät nie; geändert
   am 06.12.2026, siehe „Mitwirkende fürs ganze Team“). Der
   Server speichert nur Zeichensalat, sieht aber Abend, Person, Zeitpunkt und
   Größe. Nie der Team-Schlüssel im Link, nie etwas davon im Kalender-Abo.
   Ergänzung „Gemeinsam planen“ (vom Nutzer freigegeben am 04.12.2026):
   Serien, Zeiträume und Arbeitszeit-Regeln sind Stufe 2 (die interne Notiz
   einer Serien-Vorlage bleibt Stufe 1, wie die Notiz am Termin).
   Ergänzung „Zusagen einholen“ (vom Nutzer freigegeben am 05.12.2026):
   Holt die Disposition für einen Termin-Entwurf Zusagen ein, wird von DIESEM
   Entwurf eine feste Liste Stufe 3 (Klartext auf dem Server): Kennung,
   Datum, Uhrzeit, Art, Raum, Produktion, Titel, Hinweis für Mitwirkende,
   Frist, gefragte Personen, Ansprechperson (nur Kennungen) – dazu die
   Antworten „komme / kann nicht“. Der Vorschlag erscheint bei den Gefragten
   auch als „vorläufig“ im Kalender-Abo. Die interne Notiz und alle übrigen
   Entwürfe bleiben, wie sie sind (Stufe 1 bzw. 2). Kein Freitext vom Handy.
   Ergänzung „Push-Adresse je Link“ (vom Nutzer freigegeben am 07.12.2026):
   Schaltet eine Mitwirkende auf ihrer Handy-Seite Meldungen ein, speichert
   der Server je Link ihre Push-Adresse (beim Push-Dienst von Google, Apple,
   Mozilla oder Microsoft) und die zwei öffentlichen Schlüssel ihres Handys –
   Stufe 3, nie den Link selbst. Die Meldung geht Ende-zu-Ende verschlüsselt
   (RFC 8291) über den Push-Dienst und nennt nur die ART („Neuer Termin“,
   „Neue Anfrage“ …), nie Titel, Datum, Ort oder Namen. Der Push-Dienst sieht,
   dass das Gerät eine Meldung vom Server bekommt. Die Adresse wird gelöscht
   beim Ausschalten, Link sperren/ablaufen, Person aus dem Plan, Plan
   zurückziehen und wenn der Push-Dienst sie nicht mehr kennt.
   Ergänzung „Raumbuchung“ (vom Nutzer freigegeben am 13.12.2026):
   Mitwirkende können über ihren Web-Link Räume buchen, die die Disposition
   als buchbar freigegeben hat. Stufe 3 (Klartext auf dem Server) sind je Raum
   die Art (Bühne/Saal, Proberaum, Besprechungsraum) und das Häkchen
   „buchbar“; je Buchung: Kennung, Raum, Datum, Uhrzeit, Person (nur
   Kennungen), Anlass aus fester Liste, Zeitpunkt, Zustand; je laufender oder
   kommender Raumsperre eines buchbaren Raums: Kennung, Raum und Zeitraum. Der
   Grund einer Raumsperre und die Sperren aller übrigen Räume sind Stufe 2.
   Andere Mitwirkende mit gültigem Link sehen bei einer Buchung Raum, Uhrzeit
   und den Rufnamen, nie den Anlass; bei festen Terminen, laufenden
   Terminvorschlägen und Sperren in diesen Räumen nur „belegt“ mit Uhrzeit.
   Vor dem Buchen steht auf der Seite, dass andere den Rufnamen sehen. Die
   eigene Buchung steht im Kalender-Abo der Person (ohne Anlass). Entwürfe
   bleiben Stufe 2. Kein Freitext vom Handy.
   Ergänzung „Mitwirkende fürs ganze Team“ (vom Nutzer freigegeben am
   06.12.2026): Die Links für Mitwirkende samt ihren Schlüsseln, die
   Verfügbarkeits-Anfragen, die Terminvorschläge, der Eingang der
   Abendberichte vom Handy und der private Teil des Briefkastens (auch alle
   früheren) sind Stufe 2: Sie verlassen das Gerät nur team-verschlüsselt,
   damit jeder Planungsrechner damit arbeiten kann. Den privaten Teil des
   Briefkastens haben damit alle Planungsrechner des Teams, nicht mehr nur
   einer. Lokal (Stufe 1) bleiben nur Merker wie „beim Server gemeldet“ und
   die abgeholten Antworten. Nie der Team-Schlüssel im Link, nie etwas davon
   im Kalender-Abo. „Plan zurückziehen“ bleibt beim Gründer-Rechner.
   Ergänzung „Probeplan“ (vom Nutzer freigegeben am 11.12.2026, „ganze Probe“
   ergänzt am 13.12.2026): Der Ablauf einer Probe (Blöcke mit Zeit, Szenen,
   Inhalt, Beteiligten, Hinweis für Mitwirkende; dazu, wer die ganze Probe da
   ist) und die Szenen-Liste einer Produktion (Name, Seiten, Dauer, Rollen)
   sind Stufe 2. Ist die Probe fest und ihr Ablauf freigegeben, wird davon
   eine feste Liste Stufe 3 (Klartext auf dem Server): je Block Kennung, Art
   (Block/Pause), Uhrzeit von–bis, Szenen (Kennung und Name), Inhalt, Hinweis
   für Mitwirkende, beteiligte Personen (nur Kennungen); dazu die Personen,
   die die ganze Probe da sind (nur Kennungen). Die interne Notiz eines Blocks
   bleibt Stufe 1. Jede Person sieht auf dem Handy und im Kalender-Abo nur
   ihre EIGENEN Blöcke und ihre Abrufzeit, nie die Blöcke oder Namen anderer.
   Ergänzung „Pläne verschicken“ (vom Nutzer freigegeben am 18.12.2026): Zwei
   Listen sind Stufe 2, verlassen das Gerät also nur team-verschlüsselt: (a)
   „Zuletzt verschickt“ – je Mail: welcher Plan (Art, Tag, Woche oder
   Zeitraum, gewählte Häkchen, bei Mappe und Probeplan Kennung von Gastspiel
   bzw. Produktion, beim Spielplan die Kennungen abgewählter Produktionen),
   ein Fingerabdruck des Blatts, Empfänger und Gruppen nur als Kennungen, bei
   Leuten von außerhalb nur Gruppe und Anzahl, bei der Mappe nur „ging auch an
   den Gastgeber“ ja/nein, Mail-Weg, wann vorbereitet und verschickt, und der
   Name des Planungsrechners. (b) Personengruppen für den Versand – Name,
   Personen (nur Kennungen), Verteileradresse, „nur für den Spielplan“ und
   Leute von außerhalb mit Name und Mailadresse (z. B. Presse). Betreff und
   Mail-Text speichert Dispo nicht. Nichts davon wird Stufe 3, nichts steht im
   Web-Link oder Kalender-Abo. Gruppen mit Leuten von außerhalb gibt es auf
   jedem Planungsrechner nur beim öffentlichen Spielplan. Dispo verschickt
   selbst keine Mail; der Entwurf geht nur an das Mail-Programm auf dem
   eigenen Computer. Interne Übersichten (Honorare, Gagen, Zuschauerzahlen)
   haben nie einen Versand-Weg.
5. EIN KONTO FÜR ALLE PROGRAMME (vom Nutzer freigegeben am 20.12.2026): Sind
   zwei Programme auf demselben Computer gekoppelt und mit dem Team-Server
   verbunden, gehören sie zum selben Konto. Dispo 3000 ist dabei das zentrale
   Programm: Sein Team bestimmt Namen und Gründer des Kontos. Der Server weiß
   dazu: Konto (Kennung, Name), Computer (Name), welche Programme dort
   verbunden sind und wer das Team gegründet hat. Jedes Programm hat einen
   eigenen Ausweis und sieht nur seine eigenen Daten. Verbinden und
   Zusammenlegen geschehen nur nach einem Klick; ein Programm dazuholen darf
   sofort nur, wer das Team gegründet hat, andere brauchen dessen Zustimmung.
   Passwörter, Team-Schlüssel und Ausweise wandern nie von Programm zu
   Programm; jedes Programm behält sein eigenes Passwort. Papierkram 3000 hat
   kein Konto und keine Verbindung ins Netz.
6. AUSNAHME FÜR BRAINSTORM 3000 – „geteilte Projekte“ (vom Nutzer freigegeben
   am 21.12.2026): Jedes Projekt ist zunächst Stufe 1 und verlässt das Gerät
   nie. Teilt der Nutzer ein Projekt ausdrücklich, dürfen dessen Blätter,
   Bilder, Titel sowie Personen und Räume des Projekts (Rufnamen, Aufgaben,
   Tage ohne Angabe von Gründen, an denen jemand nicht da ist) auf den
   Team-Server, aber AUSSCHLIESSLICH Ende-zu-Ende-verschlüsselt (AES-256-GCM)
   mit einem Schlüssel nur für dieses Projekt, den nur die Brainstorm-Rechner
   haben, mit denen das Projekt geteilt ist (je nach Einstellung des Projekts
   das ganze Team oder nur einzeln Eingeladene). Der Server sieht nur
   Kennungen, welches Gerät wann wie viel schickt, nie Inhalte. Es gibt keine
   Stufe 3: nichts im Klartext, kein Kalender-Abo, kein Web-Link außer dem
   Zusammenarbeits-Link für Gäste (siehe Ergänzung). Passwort, Schlüssel und Einstellungen bleiben
   Stufe 1. Ein Wächter-Test prüft bei jedem Bau, dass nichts im Klartext
   gesendet wird. „Teilen beenden“ löscht das Projekt auf dem Server; wer es
   einmal hatte, kann eine Kopie behalten. Die Übergabe an Dispo 3000 läuft
   nur über das verschlüsselte Postfach auf demselben Computer.
   Ergänzung „Zusammenarbeits-Link“ (vom Nutzer freigegeben am 26.12.2026):
   Für ein geteiltes Projekt kann der Nutzer Links für Gäste ohne Programm
   anlegen, die im Browser mitarbeiten. Gäste sehen nur die Blätter samt
   Bildern, die er dafür ankreuzt, und bei einem Zeitplan die Rufnamen, nie
   Aufgaben oder Abwesenheiten. Diese Auswahl liegt in einem eigenen
   Gastraum auf dem Team-Server, Ende-zu-Ende-verschlüsselt (AES-256-GCM)
   mit Schlüsseln nur für diesen Gastraum und seine Bilder. Der Schlüssel
   steht im Link hinter dem „#“ und geht nie an den Server; Projekt- und
   Team-Schlüssel stehen nie im Link. Zu jedem Link gehört ein Code, den der
   Nutzer getrennt weitergibt; ohne ihn öffnet sich der Gastraum nicht. Der
   Server speichert davon nur einen Prüfwert, zählt Fehlversuche und sperrt
   den Link nach zehn. Der Server kennt je Link: Kennung, Fingerabdruck,
   Recht (ansehen oder bearbeiten), Ablauf, gesperrt ja/nein und zuletzt
   benutzt; dazu, wer wann wie viel schickt, bei „live“ auch, wer
   gleichzeitig verbunden ist, und kurzzeitig die Internet-Adresse als
   Schutz vor Missbrauch. Nie Inhalte oder Namen. Jeder Link läuft ab und
   lässt sich sofort sperren. Der Server löscht den Gastraum, sobald kein
   gültiger Link übrig ist, und bei „Teilen beenden“. Die Gast-Seite lädt
   nichts von fremden Servern.
   Ergänzung „Teilen ohne Einladung“: Dispo 3000 berechnet aus seinem
   Team-Schlüssel einen eigenen Schlüssel für Brainstorm und übergibt ihn
   nur über das verschlüsselte Postfach auf demselben Computer (Ausnahme zu
   Grundprinzip 5). Der Team-Schlüssel selbst wandert nie, und aus dem
   berechneten lässt er sich nicht zurückrechnen. Mit dem berechneten
   Schlüssel ist verschlossen, was mit „allen im Team“ geteilt ist, auch für
   später Dazukommende, und die Liste der Brainstorm-Rechner (Name,
   öffentlicher Schlüssel). Jeder Brainstorm-Rechner hat dazu ein eigenes
   Schlüsselpaar; der private Teil ist Stufe 1. Bei „bestimmten Geräten“
   wird der Projektschlüssel für jeden gewählten Rechner einzeln
   verschlossen (HPKE, RFC 9180, mit Absendernachweis). Der Server sieht
   weder Schlüssel noch die Auswahl. Wird ein Rechner herausgenommen,
   bekommt das Projekt einen neuen Schlüssel; was er schon hat, behält er.
   Grenzen: Jeder Planungsrechner des Teams könnte den berechneten Schlüssel
   selbst ausrechnen; der Server gibt geteilte Projekte aber nur an
   Brainstorm-Rechner des Teams heraus. Ein gesperrter Rechner bekommt vom
   Server nichts mehr, behält den berechneten Schlüssel aber. Gegen falsche
   Angaben aus dem eigenen Team schützt nur eine Warnung, wenn sich der
   Schlüssel eines bekannten Rechners ändert.

## Technik-Stack
- Desktop: Tauri 2.x. Frontend: HTML/CSS/JS (React oder Svelte, einfach halten).
- Rust-Backend so KLEIN wie möglich: nur Dateizugriff, Verschlüsselung,
  mTLS-HTTP-Client, Word-Erzeugung. Alle übrige Logik im JS-Frontend.
- Lokale Speicherung: SQLite, verschlüsselt (z. B. SQLCipher) ODER
  dateibasiert mit etablierter Krypto-Bibliothek (age/AES-GCM über
  Standard-Crates). Keine selbstgebaute Kryptografie.
- Sync-Server (Phase 2): kleiner Dienst im Docker-Container auf Synology NAS,
  REST-API, HTTPS + mTLS. Nutzerkonten-Struktur von Beginn an im Schema
  (MVP nutzt gemeinsames Team-Login, Architektur ist Abo-fähig vorbereitet).
- Word-Ausgabe: .docx-Erzeugung pro Förderung (Rust-Crate docx-rs oder
  Erzeugung über Template-Engine). Nutzer konvertieren selbst zu PDF.
- Ziel-OS: Windows zuerst, macOS/Linux später (Tauri ermöglicht alle drei).

## Arbeitsweise mit mir (dem Nutzer)
- Ich habe sehr geringes technisches Vorwissen. Erkläre bei jedem Rust-Code
  und jeder Architektur-Entscheidung das WARUM in einfacher Sprache.
- Kleine Schritte. Nach jedem Schritt sagen, wie ich das Ergebnis selbst
  testen kann.
- Nach jedem funktionierenden Zwischenstand: Git-Commit vorschlagen.
- Keine zusätzlichen Abhängigkeiten ohne kurze Begründung einführen.

## Barrierefreiheit (gilt für jede neue Oberfläche)
Die App muss auch mit Tastatur und Vorleseprogramm (Screenreader) bedienbar
sein. `npm run barrierefrei` prüft die Punkte 1–4 automatisch.
1. Jedes Dialog-Fenster nutzt `use:alsDialog` (src/lib/dialog.js) auf dem
   Fenster-Element im Schleier – nie eigenes Escape/Fokus/Schleier-Klick.
2. Jedes Eingabefeld hat eine Beschriftung: sichtbares `<label for=…>`,
   umschließendes `<label>` oder `aria-label`. Platzhalter allein reicht nicht.
3. Knöpfe nur mit Symbol (✕ ▲ ▼ …) bekommen ein `aria-label` (`title` allein
   reicht nicht).
4. Schrift mit mindestens 4,5 : 1 Kontrast: für Text `--text`, `--text-2`,
   `--text-muted` oder `--text-leise`; nie `--grau-3/4/5` (die sind für
   Linien/Flächen). Neue Farbtöne für Schrift vorher nachrechnen.
5. `svelte-check` darf keine neuen Barrierefreiheits-Warnungen (a11y_…)
   bekommen.

## Ordnerstruktur der Nutzdaten (vom Programm verwaltet)
[Programmordner]/[Organisation]/[Projektname]/[Förderungsname]/
- Pro Projekt: maschinenlesbare Antworten-Datei (Quelle der Wahrheit,
  JSON) + daraus erzeugte menschenlesbare Kopie (Markdown/Docx) mit
  Warnhinweis am Dateianfang. Rück-Sync menschlicher Änderungen nur über
  klar markierte Felder, nie über freies Einlesen von Fliesstext.

## Status-Ketten (fest, plus frei beschriftbarer "anderer Status")
- Antrag: in Bearbeitung / abgeschickt / Zusage erhalten / Absage erhalten /
  muss nachgebessert werden / anderer Status (frei beschriftbar)
- Checklisten-Punkt: noch nicht bearbeitet / muss angefragt werden /
  angefragt, warte auf Antwort / alle Infos zusammen / in Bearbeitung /
  abgeschlossen / anderer Status (frei beschriftbar)
- Nur aktueller Stand sichtbar, keine Historie (MVP).

## Matching-Logik
- Eingangs-Fragebogen (Multiple Choice) filtert die Förder-Datenbank.
- HARTE Kriterien (Nichterfüllung => unter "weitere Vorschläge" mit
  Hinweis, was nicht passt): Wohnsitz-Anforderung, Durchführungsort,
  Trägerschaft (inkl. studentisch ja/nein).
- WEICHE Kriterien (beeinflussen Rangfolge): Sparte, Projektart,
  Budgetgrösse, Zeitpunkt.
- Ausgabe: Rangliste passender Förderungen + Abschnitt "weitere Vorschläge".
- Hinweis anzeigen, wenn sich gemerkte Förderungen gegenseitig ausschliessen
  (Feld "unverträglich mit").

## Phasen (immer nur die aktuelle Phase bauen)
- Phase 0: Tauri-Toolchain + leeres lauffähiges Grundgerüst.
- Phase 1: Einzelplatz-MVP, komplett offline, ohne Sync.
- Phase 2: Sync-Ebene (NAS, HTTPS+mTLS, Team-Kalender/Status).
- Phase 3: Halb-automatische Förder-DB-Aktualisierung (server-seitig,
  wöchentlich, mit menschlichem Freigabe-Schritt im Client).
