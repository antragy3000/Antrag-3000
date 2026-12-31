<script>
  // Seite "Übersicht" – die Startseite (Paket 3d): Was ist heute los, welche
  // Vorstellungen kommen, welche Warnungen sind offen. Die „Ersten Schritte“
  // stehen nur noch groß da, solange etwas fehlt.
  import * as p from "./plan.js";
  import * as t from "./termine.js";
  import * as k from "./konflikte.js";
  import TerminFenster from "./TerminFenster.svelte";
  import Warnungen from "./Warnungen.svelte";
  import TeamAenderungen from "./TeamAenderungen.svelte";
  import * as bst from "./bausteine.js";
  import * as ae from "./antragEingang.js";
  import * as fr from "./fristen.js";

  let { daten, aendern, heute, gehe, fragebogen = null } = $props();

  // ---- Dispo an dich anpassen (Fragebogen F2) ----
  // Solange für diese Organisation noch nicht gewählt wurde. „Nein danke“
  // speichert „alles zeigen“ – dann kommt die Karte nicht wieder.
  let anpassenZeigen = $derived(!!fragebogen && !bst.gefragt(daten));
  let anpassenFehler = $state("");
  async function allesBehalten() {
    anpassenFehler = "";
    try {
      await aendern((d) => bst.allesZeigen(d), { verlauf: false });
    } catch (e) {
      anpassenFehler = e?.message ?? String(e);
    }
  }

  // ---- Projekte aus Antrag 3000 (D5-5): neue Projekte und Hinweise ----
  let antragNeu = $derived(ae.offeneProjekte(daten).length);
  let antragHinweise = $derived(ae.hinweise(daten).length);

  // ---- Förderfristen aus Antrag 3000 (D5-6a): die nächsten fünf ----
  let fristen = $derived(fr.naechsteFristen(daten, heute, 5));

  // ---- Heute ----
  let heuteListe = $derived(p.termineAm(daten, heute));

  // ---- Nächste Vorstellungen ----
  let vorstellungen = $derived(p.naechsteVorstellungen(daten, heute, 5));

  // ---- Warnungen ab heute (Vergangenes würde die Liste nur füllen) ----
  let alle = $derived(k.konflikte(daten));
  let kommendeIds = $derived(daten.termine.filter((x) => x.datum >= heute).map((x) => x.id));
  let warnungen = $derived(k.zuTerminen(alle, kommendeIds));

  // ---- Termin öffnen ----
  let offen = $state(null);
  const oeffnen = (id) => {
    const termin = daten.termine.find((x) => x.id === id);
    if (termin) offen = termin;
  };

  // ---- Erste Schritte ----
  const aktiv = (l) => l.filter((e) => !e.archiviert).length;
  // Ausgeblendete Bereiche (bausteine.js) tauchen hier nicht auf.
  let zeigeVorstellungen = $derived(bst.sichtbar(daten, "vorstellungen"));
  let schritte = $derived([
    { seite: "zeitraeume", text: "Einen Zeitraum anlegen (Spielzeit oder Projekt)", zahl: aktiv(daten.zeitraeume), einheit: ["Zeitraum", "Zeiträume"] },
    { seite: "spielstaetten", text: "Spielstätten, Probe- und Besprechungsräume eintragen", zahl: aktiv(daten.spielstaetten), einheit: ["Ort", "Orte"] },
    { seite: "personen", text: "Personen eintragen, die mitwirken", zahl: aktiv(daten.personen), einheit: ["Person", "Personen"] },
    { seite: "produktionen", text: "Eine Produktion mit Besetzung anlegen", zahl: aktiv(daten.produktionen), einheit: ["Produktion", "Produktionen"] },
    { seite: "termine", text: "Termine planen: Proben, Vorstellungen, Aufbau …", zahl: daten.termine.length, einheit: ["Termin", "Termine"] },
  ].filter((s) => bst.seiteSichtbar(daten, s.seite)));
  let alleErledigt = $derived(schritte.every((s) => s.zahl > 0));
</script>

<h1 tabindex="-1">Übersicht</h1>
<p class="leise">Deine Planung für <b>{daten.name}</b> ist verschlüsselt auf diesem Computer gespeichert.</p>

