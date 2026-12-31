<script>
  // Neben dem Moodboard: Angaben zur gewählten Karte. Alles gilt sofort und
  // wird von selbst gespeichert; Tippen in einem Feld ist ein Schritt fürs
  // Rückgängig.
  import { RECHTE, QUELLE_MAX, TEXT_MAX } from "./blattinhalt.js";
  import { ARTEN, FARBEN_MAX } from "./moodboard.js";
  import { FARBEN, HELLE } from "./tafel.js";
  import { farbname } from "./farben.js";
  import { farbenAus } from "./bildlager.js";

  let { k, mood, bildAdresse, erste, letzte, ruecken, weg, farbreihe, pipette, tafeln, aufTafel } = $props();

  // Der erste Buchstabe beginnt einen Schritt, der Rest gehört dazu.
  let mitten = false;
  const neu = () => (mitten = false);
  function tippen(fn) {
    fn(mitten);
    mitten = true;
  }
  const text = (e) => tippen((weiter) => mood.text(k.id, e.currentTarget.value, weiter));
  const quelle = (e) => tippen((weiter) => mood.aendern({ [k.id]: { quelle: e.currentTarget.value } }, weiter));

  // ---- Bild ----
  let bildId = $derived(k.bild);
  let adresseVom = $derived(bildId && bildAdresse(bildId));
  let farbenVom = $derived(adresseVom?.then(farbenAus));

  // ---- Farbreihe ----
  const farbenSetzen = (farben, weiter = false) => mood.aendern({ [k.id]: { farben } }, weiter);
  let farbfelder = $state(null);
  function farbeWeg(i) {
    farbenSetzen(k.farben.filter((_, j) => j !== i));
    farbfelder?.querySelector("input")?.focus();
  }
</script>

<h2>{k.art === "bild" ? k.text || "Bild ohne Titel" : ARTEN[k.art]}</h2>

