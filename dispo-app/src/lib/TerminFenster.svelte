<script>
  // Fenster "Termin bearbeiten" (Vorlage: UI-Entwurf, Bildschirm 3).
  //
  // - Beteiligte werden gewählt, nicht getippt: ganze Besetzung, Gruppe,
  //   Abteilung oder einzelne Personen. Darunter steht, wer das gerade ist.
  // - Serien: Ein neuer Termin kann gleich als Serie angelegt werden
  //   ("Wiederholen"). Bei einem Tag einer Serie wählt man, ob nur dieser Tag
  //   oder auch alle folgenden geändert werden – mit Vorschau, was passiert.
  // - Warnungen (Doppelbelegung, Ruhezeit …) erscheinen schon beim
  //   Bearbeiten, so als wäre der Termin gespeichert. Sie sind nur Hinweise:
  //   Speichern geht trotzdem. „Bewusst so“ bestätigt man danach im
  //   Wochenplan oder in der Terminliste.
  // - Datenstufen: Der Hinweis für Mitwirkende wird später (D3) im Web-Link
  //   gezeigt; die interne Notiz bleibt immer nur auf diesem Computer.
  // - Version (D2f): Mit `version` (Name) bearbeitet man einen Termin einer
  //   Dispoplan-Version. „Wiederholen“ legt dort EINZELNE Termine an (Paket 5):
  //   Serien gibt es nur im gültigen Plan; versionen.uebernehmen streicht die
  //   Serien-Angabe. Löschen heißt „aus der Version entfernen“. daten ist
  //   dabei die Sicht der Version (versionen.js).
  import Dialog from "./Dialog.svelte";
  import * as b from "./bestand.js";
  import * as t from "./termine.js";
  import * as k from "./konflikte.js";
  import * as ra from "./raeume.js";
  import * as pub from "./publikum.js";
  import * as gs from "./gastspiele.js";
  import * as bst from "./bausteine.js";
  import * as vs from "./vorschlaege.js";
  import * as pp from "./probeplan.js";
  import * as pm from "./probeplanMerker.js";
  import { zusagenHolenNoetig } from "./team.js";
  import VorschlagFenster from "./VorschlagFenster.svelte";
  import { heute as heuteVon } from "./tresor.js";
  import { tick } from "svelte";

  // ablaufLink: Sprung „Ablauf planen →“ zur Seite Probeplan (PP3); die Seite
  // selbst schaltet ihn ab (man ist ja schon dort).
  let { daten, termin, neu, aendern, schliessen, version = null, ablaufLink = true } = $props();
  let ablaufZeigen = $derived(ablaufLink && !neu && !version && pp.istProbe(termin) && pm.sprungMoeglich() && bst.sichtbar(daten, "probeplan"));
  function zumAblauf() {
    // Erst die Probe festhalten: Nach schliessen() gibt es das Fenster (und
    // damit termin) beim Aufrufer nicht mehr.
    const probe = termin;
    schliessen();
    pm.zuProbe(probe);
  }

  // Zusagen einholen (vorschlaege.js): nur für gespeicherte Entwürfe im
  // gültigen Plan. Es zählt der GESPEICHERTE Termin – was hier gerade
  // bearbeitet wird, geht erst nach „Speichern“ an die Gefragten.
  const heute = heuteVon();
  let gespeichert = $derived(neu || version ? null : ((daten.termine ?? []).find((x) => x.id === termin.id) ?? null));
  let zusageAnfrage = $derived(gespeichert ? vs.zuTermin(daten, gespeichert.id) : null);
  // Wie die übrigen Mitwirkenden-Funktionen nur, wenn der Bereich angezeigt wird
  // (Fragebogen, bausteine.js) – eine laufende Anfrage bleibt immer sichtbar.
  let vorschlagGeht = $derived(!!gespeichert && bst.sichtbar(daten, "mitwirkende") && !vs.geeignet(daten, gespeichert, heute));
  // Gesendet wird von selbst (mitlaufen.js, V4) – bis der Server den Stand bestätigt hat, sagt der Kasten das.
  let zusageGesendet = $derived(!!zusageAnfrage && zusageAnfrage.gemeldet_stand === vs.stand(daten, zusageAnfrage, heute));
  let vorschlagFenster = $state(false);
  let vorschlagMeldung = $state("");

  // Arbeitskopie: Änderungen zählen erst nach "Speichern".
  let entwurf = $state(JSON.parse(JSON.stringify({ ...termin, oeffentlich: termin.oeffentlich !== false, gastspiel_id: termin.gastspiel_id ?? null, abendspielleitung_id: termin.abendspielleitung_id ?? null, barrierefrei: { ...pub.leerVorstellung(), ...termin.barrierefrei } })));

  // Barrierefreiheit (D2a): nur bei Vorstellungen. Was Spielstätte, Raum
  // und Produktion schon mitbringen, steht zur Information darunter.
  let ort = $derived(t.raumFinden(daten, entwurf.raum_id));
  let vomHaus = $derived(ort ? [pub.merkmaleText(ort.spielstaette.barrierefrei), pub.rollstuhlText(ort.raum)].filter(Boolean).join(" · ") : "");
  let inhalt = $derived((daten.produktionen.find((p) => p.id === entwurf.produktion_id)?.inhaltshinweise ?? []).map(pub.inhaltText));
  function sprache(kk, an) {
    const s = entwurf.barrierefrei.sprachen;
    entwurf.barrierefrei.sprachen = an ? [...s, kk] : s.filter((x) => x !== kk);
  }
  function angebot(kk, an) {
    const a = entwurf.barrierefrei.angebote;
    entwurf.barrierefrei.angebote = an ? [...a, kk] : a.filter((x) => x !== kk);
  }
  let ff = $state({});
  // Was sich beim Speichern für die Gefragten ändern würde.
  let fassungNeu = $derived(!!zusageAnfrage && vs.fassung(entwurf) !== vs.fassung(gespeichert));
  let endetBeimSpeichern = $derived(!!zusageAnfrage && entwurf.status !== "entwurf");

  let produktionen = $derived(b.sichtbar(daten.produktionen.filter((p) => !p.archiviert || p.id === entwurf.produktion_id), true, "titel"));
  let raeume = $derived(ra.raumGruppen(daten, entwurf.raum_id));
  // „frei“/„belegt“ neben jedem Raum – nur bei einem einzelnen Termin: Eine
  // Serie hat viele Tage, dort sagt die Warnung oben, wie viele sich stoßen.
  let belegt = $derived(serienModus ? null : ra.raumBelegung(daten, entwurf));
  // Gastspiele (D2d): erst der Haken „Gastspiel?“, dann die Auswahl
  // (Nutzer 29.11.: die meisten Termine sind keine Gastspiele). Haken weg =
  // gehört zu keinem Gastspiel.
  let gastspiele = $derived(gs.gastspielAuswahl(daten, entwurf.gastspiel_id));
  // Ausgeblendete Bereiche (bausteine.js, F3): Art „Vorstellung“ und der
  // Haken „Gastspiel?“ nur, wenn der Bereich angezeigt wird – oder der Termin
  // schon so gespeichert ist (dann darf nichts verschwinden).
  let arten = $derived(t.TERMIN_ARTEN.filter((a) => a.wert !== "vorstellung" || bst.sichtbar(daten, "vorstellungen") || termin.art === "vorstellung"));
  let gastspielZeigen = $derived(bst.feldZeigen(daten, "gastspiele", termin.gastspiel_id));
  let istGastspiel = $state(!!(termin.gastspiel_id ?? null));
  function gastspielUmschalten() {
    if (!istGastspiel) entwurf.gastspiel_id = null;
  }
  // Abendspielleitung (nur Vorstellungen): Wer gewählt wird, kommt auch zu den
  // Beteiligten (sichtbar, mit ✕ entfernbar) – sonst fehlte der Abend in
  // ihrem Plan und bei den Warnungen (Ruhezeit, Doppelbelegung).
  let leitungAuswahl = $derived(t.abendspielleitungAuswahl(daten, entwurf.abendspielleitung_id));
  // Person, die als Abendspielleitung dazugenommen wurde. Beim Öffnen eines
  // gespeicherten Termins: steht die Abendspielleitung einzeln bei den
  // Beteiligten, kam sie sehr wahrscheinlich so dazu – wer den Abend dann
  // übernimmt, ersetzt sie dort (sonst bliebe der Abend im Plan der alten Person).
  let leitungDazu = termin.abendspielleitung_id && (termin.beteiligte ?? []).some((e) => e.typ === "person" && e.person_id === termin.abendspielleitung_id) ? termin.abendspielleitung_id : null;
  function leitungGewaehlt() {
    const id = entwurf.abendspielleitung_id;
    if (leitungDazu && leitungDazu !== id) {
      const i = entwurf.beteiligte.findIndex((e) => e.typ === "person" && e.person_id === leitungDazu);
      if (i >= 0) entwurf.beteiligte.splice(i, 1);
    }
    leitungDazu = null;
    if (!id) return;
    const schon = t.beteiligteAufloesen(daten, $state.snapshot(entwurf.beteiligte)).personen.some((p) => p.id === id);
    if (!schon) {
      entwurf.beteiligte.push({ typ: "person", person_id: id });
      leitungDazu = id;
    }
  }
  let auswahl = $derived(t.beteiligteAuswahl(daten, entwurf.produktion_id, entwurf.beteiligte));
  let aufgeloest = $derived(t.beteiligteAufloesen(daten, entwurf.beteiligte));

  // Rücklauf der Zusagen (V4b). Gezählt wird gegen den GESPEICHERTEN Termin
  // (dafür galten die Antworten); „dabei“ heißt: in den Beteiligten, wie sie
  // hier gerade stehen.
  // Holt der Takt (mitlaufen.js) die Antworten gerade von selbst ab? Gleiche
  // Bedingung wie dort – sonst kein Versprechen „alle zwei Minuten“.
  let holtSelbst = $derived(!!zusageAnfrage?.gemeldet_stand && zusageAnfrage.gemeldet_stand !== vs.WEG && zusagenHolenNoetig(daten, heute));
  let ruecklauf = $derived(zusageAnfrage ? vs.rueckmeldung(daten, zusageAnfrage) : null);
  let dabeiIds = $derived(new Set(aufgeloest.personen.map((p) => p.id)));
  let abgesagtDabei = $derived(ruecklauf ? ruecklauf.kann_nicht.filter((id) => dabeiIds.has(id)) : []);
  let ohneAntwortDabei = $derived(ruecklauf ? [...ruecklauf.fehlt, ...ruecklauf.alt.map((a) => a.id)].filter((id) => dabeiIds.has(id)) : []);
  const rufname = (id) => (daten.personen ?? []).find((p) => p.id === id)?.rufname ?? "?";
  const namen = (ids) => ids.map(rufname).join(", ");
  let herausMeldung = $state("");
  async function abgesagteHeraus() {
    const weg = [...abgesagtDabei];
    const r = vs.ohnePersonen(daten, $state.snapshot(entwurf.beteiligte), weg);
    entwurf.beteiligte = r.beteiligte;
    const aufgeloestText = r.aufgeloest.length ? ` ${r.aufgeloest.map((e) => t.beteiligtText(daten, e)).join(", ")} ist dafür in einzelne Personen aufgelöst.` : "";
    herausMeldung = `${namen(weg)} aus den Beteiligten genommen.${aufgeloestText} Gilt erst nach „Speichern“.`;
    // Der Knopf ist jetzt weg: Fokus auf die Meldung, damit er nicht ins Leere fällt.
    await tick();
    document.getElementById("te-heraus")?.focus();
  }
  let nacht = $derived(t.ueberNacht(entwurf));

  // ---- Serie ----
  const serie = termin.serie ? t.serieFinden(daten, termin.serie.id) : null;
  const ab = termin.serie?.tag ?? null; // "ab diesem Tag" beim Ändern der Serie
  const abweichend = neu ? [] : t.abweichungen(daten, termin);
  let wiederholen = $state(false); // nur bei neuen Terminen
  let umfang = $state("tag"); // "tag" | "folgende" (nur bei Tagen einer Serie)
  let muster = $state(
    serie
      ? { wochentage: [...serie.muster.wochentage], bis_datum: serie.muster.bis_datum }
      : { wochentage: [t.wochentag(termin.datum)], bis_datum: t.tagPlus(termin.datum, 27) },
  );
  let serienModus = $derived(neu ? wiederholen : !!serie && umfang === "folgende");
  let mPruef = $derived(
    t.musterPruefen({ wochentage: muster.wochentage, von_datum: neu ? entwurf.datum : serie?.muster.von_datum, bis_datum: muster.bis_datum }),
  );
  let mOk = $derived(!Object.keys(mPruef.fehler).length);
  let anzahl = $derived(neu && wiederholen && mOk ? t.serienTage(mPruef.wert).length : 0);

  // Vorschau beim Ändern der Serie: dieselbe Rechnung wie beim Speichern.
  const probeId = () => "vorschau";
  let plan = $derived.by(() => {
    if (neu || !serie || umfang !== "folgende" || !mOk) return null;
    try {
      const { wert } = t.terminPruefen($state.snapshot(entwurf), daten);
      return t.serienPlan(daten, serie.id, { vorlage: wert, muster: mPruef.wert, ab }, probeId);
    } catch {
      return null;
    }
  });
  let loeschPlan = $derived(serie && umfang === "folgende" ? t.serienPlan(daten, serie.id, { ab, loeschen: true }, probeId) : null);
  // Warnungen für den ungespeicherten Stand (einzelner Termin).
  let warnungen = $derived.by(() => {
    if (serienModus) return [];
    const { fehler, wert } = t.terminPruefen($state.snapshot(entwurf), daten);
    return Object.keys(fehler).length ? [] : k.fuerEntwurf(daten, wert);
  });
  let offeneW = $derived(warnungen.filter((w) => !w.quittung));
  // Bei Serien: Wie viele der (neuen bzw. ab hier geänderten) Termine hätten
  // eine Warnung? Dieselbe Rechnung wie beim Speichern, mit Probe-Kennungen.
  let serienWarnung = $derived.by(() => {
    if (!serienModus || !mOk) return null;
    try {
      const { fehler, wert } = t.terminPruefen($state.snapshot(entwurf), daten);
      if (fehler.von || fehler.bis || (neu && fehler.datum)) return null;
      let i = 0;
      const id = () => `vorschau-${i++}`;
      const nd = neu ? t.serieAnlegen(daten, wert, mPruef.wert, id) : t.serienPlan(daten, serie.id, { vorlage: wert, muster: mPruef.wert, ab }, id).daten;
      // Neue Serie: alle Probe-Termine. Serie ab hier: Tage ab „ab“ – in der
      // bisherigen Serie oder (wenn sie geteilt wird) in der neuen.
      const ids = nd.termine
        .filter((x) => (neu ? x.id.startsWith("vorschau-") : x.serie && x.serie.tag >= ab && (x.serie.id === serie.id || x.serie.id.startsWith("vorschau-"))))
        .map((x) => x.id);
      return { n: k.terminMitWarnung(nd, ids), von: ids.length };
    } catch {
      return null;
    }
  });
  const kurz = (x) => {
    const was = [x.status !== "entwurf" ? t.statusText(x.status) : t.abweichungen(daten, x).length ? "eigens geändert" : "", t.hatBericht(daten, x.id) ? "mit Bericht" : ""];
    return `${t.tagText(x.serie.tag)} (${was.filter(Boolean).join(", ")})`;
  };
  const zahl = (n, eins, mehr) => `${n} ${n === 1 ? eins : mehr}`;

  function tagUmschalten(n, an) {
    musterSelbst = true;
    muster.wochentage = an ? [...muster.wochentage, n] : muster.wochentage.filter((x) => x !== n);
  }
  // Neue Serie: Wochentag und letzter Tag folgen dem ersten Tag, solange man
  // sie nicht selbst geändert hat (sonst passten sie nach einer Datumsänderung nicht).
  let musterSelbst = $state(false);
  function datumGeaendert() {
    if (!neu || musterSelbst || !b.datumGueltig(entwurf.datum)) return;
    muster.wochentage = [t.wochentag(entwurf.datum)];
    muster.bis_datum = t.tagPlus(entwurf.datum, 27);
  }

  // Bei einem NEUEN Termin ohne Beteiligte: mit der Produktion gleich ihre
  // ganze Besetzung vorschlagen (sichtbar und mit ✕ entfernbar).
  // Wird danach eine andere Produktion gewählt, wechselt der Vorschlag mit
  // (Praxistest O1: die alte Besetzung blieb sonst stehen). Was ihr selbst
  // hinzugefügt habt, bleibt.
  let vorschlag = entwurf.beteiligte.length === 1 && entwurf.beteiligte[0].typ === "besetzung" && entwurf.beteiligte[0].produktion_id === entwurf.produktion_id ? entwurf.produktion_id : null;
  function produktionGewaehlt() {
    if (!neu) return;
    const alt = vorschlag ? entwurf.beteiligte.findIndex((e) => e.typ === "besetzung" && e.produktion_id === vorschlag) : -1;
    if (alt >= 0) entwurf.beteiligte.splice(alt, 1);
    vorschlag = null;
    if (entwurf.produktion_id && (alt >= 0 || !entwurf.beteiligte.length)) {
      entwurf.beteiligte.push({ typ: "besetzung", produktion_id: entwurf.produktion_id });
      vorschlag = entwurf.produktion_id;
    }
  }

  let hinzu = $state("");
  function hinzufuegen() {
    for (const g of auswahl) {
      const o = g.optionen.find((x) => x.schluessel === hinzu);
      if (o) entwurf.beteiligte.push(o.eintrag);
    }
    hinzu = "";
  }

  async function speichern() {
    await sichern();
    schliessen();
  }
  // Prüfen und in den Plan schreiben (ohne das Fenster zu schließen). -> Kennung
  async function sichern() {
    const { fehler, wert } = t.terminPruefen($state.snapshot(entwurf), daten);
    // Im Serien-Modus zählt das Datum-Feld nicht (bei bestehenden Serien) –
    // dafür das Muster.
    const alle = { ...fehler, ...(serienModus ? mPruef.fehler : {}) };
    if (serienModus && !neu) delete alle.datum;
    ff = alle;
    if (Object.keys(alle).length) throw new Error("Bitte die markierten Angaben prüfen.");
    if (neu && wiederholen) {
      await aendern((d) => t.serieAnlegen(d, wert, mPruef.wert, b.neueId));
    } else if (serienModus) {
      await aendern((d) => t.serienPlan(d, serie.id, { vorlage: wert, muster: mPruef.wert, ab }, b.neueId).daten);
    } else {
      await aendern((d) => t.terminSetzen(d, wert));
    }
    return wert.id;
  }

  // V6a: Schon beim Anlegen „Zusagen einholen“ – erst speichern, dann gleich
  // das Fenster für die Anfrage. Schließt es (fertig oder abgebrochen), ist
  // auch dieses Fenster fertig: Der Termin ist ja gespeichert.
  let mitZusagen = $derived(neu && !version && !wiederholen && entwurf.status === "entwurf" && bst.sichtbar(daten, "mitwirkende"));
  let neuAnfrageFuer = $state(null);
  async function speichernUndFragen() {
    // Gleiche Regeln wie vs.geeignet – vorher sagen, statt nach dem Speichern.
    if (entwurf.datum && entwurf.datum < heute) throw new Error("Der Termin liegt in der Vergangenheit – Zusagen einholen geht nur für kommende Termine.");
    const id = await sichern();
    await tick();
    const neuer = (daten.termine ?? []).find((x) => x.id === id);
    const warum = vs.geeignet(daten, neuer, heute);
    if (warum) {
      schliessen();
      return;
    }
    neuAnfrageFuer = id;
  }
  async function nachAnfrage() {
    neuAnfrageFuer = null;
    await tick();
    schliessen();
  }

  // Erinnerungs-Satz (V6a, wie im Eingang): in die Zwischenablage; klappt das
  // nicht, steht er markiert zum Kopieren in der Kachel.
  let erinnerung = $state("");
  let erinnerungMeldung = $state("");
  async function erinnerungKopieren() {
    erinnerung = erinnerungMeldung = "";
    const text = vs.erinnerungText(daten, zusageAnfrage, heute);
    try {
      await navigator.clipboard.writeText(text);
      erinnerungMeldung = `Erinnerung kopiert – zum Einfügen in Messenger oder Mail: „${text}“`;
    } catch {
      erinnerung = text;
      await tick();
      const feld = document.getElementById("te-erinnerung");
      feld?.focus();
      feld?.select();
    }
  }
  async function loeschen() {
    if (serienModus) await aendern((d) => t.serienPlan(d, serie.id, { ab, loeschen: true }, b.neueId).daten);
    else await aendern((d) => t.terminLoeschen(d, entwurf.id));
    schliessen();
  }
  let loeschFrage = $derived.by(() => {
    if (version) return `Diesen Termin aus der Version „${version}“ entfernen? Der gültige Plan bleibt, wie er ist.`;
    if (!serienModus || !loeschPlan) {
      const bericht = !neu && t.hatBericht(daten, entwurf.id) ? " Der Proben- bzw. Abendbericht dazu wird mit gelöscht." : "";
      const ablauf = !neu && t.hatProbeplan(daten, entwurf.id) ? " Der Ablauf (Probeplan) wird mit gelöscht." : "";
      return `Diesen Termin löschen?${bericht}${ablauf} Das lässt sich nicht rückgängig machen.`;
    }
    const n = loeschPlan.entfallen.length;
    const w = loeschPlan.wichtig.length ? ` Darunter: ${loeschPlan.wichtig.map(kurz).join(", ")}.` : "";
    return `Diesen und alle folgenden Termine der Serie löschen (${zahl(n, "Termin", "Termine")})?${w} Das lässt sich nicht rückgängig machen.`;
  });
  let titel = $derived(
    version ? (neu ? (wiederholen ? `Neue Termine in „${version}“` : `Neuer Termin in „${version}“`) : `Termin in „${version}“`) : neu ? (wiederholen ? "Neue Terminserie" : "Neuer Termin") : serienModus ? "Serie ab hier ändern" : "Termin bearbeiten",
  );
  let knopf = $derived(neu && wiederholen && anzahl ? `${zahl(anzahl, "Termin", "Termine")} anlegen` : "Speichern");
  const beschr = (feld, id) => (ff[feld] ? id : undefined);
