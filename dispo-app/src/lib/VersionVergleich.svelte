<script>
  // Vergleich zweier Seiten nebeneinander (Etappe D2f-2, UI-Entwurf
  // Bildschirm 7): links z. B. der gültige Plan, rechts eine Version.
  //
  // - Rechts stehen Marken gegenüber links: neu / verschoben (mit „vorher …“)
  //   / geändert, und links vorhandene, rechts fehlende Termine als
  //   „entfernt“ (durchgestrichen) – verglichen über die Kennung.
  // - Hin und her: Ziehen verschiebt, mit Strg wird kopiert. Ohne Maus: am
  //   Termin „Aktionen …“ (oder Menütaste / Rechtsklick) → „In … kopieren /
  //   verschieben“. Hat das Ziel denselben Termin schon, ersetzen Ziehen und
  //   Verschieben dessen Fassung (keine Doppelung); „zusätzlich kopieren“ gibt
  //   es nur im Menü. Aus dem gültigen Plan wird immer nur KOPIERT: Er ändert
  //   sich erst beim Festlegen (D2f-3).
  import * as b from "./bestand.js";
  import * as t from "./termine.js";
  import * as k from "./konflikte.js";
  import * as v from "./versionen.js";
  import TerminFenster from "./TerminFenster.svelte";

  let { daten, aendern, rechtsStart } = $props();

  let versionen = $derived((daten.versionen ?? []).filter((x) => !x.archiviert || x.id === links || x.id === rechts));
  let links = $state("plan");
  let rechts = $state(rechtsStart);
  // Der Plan zeigt den Ausschnitt der Version auf der anderen Seite.
  let ausschnitt = $derived(v.versionFinden(daten, rechts)?.ausschnitt ?? v.versionFinden(daten, links)?.ausschnitt ?? null);
  let L = $derived(v.seite(daten, links, ausschnitt));
  let R = $derived(v.seite(daten, rechts, ausschnitt));
  let vgl = $derived(L && R ? v.vergleich(L.termine, R.termine) : null);

  const zahl = (n, eins, mehr) => `${n} ${n === 1 ? eins : mehr}`;
  const zahlenText = (z) => [zahl(z.warnungen, "Warnung", "Warnungen"), zahl(z.probentage, "Probentag", "Probentage"), zahl(z.vorstellungen, "Vorstellung", "Vorstellungen")].join(" · ");
  let zusammenfassung = $derived.by(() => {
    if (!vgl) return "";
    const z = vgl.zaehler;
    const teile = [z.neu && `${z.neu} neu`, z.verschoben && `${z.verschoben} verschoben`, z.geaendert && `${z.geaendert} geändert`, z.entfernt && `${z.entfernt} entfernt`].filter(Boolean);
    return teile.length ? `„${R.name}“ gegenüber „${L.name}“: ${teile.join(", ")}.` : `„${R.name}“ und „${L.name}“ sind im Ausschnitt gleich.`;
  });

  // Zeilen je Seite, nach Tagen. Rechts kommen die entfernten dazu.
  function spalte(s, mitEntfernt) {
    const marken = s.version ? k.jeTermin(k.offene(v.versionWarnungen(daten, s.version.id))) : k.jeTermin(k.offene(k.konflikte(daten)));
    const zeilen = s.termine.map((x) => ({ x, entfernt: false, marke: mitEntfernt ? vgl.marken.get(x.id) : null, warn: marken.get(x.id) }));
    if (mitEntfernt) zeilen.push(...vgl.entfernt.map((x) => ({ x, entfernt: true, marke: null, warn: null })));
    const tage = [];
    for (const z of zeilen.sort((a, c) => a.x.datum.localeCompare(c.x.datum) || a.x.von.localeCompare(c.x.von))) {
      const letzter = tage.at(-1);
      if (letzter?.datum === z.x.datum) letzter.zeilen.push(z);
      else tage.push({ datum: z.x.datum, zeilen: [z] });
    }
    return tage;
  }
  let spalteL = $derived(L && vgl ? spalte(L, false) : []);
  let spalteR = $derived(R && vgl ? spalte(R, true) : []);

  // ---- Aktionen ----
  const offen = (s) => !!s?.version && !s.version.archiviert;
  /** Was lässt sich mit diesem Termin tun? -> [{text, opts}] */
  function aktionen(seiteVon, seiteNach, x, entfernt) {
    if (entfernt) {
      // Links vorhanden, rechts entfernt: zurückholen.
      return offen(R) ? [{ text: `Wieder in „${R.name}“ übernehmen`, opts: { von: links, nach: rechts, terminId: x.id } }] : [];
    }
    if (!offen(seiteNach)) return [];
    const liste = [];
    const schon = v.hatTermin(daten, seiteNach.wahl, x.id);
    if (schon) {
      liste.push({ text: `In „${seiteNach.name}“ ersetzen (diesen Stand übernehmen)`, opts: { von: seiteVon.wahl, nach: seiteNach.wahl, terminId: x.id, ersetzen: true } });
      liste.push({ text: `Zusätzlich in „${seiteNach.name}“ kopieren`, opts: { von: seiteVon.wahl, nach: seiteNach.wahl, terminId: x.id } });
    } else {
      liste.push({ text: `In „${seiteNach.name}“ kopieren`, opts: { von: seiteVon.wahl, nach: seiteNach.wahl, terminId: x.id } });
    }
    if (offen(seiteVon)) liste.push({ text: schon ? `In „${seiteNach.name}“ verschieben (ersetzt dort)` : `In „${seiteNach.name}“ verschieben`, opts: { von: seiteVon.wahl, nach: seiteNach.wahl, terminId: x.id, verschieben: true } });
    return liste;
  }

  let menue = $state(null); // Schlüssel "L|id" / "R|id" / "E|id"
  let meldung = $state("");
  let fehler = $state("");
  async function ausfuehren(a, titel) {
    fehler = "";
    try {
      await aendern((d) => v.uebertragen(d, a.opts, b.neueId));
      const ziel = v.versionFinden(daten, a.opts.nach)?.name ?? "";
      meldung = `„${titel}“ ${a.opts.verschieben ? "verschoben" : "kopiert"} nach „${ziel}“.`;
    } catch (e) {
      fehler = e?.message ?? String(e);
    }
    menue = null;
  }
  function menueTasten(e, schluessel) {
    if (e.key === "Escape") {
      e.stopPropagation();
      menue = null;
      document.getElementById(`mk-${schluessel}`)?.focus();
    }
  }
  function zeigeMenue(schluessel) {
    menue = menue === schluessel ? null : schluessel;
    if (menue) queueMicrotask(() => document.querySelector(`#mn-${CSS.escape(schluessel)} button`)?.focus());
  }

  // ---- Ziehen ----
  let ziehen = $state(null); // {von, id}
  let ueber = $state(""); // "L" | "R"
  function ablegen(e, nachSeite, zielSeite) {
    e.preventDefault();
    ueber = "";
    const z = ziehen;
    ziehen = null;
    if (!z || z.von === nachSeite.wahl || !offen(nachSeite)) return;
    const kopieren = e.ctrlKey || z.von === "plan" || !offen(zielSeite);
    const titel = t.terminTitel(daten, (z.von === "plan" ? daten.termine : v.versionFinden(daten, z.von).termine).find((x) => x.id === z.id) ?? {});
    // Gibt es den Termin im Ziel schon, wird seine Fassung ersetzt (keine Doppelung).
    ausfuehren({ opts: { von: z.von, nach: nachSeite.wahl, terminId: z.id, verschieben: !kopieren, ersetzen: true } }, titel);
  }
  const darfAblegen = (nachSeite) => ziehen && ziehen.von !== nachSeite.wahl && offen(nachSeite);

  // ---- Bearbeiten (nur Versionen) ----
  let fenster = $state(null); // {seite, termin}
  const name = (s, x) => t.terminTitel(s.sicht, x);
