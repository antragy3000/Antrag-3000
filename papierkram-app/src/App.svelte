<script>
  import * as tresor from "./lib/tresor.js";
  import { pruefen, kurzbeschreibung } from "./lib/buchhaltung.js";
  import { version as appVersion } from "../package.json";
  import RechtsformWahl from "./lib/RechtsformWahl.svelte";
  import NeueBuchhaltung from "./lib/NeueBuchhaltung.svelte";
  import GesperrteOeffnen from "./lib/GesperrteOeffnen.svelte";
  import Einstellungen from "./lib/Einstellungen.svelte";
  import Buchungen from "./lib/Buchungen.svelte";
  import Bank from "./lib/Bank.svelte";
  import Uebergaben from "./lib/Uebergaben.svelte";
  import Projekte from "./lib/Projekte.svelte";
  import Archiv from "./lib/Archiv.svelte";
  import ArchivEinlesen from "./lib/ArchivEinlesen.svelte";
  import NeuAufsetzen from "./lib/NeuAufsetzen.svelte";
  import { archivStatus } from "./lib/archiv.js";
  import { kettePruefen, summen } from "./lib/journal.js";
  import { euro, heute } from "./lib/geld.js";

  // Ablauf: laden -> einrichten (noch keine Buchhaltung) | sperre -> offen
  let phase = $state("laden");
  let fehler = $state("");
  let arbeitet = $state(false);
  let name = $state("");
  let rechtsform = $state("person");
  let pw = $state("");
  let pw2 = $state("");

  // [{id, daten}] – alle gerade entsperrten Buchhaltungen. "raw": Die Daten
  // werden nie stückweise verändert, sondern immer als Ganzes ersetzt – das
  // spart Arbeit bei langen Journalen und schützt die versiegelten Buchungen.
  let offen = $state.raw([]);
  let ketten = $state.raw({}); // id -> Ergebnis von kettePruefen
  let alleIds = $state([]); // auch die gesperrten (nur IDs, keine Inhalte)
  let aktivId = $state(null);
  let seite = $state("uebersicht");
  let dialog = $state(null); // null | "neu" | "oeffnen" | "einlesen" | "vergessen"
  let einlesenStart = $state(false); // "Archiv einlesen" auf dem Startbildschirm
  let vergessenStart = $state(false); // "Passwort vergessen?" auf dem Sperrbildschirm
  let neuAufgesetzt = $state(false); // Hinweis auf dem Startbildschirm danach
  let menueOffen = $state(false);

  let aktiv = $derived(offen.find((o) => o.id === aktivId) ?? offen[0] ?? null);
  let andere = $derived(offen.filter((o) => o.id !== aktiv?.id).sort((a, b) => a.daten.name.localeCompare(b.daten.name, "de")));
  let gesperrteIds = $derived(alleIds.filter((id) => !offen.some((o) => o.id === id)));
  let gesperrt = $derived(gesperrteIds.length);
  let offenePunkte = $derived(aktiv ? pruefen(aktiv.daten).fehlt : []);
  let jahr = Number(heute().slice(0, 4));
  let jahresSumme = $derived(aktiv ? summen(aktiv.daten.journal ?? [], jahr) : null);
  let archiv = $derived(aktiv ? archivStatus(aktiv.daten) : null);

  // Zuletzt benutzte Buchhaltung merken (nur die zufällige ID, kein Inhalt).
  const MERK = "papierkram.zuletzt";
  function zuletzt() { try { return localStorage.getItem(MERK); } catch { return null; } }
  function waehlen(id) {
    aktivId = id; menueOffen = false; seite = "uebersicht";
    try { localStorage.setItem(MERK, id); } catch {}
  }

  tresor.status()
    .then((s) => (phase = s === "fehlt" ? "einrichten" : "sperre"))
    .catch((e) => { fehler = String(e); phase = "sperre"; });

  /** Neu geöffnete Buchhaltungen zu den offenen dazunehmen (ohne Doppelte). */
  function dazunehmen(liste) {
    offen = [...offen.filter((o) => !liste.some((n) => n.id === o.id)), ...liste];
    kettenPruefen(liste);
  }
  /** Beim Öffnen jede Hash-Kette prüfen (Spezifikation: Regel 5). */
  async function kettenPruefen(liste) {
    for (const o of liste) {
      const ergebnis = await kettePruefen(o.daten.journal ?? []);
      ketten = { ...ketten, [o.id]: ergebnis };
    }
  }
  async function idsLaden() { try { alleIds = await tresor.liste(); } catch { alleIds = offen.map((o) => o.id); } }

  async function los(fn) {
    fehler = ""; arbeitet = true;
    try {
      const liste = await fn();
      dazunehmen(liste);
      const merk = zuletzt();
      aktivId = liste.some((o) => o.id === merk) ? merk : liste[0]?.id;
      await idsLaden();
      phase = "offen";
    } catch (e) { fehler = String(e); } finally { pw = pw2 = ""; arbeitet = false; }
  }
  function einrichten(e) {
    e.preventDefault();
    if (!name.trim()) return (fehler = "Bitte gib der Buchhaltung einen Namen.");
    if (pw !== pw2) return (fehler = "Die beiden Passwörter sind nicht gleich.");
    los(async () => [await tresor.erstellen(pw, { name, rechtsform }, appVersion)]);
  }
  function entsperren(e) { e.preventDefault(); los(() => tresor.entsperren(pw)); }
  async function sperren() {
    await warteschlange; // erst laufende Speichervorgänge abschließen
    await tresor.sperren();
    offen = []; ketten = {}; aktivId = null; dialog = null; menueOffen = false; seite = "uebersicht";
    phase = "sperre";
  }

  /** Sperrbildschirm: alle beiseitegelegt -> Startbildschirm mit Hinweis aufs Archiv. */
  function allesNeu() {
    vergessenStart = false; neuAufgesetzt = true; fehler = ""; pw = "";
    alleIds = []; phase = "einrichten";
  }
  /** Offene App: die verschlossenen sind beiseitegelegt. */
  async function gesperrteNeu() { dialog = null; await idsLaden(); }

  async function neuAngelegt(bh) {
    dazunehmen([bh]); dialog = null; await idsLaden(); waehlen(bh.id);
  }
  /** Archiv eingelesen (neu = neue Buchhaltung) oder Einlesen fortgesetzt. */
  async function eingelesen(o, neu) {
    if (neu) return neuAngelegt(o);
    dialog = null; waehlen(o.id);
  }
  function geoeffnet(liste) {
    const neu = liste.filter((n) => !offen.some((o) => o.id === n.id));
    if (!neu.length) return false;
    dazunehmen(liste); dialog = null; waehlen(neu[0].id);
    return true;
  }
  /**
   * Eine Buchhaltung ändern und speichern. `fn(alteDaten)` liefert die neuen
   * Daten. WARUM eine Warteschlange: Alle Änderungen laufen nacheinander und
   * jede baut auf dem zuletzt GESPEICHERTEN Stand auf – so bekommen zwei
   * schnelle Buchungen nie dieselbe Nummer. Die ID wird VOR dem Warten
   * festgehalten, damit beim Umschalten nichts in der falschen Buchhaltung landet.
   * Der sichtbare Stand ändert sich erst, wenn das Speichern geklappt hat.
   */
  let warteschlange = Promise.resolve();
  function aendern(id, fn) {
    const auftrag = warteschlange.then(async () => {
      const alt = offen.find((o) => o.id === id);
      if (!alt) throw new Error("Diese Buchhaltung ist nicht mehr geöffnet.");
      const daten = await fn(alt.daten);
      await tresor.speichern(id, daten);
      offen = offen.map((o) => (o.id === id ? { id, daten } : o));
      ketten = { ...ketten, [id]: await kettePruefen(daten.journal ?? []) };
      return daten;
    });
    warteschlange = auftrag.catch(() => {});
    return auftrag;
  }

  /**
   * Belege verschlüsselt ablegen. Beim allerersten Beleg einer Buchhaltung
   * wird zuerst ihr Beleg-Schlüssel erzeugt und im Tresor gespeichert –
   * erst danach wird eine Datei damit verschlüsselt. So kann nie ein Beleg
   * entstehen, dessen Schlüssel verloren geht.
   * Gibt die Einträge für die Beleg-Liste zurück (eingetragen wird danach).
   */
  async function belegeAblegen(id, dateien) {
    let schluessel = offen.find((o) => o.id === id)?.daten.beleg_schluessel;
    if (!schluessel) {
      const neu = await tresor.belegSchluessel(id);
      const daten = await aendern(id, (alt) => (alt.beleg_schluessel ? alt : { ...alt, beleg_schluessel: neu }));
      schluessel = daten.beleg_schluessel;
    }
    const eintraege = [];
    for (const d of dateien) {
      // Schon abgelegt (z. B. Buchen scheiterte danach und wird wiederholt)?
      // Dann dieselbe Datei nehmen statt eine doppelte anzulegen.
      if (d.abgelegt?.org === id) { eintraege.push(d.abgelegt.eintrag); continue; }
      const belegId = await tresor.belegAblegen(id, schluessel, d.bytes);
      const eintrag = { id: belegId, name: d.name, art: d.art, typ: d.typ, groesse: d.groesse, sha256: d.sha256, erechnung: d.erechnung };
      d.abgelegt = { org: id, eintrag };
      eintraege.push(eintrag);
    }
    return eintraege;
  }

  function taste(e) {
    if (e.key !== "Escape") return;
    if (dialog) dialog = null; else menueOffen = false;
  }

  // Bereiche der Seitenleiste. Was noch nicht gebaut ist, bleibt grau.
  const NAV = [
    { id: "uebersicht", titel: "Übersicht", da: true },
    { id: "buchungen", titel: "Buchungen", da: true }, { id: "bank", titel: "Bank", da: true }, { titel: "Rechnungen" },
    { id: "projekte", titel: "Projekte & Förderungen", da: true }, { id: "uebergaben", titel: "Übergaben", da: true }, { titel: "Umsatzsteuer" },
    { titel: "Auswertungen" }, { titel: "KSK" }, { id: "archiv", titel: "Archiv", da: true },
  ];