</script>

<Dialog
  {titel}
  {knopf}
  breit
  {speichern}
  {schliessen}
  zweiter={mitZusagen ? { text: "Speichern und Zusagen einholen …", tun: speichernUndFragen } : null}
  archiviert={neu ? undefined : false}
  loeschen={neu ? null : loeschen}
  loeschText={version ? "Aus der Version entfernen …" : serienModus ? "Ab hier löschen …" : "Termin löschen …"}
  {loeschFrage}
  loeschJa={version ? "Ja, entfernen" : undefined}
>
  {#if ablaufZeigen}
    <p class="hinweis klein ablauf">
      Ablauf dieser Probe: {pp.planKurz(pp.probeplanFinden(daten, termin.id))} ·
      <button type="button" class="textknopf" onclick={zumAblauf}>Ablauf planen →</button>
      <span class="leise">(schließt dieses Fenster ohne zu speichern)</span>
    </p>
  {/if}
  {#if version}
    <p class="hinweis klein">Nur in der Version „{version}“ – der gültige Plan ändert sich erst, wenn ihr die Version festlegt.</p>
  {/if}
  {#if serie}
    <div class="hinweis serie">
      <p>Teil einer Serie: {t.musterText(serie.muster)}.</p>
      {#if abweichend.length}<p>Dieser Tag ist eigens geändert: {abweichend.join(", ")}.</p>{/if}
      <fieldset class="feld umfang">
        <legend>Was soll sich ändern?</legend>
        <div class="haken-liste">
          <label><input type="radio" name="te-umfang" value="tag" bind:group={umfang} /> Nur dieser Tag ({t.tagText(ab)})</label>
          <label><input type="radio" name="te-umfang" value="folgende" bind:group={umfang} /> Dieser und alle folgenden Tage der Serie</label>
        </div>
      </fieldset>
    </div>
  {/if}

  <fieldset class="feld">
    <legend>Status</legend>
    <div class="haken-liste status">
      {#each t.STATUS as s (s.wert)}
        <label class:an={entwurf.status === s.wert}><input type="radio" name="te-status" value={s.wert} bind:group={entwurf.status} /> {s.text}</label>
      {/each}
    </div>
    <p class="leise klein">
      {#if entwurf.status === "entwurf"}Entwürfe sehen nur die Planenden{#if zusageAnfrage} – und die Gefragten bei „Zusagen einholen“{/if}.{:else if entwurf.status === "fest"}Feste Termine sehen die Beteiligten mit Link auf ihrer Handy-Seite, sobald der Plan mit dem Team geteilt ist.{:else}Abgesagte Termine bleiben durchgestrichen in der Liste stehen.{/if}
    </p>
  </fieldset>

  <!-- Ist der Termin als fest oder abgesagt GESPEICHERT, ist die Anfrage vorbei:
       keine Kachel mehr (Rücklauf bleibt im Eingang unter „Beendet“). -->
  {#if (zusageAnfrage && gespeichert?.status === "entwurf") || vorschlagGeht}
    <section class="zusagen" aria-labelledby="te-zusagen">
      <h3 id="te-zusagen" class="unterkopf">Zusagen einholen</h3>
      {#if zusageAnfrage}
        <p>Gefragt: {zusageAnfrage.person_ids.length} {zusageAnfrage.person_ids.length === 1 ? "Person" : "Personen"} · {vs.zustandText(daten, zusageAnfrage, heute)}{#if !zusageGesendet}{" · noch nicht beim Server"}{/if}</p>
        {#if ruecklauf}
          <ul class="ruecklauf">
            <li><b class="w-komme">{ruecklauf.komme.length === 1 ? "Kommt" : "Kommen"} ({ruecklauf.komme.length}):</b> {namen(ruecklauf.komme) || "–"}</li>
            <li><b class="w-nicht">{ruecklauf.kann_nicht.length === 1 ? "Kann" : "Können"} nicht ({ruecklauf.kann_nicht.length}):</b> {namen(ruecklauf.kann_nicht) || "–"}</li>
            {#if ruecklauf.fehlt.length}<li><b>Noch keine Antwort ({ruecklauf.fehlt.length}):</b> {namen(ruecklauf.fehlt)}</li>{/if}
            {#if ruecklauf.alt.length}<li><b>Nur zur alten Zeit geantwortet ({ruecklauf.alt.length}):</b> {ruecklauf.alt.map((a) => `${rufname(a.id)} (${vs.ZUSAGE_TEXT[a.wert]})`).join(", ")}</li>{/if}
          </ul>
          {#if zusageAnfrage.abgeholt_am}<p class="leise">Antworten zuletzt abgeholt: {new Date(zusageAnfrage.abgeholt_am).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })} Uhr.{#if holtSelbst}{" "}Solange der Vorschlag läuft, holt Dispo sie alle zwei Minuten.{/if}</p>{/if}
        {/if}
        {#if endetBeimSpeichern && entwurf.status === "fest" && (abgesagtDabei.length || ohneAntwortDabei.length)}
          <div class="achtung">
            <p>
              Fest heißt: Der Termin steht danach bei <b>allen</b> Beteiligten im Plan und auf ihrer Handy-Seite – auch bei
              {[...abgesagtDabei.map((id) => `${rufname(id)} (hat abgesagt)`), ...ohneAntwortDabei.map((id) => `${rufname(id)} (${ruecklauf.fehlt.includes(id) ? "keine Antwort" : "nur zur alten Zeit geantwortet"})`)].join(", ")}.
            </p>
            {#if abgesagtDabei.length}
              <button type="button" class="knopf-2" onclick={abgesagteHeraus}>{abgesagtDabei.length === 1 ? "Abgesagte Person" : "Abgesagte"} aus den Beteiligten nehmen</button>
            {/if}
          </div>
        {/if}
        <p id="te-heraus" class="leise" tabindex="-1" role="status">{herausMeldung}</p>
        {#if endetBeimSpeichern}<p class="achtung">Beim Speichern als „{t.statusText(entwurf.status)}“ endet die Anfrage. Sie verschwindet dann von den Handy-Seiten.{#if fassungNeu}{" "}Du änderst dabei auch Datum, Uhrzeit oder Ort – die Antworten oben gelten für die bisherige Zeit.{/if}</p>
        {:else if fassungNeu}<p class="achtung">Du änderst Datum, Uhrzeit oder Ort: Nach dem Speichern müssen alle Gefragten neu antworten.</p>{/if}
      {:else}
        <p class="leise">Die Beteiligten sagen auf ihrer Handy-Seite zu oder ab. Fest machst du den Termin danach selbst.</p>
      {/if}
      <!-- EIN Knopf für beide Fälle: Nach dem Schließen des kleinen Fensters kehrt der Fokus hierher zurück (dialog.js). -->
      <div class="zeile">
        <button type="button" class="knopf-2" onclick={() => (vorschlagFenster = true)}>{zusageAnfrage ? "Anfrage ansehen oder ändern …" : "Zusagen einholen …"}</button>
        {#if zusageAnfrage && vs.laeuft(vs.zustand(daten, zusageAnfrage, heute)) && !endetBeimSpeichern}
          <button type="button" class="knopf-2" onclick={erinnerungKopieren}>Erinnerung kopieren</button>
        {/if}
      </div>
      {#if erinnerung}
        <div class="feld erinnerung">
          <label for="te-erinnerung">Erinnerung zum Kopieren (markiert – Strg+C)</label>
          <textarea id="te-erinnerung" rows="2" readonly>{erinnerung}</textarea>
        </div>
      {/if}
      <p class="leise" role="status">{erinnerungMeldung}</p>
      {#if vorschlagMeldung}<p class="leise" role="status">{vorschlagMeldung}</p>{/if}
    </section>
  {/if}

  <div class="spalten">
    <div>
      <div class="zwei">
        <div class="feld">
          <label for="te-art">Art</label>
          <select id="te-art" bind:value={entwurf.art}>
            {#each arten as a (a.wert)}<option value={a.wert}>{a.text}</option>{/each}
          </select>
        </div>
        <div class="feld">
          <label for="te-prod">Produktion</label>
          <select id="te-prod" bind:value={entwurf.produktion_id} onchange={produktionGewaehlt}>
            <option value={null}>– keine –</option>
            {#each produktionen as p (p.id)}<option value={p.id}>{p.titel}{p.archiviert ? " (archiviert)" : ""}</option>{/each}
          </select>
        </div>
      </div>
      <div class="feld">
        <label for="te-titel">Titel <span class="leise">(freiwillig)</span></label>
        <input id="te-titel" bind:value={entwurf.titel} placeholder={`z. B. ${t.artText(entwurf.art)} Szene 4–6`} autocomplete="off" />
      </div>
      <div class="drei" class:ohne-datum={serienModus && !neu}>
        {#if !(serienModus && !neu)}
          <div class="feld">
            <label for="te-datum">{neu && wiederholen ? "Erster Tag" : "Datum"}</label>
            <input id="te-datum" type="date" bind:value={entwurf.datum} oninput={datumGeaendert} aria-invalid={!!ff.datum} aria-describedby={beschr("datum", "te-datum-f")} />
            {#if ff.datum}<p class="fehlertext" id="te-datum-f">{ff.datum}</p>{/if}
          </div>
        {/if}
        <div class="feld">
          <label for="te-von">Beginn</label>
          <input id="te-von" type="time" bind:value={entwurf.von} aria-invalid={!!ff.von} aria-describedby={beschr("von", "te-von-f")} />
          {#if ff.von}<p class="fehlertext" id="te-von-f">{ff.von}</p>{/if}
        </div>
        <div class="feld">
          <label for="te-bis">Ende</label>
          <input id="te-bis" type="time" bind:value={entwurf.bis} aria-invalid={!!ff.bis} aria-describedby={ff.bis ? "te-bis-f" : nacht ? "te-bis-h" : undefined} />
          {#if ff.bis}<p class="fehlertext" id="te-bis-f">{ff.bis}</p>{:else if nacht}<p class="leise klein" id="te-bis-h">endet am Folgetag</p>{/if}
        </div>
      </div>

      {#if neu}
        <label class="haken"><input type="checkbox" bind:checked={wiederholen} /> <span>{version ? "Wiederholen – an mehreren Tagen anlegen" : "Wiederholen – als Serie an mehreren Tagen anlegen"}</span></label>
        {#if version && wiederholen}<p class="leise klein">In einer Version entstehen einzelne Termine. Beim Festlegen kommen sie als einzelne Termine in den Plan, nicht als Serie.</p>{/if}
      {/if}
      {#if serienModus}
        <div class="muster">
          <fieldset class="feld">
            <legend>An diesen Wochentagen</legend>
            <div class="haken-liste tage">
              {#each t.WOCHENTAGE as w, i (w)}
                <label><input type="checkbox" checked={muster.wochentage.includes(i + 1)} onchange={(e) => tagUmschalten(i + 1, e.currentTarget.checked)} /> <span aria-hidden="true">{w}</span><span class="nur-vorleser">{LANG[i]}</span></label>
              {/each}
            </div>
            {#if ff.wochentage}<p class="fehlertext" role="alert">{ff.wochentage}</p>{/if}
          </fieldset>
          <div class="feld">
            <label for="te-serie-bis">Letzter Tag der Serie</label>
            <input id="te-serie-bis" type="date" bind:value={muster.bis_datum} oninput={() => (musterSelbst = true)} aria-invalid={!!ff.bis_datum} aria-describedby={beschr("bis_datum", "te-sb-f")} />
            {#if ff.bis_datum}<p class="fehlertext" id="te-sb-f">{ff.bis_datum}</p>{/if}
          </div>
          <div class="vorschau" aria-live="polite">
            {#if neu}
              {#if anzahl}Ergibt {zahl(anzahl, "Termin", "Termine")}: {t.musterText(mPruef.wert)}.{/if}
            {:else if plan}
              <p>
                <b>Beim Speichern:</b>
                {#if !plan.geaendert.length && !plan.neu && !plan.entfallen.length}keine Änderung an den Terminen.{:else}
                  {zahl(plan.geaendert.length, "Termin wird", "Termine werden")} angepasst, {zahl(plan.neu, "kommt", "kommen")} dazu, {zahl(plan.entfallen.length, "fällt", "fallen")} weg.
                {/if}
              </p>
              {#if plan.wichtig.length}<p class="achtung">Es fallen auch weg: {plan.wichtig.map(kurz).join(", ")}.</p>{/if}
              <p class="leise">Eigens geänderte Angaben einzelner Tage bleiben erhalten.{#if ab > serie.muster.von_datum} Tage vor dem {t.tagText(ab)} bleiben, wie sie sind.{/if}</p>
            {/if}
            {#if serienWarnung?.n}
              <p class="achtung"><span aria-hidden="true">⚠</span> {serienWarnung.n} von {serienWarnung.von} Terminen {serienWarnung.n === 1 ? "hätte" : "hätten"} eine Warnung (Doppelbelegung, Ruhezeit …). Speichern geht trotzdem; die Einzelheiten stehen danach im Wochenplan.</p>
            {/if}
          </div>
        </div>
      {/if}

      <div class="feld">
        <label for="te-raum">Raum</label>
        <select id="te-raum" bind:value={entwurf.raum_id}>
          <option value={null}>– kein Raum –</option>
          {#each raeume as g (g.k)}
            <optgroup label={g.text}>
              {#each g.raeume as r (r.id)}<option value={r.id}>{r.text}{belegt ? ` – ${belegt.get(r.id) ?? "frei"}` : ""}</option>{/each}
            </optgroup>
          {/each}
        </select>
        {#if !raeume.length}<p class="leise klein">Noch keine Räume angelegt (Seite Spielstätten & Räume).</p>{/if}
      </div>
      {#if entwurf.art === "vorstellung"}
        <div class="feld">
          <label for="te-leitung">Abendspielleitung <span class="datenstufe">im Web-Link der Person</span></label>
          <select id="te-leitung" bind:value={entwurf.abendspielleitung_id} onchange={leitungGewaehlt} aria-describedby="te-leitung-h">
            <option value={null}>– noch niemand –</option>
            {#each leitungAuswahl as g (g.gruppe)}
              <optgroup label={g.gruppe}>
                {#each g.personen as p (p.id)}<option value={p.id}>{p.rufname}{p.archiviert ? " (archiviert)" : ""}</option>{/each}
              </optgroup>
            {/each}
          </select>
          <p class="leise klein" id="te-leitung-h">{leitungAuswahl.length ? "Wer hier steht, kommt auch zu den Beteiligten." : "Noch keine Personen angelegt (Seite Personen)."}</p>
        </div>
      {/if}
    </div>

    <div>
      <fieldset class="feld">
        <legend>Beteiligte</legend>
        {#if entwurf.beteiligte.length}
          <ul class="beteiligte">
            {#each entwurf.beteiligte as e, i (t.beteiligtSchluessel(e))}
              <li>
                <span>{t.beteiligtText(daten, e)}</span>
                <button type="button" class="symbolknopf klein-symbol" aria-label={`${t.beteiligtText(daten, e)} entfernen`} onclick={() => entwurf.beteiligte.splice(i, 1)}>✕</button>
              </li>
            {/each}
          </ul>
        {:else}
          <p class="leise klein">Noch niemand. Wähle unten die Besetzung, eine Gruppe, eine Abteilung oder einzelne Personen.</p>
        {/if}
        {#if auswahl.length}
          <label for="te-hinzu" class="nur-vorleser">Beteiligte hinzufügen</label>
          <select id="te-hinzu" class="eingabe" bind:value={hinzu} onchange={hinzufuegen}>
            <option value="">+ Person oder Gruppe hinzufügen …</option>
            {#each auswahl as g (g.gruppe)}
              <optgroup label={g.gruppe}>
                {#each g.optionen as o (o.schluessel)}<option value={o.schluessel}>{o.text}</option>{/each}
              </optgroup>
            {/each}
          </select>
        {/if}
        <div class="wer" aria-live="polite">
          {#if aufgeloest.personen.length}
            <p><b>Das sind {aufgeloest.personen.length === 1 ? "1 Person" : `${aufgeloest.personen.length} Personen`}:</b> {aufgeloest.personen.map((p) => p.rufname).join(", ")}</p>
          {/if}
          {#if aufgeloest.offen.length}
            <p class="offen">Noch nicht besetzt: {aufgeloest.offen.join(", ")}</p>
          {/if}
        </div>
      </fieldset>
    </div>
  </div>

  <div aria-live="polite">
    {#if offeneW.length}
      <div class="warnbox">
        <p><b><span aria-hidden="true">⚠</span> {offeneW.length === 1 ? "1 Warnung" : `${offeneW.length} Warnungen`}</b> – nur ein Hinweis, Speichern geht trotzdem:</p>
        <ul>
          {#each offeneW as w (w.schluessel)}<li><b>{w.kurz}:</b> {w.text}</li>{/each}
        </ul>
      </div>
    {/if}
  </div>
  {#if warnungen.length > offeneW.length}
    <p class="leise klein">{warnungen.length - offeneW.length === 1 ? "1 weitere Warnung ist" : `${warnungen.length - offeneW.length} weitere Warnungen sind`} als „bewusst so“ bestätigt.</p>
  {/if}

  {#if gastspielZeigen}
  <div class="feld gast">
    <label class="haken"><input type="checkbox" bind:checked={istGastspiel} onchange={gastspielUmschalten} /> <span>Gastspiel?</span></label>
    {#if istGastspiel}
      {#if gastspiele.length}
        <label for="te-gast">Gehört zum Gastspiel</label>
        <select id="te-gast" bind:value={entwurf.gastspiel_id}>
          <option value={null}>– bitte wählen –</option>
          {#each gastspiele as g (g.id)}<option value={g.id}>{g.name}{g.archiviert ? " (archiviert)" : ""}</option>{/each}
        </select>
        {#if !entwurf.gastspiel_id}<p class="leise klein">Ohne Auswahl gehört der Termin zu keinem Gastspiel.</p>{/if}
      {:else}
        <p class="leise klein">Noch keine Gastspiele angelegt (Seite Gastspiele).</p>
      {/if}
    {/if}
  </div>
  {/if}

  {#if entwurf.art === "vorstellung"}
    <fieldset class="feld bf">
      <legend>Publikum <span class="datenstufe">öffentlich im Spielplan</span></legend>
      <label class="haken"><input type="checkbox" bind:checked={entwurf.oeffentlich} /> <span>Öffentlich – erscheint im Spielplan (aus z. B. für eine geschlossene Schulvorstellung)</span></label>
      <p class="unterkopf" id="te-bf-k">Barrierefreiheit dieser Vorstellung</p>
      <div class="haken-liste" role="group" aria-labelledby="te-bf-k">
        {#each pub.ANGEBOTE as a (a.k)}
          <label><input type="checkbox" checked={entwurf.barrierefrei.angebote.includes(a.k)} onchange={(e) => angebot(a.k, e.currentTarget.checked)} /> {a.text}</label>
        {/each}
      </div>
      {#if entwurf.barrierefrei.angebote.includes("uebertitel")}
        <div class="feld zusatz">
          <p class="unterkopf" id="te-uet-k">Übertitel in welchen Sprachen?</p>
          <div class="haken-liste" role="group" aria-labelledby="te-uet-k">
            {#each pub.SPRACHEN as s (s.k)}
              <label><input type="checkbox" checked={entwurf.barrierefrei.sprachen.includes(s.k)} onchange={(e) => sprache(s.k, e.currentTarget.checked)} /> {s.text}</label>
            {/each}
          </div>
          <label for="te-uet" class="weitere">Weitere Sprachen <span class="leise">(freiwillig)</span></label>
          <input id="te-uet" bind:value={entwurf.barrierefrei.uebertitel} placeholder="z. B. Polnisch, Leichte Sprache" autocomplete="off" />
        </div>
      {/if}
      {#if entwurf.barrierefrei.angebote.includes("tastfuehrung")}
        <div class="zwei zusatz">
          {#if entwurf.barrierefrei.angebote.includes("tastfuehrung")}
            <div class="feld">
              <label for="te-tast">Tastführung um <span class="leise">(freiwillig)</span></label>
              <input id="te-tast" type="time" bind:value={entwurf.barrierefrei.tastfuehrung} aria-invalid={!!ff["bf-tast"]} aria-describedby={ff["bf-tast"] ? "te-tast-f" : undefined} />
              {#if ff["bf-tast"]}<p class="fehlertext" id="te-tast-f">{ff["bf-tast"]}</p>{/if}
            </div>
          {/if}
        </div>
      {/if}
      <div class="bf-info">
        <p><b>Von der Spielstätte:</b> {vomHaus || (ort ? "keine Angaben (Seite Spielstätten & Räume)" : "erst einen Raum wählen")}</p>
        <p><b>Inhaltshinweise der Produktion:</b> {inhalt.length ? inhalt.join(" · ") : entwurf.produktion_id ? "keine (Seite Produktionen)" : "erst eine Produktion wählen"}</p>
      </div>
    </fieldset>
  {/if}

  <div class="zwei">
    <div class="feld">
      <label for="te-hinweis">Hinweis für Mitwirkende <span class="datenstufe">später im Web-Link</span></label>
      <textarea id="te-hinweis" bind:value={entwurf.hinweis} placeholder="z. B. Bitte Probenkleidung mitbringen."></textarea>
    </div>
    <div class="feld">
      <label for="te-notiz">Interne Notiz <span class="datenstufe">nur dieser Computer</span></label>
      <textarea id="te-notiz" bind:value={entwurf.notiz}></textarea>
    </div>
  </div>
</Dialog>

{#if neuAnfrageFuer}
  <!-- Erst das kleine Fenster zu, dann dieses: So gibt dialog.js den Fokus
       Schritt für Schritt zurück (zuletzt an den Knopf, der den Termin öffnete). -->
  <VorschlagFenster {daten} terminId={neuAnfrageFuer} {aendern} {heute} schliessen={nachAnfrage} />
{/if}

{#if vorschlagFenster && gespeichert}
  <VorschlagFenster {daten} terminId={gespeichert.id} {aendern} {heute} schliessen={() => (vorschlagFenster = false)} gemacht={(m) => (vorschlagMeldung = m)} />
{/if}

<script module>
  const LANG = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];
</script>

<style>
  .ablauf{margin-bottom:12px}
  .spalten{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:0 22px}
  .drei{display:grid;grid-template-columns:1.4fr 1fr 1fr;gap:0 10px}
  .drei.ohne-datum{grid-template-columns:1fr 1fr}
  @media (max-width:560px){.drei{grid-template-columns:1fr}}
  .status label{border:1px solid var(--n-muted);border-radius:var(--radius);padding:6px 12px}
  .status label.an{background:var(--marke-beere-tint);color:var(--marke-beere-dunkel);font-weight:600}
  .klein{margin:6px 0 0}
  .serie p{margin:0 0 6px}
  .umfang{margin:8px 0 0}
  .umfang legend{color:var(--marke-beere-dunkel)}
  .umfang label{color:var(--marke-beere-dunkel)}
  .muster{border:1px solid var(--n-rand);border-radius:var(--radius);padding:10px 12px;margin-bottom:12px}
  .tage label{min-width:44px}
  .vorschau{font-size:var(--fs-sm)}
  .vorschau p{margin:0 0 6px}
  .achtung{background:var(--sig-warnung-bg);color:var(--sig-warnung-text);border-radius:var(--radius);padding:6px 8px}
  .beteiligte{list-style:none;margin:0 0 8px;padding:0;display:flex;flex-direction:column;gap:6px}
  .beteiligte li{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:4px 4px 4px 10px;border:1px solid var(--n-rand);border-radius:var(--radius);font-size:var(--fs-sm)}
  .klein-symbol{width:32px;height:32px;font-size:14px;flex:none}
  .wer{font-size:var(--fs-sm);margin-top:8px}
  .wer p{margin:0 0 6px}
  .warnbox{background:var(--sig-warnung-bg);color:var(--sig-warnung-text);border-radius:var(--radius);padding:8px 12px;margin:4px 0 12px;font-size:var(--fs-sm)}
  .warnbox p{margin:0 0 4px}
  .warnbox ul{margin:0;padding-left:18px}
  .warnbox li{margin:2px 0}
  .zusatz{margin-top:10px}
  .weitere{margin-top:10px}
  .unterkopf{font-weight:600;font-size:var(--fs-sm);margin:4px 0 6px}
  .bf-info{font-size:var(--fs-sm);color:var(--n-text-2);margin-top:8px}
  .bf-info p{margin:0 0 4px}
  .zusagen{border:1px solid var(--n-rand);border-radius:var(--radius);padding:8px 12px 10px;margin:0 0 12px}
  .zusagen p{margin:0 0 8px;font-size:var(--fs-sm)}
  .zusagen p:empty{display:none}
  .zusagen .zeile{display:flex;flex-wrap:wrap;gap:8px}
  .erinnerung{margin:8px 0 0}
  .erinnerung textarea{width:100%}
  .ruecklauf{list-style:none;margin:0 0 8px;padding:0;font-size:var(--fs-sm)}
  .ruecklauf li{margin:0 0 2px}
  .w-komme{color:var(--sig-erfolg-text)}
  .w-nicht{color:var(--sig-gefahr-text)}
  .achtung p{margin:0 0 6px}
  .achtung .knopf-2{margin:0}
  #te-heraus:focus{outline:none}
  .offen{background:var(--sig-warnung-bg);color:var(--sig-warnung-text);border-radius:var(--radius);padding:6px 8px}
</style>
