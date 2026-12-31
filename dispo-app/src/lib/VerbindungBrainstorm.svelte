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
  // Später kommen hier Personen und Räume (B6b) dazu.
  import { onMount, untrack } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import Dialog from "./Dialog.svelte";
  import * as vb from "./verbindungen.js";
  import * as kt from "./konto.js";
  import ProgrammAnfrage from "./ProgrammAnfrage.svelte";
  import { STANDARD } from "./team.js";

  // brainstormFehler: letzter Fehler beim Nachsehen im Postfach (App.svelte).
  let { daten, aendern, brainstormFehler = "" } = $props();

  let bs = $derived(vb.brainstormVon(daten));
  let statusText = $derived(vb.statusText(daten, "brainstorm"));
  let brainstormDa = $state(true);
  let fenster = $state(null); // "code" | "loesen" | "team"
  let code = $state(""); // nur bis das Fenster zugeht – nirgends gespeichert
  let arbeitet = $state(false);
  let meldung = $state("");
  let fehler = $state("");

  const jetzt = () => new Date().toISOString();
  const nichtImVerlauf = (fn) => aendern(fn, { verlauf: false });

  async function angebotZeigen(k) {
    code = await invoke("brainstorm_angebot_ablegen", {
      kopplungId: k.kopplung_id,
      schluessel: k.schluessel,
      organisation: daten.name,
      jetzt: jetzt(),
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
  const koppeln = () =>
    ausfuehren(async () => {
      const k = await invoke("kopplung_neu");
      const neu = await nichtImVerlauf((d) => vb.brainstormAngebotSetzen(d, k, jetzt()));
      await angebotZeigen(vb.brainstormVon(neu));
    });

  const neuerCode = () => ausfuehren(() => angebotZeigen(bs));

  // Erst die Dateien weg, dann den Schlüssel.
  async function trennen() {
    const kid = bs.kopplung_id;
    await invoke("brainstorm_kopplung_aufraeumen", { kopplungId: kid });
    await nichtImVerlauf((d) => (vb.brainstormVon(d)?.kopplung_id === kid ? vb.brainstormLoesen(d) : d));
  }
  const abbrechen = () =>
    ausfuehren(async () => {
      await trennen();
      meldung = "Angebot zurückgezogen. Der alte Code gilt nicht mehr.";
    });
  async function loesen() {
    await trennen();
    fenster = null;
    meldung = "Kopplung gelöst. Löse sie bitte auch in Brainstorm 3000.";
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
  let anfragen = $state(null);
  let kontoStand = $derived(kt.kontoStand(daten, konto, "brainstorm", anfragen));
  const standSetzen = (s) => {
    konto = s.konto;
    anfragen = s.anfragen;
  };
  let kontoFrage = $derived(daten?.team?.ausweis_pem && bs?.status === vb.GEKOPPELT ? `${daten.team.adresse}|${daten.team.ausweis_pem.length}` : "");
  $effect(() => {
    const frage = kontoFrage;
    if (!frage) return;
    const nachsehen = () =>
      kt
        .standLesen(daten, invoke)
        .then((s) => {
          if (kontoFrage === frage) standSetzen(s);
        })
        .catch(() => {});
    untrack(nachsehen);
    // Solange eine Anfrage läuft, jede Minute nachsehen, ob sie beantwortet ist.
    const takt = setInterval(() => kontoStand.zustand === "angefragt" && nachsehen(), 60_000);
    return () => clearInterval(takt);
  });

  // Fehler zeigt das Fenster selbst (Dialog.svelte), es bleibt dann offen.
  async function brainstormInsTeam() {
    meldung = fehler = "";
    const erg = await kt.dazuholen({ daten, aufruf: invoke, server: STANDARD.teamUrl, jetzt: jetzt(), app: "brainstorm" });
    standSetzen(erg);
    fenster = null;
    meldung = "Erledigt. Öffne Brainstorm 3000 auf diesem Computer – dort steht dann „Auch mit dem Team verbinden?“. Der Vorschlag gilt höchstens 24 Stunden.";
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
      <button class="knopf-2" onclick={neuerCode} disabled={arbeitet}>{arbeitet ? "Bitte warten …" : "Neuen Code anzeigen"}</button>
      <button class="knopf-2" onclick={abbrechen} disabled={arbeitet}>Koppeln abbrechen</button>
    </div>
  {:else}
    {#if kontoStand.text}<p class="text klein" role="status">{kontoStand.text}</p>{/if}
    <ProgrammAnfrage {daten} app="brainstorm" stand={kontoStand} gemeldet={standSetzen} />
    <div class="zeile">
      {#if kontoStand.zustand === "anbieten"}
        <button class="knopf-2" onclick={() => ((meldung = fehler = ""), (fenster = "team"))} disabled={arbeitet}>Brainstorm 3000 auch ins Team holen …</button>
      {/if}
      <button class="knopf-2" onclick={() => ((meldung = fehler = ""), (fenster = "loesen"))} disabled={arbeitet}>Kopplung lösen …</button>
    </div>
  {/if}
  <div role="status">
    {#if meldung}<p class="erfolg">{meldung}</p>{/if}
  </div>
  {#if fehler}<div class="fehler" role="alert">{fehler}</div>{/if}
  {#if brainstormFehler && bs}<div class="fehler">Beim letzten Nachsehen: {brainstormFehler}</div>{/if}

{#if fenster === "code"}
  <Dialog titel="Code für Brainstorm 3000" speichern={async () => { code = ""; fenster = null; }} schliessen={() => { code = ""; fenster = null; }} knopf="Fertig" ohneAbbrechen>
    <p class="text">Öffne <b>Brainstorm 3000</b> auf diesem Computer, dort die Seite „Verbindungen“ und „Mit Dispo 3000 koppeln“. Gib diesen Code ein:</p>
    <p class="code" aria-label={`Code: ${code.split("").join(" ")}`}>{code}</p>
    <p class="text">Die beiden Programme tauschen dann verschlüsselt Dateien über einen Ordner auf diesem Computer aus. Nichts davon geht ins Internet.</p>
    <p class="hinweis">Dispo zeigt den Code nur jetzt. Ist er verloren, wähle „Neuen Code anzeigen“. Dieses Fenster schließt sich von selbst, sobald Brainstorm 3000 die Kopplung bestätigt.</p>
  </Dialog>
{:else if fenster === "team"}
  <Dialog titel="Brainstorm 3000 auch ins Team holen?" speichern={brainstormInsTeam} schliessen={() => (fenster = null)} knopf="Ja, vorschlagen">
    <p class="text">Dispo legt Brainstorm 3000 auf diesem Computer einen Vorschlag hin: „Auch mit dem Team{konto?.name ? ` „${konto.name}“` : ""} verbinden?“ Erst wenn du dort zustimmst, verbindet sich Brainstorm 3000.</p>
    <p class="text">Brainstorm bekommt dabei einen <b>eigenen</b> Ausweis. Deine Projekte dort bleiben auf diesem Computer, solange du keins davon ausdrücklich teilst. Deinen Plan sieht Brainstorm nie. Es bekommt nur Rufnamen, Abteilungen, Räume und die Tage, an denen jemand nicht da ist, ohne Grund. Dispos Passwort und Team-Schlüssel bleiben hier.</p>
    <p class="hinweis">Der Vorschlag liegt verschlüsselt im Ordner von Brainstorm 3000 und gilt höchstens 24 Stunden.</p>
  </Dialog>
{:else if fenster === "loesen"}
  <Dialog titel="Kopplung mit Brainstorm 3000 lösen?" speichern={loesen} schliessen={() => (fenster = null)} knopf="Ja, lösen">
    <p class="text">Dispo vergisst den gemeinsamen Schlüssel und räumt seine Nachrichten von Brainstorm 3000 weg.</p>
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