</script>

<!-- Eine Datei, die NEBEN der Ablage-Fläche losgelassen wird, würde das
     Fenster sonst durch die Datei ersetzen – mit allem Ungespeicherten. -->
<svelte:window onkeydown={taste} ondragover={(e) => e.preventDefault()} ondrop={(e) => e.preventDefault()} />

{#if phase === "laden"}
  <div class="mitte">Einen Moment …</div>
{:else if phase !== "offen"}
  <div class="mitte">
    <form class="karte" onsubmit={phase === "einrichten" ? einrichten : entsperren}>
      <div class="logo"><span class="marke">P</span>Papierkram 3000</div>
      {#if phase === "einrichten"}
        <h1>Willkommen!</h1>
        {#if neuAufgesetzt}
          <div class="erfolg">Neu aufgesetzt. Lies jetzt dein neuestes Archiv ein (Link unten) – oder lege eine neue Buchhaltung an.</div>
        {/if}
        <div class="hinweis">Deine Buchhaltung wird mit deinem Passwort verschlüsselt und bleibt auf diesem Computer. <b>Vergisst du das Passwort, kann sie niemand wiederherstellen.</b> Deine Sicherung ist später das Archiv (ohne Passwort lesbar).</div>
        <div class="feld"><label for="n">Name der Buchhaltung</label><input id="n" bind:value={name} placeholder="z. B. Meine Selbständigkeit" /></div>
        <div class="feld"><span class="titel">Wer bucht hier?</span></div>
        <RechtsformWahl bind:wert={rechtsform} />
        <div class="feld"><label for="p1">Passwort (mind. 8 Zeichen)</label><input id="p1" type="password" bind:value={pw} /></div>
        <div class="feld"><label for="p2">Passwort wiederholen</label><input id="p2" type="password" bind:value={pw2} /></div>
      {:else}
        <h1>Entsperren</h1>
        <div class="feld"><label for="p">Passwort</label><input id="p" type="password" bind:value={pw} /></div>
      {/if}
      {#if fehler}<div class="fehler">{fehler}</div>{/if}
      <button class="knopf" disabled={arbeitet}>{arbeitet ? "Bitte warten …" : phase === "einrichten" ? "Buchhaltung anlegen" : "Entsperren"}</button>
      {#if phase === "einrichten"}
        <button type="button" class="link-knopf" class:betont={neuAufgesetzt} onclick={() => { fehler = ""; einlesenStart = true; }}>Neuer Computer oder Passwort vergessen? Buchhaltung aus einem Archiv einlesen →</button>
      {:else}
        <button type="button" class="link-knopf" onclick={async () => { fehler = ""; await idsLaden(); vergessenStart = true; }}>Passwort vergessen?</button>
      {/if}
    </form>
  </div>
  {#if einlesenStart}
    <ArchivEinlesen modus="erst" {appVersion} aendern={aendern}
      fertig={(o) => { einlesenStart = false; los(async () => [o]); }}
      abbrechen={() => (einlesenStart = false)} />
  {/if}
  {#if vergessenStart}
    <NeuAufsetzen modus="alle" anzahl={alleIds.length} fertig={allesNeu} abbrechen={() => (vergessenStart = false)} />
  {/if}
{:else}
  <div class="rahmen">
    <aside class="leiste">
      <div class="logo"><span class="marke">P</span><div>Papierkram 3000<small>Buchhaltung</small></div></div>

      <div class="umschalter-box">
        <button class="umschalter" aria-expanded={menueOffen} onclick={() => (menueOffen = !menueOffen)}>
          <span class="art">Buchhaltung</span>
          <b>{aktiv?.daten.name}</b>
          <small>{kurzbeschreibung(aktiv.daten)}</small>
          <span class="pfeil">{menueOffen ? "▴" : "▾"}</span>
        </button>
        {#if menueOffen}
          <div class="menue">
            {#each andere as o}
              <button onclick={() => waehlen(o.id)}><b>{o.daten.name}</b><small>{kurzbeschreibung(o.daten)}</small></button>
            {/each}
            {#if gesperrt > 0}
              <button onclick={() => { menueOffen = false; dialog = "oeffnen"; }}>🔒 {gesperrt === 1 ? "1 weitere öffnen …" : `${gesperrt} weitere öffnen …`}</button>
            {/if}
            <button class="plus" onclick={() => { menueOffen = false; dialog = "neu"; }}>+ Neue Buchhaltung</button>
          </div>
        {/if}
      </div>

      <nav>
        {#each NAV as n}
          {#if n.da}<button class:an={seite === n.id} onclick={() => (seite = n.id)}>{n.titel}</button>
          {:else}<span title="Kommt in einer späteren Etappe">{n.titel}</span>{/if}
        {/each}
      </nav>
      <div class="unten">
        <!-- Archiv-Erinnerung immer sichtbar (Spezifikation: Rahmen A). -->
        {#if archiv?.text}
          <button class="archivstatus" class:faellig={archiv.faellig} onclick={() => (seite = "archiv")}>
            {archiv.faellig ? "⚠" : "✓"} {archiv.text}{#if archiv.faellig}<b>Jetzt archivieren →</b>{/if}
          </button>
        {/if}
        <button class="nav-knopf" class:an={seite === "einstellungen"} onclick={() => (seite = "einstellungen")}>⚙ Einstellungen</button>
        <button class="sperr" onclick={sperren}>🔒 Sperren</button>
      </div>
    </aside>

    <main>
      {#if seite === "einstellungen"}
        {#key aktiv.id}<Einstellungen bh={aktiv.daten} {appVersion} aendern={(fn) => aendern(aktiv.id, fn)} />{/key}
      {:else if seite === "buchungen"}
        {#key aktiv.id}<Buchungen bh={aktiv.daten} kette={ketten[aktiv.id]} {appVersion}
          aendern={(fn) => aendern(aktiv.id, fn)}
          belegeAblegen={(dateien) => belegeAblegen(aktiv.id, dateien)}
          belegLesen={(b) => tresor.belegLesen(aktiv.id, b.id, aktiv.daten.beleg_schluessel)} />{/key}
      {:else if seite === "bank"}
        {#key aktiv.id}<Bank bh={aktiv.daten} {appVersion} aendern={(fn) => aendern(aktiv.id, fn)} />{/key}
      {:else if seite === "uebergaben"}
        {#key aktiv.id}<Uebergaben bh={aktiv.daten} {appVersion} aendern={(fn) => aendern(aktiv.id, fn)}
          belegeAblegen={(dateien) => belegeAblegen(aktiv.id, dateien)} />{/key}
      {:else if seite === "projekte"}
        {#key aktiv.id}<Projekte bh={aktiv.daten} zuUebergaben={() => (seite = "uebergaben")} />{/key}
      {:else if seite === "archiv"}
        {#key aktiv.id}<Archiv bh={aktiv.daten} {appVersion} einlesen={() => (dialog = "einlesen")}
          aendern={(fn) => aendern(aktiv.id, fn)}
          belegLesen={(b) => tresor.belegLesen(aktiv.id, b.id, aktiv.daten.beleg_schluessel)} />{/key}
      {:else}
        <h1>Übersicht</h1>
        <p class="leise">{aktiv.daten.name} · {kurzbeschreibung(aktiv.daten)}</p>
        {#if ketten[aktiv.id] && !ketten[aktiv.id].ok}
          <div class="fehler"><b>Achtung, die Prüfung der Buchungen hat einen Fehler gefunden:</b> {ketten[aktiv.id].grund}</div>
        {/if}
        <section class="aufgaben">
          <h2>Was ist zu tun?</h2>
          {#if aktiv.daten.einlesen_offen}
            <div class="aufgabe">
              <span>⚠ <b>Einlesen nicht fertig:</b> Die Buchungen sind da, aber noch nicht alle Belege. Wähle das Archiv noch einmal, dann werden die fehlenden ergänzt.</span>
              <button class="knopf-2" onclick={() => (dialog = "einlesen")}>Fortsetzen</button>
            </div>
          {/if}
          {#if archiv?.faellig}
            <div class="aufgabe">
              <span>💾 <b>Archiv:</b> {archiv.text} – es schützt deine Bücher, falls du das Passwort vergisst.</span>
              <button class="knopf-2" onclick={() => (seite = "archiv")}>Archivieren</button>
            </div>
          {/if}
          {#if offenePunkte.length}
            {#each offenePunkte as punkt}
              <div class="aufgabe">
                <span>{punkt} fehlt noch</span>
                <button class="knopf-2" onclick={() => (seite = "einstellungen")}>Ergänzen</button>
              </div>
            {/each}
            <p class="leise klein">Diese Angaben brauchst du für Rechnungen und das Finanzamt. Du kannst sie jederzeit nachtragen.</p>
          {:else if !archiv?.faellig && !aktiv.daten.einlesen_offen}
            <p>✓ Alles erledigt.</p>
          {/if}
        </section>
        <section class="aufgaben zahlen">
          <h2>{jahr} bisher</h2>
          <div class="zahlenreihe">
            <div><small>Einnahmen</small><b>{euro(jahresSumme.einnahmen)}</b></div>
            <div><small>Ausgaben</small><b>{euro(jahresSumme.ausgaben)}</b></div>
            <div><small>Ergebnis</small><b>{euro(jahresSumme.ergebnis)}</b></div>
          </div>
          <button class="knopf-2" onclick={() => (seite = "buchungen")}>Zu den Buchungen ({jahresSumme.anzahl})</button>
        </section>
      {/if}
    </main>
  </div>

  {#if dialog === "neu"}
    <NeueBuchhaltung {aktiv} {appVersion} fertig={neuAngelegt} abbrechen={() => (dialog = null)} />
  {:else if dialog === "einlesen"}
    <ArchivEinlesen modus="dazu" {offen} {aktiv} {appVersion} {aendern} fertig={eingelesen} abbrechen={() => (dialog = null)} />
  {:else if dialog === "oeffnen"}
    <GesperrteOeffnen anzahl={gesperrt} fertig={geoeffnet} abbrechen={() => (dialog = null)} vergessen={() => (dialog = "vergessen")} />
  {:else if dialog === "vergessen"}
    <NeuAufsetzen modus="gesperrte" {gesperrteIds} anzahl={gesperrt} offeneNamen={offen.map((o) => o.daten.name)} fertig={gesperrteNeu} abbrechen={() => (dialog = null)} />
  {/if}
{/if}

<style>
  .mitte{min-height:100vh;display:grid;place-items:center;padding:20px}
  .karte{background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius-gross);padding:24px;width:100%;max-width:460px;box-shadow:var(--schatten-2)}
  h1{font-size:var(--fs-xl);margin:6px 0 14px}
  .logo{display:flex;align-items:center;gap:8px;font-weight:700}
  .logo small{display:block;font-weight:400;color:var(--n-muted);font-size:var(--fs-xs)}
  .marke{width:28px;height:28px;border-radius:7px;background:var(--marke-violett);color:#fff;display:grid;place-items:center}
  .rahmen{display:flex;min-height:100vh}
  .leiste{width:236px;flex:none;position:sticky;top:0;height:100vh;overflow-y:auto;background:#fff;border-right:1px solid var(--n-rand);padding:12px 10px;display:flex;flex-direction:column;gap:12px}
  .umschalter-box{position:relative}
  .umschalter{position:relative;display:block;width:100%;text-align:left;background:var(--marke-violett-tint);border:1px solid var(--n-rand);border-radius:var(--radius);padding:8px 26px 8px 10px;font:inherit;color:var(--n-text);cursor:pointer}
  .umschalter .art{display:block;font-size:var(--fs-xs);color:var(--marke-violett-dunkel);text-transform:uppercase;font-weight:600}
  .umschalter b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .umschalter small,.menue small{display:block;color:var(--n-muted);font-size:var(--fs-xs)}
  .pfeil{position:absolute;right:9px;top:50%;transform:translateY(-50%);color:var(--marke-violett-dunkel)}
  .menue{position:absolute;left:0;right:0;top:calc(100% + 4px);background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius);box-shadow:var(--schatten-2);padding:4px;z-index:5}
  .menue button{display:block;width:100%;text-align:left;background:none;border:0;border-radius:var(--radius);padding:8px 10px;font:inherit;color:var(--n-text);cursor:pointer}
  .menue button:hover{background:var(--n-flaeche-2)}
  .menue .plus{color:var(--marke-violett-dunkel);font-weight:600;border-top:1px solid var(--n-rand);border-radius:0 0 var(--radius) var(--radius)}
  nav{display:flex;flex-direction:column;gap:2px}
  nav span,nav button,.nav-knopf{display:block;text-align:left;padding:8px 10px;border-radius:var(--radius);color:var(--n-leise);background:none;border:0;font:inherit}
  nav button,.nav-knopf{color:var(--n-text-2);cursor:pointer}
  nav button:hover,.nav-knopf:hover{background:var(--n-flaeche-2)}
  nav button.an,.nav-knopf.an{background:var(--marke-violett-tint);color:var(--marke-violett-dunkel);font-weight:600}
  .unten{margin-top:auto;display:flex;flex-direction:column;gap:6px}
  .link-knopf{display:block;width:100%;margin-top:12px;background:none;border:0;font:inherit;font-size:var(--fs-sm);color:var(--marke-violett-dunkel);cursor:pointer;text-decoration:underline}
  .erfolg{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text);border-radius:var(--radius);padding:10px 12px;font-size:var(--fs-sm);margin-bottom:12px;line-height:1.45}
  .link-knopf.betont{font-weight:700;font-size:var(--fs-md, 1rem)}
  .archivstatus{display:block;width:100%;text-align:left;font:inherit;font-size:var(--fs-xs);line-height:1.4;border-radius:var(--radius);padding:8px;cursor:pointer;background:var(--n-flaeche-2);border:1px solid var(--n-rand);color:var(--n-text-2)}
  .archivstatus.faellig{background:var(--sig-warnung-bg);border-color:var(--sig-warnung-rand);color:var(--sig-warnung-text)}
  .archivstatus b{display:block}
  .sperr{background:none;border:1px solid var(--n-rand);border-radius:var(--radius);padding:8px;cursor:pointer;font:inherit;color:var(--n-text-2)}
  main{flex:1;padding:24px 28px;min-width:0}
  .aufgaben{background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius-gross);padding:16px 18px;max-width:680px}
  .aufgaben h2{font-size:var(--fs-lg);margin:0 0 10px}
  .aufgabe{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 0;border-bottom:1px solid var(--n-rand)}
  .aufgabe .knopf-2{padding:5px 12px}
  .klein{font-size:var(--fs-sm)}
  .zahlen{margin-top:14px}
  .zahlenreihe{display:flex;gap:24px;margin-bottom:12px}
  .zahlenreihe small{display:block;color:var(--n-muted);font-size:var(--fs-xs)}
  .zahlenreihe b{font-size:var(--fs-lg);font-variant-numeric:tabular-nums}
</style>
