<script>
  // Fenster "Version festlegen" (Etappe D2f-3, UI-Entwurf Bildschirm 7,
  // Kasten „Wenn B festgelegt wird“).
  //
  // Vorschau VOR dem Festlegen: welche Termine sich ändern, wen das betrifft,
  // wie viele Warnungen es danach gibt. Hat jemand den gültigen Plan seit dem
  // Anlegen der Version am selben Termin geändert, fragt das Fenster je
  // Termin, was gelten soll (versionen.js, festlegenPlan).
  // Der alte Stand bleibt als Version „Stand vor dem Festlegen am …“.
  import Dialog from "./Dialog.svelte";
  import * as b from "./bestand.js";
  import * as t from "./termine.js";
  import * as k from "./konflikte.js";
  import * as v from "./versionen.js";

  let { daten, version, aendern, heute, schliessen, fertig = () => {} } = $props();

  const plan = v.festlegenPlan(daten, version.id);
  const z = v.festlegenZaehler(plan.schritte);
  const konflikte = plan.schritte.filter((s) => s.konflikt);
  let wahl = $state({}); // terminId -> "version" | "plan"
  const zahl = (n, eins, mehr) => `${n} ${n === 1 ? eins : mehr}`;
  const zusammen = [z.entfernt && `${z.entfernt} entfernt`, z.neu && `${z.neu} neu`, z.verschoben && `${z.verschoben} verschoben`, z.geaendert && `${z.geaendert} geändert`].filter(Boolean).join(", ");
  const entwuerfe = plan.schritte.filter((s) => s.neu?.status === "entwurf").length;
  let sicherung = $derived(v.sicherungsName(daten, version, heute));

  // Warnungen danach (offene Fragen zählen vorerst als „Plan so lassen“).
  let danach = $derived.by(() => {
    try {
      const ent = Object.fromEntries(konflikte.map((s) => [s.id, wahl[s.id] ?? "plan"]));
      const nd = v.festlegen(daten, version.id, ent, { jetzt: "", heute, neueId: () => "vorschau" });
      const ids = v.planImAusschnitt(nd, version.ausschnitt).map((x) => x.id);
      return k.zuTerminen(k.offene(k.konflikte(nd)), ids).length;
    } catch {
      return null;
    }
  });
  const vorher = k.zuTerminen(k.offene(k.konflikte(daten)), v.planImAusschnitt(daten, version.ausschnitt).map((x) => x.id)).length;

  const zeile = (x) => `${t.tagText(x.datum)} ${t.zeitText(x)} · ${t.terminTitel(daten, x)}${x.raum_id ? ` · ${t.raumText(daten, x.raum_id)}` : ""}`;
  function was(s) {
    if (s.art === "neu") return s.konflikt ? "wieder anlegen" : "neu";
    if (s.art === "loeschen") return "entfernt";
    const vorh = v.vorherText(daten, s.alt, s.neu);
    return s.lage ? `verschoben${vorh ? ` (${vorh})` : ""}` : "geändert";
  }
  function frage(s) {
    if (s.konflikt === "geloescht") return { text: "Im gültigen Plan wurde dieser Termin inzwischen gelöscht.", version: "Wieder anlegen, wie in der Version", plan: "Gelöscht lassen" };
    if (s.art === "loeschen") return { text: "Die Version entfernt ihn – im gültigen Plan wurde er inzwischen geändert.", version: "Entfernen", plan: "Behalten, wie er im Plan steht" };
    return { text: `Im gültigen Plan inzwischen geändert – dort jetzt: ${zeile(s.alt)}.`, version: "Fassung der Version übernehmen", plan: "Plan so lassen" };
  }

  async function speichern() {
    if (!plan.schritte.length) throw new Error("Es gibt nichts festzulegen – die Version unterscheidet sich nicht vom gültigen Plan.");
    const offen = konflikte.filter((s) => !wahl[s.id]);
    if (offen.length) throw new Error(`Bitte bei ${offen.length === 1 ? "1 Termin" : `${offen.length} Terminen`} wählen, was gelten soll.`);
    let sicherungsId = null;
    const neueId = () => (sicherungsId = b.neueId());
    await aendern((d) => v.festlegen(d, version.id, $state.snapshot(wahl), { jetzt: new Date().toISOString(), heute, neueId }));
    fertig(sicherungsId);
    schliessen();
  }
</script>

