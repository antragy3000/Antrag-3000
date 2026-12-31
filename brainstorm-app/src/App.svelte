<script>
  // Brainstorm 3000 – Rahmen des Programms.
  // Ablauf: laden -> sperre (Sperrbildschirm) -> offen (Übersicht oder Projekt)
  // Organisationen ohne Passwort öffnen sich beim Start von selbst; den
  // Sperrbildschirm gibt es nur, wenn keine davon da ist.
  import { tick, untrack } from "svelte";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import zeichen from "../../branding/icons/brainstorm-3000/icon.svg";
  import * as tresor from "./lib/tresor.js";
  import * as bs from "./lib/brainstorm.js";
  import { OffeneTafeln } from "./lib/offeneTafeln.js";
  import { Bildlager } from "./lib/bildlager.js";
  import { orgListe, dazunehmen, nameUebernehmen } from "./lib/organisationen.js";
  // Geteilt mit Dispo 3000. Der Speicher des App-Fensters gehört jedem Programm
  // für sich, die Namen der beiden Programme vermischen sich also nicht.
  import * as sperrname from "../../dispo-app/src/lib/sperrname.js";
  import OrgOeffnen from "../../dispo-app/src/lib/OrgOeffnen.svelte";
  import Sperrbildschirm from "./lib/Sperrbildschirm.svelte";
  import NeuAufsetzen from "./lib/NeuAufsetzen.svelte";
  import OrgAuswahl from "./lib/OrgAuswahl.svelte";
  import OrgNeu from "./lib/OrgNeu.svelte";
  import OrgPasswort from "./lib/OrgPasswort.svelte";
  import OrgBearbeiten from "./lib/OrgBearbeiten.svelte";
  import BlattFenster from "./lib/BlattFenster.svelte";
  import ProjektFenster from "./lib/ProjektFenster.svelte";
  import SeiteSicherung from "./lib/SeiteSicherung.svelte";
  import SeiteVerbindungen from "./lib/SeiteVerbindungen.svelte";
  import SicherungEinlesen from "./lib/SicherungEinlesen.svelte";
  import SeiteProjekte from "./lib/SeiteProjekte.svelte";
  import SeiteProjekt from "./lib/SeiteProjekt.svelte";
  import Symbol from "./lib/Symbol.svelte";
  import TeilenFenster from "./lib/TeilenFenster.svelte";
  import UpdateFenster from "./lib/UpdateFenster.svelte";
  import { version } from "../package.json";
  import { Channel, invoke } from "@tauri-apps/api/core";
  import { Live, LIVE_FREIGESCHALTET, LiveHerkunft } from "./lib/live.js";
  import * as dk from "./lib/dispoKopplung.js";
  import * as dl from "./lib/dispoLeute.js";
  import * as tm from "./lib/team.js";
  import * as gt from "./lib/geteilt.js";
  import * as ge from "./lib/geraete.js";
  import * as gg from "./lib/gastgeber.js";
  import GastFenster from "./lib/GastFenster.svelte";

  const speicher = (() => {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  })();

  // Welche Organisation zuletzt offen war (nur die Zufalls-Kennung), damit der
  // Sperrbildschirm sie gleich vorauswählt.
  const ZULETZT = "brainstorm.zuletzt";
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

  let phase = $state("laden"); // laden | sperre | offen
  let startFehler = $state("");
  let alleIds = $state([]); // alle Organisationen auf diesem Computer, auch gesperrte
  let gemerkt = $state({}); // gemerkte Namen dazu
  let organisationen = $state.raw([]); // die offenen: [{id, daten, schutz}]
  let aktivId = $state(null);
  let seite = $state("projekte"); // projekte | sicherung | verbindungen
  let projektId = $state(null); // null = Übersicht
  let blattId = $state(null); // null = erstes Blatt
  let aktiv = $derived(organisationen.find((o) => o.id === aktivId) ?? organisationen[0] ?? null);
  let projekt = $derived(aktiv?.daten.projekte.find((p) => p.id === projektId) ?? null);
  let orgEintraege = $derived(orgListe(organisationen, alleIds, gemerkt, aktiv?.id ?? null));
  let merkenMoeglich = $state(false);
  // Offenes Fenster: null | "neuAufsetzen" | "orgNeu" | "orgBearbeiten" | "orgPasswort" |
  // "projektNeu" | "projektBearbeiten" | "blattNeu" | "teilen" | "update" | {blatt} | {oeffnen: eintrag} | {vergessen: eintrag} | {einlesen: pfad}
  let fenster = $state(null);
  const zu = () => (fenster = null);
  let hauptbereich = $state(null);

  async function geraetLaden() {
    alleIds = await tresor.liste();
    gemerkt = sperrname.lesen(speicher);
  }

  // Beim Start und nach „Sperren“: öffnen, was kein Passwort hat.
  async function anfangen() {
    await geraetLaden();
    const offen = alleIds.length ? await tresor.ohnePasswortOeffnen() : [];
    if (!offen.length) return void (phase = "sperre");
    offeneSetzen(offen);
    phase = "offen";
    const zuletzt = offen.find((o) => o.id === zuletztLesen());
    await orgWechseln((zuletzt ?? orgListe(offen, [], {}, null)[0]).id);
  }
  (async () => {
    try {
      merkenMoeglich = await tresor.merkenMoeglich();
      await anfangen();
    } catch (e) {
      startFehler = e?.message ?? String(e);
    }
  })();

  async function fokusInhalt() {
    await tick();
    if (!document.querySelector(".schleier")) hauptbereich?.querySelector("h1")?.focus();
  }

  function offeneSetzen(neu) {
    bilderAufraeumen(neu.filter((o) => !organisationen.some((a) => a.id === o.id)));
    organisationen = neu;
    sperrname.merken(speicher, neu);
    gemerkt = sperrname.lesen(speicher);
  }

  async function orgWechseln(id) {
    aktivId = id;
    projektId = null;
    seite = "projekte";
    zuletztMerken(id);
    await fokusInhalt();
  }

  // Vom Sperrbildschirm: geöffnet sind `offen`, gewählt war `id`.
  async function angemeldet(offen, id) {
    const ids = await tresor.liste();
    offeneSetzen(offen);
    phase = "offen";
    alleIds = ids;
    await orgWechseln(id);
  }

  async function sperren() {
    if (!(await allesGespeichert())) return; // offen bleiben, der Hinweis steht unten
    await warteschlange; // erst laufendes Speichern abschließen
    tafeln.vergessen();
    bildlager.vergessen();
    await tresor.sperren();
    organisationen = [];
    aktivId = projektId = fenster = null;
    phase = "laden";
    await anfangen();
  }

  /**
   * Die offene Organisation ändern und speichern. `fn(alteDaten)` liefert die
   * neuen Daten. WARUM eine Warteschlange (wie in Dispo 3000): Alle Änderungen
   * laufen nacheinander, jede baut auf dem zuletzt GESPEICHERTEN Stand auf.
   * Angezeigt wird der neue Stand erst, wenn das Speichern geklappt hat.
   */
  let warteschlange = Promise.resolve();
  function aendern(id, fn) {
    const auftrag = warteschlange.then(async () => {
      const alt = organisationen.find((o) => o.id === id);
      if (!alt) throw new Error("Diese Organisation ist nicht mehr geöffnet.");
      const daten = fn(alt.daten);
      try {
        await tresor.speichern(id, daten);
      } catch (e) {
        throw new Error(`Speichern fehlgeschlagen: ${e?.message ?? e}`);
      }
      organisationen = organisationen.map((o) => (o.id === id ? { ...o, daten } : o));
    });
    warteschlange = auftrag.catch(() => {});
    return auftrag;
  }

  // ---- Tafeln speichern sich von selbst ----
  let speicherFehler = $state("");
  const tafeln = new OffeneTafeln(
    (ort, stand) => aendern(ort.org, (d) => bs.blattAendern(d, ort.projekt, ort.blatt, stand, jetzt())),
    (f) => (speicherFehler = f),
  );
  const tafelHolen = (b) => tafeln.hole({ org: aktiv.id, projekt: projekt.id, blatt: b.id }, b.inhalt, b.art);

  // ---- Personen und Räume aus Dispo 3000 (B6b) ----
  // Solange gekoppelt, legt Dispo nach jedem Speichern eine aktuelle Liste in
  // unser Postfach. Wir sehen alle paar Sekunden nach und spielen sie in alle
  // Projekte ein (Nutzer 21.12.2026: „wird automatisch synchronisiert“).
  // Gespeichert wird über die offenen Blätter wie bei jeder anderen Änderung.
  const dispoStand = new Map(); // org -> {seit, liste}
  let dispoAbgleich = $state({}); // org -> {zeit, personen, raeume, fehler}
  const dispoLaeuft = new Set();
  function dispoEinspielen(orgId) {
    const o = organisationen.find((x) => x.id === orgId);
    const liste = dispoStand.get(orgId)?.liste;
    if (!o || !liste || !dk.kopplungVon(o.daten)) return;
    dl.inProjekte(o.daten.projekte, liste, (p) => tafeln.hole({ org: orgId, projekt: p.id, blatt: bs.LEUTE }, p.leute?.inhalt, bs.LEUTE).doc);
  }
  async function dispoNachsehen(orgId) {
    const k = dk.kopplungVon(organisationen.find((x) => x.id === orgId)?.daten);
    if (!k || dispoLaeuft.has(orgId)) return;
    dispoLaeuft.add(orgId);
    try {
      const alt = dispoStand.get(orgId);
      const r = await invoke("dispo_leute_lesen", { kopplungId: k.kopplung_id, schluessel: k.schluessel, seit: alt?.kopplung === k.kopplung_id ? alt.seit : 0 });
      if (r) {
        const liste = dl.listePruefen(r.manifest, k.kopplung_id);
        dispoStand.set(orgId, { seit: r.geaendert, liste, kopplung: k.kopplung_id });
        dispoEinspielen(orgId);
        dispoAbgleich[orgId] = { zeit: new Date().toISOString(), personen: liste.personen.length, raeume: liste.raeume.length, fehler: "" };
      } else if (dispoAbgleich[orgId]?.fehler) dispoAbgleich[orgId] = { ...dispoAbgleich[orgId], fehler: "" };
    } catch (e) {
      dispoAbgleich[orgId] = { ...(dispoAbgleich[orgId] ?? {}), fehler: e?.message ?? String(e) };
    } finally {
      dispoLaeuft.delete(orgId);
    }
  }

  // ---- Schlägt Dispo vor, Brainstorm ins Team zu holen? (B7c) ----
  // Nur ein Blick in unser Postfach auf diesem Computer. Ins Netz geht erst
  // etwas nach dem Klick auf „Verbinden“ (Seite „Verbindungen“).
  let teamEingang = $state.raw({}); // org -> {vorschlag, fehler}
  let teamSpaeter = $state.raw(new Set()); // Vorschläge, bei denen „Später“ geklickt wurde
  const teamMarke = (v) => `${v.konto_kennung} ${v.erstellt_am}`;
  async function teamNachsehen(orgId) {
    const k = dk.kopplungVon(organisationen.find((x) => x.id === orgId)?.daten);
    let neu = { vorschlag: null, fehler: "" };
    if (k) {
      try {
        neu.vorschlag = await invoke("team_vorschlag_lesen", { kopplungId: k.kopplung_id, schluessel: k.schluessel });
        if (tm.vorschlagStand(organisationen.find((x) => x.id === orgId)?.daten, neu.vorschlag) === "erledigt") {
          neu.vorschlag = null;
          await invoke("team_vorschlag_entfernen", { kopplungId: k.kopplung_id }).catch(() => {});
        }
      } catch (e) {
        neu = { vorschlag: null, fehler: e?.message ?? String(e) };
      }
    }
    if (JSON.stringify(teamEingang[orgId]) !== JSON.stringify(neu)) teamEingang = { ...teamEingang, [orgId]: neu };
    if (tm.vonSelbst(organisationen.find((x) => x.id === orgId)?.daten, k, neu.vorschlag)) teamVonSelbst(orgId, k, neu.vorschlag);
  }
  // Beim Koppeln schon zugestimmt? Dann ohne zweite Frage verbinden. Ob es
  // wirklich darf, prüft team.js beim Speichern noch einmal.
  let teamVersuch = $state.raw({}); // org -> {laeuft, fehler, grund, um, marke}
  async function teamVonSelbst(orgId, kopplung, vorschlag) {
    const alt = teamVersuch[orgId], marke = teamMarke(vorschlag);
    // Klappt es nicht (offline), beim selben Vorschlag höchstens jede Minute noch einmal.
    if (alt?.laeuft || (alt?.fehler && alt.marke === marke && Date.now() - alt.um < 60_000)) return;
    teamVersuch = { ...teamVersuch, [orgId]: { laeuft: true, fehler: "" } };
    let fehler = "", grund = "";
    try {
      const lesen = () => organisationen.find((x) => x.id === orgId)?.daten;
      await tm.vonSelbstVerbinden({ vorschlag, kopplung, lesen, aufruf: invoke, speichern: (fn) => aendern(orgId, fn), jetzt: jetzt() });
    } catch (e) {
      fehler = e?.message ?? String(e);
      grund = e?.grund ?? "";
    }
    teamVersuch = { ...teamVersuch, [orgId]: { laeuft: false, fehler, grund, um: Date.now(), marke } };
  }
  // Hinweis außerhalb der Seite „Verbindungen“, damit man die Frage nicht suchen muss.
  let teamFrage = $derived.by(() => {
    const v = dk.DISPO_FREIGESCHALTET && aktiv && teamEingang[aktiv.id]?.vorschlag;
    if (!v || seite === "verbindungen" || teamSpaeter.has(teamMarke(v)) || teamVersuch[aktiv.id]?.laeuft) return null;
    if (tm.laeuftVonSelbst(aktiv.daten, dk.kopplungVon(aktiv.daten), v)) return null;
    // Eine Absage nur, wenn Brainstorm es von selbst versucht hat: Sonst weiß man davon.
    const stand = tm.vorschlagStand(aktiv.daten, v);
    return stand === "offen" || (stand === teamVersuch[aktiv.id]?.grund && teamVersuch[aktiv.id].marke === teamMarke(v)) ? { ...v, stand } : null;
  });

  let teamNeu = $derived(dk.DISPO_FREIGESCHALTET && aktiv?.daten.team_neu && seite !== "verbindungen" ? tm.teamVon(aktiv.daten) : null);

  // Ausweis fürs Team rechtzeitig erneuern (B7d-2): nach dem Öffnen und dann
  // jede Stunde nachsehen, ob es Zeit ist. Klappt es nicht (offline), eben beim
  // nächsten Mal; ist es überfällig, steht es auf der Seite „Verbindungen“.
  const ausweisLaeuft = new Set();
  async function ausweisNachsehen(orgId) {
    const daten = organisationen.find((x) => x.id === orgId)?.daten;
    if (!daten || ausweisLaeuft.has(orgId)) return;
    ausweisLaeuft.add(orgId);
    await tm.ausweisErneuern({ daten, aufruf: invoke, speichern: (fn) => aendern(orgId, fn) }).catch(() => {});
    ausweisLaeuft.delete(orgId);
  }
  $effect(() => {
    if (!dk.DISPO_FREIGESCHALTET || phase !== "offen") return;
    const alle = () => organisationen.forEach((o) => ausweisNachsehen(o.id));
    untrack(alle);
    const uhr = setInterval(alle, 60 * 60 * 1000);
    return () => clearInterval(uhr);
  });

  $effect(() => {
    if (!dk.DISPO_FREIGESCHALTET || phase !== "offen") return;
    const alle = () => organisationen.forEach((o) => (dispoNachsehen(o.id), teamNachsehen(o.id), schluesselNachsehen(o.id)));
    alle();
    const uhr = setInterval(alle, 5000);
    window.addEventListener("focus", alle);
    return () => (clearInterval(uhr), window.removeEventListener("focus", alle));
  });

  // ---- Geteilte Projekte abgleichen (B7d) ----
  // Alle paar Sekunden: Neues der anderen holen, Eigenes senden. Betroffen sind
  // nur Projekte, die jemand ausdrücklich geteilt hat (geteilt.js).
  const TEILEN = dk.DISPO_FREIGESCHALTET && gt.TEILEN_FREIGESCHALTET;
  const GAESTE = TEILEN && gg.GAST_FREIGESCHALTET;
  const teilenGesehen = new Map(); // org -> Set, siehe geteilt.js
  const teilenBilder = new Map(); // org -> Map, siehe geteilt.js
  const teilenDort = new Map(); // org -> Map, siehe geteilt.js
  const herkunft = new LiveHerkunft(); // was nur live kam, siehe live.js
  const teilenSchlange = new Map(); // org -> läuft gerade
  let teilenStand = $state.raw({}); // org -> {zeit, fehler, fehlen: [Kennung], projekte: {Kennung: Fehlertext}, bilder: {Kennung: noch unterwegs}}
  const teilenMittel = (orgId) => ({
    lesen: () => {
      const o = organisationen.find((x) => x.id === orgId);
      if (!o) throw new Error("Diese Organisation ist nicht mehr geöffnet.");
      return o.daten;
    },
    aufruf: invoke,
    speichern: (fn) => aendern(orgId, fn),
  });
  /** Teilen, Beenden und Abgleichen einer Organisation laufen nie gleichzeitig. */
  function teilenNacheinander(orgId, fn) {
    const auftrag = (teilenSchlange.get(orgId) ?? Promise.resolve()).then(fn);
    const ruhig = auftrag.catch(() => {}).then(() => teilenSchlange.get(orgId) === ruhig && teilenSchlange.delete(orgId));
    teilenSchlange.set(orgId, ruhig);
    return auftrag;
  }
  // Schlüssel fürs Teilen, den Dispo auf diesem Computer bereitlegt (geraete.js).
  // Dispo legt ihn bei jedem Start neu hin; das geht hier still durch.
  let schluesselPost = $state.raw({}); // org -> {post: ein ANDERER als der gespeicherte, fehler}
  const schluesselLaeuft = new Set();
  async function schluesselNachsehen(orgId) {
    const kopplung = dk.kopplungVon(organisationen.find((x) => x.id === orgId)?.daten);
    if (!TEILEN || schluesselLaeuft.has(orgId)) return;
    schluesselLaeuft.add(orgId);
    let neu = { post: null, fehler: "" };
    try {
      if (kopplung) {
        const r = await ge.postNachsehen({ ...teilenMittel(orgId), kopplung });
        neu.post = r.post;
        if (r.lage === "neu") teilenNacheinander(orgId, () => teilenRunde(orgId)); // gleich nachsehen, was das Team teilt
      }
    } catch (e) {
      neu = { post: null, fehler: e?.message ?? String(e) };
    }
    schluesselLaeuft.delete(orgId);
    if (JSON.stringify(schluesselPost[orgId]) !== JSON.stringify(neu)) schluesselPost = { ...schluesselPost, [orgId]: neu };
  }
  function gemerktesVon(orgId) {
    if (!teilenGesehen.has(orgId)) teilenGesehen.set(orgId, new Set());
    if (!teilenBilder.has(orgId)) teilenBilder.set(orgId, new Map());
    if (!teilenDort.has(orgId)) teilenDort.set(orgId, new Map());
    return { gesehen: teilenGesehen.get(orgId), bilderStand: teilenBilder.get(orgId), dort: teilenDort.get(orgId), herkunft };
  }
  const rundenMittel = (orgId) => ({ ...teilenMittel(orgId), ...gemerktesVon(orgId), org: orgId, jetzt, einspielen: (p, fremde) => tafeln.einspielen(orgId, p, fremde) });
  async function teilenRunde(orgId) {
    const alt = teilenStand[orgId];
    try {
      const r = await gt.runde(rundenMittel(orgId));
      // Offene Blätter vergessen, die jemand anderes gelöscht hat.
      const da = organisationen.find((o) => o.id === orgId)?.daten.projekte ?? [];
      tafeln.vergessen((o) => o.org === orgId && r.geholt.includes(o.projekt) && o.blatt !== bs.LEUTE && !da.find((p) => p.id === o.projekt)?.blaetter.some((b) => b.id === o.blatt));
      if (!tafeln.ungespeichert()) speicherFehler = ""; // betraf höchstens so ein Blatt
      if (r.neu.length) dispoEinspielen(orgId);
      if (r.bilder.neu.length) bilderNeu++; // „Bild fehlt“ auf offenen Blättern noch einmal versuchen
      const projekte = Object.fromEntries(r.fehler.map((f) => [f.projekt, f.text]));
      // Danach der Gastraum: So reist gleich mit, was das Team gerade geändert hat.
      const g = GAESTE ? await gg.gastRunde(rundenMittel(orgId)).catch((e) => ({ fehler: [], neueBilder: [], alle: e?.message ?? String(e) })) : null;
      if (g?.neueBilder.length) bilderNeu++;
      const gaeste = g ? { alle: g.alle ?? "", ...Object.fromEntries(g.fehler.map((f) => [f.projekt, f.text])) } : {};
      teilenStand = { ...teilenStand, [orgId]: { zeit: jetzt(), fehler: "", fehlen: r.fehlen, projekte, bilder: r.bilder.offen, gaeste } };
    } catch (e) {
      teilenStand = { ...teilenStand, [orgId]: { zeit: "", fehlen: [], projekte: {}, ...alt, fehler: e?.message ?? String(e), beimServer: e?.beimServer ?? "" } };
    }
  }
  // Was man in den Fenstern anklickt. Danach gleich abgleichen, ohne darauf zu warten.
  function teilenTun(orgId) {
    const tun = (fn) =>
      teilenNacheinander(orgId, () => fn(teilenMittel(orgId))).then((r) => {
        teilenNacheinander(orgId, () => teilenRunde(orgId));
        return r;
      });
    return {
      teilen: (projektId, wer) => tun((m) => gt.projektTeilen({ ...m, ...gemerktesVon(orgId), ...wer, projektId, jetzt: jetzt() })),
      aendern: (projektId, wer) => tun((m) => gt.auswahlAendern({ ...rundenMittel(orgId), ...wer, projektId, vorWechsel: () => gg.gastBeenden({ ...m, projektId }) })),
      gelesen: (projektId, feld) => aendern(orgId, gt.gelesen(projektId, feld)),
      ersetzen: (post, beimServer) => tun((m) => ge.ersetzen({ ...m, post, beimServer, kopplung: dk.kopplungVon(m.lesen()) })),
      beenden: (projektId) => tun(async (m) => {
        await gg.gastBeenden({ ...m, projektId });
        await gt.teilenBeenden({ ...m, projektId });
      }),
      name: (name) => aendern(orgId, (d) => ({ ...d, live_name: name })).then(() => live?.nameNeu()),
      endeGelesen: (projektId) => aendern(orgId, gt.endeGelesen(projektId)),
      async wiederHolen(nur = null) {
        const ids = (teilenStand[orgId]?.fehlen ?? []).filter((id) => !nur || id === nur);
        await vorKopie(orgId, ids);
        await tun((m) => gt.wiederHolen(ids, m.speichern));
      },
    };
  }
  // „… wird nicht mehr geteilt“: je Projekt einmal, bis man es wegklickt. Steht
  // im Tresor, kommt also auch, wenn Brainstorm gerade geschlossen war.
  let teilenEnde = $derived(TEILEN && aktiv ? aktiv.daten.projekte.filter((p) => gt.endeVon(p)?.gelesen === false && !teilenStand[aktiv.id]?.fehlen?.includes(p.id)) : []);
  // Was man im Fenster „Gäste ohne Programm“ anklickt.
  function gaesteTun(orgId, projektId) {
    const tun = (fn) =>
      teilenNacheinander(orgId, () => fn({ ...teilenMittel(orgId), projektId })).then((r) => {
        teilenNacheinander(orgId, () => teilenRunde(orgId));
        return r;
      });
    return {
      einladen: (wer) => tun((m) => gg.gastEinladen({ ...m, ...wer, jetzt })),
      waehlen: (blaetter) => tun((m) => gg.blaetterWaehlen({ ...m, blaetter })),
      // Erst holen, was dieser Gast zuletzt geändert hat. Klappt das nicht, wird trotzdem gesperrt.
      sperren: (linkId) => tun(async (m) => (await gg.gastRunde(rundenMittel(orgId)).catch(() => {}), gg.linkSperren({ ...m, linkId }))),
      async links() {
        const daten = teilenMittel(orgId).lesen(), g = gg.gastVon(gt.projektVon(daten, projektId));
        return JSON.parse(await invoke("gast_links", { zugang: gt.zugangVon(daten), raum: g.raum })).links;
      },
    };
  }
  /** Bekommt ein Projekt eine neue Kennung (eigene Kopie), müssen seine offenen Blätter vorher gespeichert und zu sein. */
  async function vorKopie(orgId, ids) {
    await tafeln.alleSichern();
    const daten = teilenMittel(orgId).lesen();
    tafeln.vergessen((o) => o.org === orgId && ids.includes(o.projekt) && !gt.laeuft(daten.projekte.find((p) => p.id === o.projekt)));
  }
  $effect(() => {
    if (!TEILEN || phase !== "offen") return;
    const alle = () => organisationen.forEach((o) => teilenSchlange.has(o.id) || teilenNacheinander(o.id, () => teilenRunde(o.id)));
    untrack(alle);
    const uhr = setInterval(alle, 10_000);
    window.addEventListener("focus", alle);
    return () => (clearInterval(uhr), window.removeEventListener("focus", alle));
  });

  // ---- Gleichzeitig arbeiten (L2) ----
  // Eine stehende Leitung, solange ein geteiltes Projekt offen ist. Sie bringt
  // Änderungen sofort; gespeichert und abgeglichen wird weiter wie oben.
  let live = null;
  let liveStand = $state.raw(null); // {verbunden, leute}, siehe live.js
  // Als Text, damit die Leitung nicht bei jedem Speichern neu aufgeht.
  let liveZiel = $derived(TEILEN && LIVE_FREIGESCHALTET && phase === "offen" && aktiv && projekt?.teilen?.zustand === "laeuft" && gt.laeuft(projekt) ? [aktiv.id, projekt.id, projekt.teilen.schluessel.id].join("/") : "");
  let liveBlatt = $derived(blattId === bs.LEUTE ? blattId : (projekt?.blaetter.find((b) => b.id === blattId) ?? projekt?.blaetter[0])?.id);
  // Neue Blätter und Bilder kommen nicht über die Leitung, sondern über den
  // Abgleich. Darum den gleich anstoßen und den anderen Bescheid geben.
  let liveNeu = $derived(liveZiel && JSON.stringify([projekt.name, projekt.blaetter.map((b) => [b.id, b.name, b.bilder?.length])]));
  $effect(() => {
    if (!liveZiel) return;
    const [org, id] = liveZiel.split("/");
    const abgleichen = () => teilenNacheinander(org, () => teilenRunde(org));
    const l = untrack(() => new Live({
      aufruf: invoke,
      kanal: (fn) => Object.assign(new Channel(), { onmessage: fn }),
      angaben: () => gt.liveAngaben(teilenMittel(org).lesen(), id),
      projekt: id,
      offen: (blatt) => weiterreichend({ org, projekt: id, blatt }, () => (istFrei(blatt) ? gastLive : null), () => (herkunft.fremd(id), true)),
      melden: (s) => (liveStand = s),
      abgleichen,
    }));
    live = l;
    tafeln.eigene = (ort, bytes) => {
      if (ort.org !== org || ort.projekt !== id) return;
      herkunft.eigen(id);
      l.geaendert(ort.blatt, bytes);
      if (istFrei(ort.blatt) && !tafeln.offen(ort)?.fremdes()) gastLive?.geaendert(ort.blatt, bytes);
    };
    return () => {
      l.schliessen();
      tafeln.eigene = live = liveStand = null;
    };
  });
  $effect(() => {
    if (liveZiel) live?.blattSetzen(liveBlatt);
  });
  // Dieselbe Leitung noch einmal in den Gastraum. Dieser Computer vermittelt:
  // Was vom Team kommt, reicht er an die Gäste weiter und umgekehrt, aber nur
  // auf freigegebenen Blättern.
  let gastLive = null;
  let gastStand = $state.raw(null);
  let gastZiel = $derived(GAESTE && liveZiel && gg.gastOffen(projekt) && projekt.gast.zustand === "laeuft" ? [aktiv.id, projekt.id, projekt.gast.raum].join("/") : "");
  const istFrei = (blatt) => !!projekt && gg.freigegeben(projekt).some((b) => b.id === blatt);
  let gastBlatt = $derived(gastZiel && istFrei(liveBlatt) ? liveBlatt : null);
  /** Offenes Blatt, das fremde Änderungen zugleich an die andere Leitung weitergibt. */
  function weiterreichend(ort, an, vorher = () => true) {
    const doc = tafeln.offen(ort);
    // Kennt diese Fassung etwas auf dem Blatt nicht, geht es nicht über die andere Leitung weiter (gastgeber.js, zurueckgehalten).
    return doc && { zustand: doc.zustand, seit: doc.seit, dazu: (bytes) => vorher(doc) && (doc.dazu(bytes), doc.fremdes() || an()?.geaendert(ort.blatt, bytes)) };
  }
  /** Vor jeder Live-Änderung eines Gasts: beim ersten Mal die Kopie fürs Archiv; und nicht unbegrenzt viele Karten. */
  function vorGast(org, id, doc) {
    const m = teilenMittel(org);
    if (gg.gastVon(gt.projektVon(m.lesen(), id)) && !gt.projektVon(m.lesen(), id).gast.kopie) m.speichern((d) => gg.mitKopie(d, id)).catch(() => {});
    return doc.anzahl() <= gg.GAST_KARTEN_MAX;
  }
  $effect(() => {
    if (!gastZiel) return;
    const [org, id, raum] = gastZiel.split("/");
    const l = untrack(() => new Live({
      aufruf: invoke,
      kanal: (fn) => Object.assign(new Channel(), { onmessage: fn }),
      angaben: () => gg.gastLiveAngaben(teilenMittel(org).lesen(), id),
      projekt: raum,
      offen: (blatt) => (istFrei(blatt) && !tafeln.offen({ org, projekt: id, blatt })?.fremdes() ? weiterreichend({ org, projekt: id, blatt }, () => live, (doc) => vorGast(org, id, doc) && (herkunft.eigen(id), true)) : undefined),
      melden: (s) => (gastStand = s),
      abgleichen: () => teilenNacheinander(org, () => teilenRunde(org)),
    }));
    gastLive = l;
    return () => {
      l.schliessen();
      gastLive = gastStand = null;
    };
  });
  $effect(() => {
    if (gastZiel) gastLive?.blattSetzen(gastBlatt);
  });
  // Alle, die gerade dabei sind. Die Nummern beider Leitungen überschneiden sich, darum „g“.
  // Zeiger und Züge von Gästen nur auf freigegebenen Blättern, was auch immer sie senden.
  let dabei = $derived([...(liveStand?.leute ?? []), ...(gastStand?.leute ?? []).map((p) => ({ ...p, nr: `g${p.nr}`, name: `${p.name} (Gast)`, zeiger: istFrei(p.blatt) ? p.zeiger : null }))]);
  let zuschauer = $derived((liveStand?.zuschauer ?? 0) + (gastStand?.zuschauer ?? 0));
  const zeigerAnAlle = (z) => (live?.zeiger(z), gastBlatt && gastLive?.zeiger(z));

  let liveNeuVorher = "";
  $effect(() => {
    const jetzig = liveNeu, [org] = liveZiel.split("/");
    if (jetzig && liveNeuVorher && jetzig !== liveNeuVorher && untrack(() => dabei.length || zuschauer)) {
      untrack(() => teilenNacheinander(org, () => teilenRunde(org)).then(() => (live?.neuBeimServer(), gastLive?.neuBeimServer())));
    }
    liveNeuVorher = jetzig;
  });

  // ---- Bilder ----
  const schluesselVon = (id) => organisationen.find((o) => o.id === id)?.daten.bildschluessel;
  const bildlager = new Bildlager(
    (org, id) => tresor.bildLesen(org, schluesselVon(org) ?? "", id),
    async (org, bytes) => {
      // Erst den Schlüssel sicher speichern, dann das erste Bild ablegen.
      if (!schluesselVon(org)) await aendern(org, bs.mitBildSchluessel);
      return tresor.bildAblegen(org, schluesselVon(org), bytes);
    },
  );
  let aktivOrg = $derived(aktiv?.id); // ändert sich nicht bei jedem Speichern
  // Zählt hoch, wenn Bilder aus geteilten Projekten ankommen. Wer eine Adresse
  // geholt hat, fragt dann noch einmal; schon geöffnete Bilder bleiben, wie sie sind.
  let bilderNeu = $state(0);
  let bilder = $derived.by(() => {
    const org = aktivOrg;
    return { org, adresse: (id) => (bilderNeu, bildlager.adresse(org, id)), ablegen: (blob) => bildlager.ablegen(org, blob) };
  });
  // Gleich nach dem Öffnen, bevor es etwas rückgängig zu machen gibt: Bilder
  // löschen, die auf keiner Tafel mehr liegen. Klappt es nicht, eben beim
  // nächsten Mal.
  function bilderAufraeumen(neue) {
    for (const o of neue) if (o.daten.bildschluessel) tresor.bilderAufraeumen(o.id, [...bs.bilderIn(o.daten)]).catch(() => {});
  }

  const allesGespeichert = () => tafeln.alleSichern().then(() => true, () => false);

  // ---- Updates (aktualisierung.rs) ----
  // Wie in Antrag 3000 und Dispo 3000: Nach dem Öffnen still nachsehen. Gibt es
  // eine neue Version, geht das Update-Fenster EINMAL je Sitzung von selbst auf,
  // danach steht unten in der Leiste „Update auf …“. Alle sechs Stunden wird
  // erneut nachgesehen (ohne Fenster). Installiert wird nur auf Klick. Gelesen
  // wird eine feste Datei auf dem Server, gesendet nichts aus den Projekten.
  const UPDATE_MS = 6 * 60 * 60 * 1000;
  let update = $state(null); // { version, notizen } oder null
  let updateText = $state(""); // Ergebnis von „Nach Updates suchen“
  const updateSuchen = async () => (update = await invoke("update_suchen"));
  let updateGesucht = false;
  $effect(() => {
    if (phase !== "offen" || updateGesucht) return;
    updateGesucht = true;
    updateSuchen()
      .then((u) => {
        // Nicht über ein offenes Fenster oder Projekt legen; dann bleibt es beim Hinweis unten.
        if (u && fenster === null && projektId === null && !document.querySelector(".schleier")) fenster = "update";
      })
      .catch(() => {}); // offline: beim nächsten Mal
  });
  $effect(() => {
    const takt = setInterval(() => updateGesucht && updateSuchen().catch(() => {}), UPDATE_MS);
    return () => clearInterval(takt);
  });
  async function updateVonHand() {
    updateText = "Wird gesucht …";
    try {
      updateText = (await updateSuchen()) ? "" : "Brainstorm ist aktuell.";
      if (update) fenster = "update";
    } catch (e) {
      updateText = e?.message ?? String(e);
    }
  }
  // Beim Installieren beendet sich Brainstorm: vorher alles fertig speichern.
  async function updateVorbereiten() {
    if (!(await allesGespeichert())) throw new Error("Ein Blatt ließ sich nicht speichern. Darum wird das Update nicht installiert.");
    await warteschlange;
  }

  // Fenster schließen: Was in der letzten halben Sekunde dazukam, noch schnell
  // speichern. Klappt das nicht, bleibt das Fenster einmal offen und sagt es.
  let trotzdemZu = false;
  $effect(() => {
    let ab = null, weg = false;
    const an = async () => {
      const f = await getCurrentWindow().onCloseRequested(async (e) => {
        if ((await allesGespeichert()) || trotzdemZu) return;
        trotzdemZu = true;
        e.preventDefault();
      });
      if (weg) f();
      else ab = f;
    };
    an().catch(() => {}); // im Browser (nur beim Entwickeln) gibt es kein Fenster
    return () => ((weg = true), ab?.());
  });

  // ---- Organisationen ----
  async function orgAnlegen(name, passwort, merken) {
    await warteschlange;
    const neu = await tresor.erstellen(passwort, name, version);
    if (merken) await tresor.merkenAnlegen([neu.id]).catch(() => {}); // Komfort, kein harter Fehler
    offeneSetzen([...organisationen, neu]);
    await geraetLaden();
    zu();
    await orgWechseln(neu.id);
  }

  // Gesperrte Organisation mit ihrem Passwort öffnen.
  async function orgOeffnen(ziel, passwort, merken) {
    const { alle, neu } = dazunehmen(organisationen, await tresor.entsperren(passwort));
    if (!neu.length) throw new Error("Dieses Passwort öffnet keine weitere Organisation.");
    if (merken) await tresor.merkenAnlegen(neu.map((o) => o.id)).catch(() => {});
    offeneSetzen(alle);
    zu();
    await orgWechseln((neu.find((o) => o.id === ziel.id) ?? neu[0]).id);
  }

  // Klick auf eine gesperrte Organisation in der Auswahl. Ist sie gemerkt, geht
  // sie ohne Passwort auf, wie am Sperrbildschirm. WARUM erst beim Klick und
  // nicht schon beim Start: Nach „Sperren“ soll nichts mit Passwort von allein aufgehen.
  async function orgAufschliessen(ziel) {
    await warteschlange; // nicht lesen, während gerade gespeichert wird
    const { alle, neu } = dazunehmen(organisationen, await tresor.gemerktOeffnen(ziel.id));
    if (neu.length) offeneSetzen(alle);
    if (alle.some((o) => o.id === ziel.id)) await orgWechseln(ziel.id);
    else fenster = { oeffnen: ziel };
  }

  async function orgUmbenennen(name) {
    await aendern(aktiv.id, (d) => ({ ...d, name }));
    offeneSetzen(organisationen); // Namensschild nachziehen
    zu();
  }

  // Name der Planung aus Dispo, nach Zustimmung auf der Seite „Verbindungen“.
  // Mit fester Kennung: Zwischen Klick und Umbenennen liegt die Anmeldung beim Team.
  async function orgNameAusDispo(id, name) {
    await aendern(id, (d) => nameUebernehmen(d, orgEintraege, id, name));
    offeneSetzen(organisationen); // Namensschild nachziehen
  }

  async function orgPasswort(alt, neu, merken) {
    const id = aktiv.id;
    if (!neu && gt.PASSWORT_PFLICHT && aktiv.daten.projekte.some(gt.laeuft)) throw new Error("Solange du Projekte teilst, braucht diese Organisation ein Passwort. Beende zuerst das Teilen.");
    await tafeln.alleSichern();
    // In der Warteschlange, damit nichts gleichzeitig gespeichert wird.
    let hinweis = "";
    const auftrag = warteschlange.then(async () => {
      const org = organisationen.find((o) => o.id === id);
      const r = await tresor.passwortAendern(id, alt, neu, org.daten);
      organisationen = organisationen.map((o) => (o.id === id ? { ...o, schutz: !!neu } : o));
      // Vor jeder Fehlermeldung: Ein früheres Merken darf nie stillschweigend weitergelten.
      hinweis = await tresor.merkenNachWechsel(id, !!neu && merken);
      if (r?.vorversion_rest) throw new Error("Das Passwort ist geändert, aber eine ältere Sicherheitskopie der Datei ließ sich nicht löschen. Bitte starte Brainstorm 3000 neu und ändere das Passwort noch einmal.");
    });
    warteschlange = auftrag.catch(() => {});
    await auftrag;
    if (hinweis && neu) throw new Error(hinweis);
    zu();
  }

  async function orgEntfernen() {
    const weg = aktiv.id;
    await warteschlange;
    tafeln.vergessen((o) => o.org === weg);
    bildlager.vergessen(weg);
    await tresor.entfernen(weg);
    const rest = organisationen.filter((o) => o.id !== weg);
    sperrname.vergessenFuer(speicher, weg);
    zu();
    // Keine mehr offen (die übrigen haben ein eigenes Passwort): sperren.
    if (!rest.length) return sperren();
    offeneSetzen(rest);
    await geraetLaden();
    await orgWechseln(orgListe(rest, [], {}, null)[0].id);
  }

  async function nachNeuAufsetzen(ziel) {
    if (ziel) sperrname.vergessenFuer(speicher, ziel.id);
    else sperrname.vergessen(speicher);
    zu();
    await geraetLaden();
  }

  // ---- Sicherung ----
  async function sichernVorher() {
    await tafeln.alleSichern();
    await warteschlange;
  }
  async function sicherungWaehlen() {
    const pfad = await tresor.sicherungWaehlen().catch(() => null);
    if (pfad) fenster = { einlesen: pfad };
  }
  // Die eingelesene Organisation ist schon offen. Soll sie eine bisherige
  // ersetzen, wird DIE erst jetzt beiseitegelegt, wenn die neue sicher da ist.
  async function nachEinlesen(neu, ersetzt) {
    await allesGespeichert(); // auch die bisherige soll vollständig beiseiteliegen
    await warteschlange;
    offeneSetzen([...organisationen, neu]);
    if (ersetzt) {
      tafeln.vergessen((o) => o.org === ersetzt.id);
      bildlager.vergessen(ersetzt.id);
      if (organisationen.some((o) => o.id === ersetzt.id)) await tresor.entfernen(ersetzt.id);
      else await tresor.gesperrteNeuAufsetzen(ersetzt.id);
      offeneSetzen(organisationen.filter((o) => o.id !== ersetzt.id));
      sperrname.vergessenFuer(speicher, ersetzt.id);
    }
    await geraetLaden();
    zu();
    await orgWechseln(neu.id);
  }

  // ---- Projekte ----
  const jetzt = () => new Date().toISOString();

  async function seiteZeigen(s) {
    seite = s;
    await fokusInhalt();
  }
  async function projektOeffnen(id) {
    projektId = id;
    blattId = null;
    if (aktiv.daten.projekte.find((p) => p.id === id)?.teilen?.neu) aendern(aktiv.id, gt.gelesen(id, "neu")).catch(() => {}); // Hinweis „Neu geteilt“ ist gesehen
    await fokusInhalt();
  }
  async function projektAnlegen(name, vorlage) {
    let id;
    await aendern(aktiv.id, (d) => {
      const r = bs.projektAnlegen(d, name, vorlage, jetzt());
      id = r.id;
      return r.daten;
    });
    dispoEinspielen(aktiv.id); // ein neues Projekt bekommt die Leute aus Dispo gleich mit
    zu();
    await projektOeffnen(id);
  }
  async function projektUmbenennen(name) {
    if (name !== projekt.name) await aendern(aktiv.id, (d) => bs.projektUmbenennen(d, projektId, name, jetzt()));
    zu();
  }
  async function projektArchivieren() {
    const rein = !projekt.archiviert;
    await aendern(aktiv.id, (d) => bs.projektArchivieren(d, projektId, rein));
    zu();
    if (rein) await projektOeffnen(null); // zurück zur Übersicht
  }
  async function projektLoeschen() {
    const weg = projektId, org = aktiv.id;
    // Ein geteiltes Projekt verschwindet nur hier und kommt nicht von selbst wieder.
    await aendern(org, (d) => bs.projektLoeschen(gt.nichtWieder(d, weg), weg));
    tafeln.vergessen((o) => o.org === org && o.projekt === weg);
    zu();
    await projektOeffnen(null);
  }
  // ---- Blätter ----
  /** Nur anlegen, ohne hinzugehen. -> Kennung */
  async function blattAnlegen(name, art) {
    let id;
    await aendern(aktiv.id, (d) => {
      const r = bs.blattDazu(d, projektId, art, name, jetzt());
      id = r.id;
      return r.daten;
    });
    return id;
  }
  async function blattDazu(name, art) {
    const id = await blattAnlegen(name, art);
    zu();
    blattId = id;
    await fokusInhalt();
  }
  async function blattUmbenennen(b, name) {
    if (name !== b.name) await aendern(aktiv.id, (d) => bs.blattAendern(d, projektId, b.id, { name }, jetzt()));
    zu();
  }
  async function blattLoeschen(b) {
    const org = aktiv.id;
    await aendern(org, (d) => bs.blattLoeschen(d, projektId, b.id, jetzt()));
    tafeln.vergessen((o) => o.org === org && o.blatt === b.id);
    zu();
    blattId = null;
    await fokusInhalt();
  }

  // Neben die Tafel fallen gelassene Dateien würde das Fenster sonst öffnen,
  // und das Programm wäre weg.
  const nichtOeffnen = (e) => e.dataTransfer?.types.includes("Files") && e.preventDefault();
