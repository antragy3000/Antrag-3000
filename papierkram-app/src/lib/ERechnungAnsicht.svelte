<script>
  // Zeigt eine gelesene E-Rechnung (aus erechnung.js) wie eine normale
  // Rechnung auf Papier. Nur Anzeige – rechtlich gilt die XML-Datei selbst,
  // die unverändert im Beleg gespeichert bleibt.
  import { euro, datumDE } from "./geld.js";

  let { r } = $props();

  const betrag = (c) => (c == null ? "–" : r.waehrung === "EUR" ? euro(c) : `${(c / 100).toFixed(2).replace(".", ",")} ${r.waehrung}`);
  const menge = (m) => (m == null ? "" : String(m).replace(".", ","));
  const satzText = (s) => (s.kategorie === "S" || s.satz ? `${String(s.satz).replace(".", ",")} %` : s.kategorie === "E" ? "steuerfrei" : s.kategorie === "AE" ? "Steuerschuld beim Empfänger" : s.kategorie === "K" ? "innergemeinschaftlich" : "0 %");
</script>

{#snippet partei(titel, p)}
  <div class="partei">
    <small>{titel}</small>
    {#if p}
      <b>{p.name || "–"}</b>
      {#if p.strasse}<span>{p.strasse}</span>{/if}
      {#if p.plz || p.ort}<span>{p.plz} {p.ort}{p.land && p.land !== "DE" ? `, ${p.land}` : ""}</span>{/if}
      {#if p.ust_id}<span class="leise">USt-IdNr. {p.ust_id}</span>{/if}
      {#if p.steuernummer}<span class="leise">Steuernr. {p.steuernummer}</span>{/if}
      {#if p.email}<span class="leise">{p.email}</span>{/if}
    {:else}<span class="leise">nicht angegeben</span>{/if}
  </div>
{/snippet}

<div class="rechnung">
  <div class="kopf">
    <div>
      <h3>{r.art} {r.nummer}</h3>
      <p class="leise">vom {datumDE(r.datum) || "–"}{#if r.faellig} · fällig {datumDE(r.faellig)}{/if}{#if r.lieferdatum} · geliefert {datumDE(r.lieferdatum)}{/if}{#if r.zeitraum.von} · Zeitraum {datumDE(r.zeitraum.von)} – {datumDE(r.zeitraum.bis)}{/if}</p>
    </div>
    <span class="format">{r.format}</span>
  </div>

  <div class="parteien">
    {@render partei("Von (Rechnungssteller)", r.verkaeufer)}
    {@render partei("An", r.kaeufer)}
  </div>

  {#if r.positionen.length}
    <div class="tabelle"><table>
      <thead><tr><th>Position</th><th class="z">Menge</th><th class="z">Einzelpreis</th><th class="z">USt</th><th class="z">Netto</th></tr></thead>
      <tbody>
        {#each r.positionen as p}
          <tr><td>{p.text}</td><td class="z">{menge(p.menge)} {p.einheit}</td><td class="z">{betrag(p.einzelpreis_cent)}</td><td class="z">{p.satz != null ? `${String(p.satz).replace(".", ",")} %` : ""}</td><td class="z">{betrag(p.netto_cent)}</td></tr>
        {/each}
      </tbody>
    </table></div>
  {/if}

  <dl class="summen">
    <dt>Netto</dt><dd>{betrag(r.netto_cent)}</dd>
    {#each r.steuern as s}
      <dt>Umsatzsteuer {satzText(s)}{#if s.basis_cent != null}{" "}<span class="leise">auf {betrag(s.basis_cent)}</span>{/if}</dt><dd>{betrag(s.betrag_cent)}</dd>
      {#if s.grund}<dt class="grund" style="grid-column:1/3">{s.grund}</dt>{/if}
    {/each}
    <dt class="gesamt">Gesamt</dt><dd class="gesamt">{betrag(r.brutto_cent)}</dd>
    {#if r.zahlbetrag_cent != null && r.zahlbetrag_cent !== r.brutto_cent}<dt>Zu zahlen</dt><dd><b>{betrag(r.zahlbetrag_cent)}</b></dd>{/if}
  </dl>

  {#if r.iban || r.zahlungsbedingungen}
    <p class="zahlung">
      {#if r.iban}<span>Überweisung an <b>{r.iban}</b></span>{/if}
      {#if r.zahlungsbedingungen}<span>{r.zahlungsbedingungen}</span>{/if}
    </p>
  {/if}
  {#each r.notizen as n}<p class="notiz">{n}</p>{/each}
</div>

<style>
  .rechnung{font-size:var(--fs-sm)}
  .kopf{display:flex;justify-content:space-between;gap:10px;align-items:flex-start}
  h3{margin:0;font-size:var(--fs-lg)}
  .kopf p{margin:2px 0 12px}
  .format{font-size:var(--fs-xs);background:var(--marke-violett-tint);color:var(--marke-violett-dunkel);border-radius:999px;padding:2px 9px;white-space:nowrap}
  .parteien{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px}
  .partei{display:flex;flex-direction:column;gap:1px}
  .partei small{color:var(--n-muted);font-size:var(--fs-xs)}
  .tabelle{overflow-x:auto;margin-bottom:10px}
  table{width:100%;border-collapse:collapse}
  th,td{text-align:left;padding:5px 6px;border-bottom:1px solid var(--n-rand);vertical-align:top}
  th{color:var(--n-muted);font-weight:600;font-size:var(--fs-xs)}
  .z{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
  .summen{display:grid;grid-template-columns:1fr auto;gap:3px 16px;margin:0 0 10px auto;max-width:360px}
  .summen dt{color:var(--n-text-2)}
  .summen dd{margin:0;text-align:right;font-variant-numeric:tabular-nums}
  .summen .gesamt{font-weight:700;border-top:1px solid var(--n-rand);padding-top:3px}
  .grund{font-size:var(--fs-xs);color:var(--n-muted)}
  .zahlung{display:flex;flex-direction:column;gap:2px;background:var(--n-flaeche-2);border-radius:var(--radius);padding:8px 10px;margin:0 0 8px}
  .notiz{color:var(--n-muted);font-size:var(--fs-xs);margin:4px 0;white-space:pre-line}
</style>
