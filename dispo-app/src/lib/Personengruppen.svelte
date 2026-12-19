<script>
  // Personengruppen auf der Seite „Personen“ (H3a, personengruppen.js):
  // eine knappe Zeile mit allen Gruppen über der Personenliste und das
  // Fenster zum Anlegen und Bearbeiten. Steht OBEN, weil die Personenliste
  // lang werden kann – darunter fände die Gruppen niemand.
  import * as g from "./personengruppen.js";
  import { neueId } from "./bestand.js";
  import Dialog from "./Dialog.svelte";

  import { seiteSichtbar } from "./bausteine.js";

  let { daten, aendern } = $props();

  let gruppen = $derived(g.alleGruppen(daten));
  let doppelt = $derived(g.doppelteNamen(daten));
  let entwurf = $state(null);
  let neu = $state(false);
  let ff = $state({});
  // „Wofür?“ nur, wenn die Organisation den Spielplan benutzt (oder die Gruppe schon dafür da ist).
  let mitWofuer = $state(false);
  let gelesen = $derived(g.externeLesen(entwurf?.externeText));

  // Zur Wahl: alle Aktiven, dazu Archivierte, die schon drinstehen.
  let schonDrin = $state.raw([]);
  let wahl = $derived((daten.personen ?? []).filter((p) => !p.archiviert || schonDrin.includes(p.id)).sort((a, b) => (a.rufname ?? "").localeCompare(b.rufname ?? "", "de")));

  function oeffnen(x) {
    neu = !x;
    ff = {};
    entwurf = x ? { id: x.id, name: x.name, personen: [...x.personen], versand: x.versand ?? "einzeln", verteiler: x.verteiler ?? "", fuer: g.nurSpielplan(x) ? "spielplan" : "alle", externeText: g.externeText(x) } : { id: neueId(), name: "", personen: [], versand: "einzeln", verteiler: "", fuer: "alle", externeText: "" };
    mitWofuer = seiteSichtbar(daten, "spielplan") || entwurf.fuer === "spielplan";
    schonDrin = x?.personen ?? [];
  }
  const zu = () => (entwurf = null);

  async function speichern() {
    const { fehler, wert } = g.gruppePruefen(daten, entwurf);
    ff = fehler;
    if (Object.keys(fehler).length) throw new Error("Bitte die markierten Angaben prüfen.");
    await aendern((d) => g.gruppeSetzen(d, wert));
    zu();
  }
</script>

