<script>
  // Gemeinsames Fenster „erstellen oder verschicken“ für alle Blätter, die
  // „Pläne & Versand“ kennt (herausgelöst in H3b aus DispoPdfFenster; Plan:
  // docs-intern/dispo-plaene-senden-plan.md). WAS aufs Blatt kommt, bestimmt
  // das Fenster darum herum (DispoPdfFenster, MappeFenster, SpielplanFenster) – hier steht, was
  // für jedes Blatt gleich ist: Anzeigen, „Und dann?“, AN WEN, MAIL und der
  // Ablauf nach dem Klick. Die Regeln dazu stehen in versand.js.
  //
  // Dispo schickt SELBST NICHTS übers Netz: Rust legt PDF und Mail-Entwurf in
  // einen Ordner auf diesem Rechner und öffnet sie im Mail-Programm. Abschicken
  // tut der Mensch, nachdem er alles gesehen hat. Klappt der Entwurf mit
  // Anhang nicht (manche Mail-Programme), gibt es den Ersatzweg: Mail-Fenster
  // ohne Anhang + Ordner mit dem markierten PDF.
  //
  // Geht ein Mail-Entwurf auf, entsteht der Vermerk „vorbereitet“ (S4) – mit
  // dem Fingerabdruck GENAU des Blatts, das in die Mail kam. Gespeichert wird
  // er auf der Seite „Pläne & Versand“ (gespeichert). „Nur als PDF speichern“
  // und „Anzeigen“ schreiben keinen: Da ging nichts an jemanden.
  import { onMount, tick, untrack } from "svelte";
  import Dialog from "./Dialog.svelte";
  import * as v from "./versand.js";
  import { alleGruppen, alsZeile, externeVon, mitglieder, ueberVerteiler } from "./personengruppen.js";
  import { pdfSpeichern } from "./tresor.js";
  import { mailProgramm, mailEntwurfOeffnen, ersatzwegOeffnen, pdfAnzeigen } from "./versandBefehle.js";

  // art, datum, optionen: wie im Vermerk (versand.js).
  // blatt: null (Angaben fehlen, dann gilt fehltText) oder
  //   { schluessel, dok, name, fingerabdruck: () => Promise }
  //   schluessel: gleicher Wert = dasselbe Blatt (die Empfänger bleiben).
  // speicherArten: statt „Nur als PDF speichern“ mehrere Formate (Spielplan):
  //   [{ wert, text, speichern: async () => Pfad | "" }]. Dann bleibt das Fenster
  //   nach dem Speichern offen: Oft braucht man gleich noch ein zweites Format.
  // gastgeber: nur bei der Gastspiel-Mappe (versand.gastgeberFuer), sonst null.
  // was, aufsBlatt: Abschnitt „Was?“ und der Satz, was aufs Blatt darf.
  // vorgabe („Neu verschicken“, S4): { empfaenger, gruppen, gastgeber } eines Vermerks, sonst null.
  // gespeichert(pfad, satz, vermerk): vermerk nur nach einem Mail-Entwurf.
  let { daten, titel, art, datum, optionen, blatt, fehltText, anzeigeHinweis, was, aufsBlatt, gastgeber = null, speicherArten = null, vorgabe = null, schliessen, gespeichert } = $props();

  // Nur für den gemerkten Mail-Weg dieses Rechners (siehe versand.wegLesen).
  const speicher = (() => {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  })();

  // ---- Anzeigen (H2a, Nutzer 07.12.2026): ansehen, ohne zu speichern oder zu verschicken ----
  let zeigtAn = $state(false);
  let anzeigeFehler = $state("");
  async function anzeigen() {
    anzeigeFehler = "";
    if (!blatt) {
      anzeigeFehler = fehltText;
      return;
    }
    zeigtAn = true;
    try {
      await pdfAnzeigen(daten, blatt.dok, blatt.name);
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
  // Was beim Verschicken dieses Blatts gilt, steht in versand.regeln().
  // Die Mappe enthält Kontakte und Unterkunft: Vorgeschlagen sind nur
  // Gastgeber und Reiseteam. Darum weder Schnellwahl („Ganzes Haus“) noch
  // Verteiler, bei denen Dispo nicht sieht, wer darauf steht. Andere Personen
  // gibt es nur einzeln und aufgeklappt.
  let regel = $derived(v.regeln(art));
  let begrenzt = $derived(!regel.schnellwahl);
  let vorgeschlagen = $derived(new Set(begrenzt && blatt ? v.vorschlag(daten, art, datum, optionen) : []));
  let zuerst = $derived(begrenzt ? aktive.filter((x) => vorgeschlagen.has(x.id)) : aktive);
  let andere = $derived(begrenzt ? aktive.filter((x) => !vorgeschlagen.has(x.id)) : []);
  let anGastgeber = $state(untrack(() => vorgabe?.gastgeber ?? true));
  let gastgeberDabei = $derived(anGastgeber && !!gastgeber?.email);
  // Gruppen mit Verteileradresse oder Leuten von außerhalb (nur beim
  // Spielplan) stehen als eigene Zeile über den Personen.
  let zeilenGruppen = $derived(begrenzt ? [] : alleGruppen(daten).filter((g) => alsZeile(g, regel.extern)));
  let ohneExterne = $derived(regel.extern && !alleGruppen(daten).some((g) => externeVon(g).length));
  // Hat niemand eine brauchbare Adresse, ist „nur speichern“ vorgewählt.
  // Ebenso beim Spielplan, solange es keine Gruppe dafür gibt.
  let wie = $state(untrack(() => (zeilenGruppen.length || gastgeber?.email || ((regel.vorschlag || vorgabe) && (begrenzt ? zuerst : aktive).some((x) => adressInfo.get(x.id)?.email)) ? "mail" : "pdf")));

  // ---- An wen? ----
  let schnellListe = $derived(v.schnellwahlListe(daten, art));
  let schnell = $state(untrack(() => schnellListe[0].schluessel));
  let quelle = $state({ art: untrack(() => (regel.vorschlag ? "vorschlag" : "niemand")) }); // null = Häkchen von Hand gesetzt
  let gewaehlt = $state([]);
  let andereOffen = $state(untrack(() => begrenzt && !!vorgabe && vorgabe.empfaenger.some((id) => !vorgeschlagen.has(id))));
  let gruppen = $state([]); // angekreuzte Gruppen-Zeilen
  let auswahlHinweis = $state("");
  let ansage = $state(""); // für Vorleseprogramme

  // Wechselt das Blatt (blatt.schluessel), passen die Empfänger sich an.
  let schluessel = $derived(blatt?.schluessel ?? "");
  let blattVorher = "";
  $effect(() => {
    const b = schluessel;
    if (!b || b === blattVorher) return;
    const erstes = !blattVorher;
    blattVorher = b;
    untrack(() => {
      if (erstes && vorgabe) {
        gewaehlt = vorgabe.empfaenger;
        gruppen = vorgabe.gruppen ?? [];
        quelle = null;
        auswahlHinweis = `Angekreuzt sind alle vom letzten Mal${regel.vorschlag ? " und dazu alle, die jetzt auf dem Blatt stehen" : ""}.`;
        return;
      }
      const r = v.auswahlNachWechsel(daten, quelle, art, datum, optionen);
      const rGruppen = v.gruppenFuer(daten, r.quelle, art);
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
  // "3 Personen, 34 Adressen von außerhalb und 1 Verteiler"
  function zahlText(ids, gruppenIds) {
    const e = v.empfaengerMitGruppen(daten, ids, gruppenIds, art);
    return v.empfaengerZahl({ empfaenger: [...new Set([...ids, ...e.durchGruppe.keys()])], gruppen: e.verteiler, externe: e.externe.map((x) => ({ zahl: x.adressen.length })) });
  }
  function schnellwahlUebernehmen() {
    const e = schnellListe.find((x) => x.schluessel === schnell);
    if (!e || !blatt) return;
    quelle = e.quelle;
    gewaehlt = v.auswahlFuer(daten, e.quelle, art, datum, optionen);
    gruppen = v.gruppenFuer(daten, e.quelle, art);
    auswahlHinweis = "";
    ansage = `${e.text}: ${zahlText(gewaehlt, gruppen)} ausgewählt.`;
  }
  // „Alle auf dem Blatt und die Leitung“: ergänzen statt ersetzen.
  function schnellwahlDazu() {
    const e = schnellListe.find((x) => x.schluessel === schnell);
    if (!e || !blatt) return;
    const neue = v.auswahlFuer(daten, e.quelle, art, datum, optionen).filter((id) => !gewaehlt.includes(id));
    const neueGruppen = v.gruppenFuer(daten, e.quelle, art).filter((id) => !gruppen.includes(id));
    quelle = v.quelleDazu(quelle, e.quelle);
    gewaehlt = [...gewaehlt, ...neue];
    gruppen = [...gruppen, ...neueGruppen];
    auswahlHinweis = "";
    ansage = `${e.text}: ${zahlText(neue, neueGruppen)} dazu angekreuzt, zusammen ${zahlText(gewaehlt, gruppen)}.`;
  }

  let empf = $derived(v.empfaengerMitGruppen(daten, gewaehlt, gruppen, art));
  // Alle, deren Adresse in die Mail kommt.
  let an = $derived([...(gastgeberDabei ? [{ email: gastgeber.email }] : []), ...empf.verteiler, ...empf.externe.flatMap((x) => x.adressen), ...empf.mit]);
  let zusammenfassung = $derived.by(() => {
    const n = new Set([...gewaehlt, ...empf.durchGruppe.keys()]).size;
    if (!n && !empf.verteiler.length && !empf.externe.length && !gastgeberDabei) return "Niemand ausgewählt.";
    const teile = [];
    if (gastgeberDabei) teile.push("Gastgeber");
    if (empf.verteiler.length) teile.push(`Verteiler: ${empf.verteiler.map((x) => x.name).join(", ")}`);
    for (const x of empf.externe) teile.push(`${x.name}: ${x.adressen.length === 1 ? "1 Adresse" : `${x.adressen.length} Adressen`} von außerhalb`);
    if (n) teile.push(`${n === 1 ? "1 Person" : `${n} Personen`} ausgewählt`, `${empf.mit.length}${gastgeberDabei || empf.externe.length ? " davon" : ""} ${empf.mit.length === 1 ? "bekommt" : "bekommen"} die Mail${empf.verteiler.length ? " direkt" : ""}`);
    if (empf.ohne.length) teile.push(`ohne Mailadresse: ${empf.ohne.map((x) => x.rufname).join(", ")} – ${regel.ohneAdresse}`);
    return teile.join(" · ") + ".";
  });

  // ---- Mail: Betreff und Text ----
  // Vorschlag passt sich dem Blatt an. Hat man selbst geschrieben, bleibt der
  // eigene Text – aber wechselt danach das Blatt, steht eine deutliche Warnung
  // da (sonst ginge z. B. „KW 50“ mit dem Blatt der KW 51 raus).
  let betreff = $state("");
  let text = $state("");
  let betreffVorlage = $derived(blatt ? v.betreffVorschlag(daten, art, datum, optionen) : "");
  let textVorlage = $derived(blatt ? v.textVorschlag(daten, art, datum, optionen) : "");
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
    if (!blatt) throw new Error(fehltText);
    if (!an.length) throw new Error("Niemand in der Auswahl hat eine brauchbare Mailadresse. Bitte Empfänger wählen – oder die Datei nur speichern.");
    if (!v.betreffSauber(betreff)) throw new Error("Bitte einen Betreff eingeben.");
    if (!info) throw new Error("Einen Moment – Dispo schaut noch nach deinem Mail-Programm.");
  }

  // Öffnen und den Vermerk dazu bauen. Blatt und Empfänger werden VORHER
  // festgehalten: Ein Team-Abgleich könnte sie währenddessen ändern. Beim
  // Wechsel auf den anderen Weg ersetzt der neue Vermerk den ersten.
  let vermerk = null;
  async function oeffnen(auf) {
    const blattRaus = blatt;
    const { mit, ohne, verteiler, externe } = empf;
    const adressaten = an;
    const was = { art, datum, optionen, gastgeber: gastgeberDabei };
    const fingerabdruck = await blattRaus.fingerabdruck();
    pdfPfad = await auf(blattRaus.dok, blattRaus.name, adressaten);
    vermerk = v.vermerk({ ...was, fingerabdruck, empfaenger: mit.map((x) => x.id), ohne: ohne.map((x) => x.id), gruppen: verteiler.map((x) => x.id), externe: externe.map((x) => ({ gruppe_id: x.id, zahl: x.adressen.length })), weg: "mail", rechner: daten.team?.geraet_name ?? "", jetzt: new Date().toISOString() });
  }

  async function ersatzOeffnen(ausNein) {
    await oeffnen((dok, name, mit) => {
      link = v.mailLink(mit, betreff, text);
      return ersatzwegOeffnen(daten, dok, name, link.url);
    });
    nachNein = ausNein;
    await zeigen("ersatz");
  }

  let gemerkterPfad = $state(""); // „Gespeichert: …“, wenn das Fenster offen bleibt
  let pfadFeld = $state(null);
  async function los() {
    gemerkterPfad = "";
    if (phase === "form") {
      if (wie !== "mail") {
        if (!blatt) throw new Error(fehltText);
        if (speicherArten) {
          gemerkterPfad = (await speicherArten.find((x) => x.wert === wie).speichern()) || "";
          // Auf kleinen Bildschirmen läge die Meldung sonst hinter der Knopfzeile.
          await tick();
          if (gemerkterPfad) pfadFeld?.scrollIntoView({ block: "center" });
          return;
        }
        const pfad = await pdfSpeichern(daten, blatt.dok, blatt.name);
        // Abgebrochen: Fenster bleibt offen, nichts passiert.
        if (pfad) gespeichert(pfad);
        return;
      }
      pruefen();
      if (wegInfo.weg === "entwurf") {
        await oeffnen((dok, name, mit) => mailEntwurfOeffnen(daten, dok, name, v.adressen(mit), v.betreffSauber(betreff), v.textSauber(text)));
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
    phase === "form" ? (wie === "mail" ? "Mail vorbereiten …" : "Speichern unter …") : phase === "nachfrage" ? "Ja, das PDF ist drin" : "Fertig"
  );
</script>

{#snippet zeile(x)}
  {@const ai = adressInfo.get(x.id)}
  <li>
    <label>
      <input type="checkbox" checked={gewaehlt.includes(x.id)} onchange={(e) => umschalten(x.id, e.currentTarget.checked)} />
      <span>{x.rufname}{x.name ? ` (${x.name})` : ""}</span>
      <span class="adresse leise-text">
        {#if empf.ueber.has(x.id)}bekommt den Plan über den Verteiler „{empf.ueber.get(x.id)}“{:else if ai?.email}{ai.email}{#if empf.durchGruppe.has(x.id)}{" "}– dabei über die Gruppe „{empf.durchGruppe.get(x.id)}“{/if}{:else}{ai?.grund ?? "keine Mailadresse"} – {regel.ohneAdresse.startsWith("über") ? "bekommt den Plan " : ""}{regel.ohneAdresse}{/if}
      </span>
    </label>
  </li>
{/snippet}

<Dialog
  {titel}
  {knopf}
  breit
  speichern={los}
  schliessen={phase === "form" ? schliessen : fertig}
  abbrechen={speicherArten ? "Schließen" : "Abbrechen"}
  ohneAbbrechen={phase !== "form"}
>
  {#if phase === "form"}
    <div class="teil">
      <h3>Was?</h3>
      {@render was()}

      <div class="zeile">
        <button type="button" class="knopf-2" onclick={anzeigen} disabled={zeigtAn || !blatt} aria-describedby="dp-anzeigen-h">{zeigtAn ? "Bitte warten …" : "Anzeigen"}</button>
        <span class="leise-text klein" id="dp-anzeigen-h">{anzeigeHinweis}</span>
      </div>
      {#if anzeigeFehler}<div class="fehler" role="alert">{anzeigeFehler}</div>{/if}

      <fieldset class="arten">
        <legend>Und dann?</legend>
        <label><input type="radio" name="dp-wie" value="mail" bind:group={wie} /> Per Mail verschicken (Entwurf im Mail-Programm, mit dem PDF)</label>
        {#if speicherArten}
          {#each speicherArten as x (x.wert)}
            <label><input type="radio" name="dp-wie" value={x.wert} bind:group={wie} /> {x.text}</label>
          {/each}
        {:else}
          <label><input type="radio" name="dp-wie" value="pdf" bind:group={wie} /> Nur als PDF speichern{begrenzt ? "" : " (z. B. zum Aushängen)"}</label>
        {/if}
      </fieldset>
    </div>

    {#if wie === "mail"}
      <div class="teil">
        <h3>An wen?</h3>
        {#if begrenzt}
          <p class="leise-text klein">Vorgeschlagen sind die Ansprechperson des Gastgebers und das Reiseteam. Die Mappe enthält Kontakte und Unterkunft – schick sie nur Leuten, die sie brauchen.</p>
        {:else}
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
        {/if}
        {#if ohneExterne}
          <p class="leise-text klein nach-schnell">Für Presse oder Freundeskreis: Leg auf der Seite „Personen“ eine Personengruppe „Nur für den Spielplan“ an – sie steht dann hier.</p>
        {/if}
        {#if auswahlHinweis}<p class="hinweis">{auswahlHinweis}</p>{/if}

        <fieldset class="leute" aria-describedby="dp-summe">
          <legend class="nur-vorleser">Empfänger</legend>
          {#if zuerst.length || zeilenGruppen.length || gastgeber}
            <ul>
              {#if gastgeber}
                <li>
                  <label>
                    <input type="checkbox" checked={gastgeberDabei} disabled={!gastgeber.email} onchange={(e) => (anGastgeber = e.currentTarget.checked)} />
                    <span><b>Gastgeber</b>{gastgeber.name ? ` (${gastgeber.name})` : ""}</span>
                    <span class="adresse leise-text">{gastgeber.email ?? gastgeber.grund}</span>
                  </label>
                </li>
              {/if}
              {#each zeilenGruppen as x (x.id)}
                {@const nExterne = regel.extern ? externeVon(x).length : 0}
                {@const eigene = ueberVerteiler(x) ? 0 : mitglieder(daten, x).length}
                <li>
                  <label>
                    <input type="checkbox" checked={gruppen.includes(x.id)} onchange={(e) => gruppeUmschalten(x.id, e.currentTarget.checked)} />
                    <span><b>Gruppe {x.name}</b></span>
                    <span class="adresse leise-text">{[ueberVerteiler(x) ? `${x.verteiler} (Verteiler)` : "", nExterne ? `${nExterne === 1 ? "1 Adresse" : `${nExterne} Adressen`} von außerhalb` : "", eigene ? `${eigene === 1 ? "1 Person" : `${eigene} Personen`} aus dem Haus` : ""].filter(Boolean).join(" + ")}</span>
                  </label>
                </li>
              {/each}
              {#each zuerst as x (x.id)}{@render zeile(x)}{/each}
            </ul>
            {#if begrenzt && !zuerst.length}<p class="leise-text klein">Noch kein Reiseteam: In den Terminen dieses Gastspiels auf der Mappe steht niemand.</p>{/if}
          {:else if !andere.length}
            <p class="leise-text klein">Noch keine Personen angelegt (Bestand → Personen).</p>
          {/if}
          {#if andere.length}
            <details class="andere" bind:open={andereOffen}>
              <summary>Andere Personen, die nicht mitreisen ({andere.length})</summary>
              <ul>{#each andere as x (x.id)}{@render zeile(x)}{/each}</ul>
            </details>
          {/if}
        </fieldset>
        <p class="klein summe" id="dp-summe">{zusammenfassung}</p>
        <p class="leise-text klein">Alle stehen in der Mail unter „Bcc“ – so sieht niemand die Adressen der anderen.</p>
      </div>

      <div class="teil">
        <h3>Mail</h3>
        {#if optionen.entwuerfe}<p class="hinweis">{v.entwurfWarnung(optionen)}</p>{/if}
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
      {@render aufsBlatt()}
      {#if wie === "mail"}
        Dispo schickt selbst nichts übers Netz: Es legt die Mail als Entwurf in dein Mail-Programm – abschicken tust du, nachdem du alles gesehen hast.
        {#if begrenzt}Eine Kopie bleibt dabei etwa 7 Tage unverschlüsselt in Dispos eigenem Ordner auf diesem Computer.{/if}
      {:else}
        Die Datei speicherst du selbst.
      {/if}
    </p>
    {#if speicherArten}<p class="meldung" role="status" bind:this={pfadFeld}>{gemerkterPfad ? `Gespeichert: ${gemerkterPfad}` : ""}</p>{/if}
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
      <button type="button" class={link && !link.mitAdressen ? "knopf" : "knopf-2"} onclick={() => kopieren("Adressen", v.adressenText(an))}>Adressen kopieren</button>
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
  .nach-schnell{margin:-4px 0 10px}
  .meldung{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text);border-radius:var(--radius);padding:8px 10px;font-size:var(--fs-sm);margin:10px 0 0;overflow-wrap:anywhere}
  .meldung:empty{padding:0;margin:0;background:none}
  .schnell{display:flex;align-items:flex-end;gap:8px;flex-wrap:wrap}
  .schnell .feld{flex:1 1 260px;margin-bottom:12px}
  .schnell button{margin-bottom:12px}
  .leute{border:1px solid var(--n-rand);border-radius:var(--radius);padding:4px 8px;margin:0;max-height:220px;overflow-y:auto}
  .leute ul{list-style:none;margin:0;padding:0}
  .leute li label{display:flex;align-items:baseline;gap:8px;padding:3px 0;font-weight:400;flex-wrap:wrap}
  .leute input{flex:none}
  .andere{margin:4px 0}
  .andere summary{cursor:pointer;width:fit-content;font-size:var(--fs-sm)}
  .adresse{font-size:var(--fs-sm);overflow-wrap:anywhere}
  .summe{margin:6px 0 2px}
  .zeile{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:12px}
  .hinweis.zeile{justify-content:space-between}
  .weg{margin-top:4px}
  .gross{outline:none}
  .gross p{margin:0 0 10px}
  p.gross{margin:0 0 10px}
</style>
