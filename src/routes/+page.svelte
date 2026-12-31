<script>
  import { alsDialog } from "$lib/dialog.js";
  import { onMount, tick, untrack } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { open as dateiWaehlen, save as dateiSpeichern } from "@tauri-apps/plugin-dialog";
  import Foerderungen from "$lib/komponenten/Foerderungen.svelte";
  import Matching from "$lib/komponenten/Matching.svelte";
  import Merkliste from "$lib/komponenten/Merkliste.svelte";
  import Kalender from "$lib/komponenten/Kalender.svelte";
  import Uebersicht from "$lib/komponenten/Uebersicht.svelte";
  import Stammdaten from "$lib/komponenten/Stammdaten.svelte";
  import SammelFormular from "$lib/komponenten/SammelFormular.svelte";
  import KostenPlan from "$lib/komponenten/KostenPlan.svelte";
  import Abrechnung from "$lib/komponenten/Abrechnung.svelte";
  import Kostenstellen from "$lib/komponenten/Kostenstellen.svelte";
  import Geldquellen from "$lib/komponenten/Geldquellen.svelte";
  import Zuteilung from "$lib/komponenten/Zuteilung.svelte";
  import Sachbericht from "$lib/komponenten/Sachbericht.svelte";
  import Sicherung from "$lib/komponenten/Sicherung.svelte";
  import Weitergabe from "$lib/komponenten/Weitergabe.svelte";
  import TeamSync from "$lib/komponenten/TeamSync.svelte";
  import { katalog, setzeKatalog, setzeStandardKatalog, standardKatalog, pruefeKatalog, vergleicheKataloge, geaenderteFelder, setzeGeteilteFoerderer } from "$lib/katalog.svelte.js";
  import KatalogUpdate from "$lib/komponenten/KatalogUpdate.svelte";
  import BetriebsartHinweis from "$lib/komponenten/BetriebsartHinweis.svelte";
  import Zusammenarbeit from "$lib/komponenten/Zusammenarbeit.svelte";
  import PasswortAendern from "$lib/komponenten/PasswortAendern.svelte";
  import NetzHinweis from "$lib/komponenten/NetzHinweis.svelte";
  import { dokumentAnlegen } from "$lib/arbeitsdokumente";
  import UpdatePruefung from "$lib/komponenten/UpdatePruefung.svelte";
  import { check as appUpdateCheck } from "@tauri-apps/plugin-updater";
  import { openUrl } from "@tauri-apps/plugin-opener";
  import { macDownloadUrl } from "$lib/sicherheit";
  // Jede Verbindung ins Internet läuft über netzAufruf/netzMit und landet im
  // Verbindungsprotokoll (Paket 6; erzwungen durch npm run sicherheit).
  import { netzAufruf, netzAufruf as netzAufrufGlobal, netzMit, verbindungen } from "$lib/netzProtokoll.svelte.js";
  import { UPDATE_SERVER, netzFehlerText, istWartung, wartungStand, WARTUNG_NOCHMAL_MS, WARTUNG_MAX_MS } from "$lib/netzBefehle";
  import Verbindungsprotokoll from "$lib/komponenten/Verbindungsprotokoll.svelte";
  import { getVersion } from "@tauri-apps/api/app";
  import { formularWordBauen } from "$lib/antrag";
  import { antragsPdfBauen, absenderZeilen } from "$lib/antragsPdf";
  import { kfpExport, neuePostenId } from "$lib/kfp";
  import { abdeckungVon, abdeckungAufraeumen, hatTeilAntraege } from "$lib/teilantrag";
  import { teilImBlick, teilAnlegen } from "$lib/teilwahl";
  import TeilBand from "$lib/komponenten/TeilBand.svelte";
  import GruppenUebersicht from "$lib/komponenten/GruppenUebersicht.svelte";
  import { gruppenUebersicht } from "$lib/gruppenUebersicht";
  import { bausteinTexteUebernehmen } from "$lib/bausteine";
  import { verwendungsnachweisAbschnitte, belegNummern } from "$lib/abrechnung";
  import { uebergabeManifest, uebergabeDateiname, uebergabeStand } from "$lib/uebergabe";
  import { projekteManifest } from "$lib/dispoBruecke.js";
  import { kopplungPruefen, kopplungAusAngebot, abgleichen } from "$lib/dispoKopplung.js";
  import DispoVerbindung from "$lib/komponenten/DispoVerbindung.svelte";
  import TeamVorschlag from "$lib/komponenten/TeamVorschlag.svelte";
  import * as teamKonto from "$lib/teamKonto.js";
  import { zugangSetzen } from "$lib/teamKonto.js";
  import { abholen as dispoZahlenAbholen, eintragen as dispoZahlenEintragen, zahlenVon } from "$lib/dispoZahlen.js";
  import { sachberichtFuerQuelle } from "$lib/sachbericht";
  import { projektNamePruefen } from "$lib/projektname";
  import { projekteNachGruppen, leereGruppenEntfernen, gruppeAnlegen, gruppenNamePruefen, gruppeAufloesen } from "$lib/projektgruppen";
  import { ausgabeBefuellen } from "$lib/ausgaben";
  import AusgabeDialog from "$lib/komponenten/AusgabeDialog.svelte";
  import { ANTRAG_STANDARD, CHECK_STANDARD } from "$lib/status";
  import { boardAusTresor, geteilteFoerdererAusTresor } from "$lib/sync";
  import { verlassenErlaubt } from "$lib/ungespeichert";
  import { fragen, melden, fragenAbbrechen } from "$lib/frage.js";
  import FrageFenster from "$lib/komponenten/FrageFenster.svelte";
  import { sicherungsAlter, heuteIso } from "$lib/sicherungsAlter.js";
  import { orgName, orgListe, bekannteAbgleichen, namePruefen, neueOrgDaten, startOrg, orgOrdnerVon, offeneOrgFinden, weitergabeInhalt, NAME_UNBEKANNT } from "$lib/organisationen.js";
  // Reine Tresor-Struktur-Helfer (Vorlagen + Migration) – ausgelagert nach
  // $lib/tresorFormat.js, damit diese Datei kleiner bleibt.
  import { neueEigeneFoerderung, eigeneFoerderungAendern } from "$lib/eigeneFoerderung.js";
  import { offizielleFristenAus, neueId, neuesProjekt, leereStammdaten, frischerTresor, normalisieren, STANDARD_TEAM_SYNC } from "$lib/tresorFormat.js";
  // Reine Katalog-Helfer (Team-Förderer umwandeln, Board-Label, Ghost-Pflege).
  import { teamFoerdererZuKatalog, boardFoerderungLabel, katalogGhostsAktualisieren } from "$lib/katalogHelfer.js";

  // Die App kennt fünf Ansichten:
  // laden -> einrichten (kein Tresor) ODER entsperren (Tresor da)
  // -> offen (entsperrt) | neu-aufsetzen (Passwort vergessen)
  let ansicht = $state("laden");
  // "Auf diesem Gerät merken" (passwortloses Entsperren per Windows DPAPI).
  // Nur auf Windows verfügbar; auf macOS/Linux wird die Option ausgeblendet.
  let merkenMoeglich = $state(false); // Plattform unterstützt DPAPI-Merken?
  let merkenAktiv = $state(false); // auf diesem Gerät bereits hinterlegt?
  let merkenWunsch = $state(false); // Häkchen auf dem Entsperr-Bildschirm
  /** @type {string[]} */
  let gemerkte = $state([]); // IDs der Organisationen, die auf diesem Gerät gemerkt sind
  const aktivGemerkt = $derived(!!orgId && gemerkte.includes(orgId));

  let passwort = $state("");
  let passwortWdh = $state("");
  let fehler = $state("");
  let bestaetigung = $state("");
  let beschaeftigt = $state(false);

  // Die entschlüsselten Daten – leben nur im Arbeitsspeicher.
  let daten = $state(null);
  // Der Ordner der aktiven Organisation unter Dokumente\Antrag 3000. Jeder
  // Datei-Befehl bekommt ihn mit, siehe src-tauri/src/ordner.rs.
  const orgOrdner = $derived(orgOrdnerVon(daten));
  const ablagePfad = $derived(orgOrdner ? `Dokumente\\Antrag 3000\\${orgOrdner}` : "Dokumente\\Antrag 3000");
  // Einmalige Meldungen zu den Ordnern (nach dem Umzug), unter der Kopfzeile.
  /** @type {string[]} */
  let ordnerHinweise = $state([]);
  // ID der geöffneten Organisation (eigene Tresor-Datei, Variante B+). Jedes
  // Speichern nennt sie, damit Rust in den richtigen Tresor schreibt.
  /** @type {string | null} */
  let orgId = $state(null);
  // Die ANDEREN offenen Organisationen (gleiches Passwort oder dazu geöffnet):
  // [{id, daten}] als schlichte Objekte; die aktive steht in `daten`.
  // Neu zuweisen statt verändern, damit der Umschalter mitbekommt.
  /** @type {{ id: string, daten: any }[]} */
  let andereOrgs = $state.raw([]);
  // IDs aller Organisationen auf diesem Gerät (auch gesperrter), von Rust.
  /** @type {string[]} */
  let alleOrgIds = $state.raw([]);
  let orgMenuOffen = $state(false);
  // Liste für den Umschalter. `andereOrgs` wird bei jeder Änderung neu
  // zugewiesen; Namen der aktiven liest orgName(daten) direkt.
  const orgEintraege = $derived(
    daten ? orgListe([{ id: orgId, daten }, ...andereOrgs], alleOrgIds, orgId) : [],
  );

  // Welcher Bereich ist nach dem Entsperren aktiv?
  let bereich = $state("uebersicht"); // uebersicht | foerderungen | merkliste | fristen | formular | kostenplan | belege | stammdaten
  // Alle Bereiche stehen in der Seitenleiste, nach Arbeitsschritten
  // geordnet (Beantragen · Projekt · Abrechnung). Den früheren Umschalter
  // „Antrag | Abrechnung" gibt es nicht mehr: Er versteckte die Hälfte der
  // Bereiche, und ein Projekt läuft oft in beiden Phasen zugleich.
  // Reiter wechseln – bei ungespeicherten Eingaben (Sammel-Formular,
  // Kostenplan, Stammdaten) vorher nachfragen, statt sie still zu verwerfen.
  async function zu(ziel) {
    if (ziel === bereich) {
      // „Anträge" in der Leiste, während ein Antrag offen ist: zurück zur Liste.
      if (ziel === "merkliste") antragOffen = null;
      return;
    }
    if (!(await verlassenErlaubt())) return;
    antragOffen = null;
    bereich = ziel;
  }
  // Der als Seite geöffnete Antrag (Bereich „Anträge"). Nur ein Blick auf
  // dem Bildschirm, kommt nie in den Tresor. Er gehört zu Organisation und
  // Projekt, in denen er geöffnet wurde – nach einem Wechsel gilt er nicht
  // mehr (dann steht wieder die Liste da).
  let antragOffen = $state(/** @type {{ org: string | null, projekt: string | null, id: string } | null} */ (null));
  let offeneAntragId = $derived(
    antragOffen &&
      antragOffen.org === orgId &&
      antragOffen.projekt === daten?.aktivesProjektId &&
      aktivesProjekt?.merkliste.includes(antragOffen.id)
      ? antragOffen.id
      : null
  );
  // Passt er nicht mehr (anderes Projekt, andere Organisation, nicht mehr
  // gemerkt), ganz vergessen – sonst stünde er beim Zurückwechseln wieder da.
  $effect(() => {
    if (antragOffen && offeneAntragId === null) antragOffen = null;
  });
  /** @param {string} id */
  async function antragOeffnen(id) {
    const f = alleFoerderungen.find((x) => x.id === id);
    if (!f || !aktivesProjekt?.merkliste.includes(id)) return;
    if (bereich !== "merkliste" && !(await verlassenErlaubt())) return;
    antragHolen(f); // legt den Antrag beim ersten Öffnen an (wie bisher das Pop-up)
    antragOffen = { org: orgId, projekt: daten?.aktivesProjektId ?? null, id };
    bereich = "merkliste";
  }
  // Seitenleiste: Bereiche nach Arbeitsschritten. Der Bereich-Schlüssel ist
  // zugleich der Name des Symbols (#nav-…).
  const NAV_GRUPPEN = [
    { id: "beantragen", titel: "Beantragen", eintraege: [
      { bereich: "foerderungen", text: "Förderungen finden" },
      { bereich: "merkliste", text: "Anträge" },
      { bereich: "fristen", text: "Fristen" },
    ] },
    { id: "projekt", titel: "Projekt", eintraege: [
      { bereich: "formular", text: "Projekttext & Dateien" },
      { bereich: "kostenplan", text: "Kostenplan" },
    ] },
    { id: "abrechnung", titel: "Abrechnung", eintraege: [
      { bereich: "belege", text: "Belege" },
      { bereich: "kostenstellen", text: "Kostenstellen" },
      { bereich: "geldquellen", text: "Geldquellen" },
      { bereich: "zuteilung", text: "Zuteilung" },
      { bereich: "sachbericht", text: "Sachbericht" },
    ] },
  ];
  // Kleine Zahl hinter einem Eintrag (Anzahl Anträge bzw. Belege).
  /** @param {string} b */
  function navZahl(b) {
    if (b === "merkliste") return aktivesProjekt?.merkliste?.length ?? 0;
    if (b === "belege") return aktivesProjekt?.abrechnung?.belege?.length ?? 0;
    return 0;
  }
  // Springt von einer Kachel der Übersicht an die passende Stelle.
  function zuZiel(ziel) {
    if (ziel.bereich === "foerderung") {
      antragOeffnen(ziel.foerderungId);
      return;
    }
    if (ziel.ansicht) foerderAnsicht = ziel.ansicht;
    bereich = ziel.bereich;
  }
  let foerderAnsicht = $state("alle"); // innerhalb "Förderungen": alle | passend
  let projektMenuOffen = $state(false); // Projekt-Auswahlmenü (mit Umbenennen/Löschen)

  // Projekt-Verwaltung
  let aktivesProjekt = $derived(
    daten ? daten.projekte.find((p) => p.id === daten.aktivesProjektId) : null
  );
  // Schreibschutz: ein archiviertes Projekt lässt sich nur ansehen, nicht ändern.
  let schreibschutz = $derived(!!aktivesProjekt?.archiviert);
  // Projekte für die Hauptliste (nicht archiviert) bzw. das Archiv.
  let aktiveProjekte = $derived((daten?.projekte ?? []).filter((p) => !p.archiviert));
  let archivierteProjekte = $derived((daten?.projekte ?? []).filter((p) => p.archiviert));
  // Beide Listen nach Projektgruppe geordnet (siehe projektgruppen.js).
  let aktiveGruppen = $derived(projekteNachGruppen(aktiveProjekte, daten?.projektgruppen));
  let archivGruppen = $derived(projekteNachGruppen(archivierteProjekte, daten?.projektgruppen));
  // Gewählter Teil der aktiven Ausgabe (null = ganze Ausgabe). Nur ein
  // Blickwinkel auf dem Bildschirm, kommt nie in den Tresor (teilwahl.js).
  let teilWahl = $state(null);
  let teilAktiv = $derived(teilImBlick(teilWahl, aktivesProjekt));
  // Gewählte Projektgruppe (id) – wie die Teil-Wahl nur ein Blickwinkel, der
  // nicht in den Tresor kommt. Dann zeigt die Übersicht alle Ausgaben der
  // Gruppe; die Bereiche einer einzelnen Ausgabe sind so lange gesperrt.
  let gruppeBlick = $state(null);
  let gruppeAktiv = $derived(
    gruppeBlick && daten
      ? ((daten.projektgruppen ?? []).find((g) => g.id === gruppeBlick && daten.projekte.some((p) => p.gruppeId === g.id)) ?? null)
      : null
  );
  let gruppenDaten = $derived(
    gruppeAktiv ? gruppenUebersicht(gruppeAktiv, daten.projekte, { nameVon: foerderNameIn }) : null
  );
  // Name einer Förderung, wie sie in diesem Projekt aufgelöst wird (Katalog,
  // vom Team geteilte und eigene Förderungen dieses Projekts).
  function foerderNameIn(id, projekt) {
    const quellen = [katalog.daten.foerderungen, katalog.geteilt, projekt?.eigeneFoerderungen ?? [], projekt?.katalogGhosts ?? []];
    for (const liste of quellen) {
      const f = liste.find((x) => x.id === id);
      if (f) return f.name;
    }
    return "";
  }
  // Aufgeklappte Ausgaben im Projektmenü; ohne Eintrag ist nur die aktive offen.
  let aufgeklappt = $state({});
  // Hat irgendeine Ausgabe Teile? Dann bekommen alle Zeilen Platz für den Pfeil.
  let baumMitTeilen = $derived(aktiveProjekte.some((p) => p.bausteine?.length));
  // Neuer Teil direkt im Menü: Projekt-id der offenen Eingabe oder null.
  let teilNeuFuer = $state(null);
  let teilNeuName = $state("");
  let teilNeuFehler = $state("");
  // Bereiche, die beim Blick auf einen Teil filtern. Die übrigen (außer den
  // Stammdaten) sagen in einem leisen Band, dass sie die ganze Ausgabe zeigen.
  const TEIL_BEREICHE = ["formular", "kostenplan", "merkliste", "belege", "kostenstellen"];
  // Die vorige Ausgabe des aktiven Projekts; fehlt, wenn sie gelöscht wurde.
  let vorigeAusgabe = $derived(
    aktivesProjekt?.vorgaengerId ? (daten.projekte.find((p) => p.id === aktivesProjekt.vorgaengerId) ?? null) : null
  );
  let ausgabeOffen = $state(false);
  // Vorlage für die nächste Ausgabe (aus dem Projektmenü); null = aktives Projekt.
  let ausgabeQuelle = $state(null);
  let neuesProjektOffen = $state(false);
  let neuerProjektName = $state("");
  let neuerProjektPruefung = $derived(projektNamePruefen(neuerProjektName, daten?.projekte));
  let loeschDialogOffen = $state(false);
  let umbenennenOffen = $state(false);
  let umbenennenName = $state("");
  let umbenennenPruefung = $derived(projektNamePruefen(umbenennenName, daten?.projekte, aktivesProjekt));
  // Fehler beim Umzug des Projektordners; das Projekt bleibt dann unverändert.
  let umbenennenFehler = $state("");
  // Gruppenwahl in den Dialogen „Neues Projekt" und „Projekt bearbeiten":
  // gewählte Projektgruppe + Feld für eine neue Gruppe.
  let gruppeWahl = $state(null);
  let neueGruppeName = $state("");
  // Ohne bestehende Gruppen zeigt der Dialog statt der Felder nur einen Link.
  let gruppeAufgeklappt = $state(false);
  let archivOffen = $state(false); // Archiv-Bereich im Projektmenü aufgeklappt?
  // Projektgruppe umbenennen (eigener kleiner Dialog).
  let gruppeUmbOffen = $state(false);
  let gruppeUmbId = $state(null);
  let gruppeUmbName = $state("");
  let gruppeUmbPruefung = $derived(gruppenNamePruefen(gruppeUmbName, daten?.projektgruppen, gruppeUmbId));
  let sicherungOffen = $state(false);
  // Ergebnis des Einspielens; steht auf dem Entsperren-Bildschirm, bis entsperrt wurde.
  let wiederherstellHinweis = $state("");
  let katalogOffen = $state(false);
  let updateOffen = $state(false);
  // Wurde der Update-Dialog von der stillen Start-Prüfung geöffnet (nicht per
  // Klick)? Nur fürs Verbindungsprotokoll.
  let updateAutomatisch = $state(false);
  let protokollOffen = $state(false); // Dialog „Verbindungsprotokoll"
  // macOS: Hinweis auf eine neuere Version (kein Auto-Update dort). Objekt
  // { version, url, sha256, notes } oder null.
  let macUpdate = $state(null);
  // Läuft die App auf macOS? Dort gibt es KEIN Tauri-Selbstupdate (latest.json
  // kennt nur Windows) – der „⬆ Update"-Knopf nutzt dann den macOS-Hinweis.
  let istMac = $state(false);
  let updateGeprueft = false; // Auto-Prüfung nur einmal pro Sitzung.
  // "Was ist neu?"-Meldung nach einem Update: { version, notes } oder null.
  let wasIstNeu = $state(null);

  // Datenbank-Förderungen, die vom Team geteilten eigenen Förderer und
  // die eigenen Förderungen des aktiven Projekts – diese Liste löst
  // überall die IDs auf.
  let alleFoerderungen = $derived([
    ...katalog.daten.foerderungen,
    ...katalog.geteilt,
    ...(aktivesProjekt?.eigeneFoerderungen ?? []),
    // Ehemalige Katalog-Förderungen, die ein Update entfernt hat, die du
    // aber noch gemerkt hast – bleiben als „nicht mehr im Katalog" sichtbar.
    ...(aktivesProjekt?.katalogGhosts ?? []),
  ]);

  // (teamFoerdererZuKatalog liegt jetzt in $lib/katalogHelfer.js.)

  // Hält den Katalog-Store mit den geteilten Team-Förderern synchron,
  // sobald der Sync neue holt (oder beim Entsperren aus dem Tresor).
  $effect(() => {
    setzeGeteilteFoerderer(teamFoerdererZuKatalog(daten?.sync?.teamFoerderer));
  });

  // Tresor-Vorlagen (frischerTresor/leereStammdaten/neuesProjekt/neueId),
  // offizielleFristenAus() und normalisieren() liegen jetzt in
  // $lib/tresorFormat.js (reine Helfer, siehe Import oben).

  onMount(async () => {
    // Beim Start eventuelle Klartext-Reste aus dem Temp-Ordner entfernen
    // (z. B. nach einem Absturz der vorigen Sitzung – Belege/PDF-Vorschau).
    invoke("temp_aufraeumen").catch(() => {});
    getVersion().then((v) => (appVersion = v)).catch(() => {});

    // Nutzer-Aktivitaet für den Idle-Lock erfassen (nur Zeitstempel setzen).
    for (const ev of ["mousemove", "keydown", "mousedown", "wheel", "touchstart"]) {
      window.addEventListener(ev, aktivitaetMerken, { passive: true });
    }

    // Aktualisierten Förder-Katalog laden, falls vorhanden (Phase 3).
    // Liegt keiner vor oder passt er nicht, bleibt die mitgelieferte
    // Standard-Fassung aktiv.
    try {
      const roh = await invoke("katalog_laden");
      if (roh) {
        const obj = JSON.parse(roh);
        if (pruefeKatalog(obj).ok) setzeKatalog(obj, "datei");
      }
    } catch (e) {
      console.warn("Katalog-Override nicht ladbar:", e);
    }

    // Unterstützt diese Plattform "Auf diesem Gerät merken"? (nur Windows)
    try {
      merkenMoeglich = await invoke("merken_moeglich");
    } catch {
      merkenMoeglich = false;
    }

    const status = await invoke("tresor_status");
    if (status === "fehlt") {
      ansicht = "einrichten";
      return;
    }
    // Tresor vorhanden: Gibt es ein gemerktes, passwortloses Entsperren?
    await merkenVorbelegen();
    if (merkenAktiv) {
      try {
        const offen = await invoke("merken_entsperren");
        await nachEntsperren(offen);
        return;
      } catch {
        // Gemerkter Zugang ungültig/entfernt → normales Entsperren.
        await merkenVorbelegen();
      }
    }
    ansicht = "entsperren";
  });

  // Gemeinsamer Abschluss nach erfolgreichem Entsperren (egal ob per
  // Passwort oder per gemerktem Zugang). Rust liefert je geöffneter
  // Organisation {id, daten}; bis zum Umschalter (Etappe O2) gibt es genau eine.
  /** @param {{ id: string, daten: string }[]} offen */
  async function nachEntsperren(offen) {
    // Alle geöffneten Organisationen einlesen; ältere Stände (z. B. aus
    // Schritt 3) sanft überführen und dann gleich zurückschreiben.
    const geladen = [];
    for (const o of offen) {
      const d = JSON.parse(o.daten);
      if (normalisieren(d)) await speichernFuer(o.id, d);
      await ablageEinrichten(o.id, d);
      geladen.push({ id: o.id, daten: d });
    }
    const start = startOrg(geladen);
    const aktiv = geladen.find((o) => o.id === start) ?? geladen[0];
    orgId = aktiv.id;
    daten = aktiv.daten;
    andereOrgs = geladen.filter((o) => o !== aktiv);
    alleOrgIds = await invoke("tresor_liste").catch(() => []);
    await gemerkteLaden();
    await bekannteAbgleichenUndSpeichern();
    passwort = "";
    wiederherstellHinweis = "";
    ansicht = "offen";
    // Betriebssystem einmal ermitteln (macOS nutzt den Hinweis statt Auto-Update).
    istMac = await invoke("ist_macos").catch(() => false);
    // Nach einem gerade installierten Update einmalig "Was ist neu?" zeigen.
    await wasIstNeuPruefen();
    // Datenschutz (Paket 5): noch nie gewählt → erst fragen; die
    // automatischen Verbindungen laufen dann nach der Wahl.
    if (daten.netzModus == null) netzHinweisOffen = true;
    else automatischVerbinden();
  }

  // Alles, was die App beim Start VON SELBST übers Internet tut – nur, wenn
  // der Nutzer „Automatisch" gewählt hat. Bei „Nur auf Knopfdruck" passiert
  // nichts davon; die Knöpfe (⬆ Update, Förder-Datenbank aktualisieren,
  // Team-Synchronisation) funktionieren weiter.
  function automatischVerbinden() {
    if (daten?.netzModus !== "auto") return;
    // Server-Erreichbarkeit einmal prüfen, damit der Status-Punkt stimmt.
    if (daten?.sync && online) verbindungPruefen(true).catch(() => {});
    // Einmal still nach einer neuen App-Version schauen (Etappe 5) – nur Windows.
    updateStillPruefen();
    // macOS: still auf eine neuere Version hinweisen (kein Auto-Update dort).
    macUpdatePruefen();
    // Und die Förder-Datenbank automatisch auf Aktualisierungen prüfen.
    katalogStillPruefen();
    // Kurzlebigen Geräte-Ausweis rechtzeitig still erneuern (Roadmap 10).
    ausweisErneuernPruefen();
  }

  // Nur der Rechnername einer Server-Adresse, für die Anzeige im Hinweis.
  /** @param {string | undefined} adresse */
  function serverName(adresse) {
    const a = (adresse ?? "").trim();
    try {
      return new URL(/^https?:\/\//i.test(a) ? a : "https://" + a).host || "sync.antrag3000.de";
    } catch {
      return "sync.antrag3000.de";
    }
  }

  let netzHinweisOffen = $state(false);
  /** @param {string} modus */
  async function netzModusWaehlen(modus) {
    daten.netzModus = modus === "knopf" ? "knopf" : "auto";
    netzHinweisOffen = false;
    await tresorSpeichern();
    automatischVerbinden();
  }

  // Ein-Klick-Entsperren über den gemerkten Zugang (auf dem Sperr-Bildschirm).
  async function merkenEntsperrenJetzt() {
    fehler = "";
    beschaeftigt = true;
    try {
      const offen = await invoke("merken_entsperren");
      await nachEntsperren(offen);
    } catch {
      merkenAktiv = false;
      fehler = "Das Entsperren mit dem Windows-Konto hat nicht geklappt. Bitte gib dein Passwort ein.";
    } finally {
      beschaeftigt = false;
    }
  }

  // Haken „Auf diesem Gerät merken" auf dem Sperr-Bildschirm vorbelegen.
  // Mit mehreren Organisationen ist er nur dann gesetzt, wenn ALLE gemerkt
  // sind. Und er wirkt beim Entsperren nur, wenn man ihn selbst umstellt –
  // sonst würde er die Einstellung je Organisation (Passwort-Karte) beim
  // nächsten Anmelden stillschweigend überschreiben.
  let merkenWunschStart = false;
  async function merkenVorbelegen() {
    /** @type {string[]} */
    const gemerkt = merkenMoeglich ? await invoke("merken_liste").catch(() => []) : [];
    /** @type {string[]} */
    const alle = await invoke("tresor_liste").catch(() => []);
    merkenAktiv = gemerkt.length > 0;
    merkenWunsch = alle.length > 0 && alle.every((id) => gemerkt.includes(id));
    merkenWunschStart = merkenWunsch;
  }

  // Welche Organisationen sind auf diesem Gerät gemerkt? (Nur IDs.)
  async function gemerkteLaden() {
    gemerkte = merkenMoeglich ? await invoke("merken_liste").catch(() => []) : [];
    merkenAktiv = gemerkte.length > 0;
  }

  // „Auf diesem Gerät merken" für die AKTIVE Organisation an- oder ausschalten
  // (z. B. für eine mit eigenem Passwort, die beim Anmelden nicht dabei war).
  /** @param {boolean} an */
  async function aktivMerken(an) {
    if (!orgId) return;
    try {
      if (an) await invoke("merken_anlegen", { orgs: [orgId] });
      else await invoke("merken_vergessen", { orgs: [orgId] });
    } catch (e) {
      melden("„Auf diesem Gerät merken“ ließ sich nicht umstellen.\n" + e);
    }
    await gemerkteLaden();
  }

  // Den gemerkten Zugang dieses Geräts wieder entfernen.
  async function merkenVergessen() {
    try {
      await invoke("merken_vergessen");
    } catch { /* nicht fatal */ }
    merkenAktiv = false;
    merkenWunsch = merkenWunschStart = false;
  }

  async function einrichten(event) {
    event.preventDefault();
    fehler = "";
    if (passwort.length < 8) {
      fehler = "Das Passwort muss mindestens 8 Zeichen haben.";
      return;
    }
    if (passwort !== passwortWdh) {
      fehler = "Die beiden Passwörter stimmen nicht überein.";
      return;
    }
    beschaeftigt = true;
    try {
      const frisch = frischerTresor();
      frisch.organisation.ordner = await invoke("org_ordner_anlegen", { name: orgName(frisch) });
      orgId = await invoke("tresor_erstellen", {
        passwort,
        daten: JSON.stringify(frisch),
      });
      await ordnerBeanspruchen(orgId, frisch);
      daten = frisch;
      andereOrgs = [];
      alleOrgIds = [orgId];
      passwort = passwortWdh = "";
      ansicht = "offen";
      // Erstes Aktivieren: zuerst den Datenschutz-Hinweis zeigen. Erst nach
      // der Wahl holt die App (bei „Automatisch") Förder-Datenbank und
      // Update-Info – vorher verbindet sie sich mit nichts.
      netzHinweisOffen = true;
    } catch (e) {
      fehler = String(e);
    } finally {
      beschaeftigt = false;
    }
  }

  async function entsperren(event) {
    event.preventDefault();
    fehler = "";
    beschaeftigt = true;
    try {
      const offen = await invoke("tresor_entsperren", { passwort });
      // Merken-Wunsch umsetzen (Tresor ist jetzt offen → Schlüssel vorhanden).
      // Nur wenn der Haken umgestellt wurde (siehe merkenVorbelegen), und nur
      // für die Organisationen, die DIESES Passwort geöffnet hat.
      const ids = offen.map((/** @type {{ id: string }} */ o) => o.id);
      try {
        if (merkenWunsch !== merkenWunschStart) {
          if (merkenWunsch) await invoke("merken_anlegen", { orgs: ids });
          else await invoke("merken_vergessen", { orgs: ids });
        }
      } catch { /* Merken ist Komfort, kein harter Fehler */ }
      await nachEntsperren(offen);
    } catch (e) {
      fehler =
        String(e) === "falsches_passwort" ? "Das Passwort stimmt nicht. Achte auf Groß- und Kleinschreibung und die Feststelltaste." : String(e);
      passwort = "";
    } finally {
      beschaeftigt = false;
    }
  }

  // --- Idle-Lock (Audit I3): sperrt den Tresor nach Inaktivitaet, damit ein
  //     unbeaufsichtigtes, entsperrtes Geraet nicht offen stehen bleibt.
  //     Aktivitaet aktualisiert nur einen Zeitstempel (billig); ein Intervall
  //     prueft minuetlich, ob die Leerlauf-Grenze ueberschritten ist. ---
  const IDLE_MS = 30 * 60 * 1000; // 30 Minuten ohne Aktivitaet -> sperren
  let letzteAktivitaet = Date.now();
  let idleInterval = null;
  function aktivitaetMerken() {
    letzteAktivitaet = Date.now();
  }
  $effect(() => {
    if (daten) {
      letzteAktivitaet = Date.now();
      if (!idleInterval) {
        idleInterval = setInterval(() => {
          if (daten && Date.now() - letzteAktivitaet >= IDLE_MS) sperren();
        }, 60 * 1000);
      }
    } else if (idleInterval) {
      clearInterval(idleInterval);
      idleInterval = null;
    }
  });

  async function sperren() {
    fragenAbbrechen(); // eine offene Frage zeigt sonst Daten über dem Sperrbildschirm
    antragOffen = null;
    syncLoopStoppen();
    syncVerbunden = false;
    syncMeldung = null;
    zuletztGeprueft = null;
    await invoke("tresor_sperren");
    // Beim Sperren die kurzlebigen Klartext-Reste (entschluesselte Belege,
    // Antrags-PDF-Vorschau) aus dem Temp-Ordner entfernen.
    invoke("temp_aufraeumen").catch(() => {});
    daten = null;
    orgId = null;
    andereOrgs = [];
    alleOrgIds = [];
    gemerkte = [];
    protokoll = [];
    ausweisGeprueft = new Set();
    ordnerHinweise = [];
    orgMenuOffen = false;
    fehler = "";
    bereich = "uebersicht";
    await merkenVorbelegen();
    ansicht = "entsperren";
  }

  // Nach dem Einspielen einer Sicherung: abmelden wie beim Sperren, der
  // wiederhergestellte Tresor wird mit seinem Passwort neu entsperrt. Auch der
  // Weg vom Willkommens-Bildschirm (neuer Computer) endet hier.
  async function nachWiederherstellung(hinweis = "") {
    sicherungOffen = false;
    await sperren();
    passwort = "";
    passwortWdh = "";
    wiederherstellHinweis = hinweis;
    await merkenVorbelegen();
  }

  // Speichert den Datenstand einer (nicht unbedingt aktiven) Organisation.
  /** @param {string} id @param {any} d */
  async function speichernFuer(id, d) {
    await invoke("tresor_speichern", { org: id, daten: JSON.stringify(d) });
  }

  // ---------- Organisationen (Variante B+, Etappen O2 bis O5) ----------

  // Ergebnis eines Netz-Aufrufs in DIE Organisation schreiben, für die er
  // gestartet wurde (ID vor dem ersten await festhalten!). Hat man inzwischen
  // umgeschaltet, landet es trotzdem dort und nicht in der jetzt aktiven; ist
  // sie nicht mehr offen, wird es verworfen (Rückgabe false).
  /** @param {string | null} id @param {(d: any) => void} aendern */
  async function inOrgSchreiben(id, aendern) {
    const ziel = offeneOrgFinden(id, orgId, daten, andereOrgs);
    if (!ziel) return false;
    aendern(ziel.daten);
    if (ziel.aktiv) await tresorSpeichern();
    else {
      await speichernFuer(/** @type {string} */ (id), ziel.daten);
      andereOrgs = [...andereOrgs];
    }
    return true;
  }

  // Sorgt beim Öffnen dafür, dass eine Organisation ihren eigenen Ordner hat:
  //  1. Noch keiner (Tresor von vor O3)? Anlegen und MERKEN, dass der Umzug der
  //     alten Projektordner offen ist. Gespeichert wird vor dem Umzug: Stürzt
  //     die App mittendrin ab, geht es beim nächsten Mal an derselben Stelle weiter.
  //  2. Den eigenen Ordner über die ID in seiner Marke finden (nicht nur über
  //     den gespeicherten Namen) und beanspruchen – so teilen sich zwei
  //     Organisationen nie einen Ordner, auch nicht nach dem Einspielen. Hat
  //     sich der angezeigte Name geändert (z. B. über die Stammdaten), zieht
  //     der Ordnername hier still nach.
  //  3. Erst DANACH den offenen Umzug versuchen, und zwar in genau diesen
  //     Ordner (Rust prüft die ID noch einmal). Klappt er nicht (Datei in Word
  //     offen), bleibt alles am alten Platz, die App arbeitet dort weiter und
  //     versucht es beim nächsten Anmelden wieder (orgOrdnerVon liefert solange "").
  // Nichts davon darf das Anmelden verhindern.
  /** @param {string} id @param {any} d */
  async function ablageEinrichten(id, d) {
    const org = d.organisation;
    try {
      if (!org.ordner) {
        org.ordner = await invoke("org_ordner_anlegen", { name: orgName(d) });
        org.ordnerUmzug = true;
        await speichernFuer(id, d);
      }
      const name = await invoke("org_ordner_umbenennen", { org: id, alt: org.ordner, name: orgName(d) });
      if (name !== org.ordner) {
        org.ordner = name;
        await speichernFuer(id, d);
      }
      if (org.ordnerUmzug) {
        try {
          const bericht = await invoke("org_ordner_umziehen", {
            org: id,
            orgOrdner: org.ordner,
            projekte: d.projekte.map((/** @type {any} */ p) => p.name),
          });
          delete org.ordnerUmzug;
          await speichernFuer(id, d);
          if (bericht.verschoben > 0) {
            ordnerHinweise.push(`Die Projektordner von „${orgName(d)}“ liegen jetzt in Dokumente\\Antrag 3000\\${org.ordner}.`);
          }
          if (bericht.uebrig.length > 0) {
            ordnerHinweise.push(`Diese Ordner blieben in Dokumente\\Antrag 3000 liegen, weil es den Namen schon gibt: ${bericht.uebrig.join(", ")}. Bitte einmal von Hand prüfen.`);
          }
        } catch {
          ordnerHinweise.push(`Die Projektordner von „${orgName(d)}“ konnten noch nicht in ihren eigenen Ordner umziehen, vermutlich ist eine Datei darin geöffnet. Alles bleibt vorerst am alten Platz. Beim nächsten Anmelden versucht es die App erneut.`);
        }
      }
    } catch {
      // Beim nächsten Anmelden erneut; bis dahin gilt der bisherige Stand.
    }
  }

  // Gleich nach dem Anlegen: Die ID der neuen Organisation in die Marke ihres
  // Ordners schreiben (vorher gab es die ID noch nicht). Klappt es nicht,
  // holt ablageEinrichten es beim nächsten Anmelden nach.
  /** @param {string} id @param {any} d */
  async function ordnerBeanspruchen(id, d) {
    try {
      const name = await invoke("org_ordner_umbenennen", { org: id, alt: d.organisation.ordner, name: orgName(d) });
      if (name !== d.organisation.ordner) {
        d.organisation.ordner = name;
        await speichernFuer(id, d);
      }
    } catch {
      /* beim nächsten Anmelden */
    }
  }

  // Jeder offene Tresor merkt sich die Namen der anderen (für gesperrte im
  // Umschalter). Gespeichert wird nur, wessen Liste sich geändert hat.
  async function bekannteAbgleichenUndSpeichern() {
    if (!daten || !orgId) return;
    const offene = [{ id: orgId, daten }, ...andereOrgs];
    const geaendert = bekannteAbgleichen(offene, alleOrgIds);
    for (const id of geaendert) {
      if (id === orgId) await tresorSpeichern();
      else await speichernFuer(id, andereOrgs.find((o) => o.id === id)?.daten);
    }
    andereOrgs = [...andereOrgs];
  }

  const warten = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));

  // Zur Ansicht nach dem Wechsel: wie frisch entsperrt.
  function ansichtZuruecksetzen() {
    bereich = "uebersicht";
    antragOffen = null;
    teilWahl = null;
    gruppeBlick = null;
    projektMenuOffen = false;
    orgMenuOffen = false;
    aufgeklappt = {};
    archivOffen = false;
    fehler = "";
  }

  // Auf eine andere OFFENE Organisation umschalten. Vorher läuft keine
  // Team-Synchronisation mehr (sie schriebe sonst in die falsche Organisation),
  // und der aktuelle Stand ist gespeichert.
  // `gefragt`: Nach Ungespeichertem wurde eben schon gefragt.
  /** @param {string} id */
  async function orgWechseln(id, gefragt = false) {
    orgMenuOffen = false;
    if (id === orgId) return;
    const ziel = andereOrgs.find((o) => o.id === id);
    if (!ziel || !(gefragt || (await verlassenErlaubt()))) return;
    syncLoopStoppen();
    while (tickAktiv) await warten(100);
    syncVerbunden = false;
    syncMeldung = null;
    zuletztGeprueft = null;
    await tresorSpeichern();
    const bisher = { id: orgId, daten: $state.snapshot(daten) };
    andereOrgs = [...andereOrgs.filter((o) => o.id !== id), bisher];
    orgId = id;
    daten = ziel.daten;
    daten.zuletztGeoeffnet = new Date().toISOString();
    ansichtZuruecksetzen();
    await tresorSpeichern();
    // Das Sync-Protokoll zeigt, was DIESE Organisation gesendet hat.
    protokoll = [];
    // Wie nach dem Entsperren: bei „Automatisch" die Team-Verbindung prüfen
    // und den Ausweis ihres Teams bei Bedarf erneuern. Die Synchronisation
    // selbst startet man je Organisation wieder von Hand.
    if (daten.netzModus === "auto" && daten.sync && online) {
      verbindungPruefen(true).catch(() => {});
      ausweisErneuernPruefen();
    }
  }

  // --- Dialog: gesperrte Organisation mit ihrem Passwort öffnen ---
  /** @type {null | { id: string, name: string }} */
  let orgOeffnenZiel = $state(null);
  let orgOeffnenPasswort = $state("");
  let orgOeffnenFehler = $state("");
  /** @param {{ id: string, name: string }} e */
  function orgOeffnenFuer(e) {
    orgMenuOffen = false;
    orgOeffnenZiel = e;
    orgNeuAufsetzen = false;
    orgOeffnenPasswort = "";
    orgOeffnenFehler = "";
  }
  async function orgOeffnen(event) {
    event.preventDefault();
    orgOeffnenFehler = "";
    beschaeftigt = true;
    try {
      const offen = await invoke("tresor_entsperren", { passwort: orgOeffnenPasswort });
      orgOeffnenPasswort = "";
      const bekannt = new Set([orgId, ...andereOrgs.map((o) => o.id)]);
      const neu = [];
      for (const o of offen) {
        if (bekannt.has(o.id)) continue; // schon offen: nichts überschreiben
        const d = JSON.parse(o.daten);
        if (normalisieren(d)) await speichernFuer(o.id, d);
        await ablageEinrichten(o.id, d);
        neu.push({ id: o.id, daten: d });
      }
      if (neu.length === 0) {
        orgOeffnenFehler = "Dieses Passwort öffnet keine weitere Organisation.";
        return;
      }
      andereOrgs = [...andereOrgs, ...neu];
      await bekannteAbgleichenUndSpeichern();
      const gewuenscht = neu.find((o) => o.id === orgOeffnenZiel?.id) ?? neu[0];
      orgOeffnenZiel = null;
      await orgWechseln(gewuenscht.id);
    } catch (e) {
      orgOeffnenPasswort = "";
      orgOeffnenFehler = String(e) === "falsches_passwort" ? "Das Passwort stimmt nicht. Achte auf Groß- und Kleinschreibung und die Feststelltaste." : String(e);
    } finally {
      beschaeftigt = false;
    }
  }

  // --- Gesperrte Organisation neu aufsetzen (Passwort vergessen) ---
  // Nur ihre Tresor-Datei wird beiseitegelegt; die anderen bleiben, ihr Ordner
  // mit den Dateien auch. Danach lässt sich gleich eine neue anlegen.
  let orgNeuAufsetzen = $state(false);
  let orgNeuAufsetzenText = $state("");
  async function gesperrteNeuAufsetzen() {
    const ziel = orgOeffnenZiel;
    if (!ziel || orgNeuAufsetzenText !== "NEU AUFSETZEN") return;
    orgOeffnenFehler = "";
    beschaeftigt = true;
    try {
      const datum = new Date().toISOString().slice(0, 10);
      await invoke("tresor_gesperrte_neu_aufsetzen", { org: ziel.id, datum });
      alleOrgIds = await invoke("tresor_liste").catch(() => alleOrgIds.filter((i) => i !== ziel.id));
      await gemerkteLaden();
      await bekannteAbgleichenUndSpeichern();
      orgOeffnenZiel = null;
      orgNeuAufsetzen = false;
      orgNeuAufsetzenText = "";
      // Gleich eine neue mit demselben Namen anbieten.
      orgNeuName = ziel.name === NAME_UNBEKANNT ? "" : ziel.name;
      orgNeuArt = "eigen";
      orgNeuFehler = "";
      orgNeuOffen = true;
    } catch (e) {
      orgOeffnenFehler = String(e);
    } finally {
      beschaeftigt = false;
    }
  }

  // --- Dialog: neue Organisation ---
  let orgNeuOffen = $state(false);
  let orgNeuName = $state("");
  let orgNeuArt = $state("gleich"); // "gleich" | "eigen"
  let orgNeuPasswort = $state("");
  let orgNeuPasswortWdh = $state("");
  let orgNeuFehler = $state("");
  const orgNeuPruefung = $derived(namePruefen(orgNeuName, orgEintraege));
  function orgNeuOeffnen() {
    orgMenuOffen = false;
    orgNeuName = "";
    orgNeuArt = "gleich";
    orgNeuPasswort = orgNeuPasswortWdh = "";
    orgNeuFehler = "";
    orgNeuOffen = true;
  }
  async function orgAnlegen(event) {
    event.preventDefault();
    orgNeuFehler = "";
    if (!orgNeuPruefung.ok) return;
    if (orgNeuArt === "eigen") {
      if ([...orgNeuPasswort].length < 8) return (orgNeuFehler = "Das Passwort muss mindestens 8 Zeichen haben.");
      if (orgNeuPasswort !== orgNeuPasswortWdh) return (orgNeuFehler = "Die beiden Passwörter stimmen nicht überein.");
    }
    if (!(await verlassenErlaubt())) return;
    beschaeftigt = true;
    try {
      if (orgNeuArt === "gleich") {
        const passt = await invoke("tresor_passwort_pruefen", { org: orgId, passwort: orgNeuPasswort });
        if (!passt) {
          orgNeuPasswort = "";
          return (orgNeuFehler = `Das ist nicht das Passwort von „${orgName(daten)}“.`);
        }
      }
      const neu = neueOrgDaten(frischerTresor(), $state.snapshot(daten), orgNeuPruefung.name);
      const passwort = orgNeuPasswort;
      orgNeuPasswort = orgNeuPasswortWdh = "";
      await orgEinrichten(neu, orgNeuArt, passwort);
      orgNeuOffen = false;
    } catch (e) {
      orgNeuFehler = String(e);
    } finally {
      beschaeftigt = false;
    }
  }

  // Eine neue Organisation auf dem Gerät einrichten (neu angelegt oder aus
  // einer Weitergabe): eigener Ordner, bei einer Weitergabe gleich die Dateien
  // hinein (`dateienEinspielen`), erst DANN der Tresor – scheitert vorher
  // etwas, entsteht keine halbe Organisation. Danach wird auf sie umgeschaltet.
  /**
   * @param {any} neu
   * @param {string} art  "gleich" | "eigen"
   * @param {string} passwort
   * @param {null | ((ordner: string) => Promise<void>)} dateienEinspielen
   */
  async function orgEinrichten(neu, art, passwort, dateienEinspielen = null) {
    neu.organisation.ordner = await invoke("org_ordner_anlegen", { name: orgName(neu) });
    if (dateienEinspielen) await dateienEinspielen(neu.organisation.ordner);
    /** @type {string} */
    let id;
    try {
      id = await invoke("tresor_erstellen", { passwort, daten: JSON.stringify(neu) });
    } catch (e) {
      // Die Dateien liegen dann schon lesbar im neuen Ordner – sagen, wo.
      if (dateienEinspielen) {
        throw `${e} Die übernommenen Dateien liegen in Dokumente\\Antrag 3000\\${neu.organisation.ordner} – du kannst diesen Ordner löschen und es noch einmal versuchen.`;
      }
      throw e;
    }
    await ordnerBeanspruchen(id, neu);
    // Gleiches Passwort + „Auf diesem Gerät merken": die neue auch merken.
    // Eine mit eigenem Passwort bewusst nicht – sonst wäre es keins.
    if (art === "gleich" && aktivGemerkt) await invoke("merken_anlegen", { orgs: [id] }).catch(() => {});
    alleOrgIds = await invoke("tresor_liste").catch(() => [...alleOrgIds, id]);
    await gemerkteLaden();
    andereOrgs = [...andereOrgs, { id, daten: neu }];
    await bekannteAbgleichenUndSpeichern();
    await orgWechseln(id, true);
  }

  // --- Dialog: Organisation weitergeben / aus Datei hinzufügen (O6c) ---
  /** @type {null | "geben" | "nehmen"} */
  let weitergabeArt = $state(null);
  /** @param {"geben" | "nehmen"} art */
  async function weitergabeOeffnen(art) {
    orgMenuOffen = false;
    if (art === "nehmen" && !(await verlassenErlaubt())) return;
    weitergabeArt = art;
  }

  // --- Dialog: Organisation umbenennen (nur offene) ---
  /** @type {string | null} */
  let orgUmbId = $state(null);
  let orgUmbName = $state("");
  const orgUmbPruefung = $derived(namePruefen(orgUmbName, orgEintraege, orgUmbId));
  let orgUmbFehler = $state("");
  /** @param {{ id: string, name: string }} e */
  function orgUmbenennenFuer(e) {
    orgMenuOffen = false;
    orgUmbFehler = "";
    orgUmbId = e.id;
    orgUmbName = e.name;
  }
  async function orgUmbenennen(event) {
    event.preventDefault();
    if (!orgUmbPruefung.ok || !orgUmbId) return;
    const name = orgUmbPruefung.name;
    const ziel = orgUmbId === orgId ? daten : andereOrgs.find((x) => x.id === orgUmbId)?.daten;
    if (!ziel) return;
    // ZUERST der Ordner, erst danach der Name (wie beim Projekt): Klappt der
    // Umzug nicht, bleibt die Organisation unverändert.
    if (ziel.organisation.ordner) {
      try {
        ziel.organisation.ordner = await invoke("org_ordner_umbenennen", { org: orgUmbId, alt: ziel.organisation.ordner, name });
      } catch (e) {
        orgUmbFehler = `Der Ordner konnte nicht umbenannt werden, die Organisation bleibt unverändert. ${e}`;
        return;
      }
    }
    ziel.organisation.name = name;
    if (orgUmbId === orgId) await tresorSpeichern();
    else await speichernFuer(orgUmbId, ziel);
    orgUmbId = null;
    await bekannteAbgleichenUndSpeichern();
  }

  // --- Dialog: Organisation entfernen (nur offene, nicht die aktive) ---
  /** @type {null | { id: string, name: string }} */
  let orgEntfernenZiel = $state(null);
  let orgEntfernenFehler = $state("");
  async function orgEntfernen() {
    const ziel = orgEntfernenZiel;
    if (!ziel || ziel.id === orgId) return;
    orgEntfernenFehler = "";
    beschaeftigt = true;
    try {
      const datum = new Date().toISOString().slice(0, 10);
      await invoke("tresor_entfernen", { org: ziel.id, datum });
      andereOrgs = andereOrgs.filter((o) => o.id !== ziel.id);
      alleOrgIds = await invoke("tresor_liste").catch(() => alleOrgIds.filter((i) => i !== ziel.id));
      orgEntfernenZiel = null;
      await bekannteAbgleichenUndSpeichern();
    } catch (e) {
      orgEntfernenFehler = String(e);
    } finally {
      beschaeftigt = false;
    }
  }

  // Speichert den gesamten Datenstand verschlüsselt in den Tresor.
  // Danach sieht die Dispo-Automatik kurz nach, ob sich für Dispo 3000
  // etwas geändert hat (nur wenn gekoppelt, siehe dispoBald).
  async function tresorSpeichern() {
    await tresorSpeichernOhneDispo();
    dispoBald();
  }
  // Dasselbe ohne Dispo-Automatik – für die Automatik selbst, damit sie
  // sich nach dem Merken ihres Stands nicht noch einmal anstößt.
  async function tresorSpeichernOhneDispo() {
    await invoke("tresor_speichern", {
      org: orgId,
      daten: JSON.stringify($state.snapshot(daten)),
    });
  }

  // Fragebogen-Antworten gehören zum aktiven Projekt und damit in
  // den Tresor (Budget ist sensibel).
  async function fragebogenSpeichern(antworten) {
    aktivesProjekt.fragebogen = antworten;
    await tresorSpeichern();
  }

  // Entfernt das aktive Projekt endgültig. Ohne verbleibende Projekte
  // zeigt die App die Aufforderung, ein neues zu erstellen.
  async function projektLoeschen() {
    daten.projekte = daten.projekte.filter((p) => p.id !== daten.aktivesProjektId);
    daten.aktivesProjektId = daten.projekte[0]?.id ?? null;
    leereGruppenEntfernen(daten);
    loeschDialogOffen = false;
    await tresorSpeichern();
  }

  // Stammdaten ersetzen und verschlüsselt sichern.
  async function stammdatenSpeichern(neu) {
    daten.stammdaten = neu;
    await tresorSpeichern();
  }

  // Sammel-Formular des aktiven Projekts ersetzen und sichern.
  async function formularSpeichern(neu, bausteinTexte) {
    aktivesProjekt.formular = neu;
    if (bausteinTexte) bausteinTexteUebernehmen(aktivesProjekt.bausteine ?? [], bausteinTexte);
    await tresorSpeichern();
  }

  // Kostenfinanzplan des aktiven Projekts ersetzen und verschlüsselt
  // sichern. Die Excel wird hier bewusst NICHT geschrieben.
  async function kfpSpeichern(neu, bausteine) {
    aktivesProjekt.kfp = neu;
    if (bausteine) aktivesProjekt.bausteine = bausteine;
    // Ein entfernter Baustein verschwindet auch aus den Anträgen.
    abdeckungAufraeumen(aktivesProjekt);
    await tresorSpeichern();
  }

  // Belege des aktiven Projekts ersetzen und verschlüsselt sichern.
  // (Abrechnungs-Modus, Phase A1. Quellen folgen in Phase A4.)
  async function belegeSpeichern(neueBelege) {
    aktivesProjekt.abrechnung.belege = neueBelege;
    await tresorSpeichern();
  }

  // Gemeinsame Sachbericht-Vorlage des Projekts speichern.
  async function sachberichtSpeichern(text) {
    aktivesProjekt.abrechnung.sachbericht = text;
    await tresorSpeichern();
  }

  // Eigenen Sachbericht einer Geldquelle speichern (leer = Vorlage gilt).
  async function quelleSachberichtSpeichern(quelleId, text) {
    const q = aktivesProjekt.abrechnung.quellen.find((x) => x.id === quelleId);
    if (!q) return;
    q.sachbericht = text;
    await tresorSpeichern();
  }

  // Verwendungsnachweis einer Geldquelle als PDF bzw. Word erzeugen
  // (Phase A5). Baut die Abschnitte im Frontend und lässt Rust rendern.
  async function nachweisExport(quelleId, format) {
    const a = aktivesProjekt.abrechnung;
    const q = a.quellen.find((x) => x.id === quelleId);
    if (!q) return;
    const { titel, untertitel, abschnitte, anhaenge } = verwendungsnachweisAbschnitte(
      q,
      a.belege,
      aktivesProjekt.kfp,
      aktivesProjekt.name,
      sachberichtFuerQuelle(q, a.sachbericht),
      { bausteine: aktivesProjekt.bausteine ?? [], antraege: aktivesProjekt.antraege ?? {} }
    );
    const absender = daten.stammdaten ? absenderZeilen(daten.stammdaten) : [];
    const logo = daten.stammdaten?.logo || null;
    try {
      if (format === "word") {
        // Word kennt keinen eigenen Untertitel-Bereich: die Untertitel-Zeilen
        // als führenden Absatz voranstellen. Beleg-Anhänge gibt es nur im PDF.
        const wortAbschnitte = untertitel.length
          ? [{ ueberschrift: "", absaetze: untertitel, tabelle: [] }, ...abschnitte]
          : abschnitte;
        await invoke("verwendungsnachweis_word", {
          orgOrdner,
          projekt: aktivesProjekt.name,
          foerderer: q.name,
          titel,
          abschnitte: wortAbschnitte,
          logo,
        });
      } else {
        await invoke("verwendungsnachweis_pdf", {
          orgOrdner,
          projekt: aktivesProjekt.name,
          foerderer: q.name,
          titel,
          untertitel,
          absender,
          abschnitte,
          anhaenge,
          logo,
        });
      }
    } catch (e) {
      melden("Der Verwendungsnachweis konnte nicht erzeugt werden.\n" + e);
    }
  }

  // Geldquellen des aktiven Projekts ersetzen und sichern (Phase A4).
  async function quellenSpeichern(neueQuellen) {
    aktivesProjekt.abrechnung.quellen = neueQuellen;
    await tresorSpeichern();
  }

  // Eine Geldquelle entfernen UND ihre Zuordnungen aus allen Belegen
  // herausnehmen (sonst zeigten Belege auf eine nicht mehr existierende
  // Quelle).
  async function quelleEntfernen(quelleId) {
    const a = aktivesProjekt.abrechnung;
    a.quellen = a.quellen.filter((q) => q.id !== quelleId);
    for (const b of a.belege) {
      if (Array.isArray(b.zuordnungen)) {
        b.zuordnungen = b.zuordnungen.filter((z) => z.quelleId !== quelleId);
      }
    }
    await tresorSpeichern();
  }

  // Neue Kostenstelle (KFP-Kosten-Posten) aus der Beleg-Maske anlegen.
  // Gibt die neue Posten-ID zurück, die die Beleg-Maske gleich auswählt.
  async function kostenstelleAnlegen(kategorieIndex, bezeichnung, bausteinId = "") {
    const kat = aktivesProjekt.kfp?.kosten?.[kategorieIndex];
    if (!kat) return null;
    const id = neuePostenId();
    if (!Array.isArray(kat.posten)) kat.posten = [];
    kat.posten.push({ id, bezeichnung: bezeichnung.trim(), erlaeuterung: "", betrag: "", bausteinId });
    await tresorSpeichern();
    return id;
  }

  // --- Beleg-Dateien: lesbar benannt im Belegordner des Projekts ---
  // Datei wählen und (mit dem von der Komponente gebauten Namen) in den
  // Belegordner kopieren. Gibt { name, ext, groesse } zurück – die Komponente
  // merkt sich den Dateinamen am Beleg.
  async function belegDateiHinzufuegen(wunschname) {
    const pfad = await dateiWaehlen({
      title: "Beleg auswählen (PDF oder Bild)",
      multiple: false,
      filters: [{ name: "PDF oder Bild", extensions: ["pdf", "jpg", "jpeg", "png"] }],
    });
    if (!pfad) return null; // abgebrochen
    try {
      return await invoke("beleg_datei_hinzufuegen", {
        orgOrdner,
        projekt: aktivesProjekt.name,
        quelle: pfad,
        wunschname,
      });
    } catch (e) {
      melden("Die Datei konnte nicht hinzugefügt werden.\n" + e);
      return null;
    }
  }

  async function belegDateiOeffnen(name) {
    try {
      await invoke("beleg_datei_oeffnen", {
        orgOrdner,
        projekt: aktivesProjekt.name,
        name,
      });
    } catch (e) {
      melden("Die Datei konnte nicht geöffnet werden.\n" + e);
    }
  }

  async function belegDateiEntfernen(name) {
    await invoke("beleg_datei_entfernen", {
      orgOrdner,
      projekt: aktivesProjekt.name,
      name,
    });
  }

  // Den Belegordner des Projekts im Explorer öffnen.
  async function belegOrdnerOeffnen() {
    try {
      await invoke("beleg_ordner_oeffnen", {
        orgOrdner,
        projekt: aktivesProjekt.name,
      });
    } catch (e) {
      melden("Der Belegordner konnte nicht geöffnet werden.\n" + e);
    }
  }

  // „An Papierkram übergeben“: Belege + Dateien + Geldquellen dieses Projekts
  // als verschlüsselte .a3kuebergabe für die Buchhaltungs-App Papierkram 3000.
  // Das Manifest (was mitgeht) baut $lib/uebergabe.js, Rust (papierkram.rs)
  // liest die Belegdateien, verschlüsselt mit einem frischen Einmal-Code und
  // fragt, wohin gespeichert wird. Geht nie übers Netz.
  // Gibt { pfad, code } zurück oder null (Speichern abgebrochen).
  function papierkramManifest(quelle = aktivesProjekt) {
    const projekt = $state.snapshot(quelle);
    const nummern = belegNummern(projekt.abrechnung?.belege ?? [], projekt.kfp);
    const { manifest, dateien } = uebergabeManifest({
      organisation: { id: orgId ?? "", name: orgName(daten) },
      projekt,
      app: { name: "Antrag 3000", version: appVersion },
      jetzt: new Date().toISOString(),
      uebergabeId: crypto.randomUUID(),
      belegLabel: (b) => nummern.get(b.id) ?? "",
    });
    return { projekt, manifest, dateien };
  }

  // Papierkram 3000 ist noch nicht veröffentlicht. Bis dahin bleibt der Knopf
  // „An Papierkram übergeben“ in den Belegen ausgeblendet – sonst sähen
  // Nutzer:innen einen Knopf für eine App, die es noch nicht gibt. Ohne Knopf
  // kann auch niemand koppeln, also läuft die automatische Übergabe nie.
  // Zum Freischalten: auf true setzen UND im Handbuch (docs/handbuch.html)
  // die Regel „.nur-mit-papierkram { display: none }“ entfernen.
  const PAPIERKRAM_FREIGESCHALTET = false;

  async function papierkramUebergeben() {
    const { projekt, manifest, dateien } = papierkramManifest();
    return await invoke("papierkram_uebergeben", {
      orgOrdner,
      projekt: projekt.name,
      manifest: JSON.stringify(manifest),
      dateien,
      dateiname: uebergabeDateiname(projekt.name, new Date().toISOString().slice(0, 10)),
    });
  }

  // Stufe 2: Kopplung mit Papierkram auf DIESEM Computer (Postfach).
  // Der Kopplungs-Schlüssel steht nur im Tresor dieser Organisation
  // (daten.papierkram) – nie in Sync, Weitergabe oder Protokoll.
  // Reihenfolge beim Koppeln: annehmen (Rust liest nur) -> Schlüssel im
  // Tresor speichern -> erst dann bestätigen. So kennt Papierkram nie einen
  // Schlüssel, den Antrag 3000 nicht gespeichert hat.
  const papierkramKopplung = {
    get kopplung() {
      return daten?.papierkram ?? null;
    },
    postfachDa: () => invoke("papierkram_postfach_da"),
    /** @param {string} code */
    async koppeln(code) {
      // Organisation jetzt festhalten: Das Prüfen des Codes dauert ein paar
      // Sekunden. Wird inzwischen gewechselt (oder die App sperrt sich), gehört
      // der Schlüssel NICHT in die andere Organisation – wie bei Dispo.
      const d = daten;
      const id = orgId;
      if (!d || !id) throw new Error("Keine Organisation geöffnet.");
      const a = await invoke("papierkram_kopplung_annehmen", { code });
      if (daten !== d || orgId !== id) {
        throw new Error("Inzwischen ist eine andere Organisation offen. Bitte den Code dort eingeben, wo gekoppelt werden soll.");
      }
      const vorher = d.papierkram ?? null;
      const jetzt = new Date().toISOString();
      d.papierkram = { kopplung_id: a.kopplung_id, schluessel: a.schluessel, buchhaltung: a.buchhaltung, gekoppelt_am: jetzt };
      try {
        await speichernFuer(id, $state.snapshot(d));
      } catch (e) {
        d.papierkram = vorher;
        throw e;
      }
      try {
        await invoke("papierkram_kopplung_bestaetigen", {
          kopplungId: a.kopplung_id,
          schluessel: a.schluessel,
          organisation: { id, name: orgName(d) },
          appVersion,
          jetzt,
        });
      } catch (e) {
        // Nicht halb gekoppelt bleiben: Papierkram weiß noch nichts davon.
        // Das Angebot liegt noch – derselbe Code geht beim nächsten Versuch.
        d.papierkram = vorher;
        await speichernFuer(id, $state.snapshot(d)).catch(() => {});
        throw e;
      }
      // Gleich den ersten Stand aller Projekte mit Belegen hinüberschicken.
      papierkramAutomatisch();
      return a.buchhaltung;
    },
    // „📤 An Papierkram übergeben“ bei Kopplung: das aktive Projekt sofort.
    senden: () => papierkramProjektSenden(aktivesProjekt),
    // Projekte, die automatisch nicht hinübergingen [{name, text}].
    get fehler() {
      return pkFehlerJetzt;
    },
    async loesen() {
      daten.papierkram = null;
      await tresorSpeichern();
    },
  };

  // Prüfsumme des Übergabe-Stands (uebergabeStand). Gespeichert wird je
  // Projekt nur diese Prüfsumme in daten.papierkram.gesendet – damit
  // Antrag 3000 weiß, was Papierkram schon hat.
  async function papierkramAbdruck(manifest, dateien) {
    const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(uebergabeStand(manifest, dateien)));
    return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  // Ein Projekt ins Postfach legen und merken, welcher Stand gesendet ist.
  // `d` = die Daten, für die gesendet wird: Wechselt währenddessen die
  // Organisation (daten wird ersetzt) oder wird die Kopplung gelöst, wird
  // nichts gemerkt und nichts gespeichert.
  async function papierkramEinsLegen(d, k, p) {
    if (daten !== d) return { datei: null, nochGleich: false };
    const ordner = orgOrdner; // jetzt festhalten – nach einem await könnte er schon zur nächsten Organisation gehören
    const { projekt, manifest, dateien } = papierkramManifest(p);
    const abdruck = await papierkramAbdruck(manifest, dateien);
    if (daten !== d) return { datei: null, nochGleich: false };
    const datei = await invoke("papierkram_postfach_senden", {
      orgOrdner: ordner,
      projekt: projekt.name,
      projektId: String(projekt.id),
      manifest: JSON.stringify(manifest),
      dateien,
      kopplungId: k.kopplung_id,
      schluessel: k.schluessel,
    });
    const nochGleich = daten === d && d.papierkram?.kopplung_id === k.kopplung_id;
    if (nochGleich) {
      d.papierkram.gesendet = { ...(d.papierkram.gesendet ?? {}), [String(projekt.id)]: abdruck };
      pkFehlerSetzen(String(projekt.id), null);
    }
    return { datei, nochGleich };
  }

  // Automatisch nicht übergebene Projekte {projektId: {name, text}} – nur
  // für die Anzeige am Knopf (nicht im Tresor). Gilt für die Organisation,
  // für die gesendet wurde; beim Wechsel wird geleert.
  let pkFehler = $state({ org: null, liste: {} });
  function pkFehlerSetzen(id, f) {
    const liste = pkFehler.org === orgId ? { ...pkFehler.liste } : {};
    if (f) liste[id] = f;
    else delete liste[id];
    pkFehler = { org: orgId, liste };
  }

  async function papierkramProjektSenden(p) {
    const d = daten;
    const k = d?.papierkram;
    if (!k) throw new Error("Nicht mit Papierkram gekoppelt.");
    const { datei, nochGleich } = await papierkramEinsLegen(d, k, p);
    if (nochGleich) await tresorSpeichern().catch((e) => console.warn("Papierkram: Stand nicht gemerkt:", e));
    return datei;
  }
  const pkFehlerJetzt = $derived(pkFehler.org === orgId ? Object.values(pkFehler.liste) : []);

  // AUTOMATIK (Uebergabe-Format.md §6): Ist die Organisation gekoppelt und
  // Papierkram auf diesem Computer, geht jedes Projekt, dessen Stand sich
  // seit dem letzten Senden geändert hat, von selbst ins Postfach.
  // Wann: beim Verlassen der Abrechnung (Seite oder Projekt gewechselt) und
  // nach dem Entsperren (holt nach, was beim Schließen liegen blieb) und wenn
  // man aus der Abrechnung heraus zu einem anderen Fenster wechselt (z. B.
  // zu Papierkram).
  // Projekte ohne Belege und archivierte Projekte gehen nur mit, wenn sie
  // schon einmal gesendet wurden.
  // Fehler: Der Stand wird nicht gemerkt (nächstes Mal neuer Versuch), und
  // der Knopf „An Papierkram übergeben“ zeigt ⚠ mit dem Grund.
  let pkAutoLaeuft = null;
  let pkAutoNochmal = false;
  function papierkramAutomatisch() {
    if (pkAutoLaeuft) {
      pkAutoNochmal = true;
      return pkAutoLaeuft;
    }
    pkAutoLaeuft = (async () => {
      try {
        do {
          pkAutoNochmal = false;
          await papierkramAutoEinmal();
        } while (pkAutoNochmal);
      } finally {
        pkAutoLaeuft = null;
      }
    })();
    return pkAutoLaeuft;
  }

  async function papierkramAutoEinmal() {
    const d = daten;
    const k = d?.papierkram;
    if (!k) return;
    let da = false;
    try {
      da = await invoke("papierkram_postfach_da");
    } catch {
      da = false;
    }
    if (!da) return;
    let gemerkt = false;
    for (const p of [...(d.projekte ?? [])]) {
      if (daten !== d || d.papierkram?.kopplung_id !== k.kopplung_id) return;
      const id = String(p.id ?? "");
      if (!id) continue;
      const vorher = d.papierkram.gesendet?.[id];
      if (!vorher && (p.archiviert || !(p.abrechnung?.belege?.length > 0))) continue;
      try {
        const { manifest, dateien } = papierkramManifest(p);
        if ((await papierkramAbdruck(manifest, dateien)) === vorher) continue;
        const { nochGleich } = await papierkramEinsLegen(d, k, p);
        if (!nochGleich) return;
        gemerkt = true;
      } catch (e) {
        console.warn(`Papierkram: automatische Übergabe für „${p.name}“ nicht möglich:`, e);
        if (daten === d) pkFehlerSetzen(id, { name: String(p.name ?? ""), text: String(e?.message ?? e) });
      }
    }
    if (gemerkt && daten === d) await tresorSpeichern().catch((e) => console.warn("Papierkram: Stand nicht gemerkt:", e));
  }

  // Auslöser 1: Abrechnung verlassen (andere Seite oder anderes Projekt).
  const ABRECHNUNG_BEREICHE = new Set(["belege", "kostenstellen", "geldquellen", "zuteilung", "sachbericht"]);
  let pkVorher = { bereich: "", projekt: null };
  $effect(() => {
    const b = bereich;
    const pid = daten?.aktivesProjektId ?? null;
    const offen = ansicht === "offen";
    const verlassen = ABRECHNUNG_BEREICHE.has(pkVorher.bereich) && (!ABRECHNUNG_BEREICHE.has(b) || pid !== pkVorher.projekt);
    pkVorher = { bereich: b, projekt: pid };
    if (offen && verlassen) untrack(() => papierkramAutomatisch());
  });
  // Auslöser 2: nach dem Entsperren / Organisationswechsel nachholen.
  $effect(() => {
    if (ansicht === "offen" && orgId) untrack(() => papierkramAutomatisch());
  });
  // Auslöser 3: aus der Abrechnung heraus zu einem anderen Fenster wechseln.
  function papierkramFensterWeg() {
    if (ansicht === "offen" && ABRECHNUNG_BEREICHE.has(bereich) && daten?.papierkram) papierkramAutomatisch();
  }

  // ---------- Dispo 3000 (Phase D5-4) ----------
  // Kopplung mit Dispo 3000 (Theaterdisposition) auf DIESEM Computer. Dispo
  // bekommt den Stand aller nicht archivierten Projekte: Name, Titel,
  // Zeitraum, Ort/Beteiligte als Hinweistext und die Fristen
  // ($lib/dispoBruecke.js, Positivliste). Der Kopplungs-Schlüssel steht nur
  // im Tresor dieser Organisation (daten.dispo) – nie in Sync, Weitergabe
  // oder Protokoll. Logik: $lib/dispoKopplung.js.
  //
  // Seit Dispo 3000 veröffentlicht ist, für alle sichtbar (Entscheidung 7A).
  const DISPO_FREIGESCHALTET = true;

  // Das Manifest für Dispo. Die Förderungen: Katalog + vom Team geteilte;
  // eigene Förderungen nimmt jedes Projekt selbst mit (dispoBruecke.js).
  /** @param {any} d @param {string | null} id */
  function dispoManifest(d, id) {
    return projekteManifest({
      organisation: { id: id ?? "", name: orgName(d) },
      projekte: d.projekte ?? [],
      foerderungen: [...katalog.daten.foerderungen, ...katalog.geteilt],
      app: { name: "Antrag 3000", version: appVersion },
      jetzt: new Date().toISOString(),
      uebergabeId: neueId(),
    });
  }

  // Grund, warum zuletzt nicht automatisch gesendet werden konnte – nur für
  // die Anzeige (nicht im Tresor), gilt für die Organisation, für die
  // gesendet wurde.
  let dispoStatus = $state(/** @type {{org: string | null, fehler: string}} */ ({ org: null, fehler: "" }));
  const dispoFehlerJetzt = $derived(dispoStatus.org === orgId ? dispoStatus.fehler : "");

  // Ein Durchgang: Stand bauen, mit dem zuletzt gesendeten vergleichen,
  // bei Änderung in Dispos Postfach legen und den neuen Stand merken.
  // Gibt "gesendet" | "gleich" | "nicht-da" | "aus" zurück; Fehler werden
  // angezeigt und weitergeworfen. Wechselt währenddessen die Organisation
  // oder wird die Kopplung gelöst, wird nichts gemerkt und nichts gespeichert.
  async function dispoEinmal() {
    const d = daten;
    const id = orgId; // jetzt festhalten – nach einem await könnte er schon zur nächsten Organisation gehören
    const k = kopplungPruefen(d?.dispo);
    if (!d || !id || !k) return "aus";
    const nochGleich = () => daten === d && orgId === id && d.dispo?.kopplung_id === k.kopplung_id;
    try {
      const r = await abgleichen({ kopplung: k, manifest: dispoManifest(d, id), aufruf: invoke });
      if (!nochGleich()) return "aus";
      if (!r.neu) {
        dispoStatus = { org: id, fehler: "" };
        return "gleich";
      }
      if (!r.gesendet) return "nicht-da";
      d.dispo.gesendet = r.stand;
      d.dispo.gesendet_am = new Date().toISOString();
      dispoStatus = { org: id, fehler: "" };
      // Nicht gemerkt = beim nächsten Mal wird einfach noch einmal gesendet.
      await tresorSpeichernOhneDispo().catch((e) => console.warn("Dispo: Stand nicht gemerkt:", e));
      return "gesendet";
    } catch (e) {
      console.warn("Dispo: Projekte nicht gesendet:", e);
      if (nochGleich()) dispoStatus = { org: id, fehler: String(/** @type {any} */ (e)?.message ?? e) };
      throw e;
    }
  }

  // ---- Zahlen von Dispo für den Sachbericht (Phase D5-8, $lib/dispoZahlen.js) ----
  // Dispo legt sie auf Knopfdruck in UNSER Postfach. Hier: abholen, streng
  // prüfen, je Projekt in projekt.dispoZahlen merken (Tresor), DANN die
  // Datei entfernen – so geht nichts verloren, wenn das Speichern scheitert.
  // Ist nichts Neues dabei, wird nicht gespeichert (sonst liefe Speichern ->
  // Automatik -> Abholen -> Speichern im Kreis, wenn eine Datei nicht weggeht).
  let dispoZahlenStatus = $state(/** @type {{org: string | null, fehler: string}} */ ({ org: null, fehler: "" }));
  const dispoZahlenFehlerJetzt = $derived(dispoZahlenStatus.org === orgId ? dispoZahlenStatus.fehler : "");
  async function dispoZahlenHolen() {
    const d = daten;
    const id = orgId;
    const k = kopplungPruefen(d?.dispo);
    if (!d || !id || !k) return;
    const nochGleich = () => daten === d && orgId === id && d.dispo?.kopplung_id === k.kopplung_id;
    try {
      const r = await dispoZahlenAbholen({ daten: $state.snapshot(d), kopplung: k, aufruf: invoke, jetzt: new Date().toISOString() });
      if (!nochGleich()) return;
      if (r.neu.length) {
        dispoZahlenEintragen(d, r.neu);
        await tresorSpeichernOhneDispo();
      }
      if (!nochGleich()) return;
      dispoZahlenStatus = { org: id, fehler: r.fehler.join(" ") };
      // Erst nach dem Speichern aufräumen. Klappt es nicht: beim nächsten
      // Mal erkennt abholen() die Datei als schon übernommen.
      for (const name of [...r.entfernen, ...r.neu.map((n) => n.name)]) {
        await invoke("dispo_postfach_entfernen", { kopplungId: k.kopplung_id, name }).catch(() => {});
      }
    } catch (e) {
      console.warn("Dispo: Zahlen nicht abgeholt:", e);
      if (nochGleich()) dispoZahlenStatus = { org: id, fehler: String(/** @type {any} */ (e)?.message ?? e) };
    }
  }
  // ---- Vorschlag „Auch mit dem Team verbinden?“ (K2b, $lib/teamKonto.js) ----
  // Dispo legt ihn in UNSER Postfach. Hier wird nur nachgesehen (kein Netz);
  // verbunden wird erst nach dem Klick in der Karte TeamVorschlag.svelte.
  let teamEingang = $state(/** @type {{org: string | null, vorschlag: any, fehler: string}} */ ({ org: null, vorschlag: null, fehler: "" }));
  const teamEingangJetzt = $derived(teamEingang.org === orgId && kopplungPruefen(daten?.dispo) ? teamEingang : { vorschlag: null, fehler: "" });
  const teamVorschlagNeu = $derived(["offen", "unterbrochen"].includes(teamKonto.vorschlagStand(daten, teamEingangJetzt.vorschlag) ?? ""));
  async function teamVorschlagHolen() {
    const d = daten;
    const id = orgId;
    const k = kopplungPruefen(d?.dispo);
    if (!d || !id || !k) return;
    /** @type {any} */
    let vorschlag = null;
    let grund = "";
    try {
      vorschlag = await invoke("team_vorschlag_lesen", { kopplungId: k.kopplung_id, schluessel: k.schluessel });
    } catch (e) {
      grund = String(/** @type {any} */ (e)?.message ?? e);
    }
    if (daten !== d || orgId !== id) return;
    // Schon eingelöst, nur das Weglegen klappte nicht: jetzt nachholen.
    if (teamKonto.vorschlagStand(d, vorschlag) === "erledigt") {
      await invoke("team_vorschlag_entfernen", { kopplungId: k.kopplung_id }).catch(() => {});
      vorschlag = null;
    }
    teamEingang = { org: id, vorschlag, fehler: grund };
  }
  /** Netz-Fehler für diese Karten verständlich machen; `grund` bleibt dran. */
  async function teamNetz(/** @type {string} */ befehl, /** @type {any} */ args) {
    try {
      return await netzAufrufGlobal(befehl, args);
    } catch (e) {
      const f = /** @type {any} */ (e);
      throw Object.assign(new Error(netzFehlerText(f?.message ?? f)), { grund: f?.grund ?? null });
    }
  }
  /** Alles festhalten, bevor gewartet wird: Die Antwort gehört zu DIESER Organisation. */
  function teamUmgebung() {
    const id = orgId;
    const kopplung = kopplungPruefen(daten?.dispo);
    const speichern = teamKonto.sicherSpeichern((fn) => inOrgSchreiben(id, fn));
    return { id, daten, kopplung, speichern, aufruf: invoke, netz: teamNetz };
  }
  const teamVorschlag = {
    get daten() {
      return daten;
    },
    get vorschlag() {
      return teamEingangJetzt.vorschlag;
    },
    get fehler() {
      return teamEingangJetzt.fehler;
    },
    /** @param {any} vorschlag */
    async verbinden(vorschlag) {
      const u = teamUmgebung();
      if (!u.kopplung) throw new Error("Nicht mit Dispo 3000 gekoppelt.");
      await teamKonto.verbinden({ ...u, kopplung: u.kopplung, vorschlag, jetzt: new Date().toISOString() });
      await teamVorschlagHolen();
      if (orgId === u.id) await verbindungPruefen();
    },
    async ablehnen() {
      await teamKonto.ablehnen(teamUmgebung());
      await teamVorschlagHolen();
    },
    pruefen: (/** @type {string} */ erwartet = "") => teamKonto.pruefen({ daten, erwartet, netz: teamNetz }),
  };
  async function teamWiederVerbinden() {
    const u = teamUmgebung();
    const satz = await teamKonto.wiederVerbinden({ ...u, publicUrl: daten.einzelServer });
    ausweisGeprueft.delete(/** @type {string} */ (u.id));
    if (orgId === u.id) await verbindungPruefen();
    return satz;
  }

  // Im Sachbericht angesehen: „neu“ weg (Hinweis in der Seitenleiste).
  async function dispoZahlenGesehen() {
    const p = aktivesProjekt;
    if (!p?.dispoZahlen || p.dispoZahlen.neu !== true) return;
    p.dispoZahlen.neu = false;
    await tresorSpeichern().catch((e) => console.warn("Dispo: „gesehen“ nicht gemerkt:", e));
  }
  const dispoZahlenNeu = $derived(DISPO_FREIGESCHALTET && zahlenVon(aktivesProjekt)?.neu === true);

  // AUTOMATIK: nach dem Koppeln, nach dem Entsperren / Organisationswechsel
  // und kurz nach jedem Speichern. Läuft schon ein Durchgang, folgt genau
  // einer danach (nichts geht verloren, nichts läuft doppelt). Jeder
  // Durchgang holt zuerst Zahlen ab (D5-8) und sendet dann die Projekte.
  /** @type {Promise<void> | null} */
  let dispoLaeuft = null;
  let dispoNochmal = false;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let dispoTimer = undefined;
  function dispoAutomatisch() {
    if (!DISPO_FREIGESCHALTET) return Promise.resolve();
    if (dispoLaeuft) {
      dispoNochmal = true;
      return dispoLaeuft;
    }
    dispoLaeuft = (async () => {
      try {
        do {
          dispoNochmal = false;
          await teamVorschlagHolen(); // fängt Fehler selbst ab (stehen in der Karte)
          await dispoZahlenHolen(); // ebenso
          await dispoEinmal().catch(() => {}); // Fehler stehen schon in der Karte
        } while (dispoNochmal);
      } finally {
        dispoLaeuft = null;
      }
    })();
    return dispoLaeuft;
  }
  // Nach dem Speichern: 1,5 s warten – wer gerade tippt, speichert oft
  // mehrmals hintereinander; gesendet wird dann nur einmal.
  function dispoBald() {
    if (!DISPO_FREIGESCHALTET || !daten?.dispo) return;
    clearTimeout(dispoTimer);
    dispoTimer = setTimeout(() => {
      dispoTimer = undefined;
      dispoAutomatisch();
    }, 1500);
  }
  // Auslöser: nach dem Entsperren / Organisationswechsel nachholen (mit
  // derselben kurzen Wartezeit – dann sind auch die vom Team geteilten
  // Förderer schon eingetragen).
  $effect(() => {
    if (ansicht === "offen" && orgId) untrack(() => dispoBald());
  });
  // Zahlen von Dispo: auch beim Öffnen des Sachberichts und wenn das Fenster
  // wieder nach vorn kommt (Dispo läuft daneben, D5-8).
  $effect(() => {
    if (ansicht === "offen" && bereich === "sachbericht") untrack(() => dispoBald());
  });
  function dispoFensterVorn() {
    if (ansicht === "offen") dispoBald();
  }

  // Für die Karte auf der Seite Stammdaten & Team (DispoVerbindung.svelte).
  // Reihenfolge beim Koppeln wie bei Papierkram: annehmen (Rust liest nur)
  // -> Schlüssel im Tresor speichern -> erst dann bestätigen. So kennt Dispo
  // nie einen Schlüssel, den Antrag 3000 nicht gespeichert hat.
  const dispoKopplung = {
    get kopplung() {
      return kopplungPruefen(daten?.dispo);
    },
    get fehler() {
      return [dispoFehlerJetzt, dispoZahlenFehlerJetzt].filter(Boolean).join(" ");
    },
    get zuletzt() {
      return kopplungPruefen(daten?.dispo)?.gesendet_am ?? "";
    },
    da: () => invoke("dispo_da"),
    /** @param {string} code */
    async koppeln(code) {
      // Organisation jetzt festhalten: Das Prüfen des Codes dauert ein paar
      // Sekunden – wird inzwischen gewechselt, gehört der Schlüssel NICHT in
      // die andere Organisation.
      const d = daten;
      const id = orgId;
      if (!d || !id) throw new Error("Keine Organisation geöffnet.");
      if (kopplungPruefen(d.dispo)) throw new Error("Diese Organisation ist schon mit Dispo 3000 gekoppelt.");
      const a = await invoke("dispo_kopplung_annehmen", { code });
      if (daten !== d || orgId !== id) {
        throw new Error("Inzwischen ist eine andere Organisation offen. Bitte den Code dort eingeben, wo gekoppelt werden soll.");
      }
      const jetzt = new Date().toISOString();
      const neu = kopplungAusAngebot(a, jetzt);
      const vorher = d.dispo ?? null;
      d.dispo = neu;
      try {
        await speichernFuer(id, $state.snapshot(d));
      } catch (e) {
        d.dispo = vorher;
        throw e;
      }
      try {
        await invoke("dispo_kopplung_bestaetigen", {
          kopplungId: neu.kopplung_id,
          schluessel: neu.schluessel,
          organisation: { id, name: orgName(d) },
          appVersion,
          jetzt,
        });
      } catch (e) {
        // Nicht halb gekoppelt bleiben: Dispo weiß noch nichts davon. Das
        // Angebot liegt noch – derselbe Code geht beim nächsten Versuch.
        d.dispo = vorher;
        await speichernFuer(id, $state.snapshot(d)).catch(() => {});
        throw e;
      }
      // Gleich den ersten Stand aller Projekte hinüberschicken.
      dispoAutomatisch();
      return neu.organisation;
    },
    // „Jetzt senden“: wartet einen laufenden Durchgang ab, dann einer mit
    // Fehlermeldung an den Knopf. Solange er läuft, gilt er als „läuft“ –
    // die Automatik wartet dann und kommt danach dran (nie zwei Durchgänge
    // gleichzeitig, beide schreiben dieselbe Datei).
    async senden() {
      while (dispoLaeuft) await dispoLaeuft;
      if (!kopplungPruefen(daten?.dispo)) throw new Error("Nicht mit Dispo 3000 gekoppelt.");
      const lauf = dispoEinmal();
      dispoLaeuft = lauf.then(
        () => {},
        () => {},
      ).finally(() => {
        dispoLaeuft = null;
        if (dispoNochmal) dispoAutomatisch();
      });
      return await lauf;
    },
    async loesen() {
      daten.dispo = null;
      dispoStatus = { org: orgId, fehler: "" };
      await tresorSpeichernOhneDispo();
    },
  };

  // Excel des Kostenfinanzplans NUR auf ausdrücklichen Wunsch erzeugen.
  // Sie liegt danach unverschlüsselt im Projektordner. Gibt den Pfad
  // zurück. (Datensouveränität: bewusste, informierte Entscheidung.)
  async function kfpExcelErzeugen(kfpDaten, bausteine = []) {
    return await invoke("kfp_excel_schreiben", {
      orgOrdner,
      projekt: aktivesProjekt.name,
      kfp: kfpExport(kfpDaten, bausteine),
    });
  }

  // Merkt pro Projekt, dass der Sensibel-Hinweis nicht mehr nötig ist.
  async function kfpHinweisMerken() {
    aktivesProjekt.kfpHinweisAusblenden = true;
    await tresorSpeichern();
  }

  // Word aus dem Sammel-Formular im PROJEKT-Ordner erzeugen – ohne
  // Stammdaten, ohne KFP. Bekommt die aktuell im Formular angezeigten
  // Daten übergeben (auch ungespeicherte Änderungen auf dem Bildschirm).
  async function formularWordErzeugen(formularDaten) {
    const { titel, warnhinweis, abschnitte } = formularWordBauen(
      formularDaten,
      aktivesProjekt.name
    );
    await invoke("formular_word_erzeugen", {
      orgOrdner,
      projekt: aktivesProjekt.name,
      titel,
      warnhinweis,
      abschnitte,
      logo: daten.stammdaten?.logo || null,
    });
  }

  // Dokument zu einem Checklisten-Punkt hochladen: Datei wählen, von
  // Rust in [Projekt]/[Förderer]/Dateien/ kopieren und einheitlich
  // umbenennen. Gibt den neuen Dateinamen zurück (oder null).
  async function dokumentHochladen(foerderungName, dokumentart) {
    const pfad = await dateiWaehlen({
      title: "Dokument auswählen (PDF oder Bild)",
      multiple: false,
      filters: [{ name: "PDF oder Bild", extensions: ["pdf", "jpg", "jpeg", "png"] }],
    });
    if (!pfad) return null; // abgebrochen
    try {
      return await invoke("dokument_hochladen", {
        orgOrdner,
        projekt: aktivesProjekt.name,
        foerderung: foerderungName,
        dokumentart,
        quelle: pfad,
      });
    } catch (e) {
      melden("Das Dokument konnte nicht hochgeladen werden.\n" + e);
      return null;
    }
  }

  // Baut die Aufruf-Argumente fürs Antrags-PDF (Stammblatt, Formular,
  // KFP, Anhang-Liste + hochgeladene Dateien dieser Förderung).
  function pdfArgs(foerderung) {
    const antrag = aktivesProjekt.antraege[foerderung.id];
    const { titel, absender, abschnitte, anhaenge } = antragsPdfBauen(
      $state.snapshot(daten.stammdaten),
      $state.snapshot(aktivesProjekt.formular),
      $state.snapshot(aktivesProjekt.kfp),
      $state.snapshot(foerderung),
      $state.snapshot(antrag?.checkliste ?? []),
      {
        abdeckung: abdeckungVon($state.snapshot(antrag), $state.snapshot(aktivesProjekt.bausteine ?? [])),
        bausteine: $state.snapshot(aktivesProjekt.bausteine ?? []),
      }
    );
    return { orgOrdner, projekt: aktivesProjekt.name, foerderung: foerderung.name, titel, absender, abschnitte, anhaenge, logo: daten.stammdaten?.logo || null };
  }

  // Vorschau erzeugen und im PDF-Programm öffnen.
  async function antragsPdfVorschau(foerderung) {
    try {
      await invoke("antrags_pdf_vorschau", pdfArgs(foerderung));
      return true;
    } catch (e) {
      melden("Die Vorschau konnte nicht erstellt werden.\n" + e);
      return false;
    }
  }

  // Endgültiges PDF in den Förderer-Ordner speichern. Gibt den Pfad zurück.
  async function antragsPdfSpeichern(foerderung) {
    try {
      return await invoke("antrags_pdf_speichern", pdfArgs(foerderung));
    } catch (e) {
      melden("Das Antrags-PDF konnte nicht gespeichert werden.\n" + e);
      return null;
    }
  }

  // --- Team-Synchronisation (Phase 2) ---
  // Zugangs-Paket laden: Datei wählen, in Rust prüfen (Ausweis +
  // Gerätename aus dem Zertifikat), verschlüsselt im Tresor ablegen.
  async function zugangspaketLaden() {
    const id = orgId; // Team gehört zu DIESER Organisation (siehe inOrgSchreiben)
    const pfad = await dateiWaehlen({
      title: "Zugangs-Paket wählen",
      multiple: false,
      filters: [{ name: "Zugangs-Paket", extensions: ["a3kpaket"] }],
    });
    if (!pfad) return null;
    try {
      const info = await invoke("zugangspaket_pruefen", { pfad });
      await inOrgSchreiben(id, (d) => zugangSetzen(d, info));
      return info;
    } catch (e) {
      melden("Das Zugangs-Paket konnte nicht geladen werden.\n" + e);
      return null;
    }
  }

  // Verbindungstest gegen den Team-Server (mTLS GET /api/health).
  // automatisch: true, wenn nicht durch einen Klick ausgelöst (Protokoll).
  async function syncVerbindungTesten(automatisch = false) {
    if (!daten.sync) return { ok: false, fehler: "Kein Zugangs-Paket geladen." };
    try {
      const ok = await netzAufruf("sync_health", {
        adresse: daten.sync.adresse,
        ausweisPem: daten.sync.ausweisPem,
        caPem: daten.sync.caPem ?? "",
      }, { automatisch });
      return { ok, fehler: ok ? null : "Der Team-Server antwortet, aber nicht wie erwartet. Versuche es später noch einmal." };
    } catch (e) {
      return { ok: false, fehler: netzFehlerText(e), wartung: istWartung(e) };
    }
  }

  // „Verbindung trennen“: Der Ausweis ruht nur ($lib/teamKonto.js).
  async function teamTrennen() {
    const { speichern } = teamUmgebung();
    syncLoopStoppen();
    while (tickAktiv) await warten(100); // der laufende Takt schreibt noch in daten.sync
    syncVerbunden = false;
    syncMeldung = null;
    zuletztGeprueft = null;
    await speichern(teamKonto.trennen);
  }

  // --- Gehostetes Modell (Schritt 4b): Einladung annehmen / Mitglied einladen ---
  // Neues Gerät: Einladungs-Datei wählen und kopiersicher verbinden. Der
  // Geräteschlüssel entsteht dabei LOKAL (in Rust) und verlässt das Gerät nie;
  // gesendet wird nur der öffentliche Teil, zurück kommt der signierte Ausweis.
  async function einladungAnnehmen(geraetName) {
    const id = orgId; // Team gehört zu DIESER Organisation (siehe inOrgSchreiben)
    const name = (geraetName || "").trim();
    if (!name) return null;
    const pfad = await dateiWaehlen({
      title: "Einladung wählen",
      multiple: false,
      filters: [{ name: "Einladung", extensions: ["a3keinladung", "json"] }],
    });
    if (!pfad) return null;
    try {
      const einl = await invoke("einladung_lesen", { pfad });
      const info = await netzAufruf("enroll_annehmen", {
        enrollUrl: einl.enroll_url,
        syncAdresse: einl.sync_adresse,
        caPem: einl.ca_pem ?? "",
        token: einl.token,
        geraetName: name,
      });
      await inOrgSchreiben(id, (d) => zugangSetzen(d, info));
      return info;
    } catch (e) {
      melden("Die Einladung konnte nicht angenommen werden.\n" + netzFehlerText(e));
      return null;
    }
  }

  // Eigentümer: eine Einladung für ein weiteres Gerät erstellen und als Datei
  // speichern (offline weitergeben – der Einmal-Code ist wie ein Schlüssel).
  async function mitgliedEinladen(enrollUrl, geraetName) {
    if (!daten.sync) return null;
    const url = (enrollUrl || "").trim();
    if (!url) {
      melden("Bitte die öffentliche Verbindungs-Adresse angeben (z. B. https://sync.antrag3000.de).");
      return null;
    }
    const sicher = ((geraetName || "").trim().replace(/[^A-Za-z0-9_.-]/g, "_")) || "einladung";
    const ziel = await dateiSpeichern({
      title: "Einladung speichern",
      defaultPath: sicher + ".a3keinladung",
      filters: [{ name: "Einladung", extensions: ["a3keinladung"] }],
    });
    if (!ziel) return null;
    try {
      const erg = await netzAufruf("einladung_erstellen", {
        syncAdresse: daten.sync.adresse,
        ausweisPem: daten.sync.ausweisPem,
        caPem: daten.sync.caPem ?? "",
        enrollUrl: url,
        geraetName: (geraetName || "").trim(),
        ziel,
      });
      melden(
        "Einladung gespeichert:\n" + ziel +
        "\n\nGib die Datei offline an das neue Gerät weiter (z. B. USB) – nicht per Mail." +
        "\nSie ist nur EINMAL nutzbar" + (erg?.ablauf ? " und läuft am " + erg.ablauf + " ab." : "."),
      );
      return erg;
    } catch (e) {
      melden("Die Einladung konnte nicht erstellt werden.\n" + e);
      return null;
    }
  }

  // Eigenes Team erstellen (gehostet, ohne Konto/E-Mail): erzeugt lokal den
  // Schlüssel, bootstrappt am Server ein neues Konto und wird dessen Eigentümer.
  // Fehler wirft sie weiter: Der Satz (z. B. „nur auf Einladung“) steht dann
  // direkt beim Feld für den Gründungs-Code.
  async function teamErstellen(teamUrl, syncAdresse, caPem, teamName, geraetName, gruendungsCode = "") {
    const id = orgId; // Team gehört zu DIESER Organisation (siehe inOrgSchreiben)
    try {
      const info = await netzAufruf("team_erstellen", {
        teamUrl,
        syncAdresse,
        caPem: caPem ?? "",
        teamName,
        geraetName,
        gruendungsCode,
      });
      await inOrgSchreiben(id, (d) => zugangSetzen(d, info));
      return info;
    } catch (e) {
      throw new Error(netzFehlerText(/** @type {any} */ (e)?.message ?? e));
    }
  }

  // Eigentümer: die Team-Geräte auflisten bzw. sperren/entsperren.
  async function mitgliederHolen() {
    if (!daten.sync) return null;
    try {
      const roh = await netzAufruf("mitglieder_holen", {
        syncAdresse: daten.sync.adresse,
        ausweisPem: daten.sync.ausweisPem,
        caPem: daten.sync.caPem ?? "",
      });
      return JSON.parse(roh);
    } catch (e) {
      melden("Die Mitglieder konnten nicht geladen werden.\n" + e);
      return null;
    }
  }
  async function mitgliedStatusSetzen(geraetId, status) {
    if (!daten.sync) return false;
    try {
      await netzAufruf("mitglied_status_setzen", {
        syncAdresse: daten.sync.adresse,
        ausweisPem: daten.sync.ausweisPem,
        caPem: daten.sync.caPem ?? "",
        geraetId,
        status,
      });
      return true;
    } catch (e) {
      melden("Der Status dieses Geräts ließ sich nicht ändern.\n" + e);
      return false;
    }
  }

  // --- Etappe 4b/4c: Fortlaufender Abgleich (Start/Stopp) ---
  // Nach dem Start synchronisiert die App von selbst weiter: in einem
  // kurzen Takt werden GEÄNDERTE eigene Projekte hochgeladen und das
  // Team-Board geholt. Echte "Echtzeit" über eine Dauerverbindung
  // (WebSocket/SSE) wäre für ein Board, das sich nur wenige Male am Tag
  // ändert, unverhältnismäßig: persistente mTLS-Verbindung, Server-Push,
  // Reconnect-Logik. Ein 10-Sekunden-Takt fühlt sich live an und hält die
  // NAS-Last winzig (im Ruhezustand 1 kleine Abfrage alle 10 s, sonst
  // nichts). Der Wert ist eine Konstante und leicht anzupassen.
  const SYNC_INTERVALL_MS = 10000;

  let syncLaeuft = $state(false);    // läuft die Dauer-Synchronisation?
  let syncVerbunden = $state(false); // stand die Verbindung beim letzten Versuch?
  let syncMeldung = $state(null);    // { art: "ok"|"warn"|"info", text }
  let zuletztGeprueft = $state(null); // Zeitpunkt des letzten Takts (Liveness)
  let syncTimer = null;              // Handle des nächsten Takts (kein $state)
  // Kurze Server-Wartung (Server wird gerade neu gebaut): ruhiger Hinweis statt
  // „nicht erreichbar“. Nach WARTUNG_MAX_MS gilt es als normale Störung.
  let syncWartung = $state(false);
  let wartung = { seit: 0, zuletzt: 0, aktiv: false }; // siehe wartungStand
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let wartungUhr;                    // nächster Versuch bzw. Ablauf des Hinweises
  /** @param {boolean} gemeldet  Meldete der letzte Versuch eine Wartung? */
  function wartungMerken(gemeldet) {
    clearTimeout(wartungUhr);
    wartung = wartungStand(wartung, gemeldet, Date.now());
    syncWartung = wartung.aktiv;
  }
  let tickAktiv = false;            // verhindert überlappende Takte

  // --- Statusanzeige im Header (kleiner farbiger Punkt) ---
  // rot: offline · blau: online, aber kein Team eingerichtet ·
  // orange: online, Team eingerichtet, Server zurzeit nicht erreichbar ·
  // grün: online und mit dem Team verbunden.
  let online = $state(typeof navigator !== "undefined" ? navigator.onLine : true);
  $effect(() => {
    if (typeof window === "undefined") return;
    const auf = () => {
      online = true;
      // Wieder im Netz: Server-Erreichbarkeit erneut prüfen (für den Punkt) –
      // nur bei „Automatisch" (Datenschutz-Wahl, Paket 5).
      if (daten?.sync && !syncLaeuft && daten.netzModus === "auto") verbindungPruefen(true).catch(() => {});
    };
    const ab = () => {
      online = false;
      syncVerbunden = false;
    };
    window.addEventListener("online", auf);
    window.addEventListener("offline", ab);
    return () => {
      window.removeEventListener("online", auf);
      window.removeEventListener("offline", ab);
    };
  });

  // kurz: steht als Wort in der Kopfleiste (nicht nur als Farbpunkt);
  // text: ausführlich im Tooltip.
  let verbindungsStatus = $derived(
    !online
      ? { klasse: "rot", kurz: "Offline", text: "Offline – keine Netzwerkverbindung" }
      : daten?.modus === "einzel"
        ? { klasse: "blau", kurz: "Online", text: "Einzelplatz – online" }
        : !daten?.sync
          ? { klasse: "blau", kurz: "Online", text: "Online, nicht mit einem Team verbunden" }
          : syncVerbunden
            ? { klasse: "gruen", kurz: "Team verbunden", text: "Online und mit dem Team verbunden" }
            : syncWartung
              ? { klasse: "orange", kurz: "Server wird aktualisiert", text: "Der Server wird gerade aktualisiert. Deine Daten sind sicher auf diesem Rechner." }
            : { klasse: "orange", kurz: "Server nicht erreichbar", text: "Online, Server zurzeit nicht erreichbar" }
  );

  // Wie lange ist die letzte Sicherung her? Steht in der Seitenleiste und
  // erinnert nach 30 Tagen auch auf der Übersicht (sicherungsAlter.js).
  let sicherungStand = $derived(sicherungsAlter(daten?.sicherung));
  // Nach einer erfolgreichen Sicherung: Tag vermerken (verschlüsselt im Tresor
  // dieser Organisation).
  async function sicherungVermerken() {
    if (!daten) return;
    daten.sicherung = { ...(daten.sicherung ?? {}), zuletzt: heuteIso() };
    await tresorSpeichern();
  }
  // Versionsnummer für die Fußzeile der Seitenleiste.
  let appVersion = $state("");

  // Einmaliger Verbindungstest; aktualisiert syncVerbunden und gibt das
  // {ok, fehler}-Ergebnis zurück (von "Verbindung testen" genutzt).
  // Nur ein echtes true gilt als automatisch (Klick-Handler reichen sonst
  // womöglich ein Ereignis-Objekt durch).
  async function verbindungPruefen(automatisch = false) {
    if (!daten?.sync) {
      syncVerbunden = false;
      return { ok: false, fehler: "Kein Zugangs-Paket geladen." };
    }
    const id = orgId;
    const r = await syncVerbindungTesten(automatisch === true);
    // Inzwischen umgeschaltet? Dann gilt der Punkt nicht für die jetzige.
    if (orgId !== id) return r;
    syncVerbunden = !!r.ok;
    wartungMerken(!!r.wartung);
    if (r.wartung && !syncWartung) {
      return { ok: false, fehler: "Der Team-Server antwortet seit einigen Minuten nicht. Bitte versuche es später noch einmal." };
    }
    if (syncWartung && !syncLaeuft) {
      // Nur bei „Automatisch" fragt die App von selbst nochmal nach. Bei „Nur
      // auf Knopfdruck" (Datenschutz-Wahl) läuft bloß der Hinweis ab.
      wartungUhr = daten.netzModus === "auto"
        ? setTimeout(() => {
            if (orgId === id && daten?.sync && daten.netzModus === "auto" && online && !syncLaeuft) verbindungPruefen(true).catch(() => {});
          }, WARTUNG_NOCHMAL_MS)
        : setTimeout(() => wartungMerken(false), WARTUNG_MAX_MS);
    }
    return r;
  }

  // Etappe 5: stille Update-Prüfung beim Start. Bei einer gefundenen,
  // gültig signierten neuen Version öffnet sich der Update-Dialog; jeder
  // Fehler (z. B. Server nicht erreichbar) wird bewusst verschluckt.
  // Vor dem Neustart (aus dem Update-Dialog) merken, was in der neuen Version
  // neu ist. Wird verschlüsselt im Tresor abgelegt und beim nächsten Start
  // einmalig angezeigt.
  async function updateHinweisMerken(version, notes) {
    if (!daten) return;
    daten.updateHinweis = { version, notes: notes || "" };
    await tresorSpeichern();
  }

  // Beim Öffnen: Gibt es einen gemerkten Update-Hinweis, der zur JETZT
  // laufenden Version passt? Dann einmalig "Was ist neu?" zeigen. Danach
  // (oder wenn veraltet) den Hinweis entfernen, damit er nicht wiederkehrt.
  async function wasIstNeuPruefen() {
    if (!daten?.updateHinweis) return;
    let aktuell = "";
    try { aktuell = await getVersion(); } catch { return; }
    if (daten.updateHinweis.version === aktuell) {
      wasIstNeu = { version: aktuell, notes: daten.updateHinweis.notes || "" };
    }
    delete daten.updateHinweis;
    await tresorSpeichern();
  }

  async function updateStillPruefen() {
    if (updateGeprueft) return;
    // Auf macOS gibt es kein Tauri-Selbstupdate (latest.json kennt nur Windows);
    // der macOS-Hinweis läuft separat über macUpdatePruefen(). OS notfalls hier
    // ermitteln, falls diese Prüfung vor nachEntsperren läuft (Erst-Aktivierung).
    if (!istMac) istMac = await invoke("ist_macos").catch(() => false);
    if (istMac) return;
    updateGeprueft = true;
    try {
      const u = await netzMit("app_update_pruefen", () => appUpdateCheck(), { ziel: UPDATE_SERVER, automatisch: true });
      if (u) {
        try { await u.close(); } catch { /* Handle freigeben */ }
        // Dialog prüft selbst erneut und zeigt Details – diese zweite
        // Prüfung hat ebenfalls niemand angeklickt (Protokoll: automatisch).
        updateAutomatisch = true;
        updateOffen = true;
      }
    } catch {
      /* still: kein Update-Server erreichbar o. Ä. */
    }
  }

  // macOS hat kein Selbst-Update (Pilot unsigniert). Stattdessen still ueber
  // die TLS-verifizierte Verbindung nach einer neueren Version schauen und –
  // falls vorhanden – einen Hinweis mit Download-Link + Pruefsumme zeigen.
  // Auf Windows/Linux liefert der Rust-Befehl immer null (kein Hinweis) –
  // dort gar nicht erst aufrufen, damit das Verbindungsprotokoll keine
  // Verbindung zeigt, die nie stattfand.
  async function macUpdatePruefen(manuell = false) {
    if (!istMac) return;
    try {
      const info = await netzAufruf("mac_update_pruefen", {}, { automatisch: !manuell });
      // Nur zeigen, wenn Version da UND der Download-Link auf den eigenen
      // Update-Ort zeigt (macOS-Builds sind unsigniert, Befund D-04).
      if (info && info.version && macDownloadUrl(info.url)) {
        macUpdate = info;
      } else if (manuell) {
        melden("Du hast die neueste Version. Auf macOS meldet sich ein Update als Hinweis mit Download-Link, sobald eine neuere Version vorliegt.");
      }
    } catch {
      if (manuell) {
        melden("Der Update-Server ist gerade nicht erreichbar. Bitte prüfe die Verbindung und versuche es später erneut.");
      }
      /* sonst still: kein Popup bei Netz-/Serverfehler */
    }
  }

  // „⬆ Update"-Knopf: Windows nutzt den Tauri-Selbstupdater (UpdatePruefung),
  // macOS den Hinweis (Download von Hand).
  // Das mitgelieferte Benutzerhandbuch (PDF) im PDF-Programm öffnen.
  async function handbuchOeffnen() {
    try {
      await invoke("handbuch_oeffnen");
    } catch (e) {
      melden("Das Handbuch konnte nicht geöffnet werden.\n" + e);
    }
  }

  function updateSuchen() {
    if (istMac) {
      macUpdatePruefen(true);
    } else {
      updateAutomatisch = false;
      updateOffen = true;
    }
  }

  function macHerunterladen() {
    const u = macDownloadUrl(macUpdate?.url);
    if (u) openUrl(u);
  }

  // Beim Start die Förder-Datenbank im Hintergrund auf Aktualisierungen
  // prüfen (nur wenn ein Server eingerichtet ist). Änderungen werden über die
  // „NEU"-Markierungen und den Merklisten-Hinweis sichtbar. Offline-first:
  // ist der Server nicht erreichbar, bleibt der lokale Katalog unangetastet.
  let katalogGeprueft = false;
  async function katalogStillPruefen() {
    if (katalogGeprueft || !katalogServerBereit) return;
    katalogGeprueft = true;
    try {
      await katalogUpdateVomServer(true);
    } catch {
      /* still: Server nicht erreichbar */
    }
  }

  // Roadmap 10: der Geräte-Ausweis ist kurzlebig (90 Tage) und wird rechtzeitig
  // still erneuert – über die bestehende mTLS-Verbindung, kopiersicher (der neue
  // Schlüssel entsteht lokal in Rust). Läuft im Hintergrund; scheitert es
  // (offline o. Ä.), bleibt der bisherige Ausweis unangetastet und weiter gültig.
  // Ohne gespeicherten Zeitstempel (bestehendes Gerät) wird zunächst nur die Uhr
  // gestartet, damit ein frisch verbundenes Gerät nicht sofort erneuert.
  const AUSWEIS_ERNEUERN_NACH_TAGEN = 60; // vor dem 90-Tage-Ablauf
  // Je Organisation einmal pro Sitzung (jede hat ihr eigenes Team, also ihren
  // eigenen Ausweis). Alles, was gebraucht wird, wird VOR dem Warten gelesen;
  // geschrieben wird per ID (inOrgSchreiben) – so landet ein erneuerter Ausweis
  // auch nach einem Umschalten bei der richtigen Organisation.
  /** @type {Set<string>} */
  let ausweisGeprueft = new Set();
  async function ausweisErneuernPruefen() {
    if (!orgId || ausweisGeprueft.has(orgId) || !online || !daten?.sync?.ausweisPem) return;
    const id = orgId;
    ausweisGeprueft.add(id);
    const s = { ...daten.sync };
    // Nach einer Verbindung über Dispo gilt die Adresse aus dem Vorschlag.
    const publicUrl = s.server || daten.einzelServer;
    /** @param {string} neu */
    const neuenAusweisSetzen = (neu) =>
      // Nur den Ausweis ersetzen, der erneuert wurde (nicht etwa ein
      // inzwischen neu verbundenes Team); ein inzwischen getrennter ruht weiter.
      inOrgSchreiben(id, (d) => teamKonto.ausweisErsetzen(d, s.ausweisPem, neu, new Date().toISOString()));
    const tag = 24 * 60 * 60 * 1000;
    const stamp = s.ausweisErneuertAm ? Date.parse(s.ausweisErneuertAm) : NaN;
    if (isNaN(stamp)) {
      await inOrgSchreiben(id, (d) => {
        if (d.sync) d.sync.ausweisErneuertAm = new Date().toISOString();
      });
      return;
    }
    if (Date.now() - stamp < AUSWEIS_ERNEUERN_NACH_TAGEN * tag) return;
    try {
      const neu = await netzAufruf("ausweis_erneuern", {
        syncAdresse: s.adresse,
        ausweisPem: s.ausweisPem,
        caPem: s.caPem ?? "",
      }, { automatisch: true });
      if (typeof neu === "string" && neu.includes("CERTIFICATE")) await neuenAusweisSetzen(neu);
    } catch {
      // Die mTLS-Erneuerung ging nicht – häufigster echter Grund: der Ausweis
      // ist bereits abgelaufen (Gerät war länger offline) und kommt gar nicht
      // mehr durch den mTLS-Kanal. Dann über den öffentlichen Kanal grace-
      // wiederanmelden (mit Besitznachweis). Scheitert auch das (offline oder
      // zu lange abgelaufen), bleibt der bisherige Ausweis unangetastet.
      try {
        const neu = await netzAufruf("ausweis_grace_erneuern", {
          publicUrl,
          ausweisPem: s.ausweisPem,
          caPem: s.caPem ?? "",
        }, { automatisch: true });
        if (typeof neu === "string" && neu.includes("CERTIFICATE")) await neuenAusweisSetzen(neu);
      } catch {
        /* still: offline oder zu lange abgelaufen – bisheriger Ausweis bleibt */
      }
    }
  }

  // Sync-Protokoll (nur im Speicher, max. 50 Einträge): zeigt transparent,
  // was tatsächlich gesendet/gelöscht wurde. Wird nicht in den Tresor
  // geschrieben (reine Anzeige).
  let protokoll = $state([]);
  function protokollEintrag(e) {
    protokoll.unshift({ zeit: new Date().toISOString(), ...e });
    if (protokoll.length > 50) protokoll.length = 50;
  }

  // Ein Durchlauf: gelöschte Projekte abmelden, nur tatsächlich geänderte
  // eigene Projekte senden, danach das Team-Board holen. Schreibt den
  // Tresor nur bei Änderung, damit der Takt im Ruhezustand keine Datei-/
  // Krypto-Last erzeugt.
  // Alle Verbindungen des laufenden Abgleichs gelten im Verbindungsprotokoll
  // als „automatisch" (der Takt läuft von selbst weiter).
  const AUTO = { automatisch: true };
  const ORG_GEWECHSELT = "org_gewechselt";
  async function einAbgleich() {
    // Ein Abgleich gehört zu genau einer Organisation. orgWechseln wartet zwar
    // auf den laufenden Takt; trotzdem bricht er ab, sobald die aktive eine
    // andere ist – sonst gingen ihre Förderer an den falschen Server und ihre
    // Liste „gesendet" in den falschen Tresor.
    const id = orgId;
    const netzAufruf = async (/** @type {string} */ befehl, /** @type {any} */ args, /** @type {any} */ opt) => {
      if (orgId !== id) throw ORG_GEWECHSELT;
      const r = await netzAufrufGlobal(befehl, args, opt);
      if (orgId !== id) throw ORG_GEWECHSELT;
      return r;
    };
    const adresse = daten.sync.adresse;
    const ausweisPem = daten.sync.ausweisPem;
    const caPem = daten.sync.caPem ?? "";
    const versionen = { ...(daten.sync.versionen ?? {}) };
    const gesendet = { ...(daten.sync.gesendet ?? {}) };
    let geaendert = false;
    let konflikte = 0;
    const protZeilen = [];

    const board = boardAusTresor($state.snapshot(daten));
    const aktuelleIds = new Set(board.projekte.map((p) => p.id));

    // 1. Löschungen: früher gesendete Projekte, die es lokal nicht mehr
    //    gibt, vom Team-Board entfernen (sonst bleiben sie als Leiche).
    for (const id of Object.keys(gesendet)) {
      if (aktuelleIds.has(id)) continue;
      await netzAufruf("sync_delete_board", { adresse, ausweisPem, caPem, projektId: id }, AUTO);
      delete gesendet[id];
      delete versionen[id];
      protZeilen.push({ projektId: id, aktion: "gelöscht", bytes: 0, body: null });
      geaendert = true;
    }

    // 2. Hochladen – nur, wenn sich die Board-Sicht des Projekts seit dem
    //    letzten Senden geändert hat (Vergleich über die exakte JSON).
    for (const p of board.projekte) {
      const js = JSON.stringify(p);
      if (gesendet[p.id] === js) continue; // unverändert → nicht senden
      const body = JSON.stringify({ inhalt: p, basis_version: versionen[p.id] ?? null });
      const antwortText = await netzAufruf("sync_put_board", {
        adresse, ausweisPem, caPem, projektId: p.id, bodyJson: body,
      }, AUTO);
      const antwort = JSON.parse(antwortText);
      versionen[p.id] = antwort.version;
      if (antwort.konflikt) konflikte++;
      else gesendet[p.id] = js;
      protZeilen.push({
        projektId: p.id,
        aktion: antwort.konflikt ? "Konflikt – übersprungen" : "gesendet",
        bytes: body.length,
        body,
      });
      geaendert = true;
    }

    // 3. Team-Board holen.
    const boardText = await netzAufruf("sync_get_board", { adresse, ausweisPem, caPem }, AUTO);
    const serverBoard = JSON.parse(boardText);
    for (const row of serverBoard) versionen[row.projekt_id] = row.version;
    if (JSON.stringify(daten.sync.teamBoard ?? null) !== JSON.stringify(serverBoard)) {
      daten.sync.teamBoard = serverBoard;
      geaendert = true;
    }

    // 4. Offene Katalog-Meldungen senden (Upsert per id auf dem Server).
    //    Schlägt eine Meldung fehl (z. B. Tempo-Bremse 429), wird sie
    //    einfach beim nächsten Takt erneut versucht – nicht abbrechen.
    for (const m of daten.katalogMeldungen ?? []) {
      if (m.gesendet) continue;
      const body = JSON.stringify({
        foerderungId: m.foerderungId,
        foerderungName: m.foerderungName,
        art: m.art,
        text: m.text,
      });
      try {
        await netzAufruf("sync_meldung_senden", {
          adresse, ausweisPem, caPem, meldungId: m.id, bodyJson: body,
        }, AUTO);
        m.gesendet = true;
        geaendert = true;
        protZeilen.push({
          projektId: `Meldung: ${m.foerderungName || m.foerderungId}`,
          aktion: "Meldung gesendet",
          bytes: body.length,
          body,
        });
      } catch (e) {
        if (e === ORG_GEWECHSELT) throw e; // nicht weitermachen, siehe oben
        // Fehler (Netz/Tempo-Bremse) protokollieren, aber weitermachen.
        protZeilen.push({
          projektId: `Meldung: ${m.foerderungName || m.foerderungId}`,
          aktion: `nicht gesendet (${e})`,
          bytes: 0,
          body: null,
        });
      }
    }

    // 5. Eigene Förderer teilen (nur öffentliche Felder; Quelle ist
    //    allein geteilteFoerdererAusTresor – die Beschreibung bleibt lokal).
    const geteilt = geteilteFoerdererAusTresor($state.snapshot(daten));
    const gesendetF = { ...(daten.sync.gesendetFoerderer ?? {}) };
    const aktuelleFIds = new Set(geteilt.foerderer.map((f) => f.id));

    // 5a. Zurückziehen: früher geteilte, die es lokal nicht mehr gibt.
    for (const id of Object.keys(gesendetF)) {
      if (aktuelleFIds.has(id)) continue;
      try {
        await netzAufruf("sync_foerderer_loeschen", { adresse, ausweisPem, caPem, foerdererId: id }, AUTO);
        delete gesendetF[id];
        protZeilen.push({ projektId: `Förderer zurückgezogen: ${id}`, aktion: "gelöscht", bytes: 0, body: null });
        geaendert = true;
      } catch (e) {
        if (e === ORG_GEWECHSELT) throw e;
        /* sonst: nächster Takt erneut */
      }
    }

    // 5b. Teilen – nur, wenn sich die öffentliche Sicht geändert hat.
    for (const f of geteilt.foerderer) {
      const js = JSON.stringify(f.inhalt);
      if (gesendetF[f.id] === js) continue;
      const body = JSON.stringify({ inhalt: f.inhalt });
      try {
        await netzAufruf("sync_foerderer_senden", {
          adresse, ausweisPem, caPem, foerdererId: f.id, bodyJson: body,
        }, AUTO);
        gesendetF[f.id] = js;
        geaendert = true;
        protZeilen.push({
          projektId: `Förderer geteilt: ${f.inhalt.name || f.id}`,
          aktion: "gesendet", bytes: body.length, body,
        });
      } catch (e) {
        if (e === ORG_GEWECHSELT) throw e;
        protZeilen.push({
          projektId: `Förderer: ${f.inhalt.name || f.id}`,
          aktion: `nicht geteilt (${e})`, bytes: 0, body: null,
        });
      }
    }
    if (JSON.stringify(daten.sync.gesendetFoerderer ?? {}) !== JSON.stringify(gesendetF)) {
      daten.sync.gesendetFoerderer = gesendetF;
      geaendert = true;
    }

    // 6. Team-Förderer holen. Eigene (lokal vorhandene) ids ausschließen,
    //    damit man sich nicht selbst doppelt im Katalog sieht.
    const foerdererText = await netzAufruf("sync_foerderer_holen", { adresse, ausweisPem, caPem }, AUTO);
    const serverFoerderer = JSON.parse(foerdererText);
    const eigeneIds = new Set();
    for (const p of daten.projekte) {
      for (const e of p.eigeneFoerderungen ?? []) eigeneIds.add(e.id);
    }
    const fremde = serverFoerderer.filter((r) => !eigeneIds.has(r.id));
    if (JSON.stringify(daten.sync.teamFoerderer ?? null) !== JSON.stringify(fremde)) {
      daten.sync.teamFoerderer = fremde;
      geaendert = true;
    }

    // Nur protokollieren, wenn etwas gesendet/gelöscht wurde (kein Spam
    // bei reinen Abfrage-Takten).
    if (protZeilen.length > 0) {
      protokollEintrag({ zeilen: protZeilen, geholt: serverBoard.length });
    }

    if (orgId !== id) throw ORG_GEWECHSELT;
    if (geaendert) {
      daten.sync.versionen = versionen;
      daten.sync.gesendet = gesendet;
      daten.sync.letzterAbgleich = new Date().toISOString();
      await tresorSpeichern();
    }
    return { konflikte };
  }

  // Ein Takt der Dauer-Synchronisation; plant sich selbst neu, solange
  // syncLaeuft. Bricht bei Netzfehlern NICHT ab, sondern versucht weiter
  // (so erholt sich der Sync von selbst, wenn die NAS zurückkommt).
  async function syncTakt() {
    if (!syncLaeuft || tickAktiv) return;
    tickAktiv = true;
    try {
      const r = await einAbgleich();
      syncVerbunden = true;
      wartungMerken(false);
      zuletztGeprueft = new Date().toISOString();
      syncMeldung = {
        art: r.konflikte > 0 ? "warn" : "ok",
        text: r.konflikte > 0
          ? `Aktiv · ${r.konflikte} Konflikt(e) übersprungen`
          : "Aktiv · synchronisiert",
      };
    } catch (e) {
      if (e === ORG_GEWECHSELT) {
        syncLoopStoppen();
      } else {
        syncVerbunden = false;
        wartungMerken(syncLaeuft && istWartung(e));
        syncMeldung = syncWartung
          ? { art: "info", text: "Der Server wird gerade aktualisiert. Deine Daten sind sicher auf diesem Rechner – es geht gleich von selbst weiter." }
          : { art: "warn", text: "Verbindung unterbrochen – versuche weiter …" };
      }
    } finally {
      tickAktiv = false;
      if (syncLaeuft) syncTimer = setTimeout(syncTakt, SYNC_INTERVALL_MS);
    }
  }

  // Loop stoppen ohne Tresor-Schreiben (für Sperren/Abmelden).
  function syncLoopStoppen() {
    syncLaeuft = false;
    if (syncTimer) { clearTimeout(syncTimer); syncTimer = null; }
    wartungMerken(false);
  }

  async function autoSyncStarten() {
    if (!daten?.sync || syncLaeuft) return;
    const id = orgId;
    const r = await verbindungPruefen();
    // Während der Prüfung umgeschaltet: nicht in der anderen Organisation starten.
    if (orgId !== id) return;
    if (!r.ok) {
      syncMeldung = syncWartung
        ? { art: "info", text: "Der Server wird gerade aktualisiert. Bitte starte die Synchronisation in einer Minute noch einmal." }
        : { art: "warn", text: "Verbindung steht noch nicht – zuerst „Verbindung testen“." };
      return;
    }
    syncLaeuft = true;
    syncMeldung = { art: "info", text: "Synchronisation gestartet." };
    syncTakt(); // sofort der erste Durchlauf, dann im Takt weiter
    // Bei „Nur auf Knopfdruck" lief die Ausweis-Erneuerung nicht beim Start –
    // dann hier (läuft je Sitzung nur einmal).
    ausweisErneuernPruefen();
  }

  function autoSyncStoppen() {
    syncLoopStoppen();
    syncMeldung = { art: "info", text: "Synchronisation gestoppt." };
  }

  // --- Etappe 5: Trockenlauf / Transparenz ---
  // Baut die EXAKTEN Sende-Körper, die der echte Sync hochladen würde –
  // ohne irgendetwas zu senden. Quellen sind allein boardAusTresor() und
  // geteilteFoerdererAusTresor() (dieselben Stellen wie im echten Sync).
  function trockenlaufKoerper() {
    const schnapp = $state.snapshot(daten ?? {});
    const board = boardAusTresor(schnapp);
    const projektKoerper = board.projekte.map((p) =>
      JSON.stringify({ inhalt: p, basis_version: null }, null, 2),
    );
    const geteilt = geteilteFoerdererAusTresor(schnapp);
    const foerdererKoerper = geteilt.foerderer.map((f) =>
      JSON.stringify({ inhalt: f.inhalt }, null, 2),
    );
    return [...projektKoerper, ...foerdererKoerper];
  }

  // Schickt dieselben Körper an einen lokalen Mitschnitt-Server (ohne
  // Ausweis/TLS), damit man unabhängig sieht, was ins Netz ginge.
  async function trockenlaufSenden(zielUrl) {
    const koerper = trockenlaufKoerper().map((s) => JSON.stringify(JSON.parse(s)));
    try {
      const n = await netzAufruf("sync_trockenlauf", { zielUrl, koerper });
      protokollEintrag({
        trockenlauf: true,
        ziel: zielUrl,
        zeilen: koerper.map((b, i) => ({
          projektId: "(Projekt " + (i + 1) + ")",
          aktion: "Trockenlauf gesendet",
          bytes: b.length,
          body: b,
        })),
        geholt: 0,
      });
      return { ok: true, n };
    } catch (e) {
      return { ok: false, fehler: String(e) };
    }
  }

  // ids meiner lokalen Projekte – damit die Team-Übersicht markieren kann,
  // welche Einträge von diesem Gerät stammen.
  let meineProjektIds = $derived(
    daten ? (daten.projekte ?? []).map((p) => p.id) : [],
  );

  // (boardFoerderungLabel liegt jetzt in $lib/katalogHelfer.js.)

  // --- Phase 3 / Etappe 2+3: Katalog-Update (Datei ODER Team-Server) ---
  // Gemeinsame Anwende-Logik: prüfen, automatisch übernehmen, Vergleich +
  // Feld-Diff + „zuletzt aktualisiert"-Stand merken. Quelle ist egal –
  // eine lokale Datei (Pilot) oder die NAS (Etappe 3).
  async function katalogUpdateAnwenden(obj, quelle = "datei") {
    const p = pruefeKatalog(obj);
    if (!p.ok) return { ok: false, fehler: p.fehler };

    const altKatalog = katalog.daten.foerderungen;
    const diff = vergleicheKataloge(altKatalog, obj.foerderungen);
    try {
      await invoke("katalog_speichern", { inhalt: JSON.stringify(obj) });
      katalogGhostsAktualisieren(daten, altKatalog, obj.foerderungen);
      // Gemerkte Förderungen vormerken, deren Angaben sich geändert haben –
      // für den Hinweis oben auf der Merkliste.
      const geaendertIds = new Set(diff.geaendert.map((e) => e.id));
      for (const projekt of daten.projekte ?? []) {
        const betroffen = (projekt.merkliste ?? []).filter((id) => geaendertIds.has(id));
        if (betroffen.length) {
          const bisher = new Set(projekt.katalogAktualisiert ?? []);
          for (const id of betroffen) bisher.add(id);
          projekt.katalogAktualisiert = [...bisher];
        }
      }
      // Pro-Förderung den „zuletzt aktualisiert"-Stand merken (neu + geändert).
      if (!daten.katalogStand) daten.katalogStand = {};
      for (const e of [...diff.neu, ...diff.geaendert]) {
        daten.katalogStand[e.id] = obj.stand;
      }
      // Welche FELDER sich je geänderter Förderung geändert haben –
      // für die „NEU"-Markierung am konkreten Feld (z. B. Förderhöhe).
      if (!daten.katalogFeldDiff) daten.katalogFeldDiff = {};
      const altMap = new Map(altKatalog.map((f) => [f.id, f]));
      const neuMap = new Map(obj.foerderungen.map((f) => [f.id, f]));
      for (const e of diff.geaendert) {
        daten.katalogFeldDiff[e.id] = geaenderteFelder(altMap.get(e.id), neuMap.get(e.id));
      }
      setzeKatalog(obj, quelle);
      await tresorSpeichern();
      return { ok: true, diff, stand: obj.stand };
    } catch (e) {
      return { ok: false, fehler: "Konnte nicht gespeichert werden: " + e };
    }
  }

  // Update aus einer lokalen Datei (Pilot/Test).
  async function katalogUpdateAusDatei() {
    const pfad = await dateiWaehlen({
      title: "Förder-Katalog-Update wählen",
      multiple: false,
      filters: [{ name: "Katalog (JSON)", extensions: ["json"] }],
    });
    if (!pfad) return null;
    let obj;
    try {
      const roh = await invoke("katalog_kandidat_lesen", { pfad });
      obj = JSON.parse(roh);
    } catch (e) {
      return { ok: false, fehler: "Datei nicht lesbar oder kein gültiges JSON." };
    }
    return katalogUpdateAnwenden(obj, "datei");
  }

  // Update vom Team-Server holen (mTLS) – Etappe 3. Braucht ein
  // Lädt das VOLLE Förderer-Logo von der NAS (über denselben Weg wie der
  // Katalog: Team = mTLS, Einzelplatz = offener Kanal) und speichert es per
  // Dialog als Bilddatei. Die kleine Kachel-Vorschau steckt schon im Katalog.
  async function logoHerunterladen(f) {
    if (!f?.logo_id) return;
    try {
      let datenUrl = null;
      if (daten.modus === "team" && daten.sync) {
        datenUrl = await netzAufruf("sync_logo_holen", {
          adresse: daten.sync.adresse,
          ausweisPem: daten.sync.ausweisPem,
          caPem: daten.sync.caPem ?? "",
          logoId: f.logo_id,
        });
      } else if (daten.einzelServer) {
        datenUrl = await netzAufruf("logo_oeffentlich_holen", {
          adresse: daten.einzelServer,
          logoId: f.logo_id,
        });
      } else {
        melden("Logos lädt die App vom Server des Förder-Katalogs – hier ist aber keine Verbindung zu einem Server eingerichtet.");
        return;
      }
      if (!datenUrl) {
        melden("Für diesen Förderer ist (noch) kein Logo hinterlegt.");
        return;
      }
      await invoke("logo_herunterladen", {
        datenUrl,
        vorschlagName: "Logo " + (f.foerdergeber || f.name || "Foerderer"),
      });
    } catch (e) {
      melden("Das Logo konnte nicht geladen werden.\n" + e);
    }
  }

  // eingerichtetes Gerät (Zugangs-Paket geladen).
  // automatisch: true beim stillen Start-Abgleich (fürs Verbindungsprotokoll;
  // netzAufruf wertet nur ein echtes true als automatisch).
  async function katalogUpdateVomServer(automatisch = false) {
    let roh;
    try {
      if (daten.modus === "team" && daten.sync) {
        // Team: über die mTLS-Verbindung (Zugangs-Paket).
        roh = await netzAufruf("sync_katalog_holen", {
          adresse: daten.sync.adresse,
          ausweisPem: daten.sync.ausweisPem,
          caPem: daten.sync.caPem ?? "",
        }, { automatisch });
      } else if (daten.einzelServer) {
        // Einzelplatz: über den offenen Kanal, ohne Zertifikat.
        roh = await netzAufruf("katalog_oeffentlich_holen", { adresse: daten.einzelServer }, { automatisch });
      } else {
        return { ok: false, fehler: "Kein Server eingerichtet." };
      }
    } catch (e) {
      return { ok: false, fehler: istWartung(e) ? netzFehlerText(e) : "Vom Server nicht ladbar: " + netzFehlerText(e) };
    }
    let obj;
    try {
      obj = JSON.parse(roh);
    } catch {
      return { ok: false, fehler: "Server-Antwort ist kein gültiger Katalog." };
    }
    return katalogUpdateAnwenden(obj, "server");
  }

  // Ist ein Server für den Katalog-Abruf bereit (je nach Modus)?
  let katalogServerBereit = $derived(
    (daten?.modus === "team" && !!daten?.sync) ||
      (daten?.modus === "einzel" && !!daten?.einzelServer),
  );

  // Einzelplatz: Modus wechseln bzw. Katalog manuell holen.
  let einzelMeldung = $state("");
  // Self-Hosting-Override: die Server-Adresse ist eingebacken und normalerweise
  // unsichtbar; nur wer einen eigenen Server betreibt, klappt sie hier auf.
  let selfHostOffen = $state(false);
  async function modusWechseln(m) {
    daten.modus = m;
    if (m === "einzel") autoSyncStoppen();
    einzelMeldung = "";
    await tresorSpeichern();
  }
  // Vor dem Umstellen erklären, was die Betriebsart bedeutet – außer der
  // Hinweis wurde mit „nicht mehr anzeigen" abgeschaltet (Merker im Tresor).
  let modusHinweisZiel = $state(null);
  let passwortOffen = $state(false); // Dialog „Tresor-Passwort ändern"
  function modusWaehlen(m) {
    if (daten.modus === m) return;
    if (daten.modusHinweisAus) {
      modusWechseln(m);
      return;
    }
    modusHinweisZiel = m;
  }
  async function modusHinweisBestaetigt(nichtMehrZeigen) {
    const m = modusHinweisZiel;
    modusHinweisZiel = null;
    if (nichtMehrZeigen) daten.modusHinweisAus = true;
    await modusWechseln(m); // speichert den Tresor – inkl. Merker
  }
  async function modusHinweisWiederAn() {
    daten.modusHinweisAus = false;
    await tresorSpeichern();
  }
  async function einzelKatalogHolen() {
    einzelMeldung = "Wird geprüft …";
    const r = await katalogUpdateVomServer();
    if (r?.ok) {
      const n = (r.diff?.neu?.length ?? 0) + (r.diff?.geaendert?.length ?? 0);
      einzelMeldung = n > 0 ? `✓ Katalog aktualisiert (${n} Änderungen).` : "✓ Katalog ist aktuell.";
    } else {
      einzelMeldung = (istWartung(r?.fehler) ? "" : "⚠ ") + (r?.fehler ?? "Konnte nicht laden.");
    }
  }

  // „Zuletzt aktualisiert"-Datum für eine Förderung (formatiert) oder null.
  // Bekannter Pro-Eintrag-Stand, sonst der globale Katalog-Stand (nur für
  // echte Katalog-Einträge; eigene/Ghost-Einträge bekommen keins).
  function katalogStandFuer(id) {
    if (!daten) return null;
    const iso = daten.katalogStand?.[id]
      ?? (katalog.daten.foerderungen.some((f) => f.id === id) ? katalog.daten.stand : null);
    if (!iso) return null;
    const d = new Date(iso);
    return isNaN(d) ? iso : d.toLocaleDateString("de-CH");
  }

  // Welche Felder einer Förderung als „NEU" markiert werden sollen:
  // nur, solange die Förderung im aktiven Projekt als „aktualisiert" gilt
  // (also bis „OK, verstanden"). Liste der geänderten Feld-Schlüssel.
  function katalogNeuFelder(id) {
    if (!aktivesProjekt) return [];
    if (!(aktivesProjekt.katalogAktualisiert ?? []).includes(id)) return [];
    return daten?.katalogFeldDiff?.[id] ?? [];
  }

  // Den „aktualisiert"-Hinweis des aktiven Projekts wegklicken.
  async function katalogHinweisVerwerfen() {
    if (aktivesProjekt) {
      aktivesProjekt.katalogAktualisiert = [];
      await tresorSpeichern();
    }
  }

  // (katalogGhostsAktualisieren liegt jetzt in $lib/katalogHelfer.js und
  //  bekommt `daten` als ersten Parameter übergeben.)

  async function katalogZuruecksetzen() {
    try {
      await invoke("katalog_zuruecksetzen");
      katalogGhostsAktualisieren(daten, katalog.daten.foerderungen, standardKatalog().foerderungen);
      for (const projekt of daten.projekte ?? []) projekt.katalogAktualisiert = [];
      daten.katalogStand = {};
      daten.katalogFeldDiff = {};
      setzeStandardKatalog();
      await tresorSpeichern();
      return { ok: true };
    } catch (e) {
      return { ok: false, fehler: String(e) };
    }
  }

  // Eine Melde-Warteschlange im Tresor (Versand an den Server kommt mit
  // der NAS). Client-Schutz: Grund-Pflicht, Längenlimit, keine doppelte
  // offene Meldung zur selben Förderung + Art.
  const MELDUNG_MAX = 500;
  // kanal "mail" (Einzelplatz): Die Meldung geht als vorbereitete E-Mail raus
  // (KatalogUpdate öffnet sie) und gilt damit als erledigt – sie wartet nicht
  // auf einen Team-Abgleich, den es nicht gibt.
  function meldungAnlegen(foerderungId, foerderungName, art, text, kanal = "sync") {
    const t = (text ?? "").trim().slice(0, MELDUNG_MAX);
    if (!foerderungId || !art) return { ok: false, fehler: "Bitte Förderung und Art angeben." };
    if ((daten.katalogMeldungen ?? []).length >= MELDUNG_CAP) {
      return { ok: false, fehler: `Es warten schon viele Meldungen (Grenze ${MELDUNG_CAP}). Bitte zuerst senden/aufräumen.` };
    }
    const offen = (daten.katalogMeldungen ?? []).some(
      (m) => !m.gesendet && m.foerderungId === foerderungId && m.art === art,
    );
    if (offen) return { ok: false, fehler: "Dazu gibt es schon eine offene Meldung." };
    daten.katalogMeldungen = [
      {
        id: neueId(),
        foerderungId,
        foerderungName: (foerderungName ?? "").trim(),
        art,
        text: t,
        zeit: new Date().toISOString(),
        gesendet: kanal === "mail",
        ...(kanal === "mail" ? { kanal: "mail" } : {}),
      },
      ...(daten.katalogMeldungen ?? []),
    ];
    tresorSpeichern();
    return { ok: true };
  }
  // Ältere, nie gesendete Meldung wurde nachträglich per E-Mail gemeldet.
  function meldungPerMail(id) {
    daten.katalogMeldungen = (daten.katalogMeldungen ?? []).map((m) =>
      m.id === id ? { ...m, gesendet: true, kanal: "mail" } : m,
    );
    tresorSpeichern();
  }
  function meldungEntfernen(id) {
    daten.katalogMeldungen = (daten.katalogMeldungen ?? []).filter((m) => m.id !== id);
    tresorSpeichern();
  }

  // Liefert (und erstellt bei Bedarf) den Antrag-Status-Eintrag einer
  // gemerkten Förderung. Die Checkliste startet mit den üblichen
  // Unterlagen der Förderung.
  function antragHolen(foerderung) {
    if (!aktivesProjekt.antraege[foerderung.id]) {
      aktivesProjekt.antraege[foerderung.id] = {
        status: ANTRAG_STANDARD,
        statusFrei: "",
        offizielleFristen: offizielleFristenAus(foerderung),
        eigeneFristen: [],
        kontakt: { ansprechpartner: "", email: "", telefon: "", notiz: "" },
        // Welche Bausteine der Antrag abdeckt; null = das ganze Projekt.
        abdeckung: null,
        checkliste: (foerderung.checkliste_vorschlag ?? []).map((t) => ({
          text: t,
          status: CHECK_STANDARD,
          statusFrei: "",
          datei: "",
        })),
      };
    }
    // WICHTIG: immer den reaktiven $state-Proxy verwenden – NICHT das frisch
    // erzeugte Roh-Objekt. Sonst lösen Änderungen in der Detailansicht
    // (z. B. ein Dokument entfernen) keine Aktualisierung der Listenansicht
    // und des PDF-Knopfs aus.
    const a = aktivesProjekt.antraege[foerderung.id];
    // Offizielle Frist(en): aus der Datenbank vorbefüllt, aber editierbar.
    if (!Array.isArray(a.offizielleFristen)) {
      a.offizielleFristen = offizielleFristenAus(foerderung);
    }
    if (!Array.isArray(a.eigeneFristen)) a.eigeneFristen = [];
    // Eigene Fristen: alte reine Datums-Form -> {datum, titel}.
    a.eigeneFristen = a.eigeneFristen.map((x) =>
      typeof x === "string" ? { datum: x, titel: "" } : x
    );
    if (!a.kontakt || typeof a.kontakt !== "object") {
      a.kontakt = { ansprechpartner: "", email: "", telefon: "", notiz: "" };
    }
    return a;
  }

  // Sanfte Obergrenzen im Client (freundlicher Hinweis). Die echte
  // Spam-Bremse sitzt später serverseitig (Etappe 3/4).
  const EIGENE_CAP = 200;
  const MELDUNG_CAP = 50;

  // Eigene (selbst recherchierte) Förderung anlegen und direkt auf die
  // Merkliste setzen. Liegt verschlüsselt im Projekt (Tresor).
  async function eigeneFoerderungAnlegen(eingabe) {
    if ((aktivesProjekt.eigeneFoerderungen ?? []).length >= EIGENE_CAP) {
      return {
        ok: false,
        fehler: `Du hast in diesem Projekt schon sehr viele eigene Förderungen (Grenze ${EIGENE_CAP}). Bitte räume zuerst auf.`,
      };
    }
    const f = neueEigeneFoerderung(eingabe, "eigen-" + neueId());
    aktivesProjekt.eigeneFoerderungen.push(f);
    if (!aktivesProjekt.merkliste.includes(f.id)) {
      aktivesProjekt.merkliste.push(f.id);
    }
    await tresorSpeichern();
    return { ok: true };
  }

  // Selbst eingetragene Förderung nachträglich ändern (Antrags-Seite,
  // „Bearbeiten"). Gleiche id – der Antrag mit Unterlagen, Status und
  // Kontakt bleibt erhalten.
  /** @param {string} id @param {any} eingabe */
  async function eigeneFoerderungBearbeiten(id, eingabe) {
    const f = (aktivesProjekt.eigeneFoerderungen ?? []).find((/** @type {any} */ x) => x.id === id);
    const neuerName = String(eingabe.name ?? "").trim();
    // Neuer Name: ZUERST den Ordner mit den hochgeladenen Dateien umziehen
    // ([Projekt]/[Förderung]/Dateien), erst danach den Namen ändern – sonst
    // zeigte der Antrag auf einen Ordner, in dem seine Dateien nicht liegen.
    if (f && neuerName && neuerName !== f.name) {
      try {
        await invoke("ordner_umbenennen", { orgOrdner, projekt: aktivesProjekt.name, alt: f.name, neu: neuerName });
      } catch (e) {
        return { ok: false, fehler: `Der Ordner dieser Förderung konnte nicht umbenannt werden, es bleibt alles beim Alten. ${e}` };
      }
    }
    const r = eigeneFoerderungAendern(aktivesProjekt, id, eingabe);
    if (r.ok) await tresorSpeichern();
    return r;
  }

  // Interne Frist (unabhängig von Förderungen) anlegen / entfernen.
  async function interneFristAnlegen(eingabe) {
    aktivesProjekt.interneFristen.push({
      id: neueId(),
      datum: eingabe.datum,
      titel: eingabe.titel.trim() || "Interner Termin",
    });
    await tresorSpeichern();
  }
  async function interneFristEntfernen(id) {
    aktivesProjekt.interneFristen = aktivesProjekt.interneFristen.filter((t) => t.id !== id);
    await tresorSpeichern();
  }

  // Förderung auf die Merkliste des aktiven Projekts setzen bzw.
  // wieder entfernen (Stern-Knopf).
  async function merklisteUmschalten(id) {
    if (!aktivesProjekt) {
      neuesProjektOeffnen();
      return;
    }
    const liste = aktivesProjekt.merkliste;
    const entfernen = liste.includes(id);
    aktivesProjekt.merkliste = entfernen
      ? liste.filter((x) => x !== id)
      : [...liste, id];
    // Eigene Förderungen existieren nur über die Merkliste: beim
    // Entfernen werden sie ganz gelöscht (sie stehen nicht in der DB).
    if (entfernen && id.startsWith("eigen-")) {
      aktivesProjekt.eigeneFoerderungen = aktivesProjekt.eigeneFoerderungen.filter(
        (f) => f.id !== id
      );
      delete aktivesProjekt.antraege[id];
    }
    await tresorSpeichern();
  }

  function umbenennenOeffnen() {
    umbenennenName = aktivesProjekt.name;
    gruppeWahl = aktivesProjekt.gruppeId ?? null;
    neueGruppeName = "";
    gruppeAufgeklappt = false;
    umbenennenFehler = "";
    umbenennenOffen = true;
  }

  // --- Projekt-Auswahlmenü (Wechseln + Umbenennen/Löschen je Projekt) ---
  async function projektWaehlen(id) {
    if (id !== daten.aktivesProjektId && !(await verlassenErlaubt())) return;
    daten.aktivesProjektId = id;
    teilWahl = null;
    gruppeBlick = null;
    projektMenuOffen = false;
    await tresorSpeichern();
  }
  // Eine Projektgruppe in den Blick nehmen: Die Übersicht zeigt ihre Ausgaben.
  // Die aktive Ausgabe bleibt, wie sie ist – darum wird nichts gespeichert.
  async function gruppeWaehlen(gruppe) {
    if (bereich !== "uebersicht" && !(await verlassenErlaubt())) return;
    bereich = "uebersicht";
    gruppeBlick = gruppe.id;
    teilWahl = null;
    teilNeuAbbrechen();
    projektMenuOffen = false;
  }
  function istAufgeklappt(p) {
    return aufgeklappt[p.id] ?? p.id === daten.aktivesProjektId;
  }
  function aufklappen(p) {
    aufgeklappt[p.id] = !istAufgeklappt(p);
  }
  // Einen Teil in den Blick nehmen: Seine Ausgabe wird die aktive.
  async function teilWaehlen(p, teil) {
    const wechsel = daten.aktivesProjektId !== p.id;
    if (wechsel && !(await verlassenErlaubt())) return;
    daten.aktivesProjektId = p.id;
    teilWahl = { projektId: p.id, teilId: teil.id };
    gruppeBlick = null;
    projektMenuOffen = false;
    if (wechsel) await tresorSpeichern();
  }
  async function teilNeuOeffnen(p) {
    teilNeuFuer = p.id;
    teilNeuName = "";
    teilNeuFehler = "";
    aufgeklappt[p.id] = true;
    await tick();
    document.getElementById("teil-neu")?.focus();
  }
  function teilNeuAbbrechen() {
    teilNeuFuer = null;
    teilNeuName = "";
    teilNeuFehler = "";
  }
  // Neuer Teil aus dem Menü: anlegen, gleich in den Blick nehmen, sichern.
  async function teilNeuAnlegen(event, p) {
    event.preventDefault();
    const ergebnis = teilAnlegen(p, teilNeuName);
    if (!ergebnis.ok) {
      if (ergebnis.fehler) teilNeuFehler = ergebnis.fehler;
      else teilNeuAbbrechen();
      return;
    }
    teilNeuAbbrechen();
    daten.aktivesProjektId = p.id;
    teilWahl = { projektId: p.id, teilId: ergebnis.teil.id };
    projektMenuOffen = false;
    await tresorSpeichern();
  }
  function umbenennenOeffnenFuer(p) {
    daten.aktivesProjektId = p.id;
    umbenennenName = p.name;
    gruppeWahl = p.gruppeId ?? null;
    neueGruppeName = "";
    gruppeAufgeklappt = false;
    umbenennenFehler = "";
    umbenennenOffen = true;
    projektMenuOffen = false;
  }
  function loeschenOeffnenFuer(p) {
    daten.aktivesProjektId = p.id;
    loeschDialogOffen = true;
    projektMenuOffen = false;
  }

  async function projektUmbenennen(event) {
    event.preventDefault();
    if (!umbenennenPruefung.ok) return;
    const name = umbenennenPruefung.name;
    const alterName = aktivesProjekt.name;
    // ZUERST der Ordner, erst danach der Name: Der Ordner ergibt sich aus dem
    // Namen. Änderte sich der Name trotz fehlgeschlagenem Umzug, zeigte das
    // Projekt danach auf einen falschen Ordner.
    if (name !== alterName) {
      try {
        await invoke("ordner_umbenennen", { orgOrdner, projekt: null, alt: alterName, neu: name });
      } catch (e) {
        umbenennenFehler = `Der Projektordner konnte nicht umbenannt werden, das Projekt bleibt unverändert. ${e}`;
        return;
      }
    }
    aktivesProjekt.name = name;
    aktivesProjekt.gruppeId = gewaehlteGruppeId();
    leereGruppenEntfernen(daten);
    umbenennenOffen = false;
    await tresorSpeichern();
  }

  // --- Projektgruppen (ordnen Projekte im Menü, siehe projektgruppen.js) ---
  // Was der Dialog gewählt hat: eine neu eingetippte Gruppe (wird angelegt)
  // oder die im Auswahlfeld (bzw. „keine"). Der Aufrufer speichert.
  function gewaehlteGruppeId() {
    return neueGruppeName.trim() ? gruppeAnlegen(daten, neueGruppeName, neueId) : (gruppeWahl ?? null);
  }
  function gruppeUmbenennenOeffnen(gruppe) {
    gruppeUmbId = gruppe.id;
    gruppeUmbName = gruppe.name;
    gruppeUmbOffen = true;
    projektMenuOffen = false;
  }
  async function gruppeUmbenennenSpeichern(event) {
    event.preventDefault();
    if (!gruppeUmbPruefung.ok) return;
    const g = daten.projektgruppen.find((x) => x.id === gruppeUmbId);
    if (g) g.name = gruppeUmbPruefung.name;
    gruppeUmbOffen = false;
    await tresorSpeichern();
  }
  async function gruppeAufloesenFuer(gruppe) {
    if (!(await fragen(`Projektgruppe „${gruppe.name}“ auflösen? Die Projekte bleiben erhalten, auch archivierte, nur ohne Gruppe.`, "Gruppe auflösen"))) return;
    gruppeAufloesen(daten, gruppe.id);
    await tresorSpeichern();
  }

  // --- Archiv (abgeschlossene Projekte, schreibgeschützt) ---
  async function projektArchivieren(p) {
    p.archiviert = true;
    // War es aktiv, auf ein nicht-archiviertes Projekt umschalten.
    if (daten.aktivesProjektId === p.id) {
      daten.aktivesProjektId = daten.projekte.find((x) => !x.archiviert)?.id ?? null;
    }
    projektMenuOffen = false;
    await tresorSpeichern();
  }
  async function projektEntarchivieren(p) {
    p.archiviert = false;
    daten.aktivesProjektId = p.id; // zurückgeholt = gleich aktiv
    projektMenuOffen = false;
    await tresorSpeichern();
  }

  // Legt den Ordner des aktiven Projekts (optional mit Foerderungs-
  // Unterordner) bei Bedarf an und oeffnet ihn im Explorer.
  // Formular ↔ CryptPad (CryptpadBruecke.svelte): Hinweis pro Projekt
  // abschalten bzw. den CryptPad-Link als Arbeitsdokument merken.
  async function cryptpadHinweisMerken() {
    aktivesProjekt.cryptpadHinweisAus = true;
    await tresorSpeichern();
  }
  async function cryptpadDokumentSpeichern(titel, url) {
    dokumentAnlegen(aktivesProjekt, titel, url);
    await tresorSpeichern();
  }

  // Klarname einer Förderung (Katalog, eigene, „nicht mehr im Katalog")
  // – z. B. für die Zuordnungen der Arbeitsdokumente.
  function foerderungName(id) {
    return alleFoerderungen.find((f) => f.id === id)?.name ?? "";
  }

  async function ordnerOeffnen(foerderungsName = null) {
    try {
      await invoke("ordner_oeffnen", {
        orgOrdner,
        projekt: aktivesProjekt.name,
        foerderung: foerderungsName,
      });
    } catch (e) {
      melden("Der Ordner konnte nicht geöffnet werden.\n" + e);
    }
  }

  // Legt die nächste Ausgabe des aktiven Projekts an (Regeln: ausgaben.js).
  // Nächste Ausgabe aus dem Projektmenü: Vorlage ist die angegebene Ausgabe.
  function ausgabeOeffnen(p) {
    ausgabeQuelle = p;
    projektMenuOffen = false;
    ausgabeOffen = true;
  }
  function ausgabeSchliessen() {
    ausgabeOffen = false;
    ausgabeQuelle = null;
  }

  async function ausgabeAnlegen(wahl) {
    const quelle = ausgabeQuelle ?? aktivesProjekt;
    const p = ausgabeBefuellen(neuesProjekt(wahl.name), quelle, wahl, (id) =>
      offizielleFristenAus(alleFoerderungen.find((f) => f.id === id))
    );
    // Hat die vorige Ausgabe noch keine Gruppe, kommen beide in die neue.
    quelle.gruppeId = quelle.gruppeId ?? gruppeAnlegen(daten, wahl.gruppenName, neueId);
    p.gruppeId = quelle.gruppeId;
    if (wahl.archivieren) quelle.archiviert = true;
    daten.projekte.push(p);
    daten.aktivesProjektId = p.id;
    ausgabeSchliessen();
    await tresorSpeichern();
  }

  function neuesProjektOeffnen() {
    gruppeWahl = null;
    neueGruppeName = "";
    gruppeAufgeklappt = false;
    neuesProjektOffen = true;
  }

  async function projektAnlegen(event) {
    event.preventDefault();
    if (!neuerProjektPruefung.ok) return;
    const p = neuesProjekt(neuerProjektPruefung.name);
    p.gruppeId = gewaehlteGruppeId();
    daten.projekte.push(p);
    daten.aktivesProjektId = p.id;
    neuerProjektName = "";
    neuesProjektOffen = false;
    await tresorSpeichern();
  }

  async function neuAufsetzen() {
    fehler = "";
    beschaeftigt = true;
    try {
      const datum = new Date().toISOString().slice(0, 10); // z. B. 2026-06-12
      await invoke("tresor_neu_aufsetzen", { datum });
      bestaetigung = "";
      ansicht = "einrichten";
    } catch (e) {
      fehler = String(e);
    } finally {
      beschaeftigt = false;
    }
  }
