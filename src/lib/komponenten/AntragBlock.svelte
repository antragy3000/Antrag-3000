<script>
  import { alsDialog } from "$lib/dialog.js";
  // Die bearbeitbaren Teile eines Antrags (eine Förderoption): Abdeckung,
  // Kontakt, Fristen, Unterlagen-Checkliste und Einreichen. Die Antrags-Seite
  // setzt jeden Teil einzeln an seine Stelle (Prop `teil`); der Status steht
  // in der Status-Leiste (StatusWeg.svelte). Mutiert das antrag-Objekt
  // (Tresor) und ruft danach aendern() zum verschlüsselten Speichern.
  import { openUrl } from "@tauri-apps/plugin-opener";
  import { CHECK_STATUS, statusFarbe } from "$lib/status";
  import { IN_ARBEIT } from "$lib/antragStand";
  import { sichereWebUrl, sichereMailUrl } from "$lib/sicherheit";
  import { betragFormat, finanzBezeichnung } from "$lib/kfp";
  import { GEMEINSAM } from "$lib/bausteine";
  import { abdeckungVon, teilAntragHinweise } from "$lib/teilantrag";

  let {
    antrag,
    aendern,
    hochladen = null,
    pdfVorschau = null,
    pdfSpeichern = null,
    // Manche Förderer nehmen Anträge NUR über ihr eigenes Online-Formular
    // entgegen. Dann gibt es statt „per Mail senden" einen Verweis dorthin.
    einreichOnline = false,
    einreichUrl = "",
    // Kostenplan-Bilanz (Finanzierung − Kosten) bzw. null ohne Kostenplan.
    // Ist sie nicht 0, warnt der PDF-Knopf vorher (blockiert aber nichts).
    kfpDifferenz = null,
    zumKostenplan = null,
    // Bausteine und Kostenplan des Projekts: Damit wählt der Antrag, welche
    // Teile er abdeckt (siehe teilantrag.js). Ohne Bausteine wie bisher.
    bausteine = [],
    kfp = null,
    // Welcher Teil gezeigt wird: "abdeckung" | "kontakt" | "fristen" |
    // "unterlagen" | "einreichen".
    teil = "unterlagen",
  } = $props();

  // --- Abdeckung: ganzes Projekt (null) oder einzelne Teile -------------
  // Eigener Name je Antrag, damit die beiden Optionen eine Gruppe bilden.
  const abdeckungId = $props.id();
  let abdeckung = $derived(abdeckungVon(antrag, bausteine));
  let teilHinweise = $derived(teilAntragHinweise(kfp, abdeckung, bausteine));
  // Der Normalfall „ganzes Projekt" steht als eine Zeile da; die Auswahl
  // klappt erst mit „ändern" auf. Wer einmal wählt, behält die Auswahl offen,
  // damit sie beim Zurückschalten auf „ganzes Projekt" nicht wegspringt.
  let umfangOffen = $state(false);
  function abdeckungSetzen(wert) {
    umfangOffen = true;
    antrag.abdeckung = wert;
    aendern();
  }
  function teilUmschalten(id, an) {
    const liste = (abdeckung ?? []).filter((x) => x !== id);
    if (an) liste.push(id);
    abdeckungSetzen(liste);
  }

  // Die Einreich-Adresse kann aus dem (synchronisierten) Katalog stammen
  // und ist deshalb nicht vertrauenswürdig: nur eine echte http/https-URL
  // wird geöffnet (sonst null → der Online-Knopf erscheint gar nicht).
  let onlineUrl = $derived(sichereWebUrl(einreichUrl));
  function onlineFormularOeffnen() {
    if (onlineUrl) openUrl(onlineUrl);
  }

  let neuerPunkt = $state("");
  let neueFrist = $state("");
  let neuerFristTitel = $state("");
  // Index des Punkts, dessen Datei gerade hochgeladen wird (-1 = keiner).
  let laedtIdx = $state(-1);

  // --- Antrags-PDF: Bereitschaft, Hinweis, Vorschau/Speichern ----------
  // Der Knopf ist aktiv, wenn ALLE benötigten Dokumente den Status
  // "abgeschlossen" haben UND alle hochgeladen sind. Eine LEERE Checkliste
  // (man darf alle Dokumente entfernen) gilt als bereit – das PDF enthält
  // dann Stammblatt, Formular und KFP, aber keine Anhänge.
  let alleAbgeschlossen = $derived(
    antrag.checkliste.every((p) => p.status === "abgeschlossen")
  );
  let alleHochgeladen = $derived(
    antrag.checkliste.every((p) => (p.datei || "").trim() !== "")
  );
  let pdfBereit = $derived(alleAbgeschlossen && alleHochgeladen);
  let pdfHinweis = $derived(
    !alleAbgeschlossen
      ? "nicht alle erforderlichen Dateien haben den Status abgeschlossen"
      : !alleHochgeladen
        ? "es wurden noch nicht alle Dateien hochgeladen"
        : antrag.checkliste.length === 0
          ? "Antrags-PDF aus Stammdaten, Projekttext und Kostenplan erstellen (keine Anhänge hinterlegt)"
          : "Antrags-PDF aus Stammdaten, Projekttext, Kostenplan und Anhängen erstellen"
  );

  let pdfModalOffen = $state(false);
  let pdfBeschaeftigt = $state(false);
  let pdfGespeichert = $state("");

  // Kostenplan nicht ausgeglichen? Erst ein Hinweis, dann auf Wunsch trotzdem.
  let kfpWarnungOffen = $state(false);
  let kfpUnausgeglichen = $derived(kfpDifferenz != null && Math.abs(kfpDifferenz) >= 0.005);
  function pdfErstellenKlick() {
    if (!pdfVorschau || !pdfBereit) return;
    if (kfpUnausgeglichen) {
      kfpWarnungOffen = true;
      return;
    }
    pdfErzeugen();
  }
  function trotzdemErstellen() {
    kfpWarnungOffen = false;
    pdfErzeugen();
  }
  async function pdfErzeugen() {
    if (!pdfVorschau || !pdfBereit) return;
    pdfBeschaeftigt = true;
    pdfGespeichert = "";
    try {
      const ok = await pdfVorschau();
      if (ok) pdfModalOffen = true;
    } finally {
      pdfBeschaeftigt = false;
    }
  }
  async function pdfSpeichernKlick() {
    if (!pdfSpeichern) return;
    pdfBeschaeftigt = true;
    try {
      const pfad = await pdfSpeichern();
      if (pfad) {
        pdfGespeichert = pfad;
        pdfModalOffen = false;
      }
    } finally {
      pdfBeschaeftigt = false;
    }
  }

  // Nach dem Speichern: Ist der Antrag damit eingereicht? Ein Klick setzt den
  // Status – die App rät es nicht selbst (Speichern heißt noch nicht Senden).
  let abgeschicktFragen = $derived(!!pdfGespeichert && IN_ARBEIT.includes(antrag.status ?? "in_bearbeitung"));
  function alsAbgeschickt() {
    antrag.status = "abgeschickt";
    aendern();
  }

  // E-Mail-Versand: Kontaktdaten des Förderers (aus dem Antrag-Eintrag).
  let kontaktEmail = $derived((antrag.kontakt?.email ?? "").trim());
  let kontaktName = $derived((antrag.kontakt?.ansprechpartner ?? "").trim());
  let mailHinweis = $derived(
    kontaktEmail
      ? "Speichert das PDF und öffnet eine vorbereitete Mail an die Kontaktperson"
      : "noch keine E-Mail-Adresse der Kontaktperson eingetragen"
  );

  // Speichert das PDF und öffnet eine vorbereitete Mail an die
  // Kontaktperson. Die Datei kann mailto nicht selbst anhängen – darum
  // wird der Ordner geöffnet (von pdfSpeichern) und der Pfad im Text
  // genannt, damit der Nutzer sie hineinzieht.
  async function pdfMailKlick() {
    if (!pdfSpeichern || !kontaktEmail) return;
    pdfBeschaeftigt = true;
    try {
      const pfad = await pdfSpeichern();
      if (pfad) {
        pdfGespeichert = pfad;
        // Empfänger-Adresse erst absichern (gültige Einzeladresse, keine
        // versteckten mailto-Felder), dann Betreff/Text anhängen.
        const mailtoBasis = sichereMailUrl(kontaktEmail);
        if (mailtoBasis) {
          const betreff = "Förderantrag";
          const text =
            `Guten Tag${kontaktName ? " " + kontaktName : ""},\n\n` +
            `im Anhang sende ich Ihnen meinen Förderantrag.\n` +
            `Bitte hängen Sie diese Datei an:\n${pfad}\n\n` +
            `Mit freundlichen Grüßen`;
          const adresse =
            `${mailtoBasis}` +
            `?subject=${encodeURIComponent(betreff)}` +
            `&body=${encodeURIComponent(text)}`;
          openUrl(adresse);
        }
        pdfModalOffen = false;
      }
    } finally {
      pdfBeschaeftigt = false;
    }
  }

  function punktHinzufuegen(event) {
    event.preventDefault();
    const t = neuerPunkt.trim();
    if (!t) return;
    antrag.checkliste.push({ text: t, status: "noch_nicht", statusFrei: "", datei: "" });
    neuerPunkt = "";
    aendern();
  }

  // Dokument zu einem Checklisten-Punkt hochladen (Datei-Dialog +
  // Kopie in den Förderer-Ordner; merkt sich nur den Dateinamen).
  async function dateiHochladen(i) {
    if (!hochladen) return;
    laedtIdx = i;
    try {
      const name = await hochladen(antrag.checkliste[i].text);
      if (name) {
        antrag.checkliste[i].datei = name;
        aendern();
      }
    } finally {
      laedtIdx = -1;
    }
  }
  // Nur die Verknüpfung lösen – die Datei selbst bleibt im Ordner.
  function dateiEntfernen(i) {
    antrag.checkliste[i].datei = "";
    aendern();
  }
  function punktEntfernen(i) {
    antrag.checkliste.splice(i, 1);
    aendern();
  }

  // Offizielle Einreichfrist(en) – editierbar
  function offFristAendern(i, wert) {
    antrag.offizielleFristen[i] = wert;
    aendern();
  }
  function offFristEntfernen(i) {
    antrag.offizielleFristen.splice(i, 1);
    aendern();
  }
  function offFristNeuSlot() {
    antrag.offizielleFristen.push("");
  }

  // Eigene (benannte) Fristen
  function fristHinzufuegen(event) {
    event.preventDefault();
    if (!neueFrist) return;
    antrag.eigeneFristen.push({ datum: neueFrist, titel: neuerFristTitel.trim() });
    antrag.eigeneFristen.sort((a, b) => a.datum.localeCompare(b.datum));
    neueFrist = "";
    neuerFristTitel = "";
    aendern();
  }
  function fristEntfernen(i) {
    antrag.eigeneFristen.splice(i, 1);
    aendern();
  }
  function fristAnzeige(d) {
    return new Date(d).toLocaleDateString("de-DE", {
      day: "2-digit",
      month: "long",
      year: "numeric",
    });
  }