</script>

<div class="wahl">
  <div class="feld">
    <label for="vv-links">Links</label>
    <select id="vv-links" bind:value={links} onchange={() => (meldung = "")}>
      <option value="plan">Gültiger Plan</option>
      {#each versionen as x (x.id)}{#if x.id !== rechts}<option value={x.id}>{x.name}</option>{/if}{/each}
    </select>
  </div>
  <div class="feld">
    <label for="vv-rechts">Rechts</label>
    <select id="vv-rechts" bind:value={rechts} onchange={() => (meldung = "")}>
      {#each versionen as x (x.id)}{#if x.id !== links}<option value={x.id}>{x.name}{x.archiviert ? " (archiviert)" : ""}</option>{/if}{/each}
    </select>
  </div>
</div>

{#if L && R && vgl}
  {#if ausschnitt}<p class="leise klein">Ausschnitt: {v.ausschnittText(daten, ausschnitt)}</p>{/if}
  <p class="zusammen" role="status">{zusammenfassung}</p>
  <p class="meldung" role="status">{meldung}</p>
  {#if fehler}<p class="fehlertext" role="alert">{fehler}</p>{/if}

  <div class="spalten">
    {#each [{ s: L, o: R, tage: spalteL, kz: "L" }, { s: R, o: L, tage: spalteR, kz: "R" }] as sp (sp.kz)}
      <section
        class="spalte"
        class:ziel={ueber === sp.kz}
        aria-labelledby={`vv-k-${sp.kz}`}
        ondragover={(e) => { if (darfAblegen(sp.s)) { e.preventDefault(); e.dataTransfer.dropEffect = e.ctrlKey || ziehen.von === "plan" ? "copy" : "move"; ueber = sp.kz; } }}
        ondragleave={() => (ueber = "")}
        ondrop={(e) => ablegen(e, sp.s, sp.o)}
      >
        <h3 id={`vv-k-${sp.kz}`}><span class="seite-kz">{sp.kz === "L" ? "Links" : "Rechts"}</span> {sp.s.name}</h3>
        <p class="klein" class:warnt={sp.s.zahlen.warnungen}>{zahlenText(sp.s.zahlen)}</p>
        {#if !sp.s.version}<p class="leise klein">Nur zum Lesen – Termine lassen sich von hier in eine Version kopieren.</p>{/if}
        {#if sp.s.version?.archiviert}<p class="leise klein">Archiviert – nur zum Lesen.</p>{/if}
        {#if !sp.tage.length}<p class="leise">Keine Termine.</p>{/if}
        {#each sp.tage as tag (tag.datum)}
          <h4 class="tag">{t.tagText(tag.datum)}</h4>
          <ul class="zeilen">
            {#each tag.zeilen as z (z.x.id + (z.entfernt ? "-e" : ""))}
              {@const schluessel = `${z.entfernt ? "E" : sp.kz}|${z.x.id}`}
              {@const akt = aktionen(sp.s, sp.o, z.x, z.entfernt)}
              <li
                class="zeile"
                class:entfernt={z.entfernt}
                class:abgesagt={z.x.status === "abgesagt"}
                draggable={!z.entfernt && akt.length > 0}
                ondragstart={(e) => { ziehen = { von: sp.s.wahl, id: z.x.id }; e.dataTransfer.setData("text/plain", z.x.id); e.dataTransfer.effectAllowed = "copyMove"; }}
                ondragend={() => { ziehen = null; ueber = ""; }}
                oncontextmenu={(e) => { if (akt.length) { e.preventDefault(); zeigeMenue(schluessel); } }}
              >
                <span class="zeit">{t.zeitText(z.x)}</span>
                <span class="was">
                  {#if offen(sp.s) && !z.entfernt}
                    <button class="textknopf" onclick={() => (fenster = { seite: sp.s, termin: z.x })}>{name(sp.s, z.x)}</button>
                  {:else}
                    {z.entfernt ? name(L, z.x) : name(sp.s, z.x)}
                  {/if}
                  <span class="leise klein">{t.raumText(sp.s.sicht, z.x.raum_id) || ""}</span>
                  {#if z.entfernt}<span class="chip m-entfernt">entfernt</span>{/if}
                  {#if z.marke?.art === "neu"}<span class="chip m-neu">neu</span>{/if}
                  {#if z.marke?.art === "verschoben"}<span class="chip m-versch">verschoben</span> <span class="leise klein">{v.vorherText(daten, z.marke.vorher, z.x)}</span>{/if}
                  {#if z.marke?.art === "geaendert"}<span class="chip m-geaendert">geändert</span>{/if}
                  {#if z.x.status === "entwurf"}<span class="chip st-entwurf">Entwurf</span>{/if}
                  {#if z.warn}<span class="chip warn">⚠ {k.kurzText(z.warn)}</span>{/if}
                </span>
                {#if akt.length}
                  <button
                    id={`mk-${schluessel}`}
                    class="knopf-2 menue-knopf"
                    aria-expanded={menue === schluessel}
                    aria-controls={`mn-${schluessel}`}
                    aria-label={`Aktionen für „${name(z.entfernt ? L : sp.s, z.x)}“ am ${t.tagText(z.x.datum)}`}
                    onclick={() => zeigeMenue(schluessel)}>…</button
                  >
                  {#if menue === schluessel}
                    <div class="menue" id={`mn-${schluessel}`} role="group" aria-label="Aktionen">
                      {#each akt as a (a.text)}
                        <button class="knopf-2" onkeydown={(e) => menueTasten(e, schluessel)} onclick={() => ausfuehren(a, name(z.entfernt ? L : sp.s, z.x))}>{a.text}</button>
                      {/each}
                      <button class="knopf-2" onkeydown={(e) => menueTasten(e, schluessel)} onclick={() => { menue = null; document.getElementById(`mk-${schluessel}`)?.focus(); }}>Abbrechen</button>
                    </div>
                  {/if}
                {/if}
              </li>
            {/each}
          </ul>
        {/each}
      </section>
    {/each}
  </div>
  <p class="leise klein">
    Ziehen verschiebt einen Termin in die andere Version, mit Strg wird er kopiert (gibt es ihn dort schon, wird seine Fassung ersetzt). Ohne Maus: am Termin „…“ (oder Menütaste) → „In … kopieren / verschieben“.
    Aus dem gültigen Plan wird immer kopiert – er ändert sich erst beim Festlegen.
  </p>
{:else}
  <p class="leise">Bitte rechts eine Version wählen.</p>
{/if}

{#if fenster}
  <TerminFenster
    daten={fenster.seite.sicht}
    termin={fenster.termin}
    neu={false}
    aendern={(fn) => aendern(v.inVersion(fenster.seite.wahl, fn))}
    version={fenster.seite.name}
    schliessen={() => (fenster = null)}
  />
{/if}

<style>
  .wahl{display:flex;flex-wrap:wrap;gap:6px 16px;align-items:flex-end}
  .wahl .feld{min-width:240px}
  .klein{font-size:var(--fs-sm)}
  .warnt{color:var(--sig-warnung-text);font-weight:600}
  .zusammen{font-weight:600;margin:6px 0 2px}
  .meldung{font-size:var(--fs-sm);color:var(--n-text-2);margin:0 0 6px}
  .meldung:empty{margin:0}
  .spalten{display:grid;grid-template-columns:1fr 1fr;gap:12px;align-items:start}
  @media (max-width:900px){.spalten{grid-template-columns:1fr}}
  .spalte{border:1px solid var(--n-rand);border-radius:10px;padding:10px 12px;background:#fff;min-width:0}
  .spalte.ziel{border-color:var(--marke-beere);box-shadow:0 0 0 2px var(--marke-beere-tint)}
  .spalte h3{margin:0 0 2px;font-size:var(--fs-base, 1rem)}
  .seite-kz{font-size:var(--fs-sm);color:var(--n-text-2);font-weight:400;margin-right:4px}
  .spalte p{margin:0 0 6px}
  .tag{font-size:var(--fs-sm);margin:10px 0 4px;color:var(--n-text);background:var(--n-flaeche-2);padding:4px 8px;border-radius:6px}
  .zeilen{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px}
  .zeile{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 8px;padding:4px 6px;border-radius:6px}
  .zeile[draggable="true"]{cursor:grab}
  .zeile:hover{background:var(--n-flaeche-2)}
  .zeit{font-variant-numeric:tabular-nums;white-space:nowrap;font-size:var(--fs-sm);min-width:92px}
  .was{flex:1;min-width:0}
  .entfernt .zeit,.entfernt .was{text-decoration:line-through;color:var(--n-text-2)}
  .entfernt .chip{text-decoration:none}
  .abgesagt .was{text-decoration:line-through}
  .chip{margin-left:4px}
  .m-neu{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text)}
  .m-versch{background:var(--marke-violett-tint);color:var(--marke-violett-dunkel)}
  .m-geaendert{background:var(--n-flaeche-2);color:var(--n-text)}
  .m-entfernt{background:var(--sig-gefahr-bg);color:var(--sig-gefahr-text)}
  .warn{background:var(--sig-warnung-bg);color:var(--sig-warnung-text)}
  .st-entwurf{background:var(--marke-beere-tint);color:var(--marke-beere-dunkel)}
  .menue-knopf{padding:0 10px;line-height:1.6}
  .menue{flex-basis:100%;display:flex;flex-wrap:wrap;gap:6px;padding:6px 0 4px 92px}
  @media (max-width:600px){.menue{padding-left:0}}
</style>
