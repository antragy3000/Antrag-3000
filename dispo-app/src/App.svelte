<script>
  // Dispo 3000 – Rahmen der App (Etappe D0, seit D1a mit Bestand und
  // mehreren Organisationen).
  // Ablauf: laden -> sperre (Sperrbildschirm mit Auswahl) -> offen
  import { tick, untrack } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { listen } from "@tauri-apps/api/event";
  import * as bn from "./lib/benachrichtigung.js";
  import * as tresor from "./lib/tresor.js";
  import zeichen from "../../branding/icons/dispo-3000/icon.svg";
  import { mitlaufen, kopfStatus, ABFRAGEN_MS } from "./lib/mitlaufen.js";
  import { mitAktuellemTeam, beigetreteneOrganisation } from "./lib/team.js";
  import { neueOrganisation } from "./lib/dispo.js";
  import { mitAktuellenLinks } from "./lib/weblinks.js";
  import { mitAktuellenAnfragen } from "./lib/anfragen.js";
  import { anfragenStand, anfragenText, zuDenAnfragen } from "./lib/anfragenHinweis.js";
  import { mitAktuellenVorschlaegen } from "./lib/vorschlaege.js";
  import { mitAktuellemVersand } from "./lib/versandListe.js";
  import { mitAktuellenBuchungen } from "./lib/buchungen.js";
  import * as briefkasten from "./lib/briefkasten.js";
  import * as eingang from "./lib/berichtEingang.js";
  import { mitAktuellemTeamstand, rueckgaengigErlaubt, RUECKGAENGIG_GESPERRT } from "./lib/teamabgleich.js";
  import * as vb from "./lib/verbindungen.js";
  import * as lfb from "./lib/leuteFuerBrainstorm.js";
  import { zusteller } from "./lib/teamschluesselFuerBrainstorm.js";
  import * as ae from "./lib/antragEingang.js";
  import * as fr from "./lib/fristen.js";
  import SeiteEingang from "./lib/SeiteEingang.svelte";
  import SeiteLinks from "./lib/SeiteLinks.svelte";
  import SeiteVersand from "./lib/SeiteVersand.svelte";
  import SeiteUebersicht from "./lib/SeiteUebersicht.svelte";
  import SeiteZeitraeume from "./lib/SeiteZeitraeume.svelte";
  import SeitePersonen from "./lib/SeitePersonen.svelte";
  import SeiteSpielstaetten from "./lib/SeiteSpielstaetten.svelte";
  import SeiteProduktionen from "./lib/SeiteProduktionen.svelte";
  import SeiteSicherung from "./lib/SeiteSicherung.svelte";
  import SeiteEinstellungen from "./lib/SeiteEinstellungen.svelte";
  import * as konto from "./lib/konto.js";
  import { wunschLaeufer } from "./lib/teamWunsch.js";
  import SeiteTermine from "./lib/SeiteTermine.svelte";
  import SeiteProbeplan from "./lib/SeiteProbeplan.svelte";
  import * as probeplanMerker from "./lib/probeplanMerker.js";
  import SeiteWoche from "./lib/SeiteWoche.svelte";
  import SeiteSpielplan from "./lib/SeiteSpielplan.svelte";
  import SeiteBerichte from "./lib/SeiteBerichte.svelte";
  import SeiteHonorare from "./lib/SeiteHonorare.svelte";
  import SeiteGastspiele from "./lib/SeiteGastspiele.svelte";
  import SeiteVersionen from "./lib/SeiteVersionen.svelte";
  import SicherungEinlesen from "./lib/SicherungEinlesen.svelte";
  import NeuAufsetzen from "./lib/NeuAufsetzen.svelte";
  import Sperrbildschirm from "./lib/Sperrbildschirm.svelte";
  // Gemeinsamer Rahmen aller performing-soft-Programme (gemeinsam/oberflaeche,
  // Vorbild Antrag 3000): Kopfleiste oben, Fuß der Seitenleiste unten.
  import Kopfleiste from "../../gemeinsam/oberflaeche/Kopfleiste.svelte";
  import OrgAuswahl from "../../gemeinsam/oberflaeche/OrgAuswahl.svelte";
  import LeisteFuss from "../../gemeinsam/oberflaeche/LeisteFuss.svelte";
  import { sicherungsAlter, heuteIso } from "../../src/lib/sicherungsAlter.js";
  import OrgNeu from "./lib/OrgNeu.svelte";
  import TeamBeitreten from "./lib/TeamBeitreten.svelte";
  import UpdateFenster from "./lib/UpdateFenster.svelte";
  import Fragebogen from "./lib/Fragebogen.svelte";
  import OrgOeffnen from "./lib/OrgOeffnen.svelte";
  import OrgBearbeiten from "./lib/OrgBearbeiten.svelte";
  import { orgListe, dazunehmen } from "./lib/organisationen.js";
  import * as sperrname from "./lib/sperrname.js";
  import * as bst from "./lib/bausteine.js";
  import { version } from "../package.json";

  // Speicher fürs Namensschild auf dem Sperrbildschirm (siehe sperrname.js).
  const speicher = (() => {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  })();
  // Alle Organisationen auf diesem Computer (Kennungen, auch gesperrte) und
  // die gemerkten Namen dazu – für Sperrbildschirm und Seitenleiste.
  let alleIds = $state([]);
  let gemerkt = $state({});

  async function geraetLaden() {
    try {
      alleIds = await tresor.liste();
    } catch {
      // alte Liste behalten
    }
    gemerkt = sperrname.lesen(speicher);
  }

  // Welche Organisation zuletzt offen war: nur die Zufalls-Kennung, unverschlüsselt
  // im App-Fenster – damit der Sperrbildschirm sie gleich vorauswählt.
  const ZULETZT = "dispo.zuletzt";
  function zuletztLesen() {
    try {
      return speicher?.getItem(ZULETZT) ?? null;
    } catch {
      return null;
    }
  }
  function zuletztMerken(id) {
    try {
      speicher?.setItem(ZULETZT, id);
    } catch {
      // egal: dann eben die erste
    }
  }

  // Wann wurde auf DIESEM Computer zuletzt gesichert? Je Organisation nur das
  // Datum (und seit wann gezählt wird), unverschlüsselt im App-Fenster wie
  // „zuletzt offen“ – kein Inhalt. WARUM nicht im Tresor: Die Sicherung
  // betrifft diesen Computer; ein anderer Planungsrechner sichert selbst.
  // Die Rechnung („vor 12 Tagen“, ab 30 Tagen gelb) teilt Dispo mit Antrag 3000.
  const SICHERUNG = "dispo.sicherung.";
  let sicherungStaende = $state({});
  function sicherungLesen(id) {
    try {
      const s = JSON.parse(speicher?.getItem(SICHERUNG + id) ?? "null");
      if (s && typeof s === "object") return s;
    } catch {
      // kaputt: neu anfangen
    }
    return null;
  }
  function sicherungSchreiben(id, s) {
    try {
      speicher?.setItem(SICHERUNG + id, JSON.stringify(s));
    } catch {
      // egal: dann zeigt die Leiste es beim nächsten Mal
    }
    sicherungStaende[id] = s;
  }
  // Beim ersten Mal anfangen zu zählen (sonst wäre jede Organisation sofort „fällig“).
  $effect(() => {
    const id = aktiv?.id;
    if (!id || sicherungStaende[id]) return;
    untrack(() => sicherungSchreiben(id, sicherungLesen(id) ?? { zuletzt: "", beobachtetSeit: heuteIso() }));
  });
  function gesichert(ids) {
    for (const id of ids) sicherungSchreiben(id, { ...(sicherungLesen(id) ?? { beobachtetSeit: heuteIso() }), zuletzt: heuteIso() });
  }
  let sicherungStand = $derived(aktiv && sicherungStaende[aktiv.id] ? sicherungsAlter(sicherungStaende[aktiv.id]) : null);

  // laden -> sperre (Sperrbildschirm, auch der Willkommens-Fall) -> offen
  let phase = $state("laden");
  let startFehler = $state("");
  let organisationen = $state([]);
  let aktivId = $state(null);
  let aktiv = $derived(organisationen.find((o) => o.id === aktivId) ?? organisationen[0] ?? null);
  let orgEintraege = $derived(orgListe(organisationen, alleIds, gemerkt, aktiv?.id ?? null));
  // Für den Sperrbildschirm: alle, wie sie ohne offenen Tresor bekannt sind.
  let sperrEintraege = $derived(orgListe([], alleIds, gemerkt, null));
  let neuAufsetzenOffen = $state(false);
  // Offene Fenster rund um Organisationen:
  // null | "neu" | "bearbeiten" | "anpassen" (Fragebogen) | "update" | {oeffnen: eintrag} | {vergessen: eintrag}
  let orgFenster = $state(null);
  let merkenMoeglich = $state(false);

  // Beim Start immer der Sperrbildschirm – auch wenn etwas gemerkt ist: Man
  // wählt erst, welche Organisation man öffnen will.
  (async () => {
    try {
      merkenMoeglich = await tresor.merkenMoeglich();
      await geraetLaden();
      phase = "sperre";
    } catch (e) {
      startFehler = e?.message ?? String(e);
    }
  })();

  // Vom Sperrbildschirm: geöffnet sind `offen`, gewählt war `id`.
  async function angemeldet(offen, id) {
    organisationen = offen;
    sperrname.merken(speicher, organisationen);
    await geraetLaden();
    aktivId = id;
    zuletztMerken(id);
    phase = "offen";
    // Fokus in den Inhalt (Überschrift), außer ein Fenster ist schon offen:
    // Weil nur der Inhaltsbereich scrollt, wirken Bild-ab und Pfeiltasten
    // sonst erst nach einem Klick hinein.
    await tick();
    if (!document.querySelector(".schleier")) hauptbereich?.querySelector("h1")?.focus();
  }

  async function sperren() {
    await automatik.alleAnhalten(); // keine Sendung mehr nach dem Sperren
    await warteschlange; // erst laufende Speichervorgänge abschließen
    await tresor.sperren();
    await geraetLaden();
    organisationen = [];
    verlauf = new Map(); // frühere Stände nicht im Speicher liegen lassen
    nachruestenFehlgeschlagen = new Set(); // nach dem Entsperren neu versuchen
    aktivId = null;
    orgFenster = null;
    seite = "uebersicht";
    phase = "sperre";
    // Erst wenn die Seiten weg sind (eine offene Seite „Probeplan“ merkt sich
    // laufend ihren Stand), den gemerkten Probeplan-Entwurf vergessen.
    await tick();
    probeplanMerker.vergessen();
  }

  /**
   * Die offene Organisation ändern und speichern. `fn(alteDaten)` liefert die
   * neuen Daten. WARUM eine Warteschlange (wie in Papierkram 3000): Alle
   * Änderungen laufen nacheinander, jede baut auf dem zuletzt GESPEICHERTEN
   * Stand auf. Angezeigt wird der neue Stand erst, wenn das Speichern im
   * Tresor geklappt hat – schlägt es fehl, kommt der Fehler beim Aufrufer an
   * (das Fenster bleibt offen und zeigt ihn) und nichts geht still verloren.
   */
  let warteschlange = Promise.resolve();
  // verlauf: false = nicht in den Strg+Z-Verlauf (z. B. Team-Verbindung).
  function aendern(id, fn, { rueck = false, verlauf = !rueck } = {}) {
    const auftrag = warteschlange.then(async () => {
      const alt = organisationen.find((o) => o.id === id);
      if (!alt) throw new Error("Diese Planung ist nicht mehr geöffnet.");
      const daten = await fn(alt.daten);
      try {
        await tresor.speichern(id, daten);
      } catch (e) {
        throw new Error(`Speichern fehlgeschlagen: ${e?.message ?? e}`);
      }
      if (verlauf) verlaufMerken(id, alt.daten);
      organisationen = organisationen.map((o) => (o.id === id ? { id, daten } : o));
      if (alt.daten.name !== daten.name) {
        // umbenannt: Namensschild für den Sperrbildschirm nachziehen
        sperrname.merken(speicher, organisationen);
        gemerkt = sperrname.lesen(speicher);
      }
      return daten;
    });
    warteschlange = auftrag.catch(() => {});
    return auftrag;
  }

  // ---- Geteilten Plan automatisch aktuell halten (mitlaufen.js) ----
  // Für ALLE offenen Organisationen, nicht nur die angezeigte: Wer in A etwas
  // ändert und gleich zu B wechselt, dessen Änderung geht trotzdem raus.
  const teilStatus = $state({}); // id -> Anzeige für die Team-Karte
  const automatik = mitlaufen({
    lesen: (id) => organisationen.find((o) => o.id === id)?.daten ?? null,
    speichern: (id, fn) => aendern(id, fn, { verlauf: false }),
    aufruf: invoke,
    heute: () => tresor.heute(),
    melden: (id, status) => {
      teilStatus[id] = status;
    },
    // Push A2: Neues abgeholt -> EINE Sammel-Meldung des Betriebssystems
    // (ohne Namen, nur eingeschaltete Arten). Ein Fehler stört den Takt nie.
    neues: (id, zaehlung) => {
      const m = bn.sammelMeldung(organisationen.find((o) => o.id === id)?.daten, zaehlung);
      if (m) return invoke("benachrichtigung_zeigen", { titel: m.titel, text: m.text, ziel: m.ziel, org: id });
    },
  });
  // Nach jeder Änderung (organisationen bekommt dann einen neuen Stand)
  // nachsehen. untrack: Die Prüfung selbst liest und schreibt Zustand, der
  // diesen Effekt nicht erneut auslösen darf.
  $effect(() => {
    const ids = organisationen.map((o) => o.id);
    untrack(() => ids.forEach((id) => automatik.pruefen(id)));
  });

  // Beim Team nachfragen, was andere Planungsrechner geändert haben (D3b-4):
  // gleich beim Öffnen (auch nach dem Entsperren), danach alle zwei Minuten.
  // Gefragt wird nur nach der Nummer des Stands – den ganzen Stand holt die
  // Automatik erst, wenn er neuer ist (mitlaufen.js, abfragen).
  let nachgefragt = new Set();
  $effect(() => {
    const ids = organisationen.map((o) => o.id);
    untrack(() => {
      for (const id of ids) {
        if (nachgefragt.has(id)) continue;
        nachgefragt.add(id);
        automatik.abfragen(id);
        anfragenNachsehen(id);
      }
      nachgefragt = new Set([...nachgefragt].filter((id) => ids.includes(id))); // geschlossene vergessen
    });
  });
  $effect(() => {
    const takt = setInterval(
      () =>
        organisationen.forEach((o) => {
          automatik.abfragen(o.id);
          anfragenNachsehen(o.id);
        }),
      ABFRAGEN_MS,
    );
    return () => clearInterval(takt);
  });

  // Anfragen anderer Computer, ein Programm ins Team zu holen (konto.js). Fragt
  // nur der Gründer-Computer, im selben Takt; offline bleibt der letzte Stand.
  const teamAnfragen = $state({}); // id -> offene Anfragen
  // Eine Liste für alle Stellen mit der Zahl – sie verschwindet überall zugleich.
  const { nachsehen: anfragenNachsehen, gemeldet: anfragenGemeldet } = anfragenStand(
    (id) => konto.teamAnfragen(organisationen.find((o) => o.id === id)?.daten, invoke),
    (id, liste) => (teamAnfragen[id] = liste),
  );
  let anfragenZahl = $derived(aktiv?.daten.team?.eigentuemer ? (teamAnfragen[aktiv.id]?.length ?? 0) : 0);

  // ---- Updates (aktualisierung.rs) ----
  // Wie in Antrag 3000: Nach dem ersten Entsperren still nachsehen; gibt es
  // eine neue Version, geht das Update-Fenster EINMAL je Sitzung von selbst
  // auf. Danach steht unten in der Leiste „Update auf …“. Alle sechs Stunden
  // wird erneut nachgesehen (ohne Fenster). Installiert wird nur auf Klick.
  // Gelesen wird eine feste Datei auf dem Server, gesendet nichts.
  const UPDATE_MS = 6 * 60 * 60 * 1000;
  let update = $state(null); // { version, notizen } oder null
  async function updateSuchen() {
    update = await invoke("update_suchen");
    return update;
  }
  let updateGesucht = false;
  $effect(() => {
    if (phase !== "offen" || updateGesucht) return;
    updateGesucht = true;
    updateSuchen()
      .then((u) => {
        // Nicht über ein offenes Fenster legen; dann bleibt es beim Hinweis unten.
        if (u && orgFenster === null && !document.querySelector(".schleier")) orgFenster = "update";
      })
      .catch(() => {}); // offline: beim nächsten Mal
  });
  $effect(() => {
    const takt = setInterval(() => updateGesucht && updateSuchen().catch(() => {}), UPDATE_MS);
    return () => clearInterval(takt);
  });
  // Vor dem Installieren (Dispo beendet sich dabei): laufende Sendungen und
  // das Speichern zu Ende bringen, damit nichts halb geschrieben wird.
  async function updateVorbereiten() {
    await automatik.alleAnhalten();
    await warteschlange;
  }

  // ---- Briefkasten für Abendberichte (W5, briefkasten.js) ----
  // Fehlt einer offenen Planung der Schlüssel (oder einem Link sein
  // Fingerabdruck), wird er still ergänzt – nicht im Strg+Z-Verlauf.
  // Je Planung nur ein Versuch gleichzeitig; schlägt er fehl, erst nach dem
  // nächsten Entsperren wieder (sonst käme die Meldung bei jeder Änderung).
  const nachruestenLaeuft = new Set();
  let nachruestenFehlgeschlagen = new Set();
  function nachruestenPruefen(id) {
    const d = organisationen.find((o) => o.id === id)?.daten;
    if (!briefkasten.noetig(d) || nachruestenLaeuft.has(id) || nachruestenFehlgeschlagen.has(id)) return;
    nachruestenLaeuft.add(id);
    aendern(id, (aktuell) => briefkasten.nachruesten(aktuell, invoke, tresor.heute()), { verlauf: false })
      .then(() => {
        nachruestenLaeuft.delete(id);
        nachruestenPruefen(id); // inzwischen z. B. ein neuer Link dazugekommen?
      })
      .catch((e) => {
        nachruestenLaeuft.delete(id);
        nachruestenFehlgeschlagen.add(id);
        zeigen(`Briefkasten für Abendberichte: ${e?.message ?? e}`);
      });
  }
  $effect(() => {
    const ids = organisationen.map((o) => o.id);
    untrack(() => ids.forEach(nachruestenPruefen));
  });

  // ---- Antrag 3000: Bestätigung und Projekte abholen (D5-3, D5-5) ----
  // EINE Stelle für alle offenen Planungen (nicht die Einstellungs-Seite):
  // gleich nach dem Öffnen bzw. Entsperren, wenn das Fenster wieder nach vorn
  // kommt, und regelmäßig – alle paar Sekunden, solange ein Angebot auf die
  // Bestätigung wartet, sonst alle 30 Sekunden. Gelesen und geprüft wird
  // außerhalb der Warteschlange; gespeichert nur, wenn die Kopplung dann
  // noch dieselbe ist (vb.gekoppeltSetzen, ae.eingangSetzen). Nicht im
  // Strg+Z-Verlauf. Es geht nichts ins Internet: nur ein Ordner auf diesem
  // Computer.
  const ANTRAG_ANGEBOT_MS = 4000;
  const ANTRAG_TAKTE = 8; // 8 × 4 s ≈ alle 30 s, wenn schon gekoppelt
  const antragLaeuft = new Set();
  // id -> letzter Fehler beim Nachsehen. Als kurze Meldung nur einmal, auf
  // der Karte unter Einstellungen › Verbindungen bleibt er stehen, bis es klappt.
  const antragFehler = $state({});
  const antragDaten = (id) => organisationen.find((o) => o.id === id)?.daten ?? null;
  async function antragNachsehen(id) {
    if (antragLaeuft.has(id) || !vb.antragVon(antragDaten(id))) return;
    antragLaeuft.add(id);
    try {
      const k = vb.antragVon(antragDaten(id));
      if (k?.status === vb.ANGEBOTEN) {
        const r = await vb.bestaetigungSuchen(antragDaten(id), invoke);
        if (!r) return;
        await aendern(id, (d) => vb.gekoppeltSetzen(d, r.kopplung_id, r.partner, new Date().toISOString()), { verlauf: false });
        // Erst nach dem Speichern aufräumen. Scheitert das, ist es harmlos.
        await invoke("antrag_post_entfernen", { kopplungId: r.kopplung_id, name: r.name }).catch(() => {});
        await invoke("antrag_angebot_entfernen", { kopplungId: r.kopplung_id }).catch(() => {});
      }
      const neu = await ae.abholen(antragDaten(id), invoke);
      if (neu) await aendern(id, (d) => ae.eingangSetzen(d, neu.kopplung_id, neu.eingang, new Date().toISOString()), { verlauf: false });
      delete antragFehler[id];
    } catch (e) {
      if (!antragDaten(id)) return; // inzwischen gesperrt oder geschlossen
      const text = e?.message ?? String(e);
      if (antragFehler[id] !== text) zeigen(`Antrag 3000: ${text}`);
      antragFehler[id] = text;
    } finally {
      antragLaeuft.delete(id);
    }
  }
  // Brainstorm 3000 (B6a): nur die Bestätigung der Kopplung abholen – mehr
  // schickt Brainstorm (noch) nicht. Fehler stehen auf der Karte.
  const brainstormLaeuft = new Set();
  const brainstormFehler = $state({});
  async function brainstormNachsehen(id) {
    if (brainstormLaeuft.has(id) || vb.brainstormVon(antragDaten(id))?.status !== vb.ANGEBOTEN) return;
    brainstormLaeuft.add(id);
    try {
      const r = await vb.bestaetigungSuchen(antragDaten(id), invoke, "brainstorm");
      if (r) {
        await aendern(id, (d) => vb.gekoppeltSetzen(d, r.kopplung_id, r.partner, new Date().toISOString(), "brainstorm", r.auch_team === true), { verlauf: false });
        // Erst nach dem Speichern aufräumen. Scheitert das, ist es harmlos.
        await invoke("brainstorm_post_entfernen", { kopplungId: r.kopplung_id, name: r.name }).catch(() => {});
        await invoke("brainstorm_angebot_entfernen", { kopplungId: r.kopplung_id }).catch(() => {});
        insTeam.jetzt(id); // Häkchen „auch mit dem Team verbinden“: gleich weiter
      }
      delete brainstormFehler[id];
    } catch (e) {
      if (antragDaten(id)) brainstormFehler[id] = e?.message ?? String(e);
    } finally {
      brainstormLaeuft.delete(id);
    }
  }
  // Personen und Räume an Brainstorm (B6b): kurz nach jedem Speichern, aber nur,
  // wenn sich an der Liste wirklich etwas geändert hat. Gemerkt wird nur hier
  // im Speicher; nach einem Neustart geht die Liste einmal neu hinaus.
  const leuteGesendet = new Map(); // org -> Fingerabdruck
  const leuteUhr = new Map();
  $effect(() => {
    for (const o of organisationen) {
      const s = lfb.sendung(o.daten);
      if (!s || leuteGesendet.get(o.id) === s.fingerabdruck) continue;
      clearTimeout(leuteUhr.get(o.id));
      leuteUhr.set(
        o.id,
        setTimeout(async () => {
          try {
            await invoke("brainstorm_leute_senden", { kopplungId: s.kopplung_id, schluessel: s.schluessel, manifest: JSON.stringify(lfb.manifest(s.kopplung_id, s.liste, new Date().toISOString())) });
            leuteGesendet.set(o.id, s.fingerabdruck);
            delete brainstormFehler[o.id];
          } catch (e) {
            brainstormFehler[o.id] = e?.message ?? String(e);
          }
        }, 1500),
      );
    }
  });

  // Schlüssel fürs Teilen an Brainstorm: einmal nach dem Entsperren, und gleich
  // nachdem Brainstorm ins Team gekommen ist (teamschluesselFuerBrainstorm.js).
  const teilSchluessel = zusteller({ lesen: antragDaten, aufruf: invoke });
  $effect(() => {
    for (const o of organisationen) teilSchluessel.start(o.id);
  });
  $effect(() => {
    const uhr = setInterval(() => teilSchluessel.takt(), 30_000);
    return () => clearInterval(uhr);
  });

  // Häkchen „auch mit dem Team verbinden“ beim Koppeln mit Brainstorm: Anfrage
  // stellen, auf die Zustimmung warten, Code ablegen – auch wenn die
  // Einstellungen zu sind (teamWunsch.js).
  const insTeamFehler = $state({});
  const insTeam = wunschLaeufer({
    fehler: (id, text) => (insTeamFehler[id] = text),
    lesen: antragDaten,
    aendern: (id, fn) => aendern(id, fn, { verlauf: false }),
    aufruf: invoke,
    erwarten: (id) => teilSchluessel.erwarten(id),
    imTeam: (id) => teilSchluessel.verbunden(id),
  });
  $effect(() => {
    const alle = (sofort) => organisationen.forEach((o) => (sofort ? insTeam.jetzt(o.id) : insTeam.takt(o.id)));
    const vorn = () => alle(true);
    const uhr = setInterval(() => alle(false), 10_000);
    window.addEventListener("focus", vorn);
    return () => {
      clearInterval(uhr);
      window.removeEventListener("focus", vorn);
    };
  });

  let antragGeoeffnet = new Set();
  $effect(() => {
    const ids = organisationen.map((o) => o.id);
    untrack(() => {
      for (const id of ids) if (!antragGeoeffnet.has(id)) (antragGeoeffnet.add(id), antragNachsehen(id));
      antragGeoeffnet = new Set([...antragGeoeffnet].filter((id) => ids.includes(id))); // geschlossene vergessen
    });
  });
  $effect(() => {
    let takt = 0;
    const alle = () => organisationen.forEach((o) => (antragNachsehen(o.id), brainstormNachsehen(o.id)));
    // Antrag 3000 sendet 1,5 s nach dem Speichern: Wer gleich herüberwechselt,
    // käme zu früh – darum nach 3 s noch einmal.
    let spaeter = null;
    const vorn = () => {
      alle();
      clearTimeout(spaeter);
      spaeter = setTimeout(alle, 3000);
    };
    const uhr = setInterval(() => {
      takt = (takt + 1) % ANTRAG_TAKTE;
      organisationen.forEach((o) => {
        if (takt === 0 || vb.antragVon(o.daten)?.status === vb.ANGEBOTEN) antragNachsehen(o.id);
        brainstormNachsehen(o.id); // tut nur etwas, solange ein Angebot offen ist
      });
    }, ANTRAG_ANGEBOT_MS);
    window.addEventListener("focus", vorn);
    return () => {
      clearInterval(uhr);
      clearTimeout(spaeter);
      window.removeEventListener("focus", vorn);
    };
  });

  // ---- Förderfristen aus Antrag 3000 (D5-6a, fristen.js) ----
  // Die Liste daten.foerderfristen ist abgeleitet (Projekte aus Antrag 3000 +
  // verknüpfte Zeiträume). Ändert sich eins davon – egal auf welchem Weg:
  // Nachricht, Übernehmen, Lösen, Archivieren, Strg+Z, Team-Abgleich –, wird
  // sie hier still neu gebaut. Nur auf dem gekoppelten Rechner, nicht im
  // Strg+Z-Verlauf.
  const fristenLaeuft = new Set();
  function fristenPruefen(id) {
    const d = organisationen.find((o) => o.id === id)?.daten;
    if (!d || fristenLaeuft.has(id) || !fr.fristenNoetig(d)) return;
    fristenLaeuft.add(id);
    aendern(id, (aktuell) => fr.fristenSetzen(aktuell), { verlauf: false })
      .catch(() => {}) // z. B. inzwischen gesperrt – beim nächsten Öffnen wieder
      .finally(() => fristenLaeuft.delete(id));
  }
  $effect(() => {
    const ids = organisationen.map((o) => o.id);
    untrack(() => ids.forEach(fristenPruefen));
  });

  // ---- Rückgängig (Strg+Z) ----
  // Die letzten Stände je Organisation, nur im Arbeitsspeicher (nie auf der
  // Festplatte, beim Sperren gelöscht). Rückgängig speichert den vorigen Stand
  // ganz normal über aendern() – also erst sichern, dann anzeigen.
  const RUECK_MAX = 30;
  let verlauf = new Map(); // id -> [frühere Daten, …]
  let meldung = $state("");
  let meldungZeit = null;
  function verlaufMerken(id, daten) {
    const liste = verlauf.get(id) ?? [];
    liste.push(daten);
    if (liste.length > RUECK_MAX) liste.shift();
    verlauf.set(id, liste);
  }
  function zeigen(text) {
    meldung = text;
    clearTimeout(meldungZeit);
    meldungZeit = setTimeout(() => (meldung = ""), 5000);
  }
  async function rueckgaengig() {
    const id = aktiv?.id;
    const liste = id ? verlauf.get(id) : null;
    if (!liste?.length) return zeigen("Nichts mehr rückgängig zu machen.");
    const vorher = liste.pop();
    let gesperrt = false;
    try {
      // Der Plan geht zurück; Team-Verbindung (Ausweis), Links für
      // Mitwirkende, Verfügbarkeits-Anfragen, Briefkasten, die Kopplung
      // mit Antrag 3000 (verbindungen), die zuletzt von dort gelesenen
      // Projekte (antrag_eingang), die daraus abgeleiteten Förderfristen und
      // „Zuletzt verschickt“ (versand) bleiben aktuell, ebenso die
      // abgeholten Raumbuchungen (buchungen).
      // Nie über ein Einarbeiten vom Team hinweg (teamabgleich.js) – geprüft
      // erst hier, in der Warteschlange: Ein Abgleich kann gerade davor laufen.
      await aendern(
        id,
        (aktuell) => {
          if (!rueckgaengigErlaubt(vorher, aktuell)) {
            gesperrt = true;
            throw new Error(RUECKGAENGIG_GESPERRT);
          }
          return mitAktuellenBuchungen(mitAktuellemVersand(bn.mitAktuellenBenachrichtigungen(fr.mitAktuellenFristen(ae.mitAktuellemAntragEingang(vb.mitAktuellenVerbindungen(bst.mitAktuellerAnzeige(mitAktuellemTeamstand(eingang.mitAktuellemEingang(briefkasten.mitAktuellemBriefkasten(mitAktuellenVorschlaegen(mitAktuellenAnfragen(mitAktuellenLinks(mitAktuellemTeam(vorher, aktuell), aktuell), aktuell), aktuell), aktuell), aktuell), aktuell), aktuell), aktuell), aktuell), aktuell), aktuell), aktuell), aktuell);
        },
        { rueck: true },
      );
      zeigen(`Letzte Änderung rückgängig gemacht.${liste.length ? "" : " (Weiter zurück geht es nicht.)"}`);
    } catch (e) {
      if (gesperrt) verlauf.set(id, []); // auch alles Ältere liegt vor dem Einarbeiten
      else liste.push(vorher);
      zeigen(e?.message ?? String(e));
    }
  }
  function tasten(e) {
    if (phase !== "offen" || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "z") return;
    const ziel = e.target;
    // In Eingabefeldern gilt das Rückgängig des Feldes; in offenen Fenstern nichts.
    if (ziel?.closest?.("input, textarea, select, [contenteditable]") || document.querySelector(".schleier")) return;
    e.preventDefault();
    rueckgaengig();
  }

  // ---- Seiten ----
  let seite = $state("uebersicht");
  let hauptbereich = $state(null);
  async function gehe(ziel) {
    seite = ziel;
    // Nach dem Wechsel den Fokus auf die Überschrift setzen: So hören
    // Vorleseprogramme, wo man jetzt ist, und Tab geht im Inhalt weiter.
    await tick();
    // Der Inhaltsbereich scrollt für sich: Neue Seite beginnt oben.
    if (hauptbereich) hauptbereich.scrollTop = 0;
    hauptbereich?.querySelector("h1")?.focus();
  }
  // Klick auf die Zahl neben „Einstellungen“: gleich zu den Anfragen.
  async function zuAnfragen() {
    anfragenNachsehen(aktiv.id);
    await gehe("einstellungen");
    zuDenAnfragen();
  }
  // Sprung „Zum Ablauf“ aus dem Terminfenster (PP3): Seite „Probeplan“ mit dieser Probe.
  probeplanMerker.sprungSetzen((termin) => {
    if (!aktiv) return;
    probeplanMerker.wuenschen(aktiv.id, termin.id);
    gehe("probeplan");
  });
  // Sprung zu „Pläne & Versand“, dort gleich mit dem passenden Fenster (H1,
  // verallgemeinert in H2b). Gilt nur für diesen einen Seitenwechsel.
  // ziel: { art: "dispo", woche: Montag }, { art: "mappe", gastspielId },
  // { art: "spielplan", auswahl }, { art: "zuschauer", auswahl } oder
  // { art: "honorare", produktionId }.
  let versandZiel = $state(null);
  function zuVersand(ziel) {
    versandZiel = ziel;
    gehe("versand");
  }
  $effect(() => {
    if (seite !== "versand") versandZiel = null;
  });

  // Ausgeblendete Bereiche (bausteine.js): Ist die offene Seite gerade
  // ausgeblendet (Einstellung geändert, andere Organisation, Strg+Z), geht
  // es zurück zur Übersicht – statt eine Seite zu zeigen, die es im Menü
  // nicht gibt.
  const punktSichtbar = (p) => !aktiv || (p.seite ? bst.seiteSichtbar(aktiv.daten, p.seite) : !p.baustein || bst.sichtbar(aktiv.daten, p.baustein));
  $effect(() => {
    if (aktiv && !bst.seiteSichtbar(aktiv.daten, seite)) seite = "uebersicht";
  });

  // Fragebogen „Dispo an dich anpassen“ (F2): Bei einer ganz neuen, leeren
  // Organisation öffnet er sich einmal von selbst – egal, ob sie über den
  // Willkommens-Bildschirm, „Neue Organisation“ oder „Einem Team beitreten“
  // entstand. Schließt man ihn mit „Später“, fragt nur noch die Karte auf
  // der Übersicht (kein zweites Mal von selbst in dieser Sitzung).
  const fragebogenGezeigt = new Set();
  $effect(() => {
    if (phase !== "offen" || !aktiv || orgFenster !== null) return;
    if (!bst.vonSelbstFragen(aktiv.daten) || fragebogenGezeigt.has(aktiv.id)) return;
    fragebogenGezeigt.add(aktiv.id);
    orgFenster = "anpassen";
  });
  // Auswahl speichern: eine Einstellung, kein Planen (nicht im Strg+Z-Verlauf).
  async function anpassen(auswahl, vorlage) {
    await aendern(aktiv.id, (d) => bst.waehlen(d, auswahl, vorlage), { verlauf: false });
    orgFenster = null;
  }

  // Klick auf eine Meldung (Push A2): Rust holt das Fenster nach vorn und
  // sagt, welche Organisation und Seite. Gesperrt, nicht mehr offen oder ein
  // Fenster offen (z. B. ein halb ausgefüllter Termin): nur nach vorn, keine
  // Seite – sonst ginge die Eingabe verloren. Jedes Fenster trägt beim Öffnen
  // aria-modal="true" (src/lib/dialog.js).
  function klickOeffnen(p) {
    const org = organisationen.find((o) => o.id === p?.org);
    if (phase !== "offen" || !org || !bn.ZIELE.includes(p.ziel)) return;
    if (orgFenster !== null || document.querySelector('[aria-modal="true"]')) return;
    aktivId = org.id;
    zuletztMerken(org.id);
    gehe(bst.seiteSichtbar(org.daten, p.ziel) ? p.ziel : "uebersicht");
  }
  // Erinnerungen an Tages- und Wochenplan (Push A3): alle 30 Sekunden
  // nachsehen, was fällig ist (benachrichtigung.js faellig). ERST „erinnert“
  // vermerken, dann melden – so kommt keine doppelt, auch nicht nach einem
  // Neustart. Nur solange Dispo läuft und entsperrt ist.
  let erinnernLaeuft = false;
  async function erinnern() {
    if (phase !== "offen" || erinnernLaeuft) return;
    erinnernLaeuft = true;
    try {
      const j = new Date();
      const uhr = `${String(j.getHours()).padStart(2, "0")}:${String(j.getMinutes()).padStart(2, "0")}`;
      const h = tresor.heute();
      for (const o of [...organisationen]) {
        const f = bn.faellig(o.daten, h, uhr);
        if (!f.length) continue;
        try {
          await aendern(o.id, (d) => bn.erinnert(d, f.map((x) => x.art), h), { verlauf: false });
        } catch {
          continue; // nicht gespeichert: beim nächsten Mal wieder versuchen
        }
        for (const m of f) invoke("benachrichtigung_zeigen", { titel: m.titel, text: m.text, ziel: m.ziel, org: o.id }).catch(() => {});
      }
    } finally {
      erinnernLaeuft = false;
    }
  }
  $effect(() => {
    const wecker = setInterval(erinnern, 30_000);
    return () => clearInterval(wecker);
  });

  $effect(() => {
    let weg = null;
    let aus = false;
    listen("benachrichtigung-klick", (e) => klickOeffnen(e.payload))
      .then((f) => (aus ? f() : (weg = f)))
      .catch(() => {});
    return () => {
      aus = true;
      weg?.();
    };
  });

  // ---- Organisationen ----
  // Wechseln: Die Seite bleibt (z. B. Personen), zeigt aber die andere
  // Organisation. Ein offenes Bearbeiten-Fenster gibt es dabei nie – die
  // Seitenleiste liegt dann unter dem Schleier.
  async function orgWechseln(id) {
    aktivId = id;
    zuletztMerken(id);
    await gehe(seite);
  }

  async function orgAnlegen(name, passwort, merken) {
    await warteschlange;
    await nachAnlegen(await tresor.erstellen(passwort, name, version), merken);
  }

  // Einem Team beitreten (D3b): immer eine NEUE Organisation – mit dem
  // Team-Zugang aus der Einladung, sonst leer. Der Plan kommt später vom Team.
  // beitrittAnlegen nutzt auch der Sperrbildschirm: So geht es auf einem neuen
  // Computer, ohne vorher eine eigene (leere) Planung anzulegen.
  function beitrittAnlegen(name, passwort, versiegelt, info) {
    const leer = neueOrganisation(name, new Date().toISOString(), version);
    return tresor.erstellenAus(passwort, beigetreteneOrganisation(leer, versiegelt, info, tresor.heute()));
  }
  async function teamBeitreten(name, passwort, merken, versiegelt, info) {
    await warteschlange;
    await nachAnlegen(await beitrittAnlegen(name, passwort, versiegelt, info), merken);
  }

  // Einladung wählen: verschlossene (.dispoeinladung) -> Fenster „Beitreten“.
  // -> false, wenn es eine alte Klartext-Einladung ist (die gehört in die
  // Team-Karte einer Planung).
  async function einladungOeffnen() {
    const pfad = await invoke("einladung_waehlen");
    if (!pfad) return true;
    if (!(await invoke("einladung_ist_versiegelt", { pfad }))) return false;
    orgFenster = { beitreten: pfad };
    return true;
  }

  async function nachAnlegen(neu, merken) {
    if (merken) await tresor.merkenAnlegen([neu.id]).catch(() => {}); // Komfort, kein harter Fehler
    organisationen = [...organisationen, neu];
    sperrname.merken(speicher, organisationen);
    await geraetLaden();
    orgFenster = null;
    await orgWechseln(neu.id);
  }

  // Gesperrte Organisation mit ihrem Passwort öffnen. Schon offene werden
  // dabei nie mit dem Stand aus der Datei überschrieben.
  async function orgOeffnen(ziel, passwort, merken) {
    const { alle, neu } = dazunehmen(organisationen, await tresor.entsperren(passwort));
    if (!neu.length) throw new Error("Dieses Passwort öffnet keine weitere Organisation.");
    if (merken) await tresor.merkenAnlegen(neu.map((o) => o.id)).catch(() => {});
    organisationen = alle;
    sperrname.merken(speicher, organisationen);
    await geraetLaden();
    orgFenster = null;
    await orgWechseln((neu.find((o) => o.id === ziel.id) ?? neu[0]).id);
  }

  async function orgUmbenennen(name) {
    await aendern(aktiv.id, (d) => ({ ...d, name }));
    orgFenster = null;
  }

  async function orgEntfernen() {
    const weg = aktiv.id;
    const freigeben = await automatik.anhalten(weg);
    await warteschlange;
    await tresor.entfernen(weg, tresor.heute()).catch((e) => {
      freigeben(); // nicht entfernt: weiter aktuell halten
      throw e;
    });
    organisationen = organisationen.filter((o) => o.id !== weg);
    sperrname.vergessenFuer(speicher, weg);
    await geraetLaden();
    orgFenster = null;
    // Ist keine mehr offen (die übrigen haben ein eigenes Passwort), zurück
    // zum Sperrbildschirm.
    if (!organisationen.length) return sperren();
    await orgWechseln(orgListe(organisationen, [], {}, null)[0].id);
  }

  // ---- Sicherung einlesen (in der offenen App) ----
  async function sicherungEinlesen() {
    const pfad = await tresor.sicherungWaehlen().catch(() => null);
    if (pfad) orgFenster = { einlesen: pfad };
  }

  // Die eingelesene Organisation ist schon offen (tresor_erstellen). Soll sie
  // eine bisherige ersetzen, wird DIESE danach beiseitegelegt – erst, wenn die
  // neue sicher angelegt ist.
  async function nachEinlesen(neu, ersetzt) {
    await warteschlange;
    organisationen = [...organisationen, neu];
    sperrname.merken(speicher, organisationen);
    if (ersetzt) {
      if (organisationen.some((o) => o.id === ersetzt.id)) {
        const freigeben = await automatik.anhalten(ersetzt.id);
        await warteschlange;
        await tresor.entfernen(ersetzt.id, tresor.heute()).catch((e) => {
          freigeben();
          throw e;
        });
        organisationen = organisationen.filter((o) => o.id !== ersetzt.id);
      } else {
        await tresor.gesperrteNeuAufsetzen(ersetzt.id, tresor.heute());
      }
      sperrname.vergessenFuer(speicher, ersetzt.id);
    }
    await geraetLaden();
    orgFenster = null;
    await orgWechseln(neu.id);
  }

  async function nachGesperrteNeu(ziel) {
    sperrname.vergessenFuer(speicher, ziel.id);
    await geraetLaden();
    orgFenster = null;
  }

  async function nachNeuAufsetzen() {
    neuAufsetzenOffen = false;
    sperrname.vergessen(speicher);
    await geraetLaden(); // jetzt leer -> Willkommens-Bildschirm
  }

  // Seitenleiste wie im UI-Entwurf. Punkte mit `seite` sind fertig und
  // anklickbar; die übrigen entstehen in späteren Etappen ("bald").
  const GRUPPEN = [
    { titel: "Planen", punkte: [{ text: "Woche", seite: "woche" }, { text: "Personenplan", seite: "personenplan" }, { text: "Termine", seite: "termine" }, { text: "Probeplan", seite: "probeplan" }, { text: "Versionen", seite: "versionen" }] },
    {
      titel: "Bestand",
      punkte: [
        { text: "Zeiträume", seite: "zeitraeume" },
        { text: "Produktionen", seite: "produktionen" },
        { text: "Spielstätten & Räume", seite: "spielstaetten" },
        { text: "Personen", seite: "personen" },
        { text: "Gastspiele", seite: "gastspiele" },
      ],
    },
    { titel: "Publikum", punkte: [{ text: "Spielplan", seite: "spielplan" }, { text: "Vorstellungen & Verkauf", baustein: "vorstellungen" }] },
    { titel: "Team", punkte: [{ text: "Pläne & Versand", seite: "versand" }, { text: "Eingang", seite: "eingang" }, { text: "Links für Mitwirkende", seite: "links" }, { text: "Berichte", seite: "berichte" }, { text: "Honorare", seite: "honorare" }] },
  ];
