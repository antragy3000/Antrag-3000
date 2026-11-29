<script>
  // Karte "Team" in den Einstellungen (D3): Team gründen oder per Einladung
  // beitreten, weitere Geräte einladen, den Plan teilen oder zurückziehen.
  //
  // WARUM so vorsichtig: Das ist der einzige Ort, an dem Dispo etwas ins
  // Internet schickt. Geteilt wird nur, wenn jemand hier auf „Plan teilen“
  // drückt – und dann nur das Stufe-3-Paket (feste Termine des gültigen
  // Plans), gebaut in team.js. Kontakte, Notizen, Honorare, Gagen, Entwürfe
  // und der Geräte-Ausweis bleiben auf diesem Computer.
  //
  // Team-Änderungen kommen nicht in den Strg+Z-Verlauf (verlauf: false):
  // Ein Rückgängig darf den Ausweis nicht zurückdrehen.
  import { invoke } from "@tauri-apps/api/core";
  import Dialog from "./Dialog.svelte";
  import * as tm from "./team.js";
  import { stufe3Paket } from "./stufen.js";

  let { daten, aendern, heute } = $props();

  let team = $derived(daten.team ?? null);
  let fenster = $state(null); // "gruenden" | "beitreten" | "einladen" | "zurueckziehen" | "trennen"
  let teamName = $state("");
  let geraetName = $state("");
  let einladung = $state(null);
  let arbeitet = $state(false);
  let meldung = $state("");
  let fehler = $state("");
  let ff = $state({});

  const teamSetzen = (neu) =>
    aendern(
      (d) => {
        const n = { ...d };
        if (neu) n.team = neu;
        else delete n.team;
        return n;
      },
      { verlauf: false },
    );

  function oeffnen(art) {
    meldung = fehler = "";
    ff = {};
    teamName = art === "gruenden" ? daten.name : "";
    geraetName = "";
    fenster = art;
  }
  const schliessen = () => (fenster = null);

  function nameNoetig() {
    ff = {};
    if (!geraetName.trim()) ff.geraet = "Bitte einen Namen für das Gerät eingeben (z. B. „Laptop Dispo“).";
    if (fenster === "gruenden" && !teamName.trim()) ff.team = "Bitte einen Namen für das Team eingeben.";
    if (Object.keys(ff).length) throw new Error("Bitte die markierten Felder ausfüllen.");
  }

  async function gruenden() {
    nameNoetig();
    const z = await invoke("team_gruenden", { teamUrl: tm.STANDARD.teamUrl, syncAdresse: tm.STANDARD.adresse, teamName: teamName.trim(), geraetName: geraetName.trim() });
    await teamSetzen(tm.zugangAus(z, heute, tm.neuePlanId(), true));
    fenster = null;
    meldung = "Team gegründet. Dieses Gerät ist der Team-Eigentümer und kann weitere Geräte einladen.";
  }

  // Erst die Datei wählen, dann nach dem Gerätenamen fragen.
  async function einladungOeffnen() {
    meldung = fehler = "";
    try {
      const pfad = await invoke("einladung_waehlen");
      if (!pfad) return;
      einladung = await invoke("einladung_lesen", { pfad });
      oeffnen("beitreten");
    } catch (e) {
      fehler = e?.message ?? String(e);
    }
  }

  async function beitreten() {
    nameNoetig();
    const z = await invoke("einladung_annehmen", { einladung, geraetName: geraetName.trim() });
    await teamSetzen(tm.zugangAus(z, heute, tm.planIdAusEinladung(einladung)));
    einladung = null;
    fenster = null;
    meldung = "Mit dem Team verbunden. Die Einladung ist damit verbraucht.";
  }

  async function einladen() {
    nameNoetig();
    const ziel = await invoke("einladung_ziel_waehlen", { geraetName: geraetName.trim() });
    if (!ziel) return; // abgebrochen: Fenster bleibt offen
    const { ablauf } = await tm.einladen(daten, invoke, geraetName.trim(), ziel);
    fenster = null;
    meldung = `Einladung gespeichert${ablauf ? ` (gültig bis ${ablauf.slice(0, 10).split("-").reverse().join(".")})` : ""}. Gib die Datei nur dem neuen Gerät – wer sie hat, kann einmal beitreten.`;
  }

  async function teilen() {
    meldung = fehler = "";
    arbeitet = true;
    try {
      const anzahl = stufe3Paket(daten).termine.length;
      const erg = await tm.planTeilen(daten, invoke, heute, teamSetzen);
      await teamSetzen(erg.team);
      meldung = `Plan geteilt: ${anzahl} ${anzahl === 1 ? "fester Termin" : "feste Termine"}.` + (erg.ueberschrieben ? " Ein anderes Gerät hatte inzwischen geteilt – jetzt gilt dieser Stand." : "");
    } catch (e) {
      fehler = e?.message ?? String(e);
    } finally {
      arbeitet = false;
    }
  }

  async function zurueckziehen() {
    await teamSetzen(await tm.planZurueckziehen(daten, invoke));
    fenster = null;
    meldung = "Plan vom Server genommen. Die Verbindung zum Team bleibt.";
  }

  async function trennen() {
    await teamSetzen(null);
    fenster = null;
    meldung = "Verbindung getrennt. Der Geräte-Ausweis ist auf diesem Computer gelöscht.";
  }
