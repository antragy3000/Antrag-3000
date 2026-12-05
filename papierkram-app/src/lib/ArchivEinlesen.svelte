<script>
  // Fenster "Archiv einlesen": aus einem Archivordner wieder eine
  // Buchhaltung machen (neuer Computer, verlorene Daten).
  //
  // Ablauf: Ordner wählen -> ALLES prüfen -> Vorschau + Passwort ->
  // anlegen und Belege übernehmen. Die Logik steht in einlesen.js.
  //
  // modus "erst": Startbildschirm ohne Buchhaltung (neues Passwort).
  // modus "dazu": es ist schon eine Buchhaltung offen (Passwort wie bei
  //               "Neue Buchhaltung": dasselbe oder ein eigenes).
  import * as tresor from "./tresor.js";
  import { alsDialog } from "../../../src/lib/dialog.js";
  import { archivPruefen, wiederherstellen, einlesenFertig, belegeUebernehmen, neuerSchluessel, schonDa } from "./einlesen.js";
  import { datumDE } from "./geld.js";
  import { untrack } from "svelte";

  // fertig(o, neu): o = {id, daten}; neu = true, wenn eine Buchhaltung dazukam.
  let { modus = "dazu", offen = [], aktiv = null, appVersion, aendern, fertig, abbrechen } = $props();

  let schritt = $state("waehlen"); // waehlen | pruefen | bereit | einlesen | fehler
  let ordner = $state("");
  let stand = $state("");
  let fehler = $state("");
  let geprueft = $state.raw(null);
  let da = $state.raw({});
  let art = $state(untrack(() => (modus === "erst" ? "eigen" : "gleich"))); // Anfangswert
  let pw = $state("");
  let pw2 = $state("");
  let halbFertig = null; // angelegte Buchhaltung, falls die Belege scheitern

  const lesen = (pfad) => tresor.archivLesen(ordner, pfad);

  async function waehlen() {
    fehler = "";
    try {
      const p = await tresor.archivOrdnerWaehlen("Welches Archiv soll eingelesen werden?");
      if (!p) return;
      ordner = p;
      schritt = "pruefen";
      geprueft = await archivPruefen({ lesen, fortschritt: (m) => (stand = m) });
      da = schonDa(offen, geprueft.info);
      schritt = "bereit";
    } catch (e) {
      fehler = e?.message ?? String(e);
      schritt = "waehlen";
    }
  }

  async function einlesen(e) {
    e.preventDefault();
    fehler = "";
    if (art === "eigen" && pw !== pw2) return (fehler = "Die beiden Passwörter sind nicht gleich.");
    schritt = "einlesen"; stand = "Buchhaltung anlegen …";
    try {
      if (art === "gleich" && !(await tresor.passwortPruefen(aktiv.id, pw)))
        throw new Error(`Das ist nicht das Passwort von „${aktiv.daten.name}“.`);
      const daten = wiederherstellen(geprueft, { jetzt: new Date().toISOString(), appVersion, schluessel: neuerSchluessel(), ordner });
      const o = await tresor.erstellenMitDaten(pw, daten);
      pw = pw2 = "";
      halbFertig = o;
      await belegeUebernehmen(geprueft, {
        lesen,
        ablegen: (belegId, bytes) => tresor.belegMitIdAblegen(o.id, daten.beleg_schluessel, belegId, bytes),
        fortschritt: (m) => (stand = m),
      });
      const final = einlesenFertig(daten);
      await tresor.speichern(o.id, final);
      fertig({ id: o.id, daten: final }, true);
    } catch (e) {
      fehler = e?.message ?? String(e);
      // Schon angelegt? Dann nicht verschweigen: Buchungen sind da, Belege fehlen.
      schritt = halbFertig ? "fehler" : "bereit";
    } finally {
      pw = pw2 = "";
    }
  }

  /** Abgebrochenes Einlesen fortsetzen: nur die fehlenden Belege ergänzen. */
  async function fortsetzen() {
    const o = da.fortsetzen;
    fehler = ""; schritt = "einlesen";
    try {
      await belegeUebernehmen(geprueft, {
        lesen,
        ablegen: (belegId, bytes) => tresor.belegMitIdAblegen(o.id, o.daten.beleg_schluessel, belegId, bytes),
        fortschritt: (m) => (stand = m),
      });
      await aendern(o.id, (alt) => einlesenFertig(alt));
      fertig(o, false);
    } catch (e) {
      fehler = e?.message ?? String(e);
      schritt = "bereit";
    }
  }

  const beschaeftigt = $derived(schritt === "pruefen" || schritt === "einlesen");
  function zu() { if (!beschaeftigt) (halbFertig ? fertig(halbFertig, true) : abbrechen()); }
</script>