</script>

<div class="antrag">
  {#if teil === "abdeckung"}
  {#if bausteine.length && abdeckung === null && !umfangOffen}
    <p class="umfang-zeile">
      Dieser Antrag deckt <strong>das ganze Projekt</strong> ab ·
      <button type="button" class="link" onclick={() => (umfangOffen = true)}>nur einzelne Teile?</button>
    </p>
  {:else if bausteine.length}
    <h4 class="check-titel">Was deckt dieser Antrag ab?</h4>
    <div class="abdeckung" role="radiogroup" aria-label="Umfang des Antrags">
      <label class="wahl">
        <input type="radio" name={`abdeckung-${abdeckungId}`} checked={abdeckung === null} onchange={() => abdeckungSetzen(null)} />
        das ganze Projekt
      </label>
      <label class="wahl">
        <input type="radio" name={`abdeckung-${abdeckungId}`} checked={abdeckung !== null} onchange={() => abdeckungSetzen([])} />
        nur einzelne Teile
      </label>
      {#if abdeckung !== null}
        <div class="teile">
          {#each bausteine as b (b.id)}
            <label>
              <input type="checkbox" checked={abdeckung.includes(b.id)}
                onchange={(e) => teilUmschalten(b.id, e.currentTarget.checked)} />
              {b.name}
            </label>
          {/each}
          <label>
            <input type="checkbox" checked={abdeckung.includes(GEMEINSAM)}
              onchange={(e) => teilUmschalten(GEMEINSAM, e.currentTarget.checked)} />
            gemeinsame Kosten
          </label>
        </div>
      {/if}
      {#if teilHinweise.nichtsAbgedeckt}
        <p class="abdeckung-warn">Wähle mindestens einen Teil, sonst enthält das PDF keine Kosten.</p>
      {:else if teilHinweise.nichtAufgeteilt.length}
        <p class="abdeckung-warn">
          Noch nicht auf die Teile aufgeteilt:
          {teilHinweise.nichtAufgeteilt.map((p) => finanzBezeichnung(p) || "(ohne Namen)").join(", ")}.
          Das PDF nennt diese Mittel darum für das ganze Projekt.
          {#if zumKostenplan}
            <button type="button" class="link" onclick={zumKostenplan}>Im Kostenplan aufteilen</button>
          {/if}
        </p>
      {/if}
    </div>
  {/if}
  {/if}

  {#if teil === "kontakt"}
  <div class="kontakt">
    <div class="zwei">
      <div>
        <label for="kt-name">Ansprechpartner:in</label>
        <input id="kt-name" type="text" bind:value={antrag.kontakt.ansprechpartner} onchange={aendern} />
      </div>
      <div>
        <label for="kt-tel">Telefon</label>
        <input id="kt-tel" type="text" bind:value={antrag.kontakt.telefon} onchange={aendern} />
      </div>
    </div>
    <label for="kt-mail">E-Mail</label>
    <input id="kt-mail" type="email" bind:value={antrag.kontakt.email} onchange={aendern} />
    <label for="kt-notiz">
      Notiz
      <span class="nur-lokal">(verlässt Dein Gerät nicht und wird nicht synchronisiert, ist also nur für Dich)</span>
    </label>
    <textarea id="kt-notiz" rows="2" bind:value={antrag.kontakt.notiz} onchange={aendern}></textarea>
  </div>
  {/if}

  {#if teil === "fristen"}
  <h4 class="unter-titel">Offizielle Einreichfrist</h4>
  <div class="off-fristen">
    {#each antrag.offizielleFristen ?? [] as d, i (i)}
      <span class="off-frist">
        <input
          type="date"
          aria-label="Offizielle Einreichfrist"
          value={d}
          onchange={(e) => offFristAendern(i, e.currentTarget.value)}
        />
        <button class="entfernen" title="Frist entfernen" aria-label="Frist entfernen" onclick={() => offFristEntfernen(i)}>✕</button>
      </span>
    {/each}
    <button type="button" class="off-add" onclick={offFristNeuSlot}>+ Frist</button>
  </div>
  <p class="hinweis-klein">
    Aus der Datenbank vorbefüllt – falls falsch übernommen, hier korrigieren.
  </p>

  <h4 class="unter-titel">Eigene Fristen</h4>
  {#if (antrag.eigeneFristen ?? []).length === 0}
    <p class="leer">Keine eigenen Fristen. Trage unten z. B. interne Abgabetermine ein.</p>
  {/if}
  <ul class="fristen">
    {#each antrag.eigeneFristen ?? [] as f, i (i)}
      <li>
        <span class="frist-datum">
          📅 {fristAnzeige(f.datum)}{#if f.titel}{" "}– {f.titel}{/if}
        </span>
        <button class="entfernen" title="Frist entfernen" aria-label="Frist entfernen" onclick={() => fristEntfernen(i)}>✕</button>
      </li>
    {/each}
  </ul>
  <form class="hinzufuegen eigene-frist" onsubmit={fristHinzufuegen}>
    <input type="date" bind:value={neueFrist} aria-label="Datum der eigenen Frist" />
    <input type="text" placeholder="Bezeichnung (z. B. Teamabgabe)" aria-label="Bezeichnung der Frist" bind:value={neuerFristTitel} />
    <button type="submit" disabled={!neueFrist}>+ Frist</button>
  </form>
  {/if}

  {#if teil === "unterlagen"}
  {#if antrag.checkliste.length === 0}
    <p class="leer">Noch keine Unterlagen. Trag unten ein, was der Förderer verlangt.</p>
  {/if}
  <ul class="checkliste">
    {#each antrag.checkliste as punkt, i (punkt)}
      <li>
        <span class="punkt farbe-{statusFarbe(CHECK_STATUS, punkt.status)}"></span>
        <div class="punkt-inhalt">
          <span class="punkt-text" class:fertig={punkt.status === "abgeschlossen"}>
            {punkt.text}
          </span>
          <div class="punkt-status">
            <select bind:value={punkt.status} onchange={aendern} aria-label="Stand dieser Unterlage">
              {#each CHECK_STATUS as s (s.key)}
                <option value={s.key}>{s.label}</option>
              {/each}
            </select>
            {#if punkt.status === "anderer"}
              <input
                class="frei"
                type="text"
                placeholder="frei beschriften …"
                aria-label="Eigener Stand"
                bind:value={punkt.statusFrei}
                onchange={aendern}
              />
            {/if}
          </div>
          {#if hochladen}
            <div class="datei-zeile">
              {#if punkt.datei}
                <span class="datei-name" title={punkt.datei}>📎 {punkt.datei}</span>
                <button class="datei-knopf" disabled={laedtIdx === i} onclick={() => dateiHochladen(i)}>
                  {laedtIdx === i ? "lädt …" : "ersetzen"}
                </button>
                <button class="datei-entfernen" title="Verknüpfung entfernen" aria-label="Verknüpfung entfernen" onclick={() => dateiEntfernen(i)}>✕</button>
              {:else}
                <button class="datei-knopf hochladen" disabled={laedtIdx === i} onclick={() => dateiHochladen(i)}>
                  {laedtIdx === i ? "lädt …" : "⬆ Datei hochladen"}
                </button>
              {/if}
            </div>
          {/if}
        </div>
        <button class="entfernen" title="Punkt entfernen" aria-label="Punkt entfernen" onclick={() => punktEntfernen(i)}>
          ✕
        </button>
      </li>
    {/each}
  </ul>

  <form class="hinzufuegen" onsubmit={punktHinzufuegen}>
    <input type="text" placeholder="Weitere Unterlage …" aria-label="Weitere Unterlage" bind:value={neuerPunkt} />
    <button type="submit" disabled={!neuerPunkt.trim()}>+ Hinzufügen</button>
  </form>
  {/if}

  {#if teil === "einreichen"}
  {#if einreichOnline}
    <div class="online-bereich">
      <p class="online-hinweis">
        ℹ Dieser Förderer nimmt Anträge <strong>nur über sein eigenes
        Online-Formular</strong> entgegen – nicht per Mail. Bereite die
        Unterlagen als PDF vor und lade sie dort hoch.
      </p>
      {#if onlineUrl}
        <button class="online-knopf" onclick={onlineFormularOeffnen}>
          🌐 Zum Online-Formular
        </button>
      {:else}
        <p class="online-fehlt">Die Adresse des Online-Formulars ist noch nicht hinterlegt – siehe Webseite des Förderers.</p>
      {/if}
    </div>
  {/if}

  {#if pdfVorschau}
    <div class="pdf-bereich">
      <button
        class="pdf-knopf"
        disabled={!pdfBereit || pdfBeschaeftigt}
        title={pdfHinweis}
        onclick={pdfErstellenKlick}
      >
        {pdfBeschaeftigt && !pdfModalOffen ? "Erzeugt …" : "📄 Antrags-PDF erstellen"}
      </button>
      {#if pdfGespeichert}
        <p class="pdf-ok">✓ Gespeichert: {pdfGespeichert}</p>
      {/if}
      {#if abgeschicktFragen}
        <div class="abgeschickt-frage" role="status">
          <span>Hast du den Antrag damit eingereicht?</span>
          <button type="button" class="abgeschickt-knopf" onclick={alsAbgeschickt}>Als abgeschickt markieren</button>
        </div>
      {/if}
    </div>
  {/if}
  {/if}
</div>

{#if kfpWarnungOffen}
  <div class="pdf-schleier">
    <div class="pdf-dialog" use:alsDialog={{ schliessen: () => (kfpWarnungOffen = false) }}>
      <h3>Kostenplan nicht ausgeglichen</h3>
      {#if kfpDifferenz < 0}
        <p>Es fehlen noch <strong>{betragFormat(-kfpDifferenz)}</strong>: Dieser Teil der
          Kosten ist durch keine Quelle gedeckt.</p>
      {:else}
        <p><strong>Überdeckung:</strong> Die Finanzierung übersteigt die Kosten um
          <strong>{betragFormat(kfpDifferenz)}</strong>.</p>
      {/if}
      <p>Ein eingereichter Kostenplan muss in der Regel <strong>ausgeglichen</strong>
        sein. Gleiche ihn im Kostenplan aus – oder erstelle das PDF trotzdem, z. B. als Entwurf.</p>
      <div class="pdf-aktionen">
        {#if zumKostenplan}
          <button class="zweit" onclick={() => { kfpWarnungOffen = false; zumKostenplan(); }}>Zum Kostenplan</button>
        {/if}
        <button class="zweit" onclick={trotzdemErstellen}>Trotzdem erstellen</button>
        <button class="leise" onclick={() => (kfpWarnungOffen = false)}>Abbrechen</button>
      </div>
    </div>
  </div>
{/if}

{#if pdfModalOffen}
  <div class="pdf-schleier">
    <div class="pdf-dialog" use:alsDialog={{ schliessen: pdfBeschaeftigt ? null : () => (pdfModalOffen = false) }}>
      <h3>Antrags-PDF – Vorschau</h3>
      <p>
        Die Vorschau wurde in deinem PDF-Programm geöffnet – prüfe sie dort.
        Passt alles, speichere das fertige PDF in den Förderer-Ordner.
      </p>
      <div class="pdf-aktionen">
        <button class="primaer" disabled={pdfBeschaeftigt} onclick={pdfSpeichernKlick}>
          {pdfBeschaeftigt ? "Speichert …" : "✓ Speichern"}
        </button>
        {#if einreichOnline}
          <button
            class="zweit"
            disabled={pdfBeschaeftigt || !onlineUrl}
            title={onlineUrl ? "Speichert das PDF und öffnet das Online-Formular des Förderers" : "Keine Online-Formular-Adresse hinterlegt"}
            onclick={async () => { await pdfSpeichernKlick(); onlineFormularOeffnen(); }}
          >
            🌐 und zum Online-Formular
          </button>
        {:else}
          <button
            class="zweit"
            disabled={pdfBeschaeftigt || !kontaktEmail}
            title={mailHinweis}
            onclick={pdfMailKlick}
          >
            ✉ und per Mail senden
          </button>
        {/if}
        <button class="leise" disabled={pdfBeschaeftigt} onclick={() => (pdfModalOffen = false)}>
          Abbrechen
        </button>
      </div>
      <p class="pdf-mail-hinweis">
        {#if einreichOnline}
          „Zum Online-Formular" speichert das PDF in den Förderer-Ordner und
          öffnet das Online-Formular – die gespeicherten Dateien lädst du dort
          hoch.
        {:else}
          „Per Mail senden" öffnet eine vorbereitete E-Mail an die Kontaktperson
          und den Ordner mit dem PDF – die Datei ziehst du noch selbst als Anhang
          hinein (das ist bei jedem Mailprogramm so).
        {/if}
      </p>
    </div>
  </div>
{/if}

<style>
  .unter-titel {
    margin: 14px 0 6px;
    font-size: 0.85rem;
    font-weight: 600;
    color: var(--text-2);
  }
  .unter-titel:first-child {
    margin-top: 0;
  }
  .abgeschickt-frage {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 12px;
    margin-top: 10px;
    padding: 10px 12px;
    font-size: 0.9rem;
    background: var(--akzent-bg);
    border-radius: 8px;
  }
  .abgeschickt-knopf {
    width: auto;
    margin: 0;
    padding: 6px 12px;
    font-size: 0.88rem;
    font-weight: 600;
    color: var(--auf-farbe, #fff);
    background: var(--akzent);
    border: 0;
    border-radius: 8px;
    cursor: pointer;
  }
  h4 {
    margin: 0;
    font-size: 0.95rem;
    font-weight: 600;
  }
  .check-titel {
    margin: 24px 0 10px;
  }

  select {
    padding: 8px 10px;
    font-size: 0.9rem;
    font-family: inherit;
    color: var(--text);
    border: 2px solid var(--rand);
    border-radius: 8px;
    background: var(--flaeche);
  }
  select:focus {
    outline: none;
    border-color: var(--akzent);
    background: var(--weiss);
  }
  .frei {
    width: 100%;
    box-sizing: border-box;
    margin-top: 8px;
    padding: 8px 10px;
    font-size: 0.9rem;
    font-family: inherit;
    border: 2px solid var(--rand);
    border-radius: 8px;
    background: var(--flaeche);
  }
  .frei:focus {
    outline: none;
    border-color: var(--akzent);
    background: var(--weiss);
  }

  .leer {
    color: var(--text-muted);
    font-size: 0.9rem;
    margin: 0 0 10px;
  }

  .kontakt label {
    display: block;
    font-size: 0.82rem;
    font-weight: 600;
    color: var(--text-muted);
    margin: 10px 0 5px;
  }
  /* dezenter Hinweis: dieses Feld bleibt lokal */
  .nur-lokal {
    font-weight: 400;
    font-size: 0.76rem;
    color: var(--text-leise);
  }
  .kontakt input,
  .kontakt textarea {
    width: 100%;
    box-sizing: border-box;
    padding: 8px 10px;
    font-size: 0.9rem;
    font-family: inherit;
    border: 2px solid var(--rand);
    border-radius: 8px;
    background: var(--flaeche);
  }
  .kontakt input:focus,
  .kontakt textarea:focus {
    outline: none;
    border-color: var(--akzent);
    background: var(--weiss);
  }
  .kontakt textarea {
    resize: vertical;
    line-height: 1.5;
  }
  .kontakt .zwei {
    display: flex;
    gap: 12px;
  }
  .kontakt .zwei > div {
    flex: 1;
    min-width: 0;
  }

  .fristen {
    list-style: none;
    margin: 0 0 4px;
    padding: 0;
  }
  .fristen li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 6px 0;
    border-bottom: 1px solid var(--flaeche-2b);
  }
  .frist-datum {
    font-size: 0.9rem;
  }
  /* kompaktes, editierbares Datum der offiziellen Frist */
  .off-fristen {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
  .off-frist {
    display: inline-flex;
    align-items: center;
    gap: 2px;
  }
  .off-frist input[type="date"] {
    padding: 7px 9px;
    font-size: 0.9rem;
    font-family: inherit;
    border: 2px solid var(--rand);
    border-radius: 8px;
    background: var(--flaeche);
  }
  .off-frist input[type="date"]:focus {
    outline: none;
    border-color: var(--akzent);
    background: var(--weiss);
  }
  .off-add {
    background: none;
    border: none;
    color: var(--akzent-text);
    font-size: 0.85rem;
    font-family: inherit;
    cursor: pointer;
    padding: 4px 6px;
    border-radius: 6px;
  }
  .off-add:hover {
    background: var(--akzent-bg);
  }
  .hinzufuegen input[type="date"] {
    flex: 1;
  }
  /* Schmale Spalte (Antrags-Seite): Datum + Knopf, Bezeichnung darunter. */
  .eigene-frist {
    flex-wrap: wrap;
  }
  .eigene-frist input[type="date"] {
    flex: 1 0 auto;
  }
  .eigene-frist input[type="text"] {
    flex: 999 1 180px;
    min-width: 0;
  }
  .abdeckung {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .abdeckung label {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 0.9rem;
    cursor: pointer;
  }
  .abdeckung input {
    margin: 0;
    accent-color: var(--akzent);
  }
  .teile {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin: 2px 0 4px 26px;
  }
  .umfang-zeile {
    margin: 20px 0 0;
    font-size: 0.9rem;
    color: var(--text-muted);
  }
  .umfang-zeile strong {
    color: var(--text);
  }
  .umfang-zeile .link {
    padding: 0;
    font: inherit;
    font-weight: 600;
    color: var(--akzent-text);
    background: none;
    border: none;
    cursor: pointer;
  }
  .umfang-zeile .link:hover {
    text-decoration: underline;
  }
  .abdeckung-warn {
    margin: 4px 0 0;
    padding: 8px 12px;
    font-size: 0.85rem;
    line-height: 1.5;
    color: var(--warnung-text2);
    background: var(--warnung-bg);
    border-radius: 8px;
  }
  .abdeckung-warn .link {
    padding: 0;
    font: inherit;
    font-weight: 600;
    color: inherit;
    text-decoration: underline;
    background: none;
    border: none;
    cursor: pointer;
  }
  .hinweis-klein {
    font-size: 0.8rem;
    color: var(--text-leise);
    margin: 4px 0 0;
  }
  .checkliste {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .checkliste li {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 10px 0;
    border-bottom: 1px solid var(--flaeche-2b);
  }
  .punkt-inhalt {
    flex: 1;
    min-width: 0;
  }
  .punkt-text {
    display: block;
    font-size: 0.92rem;
    margin-bottom: 6px;
  }
  .punkt-text.fertig {
    color: var(--text-muted);
    text-decoration: line-through;
  }
  .punkt-status {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .punkt-status .frei {
    width: auto;
    flex: 1;
    margin-top: 0;
  }

  /* Hochgeladenes Dokument je Checklisten-Punkt */
  .datei-zeile {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 8px;
    flex-wrap: wrap;
  }
  .datei-name {
    font-size: 0.82rem;
    color: var(--erfolg-text);
    background: var(--erfolg-bg);
    padding: 3px 10px;
    border-radius: 99px;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .datei-knopf {
    background: none;
    border: 2px solid var(--rand);
    color: var(--text-2);
    font-size: 0.82rem;
    font-family: inherit;
    cursor: pointer;
    padding: 4px 12px;
    border-radius: 8px;
  }
  .datei-knopf:hover:not(:disabled) {
    border-color: var(--akzent);
    color: var(--text);
  }
  .datei-knopf:disabled {
    opacity: 0.6;
    cursor: default;
  }
  .datei-knopf.hochladen {
    color: var(--akzent-text);
    border-color: var(--akzent-rand2);
  }
  .datei-entfernen {
    background: none;
    border: none;
    color: var(--text-leise);
    font-size: 0.9rem;
    cursor: pointer;
    padding: 2px 6px;
    border-radius: 6px;
  }
  .datei-entfernen:hover {
    background: var(--gefahr-bg);
    color: var(--gefahr-text);
  }

  /* runder Farbpunkt je Status */
  .punkt {
    width: 11px;
    height: 11px;
    border-radius: 50%;
    flex-shrink: 0;
    margin-top: 4px;
  }
  .farbe-blau { background: var(--akzent); }
  .farbe-lila { background: var(--lila); }
  .farbe-gruen { background: var(--erfolg); }
  .farbe-rot { background: var(--gefahr); }
  .farbe-gelb { background: var(--warnung); }
  .farbe-grau { background: var(--grau-4); }

  .entfernen {
    background: none;
    border: none;
    color: var(--text-leise);
    font-size: 0.95rem;
    cursor: pointer;
    padding: 4px 8px;
    border-radius: 6px;
    flex-shrink: 0;
  }
  .entfernen:hover {
    background: var(--gefahr-bg);
    color: var(--gefahr-text);
  }

  .hinzufuegen {
    display: flex;
    gap: 8px;
    margin-top: 14px;
  }
  .hinzufuegen input {
    flex: 1;
    box-sizing: border-box;
    padding: 9px 12px;
    font-size: 0.9rem;
    font-family: inherit;
    border: 2px solid var(--rand);
    border-radius: 8px;
    background: var(--flaeche);
  }
  .hinzufuegen input:focus {
    outline: none;
    border-color: var(--akzent);
    background: var(--weiss);
  }
  .hinzufuegen button {
    padding: 9px 16px;
    font-size: 0.9rem;
    font-weight: 600;
    font-family: inherit;
    color: var(--auf-farbe);
    background: var(--akzent);
    border: none;
    border-radius: 8px;
    cursor: pointer;
  }
  .hinzufuegen button:hover:not(:disabled) {
    background: var(--akzent-d);
  }
  .hinzufuegen button:disabled {
    background: var(--grau-3);
    cursor: default;
  }

  /* Einreichung nur über Online-Formular */
  .online-bereich {
    margin: 0 0 14px;
    padding: 14px 16px;
    border: 1px solid var(--akzent-rand4);
    background: var(--akzent-bg4);
    border-radius: 8px;
  }
  .online-hinweis {
    margin: 0;
    font-size: 0.88rem;
    line-height: 1.5;
    color: var(--link-d2);
  }
  .online-knopf {
    margin-top: 12px;
    padding: 11px 16px;
    font-size: 0.95rem;
    font-weight: 600;
    font-family: inherit;
    color: var(--auf-farbe);
    background: var(--link-2);
    border: none;
    border-radius: 8px;
    cursor: pointer;
  }
  .online-knopf:hover {
    background: var(--link-3);
  }
  .online-fehlt {
    margin: 10px 0 0;
    font-size: 0.82rem;
    color: var(--text-muted);
  }

  /* Antrags-PDF erstellen */
  .pdf-bereich {
    margin: 0;
  }
  .pdf-knopf {
    width: 100%;
    padding: 12px;
    font-size: 0.95rem;
    font-weight: 600;
    font-family: inherit;
    color: var(--auf-farbe);
    background: var(--erfolg-text);
    border: none;
    border-radius: 8px;
    cursor: pointer;
  }
  .pdf-knopf:hover:not(:disabled) {
    background: var(--erfolg-d);
  }
  .pdf-knopf:disabled {
    background: var(--grau-3);
    cursor: not-allowed;
  }
  .pdf-ok {
    margin: 10px 0 0;
    font-size: 0.82rem;
    color: var(--erfolg-text);
    word-break: break-all;
  }

  .pdf-schleier {
    position: fixed;
    inset: 0;
    background: var(--schatten-xl);
    display: grid;
    place-items: center;
    padding: 24px;
    z-index: 30;
  }
  .pdf-dialog {
    background: var(--weiss);
    border-radius: 12px;
    padding: 28px;
    max-width: 440px;
    width: 100%;
    box-shadow: 0 12px 40px var(--schatten-lg);
  }
  .pdf-dialog h3 {
    margin: 0 0 10px;
    font-size: 1.1rem;
  }
  .pdf-dialog p {
    margin: 0 0 18px;
    font-size: 0.92rem;
    line-height: 1.55;
    color: var(--text-2);
  }
  .pdf-aktionen {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }
  .pdf-aktionen .primaer {
    padding: 10px 18px;
    font-size: 0.93rem;
    font-weight: 600;
    font-family: inherit;
    color: var(--auf-farbe);
    background: var(--erfolg-text);
    border: none;
    border-radius: 8px;
    cursor: pointer;
  }
  .pdf-aktionen .primaer:hover:not(:disabled) {
    background: var(--erfolg-d);
  }
  .pdf-aktionen .primaer:disabled {
    background: var(--grau-3);
    cursor: default;
  }
  .pdf-aktionen .zweit {
    padding: 10px 16px;
    font-size: 0.93rem;
    font-weight: 600;
    font-family: inherit;
    color: var(--text);
    background: var(--weiss);
    border: 2px solid var(--rand);
    border-radius: 8px;
    cursor: pointer;
  }
  .pdf-aktionen .zweit:hover:not(:disabled) {
    border-color: var(--akzent);
  }
  .pdf-aktionen .zweit:disabled {
    color: var(--text-leise);
    background: var(--flaeche-2);
    border-color: var(--flaeche-3b);
    cursor: not-allowed;
  }
  .pdf-aktionen .leise {
    background: none;
    border: none;
    color: var(--text-muted);
    font-size: 0.9rem;
    font-family: inherit;
    cursor: pointer;
    padding: 8px;
  }
  .pdf-aktionen .leise:hover:not(:disabled) {
    color: var(--text);
    text-decoration: underline;
  }
  .pdf-mail-hinweis {
    margin: 14px 0 0;
    font-size: 0.78rem;
    line-height: 1.5;
    color: var(--text-leise);
  }
</style>
