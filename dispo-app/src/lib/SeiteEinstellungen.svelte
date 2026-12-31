<script>
  // Seite "Einstellungen": alles Einstellbare an einem Ort.
  //
  // Zwei Gruppen, weil sie sich verschieden verhalten:
  // - "Für diese Organisation" steht in der verschlüsselten Planung. Es kommt
  //   also mit jeder Sicherung mit (Grenzwerte, Name).
  // - "Auf diesem Computer" gilt nur hier (ohne Passwort öffnen, Version).
  //
  // Die Verbindungen zu anderen Programmen sind großteils nur angekündigt.
  // Eingebaut: die Karte „Team“ (TeamVerbindung.svelte, seit D3) und die
  // Kopplung mit Antrag 3000 auf diesem Computer (VerbindungAntrag.svelte, D5-3).
  import { onMount, tick } from "svelte";
  import RegelnFelder from "./RegelnFelder.svelte";
  import TeamVerbindung from "./TeamVerbindung.svelte";
  import Zahl from "../../../gemeinsam/oberflaeche/Zahl.svelte";
  import { anfragenText, zuDenAnfragen } from "./anfragenHinweis.js";
  import VerbindungAntrag from "./VerbindungAntrag.svelte";
  // Kopplung mit Brainstorm 3000 (B6a) – erst sichtbar, wenn freigeschaltet.
  import VerbindungBrainstorm from "./VerbindungBrainstorm.svelte";
  import { BRAINSTORM_FREIGESCHALTET } from "./verbindungen.js";
  import * as k from "./konflikte.js";
  import * as tresor from "./tresor.js";
  import * as bst from "./bausteine.js";
  import * as bn from "./benachrichtigung.js";
  import * as lg from "./logo.js";
  import { invoke } from "@tauri-apps/api/core";

  let { daten, aendern, orgId, merkenMoeglich = false, version, bearbeiten, beitreten = null, teilen = null, teamAnfragen = null, fragebogen = null, antragFehler = "", brainstormFehler = "", brainstormTeam = null, update = null, updateSuchen = null, updateOeffnen = null } = $props();

  // Offene Anfragen aus dem Team: oben ein Knopf dorthin, die Karte „Team“
  // liegt weiter unten auf der Seite.
  let anfragenZahl = $derived(daten.team?.eigentuemer ? (teamAnfragen?.liste.length ?? 0) : 0);

  // Updates: update = gefundene neuere Version (App.svelte) oder null.
  let upArbeitet = $state(false);
  let upMeldung = $state("");
  let upFehler = $state("");
  async function nachUpdateSehen() {
    upMeldung = upFehler = "";
    upArbeitet = true;
    try {
      if (!(await updateSuchen())) upMeldung = "Du hast die neueste Version.";
    } catch (e) {
      upFehler = e?.message ?? String(e);
    } finally {
      upArbeitet = false;
    }
  }

  // ---- Grenzwerte ----
  // WARUM {#key stand} unten: Die Seite bleibt offen. Macht jemand mit Strg+Z
  // eine Änderung rückgängig, sollen die Felder den gespeicherten Stand
  // zeigen, nicht den alten Formularinhalt.
  let stand = $derived(JSON.stringify(k.regeln(daten)));
  let felder = $state(null);
  let rgMeldung = $state("");
  let rgGespeichert = $state(""); // Stand direkt nach dem Speichern
  let rgFehler = $state("");
  let rgArbeitet = $state(false);
  async function grenzwerteSpeichern() {
    rgMeldung = rgFehler = "";
    rgArbeitet = true;
    try {
      const wert = felder.pruefen();
      const neu = await aendern((d) => k.regelnSetzen(d, wert));
      rgGespeichert = JSON.stringify(k.regeln(neu));
      rgMeldung = "Grenzwerte gespeichert. Die Warnungen rechnen ab jetzt damit.";
    } catch (e) {
      rgFehler = e?.message ?? String(e);
    } finally {
      rgArbeitet = false;
    }
  }

  // ---- Logo als Briefkopf (logo.js) ----
  let logo = $derived(lg.logoVon(daten));
  let lgMeldung = $state("");
  let lgFehler = $state("");
  let lgArbeitet = $state(false);
  let lgFeld = $state(null); // das versteckte Datei-Feld
  let lgWaehlen = $state(null); // der Knopf davor
  async function logoAendern(holen, text) {
    lgMeldung = lgFehler = "";
    lgArbeitet = true;
    try {
      const neu = await holen();
      await aendern((d) => lg.logoSetzen(d, neu));
      lgMeldung = text;
    } catch (e) {
      lgFehler = e?.message ?? String(e);
    } finally {
      lgArbeitet = false;
    }
  }
  async function logoGewaehlt(e) {
    const datei = e.currentTarget.files?.[0];
    e.currentTarget.value = ""; // dieselbe Datei lässt sich noch einmal wählen
    if (datei) await logoAendern(() => lg.logoAusDatei(datei), "Logo gespeichert. Es steht ab jetzt oben auf jedem PDF.");
  }
  async function logoEntfernen() {
    await logoAendern(() => null, "Logo entfernt. Neue PDFs entstehen ohne Logo.");
    // „Entfernen“ ist jetzt weg – den Fokus nicht verlieren.
    await tick();
    lgWaehlen?.focus();
  }

  // ---- Was Dispo zeigt (bausteine.js) ----
  // Speichert sofort beim Anklicken. Nicht im Strg+Z-Verlauf: Das ist eine
  // Einstellung, kein Planen.
  let bsMeldung = $state("");
  let bsFehler = $state("");
  let bsArbeitet = $state(false);
  async function bausteinSetzen(feld, id, an) {
    bsMeldung = bsFehler = "";
    bsArbeitet = true;
    const name = bst.BAUSTEINE.find((b) => b.id === id)?.name ?? id;
    try {
      const neu = await aendern((d) => bst.umschalten(d, id, an), { verlauf: false });
      bsMeldung = an
        ? `„${name}“ wird wieder angezeigt.`
        : bst.zustand(neu ?? daten, id) === "aus_mit_daten"
          ? `„${name}“ ist abgewählt, ${bst.mitDatenText(neu ?? daten, id)}.`
          : `„${name}“ ist ausgeblendet. Es wurde nichts gelöscht.`;
    } catch (e) {
      feld.checked = !an; // Kästchen zeigt wieder den gespeicherten Stand
      bsFehler = e?.message ?? String(e);
    } finally {
      bsArbeitet = false;
    }
  }

  // ---- Benachrichtigungen (Push A1, benachrichtigung.js) ----
  // Wie „Was Dispo zeigt“: speichert sofort, nicht im Strg+Z-Verlauf.
  let bnMeldung = $state("");
  let bnFehler = $state("");
  let bnArbeitet = $state(false);
  async function benachrichtigungSetzen(feld, id, an) {
    bnMeldung = bnFehler = "";
    bnArbeitet = true;
    const name = bn.ARTEN.find((a) => a.id === id)?.name ?? id;
    try {
      await aendern((d) => bn.setzen(d, id, an), { verlauf: false });
      bnMeldung = an ? `„${name}“: Dispo gibt Bescheid.` : `„${name}“: keine Meldung mehr.`;
    } catch (e) {
      feld.checked = !an;
      bnFehler = e?.message ?? String(e);
    } finally {
      bnArbeitet = false;
    }
  }
  // ---- Erinnerungen an Tages- und Wochenplan (A3) ----
  let tp = $derived(bn.erinnerung(daten, "tagesplan"));
  let wp = $derived(bn.erinnerung(daten, "wochenplan"));
  const zwei = (n) => String(n).padStart(2, "0");
  function uhrJetzt() {
    const j = new Date();
    return `${zwei(j.getHours())}:${zwei(j.getMinutes())}`;
  }
  function erinnerungText(art, e) {
    if (!e.an) return art === "tagesplan" ? "Keine Erinnerung an den Tagesplan." : "Keine Erinnerung an den Wochenplan.";
    return art === "tagesplan"
      ? `Erinnerung an den Tagesplan: täglich um ${e.uhr} Uhr, wenn morgen etwas fest geplant ist.`
      : `Erinnerung an den Wochenplan: jeden ${bn.WOCHENTAG_NAMEN[e.tag - 1]} um ${e.uhr} Uhr, wenn nächste Woche etwas fest geplant ist.`;
  }
  async function erinnerungAendern(art, werte, feld = null) {
    bnMeldung = bnFehler = "";
    try {
      const neu = await aendern((d) => bn.erinnerungSetzen(d, art, werte, tresor.heute(), uhrJetzt()), { verlauf: false });
      bnMeldung = erinnerungText(art, bn.erinnerung(neu ?? daten, art));
    } catch (e) {
      // Feld zeigt wieder den gespeicherten Stand
      const e2 = bn.erinnerung(daten, art);
      if (feld?.type === "checkbox") feld.checked = e2.an;
      else if (feld && "uhr" in werte) feld.value = e2.uhr;
      else if (feld && "tag" in werte) feld.value = String(e2.tag);
      bnFehler = e?.message ?? String(e);
    }
  }

  // Sperrt Windows Meldungen? Dann verwirft es sie STILL – Dispo bekommt
  // keinen Fehler. Darum vorher nachsehen (nur Lesen, benachrichtigung.rs).
  let erlaubt = $state("unbekannt");
  async function erlaubtLesen() {
    try {
      erlaubt = await invoke("benachrichtigung_erlaubt");
    } catch {
      erlaubt = "unbekannt";
    }
  }
  onMount(erlaubtLesen);
  // Probe: Ein „Ok“ heißt nur, dass das Betriebssystem die Meldung
  // angenommen hat – ob sie erscheint, entscheidet es selbst (Nicht stören).
  async function probeZeigen() {
    bnMeldung = bnFehler = "";
    bnArbeitet = true;
    try {
      await erlaubtLesen(); // vielleicht inzwischen in Windows eingeschaltet
      if (erlaubt === "alle_aus" || erlaubt === "dispo_aus") {
        bnFehler = "Die Probe-Meldung kann nicht erscheinen: Windows lässt gerade keine Meldungen durch (siehe Hinweis oben).";
        return;
      }
      await invoke("benachrichtigung_zeigen", bn.PROBE);
      bnMeldung = "Probe-Meldung abgeschickt. Sie erscheint unten rechts (bzw. oben rechts am Mac).";
    } catch (e) {
      bnFehler = `Die Probe-Meldung ging nicht: ${e?.message ?? String(e)}`;
    } finally {
      bnArbeitet = false;
    }
  }

  // ---- Ohne Passwort öffnen (nur Windows) ----
  let gemerkt = $state(null); // null = wird noch gelesen
  let mkMeldung = $state("");
  let mkFehler = $state("");
  let mkArbeitet = $state(false);
  async function merkenLesen() {
    gemerkt = (await tresor.merkenListe()).includes(orgId);
  }
  onMount(() => {
    if (merkenMoeglich) merkenLesen();
  });
  async function merkenUmschalten() {
    mkMeldung = mkFehler = "";
    mkArbeitet = true;
    const vorher = gemerkt;
    try {
      if (vorher) await tresor.merkenVergessen([orgId]);
      else await tresor.merkenAnlegen([orgId]);
    } catch (e) {
      mkFehler = e?.message ?? String(e);
    }
    // Den echten Stand neu lesen, statt ihn anzunehmen.
    await merkenLesen();
    if (!mkFehler && gemerkt !== vorher) mkMeldung = gemerkt ? "Gemerkt: Beim nächsten Start öffnet sich diese Planung ohne Passwort." : "Nicht mehr gemerkt: Beim nächsten Start fragt Dispo wieder nach dem Passwort.";
    mkArbeitet = false;
  }

  const VERBINDUNGEN = [
    { name: "Papierkram 3000", text: "Erlöse und Honorare als Vorschlag zum Buchen. Papierkram bucht nichts von selbst." },
    { name: "pretix (Kartenverkauf)", text: "Vorstellungen in den Kartenverkauf schicken, Verkaufszahlen zurückholen." },
  ];