</script>

<svelte:window onblur={papierkramFensterWeg} onfocus={dispoFensterVorn} />

{#if ansicht === "laden"}
  <div class="buehne"></div>
{:else if ansicht === "einrichten"}
  <div class="buehne">
    <div class="karte">
      <h1 class="logo-gross" aria-label="Antrag 3000">
        <svg viewBox="0 0 470 120" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
          <svg x="6" y="10" width="100" height="100" viewBox="19.75 9.5 89.5 89.5">
            <g fill="var(--akzent-hell)">
              <rect x="30" y="88" width="62" height="7" rx="3" transform="rotate(0.5 61 91.5)"></rect>
              <rect x="27" y="78.5" width="66" height="7" rx="3" transform="rotate(-1.5 60 82)" opacity="0.9"></rect>
              <rect x="33" y="69" width="70" height="7" rx="3" transform="rotate(1 68 72.5)"></rect>
              <rect x="31" y="59.5" width="58" height="7" rx="3" transform="rotate(2 60 63)" opacity="0.92"></rect>
              <rect x="26" y="50" width="66" height="7" rx="3" transform="rotate(-1 59 53.5)"></rect>
              <rect x="34" y="40.5" width="68" height="7" rx="3" transform="rotate(1.5 68 44)" opacity="0.9"></rect>
              <rect x="30" y="31" width="56" height="7" rx="3" transform="rotate(-2.5 58 34.5)"></rect>
              <rect x="29" y="22" width="62" height="7" rx="3" transform="rotate(1.5 60 25.5)" opacity="0.94"></rect>
              <rect x="35" y="13.5" width="52" height="7" rx="3" transform="rotate(4 61 17)"></rect>
            </g>
          </svg>
          <text x="122" y="82" font-family="'DM Serif Display', Georgia, 'Times New Roman', serif" font-size="60" fill="var(--text)">Antrag <tspan fill="var(--akzent-hell)">3000</tspan></text>
        </svg>
      </h1>
      <p class="untertitel">Willkommen! Alles, was du hier einträgst, liegt verschlüsselt in deinem
        Tresor auf diesem Gerät. Lege dafür zuerst ein Passwort fest.</p>

      <form onsubmit={einrichten}>
        <label for="pw1">Passwort (mindestens 8 Zeichen)</label>
        <input id="pw1" type="password" bind:value={passwort} autocomplete="new-password" />

        <label for="pw2">Passwort wiederholen</label>
        <input id="pw2" type="password" bind:value={passwortWdh} autocomplete="new-password" />

        {#if fehler}<p class="fehler">{fehler}</p>{/if}

        <button type="submit" disabled={beschaeftigt}>
          {beschaeftigt ? "Tresor wird angelegt …" : "Tresor anlegen"}
        </button>
      </form>

      <p class="warnung">
        Wichtig: Dieses Passwort kann <strong>nicht wiederhergestellt</strong> werden.
        Ohne Passwort sind die Daten endgültig verloren – so ist es gewollt,
        damit niemand außer dir an deine Daten kommt.
      </p>

      <button class="leise" onclick={() => { fehler = ""; sicherungOffen = true; }}>
        Ich habe eine Sicherung (z. B. vom alten Computer) …
      </button>
    </div>
    {#if sicherungOffen}
      <Sicherung nurWiederherstellen schliessen={() => (sicherungOffen = false)} {nachWiederherstellung} />
    {/if}
  </div>
{:else if ansicht === "entsperren"}
  <div class="buehne">
    <div class="karte">
      <h1 class="logo-gross" aria-label="Antrag 3000">
        <svg viewBox="0 0 470 120" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
          <svg x="6" y="10" width="100" height="100" viewBox="19.75 9.5 89.5 89.5">
            <g fill="var(--akzent-hell)">
              <rect x="30" y="88" width="62" height="7" rx="3" transform="rotate(0.5 61 91.5)"></rect>
              <rect x="27" y="78.5" width="66" height="7" rx="3" transform="rotate(-1.5 60 82)" opacity="0.9"></rect>
              <rect x="33" y="69" width="70" height="7" rx="3" transform="rotate(1 68 72.5)"></rect>
              <rect x="31" y="59.5" width="58" height="7" rx="3" transform="rotate(2 60 63)" opacity="0.92"></rect>
              <rect x="26" y="50" width="66" height="7" rx="3" transform="rotate(-1 59 53.5)"></rect>
              <rect x="34" y="40.5" width="68" height="7" rx="3" transform="rotate(1.5 68 44)" opacity="0.9"></rect>
              <rect x="30" y="31" width="56" height="7" rx="3" transform="rotate(-2.5 58 34.5)"></rect>
              <rect x="29" y="22" width="62" height="7" rx="3" transform="rotate(1.5 60 25.5)" opacity="0.94"></rect>
              <rect x="35" y="13.5" width="52" height="7" rx="3" transform="rotate(4 61 17)"></rect>
            </g>
          </svg>
          <text x="122" y="82" font-family="'DM Serif Display', Georgia, 'Times New Roman', serif" font-size="60" fill="var(--text)">Antrag <tspan fill="var(--akzent-hell)">3000</tspan></text>
        </svg>
      </h1>
      <p class="untertitel">Tresor entsperren</p>

      {#if wiederherstellHinweis}<p class="wiederhergestellt">✓ {wiederherstellHinweis}</p>{/if}

      {#if merkenAktiv}
        <button type="button" disabled={beschaeftigt} onclick={merkenEntsperrenJetzt}>
          🔓 Mit Windows-Konto entsperren
        </button>
        {#if fehler}<p class="fehler">{fehler}</p>{/if}
        <p class="untertitel" style="margin-top:14px">oder mit Passwort:</p>
      {/if}

      <form onsubmit={entsperren}>
        <label for="pw">Passwort</label>
        <input id="pw" type="password" bind:value={passwort} autocomplete="current-password" />

        {#if merkenMoeglich}
          <label class="merken">
            <input type="checkbox" bind:checked={merkenWunsch} />
            Auf diesem Gerät merken (künftig ohne Passwort starten)
          </label>
        {/if}

        {#if fehler && !merkenAktiv}<p class="fehler">{fehler}</p>{/if}

        <button type="submit" disabled={beschaeftigt || passwort.length === 0}>
          {beschaeftigt ? "Wird geprüft …" : "Entsperren"}
        </button>
      </form>

      {#if merkenAktiv}
        <button class="leise" onclick={merkenVergessen}>
          Gerät vergessen (künftig wieder Passwort verlangen)
        </button>
      {/if}
      <button class="leise" onclick={() => { fehler = ""; bestaetigung = ""; ansicht = "neu-aufsetzen"; }}>
        Passwort vergessen? Neu aufsetzen …
      </button>
    </div>
  </div>
{:else if ansicht === "neu-aufsetzen"}
  <div class="buehne">
    <div class="karte">
      <h1>Neu aufsetzen</h1>
      <p class="untertitel warntext">
        Dein bisheriger Tresor wird beiseitegelegt (nicht gelöscht) und du
        beginnst mit einem leeren Tresor und neuem Passwort von vorn.
        Ohne das alte Passwort bleiben die alten Daten unlesbar.
      </p>
      <p class="untertitel">
        Hast du mehrere Organisationen, betrifft das <strong>alle</strong> auf diesem Gerät.
        Fehlt dir nur das Passwort einer einzelnen: Öffne die App mit einem anderen Passwort
        und setze sie in der Organisations-Auswahl oben links neu auf (die gesperrte anklicken,
        „Passwort vergessen?“).
      </p>

      <label for="bestaetigung">Tippe zur Bestätigung: <strong>NEU AUFSETZEN</strong></label>
      <input id="bestaetigung" type="text" bind:value={bestaetigung} />

      {#if fehler}<p class="fehler">{fehler}</p>{/if}

      <button
        class="gefahr"
        disabled={bestaetigung !== "NEU AUFSETZEN" || beschaeftigt}
        onclick={neuAufsetzen}
      >
        Ja, neu aufsetzen
      </button>
      <button class="leise" onclick={() => { fehler = ""; ansicht = "entsperren"; }}>
        Abbrechen
      </button>
    </div>
  </div>
{:else if ansicht === "offen"}
  <div class="app">
    <svg class="sprite" width="0" height="0" aria-hidden="true">
      <symbol id="nav-uebersicht" viewBox="0 0 24 24"><path d="M4 11.5 12 5l8 6.5"/><path d="M6 10v9h12v-9"/><path d="M10 19v-5h4v5"/></symbol>
      <symbol id="nav-foerderungen" viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/></symbol>
      <symbol id="nav-merkliste" viewBox="0 0 24 24"><path d="M7 4h7l4 4v12H7z"/><path d="M14 4v4h4"/><path d="M10 13h5M10 16.5h5"/></symbol>
      <symbol id="nav-fristen" viewBox="0 0 24 24"><rect x="4" y="5.5" width="16" height="14.5" rx="2"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/></symbol>
      <symbol id="nav-formular" viewBox="0 0 24 24"><path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/></symbol>
      <symbol id="nav-kostenplan" viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 9.5h16M10 9.5V20"/></symbol>
      <symbol id="nav-belege" viewBox="0 0 24 24"><path d="M6 3.5h12v17l-2.5-1.5-2 1.5-1.5-1.5-1.5 1.5-2-1.5L6 20.5z"/><path d="M9 8.5h6M9 12h6"/></symbol>
      <symbol id="nav-kostenstellen" viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h16"/><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="8" cy="18" r="1.6"/></symbol>
      <symbol id="nav-geldquellen" viewBox="0 0 24 24"><ellipse cx="12" cy="7" rx="6.5" ry="2.8"/><path d="M5.5 7v5c0 1.5 2.9 2.8 6.5 2.8s6.5-1.3 6.5-2.8V7"/><path d="M5.5 12v5c0 1.5 2.9 2.8 6.5 2.8s6.5-1.3 6.5-2.8v-5"/></symbol>
      <symbol id="nav-zuteilung" viewBox="0 0 24 24"><path d="M12 4v6"/><path d="M12 10c0 3-6 3-6 6v4M12 10c0 3 6 3 6 6v4"/><path d="m4 18 2 2 2-2M16 18l2 2 2-2"/></symbol>
      <symbol id="nav-sachbericht" viewBox="0 0 24 24"><path d="M14.5 4.5 19.5 9.5 9 20H4v-5z"/><path d="m12.5 6.5 5 5"/></symbol>
      <symbol id="nav-stammdaten" viewBox="0 0 24 24"><circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5"/></symbol>
      <symbol id="nav-sicherung" viewBox="0 0 24 24"><path d="M12 3.5 19 6v5.5c0 4.3-3 7.6-7 9-4-1.4-7-4.7-7-9V6z"/><path d="m9 12 2 2 4-4"/></symbol>
      <symbol id="nav-handbuch" viewBox="0 0 24 24"><path d="M5 5.5A2.5 2.5 0 0 1 7.5 3H19v14.5H7.5A2.5 2.5 0 0 0 5 20z"/><path d="M5 20a1.5 1.5 0 0 0 1.5 1.5H19"/><path d="M9 7.5h6"/></symbol>
      <symbol id="nav-sperren" viewBox="0 0 24 24"><rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/></symbol>
    </svg>
    <header class="kopf">
      <div class="links">
        <span class="logo" role="img" aria-label="Antrag 3000">
          <svg class="logo-marke" viewBox="19.75 9.5 89.5 89.5" aria-hidden="true">
            <g fill="var(--akzent-hell)">
              <rect x="30" y="88" width="62" height="7" rx="3" transform="rotate(0.5 61 91.5)"></rect>
              <rect x="27" y="78.5" width="66" height="7" rx="3" transform="rotate(-1.5 60 82)" opacity="0.9"></rect>
              <rect x="33" y="69" width="70" height="7" rx="3" transform="rotate(1 68 72.5)"></rect>
              <rect x="31" y="59.5" width="58" height="7" rx="3" transform="rotate(2 60 63)" opacity="0.92"></rect>
              <rect x="26" y="50" width="66" height="7" rx="3" transform="rotate(-1 59 53.5)"></rect>
              <rect x="34" y="40.5" width="68" height="7" rx="3" transform="rotate(1.5 68 44)" opacity="0.9"></rect>
              <rect x="30" y="31" width="56" height="7" rx="3" transform="rotate(-2.5 58 34.5)"></rect>
              <rect x="29" y="22" width="62" height="7" rx="3" transform="rotate(1.5 60 25.5)" opacity="0.94"></rect>
              <rect x="35" y="13.5" width="52" height="7" rx="3" transform="rotate(4 61 17)"></rect>
            </g>
          </svg>
          <span class="logo-wort" aria-hidden="true">Antrag <span>3000</span></span>
        </span>
        <div class="projektwahl">
          <div class="projekt-menu">
            <button
              class="projekt-knopf org-knopf"
              onclick={() => (orgMenuOffen = !orgMenuOffen)}
              aria-haspopup="true"
              aria-expanded={orgMenuOffen}
              title="Organisation wechseln, anlegen oder umbenennen"
            >
              <span class="knopf-text">{orgName(daten)}</span><span class="pfeil">▾</span>
            </button>
            {#if orgMenuOffen}
              <div class="menu-backdrop" onclick={() => (orgMenuOffen = false)} role="presentation"></div>
              <div class="projekt-liste" role="menu">
                <div class="menu-titel">Organisationen</div>
                {#each orgEintraege as e (e.id)}
                  <div class="projekt-zeile" class:aktiv={e.aktiv}>
                    {#if e.offen}
                      <button class="projekt-name" onclick={() => orgWechseln(e.id)}>{e.name}</button>
                      <button class="zeile-icon" title="Umbenennen" aria-label={`Organisation „${e.name}" umbenennen`} onclick={() => orgUmbenennenFuer(e)}>✏️</button>
                      {#if !e.aktiv}
                        <button class="zeile-icon" title="Von diesem Gerät entfernen" aria-label={`Organisation „${e.name}" entfernen`} onclick={() => { orgMenuOffen = false; orgEntfernenFehler = ""; orgEntfernenZiel = e; }}>🗑</button>
                      {/if}
                    {:else}
                      <button class="projekt-name gesperrt" title="Mit ihrem Passwort öffnen" onclick={() => orgOeffnenFuer(e)}>🔒 {e.name}</button>
                    {/if}
                  </div>
                {/each}
                <button class="projekt-neu" onclick={orgNeuOeffnen}>+ Neue Organisation</button>
                <button class="projekt-neu" onclick={() => weitergabeOeffnen("nehmen")}>+ Organisation aus Datei hinzufügen …</button>
                <button class="projekt-neu" onclick={() => weitergabeOeffnen("geben")}>↗ „{orgName(daten)}“ weitergeben …</button>
              </div>
            {/if}
          </div>
          <span class="pfad-trenner org-trenner" aria-hidden="true">›</span>
          {#if daten.projekte.length === 0}
            <button class="leise" onclick={neuesProjektOeffnen}>
              + Erstes Projekt erstellen
            </button>
          {:else}
            <div class="projekt-menu">
              <button
                class="projekt-knopf"
                onclick={() => {
                  projektMenuOffen = !projektMenuOffen;
                  teilNeuAbbrechen();
                }}
                aria-haspopup="true"
                aria-expanded={projektMenuOffen}
                title={gruppeAktiv
                  ? `Projektgruppe „${gruppeAktiv.name}" – Ausgabe wählen zum Bearbeiten`
                  : teilAktiv
                    ? `${aktivesProjekt.name} › ${teilAktiv.name} – Projekt oder Teil wechseln`
                    : "Projekt wechseln, umbenennen oder löschen"}
              >
                {#if gruppeAktiv}<span class="knopf-text">📚 {gruppeAktiv.name}</span>{:else}{#if schreibschutz}🔒 {/if}<span class="knopf-text">{aktivesProjekt?.name ?? "Projekt wählen"}{#if teilAktiv}<span class="pfad-trenner">›</span>{teilAktiv.name}{/if}</span>{/if}<span class="pfeil">▾</span>
              </button>
              {#if projektMenuOffen}
                <div class="menu-backdrop" onclick={() => (projektMenuOffen = false)} role="presentation"></div>
                <div class="projekt-liste" role="menu">
                  {#each aktiveGruppen as g (g.gruppe?.id ?? "_ohne")}
                    {#if g.gruppe}
                      <div class="gruppe-kopf">
                        <button class="gruppe-name" class:aktiv={gruppeAktiv?.id === g.gruppe.id} title="Übersicht dieser Projektgruppe" onclick={() => gruppeWaehlen(g.gruppe)}>📚 {g.gruppe.name}</button>
                        <button class="zeile-icon" title="Projektgruppe umbenennen" aria-label={`Projektgruppe „${g.gruppe.name}" umbenennen`} onclick={() => gruppeUmbenennenOeffnen(g.gruppe)}>✏️</button>
                        <button class="zeile-icon" title="Projektgruppe auflösen" aria-label={`Projektgruppe „${g.gruppe.name}" auflösen`} onclick={() => gruppeAufloesenFuer(g.gruppe)}>✕</button>
                      </div>
                    {/if}
                    {#each g.projekte as p (p.id)}
                      {@const teile = p.bausteine ?? []}
                      {@const offen = istAufgeklappt(p)}
                      {@const istAktiv = p.id === daten.aktivesProjektId}
                      <div
                        class="projekt-zeile"
                        class:aktiv={istAktiv && !teilAktiv && !gruppeAktiv}
                        class:im-pfad={istAktiv && !!teilAktiv}
                        class:in-gruppe={!!g.gruppe}
                      >
                        {#if teile.length}
                          <button
                            class="aufklapper"
                            aria-expanded={offen}
                            aria-label={`Teile von „${p.name}" ${offen ? "zuklappen" : "aufklappen"}`}
                            onclick={() => aufklappen(p)}
                          >{offen ? "▾" : "▸"}</button>
                        {:else if baumMitTeilen}
                          <span class="aufklapper-platz" aria-hidden="true"></span>
                        {/if}
                        <button class="projekt-name" onclick={() => projektWaehlen(p.id)}>
                          {p.name}
                        </button>
                        <button class="zeile-icon" title="Bearbeiten (Name, Gruppe)" aria-label={`Projekt „${p.name}" bearbeiten`} onclick={() => umbenennenOeffnenFuer(p)}>✏️</button>
                        <button class="zeile-icon" title="Archivieren" aria-label={`Projekt „${p.name}" archivieren`} onclick={() => projektArchivieren(p)}>📥</button>
                        <button class="zeile-icon" title="Löschen" aria-label={`Projekt „${p.name}" löschen`} onclick={() => loeschenOeffnenFuer(p)}>🗑</button>
                      </div>
                      <!-- Jedes Plus steht dort, wo das Neue im Baum erscheint: ein Teil
                           unter seiner Ausgabe, eine Ausgabe am Ende ihrer Gruppe. -->
                      {#if offen && (teile.length || istAktiv || teilNeuFuer === p.id)}
                        {#each teile as t (t.id)}
                          <div class="projekt-zeile teil-zeile" class:aktiv={istAktiv && teilAktiv?.id === t.id} class:in-gruppe={!!g.gruppe}>
                            <button class="projekt-name" onclick={() => teilWaehlen(p, t)}>
                              {t.name}<span class="teil-marke">Teil</span>
                            </button>
                          </div>
                        {/each}
                        {#if teilNeuFuer === p.id}
                          <form class="teil-neu" class:in-gruppe={!!g.gruppe} onsubmit={(e) => teilNeuAnlegen(e, p)}>
                            <input
                              id="teil-neu"
                              type="text"
                              bind:value={teilNeuName}
                              placeholder="Name, z. B. Konzert Mai"
                              aria-label={`Neuer Teil in „${p.name}"`}
                              oninput={() => (teilNeuFehler = "")}
                              onkeydown={(e) => {
                                if (e.key === "Escape") teilNeuAbbrechen();
                              }}
                            />
                            <button type="submit">Anlegen</button>
                            {#if teilNeuFehler}
                              <p class="teil-neu-fehler" role="alert">{teilNeuFehler}</p>
                            {/if}
                          </form>
                        {:else}
                          <div class="plus-zeile" class:in-gruppe={!!g.gruppe}>
                            <button class="teil-plus" onclick={() => teilNeuOeffnen(p)}>+ Teil</button>
                            {#if !g.gruppe && istAktiv}
                              <!-- Ohne Gruppe gibt es kein Gruppen-Ende für „+ nächste Ausgabe". -->
                              <span class="plus-trenner" aria-hidden="true">·</span>
                              <button class="teil-plus" onclick={() => ausgabeOeffnen(p)}>+ nächste Ausgabe</button>
                            {/if}
                          </div>
                        {/if}
                      {/if}
                    {/each}
                    {#if g.gruppe}
                      <button
                        class="ausgabe-plus"
                        class:mit-pfeil={baumMitTeilen}
                        title="Neue Ausgabe in dieser Gruppe; Vorlage ist die aktive oder die letzte Ausgabe"
                        onclick={() => ausgabeOeffnen(g.projekte.find((x) => x.id === daten.aktivesProjektId) ?? g.projekte.at(-1))}
                      >+ nächste Ausgabe</button>
                    {/if}
                  {/each}
                  {#if aktiveProjekte.length === 0}
                    <div class="menu-leer">Alle Projekte sind archiviert.</div>
                  {/if}
                  <button class="projekt-neu" onclick={() => { projektMenuOffen = false; neuesProjektOeffnen(); }}>
                    + Neues Projekt
                  </button>
                  {#if aktivesProjekt?.archiviert}
                    <!-- Ein archiviertes Projekt steht nicht im Baum; die nächste
                         Ausgabe lässt sich trotzdem von ihm anlegen. -->
                    <button class="projekt-neu ausgabe" onclick={() => ausgabeOeffnen(aktivesProjekt)}>
                      + Nächste Ausgabe von „{aktivesProjekt.name}"
                    </button>
                  {/if}

                  {#if archivierteProjekte.length}
                    <button class="archiv-kopf" onclick={() => (archivOffen = !archivOffen)} aria-expanded={archivOffen}>
                      <span class="pfeil-klein">{archivOffen ? "▾" : "▸"}</span> Archiv ({archivierteProjekte.length})
                    </button>
                    {#if archivOffen}
                      {#each archivGruppen as g (g.gruppe?.id ?? "_ohne")}
                        {#if g.gruppe}
                          <div class="gruppe-kopf">
                            <button class="gruppe-name" class:aktiv={gruppeAktiv?.id === g.gruppe.id} title="Übersicht dieser Projektgruppe" onclick={() => gruppeWaehlen(g.gruppe)}>📚 {g.gruppe.name}</button>
                          </div>
                        {/if}
                        {#each g.projekte as p (p.id)}
                          <div class="projekt-zeile archiviert" class:aktiv={p.id === daten.aktivesProjektId && !gruppeAktiv} class:in-gruppe={!!g.gruppe}>
                            <button class="projekt-name" onclick={() => projektWaehlen(p.id)} title="Archiviert – nur ansehen">🔒 {p.name}</button>
                            <button class="zeile-icon" title="Aus dem Archiv holen" aria-label={`Projekt „${p.name}" aus dem Archiv holen`} onclick={() => projektEntarchivieren(p)}>↩︎</button>
                            <button class="zeile-icon" title="Löschen" aria-label={`Projekt „${p.name}" löschen`} onclick={() => loeschenOeffnenFuer(p)}>🗑</button>
                          </div>
                        {/each}
                      {/each}
                    {/if}
                  {/if}
                </div>
              {/if}
            </div>
          {/if}
        </div>
      </div>
      <div class="rechts">
        <span class="verbindung" title={verbindungsStatus.text}>
          <span class="status-punkt {verbindungsStatus.klasse}" aria-hidden="true"></span>
          <span class="verbindung-text">{verbindungsStatus.kurz}</span>
        </span>
        <button class="sperren" onclick={async () => (await verlassenErlaubt()) && sperren()}>
          <svg class="ic" aria-hidden="true"><use href="#nav-sperren" /></svg>Sperren
        </button>
      </div>
    </header>
    <div class="rumpf">
    <nav
      class="leiste"
      aria-label="Bereiche"
      title={gruppeAktiv ? "Zum Bearbeiten im Projektmenü eine Ausgabe oder einen Teil wählen" : undefined}
    >
      <div class="leiste-gruppe">
        <button class="eintrag" aria-current={bereich === "uebersicht" ? "page" : undefined} onclick={() => zu("uebersicht")}>
          <svg class="ic" aria-hidden="true"><use href="#nav-uebersicht" /></svg><span class="eintrag-text">Übersicht</span>
        </button>
      </div>
      {#each NAV_GRUPPEN as g (g.id)}
        <div class="leiste-gruppe" role="group" aria-labelledby={`leiste-${g.id}`}>
          <div class="leiste-titel" id={`leiste-${g.id}`}>{g.titel}</div>
          {#each g.eintraege as e (e.bereich)}
            {@const zahl = gruppeAktiv ? 0 : navZahl(e.bereich)}
            <button
              class="eintrag"
              aria-current={bereich === e.bereich && !gruppeAktiv ? "page" : undefined}
              disabled={!!gruppeAktiv}
              onclick={() => zu(e.bereich)}
            >
              <svg class="ic" aria-hidden="true"><use href={`#nav-${e.bereich}`} /></svg><span class="eintrag-text">{e.text}</span>
              {#if zahl}<span class="eintrag-zahl">{zahl}</span>{/if}
              {#if e.bereich === "sachbericht" && dispoZahlenNeu && !gruppeAktiv}<span class="eintrag-zahl">neu<span class="nur-vorlesen">: Zahlen von Dispo 3000</span></span>{/if}
            </button>
          {/each}
        </div>
      {/each}
      <div class="leiste-fuss">
        <button class="eintrag" aria-current={bereich === "stammdaten" ? "page" : undefined} onclick={() => zu("stammdaten")}>
          <svg class="ic" aria-hidden="true"><use href="#nav-stammdaten" /></svg><span class="eintrag-text">Stammdaten &amp; Team</span>
          {#if teamVorschlagNeu}<span class="eintrag-zahl">neu<span class="nur-vorlesen">: Vorschlag aus Dispo 3000 fürs Team</span></span>{/if}
        </button>
        <button class="eintrag sicherung" class:faellig={sicherungStand.faellig} onclick={() => (sicherungOffen = true)}>
          <svg class="ic" aria-hidden="true"><use href="#nav-sicherung" /></svg>
          <span class="eintrag-text">Sicherung<small>{sicherungStand.text}</small></span>
        </button>
        <button class="eintrag" onclick={handbuchOeffnen} title="Benutzerhandbuch als PDF öffnen">
          <svg class="ic" aria-hidden="true"><use href="#nav-handbuch" /></svg><span class="eintrag-text">Handbuch</span>
        </button>
        <div class="leiste-klein">
          {#if appVersion}<span>Version {appVersion}</span>{/if}
          <button class="text-knopf" onclick={updateSuchen}>Update suchen</button>
        </div>
      </div>
    </nav>
    <div class="inhalt">
    {#if ordnerHinweise.length > 0}
      <div class="archiv-banner" role="status">
        <span>📁 {ordnerHinweise.join(" ")}</span>
        <button class="archiv-holen" onclick={() => (ordnerHinweise = [])}>Verstanden</button>
      </div>
    {/if}
    {#if schreibschutz && !gruppeAktiv}
      <div class="archiv-banner" role="status">
        <span>🔒 Dieses Projekt ist <strong>archiviert</strong> und wird nur angezeigt – Änderungen sind gesperrt.</span>
        <button class="archiv-holen" onclick={() => projektEntarchivieren(aktivesProjekt)}>Aus dem Archiv holen</button>
      </div>
    {/if}
    {#if bereich === "uebersicht" && !gruppeAktiv && sicherungStand.faellig}
      <div class="sicherung-hinweis" role="status">
        <span>
          {#if sicherungStand.tage === null}
            Du hast noch keine Sicherung gemacht. Dein Tresor liegt nur auf diesem Gerät – ohne Sicherung wäre er bei einem Defekt verloren.
          {:else}
            Deine letzte Sicherung ist {sicherungStand.tage} Tage her. Änderungen seitdem wären bei einem Defekt des Geräts verloren.
          {/if}
        </span>
        <button class="hinweis-knopf" onclick={() => (sicherungOffen = true)}>Jetzt sichern</button>
      </div>
    {/if}
    <main inert={schreibschutz && !gruppeAktiv}>
      {#if teilAktiv && !TEIL_BEREICHE.includes(bereich) && bereich !== "stammdaten"}
        <div class="teil-band-rahmen">
          <TeilBand teil={teilAktiv} ausgabeName={aktivesProjekt.name} ganzeAusgabe={() => (teilWahl = null)} ganz />
        </div>
      {/if}
      {#if bereich === "uebersicht" && gruppenDaten}
        <GruppenUebersicht uebersicht={gruppenDaten} aktivId={daten.aktivesProjektId} ausgabeOeffnen={projektWaehlen} />
      {:else if bereich === "uebersicht"}
        <Uebersicht
          projekt={aktivesProjekt}
          foerderungen={alleFoerderungen}
          teamBoard={daten.sync?.teamBoard ?? null}
          {meineProjektIds}
          foerderungLabel={boardFoerderungLabel}
          interneAnlegen={interneFristAnlegen}
          {zuZiel}
          projektErstellen={neuesProjektOeffnen}
        />
      {:else if bereich === "foerderungen"}
        <div class="unter-reiter">
          <button class:aktiv={foerderAnsicht === "alle"} onclick={() => (foerderAnsicht = "alle")}>
            Alle Förderungen
          </button>
          <button class:aktiv={foerderAnsicht === "passend"} onclick={() => (foerderAnsicht = "passend")}>
            Passende für mich
          </button>
        </div>
        {#if foerderAnsicht === "alle"}
          <Foerderungen
            merkliste={aktivesProjekt?.merkliste ?? null}
            umschalten={merklisteUmschalten}
            oeffneKatalog={() => (katalogOffen = true)}
            standFuer={katalogStandFuer}
            neuFelderFuer={katalogNeuFelder}
            {logoHerunterladen}
          />
        {:else if !aktivesProjekt}
          <div class="leer-projekt">
            <div class="karte">
              <h1>Noch kein Projekt</h1>
              <p class="untertitel">
                „Passende für mich" gehört zu einem Projekt – mit eigenem Fragebogen.
                Erstelle zuerst ein Projekt.
              </p>
              <button onclick={neuesProjektOeffnen}>Projekt erstellen</button>
            </div>
          </div>
        {:else}
          {#key daten.aktivesProjektId}
            <Matching
              antworten={aktivesProjekt?.fragebogen ?? null}
              speichern={fragebogenSpeichern}
              merkliste={aktivesProjekt.merkliste}
              umschalten={merklisteUmschalten}
              oeffneKatalog={() => (katalogOffen = true)}
              standFuer={katalogStandFuer}
              neuFelderFuer={katalogNeuFelder}
              {logoHerunterladen}
            />
          {/key}
        {/if}
      {:else if bereich === "stammdaten"}
        <div class="konto-seite">
          <div class="konto-spalte konto-links">
            <Stammdaten stammdaten={daten.stammdaten} speichern={stammdatenSpeichern} />
          </div>
          <div class="konto-spalte konto-rechts">
            {#key orgId}<TeamVorschlag team={teamVorschlag} />{/key}
            <div class="modus-wahl">
              <span class="modus-titel">Betriebsart</span>
              <div class="modus-knoepfe">
                <button class:aktiv={daten.modus === "einzel"} onclick={() => modusWaehlen("einzel")}>
                  Einzelplatz
                </button>
                <button class:aktiv={daten.modus === "team"} onclick={() => modusWaehlen("team")}>
                  Team
                </button>
              </div>
              {#if daten.modusHinweisAus}
                <button class="modus-hinweis-an" onclick={modusHinweisWiederAn}>
                  Erklärung beim Umstellen wieder zeigen
                </button>
              {/if}
            </div>

            {#if daten.modus === "einzel"}
              <div class="einzel-panel">
                <h2>Einzelplatz</h2>
                <p class="dezent">
                  Du nutzt Antrag 3000 allein. <strong>App-Updates</strong> und die
                  <strong>Förder-Datenbank</strong> erhältst du vom Server – ganz ohne
                  Zugangs-Paket. Status, Fristen und eigene Förderer bleiben rein lokal
                  (keine Synchronisation).
                </p>
                <div class="einzel-knoepfe">
                  <button class="primaer" onclick={einzelKatalogHolen}>
                    Förder-Datenbank aktualisieren
                  </button>
                </div>
                <button type="button" class="self-host-toggle" onclick={() => (selfHostOffen = !selfHostOffen)}>
                  {selfHostOffen ? "▾" : "▸"} Erweitert (Self-Hosting)
                </button>
                {#if selfHostOffen}
                  <p class="dezent klein">
                    Die Server-Adresse ist fest eingebacken (Antrag 3000). Nur
                    ändern, wenn du einen <strong>eigenen Server</strong>
                    betreibst.
                  </p>
                  <label for="einzel-server">Update-Server (Adresse)</label>
                  <input
                    id="einzel-server"
                    type="text"
                    bind:value={daten.einzelServer}
                    onchange={tresorSpeichern}
                    placeholder="https://sync.antrag3000.de"
                  />
                {/if}
                {#if einzelMeldung}<p class="einzel-meldung">{einzelMeldung}</p>{/if}
                <p class="dezent klein">
                  Nach App-Updates suchst du unten in der Seitenleiste mit „Update suchen“
                  {daten.netzModus === "auto" ? "(wird beim Start automatisch geprüft)." : "(nur auf Knopfdruck)."}
                </p>
              </div>
            {:else}
            <TeamSync
              sync={daten.sync}
              laden={zugangspaketLaden}
              testen={verbindungPruefen}
              trennen={teamTrennen}
              wiederVerbinden={teamWiederVerbinden}
              ausweisLoeschen={() => teamUmgebung().speichern(teamKonto.ausweisLoeschen)}
              ruht={teamKonto.ruhendVon(daten)}
              belegt={teamKonto.istBelegt(daten)}
              kontoPruefen={teamVorschlag.pruefen}
              einladungAnnehmen={einladungAnnehmen}
              mitgliedEinladen={mitgliedEinladen}
              mitgliederHolen={mitgliederHolen}
              mitgliedStatusSetzen={mitgliedStatusSetzen}
              teamErstellen={teamErstellen}
              standardEnrollUrl={daten.einzelServer ?? ""}
              standardSyncAdresse={STANDARD_TEAM_SYNC}
              starten={autoSyncStarten}
              stoppen={autoSyncStoppen}
              pruefen={verbindungPruefen}
              {syncLaeuft}
              {syncVerbunden}
              {syncWartung}
              {syncMeldung}
              {zuletztGeprueft}
              {protokoll}
              trockenlaufBauen={trockenlaufKoerper}
              trockenlaufSenden={trockenlaufSenden}
              teamBoard={daten.sync?.teamBoard ?? null}
              letzterAbgleich={daten.sync?.letzterAbgleich ?? null}
              {meineProjektIds}
              foerderungLabel={boardFoerderungLabel}
              automatisch={daten.netzModus === "auto"}
            />
            {/if}

            {#if DISPO_FREIGESCHALTET}
              <DispoVerbindung dispo={dispoKopplung} />
            {/if}

            <div class="einzel-panel netz-karte">
              <h2>Internet-Verbindungen</h2>
              <p class="dezent">
                {#if daten.netzModus === "knopf"}
                  <strong>Nur auf Knopfdruck:</strong> Die App verbindet sich nur, wenn du
                  „⬆ Update" oder „Förder-Datenbank aktualisieren" drückst.
                {:else}
                  <strong>Automatisch:</strong> Beim Start sieht die App einmal nach App-Updates
                  und Neuem in der Förder-Datenbank. Deine Daten bleiben dabei auf diesem Gerät.
                {/if}
              </p>
              <div class="netz-knoepfe">
                <button class="primaer" onclick={() => (netzHinweisOffen = true)}>🌐 Ändern · Was wird übertragen?</button>
                <button class="primaer" onclick={() => (protokollOffen = true)}>
                  📋 Verbindungsprotokoll ({verbindungen.reduce((s, v) => s + v.anzahl, 0)})
                </button>
              </div>
            </div>

            <div class="einzel-panel passwort-karte">
              <h2>Tresor-Passwort</h2>
              <p class="dezent">Dein Passwort schützt alle Daten dieser Organisation. Hier kannst du es
                ändern – normalerweise mit deinem aktuellen Passwort. Hast du es vergessen und die
                App über „Auf diesem Gerät merken“ geöffnet, geht es auch ohne.</p>
              <button class="primaer" onclick={() => (passwortOffen = true)}>🔑 Passwort ändern</button>
              {#if merkenMoeglich}
                <label class="merken-org">
                  <input type="checkbox" checked={aktivGemerkt} onchange={(e) => aktivMerken(e.currentTarget.checked)} />
                  „{orgName(daten)}“ auf diesem Gerät merken (ohne Passwort starten)
                </label>
              {/if}
            </div>
          </div>
        </div>
      {:else if !aktivesProjekt}
        <div class="leer-projekt">
          <div class="karte">
            <h1>Noch kein Projekt erstellt</h1>
            <p class="untertitel">
              „Passende für mich“ und Anträge gehören immer zu einem Projekt –
              mit eigenem Fragebogen und eigener Auswahl. Erstelle dein
              erstes Projekt, um loszulegen.
            </p>
            <button onclick={neuesProjektOeffnen}>
              Projekt erstellen
            </button>
          </div>
        </div>
      {:else if bereich === "formular"}
        {#key daten.aktivesProjektId}
          <SammelFormular
            formular={aktivesProjekt.formular}
            bausteine={aktivesProjekt.bausteine ?? []}
            teil={teilAktiv}
            ausgabeName={aktivesProjekt.name}
            ganzeAusgabe={() => (teilWahl = null)}
            speichern={formularSpeichern}
            wordErzeugen={formularWordErzeugen}
            cryptpad={{
              projektName: aktivesProjekt.name,
              hinweisAus: !!aktivesProjekt.cryptpadHinweisAus,
              hinweisMerken: cryptpadHinweisMerken,
              dokumentSpeichern: cryptpadDokumentSpeichern,
            }}
          >
            {#snippet oben()}
              <Zusammenarbeit
                projekt={aktivesProjekt}
                speichern={tresorSpeichern}
                teamModus={daten.modus === "team"}
                ordnerOeffnen={() => ordnerOeffnen()}
                {foerderungName}
              />
            {/snippet}
          </SammelFormular>
        {/key}
      {:else if bereich === "kostenplan"}
        {#key daten.aktivesProjektId}
          <KostenPlan
            ablage={ablagePfad}
            kfp={aktivesProjekt.kfp}
            bausteine={aktivesProjekt.bausteine ?? []}
            teilAntraege={hatTeilAntraege(aktivesProjekt)}
            teil={teilAktiv}
            ganzeAusgabe={() => (teilWahl = null)}
            merkliste={aktivesProjekt.merkliste}
            foerderungen={alleFoerderungen}
            projektName={aktivesProjekt.name}
            speichern={kfpSpeichern}
            excelErzeugen={kfpExcelErzeugen}
            hinweisAusblenden={aktivesProjekt.kfpHinweisAusblenden}
            hinweisMerken={kfpHinweisMerken}
            zeitraum={[aktivesProjekt.formular?.zeitraum, aktivesProjekt.formular?.zeitraumVon, aktivesProjekt.formular?.zeitraumBis].filter(Boolean).join(" ")}
          />
        {/key}
      {:else if bereich === "belege"}
        {#key daten.aktivesProjektId}
          <Abrechnung
            belege={aktivesProjekt.abrechnung.belege}
            speichern={belegeSpeichern}
            projektName={aktivesProjekt.name}
            kfp={aktivesProjekt.kfp}
            bausteine={aktivesProjekt.bausteine ?? []}
            teil={teilAktiv}
            ganzeAusgabe={() => (teilWahl = null)}
            {kostenstelleAnlegen}
            dateiHinzufuegen={belegDateiHinzufuegen}
            dateiOeffnen={belegDateiOeffnen}
            dateiEntfernen={belegDateiEntfernen}
            belegOrdnerOeffnen={belegOrdnerOeffnen}
            papierkramUebergeben={PAPIERKRAM_FREIGESCHALTET ? papierkramUebergeben : null}
            {papierkramKopplung}
          />
        {/key}
      {:else if bereich === "kostenstellen"}
        {#key daten.aktivesProjektId}
          <Kostenstellen
            kfp={aktivesProjekt.kfp}
            belege={aktivesProjekt.abrechnung.belege}
            projektName={aktivesProjekt.name}
            bausteine={aktivesProjekt.bausteine ?? []}
            teil={teilAktiv}
            ganzeAusgabe={() => (teilWahl = null)}
          />
        {/key}
      {:else if bereich === "geldquellen"}
        {#key daten.aktivesProjektId}
          <Geldquellen
            quellen={aktivesProjekt.abrechnung.quellen}
            speichern={quellenSpeichern}
            entfernen={quelleEntfernen}
            kfp={aktivesProjekt.kfp}
            belege={aktivesProjekt.abrechnung.belege}
            projektName={aktivesProjekt.name}
            dateiHinzufuegen={belegDateiHinzufuegen}
            dateiOeffnen={belegDateiOeffnen}
            dateiEntfernen={belegDateiEntfernen}
          />
        {/key}
      {:else if bereich === "zuteilung"}
        {#key daten.aktivesProjektId}
          <Zuteilung
            belege={aktivesProjekt.abrechnung.belege}
            quellen={aktivesProjekt.abrechnung.quellen}
            speichern={belegeSpeichern}
            kfp={aktivesProjekt.kfp}
            projektName={aktivesProjekt.name}
            nachweisPdf={(id) => nachweisExport(id, "pdf")}
            nachweisWord={(id) => nachweisExport(id, "word")}
            bausteine={aktivesProjekt.bausteine ?? []}
            antraege={aktivesProjekt.antraege ?? {}}
            sachberichtVorlage={aktivesProjekt.abrechnung.sachbericht}
          />
        {/key}
      {:else if bereich === "sachbericht"}
        {#key daten.aktivesProjektId}
          <Sachbericht
            sachbericht={aktivesProjekt.abrechnung.sachbericht}
            quellen={aktivesProjekt.abrechnung.quellen}
            speichern={sachberichtSpeichern}
            quelleSpeichern={quelleSachberichtSpeichern}
            projektName={aktivesProjekt.name}
            dispo={DISPO_FREIGESCHALTET ? zahlenVon(aktivesProjekt) : null}
            dispoGesehen={dispoZahlenGesehen}
          />
        {/key}
      {:else if bereich === "fristen"}
        <Kalender
          foerderungen={alleFoerderungen}
          merkliste={aktivesProjekt.merkliste}
          antraege={aktivesProjekt.antraege}
          interneFristen={aktivesProjekt.interneFristen}
          interneAnlegen={interneFristAnlegen}
          interneEntfernen={interneFristEntfernen}
          teamBoard={daten.sync?.teamBoard ?? null}
          {meineProjektIds}
          foerderungLabel={boardFoerderungLabel}
          {antragOeffnen}
        />
      {:else}
        <Merkliste
          foerderungen={alleFoerderungen}
          hinweis={katalog.daten.hinweis}
          merkliste={aktivesProjekt.merkliste}
          umschalten={merklisteUmschalten}
          {ordnerOeffnen}
          {dokumentHochladen}
          {antragsPdfVorschau}
          {antragsPdfSpeichern}
          antraege={aktivesProjekt.antraege}
          antragSpeichern={tresorSpeichern}
          projekt={aktivesProjekt}
          {vorigeAusgabe}
          teamModus={daten.modus === "team"}
          zumKostenplan={() => (bereich = "kostenplan")}
          teil={teilAktiv}
          ganzeAusgabe={() => (teilWahl = null)}
          eigeneAnlegen={eigeneFoerderungAnlegen}
          eigeneBearbeiten={eigeneFoerderungBearbeiten}
          oeffneKatalog={() => (katalogOffen = true)}
          aktualisierteIds={aktivesProjekt.katalogAktualisiert ?? []}
          hinweisVerwerfen={katalogHinweisVerwerfen}
          standFuer={katalogStandFuer}
          neuFelderFuer={katalogNeuFelder}
          {logoHerunterladen}
          offenId={offeneAntragId}
          {antragOeffnen}
          antragSchliessen={() => (antragOffen = null)}
          zuBereich={zu}
        />
      {/if}
    </main>
    </div>
    </div>

    {#if sicherungOffen}
      <Sicherung org={orgId} {orgOrdner} name={orgName(daten)} eintraege={orgEintraege} schliessen={() => (sicherungOffen = false)} {nachWiederherstellung} vorSichern={tresorSpeichern} nachSichern={sicherungVermerken} />
    {/if}

    {#if updateOffen}
      <UpdatePruefung schliessen={() => (updateOffen = false)} merkeUpdate={updateHinweisMerken} automatisch={updateAutomatisch} />
    {/if}

    {#if wasIstNeu}
      <div class="schleier-neu">
        <div use:alsDialog={{ schliessen: () => (wasIstNeu = null) }} class="dialog-neu">
          <h2>Was ist neu in {wasIstNeu.version}?</h2>
          {#if wasIstNeu.notes}
            <div class="neu-notizen">{wasIstNeu.notes}</div>
          {:else}
            <p style="color:var(--text-muted)">Die App wurde auf Version {wasIstNeu.version} aktualisiert.</p>
          {/if}
          <div class="neu-fuss">
            <button onclick={() => (wasIstNeu = null)}>Verstanden</button>
          </div>
        </div>
      </div>
    {/if}

    {#if macUpdate}
      <div class="schleier-neu">
        <div use:alsDialog={{ schliessen: () => (macUpdate = null) }} class="dialog-neu">
          <h2>Neue Version verfügbar: {macUpdate.version}</h2>
          <p style="color:var(--text-muted); line-height:1.55;">
            Auf dem Mac wird von Hand aktualisiert: Lade die neue Version
            herunter und öffne sie einmalig per Rechtsklick → „Öffnen".
          </p>
          {#if macUpdate.notes}
            <div class="neu-notizen">{macUpdate.notes}</div>
          {/if}
          {#if macUpdate.sha256}
            <p class="mac-hash">
              Prüfsumme (SHA-256) zum Selbst-Vergleichen:<br />
              <code>{macUpdate.sha256}</code>
            </p>
          {/if}
          <div class="neu-fuss">
            <button class="mac-spaeter" onclick={() => (macUpdate = null)}>Später</button>
            <button onclick={macHerunterladen}>⬇ Herunterladen</button>
          </div>
        </div>
      </div>
    {/if}

    {#if protokollOffen}
      <Verbindungsprotokoll schliessen={() => (protokollOffen = false)} />
    {/if}

    {#if netzHinweisOffen && !wasIstNeu}
      <NetzHinweis
        aktuell={daten.netzModus}
        server={serverName(daten.einzelServer)}
        team={daten.modus === "team"}
        waehlen={netzModusWaehlen}
        schliessen={() => (netzHinweisOffen = false)}
      />
    {/if}

    {#if passwortOffen}
      <PasswortAendern
        org={orgId}
        name={orgName(daten)}
        mehrere={alleOrgIds.length > 1}
        namenVon={(/** @type {string[]} */ ids) => ids.map((id) => orgEintraege.find((e) => e.id === id)?.name ?? NAME_UNBEKANNT)}
        aktuelleDaten={() => JSON.stringify($state.snapshot(daten))}
        schliessen={() => (passwortOffen = false)}
      />
    {/if}

    {#if modusHinweisZiel}
      <BetriebsartHinweis
        ziel={modusHinweisZiel}
        teamEingerichtet={!!daten.sync}
        automatisch={daten.netzModus === "auto"}
        abbrechen={() => (modusHinweisZiel = null)}
        bestaetigen={modusHinweisBestaetigt}
      />
    {/if}

    {#if katalogOffen}
      <KatalogUpdate
        schliessen={() => (katalogOffen = false)}
        updateAusDatei={katalogUpdateAusDatei}
        updateVomServer={katalogUpdateVomServer}
        syncEingerichtet={katalogServerBereit}
        zuruecksetzen={katalogZuruecksetzen}
        meldungen={daten.katalogMeldungen ?? []}
        {meldungAnlegen}
        {meldungEntfernen}
        perMail={!(daten.modus === "team" && daten.sync)}
        {meldungPerMail}
      />
    {/if}

    {#if ausgabeOffen && (ausgabeQuelle ?? aktivesProjekt)}
      <AusgabeDialog
        quelle={ausgabeQuelle ?? aktivesProjekt}
        projekte={daten.projekte}
        gruppen={daten.projektgruppen}
        abbrechen={ausgabeSchliessen}
        anlegen={ausgabeAnlegen}
      />
    {/if}

    {#snippet gruppenWahl()}
      {#if daten.projektgruppen.length}
        <label for="gruppe-wahl">Projektgruppe <span class="feld-optional">(optional)</span></label>
        <select id="gruppe-wahl" bind:value={gruppeWahl} disabled={!!neueGruppeName.trim()}>
          <option value={null}>— keine —</option>
          {#each daten.projektgruppen as g (g.id)}
            <option value={g.id}>{g.name}</option>
          {/each}
        </select>
        <input
          type="text"
          class="gruppe-neu-feld"
          aria-label="Neue Projektgruppe anlegen"
          bind:value={neueGruppeName}
          placeholder="… oder neue Projektgruppe anlegen"
        />
      {:else if gruppeAufgeklappt}
        <!-- Noch keine Gruppe: Eine Auswahl mit nur „keine" wäre sinnlos. -->
        <label for="gruppe-neu">Neue Projektgruppe <span class="feld-optional">(optional)</span></label>
        <input id="gruppe-neu" type="text" bind:value={neueGruppeName} placeholder="z. B. Festival" />
      {:else}
        <button
          type="button"
          class="gruppe-aufklappen"
          onclick={async () => {
            gruppeAufgeklappt = true;
            await tick();
            document.getElementById("gruppe-neu")?.focus();
          }}
        >+ In eine Projektgruppe einordnen</button>
      {/if}
    {/snippet}

    {#if neuesProjektOffen}
      <div class="schleier">
        <form use:alsDialog={{ schliessen: () => (neuesProjektOffen = false) }} class="karte" onsubmit={projektAnlegen}>
          <h1>Neues Projekt</h1>
          <label for="projektname">Name des Projekts</label>
          <input id="projektname" type="text" bind:value={neuerProjektName} />
          {#if neuerProjektPruefung.fehler}<p class="fehler" role="alert">{neuerProjektPruefung.fehler}</p>{/if}

          {@render gruppenWahl()}

          <button type="submit" disabled={!neuerProjektPruefung.ok}>Anlegen</button>
          <button type="button" class="leise" onclick={() => (neuesProjektOffen = false)}>
            Abbrechen
          </button>
        </form>
      </div>
    {/if}

    {#if umbenennenOffen}
      <div class="schleier">
        <form use:alsDialog={{ schliessen: () => (umbenennenOffen = false) }} class="karte" onsubmit={projektUmbenennen}>
          <h1>Projekt bearbeiten</h1>
          <label for="umbenennen">Name</label>
          <input id="umbenennen" type="text" bind:value={umbenennenName} oninput={() => (umbenennenFehler = "")} />
          {#if umbenennenPruefung.fehler || umbenennenFehler}<p class="fehler" role="alert">{umbenennenPruefung.fehler || umbenennenFehler}</p>{/if}

          {@render gruppenWahl()}

          <button type="submit" disabled={!umbenennenPruefung.ok}>Speichern</button>
          <button type="button" class="leise" onclick={() => (umbenennenOffen = false)}>
            Abbrechen
          </button>
        </form>
      </div>
    {/if}

    {#if gruppeUmbOffen}
      <div class="schleier">
        <form use:alsDialog={{ schliessen: () => (gruppeUmbOffen = false) }} class="karte" onsubmit={gruppeUmbenennenSpeichern}>
          <h1>Projektgruppe umbenennen</h1>
          <label for="gruppe-umb">Name</label>
          <input id="gruppe-umb" type="text" bind:value={gruppeUmbName} />
          {#if gruppeUmbPruefung.fehler}<p class="fehler" role="alert">{gruppeUmbPruefung.fehler}</p>{/if}
          <button type="submit" disabled={!gruppeUmbPruefung.ok}>Speichern</button>
          <button type="button" class="leise" onclick={() => (gruppeUmbOffen = false)}>Abbrechen</button>
        </form>
      </div>
    {/if}

    {#if loeschDialogOffen}
      <div class="schleier">
        <div use:alsDialog={{ schliessen: () => (loeschDialogOffen = false) }} class="karte">
          <h1>Projekt löschen?</h1>
          <p class="untertitel">
            Das Projekt <strong>„{aktivesProjekt?.name}"</strong> wird endgültig
            aus dem Tresor entfernt – mit Anträgen, Kostenplan und
            Abrechnung. Das lässt sich nicht rückgängig machen.
            Der Ordner <strong>{ablagePfad}\{aktivesProjekt?.name}</strong>
            mit deinen Dateien und Belegen bleibt stehen.
          </p>
          <button class="gefahr" onclick={projektLoeschen}>Ja, löschen</button>
          <button class="leise" onclick={() => (loeschDialogOffen = false)}>
            Abbrechen
          </button>
        </div>
      </div>
    {/if}

    {#if orgNeuOffen}
      <div class="schleier">
        <form use:alsDialog={{ schliessen: () => (orgNeuOffen = false) }} class="karte" onsubmit={orgAnlegen}>
          <h1>Neue Organisation</h1>
          <p class="untertitel">
            Eine Organisation hat eigene Stammdaten, eigene Projekte und ein
            eigenes Team. Sie startet leer.
          </p>
          <label for="org-neu-name">Name</label>
          <input id="org-neu-name" type="text" bind:value={orgNeuName} placeholder="z. B. Kulturverein Blau" />
          {#if orgNeuPruefung.fehler}<p class="fehler" role="alert">{orgNeuPruefung.fehler}</p>{/if}

          <fieldset class="org-passwort-wahl">
            <legend>Passwort</legend>
            <label class="wahl">
              <input type="radio" name="org-art" value="gleich" bind:group={orgNeuArt} onchange={() => (orgNeuFehler = "")} />
              <span><strong>Gleiches Passwort wie „{orgName(daten)}“</strong><br />
                Beim Anmelden öffnen sich beide; Umschalten mit einem Klick.</span>
            </label>
            <label class="wahl">
              <input type="radio" name="org-art" value="eigen" bind:group={orgNeuArt} onchange={() => (orgNeuFehler = "")} />
              <span><strong>Eigenes Passwort</strong><br />
                Bleibt zu, bis du sie mit ihrem Passwort öffnest.</span>
            </label>
          </fieldset>

          {#if orgNeuArt === "gleich"}
            <label for="org-neu-pw">Zur Bestätigung: Passwort von „{orgName(daten)}“</label>
            <input id="org-neu-pw" type="password" bind:value={orgNeuPasswort} autocomplete="current-password" oninput={() => (orgNeuFehler = "")} />
          {:else}
            <label for="org-neu-pw">Neues Passwort (mindestens 8 Zeichen)</label>
            <input id="org-neu-pw" type="password" bind:value={orgNeuPasswort} autocomplete="new-password" oninput={() => (orgNeuFehler = "")} />
            <label for="org-neu-pw2">Passwort wiederholen</label>
            <input id="org-neu-pw2" type="password" bind:value={orgNeuPasswortWdh} autocomplete="new-password" oninput={() => (orgNeuFehler = "")} />
            <p class="untertitel warntext">
              Auch dieses Passwort lässt sich nicht wiederherstellen.
            </p>
          {/if}
          {#if orgNeuFehler}<p class="fehler" role="alert">{orgNeuFehler}</p>{/if}

          <button type="submit" disabled={!orgNeuPruefung.ok || !orgNeuPasswort || beschaeftigt}>
            {beschaeftigt ? "Lege an …" : "Organisation anlegen"}
          </button>
          <button type="button" class="leise" onclick={() => (orgNeuOffen = false)}>Abbrechen</button>
        </form>
      </div>
    {/if}

    {#if weitergabeArt}
      <Weitergabe
        art={weitergabeArt}
        schliessen={() => (weitergabeArt = null)}
        org={orgId}
        {orgOrdner}
        name={orgName(daten)}
        inhalt={() => weitergabeInhalt($state.snapshot(daten))}
        vorSichern={tresorSpeichern}
        aktivName={orgName(daten)}
        eintraege={orgEintraege}
        vorlage={() => $state.snapshot(daten)}
        pruefePasswort={(/** @type {string} */ pw) => invoke("tresor_passwort_pruefen", { org: orgId, passwort: pw })}
        einrichten={orgEinrichten}
      />
    {/if}

    {#if orgOeffnenZiel}
      <div class="schleier">
        <form use:alsDialog={{ schliessen: () => (orgOeffnenZiel = null) }} class="karte" onsubmit={orgOeffnen}>
          {#if !orgNeuAufsetzen}
            <h1>„{orgOeffnenZiel.name}“ öffnen</h1>
            <p class="untertitel">Diese Organisation ist noch gesperrt. Gib ihr Passwort ein.</p>
            <label for="org-oeffnen-pw">Passwort</label>
            <!-- svelte-ignore a11y_autofocus -->
            <input id="org-oeffnen-pw" type="password" bind:value={orgOeffnenPasswort} autocomplete="current-password" autofocus oninput={() => (orgOeffnenFehler = "")} />
            {#if orgOeffnenFehler}<p class="fehler" role="alert">{orgOeffnenFehler}</p>{/if}
            <button type="submit" disabled={!orgOeffnenPasswort || beschaeftigt}>{beschaeftigt ? "Öffne …" : "Öffnen"}</button>
            <button type="button" class="leise" onclick={() => (orgOeffnenZiel = null)}>Abbrechen</button>
            <button type="button" class="leise" onclick={() => { orgOeffnenFehler = ""; orgNeuAufsetzenText = ""; orgNeuAufsetzen = true; }}>
              Passwort vergessen? Diese Organisation neu aufsetzen …
            </button>
          {:else}
            <h1>„{orgOeffnenZiel.name}“ neu aufsetzen?</h1>
            <p class="untertitel warntext">
              Nur diese Organisation wird beiseitegelegt (nicht gelöscht): Stammdaten,
              Projekte, Anträge und Abrechnung bleiben ohne ihr Passwort unlesbar.
              Deine anderen Organisationen bleiben, wie sie sind.
            </p>
            <p class="untertitel">
              Ihr Ordner unter <strong>Dokumente\Antrag 3000</strong> mit den Dateien bleibt stehen.
              Legst du danach eine neue Organisation mit demselben Namen an, bekommt sie einen
              eigenen, neuen Ordner (z. B. „Name (2)“).
            </p>
            <label for="org-neu-aufsetzen">Tippe zur Bestätigung: <strong>NEU AUFSETZEN</strong></label>
            <input id="org-neu-aufsetzen" type="text" bind:value={orgNeuAufsetzenText} />
            {#if orgOeffnenFehler}<p class="fehler" role="alert">{orgOeffnenFehler}</p>{/if}
            <button type="button" class="gefahr" disabled={orgNeuAufsetzenText !== "NEU AUFSETZEN" || beschaeftigt} onclick={gesperrteNeuAufsetzen}>
              Ja, neu aufsetzen
            </button>
            <button type="button" class="leise" onclick={() => { orgOeffnenFehler = ""; orgNeuAufsetzen = false; }}>Zurück</button>
          {/if}
        </form>
      </div>
    {/if}

    {#if orgUmbId}
      <div class="schleier">
        <form use:alsDialog={{ schliessen: () => (orgUmbId = null) }} class="karte" onsubmit={orgUmbenennen}>
          <h1>Organisation umbenennen</h1>
          <label for="org-umb">Name</label>
          <input id="org-umb" type="text" bind:value={orgUmbName} />
          {#if orgUmbPruefung.fehler}<p class="fehler" role="alert">{orgUmbPruefung.fehler}</p>{/if}
          {#if orgUmbFehler}<p class="fehler" role="alert">{orgUmbFehler}</p>{/if}
          <p class="untertitel">Der Name ist nur für dich zum Unterscheiden. Was im Antrag als Absender steht, kommt aus den Stammdaten.</p>
          <button type="submit" disabled={!orgUmbPruefung.ok}>Speichern</button>
          <button type="button" class="leise" onclick={() => (orgUmbId = null)}>Abbrechen</button>
        </form>
      </div>
    {/if}

    {#if orgEntfernenZiel}
      <div class="schleier">
        <div use:alsDialog={{ schliessen: () => (orgEntfernenZiel = null) }} class="karte">
          <h1>Organisation entfernen?</h1>
          <p class="untertitel">
            <strong>„{orgEntfernenZiel.name}“</strong> verschwindet von diesem Gerät:
            Stammdaten, Projekte, Anträge und Abrechnung. Die verschlüsselte
            Tresor-Datei wird beiseitegelegt, nicht sofort gelöscht – zurückholen
            lässt sie sich aber nur mit Hilfe. Ihr Ordner
            <strong>Dokumente\Antrag 3000\{orgOrdnerVon(andereOrgs.find((o) => o.id === orgEntfernenZiel.id)?.daten)}</strong>
            mit den Dateien bleibt stehen.
          </p>
          <p class="untertitel">
            Tipp: Vorher zu „{orgEntfernenZiel.name}“ wechseln und eine Sicherung machen.
          </p>
          {#if orgEntfernenFehler}<p class="fehler" role="alert">{orgEntfernenFehler}</p>{/if}
          <button class="gefahr" onclick={orgEntfernen} disabled={beschaeftigt}>Ja, entfernen</button>
          <button class="leise" onclick={() => (orgEntfernenZiel = null)}>Abbrechen</button>
        </div>
      </div>
    {/if}
  </div>
{/if}

<FrageFenster />

<style>
  :global(html, body) {
    margin: 0;
    height: 100%;
  }
  :global(body) {
    font-family: var(--schrift-sans);
    background: var(--flaeche-2);
    color: var(--text);
  }

  /* Zentrierte Bühne für die Passwort-Karten */
  .buehne {
    min-height: 100vh;
    display: grid;
    place-items: center;
    padding: 24px;
    box-sizing: border-box;
  }

  .karte {
    background: var(--weiss);
    border-radius: 12px;
    box-shadow: 0 1px 3px var(--schatten-sm), 0 8px 24px var(--schatten-xs);
    padding: 40px;
    width: 100%;
    max-width: 380px;
    box-sizing: border-box;
  }
  h1 {
    margin: 0 0 4px;
    font-size: 1.5rem;
    font-weight: 600;
    letter-spacing: -0.01em;
  }
  h2 {
    margin: 0 0 4px;
    font-size: 1.2rem;
    font-weight: 600;
  }
  .untertitel {
    margin: 0 0 28px;
    color: var(--text-muted);
    font-size: 0.95rem;
    line-height: 1.5;
  }
  .warntext {
    color: var(--gefahr-text);
  }
  /* Projekt-Auswahlmenü (mit Umbenennen/Löschen je Projekt) */
  .projekt-menu {
    position: relative;
    display: inline-block;
  }
  .projekt-knopf {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    width: auto;
    margin: 0;
    padding: 6px 8px 6px 10px;
    font-size: 0.95rem;
    font-weight: 600;
    font-family: inherit;
    color: var(--text);
    background: none;
    border: 1px solid transparent;
    border-radius: 8px;
    cursor: pointer;
    max-width: 360px;
  }
  /* Band „dieser Bereich zeigt die ganze Ausgabe" über ungefilterten Bereichen. */
  .teil-band-rahmen {
    max-width: 920px;
    margin: 0 auto -16px;
    padding: 24px 24px 0;
  }
  .knopf-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .pfad-trenner {
    margin: 0 6px;
    font-weight: 400;
    color: var(--text-muted);
  }
  .projekt-knopf:hover:not(:disabled),
  .projekt-knopf[aria-expanded="true"] {
    background: var(--flaeche-2b);
    border-color: var(--rand);
  }
  /* Organisations-Umschalter: eine Stufe leiser als die Projektwahl. */
  .org-knopf {
    font-weight: 500;
    color: var(--text-2);
    max-width: 220px;
  }
  .org-trenner {
    margin: 0 2px;
  }
  .menu-titel {
    padding: 6px 10px 4px;
    font-size: 0.75rem;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--text-muted);
  }
  .projekt-name.gesperrt {
    color: var(--text-muted);
  }
  .org-passwort-wahl {
    margin: 14px 0 4px;
    padding: 0;
    border: none;
  }
  .org-passwort-wahl legend {
    font-weight: 600;
    margin-bottom: 6px;
  }
  .org-passwort-wahl .wahl {
    display: flex;
    gap: 10px;
    align-items: flex-start;
    margin: 0 0 8px;
    font-weight: 400;
    line-height: 1.45;
    cursor: pointer;
  }
  .org-passwort-wahl .wahl input {
    width: auto;
    margin: 3px 0 0;
  }
  .projekt-knopf .pfeil {
    color: var(--text-muted);
    font-size: 0.8rem;
  }
  .menu-backdrop {
    position: fixed;
    inset: 0;
    z-index: 30;
  }
  .projekt-liste {
    position: absolute;
    top: calc(100% + 4px);
    left: 0;
    z-index: 31;
    min-width: 240px;
    max-width: 340px;
    background: var(--weiss);
    border: 1px solid var(--rand);
    border-radius: 10px;
    box-shadow: 0 8px 28px var(--schatten-md);
    padding: 6px;
  }
  .projekt-zeile {
    display: flex;
    align-items: center;
    gap: 2px;
    border-radius: 7px;
  }
  .projekt-zeile.aktiv {
    background: var(--akzent-rand3);
  }
  .projekt-zeile:hover {
    background: var(--lila-bg5);
  }
  .projekt-name {
    flex: 1 1 auto;
    width: auto;
    margin: 0;
    text-align: left;
    padding: 8px 10px;
    font-size: 0.92rem;
    font-family: inherit;
    color: var(--text);
    background: none;
    border: none;
    border-radius: 7px;
    cursor: pointer;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .zeile-icon {
    flex: 0 0 auto;
    width: auto;
    margin: 0;
    padding: 6px 8px;
    font-size: 0.9rem;
    /* Explizite Farbe, damit einfarbig gezeichnete Emoji (z. B. 🗑) nicht
       die geerbte weiße Button-Textfarbe bekommen und unsichtbar werden. */
    color: var(--text-2);
    background: none;
    border: none;
    border-radius: 6px;
    cursor: pointer;
    opacity: 0.7;
  }
  .zeile-icon:hover {
    opacity: 1;
    background: var(--weiss);
  }
  .projekt-neu {
    width: 100%;
    text-align: left;
    margin-top: 4px;
    padding: 8px 10px;
    font-size: 0.9rem;
    font-weight: 600;
    font-family: inherit;
    color: var(--akzent-text);
    background: none;
    border: none;
    border-top: 1px solid var(--flaeche-2b);
    border-radius: 0 0 7px 7px;
    cursor: pointer;
  }
  .projekt-neu:hover {
    background: var(--lila-bg5);
  }
  /* Bei jedem Projekt möglich, aber selten gebraucht: darum leiser als
     „+ Neues Projekt" und durch einen Strich abgesetzt. */
  .projekt-neu.ausgabe {
    margin-top: 0;
    border-top: 1px dashed var(--flaeche-2b);
    border-radius: 0 0 7px 7px;
    font-size: 0.82rem;
    font-weight: 400;
    color: var(--text-muted);
    overflow-wrap: anywhere;
  }
  .projekt-neu.ausgabe:hover {
    color: var(--akzent-text);
  }
  /* Projektgruppe: Gruppen-Kopf im Projektmenü. */
  .gruppe-kopf {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 4px 0 0;
    margin-top: 2px;
  }
  /* Der Gruppenname öffnet die Gruppen-Übersicht. */
  .gruppe-name {
    flex: 1 1 auto;
    width: auto;
    margin: 0;
    padding: 5px 6px;
    font-family: inherit;
    text-align: left;
    background: none;
    border: none;
    border-radius: 7px;
    cursor: pointer;
    font-size: 0.74rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .gruppe-name:hover:not(:disabled) {
    background: var(--lila-bg5);
    color: var(--text);
  }
  .gruppe-name.aktiv,
  .gruppe-name.aktiv:hover:not(:disabled) {
    background: var(--akzent-rand3);
    color: var(--text);
  }
  .projekt-zeile.in-gruppe .projekt-name {
    padding-left: 20px;
  }
  /* Baum: Pfeil zum Auf- und Zuklappen der Teile einer Ausgabe. Ausgaben
     ohne Teile bekommen denselben Platz, damit die Namen untereinander stehen. */
  .aufklapper {
    flex: 0 0 auto;
    width: 20px;
    margin: 0 0 0 4px;
    padding: 6px 0;
    font-size: 0.72rem;
    font-family: inherit;
    color: var(--text-muted);
    background: none;
    border: none;
    border-radius: 5px;
    cursor: pointer;
  }
  .aufklapper:hover {
    color: var(--text);
    background: var(--weiss);
  }
  .aufklapper-platz {
    flex: 0 0 auto;
    width: 24px;
  }
  .projekt-zeile.in-gruppe .aufklapper {
    margin-left: 14px;
  }
  .projekt-zeile.in-gruppe .aufklapper-platz {
    width: 34px;
  }
  .projekt-zeile .aufklapper + .projekt-name,
  .projekt-zeile .aufklapper-platz + .projekt-name {
    padding-left: 4px;
  }
  /* Ein Teil ist gewählt: Seine Ausgabe ist hervorgehoben, aber nicht markiert. */
  .projekt-zeile.im-pfad .projekt-name {
    font-weight: 600;
  }
  .projekt-zeile.teil-zeile .projekt-name {
    padding-left: 44px;
    font-size: 0.88rem;
  }
  .projekt-zeile.teil-zeile.in-gruppe .projekt-name {
    padding-left: 56px;
  }
  .teil-marke {
    margin-left: 8px;
    font-size: 0.72rem;
    color: var(--text-muted);
  }
  .plus-zeile {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 0 6px;
    padding: 2px 10px 4px 44px;
  }
  .plus-zeile.in-gruppe {
    padding-left: 56px;
  }
  .plus-trenner {
    font-size: 0.82rem;
    color: var(--text-leise);
  }
  .teil-plus,
  .ausgabe-plus {
    display: block;
    width: auto;
    margin: 0;
    padding: 3px 0;
    font-size: 0.82rem;
    font-weight: 400;
    font-family: inherit;
    text-align: left;
    color: var(--text-muted);
    background: none;
    border: none;
    cursor: pointer;
  }
  .ausgabe-plus {
    padding: 4px 10px 6px 20px;
  }
  .ausgabe-plus.mit-pfeil {
    padding-left: 38px;
  }
  .teil-plus:hover,
  .ausgabe-plus:hover {
    color: var(--akzent-text);
    background: none;
  }
  .teil-neu {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    padding: 4px 6px 6px 44px;
  }
  .teil-neu.in-gruppe {
    padding-left: 56px;
  }
  .teil-neu input {
    flex: 1 1 0;
    min-width: 0;
    width: auto;
    margin: 0;
    padding: 5px 8px;
    font-size: 0.86rem;
  }
  .teil-neu button {
    width: auto;
    margin: 0;
    padding: 5px 10px;
    font-size: 0.82rem;
  }
  .teil-neu-fehler {
    flex-basis: 100%;
    margin: 0;
    font-size: 0.8rem;
    color: var(--gefahr-text);
  }
  .menu-leer {
    padding: 8px 10px;
    font-size: 0.86rem;
    color: var(--text-leise);
  }
  /* Archiv-Bereich im Projektmenü. */
  .archiv-kopf {
    width: 100%;
    text-align: left;
    margin-top: 4px;
    padding: 8px 10px;
    font-size: 0.86rem;
    font-weight: 600;
    font-family: inherit;
    color: var(--text-muted);
    background: none;
    border: none;
    border-top: 1px solid var(--flaeche-2b);
    cursor: pointer;
  }
  .archiv-kopf:hover {
    background: var(--lila-bg5);
  }
  .pfeil-klein {
    display: inline-block;
    width: 1em;
    color: var(--text-leise);
  }
  .projekt-zeile.archiviert .projekt-name {
    color: var(--text-muted);
  }
  /* Schreibschutz-Banner über einem archivierten Projekt. */
  .archiv-banner {
    display: flex;
    align-items: center;
    justify-content: center;
    flex-wrap: wrap;
    gap: 10px 16px;
    padding: 9px 16px;
    background: var(--warnung-bg);
    color: var(--warnung-text3);
    font-size: 0.9rem;
    border-bottom: 1px solid var(--rand);
  }
  .einzel-panel .merken-org {
    display: flex;
    gap: 8px;
    align-items: flex-start;
    margin-top: 14px;
    font-size: 0.9rem;
    font-weight: 400;
  }
  .einzel-panel .merken-org input {
    width: auto;
    margin-top: 3px;
    flex: none;
  }
  .archiv-holen {
    width: auto;
    padding: 5px 12px;
    font-size: 0.85rem;
    font-weight: 600;
    font-family: inherit;
    color: var(--auf-farbe);
    background: var(--akzent);
    border: none;
    border-radius: 7px;
    cursor: pointer;
  }
  .archiv-holen:hover {
    background: var(--akzent-d);
  }
  .feld-optional {
    color: var(--text-leise);
    font-weight: 400;
  }
  .gruppe-neu-feld {
    margin-top: 6px;
  }
  button.gruppe-aufklappen {
    display: block;
    width: auto;
    margin-top: 14px;
    padding: 2px 0;
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--akzent-text);
    background: none;
  }
  button.gruppe-aufklappen:hover:not(:disabled) {
    background: none;
    text-decoration: underline;
  }

  /* Unter-Umschalter im Reiter „Förderungen" (Alle / Passende) */
  .unter-reiter {
    display: inline-flex;
    gap: 4px;
    margin-bottom: 18px;
    padding: 4px;
    background: var(--flaeche-3b);
    border-radius: 9px;
  }
  .unter-reiter button {
    width: auto;
    margin: 0;
    padding: 7px 16px;
    font-size: 0.9rem;
    font-weight: 600;
    font-family: inherit;
    color: var(--text-muted);
    background: none;
    border: none;
    border-radius: 6px;
    cursor: pointer;
  }
  .unter-reiter button.aktiv {
    background: var(--weiss);
    color: var(--text);
    box-shadow: 0 1px 3px var(--schatten-md2);
  }

  /* Betriebsart-Wähler (Einzelplatz / Team) */
  .modus-wahl {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
    margin-bottom: 16px;
  }
  .modus-titel {
    font-size: 0.8rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    color: var(--text-muted);
  }
  .modus-knoepfe {
    display: inline-flex;
    flex-shrink: 0;
    border: 2px solid var(--rand);
    border-radius: 8px;
    overflow: hidden;
  }
  .modus-knoepfe button {
    margin: 0;
    border: none;
    background: var(--weiss);
    padding: 7px 16px;
    font-size: 0.9rem;
    font-weight: 600;
    font-family: inherit;
    color: var(--text-muted);
    cursor: pointer;
  }
  .modus-knoepfe button.aktiv {
    background: var(--akzent);
    color: var(--auf-farbe);
  }
  .modus-hinweis-an {
    border: none;
    background: none;
    padding: 4px;
    font-size: 0.8rem;
    font-family: inherit;
    color: var(--text-muted);
    cursor: pointer;
  }
  .modus-hinweis-an:hover {
    color: var(--text);
    text-decoration: underline;
  }
  .netz-karte,
  .passwort-karte {
    margin-top: 16px;
  }
  .netz-knoepfe {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .einzel-panel {
    background: var(--weiss);
    border: 1px solid var(--rand);
    border-radius: 12px;
    padding: 20px 22px;
  }
  .einzel-panel h2 {
    margin: 0 0 10px;
    font-size: 1.1rem;
  }
  .einzel-panel label {
    display: block;
    font-size: 0.8rem;
    font-weight: 600;
    color: var(--text-muted);
    margin: 14px 0 4px;
  }
  .einzel-panel input {
    width: 100%;
    box-sizing: border-box;
    padding: 9px 11px;
    font-size: 0.95rem;
    border: 2px solid var(--rand);
    border-radius: 8px;
    background: var(--flaeche);
  }
  .einzel-knoepfe {
    margin-top: 14px;
  }
  /* Dezenter Text-Umschalter statt großer Knopf – Self-Hosting ist die Ausnahme. */
  .self-host-toggle {
    display: inline-block;
    margin-top: 16px;
    padding: 0;
    background: none;
    border: none;
    color: var(--text-muted);
    font: inherit;
    font-size: 0.8rem;
    cursor: pointer;
  }
  .self-host-toggle:hover {
    opacity: 1;
    text-decoration: underline;
  }
  .einzel-panel .primaer {
    width: auto;
    margin: 0;
    padding: 9px 16px;
    font-size: 0.92rem;
    font-weight: 600;
    font-family: inherit;
    color: var(--auf-farbe);
    background: var(--akzent);
    border: none;
    border-radius: 8px;
    cursor: pointer;
  }
  .einzel-panel .primaer:hover {
    background: var(--akzent-d);
  }
  .einzel-meldung {
    margin-top: 12px;
    font-size: 0.9rem;
    font-weight: 600;
    color: var(--text);
  }
  .dezent {
    color: var(--text-muted);
    font-size: 0.92rem;
    line-height: 1.55;
  }
  .dezent.klein {
    font-size: 0.82rem;
  }

  /* Häkchen "Auf diesem Gerät merken" auf dem Entsperr-Bildschirm */
  .merken {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    margin: 14px 0 4px;
    font-size: 0.88rem;
    color: var(--text-muted);
    line-height: 1.4;
    cursor: pointer;
  }
  /* Natives kleines Kontrollkästchen – nicht das große Eingabefeld-Styling
     (kein 2px-Rahmen, kein Polster, kein Übergangs-„Aufblinken" beim Anwählen). */
  .merken input[type="checkbox"] {
    appearance: auto;
    width: 16px;
    height: 16px;
    flex: 0 0 auto;
    margin: 1px 0 0;
    padding: 0;
    border: none;
    border-radius: 0;
    background: none;
    transition: none;
    accent-color: var(--akzent);
    cursor: pointer;
  }
  .merken input[type="checkbox"]:focus-visible {
    outline: 2px solid var(--akzent);
    outline-offset: 2px;
  }

  label {
    display: block;
    font-size: 0.85rem;
    font-weight: 600;
    color: var(--text-muted);
    margin: 16px 0 6px;
  }

  input,
  .karte select {
    width: 100%;
    box-sizing: border-box;
    padding: 10px 12px;
    font-size: 1rem;
    border: 2px solid var(--rand);
    border-radius: 8px;
    background: var(--flaeche);
    transition: border-color 0.15s, background 0.15s;
  }
  input:focus,
  .karte select:focus {
    outline: none;
    border-color: var(--akzent);
    background: var(--weiss);
  }

  button {
    width: 100%;
    margin-top: 20px;
    padding: 11px;
    font-size: 1rem;
    font-weight: 600;
    color: var(--auf-farbe);
    background: var(--akzent);
    border: none;
    border-radius: 8px;
    cursor: pointer;
    transition: background 0.15s;
  }
  button:hover:not(:disabled) {
    background: var(--akzent-d);
  }
  button:disabled {
    background: var(--grau-3);
    cursor: default;
  }

  button.gefahr {
    background: var(--gefahr);
  }
  button.gefahr:hover:not(:disabled) {
    background: var(--gefahr-text);
  }

  button.leise {
    background: none;
    color: var(--text-muted);
    font-weight: 400;
    font-size: 0.875rem;
    margin-top: 16px;
    padding: 6px;
  }
  button.leise:hover {
    background: none;
    color: var(--text);
    text-decoration: underline;
  }

  .fehler {
    margin: 14px 0 0;
    color: var(--gefahr-text);
    font-size: 0.9rem;
  }

  .wiederhergestellt {
    margin: 0 0 18px;
    color: var(--erfolg-text);
    font-size: 0.9rem;
    line-height: 1.5;
    word-break: break-word;
  }

  .warnung {
    margin: 24px 0 0;
    padding: 12px 14px;
    background: var(--warnung-bg);
    border-radius: 8px;
    font-size: 0.85rem;
    line-height: 1.5;
    color: var(--warnung-text2);
  }

  /* Ansicht nach dem Entsperren: feste schmale Kopfleiste (Kontext +
     Sperren), darunter links die Seitenleiste, rechts der Inhalt. Beim
     Scrollen bleiben Kopf und Leiste stehen, damit „Organisation › Projekt"
     und die Bereiche immer sichtbar sind – auch im 800×600-Fenster. */
  .sprite {
    position: absolute;
    width: 0;
    height: 0;
    overflow: hidden;
  }
  .ic {
    width: 18px;
    height: 18px;
    flex: none;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.75;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .kopf {
    position: sticky;
    top: 0;
    /* Unter allen Dialog-Schleiern (ab 10), über dem Seiteninhalt. */
    z-index: 5;
    display: flex;
    align-items: center;
    gap: 12px;
    height: 52px;
    box-sizing: border-box;
    padding: 0 12px 0 14px;
    background: var(--weiss);
    border-bottom: 1px solid var(--rand);
  }
  .logo {
    display: flex;
    align-items: center;
    gap: 8px;
    flex: none;
  }
  .logo-marke {
    width: 26px;
    height: 26px;
    display: block;
  }
  .logo-wort {
    font-family: Georgia, "Times New Roman", serif;
    font-size: 1.1rem;
    letter-spacing: -0.01em;
    color: var(--text);
    white-space: nowrap;
  }
  .logo-wort span {
    color: var(--akzent-hell);
  }
  .logo-gross {
    display: flex;
    justify-content: center;
    margin: 0 0 6px;
    /* Das Logo steht in einer Überschrift: Ohne das erbt der Schriftzug deren
       Fettschrift, wird zu breit für seine Fläche und die letzte Null fehlt. */
    font-weight: 400;
  }
  .logo-gross > svg {
    height: 56px;
    width: auto;
  }
  .schleier-neu {
    position: fixed; inset: 0; background: var(--schatten-xl);
    display: grid; place-items: center; padding: 24px; z-index: 60;
  }
  .dialog-neu {
    background: var(--weiss); border-radius: 12px; padding: 28px 32px;
    max-width: 460px; width: 100%; box-shadow: 0 12px 40px var(--schatten-lg);
  }
  .dialog-neu h2 { margin: 0 0 14px; font-size: 1.2rem; }
  .neu-notizen { white-space: pre-wrap; line-height: 1.55; font-size: 0.95rem; color: var(--text); }
  .neu-fuss { display: flex; justify-content: flex-end; margin-top: 20px; }
  .neu-fuss button {
    padding: 9px 18px; font-size: 0.92rem; font-weight: 600; font-family: inherit;
    color: var(--auf-farbe); background: var(--akzent); border: none; border-radius: 8px; cursor: pointer;
  }
  .neu-fuss button:hover { background: var(--akzent-d); }
  .neu-fuss .mac-spaeter {
    margin-right: 10px;
    color: var(--text);
    background: var(--weiss);
    border: 2px solid var(--rand);
  }
  .neu-fuss .mac-spaeter:hover {
    background: var(--flaeche-2);
    border-color: var(--akzent);
  }
  .mac-hash {
    font-size: 0.82rem;
    color: var(--text-muted);
    margin: 14px 0 0;
    line-height: 1.5;
  }
  .mac-hash code {
    display: inline-block;
    margin-top: 4px;
    font-size: 0.8rem;
    color: var(--text);
    background: var(--flaeche-2);
    border: 1px solid var(--rand);
    border-radius: 6px;
    padding: 4px 8px;
    word-break: break-all;
  }
  .rechts {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-left: auto;
    flex: none;
  }
  /* Verbindungsstatus als Wort, nicht nur als Farbpunkt. */
  .verbindung {
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 0 8px;
    font-size: 0.85rem;
    color: var(--text-muted);
    white-space: nowrap;
    cursor: default;
  }
  .status-punkt {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex: 0 0 auto;
  }
  .status-punkt.rot { background: var(--gefahr); }
  .status-punkt.blau { background: var(--akzent); }
  .status-punkt.orange { background: var(--warnung-3); }
  .status-punkt.gruen { background: var(--erfolg); }

  button.sperren {
    display: flex;
    align-items: center;
    gap: 6px;
    width: auto;
    margin: 0;
    padding: 6px 12px;
    font-size: 0.9rem;
    font-weight: 500;
    color: var(--text);
    background: var(--weiss);
    border: 1px solid var(--rand);
    border-radius: 8px;
  }
  button.sperren:hover:not(:disabled) {
    background: var(--flaeche-2b);
  }

  .rumpf {
    display: flex;
    align-items: flex-start;
    min-height: calc(100vh - 52px);
  }
  .inhalt {
    flex: 1;
    min-width: 0;
  }

  /* Seitenleiste: immer mit Beschriftung (Symbole allein wären für
     Einsteiger:innen ein Rätsel). */
  .leiste {
    position: sticky;
    top: 52px;
    z-index: 4;
    flex: 0 0 228px;
    height: calc(100vh - 52px);
    box-sizing: border-box;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    padding: 10px 8px 10px;
    background: var(--flaeche);
    border-right: 1px solid var(--rand);
  }
  .leiste-gruppe + .leiste-gruppe {
    margin-top: 14px;
  }
  .leiste-titel {
    padding: 0 10px 2px;
    font-size: 0.8rem;
    font-weight: 600;
    color: var(--text-muted);
  }
  .leiste .eintrag {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    margin: 0;
    padding: 0 10px;
    min-height: 32px;
    font-size: 0.92rem;
    font-weight: 500;
    text-align: left;
    white-space: nowrap;
    color: var(--text-2);
    background: none;
    border-radius: 8px;
  }
  .leiste .eintrag .ic {
    color: var(--text-muted);
  }
  .leiste .eintrag:hover:not(:disabled) {
    background: var(--flaeche-3);
    color: var(--text);
  }
  /* Der eine „Du bist hier"-Stil der ganzen App. */
  .leiste .eintrag[aria-current="page"],
  .leiste .eintrag[aria-current="page"]:hover:not(:disabled) {
    background: var(--akzent-bg);
    color: var(--akzent-d4); /* dunkler als --akzent: 5,7 : 1 auf der Tönung */
    font-weight: 600;
  }
  .leiste .eintrag[aria-current="page"] .ic {
    color: var(--akzent-d4);
  }
  /* Projektgruppe gewählt: Bereiche einer einzelnen Ausgabe sind gesperrt. */
  .leiste .eintrag:disabled {
    background: none;
    opacity: 0.45;
    cursor: default;
  }
  .eintrag-text {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .eintrag-zahl {
    margin-left: auto;
    font-size: 0.8rem;
    font-weight: 400;
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
  }
  /* Nur fürs Vorleseprogramm (z. B. „neu: Zahlen von Dispo 3000“). */
  .nur-vorlesen {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .leiste-fuss {
    margin-top: auto;
    padding-top: 14px;
  }
  .leiste .eintrag.sicherung {
    align-items: flex-start;
    padding-top: 6px;
    padding-bottom: 6px;
  }
  .leiste .eintrag.sicherung .ic {
    margin-top: 1px;
  }
  .eintrag.sicherung small {
    display: block;
    font-size: 0.8rem;
    font-weight: 400;
    color: var(--text-muted);
  }
  /* Zu lange nicht gesichert: gelb hinterlegt. */
  .leiste .eintrag.sicherung.faellig,
  .leiste .eintrag.sicherung.faellig:hover:not(:disabled) {
    background: var(--warnung-bg);
    color: var(--text);
  }
  .eintrag.sicherung.faellig small,
  .leiste .eintrag.sicherung.faellig .ic {
    color: var(--warnung-text);
  }
  .leiste-klein {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 10px;
    padding: 8px 10px 0;
    font-size: 0.8rem;
    color: var(--text-muted);
  }
  button.text-knopf {
    width: auto;
    margin: 0;
    padding: 0;
    font-size: inherit;
    font-weight: 400;
    color: var(--text-muted);
    background: none;
    text-decoration: underline;
    text-underline-offset: 2px;
  }
  button.text-knopf:hover:not(:disabled) {
    background: none;
    color: var(--text);
  }

  /* Erinnerung auf der Übersicht, wenn die Sicherung zu lange her ist. */
  .sicherung-hinweis {
    display: flex;
    align-items: center;
    gap: 12px 16px;
    flex-wrap: wrap;
    margin: 20px 24px 0;
    padding: 10px 14px;
    font-size: 0.9rem;
    line-height: 1.45;
    color: var(--warnung-text);
    background: var(--warnung-bg);
    border: 1px solid var(--warnung-rand);
    border-radius: 10px;
  }
  .sicherung-hinweis span {
    flex: 1 1 280px;
  }
  button.hinweis-knopf {
    width: auto;
    margin: 0;
    padding: 6px 14px;
    font-size: 0.88rem;
  }

  /* 800×600 (Startgröße der App): Leiste etwas schmaler, Wortmarke weg,
     Beschriftungen bleiben. */
  @media (max-width: 1000px) {
    .leiste {
      flex-basis: 204px;
    }
    .logo-wort {
      display: none;
    }
    .leiste .eintrag {
      gap: 9px;
      padding: 0 8px;
    }
    .leiste-titel,
    .leiste-klein {
      padding-left: 8px;
      padding-right: 8px;
    }
  }
  @media (max-height: 640px) {
    .leiste-gruppe + .leiste-gruppe {
      margin-top: 8px;
    }
    .leiste .eintrag {
      min-height: 28px;
    }
    .leiste-fuss {
      padding-top: 8px;
    }
    .leiste .eintrag.sicherung {
      padding-top: 4px;
      padding-bottom: 4px;
    }
  }
  /* Sehr schmal (unter 720 px): Kopfleiste spart den Verbindungstext. */
  @media (max-width: 720px) {
    .verbindung-text {
      display: none;
    }
  }

  .links {
    display: flex;
    align-items: center;
    gap: 14px;
    min-width: 0;
  }
  .projektwahl {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .projektwahl button.leise {
    width: auto;
    margin: 0;
  }

  .schleier {
    position: fixed;
    inset: 0;
    background: var(--schatten-xl);
    display: grid;
    place-items: center;
    padding: 24px;
    z-index: 20;
  }

  .leer-projekt {
    display: grid;
    place-items: center;
    padding: 64px 24px;
  }

  /* Zusammengeführter Reiter „Stammdaten & Team": zwei Spalten
     nebeneinander (links Stammdaten, rechts Synchronisation), mit einer
     feinen Trennlinie. Auf schmalen Fenstern untereinander. */
  .konto-seite {
    display: flex;
    align-items: stretch;
  }
  .konto-spalte {
    flex: 1 1 0;
    min-width: 0;
  }
  /* Gleicher Innenabstand wie die Stammdaten links – sonst kleben die
     Karten an der Trennlinie und am Fensterrand. */
  .konto-rechts {
    border-left: 1px solid var(--rand-2);
    padding: 32px 24px 64px;
  }
  @media (max-width: 900px) {
    .konto-seite {
      flex-direction: column;
    }
    .konto-rechts {
      border-left: none;
      border-top: 1px solid var(--rand-2);
    }
  }
</style>
