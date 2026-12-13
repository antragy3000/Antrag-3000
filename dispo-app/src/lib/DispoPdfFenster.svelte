<script>
  // Fenster "Dispo als PDF / verschicken" (D1f, erweitert in S3 „Pläne
  // verschicken“, Plan: docs-intern/dispo-plaene-senden-plan.md).
  //
  // Drei Teile: WAS (Tag/Woche, Entwürfe, Abgesagte) – AN WEN (Vorschlag:
  // alle, die auf dem Blatt stehen; Schnellwahl; Häkchen) – MAIL (Betreff,
  // Text, Weg). Was aufs Blatt darf, entscheidet weiter ausgabe.js
  // (Positiv-Liste); die Regeln fürs Verschicken stehen in versand.js.
  //
  // Dispo schickt SELBST NICHTS übers Netz: Rust legt PDF und Mail-Entwurf in
  // einen Ordner auf diesem Rechner und öffnet sie im Mail-Programm. Abschicken
  // tut der Mensch, nachdem er alles gesehen hat. Klappt der Entwurf mit
  // Anhang nicht (manche Mail-Programme), gibt es den Ersatzweg: Mail-Fenster
  // ohne Anhang + Ordner mit dem markierten PDF.
  //
  // Seit PP4 auch der Probeplan (Aushang je Woche, eine oder alle
  // Produktionen; das Blatt baut probeplanPdf.js). Ab „An wen?“ ist alles
  // für jede Blatt-Art gleich.
  //
  // Geht ein Mail-Entwurf auf, entsteht der Vermerk „vorbereitet“ (S4) – mit
  // dem Fingerabdruck GENAU des Blatts, das in die Mail kam. Gespeichert wird
  // er auf der Seite „Pläne & Versand“ (gespeichert). „Nur als PDF speichern“
  // und „Anzeigen“ schreiben keinen: Da ging nichts an jemanden.
  import { onMount, tick, untrack } from "svelte";
  import Dialog from "./Dialog.svelte";
  import * as a from "./ausgabe.js";
  import * as p from "./plan.js";
  import * as v from "./versand.js";
  import { alleGruppen, ueberVerteiler } from "./personengruppen.js";
  import * as pp from "./probeplan.js";
  import * as ppPdf from "./probeplanPdf.js";
  import { pdfSpeichern } from "./tresor.js";
  import { mailProgramm, mailEntwurfOeffnen, ersatzwegOeffnen, pdfAnzeigen } from "./versandBefehle.js";

  // art: womit das Fenster aufgeht ("woche" | "tag" | "probeplan");
  // produktionId: beim Probeplan die Produktion (null = alle).
  // probeplanUngespeichert: Auf der Seite „Probeplan“ liegt ein ungespeicherter
  // Ablauf – aufs Blatt kommt nur Gespeichertes, darum ein Hinweis.
  // vorgabe („Neu verschicken“, S4): { datum, optionen, empfaenger, gruppen } eines Vermerks, sonst null.
  // gespeichert(pfad, satz, vermerk): vermerk nur nach einem Mail-Entwurf.
  let { daten, heute, start, vorgabe = null, schliessen, gespeichert, art: anfangsArt = "woche", produktionId: anfangsProduktion = null, probeplanUngespeichert = false } = $props();

  // Nur für den gemerkten Mail-Weg dieses Rechners (siehe versand.wegLesen).
  const speicher = (() => {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  })();

  // ---- Was? ----
  // Vorschlag: heute, wenn es in der gezeigten Woche liegt, sonst deren Montag.
  const tage = p.wocheTage(start);
  let art = $state(untrack(() => anfangsArt));
  let produktion = $state(untrack(() => anfangsProduktion ?? "")); // "" = alle Produktionen
  let produktionen = $derived(pp.produktionenZurWahl(daten));
  let datum = $state(untrack(() => vorgabe?.datum) ?? (tage.includes(heute) ? heute : tage[0]));
  let entwuerfe = $state(untrack(() => vorgabe?.optionen?.entwuerfe ?? false));
  let abgesagte = $state(untrack(() => vorgabe?.optionen?.abgesagte ?? true));

  let gueltig = $derived(/^\d{4}-\d{2}-\d{2}$/.test(datum ?? ""));
  // Beim Probeplan gehört die Produktion zum Blatt (wie „mit Entwürfen“).
  let optionen = $derived(art === "probeplan" ? { entwuerfe, abgesagte, produktion_id: produktion || null } : { entwuerfe, abgesagte });
  let ergebnis = $derived.by(() => {
    if (!gueltig) return null;
    if (art === "probeplan") return ppPdf.probeplanBlatt(daten, p.wochenStart(datum), produktion || null, optionen, { stand: heute });
    return art === "tag" ? a.tagesDispo(daten, datum, optionen, { stand: heute }) : a.wochenDispo(daten, p.wochenStart(datum), optionen, { stand: heute });
  });
  let titel = $derived(art === "probeplan" ? "Probeplan als PDF / verschicken" : "Dispo als PDF / verschicken");
  const anzahlText = (n) => (art === "probeplan" ? (n === 1 ? "1 Probe" : `${n} Proben`) : n === 1 ? "1 Termin" : `${n} Termine`);
  let woche = $derived(gueltig ? p.wochenStart(datum) : null);
  // Mit Entwürfen ein eigener Name – so überschreibt die eine Fassung die
  // andere nicht (Praxistest F3).
  let pdfName = $derived(ergebnis ? (entwuerfe ? `${ergebnis.name} mit Entwürfen` : ergebnis.name) : "");

  // ---- Anzeigen (H2a, Nutzer 07.12.2026): ansehen, ohne zu speichern oder zu verschicken ----
  let zeigtAn = $state(false);
  let anzeigeFehler = $state("");
  async function anzeigen() {
    anzeigeFehler = "";
    if (!ergebnis) {
      anzeigeFehler = "Bitte ein Datum wählen.";
      return;
    }
    zeigtAn = true;
    try {
      await pdfAnzeigen(ergebnis.dok, pdfName);
    } catch (e) {
      anzeigeFehler = e?.message ?? String(e);
    } finally {
      zeigtAn = false;
    }
  }

  // ---- Wie? ----
  let aktive = $derived((daten.personen ?? []).filter((x) => !x.archiviert).sort((x, y) => (x.rufname ?? "").localeCompare(y.rufname ?? "", "de")));
  let adressInfo = $derived.by(() => {
    const { mit, ohne } = v.empfaenger(daten, aktive.map((x) => x.id));
    return new Map([...mit.map((e) => [e.id, { email: e.email }]), ...ohne.map((e) => [e.id, { grund: e.grund }])]);
  });
  // Gruppen mit Verteileradresse stehen als eigene Zeile über den Personen.
  let verteilerGruppen = $derived(alleGruppen(daten).filter(ueberVerteiler));
  // Hat niemand eine brauchbare Adresse, ist „nur speichern“ vorgewählt.
  let wie = $state(untrack(() => ([...adressInfo.values()].some((x) => x.email) || verteilerGruppen.length ? "mail" : "pdf")));

  // ---- An wen? ----
  let schnellListe = $derived(v.schnellwahlListe(daten));
  let schnell = $state("vorschlag");
  let quelle = $state({ art: "vorschlag" }); // null = Häkchen von Hand gesetzt
  let gewaehlt = $state([]);
  let gruppen = $state([]); // angekreuzte Gruppen mit Verteileradresse
  let auswahlHinweis = $state("");
  let ansage = $state(""); // für Vorleseprogramme

  // Das Blatt (nicht jedes Datum: ein anderer Tag derselben Woche ist dieselbe Wochendispo).
  let blatt = $derived(gueltig ? `${art}|${art === "tag" ? datum : woche}|${entwuerfe}|${abgesagte}|${art === "probeplan" ? produktion : ""}` : "");
  let blattVorher = "";
  $effect(() => {
    const b = blatt;
    if (!b || b === blattVorher) return;
    const erstes = !blattVorher;
    blattVorher = b;
    untrack(() => {
      if (erstes && vorgabe) {
        gewaehlt = vorgabe.empfaenger;
        gruppen = vorgabe.gruppen ?? [];
        quelle = null;
        auswahlHinweis = "Angekreuzt sind alle vom letzten Mal und dazu alle, die jetzt auf dem Blatt stehen.";
        return;
      }
      const r = v.auswahlNachWechsel(daten, quelle, art, datum, optionen);
      const rGruppen = v.gruppenFuer(daten, r.quelle);
      const ungleich = (x, y) => x.length !== y.length || x.some((id) => !y.includes(id));
      const anders = ungleich(r.ids, gewaehlt) || ungleich(rGruppen, gruppen);
      gewaehlt = r.ids;
      gruppen = rGruppen;
      quelle = r.quelle;
      if (r.quelle?.art === "vorschlag") schnell = "vorschlag";
      auswahlHinweis = !erstes && anders ? r.hinweis : "";
      if (auswahlHinweis) ansage = auswahlHinweis;
    });
  });

  function umschalten(id, an) {
    gewaehlt = an ? [...gewaehlt, id] : gewaehlt.filter((x) => x !== id);
    quelle = null;
    auswahlHinweis = "";
  }
  function gruppeUmschalten(id, an) {
    gruppen = an ? [...gruppen, id] : gruppen.filter((x) => x !== id);
    quelle = null;
    auswahlHinweis = "";
  }
  function schnellwahlUebernehmen() {
    const e = schnellListe.find((x) => x.schluessel === schnell);
    if (!e || !gueltig) return;
    quelle = e.quelle;
    gewaehlt = v.auswahlFuer(daten, e.quelle, art, datum, optionen);
    gruppen = v.gruppenFuer(daten, e.quelle);
    auswahlHinweis = "";
    ansage = `${e.text}: ${v.empfaengerZahl({ empfaenger: gewaehlt, gruppen })} ausgewählt.`;
  }
  // „Alle auf dem Blatt und die Leitung“: ergänzen statt ersetzen.
  function schnellwahlDazu() {
    const e = schnellListe.find((x) => x.schluessel === schnell);
    if (!e || !gueltig) return;
    const neue = v.auswahlFuer(daten, e.quelle, art, datum, optionen).filter((id) => !gewaehlt.includes(id));
    const neueGruppen = v.gruppenFuer(daten, e.quelle).filter((id) => !gruppen.includes(id));
    quelle = v.quelleDazu(quelle, e.quelle);
    gewaehlt = [...gewaehlt, ...neue];
    gruppen = [...gruppen, ...neueGruppen];
    auswahlHinweis = "";
    ansage = `${e.text}: ${v.empfaengerZahl({ empfaenger: neue, gruppen: neueGruppen })} dazu angekreuzt, zusammen ${v.empfaengerZahl({ empfaenger: gewaehlt, gruppen })}.`;
  }

  let empf = $derived(v.empfaengerMitGruppen(daten, gewaehlt, gruppen));
  let zusammenfassung = $derived.by(() => {
    const n = gewaehlt.length;
    if (!n && !empf.verteiler.length) return "Niemand ausgewählt.";
    const teile = [];
    if (empf.verteiler.length) teile.push(`Verteiler: ${empf.verteiler.map((x) => x.name).join(", ")}`);
    if (n) teile.push(`${n === 1 ? "1 Person" : `${n} Personen`} ausgewählt`, `${empf.mit.length === 1 ? "1 bekommt" : `${empf.mit.length} bekommen`} die Mail${empf.verteiler.length ? " direkt" : ""}`);
    if (empf.ohne.length) teile.push(`ohne Mailadresse: ${empf.ohne.map((x) => x.rufname).join(", ")} – über Web-Link oder Aushang`);
    return teile.join(" · ") + ".";
  });

  // ---- Mail: Betreff und Text ----
  // Vorschlag passt sich dem Blatt an. Hat man selbst geschrieben, bleibt der
  // eigene Text – aber wechselt danach das Blatt, steht eine deutliche Warnung
  // da (sonst ginge z. B. „KW 50“ mit dem Blatt der KW 51 raus).
  let betreff = $state("");
  let text = $state("");
  let betreffVorlage = $derived(gueltig ? v.betreffVorschlag(daten, art, datum, optionen) : "");
  let textVorlage = $derived(gueltig ? v.textVorschlag(daten, art, datum, optionen) : "");
  // Je Feld: null = folgt dem Vorschlag; sonst der Vorschlag beim ersten eigenen Tippen.
  let selbstB = $state(null);
  let selbstT = $state(null);
  $effect(() => {
    const b = betreffVorlage;
    if (untrack(() => selbstB === null)) betreff = b;
  });
  $effect(() => {
    const t = textVorlage;
    if (untrack(() => selbstT === null)) text = t;
  });
  let veraltet = $derived((selbstB !== null && selbstB !== betreffVorlage) || (selbstT !== null && selbstT !== textVorlage));
  function vorschlagEinsetzen() {
    selbstB = selbstT = null;
    betreff = betreffVorlage;
    text = textVorlage;
    ansage = "Betreff und Text passen wieder zum Blatt.";
  }

  // ---- Mail: Weg ----
  let info = $state(null); // { system, eml, mailto } aus Rust
  let gemerkt = $state(v.wegLesen(speicher));
  onMount(async () => {
    try {
      info = await mailProgramm();
    } catch {
      info = { system: "unbekannt", eml: "", mailto: "" };
    }
  });
  let gemerktHier = $derived(info ? v.gemerkterWeg(gemerkt, info) : null);
  let autoWeg = $derived(info ? v.mailWeg(info, null) : null);
  let wegInfo = $derived(info ? v.mailWeg(info, gemerktHier) : null);
  function wegWaehlen(wert) {
    if (wert === "auto") v.wegVergessen(speicher);
    else v.wegMerken(speicher, wert, info);
    gemerkt = v.wegLesen(speicher);
  }

  // ---- Ablauf nach dem Klick ----
  // "form" -> (Entwurf) "nachfrage" | "offen"  bzw.  (Ersatzweg) "ersatz"
  let phase = $state("form");
  let pdfPfad = "";
  let link = $state(null); // Ergebnis von versand.mailLink
  let nachNein = $state(false);
  let zusatzFehler = $state("");
  let arbeitetZusatz = $state(false);
  let kopierFeld = $state(null); // { titel, inhalt } wenn die Zwischenablage nicht ging
  let phaseText = $state(null);

  async function zeigen(neu) {
    phase = neu;
    kopierFeld = null;
    await tick();
    phaseText?.focus();
  }

  function pruefen() {
    if (!ergebnis) throw new Error("Bitte ein Datum wählen.");
    if (!empf.mit.length && !empf.verteiler.length) throw new Error("Niemand in der Auswahl hat eine brauchbare Mailadresse. Bitte Empfänger wählen – oder „Nur als PDF speichern“.");
    if (!v.betreffSauber(betreff)) throw new Error("Bitte einen Betreff eingeben.");
    if (!info) throw new Error("Einen Moment – Dispo schaut noch nach deinem Mail-Programm.");
  }

  // Öffnen und den Vermerk dazu bauen. Blatt und Empfänger werden VORHER
  // festgehalten: Ein Team-Abgleich könnte sie währenddessen ändern. Beim
  // Wechsel auf den anderen Weg ersetzt der neue Vermerk den ersten.
  let vermerk = null;
  async function oeffnen(auf) {
    const blattRaus = ergebnis;
    const { mit, ohne, verteiler } = empf;
    const was = { art, datum, optionen };
    const fingerabdruck = await v.fingerabdruck(blattRaus);
    pdfPfad = await auf(blattRaus.dok, pdfName, [...verteiler, ...mit]);
    vermerk = v.vermerk({ ...was, fingerabdruck, empfaenger: mit.map((x) => x.id), ohne: ohne.map((x) => x.id), gruppen: verteiler.map((x) => x.id), weg: "mail", jetzt: new Date().toISOString() });
  }

  async function ersatzOeffnen(ausNein) {
    await oeffnen((dok, name, mit) => {
      link = v.mailLink(mit, betreff, text);
      return ersatzwegOeffnen(dok, name, link.url);
    });
    nachNein = ausNein;
    await zeigen("ersatz");
  }

  async function los() {
    if (phase === "form") {
      if (wie === "pdf") {
        if (!ergebnis) throw new Error("Bitte ein Datum wählen.");
        const pfad = await pdfSpeichern(ergebnis.dok, pdfName);
        // Abgebrochen: Fenster bleibt offen, nichts passiert.
        if (pfad) gespeichert(pfad);
        return;
      }
      pruefen();
      if (wegInfo.weg === "entwurf") {
        await oeffnen((dok, name, mit) => mailEntwurfOeffnen(dok, name, v.adressen(mit), v.betreffSauber(betreff), v.textSauber(text)));
        // Schon einmal mit „ja, PDF ist drin“ bestätigt: nicht jedes Mal fragen.
        await zeigen(gemerktHier === "entwurf" ? "offen" : "nachfrage");
      } else {
        await ersatzOeffnen(false);
      }
      return;
    }
    if (phase === "nachfrage") {
      v.wegMerken(speicher, "entwurf", info);
      gemerkt = v.wegLesen(speicher);
    }
    fertig();
  }

  // „Nein, kein PDF in der Mail“: ab jetzt Ersatzweg auf diesem Rechner.
  async function keinPdf() {
    zusatzFehler = "";
    arbeitetZusatz = true;
    try {
      await ersatzOeffnen(true);
      // Erst merken, wenn der Ersatzweg auch wirklich aufging.
      v.wegMerken(speicher, "ersatz", info);
      gemerkt = v.wegLesen(speicher);
    } catch (e) {
      zusatzFehler = e?.message ?? String(e);
    } finally {
      arbeitetZusatz = false;
    }
  }

  async function kopieren(titel, inhalt) {
    zusatzFehler = "";
    kopierFeld = null;
    try {
      await navigator.clipboard.writeText(inhalt);
      ansage = `${titel} kopiert – jetzt im Mail-Programm einfügen.`;
    } catch {
      // Zwischenablage gesperrt: zum Markieren und Kopieren hinstellen.
      kopierFeld = { titel, inhalt };
      await tick();
      const feld = document.getElementById("dp-kopie");
      feld?.focus();
      feld?.select();
    }
  }

  function fertig() {
    gespeichert(pdfPfad, `Mail vorbereitet (an ${v.empfaengerZahl(vermerk)}) – abschicken im Mail-Programm. PDF: ${pdfPfad}`, vermerk);
  }

  let knopf = $derived(
    phase === "form" ? (wie === "pdf" ? "Speichern unter …" : "Mail vorbereiten …") : phase === "nachfrage" ? "Ja, das PDF ist drin" : "Fertig"
  );
