<script>
  import * as tresor from "./lib/tresor.js";

  // Ablauf: laden -> einrichten (kein Tresor) | sperre (Tresor da) -> offen
  let phase = $state("laden");
  let fehler = $state("");
  let arbeitet = $state(false);
  let name = $state("");
  let pw = $state("");
  let pw2 = $state("");
  let buchhaltungen = $state([]);
  let aktiv = $state(null);

  tresor.status()
    .then((s) => (phase = s === "fehlt" ? "einrichten" : "sperre"))
    .catch((e) => { fehler = String(e); phase = "sperre"; });

  async function los(fn) {
    fehler = ""; arbeitet = true;
    try {
      buchhaltungen = await fn();
      aktiv = buchhaltungen[0] ?? null;
      pw = pw2 = "";
      phase = "offen";
    } catch (e) { fehler = String(e); } finally { arbeitet = false; }
  }
  function einrichten(e) {
    e.preventDefault();
    if (!name.trim()) return (fehler = "Bitte gib der Buchhaltung einen Namen.");
    if (pw !== pw2) return (fehler = "Die beiden Passwörter sind nicht gleich.");
    los(() => tresor.erstellen(pw, name));
  }
  function entsperren(e) { e.preventDefault(); los(() => tresor.entsperren(pw)); }
  async function sperren() { await tresor.sperren(); buchhaltungen = []; aktiv = null; phase = "sperre"; }

  const NAV = ["Übersicht", "Buchungen", "Bank", "Rechnungen", "Projekte & Förderungen", "Übergaben", "Umsatzsteuer", "Auswertungen", "KSK", "Archiv"];
</script>

{#if phase === "laden"}
  <div class="mitte">Einen Moment …</div>
{:else if phase !== "offen"}
  <div class="mitte">
    <form class="karte" onsubmit={phase === "einrichten" ? einrichten : entsperren}>
      <div class="logo"><span class="marke">P</span>Papierkram 3000</div>
      {#if phase === "einrichten"}
        <h1>Willkommen!</h1>
        <div class="hinweis">Deine Buchhaltung wird mit deinem Passwort verschlüsselt und bleibt auf diesem Computer. <b>Vergisst du das Passwort, kann sie niemand wiederherstellen.</b> Deine Sicherung ist später das Archiv (ohne Passwort lesbar).</div>
        <div class="feld"><label for="n">Name der Buchhaltung</label><input id="n" bind:value={name} placeholder="z. B. Meine Selbständigkeit" /></div>
        <div class="feld"><label for="p1">Passwort (mind. 8 Zeichen)</label><input id="p1" type="password" bind:value={pw} /></div>
        <div class="feld"><label for="p2">Passwort wiederholen</label><input id="p2" type="password" bind:value={pw2} /></div>
      {:else}
        <h1>Entsperren</h1>
        <div class="feld"><label for="p">Passwort</label><input id="p" type="password" bind:value={pw} /></div>
      {/if}
      {#if fehler}<div class="fehler">{fehler}</div>{/if}
      <button class="knopf" disabled={arbeitet}>{arbeitet ? "Bitte warten …" : phase === "einrichten" ? "Buchhaltung anlegen" : "Entsperren"}</button>
    </form>
  </div>
{:else}
  <div class="rahmen">
    <aside class="seite">
      <div class="logo"><span class="marke">P</span><div>Papierkram 3000<small>Buchhaltung</small></div></div>
      <div class="umschalter"><div class="art">Buchhaltung</div><b>{aktiv?.daten.name}</b></div>
      <nav>{#each NAV as n, i}<span class:an={i === 0}>{n}</span>{/each}</nav>
      <button class="sperr" onclick={sperren}>🔒 Sperren</button>
    </aside>
    <main><h1>Übersicht</h1><p class="leise">Hier entsteht in den nächsten Etappen deine Buchhaltung. (Etappe P0: Grundgerüst)</p></main>
  </div>
{/if}

<style>
  .mitte{min-height:100vh;display:grid;place-items:center;padding:20px}
  .karte{background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius-gross);padding:24px;width:100%;max-width:420px;box-shadow:var(--schatten-2)}
  h1{font-size:var(--fs-xl);margin:6px 0 14px}
  .logo{display:flex;align-items:center;gap:8px;font-weight:700}
  .logo small{display:block;font-weight:400;color:var(--n-muted);font-size:var(--fs-xs)}
  .marke{width:28px;height:28px;border-radius:7px;background:var(--marke-violett);color:#fff;display:grid;place-items:center}
  .rahmen{display:flex;min-height:100vh}
  .seite{width:236px;background:#fff;border-right:1px solid var(--n-rand);padding:12px 10px;display:flex;flex-direction:column;gap:12px}
  .umschalter{background:var(--marke-violett-tint);border:1px solid var(--n-rand);border-radius:var(--radius);padding:8px 10px}
  .umschalter .art{font-size:var(--fs-xs);color:var(--marke-violett-dunkel);text-transform:uppercase;font-weight:600}
  nav{display:flex;flex-direction:column;gap:2px}
  nav span{padding:8px 10px;border-radius:var(--radius);color:var(--n-leise)}
  nav span.an{background:var(--marke-violett-tint);color:var(--marke-violett-dunkel);font-weight:600}
  .sperr{margin-top:auto;background:none;border:1px solid var(--n-rand);border-radius:var(--radius);padding:8px;cursor:pointer;font:inherit;color:var(--n-text-2)}
  main{flex:1;padding:24px 28px}
  .leise{color:var(--n-muted)}
</style>
