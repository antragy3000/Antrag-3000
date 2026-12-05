<script>
  // „Zahlen an Antrag 3000“ (D5-7): Vorschau der Zahlen für den Sachbericht,
  // dann „Senden“. Rechnen und Positivliste: sachberichtZahlen.js. Gesendet
  // wird nur auf Knopfdruck, verschlüsselt ins Postfach von Antrag 3000 auf
  // diesem Computer (postfach.rs) – nie übers Netz.
  import { invoke } from "@tauri-apps/api/core";
  import { version } from "../../package.json";
  import Dialog from "./Dialog.svelte";
  import * as sz from "./sachberichtZahlen.js";
  import { datumDeutsch } from "./bestand.js";
  import { tagText } from "./termine.js";

  let { daten, zeitraum, org, heute, schliessen } = $props();

  let gesendet = $state(false);
  let r = $derived(sz.zahlenBerechnen(daten, zeitraum, heute));
  let regelText = $derived(
    r.regel.alle
      ? "alle festen Vorstellungen und Proben"
      : `feste Vorstellungen und Proben von ${r.regel.produktionen.map((p) => `„${p.name}“`).join(", ")}`,
  );
  const mal = (n, eins, viele) => `${n} ${n === 1 ? eins : viele}`;
  const zahl = (n) => n.toLocaleString("de-DE");

  async function senden() {
    if (gesendet) return schliessen();
    await sz.senden(daten, zeitraum.id, {
      aufruf: invoke,
      heute,
      jetzt: new Date().toISOString(),
      uebergabeId: crypto.randomUUID(),
      organisation: org,
      app: { version },
    });
    gesendet = true;
  }
</script>

<Dialog titel={`Zahlen an Antrag 3000: ${zeitraum.name}`} speichern={senden} {schliessen} knopf={gesendet ? "Fertig" : "Senden"} ohneAbbrechen={gesendet} breit>
  {#if gesendet}
    <p class="erfolg" role="status">
      Gesendet. Antrag 3000 zeigt die Zahlen im Sachbericht des Projekts „{zeitraum.antrag.name || zeitraum.name}“ als Vorschlag – dort wird nichts überschrieben.
    </p>
  {:else}
    <p class="leise">
      Gezählt: {regelText} vom {datumDeutsch(r.regel.von)} bis {datumDeutsch(r.regel.bis)}, Stand {datumDeutsch(heute)}.
      Entwürfe und Abgesagtes zählen nie.
    </p>

    {#if r.hinweise.length}
      <ul class="hinweise">
        {#each r.hinweise as h (h)}<li>{h}</li>{/each}
      </ul>
    {/if}

    <dl class="zahlen">
      <dt>Vorstellungen</dt>
      <dd>{r.vorstellungen.anzahl ? `${r.vorstellungen.anzahl} (${r.vorstellungen.gespielt} gespielt, ${r.vorstellungen.geplant} geplant)` : "keine"}</dd>
      <dt>Zuschauer*innen</dt>
      <dd>
        {#if r.zuschauer.summe === null}noch keine Zahl{:else}{zahl(r.zuschauer.summe)} (aus {mal(r.zuschauer.mit_zahl, "Abendbericht", "Abendberichten")}){/if}{#if r.zuschauer.ohne_zahl}, {r.zuschauer.ohne_zahl} ohne Zahl{/if}
      </dd>
      <dt>Orte</dt>
      <dd>
        {#if r.orte.length}
          {#each r.orte as o, i (o.name)}{i ? "; " : ""}{o.name}{o.raeume.length ? ` (${o.raeume.join(", ")})` : ""} – {mal(o.vorstellungen, "Vorstellung", "Vorstellungen")}{/each}
        {:else}–{/if}
      </dd>
      <dt>Barrierefreiheit</dt>
      <dd>
        {#if r.barrierefreiheit.length}
          {#each r.barrierefreiheit as b, i (b.text)}{i ? "; " : ""}{b.text} ({mal(b.vorstellungen, "Vorstellung", "Vorstellungen")}){/each}
        {:else}keine Angebote eingetragen{/if}
      </dd>
      <dt>Proben</dt>
      <dd>
        {#if r.proben.probentage}{datumDeutsch(r.proben.von)} bis {datumDeutsch(r.proben.bis)}, {mal(r.proben.probentage, "Probentag", "Probentage")}{:else}keine festen Proben im Zeitraum{/if}
      </dd>
    </dl>

    {#if r.vorstellungen.liste.length}
      <details>
        <summary>Vorstellungen einzeln ({r.vorstellungen.liste.length})</summary>
        <div class="tabelle-rahmen">
          <table class="tabelle">
            <thead><tr><th scope="col">Tag</th><th scope="col">Beginn</th><th scope="col">Produktion</th><th scope="col">Ort</th><th scope="col">Zuschauer*innen</th><th scope="col">Barrierefreiheit</th></tr></thead>
            <tbody>
              {#each r.vorstellungen.liste as v (v.termin_id)}
                <tr>
                  <td>{tagText(v.datum)}</td>
                  <td>{v.beginn}</td>
                  <td>{v.produktion}</td>
                  <td>{v.ort || "–"}</td>
                  <td>{v.zuschauer === null ? "fehlt" : zahl(v.zuschauer)}</td>
                  <td>{v.angebote.join(", ")}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </details>
    {/if}

    <p class="leise klein">
      Geht verschlüsselt an Antrag 3000 auf diesem Computer, nicht übers Internet. Nie dabei: Namen von Personen, Honorare, Gagen,
      Notizen, Vorkommnisse und Probenberichte.
    </p>
  {/if}
</Dialog>

<style>
  .hinweise{margin:0 0 12px;padding:10px 12px 10px 28px;background:var(--n-flaeche-2);border-radius:var(--radius);color:var(--n-text)}
  .hinweise li{margin:2px 0}
  .zahlen{display:grid;grid-template-columns:max-content 1fr;gap:6px 16px;margin:0 0 12px}
  .zahlen dt{font-weight:600;color:var(--n-text-2)}
  .zahlen dd{margin:0}
  details{margin:0 0 12px}
  summary{cursor:pointer;font-weight:600}
  .erfolg{margin:0}
  @media (max-width: 560px){.zahlen{grid-template-columns:1fr}.zahlen dd{margin-bottom:6px}}
</style>
