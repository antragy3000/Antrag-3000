<script>
  // Brainstorm 3000 – Rahmen des Programms.
  // Ablauf: laden -> sperre (Sperrbildschirm) -> offen (Übersicht oder Projekt)
  // Organisationen ohne Passwort öffnen sich beim Start von selbst; den
  // Sperrbildschirm gibt es nur, wenn keine davon da ist.
  import { tick } from "svelte";
  import zeichen from "../../branding/icons/brainstorm-3000/icon.svg";
  import * as tresor from "./lib/tresor.js";
  import * as bs from "./lib/brainstorm.js";
  import { orgListe, dazunehmen } from "./lib/organisationen.js";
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
  import ProjektFenster from "./lib/ProjektFenster.svelte";
  import SeiteProjekte from "./lib/SeiteProjekte.svelte";
  import SeiteProjekt from "./lib/SeiteProjekt.svelte";
  import Symbol from "./lib/Symbol.svelte";
  import { version } from "../package.json";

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
  let projektId = $state(null); // null = Übersicht
  let aktiv = $derived(organisationen.find((o) => o.id === aktivId) ?? organisationen[0] ?? null);
  let projekt = $derived(aktiv?.daten.projekte.find((p) => p.id === projektId) ?? null);
  let orgEintraege = $derived(orgListe(organisationen, alleIds, gemerkt, aktiv?.id ?? null));
  let merkenMoeglich = $state(false);
  // Offenes Fenster: null | "neuAufsetzen" | "orgNeu" | "orgBearbeiten" | "orgPasswort" |
  // "projektNeu" | "projektBearbeiten" | {oeffnen: eintrag} | {vergessen: eintrag}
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
    organisationen = neu;
    sperrname.merken(speicher, neu);
    gemerkt = sperrname.lesen(speicher);
  }

  async function orgWechseln(id) {
    aktivId = id;
    projektId = null;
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
    await warteschlange; // erst laufendes Speichern abschließen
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

  async function orgUmbenennen(name) {
    await aendern(aktiv.id, (d) => ({ ...d, name }));
    offeneSetzen(organisationen); // Namensschild nachziehen
    zu();
  }

  async function orgPasswort(alt, neu) {
    const id = aktiv.id;
    // In der Warteschlange, damit nichts gleichzeitig gespeichert wird.
    const auftrag = warteschlange.then(async () => {
      const org = organisationen.find((o) => o.id === id);
      const r = await tresor.passwortAendern(id, alt, neu, org.daten);
      organisationen = organisationen.map((o) => (o.id === id ? { ...o, schutz: !!neu } : o));
      if (r?.vorversion_rest) throw new Error("Das Passwort ist geändert, aber eine ältere Sicherheitskopie der Datei ließ sich nicht löschen. Bitte starte Brainstorm 3000 neu und ändere das Passwort noch einmal.");
    });
    warteschlange = auftrag.catch(() => {});
    await auftrag;
    // Ohne Passwort braucht es kein „Merken“ mehr.
    if (!neu) await tresor.merkenVergessen([id]).catch(() => {});
    zu();
  }

  async function orgEntfernen() {
    const weg = aktiv.id;
    await warteschlange;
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

  // ---- Projekte ----
  const jetzt = () => new Date().toISOString();

  async function projektOeffnen(id) {
    projektId = id;
    await fokusInhalt();
  }
  async function projektAnlegen(name, vorlage) {
    let id;
    await aendern(aktiv.id, (d) => {
      const r = bs.projektAnlegen(d, name, vorlage, jetzt());
      id = r.id;
      return r.daten;
    });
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
    await aendern(aktiv.id, (d) => bs.projektLoeschen(d, projektId));
    zu();
    await projektOeffnen(null);
  }
</script>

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
          oeffnen={(e) => (fenster = { oeffnen: e })}
          neu={() => (fenster = "orgNeu")}
          bearbeiten={() => (fenster = "orgBearbeiten")}
          passwort={() => (fenster = "orgPasswort")}
        />
        <nav aria-label="Hauptnavigation">
          <ul><li><button class="punkt" aria-current="page" onclick={fokusInhalt}><Symbol name="tafel" />Projekte</button></li></ul>
        </nav>
        <div class="fuss">
          {#if organisationen.some((o) => o.schutz)}<button class="knopf-2" onclick={sperren}>Sperren</button>{/if}
          <p class="leise">Version {version}</p>
        </div>
      </aside>
    {/if}
    <main bind:this={hauptbereich}>
      {#if projekt}
        {#key projekt.id}
          <SeiteProjekt {projekt} zurueck={() => projektOeffnen(null)} bearbeiten={() => (fenster = "projektBearbeiten")} />
        {/key}
      {:else}
        {#key aktiv.id}
          <SeiteProjekte daten={aktiv.daten} oeffnen={projektOeffnen} neu={() => (fenster = "projektNeu")} />
        {/key}
      {/if}
    </main>
  </div>

  {#if fenster === "projektNeu"}
    <ProjektFenster daten={aktiv.daten} speichern={projektAnlegen} schliessen={zu} />
  {:else if fenster === "projektBearbeiten" && projekt}
    <ProjektFenster daten={aktiv.daten} {projekt} speichern={projektUmbenennen} archivieren={projektArchivieren} loeschen={projektLoeschen} schliessen={zu} />
  {:else if fenster === "orgNeu"}
    <OrgNeu {merkenMoeglich} liste={orgEintraege} aktivName={aktiv.daten.name} aktivSchutz={aktiv.schutz} pruefen={(p) => tresor.passwortPruefen(aktiv.id, p)} anlegen={orgAnlegen} schliessen={zu} />
  {:else if fenster === "orgPasswort"}
    <OrgPasswort name={aktiv.daten.name} schutz={aktiv.schutz} aendern={orgPasswort} schliessen={zu} />
  {:else if fenster === "orgBearbeiten"}
    <OrgBearbeiten org={{ id: aktiv.id, name: aktiv.daten.name }} liste={orgEintraege} umbenennen={orgUmbenennen} entfernen={orgEntfernen} schliessen={zu} />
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
  main{flex:1;min-width:0;min-height:0;display:flex;flex-direction:column}
</style>