</script>

<section class="karte" aria-labelledby="ei-team">
  <h3 id="ei-team">Team</h3>
  <p class="text">{tm.zustandText(team, heute)}</p>
  <details class="was klein">
    <summary>Was wird geteilt?</summary>
    <p>Nur wenn du auf „Plan teilen“ drückst, und nur, was Mitwirkende sehen sollen:</p>
    <ul>
      <li>die <b>festen Termine des gültigen Plans</b>: Titel, Datum, Zeit, Ort, Hinweis und welche Abteilungen dabei sind</li>
      <li>Rufnamen und Abteilungen der Personen</li>
      <li>Produktionen mit Rollen, Gruppen, Inhaltshinweisen und Kartenlink</li>
      <li>Spielstätten und Räume mit Adresse und Barrierefreiheit, samt Ansprechperson dafür</li>
    </ul>
    <p><b>Auf diesem Computer bleiben:</b> volle Namen und Kontaktdaten der Personen, Notizen, Honorare, Gagen, Quittungen, Entwürfe, Versionen, Sperrtermine, Berichte und der Geräte-Ausweis.</p>
  </details>

  {#if !team}
    <div class="zeile">
      <button class="knopf-2" onclick={() => oeffnen("gruenden")}>Neues Team gründen …</button>
      <button class="knopf-2" onclick={einladungOeffnen}>Einladung öffnen …</button>
    </div>
  {:else}
    <div class="zeile">
      <button class="knopf" onclick={teilen} disabled={arbeitet}>{arbeitet ? "Bitte warten …" : "Plan jetzt teilen"}</button>
      {#if team.eigentuemer}<button class="knopf-2" onclick={() => oeffnen("einladen")} disabled={arbeitet}>Gerät einladen …</button>{/if}
      {#if team.geteilt_am}<button class="knopf-2" onclick={() => oeffnen("zurueckziehen")} disabled={arbeitet}>Plan zurückziehen …</button>{/if}
      <button class="knopf-2" onclick={() => oeffnen("trennen")} disabled={arbeitet}>Verbindung trennen …</button>
    </div>
  {/if}

  <div role="status">
    {#if meldung}<p class="erfolg">{meldung}</p>{/if}
  </div>
  {#if fehler}<div class="fehler" role="alert">{fehler}</div>{/if}
</section>

{#if fenster === "gruenden"}
  <Dialog titel="Neues Team gründen" speichern={gruenden} {schliessen} knopf="Team gründen">
    <p class="text">Dispo meldet sich beim Team-Server an und bekommt einen Geräte-Ausweis. Der Ausweis liegt verschlüsselt in dieser Planung.</p>
    <div class="feld">
      <label for="tv-team">Name des Teams</label>
      <input id="tv-team" bind:value={teamName} autocomplete="off" aria-invalid={!!ff.team} aria-describedby={ff.team ? "tv-team-f" : undefined} />
      {#if ff.team}<p class="fehlertext" id="tv-team-f">{ff.team}</p>{/if}
    </div>
    {@render geraetFeld("Name dieses Geräts")}
  </Dialog>
{:else if fenster === "beitreten"}
  <Dialog titel="Einem Team beitreten" speichern={beitreten} {schliessen} knopf="Beitreten">
    <p class="text">Die Einladung ist in Ordnung{einladung?.ablauf ? ` (gültig bis ${einladung.ablauf.slice(0, 10).split("-").reverse().join(".")})` : ""}. Sie lässt sich nur einmal benutzen.</p>
    <p class="text klein">Team-Server: <b>{einladung?.sync_adresse}</b>{einladung?.sync_adresse !== tm.STANDARD.adresse ? " – nicht der übliche Server. Nur beitreten, wenn du diesem Server vertraust." : ""}</p>
    {@render geraetFeld("Name dieses Geräts")}
  </Dialog>
{:else if fenster === "einladen"}
  <Dialog titel="Gerät einladen" speichern={einladen} {schliessen} knopf="Einladung speichern …">
    <p class="text">Dispo speichert eine Einladungs-Datei. Gib sie dem neuen Gerät (z. B. per USB-Stick) – dort unter Einstellungen › Team › „Einladung öffnen“. Einladen kann nur das Gerät, das das Team gegründet hat.</p>
    {@render geraetFeld("Name des neuen Geräts")}
  </Dialog>
{:else if fenster === "zurueckziehen"}
  <Dialog titel="Plan zurückziehen?" speichern={zurueckziehen} {schliessen} knopf="Ja, zurückziehen">
    <p class="text">Der geteilte Plan wird vom Server gelöscht – auch für die anderen Geräte im Team. Hier auf diesem Computer bleibt alles, wie es ist.</p>
  </Dialog>
{:else if fenster === "trennen"}
  <Dialog titel="Verbindung trennen?" speichern={trennen} {schliessen} knopf="Ja, trennen">
    <p class="text">Der Geräte-Ausweis wird aus dieser Planung gelöscht. Wieder verbinden geht nur mit einer neuen Einladung.</p>
    {#if team?.eigentuemer}<p class="hinweis"><b>Achtung:</b> Dieses Gerät hat das Team gegründet und ist das einzige, das Einladungen ausstellen kann. Nach dem Trennen kann niemand mehr ein Gerät in dieses Team einladen – auch dieses nicht.</p>{/if}
    {#if team?.geteilt_am}<p class="hinweis">Der geteilte Plan bleibt auf dem Server. Wenn er weg soll: vorher „Plan zurückziehen“.</p>{/if}
  </Dialog>
{/if}

{#snippet geraetFeld(beschriftung)}
  <div class="feld">
    <label for="tv-geraet">{beschriftung}</label>
    <input id="tv-geraet" bind:value={geraetName} autocomplete="off" placeholder="z. B. Laptop Dispo" aria-invalid={!!ff.geraet} aria-describedby={ff.geraet ? "tv-geraet-f" : undefined} />
    {#if ff.geraet}<p class="fehlertext" id="tv-geraet-f">{ff.geraet}</p>{/if}
  </div>
{/snippet}

<style>
  h3{font-size:var(--fs-md);margin:0 0 8px}
  .text{max-width:680px;line-height:1.5;margin:0 0 10px}
  .klein{font-size:var(--fs-sm)}
  .karte{background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius);padding:14px 16px;margin:12px 0;max-width:760px}
  .zeile{display:flex;flex-wrap:wrap;gap:8px;margin-top:6px}
  .was{max-width:680px;margin:0 0 12px;line-height:1.45}
  .was summary{cursor:pointer;color:var(--n-text-2);font-weight:600}
  .was p{margin:6px 0}
  .was ul{margin:4px 0;padding-left:20px}
  .erfolg{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text);border-radius:var(--radius);padding:8px 10px;font-size:var(--fs-sm);margin:12px 0 0;max-width:680px;overflow-wrap:anywhere}
  .fehler{margin-top:12px;max-width:680px}
</style>
