<script>
  // Seite "Personen": alle Mitwirkenden, ob fest oder Gast.
  // Sperrtermine = wann jemand nicht kann; Termine darin lösen im Plan die
  // Warnung „Nicht verfügbar“ aus (verboten wird nichts).
  import { tick } from "svelte";
  import * as b from "./bestand.js";
  import * as t from "./termine.js";
  import Dialog from "./Dialog.svelte";
  import Personengruppen from "./Personengruppen.svelte";

  let { daten, aendern } = $props();

  let mitArchiv = $state(false);
  let entwurf = $state(null); // Kopie des Eintrags im Bearbeiten-Fenster
  let neu = $state(false);
  let ff = $state({}); // Feld-Fehler

  let liste = $derived(b.sichtbar(daten.personen, mitArchiv, "rufname"));
  let archivZahl = $derived(daten.personen.filter((p) => p.archiviert).length);

  function oeffnen(p) {
    neu = !p;
    ff = {};
    entwurf = p
      ? JSON.parse(JSON.stringify(p))
      : { id: b.neueId(), rufname: "", name: "", abteilungen: [], kontakt: { email: "", telefon: "" }, sperrtermine: [], archiviert: false };
    entwurf.sperrtermine ??= [];
  }

  // ---- Sperrtermine ----
  async function sperreDazu() {
    entwurf.sperrtermine.push({ id: b.neueId(), von_datum: "", bis_datum: "", ganztags: true, von: "", bis: "", grund: "" });
    await tick();
    document.getElementById(`pe-sp-von-${entwurf.sperrtermine.length - 1}`)?.focus();
  }
  // Erster Tag gewählt: letzter Tag zieht mit, solange er leer oder früher ist.
  function ersterTag(s) {
    if (s.von_datum && (!s.bis_datum || s.bis_datum < s.von_datum)) s.bis_datum = s.von_datum;
  }
  // Entfernen: Fehler hängen an der Zeilennummer – nach dem Entfernen
  // stimmen sie nicht mehr, darum weg (beim nächsten Speichern neu geprüft).
  // Fokus danach auf "+ Sperrtermin", damit er nicht ins Leere fällt.
  async function sperreWeg(i) {
    entwurf.sperrtermine.splice(i, 1);
    ff = Object.fromEntries(Object.entries(ff).filter(([key]) => !key.startsWith("sperre-")));
    await tick();
    document.getElementById("pe-sp-dazu")?.focus();
  }
  const sperrZahl = (p) => (p.sperrtermine ?? []).filter(t.sperreGueltig).length;
  const zu = () => (entwurf = null);

  async function speichern() {
    const { fehler, wert } = b.personPruefen(entwurf);
    ff = fehler;
    if (Object.keys(fehler).length) throw new Error("Bitte die markierten Angaben prüfen.");
    await aendern((d) => b.eintragSetzen(d, "personen", wert));
    zu();
  }
</script>

