<script>
  import { onMount } from "svelte";
  import { fragen } from "$lib/frage.js";
  import { ANTRAG_STATUS, statusLabel, statusFarbe } from "$lib/status";
  import { PROGRAMM_NAME, NOCH_GEFUEHRT, SPERREN, rueckwegBis } from "$lib/teamKonto.js";

  // Team-Synchronisation (Phase 2):
  //  - Mein Gerät: Zugangs-Paket laden / Verbindung testen.
  //  - Abgleich: fortlaufende Synchronisation starten/stoppen + Team-Übersicht.
  //  - Verwaltung: Team-CA und Zugangs-Pakete direkt in der App erzeugen
  //    (für die einrichtende Person). Der CA-Schlüssel bleibt verschlüsselt
  //    im Tresor und wird nie angezeigt.
  let {
    sync,
    laden,
    testen,
    // „Verbindung trennen“ lässt den Ausweis ruhen (Prop `ruht`); mit ihm kommt
    // man selbst zurück. Erst „Ausweis löschen“ wirft ihn weg ($lib/teamKonto.js).
    trennen,
    wiederVerbinden,
    ausweisLoeschen,
    ruht = null,
    belegt = false, // Server führt hier noch einen Ausweis, den es nicht mehr gibt
    kontoPruefen, // „Gleiches Konto ✓“ (nur nach einer Verbindung über Dispo)
    einladungAnnehmen,
    mitgliedEinladen,
    mitgliederHolen,
    mitgliedStatusSetzen,
    teamErstellen,
    standardEnrollUrl = "",
    standardSyncAdresse = "",
    starten,
    stoppen,
    pruefen,
    syncLaeuft = false,
    syncVerbunden = false,
    // Der Server wird gerade nur kurz aktualisiert (kein Fehler).
    syncWartung = false,
    syncMeldung = null,
    zuletztGeprueft = null,
    protokoll = [],
    trockenlaufBauen,
    trockenlaufSenden,
    teamBoard,
    letzterAbgleich,
    meineProjektIds = [],
    foerderungLabel,
    // false bei „Nur auf Knopfdruck" (Datenschutz-Wahl): dann beim Öffnen
    // NICHT von selbst den Server anfragen – erst über „Verbindung testen".
    automatisch = true,
  } = $props();

  let beschaeftigt = $state(false);
  /** @type {{ ok: boolean, fehler?: string | null, wartung?: boolean } | null} */
  let status = $state(null);
  let pruefe = $state(false);
  let pruefenOffen = $state(false);
  let vorschau = $state(null);          // Array der Sende-Körper (Trockenlauf)
  let mitschnittUrl = $state("http://127.0.0.1:8099");
  let mitschnittStatus = $state(null);

  function vorschauAnzeigen() {
    vorschau = trockenlaufBauen();
  }
  async function mitschnittSenden() {
    beschaeftigt = true;
    mitschnittStatus = null;
    try {
      mitschnittStatus = await trockenlaufSenden(mitschnittUrl.trim());
    } finally {
      beschaeftigt = false;
    }
  }

  // Beim Öffnen des Tabs einmal die Verbindung prüfen, damit der
  // Start-Knopf den richtigen Zustand zeigt (aktiv nur, wenn erreichbar).
  onMount(() => {
    if (automatisch && sync && !syncLaeuft) verbindungPruefen();
  });

  async function verbindungPruefen() {
    pruefe = true;
    try {
      await pruefen(true); // true = nicht angeklickt (Verbindungsprotokoll)
    } finally {
      pruefe = false;
    }
  }

  function zeitText(iso) {
    if (!iso) return "noch nie";
    const d = new Date(iso);
    if (isNaN(d)) return iso;
    return d.toLocaleString("de-CH", {
      day: "2-digit", month: "2-digit", year: "numeric",
      hour: "2-digit", minute: "2-digit",
    });
  }

  function istMeines(projektId) {
    return meineProjektIds.includes(projektId);
  }

  async function paketWaehlen() {
    if (!(await ersetzenErlaubt())) return;
    beschaeftigt = true;
    status = null;
    try {
      const info = await laden();
      if (info) status = await testen();
    } finally {
      beschaeftigt = false;
    }
  }
  async function verbindungTesten() {
    beschaeftigt = true;
    status = null;
    teamMeldung = teamFehler = "";
    try {
      status = await testen();
      if (status?.ok && sync?.kontoKennung) {
        try {
          teamMeldung = (await kontoPruefen()).text;
        } catch (e) {
          teamFehler = String(/** @type {any} */ (e)?.message ?? e);
        }
      }
    } finally {
      beschaeftigt = false;
    }
  }
  /** @param {Date | null | undefined} d */
  const tag = (d) => d?.toLocaleDateString("de-DE", { day: "numeric", month: "long", year: "numeric" }) ?? "";
  let teamMeldung = $state("");
  let teamFehler = $state("");
  /** Klick auf einen der Team-Knöpfe: Ergebnis oder Fehler als Satz zeigen. */
  /** @param {() => Promise<any>} tun */
  async function teamKlick(tun) {
    teamMeldung = teamFehler = "";
    status = null;
    beschaeftigt = true;
    try {
      teamMeldung = (await tun()) ?? "";
    } catch (e) {
      teamFehler = String(/** @type {any} */ (e)?.message ?? e);
    } finally {
      beschaeftigt = false;
    }
  }
  async function trennenKlick() {
    const bis = tag(rueckwegBis(sync));
    if (!(await fragen(
      "Verbindung zum Team trennen? Antrag 3000 benutzt den Team-Server dann nicht mehr. Deine Projekte bleiben.\n\n" +
      `Du kannst selbst zurück${bis ? `, bis zum ${bis}` : ""}: Klicke dann hier auf „Wieder verbinden“. ` +
      "Dafür bleibt der Ausweis verschlüsselt auf diesem Computer liegen, unbenutzt.",
      "Trennen",
    ))) return;
    teamKlick(async () => {
      await trennen();
      return "Getrennt. Antrag 3000 benutzt den Team-Server nicht mehr.";
    });
  }
  async function loeschenKlick() {
    if (!(await fragen(
      "Ausweis fürs Team löschen? Danach kommst du nicht mehr selbst ins Team zurück. " +
      (ruht?.vorschlag
        ? `Der Team-Server führt Antrag 3000 auf diesem Computer weiter und gibt keinen zweiten Ausweis aus, bis der alte Eintrag gesperrt ist. ${SPERREN}`
        : "Du brauchst dann eine neue Einladung oder dein Zugangs-Paket."),
      "Löschen",
    ))) return;
    teamKlick(async () => {
      await ausweisLoeschen();
      return "Der Ausweis ist auf diesem Computer gelöscht.";
    });
  }
  // Ein neuer Zugang ersetzt den getrennten – das nie ohne Rückfrage.
  const ersetzenErlaubt = async () =>
    !ruht || (await fragen("Hier liegt noch ein getrennter Ausweis. Er wird gelöscht, sobald die neue Verbindung steht. Weitermachen?", "Weiter"));

  // Gehostetes Modell: eigenes Team erstellen (ohne Konto/E-Mail).
  let teamErstellenOffen = $state(false);
  // Adressen eingebacken vorbelegt (gehostetes Modell); nur unter „Erweitert"
  // sichtbar/aenderbar (Self-Hosting).
  let teamDienstUrl = $state(standardEnrollUrl);
  let teamSyncAdresse = $state(standardSyncAdresse);
  let teamSelfHostOffen = $state(false);
  let einladenSelfHostOffen = $state(false);
  let teamName = $state("");
  let teamGeraetName = $state("");
  let gruendungsCode = $state(""); // vom Betreiber des Servers, nirgends gespeichert
  let gruendenFehler = $state("");
  async function teamErstellenKlick() {
    if (!teamGeraetName.trim() || !teamDienstUrl.trim() || !teamSyncAdresse.trim() || !(await ersetzenErlaubt())) return;
    beschaeftigt = true;
    status = null;
    teamMeldung = teamFehler = "";
    gruendenFehler = "";
    try {
      const info = await teamErstellen(
        teamDienstUrl.trim(),
        teamSyncAdresse.trim(),
        "",
        teamName.trim(),
        teamGeraetName.trim(),
        gruendungsCode.trim(),
      );
      gruendungsCode = "";
      if (info) status = await testen();
    } catch (e) {
      gruendenFehler = String(/** @type {any} */ (e)?.message ?? e);
    } finally {
      beschaeftigt = false;
    }
  }

  // Gehostetes Modell (4b): Einladung annehmen / Mitglied einladen.
  let annehmenName = $state("");
  let einladenOffen = $state(false);
  let einladenName = $state("");
  let enrollUrl = $state(standardEnrollUrl);

  async function einladungAnnehmenKlick() {
    if (!annehmenName.trim() || !(await ersetzenErlaubt())) return;
    beschaeftigt = true;
    status = null;
    teamMeldung = teamFehler = "";
    try {
      const info = await einladungAnnehmen(annehmenName.trim());
      if (info) {
        annehmenName = "";
        status = await testen();
      }
    } finally {
      beschaeftigt = false;
    }
  }
  async function mitgliedEinladenKlick() {
    beschaeftigt = true;
    try {
      await mitgliedEinladen(enrollUrl.trim(), einladenName.trim());
      einladenName = "";
      if (mitgliederOffen) mitglieder = await mitgliederHolen();
    } finally {
      beschaeftigt = false;
    }
  }

  // Mitglieder verwalten (Eigentümer): Geräte auflisten + sperren/entsperren.
  let mitgliederOffen = $state(false);
  let mitglieder = $state(null);
  let mitgliederLaedt = $state(false);
  async function mitgliederUmschalten() {
    mitgliederOffen = !mitgliederOffen;
    if (mitgliederOffen && mitglieder === null) await mitgliederLaden();
  }
  async function mitgliederLaden() {
    mitgliederLaedt = true;
    try {
      mitglieder = await mitgliederHolen();
    } finally {
      mitgliederLaedt = false;
    }
  }
  async function geraetSperreUmschalten(m) {
    const neu = m.status === "gesperrt" ? "aktiv" : "gesperrt";
    const programm = PROGRAMM_NAME[m.app];
    if (neu === "gesperrt" && !(await fragen(`${programm ? `${programm} auf` : "Gerät"} „${m.bezeichnung}“ sperren? Es kann dann nicht mehr synchronisieren.`, "Sperren"))) return;
    beschaeftigt = true;
    try {
      const ok = await mitgliedStatusSetzen(m.id, neu);
      if (ok) await mitgliederLaden();
    } finally {
      beschaeftigt = false;
    }
  }