<section aria-labelledby="pg-titel">
  <h2 id="pg-titel">Personengruppen</h2>
  {#if gruppen.length}
    <ul>
      {#each gruppen as x (x.id)}
        {@const n = g.mitglieder(daten, x).length + g.externeVon(x).length}
        <li><button class="gruppe" onclick={() => oeffnen(x)}>{x.name} <span>({g.ueberVerteiler(x) ? "Verteiler" : n === 1 ? "1 Person" : `${n} Personen`}{g.nurSpielplan(x) ? ", nur Spielplan" : ""})</span></button></li>
      {/each}
    </ul>
  {:else}
    <p>Wer oft zusammen Pläne bekommt, z. B. „Leitung“ – beim Verschicken mit einem Klick angekreuzt.</p>
  {/if}
  {#if doppelt.length}
    <p class="doppelt">Doppelt: {doppelt.map((x) => `„${x}“`).join(", ")}. Wahrscheinlich habt ihr die Gruppe auf zwei Computern angelegt. Lösche eine davon oder benenne sie um – für das ganze Team.</p>
  {/if}
  <button class="knopf-2" onclick={() => oeffnen(null)}>+ Personengruppe</button>
</section>

{#if entwurf}
  <Dialog
    titel={neu ? "Neue Personengruppe" : `Gruppe „${entwurf.name}“ bearbeiten`}
    {speichern}
    schliessen={zu}
    archiviert={neu ? undefined : false}
    loeschen={async () => { await aendern((d) => g.gruppeLoeschen(d, entwurf.id)); zu(); }}
    loeschText="Gruppe löschen …"
    loeschFrage={`Gruppe löschen? Die Personen darin bleiben.${daten.team?.geteilt_am ? " Die Gruppe verschwindet auf allen Planungsrechnern deines Teams." : ""}`}
  >
    <div class="feld">
      <label for="pg-name">Name der Gruppe</label>
      <input id="pg-name" bind:value={entwurf.name} autocomplete="off" maxlength="80" placeholder="z. B. Leitung" aria-invalid={!!ff.name} aria-describedby={ff.name ? "pg-name-f" : undefined} />
      {#if ff.name}<p class="fehlertext" id="pg-name-f">{ff.name}</p>{/if}
    </div>
    {#if mitWofuer}
      <fieldset class="feld" aria-describedby={ff.fuer ? "pg-fuer-f" : undefined}>
        <legend>Wofür ist die Gruppe?</legend>
        <label class="wahl"><input type="radio" name="pg-fuer" value="alle" bind:group={entwurf.fuer} /> Für alle Pläne (nur Leute aus eurer Personenliste)</label>
        <label class="wahl"><input type="radio" name="pg-fuer" value="spielplan" bind:group={entwurf.fuer} /> Nur für den Spielplan – auch Leute von außerhalb, z. B. Presse</label>
        {#if ff.fuer}<p class="fehlertext" id="pg-fuer-f">{ff.fuer}</p>{/if}
      </fieldset>
    {/if}
    <fieldset class="feld">
      <legend>Wohin geht die Mail?</legend>
      <label class="wahl"><input type="radio" name="pg-versand" value="einzeln" bind:group={entwurf.versand} /> An jede Person einzeln (an ihre eigene Adresse)</label>
      <label class="wahl"><input type="radio" name="pg-versand" value="verteiler" bind:group={entwurf.versand} /> An eine Verteileradresse, z. B. leitung@theater.de</label>
    </fieldset>
    {#if entwurf.versand === "verteiler"}
      <div class="feld">
        <label for="pg-verteiler">Verteileradresse</label>
        <input id="pg-verteiler" type="email" bind:value={entwurf.verteiler} autocomplete="off" aria-invalid={!!ff.verteiler} aria-describedby={ff.verteiler ? "pg-verteiler-f pg-verteiler-h" : "pg-verteiler-h"} />
        {#if ff.verteiler}<p class="fehlertext" id="pg-verteiler-f">{ff.verteiler}</p>{/if}
        <p class="leise-text" id="pg-verteiler-h">
          Wer darauf steht, bestimmt dein Mail-Anbieter – Dispo kann das nicht nachsehen. Schick zuerst eine Probemail: Manche Verteiler nehmen
          Mails nur von bestimmten Absendern oder nicht über „Bcc“ an.
        </p>
      </div>
    {/if}
    {#if entwurf.fuer === "spielplan" || entwurf.externeText.trim()}
      <div class="feld">
        <label for="pg-externe">Leute von außerhalb (je Zeile eine Person)</label>
        <textarea id="pg-externe" rows="5" bind:value={entwurf.externeText} autocomplete="off" spellcheck="false" placeholder={"Anna Beispiel <anna@zeitung.de>\nredaktion@radio.de"} aria-invalid={!!ff.externe} aria-describedby={ff.externe ? "pg-externe-f pg-externe-h" : "pg-externe-h"}></textarea>
        {#if ff.externe}<p class="fehlertext" id="pg-externe-f">{ff.externe}</p>{/if}
        <p class="leise-text" id="pg-externe-h">
          {gelesen.externe.length === 1 ? "1 Adresse" : `${gelesen.externe.length} Adressen`} erkannt. „Name, Adresse“ geht auch – du kannst eine Liste aus einer Tabelle einfügen.
          Trag nur Leute ein, die den Spielplan bekommen möchten. Sie stehen nie bei Dispo, Probeplan oder Gastspiel-Mappe zur Wahl.
        </p>
      </div>
    {/if}
    <fieldset class="feld" aria-describedby={ff.personen ? "pg-leute-f" : entwurf.versand === "verteiler" ? "pg-leute-h" : undefined}>
      <legend>{entwurf.versand === "verteiler" ? "Wer steht auf dem Verteiler? (freiwillig)" : entwurf.fuer === "spielplan" ? "Wer aus dem Haus gehört dazu? (freiwillig)" : "Wer gehört dazu?"}</legend>
      {#if entwurf.versand === "verteiler"}<p class="leise-text klein" id="pg-leute-h">Wer hier angekreuzt ist, bekommt den Plan nur über den Verteiler und nicht doppelt.</p>{/if}
      <ul class="leute">
        {#each wahl as p (p.id)}
          <li>
            <label>
              <input type="checkbox" value={p.id} bind:group={entwurf.personen} />
              <span>{p.rufname}{p.name ? ` (${p.name})` : ""}</span>
              <span class="leise-text">{p.archiviert ? "archiviert – bekommt keine Pläne" : (p.abteilungen ?? []).join(", ")}</span>
            </label>
          </li>
        {/each}
      </ul>
      {#if ff.personen}<p class="fehlertext" id="pg-leute-f">{ff.personen}</p>{/if}
    </fieldset>
    <p class="leise-text klein">
      {entwurf.fuer === "spielplan" ? "Die Gruppe steht nur beim Verschicken des Spielplans zur Wahl, nicht bei den anderen Plänen." : "Die Gruppe steht beim Verschicken von Plänen in der Schnellwahl."} {#if daten.team?.geteilt_am}Alle Planungsrechner deines Teams sehen die Gruppe{entwurf.fuer === "spielplan" ? ", auch die Adressen von außerhalb" : ""} – der Server kann sie nicht lesen.{:else}Sie bleibt auf diesem Computer{daten.team ? ", bis ihr den Plan teilt" : ""}.{/if}
    </p>
  </Dialog>
{/if}

<style>
  section{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin:0 0 16px}
  h2{font-size:var(--fs-md, 1rem);margin:0}
  section p.doppelt{flex:1 1 100%;color:var(--sig-warnung-text);background:var(--sig-warnung-bg);border:1px solid var(--sig-warnung-rand);border-radius:var(--radius);padding:6px 10px;max-width:720px}
  section p{margin:0;color:var(--n-text-2);font-size:var(--fs-sm)}
  section ul{list-style:none;display:flex;flex-wrap:wrap;gap:8px;margin:0;padding:0}
  .gruppe{font:inherit;font-size:var(--fs-sm);font-weight:600;color:var(--n-text);background:#fff;border:1px solid var(--n-muted);border-radius:var(--radius);padding:6px 10px;cursor:pointer}
  .gruppe:hover{background:var(--n-flaeche-2)}
  .gruppe span{font-weight:400;color:var(--n-text-2)}
  .leute{list-style:none;margin:0;padding:4px 8px;border:1px solid var(--n-rand);border-radius:var(--radius);max-height:300px;overflow-y:auto}
  .leute label{font-size:1rem;margin:0;display:flex;align-items:baseline;flex-wrap:wrap;gap:8px;padding:3px 0;font-weight:400}
  .wahl{display:flex;align-items:center;gap:8px;font-size:1rem;font-weight:400;margin:0 0 4px}
  p.leise-text{margin:4px 0 0}
  .leise-text{color:var(--n-text-2);font-size:var(--fs-sm);font-weight:400}
  p.klein{margin:0 0 8px}
</style>