</script>

<Dialog
  {titel}
  {knopf}
  breit
  speichern={los}
  schliessen={phase === "form" ? schliessen : fertig}
  ohneAbbrechen={phase !== "form"}
>
  {#if phase === "form"}
    <div class="teil">
      <h3>Was?</h3>
      <fieldset class="arten">
        <legend class="nur-vorleser">Blatt</legend>
        <label><input type="radio" name="dp-art" value="woche" bind:group={art} /> Wochendispo (Querformat)</label>
        <label><input type="radio" name="dp-art" value="tag" bind:group={art} /> Tagesdispo (Hochformat)</label>
        <label><input type="radio" name="dp-art" value="probeplan" bind:group={art} /> Probeplan der Woche – Ablauf der Proben mit Anwesenheitszeiten (Querformat)</label>
      </fieldset>

      {#if art === "probeplan"}
        <div class="feld">
          <label for="dp-prod">Produktion</label>
          <select id="dp-prod" bind:value={produktion}>
            <option value="">Alle Produktionen</option>
            {#each produktionen as x (x.id)}<option value={x.id}>{x.titel}{x.archiviert ? " (archiviert)" : ""}</option>{/each}
          </select>
        </div>
        {#if probeplanUngespeichert}
          <p class="hinweis">
            Auf der Seite „Probeplan“ liegt noch ein ungespeicherter Ablauf. Aufs Blatt kommt nur, was gespeichert ist – soll die Änderung mit,
            speichere sie dort zuerst.
          </p>
        {/if}
      {/if}

      <div class="feld">
        <label for="dp-datum">{art === "tag" ? "Tag" : "Ein Tag aus der Woche"}</label>
        <input id="dp-datum" type="date" bind:value={datum} aria-describedby="dp-was" />
        <p class="leise-text klein" id="dp-was" aria-live="polite">
          {#if !gueltig}
            Bitte ein Datum wählen.
          {:else if art === "tag"}
            {p.tagLang(datum)}: {anzahlText(ergebnis.anzahl)}.
          {:else}
            KW {p.kalenderwoche(woche)} ({p.wochenTitel(woche)}): {anzahlText(ergebnis.anzahl)}.
          {/if}
        </p>
      </div>

      <fieldset class="arten">
        <legend>Auch zeigen</legend>
        <label><input type="checkbox" bind:checked={entwuerfe} /> Entwürfe (stehen dann als „(Entwurf)“ da)</label>
        <label><input type="checkbox" bind:checked={abgesagte} /> Abgesagte {art === "probeplan" ? "Proben" : "Termine"} (als „ABGESAGT“)</label>
      </fieldset>

      <div class="zeile">
        <button type="button" class="knopf-2" onclick={anzeigen} disabled={zeigtAn || !gueltig} aria-describedby="dp-anzeigen-h">{zeigtAn ? "Bitte warten …" : "Anzeigen"}</button>
        <span class="leise-text klein" id="dp-anzeigen-h">öffnet das Blatt im PDF-Programm – nichts wird gespeichert oder verschickt.</span>
      </div>
      {#if anzeigeFehler}<div class="fehler" role="alert">{anzeigeFehler}</div>{/if}

      <fieldset class="arten">
        <legend>Und dann?</legend>
        <label><input type="radio" name="dp-wie" value="mail" bind:group={wie} /> Per Mail verschicken (Entwurf im Mail-Programm, mit dem PDF)</label>
        <label><input type="radio" name="dp-wie" value="pdf" bind:group={wie} /> Nur als PDF speichern (z. B. zum Aushängen)</label>
      </fieldset>
    </div>

    {#if wie === "mail"}
      <div class="teil">
        <h3>An wen?</h3>
        <div class="schnell">
          <div class="feld">
            <label for="dp-schnell">Schnellwahl</label>
            <select id="dp-schnell" bind:value={schnell}>
              {#each schnellListe as e (e.schluessel)}<option value={e.schluessel}>{e.text}</option>{/each}
            </select>
          </div>
          <button type="button" class="knopf-2" onclick={schnellwahlUebernehmen}>Nur diese ankreuzen</button>
          <button type="button" class="knopf-2" onclick={schnellwahlDazu} disabled={schnell === "niemand"}>Dazu ankreuzen</button>
        </div>
        {#if auswahlHinweis}<p class="hinweis">{auswahlHinweis}</p>{/if}

        <fieldset class="leute" aria-describedby="dp-summe">
          <legend class="nur-vorleser">Empfänger</legend>
          {#if aktive.length || verteilerGruppen.length}
            <ul>
              {#each verteilerGruppen as x (x.id)}
                <li>
                  <label>
                    <input type="checkbox" checked={gruppen.includes(x.id)} onchange={(e) => gruppeUmschalten(x.id, e.currentTarget.checked)} />
                    <span><b>Gruppe {x.name}</b></span>
                    <span class="adresse leise-text">{x.verteiler} (Verteiler)</span>
                  </label>
                </li>
              {/each}
              {#each aktive as x (x.id)}
                {@const ai = adressInfo.get(x.id)}
                <li>
                  <label>
                    <input type="checkbox" checked={gewaehlt.includes(x.id)} onchange={(e) => umschalten(x.id, e.currentTarget.checked)} />
                    <span>{x.rufname}{x.name ? ` (${x.name})` : ""}</span>
                    <span class="adresse leise-text">{empf.ueber.has(x.id) ? `bekommt den Plan über den Verteiler „${empf.ueber.get(x.id)}“` : ai?.email ?? `${ai?.grund ?? "keine Mailadresse"} – bekommt den Plan über Web-Link oder Aushang`}</span>
                  </label>
                </li>
              {/each}
            </ul>
          {:else}
            <p class="leise-text klein">Noch keine Personen angelegt (Bestand → Personen).</p>
          {/if}
        </fieldset>
        <p class="klein summe" id="dp-summe">{zusammenfassung}</p>
        <p class="leise-text klein">Alle stehen in der Mail unter „Bcc“ – so sieht niemand die Adressen der anderen.</p>
      </div>

      <div class="teil">
        <h3>Mail</h3>
        {#if entwuerfe}<p class="hinweis">{v.entwurfWarnung(optionen)}</p>{/if}
        <div class="feld">
          <label for="dp-betreff">Betreff</label>
          <input id="dp-betreff" bind:value={betreff} oninput={() => (selbstB ??= betreffVorlage)} maxlength={v.BETREFF_MAX} />
        </div>
        <div class="feld">
          <label for="dp-text">Text</label>
          <textarea id="dp-text" rows="7" bind:value={text} oninput={() => (selbstT ??= textVorlage)} maxlength={v.TEXT_MAX}></textarea>
        </div>
        {#if veraltet}
          <div class="hinweis zeile">
            <span>Du hast Betreff oder Text selbst geändert – seitdem hat das Blatt gewechselt. Passen Zeitraum und Text noch?</span>
            <button type="button" class="knopf-2" onclick={vorschlagEinsetzen}>Vorschlag neu einsetzen</button>
          </div>
        {/if}

        <div class="feld weg">
          <label for="dp-weg">So kommt die Mail zustande</label>
          <select id="dp-weg" value={gemerktHier ?? "auto"} onchange={(e) => wegWaehlen(e.currentTarget.value)} disabled={!info} aria-describedby="dp-weg-text">
            <option value="auto">Automatisch{autoWeg ? (autoWeg.weg === "entwurf" ? " – Entwurf mit PDF" : " – Mail-Fenster + Ordner") : ""}</option>
            <option value="entwurf">Fertiger Entwurf mit dem PDF im Anhang</option>
            <option value="ersatz">Mail-Fenster ohne Anhang + Ordner mit dem PDF</option>
          </select>
          <p class="leise-text klein" id="dp-weg-text">
            {#if !wegInfo}
              Dispo schaut nach deinem Mail-Programm …
            {:else}
              Dein Mail-Programm: {wegInfo.programm === "unbekannt" ? "nicht erkannt" : wegInfo.programm}.
              {#if wegInfo.weg === "entwurf"}
                Dispo öffnet dort einen fertigen Entwurf mit dem PDF im Anhang.
              {:else}
                Dispo öffnet ein Mail-Fenster (ohne Anhang) und zeigt dir das PDF im Ordner – du ziehst es in die Mail.
              {/if}
            {/if}
          </p>
        </div>
      </div>
    {/if}

    <p class="leise-text klein">
      {#if art === "probeplan"}
        Aufs Blatt kommen nur Zeit, Produktion, Ort, die Blöcke (Szenen, Inhalt, Hinweis), die Rufnamen, noch offene Rollen und die Anwesenheitszeiten – so, wie
        die Abläufe gespeichert sind. Interne Notizen (an der Probe und an Blöcken), Warnungen, Abwesenheitsgründe und Kontaktdaten bleiben in Dispo.
      {:else}
        Aufs Blatt kommen nur Zeit, Art, Produktion, Titel, Ort, die Rufnamen, noch offene Rollen und der Hinweis für Mitwirkende. Interne Notizen,
        Warnungen, Abwesenheitsgründe und Kontaktdaten bleiben in Dispo.
      {/if}
      {#if wie === "mail"}
        Dispo schickt selbst nichts übers Netz: Es legt die Mail als Entwurf in dein Mail-Programm – abschicken tust du, nachdem du alles gesehen hast.
      {:else}
        Die Datei speicherst du selbst.
      {/if}
    </p>
  {:else if phase === "nachfrage" || phase === "offen"}
    <p tabindex="-1" bind:this={phaseText} class="gross">
      {wegInfo?.programm && wegInfo.programm !== "unbekannt" ? wegInfo.programm : "Dein Mail-Programm"} sollte jetzt einen Mail-Entwurf zeigen. Prüf Empfänger,
      Text und Anhang – und schick ihn dort ab.
    </p>
    {#if phase === "nachfrage"}
      <p><b>Ist das PDF in der Mail?</b> Deine Antwort merkt sich Dispo für diesen Computer.</p>
      <div class="zeile">
        <button type="button" class="knopf-2" onclick={keinPdf} disabled={arbeitetZusatz}>{arbeitetZusatz ? "Bitte warten …" : "Nein – anderen Weg nehmen"}</button>
      </div>
    {:else}
      <div class="zeile">
        <button type="button" class="knopf-2" onclick={keinPdf} disabled={arbeitetZusatz}>{arbeitetZusatz ? "Bitte warten …" : "Hat nicht geklappt? Anderen Weg nehmen"}</button>
      </div>
    {/if}
    {#if zusatzFehler}<div class="fehler" role="alert">{zusatzFehler}</div>{/if}
  {:else if phase === "ersatz"}
    <div tabindex="-1" bind:this={phaseText} class="gross">
      {#if nachNein}<p><b>Schließ zuerst den Entwurf ohne PDF – ohne ihn abzuschicken.</b></p>{/if}
      <p>
        Ein neues Mail-Fenster ist offen{link?.mitAdressen ? " (Empfänger im Bcc, Betreff, Text)" : " (Betreff und Text)"}. Daneben zeigt der Ordner das PDF
        markiert: <b>Zieh das PDF in das Mail-Fenster</b> und schick die Mail dort ab.
      </p>
    </div>
    {#if link && !link.mitAdressen}
      <p class="hinweis">
        Für den Mail-Link sind es zu viele Adressen. Kopier sie und füge sie im Mail-Fenster ins Feld <b>Bcc</b> ein (nicht „An“ – sonst sehen alle alle Adressen).
      </p>
    {/if}
    {#if link?.textGekuerzt}
      <p class="hinweis">Der Text war für den Mail-Link zu lang und ist gekürzt. Kopier ihn und ersetze ihn im Mail-Fenster.</p>
    {/if}
    <div class="zeile">
      <button type="button" class={link && !link.mitAdressen ? "knopf" : "knopf-2"} onclick={() => kopieren("Adressen", v.adressenText([...empf.verteiler, ...empf.mit]))}>Adressen kopieren</button>
      {#if link?.textGekuerzt}<button type="button" class="knopf-2" onclick={() => kopieren("Text", v.textSauber(text))}>Text kopieren</button>{/if}
    </div>
    {#if kopierFeld}
      <div class="feld">
        <label for="dp-kopie">{kopierFeld.titel} zum Kopieren (Strg+C)</label>
        <textarea id="dp-kopie" rows="3" readonly value={kopierFeld.inhalt}></textarea>
      </div>
    {/if}
    {#if zusatzFehler}<div class="fehler" role="alert">{zusatzFehler}</div>{/if}
    <p class="leise-text klein">Der Ordner liegt nur auf diesem Computer; Dispo räumt ihn nach einer Woche von selbst auf.</p>
  {/if}
  <p class="nur-vorleser" aria-live="polite">{ansage}</p>
</Dialog>

<style>
  .teil{border-top:1px solid var(--n-rand);padding-top:10px;margin-top:4px}
  .teil:first-of-type{border-top:0;padding-top:0;margin-top:0}
  h3{font-size:var(--fs-md, 1rem);margin:0 0 8px}
  .arten{border:0;padding:0;margin:0 0 12px;display:flex;flex-direction:column;gap:4px}
  .arten legend{font-weight:600;margin-bottom:4px;padding:0}
  .arten label{display:flex;align-items:center;gap:8px;font-weight:400}
  .leise-text{color:var(--n-text-2);font-weight:400}
  .klein{font-size:var(--fs-sm);margin:4px 0 0}
  #dp-datum{max-width:200px}
  .schnell{display:flex;align-items:flex-end;gap:8px;flex-wrap:wrap}
  .schnell .feld{flex:1 1 260px;margin-bottom:12px}
  .schnell button{margin-bottom:12px}
  .leute{border:1px solid var(--n-rand);border-radius:var(--radius);padding:4px 8px;margin:0;max-height:220px;overflow-y:auto}
  .leute ul{list-style:none;margin:0;padding:0}
  .leute li label{display:flex;align-items:baseline;gap:8px;padding:3px 0;font-weight:400;flex-wrap:wrap}
  .leute input{flex:none}
  .adresse{font-size:var(--fs-sm);overflow-wrap:anywhere}
  .summe{margin:6px 0 2px}
  .zeile{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:12px}
  .hinweis.zeile{justify-content:space-between}
  .weg{margin-top:4px}
  .gross{outline:none}
  .gross p{margin:0 0 10px}
  p.gross{margin:0 0 10px}
</style>
