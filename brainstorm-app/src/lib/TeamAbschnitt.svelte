<script>
  // Abschnitt „Team“ auf der Seite „Verbindungen“ (B7c). Vor dem Klick auf
  // „Verbinden“ geht nichts ins Netz, danach nur die Anmeldung (team.js).
  import { invoke } from "@tauri-apps/api/core";
  import Dialog from "../../../dispo-app/src/lib/Dialog.svelte";
  import { laeuft } from "./geteilt.js";
  import * as tm from "./team.js";
  import { kopplungVon } from "./dispoKopplung.js";
  import { nameAusDispo } from "./organisationen.js";

  // eingang: {vorschlag, fehler} aus dem Postfach (App.svelte sieht regelmäßig nach)
  // schutz: hat diese Organisation ein eigenes Passwort?
  // org, liste, nameUebernehmen: fürs Übernehmen des Namens aus Dispo (SeiteVerbindungen.svelte)
  // zeit: geht weiter, solange auf Dispo gewartet wird (SeiteVerbindungen.svelte)
  // versuch: {laeuft, fehler, …} – verbindet sich Brainstorm gerade von selbst? (App.svelte)
  let { org, liste, nameUebernehmen, daten, schutz, speichern, eingang = null, versuch = null, zeit: takt, nachsehen, teilen = false } = $props();

  let team = $derived(tm.teamVon(daten));
  let kopplung = $derived(kopplungVon(daten));
  let vorschlag = $derived(kopplung ? (eingang?.vorschlag ?? null) : null);
  let uhr = $state(new Date()); // wird bei jedem Klick gestellt, falls die Seite lange offen blieb
  let jetzt = $derived(takt > uhr ? takt : uhr);
  let stand = $derived(tm.vorschlagStand(daten, vorschlag, jetzt));
  let absage = $derived(tm.absage(stand));
  let ruht = $derived(tm.ruhendVon(daten));
  // Beim Koppeln schon zugestimmt, und es braucht gerade keine Antwort
  let zusage = $derived(tm.laeuftVonSelbst(daten, kopplung, vorschlag, jetzt) ? tm.zusageVon(daten, jetzt) : null);
  const teamName = (n) => (n ? `dem Team „${n}“` : "dem Team");
  let fenster = $state(null); // null | "trennen" | "loeschen" | {verbinden: Vorschlag, name: nameAusDispo(), beide so, wie sie angezeigt werden}
  let umbenennen = $state(true); // Häkchen im Fenster „Verbinden“
  let meldung = $state("");
  let fehler = $state("");
  let arbeitet = $state(false);

  const zeit = (d) => d.toLocaleString("de-DE", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  const tag = (d) => d?.toLocaleDateString("de-DE", { day: "numeric", month: "long", year: "numeric" }) ?? "";
  const fehlerText = (e) => e?.message ?? String(e);
  function auf(f) {
    meldung = fehler = "";
    fenster = f;
  }

  function fragen() {
    uhr = new Date();
    if (absage) meldung = fehler = ""; // gerade abgelaufen: Die Seite sagt es, ein Fenster hilft nicht
    else {
      umbenennen = true;
      auf({ verbinden: vorschlag, name: nameAusDispo(daten, liste, org.id) });
    }
  }

  async function pruefen() {
    meldung = fehler = "";
    arbeitet = true;
    try {
      meldung = await tm.pruefen({ daten, aufruf: invoke });
    } catch (e) {
      fehler = fehlerText(e);
    } finally {
      arbeitet = false;
    }
  }

  async function verbinden() {
    const id = org.id, neuerName = umbenennen && fenster.name.art === "uebernehmen" ? fenster.name.name : "";
    try {
      await tm.verbinden({ vorschlag: fenster.verbinden, kopplung, daten, aufruf: invoke, speichern, jetzt: new Date().toISOString() });
    } catch (e) {
      // Andere Fehler zeigt das Fenster selbst an und bleibt für einen neuen Versuch offen.
      if (!e?.grund) throw e;
      // Endgültig: Fenster zu, die Seite sagt, warum und wie es weitergeht.
      uhr = new Date();
      fenster = null;
      return;
    }
    // Erst jetzt umbenennen. Klappt es nicht, bleibt die Verbindung trotzdem bestehen.
    let nameFehler = "";
    if (neuerName) await nameUebernehmen(id, neuerName).catch((e) => (nameFehler = fehlerText(e)));
    fenster = null;
    nachsehen();
    await pruefen(); // zeigt gleich, ob der neue Ausweis wirklich gilt
    if (nameFehler) fehler = `${fehler} Brainstorm ist im Team, aber der Name aus Dispo wurde nicht übernommen: ${nameFehler}`.trim();
    else if (neuerName) meldung = `${meldung} Diese Organisation heißt jetzt „${neuerName}“.`.trim();
  }

  async function ablehnen() {
    meldung = fehler = "";
    try {
      await tm.ablehnen({ kopplung, daten, aufruf: invoke, speichern });
      meldung = `Der Vorschlag ist weggelegt.${daten.team_belegt ? "" : " In Dispo kannst du ihn jederzeit neu schicken."}`;
    } catch (e) {
      fehler = fehlerText(e);
    }
    nachsehen();
  }

  async function wiederVerbinden() {
    meldung = fehler = "";
    arbeitet = true;
    try {
      meldung = `Wieder verbunden. ${await tm.wiederVerbinden({ daten, aufruf: invoke, speichern })}`;
    } catch (e) {
      fehler = fehlerText(e);
    } finally {
      arbeitet = false;
    }
  }

  async function zusageWeg() {
    meldung = fehler = "";
    try {
      await tm.zusageZurueck({ vorschlag, kopplung, daten, aufruf: invoke, speichern });
      meldung = "Brainstorm verbindet sich nicht von selbst. Kommt noch ein Vorschlag aus Dispo, wirst du gefragt.";
    } catch (e) {
      fehler = fehlerText(e);
    }
    nachsehen();
  }

  async function trennen() {
    await speichern(tm.getrennt);
    fenster = null;
    meldung = "Getrennt. Brainstorm benutzt den Team-Server nicht mehr.";
  }

  async function loeschen() {
    await speichern(tm.ausweisGeloescht);
    fenster = null;
    meldung = "Der Ausweis ist auf diesem Computer gelöscht.";
  }
</script>

<section aria-labelledby="vb-team">
  <h2 id="vb-team">Team</h2>
  <p>Dispo 3000 kann Brainstorm in dasselbe Team holen. Brainstorm bekommt dafür einen eigenen Ausweis für den Team-Server. {teilen ? "Damit kannst du Projekte teilen, jedes nur, wenn du es ausdrücklich willst." : "Das ist die Vorbereitung fürs gemeinsame Arbeiten. Projekte teilen kannst du noch nicht, das kommt mit einem späteren Update."}</p>
  <p class="status"><b>{tm.statusText(daten)}</b></p>
  {#if team}
    {#if tm.ausweisHinweis(daten)}<p class="achtung">{tm.ausweisHinweis(daten)}</p>
    {:else}<p class="hinweis">Der Ausweis gilt 90 Tage. Brainstorm erneuert ihn rechtzeitig von selbst.</p>{/if}
  {/if}

  {#if team && daten.team_neu}
    <div class="frage neu">
      <p class="gross">Brainstorm ist jetzt mit {teamName(team.team_name)} verbunden</p>
      <p>Verbunden ist hier die Organisation <b>„{daten.name}“</b>. Dem hast du beim Koppeln zugestimmt. Geteilt ist dadurch noch nichts.</p>
      <div class="reihe">
        <button class="knopf" onclick={() => speichern(tm.neuGesehen)}>Verstanden</button>
        <button class="knopf-2" onclick={() => auf("trennen")}>Verbindung trennen …</button>
      </div>
    </div>
  {/if}

  {#if versuch?.laeuft}
    <p class="hinweis" role="status">Brainstorm wird mit dem Team verbunden …</p>
  {:else if vorschlag && stand !== "erledigt" && !zusage}
    <div class="frage" role={absage ? "alert" : undefined}>
      {#if absage}
        <p><b>Der Vorschlag für das Team „{vorschlag.team_name}“ {absage.titel}</b> {absage.text}{#if stand === "belegt"}{" "}{ruht ? "Klicke unten auf „Wieder verbinden“." : tm.SPERREN}{/if}</p>
        <button class="knopf-2" onclick={ablehnen}>Weglegen</button>
      {:else if stand === "unterbrochen"}
        <p><b>Die Anmeldung beim Team „{vorschlag.team_name}“ wurde unterbrochen.</b> Versuch es noch einmal. Klappt es weiterhin nicht, leg den Vorschlag weg und hol Brainstorm in Dispo neu ins Team.</p>
        <div class="reihe">
          <button class="knopf" onclick={fragen}>Noch einmal versuchen …</button>
          <button class="knopf-2" onclick={ablehnen}>Weglegen</button>
        </div>
      {:else}
        <p><b>Auch mit dem Team „{vorschlag.team_name}“ verbinden?</b> Der Vorschlag kommt aus Dispo und gilt bis {zeit(tm.ablaufZeit(vorschlag.ablauf))} Uhr. Bis du zustimmst, wird nichts gesendet.</p>
        <div class="reihe">
          <button class="knopf" onclick={fragen}>Verbinden …</button>
          <button class="knopf-2" onclick={ablehnen}>Nicht verbinden</button>
        </div>
      {/if}
    </div>
  {:else if zusage}
    <div class="frage" role="status">
      {#if vorschlag && stand === "abgelaufen"}
        <p><b>Der Code aus Dispo ist abgelaufen.</b> Dispo legt von selbst einen neuen hin, sobald es auf diesem Computer offen ist. Dann verbindet sich Brainstorm mit {teamName(zusage.team_name)}.</p>
      {:else if vorschlag && versuch?.fehler}
        <p><b>Die Verbindung mit {teamName(zusage.team_name)} hat noch nicht geklappt.</b> {versuch.fehler} Brainstorm versucht es jede Minute noch einmal.</p>
      {:else if vorschlag || (zusage.sofort && zusage.wartet === "kurz")}
        <p><b>Wird mit {teamName(zusage.team_name)} verbunden …</b> Dispo muss dafür auf diesem Computer offen sein.</p>
      {:else if zusage.sofort}
        <p><b>Von Dispo ist noch kein Vorschlag gekommen.</b> Öffne Dispo auf diesem Computer. Kommt danach immer noch nichts: {tm.DAZUHOLEN}</p>
      {:else}
        <p><b>Wartet auf Zustimmung in Dispo.</b> Zustimmen muss, wer das Team{zusage.team_name ? ` „${zusage.team_name}“` : ""} gegründet hat, in Dispo unter {tm.DISPO_ZUSTIMMEN}. Danach verbindet sich Brainstorm von selbst, sobald hier Dispo und Brainstorm offen sind. Das gilt bis {tag(zusage.bis)}.</p>
      {/if}
      <div class="reihe"><button class="knopf-2" onclick={zusageWeg}>Nicht von selbst verbinden</button></div>
    </div>
  {:else if !team && !ruht}
    <p class="hinweis">{daten.team_belegt ? tm.NOCH_GEFUEHRT : kopplung ? `${tm.DAZUHOLEN} Nach dem Klick kommt hier die Frage.` : "Kopple Brainstorm zuerst mit Dispo 3000 (oben)."}</p>
  {/if}
  {#if eingang?.fehler && kopplung}<div class="fehler" role="alert">Vorschlag aus Dispo: {eingang.fehler}</div>{/if}

  {#if team}
    <div class="reihe">
      <button class="knopf-2" disabled={arbeitet} onclick={pruefen}>{arbeitet ? "Wird geprüft …" : "Verbindung prüfen"}</button>
      <button class="knopf-2" onclick={() => auf("trennen")}>Verbindung trennen …</button>
    </div>
    {#if !schutz}<p class="hinweis">Diese Organisation hat kein Passwort. Wer an ihre Datei kommt, kann damit auch den Ausweis benutzen.</p>{/if}
  {/if}
  {#if ruht}
    <p>Der Ausweis liegt noch verschlüsselt auf diesem Computer, wird aber nicht benutzt. Mit ihm kommst du{#if tm.rueckwegBis(ruht)}{" "}bis zum {tag(tm.rueckwegBis(ruht))}{/if} selbst wieder ins Team. Du brauchst dafür Internet, aber keinen neuen Vorschlag aus Dispo.</p>
    <div class="reihe">
      <button class="knopf" disabled={arbeitet} onclick={wiederVerbinden}>{arbeitet ? "Wird verbunden …" : "Wieder verbinden"}</button>
      <button class="knopf-2" disabled={arbeitet} onclick={() => auf("loeschen")}>Ausweis löschen …</button>
    </div>
    <p class="hinweis">Wurde Brainstorm im Team inzwischen gesperrt, hilft der alte Ausweis nicht mehr. Dann muss Brainstorm neu ins Team. {tm.DAZUHOLEN}</p>
  {/if}
  <div aria-live="polite">{#if meldung}<p class="erfolg">{meldung}</p>{/if}</div>
  {#if fehler}<div class="fehler" role="alert">{fehler}</div>{/if}
</section>

{#if fenster?.verbinden}
  <Dialog titel="Auch mit dem Team verbinden?" knopf="Verbinden" speichern={verbinden} schliessen={() => (fenster = null)}>
    <p>Brainstorm meldet sich beim Team-Server an und bekommt einen eigenen Ausweis für das Team „{fenster.verbinden.team_name}“.</p>
    <p>Deine Projekte bleiben auf diesem Computer. {teilen ? "Geteilt wird ein Projekt erst, wenn du es ausdrücklich teilst." : "Teilen kannst du sie noch nicht."}</p>
    {#if fenster.name.art === "uebernehmen"}
      <label class="haken"><input type="checkbox" bind:checked={umbenennen} aria-describedby="vb-name-h" /> <span>Diese Organisation von „{daten.name}“ in „{fenster.name.name}“ umbenennen (Name aus Dispo)</span></label>
      <p class="hinweis" id="vb-name-h">Deine Projekte bleiben, wie sie sind. Der Name stammt vom Koppeln mit Dispo.</p>
    {:else if fenster.name.art === "vergeben"}
      <p class="hinweis">Beim Koppeln hieß die Planung in Dispo „{fenster.name.name}“. So heißt hier schon eine andere Organisation, darum bleibt es bei „{daten.name}“.</p>
    {/if}
    <p><b>Das wird gesendet</b> (an {fenster.verbinden.server}):</p>
    <ul>
      <li>der Einmal-Code aus Dispo</li>
      <li>der Name dieses Computers: „{fenster.verbinden.computer}“</li>
      <li>dass es um Brainstorm 3000 geht</li>
      <li>der öffentliche Teil eines neuen Schlüssels. Der geheime Teil bleibt hier.</li>
    </ul>
    <p><b>Nicht gesendet</b> werden deine Projekte, Bilder, Passwörter und die Namen deiner Leute.</p>
    {#if team}<p class="hinweis">Brainstorm ist schon mit dem Team „{team.team_name}“ verbunden. Der neue Ausweis ersetzt den bisherigen.</p>{/if}
    {#if !schutz}<p class="achtung"><b>Diese Organisation hat kein Passwort.</b> Der Ausweis ist dann nicht geschützt: Wer an diesen Computer oder eine Sicherungsdatei kommt, kann ihn benutzen. Besser legst du vorher links oben bei der Organisation ein Passwort fest.</p>{/if}
  </Dialog>
{:else if fenster === "trennen"}
  <Dialog titel="Verbindung zum Team trennen" knopf="Trennen" speichern={trennen} schliessen={() => (fenster = null)}>
    {#if daten.projekte.some(laeuft)}<p class="achtung">Geteilte Projekte werden dann nicht mehr abgeglichen. Beenden kannst du ihr Teilen nur, solange Brainstorm verbunden ist.</p>{/if}
    <p>Brainstorm benutzt den Team-Server dann nicht mehr. Deine Projekte und die Kopplung mit Dispo bleiben.</p>
    <p><b>Du kannst selbst zurück{#if tm.rueckwegBis(team)}, bis zum {tag(tm.rueckwegBis(team))}{/if}:</b> Klicke dann hier auf „Wieder verbinden“. Dafür bleibt der Ausweis verschlüsselt auf diesem Computer liegen, unbenutzt.</p>
    <p>Der Team-Server erfährt vom Trennen nichts. In Dispo steht deshalb weiter, dass Brainstorm im Team ist.</p>
  </Dialog>
{:else if fenster === "loeschen"}
  <Dialog titel="Ausweis fürs Team löschen" knopf="Ausweis löschen" speichern={loeschen} schliessen={() => (fenster = null)}>
    <p class="achtung"><b>Danach kommst du nicht mehr selbst ins Team zurück.</b> Der Team-Server führt Brainstorm auf diesem Computer weiter und gibt keinen zweiten Ausweis aus, bis der alte Eintrag gesperrt ist.</p>
    <p>{tm.SPERREN}</p>
    <p>Deine Projekte und die Kopplung mit Dispo bleiben.</p>
  </Dialog>
{/if}

<style>
  h2{font-size:var(--fs-md);margin:26px 0 10px}
  p{margin:0 0 12px;line-height:1.5}
  ul{margin:0 0 12px;padding-left:20px;line-height:1.5}
  .frage{border:1px solid var(--n-rand);border-radius:var(--radius);background:var(--marke-ziegel-tint);padding:12px 14px;margin:0 0 12px}
  .reihe{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 12px}
  .frage .reihe{margin:0}
  .neu{background:var(--sig-erfolg-bg)}
  .gross{font-size:var(--fs-lg);font-weight:700;margin:0 0 6px;overflow-wrap:anywhere}
  .achtung{background:var(--sig-warnung-bg);color:var(--sig-warnung-text);border-radius:var(--radius);padding:8px 10px}
  .erfolg{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text);border-radius:var(--radius);padding:8px 10px;font-size:var(--fs-sm);overflow-wrap:anywhere}
</style>
