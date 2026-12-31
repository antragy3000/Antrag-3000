<script>
  import * as tresor from "./lib/tresor.js";
  import zeichen from "../../branding/icons/papierkram-3000/icon.svg";
  import { pruefen, kurzbeschreibung } from "./lib/buchhaltung.js";
  import { version as appVersion } from "../package.json";
  import RechtsformWahl from "./lib/RechtsformWahl.svelte";
  import NeueBuchhaltung from "./lib/NeueBuchhaltung.svelte";
  import GesperrteOeffnen from "./lib/GesperrteOeffnen.svelte";
  import Einstellungen from "./lib/Einstellungen.svelte";
  import Buchungen from "./lib/Buchungen.svelte";
  import Bank from "./lib/Bank.svelte";
  import Uebergaben from "./lib/Uebergaben.svelte";
  import Projekte from "./lib/Projekte.svelte";
  import Umsatzsteuer from "./lib/Umsatzsteuer.svelte";
  import Euer from "./lib/Euer.svelte";
  import Personen from "./lib/Personen.svelte";
  import Rechnungen from "./lib/Rechnungen.svelte";
  import { fertigVorbereiten, fertigEintragen, stornoVorbereiten, stornoEintragen, pdfFehlerText } from "./lib/rechnungen.js";
  import { ueberfaellige } from "./lib/zahlungen.js";
  import { sha256Hex } from "./lib/belege.js";
  import Archiv from "./lib/Archiv.svelte";
  import ArchivEinlesen from "./lib/ArchivEinlesen.svelte";
  import NeuAufsetzen from "./lib/NeuAufsetzen.svelte";
  import { archivStatus } from "./lib/archiv.js";
  import { postfachAuswerten, kopplungBestaetigen, manifestLesen } from "./lib/kopplung.js";
  import { inhaltZerlegen, vorschau as vorschauBauen, abzulegendeDateien, mitDateienUebernehmen } from "./lib/uebergabe.js";
  import { dateiVorbereiten } from "./lib/belege.js";
  import { untrack } from "svelte";
  import { kettePruefen, summen } from "./lib/journal.js";
  import { euro, heute, datumDE } from "./lib/geld.js";
  import { aufgaben as ustAufgabenBerechnen } from "./lib/ust.js";
  import { waechter, hat13b } from "./lib/ku.js";
  import { mitSphaeren, sphaerenJahr } from "./lib/sphaeren.js";
  import { mitPauschalen, pauschalAufgaben } from "./lib/personen.js";

  // Ablauf: laden -> einrichten (noch keine Buchhaltung) | sperre -> offen
  let phase = $state("laden");
  let fehler = $state("");
  let arbeitet = $state(false);
  let name = $state("");
  let rechtsform = $state("person");
  let pw = $state("");
  let pw2 = $state("");

  // [{id, daten}] – alle gerade entsperrten Buchhaltungen. "raw": Die Daten
  // werden nie stückweise verändert, sondern immer als Ganzes ersetzt – das
  // spart Arbeit bei langen Journalen und schützt die versiegelten Buchungen.
  let offen = $state.raw([]);
  let ketten = $state.raw({}); // id -> Ergebnis von kettePruefen
  let alleIds = $state([]); // auch die gesperrten (nur IDs, keine Inhalte)
  let aktivId = $state(null);
  let seite = $state("uebersicht");
  let dialog = $state(null); // null | "neu" | "oeffnen" | "einlesen" | "vergessen"
  let einlesenStart = $state(false); // "Archiv einlesen" auf dem Startbildschirm
  let vergessenStart = $state(false); // "Passwort vergessen?" auf dem Sperrbildschirm
  let neuAufgesetzt = $state(false); // Hinweis auf dem Startbildschirm danach
  let menueOffen = $state(false);

  let aktiv = $derived(offen.find((o) => o.id === aktivId) ?? offen[0] ?? null);
  let andere = $derived(offen.filter((o) => o.id !== aktiv?.id).sort((a, b) => a.daten.name.localeCompare(b.daten.name, "de")));
  let gesperrteIds = $derived(alleIds.filter((id) => !offen.some((o) => o.id === id)));
  let gesperrt = $derived(gesperrteIds.length);
  let offenePunkte = $derived(aktiv ? pruefen(aktiv.daten).fehlt : []);
  let jahr = Number(heute().slice(0, 4));
  let jahresSumme = $derived(aktiv ? summen(aktiv.daten.journal ?? [], jahr) : null);
  // Umsatzsteuer: fällige, überfällige und neu zu meldende Zeiträume (P7b).
  let ustAufgaben = $derived(aktiv ? ustAufgabenBerechnen(aktiv.daten, heute()) : []);
  let ustStart = $state(null);
  // Rechnungen nach dem Zahlungsziel noch offen (P9b).
  let rechnungAufgaben = $derived(aktiv ? ueberfaellige(aktiv.daten, heute()) : []);
  function zurUst(zrId) { ustStart = zrId; seite = "ust"; }
  // Kleinunternehmer-Wächter (P7c): nur ohne Umsatzsteuer.
  let ku = $derived(aktiv && aktiv.daten.ust?.art !== "regel" ? waechter(aktiv.daten, jahr) : null);
  let kuAufgaben = $derived.by(() => {
    if (!ku) return [];
    const a = [];
    const eu = (c) => euro(c).replace(",00 €", " €");
    if (ku.stufe === "vorjahr_zu_hoch")
      a.push(`Dein Umsatz ${jahr - 1} lag über 25.000 € (${eu(ku.vorjahr.cent)}). Damit bist du seit 1. Januar ${jahr} keine Kleinunternehmer:in mehr und musst Umsatzsteuer berechnen. Sprich am besten mit dem Finanzamt oder einer Steuerberatung und stell dann in den Einstellungen um.`);
    if (ku.stufe === "ueberschritten")
      a.push(`Dein Umsatz ${jahr} liegt über ${eu(ku.grenze_cent)}${ku.ueber ? ` – seit der Einnahme vom ${datumDE(ku.ueber.datum)} (Nr. ${ku.ueber.lfdnr})` : ""}. Ab dieser Einnahme bist du keine Kleinunternehmer:in mehr – schon in ihr steckt Umsatzsteuer. Sprich am besten mit dem Finanzamt oder einer Steuerberatung und stell dann in den Einstellungen um.`);
    if (ku.vorjahr.quelle === null && !aktiv.daten.ust?.gruendungsjahr)
      a.push(`Umsatz ${jahr - 1} fehlt noch – damit Papierkram die Kleinunternehmer-Grenze prüfen kann.`);
    return a;
  });
  // Gemeinnütziger Verein (P10a): Bereiche und die beiden Grenzen aus der AO.
  let verein = $derived(aktiv && mitSphaeren(aktiv.daten) ? sphaerenJahr(aktiv.daten, jahr) : null);
  let vereinAufgaben = $derived.by(() => {
    if (!verein) return [];
    const a = [];
    const eu = (c) => euro(c).replace(",00 €", " €");
    if (verein.ohne.anzahl)
      a.push({ text: `${verein.ohne.anzahl === 1 ? "Eine Buchung" : `${verein.ohne.anzahl} Buchungen`} ${jahr} ${verein.ohne.anzahl === 1 ? "hat" : "haben"} noch keinen Bereich. Trag ihn unter „Buchungen“ mit „Korrigieren“ nach – sonst stimmen die Summen je Bereich nicht.`, seite: "buchungen", knopf: "Buchungen" });
    const g = verein.grenzen;
    if (g && verein.wgb_einnahmen_cent > g.wgb_cent)
      a.push({ text: `Die Einnahmen des wirtschaftlichen Geschäftsbetriebs liegen ${jahr} über ${eu(g.wgb_cent)} (§ 64 Abs. 3 AO). Dann fallen auf seinen Gewinn Körperschaft- und Gewerbesteuer an – sprich bitte mit einer Steuerberatung.`, seite: "euer", knopf: "Bereiche" });
    // Übungsleiter-/Ehrenamtspauschale (P10b): über der Grenze, Erklärung fehlt.
    for (const text of pauschalAufgaben(aktiv.daten, jahr)) a.push({ text, seite: "personen", knopf: "Personen" });
    if (g && verein.einnahmen_cent > g.mittel_cent)
      a.push({ text: `Der Verein hat ${jahr} mehr als ${eu(g.mittel_cent)} eingenommen. Dann muss er sein Geld zeitnah verwenden – spätestens in den zwei Jahren nach dem Eingang (§ 55 Abs. 1 Nr. 5 AO). Das rechnet Papierkram nicht nach – bitte mit einer Steuerberatung klären.`, seite: "euer", knopf: "Bereiche" });
    return a;
  });
  function ustText(a) {
    const geld = a.zahllast_cent > 0 ? ` und ${euro(a.zahllast_cent)} überweisen` : a.zahllast_cent < 0 ? ` – du bekommst ${euro(-a.zahllast_cent)} zurück` : "";
    if (a.art === "faellig") return `bis ${datumDE(a.frist)} melden${geld}.`;
    if (a.art === "ueberfaellig") return `war bis ${datumDE(a.frist)} fällig – bitte bald melden${geld}.`;
    return "ist schon gemeldet, aber danach hat sich eine Buchung geändert – bitte neu melden.";
  }
  let archiv = $derived(aktiv ? archivStatus(aktiv.daten) : null);

  // Zuletzt benutzte Buchhaltung merken (nur die zufällige ID, kein Inhalt).
  const MERK = "papierkram.zuletzt";
  function zuletzt() { try { return localStorage.getItem(MERK); } catch { return null; } }
  function waehlen(id) {
    aktivId = id; menueOffen = false; seite = "uebersicht";
    try { localStorage.setItem(MERK, id); } catch {}
  }

  tresor.status()
    .then((s) => (phase = s === "fehlt" ? "einrichten" : "sperre"))
    .catch((e) => { fehler = String(e); phase = "sperre"; });

  /** Neu geöffnete Buchhaltungen zu den offenen dazunehmen (ohne Doppelte). */
  function dazunehmen(liste) {
    offen = [...offen.filter((o) => !liste.some((n) => n.id === o.id)), ...liste];
    kettenPruefen(liste);
  }
  /** Beim Öffnen jede Hash-Kette prüfen (Spezifikation: Regel 5). */
  async function kettenPruefen(liste) {
    for (const o of liste) {
      const ergebnis = await kettePruefen(o.daten.journal ?? []);
      ketten = { ...ketten, [o.id]: ergebnis };
    }
  }
  async function idsLaden() { try { alleIds = await tresor.liste(); } catch { alleIds = offen.map((o) => o.id); } }

  async function los(fn) {
    fehler = ""; arbeitet = true;
    try {
      const liste = await fn();
      dazunehmen(liste);
      const merk = zuletzt();
      aktivId = liste.some((o) => o.id === merk) ? merk : liste[0]?.id;
      await idsLaden();
      phase = "offen";
    } catch (e) { fehler = String(e); } finally { pw = pw2 = ""; arbeitet = false; }
  }
  function einrichten(e) {
    e.preventDefault();
    if (!name.trim()) return (fehler = "Bitte gib der Buchhaltung einen Namen.");
    if (pw !== pw2) return (fehler = "Die beiden Passwörter sind nicht gleich.");
    los(async () => [await tresor.erstellen(pw, { name, rechtsform }, appVersion)]);
  }
  function entsperren(e) { e.preventDefault(); los(() => tresor.entsperren(pw)); }
  async function sperren() {
    await warteschlange; // erst laufende Speichervorgänge abschließen
    await tresor.sperren();
    offen = []; ketten = {}; aktivId = null; dialog = null; menueOffen = false; seite = "uebersicht";
    phase = "sperre";
  }

  /** Sperrbildschirm: alle beiseitegelegt -> Startbildschirm mit Hinweis aufs Archiv. */
  function allesNeu() {
    vergessenStart = false; neuAufgesetzt = true; fehler = ""; pw = "";
    alleIds = []; phase = "einrichten";
  }
  /** Offene App: die verschlossenen sind beiseitegelegt. */
  async function gesperrteNeu() { dialog = null; await idsLaden(); }

  async function neuAngelegt(bh) {
    dazunehmen([bh]); dialog = null; await idsLaden(); waehlen(bh.id);
  }
  /** Archiv eingelesen (neu = neue Buchhaltung) oder Einlesen fortgesetzt. */
  async function eingelesen(o, neu) {
    if (neu) return neuAngelegt(o);
    dialog = null; waehlen(o.id);
  }
  function geoeffnet(liste) {
    const neu = liste.filter((n) => !offen.some((o) => o.id === n.id));
    if (!neu.length) return false;
    dazunehmen(liste); dialog = null; waehlen(neu[0].id);
    return true;
  }
  /**
   * Eine Buchhaltung ändern und speichern. `fn(alteDaten)` liefert die neuen
   * Daten. WARUM eine Warteschlange: Alle Änderungen laufen nacheinander und
   * jede baut auf dem zuletzt GESPEICHERTEN Stand auf – so bekommen zwei
   * schnelle Buchungen nie dieselbe Nummer. Die ID wird VOR dem Warten
   * festgehalten, damit beim Umschalten nichts in der falschen Buchhaltung landet.
   * Der sichtbare Stand ändert sich erst, wenn das Speichern geklappt hat.
   */
  let warteschlange = Promise.resolve();
  function aendern(id, fn) {
    const auftrag = warteschlange.then(async () => {
      const alt = offen.find((o) => o.id === id);
      if (!alt) throw new Error("Diese Buchhaltung ist nicht mehr geöffnet.");
      const daten = await fn(alt.daten);
      await tresor.speichern(id, daten);
      offen = offen.map((o) => (o.id === id ? { id, daten } : o));
      ketten = { ...ketten, [id]: await kettePruefen(daten.journal ?? []) };
      return daten;
    });
    warteschlange = auftrag.catch(() => {});
    return auftrag;
  }

  /**
   * Belege verschlüsselt ablegen. Beim allerersten Beleg einer Buchhaltung
   * wird zuerst ihr Beleg-Schlüssel erzeugt und im Tresor gespeichert –
   * erst danach wird eine Datei damit verschlüsselt. So kann nie ein Beleg
   * entstehen, dessen Schlüssel verloren geht.
   * Gibt die Einträge für die Beleg-Liste zurück (eingetragen wird danach).
   */
  async function belegeAblegen(id, dateien) {
    let schluessel = offen.find((o) => o.id === id)?.daten.beleg_schluessel;
    if (!schluessel) {
      const neu = await tresor.belegSchluessel(id);
      const daten = await aendern(id, (alt) => (alt.beleg_schluessel ? alt : { ...alt, beleg_schluessel: neu }));
      schluessel = daten.beleg_schluessel;
    }
    const eintraege = [];
    for (const d of dateien) {
      // Schon abgelegt (z. B. Buchen scheiterte danach und wird wiederholt)?
      // Dann dieselbe Datei nehmen statt eine doppelte anzulegen.
      if (d.abgelegt?.org === id) { eintraege.push(d.abgelegt.eintrag); continue; }
      const belegId = await tresor.belegAblegen(id, schluessel, d.bytes);
      const eintrag = { id: belegId, name: d.name, art: d.art, typ: d.typ, groesse: d.groesse, sha256: d.sha256, erechnung: d.erechnung };
      d.abgelegt = { org: id, eintrag };
      eintraege.push(eintrag);
    }
    return eintraege;
  }

  /**
   * Rechnung fertigstellen (P9a). ALLES in einem Auftrag der Warteschlange:
   * Nummer bestimmen, PDF erzeugen, verschlüsselt ablegen, eintragen. Scheitert
   * ein Schritt, wird nichts gespeichert – keine Nummer ist verbraucht. (Eine
   * schon abgelegte Datei ohne Eintrag schadet nicht; sie gehört zu nichts.)
   * Den Beleg-Schlüssel gibt es danach sicher (belegeAblegen mit leerer Liste).
   */
  async function rechnungFertigstellen(id, rechnungId) {
    await belegeAblegen(id, []);
    let fertig = null;
    await aendern(id, async (alt) => {
      const v = fertigVorbereiten(alt, rechnungId, heute());
      let bytes;
      try { bytes = await tresor.pdfErzeugen(v.dok); } catch (e) { throw new Error(pdfFehlerText(e)); }
      const beleg = { id: await tresor.belegAblegen(id, alt.beleg_schluessel, bytes), name: v.dateiname, art: "pdf", typ: "application/pdf", groesse: bytes.length, sha256: await sha256Hex(bytes) };
      const r = fertigEintragen(alt, rechnungId, v, beleg, new Date().toISOString(), appVersion);
      fertig = r.rechnung;
      return r.bh;
    });
    return fertig;
  }

  /**
   * Rechnung stornieren (P9c) – genauso in EINEM Auftrag wie das Fertigstellen:
   * Nummer, PDF der Storno-Rechnung, verschlüsselt ablegen, eintragen. Bei
   * „Korrigieren“ (opts.korrektur) kommt ein Entwurf mit den alten Angaben dazu.
   * @returns {{storno, entwurf}}
   */
  async function rechnungStornieren(id, rechnungId, opts) {
    await belegeAblegen(id, []);
    let erg = null;
    await aendern(id, async (alt) => {
      const v = stornoVorbereiten(alt, rechnungId, heute(), opts);
      let bytes;
      try { bytes = await tresor.pdfErzeugen(v.dok); } catch (e) { throw new Error(pdfFehlerText(e)); }
      const beleg = { id: await tresor.belegAblegen(id, alt.beleg_schluessel, bytes), name: v.dateiname, art: "pdf", typ: "application/pdf", groesse: bytes.length, sha256: await sha256Hex(bytes) };
      const r = stornoEintragen(alt, rechnungId, v, beleg, new Date().toISOString(), appVersion, heute());
      erg = { storno: r.storno, entwurf: r.entwurf };
      return r.bh;
    });
    return erg;
  }

  // ---------- Postfach (Übergaben aus Antrag 3000 auf diesem Computer) ----------
  // WANN nachsehen: beim Öffnen/Umschalten einer Buchhaltung, wenn das
  // Fenster nach vorn kommt und alle 20 s auf „Übersicht“/„Übergaben“.
  // Nur ein Blick in einen lokalen Ordner – kein Netz.
  // Übergaben einer GEKOPPELTEN Organisation werden AUTOMATISCH übernommen
  // (Absprache §6). Übernehmen bucht nie etwas (§4a): Neue Belege kommen auf
  // „Noch zu buchen“, Gebuchtes bekommt höchstens einen Hinweis.
  let postfach = $state.raw({ id: null, uebergaben: [], angebotOffen: [], angebotWeg: [] });
  let postfachLaeuft = null; // laufende Prüfung (Promise) oder null
  let postfachNochmal = false;
  /** Prüft das Postfach. Läuft gerade eine Prüfung, wird danach noch einmal
   *  geprüft (sonst ginge z. B. „Nachsehen“ still verloren). */
  async function postfachPruefen() {
    if (postfachLaeuft) {
      postfachNochmal = true;
      return postfachLaeuft;
    }
    postfachLaeuft = (async () => {
      do {
        postfachNochmal = false;
        await postfachEinmal();
      } while (postfachNochmal);
    })();
    try { await postfachLaeuft; } finally { postfachLaeuft = null; }
  }
  async function postfachEinmal() {
    const id = aktiv?.id;
    if (!id) return;
    try {
      const inhalt = await tresor.postfachListe();
      let bh = offen.find((o) => o.id === id)?.daten;
      if (!bh) return;
      // Bestätigungen („Kopplung angenommen“) gleich verarbeiten. Die Datei
      // wird erst gelöscht, NACHDEM die Kopplung gespeichert ist.
      for (const { nachricht, kopplung } of postfachAuswerten(bh, inhalt).bestaetigungen) {
        try {
          const m = manifestLesen(await tresor.postfachOeffnen(nachricht.name, kopplung.schluessel));
          bh = await aendern(id, (alt) => kopplungBestaetigen(alt, kopplung.id, m, new Date().toISOString(), appVersion));
          await tresor.postfachEntfernen(nachricht.name);
        } catch (e) {
          console.warn("Bestätigung aus Antrag 3000 nicht lesbar:", e);
        }
      }
      // Automatisch übernehmen. Was nicht klappt, bleibt im Postfach und steht
      // wie bisher mit „Ansehen“ da (und wird nicht alle 20 s neu versucht).
      let jetztDa = inhalt;
      const auto = postfachAuswerten(bh, inhalt).uebergaben.filter((u) => !autoFehler.has(autoSchluessel(u)));
      for (const u of auto) {
        try {
          const r = await automatischUebernehmen(id, u);
          if (r) autoMelden(id, r);
        } catch (e) {
          autoFehler.add(autoSchluessel(u));
          console.warn("Übergabe aus Antrag 3000 nicht automatisch übernommen:", e);
        }
      }
      if (auto.length) {
        jetztDa = await tresor.postfachListe();
        bh = offen.find((o) => o.id === id)?.daten ?? bh;
      }
      const rest = { ...jetztDa, nachrichten: jetztDa.nachrichten.filter((n) => n.teil !== "ok") };
      postfach = { id, ...postfachAuswerten(bh, rest) };
    } catch (e) {
      console.warn("Postfach nicht lesbar:", e);
    }
  }
  // Fehlgeschlagene automatische Übernahmen (Datei + Stand) – nicht ständig
  // neu versuchen. Legt Antrag 3000 einen neuen Stand ab, ändert sich die Zeit.
  const autoFehler = new Set();
  const autoSchluessel = (u) => `${u.nachricht.name}|${u.nachricht.geaendert}`;

  /** Eine Übergabe aus dem Postfach übernehmen, wie der Knopf „Übernehmen“.
   *  Gibt {projektId, projekt, zahlen} zurück oder null (nichts zu tun). */
  async function automatischUebernehmen(id, u) {
    const name = u.nachricht.name;
    const { manifest, dateien } = inhaltZerlegen(await tresor.postfachOeffnen(name, u.kopplung.schluessel));
    const vorbereitet = [];
    for (let i = 0; i < dateien.length; i++) vorbereitet.push(await dateiVorbereiten(manifest.dateien[i].name, dateien[i]));
    const shas = vorbereitet.map((x) => x.sha256);
    const bh = offen.find((o) => o.id === id)?.daten;
    if (!bh) return null;
    const v = vorschauBauen(bh, manifest, shas);
    // Älter als das schon Übernommene oder genau diese schon übernommen:
    // nichts zu tun, die Datei ist überholt.
    if (v.veraltet || v.schonUebernommen) {
      await tresor.postfachEntfernen(name);
      return null;
    }
    const idx = abzulegendeDateien(bh, manifest, shas);
    const metas = idx.length ? await belegeAblegen(id, idx.map((i) => vorbereitet[i])) : [];
    let zahlen;
    await aendern(id, (alt) => {
      const r = mitDateienUebernehmen(alt, manifest, idx, metas, new Date().toISOString(), appVersion);
      zahlen = r.zahlen;
      return r.bh;
    });
    // Erst NACH dem Speichern aus dem Postfach nehmen. Klappt das Löschen
    // nicht, gilt sie beim nächsten Blick als „schon übernommen“.
    await tresor.postfachEntfernen(name).catch(() => {});
    return { projektId: manifest.projekt.id, projekt: manifest.projekt.name, zahlen };
  }

  // Hinweise „Von Antrag 3000 übernommen“ in der Übersicht – nur für diese
  // Sitzung (was zu buchen ist, steht dauerhaft unter „Übergaben“).
  // Mehrere Übernahmen desselben Projekts werden zusammengezählt.
  let autoMeldungen = $state.raw([]); // [{bh, projektId, projekt, neu, geaendert, geloescht}]
  function autoMelden(bhId, r) {
    const z = r.zahlen;
    if (!z.neu && !z.geaendert && !z.geloescht) return;
    const alt = autoMeldungen.find((m) => m.bh === bhId && m.projektId === r.projektId);
    autoMeldungen = [
      ...autoMeldungen.filter((m) => m !== alt),
      { bh: bhId, projektId: r.projektId, projekt: r.projekt, neu: (alt?.neu ?? 0) + z.neu, geaendert: (alt?.geaendert ?? 0) + z.geaendert, geloescht: (alt?.geloescht ?? 0) + z.geloescht },
    ];
  }
  const meineAutoMeldungen = $derived(autoMeldungen.filter((m) => m.bh === aktiv?.id));
  const autoText = (m) =>
    [m.neu && `${m.neu} neu`, m.geaendert && `${m.geaendert} geändert`, m.geloescht && `${m.geloescht} gelöscht`].filter(Boolean).join(", ");

  const aktivIdJetzt = $derived(phase === "offen" ? (aktiv?.id ?? null) : null);
  // Auch beim Wechsel auf „Übersicht“ oder „Übergaben“ nachsehen – nicht nur,
  // wenn das Fenster wieder nach vorn kommt (darauf allein ist kein Verlass).
  $effect(() => {
    if (!aktivIdJetzt || (seite !== "uebersicht" && seite !== "uebergaben")) return;
    untrack(() => postfachPruefen());
    // Solange eine dieser Seiten offen ist, alle 20 s nachsehen (nur ein
    // Blick in einen lokalen Ordner – kein Netz).
    const uhr = setInterval(() => postfachPruefen(), 20000);
    return () => clearInterval(uhr);
  });
  $effect(() => {
    if (aktivIdJetzt) untrack(() => postfachPruefen());
  });
  let postfachZahl = $derived(postfach.id === aktiv?.id ? postfach.uebergaben.length : 0);

  // Escape in Dialog-Fenstern regelt dialog.js (use:alsDialog) – auch, dass es
  // nicht schließt, solange etwas läuft. Hier nur noch das Menü.
  function taste(e) {
    if (e.key !== "Escape" || e.defaultPrevented || dialog) return;
    menueOffen = false;
  }

  // Bereiche der Seitenleiste. Was noch nicht gebaut ist, bleibt grau.
  // „Umsatzsteuer“ gibt es nur, wenn man Umsatzsteuer ausweist.
  const NAV = $derived([
    { id: "uebersicht", titel: "Übersicht", da: true },
    { id: "buchungen", titel: "Buchungen", da: true }, { id: "bank", titel: "Bank", da: true }, { id: "rechnungen", titel: "Rechnungen", da: true },
    { id: "projekte", titel: "Projekte & Förderungen", da: true }, { id: "uebergaben", titel: "Übergaben", da: true },
    // Kleinunternehmer:innen nur, wenn sie Leistungen aus dem Ausland (§ 13b) gebucht haben.
    ...(aktiv && (aktiv.daten.ust?.art === "regel" || hat13b(aktiv.daten)) ? [{ id: "ust", titel: "Umsatzsteuer", da: true }] : []),
    { id: "euer", titel: "EÜR", da: true },
    ...(aktiv && mitPauschalen(aktiv.daten) ? [{ id: "personen", titel: "Personen", da: true }] : []),
    { titel: "Auswertungen" }, { titel: "KSK" }, { id: "archiv", titel: "Archiv", da: true },
  ]);
