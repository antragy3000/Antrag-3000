<script>
  // Eintrag „Antrag 3000“ unter Einstellungen › Verbindungen (D5-3).
  //
  // Koppelt diese Planung mit Antrag 3000 auf DEMSELBEN Computer: Dispo legt
  // ein verschlüsseltes Angebot in seinen Postfach-Ordner und zeigt einen
  // Code; den gibt man in Antrag 3000 ein. Danach liegt in beiden Tresoren
  // derselbe Schlüssel. Es geht nichts ins Internet (CLAUDE.md Prinzip 1),
  // und der Schlüssel ist Stufe 1 (verbindungen.js).
  //
  // Die Bestätigung von Antrag 3000 sucht seit D5-5 die App selbst
  // (App.svelte antragNachsehen) – auch, wenn diese Seite zu ist. Hier wird
  // nur angezeigt, dass es geklappt hat.
  //
  // Nicht im Strg+Z-Verlauf (verlauf: false): Ein Rückgängig darf die
  // Kopplung nicht zurückdrehen (App.svelte nimmt sie dafür auch mit).
  import { onMount, untrack } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import Dialog from "./Dialog.svelte";
  import * as vb from "./verbindungen.js";
  import * as kt from "./konto.js";
  import { kontoWaechter } from "./kontoWaechter.js";
  import ProgrammAnfrage from "./ProgrammAnfrage.svelte";
  import { STANDARD } from "./team.js";

  // antragFehler: letzter Fehler beim Nachsehen im Postfach (App.svelte).
  let { daten, aendern, antragFehler = "" } = $props();

  let antrag = $derived(vb.antragVon(daten));
  let statusText = $derived(vb.statusText(daten));
  let antragDa = $state(true);
  let fenster = $state(null); // "code" | "loesen" | "team"
  let code = $state(""); // nur bis das Fenster zugeht – nirgends gespeichert
  let arbeitet = $state(false);
  let meldung = $state("");
  let fehler = $state("");

  const jetzt = () => new Date().toISOString();
  const nichtImVerlauf = (fn) => aendern(fn, { verlauf: false });

  /** Angebot (neu) ablegen und den Code zeigen. */
  async function angebotZeigen(a) {
    code = await invoke("antrag_angebot_ablegen", {
      kopplungId: a.kopplung_id,
      schluessel: a.schluessel,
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

  // Erst den Schlüssel im Tresor speichern, DANN das Angebot ablegen – so
  // kennt Antrag 3000 nie einen Schlüssel, den Dispo vergessen hat.
  const koppeln = () =>
    ausfuehren(async () => {
      const k = await invoke("kopplung_neu");
      const neu = await nichtImVerlauf((d) => vb.angebotSetzen(d, k, jetzt()));
      await angebotZeigen(vb.antragVon(neu));
    });

  const neuerCode = () => ausfuehren(() => angebotZeigen(antrag));

  // Erst die Dateien weg, dann den Schlüssel: Klappt das Löschen nicht,
  // bleibt alles beim Alten (kein Angebot ohne Schlüssel im Tresor).
  async function trennen() {
    const kid = antrag.kopplung_id;
    await invoke("antrag_kopplung_aufraeumen", { kopplungId: kid });
    await nichtImVerlauf((d) => (vb.antragVon(d)?.kopplung_id === kid ? vb.loesen(d) : d));
  }
  const abbrechen = () =>
    ausfuehren(async () => {
      await trennen();
      meldung = "Angebot zurückgezogen. Der alte Code gilt nicht mehr.";
    });
  async function loesen() {
    await trennen();
    fenster = null;
    meldung = "Kopplung gelöst. Löse sie bitte auch in Antrag 3000.";
  }

  // Angebot -> gekoppelt (die App hat die Bestätigung gefunden): Code-Fenster
  // zu und Bescheid sagen.
  let vorher = untrack(() => antrag?.status ?? null);
  $effect(() => {
    const jetztStatus = antrag?.status ?? null;
    untrack(() => {
      if (vorher === vb.ANGEBOTEN && jetztStatus === vb.GEKOPPELT) {
        if (fenster === "code") fenster = null;
        code = "";
        fehler = "";
        meldung = `Gekoppelt mit Antrag 3000${antrag.partner?.name ? ` („${antrag.partner.name}“)` : ""}.`;
      }
      vorher = jetztStatus;
    });
  });

  onMount(() => {
    invoke("antrag_da").then((da) => (antragDa = da)).catch(() => {});
  });

  // ---- Gemeinsames Konto (K2): Ist Antrag 3000 auch im Team? ----
  // Gefragt wird nur, wenn diese Planung im Team UND mit Antrag gekoppelt ist.
  // Offline bleibt die Zeile einfach weg – es ist nur eine Anzeige.
  // Hat ein anderer Computer das Team gegründet, braucht es dessen Zustimmung.
  let konto = $state(null);
  let waechter = null; // sieht nach, solange die Karte offen ist (kontoWaechter.js)
  let anfragen = $state(null);
  let kontoStand = $derived(kt.kontoStand(daten, konto, "antrag", anfragen));
  const standSetzen = (s) => {
    konto = s.konto;
    anfragen = s.anfragen;
  };
  let kontoFrage = $derived(daten?.team?.ausweis_pem && antrag?.status === vb.GEKOPPELT ? `${daten.team.adresse}|${daten.team.ausweis_pem.length}` : "");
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
  const IM_TEAM = "Antrag 3000 ist jetzt im Team.";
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

  // Fehler zeigt das Fenster selbst (Dialog.svelte), es bleibt dann offen.
  async function antragInsTeam() {
    meldung = fehler = "";
    let erg;
    try {
      erg = await kt.antragDazuholen({ daten, aufruf: invoke, server: STANDARD.teamUrl, jetzt: jetzt() });
    } catch (e) {
      // Vielleicht ist es inzwischen schon im Team: Dann ist das kein Fehler.
      await waechter?.nachsehen();
      if (kontoStand.zustand === "verbunden") return imTeam();
      throw e;
    }
    waechter?.melden(erg);
    waechter?.vorgeschlagen();
    fenster = null;
    meldung = "Erledigt. Öffne Antrag 3000 auf diesem Computer – dort steht dann „Auch mit dem Team verbinden?“. Der Vorschlag gilt höchstens 24 Stunden.";
    vorgeschlagen = true;
  }
</script>

<li class="eintrag">
  <div class="kopf">
    <div>
      <b id="vb-antrag">Antrag 3000</b>
      <p class="leise">Projekt aus dem Förderantrag übernehmen, Zuschauerzahlen für den Sachbericht, Förderfristen im Kalender.</p>
    </div>
  </div>
  <p class="text klein" role="status">{statusText}</p>
  {#if !antrag}
    {#if !antragDa}<p class="hinweis klein">Antrag 3000 scheint auf diesem Computer noch nicht eingerichtet zu sein. Du kannst trotzdem schon koppeln.</p>{/if}
    <button class="knopf-2" onclick={koppeln} disabled={arbeitet} aria-describedby="vb-antrag">{arbeitet ? "Bitte warten …" : "Mit Antrag 3000 koppeln …"}</button>
  {:else if antrag.status === vb.ANGEBOTEN}
    <div class="zeile">
      <button class="knopf-2" onclick={neuerCode} disabled={arbeitet}>{arbeitet ? "Bitte warten …" : "Neuen Code anzeigen"}</button>
      <button class="knopf-2" onclick={abbrechen} disabled={arbeitet}>Koppeln abbrechen</button>
    </div>
  {:else}
    {#if kontoStand.text}<p class="text klein" role="status">{kontoStand.text}</p>{/if}
    <ProgrammAnfrage {daten} app="antrag" stand={kontoStand} gemeldet={(s) => waechter?.melden(s)} />
    <div class="zeile">
      {#if kontoStand.zustand === "anbieten"}
        <button class="knopf-2" onclick={() => ((meldung = fehler = ""), (fenster = "team"))} disabled={arbeitet}>Antrag 3000 auch ins Team holen …</button>
      {/if}
      <button class="knopf-2" onclick={() => ((meldung = fehler = ""), (fenster = "loesen"))} disabled={arbeitet}>Kopplung lösen …</button>
    </div>
  {/if}
  <div role="status">
    {#if meldung}<p class="erfolg">{meldung}</p>{/if}
  </div>
  {#if fehler}<div class="fehler" role="alert">{fehler}</div>{/if}
  {#if antragFehler && antrag}<div class="fehler">Beim letzten Nachsehen: {antragFehler}</div>{/if}

{#if fenster === "code"}
  <Dialog titel="Code für Antrag 3000" speichern={async () => { code = ""; fenster = null; }} schliessen={() => { code = ""; fenster = null; }} knopf="Fertig" ohneAbbrechen>
    <p class="text">Öffne <b>Antrag 3000</b> auf diesem Computer und gib dort unter „Mit Dispo 3000 koppeln“ diesen Code ein:</p>
    <p class="code" aria-label={`Code: ${code.split("").join(" ")}`}>{code}</p>
    <p class="text">Danach tauschen die beiden Programme Projekte, Fristen und Zahlen verschlüsselt über einen Ordner auf diesem Computer aus. Nichts davon geht ins Internet.</p>
    <p class="hinweis">Dispo zeigt den Code nur jetzt. Ist er verloren, wähle „Neuen Code anzeigen“. Dieses Fenster schließt sich von selbst, sobald Antrag 3000 die Kopplung bestätigt.</p>
  </Dialog>
{:else if fenster === "team"}
  <Dialog titel="Antrag 3000 auch ins Team holen?" speichern={antragInsTeam} schliessen={() => (fenster = null)} knopf="Ja, vorschlagen">
    <p class="text">Dispo legt Antrag 3000 auf diesem Computer einen Vorschlag hin: „Auch mit dem Team{konto?.name ? ` „${konto.name}“` : ""} verbinden?“ Erst wenn du dort zustimmst, verbindet sich Antrag 3000.</p>
    <p class="text">Antrag 3000 bekommt dabei einen <b>eigenen</b> Ausweis. Es sieht nur seine eigenen Daten (Merkliste, Status, Katalog) – nie deinen Plan. Dispos Passwort und Team-Schlüssel bleiben hier.</p>
    <p class="hinweis">Der Vorschlag liegt verschlüsselt im Ordner von Antrag 3000 und gilt höchstens 24 Stunden.</p>
  </Dialog>
{:else if fenster === "loesen"}
  <Dialog titel="Kopplung mit Antrag 3000 lösen?" speichern={loesen} schliessen={() => (fenster = null)} knopf="Ja, lösen">
    <p class="text">Dispo vergisst den gemeinsamen Schlüssel und räumt seine Nachrichten von Antrag 3000 weg. Was schon übernommen ist, bleibt.</p>
    <p class="hinweis">Löse die Kopplung danach auch in Antrag 3000. Neu koppeln geht jederzeit mit einem neuen Code.</p>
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