</script>

<div class="bereich">
  <h2>Team-Synchronisation</h2>
  <p class="untertitel">
    Teilt nur <strong>unkritische</strong> Daten (Förder-Status, Antragslisten,
    Fristen) mit deinem Team über deine eigene NAS. Sensible Daten bleiben
    verschlüsselt auf diesem Gerät.
  </p>

  <h3 class="abschnitt">Mein Gerät</h3>
  {#if ruht}
    <div class="karte ruht">
      <p>
        <strong>Vom Team{ruht.teamName ? ` „${ruht.teamName}“` : ""} getrennt.</strong>
        Der Ausweis liegt noch verschlüsselt auf diesem Computer, wird aber nicht benutzt. Mit ihm
        kommst du{rueckwegBis(ruht) ? ` bis zum ${tag(rueckwegBis(ruht))}` : ""} selbst wieder ins Team,
        außer dieser Computer wurde dort inzwischen gesperrt.
      </p>
      <div class="knoepfe">
        <button class="primaer" disabled={beschaeftigt} onclick={() => teamKlick(async () => `Wieder verbunden. ${await wiederVerbinden()}`)}>
          {beschaeftigt ? "Wird verbunden …" : "Wieder verbinden"}
        </button>
        <button class="leise" disabled={beschaeftigt} onclick={loeschenKlick}>Ausweis löschen …</button>
      </div>
    </div>
  {:else if belegt}
    <p class="hinweis-box">{NOCH_GEFUEHRT}</p>
  {/if}
  <div aria-live="polite">{#if teamMeldung}<p class="ok">{teamMeldung}</p>{/if}</div>
  {#if teamFehler}<p class="fehler team-fehler" role="alert">⚠ {teamFehler}</p>{/if}
  {#if !sync}
    <div class="karte leer">
      <div class="block block-erste">
        <span class="block-titel">Mit einer Einladung verbinden</span>
        <p class="dezent">
          Du hast eine <strong>Einladung</strong> (Datei
          <code>.a3keinladung</code>) bekommen? Gib diesem Gerät einen Namen und
          verbinde dich. Dein Geräteschlüssel entsteht dabei nur auf diesem
          Gerät und verlässt es nie.
        </p>
        <div class="reihe">
          <input
            type="text"
            placeholder="Name dieses Geräts, z. B. Laptop-Anna"
            aria-label="Name dieses Geräts"
            bind:value={annehmenName}
            onkeydown={(e) => { if (e.key === 'Enter' && annehmenName.trim()) einladungAnnehmenKlick(); }}
          />
          <button class="primaer" disabled={!annehmenName.trim() || beschaeftigt} onclick={einladungAnnehmenKlick}>
            {beschaeftigt ? "Verbindet …" : "Einladung annehmen …"}
          </button>
        </div>
      </div>
      <div class="block">
        <span class="block-titel">Oder: Zugangs-Paket</span>
        <p class="dezent">
          Von einer Verwalter:in ein <strong>Zugangs-Paket</strong> (Datei
          <code>.a3kpaket</code>) erhalten? Lade es hier.
        </p>
        <button class="zweit" disabled={beschaeftigt} onclick={paketWaehlen}>
          {beschaeftigt ? "Wird geladen …" : "📥 Zugangs-Paket wählen …"}
        </button>
      </div>
      <div class="block">
        <button class="verwaltung-toggle klein-toggle" onclick={() => (teamErstellenOffen = !teamErstellenOffen)}>
          {teamErstellenOffen ? "▾" : "▸"} Oder: eigenes Team erstellen
          <span class="dezent">(gehostet, ohne Konto)</span>
        </button>
        {#if teamErstellenOffen}
          <p class="dezent">
            Legt ein <strong>neues Team</strong> auf dem Dienst an; dieses Gerät
            wird Eigentümer. Der Schlüssel entsteht lokal. Kein Konto/keine
            E-Mail nötig – die Wiederherstellung per E-Mail kommt später.
            Benutzt du auch Dispo 3000? Dann gründe das Team dort und hol
            Antrag 3000 von Dispo aus dazu.
          </p>
          <button class="verwaltung-toggle klein-toggle" onclick={() => (teamSelfHostOffen = !teamSelfHostOffen)}>
            {teamSelfHostOffen ? "▾" : "▸"} Erweitert (Self-Hosting)
          </button>
          {#if teamSelfHostOffen}
            <p class="dezent klein">
              Server-Adressen sind eingebacken (Antrag 3000). Nur ändern, wenn du
              einen <strong>eigenen Server</strong> betreibst.
            </p>
            <label for="team-dienst">Dienst-Adresse (öffentlich)</label>
            <input id="team-dienst" type="text" placeholder="https://sync.antrag3000.de" bind:value={teamDienstUrl} />
            <label for="team-sync">Sync-Adresse (mTLS)</label>
            <input id="team-sync" type="text" placeholder="team.antrag3000.de:8443" bind:value={teamSyncAdresse} />
          {/if}
          <label for="team-name">Team-Name</label>
          <input id="team-name" type="text" placeholder="z. B. Atelier-Kollektiv" bind:value={teamName} />
          <label for="team-geraet">Name dieses Geräts</label>
          <input id="team-geraet" type="text" placeholder="z. B. Laptop-Anna" bind:value={teamGeraetName} />
          <label for="team-gcode">Gründungs-Code (falls du einen hast)</label>
          <input id="team-gcode" type="text" bind:value={gruendungsCode} autocomplete="off" spellcheck="false" aria-describedby="team-gcode-h" />
          <p class="dezent" id="team-gcode-h">
            Den Code bekommst du vom Betreiber des Team-Servers. Er gilt für ein einziges neues Team.
          </p>
          {#if gruendenFehler}<p class="fehler team-fehler" role="alert">⚠ {gruendenFehler}</p>{/if}
          <button
            class="primaer team-erstell-knopf"
            disabled={beschaeftigt || !teamGeraetName.trim() || !teamDienstUrl.trim() || !teamSyncAdresse.trim()}
            onclick={teamErstellenKlick}
          >
            {beschaeftigt ? "Erstellt …" : "Team erstellen"}
          </button>
        {/if}
      </div>
    </div>
  {:else}
    <div class="karte">
      <div class="zeile"><span class="etikett">Gerät</span><span class="wert">{sync.geraetName}</span></div>
      {#if sync.teamName}<div class="zeile"><span class="etikett">Team</span><span class="wert">{sync.teamName}</span></div>{/if}
      <div class="zeile">
        <span class="etikett">Team-Adresse</span>
        <span class="wert pfad">{sync.adresse}</span>
      </div>
      {#if status}
        {#if status.ok || (status.wartung && syncVerbunden)}
          <p class="ok">✓ Verbunden – der Team-Server ist erreichbar.</p>
        {:else if status.wartung}
          <p class="dezent" role="status">{status.fehler}</p>
        {:else}
          <p class="fehler">⚠ {status.fehler ?? "Der Team-Server ist nicht erreichbar."}</p>
        {/if}
      {/if}
      <div class="knoepfe">
        <button class="primaer" disabled={beschaeftigt} onclick={verbindungTesten}>
          {beschaeftigt ? "Prüft …" : "Verbindung testen"}
        </button>
        <button class="leise" disabled={beschaeftigt} onclick={trennenKlick}>Verbindung trennen …</button>
      </div>
    </div>
  {/if}

  {#if sync}
    <h3 class="abschnitt zwischen">Team-Übersicht</h3>
    <div class="karte">
      <div class="sync-steuer">
        {#if !syncLaeuft}
          <button class="primaer" disabled={!syncVerbunden || pruefe} onclick={() => starten()}>
            ▶ Synchronisieren starten
          </button>
        {:else}
          <button class="stop" onclick={() => stoppen()}>■ Synchronisieren stoppen</button>
        {/if}
        <span class="licht {syncLaeuft ? (syncVerbunden ? 'an' : 'warn') : 'aus'}"></span>
        <span class="dezent zustand">
          {#if syncLaeuft}
            {syncVerbunden ? "Live – synchronisiert fortlaufend" : syncWartung ? "Kurze Wartung – versuche weiter …" : "Verbindung unterbrochen – versuche weiter …"}
          {:else if pruefe}
            Prüfe Verbindung …
          {:else if syncWartung}
            Kurze Wartung – der Server wird gerade aktualisiert.
          {:else if !syncVerbunden}
            Verbindung steht noch nicht – oben „Verbindung testen“.
          {:else}
            Bereit zum Start.
          {/if}
        </span>
      </div>

      {#if syncMeldung}
        <p class="klein meldung {syncMeldung.art === 'ok' ? 'ok' : syncMeldung.art === 'warn' ? 'fehler' : 'dezent'}">
          {syncMeldung.text}
        </p>
      {/if}
      <p class="dezent klein takt">
        Letzte Änderung übernommen: {zeitText(letzterAbgleich)}{#if zuletztGeprueft} · zuletzt geprüft: {zeitText(zuletztGeprueft)}{/if}
      </p>

      {#if !teamBoard || teamBoard.length === 0}
        <p class="dezent leer-hinweis">
          Noch keine Team-Projekte. Sobald die Synchronisation läuft, werden
          deine Projekte hochgeladen und die der anderen hier angezeigt.
        </p>
      {:else}
        <p class="hinweis-box">
          Schreibgeschützte Sicht. Hier erscheinen <strong>nur unkritische</strong>
          Felder (Projektname, Förder-Status, Fristen, Förderer-Kontakt) – keine
          Stammdaten, Budgets oder Projektbeschriebe.
        </p>
        <ul class="board">
          {#each teamBoard as eintrag (eintrag.projekt_id)}
            <li class="board-projekt">
              <div class="bp-kopf">
                <span class="bp-name">{eintrag.inhalt?.name || "Ohne Namen"}</span>
                {#if istMeines(eintrag.projekt_id)}
                  <span class="badge eigen">dieses Team-Gerät</span>
                {/if}
                <span class="bp-zeit">{zeitText(eintrag.geaendert_am)}</span>
              </div>
              {#if (eintrag.inhalt?.eintraege ?? []).length === 0}
                <p class="dezent klein nichts">keine gemerkten Förderungen</p>
              {:else}
                <ul class="foerderliste">
                  {#each eintrag.inhalt.eintraege as f}
                    <li class="foerd">
                      <span class="foerd-name">{foerderungLabel(f)}</span>
                      <span class="chip {statusFarbe(ANTRAG_STATUS, f.status)}">
                        {statusLabel(ANTRAG_STATUS, f.status, f.statusFrei)}
                      </span>
                    </li>
                  {/each}
                </ul>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
    </div>

    <button class="verwaltung-toggle" onclick={() => (einladenOffen = !einladenOffen)}>
      {einladenOffen ? "▾" : "▸"} Mitglied einladen
      <span class="dezent">(weiteres Gerät verbinden)</span>
    </button>

    {#if einladenOffen}
      <div class="karte verwaltung">
        <p>
          Erstellt eine <strong>Einladung</strong> (Datei
          <code>.a3keinladung</code>) für ein weiteres Gerät. Sie ist nur
          <strong>einmal</strong> nutzbar – gib sie offline weiter (der Code
          darin ist wie ein Schlüssel). Nur der Team-Eigentümer kann einladen.
        </p>
        <button class="verwaltung-toggle klein-toggle" onclick={() => (einladenSelfHostOffen = !einladenSelfHostOffen)}>
          {einladenSelfHostOffen ? "▾" : "▸"} Erweitert (Self-Hosting)
        </button>
        {#if einladenSelfHostOffen}
          <p class="dezent klein">
            Adresse eingebacken (Antrag 3000). Nur bei eigenem Server ändern.
          </p>
          <label for="enroll-url">Öffentliche Verbindungs-Adresse</label>
          <input id="enroll-url" type="text" placeholder="https://sync.antrag3000.de" bind:value={enrollUrl} />
        {/if}
        <div class="block">
          <span class="block-titel">Neues Gerät</span>
          <p class="dezent">Optionaler Name, damit du die Einladung zuordnen kannst.</p>
          <div class="reihe">
            <input type="text" placeholder="z. B. Tablet-Ben" aria-label="Name des neuen Geräts" bind:value={einladenName} />
            <button class="zweit" disabled={!enrollUrl.trim() || beschaeftigt} onclick={mitgliedEinladenKlick}>
              {beschaeftigt ? "Erstellt …" : "Einladung erstellen …"}
            </button>
          </div>
        </div>
      </div>
    {/if}

    <button class="verwaltung-toggle" onclick={mitgliederUmschalten}>
      {mitgliederOffen ? "▾" : "▸"} Mitglieder verwalten
      <span class="dezent">(Geräte im Team sperren)</span>
    </button>

    {#if mitgliederOffen}
      <div class="karte verwaltung">
        {#if mitgliederLaedt && mitglieder === null}
          <p class="dezent">Lädt …</p>
        {:else if !mitglieder}
          <p class="fehler">Konnte nicht geladen werden. Nur der Team-Eigentümer sieht die Mitglieder.</p>
          <button class="zweit" disabled={beschaeftigt} onclick={mitgliederLaden}>Erneut versuchen</button>
        {:else if mitglieder.length === 0}
          <p class="dezent">Noch keine Geräte.</p>
        {:else}
          <ul class="mitglieder">
            {#each mitglieder as m (m.id)}
              <li class="mitglied">
                <div class="m-info">
                  <span class="m-name">{m.bezeichnung}</span>
                  {#if PROGRAMM_NAME[m.app]}<span class="badge selbst">{PROGRAMM_NAME[m.app]}</span>{/if}
                  {#if m.ist_eigentuemer}<span class="badge eigen">Eigentümer</span>{/if}
                  {#if m.dieses_geraet}<span class="badge selbst">dieses Gerät</span>{/if}
                  <span class="chip {m.status === 'gesperrt' ? 'rot' : 'gruen'}">
                    {m.status === "gesperrt" ? "gesperrt" : "aktiv"}
                  </span>
                </div>
                <div class="m-zeile2">
                  <span class="dezent klein">zuletzt gesehen: {zeitText(m.zuletzt_gesehen)}</span>
                  {#if !m.dieses_geraet}
                    <button
                      class={m.status === "gesperrt" ? "zweit" : "leise sperren"}
                      disabled={beschaeftigt}
                      onclick={() => geraetSperreUmschalten(m)}
                    >
                      {m.status === "gesperrt" ? "Entsperren" : "Sperren"}
                    </button>
                  {/if}
                </div>
              </li>
            {/each}
          </ul>
        {/if}
      </div>
    {/if}

    <button class="verwaltung-toggle" onclick={() => (pruefenOffen = !pruefenOffen)}>
      {pruefenOffen ? "▾" : "▸"} Prüfen &amp; Protokoll
      <span class="dezent">(was verlässt das Gerät?)</span>
    </button>

    {#if pruefenOffen}
      <div class="karte verwaltung">
        <p>
          Hier kannst du <strong>selbst nachprüfen</strong>, welche Felder die
          App ins Netz geben würde. Sensible Daten (Stammdaten, IBAN, Steuer,
          Budget, Kostenplan, Projekttexte, Projektbeschriebe) sind baulich
          ausgeschlossen.
        </p>

        <div class="block">
          <span class="block-titel">Sende-Vorschau (Trockenlauf)</span>
          <p class="dezent">Zeigt die exakten Daten – ohne etwas zu senden.</p>
          <button class="zweit" onclick={vorschauAnzeigen}>Sende-Vorschau anzeigen</button>
          {#if vorschau}
            {#if vorschau.length === 0}
              <p class="dezent klein nichts">Keine Projekte – es würde nichts gesendet.</p>
            {:else}
              {#each vorschau as koerper}
                <pre class="payload">{koerper}</pre>
              {/each}
            {/if}
          {/if}
        </div>

        <div class="block">
          <span class="block-titel">Unabhängiger Mitschnitt</span>
          <p class="dezent">
            Starte im Projektordner <code>node tools/echo-server.mjs</code> und
            sende die Daten an diesen lokalen Server – im Terminal siehst du
            jedes Byte, das die App schicken würde (ohne NAS).
          </p>
          <div class="reihe">
            <input type="text" bind:value={mitschnittUrl} aria-label="Adresse des Mitschnitt-Servers" />
            <button class="zweit" disabled={beschaeftigt} onclick={mitschnittSenden}>
              {beschaeftigt ? "Sendet …" : "An lokalen Mitschnitt senden"}
            </button>
          </div>
          {#if mitschnittStatus}
            {#if mitschnittStatus.ok}
              <p class="ok klein">✓ {mitschnittStatus.n} Sende-Körper an den Mitschnitt geschickt – prüfe das Terminal.</p>
            {:else}
              <p class="fehler klein">⚠ {mitschnittStatus.fehler} (Läuft der Mitschnitt-Server?)</p>
            {/if}
          {/if}
        </div>

        <div class="block">
          <span class="block-titel">Sync-Protokoll</span>
          <p class="dezent">Was bei der laufenden Synchronisation tatsächlich gesendet/gelöscht wurde.</p>
          {#if protokoll.length === 0}
            <p class="dezent klein nichts">Noch nichts gesendet.</p>
          {:else}
            <ul class="protokoll">
              {#each protokoll as e}
                <li class="prot">
                  <span class="prot-zeit">{zeitText(e.zeit)}</span>
                  <span class="prot-text">
                    {#if e.trockenlauf}Trockenlauf → {e.ziel}{/if}
                    {#each e.zeilen as z}
                      <span class="prot-zeile">{z.aktion}: {z.projektId}{#if z.bytes} ({z.bytes} B){/if}</span>
                    {/each}
                  </span>
                </li>
              {/each}
            </ul>
          {/if}
        </div>
      </div>
    {/if}
  {/if}

</div>

<style>
  .bereich {
    max-width: 680px;
    margin: 0 auto;
    padding: 32px 24px 64px;
  }
  h2 {
    margin: 0 0 4px;
    font-size: 1.35rem;
    font-weight: 600;
  }
  .untertitel {
    margin: 0 0 20px;
    color: var(--text-muted);
    font-size: 0.92rem;
    line-height: 1.55;
    max-width: 560px;
  }
  .abschnitt {
    margin: 0 0 10px;
    font-size: 1.02rem;
    font-weight: 600;
  }
  .karte {
    background: var(--weiss);
    border-radius: 12px;
    box-shadow: 0 1px 3px var(--schatten-sm);
    padding: 22px;
  }
  .karte.ruht {
    margin-bottom: 16px;
  }
  .karte.ruht p {
    margin: 0;
    font-size: 0.92rem;
    line-height: 1.55;
    color: var(--text-2);
  }
  /* „.fehler“ davor, sonst gewinnt die Farbe von .karte.leer p. */
  .karte.leer p.fehler,
  .fehler.team-fehler {
    margin: 8px 0 12px;
    color: var(--gefahr-text);
  }
  .karte.leer p {
    margin: 0 0 16px;
    font-size: 0.92rem;
    line-height: 1.55;
    color: var(--text-2);
  }
  code {
    background: var(--flaeche-2b);
    border-radius: 4px;
    padding: 1px 5px;
    font-size: 0.85rem;
  }
  .zeile {
    display: flex;
    gap: 14px;
    padding: 8px 0;
    border-bottom: 1px solid var(--flaeche-2b);
    font-size: 0.95rem;
  }
  .etikett {
    flex: 0 0 130px;
    color: var(--text-muted);
    font-weight: 600;
  }
  .wert {
    color: var(--text);
  }
  .pfad {
    font-family: "Consolas", "Courier New", monospace;
    font-size: 0.88rem;
  }
  .ok {
    margin: 0 0 4px;
    color: var(--erfolg-text);
    font-weight: 600;
  }
  .fehler {
    margin: 14px 0 0;
    color: var(--gefahr-text);
    font-weight: 600;
  }
  .knoepfe {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-top: 18px;
  }

  .zwischen {
    margin-top: 28px;
  }
  .sync-steuer {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
  }
  .licht {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    flex: 0 0 auto;
  }
  .licht.aus { background: var(--grau-3); }
  .licht.an {
    background: var(--erfolg-2);
    box-shadow: 0 0 0 4px var(--erfolg-glow);
  }
  .licht.warn {
    background: var(--warnung-2);
    box-shadow: 0 0 0 4px var(--warnung-glow);
  }
  .zustand {
    font-size: 0.88rem;
  }
  .stop {
    padding: 10px 18px;
    font-size: 0.93rem;
    font-weight: 600;
    font-family: inherit;
    color: var(--auf-farbe);
    background: var(--gefahr-2);
    border: none;
    border-radius: 8px;
    cursor: pointer;
    white-space: nowrap;
  }
  .stop:hover {
    background: var(--gefahr-text);
  }
  .klein {
    font-size: 0.85rem;
  }
  .meldung {
    margin: 12px 0 0;
  }
  .takt {
    margin: 8px 0 0;
  }
  .leer-hinweis {
    margin: 14px 0 0;
    line-height: 1.5;
  }
  .hinweis-box {
    margin: 14px 0 6px;
    padding: 10px 12px;
    background: var(--akzent-bg-x);
    border: 1px solid var(--akzent-bg8);
    border-radius: 8px;
    font-size: 0.82rem;
    line-height: 1.5;
    color: var(--text-2);
  }
  .board {
    list-style: none;
    margin: 8px 0 0;
    padding: 0;
  }
  .board-projekt {
    padding: 12px 0;
    border-top: 1px solid var(--flaeche-2b);
  }
  .bp-kopf {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .bp-name {
    font-weight: 600;
    color: var(--text);
  }
  .bp-zeit {
    margin-left: auto;
    font-size: 0.78rem;
    color: var(--text-leise);
  }
  .badge.eigen {
    font-size: 0.72rem;
    font-weight: 600;
    color: var(--link);
    background: var(--akzent-bg3);
    border-radius: 10px;
    padding: 1px 8px;
  }
  .badge.selbst {
    font-size: 0.72rem;
    font-weight: 600;
    color: var(--text-muted);
    background: var(--flaeche-2b);
    border-radius: 10px;
    padding: 1px 8px;
  }
  .mitglieder {
    list-style: none;
    margin: 4px 0 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .mitglied {
    padding: 12px 0;
    border-top: 1px solid var(--flaeche-2b);
  }
  .mitglied:first-child {
    border-top: none;
  }
  .m-info {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .m-name {
    font-weight: 600;
    color: var(--text);
  }
  .m-info .chip {
    margin-left: auto;
  }
  .m-zeile2 {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-top: 6px;
  }
  .m-zeile2 .dezent {
    margin-right: auto;
  }
  .leise.sperren {
    color: var(--gefahr-text);
    font-weight: 600;
  }
  .nichts {
    margin: 4px 0 0;
  }
  .foerderliste {
    list-style: none;
    margin: 8px 0 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .foerd {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 0.88rem;
  }
  .foerd-name {
    color: var(--text-2);
  }
  .chip {
    margin-left: auto;
    font-size: 0.74rem;
    font-weight: 600;
    border-radius: 10px;
    padding: 2px 9px;
    white-space: nowrap;
  }
  .chip.blau { background: var(--akzent-bg3); color: var(--link); }
  .chip.lila { background: var(--lila-bg3); color: var(--lila-d3); }
  .chip.gruen { background: var(--erfolg-bg2); color: var(--erfolg-text); }
  .chip.rot { background: var(--gefahr-bg2); color: var(--gefahr-text); }
  .chip.gelb { background: var(--warnung-bg3); color: var(--orange-d); }
  .chip.grau { background: var(--flaeche-2b); color: var(--text-muted); }

  .payload {
    margin: 8px 0 0;
    padding: 10px 12px;
    background: var(--text-tief);
    color: var(--akzent-bg7);
    border-radius: 8px;
    font-size: 0.78rem;
    line-height: 1.45;
    white-space: pre-wrap;
    word-break: break-word;
    max-height: 220px;
    overflow: auto;
  }
  .protokoll {
    list-style: none;
    margin: 8px 0 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .prot {
    display: flex;
    gap: 10px;
    font-size: 0.82rem;
  }
  .prot-zeit {
    flex: 0 0 64px;
    color: var(--text-leise);
    font-variant-numeric: tabular-nums;
  }
  .prot-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    color: var(--text-2);
  }
  .prot-zeile {
    color: var(--text);
  }

  .verwaltung-toggle {
    margin: 22px 0 0;
    background: none;
    border: none;
    color: var(--text-2);
    font-size: 0.95rem;
    font-weight: 600;
    font-family: inherit;
    cursor: pointer;
    padding: 6px 0;
  }
  .verwaltung-toggle:hover {
    color: var(--text);
  }
  .dezent {
    color: var(--text-leise);
    font-weight: 400;
    font-size: 0.85rem;
  }
  .verwaltung {
    margin-top: 8px;
  }
  .klein-toggle {
    margin: 0;
    font-size: 0.9rem;
  }
  .team-erstell-knopf {
    margin-top: 12px;
  }
  .verwaltung > p {
    margin: 0 0 14px;
    font-size: 0.9rem;
    line-height: 1.55;
    color: var(--text-2);
  }
  .block {
    padding: 14px 0;
    border-top: 1px solid var(--flaeche-2b);
  }
  .block.block-erste {
    border-top: none;
    padding-top: 0;
  }
  .block-titel {
    font-weight: 700;
    font-size: 0.9rem;
    color: var(--text);
  }
  .block .dezent {
    display: block;
    margin: 3px 0 8px;
    line-height: 1.5;
  }

  label {
    display: block;
    font-size: 0.82rem;
    font-weight: 600;
    color: var(--text-muted);
    margin: 6px 0 5px;
  }
  input {
    width: 100%;
    box-sizing: border-box;
    padding: 9px 12px;
    font-size: 0.92rem;
    font-family: inherit;
    border: 2px solid var(--rand);
    border-radius: 8px;
    background: var(--flaeche);
  }
  input:focus {
    outline: none;
    border-color: var(--akzent);
    background: var(--weiss);
  }
  .reihe {
    display: flex;
    gap: 10px;
    align-items: center;
  }
  .reihe input {
    flex: 1;
  }

  .primaer {
    padding: 10px 18px;
    font-size: 0.93rem;
    font-weight: 600;
    font-family: inherit;
    color: var(--auf-farbe);
    background: var(--akzent);
    border: none;
    border-radius: 8px;
    cursor: pointer;
    white-space: nowrap;
  }
  .primaer:hover:not(:disabled) {
    background: var(--akzent-d);
  }
  .primaer:disabled {
    background: var(--grau-3);
    cursor: default;
  }
  .zweit {
    padding: 9px 16px;
    font-size: 0.9rem;
    font-weight: 600;
    font-family: inherit;
    color: var(--text);
    background: var(--weiss);
    border: 2px solid var(--rand);
    border-radius: 8px;
    cursor: pointer;
    white-space: nowrap;
  }
  .zweit:hover:not(:disabled) {
    border-color: var(--akzent);
  }
  .zweit:disabled {
    color: var(--text-leise);
    background: var(--flaeche-2);
    cursor: default;
  }
  .leise {
    background: none;
    border: none;
    color: var(--text-muted);
    font-size: 0.9rem;
    font-family: inherit;
    cursor: pointer;
    padding: 8px;
  }
  .leise:hover:not(:disabled) {
    color: var(--gefahr-text);
    text-decoration: underline;
  }
</style>
