<script>
  // Varianten nebeneinander: je Variante eine Karte mit einem kleinen Bild der
  // Phasen (alle auf derselben Zeitachse), den wichtigsten Zahlen und Dafür /
  // Dagegen (Entwurf M4a). Das Bild ist nur fürs Auge, dieselben Angaben
  // stehen als Text in der Tabelle darunter.
  import { tagNummer, tagText } from "../../../dispo-app/src/lib/termine.js";
  import { kennzahlen } from "./planung.js";
  import { phasenArt, spanne, variantenName } from "./zeitplan.js";

  // stand: wechselt bei jeder Änderung, damit neu gerechnet wird
  // ansehen(id): diese Variante in der Grobplanung zeigen; bearbeiten(id): ihr Fenster öffnen
  let { plan, leute, stand, aktiv, ansehen, bearbeiten } = $props();

  let karten = $derived.by(() => {
    void stand;
    return plan.varianten().map((v, i) => ({ v, name: variantenName(v, i), z: kennzahlen(plan, leute, v.id), phasen: plan.phasen(v.id), tage: plan.vorstellungstage(v.id) }));
  });
  // Gemeinsame Achse für alle kleinen Bilder, damit man die Lage vergleichen kann.
  let achse = $derived.by(() => {
    const tage = karten.flatMap((k) => [k.z.von, k.z.bis]).filter(Boolean).map(tagNummer);
    if (!tage.length) return null;
    const von = Math.min(...tage), bis = Math.max(...tage) + 1;
    return { von, laenge: Math.max(bis - von, 14) };
  });
  const pos = (d) => (100 * (tagNummer(d) - achse.von)) / achse.laenge;
  const breite = (p) => Math.max(0.8, (100 * (tagNummer(p.bis) - tagNummer(p.von) + 1)) / achse.laenge);
</script>

<div class="vergleich">
  {#each karten as { v, name, z, phasen, tage } (v.id)}
    <section aria-labelledby="vg-{v.id}" class:aktiv={v.id === aktiv}>
      <h2 id="vg-{v.id}">{name}</h2>
      {#if achse && (phasen.length || tage.length)}
        <div class="mini" aria-hidden="true">
          {#each phasen as p (p.id)}<i class:ungefaehr={p.ungefaehr} style="left:{pos(p.von)}%;width:{breite(p)}%;--f:{phasenArt(p.typ).farbe}" title={p.text}></i>{/each}
          {#each tage as d (d.datum)}<b style="left:{pos(d.datum)}%"></b>{/each}
        </div>
      {/if}
      <table>
        <tbody>
          <tr><th scope="row">Zeitraum</th><td>{z.von ? spanne({ von: z.von, bis: z.bis }, true) : "noch nichts geplant"}</td></tr>
          <tr><th scope="row">Premiere</th><td>{z.premiere ? tagText(z.premiere) : "noch keine Vorstellung"}</td></tr>
          <tr><th scope="row">Probentage</th><td>{z.probentage}</td></tr>
          <tr><th scope="row">Vorstellungen</th><td>{z.vorstellungen}</td></tr>
          <tr><th scope="row">Warnungen</th><td class:warn={z.warnungen}>{z.warnungen ? `⚠ ${z.warnungen}` : "keine"}</td></tr>
          <tr><th scope="row">Dafür</th><td class="frei">{#if v.dafuer}{v.dafuer}{:else}<span class="leise-t">noch nichts eingetragen</span>{/if}</td></tr>
          <tr><th scope="row">Dagegen</th><td class="frei">{#if v.dagegen}{v.dagegen}{:else}<span class="leise-t">noch nichts eingetragen</span>{/if}</td></tr>
        </tbody>
      </table>
      <div class="knoepfe-l">
        <button class="knopf-2" onclick={() => ansehen(v.id)}>Ansehen<span class="nur-vorleser"> – {name}</span></button>
        <button class="textknopf" onclick={() => bearbeiten(v.id)}>Dafür und Dagegen …<span class="nur-vorleser"> – {name}</span></button>
      </div>
    </section>
  {/each}
</div>

<style>
  .vergleich{flex:1;min-width:0;overflow:auto;padding:18px;background:#f3f7f6;display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:18px;align-content:start}
  section{background:#fff;border:1px solid var(--n-rand);border-radius:12px;padding:16px 18px;display:flex;flex-direction:column;gap:12px}
  section.aktiv{border-color:var(--marke-ziegel);box-shadow:inset 0 0 0 1px var(--marke-ziegel)}
  h2{margin:0;font-size:var(--fs-md);overflow-wrap:anywhere}
  .mini{position:relative;height:30px;background:var(--n-flaeche-2);border-radius:6px;overflow:hidden}
  .mini i{position:absolute;top:5px;height:12px;border-radius:3px;background:var(--f)}
  .mini i.ungefaehr{opacity:.55}
  .mini b{position:absolute;bottom:4px;width:4px;height:6px;margin-left:-2px;border-radius:2px;background:var(--marke-ziegel-dunkel)}
  table{border-collapse:collapse;font-size:var(--fs-sm);width:100%}
  th{text-align:left;font-weight:600;color:var(--n-text-2);padding:5px 12px 5px 0;vertical-align:top;width:7.5em}
  td{padding:5px 0;vertical-align:top;border-top:1px solid var(--n-flaeche-3)}
  th{border-top:1px solid var(--n-flaeche-3)}
  tr:first-child th,tr:first-child td{border-top:0}
  td.warn{color:var(--sig-warnung-text);font-weight:600}
  td.frei{white-space:pre-line;overflow-wrap:anywhere}
  .leise-t{color:var(--n-text-2)}
  .knoepfe-l{display:flex;align-items:center;gap:14px;flex-wrap:wrap;margin-top:auto}
  .knoepfe-l .knopf-2{padding:6px 14px}
</style>