</script>

<svelte:window onkeydown={tasten} />
<!-- Kurze Meldungen (z. B. "rückgängig gemacht"), auch für Vorleseprogramme. -->
<div class="meldung" class:da={meldung} role="status" aria-live="polite">{meldung}</div>

{#if phase === "laden"}
  <div class="mitte" aria-live="polite">
    {#if startFehler}<div class="fehler" role="alert">Dispo 3000 konnte nicht starten: {startFehler}</div>{:else}Einen Moment …{/if}
  </div>
{:else if phase !== "offen"}
  <!-- Neu aufbauen, wenn sich die Organisationen ändern (z. B. nach Neu aufsetzen). -->
  {#key alleIds.join()}
    <Sperrbildschirm eintraege={sperrEintraege} vorwahl={zuletztLesen()} {angemeldet} {beitrittAnlegen} vergessen={() => (neuAufsetzenOffen = true)} />
  {/key}
  {#if neuAufsetzenOffen}
    <NeuAufsetzen fertig={nachNeuAufsetzen} abbrechen={() => (neuAufsetzenOffen = false)} anzahl={alleIds.length} />
  {/if}
{:else}
  <div class="rahmen">
    <Kopfleiste {zeichen} name="Dispo" verbindung={aktiv ? kopfStatus(teilStatus[aktiv.id], aktiv.daten.team, tresor.heute()) : null} {sperren}>
      {#snippet auswahl()}
        <OrgAuswahl
          liste={orgEintraege}
          wechseln={orgWechseln}
          oeffnen={(e) => (orgFenster = { oeffnen: e })}
          neu={() => (orgFenster = "neu")}
          bearbeiten={() => (orgFenster = "bearbeiten")}
        />
      {/snippet}
    </Kopfleiste>
    <div class="rumpf">
    <aside class="seite">
      <nav aria-label="Hauptnavigation">
        <ul>
          <li>
            <button class="punkt" class:an={seite === "uebersicht"} aria-current={seite === "uebersicht" ? "page" : undefined} onclick={() => gehe("uebersicht")}>Übersicht</button>
          </li>
        </ul>
        {#each GRUPPEN as g (g.titel)}
          <!-- Eine Gruppe ohne sichtbare Punkte verliert auch die Überschrift. -->
          {@const punkte = g.punkte.filter(punktSichtbar)}
          {#if punkte.length}
          <h2 class="gruppe">{g.titel}</h2>
          <ul>
            {#each punkte as p (p.text)}
              <li>
                {#if p.seite}
                  <button class="punkt" class:an={seite === p.seite} aria-current={seite === p.seite ? "page" : undefined} onclick={() => gehe(p.seite)}>{p.text}</button>
                {:else}
                  <span class="punkt bald">{p.text}<span class="nb">bald</span></span>
                {/if}
              </li>
            {/each}
          </ul>
          {/if}
        {/each}
      </nav>
      <!-- Unten wie in allen Programmen: Einstellungen, Sicherung, Version und Update. -->
      <LeisteFuss
        einstellungen={{
          an: seite === "einstellungen",
          oeffnen: () => {
            anfragenNachsehen(aktiv.id);
            gehe("einstellungen");
          },
          hinweis: anfragenZahl ? { zahl: anfragenZahl, text: anfragenText(anfragenZahl), oeffnen: zuAnfragen } : null,
        }}
        sicherung={sicherungStand ? { an: seite === "sicherung", text: sicherungStand.text, faellig: sicherungStand.faellig, oeffnen: () => gehe("sicherung") } : null}
        programm="Dispo 3000"
        {version}
        {update}
        {updateSuchen}
        updateOeffnen={() => (orgFenster = "update")}
      />
    </aside>
    <main class="inhalt" bind:this={hauptbereich}>
      {#if aktiv}
        {@const daten = aktiv.daten}
        {@const speichern = (fn, wie) => aendern(aktiv.id, fn, wie)}
        <!-- Je Organisation frisch aufbauen: Nichts (Filter, Entwürfe) springt mit über. -->
        {#key aktiv.id}
        {#if seite === "woche"}
          <SeiteWoche {daten} aendern={speichern} heute={tresor.heute()} {zuVersand} />
        {:else if seite === "personenplan"}
          <SeiteWoche {daten} aendern={speichern} heute={tresor.heute()} modusStart="personen" />
        {:else if seite === "termine"}
          <SeiteTermine {daten} aendern={speichern} heute={tresor.heute()} />
        {:else if seite === "probeplan"}
          <SeiteProbeplan {daten} aendern={speichern} heute={tresor.heute()} org={aktiv.id} />
        {:else if seite === "versionen"}
          <SeiteVersionen {daten} aendern={speichern} heute={tresor.heute()} />
        {:else if seite === "zeitraeume"}
          <SeiteZeitraeume {daten} aendern={speichern} org={{ id: aktiv.id, name: daten.name }} heute={tresor.heute()} />
        {:else if seite === "personen"}
          <SeitePersonen {daten} aendern={speichern} />
        {:else if seite === "spielstaetten"}
          <SeiteSpielstaetten {daten} aendern={speichern} />
        {:else if seite === "produktionen"}
          <SeiteProduktionen {daten} aendern={speichern} zuPersonen={() => gehe("personen")} />
        {:else if seite === "spielplan"}
          <SeiteSpielplan {daten} heute={tresor.heute()} {zuVersand} />
        {:else if seite === "gastspiele"}
          <SeiteGastspiele {daten} aendern={speichern} heute={tresor.heute()} {zuVersand} />
        {:else if seite === "berichte"}
          <SeiteBerichte {daten} aendern={speichern} heute={tresor.heute()} {zuVersand} />
        {:else if seite === "eingang"}
          <SeiteEingang {daten} aendern={speichern} heute={tresor.heute()} />
        {:else if seite === "versand"}
          <SeiteVersand {daten} aendern={speichern} heute={tresor.heute()} {gehe} ziel={versandZiel} ungespeicherterAblauf={!!probeplanMerker.holen(aktiv.id)?.entwurf} />
        {:else if seite === "links"}
          <SeiteLinks {daten} aendern={speichern} heute={tresor.heute()} />
        {:else if seite === "honorare"}
          <SeiteHonorare {daten} aendern={speichern} heute={tresor.heute()} {zuVersand} />
        {:else if seite === "sicherung"}
          <SeiteSicherung org={{ id: aktiv.id, name: daten.name }} eintraege={orgEintraege} warten={() => warteschlange} einlesen={sicherungEinlesen} {gesichert} />
        {:else if seite === "einstellungen"}
          {@const orgId = aktiv.id}
          <SeiteEinstellungen
            {daten}
            aendern={speichern}
            {orgId}
            {merkenMoeglich}
            {version}
            bearbeiten={() => (orgFenster = "bearbeiten")}
            beitreten={(pfad) => (orgFenster = { beitreten: pfad })}
            {update}
            {updateSuchen}
            updateOeffnen={() => (orgFenster = "update")}
            fragebogen={() => (orgFenster = "anpassen")}
            antragFehler={antragFehler[orgId] ?? ""}
            brainstormFehler={brainstormFehler[orgId] ?? ""}
            brainstormTeam={{ fehler: insTeamFehler[orgId] ?? "", verbunden: () => teilSchluessel.verbunden(orgId), erwarten: () => teilSchluessel.erwarten(orgId) }}
            teilen={{ status: teilStatus[orgId] ?? null, jetzt: () => automatik.teilen(orgId), suchen: () => automatik.suchen(orgId), anhalten: () => automatik.anhalten(orgId) }}
            teamAnfragen={{ liste: teamAnfragen[orgId] ?? [], gemeldet: (liste) => anfragenGemeldet(orgId, liste) }}
          />
        {:else}
          <SeiteUebersicht {daten} aendern={speichern} heute={tresor.heute()} {gehe} fragebogen={() => (orgFenster = "anpassen")} />
        {/if}
        {/key}
      {/if}
    </main>
    </div>
  </div>
  {#if orgFenster === "neu" && aktiv}
    <OrgNeu {merkenMoeglich} liste={orgEintraege} aktivName={aktiv.daten.name} pruefen={(p) => tresor.passwortPruefen(aktiv.id, p)} anlegen={orgAnlegen} {einladungOeffnen} schliessen={() => (orgFenster = null)} />
  {:else if orgFenster?.beitreten && aktiv}
    <TeamBeitreten pfad={orgFenster.beitreten} {merkenMoeglich} liste={orgEintraege} aktivName={aktiv.daten.name} pruefen={(p) => tresor.passwortPruefen(aktiv.id, p)} beitreten={teamBeitreten} schliessen={() => (orgFenster = null)} />
  {:else if orgFenster === "update" && update}
    <UpdateFenster {update} {version} ungespeichert={organisationen.some((o) => probeplanMerker.holen(o.id)?.entwurf)} vorbereiten={updateVorbereiten} schliessen={() => (orgFenster = null)} />
  {:else if orgFenster === "anpassen" && aktiv}
    <Fragebogen daten={aktiv.daten} speichern={anpassen} schliessen={() => (orgFenster = null)} />
  {:else if orgFenster === "bearbeiten" && aktiv}
    <OrgBearbeiten org={{ id: aktiv.id, name: aktiv.daten.name }} liste={orgEintraege} umbenennen={orgUmbenennen} entfernen={orgEntfernen} schliessen={() => (orgFenster = null)} />
  {:else if orgFenster?.oeffnen}
    {@const ziel = orgFenster.oeffnen}
    <OrgOeffnen {ziel} {merkenMoeglich} oeffnen={(p, m) => orgOeffnen(ziel, p, m)} vergessen={() => (orgFenster = { vergessen: ziel })} schliessen={() => (orgFenster = null)} />
  {:else if orgFenster?.einlesen}
    <SicherungEinlesen pfad={orgFenster.einlesen} vorhandene={orgEintraege} ersetzenErlaubt fertig={nachEinlesen} schliessen={() => (orgFenster = null)} />
  {:else if orgFenster?.vergessen}
    {@const ziel = orgFenster.vergessen}
    <NeuAufsetzen {ziel} fertig={() => nachGesperrteNeu(ziel)} abbrechen={() => (orgFenster = { oeffnen: ziel })} />
  {/if}
{/if}

<style>
  .mitte{min-height:100vh;display:grid;place-items:center;padding:20px}
  /* Fester Rahmen: Das Fenster selbst scrollt nie. Seitenleiste und Inhalt
     scrollen jeder für sich – so federt am Ende nichts nach, nichts rutscht
     quer, und die Seitenleiste reicht immer bis ganz unten.
     Oben die gemeinsame Kopfleiste (gemeinsam/oberflaeche), darunter der Rumpf. */
  .rahmen{display:flex;flex-direction:column;height:100vh;height:100dvh;overflow:hidden}
  .rumpf{flex:1;min-height:0;display:flex}
  .seite{width:236px;flex:none;background:#fff;border-right:1px solid var(--n-rand);padding:12px 10px;display:flex;flex-direction:column;gap:12px;min-height:0;position:relative}
  /* Nur das Menü scrollt, wenn das Fenster niedrig ist; unten Einstellungen,
     Sicherung und Version bleiben stehen. Der kleine Innenrand
     hält Platz für den Fokusrahmen (3 px + 2 px Abstand), sonst würde er
     beim Tabben abgeschnitten. */
  nav{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:none;margin:0 -6px;padding:2px 6px}
  nav ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px}
  .gruppe{margin:12px 10px 4px;font-size:var(--fs-xs);font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--n-muted)}
  .punkt{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:7px 10px;border-radius:var(--radius);color:var(--n-text-2)}
  button.punkt{width:100%;border:0;background:none;font:inherit;text-align:left;cursor:pointer}
  button.punkt:hover:not(.an){background:var(--n-flaeche-2)}
  .punkt.an{background:var(--marke-beere-tint);color:var(--marke-beere-dunkel);font-weight:600}
  .punkt.bald{color:var(--n-muted)}
  .nb{font-size:var(--fs-xs);color:var(--n-muted);white-space:nowrap}
  /* scrollbar-gutter: Der Platz für die Scrollleiste ist immer reserviert –
     sonst springt der Inhalt beim Seitenwechsel um ihre Breite zur Seite.
     position:relative: unsichtbare Vorlese-Texte (.nur-vorleser) bleiben im
     Inhaltsbereich und verlängern nicht heimlich das ganze Fenster.
     overflow-wrap: Sehr lange Wörter (Titel, Mailadressen) brechen um,
     statt über den Rand zu ragen. */
  .inhalt{flex:1;min-width:0;padding:24px 28px;overflow:auto;overscroll-behavior:none;scrollbar-gutter:stable;position:relative;overflow-wrap:break-word}
  .inhalt :global(h1:focus){outline:none}
  .meldung{position:fixed;right:20px;bottom:20px;z-index:60;max-width:380px;background:var(--n-text);color:#fff;border-radius:var(--radius);padding:10px 14px;font-size:var(--fs-sm);box-shadow:var(--schatten-3);opacity:0;pointer-events:none;transition:opacity .2s}
  .meldung.da{opacity:1}
</style>