<div class="schleier">
  <form class="fenster" onsubmit={einlesen} use:alsDialog={{ schliessen: beschaeftigt ? null : zu }}>
    <h2>Archiv einlesen</h2>

    {#if schritt === "waehlen" || schritt === "pruefen"}
      <p>Wähle den Archiv-Ordner, z. B. auf deinem USB-Stick. Er heißt <code>Papierkram-Archiv_…</code></p>
      <p class="leise klein">Papierkram prüft zuerst jede Datei. Nur ein vollständiges, unverändertes Archiv wird eingelesen – sonst passiert nichts.</p>
      {#if fehler}<div class="fehler">{fehler}</div>{/if}
      <div class="knoepfe">
        <button type="button" class="knopf-2" onclick={abbrechen} disabled={beschaeftigt}>Abbrechen</button>
        <button type="button" class="knopf" onclick={waehlen} disabled={beschaeftigt}>{schritt === "pruefen" ? stand || "Prüfen …" : "Archiv-Ordner wählen …"}</button>
      </div>

    {:else if schritt === "fehler"}
      <div class="fehler">{fehler}</div>
      <p>Die Buchungen sind eingelesen, aber <b>nicht alle Belege</b>. Die Buchhaltung ist als „Einlesen nicht fertig“ markiert.
        Wähle das Archiv später noch einmal – dann werden nur die fehlenden Belege ergänzt.</p>
      <div class="knoepfe"><button type="button" class="knopf" onclick={zu}>Verstanden</button></div>

    {:else}
      {@const i = geprueft.info}
      <div class="info">
        <b>{i.name}</b>
        <span>Archiv vom {datumDE(String(i.erstellt_am).slice(0, 10))} · {i.buchungen === 1 ? "1 Buchung" : `${i.buchungen} Buchungen`} · {i.belege === 1 ? "1 Beleg" : `${i.belege} Belege`}</span>
        <span class="ok">✓ Alle Dateien geprüft und unverändert · Buchungskette intakt</span>
      </div>

      {#if da.fortsetzen}
        <div class="hinweis">Dieses Archiv wurde schon einmal angefangen einzulesen („{da.fortsetzen.daten.name}“). Jetzt werden nur die fehlenden Belege ergänzt.</div>
        {#if fehler}<div class="fehler">{fehler}</div>{/if}
        <div class="knoepfe">
          <button type="button" class="knopf-2" onclick={abbrechen} disabled={beschaeftigt}>Abbrechen</button>
          <button type="button" class="knopf" onclick={fortsetzen} disabled={beschaeftigt}>{schritt === "einlesen" ? stand : "Fehlende Belege ergänzen"}</button>
        </div>
      {:else}
        {#if da.gleich}
          <div class="hinweis">„{da.gleich.daten.name}“ ist schon offen. Das Archiv wird als <b>eigene, zweite Buchhaltung</b> angelegt – die vorhandene bleibt unverändert.</div>
        {/if}
        <div class="feld"><span class="titel">Passwort für die eingelesene Buchhaltung</span></div>
        {#if modus === "dazu"}
          <div class="pw-art" onchange={() => (fehler = "")}>
            <label><input type="radio" bind:group={art} value="gleich" /> Dasselbe wie „{aktiv.daten.name}“ <small>Ein Passwort öffnet beide.</small></label>
            <label><input type="radio" bind:group={art} value="eigen" /> Ein eigenes Passwort</label>
          </div>
        {/if}
        {#if art === "gleich"}
          <div class="feld"><label for="ae-pw">Passwort von „{aktiv.daten.name}“ zur Bestätigung</label><input id="ae-pw" type="password" bind:value={pw} /></div>
        {:else}
          <div class="feld"><label for="ae-pw1">Neues Passwort (mind. 8 Zeichen)</label><input id="ae-pw1" type="password" bind:value={pw} /></div>
          <div class="feld"><label for="ae-pw2">Passwort wiederholen</label><input id="ae-pw2" type="password" bind:value={pw2} /></div>
          <div class="hinweis">Das Archiv selbst hat kein Passwort. Hier legst du fest, womit die Buchhaltung <b>auf diesem Computer</b> verschlüsselt wird.</div>
        {/if}
        {#if fehler}<div class="fehler">{fehler}</div>{/if}
        <div class="knoepfe">
          <button type="button" class="knopf-2" onclick={abbrechen} disabled={beschaeftigt}>Abbrechen</button>
          <button class="knopf" disabled={beschaeftigt}>{schritt === "einlesen" ? stand : "Einlesen"}</button>
        </div>
      {/if}
    {/if}
  </form>
</div>

<style>
  p{margin:0 0 10px;line-height:1.45}
  .klein{font-size:var(--fs-sm)}
  code{font-size:var(--fs-sm);background:var(--n-flaeche-2);padding:1px 4px;border-radius:4px}
  .info{display:flex;flex-direction:column;gap:3px;border:1px solid var(--n-rand);border-radius:var(--radius);padding:10px 12px;margin-bottom:12px;font-size:var(--fs-sm)}
  .info b{font-size:var(--fs-md, 1rem)}
  .info .ok{color:var(--sig-erfolg-text)}
  .pw-art{display:grid;gap:8px;margin-bottom:12px}
  .pw-art label{display:block;border:1px solid var(--n-rand);border-radius:var(--radius);padding:8px 10px;cursor:pointer}
  .pw-art small{display:block;color:var(--n-muted);margin-left:22px}
</style>
