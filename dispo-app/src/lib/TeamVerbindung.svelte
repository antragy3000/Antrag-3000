<script>
  // Karte "Team" in den Einstellungen (D3): Team gründen oder per Einladung
  // beitreten, weitere Geräte einladen, den Plan teilen oder zurückziehen.
  //
  // WARUM so vorsichtig: Nur von hier, von der Seite „Links für
  // Mitwirkende“, vom Eingang und von der Automatik (mitlaufen.js) schickt
  // Dispo etwas ins Internet:
  //  - der Plan erst, wenn jemand hier zum ersten Mal auf „Plan teilen“
  //    drückt; danach hält die Automatik ihn aktuell, bis „Plan
  //    zurückziehen“ oder „Verbindung trennen“. Das Stufe-3-Paket offen (feste
  //    Termine des gültigen Plans, stufen.js), das Stufe-2-Paket NUR
  //    verschlossen mit dem Team-Schlüssel (D3b-3);
  //  - die Links für Mitwirkende sofort bei jeder Änderung (und beim Teilen)
  //    – je Link nur Person, „gültig bis“ und Fingerabdrücke (stufen.js,
  //    linkMeldung). Der Link selbst geht nur im verschlossenen Stufe-2-Paket
  //    zu den anderen Planungsrechnern (D3b-5c).
  // Notizen, Honorare, Gagen, Probenberichte und der Geräte-Ausweis bleiben
  // auf diesem Computer (Stufe 1).
  //
  // Team-Änderungen kommen nicht in den Strg+Z-Verlauf (verlauf: false):
  // Ein Rückgängig darf den Ausweis nicht zurückdrehen.
  import { invoke } from "@tauri-apps/api/core";
  import Dialog from "./Dialog.svelte";
  import { codeFeld, GRUENDUNGS_CODE } from "../../../gemeinsam/oberflaeche/codeFeld.js";
  import TeamAnfragen from "./TeamAnfragen.svelte";
  import Zahl from "../../../gemeinsam/oberflaeche/Zahl.svelte";
  import { anfragenText } from "./anfragenHinweis.js";
  import * as tm from "./team.js";
  import * as wl from "./weblinks.js";
  import * as anf from "./anfragen.js";
  import * as vs from "./vorschlaege.js";
  import { leeren as buchungenLeeren, kommende as kommendeBuchungen } from "./buchungen.js";
  import * as eingang from "./berichtEingang.js";
  import { teamstandVergessen } from "./teamabgleich.js";
  import { stufe3Paket } from "./stufen.js";
  import { statusText } from "./mitlaufen.js";

  // automatik (aus App.svelte): { status, jetzt(), suchen(), anhalten() } – das
  // automatische Senden dieser Organisation (mitlaufen.js).
  // beitreten(pfad) (aus App.svelte): verschlossene Einladung -> Fenster
  // „Einem Team beitreten“, das eine NEUE Organisation anlegt (D3b).
  // anfragen (aus App.svelte): { liste, gemeldet(liste) } – andere Computer
  // möchten ein weiteres Programm ins Team holen (nur beim Gründer-Computer).
  let { daten, aendern, heute, automatik = null, beitreten: beitretenNeu = null, anfragen = null } = $props();
  let automatikText = $derived(statusText(automatik?.status, daten.team, heute));

  let team = $derived(daten.team ?? null);
  let fenster = $state(null); // "gruenden" | "beitreten" | "einladen" | "code" | "zurueckziehen" | "trennen"
  let code = $state(null); // { code, ablauf } – nur bis das Fenster zugeht, nirgends gespeichert
  let teamName = $state("");
  let geraetName = $state("");
  let gruendungsCode = $state(""); // vom Betreiber des Servers, nirgends gespeichert
  let einladung = $state(null);
  let arbeitet = $state(false);
  let meldung = $state("");
  let hinweis = $state(""); // weder geklappt noch Fehler: „gerade kein Plan da“
  let fehler = $state("");
  let ff = $state({});
  let trotzdem = $state(false); // beim Trennen: offene Sperre bewusst aufgeben

  const teamSetzen = (neu) =>
    aendern(
      (d) => {
        const n = { ...d };
        if (neu) n.team = neu;
        else delete n.team;
        return n;
      },
      { verlauf: false },
    );

  // Neue Verbindung oder getrennt: Links müssen beim (neuen) Server neu
  // angemeldet werden, und der gemerkte Stand des alten Teams gilt nicht mehr.
  const verbindungSetzen = (neu) =>
    aendern(
      (d) => {
        const n = teamstandVergessen(buchungenLeeren(vs.alleUngemeldet(anf.alleUngemeldet(wl.alleUngemeldet(d)))));
        if (neu) n.team = neu;
        else delete n.team;
        return n;
      },
      { verlauf: false },
    );

  function oeffnen(art) {
    meldung = hinweis = fehler = "";
    ff = {};
    teamName = art === "gruenden" ? daten.name : "";
    geraetName = "";
    gruendungsCode = "";
    trotzdem = false;
    fenster = art;
  }
  const schliessen = () => (fenster = null);

  function nameNoetig() {
    ff = {};
    if (!geraetName.trim()) ff.geraet = "Bitte einen Namen für das Gerät eingeben (z. B. „Laptop Dispo“).";
    if (fenster === "gruenden" && !teamName.trim()) ff.team = "Bitte einen Namen für das Team eingeben.";
    if (Object.keys(ff).length) throw new Error("Bitte die markierten Felder ausfüllen.");
  }

  async function gruenden() {
    nameNoetig();
    // Der Team-Schlüssel entsteht genau hier, zusammen mit dem Plan.
    const schluessel = await invoke("team_schluessel_neu");
    const z = await invoke("team_gruenden", { teamUrl: tm.STANDARD.teamUrl, syncAdresse: tm.STANDARD.adresse, teamName: teamName.trim(), geraetName: geraetName.trim(), gruendungsCode: gruendungsCode.trim() });
    gruendungsCode = "";
    await verbindungSetzen(tm.zugangAus(z, heute, tm.neuePlanId(), true, { team_schluessel: schluessel, plan_urheber: true }));
    fenster = null;
    meldung = "Team gegründet. Dieses Gerät ist der Team-Eigentümer und kann weitere Geräte einladen.";
  }

  // Erst die Datei wählen, dann nach dem Gerätenamen fragen.
  async function einladungOeffnen() {
    meldung = hinweis = fehler = "";
    try {
      const pfad = await invoke("einladung_waehlen");
      if (!pfad) return;
      // Verschlossene Dispo-Einladung: eigene, neue Organisation (App.svelte).
      if (await invoke("einladung_ist_versiegelt", { pfad })) {
        if (!beitretenNeu) throw new Error("Einladungen mit Code öffnest du über „Organisation hinzufügen“.");
        return beitretenNeu(pfad);
      }
      // Alte Klartext-Einladung (aus Antrag 3000): in DIESE Planung.
      const e = await invoke("einladung_lesen", { pfad });
      tm.klartextEinladungPruefen(e);
      einladung = e;
      oeffnen("beitreten");
    } catch (e) {
      fehler = e?.message ?? String(e);
    }
  }

  async function beitreten() {
    nameNoetig();
    // Einladung aus Antrag 3000 (ohne Plan): Dieser Computer legt einen
    // eigenen Plan im selben Team an – mit eigenem Team-Schlüssel.
    const schluessel = await invoke("team_schluessel_neu");
    const z = await invoke("einladung_annehmen", { einladung, geraetName: geraetName.trim() });
    await verbindungSetzen(tm.zugangAus(z, heute, tm.neuePlanId(), false, { team_schluessel: schluessel, plan_urheber: true }));
    einladung = null;
    fenster = null;
    meldung = "Mit dem Team verbunden. Die Einladung ist damit verbraucht.";
  }

  async function einladen() {
    nameNoetig();
    const ziel = await invoke("einladung_ziel_waehlen", { geraetName: geraetName.trim() });
    if (!ziel) return; // abgebrochen: Fenster bleibt offen
    // Ältere Verbindungen bekommen hier ihren Team-Schlüssel – gespeichert,
    // bevor er in die Einladung geht.
    const merken = (t) => aendern((d) => tm.schluesselUebernehmen(d, t), { verlauf: false });
    const erg = await tm.einladen(daten, invoke, geraetName.trim(), ziel, merken);
    code = { code: erg.code, ablauf: erg.ablauf };
    fenster = "code";
  }

  /** Was ein Abgleich (team.abgleichen) für Menschen heißt, wenn er nicht geklappt hat. */
  function abgleichFehler(erg) {
    switch (erg?.art) {
      case "konflikt":
        // Die Zeile über den Knöpfen erklärt den Grund schon – hier nur das Ergebnis.
        return "Noch nicht gesendet – überschrieben wurde nichts. Dispo versucht es von selbst gleich wieder.";
      case "zurueckgezogen":
        return "Der Plan liegt nicht mehr auf dem Server – er wurde zurückgezogen. Dieser Computer sendet nichts mehr.";
      case "alter_stand":
        return "Auf dem Server liegt noch ein Plan aus einer älteren Dispo-Version. Der Computer, der das Team gegründet hat, muss ihn einmal neu senden.";
      case "nicht_zu_oeffnen":
        return `Der Stand des Teams lässt sich nicht öffnen: ${erg.grund} Es wurde nichts gesendet.`;
      case "ohne_schluessel":
        return "Diesem Computer fehlt der Team-Schlüssel. Lass dich vom Gerät, das das Team gegründet hat, neu einladen.";
      case "aktuell":
      case "gesendet":
        return "";
      default:
        return "Diese Planung ist mit keinem Team verbunden.";
    }
  }

  // Beigetretener Computer ohne Plan (noch keiner da oder zurückgezogen):
  // von Hand nachsehen, statt bis zu zwei Minuten auf den Takt zu warten.
  let suchenMoeglich = $derived(!!automatik?.suchen && !!team && !team.geteilt_am && !tm.gruender(team) && tm.schluesselOk(team.team_schluessel));
  async function suchen() {
    meldung = hinweis = fehler = "";
    arbeitet = true;
    try {
      const erg = await automatik.suchen();
      if (erg?.art === "kein_plan" || erg?.art === "zurueckgezogen") {
        hinweis = "Gerade liegt kein Plan auf dem Server. Der Computer, der das Team gegründet hat, muss ihn erst teilen. Dispo sucht auch von selbst weiter, etwa alle zwei Minuten.";
        return;
      }
      const grund = abgleichFehler(erg);
      if (grund) throw new Error(grund);
      meldung = "Plan gefunden und übernommen. Ab jetzt hält Dispo ihn automatisch aktuell.";
    } catch (e) {
      fehler = e?.message ?? String(e);
    } finally {
      arbeitet = false;
    }
  }

  async function teilen() {
    meldung = hinweis = fehler = "";
    arbeitet = true;
    try {
      const anzahl = stufe3Paket(daten).termine.length;
      const erstesMal = !daten.team?.geteilt_am;
      // Über die Automatik: dieselbe Warteschlange, keine zwei Sendungen
      // gleichzeitig. Erst holen und einarbeiten, dann senden – überschrieben
      // wird nie (team.abgleichen).
      let erg;
      if (automatik) erg = await automatik.jetzt();
      else {
        const speichernOhne = (fn) => aendern(fn, { verlauf: false });
        erg = await tm.abgleichen({ lesen: () => daten, speichern: speichernOhne, aufruf: invoke, heute, merken: (t) => speichernOhne((d) => tm.teamUebernehmen(d, t)), teilen: true });
      }
      const grund = abgleichFehler(erg);
      if (grund) throw new Error(grund);
      const neu = erg.daten ?? daten; // der gespeicherte Stand danach
      const vomTeam = erg.neu ? ` Vorher ${erg.neu === 1 ? "eine Änderung" : `${erg.neu} Änderungen`} vom Team übernommen (siehe Übersicht).` : "";
      meldung =
        (erg.art === "aktuell"
          ? "Der Plan ist auf dem neuesten Stand – es gab nichts Neues zu senden."
          : `Plan ${erstesMal ? "geteilt" : "gesendet"}: ${anzahl} ${anzahl === 1 ? "fester Termin" : "feste Termine"}.`) +
        vomTeam +
        (erstesMal ? " Ab jetzt hält Dispo den Plan auf dem Server automatisch aktuell." : "");
      // Links und Anfragen hat die Automatik schon mitgemeldet. Blieb etwas
      // offen: noch ein Versuch, damit hier steht, woran es liegt (Fehler hier
      // stoppen das Teilen nicht).
      try {
        const nachher = await tm.linksAbgleichen(neu, invoke, heute, (fn) => aendern(fn, { verlauf: false }));
        const rest = wl.ungemeldet(nachher).length;
        if (rest) meldung += ` ${rest === 1 ? "Ein Link ist" : `${rest} Links sind`} noch nicht beim Server (siehe Team › Links für Mitwirkende).`;
      } catch (e) {
        meldung += ` Links für Mitwirkende noch nicht gemeldet: ${e?.message ?? e}`;
      }
      // Verfügbarkeits-Anfragen ebenso (W4).
      try {
        const nachher = await tm.anfragenAbgleichen(neu, invoke, (fn) => aendern(fn, { verlauf: false }));
        const rest = anf.ungemeldet(nachher).length;
        if (rest) meldung += ` ${rest === 1 ? "Eine Anfrage ist" : `${rest} Anfragen sind`} noch nicht beim Server (siehe Team › Eingang).`;
      } catch (e) {
        meldung += ` Anfragen noch nicht gemeldet: ${e?.message ?? e}`;
      }
    } catch (e) {
      fehler = e?.message ?? String(e);
    } finally {
      arbeitet = false;
    }
  }

  /**
   * Die Automatik für die Dauer von fn festhalten: Keine Sendung darf den Plan
   * mittendrin (oder danach) wieder auf den Server bringen. Freigegeben wird
   * immer – auch nach einem Fehler, sonst bliebe das Mitlaufen aus.
   */
  async function festgehalten(fn) {
    const freigeben = await automatik?.anhalten();
    try {
      return await fn();
    } finally {
      freigeben?.();
    }
  }

  // Vorher die Antworten der Mitwirkenden und die Abendberichte abholen: Der
  // Server löscht sie mit. Klappt das nicht (offline), wird trotzdem
  // zurückgezogen – das ist der Wunsch.
  const zurueckziehen = () => festgehalten(zurueckziehenJetzt);
  async function zurueckziehenJetzt() {
    let stand = daten;
    const speichernOhne = (fn) => aendern(fn, { verlauf: false });
    try {
      stand = await tm.meldungenAbholen(stand, invoke, speichernOhne);
    } catch {
      // weiter
    }
    let ungeoeffnet = 0;
    try {
      const r = await eingang.abholen(stand, invoke, speichernOhne);
      stand = r?.daten ?? stand;
      ungeoeffnet = r?.nichtZuOeffnen ?? 0;
    } catch {
      // weiter
    }
    await teamSetzen(await tm.planZurueckziehen(stand, invoke));
    // Der Server hat auch die Anfragen und Vorschläge gelöscht: beim nächsten Teilen neu melden.
    // Die Raumbuchungen sind dort endgültig weg – die Kopie hier auch.
    await aendern((d) => buchungenLeeren(vs.alleUngemeldet(anf.alleUngemeldet(d))), { verlauf: false });
    fenster = null;
    meldung = "Plan vom Server genommen. Die Verbindung zum Team bleibt.";
    // Was dieser Computer nicht öffnen konnte (Link eines anderen Planungsrechners), ist jetzt auch weg – sagen.
    if (ungeoeffnet) meldung += ` ${ungeoeffnet === 1 ? "Ein Abendbericht ließ" : `${ungeoeffnet} Abendberichte ließen`} sich hier nicht öffnen und ${ungeoeffnet === 1 ? "ist" : "sind"} mit dem Plan gelöscht.`;
  }

  const trennen = () => festgehalten(trennenJetzt);
  async function trennenJetzt() {
    // Offene Sperren zuerst noch melden – nach dem Trennen ginge das nie mehr.
    let stand = daten;
    if (wl.sperreOffen(stand).length) {
      try {
        stand = await tm.linksAbgleichen(stand, invoke, heute, (fn) => aendern(fn, { verlauf: false }));
      } catch {
        // offline: dann entscheidet „Trotzdem trennen“
      }
    }
    const hindernis = wl.trennenHindernis(stand, trotzdem);
    if (hindernis) throw new Error(hindernis);
    await verbindungSetzen(null);
    fenster = null;
    meldung = "Verbindung getrennt. Der Geräte-Ausweis ist auf diesem Computer gelöscht.";
  }
