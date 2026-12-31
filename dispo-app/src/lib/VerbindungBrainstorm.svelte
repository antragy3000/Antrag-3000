<script>
  // Eintrag „Brainstorm 3000“ unter Einstellungen › Verbindungen (B6a).
  //
  // Wie VerbindungAntrag.svelte: Dispo legt ein verschlüsseltes Angebot in
  // seinen Postfach-Ordner und zeigt einen Code; den gibt man in Brainstorm
  // unter „Verbindungen“ ein. Danach liegt in beiden Tresoren derselbe
  // Schlüssel (Stufe 1). Es geht nichts ins Internet.
  //
  // Die Bestätigung sucht die App selbst (App.svelte brainstormNachsehen).
  // Sichtbar erst mit BRAINSTORM_FREIGESCHALTET (SeiteEinstellungen.svelte).
  // Seit K2: Konto-Zeile und „Brainstorm 3000 auch ins Team holen …“.
  // Seit 30.12.2026: Häkchen „auch mit dem Team verbinden“ gleich beim Koppeln.
  // Den Rest erledigt teamWunsch.js im Hintergrund (App.svelte), auch wenn diese
  // Seite zu ist. Ohne Häkchen bleibt es beim zweiten Schritt über den Knopf.
  import { onMount, untrack } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import Dialog from "./Dialog.svelte";
  import * as vb from "./verbindungen.js";
  import * as kt from "./konto.js";
  import { kontoWaechter } from "./kontoWaechter.js";
  import ProgrammAnfrage from "./ProgrammAnfrage.svelte";
  import { STANDARD } from "./team.js";
  import { angebotTeam, aufraeumen, codeLiegt, endeText, wunschText, wunschVon } from "./teamWunsch.js";

  // brainstormFehler: letzter Fehler beim Nachsehen im Postfach (App.svelte).
  // team: { fehler, verbunden(), erwarten() } – fehler: letzter Fehler beim
  // Holen ins Team (teamWunsch.js); die beiden anderen: legt Brainstorm den Schlüssel fürs
  // Teilen hin, sobald es im Team ist (App.svelte, teamschluesselFuerBrainstorm.js).
  let { daten, aendern, brainstormFehler = "", team = null } = $props();

  let bs = $derived(vb.brainstormVon(daten));
  let statusText = $derived(vb.statusText(daten, "brainstorm"));
  let brainstormDa = $state(true);
  let fenster = $state(null); // "koppeln" | "code" | "loesen" | "team"
  let code = $state(""); // nur bis das Fenster zugeht – nirgends gespeichert
  let arbeitet = $state(false);
  let meldung = $state("");
  let fehler = $state("");

  const jetzt = () => new Date().toISOString();
  const nichtImVerlauf = (fn) => aendern(fn, { verlauf: false });

  // „auch mit dem Team verbinden“: was im Angebot stünde, und das Häkchen dazu.
  let teamAngebot = $state(null);
  let auchTeam = $state(true);
  let teamOffline = $state(false); // Team da, aber der Server war nicht erreichbar

  async function angebotZeigen(k, mitTeam) {
    code = await invoke("brainstorm_angebot_ablegen", {
      kopplungId: k.kopplung_id,
      schluessel: k.schluessel,
      organisation: daten.name,
      jetzt: jetzt(),
      team: mitTeam,
    });
    fenster = "code";
  }

  async function ausfuehren(fn) {
    meldung = fehler = "";
    arbeitet = true;
    try {
      await fn();
    } catch (e) {
      fehler = e?.message ?? String(e);
    } finally {
      arbeitet = false;
    }
  }

  // Erst den Schlüssel im Tresor speichern, DANN das Angebot ablegen.
  // Für einen neuen Code bleibt die angebotene Kopplung dieselbe.
  async function anbieten() {
    const mitTeam = teamAngebot && auchTeam ? $state.snapshot(teamAngebot) : null;
    const k = bs ? null : await invoke("kopplung_neu");
    const neu = await nichtImVerlauf((d) => {
      const e = k ? vb.brainstormAngebotSetzen(d, k, jetzt()) : d;
      return vb.wunschSetzen(e, vb.brainstormVon(e)?.kopplung_id, mitTeam);
    });
    await angebotZeigen(vb.brainstormVon(neu), mitTeam);
  }

  // Mit Team erst fragen, ob Brainstorm gleich mit hinein soll. Ohne Team (oder
  // offline) kommt sofort der Code.
  const koppeln = () =>
    ausfuehren(async () => {
      teamOffline = false;
      teamAngebot = null;
      auchTeam = true;
      if (daten?.team?.ausweis_pem) {
        try {
          teamAngebot = angebotTeam(await kt.standLesen(daten, invoke));
        } catch {
          teamOffline = true;
        }
      }
      if (teamAngebot) fenster = "koppeln";
      else await anbieten();
    });

  // Erst die Dateien weg, dann den Schlüssel.
  async function trennen() {
    const kid = bs.kopplung_id;
    const vorher = $state.snapshot(daten);
    await invoke("brainstorm_kopplung_aufraeumen", { kopplungId: kid });
    await nichtImVerlauf((d) => (vb.brainstormVon(d)?.kopplung_id === kid ? vb.brainstormLoesen(d) : d));
    // Zuletzt: Code aus Brainstorms Ordner nehmen, wartende Anfrage zurückziehen.
    return aufraeumen({ daten: vorher, aufruf: invoke });
  }
  const abbrechen = () =>
    ausfuehren(async () => {
      await trennen();
      meldung = "Angebot zurückgezogen. Der alte Code gilt nicht mehr.";
    });
  async function loesen() {
    const rest = await trennen();
    fenster = null;
    meldung = "Kopplung gelöst. Löse sie bitte auch in Brainstorm 3000.";
    if (rest.codeBleibt) meldung += " Der Vorschlag fürs Team liegt noch in Brainstorms Ordner. Dispo lässt ihn dort, weil Brainstorm ihn vielleicht noch braucht, um das Verbinden abzuschließen.";
    if (rest.anfrageUnklar) meldung += " Ob noch eine Anfrage ans Team offen ist, ließ sich gerade nicht prüfen. Eine offene Anfrage kann der Computer ablehnen, der das Team gegründet hat.";
  }

  let vorschlagLiegt = $state(false);
  async function loesenFragen() {
    meldung = fehler = "";
    vorschlagLiegt = await codeLiegt({ daten, aufruf: invoke });
    fenster = "loesen";
  }

  // Angebot -> gekoppelt: Code-Fenster zu und Bescheid sagen.
  let vorher = untrack(() => bs?.status ?? null);
  $effect(() => {
    const jetztStatus = bs?.status ?? null;
    untrack(() => {
      if (vorher === vb.ANGEBOTEN && jetztStatus === vb.GEKOPPELT) {
        if (fenster === "code") fenster = null;
        code = "";
        fehler = "";
        meldung = `Gekoppelt mit Brainstorm 3000${bs.partner?.name ? ` („${bs.partner.name}“)` : ""}.`;
      }
      vorher = jetztStatus;
    });
  });

  onMount(() => {
    invoke("brainstorm_da").then((da) => (brainstormDa = da)).catch(() => {});
  });

  // ---- Gemeinsames Konto (K2): Ist Brainstorm auch im Team? ----
  // Wie in VerbindungAntrag.svelte. Offline bleibt die Zeile einfach weg.
  // Hat ein anderer Computer das Team gegründet, braucht es dessen Zustimmung.
  let konto = $state(null);
  let waechter = null; // sieht nach, solange die Karte offen ist (kontoWaechter.js)
  let anfragen = $state(null);
  let kontoStand = $derived(kt.kontoStand(daten, konto, "brainstorm", anfragen));
  const standSetzen = (s) => {
    konto = s.konto;
    anfragen = s.anfragen;
    if (kt.kontoStand(daten, s.konto, "brainstorm", s.anfragen).zustand === "verbunden") team?.verbunden();
  };
  let kontoFrage = $derived(daten?.team?.ausweis_pem && bs?.status === vb.GEKOPPELT ? `${daten.team.adresse}|${daten.team.ausweis_pem.length}` : "");
  $effect(() => {
    const frage = kontoFrage;
    if (!frage) return;
    const w = untrack(() => kontoWaechter({ lesen: () => kt.standLesen(daten, invoke), setzen: standSetzen, zustand: () => kontoStand.zustand }));
    waechter = w;
    return () => {
      w.stopp();
      waechter = null;
    };
  });
  // Das Programm ist gerade ins Team gekommen: Fenster und Aufforderung passen nicht mehr.
  const IM_TEAM = "Brainstorm 3000 ist jetzt im Team.";
  let vorgeschlagen = $state(false);
  const imTeam = () => {
    if (fenster === "team") fenster = null;
    vorgeschlagen = false;
    fehler = "";
    meldung = IM_TEAM;
  };
  $effect(() => {
    if (kontoStand.zustand === "verbunden") untrack(() => (vorgeschlagen || fenster === "team") && imTeam());
    else untrack(() => meldung === IM_TEAM && (meldung = "")); // inzwischen gesperrt: stimmt nicht mehr
  });

  // Läuft „auch mit dem Team verbinden“ noch? (arbeitet im Hintergrund weiter)
  let wunsch = $derived(wunschVon(daten));
  let wunschStand = $derived(wunsch ? `${wunsch.angefragt}|${wunsch.ablauf}` : "");
  let wunschVorher = untrack(() => wunschStand);
  $effect(() => {
    const neu = wunschStand;
    untrack(() => {
      if (neu === wunschVorher) return;
      wunschVorher = neu;
      if (wunsch?.ablauf) {
        vorgeschlagen = true;
        waechter?.vorgeschlagen();
      }
      waechter?.nachsehen(); // der Hintergrund hat etwas getan: Zeile auffrischen
    });
  });
  // Ein Klick unter „Zustimmung anfragen“: Zurückgezogen beendet auch den Wunsch.
  function anfrageGemeldet(s) {
    waechter?.melden(s);
    const { zustand } = kt.kontoStand(daten, s.konto, "brainstorm", s.anfragen);
    if (!wunsch || zustand === "anfragen") nichtImVerlauf((d) => vb.wunschSetzen(d, vb.brainstormVon(d)?.kopplung_id, null)).catch(() => {});
  }

  // Fehler zeigt das Fenster selbst (Dialog.svelte), es bleibt dann offen.
  async function brainstormInsTeam() {
    meldung = fehler = "";
    let erg;
    try {
      erg = await kt.dazuholen({ daten, aufruf: invoke, server: STANDARD.teamUrl, jetzt: jetzt(), app: "brainstorm" });
    } catch (e) {
      // Vielleicht ist es inzwischen schon im Team: Dann ist das kein Fehler.
      await waechter?.nachsehen();
      if (kontoStand.zustand === "verbunden") return imTeam();
      throw e;
    }
    nichtImVerlauf((d) => vb.wunschSetzen(d, vb.brainstormVon(d)?.kopplung_id, null)).catch(() => {});
    waechter?.melden(erg);
    waechter?.vorgeschlagen();
    team?.erwarten();
    fenster = null;
    meldung = "Erledigt. Öffne Brainstorm 3000 auf diesem Computer – dort steht dann „Auch mit dem Team verbinden?“. Der Vorschlag gilt höchstens 24 Stunden.";
    vorgeschlagen = true;
  }
