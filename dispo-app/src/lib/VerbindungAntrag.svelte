<script>
  // Eintrag „Antrag 3000“ unter Einstellungen › Verbindungen (D5-3).
  //
  // Koppelt diese Planung mit Antrag 3000 auf DEMSELBEN Computer: Dispo legt
  // ein verschlüsseltes Angebot in seinen Postfach-Ordner und zeigt einen
  // Code; den gibt man in Antrag 3000 ein. Danach liegt in beiden Tresoren
  // derselbe Schlüssel. Es geht nichts ins Internet (CLAUDE.md Prinzip 1),
  // und der Schlüssel ist Stufe 1 (verbindungen.js).
  //
  // Die Bestätigung von Antrag 3000 sucht Dispo, solange diese Seite offen
  // ist: gleich beim Öffnen, wenn das Fenster wieder nach vorn kommt, und
  // alle paar Sekunden, solange ein Angebot wartet.
  //
  // Nicht im Strg+Z-Verlauf (verlauf: false): Ein Rückgängig darf die
  // Kopplung nicht zurückdrehen (App.svelte nimmt sie dafür auch mit).
  import { onMount } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import Dialog from "./Dialog.svelte";
  import * as vb from "./verbindungen.js";

  let { daten, aendern } = $props();

  const NACHSEHEN_MS = 4000;

  let antrag = $derived(vb.antragVon(daten));
  let statusText = $derived(vb.statusText(daten));
  let antragDa = $state(true);
  let fenster = $state(null); // "code" | "loesen"
  let code = $state(""); // nur bis das Fenster zugeht – nirgends gespeichert
  let arbeitet = $state(false);
  let meldung = $state("");
  let fehler = $state("");
  let sucht = false;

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

  /** Liegt die Bestätigung von Antrag 3000 da? Dann „gekoppelt“. */
  async function nachsehen() {
    if (sucht || antrag?.status !== vb.ANGEBOTEN) return;
    sucht = true;
    try {
      const r = await vb.bestaetigungSuchen(daten, invoke);
      if (!r) return;
      await nichtImVerlauf((d) => vb.gekoppeltSetzen(d, r.kopplung_id, r.partner, jetzt()));
      // Erst nach dem Speichern aufräumen. Scheitert das, ist es harmlos.
      await invoke("antrag_post_entfernen", { kopplungId: r.kopplung_id, name: r.name }).catch(() => {});
      await invoke("antrag_angebot_entfernen", { kopplungId: r.kopplung_id }).catch(() => {});
      if (fenster === "code") fenster = null;
      code = "";
      fehler = "";
      meldung = `Gekoppelt mit Antrag 3000${r.partner.name ? ` („${r.partner.name}“)` : ""}.`;
    } catch (e) {
      fehler = e?.message ?? String(e);
    } finally {
      sucht = false;
    }
  }

  onMount(() => {
    invoke("antrag_da").then((da) => (antragDa = da)).catch(() => {});
    nachsehen();
    const vorn = () => nachsehen();
    window.addEventListener("focus", vorn);
    const takt = setInterval(nachsehen, NACHSEHEN_MS);
    return () => {
      window.removeEventListener("focus", vorn);
      clearInterval(takt);
    };
  });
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
    <button class="knopf-2" onclick={() => ((meldung = fehler = ""), (fenster = "loesen"))} disabled={arbeitet}>Kopplung lösen …</button>
  {/if}
  <div role="status">
    {#if meldung}<p class="erfolg">{meldung}</p>{/if}
  </div>
  {#if fehler}<div class="fehler" role="alert">{fehler}</div>{/if}

{#if fenster === "code"}
  <Dialog titel="Code für Antrag 3000" speichern={async () => { code = ""; fenster = null; }} schliessen={() => { code = ""; fenster = null; }} knopf="Fertig" ohneAbbrechen>
    <p class="text">Öffne <b>Antrag 3000</b> auf diesem Computer und gib dort unter „Mit Dispo 3000 koppeln“ diesen Code ein:</p>
    <p class="code" aria-label={`Code: ${code.split("").join(" ")}`}>{code}</p>
    <p class="text">Danach tauschen die beiden Programme Projekte, Fristen und Zahlen verschlüsselt über einen Ordner auf diesem Computer aus. Nichts davon geht ins Internet.</p>
    <p class="hinweis">Dispo zeigt den Code nur jetzt. Ist er verloren, wähle „Neuen Code anzeigen“. Dieses Fenster schließt sich von selbst, sobald Antrag 3000 die Kopplung bestätigt.</p>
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
