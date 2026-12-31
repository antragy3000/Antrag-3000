<script>
  // Seite „Projekte & Förderungen“: was aus Antrag 3000 übernommen wurde.
  // Vorerst nur zum Ansehen (Ablauf §4a): Projekte mit ihren Belegen und die
  // bewilligten Förderungen als „Geld, das noch kommt“. Einen Zahlungseingang
  // einer Förderung zuordnen kommt in einem späteren Schritt.
  import { erwarteteEinnahmen, belegZustand } from "./uebergabe.js";
  import { karten } from "./bank.js";
  import { euro, datumDE } from "./geld.js";

  let { bh, zuUebergaben } = $props();

  const k = $derived(karten(bh));
  const projekte = $derived(
    (bh.projekte ?? []).map((p) => {
      const belege = (bh.a3k_belege ?? []).filter((e) => e.projekt_id === p.id).map((e) => belegZustand(bh, e, k).status);
      return { ...p, gebucht: belege.filter((s) => s === "gebucht").length, offen: belege.filter((s) => s === "offen").length };
    }),
  );
  const foerderungen = $derived(erwarteteEinnahmen(bh));
  const zeitraum = (p) => (p.von || p.bis ? `${p.von ? datumDE(p.von) : "…"} – ${p.bis ? datumDE(p.bis) : "…"}` : "");
</script>

<div class="kopf">
  <h1>Projekte &amp; Förderungen</h1>
  <p class="unter leise">Kommt aus Antrag 3000 per Übergabe.</p>
</div>

{#if !projekte.length}
  <div class="karte block">
    <p>Noch keine Projekte. Sie kommen aus Antrag 3000: dort unter Abrechnung → Belege → „An Papierkram übergeben“, hier unter „Übergaben“ öffnen.</p>
    <button class="knopf-2" onclick={zuUebergaben}>Zu den Übergaben</button>
  </div>
{:else}
  <div class="karte block">
    <h3>Projekte</h3>
    <table>
      <thead><tr><th>Projekt</th><th>Zeitraum</th><th>Belege</th><th>Zuletzt übergeben</th></tr></thead>
      <tbody>
        {#each projekte as p (p.id)}
          <tr>
            <td><b>{p.name}</b>{#if p.organisation?.name}<small class="leise">{p.organisation.name}</small>{/if}</td>
            <td class="nowrap">{zeitraum(p) || "–"}</td>
            <td>{p.gebucht} gebucht{#if p.offen} · <b>{p.offen} noch zu buchen</b>{/if}</td>
            <td class="nowrap">{datumDE(p.aktualisiert_am.slice(0, 10))}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>

  <div class="karte block">
    <h3>Geld, das noch kommt</h3>
    <p class="klein leise">Bewilligte Förderungen aus Antrag 3000 (Antrag mit Zusage oder als bewilligt eingetragen). Nur zur Übersicht – gebucht wird der Eingang, wenn das Geld da ist.</p>
    {#if foerderungen.length}
      <table>
        <thead><tr><th>Förderung</th><th>Projekt</th><th class="betrag">Bewilligt</th><th>Nachweis bis</th></tr></thead>
        <tbody>
          {#each foerderungen as q (q.projekt_id + q.id)}
            <tr><td>{q.name || "(ohne Namen)"}</td><td>{q.projekt}</td>
              <td class="betrag">{q.soll_cent === null ? "–" : euro(q.soll_cent)}</td>
              <td class="nowrap">{q.nachweis_frist ? datumDE(q.nachweis_frist) : "–"}</td></tr>
          {/each}
        </tbody>
      </table>
    {:else}
      <p class="klein">Noch keine bewilligte Förderung übergeben.</p>
    {/if}
  </div>
{/if}

<style>
  h1{font-size:var(--fs-xl);margin:6px 0 4px}
  h3{margin:0 0 8px;font-size:var(--fs-lg)}
  .kopf{margin-bottom:12px}
  .unter{margin:0}
  .karte{background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius-gross);padding:14px 16px}
  .block{margin-bottom:14px;max-width:760px}
  .klein{font-size:var(--fs-sm)}
  p{margin:0 0 10px;line-height:1.45}
  table{width:100%;border-collapse:collapse;font-size:var(--fs-sm)}
  th,td{text-align:left;padding:7px 8px;border-bottom:1px solid var(--n-rand);vertical-align:top}
  th{color:var(--n-muted);font-weight:600;font-size:var(--fs-xs)}
  td small{display:block;font-size:var(--fs-xs)}
  .nowrap{white-space:nowrap}
  .betrag{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
</style>