</script>

<svelte:window ondragover={nichtOeffnen} ondrop={nichtOeffnen} />

{#if phase === "laden"}
  <div class="mitte" aria-live="polite">
    {#if startFehler}<div class="fehler" role="alert">Brainstorm 3000 konnte nicht starten: {startFehler}</div>{:else}Einen Moment …{/if}
  </div>
{:else if phase === "sperre"}
  <!-- Neu aufbauen, wenn sich die Organisationen ändern (z. B. nach Neu aufsetzen). -->
  {#key alleIds.join()}
    <Sperrbildschirm eintraege={orgListe([], alleIds, gemerkt, null)} vorwahl={zuletztLesen()} {angemeldet} vergessen={() => (fenster = "neuAufsetzen")} />
  {/key}
  {#if fenster === "neuAufsetzen"}
    <NeuAufsetzen fertig={() => nachNeuAufsetzen(null)} abbrechen={zu} anzahl={alleIds.length} />
  {/if}
{:else if aktiv}
  <div class="rahmen">
    {#if !projekt}
      <aside class="seite">
        <div class="logo"><img src={zeichen} alt="" /><div>Brainstorm 3000<small>Ideen und Konzepte</small></div></div>
        <OrgAuswahl
          liste={orgEintraege}
          schutz={aktiv.schutz}
          wechseln={orgWechseln}
          oeffnen={orgAufschliessen}
          neu={() => (fenster = "orgNeu")}
          bearbeiten={() => (fenster = "orgBearbeiten")}
          passwort={() => (fenster = "orgPasswort")}
        />
        <nav aria-label="Hauptnavigation">
          <ul>
            {#each [["projekte", "tafel", "Projekte"], ["sicherung", "sicherung", "Sicherung"], ["verbindungen", "verbindung", "Verbindungen"]] as [s, symbol, text] (s)}
              <li><button class="punkt" aria-current={seite === s ? "page" : undefined} onclick={() => seiteZeigen(s)}><Symbol name={symbol} />{text}</button></li>
            {/each}
          </ul>
        </nav>
        <div class="fuss">
          {#if organisationen.some((o) => o.schutz)}<button class="knopf-2" onclick={sperren}>Sperren</button>{/if}
          {#if update}
            <button class="knopf" onclick={() => (fenster = "update")}>Update auf {update.version} …</button>
          {:else}
            <button class="knopf-2" onclick={updateVonHand}>Nach Updates suchen</button>
          {/if}
          <p class="leise" role="status">{updateText}</p>
          <p class="leise">Version {version}</p>
        </div>
      </aside>
    {/if}
    <main bind:this={hauptbereich}>
      <div aria-live="polite">
        {#each teilenEnde as p (p.id)}
          <div class="teamFrage">
            <span>{gt.endeText(p)}</span>
            <button class="knopf-2" onclick={() => teilenTun(aktiv.id).endeGelesen(p.id)} aria-label={`Verstanden: „${p.name}“`}>Verstanden</button>
          </div>
        {/each}
        {#if teamFrage && !projekt}
          <div class="teamFrage">
            {#if teamFrage.stand === "offen"}<span><b>Auch mit dem Team „{teamFrage.team_name}“ verbinden?</b> Der Vorschlag kommt aus Dispo 3000.</span>
            {:else}<span><b>Brainstorm konnte sich nicht mit dem Team „{teamFrage.team_name}“ verbinden.</b> Warum und wie es weitergeht, steht unter „Verbindungen“.</span>{/if}
            <span class="reihe">
              <button class="knopf-2" onclick={() => seiteZeigen("verbindungen")}>Ansehen</button>
              <button class="knopf-2" onclick={() => (teamSpaeter = new Set([...teamSpaeter, teamMarke(teamFrage)]))}>Später</button>
            </span>
          </div>
        {:else if teamNeu && !projekt}
          <div class="teamFrage">
            <span><b>Brainstorm ist jetzt im Team „{teamNeu.team_name}“</b>, mit der Organisation „{aktiv.daten.name}“. Geteilt ist dadurch noch nichts.</span>
            <button class="knopf-2" onclick={() => seiteZeigen("verbindungen")}>Ansehen</button>
          </div>
        {/if}
      </div>
      {#if projekt}
        {#key projekt.id}
          <SeiteProjekt
            {projekt}
            {tafelHolen}
            {bilder}
            bind:blattId
            zurueck={() => projektOeffnen(null)}
            wieder={TEILEN && teilenStand[aktiv.id]?.fehlen?.includes(projekt.id) ? () => teilenTun(aktiv.id).wiederHolen(projekt.id) : null}
            bearbeiten={() => (fenster = "projektBearbeiten")}
            blattDazu={() => (fenster = "blattNeu")}
            {blattAnlegen}
            teilen={TEILEN ? () => (fenster = "teilen") : null}
            teilenFehler={teilenStand[aktiv.id]?.projekte[projekt.id] || teilenStand[aktiv.id]?.fehler || ""}
            live={liveStand?.verbunden || gastStand?.verbunden ? { leute: dabei, zuschauer, zeiger: zeigerAnAlle } : null}
            blattBearbeiten={(b) => (fenster = { blatt: b })}
          />
        {/key}
      {:else if seite === "sicherung"}
        {#key aktiv.id}
          <SeiteSicherung org={{ id: aktiv.id, name: aktiv.daten.name, schutz: aktiv.schutz }} eintraege={orgEintraege} {sichernVorher} einlesen={sicherungWaehlen} />
        {/key}
      {:else if seite === "verbindungen"}
        {#key aktiv.id}
          <SeiteVerbindungen org={{ id: aktiv.id }} liste={orgEintraege} nameUebernehmen={orgNameAusDispo} daten={aktiv.daten} speichern={(fn) => aendern(aktiv.id, fn)} {version} abgleich={dispoAbgleich[aktiv.id] ?? null} schutz={aktiv.schutz} teamEingang={teamEingang[aktiv.id] ?? null} teamVersuch={teamVersuch[aktiv.id] ?? null} teamNachsehen={() => teamNachsehen(aktiv.id)} teilen={TEILEN ? { stand: teilenStand[aktiv.id] ?? null, post: schluesselPost[aktiv.id] ?? null, tun: teilenTun(aktiv.id) } : null} />
        {/key}
      {:else}
        {#key aktiv.id}
          <SeiteProjekte daten={aktiv.daten} fehlen={TEILEN ? (teilenStand[aktiv.id]?.fehlen ?? []) : []} oeffnen={projektOeffnen} neu={() => (fenster = "projektNeu")} />
        {/key}
      {/if}
      {#if speicherFehler}
        <div class="nichtGespeichert" role="alert">
          <span><b>Nicht gespeichert.</b> {speicherFehler} Lass das Programm offen, bis es wieder klappt.</span>
          <button class="knopf-2" onclick={allesGespeichert}>Nochmal versuchen</button>
        </div>
      {/if}
    </main>
  </div>

  {#if fenster === "update" && update}
    <UpdateFenster {update} {version} vorbereiten={updateVorbereiten} schliessen={zu} />
  {:else if fenster === "projektNeu"}
    <ProjektFenster daten={aktiv.daten} speichern={projektAnlegen} schliessen={zu} />
  {:else if fenster === "projektBearbeiten" && projekt}
    <ProjektFenster daten={aktiv.daten} {projekt} speichern={projektUmbenennen} archivieren={projektArchivieren} loeschen={projektLoeschen} schliessen={zu} />
  {:else if fenster === "teilen" && projekt}
    <TeilenFenster daten={aktiv.daten} {projekt} schutz={aktiv.schutz} stand={teilenStand[aktiv.id] ?? null} tun={teilenTun(aktiv.id)} passwort={() => (fenster = "orgPasswort")} gaeste={GAESTE ? () => (fenster = "gaeste") : null} schliessen={zu} />
  {:else if fenster === "gaeste" && projekt}
    <GastFenster daten={aktiv.daten} {projekt} problem={teilenStand[aktiv.id]?.gaeste?.[projekt.id] || teilenStand[aktiv.id]?.gaeste?.alle || ""} tun={gaesteTun(aktiv.id, projekt.id)} schliessen={zu} />
  {:else if fenster === "blattNeu" && projekt}
    <BlattFenster {projekt} speichern={blattDazu} schliessen={zu} />
  {:else if fenster?.blatt && projekt}
    {@const b = fenster.blatt}
    <BlattFenster {projekt} blatt={b} speichern={(n) => blattUmbenennen(b, n)} loeschen={() => blattLoeschen(b)} schliessen={zu} />
  {:else if fenster === "orgNeu"}
    <OrgNeu {merkenMoeglich} liste={orgEintraege} aktivName={aktiv.daten.name} aktivSchutz={aktiv.schutz} pruefen={(p) => tresor.passwortPruefen(aktiv.id, p)} anlegen={orgAnlegen} schliessen={zu} />
  {:else if fenster === "orgPasswort"}
    <OrgPasswort name={aktiv.daten.name} schutz={aktiv.schutz} aendern={orgPasswort} schliessen={zu} {merkenMoeglich} gemerktLesen={async () => (await tresor.merkenListe()).includes(aktiv.id)} nichtMerken={() => tresor.merkenVergessen([aktiv.id])} />
  {:else if fenster === "orgBearbeiten"}
    <OrgBearbeiten org={{ id: aktiv.id, name: aktiv.daten.name }} liste={orgEintraege} umbenennen={orgUmbenennen} entfernen={orgEntfernen} schliessen={zu} />
  {:else if fenster?.einlesen}
    <SicherungEinlesen pfad={fenster.einlesen} vorhandene={orgEintraege} ersetzenErlaubt fertig={nachEinlesen} schliessen={zu} />
  {:else if fenster?.oeffnen}
    {@const ziel = fenster.oeffnen}
    <OrgOeffnen {ziel} {merkenMoeglich} oeffnen={(p, m) => orgOeffnen(ziel, p, m)} vergessen={() => (fenster = { vergessen: ziel })} schliessen={zu} />
  {:else if fenster?.vergessen}
    {@const ziel = fenster.vergessen}
    <NeuAufsetzen {ziel} fertig={() => nachNeuAufsetzen(ziel)} abbrechen={() => (fenster = { oeffnen: ziel })} />
  {/if}
{/if}

<style>
  .mitte{min-height:100vh;display:grid;place-items:center;padding:20px}
  /* Fester Rahmen: Das Fenster selbst scrollt nie, nur der Inhalt darin. */
  .rahmen{display:flex;height:100vh;height:100dvh;overflow:hidden}
  .seite{width:236px;flex:none;background:#fff;border-right:1px solid var(--n-rand);padding:12px 10px;display:flex;flex-direction:column;gap:12px;min-height:0}
  .logo{display:flex;align-items:center;gap:9px;font-weight:700}
  .logo img{width:30px;height:30px;flex:none}
  .logo small{display:block;font-weight:400;color:var(--n-muted);font-size:var(--fs-xs)}
  nav{flex:1;min-height:0;overflow-y:auto;margin:0 -6px;padding:5px 6px}
  ul{list-style:none;margin:0;padding:0}
  .punkt{display:flex;align-items:center;gap:9px;width:100%;padding:7px 10px;border:0;border-radius:var(--radius);background:none;font:inherit;color:var(--n-text-2);text-align:left;cursor:pointer}
  .punkt[aria-current]{background:var(--marke-ziegel-tint);color:var(--marke-ziegel-dunkel);font-weight:600}
  .punkt :global(svg){width:18px;height:18px;flex:none}
  .fuss{border-top:1px solid var(--n-flaeche-3);padding-top:10px;display:flex;flex-direction:column;gap:8px}
  .fuss p{margin:0;font-size:var(--fs-xs);text-align:center}
  .fuss p:empty{display:none}
  .nichtGespeichert{flex:none;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:10px 16px;background:var(--sig-gefahr-bg);border-top:1px solid var(--sig-gefahr-rand);color:var(--sig-gefahr-text);font-size:var(--fs-sm)}
  .teamFrage{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:10px 20px;background:var(--marke-ziegel-tint);border-bottom:1px solid var(--n-rand);font-size:var(--fs-sm)}
  .reihe{display:flex;gap:8px}
  main{flex:1;min-width:0;min-height:0;display:flex;flex-direction:column}
</style>