{#snippet ersteSchritte()}
  <ol class="schritte">
    {#each schritte as s (s.seite)}
      <li class:fertig={s.zahl > 0}>
        <span class="haken" aria-hidden="true">{s.zahl > 0 ? "✓" : ""}</span>
        <span class="text">{s.text}</span>
        <span class="stand">{s.zahl > 0 ? `${s.zahl} ${s.einheit[s.zahl === 1 ? 0 : 1]}` : "noch nichts"}</span>
        <button class="knopf-2 klein-knopf" onclick={() => gehe(s.seite)}>{s.zahl > 0 ? "Ansehen" : "Anlegen"}<span class="nur-vorleser"> – {s.text}</span></button>
      </li>
    {/each}
  </ol>
{/snippet}

{#if anpassenZeigen}
  <section class="karte anpassen" aria-labelledby="ue-anpassen">
    <h2 id="ue-anpassen">Dispo an dich anpassen</h2>
    <p>Brauchst du nicht alles, was Dispo kann? Beantworte eine kurze Frage, dann zeigt das Menü nur, was zu euch passt. Gelöscht wird dabei nichts, und ändern kannst du es jederzeit in den Einstellungen.</p>
    <div class="knoepfe-zeile">
      <button class="knopf" onclick={fragebogen}>Anpassen …</button>
      <button class="knopf-2" onclick={allesBehalten}>Nein danke, alles zeigen</button>
    </div>
    {#if anpassenFehler}<div class="fehler" role="alert">{anpassenFehler}</div>{/if}
  </section>
{/if}

<TeamAenderungen {daten} {aendern} />

{#if antragNeu || antragHinweise}
  <section class="karte antrag" aria-labelledby="ue-antrag">
    <h2 id="ue-antrag">Aus Antrag 3000</h2>
    <p class="klein">
      {#if antragNeu}{antragNeu === 1 ? "Ein Projekt ist" : `${antragNeu} Projekte sind`} noch nicht in Dispo.{/if}
      {#if antragHinweise}{antragHinweise === 1 ? "Ein verknüpftes Projekt hat" : `${antragHinweise} verknüpfte Projekte haben`} sich in Antrag 3000 geändert.{/if}
    </p>
    <button class="knopf-2" onclick={() => gehe("zeitraeume")}>Ansehen<span class="nur-vorleser"> – Projekte aus Antrag 3000</span></button>
  </section>
{/if}

{#if !alleErledigt}
  <h2 class="zwischen">Erste Schritte</h2>
  {@render ersteSchritte()}
{/if}

<div class="raster">
  <section class="karte" aria-labelledby="ue-heute">
    <div class="karten-kopf">
      <h2 id="ue-heute">Heute <span class="leise datum">{p.tagLang(heute)}</span></h2>
      <button class="textknopf" onclick={() => gehe("woche")}>Zur Woche</button>
    </div>
    {#if heuteListe.length}
      <ul class="liste">
        {#each heuteListe as x (x.termin.id + (x.fortsetzung ? "-f" : ""))}
          <li>
            <button class="zeile" onclick={() => oeffnen(x.termin.id)}>
              <span class="zeit">{x.fortsetzung ? `bis ${x.termin.bis}` : t.zeitText(x.termin)}</span>
              <span class="was">
                <b>{t.terminTitel(daten, x.termin)}</b>
                <span class="leise">{[x.fortsetzung ? "seit gestern" : "", t.raumText(daten, x.termin.raum_id), x.termin.status === "entwurf" ? "Entwurf" : ""].filter(Boolean).join(" · ")}</span>
              </span>
            </button>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="leise">Heute ist nichts geplant.</p>
    {/if}
  </section>

  {#if zeigeVorstellungen}
  <section class="karte" aria-labelledby="ue-vor">
    <div class="karten-kopf">
      <h2 id="ue-vor">Nächste Vorstellungen</h2>
      <button class="textknopf" onclick={() => gehe("spielplan")}>Zum Spielplan</button>
    </div>
    {#if vorstellungen.length}
      <ul class="liste">
        {#each vorstellungen as v (v.id)}
          <li>
            <button class="zeile" onclick={() => oeffnen(v.id)}>
              <span class="zeit">{v.datum === heute ? "heute" : t.tagText(v.datum)}<br />{v.von}</span>
              <span class="was">
                <b>{t.terminTitel(daten, v)}</b>
                <span class="leise">{[t.raumText(daten, v.raum_id), v.status === "entwurf" ? "Entwurf" : "", v.oeffentlich === false ? "nicht öffentlich" : ""].filter(Boolean).join(" · ")}</span>
              </span>
            </button>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="leise">Keine Vorstellungen geplant.</p>
    {/if}
  </section>
  {/if}

  {#if fristen.length}
  <section class="karte" aria-labelledby="ue-fristen">
    <div class="karten-kopf">
      <h2 id="ue-fristen">Fristen aus Antrag 3000</h2>
    </div>
    <ul class="liste">
      {#each fristen as f (f.id)}
        <li class="frist">
          <span class="zeit">{f.datum === heute ? "heute" : t.tagText(f.datum)}</span>
          <span class="was">
            <b>{f.titel || "ohne Namen"}</b>
            <span class="leise">{[fr.ART_TEXT[f.art], f.untertitel, fr.zeitraumName(daten, f)].filter(Boolean).join(" · ")}</span>
          </span>
        </li>
      {/each}
    </ul>
  </section>
  {/if}
</div>

<Warnungen {daten} liste={warnungen} {aendern} {heute} {oeffnen} ueberschrift="Offene Warnungen ab heute" leer={kommendeIds.length ? "Keine offenen Warnungen ab heute." : ""} />

{#if alleErledigt}
  <details class="mehr">
    <summary>Erste Schritte (alle erledigt)</summary>
    {@render ersteSchritte()}
  </details>
{/if}
<details class="mehr">
  <summary>Wo finde ich was?</summary>
  <p class="leise">Warnungen (Doppelbelegung, gesperrte Räume, Sperrtermine, Ruhezeit, lange Tage, knappe Anreise zum Gastspiel) stehen hier, im Wochenplan und in der Terminliste; die Grenzwerte stellst du unter Einstellungen ein. Die Tages- und Wochendispo zum Aushängen oder per Mail gibt es unter Team → Pläne & Versand, Gleichzeitiges zeigt dort die Ansicht „Zeitstrahl“. Wer wann frei ist, zeigt der Personenplan. Barrierefreiheit tragt ihr bei Spielstätten, Produktionen (Inhaltshinweise) und in jeder Vorstellung ein.{#if zeigeVorstellungen} Den öffentlichen Spielplan für Website und Presse seht ihr unter Publikum → Spielplan; als Datei gibt es ihn unter Team → Pläne & Versand.{/if}{#if bst.sichtbar(daten, "probeplan")} Den Ablauf einer Probe mit Szenen plant ihr unter Planen → Probeplan.{/if}{#if bst.sichtbar(daten, "mitwirkende")} Handy-Links für die Mitwirkenden gibt es unter Team → Links für Mitwirkende; was sie melden, steht unter Team → Eingang.{/if}{#if bst.sichtbar(daten, "berichte")} Proben- und Abendberichte schreibt ihr unter Team → Berichte.{/if}{#if bst.sichtbar(daten, "gastspiele")} Reisen an fremde Orte bündelt ihr unter Bestand → Gastspiele; die Gastspiel-Mappe als PDF gibt es unter Team → Pläne & Versand.{/if} Welche Bereiche Dispo zeigt, stellst du unter Einstellungen → „Was Dispo zeigt“ ein.</p>
</details>

{#if offen}
  <TerminFenster {daten} termin={offen} neu={false} {aendern} schliessen={() => (offen = null)} />
{/if}

<style>
  h1{font-size:var(--fs-xl);margin:0 0 6px}
  .zwischen{font-size:var(--fs-md);margin:22px 0 10px}
  .raster{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(300px,100%),1fr));gap:14px;margin:18px 0 0;max-width:980px}
  .karte{background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius);padding:12px 14px}
  .karten-kopf{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin-bottom:8px}
  .karten-kopf h2{font-size:var(--fs-md);margin:0}
  .datum{font-size:var(--fs-sm);font-weight:400;margin-left:4px}
  .liste{list-style:none;margin:0;padding:0;display:flex;flex-direction:column}
  .liste li+li{border-top:1px solid var(--n-flaeche-3)}
  .zeile{display:grid;grid-template-columns:92px minmax(0,1fr);gap:10px;width:100%;padding:8px 4px;border:0;background:none;font:inherit;font-size:var(--fs-sm);text-align:left;color:var(--n-text);cursor:pointer;border-radius:6px}
  .zeile:hover{background:var(--n-flaeche-2)}
  .zeit{font-weight:600;font-variant-numeric:tabular-nums}
  .was{display:flex;flex-direction:column;gap:1px;min-width:0}
  .frist{display:grid;grid-template-columns:92px minmax(0,1fr);gap:10px;padding:8px 4px;font-size:var(--fs-sm)}
  .was .leise{font-size:var(--fs-xs)}
  .mehr{margin:14px 0 0;max-width:980px}
  .mehr summary{cursor:pointer;font-weight:600;font-size:var(--fs-sm);color:var(--n-text-2)}
  .mehr p{max-width:760px;line-height:1.5}
  .schritte{list-style:none;margin:0 0 18px;padding:0;display:flex;flex-direction:column;gap:8px;max-width:760px}
  .mehr .schritte{margin-top:10px}
  .schritte li{display:grid;grid-template-columns:28px 1fr auto auto;align-items:center;gap:12px;background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius);padding:10px 12px}
  .haken{width:24px;height:24px;border-radius:50%;border:2px solid var(--n-muted);display:grid;place-items:center;font-size:13px;font-weight:700}
  .fertig .haken{background:var(--sig-erfolg-bg);border-color:var(--sig-erfolg-text);color:var(--sig-erfolg-text)}
  .stand{font-size:var(--fs-sm);color:var(--n-muted)}
  .klein-knopf{padding:6px 12px}
  @media (max-width:640px){.schritte li{grid-template-columns:28px 1fr}.stand,.klein-knopf{grid-column:2}}
  .anpassen{margin:18px 0 0;max-width:980px}
  .anpassen h2{font-size:var(--fs-md);margin:0 0 6px}
  .anpassen p{margin:0 0 10px;line-height:1.45}
  .antrag{margin:18px 0 0;max-width:980px}
  .antrag h2{font-size:var(--fs-md);margin:0 0 6px}
  .antrag p{margin:0 0 10px;line-height:1.45}
  .knoepfe-zeile{display:flex;flex-wrap:wrap;gap:8px}
</style>