</script>

<section class="karte" aria-labelledby="ei-team">
  <h3 id="ei-team">Team{#if team?.eigentuemer && anfragen?.liste.length}{" "}<Zahl zahl={anfragen.liste.length} text={anfragenText(anfragen.liste.length)} />{/if}</h3>
  <p class="text">{tm.zustandText(team, heute)}</p>
  <p class="text klein" role="status">{automatikText}</p>
  {#if anfragen && team?.eigentuemer}<TeamAnfragen {daten} liste={anfragen.liste} gemeldet={anfragen.gemeldet} />{/if}
  <details class="was klein">
    <summary>Was wird geteilt?</summary>
    <p>Der Plan erst, wenn du zum ersten Mal auf „Plan teilen“ drückst. Danach sendet Dispo jede Änderung daran von selbst (etwa 10 Sekunden nach der letzten Änderung), bis du den Plan zurückziehst oder die Verbindung trennst. Planen mehrere Computer im Team, holt Dispo vor jedem Senden – und sonst alle zwei Minuten – den Stand der anderen und arbeitet ihn ein; überschrieben wird nichts. <b>Lesbar geteilt</b> wird nur, was Mitwirkende sehen sollen:</p>
    <ul>
      <li>die <b>festen Termine des gültigen Plans</b>: Titel, Datum, Zeit, Ort, Hinweis und wer dabei ist (Abteilungen und Personen-Kennungen)</li>
      <li>Rufnamen und Abteilungen der Personen</li>
      <li>Produktionen mit Rollen, Gruppen, Inhaltshinweisen und Kartenlink</li>
      <li>Spielstätten und Räume mit Art, Adresse und Barrierefreiheit, samt Ansprechperson dafür</li>
      <li>für die Links für Mitwirkende – sofort bei jeder Änderung auf der Seite „Links für Mitwirkende“, solange Dispo verbunden ist: je Link nur Person, „gültig bis“ und ein Fingerabdruck (der Link selbst nie lesbar, siehe unten)</li>
      <li>für Verfügbarkeits-Anfragen (Team › Eingang) – ebenfalls sofort: Zeitraum, Frist, wer gefragt ist und die Ansprechperson. Die Antworten der Mitwirkenden (je Tag „kann“, „kann nicht“ oder „vielleicht“, ohne Begründung) liegen dort, bis du die Anfrage beendest</li>
    </ul>
    <p><b>Nur verschlossen, für die Planungsrechner deines Teams:</b> volle Namen, Kontaktdaten und Sperrtermine der Personen, Raumsperren mit ihrem Grund, Entwürfe, Serien, Zeiträume, Arbeitszeit-Regeln, Versionen, Gastspiel-Angaben, Abendberichte (auch die vom Handy im Eingang), Probepläne und Szenen, Verfügbarkeits-Anfragen, welcher Plan wann an wen verschickt wurde (nie Mailadressen, Betreff oder Text), Personengruppen mit Verteileradressen und Leuten von außerhalb (Name und Mailadresse, z. B. Presse) sowie die Links für Mitwirkende selbst und die Schlüssel, mit denen sich Berichte vom Handy öffnen lassen. Sie werden auf diesem Computer mit dem Team-Schlüssel verschlossen; der Server bewahrt nur Zeichensalat auf und kann sie nicht lesen.</p>
    <p><b>Für Brainstorm 3000 auf diesem Computer:</b> Ist es gekoppelt und im selben Team, rechnet Dispo aus dem Team-Schlüssel einen eigenen Schlüssel dafür aus und legt ihn verschlossen in Brainstorms Ordner. Damit teilt Brainstorm Projekte im Team. Den Plan kann es damit nicht öffnen, und der Team-Schlüssel selbst bleibt in Dispo.</p>
    <p>Geht ein Planungsrechner verloren, stelle bitte für alle Mitwirkenden neue Links aus (Team › Links für Mitwirkende).</p>
    <p><b>Auf diesem Computer bleiben:</b> interne Notizen (auch die im Probeplan), Honorare, Gagen, Quittungen, Probenberichte, hier abgeholte Antworten auf Anfragen und der Geräte-Ausweis.</p>
  </details>

  {#if !team}
    <div class="zeile">
      <button class="knopf-2" onclick={() => oeffnen("gruenden")}>Neues Team gründen …</button>
      <button class="knopf-2" onclick={einladungOeffnen}>Einladung öffnen …</button>
    </div>
  {:else if !tm.sendenErlaubt(team)}
    <div class="zeile">
      {@render suchKnopf()}
      <button class="knopf-2" onclick={() => oeffnen("trennen")} disabled={arbeitet}>Verbindung trennen …</button>
    </div>
  {:else}
    {#if !team.geteilt_am && tm.gruender(team)}<p class="text klein">Ab dem ersten Teilen hält Dispo den Plan auf dem Server automatisch aktuell, bis du ihn zurückziehst.</p>{/if}
    {#if !tm.gruender(team)}
      <p class="text klein">
        <!-- Nach dem Zurückziehen sagt das schon die Zeile darüber – nicht doppelt. -->
        {team.geteilt_am ? "Dieser Computer plant mit: Er holt die Änderungen der anderen und sendet seine eigenen." : automatik?.status?.art === "zurueckgezogen" ? "" : "Teilt der Computer, der das Team gegründet hat, den Plan, holt Dispo ihn von selbst."}
        Links für Mitwirkende, Verfügbarkeits-Anfragen, Terminvorschläge und Abendberichte vom Handy gehen auch von hier aus. „Plan zurückziehen“ geht nur auf dem Computer, der das Team gegründet hat.
      </p>
    {/if}
    <div class="zeile">
      {#if team.geteilt_am || tm.gruender(team)}<button class="knopf" onclick={teilen} disabled={arbeitet}>{arbeitet ? "Bitte warten …" : team.geteilt_am ? "Senden und holen" : "Plan teilen"}</button>{/if}
      {@render suchKnopf()}
      {#if team.eigentuemer}<button class="knopf-2" onclick={() => oeffnen("einladen")} disabled={arbeitet}>Gerät einladen …</button>{/if}
      {#if team.geteilt_am && tm.gruender(team)}<button class="knopf-2" onclick={() => oeffnen("zurueckziehen")} disabled={arbeitet}>Plan zurückziehen …</button>{/if}
      <button class="knopf-2" onclick={() => oeffnen("trennen")} disabled={arbeitet}>Verbindung trennen …</button>
    </div>
  {/if}

  <div role="status">
    {#if meldung}<p class="erfolg">{meldung}</p>{/if}
    {#if hinweis}<p class="hinweis nachsehen">{hinweis}</p>{/if}
  </div>
  {#if fehler}<div class="fehler" role="alert">{fehler}</div>{/if}
</section>

{#if fenster === "gruenden"}
  <Dialog titel="Neues Team gründen" speichern={gruenden} {schliessen} knopf="Team gründen">
    <p class="text">Dispo meldet sich beim Team-Server an und bekommt einen Geräte-Ausweis. Der Ausweis liegt verschlüsselt in dieser Planung.</p>
    <div class="feld">
      <label for="tv-team">Name des Teams</label>
      <input id="tv-team" bind:value={teamName} autocomplete="off" aria-invalid={!!ff.team} aria-describedby={ff.team ? "tv-team-f" : undefined} />
      {#if ff.team}<p class="fehlertext" id="tv-team-f">{ff.team}</p>{/if}
    </div>
    {@render geraetFeld("Name dieses Geräts")}
    <div class="feld">
      <label for="tv-gcode">Gründungs-Code (falls du einen hast)</label>
      <input id="tv-gcode" bind:value={gruendungsCode} use:codeFeld={GRUENDUNGS_CODE} autocomplete="off" spellcheck="false" aria-describedby="tv-gcode-h" />
      <p class="text klein" id="tv-gcode-h">Den Code bekommst du vom Betreiber des Team-Servers. Er gilt für ein einziges neues Team.</p>
    </div>
  </Dialog>
{:else if fenster === "beitreten"}
  <Dialog titel="Einem Team beitreten" speichern={beitreten} {schliessen} knopf="Beitreten">
    <p class="text">Die Einladung ist in Ordnung{einladung?.ablauf ? ` (gültig bis ${einladung.ablauf.slice(0, 10).split("-").reverse().join(".")})` : ""}. Sie lässt sich nur einmal benutzen.</p>
    <p class="text klein">Team-Server: <b>{einladung?.sync_adresse}</b>{einladung?.sync_adresse !== tm.STANDARD.adresse ? " – nicht der übliche Server. Nur beitreten, wenn du diesem Server vertraust." : ""}</p>
    {@render geraetFeld("Name dieses Geräts")}
  </Dialog>
{:else if fenster === "einladen"}
  <Dialog titel="Gerät einladen" speichern={einladen} {schliessen} knopf="Einladung speichern …">
    <p class="text">Dispo speichert eine Einladungs-Datei und zeigt dir danach einen Code. Auf dem neuen Gerät: gleich auf dem Startbildschirm „Einladung öffnen …“ (oder, wenn dort schon eine Planung offen ist, Organisation hinzufügen › „Einladung öffnen …“), dann den Code eingeben. Dispo legt dort eine neue Organisation an, die mit diesem Team plant. Einladen kann nur das Gerät, das das Team gegründet hat.</p>
    {@render geraetFeld("Name des neuen Geräts")}
  </Dialog>
{:else if fenster === "code"}
  <Dialog titel="Code für die Einladung" speichern={async () => { code = null; fenster = null; }} schliessen={() => { code = null; fenster = null; }} knopf="Fertig – Code ist notiert" ohneAbbrechen>
    <p class="text">Die Einladung ist gespeichert{code?.ablauf ? ` und gilt bis ${code.ablauf.slice(0, 10).split("-").reverse().join(".")}` : ""}. Sie ist mit diesem Code verschlossen:</p>
    <p class="code" aria-label={`Code: ${(code?.code ?? "").split("").join(" ")}`}>{code?.code}</p>
    <p class="text"><b>Gib den Code auf einem anderen Weg weiter als die Datei</b> – zum Beispiel am Telefon oder persönlich, nicht in derselben Mail. Wer Datei und Code zusammen hat, kann einmal beitreten und den gemeinsamen Plan lesen.</p>
    <p class="hinweis">Dispo zeigt den Code nur jetzt. Ist er verloren, erstelle einfach eine neue Einladung. Die Datei bitte nach dem Beitreten löschen.</p>
  </Dialog>
{:else if fenster === "zurueckziehen"}
  <Dialog titel="Plan zurückziehen?" speichern={zurueckziehen} {schliessen} knopf="Ja, zurückziehen">
    <p class="text">Der geteilte Plan wird vom Server gelöscht – auch für die anderen Geräte im Team –, ebenso alle Verfügbarkeits-Anfragen samt Antworten, die Abendberichte im Briefkasten und die Raumbuchungen vom Handy. Die Links für Mitwirkende zeigen dann nichts mehr. Deine Planung auf diesem Computer bleibt, wie sie ist.</p>
    {#if kommendeBuchungen(daten, heute).length}<p class="hinweis"><b>Raumbuchungen:</b> {kommendeBuchungen(daten, heute).length === 1 ? "Eine kommende Buchung fällt" : `${kommendeBuchungen(daten, heute).length} kommende Buchungen fallen`} damit weg, auch in Dispo – und kommen beim nächsten Teilen nicht wieder. Sag den Leuten am besten Bescheid.</p>{/if}
    <p class="text">Die Antworten und Abendberichte holt Dispo vorher noch ab (Berichte, die nur ein anderer Planungsrechner öffnen kann, gehen dabei verloren). Teilst du den Plan später wieder, gehen die offenen Anfragen neu hinaus und fangen ohne Antworten an – was noch nicht übernommen ist, ist dann hier weg.</p>
  </Dialog>
{:else if fenster === "trennen"}
  <Dialog titel="Verbindung trennen?" speichern={trennen} {schliessen} knopf="Ja, trennen">
    <p class="text">Der Geräte-Ausweis wird aus dieser Planung gelöscht. Wieder verbinden geht nur mit einer neuen Einladung.</p>
    {#if team?.eigentuemer}<p class="hinweis"><b>Achtung:</b> Dieses Gerät hat das Team gegründet und ist das einzige, das Einladungen ausstellen kann. Nach dem Trennen kann niemand mehr ein Gerät in dieses Team einladen – auch dieses nicht.</p>{/if}
    {#if team?.geteilt_am}<p class="hinweis">Der geteilte Plan bleibt auf dem Server. Wenn er weg soll: vorher „Plan zurückziehen“.{#if kommendeBuchungen(daten, heute).length} Raumbuchungen vom Handy gelten dort weiter, dieses Gerät zeigt sie dann aber nicht mehr.{/if}</p>{/if}
    {#if wl.sperreOffen(daten).length}
      <div class="warnung" role="alert">
        <b>Sperre noch nicht beim Server:</b> {wl.namenVon(daten, wl.sperreOffen(daten))}. Dispo versucht sie beim Trennen noch zu melden. Klappt das nicht,
        funktionieren diese alten Links weiter, bis sie ablaufen – und dieses Gerät kann sie danach nicht mehr sperren.
      </div>
      <label class="haken"><input type="checkbox" bind:checked={trotzdem} /> Trotzdem trennen, auch wenn die Sperre nicht ankommt</label>
    {/if}
    {#if wl.angemeldet(daten).length}<p class="hinweis"><b>Links für Mitwirkende:</b> {wl.angemeldet(daten).length} {wl.angemeldet(daten).length === 1 ? "Link bleibt" : "Links bleiben"} gültig, bis {wl.angemeldet(daten).length === 1 ? "er abläuft" : "sie ablaufen"}. Nach dem Trennen kann dieses Gerät sie nicht mehr sperren. Wenn sie nicht mehr gelten sollen: vorher unter Team › Links für Mitwirkende sperren.</p>{/if}
  </Dialog>
{/if}

{#snippet suchKnopf()}
  {#if suchenMoeglich}<button class="knopf" onclick={suchen} disabled={arbeitet}>{arbeitet ? "Sucht …" : "Nach Plan suchen"}</button>{/if}
{/snippet}

{#snippet geraetFeld(beschriftung)}
  <div class="feld">
    <label for="tv-geraet">{beschriftung}</label>
    <input id="tv-geraet" bind:value={geraetName} autocomplete="off" placeholder="z. B. Laptop Dispo" aria-invalid={!!ff.geraet} aria-describedby={ff.geraet ? "tv-geraet-f" : undefined} />
    {#if ff.geraet}<p class="fehlertext" id="tv-geraet-f">{ff.geraet}</p>{/if}
  </div>
{/snippet}

<style>
  h3{font-size:var(--fs-md);margin:0 0 8px}
  .text{max-width:680px;line-height:1.5;margin:0 0 10px}
  .klein{font-size:var(--fs-sm)}
  .code{font-family:ui-monospace,Consolas,monospace;font-size:var(--fs-xl, 1.6rem);font-weight:700;letter-spacing:.08em;color:var(--n-text);margin:4px 0 14px;user-select:all}
  .karte{background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius);padding:14px 16px;margin:12px 0;max-width:760px}
  .zeile{display:flex;flex-wrap:wrap;gap:8px;margin-top:6px}
  .was{max-width:680px;margin:0 0 12px;line-height:1.45}
  .was summary{cursor:pointer;color:var(--n-text-2);font-weight:600}
  .was p{margin:6px 0}
  .was ul{margin:4px 0;padding-left:20px}
  .erfolg{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text);border-radius:var(--radius);padding:8px 10px;font-size:var(--fs-sm);margin:12px 0 0;max-width:680px;overflow-wrap:anywhere}
  .nachsehen{margin:12px 0 0;max-width:680px}
  .fehler{margin-top:12px;max-width:680px}
  .warnung{background:var(--sig-warnung-bg);color:var(--sig-warnung-text);border:1px solid var(--sig-warnung-rand);border-radius:var(--radius);padding:10px 12px;margin:0 0 10px;line-height:1.5}
  .haken{display:flex;gap:8px;align-items:flex-start;margin:0 0 12px;line-height:1.4}
</style>
