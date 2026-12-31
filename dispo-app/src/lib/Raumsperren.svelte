<script>
  // Abschnitt „Gesperrt“ (RL2) im Raum-Fenster und im Fenster der Spielstätte:
  // wann ein Raum nicht nutzbar ist (Reparatur, Bühnenbild steht, vermietet).
  // Termine darin bekommen eine Warnung, verboten wird nichts. Gespeichert
  // wird mit dem Fenster zusammen; prüfen und einsetzen: raeume.js.
  import { tick } from "svelte";
  import * as ra from "./raeume.js";

  let { sperren = $bindable(), ff = $bindable(), raeume } = $props();

  // Im Haus-Fenster stehen mehrere Räume zur Wahl, im Raum-Fenster nur einer.
  let mitWahl = $derived(raeume.length > 1);
  // Buchbare Räume: Die Zeit der Sperre geht zum Server (stufen.js), der Grund nie.
  let mitBuchbar = $derived(raeume.some((r) => r.buchbar));

  async function dazu() {
    sperren.push(ra.leereSperre(raeume[0].id));
    await tick();
    document.getElementById(`${mitWahl ? "rs-raum" : "rs-von"}-${sperren.length - 1}`)?.focus();
  }
  // Erster Tag gewählt: letzter Tag zieht mit, solange er leer oder früher ist.
  function ersterTag(s) {
    if (s.von_datum && (!s.bis_datum || s.bis_datum < s.von_datum)) s.bis_datum = s.von_datum;
  }
  // Fehler hängen an der Zeilennummer – nach dem Entfernen stimmen sie nicht
  // mehr. Fokus danach auf „+ Sperre“, damit er nicht ins Leere fällt.
  async function weg(i) {
    sperren.splice(i, 1);
    ff = Object.fromEntries(Object.entries(ff).filter(([k]) => !k.startsWith("sperre-")));
    await tick();
    document.getElementById("rs-dazu")?.focus();
  }
</script>

<fieldset class="feld">
  <legend>Gesperrt <span class="datenstufe">{mitBuchbar ? "Grund nur für Planende" : "nur für Planende"}</span></legend>
  {#if !sperren.length}
    <p class="leise klein">Keine Sperre. Hier trägst du ein, wann {mitWahl ? "ein Raum" : "der Raum"} nicht nutzbar ist – z. B. wegen einer Reparatur oder weil ein Bühnenbild steht. Termine in dieser Zeit bekommen eine Warnung.</p>
  {/if}
  {#if mitBuchbar}<p class="leise klein">Bei Räumen, die Mitwirkende buchen dürfen, steht die gesperrte Zeit am Handy als „belegt“. Den Grund sehen nur Planende.</p>{/if}
  {#each sperren as s, i (s.id)}
    {@const fid = `rs-f-${i}`}
    {@const fehler = ff[`sperre-${i}`]}
    <div class="sperre" role="group" aria-label={`Sperre ${i + 1}`}>
      {#if mitWahl}
        <div class="feld raumwahl">
          <label for="rs-raum-{i}">Raum</label>
          <select id="rs-raum-{i}" bind:value={s.raum_id}>
            {#each raeume as r (r.id)}<option value={r.id}>{r.text}</option>{/each}
          </select>
        </div>
      {/if}
      <div class="feld">
        <label for="rs-von-{i}">Erster Tag</label>
        <input id="rs-von-{i}" type="date" bind:value={s.von_datum} oninput={() => ersterTag(s)} aria-invalid={!!fehler} aria-describedby={fehler ? fid : undefined} />
      </div>
      <div class="feld">
        <label for="rs-bis-{i}">Letzter Tag</label>
        <input id="rs-bis-{i}" type="date" bind:value={s.bis_datum} />
      </div>
      <label class="haken"><input type="checkbox" bind:checked={s.ganztags} /> <span>ganztägig</span></label>
      {#if !s.ganztags}
        <div class="feld">
          <label for="rs-ab-{i}">ab (erster Tag)</label>
          <input id="rs-ab-{i}" type="time" bind:value={s.von} />
        </div>
        <div class="feld">
          <label for="rs-ende-{i}">bis (letzter Tag)</label>
          <input id="rs-ende-{i}" type="time" bind:value={s.bis} />
        </div>
      {/if}
      <div class="feld grund">
        <label for="rs-grund-{i}">Grund <span class="leise-text">(freiwillig)</span></label>
        <input id="rs-grund-{i}" bind:value={s.grund} maxlength="120" autocomplete="off" placeholder="z. B. Boden wird erneuert" />
      </div>
      <button type="button" class="symbolknopf weg" aria-label={`Sperre ${i + 1} entfernen`} onclick={() => weg(i)}>✕</button>
      {#if fehler}<p class="fehlertext ganz" id={fid}>{fehler}</p>{/if}
    </div>
  {/each}
  {#if raeume.length}<button type="button" class="knopf-2" id="rs-dazu" onclick={dazu}>+ Sperre</button>{/if}
</fieldset>

<style>
  .sperre{display:flex;flex-wrap:wrap;align-items:flex-end;gap:0 12px;border:1px solid var(--n-rand);border-radius:var(--radius);padding:10px 12px 0;margin-bottom:10px}
  .sperre .feld{flex:0 1 150px}
  .sperre .raumwahl,.sperre .grund{flex:1 1 200px}
  .sperre .haken{display:flex;align-items:center;gap:6px;white-space:nowrap;margin-bottom:20px}
  .sperre .weg{width:36px;height:36px;margin-bottom:12px;flex:none}
  .sperre .ganz{flex-basis:100%;margin:-4px 0 10px}
  .leise-text{color:var(--n-text-2);font-weight:400}
  .klein{font-size:var(--fs-sm);margin:0 0 8px}
</style>