</script>

<h1 tabindex="-1">Einstellungen</h1>
{#if anfragenZahl}
  <button class="knopf-2 zu-anfragen" onclick={() => zuDenAnfragen()} aria-label={`${anfragenText(anfragenZahl)} ansehen`}><Zahl zahl={anfragenZahl} /> {anfragenZahl === 1 ? "Anfrage" : "Anfragen"} aus dem Team ansehen</button>
{/if}

<h2 class="gruppe-kopf">Für „{daten.name}“</h2>
<p class="text leise">Steht in der verschlüsselten Planung und kommt mit jeder Sicherung mit.</p>

<section class="karte" aria-labelledby="ei-org">
  <h3 id="ei-org">Organisation</h3>
  <p class="text">Name: <b>{daten.name}</b></p>
  <button class="knopf-2" onclick={bearbeiten}>Umbenennen oder entfernen …</button>
</section>

<section class="karte" aria-labelledby="ei-lg">
  <h3 id="ei-lg">Logo als Briefkopf</h3>
  <p class="text" id="ei-lg-hilfe">Steht oben auf der ersten Seite von jedem PDF, das Dispo erstellt: Tages- und Wochendispo, Probeplan, Spielplan, Gastspiel-Mappe, Berichte und die internen Übersichten. PNG oder JPG, große Bilder verkleinert Dispo selbst.</p>
  <div class="logo-zeile">
    {#if logo}
      <img class="logo-bild" src={logo} alt={`Logo von ${daten.name}`} />
    {:else}
      <span class="logo-leer leise">kein Logo</span>
    {/if}
    <div class="logo-knoepfe">
      <input bind:this={lgFeld} type="file" accept="image/png,image/jpeg" onchange={logoGewaehlt} aria-label="Logo-Datei" hidden />
      <button bind:this={lgWaehlen} class="knopf-2" onclick={() => lgFeld.click()} disabled={lgArbeitet} aria-describedby="ei-lg-hilfe">{lgArbeitet ? "Bitte warten …" : logo ? "Logo ersetzen …" : "Logo wählen …"}</button>
      {#if logo}<button class="knopf-2" onclick={logoEntfernen} disabled={lgArbeitet}>Logo entfernen</button>{/if}
    </div>
  </div>
  <p class="text leise klein">Das Logo bleibt auf diesem Computer{#if daten.team}{" "}und wird nicht mit dem Team geteilt. Wer auf einem anderen Computer Pläne erstellt, wählt es dort noch einmal{/if}. Die Spielplan-Dateien „Webseite“ und „Tabelle“ bekommen kein Logo.</p>
  <div role="status">
    {#if lgMeldung}<p class="erfolg">{lgMeldung}</p>{/if}
  </div>
  {#if lgFehler}<div class="fehler" role="alert">{lgFehler}</div>{/if}
</section>

<section class="karte" aria-labelledby="ei-bs">
  <h3 id="ei-bs">Was Dispo zeigt</h3>
  <p class="text">Bereiche, die du nicht brauchst, blendest du hier aus – dann bleibt das Menü übersichtlich. Es wird nichts gelöscht, und die Warnungen rechnen weiter wie bisher. Ein Bereich, in dem schon etwas steht, bleibt immer sichtbar.</p>
  <p class="text leise klein">Immer da: {bst.IMMER_DA}.</p>
  {#if fragebogen}<p class="text"><button class="knopf-2" onclick={fragebogen}>Mit einer Vorlage neu einstellen …</button></p>{/if}
  <fieldset class="bausteine">
    <legend class="nur-vorleser">Diese Bereiche anzeigen</legend>
    {#each bst.BAUSTEINE as b (b.id)}
      {@const z = bst.zustand(daten, b.id)}
      <label class="haken">
        <input type="checkbox" checked={z === "an"} disabled={bsArbeitet} onchange={(e) => bausteinSetzen(e.currentTarget, b.id, e.currentTarget.checked)} aria-describedby={`ei-bs-${b.id}`} />
        <span>
          <b>{b.name}</b>
          <span class="leise beschreibung" id={`ei-bs-${b.id}`}>{b.text}{#if z === "aus_mit_daten"} <span class="mit-daten">Abgewählt, {bst.mitDatenText(daten, b.id)}.</span>{/if}</span>
        </span>
      </label>
    {/each}
  </fieldset>
  <div role="status">
    {#if bsMeldung}<p class="erfolg">{bsMeldung}</p>{/if}
  </div>
  {#if bsFehler}<div class="fehler" role="alert">{bsFehler}</div>{/if}
</section>

<section class="karte" aria-labelledby="ei-rg">
  <h3 id="ei-rg">Grenzwerte für Warnungen</h3>
  <p class="text">Dispo warnt, wenn eine Person diese Werte überschreitet. Verboten wird nichts.</p>
  {#key stand}
    <RegelnFelder bind:this={felder} {daten} praefix="ei-rg" />
  {/key}
  <div class="aktion">
    <button class="knopf" onclick={grenzwerteSpeichern} disabled={rgArbeitet}>{rgArbeitet ? "Bitte warten …" : "Grenzwerte speichern"}</button>
  </div>
  <div role="status">
    <!-- Nach Strg+Z stimmt „gespeichert“ nicht mehr – dann verschwindet die Meldung. -->
    {#if rgMeldung && rgGespeichert === stand}<p class="erfolg">{rgMeldung}</p>{/if}
  </div>
  {#if rgFehler}<div class="fehler" role="alert">{rgFehler}</div>{/if}
</section>

<section class="karte" aria-labelledby="ei-bn">
  <h3 id="ei-bn">Benachrichtigungen</h3>
  <!-- Ohne „Links für Mitwirkende“ kommt nichts an – dann bleiben nur die Erinnerungen. -->
  {#if bst.sichtbar(daten, "mitwirkende")}
  <p class="text">Dispo gibt dir mit einer kleinen Meldung am Bildschirm Bescheid, wenn etwas Neues ankommt – auch wenn das Fenster gerade hinten liegt. Ein Klick darauf öffnet den Eingang, solange die Meldung noch auf dem Bildschirm steht. Die Meldung nennt nur die Organisation und <b>wie viel</b> neu ist, keine Namen und keine Inhalte: Windows hebt Meldungen auf, außerhalb der verschlüsselten Planung.</p>
  <p class="text">Dafür sieht Dispo alle zwei Minuten von selbst beim Server nach: bei Zu- und Absagen, solange ein Terminvorschlag läuft; bei Anfragen, solange eine läuft; bei Abendberichten bis 8 Tage nach einer Vorstellung mit Abendspielleitung. Was ankommt, liegt danach im Eingang (Abendberichte löscht der Server, sobald dein Team sie hat). Schaltest du Anfragen oder Abendberichte aus, holt Dispo sie erst, wenn du den Eingang öffnest.</p>
  <p class="text leise klein">Gemeldet wird nur, solange Dispo läuft. Planen mehrere Computer mit, meldet jeder die Zu- und Absagen und die Antworten auf Anfragen; einen neuen Abendbericht meldet vielleicht nur der, der ihn zuerst abholt.</p>
  <fieldset class="bausteine">
    <legend class="nur-vorleser">Bescheid geben bei</legend>
    {#each bn.ARTEN as a (a.id)}
      <label class="haken">
        <input type="checkbox" checked={bn.an(daten, a.id)} disabled={bnArbeitet} onchange={(e) => benachrichtigungSetzen(e.currentTarget, a.id, e.currentTarget.checked)} aria-describedby={`ei-bn-${a.id}`} />
        <span>
          <b>{a.name}</b>
          <span class="leise beschreibung" id={`ei-bn-${a.id}`}>{a.text}</span>
        </span>
      </label>
    {/each}
  </fieldset>
  {:else}
  <p class="text">Dispo erinnert dich mit einer kleinen Meldung am Bildschirm, solange es läuft. Die Meldung nennt keine Namen und keine Inhalte.</p>
  {/if}
  <fieldset class="erinnerungen">
    <legend>Erinnerungen</legend>
    <p class="text leise klein" id="ei-er-hilfe">Dispo erinnert dich, den Plan zu prüfen und zu verschicken – nur, wenn es dafür feste Termine gibt, höchstens einmal am Tag. Ein Klick auf die Erinnerung öffnet „Pläne &amp; Versand“. Startet Dispo erst nach der Uhrzeit, kommt sie bis zu {bn.NACHHOLEN_STUNDEN} Stunden später.</p>
    <div class="er-zeile">
      <label class="er-an"><input type="checkbox" checked={tp.an} onchange={(e) => erinnerungAendern("tagesplan", { an: e.currentTarget.checked }, e.currentTarget)} aria-describedby="ei-er-hilfe" /> <b>Tagesplan für morgen</b></label>
      <div class="er-auswahl">
      <div class="feld er-feld">
        <label for="ei-er-tp-uhr">täglich um</label>
        <input id="ei-er-tp-uhr" type="time" value={tp.uhr} onchange={(e) => erinnerungAendern("tagesplan", { uhr: e.currentTarget.value }, e.currentTarget)} />
      </div>
      </div>
    </div>
    <div class="er-zeile">
      <label class="er-an"><input type="checkbox" checked={wp.an} onchange={(e) => erinnerungAendern("wochenplan", { an: e.currentTarget.checked }, e.currentTarget)} aria-describedby="ei-er-hilfe" /> <b>Wochenplan für nächste Woche</b></label>
      <div class="er-auswahl">
      <div class="feld er-feld">
        <label for="ei-er-wp-tag">jeden</label>
        <select id="ei-er-wp-tag" value={String(wp.tag)} onchange={(e) => erinnerungAendern("wochenplan", { tag: Number(e.currentTarget.value) }, e.currentTarget)}>
          {#each bn.WOCHENTAG_NAMEN as name, i (name)}<option value={String(i + 1)}>{name}</option>{/each}
        </select>
      </div>
      <div class="feld er-feld">
        <label for="ei-er-wp-uhr">um</label>
        <input id="ei-er-wp-uhr" type="time" value={wp.uhr} onchange={(e) => erinnerungAendern("wochenplan", { uhr: e.currentTarget.value }, e.currentTarget)} />
      </div>
      </div>
    </div>
  </fieldset>
  {#if erlaubt === "alle_aus"}
    <p class="achtung"><b>In Windows sind Benachrichtigungen gerade für alle Programme ausgeschaltet.</b> Dann zeigt Windows auch keine Meldungen von Dispo. Einschalten: Windows-Einstellungen › System › Benachrichtigungen › oberster Schalter „Benachrichtigungen“.</p>
  {:else if erlaubt === "dispo_aus"}
    <p class="achtung"><b>In Windows sind Benachrichtigungen für Dispo 3000 ausgeschaltet.</b> Einschalten: Windows-Einstellungen › System › Benachrichtigungen › in der Liste „Dispo 3000“.</p>
  {/if}
  <div class="aktion">
    <button class="knopf-2" onclick={probeZeigen} aria-describedby="ei-bn-hilfe">Probe-Meldung zeigen</button>
  </div>
  <p class="text leise klein" id="ei-bn-hilfe">Erscheint nichts? In den Einstellungen des Betriebssystems unter „Benachrichtigungen“ nachsehen, ob sie für Dispo an sind und „Nicht stören“ aus ist.</p>
  <div role="status">
    {#if bnMeldung}<p class="erfolg">{bnMeldung}</p>{/if}
  </div>
  {#if bnFehler}<div class="fehler" role="alert">{bnFehler}</div>{/if}
</section>

{#if bst.sichtbar(daten, "team")}
  <TeamVerbindung {daten} {aendern} heute={tresor.heute()} automatik={teilen} {beitreten} anfragen={teamAnfragen} />
{/if}

<section class="karte" aria-labelledby="ei-vb">
  <h3 id="ei-vb">Verbindungen zu anderen Programmen</h3>
  <p class="text">Hier verbindest du Dispo mit anderen Programmen. Antrag 3000 und Brainstorm 3000 koppelst du über einen Ordner auf diesem Computer, das geht nicht ins Internet. Ins Internet geht nur, was du oben unter „Team“ teilst, und die Anmeldung der Links für Mitwirkende (nur Fingerabdrücke). Außerdem sieht Dispo auf unserem Server nach, ob es eine neue Version gibt.</p>
  <ul class="verbindungen">
    <VerbindungAntrag {daten} {aendern} {antragFehler} />
    {#if BRAINSTORM_FREIGESCHALTET}<VerbindungBrainstorm {daten} {aendern} {brainstormFehler} team={brainstormTeam} />{/if}
    {#each VERBINDUNGEN as v (v.name)}
      <li>
        <div>
          <b>{v.name}</b>
          <p class="leise">{v.text}</p>
        </div>
        <span class="bald">kommt später</span>
      </li>
    {/each}
  </ul>
</section>

<h2 class="gruppe-kopf">Auf diesem Computer</h2>
<p class="text leise">Gilt nur hier und kommt nicht mit der Sicherung mit.</p>

{#if merkenMoeglich}
  <section class="karte" aria-labelledby="ei-mk">
    <h3 id="ei-mk">Ohne Passwort öffnen</h3>
    {#if gemerkt === null}
      <p class="text leise">Wird gelesen …</p>
    {:else}
      <p class="text">
        {#if gemerkt}„{daten.name}“ öffnet sich auf diesem Computer <b>ohne Passwort</b>.{:else}„{daten.name}“ öffnet sich nur <b>mit Passwort</b>.{/if}
        <br /><span class="leise">Wer an deinem Windows-Konto angemeldet ist, kann eine gemerkte Planung öffnen.</span>
      </p>
      <button class="knopf-2" onclick={merkenUmschalten} disabled={mkArbeitet}>
        {mkArbeitet ? "Bitte warten …" : gemerkt ? "Nicht mehr merken" : "Auf diesem Computer merken"}
      </button>
    {/if}
    <div role="status">
      {#if mkMeldung}<p class="erfolg">{mkMeldung}</p>{/if}
    </div>
    {#if mkFehler}<div class="fehler" role="alert">{mkFehler}</div>{/if}
  </section>
{/if}

<section class="karte" aria-labelledby="ei-ueber">
  <h3 id="ei-ueber">Über Dispo 3000</h3>
  <p class="text">Version {version}{#if update}{" – "}<b>Version {update.version} ist da</b>{/if}</p>
  {#if updateSuchen}
    <p class="text leise klein" id="ei-up-hilfe">Dispo sieht nach dem Öffnen von selbst nach, ob es eine neue Version gibt, und installiert sie nur, wenn du es sagst. Aus deiner Planung wird dabei nichts gesendet.</p>
    {#if update}
      <button class="knopf" onclick={updateOeffnen}>Update ansehen …</button>
    {:else}
      <button class="knopf-2" onclick={nachUpdateSehen} disabled={upArbeitet} aria-describedby="ei-up-hilfe">{upArbeitet ? "Sieht nach …" : "Nach Updates suchen"}</button>
    {/if}
    <div role="status">
      {#if upMeldung}<p class="erfolg">{upMeldung}</p>{/if}
    </div>
    {#if upFehler}<div class="fehler" role="alert">{upFehler}</div>{/if}
  {/if}
</section>

<style>
  h1{font-size:var(--fs-xl);margin:0 0 10px}
  .gruppe-kopf{font-size:var(--fs-lg);margin:26px 0 4px}
  h3{font-size:var(--fs-md);margin:0 0 8px}
  .text{max-width:680px;line-height:1.5;margin:0 0 10px}
  .karte{background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius);padding:14px 16px;margin:12px 0;max-width:760px}
  .aktion{margin-top:14px}
  .zu-anfragen{display:inline-flex;align-items:center;gap:8px}
  .klein{font-size:var(--fs-sm)}
  .logo-zeile{display:flex;flex-wrap:wrap;align-items:center;gap:12px 18px;margin:0 0 10px}
  .logo-bild,.logo-leer{box-sizing:border-box;width:200px;height:102px;border:1px solid var(--n-rand);border-radius:var(--radius);padding:8px;background:#fff}
  .logo-bild{object-fit:contain}
  .logo-leer{display:grid;place-items:center;border-style:dashed;font-size:var(--fs-sm)}
  .logo-knoepfe{display:flex;flex-wrap:wrap;gap:8px}
  .bausteine{border:0;margin:0;padding:0}
  .bausteine .haken{margin:0;padding:8px 0;border-top:1px solid var(--n-flaeche-3)}
  .bausteine .haken:first-of-type{border-top:0}
  .beschreibung{display:block;margin-top:1px}
  .mit-daten{color:var(--n-text);font-weight:600}
  .verbindungen{list-style:none;margin:0;padding:0;display:flex;flex-direction:column}
  .verbindungen li{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;padding:10px 0;border-top:1px solid var(--n-flaeche-3)}
  .verbindungen li:first-child{border-top:0;padding-top:2px}
  .verbindungen p{margin:2px 0 0;font-size:var(--fs-sm)}
  .bald{font-size:var(--fs-xs);color:var(--n-text-2);background:var(--n-flaeche-2);border-radius:999px;padding:2px 8px;white-space:nowrap}
  .erinnerungen{border:0;border-top:1px solid var(--n-flaeche-3);margin:12px 0 0;padding:12px 0 0;min-width:0}
  .erinnerungen legend{font-weight:700;padding:0;margin-bottom:4px}
  /* Haken + Name oben, die Auswahl (Uhrzeit, Wochentag) darunter, bündig mit
     dem Namen – wie die Haken oben mit ihrer Beschreibung (Nutzer 08.12.). */
  .er-zeile{padding:8px 0;border-top:1px solid var(--n-flaeche-3)}
  .er-zeile:first-of-type{border-top:0}
  .er-an{display:flex;align-items:center;gap:8px;margin:0;cursor:pointer}
  .er-an input{width:auto;margin:0;flex:none}
  .er-auswahl{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;margin:6px 0 0 21px}
  .er-feld{display:flex;align-items:center;gap:8px;margin:0}
  .er-feld label{display:inline;margin:0;font-size:var(--fs-sm);font-weight:400;color:var(--n-text-2)}
  .er-feld input,.er-feld select{width:auto;padding:6px 8px}
  .achtung{background:var(--sig-warnung-bg);color:var(--sig-warnung-text);border-radius:var(--radius);padding:8px 10px;font-size:var(--fs-sm);line-height:1.45;margin:10px 0 0;max-width:680px}
  .erfolg{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text);border-radius:var(--radius);padding:8px 10px;font-size:var(--fs-sm);margin:12px 0 0;max-width:680px;overflow-wrap:anywhere}
  .fehler{margin-top:12px;max-width:680px}
  @media (max-width:640px){.verbindungen li{flex-direction:column;gap:4px}}
</style>