<div class="seitenkopf">
  <h1 tabindex="-1">Personen</h1>
  {#if archivZahl}<label class="archiv-schalter"><input type="checkbox" bind:checked={mitArchiv} /> Archivierte zeigen ({archivZahl})</label>{/if}
  <button class="knopf" onclick={() => oeffnen(null)}>+ Person</button>
</div>

{#if !liste.length}
  <div class="leer">
    <p>Hier stehen alle, die mitwirken – Ensemble, Technik, Gäste. Im Plan erscheinen sie mit ihrem Rufnamen.</p>
    <button class="knopf" onclick={() => oeffnen(null)}>Erste Person anlegen</button>
  </div>
{:else}
  <Personengruppen {daten} {aendern} />
  <div class="tabelle-rahmen">
    <table class="tabelle">
      <thead><tr><th scope="col">Rufname</th><th scope="col">Name</th><th scope="col">Bereich</th><th scope="col">Kontakt</th></tr></thead>
      <tbody>
        {#each liste as p (p.id)}
          <tr class:archiviert={p.archiviert}>
            <td><button class="textknopf" onclick={() => oeffnen(p)}>{p.rufname}</button>{#if p.archiviert} <span class="chip">archiviert</span>{/if}</td>
            <td>{p.name}</td>
            <td>{#each p.abteilungen as a (a)}<span class="chip">{a}</span>{/each}{#if sperrZahl(p)}<span class="chip">{sperrZahl(p) === 1 ? "1 Sperrtermin" : `${sperrZahl(p)} Sperrtermine`}</span>{/if}</td>
            <td>{p.kontakt.email}{#if p.kontakt.email && p.kontakt.telefon}<br />{/if}{p.kontakt.telefon}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{/if}

{#if entwurf}
  <Dialog
    breit
    titel={neu ? "Neue Person" : `${entwurf.rufname || "Person"} bearbeiten`}
    {speichern}
    schliessen={zu}
    archiviert={neu ? undefined : entwurf.archiviert}
    archivieren={async () => { await aendern((d) => b.archivieren(d, "personen", entwurf.id, !entwurf.archiviert)); zu(); }}
    loeschen={async () => { await aendern((d) => b.loeschen(d, "personen", entwurf.id)); zu(); }}
    gebrauchtIn={neu ? [] : b.verweise(daten, "personen", entwurf.id)}
  >
    <div class="zwei">
      <div class="feld">
        <label for="pe-ruf">Rufname</label>
        <input id="pe-ruf" bind:value={entwurf.rufname} autocomplete="off" aria-invalid={!!ff.rufname} aria-describedby={ff.rufname ? "pe-ruf-f" : undefined} />
        {#if ff.rufname}<p class="fehlertext" id="pe-ruf-f">{ff.rufname}</p>{/if}
      </div>
      <div class="feld">
        <label for="pe-name">Voller Name (freiwillig)</label>
        <input id="pe-name" bind:value={entwurf.name} autocomplete="off" />
      </div>
    </div>
    <fieldset class="feld">
      <legend>Bereich</legend>
      <div class="haken-liste">
        {#each b.ABTEILUNGEN as a (a)}
          <label><input type="checkbox" value={a} bind:group={entwurf.abteilungen} /> {a}</label>
        {/each}
      </div>
    </fieldset>
    <div class="zwei">
      <div class="feld">
        <label for="pe-mail">E-Mail</label>
        <input id="pe-mail" type="email" bind:value={entwurf.kontakt.email} autocomplete="off" aria-invalid={!!ff.email} aria-describedby={ff.email ? "pe-mail-f" : undefined} />
        {#if ff.email}<p class="fehlertext" id="pe-mail-f">{ff.email}</p>{/if}
      </div>
      <div class="feld">
        <label for="pe-tel">Telefon</label>
        <input id="pe-tel" type="tel" bind:value={entwurf.kontakt.telefon} autocomplete="off" />
      </div>
    </div>
    <p class="leise klein">Kontaktdaten bleiben verschlüsselt auf diesem Computer. Mitwirkende sehen später nur Rufnamen.</p>

    <fieldset class="feld sperren">
      <legend>Nicht verfügbar (Sperrtermine)</legend>
      {#if !entwurf.sperrtermine.length}
        <p class="leise-text klein">Keine. Hier trägst du ein, wann {entwurf.rufname || "die Person"} nicht kann – z. B. Urlaub oder ein anderes Engagement. Termine in dieser Zeit bekommen eine Warnung.</p>
      {/if}
      {#each entwurf.sperrtermine as s, i (s.id)}
        {@const fid = `pe-sp-f-${i}`}
        {#if s.quelle}
          <!-- Aus einer Verfügbarkeits-Anfrage übernommen (W4b-2): nicht bearbeitbar,
               sonst überschriebe das nächste „Übernehmen“ die Änderung still. -->
          <div class="sperre uebernommen" role="group" aria-label={`Sperrtermin ${i + 1}, aus einer Anfrage`}>
            <p class="aus-anfrage">
              <b>{s.weich ? "vielleicht" : "kann nicht"}</b>
              {` ${t.sperrText(s)}`}<span class="leise-text">{" – selbst gemeldet (Verfügbarkeits-Anfrage, Seite Eingang)"}</span>
            </p>
            <button type="button" class="symbolknopf weg" aria-label={`Sperrtermin ${i + 1} entfernen`} onclick={() => sperreWeg(i)}>✕</button>
          </div>
        {:else}
        <div class="sperre" role="group" aria-label={`Sperrtermin ${i + 1}`}>
          <div class="feld">
            <label for="pe-sp-von-{i}">Erster Tag</label>
            <input id="pe-sp-von-{i}" type="date" bind:value={s.von_datum} oninput={() => ersterTag(s)} aria-invalid={!!ff[`sperre-${i}`]} aria-describedby={ff[`sperre-${i}`] ? fid : undefined} />
          </div>
          <div class="feld">
            <label for="pe-sp-bis-{i}">Letzter Tag</label>
            <input id="pe-sp-bis-{i}" type="date" bind:value={s.bis_datum} />
          </div>
          <label class="haken"><input type="checkbox" bind:checked={s.ganztags} /> <span>ganztägig</span></label>
          {#if !s.ganztags}
            <div class="feld">
              <label for="pe-sp-ab-{i}">ab (erster Tag)</label>
              <input id="pe-sp-ab-{i}" type="time" bind:value={s.von} />
            </div>
            <div class="feld">
              <label for="pe-sp-ende-{i}">bis (letzter Tag)</label>
              <input id="pe-sp-ende-{i}" type="time" bind:value={s.bis} />
            </div>
          {/if}
          <div class="feld grund">
            <label for="pe-sp-grund-{i}">Grund <span class="leise-text">(freiwillig, nur für Planende)</span></label>
            <input id="pe-sp-grund-{i}" bind:value={s.grund} maxlength="120" autocomplete="off" placeholder="z. B. Urlaub" />
          </div>
          <button type="button" class="symbolknopf weg" aria-label={`Sperrtermin ${i + 1} entfernen`} onclick={() => sperreWeg(i)}>✕</button>
          {#if ff[`sperre-${i}`]}<p class="fehlertext ganz" id={fid}>{ff[`sperre-${i}`]}</p>{/if}
        </div>
        {/if}
      {/each}
      <button type="button" class="knopf-2" id="pe-sp-dazu" onclick={sperreDazu}>+ Sperrtermin</button>
      <p class="leise-text klein">Mitwirkende sehen später (Web-Link) nur „nicht verfügbar“, nie den Grund.</p>
    </fieldset>
  </Dialog>
{/if}

<style>
  .sperren{margin-top:8px}
  .sperre.uebernommen{align-items:center;padding:8px 12px;background:var(--n-flaeche-2)}
  .aus-anfrage{margin:0;flex:1 1 300px}
  .sperre{display:flex;flex-wrap:wrap;align-items:flex-end;gap:0 12px;border:1px solid var(--n-rand);border-radius:var(--radius);padding:10px 12px 0;margin-bottom:10px}
  .sperre .feld{flex:0 1 150px}
  .sperre .grund{flex:1 1 200px}
  .sperre .haken{display:flex;align-items:center;gap:6px;white-space:nowrap;margin-bottom:20px}
  .sperre .weg{width:36px;height:36px;margin-bottom:12px;flex:none}
  .sperre .ganz{flex-basis:100%;margin:-4px 0 10px}
  .leise-text{color:var(--n-text-2);font-weight:400}
  .klein{font-size:var(--fs-sm);margin:0 0 8px}
</style>