<Dialog titel={`„${version.name}“ festlegen`} knopf={`„${version.name}“ festlegen`} breit {speichern} {schliessen}>
  <p class="leise klein">Ausschnitt: {v.ausschnittText(daten, version.ausschnitt)}</p>

  {#if !plan.schritte.length}
    <p>Diese Version unterscheidet sich nicht vom gültigen Plan – es gibt nichts festzulegen.</p>
  {:else}
    <p class="kern"><b>{zahl(plan.schritte.length, "Termin ändert", "Termine ändern")} sich</b> ({zusammen}).</p>
    <ul class="schritte">
      {#each plan.schritte as s (s.id)}
        <li>
          <span class="chip art-{s.art}">{was(s)}</span>
          {zeile(s.neu ?? s.alt)}
          {#if s.bericht}<span class="gefahr-text"> – mit Bericht, der Bericht wird mit gelöscht</span>{/if}
          {#if s.probeplan}<span class="gefahr-text"> – mit Ablauf (Probeplan), der Ablauf wird mit gelöscht</span>{/if}
          {#if s.neu?.status === "entwurf"}<span class="leise"> (Entwurf)</span>{/if}
        </li>
      {/each}
    </ul>

    {#if konflikte.length}
      <div class="konflikte">
        <p><b>{konflikte.length === 1 ? "Bei 1 Termin" : `Bei ${konflikte.length} Terminen`} wurde auch der gültige Plan seit dem Anlegen geändert.</b> Bitte wählt, was gelten soll:</p>
        {#each konflikte as s (s.id)}
          {@const f = frage(s)}
          <fieldset class="feld frage">
            <legend>{zeile(s.neu ?? s.alt)}</legend>
            <p class="klein">{f.text}</p>
            <div class="haken-liste">
              <label><input type="radio" name={`fe-${s.id}`} value="version" bind:group={wahl[s.id]} /> {f.version}</label>
              <label><input type="radio" name={`fe-${s.id}`} value="plan" bind:group={wahl[s.id]} /> {f.plan}</label>
            </div>
          </fieldset>
        {/each}
      </div>
    {/if}

    <ul class="folgen">
      {#if plan.personen.length}
        <li>Betroffen: {zahl(plan.personen.length, "Person", "Personen")} – {plan.personen.map((p) => p.rufname).join(", ")}. Sagt ihnen Bescheid.</li>
      {/if}
      {#if danach !== null}
        <li>Warnungen im Ausschnitt: jetzt {vorher}, danach {danach}{konflikte.some((s) => !wahl[s.id]) ? " (offene Fragen als „Plan so lassen“ gezählt)" : ""}.</li>
      {/if}
      {#if entwuerfe}<li>{entwuerfe === 1 ? "1 Termin ist ein Entwurf und bleibt es – „fest“ macht ihr ihn im Plan." : `${entwuerfe} Termine sind Entwürfe und bleiben es – „fest“ macht ihr sie im Plan.`}</li>{/if}
      {#if plan.spaeter}<li>{zahl(plan.spaeter, "Termin kam", "Termine kamen")} erst nach dem Anlegen der Version in den Plan – {plan.spaeter === 1 ? "er bleibt" : "sie bleiben"}, wie {plan.spaeter === 1 ? "er ist" : "sie sind"}.</li>{/if}
      <li>Der gültige Plan bleibt als Version „{sicherung}“ erhalten. Legt ihr die fest, ist der alte Stand zurück.</li>
      <li>„{version.name}“ wird danach archiviert.</li>
    </ul>
  {/if}
</Dialog>

<style>
  .kern{margin:4px 0 6px}
  .schritte{margin:0 0 12px;padding-left:18px;display:flex;flex-direction:column;gap:4px}
  .chip{margin-right:6px}
  .art-neu{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text)}
  .art-aendern{background:var(--marke-violett-tint);color:var(--marke-violett-dunkel)}
  .art-loeschen{background:var(--sig-gefahr-bg);color:var(--sig-gefahr-text)}
  .gefahr-text{color:var(--sig-gefahr-text);font-weight:600}
  .konflikte{background:var(--sig-warnung-bg);color:var(--sig-warnung-text);border-radius:8px;padding:10px 14px;margin:0 0 12px}
  .konflikte p{margin:0 0 6px}
  .frage{background:#fff;color:var(--n-text);border-radius:8px;padding:8px 12px;margin:6px 0}
  .frage legend{font-weight:600;padding:0 4px}
  .klein{font-size:var(--fs-sm)}
  .haken-liste{display:flex;flex-wrap:wrap;gap:4px 16px}
  .haken-liste label{display:flex;align-items:center;gap:6px;font-weight:400}
  .haken-liste input{width:auto}
  .folgen{margin:0;padding-left:18px;display:flex;flex-direction:column;gap:4px;font-size:var(--fs-sm)}
</style>