{#if k.art === "bild"}
  {#await adresseVom then adresse}<img class="gross" src={adresse} alt="" />{:catch}<p class="fehler">Die Bilddatei fehlt.</p>{/await}
  <div class="feld"><label for="ma-text">Titel oder Beschreibung</label><input id="ma-text" value={k.text} maxlength={TEXT_MAX} autocomplete="off" onfocus={neu} oninput={text} /></div>
  <div class="feld"><label for="ma-quelle">Quelle (Wer hat es gemacht, woher?)</label><input id="ma-quelle" value={k.quelle} maxlength={QUELLE_MAX} autocomplete="off" onfocus={neu} oninput={quelle} /></div>
  <div class="feld">
    <label for="ma-rechte">Rechte</label>
    <select id="ma-rechte" value={k.rechte} onchange={(e) => mood.aendern({ [k.id]: { rechte: e.currentTarget.value } })}>
      {#each RECHTE as [w, t] (w)}<option value={w}>{t}</option>{/each}
    </select>
  </div>
  {#await farbenVom then farben}
    {#if farben?.length}
      <strong class="klein">Farben aus dem Bild</strong>
      <div class="tupfer" role="img" aria-label={`Farben: ${farben.map(farbname).join(", ")}`}>{#each farben as f (f)}<span style="background:{f}"></span>{/each}</div>
      <div class="stapel abstand">
        <button class="knopf-2" onclick={() => farbreihe(farben, k.text)}>Als Farbreihe dazu</button>
        <button class="knopf-2" onclick={pipette}>Pipette …</button>
      </div>
    {/if}
  {:catch}<!-- Bild fehlt, steht schon oben -->{/await}
{:else if k.art === "farben"}
  <div class="feld"><label for="ma-text">Wofür?</label><input id="ma-text" value={k.text} maxlength={TEXT_MAX} placeholder="z. B. Licht und Kostüm" autocomplete="off" onfocus={neu} oninput={text} /></div>
  <strong class="klein" id="ma-farben">Farben</strong>
  <ul aria-labelledby="ma-farben" bind:this={farbfelder}>
    {#each k.farben as f, i (i)}
      <li>
        <input
          type="color"
          value={f}
          aria-label={`Farbe ${i + 1} ändern, jetzt ${farbname(f)}`}
          onfocus={neu}
          onclick={neu}
          oninput={(e) => tippen((weiter) => farbenSetzen(k.farben.map((x, j) => (j === i ? e.currentTarget.value.toLowerCase() : x)), weiter))}
        />
        <span>{farbname(f)}<small>{f}</small></span>
        {#if k.farben.length > 1}<button class="weg" aria-label={`Farbe ${i + 1}, ${farbname(f)}, entfernen`} title="Entfernen" onclick={() => farbeWeg(i)}>✕</button>{/if}
      </li>
    {/each}
  </ul>
  <div class="stapel abstand">
    <button class="knopf-2" disabled={k.farben.length >= FARBEN_MAX} onclick={() => farbenSetzen([...k.farben, "#ffffff"])}>Farbe dazu</button>
  </div>
  <p class="leise klein">Klick auf ein Farbfeld ändert die Farbe. Farben aus einem Bild: erst das Bild auswählen, dann „Pipette“.</p>
{:else}
  <div class="feld"><label for="ma-text">Text</label><textarea id="ma-text" rows="5" value={k.text} maxlength={TEXT_MAX} onfocus={neu} oninput={text}></textarea></div>
  <div class="kreise" role="group" aria-label="Farbe der Notiz">
    {#each FARBEN.slice(0, k.f >= HELLE ? undefined : HELLE) as [n, f], i (n)}<button class="kreis" style="background:{f}" aria-label={`Farbe ${n}`} aria-pressed={k.f === i} onclick={() => mood.aendern({ [k.id]: { f: i } })}></button>{/each}
  </div>
{/if}

<div class="paar" role="group" aria-label="Reihenfolge">
  <button class="knopf-2" disabled={erste} onclick={() => ruecken(-1)}>Nach vorn</button>
  <button class="knopf-2" disabled={letzte} onclick={() => ruecken(1)}>Nach hinten</button>
</div>
<div class="stapel">
  {#if k.art !== "farben"}
    {#each tafeln as t (t.id)}<button class="knopf-2" onclick={() => aufTafel(t.id)}>{tafeln.length > 1 ? `Auf „${t.name}“ legen` : "Auf die Tafel legen"}</button>{/each}
  {/if}
  <button class="knopf-2" onclick={weg}>Aus dem Moodboard nehmen</button>
</div>

<style>
  h2{font-size:var(--fs-md);margin:0 0 10px;overflow-wrap:anywhere}
  .gross{width:100%;max-height:200px;object-fit:contain;border-radius:6px;display:block;margin-bottom:12px;background:var(--n-flaeche-2)}
  .feld textarea{resize:vertical}
  .tupfer{display:flex;gap:6px;margin:6px 0 10px}
  .tupfer span{width:34px;height:34px;border-radius:6px;border:1px solid rgb(18 58 94/.25)}
  .stapel{display:flex;flex-direction:column;gap:8px}
  .abstand{margin-bottom:16px}
  .paar{display:flex;gap:8px;margin-bottom:8px}
  .paar button{flex:1}
  .knopf-2{padding:7px 10px;font-size:var(--fs-sm)}
  ul{list-style:none;margin:6px 0 10px;padding:0;display:flex;flex-direction:column;gap:6px}
  li{display:flex;align-items:center;gap:10px;font-size:var(--fs-sm)}
  li span{flex:1;line-height:1.25}
  small{display:block;color:var(--n-text-2);font-size:var(--fs-xs)}
  input[type="color"]{width:44px;height:34px;padding:2px;border:1px solid var(--n-muted);border-radius:6px;background:#fff;cursor:pointer;flex:none}
  .weg{border:0;background:none;border-radius:6px;width:30px;height:30px;font:inherit;color:var(--n-text-2);cursor:pointer}
  .weg:hover{background:var(--n-flaeche-2)}
  .kreise{display:flex;gap:9px;margin:0 0 16px;padding:3px}
  .kreis{width:28px;height:28px;border-radius:50%;border:1px solid var(--n-muted);padding:0;cursor:pointer}
  .kreis[aria-pressed="true"]{box-shadow:0 0 0 2px #fff,0 0 0 4px var(--marke-ziegel)}
</style>