</script>

<li class="eintrag">
  <div class="kopf">
    <div>
      <b id="vb-brainstorm">Brainstorm 3000</b>
      <p class="leise">Personen und Räume an Brainstorm geben, damit Zeitpläne dort mit echten Namen arbeiten. Brainstorm bekommt nur Rufnamen, keine Gründe für Abwesenheiten.</p>
    </div>
  </div>
  <p class="text klein" role="status">{statusText}</p>
  {#if !bs}
    {#if !brainstormDa}<p class="hinweis klein">Brainstorm 3000 scheint auf diesem Computer noch nicht eingerichtet zu sein. Du kannst trotzdem schon koppeln.</p>{/if}
    <button class="knopf-2" onclick={koppeln} disabled={arbeitet} aria-describedby="vb-brainstorm">{arbeitet ? "Bitte warten …" : "Mit Brainstorm 3000 koppeln …"}</button>
  {:else if bs.status === vb.ANGEBOTEN}
    <div class="zeile">
      <button class="knopf-2" onclick={koppeln} disabled={arbeitet}>{arbeitet ? "Bitte warten …" : "Neuen Code anzeigen"}</button>
      <button class="knopf-2" onclick={abbrechen} disabled={arbeitet}>Koppeln abbrechen</button>
    </div>
  {:else}
    {#if kontoStand.text}<p class="text klein" role="status">{kontoStand.text}</p>{/if}
    {#if kontoStand.zustand === "verbunden"}
      <p class="hinweis klein">Zum Teilen im Team bekommt Brainstorm von Dispo einen eigenen Schlüssel, verschlossen über den Ordner auf diesem Computer. Deinen Plan kann es damit nicht öffnen. Geteilt wird erst, was du in Brainstorm ausdrücklich teilst.</p>
    {/if}
    {#if wunschText(daten, kontoStand.zustand)}<p class="hinweis klein" role="status">{wunschText(daten, kontoStand.zustand)}</p>{/if}
    {#if wunsch && team?.fehler}<p class="hinweis klein" role="status">Beim letzten Versuch hat es nicht geklappt: {team.fehler}</p>{/if}
    {#if endeText(daten, kontoStand.zustand)}<p class="hinweis klein" role="status">{endeText(daten, kontoStand.zustand)}</p>{/if}
    {#if !wunsch || wunsch.angefragt}<ProgrammAnfrage {daten} app="brainstorm" stand={kontoStand} gemeldet={anfrageGemeldet} />{/if}
    <div class="zeile">
      {#if kontoStand.zustand === "anbieten" && !wunsch}
        <button class="knopf-2" onclick={() => ((meldung = fehler = ""), (fenster = "team"))} disabled={arbeitet}>Brainstorm 3000 auch ins Team holen …</button>
      {/if}
      <button class="knopf-2" onclick={loesenFragen} disabled={arbeitet}>Kopplung lösen …</button>
    </div>
  {/if}
  <div role="status">
    {#if meldung}<p class="erfolg">{meldung}</p>{/if}
  </div>
  {#if fehler}<div class="fehler" role="alert">{fehler}</div>{/if}
  {#if brainstormFehler && bs}<div class="fehler">Beim letzten Nachsehen: {brainstormFehler}</div>{/if}

{#if fenster === "koppeln"}
  <Dialog titel="Mit Brainstorm 3000 koppeln" speichern={anbieten} schliessen={() => (fenster = null)} knopf="Code anzeigen">
    <p class="text">Beim Koppeln tauschen Dispo und Brainstorm 3000 auf diesem Computer verschlüsselt Dateien über einen Ordner aus. Das geht ohne Internet.</p>
    <label class="haken"><input type="checkbox" bind:checked={auchTeam} aria-describedby="vb-bs-team" /> Brainstorm 3000 auch mit dem Team{teamAngebot?.name ? ` „${teamAngebot.name}“` : ""} verbinden</label>
    <div id="vb-bs-team">
      {#if teamAngebot?.sofort}
        <p class="text">Brainstorm ist dann kurz nach dem Koppeln im Team. Der Team-Server erfährt nur, dass Brainstorm auf diesem Computer dazukommt.</p>
      {:else}
        <p class="text">Dispo fragt dann nach dem Koppeln von selbst den Computer, der das Team gegründet hat. Stimmt er zu, kommt Brainstorm ohne weiteren Klick hier ins Team. Der Team-Server erfährt nur, dass Brainstorm auf diesem Computer dazukommen soll.</p>
      {/if}
      <p class="text"><b>Geteilt wird dadurch nichts.</b> Deine Projekte bleiben auf diesem Computer, bis du eins in Brainstorm ausdrücklich teilst. Dafür legt Dispo einen eigenen Schlüssel verschlossen in Brainstorms Ordner. Deinen Plan kann Brainstorm damit nicht öffnen, der Team-Schlüssel bleibt hier.</p>
    </div>
    <p class="hinweis">Ohne Häkchen wird nur gekoppelt. Ins Team holen kannst du Brainstorm auch später.</p>
  </Dialog>
{:else if fenster === "code"}
  <Dialog titel="Code für Brainstorm 3000" speichern={async () => { code = ""; fenster = null; }} schliessen={() => { code = ""; fenster = null; }} knopf="Fertig" ohneAbbrechen>
    <p class="text">Öffne <b>Brainstorm 3000</b> auf diesem Computer, dort die Seite „Verbindungen“ und „Mit Dispo 3000 koppeln“. Gib diesen Code ein:</p>
    <p class="code" aria-label={`Code: ${code.split("").join(" ")}`}>{code}</p>
    <p class="text">Die beiden Programme tauschen dann verschlüsselt Dateien über einen Ordner auf diesem Computer aus. Nichts davon geht ins Internet.</p>
    {#if bs?.auch_team}
      <p class="text">Lass dort auch das Häkchen für das Team gesetzt, dann verbindet sich Brainstorm danach von selbst. Fehlt das Häkchen, holst du Brainstorm nach dem Koppeln hier in Dispo ins Team.</p>
    {:else if teamOffline}
      <p class="text">Der Team-Server ist gerade nicht erreichbar, darum wird nur gekoppelt. Ins Team holen kannst du Brainstorm danach.</p>
    {/if}
    <p class="hinweis">Dispo zeigt den Code nur jetzt. Ist er verloren, wähle „Neuen Code anzeigen“. Dieses Fenster schließt sich von selbst, sobald Brainstorm 3000 die Kopplung bestätigt.</p>
  </Dialog>
{:else if fenster === "team"}
  <Dialog titel="Brainstorm 3000 auch ins Team holen?" speichern={brainstormInsTeam} schliessen={() => (fenster = null)} knopf="Ja, vorschlagen">
    <p class="text">Dispo legt Brainstorm 3000 auf diesem Computer einen Vorschlag hin: „Auch mit dem Team{konto?.name ? ` „${konto.name}“` : ""} verbinden?“ Erst wenn du dort zustimmst, verbindet sich Brainstorm 3000.</p>
    <p class="text">Brainstorm bekommt dabei einen <b>eigenen</b> Ausweis. Deine Projekte dort bleiben auf diesem Computer, solange du keins davon ausdrücklich teilst. Deinen Plan sieht Brainstorm nie. Es bekommt nur Rufnamen, Abteilungen, Räume und die Tage, an denen jemand nicht da ist, ohne Grund. Dispos Passwort und Team-Schlüssel bleiben hier.</p>
    <p class="text">Damit du in Brainstorm ohne Einladungsdatei im Team teilen kannst, rechnet Dispo aus dem Team-Schlüssel einen <b>eigenen</b> Schlüssel für Brainstorm aus und legt ihn verschlossen in dessen Ordner auf diesem Computer. Deinen Plan kann Brainstorm damit nicht öffnen, und der Team-Schlüssel lässt sich daraus nicht zurückrechnen.</p>
    <p class="hinweis">Der Vorschlag liegt verschlüsselt im Ordner von Brainstorm 3000 und gilt höchstens 24 Stunden.</p>
  </Dialog>
{:else if fenster === "loesen"}
  <Dialog titel="Kopplung mit Brainstorm 3000 lösen?" speichern={loesen} schliessen={() => (fenster = null)} knopf="Ja, lösen">
    <p class="text">Dispo vergisst den gemeinsamen Schlüssel und räumt seine Nachrichten von Brainstorm 3000 weg.</p>
    {#if vorschlagLiegt}<p class="text"><b>Achtung:</b> In Brainstorms Ordner liegt noch ein Vorschlag fürs Team. Vielleicht verbindet sich Brainstorm gerade. Öffne am besten zuerst Brainstorm 3000 und warte, bis es verbunden ist. Löst du jetzt, kann das Verbinden scheitern.</p>{/if}
    <p class="hinweis">Löse die Kopplung danach auch in Brainstorm 3000. Neu koppeln geht jederzeit mit einem neuen Code.</p>
  </Dialog>
{/if}
</li>

<style>
  .eintrag{display:flex;flex-direction:column;align-items:flex-start;gap:6px;padding:10px 0 12px;border-top:0}
  .kopf p{margin:2px 0 0;font-size:var(--fs-sm)}
  .text{max-width:680px;line-height:1.5;margin:0}
  .klein{font-size:var(--fs-sm)}
  .hinweis{max-width:680px;line-height:1.45;margin:0}
  .code{font-family:ui-monospace,Consolas,monospace;font-size:var(--fs-xl, 1.6rem);font-weight:700;letter-spacing:.08em;color:var(--n-text);margin:4px 0 14px;user-select:all}
  .zeile{display:flex;flex-wrap:wrap;gap:8px}
  .erfolg{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text);border-radius:var(--radius);padding:8px 10px;font-size:var(--fs-sm);margin:6px 0 0;max-width:680px;overflow-wrap:anywhere}
  .fehler{margin-top:6px;max-width:680px}
</style>