</script>

<!-- Eine Datei, die NEBEN der Ablage-Fläche losgelassen wird, würde das
     Fenster sonst durch die Datei ersetzen – mit allem Ungespeicherten. -->
<svelte:window onkeydown={taste} onfocus={postfachPruefen} ondragover={(e) => e.preventDefault()} ondrop={(e) => e.preventDefault()} />

{#if phase === "laden"}
  <div class="mitte">Einen Moment …</div>
{:else if phase !== "offen"}
  <div class="mitte">
    <form class="karte" onsubmit={phase === "einrichten" ? einrichten : entsperren}>
      <div class="logo"><img class="marke" src={zeichen} alt="" />Papierkram 3000</div>
      {#if phase === "einrichten"}
        <h1>Willkommen!</h1>
        {#if neuAufgesetzt}
          <div class="erfolg">Neu aufgesetzt. Lies jetzt dein neuestes Archiv ein (Link unten) – oder lege eine neue Buchhaltung an.</div>
        {/if}
        <div class="hinweis">Deine Buchhaltung wird mit deinem Passwort verschlüsselt und bleibt auf diesem Computer. <b>Vergisst du das Passwort, kann sie niemand wiederherstellen.</b> Deine Sicherung ist später das Archiv (ohne Passwort lesbar).</div>
        <div class="feld"><label for="n">Name der Buchhaltung</label><input id="n" bind:value={name} placeholder="z. B. Meine Selbständigkeit" /></div>
        <div class="feld"><span class="titel">Wer bucht hier?</span></div>
        <RechtsformWahl bind:wert={rechtsform} />
        <div class="feld"><label for="p1">Passwort (mind. 8 Zeichen)</label><input id="p1" type="password" bind:value={pw} /></div>
        <div class="feld"><label for="p2">Passwort wiederholen</label><input id="p2" type="password" bind:value={pw2} /></div>
      {:else}
        <h1>Entsperren</h1>
        <div class="feld"><label for="p">Passwort</label><input id="p" type="password" bind:value={pw} /></div>
      {/if}
      {#if fehler}<div class="fehler">{fehler}</div>{/if}
      <button class="knopf" disabled={arbeitet}>{arbeitet ? "Bitte warten …" : phase === "einrichten" ? "Buchhaltung anlegen" : "Entsperren"}</button>
      {#if phase === "einrichten"}
        <button type="button" class="link-knopf" class:betont={neuAufgesetzt} onclick={() => { fehler = ""; einlesenStart = true; }}>Neuer Computer oder Passwort vergessen? Buchhaltung aus einem Archiv einlesen →</button>
      {:else}
        <button type="button" class="link-knopf" onclick={async () => { fehler = ""; await idsLaden(); vergessenStart = true; }}>Passwort vergessen?</button>
      {/if}
    </form>
  </div>
  {#if einlesenStart}
    <ArchivEinlesen modus="erst" {appVersion} aendern={aendern}
      fertig={(o) => { einlesenStart = false; los(async () => [o]); }}
      abbrechen={() => (einlesenStart = false)} />
  {/if}
  {#if vergessenStart}
    <NeuAufsetzen modus="alle" anzahl={alleIds.length} fertig={allesNeu} abbrechen={() => (vergessenStart = false)} />
  {/if}
{:else}
  <div class="rahmen">
    <aside class="leiste">
      <div class="logo"><img class="marke" src={zeichen} alt="" /><div>Papierkram 3000<small>Buchhaltung</small></div></div>

      <div class="umschalter-box">
        <button class="umschalter" aria-expanded={menueOffen} onclick={() => (menueOffen = !menueOffen)}>
          <span class="art">Buchhaltung</span>
          <b>{aktiv?.daten.name}</b>
          <small>{kurzbeschreibung(aktiv.daten)}</small>
          <span class="pfeil">{menueOffen ? "▴" : "▾"}</span>
        </button>
        {#if menueOffen}
          <div class="menue">
            {#each andere as o}
              <button onclick={() => waehlen(o.id)}><b>{o.daten.name}</b><small>{kurzbeschreibung(o.daten)}</small></button>
            {/each}
            {#if gesperrt > 0}
              <button onclick={() => { menueOffen = false; dialog = "oeffnen"; }}>🔒 {gesperrt === 1 ? "1 weitere öffnen …" : `${gesperrt} weitere öffnen …`}</button>
            {/if}
            <button class="plus" onclick={() => { menueOffen = false; dialog = "neu"; }}>+ Neue Buchhaltung</button>
          </div>
        {/if}
      </div>

      <nav>
        {#each NAV as n}
          {#if n.da}<button class:an={seite === n.id} onclick={() => { seite = n.id; ustStart = null; }}>{n.titel}{#if n.id === "uebergaben" && postfachZahl}<span class="zaehler" aria-label="{postfachZahl} neu">{postfachZahl}</span>{/if}</button>
          {:else}<span title="Kommt in einer späteren Etappe">{n.titel}</span>{/if}
        {/each}
      </nav>
      <div class="unten">
        <!-- Archiv-Erinnerung immer sichtbar (Spezifikation: Rahmen A). -->
        {#if archiv?.text}
          <button class="archivstatus" class:faellig={archiv.faellig} onclick={() => (seite = "archiv")}>
            {archiv.faellig ? "⚠" : "✓"} {archiv.text}{#if archiv.faellig}<b>Jetzt archivieren →</b>{/if}
          </button>
        {/if}
        <button class="nav-knopf" class:an={seite === "einstellungen"} onclick={() => (seite = "einstellungen")}>⚙ Einstellungen</button>
        <button class="sperr" onclick={sperren}>🔒 Sperren</button>
      </div>
    </aside>

    <main>
      {#if seite === "einstellungen"}
        {#key aktiv.id}<Einstellungen bh={aktiv.daten} {appVersion} aendern={(fn) => aendern(aktiv.id, fn)} />{/key}
      {:else if seite === "buchungen"}
        {#key aktiv.id}<Buchungen bh={aktiv.daten} kette={ketten[aktiv.id]} {appVersion}
          aendern={(fn) => aendern(aktiv.id, fn)}
          belegeAblegen={(dateien) => belegeAblegen(aktiv.id, dateien)}
          belegLesen={(b) => tresor.belegLesen(aktiv.id, b.id, aktiv.daten.beleg_schluessel)} />{/key}
      {:else if seite === "bank"}
        {#key aktiv.id}<Bank bh={aktiv.daten} {appVersion} aendern={(fn) => aendern(aktiv.id, fn)} />{/key}
      {:else if seite === "uebergaben"}
        {#key aktiv.id}<Uebergaben bh={aktiv.daten} {appVersion} aendern={(fn) => aendern(aktiv.id, fn)}
          belegeAblegen={(dateien) => belegeAblegen(aktiv.id, dateien)}
          postfach={postfach.id === aktiv.id ? postfach : null} {postfachPruefen} />{/key}
      {:else if seite === "projekte"}
        {#key aktiv.id}<Projekte bh={aktiv.daten} zuUebergaben={() => (seite = "uebergaben")} />{/key}
      {:else if seite === "ust"}
        {#key aktiv.id + (ustStart ?? "")}<Umsatzsteuer bh={aktiv.daten} {appVersion} start={ustStart}
          aendern={(fn) => aendern(aktiv.id, fn)} zuEinstellungen={() => (seite = "einstellungen")} />{/key}
      {:else if seite === "rechnungen"}
        {#key aktiv.id}<Rechnungen bh={aktiv.daten} {appVersion} aendern={(fn) => aendern(aktiv.id, fn)}
          fertigstellen={(rid) => rechnungFertigstellen(aktiv.id, rid)} stornieren={(rid, opts) => rechnungStornieren(aktiv.id, rid, opts)} pdfErzeugen={tresor.pdfErzeugen}
          belegLesen={(b) => tresor.belegLesen(aktiv.id, b.id, aktiv.daten.beleg_schluessel)}
          zuEinstellungen={() => (seite = "einstellungen")} />{/key}
      {:else if seite === "euer"}
        {#key aktiv.id}<Euer bh={aktiv.daten} {appVersion} aendern={(fn) => aendern(aktiv.id, fn)}
          zuBuchungen={() => (seite = "buchungen")} />{/key}
      {:else if seite === "personen"}
        {#key aktiv.id}<Personen bh={aktiv.daten} {appVersion} aendern={(fn) => aendern(aktiv.id, fn)}
          belegeAblegen={(dateien) => belegeAblegen(aktiv.id, dateien)}
          belegLesen={(b) => tresor.belegLesen(aktiv.id, b.id, aktiv.daten.beleg_schluessel)}
          zuBuchungen={() => (seite = "buchungen")} />{/key}
      {:else if seite === "archiv"}
        {#key aktiv.id}<Archiv bh={aktiv.daten} {appVersion} einlesen={() => (dialog = "einlesen")}
          aendern={(fn) => aendern(aktiv.id, fn)}
          belegLesen={(b) => tresor.belegLesen(aktiv.id, b.id, aktiv.daten.beleg_schluessel)} />{/key}
      {:else}
        <h1>Übersicht</h1>
        <p class="leise">{aktiv.daten.name} · {kurzbeschreibung(aktiv.daten)}</p>
        {#if ketten[aktiv.id] && !ketten[aktiv.id].ok}
          <div class="fehler"><b>Achtung, die Prüfung der Buchungen hat einen Fehler gefunden:</b> {ketten[aktiv.id].grund}</div>
        {/if}
        <section class="aufgaben">
          <h2>Was ist zu tun?</h2>
          {#if aktiv.daten.einlesen_offen}
            <div class="aufgabe">
              <span>⚠ <b>Einlesen nicht fertig:</b> Die Buchungen sind da, aber noch nicht alle Belege. Wähle das Archiv noch einmal, dann werden die fehlenden ergänzt.</span>
              <button class="knopf-2" onclick={() => (dialog = "einlesen")}>Fortsetzen</button>
            </div>
          {/if}
          {#each meineAutoMeldungen as m (m.projektId)}
            <div class="aufgabe">
              <span>📥 <b>Von Antrag 3000 übernommen:</b> „{m.projekt}“ – {autoText(m)}. Gebucht wird erst, wenn du bestätigst.</span>
              <span class="zwei-knoepfe">
                <button class="knopf-2" onclick={() => (seite = "uebergaben")}>Zu buchen</button>
                <button class="knopf-2" aria-label="Hinweis ausblenden" title="Hinweis ausblenden" onclick={() => (autoMeldungen = autoMeldungen.filter((x) => x !== m))}>✕</button>
              </span>
            </div>
          {/each}
          {#each rechnungAufgaben as { r, stand } (r.id)}
            <div class="aufgabe">
              <span>⏰ <b>Rechnung {r.nummer}</b> an {r.empfaenger?.name || "–"} ist seit {stand.ueberfaellig === 1 ? "1 Tag" : `${stand.ueberfaellig} Tagen`} überfällig – offen {euro(stand.offen)}.</span>
              <button class="knopf-2" onclick={() => (seite = "rechnungen")}>Ansehen</button>
            </div>
          {/each}
          {#each kuAufgaben as text}
            <div class="aufgabe">
              <span>⚠ <b>Kleinunternehmer:in:</b> {text}</span>
              <button class="knopf-2" onclick={() => (seite = "einstellungen")}>Einstellungen</button>
            </div>
          {/each}
          {#each vereinAufgaben as a (a.text)}
            <div class="aufgabe">
              <span>⚠ <b>Verein:</b> {a.text}</span>
              <button class="knopf-2" onclick={() => (seite = a.seite)}>{a.knopf}</button>
            </div>
          {/each}
          {#each ustAufgaben as a (a.zr.id)}
            <div class="aufgabe">
              <span>{a.art === "faellig" ? "🧾" : "⚠"} <b>Umsatzsteuer {a.zr.titel}:</b> {ustText(a)}</span>
              <button class="knopf-2" onclick={() => zurUst(a.zr.id)}>{a.art === "neu_melden" ? "Ansehen" : "Melden"}</button>
            </div>
          {/each}
          {#if postfachZahl}
            <div class="aufgabe">
              <span>📥 <b>{postfachZahl === 1 ? "Eine neue Übergabe" : `${postfachZahl} neue Übergaben`} von Antrag 3000</b> liegt bereit.</span>
              <button class="knopf-2" onclick={() => (seite = "uebergaben")}>Ansehen</button>
            </div>
          {/if}
          {#if archiv?.faellig}
            <div class="aufgabe">
              <span>💾 <b>Archiv:</b> {archiv.text} – es schützt deine Bücher, falls du das Passwort vergisst.</span>
              <button class="knopf-2" onclick={() => (seite = "archiv")}>Archivieren</button>
            </div>
          {/if}
          {#if offenePunkte.length}
            {#each offenePunkte as punkt}
              <div class="aufgabe">
                <span>{punkt} fehlt noch</span>
                <button class="knopf-2" onclick={() => (seite = "einstellungen")}>Ergänzen</button>
              </div>
            {/each}
            <p class="leise klein">Diese Angaben brauchst du für Rechnungen und das Finanzamt. Du kannst sie jederzeit nachtragen.</p>
          {:else if !archiv?.faellig && !aktiv.daten.einlesen_offen && !postfachZahl && !meineAutoMeldungen.length && !ustAufgaben.length && !kuAufgaben.length && !rechnungAufgaben.length && !vereinAufgaben.length}
            <p>✓ Alles erledigt.</p>
          {/if}
        </section>
        {#if ku}
          {@const anteil = Math.min(100, Math.max(0, (ku.umsatz_cent / ku.grenze_cent) * 100))}
          {@const rest25 = 2_500_000 - ku.umsatz_cent}
          <section class="aufgaben zahlen">
            <h2>Kleinunternehmer-Grenze {jahr}</h2>
            <div class="balken" class:voll={ku.stufe === "ueberschritten"} class:nahe={ku.stufe === "nahe"} role="meter"
              aria-valuemin="0" aria-valuemax={ku.grenze_cent / 100} aria-valuenow={ku.umsatz_cent / 100}
              aria-label="Umsatz {jahr}: {euro(ku.umsatz_cent)} von {euro(ku.grenze_cent)}">
              <div class="fuellung" style="width:{anteil}%"></div>
              {#if !ku.gruendungsjahr}<div class="marke25" style="left:25%"><span>25.000 €</span></div>{/if}
            </div>
            <p class="klein">Umsatz {jahr}: <b>{euro(ku.umsatz_cent)}</b> von {euro(ku.grenze_cent)}{ku.gruendungsjahr ? " (im ersten Jahr gilt 25.000 €)" : ""}.
              {#if ku.stufe === "ueberschritten"}Die Grenze ist überschritten – siehe oben.
              {:else if ku.gruendungsjahr}Noch {euro(ku.grenze_cent - ku.umsatz_cent)} bis zur Grenze.
              {:else if ku.naechstes_jahr === "ueber"}Über 25.000 €: Für {jahr} ändert das nichts, aber ab 1. Januar {jahr + 1} musst du Umsatzsteuer berechnen.
              {:else if ku.naechstes_jahr === "nahe"}Noch {euro(rest25)} bis 25.000 € – darüber musst du ab {jahr + 1} Umsatzsteuer berechnen.
              {:else}Bis 25.000 € bleibst du auch {jahr + 1} Kleinunternehmer:in.{/if}</p>
            <p class="klein leise">Gezählt werden Einnahmen für deine Arbeit. Förderungen, Preise, Stipendien und Spenden zählen nicht mit.</p>
          </section>
        {/if}
        {#if verein}
          <section class="aufgaben zahlen">
            <h2>Grenzen für gemeinnützige Vereine {jahr}</h2>
            {#if verein.grenzen}
              {@const g = verein.grenzen}
              {#each [
                { titel: "Wirtschaftlicher Geschäftsbetrieb", cent: verein.wgb_einnahmen_cent, grenze: g.wgb_cent, text: "Darüber fallen Körperschaft- und Gewerbesteuer an (§ 64 Abs. 3 AO). Gezählt werden Einnahmen aus Verkauf, Werbung usw. – ohne Zuschüsse, Geräteverkäufe und Steuererstattungen." },
                { titel: "Alle Einnahmen des Vereins", cent: verein.einnahmen_cent, grenze: g.mittel_cent, text: "Darüber muss der Verein sein Geld zeitnah verwenden – spätestens in den zwei Jahren nach dem Eingang (§ 55 Abs. 1 Nr. 5 AO)." },
              ] as z (z.titel)}
                {@const anteil = Math.min(100, Math.max(0, (z.cent / z.grenze) * 100))}
                <p class="klein balken-titel"><b>{z.titel}:</b> {euro(z.cent)} von {euro(z.grenze)}</p>
                <div class="balken schmal" class:voll={z.cent > z.grenze} class:nahe={z.cent <= z.grenze && anteil >= 80} role="meter"
                  aria-valuemin="0" aria-valuemax={z.grenze / 100} aria-valuenow={Math.max(0, z.cent) / 100}
                  aria-label="{z.titel} {jahr}: {euro(z.cent)} von {euro(z.grenze)}">
                  <div class="fuellung" style="width:{anteil}%"></div>
                </div>
                <p class="klein leise">{z.text}</p>
              {/each}
              {#if verein.ohne.anzahl}<p class="klein">⚠ {verein.ohne.anzahl === 1 ? "Eine Buchung" : `${verein.ohne.anzahl} Buchungen`} ohne Bereich {verein.ohne.anzahl === 1 ? "zählt" : "zählen"} beim wirtschaftlichen Geschäftsbetrieb noch nicht mit.</p>{/if}
            {:else}
              <p class="klein">Die Grenzen für {jahr} hat Papierkram noch nicht geprüft – darum hier keine Balken. Die Summen je Bereich stehen auf der Seite „EÜR“.</p>
            {/if}
          </section>
        {/if}
        <section class="aufgaben zahlen">
          <h2>{jahr} bisher</h2>
          <div class="zahlenreihe">
            <div><small>Einnahmen</small><b>{euro(jahresSumme.einnahmen)}</b></div>
            <div><small>Ausgaben</small><b>{euro(jahresSumme.ausgaben)}</b></div>
            <div><small>Ergebnis</small><b>{euro(jahresSumme.ergebnis)}</b></div>
          </div>
          <button class="knopf-2" onclick={() => (seite = "buchungen")}>Zu den Buchungen ({jahresSumme.anzahl})</button>
        </section>
      {/if}
    </main>
  </div>

  {#if dialog === "neu"}
    <NeueBuchhaltung {aktiv} {appVersion} fertig={neuAngelegt} abbrechen={() => (dialog = null)} />
  {:else if dialog === "einlesen"}
    <ArchivEinlesen modus="dazu" {offen} {aktiv} {appVersion} {aendern} fertig={eingelesen} abbrechen={() => (dialog = null)} />
  {:else if dialog === "oeffnen"}
    <GesperrteOeffnen anzahl={gesperrt} fertig={geoeffnet} abbrechen={() => (dialog = null)} vergessen={() => (dialog = "vergessen")} />
  {:else if dialog === "vergessen"}
    <NeuAufsetzen modus="gesperrte" {gesperrteIds} anzahl={gesperrt} offeneNamen={offen.map((o) => o.daten.name)} fertig={gesperrteNeu} abbrechen={() => (dialog = null)} />
  {/if}
{/if}

<style>
  .mitte{min-height:100vh;display:grid;place-items:center;padding:20px}
  .karte{background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius-gross);padding:24px;width:100%;max-width:460px;box-shadow:var(--schatten-2)}
  h1{font-size:var(--fs-xl);margin:6px 0 14px}
  .logo{display:flex;align-items:center;gap:8px;font-weight:700}
  .logo small{display:block;font-weight:400;color:var(--n-muted);font-size:var(--fs-xs)}
  .marke{width:28px;height:28px;flex:none}
  .rahmen{display:flex;min-height:100vh}
  .leiste{width:236px;flex:none;position:sticky;top:0;height:100vh;overflow-y:auto;background:#fff;border-right:1px solid var(--n-rand);padding:12px 10px;display:flex;flex-direction:column;gap:12px}
  .umschalter-box{position:relative}
  .umschalter{position:relative;display:block;width:100%;text-align:left;background:var(--marke-violett-tint);border:1px solid var(--n-rand);border-radius:var(--radius);padding:8px 26px 8px 10px;font:inherit;color:var(--n-text);cursor:pointer}
  .umschalter .art{display:block;font-size:var(--fs-xs);color:var(--marke-violett-dunkel);text-transform:uppercase;font-weight:600}
  .umschalter b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .umschalter small,.menue small{display:block;color:var(--n-muted);font-size:var(--fs-xs)}
  .pfeil{position:absolute;right:9px;top:50%;transform:translateY(-50%);color:var(--marke-violett-dunkel)}
  .menue{position:absolute;left:0;right:0;top:calc(100% + 4px);background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius);box-shadow:var(--schatten-2);padding:4px;z-index:5}
  .menue button{display:block;width:100%;text-align:left;background:none;border:0;border-radius:var(--radius);padding:8px 10px;font:inherit;color:var(--n-text);cursor:pointer}
  .menue button:hover{background:var(--n-flaeche-2)}
  .menue .plus{color:var(--marke-violett-dunkel);font-weight:600;border-top:1px solid var(--n-rand);border-radius:0 0 var(--radius) var(--radius)}
  nav{display:flex;flex-direction:column;gap:2px}
  nav span,nav button,.nav-knopf{display:block;text-align:left;padding:8px 10px;border-radius:var(--radius);color:var(--n-leise);background:none;border:0;font:inherit}
  nav button,.nav-knopf{color:var(--n-text-2);cursor:pointer}
  nav button:hover,.nav-knopf:hover{background:var(--n-flaeche-2)}
  .zaehler{display:inline-block;margin-left:6px;min-width:18px;padding:0 5px;border-radius:999px;background:var(--marke-violett-knopf);color:#fff;font-size:var(--fs-xs);font-weight:600;text-align:center;line-height:18px}
  nav button.an,.nav-knopf.an{background:var(--marke-violett-tint);color:var(--marke-violett-dunkel);font-weight:600}
  .unten{margin-top:auto;display:flex;flex-direction:column;gap:6px}
  .link-knopf{display:block;width:100%;margin-top:12px;background:none;border:0;font:inherit;font-size:var(--fs-sm);color:var(--marke-violett-dunkel);cursor:pointer;text-decoration:underline}
  .erfolg{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text);border-radius:var(--radius);padding:10px 12px;font-size:var(--fs-sm);margin-bottom:12px;line-height:1.45}
  .link-knopf.betont{font-weight:700;font-size:var(--fs-md, 1rem)}
  .archivstatus{display:block;width:100%;text-align:left;font:inherit;font-size:var(--fs-xs);line-height:1.4;border-radius:var(--radius);padding:8px;cursor:pointer;background:var(--n-flaeche-2);border:1px solid var(--n-rand);color:var(--n-text-2)}
  .archivstatus.faellig{background:var(--sig-warnung-bg);border-color:var(--sig-warnung-rand);color:var(--sig-warnung-text)}
  .archivstatus b{display:block}
  .sperr{background:none;border:1px solid var(--n-rand);border-radius:var(--radius);padding:8px;cursor:pointer;font:inherit;color:var(--n-text-2)}
  main{flex:1;padding:24px 28px;min-width:0}
  .aufgaben{background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius-gross);padding:16px 18px;max-width:680px}
  .aufgaben h2{font-size:var(--fs-lg);margin:0 0 10px}
  .aufgabe{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 0;border-bottom:1px solid var(--n-rand)}
  .aufgabe .knopf-2{padding:5px 12px}
  .zwei-knoepfe{display:flex;gap:6px;flex-shrink:0}
  .klein{font-size:var(--fs-sm)}
  .zahlen{margin-top:14px}
  .balken{position:relative;height:14px;background:var(--n-flaeche-2);border:1px solid var(--n-rand);border-radius:7px;margin:10px 0 22px}
  .fuellung{height:100%;background:var(--marke-violett);border-radius:7px}
  .balken.nahe .fuellung{background:var(--sig-warnung)}
  .balken.schmal{margin:4px 0 6px}
  .balken-titel{margin:12px 0 0}
  .balken.voll .fuellung{background:var(--sig-gefahr)}
  .marke25{position:absolute;top:-4px;bottom:-4px;width:2px;background:var(--n-text-2)}
  .marke25 span{position:absolute;top:20px;left:-28px;font-size:var(--fs-xs);color:var(--n-text-2);white-space:nowrap}
  .zahlenreihe{display:flex;gap:24px;margin-bottom:12px}
  .zahlenreihe small{display:block;color:var(--n-muted);font-size:var(--fs-xs)}
  .zahlenreihe b{font-size:var(--fs-lg);font-variant-numeric:tabular-nums}
</style>
