<script>
  // Seite „Eingang“ (Team): Verfügbarkeit anfragen (W4a) und die Antworten
  // der Mitwirkenden ansehen (W4b), Zu- und Absagen auf Terminvorschläge
  // (Zusagen einholen, V4 – angelegt werden sie im Termin-Fenster). Abgeholt wird beim Öffnen der Seite und
  // mit „Antworten abholen“. Teil des Plans werden sie erst nach
  // „Übernehmen“ (W4b-2) – bis dahin ändern sie nichts.
  // Dazu Raumbuchungen vom Handy ansehen und absagen (R4, buchungen.js).
  //
  // Ist Dispo mit einem Team verbunden, geht jede Änderung sofort an den
  // Server (stufen.js: anfrageMeldung – Zeitraum, Frist, Kennungen; kein
  // Freitext). Klappt das nicht (offline), bleibt sie sichtbar „offen“ und die
  // Automatik (mitlaufen.js) holt es nach.
  //
  // Jeder Planungsrechner meldet und holt selbst (D3b-5d, Vorschläge D3b-5e). Die Antworten liegen
  // darum nur dort, wo sie abgeholt wurden – die Seite sagt dazu, wenn hier
  // noch keine sind.
  //
  // Änderungen hier kommen nicht in den Strg+Z-Verlauf (verlauf: false):
  // Eine Anfrage, die schon am Handy steht, soll nicht still verschwinden.
  import { invoke } from "@tauri-apps/api/core";
  import { onMount, tick } from "svelte";
  import Dialog from "./Dialog.svelte";
  import * as anf from "./anfragen.js";
  import * as vs from "./vorschlaege.js";
  import * as tm from "./team.js";
  import { datumDeutsch } from "./bestand.js";
  import { tagPlus, terminTitel, tagText, zeitText } from "./termine.js";
  import * as eingang from "./berichtEingang.js";
  import * as bu from "./buchungen.js";
  import * as kf from "./konflikte.js";
  import BuchungFenster from "./BuchungFenster.svelte";
  import { linkVon, status as linkStatus } from "./weblinks.js";

  let { daten, aendern, heute } = $props();

  const speichern = (fn) => aendern(fn, { verlauf: false });
  const nachName = (a, b) => a.rufname.localeCompare(b.rufname, "de");

  let verbunden = $derived(tm.verbunden(daten));
  let offen = $derived(anf.offeneAnfragen(daten).toSorted((a, b) => a.von_datum.localeCompare(b.von_datum)));
  let beendet = $derived(anf.beendeteAnfragen(daten).toSorted((a, b) => b.beendet_am.localeCompare(a.beendet_am)));
  let personen = $derived((daten.personen ?? []).filter((p) => !p.archiviert).toSorted(nachName));
  let produktionen = $derived((daten.produktionen ?? []).filter((p) => !p.archiviert && (p.besetzung ?? []).some((b) => b.person_id)));
  let hatLink = $derived(new Set(personen.filter((p) => linkStatus(daten, linkVon(daten, p.id), heute) === "aktiv").map((p) => p.id)));
  // Anfragen gehen erst nach „Plan teilen“ an den Server (team.js).
  let geteilt = $derived(tm.mitwirkendeErlaubt(daten.team));
  // Beigetreten: Teilen muss hier ein anderer (der Gründer-Rechner).
  let beigetreten = $derived(verbunden && !tm.gruender(daten.team));
  let ungemeldet = $derived(geteilt ? anf.ungemeldet(daten) : []);

  let fenster = $state(null); // { art: "neu"|"aendern"|"beenden"|"entfernen", a }
  let entwurf = $state(null);
  let versucht = $state(false);
  let meldung = $state("");
  let melde = $state(false);
  let meldeFehler = $state("");
  let produktionWahl = $state("");

  let feldFehler = $derived(entwurf && versucht ? anf.anfragePruefen(daten, entwurf, heute, fenster?.a ?? null).fehler : {});

  /** Vorschlag: der nächste Monat, Frist in zwei Wochen (höchstens bis Ende). */
  function vorschlag() {
    const [j, m] = heute.split("-").map(Number);
    const jn = m === 12 ? j + 1 : j;
    const mn = m === 12 ? 1 : m + 1;
    const von = `${jn}-${String(mn).padStart(2, "0")}-01`;
    const naechster = mn === 12 ? `${jn + 1}-01-01` : `${jn}-${String(mn + 1).padStart(2, "0")}-01`;
    const bis = tagPlus(naechster, -1);
    const frist = tagPlus(heute, 14) > bis ? bis : tagPlus(heute, 14);
    return { von_datum: von, bis_datum: bis, frist, halbtage: false, person_ids: [...hatLink], ansprech_id: "" };
  }

  function oeffnen(art, a = null) {
    meldung = meldeFehler = "";
    versucht = false;
    produktionWahl = "";
    entwurf =
      art === "neu"
        ? vorschlag()
        : art === "aendern"
          ? { von_datum: a.von_datum, bis_datum: a.bis_datum, frist: a.frist, halbtage: !!a.halbtage, person_ids: [...a.person_ids], ansprech_id: a.ansprech_id ?? "" }
          : null;
    fenster = { art, a };
  }
  const schliessen = () => {
    fenster = null;
    entwurf = null;
  };

  /** Offene Änderungen beim Server melden (wenn verbunden). */
  async function melden(stand = daten) {
    if (!tm.anfragenNoetig(stand)) return;
    melde = true;
    meldeFehler = "";
    try {
      const nachher = await tm.anfragenAbgleichen(stand, invoke, speichern);
      const rest = anf.ungemeldet(nachher).length;
      if (rest) meldeFehler = `${rest === 1 ? "Eine Änderung" : `${rest} Änderungen`} hat der Server nicht angenommen. Bitte später nochmal „Jetzt melden“.`;
    } catch (e) {
      meldeFehler = `Noch nicht beim Server gemeldet: ${e?.message ?? e}`;
    } finally {
      melde = false;
    }
  }

  async function ausfuehren() {
    const { art, a } = fenster;
    let neu;
    if (art === "neu" || art === "aendern") {
      versucht = true;
      const { fehler } = anf.anfragePruefen(daten, entwurf, heute, a);
      if (Object.keys(fehler).length) throw new Error("Bitte die markierten Angaben prüfen.");
      const f = $state.snapshot(entwurf);
      neu = await speichern((d) => (art === "neu" ? anf.anfrageAnlegen(d, f, heute) : anf.anfrageAendern(d, a.id, f, heute)));
      meldung = art === "neu" ? "Anfrage angelegt." : "Anfrage geändert.";
    } else if (art === "vergleich") {
      const e = fenster.e;
      const w = $state.snapshot(wahl);
      await aendern((d) => eingang.zusammenfuehren(d, e.id, w, new Date().toISOString()));
      berichtMeldung = `Abendbericht für ${abendText(e)} zusammengeführt (Seite Berichte). Strg+Z macht es rückgängig.`;
      schliessen();
      await tick();
      document.getElementById("eb-titel")?.focus();
      return;
    } else if (art === "verwerfen") {
      const e = fenster.e;
      await speichern((d) => eingang.verwerfen(d, e.id, new Date().toISOString()));
      berichtMeldung = `Abendbericht für ${abendText(e)} verworfen.`;
      schliessen();
      // Der Knopf, der den Dialog geöffnet hat, ist weg: Fokus auf die Überschrift.
      await tick();
      document.getElementById("eb-titel")?.focus();
      return;
    } else if (art === "vs-beenden" || art === "vs-entfernen") {
      const v = fenster.v;
      const titel = vsTitel(v);
      await speichern((d) => (art === "vs-beenden" ? vs.vorschlagBeenden(d, v.id, heute) : vs.vorschlagEntfernen(d, v.id, verbunden, heute)));
      vsMeldung = art === "vs-beenden" ? `Terminvorschlag für ${titel} beendet. Der Termin bleibt ein Entwurf.` : `Terminvorschlag für ${titel} aus der Liste entfernt.`;
      schliessen();
      // Der Knopf ist weg (der Eintrag ist gewandert): Fokus auf die Überschrift.
      await tick();
      document.getElementById("ev-titel")?.focus();
      // Beim Server löscht ihn die Automatik, sobald es das Team weiß (team.js).
      return;
    } else if (art === "beenden") {
      neu = await speichern((d) => anf.anfrageBeenden(d, a.id, heute));
      meldung = "Anfrage beendet.";
    } else {
      neu = await speichern((d) => anf.anfrageEntfernen(d, a.id, verbunden));
      meldung = "Anfrage aus der Liste entfernt.";
    }
    schliessen();
    melden(neu); // nicht abwarten: die Seite zeigt den Stand
  }

  // ---- Antworten abholen (W4b) ----
  let hole = $state(false);
  let holFehler = $state("");
  // In dieser Sitzung zuletzt geholt: zählt auch, wenn es nur Raumbuchungen gibt.
  let geholtUm = $state("");
  let abgeholt = $derived(
    [...(daten.anfragen ?? []), ...(daten.vorschlaege ?? [])]
      .map((a) => a.abgeholt_am ?? "")
      .concat(geholtUm)
      .sort()
      .at(-1) ?? "",
  );

  async function abholen() {
    if (!geteilt) return;
    hole = true;
    holFehler = "";
    berichtHinweis = "";
    let stand = daten;
    try {
      stand = await tm.meldungenAbholen(daten, invoke, speichern);
      geholtUm = new Date().toISOString();
    } catch (e) {
      const text = String(e?.message ?? e);
      holFehler = /\b404\b/.test(text)
        ? "Der Server kann noch keine Antworten liefern (die neue Server-Version ist noch nicht aufgespielt)."
        : `Antworten nicht abgeholt: ${text}`;
    }
    // Abendberichte (W5-4): erst in den Tresor, dann ans Team, dann meldet die Automatik „abgeholt“.
    try {
      const r = await eingang.abholen(stand, invoke, speichern);
      if (r) berichtHinweis = berichtHinweisText(r);
    } catch (e) {
      const text = String(e?.message ?? e);
      berichtHinweis = /\b404\b/.test(text)
        ? "Der Server kann noch keine Abendberichte liefern (die neue Server-Version ist noch nicht aufgespielt)."
        : `Abendberichte nicht abgeholt: ${text}`;
    } finally {
      hole = false;
    }
  }

  // ---- Terminvorschläge (Zusagen einholen, V4) ----
  // Gemeldet werden sie von der Automatik (mitlaufen.js) – auch wenn der
  // Termin anderswo verschoben wird. Hier nur: ansehen, beenden, entfernen und
  // „Jetzt melden“, wenn etwas hängt.
  const nachTermin = (v) => vs.terminVon(daten, v)?.datum ?? "9999";
  let vsLaufend = $derived((daten.vorschlaege ?? []).filter((v) => vs.laeuft(vs.zustand(daten, v, heute))).toSorted((a, b) => nachTermin(a).localeCompare(nachTermin(b))));
  let vsBeendet = $derived((daten.vorschlaege ?? []).filter((v) => !vs.laeuft(vs.zustand(daten, v, heute))).toSorted((a, b) => nachTermin(b).localeCompare(nachTermin(a))));
  let vsZuMelden = $derived(geteilt ? vs.zuMelden(daten, heute) : []);
  let vsAbgelehnt = $derived(geteilt ? (daten.vorschlaege ?? []).filter((v) => vs.abgelehnt(daten, v, heute)) : []);
  let vsMeldung = $state("");
  let vsFehler = $state("");
  let vsMelde = $state(false);
  let vsWartet = $state(false); // „Jetzt melden“ gedrückt, aber erst muss der Plan ans Team

  function vsTitel(v) {
    const t = vs.terminVon(daten, v);
    return t ? `${tagText(t.datum)} · ${terminTitel(daten, t)}` : "Termin gibt es nicht mehr";
  }
  const vsZeit = (t) => (t?.von && t?.bis ? `${zeitText(t)} Uhr` : t?.von ? `ab ${t.von} Uhr` : "");
  const namenListe = (ids) => ids.map(personName).join(", ");
  const kuerzen = (s) => (s.length > 80 ? `${s.slice(0, 79)}…` : s);

  async function vsMelden() {
    const stand = daten;
    vsFehler = "";
    if (!tm.vorschlaegeNoetig(stand, heute)) {
      // Ungemeldet, aber noch nicht beim Team (team.js, vorschlaegeOffen).
      vsWartet = true;
      return;
    }
    vsMelde = true;
    vsMeldung = "";
    try {
      const nachher = await tm.vorschlaegeAbgleichen(stand, invoke, speichern, heute);
      const rest = tm.vorschlaegeOffen(nachher, heute).length;
      if (rest) vsFehler = `${rest === 1 ? "Ein Vorschlag ist" : `${rest} Vorschläge sind`} noch nicht beim Server. Bitte später nochmal „Jetzt melden“.`;
    } catch (e) {
      const text = String(e?.message ?? e);
      vsFehler = /\b404\b/.test(text) ? "Der Server kann noch keine Terminvorschläge annehmen (die neue Server-Version ist noch nicht aufgespielt)." : `Noch nicht beim Server gemeldet: ${text}`;
    } finally {
      vsMelde = false;
    }
  }
  // Erinnerungs-Satz (V4b): in die Zwischenablage; klappt das nicht, steht er
  // zum Markieren und Kopieren unter dem Vorschlag.
  let erinnerung = $state(null); // { id, text }
  async function erinnerungKopieren(v) {
    vsMeldung = vsFehler = "";
    erinnerung = null;
    const text = vs.erinnerungText(daten, v, heute);
    try {
      await navigator.clipboard.writeText(text);
      vsMeldung = `Erinnerung kopiert – zum Einfügen in Messenger oder Mail: „${text}“`;
    } catch {
      erinnerung = { id: v.id, text };
      await tick();
      const feld = document.getElementById("vs-erinnerung");
      feld?.focus();
      feld?.select();
    }
  }

  function vsOeffnen(art, v) {
    vsMeldung = vsFehler = "";
    vsWartet = false;
    entwurf = null;
    fenster = { art, v };
  }

  // ---- Raumbuchungen vom Handy (R4) ----
  let buMoeglich = $derived(bu.moeglich(daten));
  let buKommende = $derived(bu.kommende(daten, heute));
  let buAbgesagte = $derived(bu.abgesagte(daten, heute));
  // Buchungen, auf deren Zeit auch ein Termin liegt (offene Warnung).
  let buTermin = $derived(new Set(kf.offene(kf.konflikte(daten)).map((w) => w.buchung_id).filter(Boolean)));
  let buFenster = $state(null);
  let buMeldung = $state("");
  async function buFertig(text) {
    buFenster = null;
    buMeldung = text;
    await tick(); // der Knopf ist weg: Fokus auf die Überschrift
    document.getElementById("er-titel")?.focus();
  }

  // ---- Abendberichte vom Handy (W5-4) ----
  let berichtHinweis = $state("");
  // Nach Datum des Abends; Berichte ohne Termin (gelöscht) ans Ende.
  let offeneBerichte = $derived(eingang.offene(daten).toSorted((a, b) => (eingang.termin(daten, a)?.datum ?? "9999").localeCompare(eingang.termin(daten, b)?.datum ?? "9999")));
  let erledigteBerichte = $derived(eingang.erledigte(daten).toSorted((a, b) => b.erledigt_am.localeCompare(a.erledigt_am)));
  let berichtMeldung = $state("");
  let berichtFehler = $state("");

  function berichtHinweisText(r) {
    const saetze = [];
    if (r.nichtZuOeffnen)
      saetze.push(
        `${r.nichtZuOeffnen === 1 ? "Ein Abendbericht lässt" : `${r.nichtZuOeffnen} Abendberichte lassen`} sich auf diesem Computer nicht öffnen – vermutlich fehlt hier noch der Stand eines anderen Planungsrechners, der den Link ausgestellt hat. Er bleibt auf dem Server (höchstens etwa zwei Monate).`,
      );
    if (r.kaputt) saetze.push(`${r.kaputt === 1 ? "Ein Abendbericht war beschädigt und wurde" : `${r.kaputt} Abendberichte waren beschädigt und wurden`} nicht in den Eingang gelegt.`);
    if (r.meldeFehler) saetze.push(`Dem Server konnte noch nicht gemeldet werden, dass die Berichte hier sind (${r.meldeFehler}). Das holt Dispo von selbst nach.`);
    return saetze.join(" ");
  }

  const personName = (id) => (daten.personen ?? []).find((p) => p.id === id)?.rufname ?? "(Person gibt es nicht mehr)";
  function abendText(e) {
    const t = eingang.termin(daten, e);
    return t ? `${datumDeutsch(t.datum)} · ${terminTitel(daten, t)}` : "Termin gibt es nicht mehr";
  }
  async function berichtUebernehmen(e) {
    berichtFehler = berichtMeldung = "";
    try {
      await aendern((d) => eingang.uebernehmen(d, e.id, new Date().toISOString()));
      berichtMeldung = `Abendbericht für ${abendText(e)} übernommen (Seite Berichte). Strg+Z macht es rückgängig.`;
      // Der Knopf ist jetzt weg: Fokus auf die Überschrift, damit er nicht ins Leere fällt.
      await tick();
      document.getElementById("eb-titel")?.focus();
    } catch (x) {
      berichtFehler = String(x?.message ?? x);
    }
  }
  async function berichtWiederOeffnen(e) {
    berichtFehler = berichtMeldung = "";
    try {
      await speichern((d) => eingang.wiederOeffnen(d, e.id));
      berichtMeldung = `Der Abendbericht für ${abendText(e)} liegt wieder bei den neuen.`;
      await tick();
      document.getElementById("eb-titel")?.focus();
    } catch (x) {
      berichtFehler = String(x?.message ?? x);
    }
  }
  // Schon ein Bericht da (W5-4b): Feld für Feld. wahl = { feld: "alt"|"neu" }.
  let wahl = $state({});
  let vergleichZeilen = $derived(fenster?.art === "vergleich" ? (eingang.vergleich(daten, fenster.e) ?? []) : []);
  function vergleichen(e) {
    berichtFehler = berichtMeldung = "";
    wahl = {};
    fenster = { art: "vergleich", e };
  }
  const namenVon = (art) => vergleichZeilen.filter((z) => z.art === art);

  function verwerfenFragen(e) {
    berichtFehler = berichtMeldung = "";
    fenster = { art: "verwerfen", e };
  }
  const ZEIT_ZEILEN = [
    ["einlass", "Einlass"],
    ["beginn", "Beginn"],
    ["pause_von", "Pause von"],
    ["pause_bis", "Pause bis"],
    ["ende", "Ende"],
  ];
  onMount(abholen);

  /** Server-Zeit "JJJJ-MM-TT HH:MM:SS" (UTC) bzw. ISO -> "29.11.2026, 14:03" (Ortszeit) */
  function zeitpunkt(s) {
    const d = new Date(/Z$|[+-]\d\d:\d\d$/.test(s) ? s : String(s).replace(" ", "T") + "Z");
    if (Number.isNaN(d.getTime())) return "";
    const zwei = (n) => String(n).padStart(2, "0");
    return `${zwei(d.getDate())}.${zwei(d.getMonth() + 1)}.${d.getFullYear()}, ${zwei(d.getHours())}:${zwei(d.getMinutes())}`;
  }
  const felder = (antworten, wert) => antworten.filter((x) => x.wert === wert).map(anf.feldText).join(", ");
  const klaeren = (a, p) => speichern((d) => anf.klaerenUmschalten(d, a.id, p.id));

  // „Übernehmen“ (W4b-2): Antworten werden Sperrtermine. Das ändert den Plan
  // und geht darum in den Strg+Z-Verlauf (aendern ohne verlauf:false).
  let uebernahmeMeldung = $state("");
  let uebernahmeFehler = $state("");
  async function uebernehmen(a, p) {
    uebernahmeFehler = "";
    try {
      const neu = await aendern((d) => anf.uebernehmen(d, a.id, p.id));
      const zahl = anf.istSperren((neu?.personen ?? []).find((x) => x.id === p.id), a).length;
      uebernahmeMeldung = `${p.rufname}: übernommen – ${zahl === 1 ? "1 Sperrtermin" : `${zahl} Sperrtermine`} aus dieser Anfrage. Strg+Z macht es rückgängig.`;
      // Der Knopf ist jetzt weg: Fokus auf „Klären“ derselben Person, damit er nicht ins Leere fällt.
      await tick();
      document.querySelector(`[data-klaeren="${a.id}|${p.id}"]`)?.focus();
    } catch (e) {
      uebernahmeFehler = String(e?.message ?? e);
    }
  }
  async function uebernommeneEntfernen(a, p) {
    uebernahmeFehler = "";
    try {
      await aendern((d) => anf.uebernommeneEntfernen(d, a.id, p.id));
      uebernahmeMeldung = `${p.rufname}: die aus dieser Anfrage übernommenen Sperrtermine sind entfernt. Strg+Z macht es rückgängig.`;
      await tick();
      document.getElementById(`antw-${a.id}`)?.focus();
    } catch (e) {
      uebernahmeFehler = String(e?.message ?? e);
    }
  }
  async function alleUebernehmen(a) {
    uebernahmeFehler = "";
    const zahl = anf.nochZuUebernehmen(daten, a).length;
    try {
      await aendern((d) => anf.alleUebernehmen(d, a.id));
      uebernahmeMeldung = `Antworten von ${zahl} Personen übernommen. Strg+Z macht es rückgängig.`;
    } catch (e) {
      uebernahmeFehler = String(e?.message ?? e);
    }
  }

  function alleMitLink() {
    entwurf.person_ids = personen.filter((p) => hatLink.has(p.id)).map((p) => p.id);
  }
  function besetzungDazu() {
    const p = produktionen.find((x) => x.id === produktionWahl);
    if (!p) return;
    const dazu = (p.besetzung ?? []).map((b) => b.person_id).filter((id) => id && personen.some((x) => x.id === id));
    entwurf.person_ids = [...new Set([...entwurf.person_ids, ...dazu])];
    produktionWahl = "";
  }

  const TITEL = { "vs-beenden": "Terminvorschlag beenden?", "vs-entfernen": "Aus der Liste entfernen?", vergleich: "Mit dem vorhandenen Bericht zusammenführen", verwerfen: "Abendbericht verwerfen?", neu: "Verfügbarkeit anfragen", aendern: "Anfrage ändern", beenden: "Anfrage beenden?", entfernen: "Aus der Liste entfernen?" };
  const KNOPF = { "vs-beenden": "Ja, beenden", "vs-entfernen": "Ja, entfernen", vergleich: "Zusammenführen", verwerfen: "Ja, verwerfen", neu: "Anfrage anlegen", aendern: "Speichern", beenden: "Ja, beenden", entfernen: "Ja, entfernen" };
</script>

<div class="seitenkopf">
  <h1 tabindex="-1">Eingang</h1>
</div>

{#if geteilt}
  <div class="abholen">
    <button class="knopf-2" onclick={abholen} disabled={hole}>{hole ? "Hole Antworten und Berichte …" : "Antworten und Berichte abholen"}</button>
    <span class="leise klein" role="status">{hole ? "" : abgeholt ? `Zuletzt abgeholt: ${zeitpunkt(abgeholt)}` : ""}</span>
  </div>
  {#if holFehler}<div class="fehler" role="alert">{holFehler}</div>{/if}
{/if}

<!-- Antworten holt jeder Planungsrechner selbst. Hat dieser hier noch keine, darf nicht „0 haben geantwortet“
     dastehen; hat ein anderer die Anfrage beendet, geht das Übernehmen nur dort (anfragen.js, ANDERSWO). -->
{#snippet antworten(a, beendetSchon)}
  {@const u = anf.uebersicht(daten, a, heute)}
  {@const alle = u.geantwortet.length + u.fehlt.length + u.keinLink.length}
  {@const offenZahl = anf.nochZuUebernehmen(daten, a).length}
  <div class="antworten" id={`antw-${a.id}`} tabindex="-1">
    <div class="person-kopf">
      <p class="stand">
        {#if !a.abgeholt_am}
          {a.antworten_anderswo ? "Auf diesem Computer wurden dazu keine Antworten abgeholt." : "Auf diesem Computer noch keine Antworten abgeholt."}
        {:else}<b>{u.geantwortet.length} von {alle}</b> {alle === 1 ? "hat" : "haben"} geantwortet{#if !beendetSchon && u.fehlt.length}{` · fehlt noch: ${anf.namen(u.fehlt)}`}{/if}{/if}
      </p>
      {#if offenZahl > 1}
        <button class="knopf-2" onclick={() => alleUebernehmen(a)}>Alle übernehmen ({offenZahl})</button>
      {/if}
    </div>
    {#if a.antworten_anderswo}<p class="stand">{anf.ANDERSWO}{#if a.abgeholt_am}{` Hier steht, was dieser Computer am ${zeitpunkt(a.abgeholt_am)} zuletzt abgeholt hat.`}{/if}</p>{/if}
    {#if !beendetSchon && u.keinLink.length}
      <p class="stand alt">Ohne gültigen Link (können nicht antworten): {anf.namen(u.keinLink)}</p>
    {/if}
    {#if u.ohneAntworten.length}
      <!-- Übernommene Sperren ohne passende Antworten: nie still löschen, nur auf ausdrücklichen Wunsch. -->
      <div class="ohne-antworten">
        <p class="stand alt">
          Schon übernommen, aber hier gerade keine Antworten (mehr) – z. B. nach „Plan zurückziehen“, wenn die Person nicht mehr gefragt
          ist oder ihre Antworten zurückgenommen hat. Die Sperrtermine bleiben, bis du sie entfernst:
        </p>
        <ul class="knopfliste">
          {#each u.ohneAntworten as p (p.id)}
            <li>
              <b>{p.rufname}</b><span class="leise klein">{` · ${anf.istSperren(p, a).length} Sperrtermin(e)`}</span>
              <button class="textknopf" onclick={() => uebernommeneEntfernen(a, p)}>Übernommene Sperren von {p.rufname} entfernen</button>
            </li>
          {/each}
        </ul>
      </div>
    {/if}
    {#if u.geantwortet.length}
      <ul class="personen-antworten" aria-label={`Antworten für ${anf.zeitraumText(a)}`}>
        {#each u.geantwortet as g (g.person.id)}
          <li class:klaeren={g.klaeren}>
            <div class="person-kopf">
              <div>
                <b>{g.person.rufname}</b>
                {#if g.klaeren}<span class="marke">zu klären</span>{/if}
                <span class="leise klein">
                  {` · ${g.zaehlung.kann} kann · ${g.zaehlung.vielleicht} vielleicht · ${g.zaehlung.kann_nicht} kann nicht`}{#if g.zaehlung.leer}{` · ${g.zaehlung.leer} leer`}{/if}{#if g.geaendert_am}{` · ${zeitpunkt(g.geaendert_am)}`}{/if}
                </span>
                {#if anf.UEBERNAHME_TEXT[g.uebernahme]}<span class="uebernahme" class:offen={g.uebernahme === "neu" || g.uebernahme === "geaendert"}>{anf.UEBERNAHME_TEXT[g.uebernahme]}</span>{/if}
              </div>
              <div class="knoepfe">
                {#if g.uebernahme === "neu" || g.uebernahme === "geaendert"}
                  <button
                    class="knopf-2"
                    aria-label={`${g.person.rufname}: Antworten als Sperrtermine übernehmen`}
                    onclick={() => uebernehmen(a, g.person)}>Übernehmen</button>
                {/if}
                <button
                  class="textknopf"
                  aria-pressed={g.klaeren}
                  aria-label={`${g.person.rufname}: als „zu klären“ markieren`}
                  data-klaeren={`${a.id}|${g.person.id}`}
                  onclick={() => klaeren(a, g.person)}>{g.klaeren ? "Klären: an" : "Klären"}</button>
              </div>
            </div>
            {#if g.zaehlung.kann_nicht}<p class="tage"><span class="w-nicht">kann nicht:</span> {felder(g.antworten, "kann_nicht")}</p>{/if}
            {#if g.zaehlung.vielleicht}<p class="tage"><span class="w-vielleicht">vielleicht:</span> {felder(g.antworten, "vielleicht")}</p>{/if}
          </li>
        {/each}
      </ul>
    {/if}
  </div>
{/snippet}

<section aria-labelledby="eb-titel" class="abschnitt">
  <h2 id="eb-titel" tabindex="-1">Abendberichte vom Handy</h2>
  <p class="text">
    Wer einen Abend leitet, kann den Abendbericht auf der Handy-Seite des eigenen Links schreiben. Er kommt verschlüsselt an – lesen können ihn
    nur die Planungsrechner deines Teams. Erst <b>Übernehmen</b> macht ihn zum Abendbericht im Plan (Seite Berichte).
  </p>
  <div role="status">{#if berichtHinweis}<p class="hinweis">{berichtHinweis}</p>{/if}</div>
  <div role="status">{#if berichtMeldung}<p class="erfolg">{berichtMeldung}</p>{/if}</div>
  {#if berichtFehler}<div class="fehler" role="alert">{berichtFehler}</div>{/if}

  {#if !offeneBerichte.length}
    <div class="leer"><p>Kein neuer Abendbericht.</p></div>
  {:else}
    <ul class="liste">
      {#each offeneBerichte as e (e.id)}
        {@const m = eingang.moeglich(daten, e)}
        <li>
          <div class="kopf">
            <div>
              <b>{abendText(e)}</b>
              <p class="stand">von {personName(e.person_id)} · {eingang.kurz(e)}{#if zeitpunkt(e.eingegangen_am)}{` · gesendet ${zeitpunkt(e.eingegangen_am)}`}{/if}</p>
            </div>
            <div class="knoepfe">
              {#if m === "uebernehmen"}
                <button class="knopf-2" aria-label={`Abendbericht für ${abendText(e)} übernehmen`} onclick={() => berichtUebernehmen(e)}>Übernehmen</button>
              {:else if m === "vorhanden"}
                <button class="knopf-2" aria-label={`Abendbericht für ${abendText(e)} mit dem vorhandenen vergleichen`} onclick={() => vergleichen(e)}>Vergleichen …</button>
              {/if}
              <button class="knopf-2" aria-label={`Abendbericht für ${abendText(e)} verwerfen`} onclick={() => verwerfenFragen(e)}>Verwerfen …</button>
            </div>
          </div>
          {#if m === "vorhanden"}
            <p class="stand alt">Zu diesem Abend gibt es schon einen Bericht. „Vergleichen“ zeigt beide nebeneinander – du wählst je Feld.</p>
          {:else if m === "probenbericht"}
            <p class="stand alt">Zu diesem Termin gibt es schon einen Probenbericht. Ein Abendbericht lässt sich damit nicht mischen. Wenn dieser hier gilt: den Probenbericht auf der Seite Berichte löschen, dann geht „Übernehmen“.</p>
          {:else if m === "ohne_termin"}
            <p class="stand alt">Den Termin gibt es in der Planung nicht mehr. Du kannst den Bericht nur ansehen und verwerfen.</p>
          {/if}
          <details class="inhalt">
            <summary>Ansehen</summary>
            <dl>
              {#each ZEIT_ZEILEN as [k, name] (k)}{#if e.inhalt[k]}<dt>{name}</dt><dd>{e.inhalt[k]}</dd>{/if}{/each}
              <dt>Zuschauer:innen</dt>
              <dd>{e.inhalt.zuschauer ?? "–"}</dd>
              {#if e.inhalt.rollstuhl !== null}<dt>Rollstuhl-Plätze</dt><dd>{e.inhalt.rollstuhl}</dd>{/if}
              <dt>Vorkommnisse</dt>
              <dd class="mehrzeilig">{e.inhalt.keine_vorkommnisse ? "keine" : e.inhalt.vorkommnisse || "–"}</dd>
            </dl>
          </details>
        </li>
      {/each}
    </ul>
  {/if}

  {#if erledigteBerichte.length}
    <details class="beendet">
      <summary>Erledigte Abendberichte ({erledigteBerichte.length})</summary>
      <ul class="liste">
        {#each erledigteBerichte as e (e.id)}
          <li>
            <div class="kopf">
              <div>
                <b>{abendText(e)}</b>
                <p class="stand">von {personName(e.person_id)} · {e.erledigt === "verworfen" ? "verworfen" : eingang.moeglich(daten, e) === "uebernehmen" ? "übernommen, aber im Plan nicht mehr da (z. B. nach Strg+Z)" : "übernommen"}{#if zeitpunkt(e.erledigt_am)}{` am ${zeitpunkt(e.erledigt_am)}`}{/if}</p>
              </div>
              <div class="knoepfe">
                <button class="textknopf" aria-label={`Abendbericht für ${abendText(e)} wieder zu den neuen legen`} onclick={() => berichtWiederOeffnen(e)}>Wieder öffnen</button>
              </div>
            </div>
          </li>
        {/each}
      </ul>
    </details>
  {/if}
</section>

{#if buMoeglich}
  <section aria-labelledby="er-titel" class="abschnitt">
    <h2 id="er-titel" tabindex="-1">Raumbuchungen vom Handy</h2>
    <p class="text">
      Räume mit dem Häkchen „buchbar“ (Seite Spielstätten &amp; Räume) buchen Mitwirkende selbst. Eine Buchung gilt sofort, du musst nichts
      bestätigen. Absagen kannst du sie jederzeit. Im Wochenplan stehen sie in der Zeile des Raums.
    </p>
    {#if !geteilt}<p class="text klein">Der Plan ist auf diesem Computer gerade nicht geteilt – ohne geteilten Plan kann niemand buchen.</p>{/if}
    <div role="status">{#if buMeldung}<p class="erfolg">{buMeldung}</p>{/if}</div>
    {#if !buKommende.length}
      <div class="leer"><p>Keine kommende Raumbuchung.</p></div>
    {:else}
      <ul class="liste">
        {#each buKommende as g (g.id)}
          <li>
            <div class="kopf">
              <div>
                <b>{bu.kurzText(daten, g)}</b>
                <p class="stand">{bu.personName(daten, g)} · {bu.anlassText(g)}{#if zeitpunkt(g.angelegt_am)}{` · gebucht am ${zeitpunkt(g.angelegt_am)}`}{/if}</p>
              </div>
              <div class="knoepfe">
                <button class="knopf-2" aria-label={`Buchung ${bu.kurzText(daten, g)} von ${bu.personName(daten, g)} absagen`} onclick={() => { buMeldung = ""; buFenster = g; }}>Absagen …</button>
              </div>
            </div>
            {#if buTermin.has(g.id)}<p class="stand alt">Zur selben Zeit ist in diesem Raum ein Termin geplant (siehe Warnungen im Wochenplan).</p>{/if}
          </li>
        {/each}
      </ul>
    {/if}
    {#if buAbgesagte.length}
      <details class="beendet">
        <summary>Von der Disposition abgesagt ({buAbgesagte.length})</summary>
        <ul class="liste">
          {#each buAbgesagte as g (g.id)}
            <li><b>{bu.kurzText(daten, g)}</b><p class="stand">{bu.personName(daten, g)} · {bu.anlassText(g)}</p></li>
          {/each}
        </ul>
      </details>
    {/if}
  </section>
{/if}

{#snippet ruecklauf(v, laufend)}
  {@const r = vs.rueckmeldung(daten, v)}
  <div class="antworten">
    <p class="stand">
      <b>{r.komme.length} {r.komme.length === 1 ? "kommt" : "kommen"}</b>{` · ${r.kann_nicht.length} ${r.kann_nicht.length === 1 ? "kann" : "können"} nicht · ${r.fehlt.length + r.alt.length} ohne Antwort`}{#if v.abgeholt_am}{` · abgeholt ${zeitpunkt(v.abgeholt_am)}`}{/if}
    </p>
    {#if r.komme.length}<p class="tage"><span class="w-komme">{r.komme.length === 1 ? "Kommt" : "Kommen"}:</span> {namenListe(r.komme)}</p>{/if}
    {#if r.kann_nicht.length}<p class="tage"><span class="w-nicht">{r.kann_nicht.length === 1 ? "Kann" : "Können"} nicht:</span> {namenListe(r.kann_nicht)}</p>{/if}
    {#if r.fehlt.length}<p class="tage">Noch keine Antwort: {namenListe(r.fehlt)}</p>{/if}
    {#if r.alt.length}
      <p class="tage">
        {laufend ? "Haben nur zur alten Zeit geantwortet (vor dem Verschieben) – müssen neu antworten:" : "Haben nur zur alten Zeit geantwortet:"}
        {r.alt.map((a) => `${personName(a.id)} (${vs.ZUSAGE_TEXT[a.wert]})`).join(", ")}
      </p>
    {/if}
  </div>
{/snippet}

<section aria-labelledby="ev-titel" class="abschnitt">
  <h2 id="ev-titel" tabindex="-1">Terminvorschläge</h2>
  <p class="text">
    Einen Entwurf schlägst du im Termin-Fenster vor (<i>Zusagen einholen …</i>). Die Gefragten sagen auf ihrer Handy-Seite zu oder ab – hier
    siehst du, wer kommt. Fest machst du den Termin selbst im Termin-Fenster; dann verschwindet der Vorschlag von den Handy-Seiten.
  </p>
  {#if !verbunden}
    <p class="text leise klein">Dispo ist mit keinem Team verbunden. Vorschläge bleiben auf diesem Computer, bis du unter Einstellungen › Team verbunden bist.</p>
  {:else if !geteilt}
    <p class="text klein">
      {beigetreten
        ? "Auf diesem Computer ist gerade kein geteilter Plan da. Vorschläge erreichen niemanden, bis der Computer, der das Team gegründet hat, den Plan teilt und Dispo ihn geholt hat – dann gehen sie mit."
        : "Der Plan ist gerade nicht geteilt. Vorschläge erreichen niemanden, bis du unter Einstellungen › Team „Plan teilen“ drückst."}
    </p>
  {:else}
    <p class="text leise klein">Alle Planungsrechner deines Teams sehen dieselben Vorschläge und können sie ändern, beenden und fest machen; die Zu- und Absagen holt jeder selbst ab.</p>
  {/if}

  {#if vsZuMelden.length}
    <p class="text klein">
      {vsZuMelden.length} {vsZuMelden.length === 1 ? "Vorschlag ist" : "Vorschläge sind"} noch nicht beim Server – Dispo sendet von selbst.
      <button class="textknopf" onclick={() => vsMelden()} disabled={vsMelde}>{vsMelde ? "Bitte warten …" : "Jetzt melden"}</button>
    </p>
  {/if}
  {#if vsAbgelehnt.length}
    <p class="hinweis klein">
      Der Server hat {vsAbgelehnt.length === 1 ? "einen Vorschlag" : `${vsAbgelehnt.length} Vorschläge`} nicht angenommen: {vsAbgelehnt.map((v) => kuerzen(vsTitel(v))).join("; ")}.
      Meist ist der Titel oder der Hinweis für Mitwirkende zu lang (höchstens 1000 bzw. 10 000 Zeichen). Bis dahin zeigen die Handy-Seiten den zuletzt angenommenen Stand (oder noch gar nichts). Sobald du den Termin änderst, versucht
      Dispo es neu.
    </p>
  {/if}
  <div role="status">
    {#if vsMeldung}<p class="erfolg">{vsMeldung}</p>{/if}
    {#if vsWartet && vsZuMelden.length}<p class="text klein">Dispo schickt erst den geänderten Plan an dein Team und gibt danach dem Server Bescheid – von selbst, meist in ein paar Sekunden.</p>{/if}
  </div>
  {#if vsFehler}<div class="fehler" role="alert">{vsFehler}</div>{/if}

  {#if !vsLaufend.length}
    <div class="leer"><p>Kein laufender Terminvorschlag.</p></div>
  {:else}
    <ul class="liste">
      {#each vsLaufend as v (v.id)}
        {@const t = vs.terminVon(daten, v)}
        <li>
          <div class="kopf">
            <div>
              <b>{vsTitel(v)}</b>{#if vsZeit(t)}<span class="leise">{` · ${vsZeit(t)}`}</span>{/if}
              <p class="stand" class:alt={vs.zustand(daten, v, heute) === "frist_vorbei"}>
                {vs.zustandText(daten, v, heute)} · {v.person_ids.length} {v.person_ids.length === 1 ? "Person" : "Personen"} gefragt{#if geteilt && v.gemeldet_stand !== vs.stand(daten, v, heute)}{vs.abgelehnt(daten, v, heute) ? " · vom Server nicht angenommen" : " · noch nicht beim Server"}{/if}
              </p>
            </div>
            <div class="knoepfe">
              <button class="knopf-2" aria-label={`Erinnerung für ${vsTitel(v)} kopieren`} onclick={() => erinnerungKopieren(v)}>Erinnerung kopieren</button>
              <button class="knopf-2" aria-label={`Terminvorschlag ${vsTitel(v)} beenden`} onclick={() => vsOeffnen("vs-beenden", v)}>Beenden …</button>
            </div>
          </div>
          {#if erinnerung?.id === v.id}
            <div class="feld erinnerung">
              <label for="vs-erinnerung">Erinnerung zum Kopieren (markiert – Strg+C)</label>
              <textarea id="vs-erinnerung" rows="2" readonly>{erinnerung.text}</textarea>
            </div>
          {/if}
          {@render ruecklauf(v, true)}
        </li>
      {/each}
    </ul>
  {/if}

  {#if vsBeendet.length}
    <details class="beendet">
      <summary>Beendete Terminvorschläge ({vsBeendet.length})</summary>
      <ul class="liste">
        {#each vsBeendet as v (v.id)}
          <li>
            <div class="kopf">
              <div>
                <b>{vsTitel(v)}</b>
                <p class="stand">{vs.zustandText(daten, v, heute)}{#if verbunden && v.gemeldet_stand !== vs.WEG}{" · beim Server noch nicht gelöscht"}{/if}</p>
              </div>
              <div class="knoepfe">
                <button class="knopf-2" aria-label={`Terminvorschlag ${vsTitel(v)} aus der Liste entfernen`} onclick={() => vsOeffnen("vs-entfernen", v)} disabled={verbunden && v.gemeldet_stand !== vs.WEG}>Entfernen …</button>
              </div>
            </div>
            {#if Object.keys(v.antworten ?? {}).length}{@render ruecklauf(v, false)}{/if}
            {#if v.antworten_anderswo}
              <p class="text leise klein">
                {v.abgeholt_am
                  ? "Hier steht, was dieser Computer zuletzt abgeholt hat. Hat danach noch jemand geantwortet, steht das auf einem anderen Planungsrechner."
                  : "Auf diesem Computer liegen dazu keine Antworten. Hat jemand zu- oder abgesagt, steht das auf einem anderen Planungsrechner."}
              </p>
            {/if}
          </li>
        {/each}
      </ul>
    </details>
  {/if}
</section>

<section aria-labelledby="ea-titel" class="abschnitt">
  <div class="zeile-kopf">
    <h2 id="ea-titel">Verfügbarkeit anfragen</h2>
    <button class="knopf" onclick={() => oeffnen("neu")}>Neue Anfrage …</button>
  </div>
  <p class="text">
    Frag für einen Zeitraum an, wann die Leute können („Bitte bis 15.12. für Januar eintragen“). Wer gefragt ist, sieht die Anfrage auf der
    Handy-Seite seines persönlichen Links und antwortet je Tag mit <i>kann</i>, <i>kann nicht</i> oder <i>vielleicht</i> – ohne Freitext.
    Die Anfrage erscheint dort, sobald der Plan geteilt ist.
  </p>
  <p class="text klein">
    <b>Übernehmen</b> macht aus den Antworten Sperrtermine der Person: „kann nicht“ gibt eine Warnung „Nicht verfügbar“, „vielleicht“ nur eine
    weiche Warnung, „kann“ nichts. Ändert jemand später seine Antworten, übernimmst du einfach neu – deine selbst eingetragenen Sperrtermine
    bleiben dabei immer, wie sie sind.
  </p>
  <div role="status">{#if uebernahmeMeldung}<p class="erfolg">{uebernahmeMeldung}</p>{/if}</div>
  {#if uebernahmeFehler}<div class="fehler" role="alert">{uebernahmeFehler}</div>{/if}

  {#if !verbunden}
    <p class="text leise klein">Dispo ist mit keinem Team verbunden. Anfragen erreichen erst jemanden, wenn du unter Einstellungen › Team verbunden bist.</p>
  {:else if !geteilt}
    <p class="text klein">
      {beigetreten
        ? "Auf diesem Computer ist gerade kein geteilter Plan da. Anfragen erreichen niemanden, bis der Computer, der das Team gegründet hat, den Plan teilt und Dispo ihn geholt hat – dann gehen sie mit."
        : "Der Plan ist gerade nicht geteilt. Anfragen erreichen niemanden, bis du unter Einstellungen › Team „Plan teilen“ drückst – dann gehen sie mit."}
    </p>
  {:else}
    <p class="text leise klein">
      Jede Änderung hier geht sofort an den Server: Zeitraum, Frist und wer gefragt ist – keine Sperrtermine, keine Gründe. Alle
      Planungsrechner deines Teams sehen dieselben Anfragen; die Antworten holt jeder selbst ab.
    </p>
  {/if}

  {#if ungemeldet.length}
    <p class="text klein">
      {ungemeldet.length} {ungemeldet.length === 1 ? "Anfrage ist" : "Anfragen sind"} noch nicht auf dem neuesten Stand beim Server – Dispo meldet von selbst.
      <button class="textknopf" onclick={() => melden()} disabled={melde}>{melde ? "Bitte warten …" : "Jetzt melden"}</button>
    </p>
  {/if}

  <div role="status">
    {#if meldung}<p class="erfolg">{meldung}</p>{/if}
  </div>
  {#if meldeFehler}<div class="fehler" role="alert">{meldeFehler}</div>{/if}

  {#if !offen.length}
    <div class="leer"><p>Keine offene Anfrage.</p></div>
  {:else}
    <ul class="liste">
      {#each offen as a (a.id)}
        {@const g = anf.gefragte(daten, a, heute)}
        <li>
          <div class="kopf">
            <div>
              <b>{anf.zeitraumText(a)}</b><span class="leise">{` · ${a.halbtage ? "Vormittag + ab 14 Uhr" : "ganze Tage"}`}</span>
              <p class="stand" class:alt={anf.zustand(a, heute) === "vorbei"}>
                {anf.zustandText(a, heute)} · {g.mitLink.length + g.ohneLink.length}
                {g.mitLink.length + g.ohneLink.length === 1 ? "Person" : "Personen"} gefragt{#if geteilt && !a.gemeldet}{" · noch nicht beim Server"}{/if}
              </p>
            </div>
            <div class="knoepfe">
              <button class="knopf-2" onclick={() => oeffnen("aendern", a)}>Ändern …</button>
              <button class="knopf-2" onclick={() => oeffnen("beenden", a)}>Beenden …</button>
            </div>
          </div>
          {@render antworten(a, false)}
        </li>
      {/each}
    </ul>
  {/if}

  {#if beendet.length}
    <details class="beendet">
      <summary>Beendete Anfragen ({beendet.length})</summary>
      <ul class="liste">
        {#each beendet as a (a.id)}
          <li>
            <div class="kopf">
              <div>
                <b>{anf.zeitraumText(a)}</b>
                <p class="stand">{anf.zustandText(a, heute)}{#if verbunden && !a.gemeldet}{" · beim Server noch nicht gelöscht"}{/if}</p>
              </div>
              <div class="knoepfe">
                <button class="knopf-2" onclick={() => oeffnen("entfernen", a)} disabled={verbunden && !a.gemeldet}>Entfernen …</button>
              </div>
            </div>
            {#if a.antworten_anderswo || anf.uebersicht(daten, a, heute).geantwortet.length || anf.ohneAntworten(daten, a).length}{@render antworten(a, true)}{/if}
          </li>
        {/each}
      </ul>
    </details>
  {/if}
</section>

{#if buFenster}
  <BuchungFenster {daten} buchung={buFenster} {aendern} schliessen={() => (buFenster = null)} fertig={buFertig} />
{/if}

{#if fenster}
  <Dialog titel={TITEL[fenster.art]} speichern={ausfuehren} {schliessen} knopf={KNOPF[fenster.art]} breit={!!entwurf || fenster.art === "vergleich"}>
    {#if entwurf}
      <div class="drei">
        <div class="feld">
          <label for="an-von">Erster Tag</label>
          <input id="an-von" type="date" bind:value={entwurf.von_datum} aria-invalid={!!feldFehler.von_datum} aria-describedby="an-von-f" />
          {#if feldFehler.von_datum}<p id="an-von-f" class="fehlertext">{feldFehler.von_datum}</p>{/if}
        </div>
        <div class="feld">
          <label for="an-bis">Letzter Tag</label>
          <input id="an-bis" type="date" bind:value={entwurf.bis_datum} aria-invalid={!!feldFehler.bis_datum} aria-describedby="an-bis-f" />
          {#if feldFehler.bis_datum}<p id="an-bis-f" class="fehlertext">{feldFehler.bis_datum}</p>{/if}
        </div>
        <div class="feld">
          <label for="an-frist">Bitte eintragen bis</label>
          <input id="an-frist" type="date" bind:value={entwurf.frist} aria-invalid={!!feldFehler.frist} aria-describedby="an-frist-f" />
          {#if feldFehler.frist}<p id="an-frist-f" class="fehlertext">{feldFehler.frist}</p>{/if}
        </div>
      </div>

      <fieldset class="feld">
        <legend>Antworten je</legend>
        <label class="haken"><input type="radio" name="an-art" value={false} bind:group={entwurf.halbtage} /> <span>ganzem Tag</span></label>
        <label class="haken"><input type="radio" name="an-art" value={true} bind:group={entwurf.halbtage} /> <span>Halbtag: Vormittag (bis 14 Uhr) und ab 14 Uhr</span></label>
      </fieldset>

      <div class="feld">
        <label for="an-ansprech">Ansprechperson bei Fragen (optional)</label>
        <select id="an-ansprech" bind:value={entwurf.ansprech_id} aria-describedby="an-ansprech-h">
          <option value="">– keine –</option>
          {#each personen as p (p.id)}<option value={p.id}>{p.rufname}</option>{/each}
        </select>
        <p id="an-ansprech-h" class="leise klein">Die Handy-Seite zeigt nur den Rufnamen: „Etwas erklären? Bitte direkt bei … melden.“</p>
      </div>

      <fieldset class="feld">
        <legend>Wer ist gefragt? ({entwurf.person_ids.length})</legend>
        <div class="schnell">
          <button type="button" class="textknopf" onclick={alleMitLink}>Alle mit Link</button>
          <button type="button" class="textknopf" onclick={() => (entwurf.person_ids = [])}>Keine</button>
          {#if produktionen.length}
            <label class="nur-vorleser" for="an-prod">Besetzung einer Produktion dazunehmen</label>
            <select id="an-prod" bind:value={produktionWahl} onchange={besetzungDazu}>
              <option value="">Besetzung dazunehmen …</option>
              {#each produktionen as p (p.id)}<option value={p.id}>{p.titel}</option>{/each}
            </select>
          {/if}
        </div>
        {#if feldFehler.person_ids}<p class="fehlertext" role="alert">{feldFehler.person_ids}</p>{/if}
        {#if !personen.length}
          <p class="leise klein">Noch keine Personen angelegt (Bestand › Personen).</p>
        {:else}
          <div class="personen">
            {#each personen as p (p.id)}
              <label class="haken">
                <input type="checkbox" value={p.id} bind:group={entwurf.person_ids} />
                <span>{p.rufname}{#if !hatLink.has(p.id)}<span class="leise">{" – kein gültiger Link"}</span>{/if}</span>
              </label>
            {/each}
          </div>
        {/if}
      </fieldset>
      {#if fenster.art === "aendern"}
        <p class="leise klein">Schon gegebene Antworten, die nicht mehr passen (Tag außerhalb des Zeitraums, Person nicht mehr gefragt, ganze Tage ↔ Halbtage), löscht der Server.</p>
      {/if}
    {:else if fenster.art === "vergleich"}
      <p class="text">
        Abendbericht von {personName(fenster.e.person_id)} für {abendText(fenster.e)}. Was gleich ist oder nur auf einer Seite steht, übernimmt
        Dispo von selbst. Wo beide etwas Verschiedenes sagen, wählst du.
      </p>
      {#if namenVon("waehlen").length}
        {#each namenVon("waehlen") as z (z.feld)}
          <fieldset class="feld wahl">
            <legend>{z.name}</legend>
            <label class="haken"><input type="radio" name={`wahl-${z.feld}`} value="alt" bind:group={wahl[z.feld]} /> <span><span class="leise">Im Plan:</span> <span class="mehrzeilig">{z.alt}</span></span></label>
            <label class="haken"><input type="radio" name={`wahl-${z.feld}`} value="neu" bind:group={wahl[z.feld]} /> <span><span class="leise">Vom Handy:</span> <span class="mehrzeilig">{z.neu}</span></span></label>
          </fieldset>
        {/each}
      {:else}
        <p class="text">Nichts zu wählen – die beiden Berichte widersprechen sich nicht.</p>
      {/if}
      {#if namenVon("ergaenzt").length}
        <p class="text klein"><b>Vom Handy ergänzt:</b> {namenVon("ergaenzt").map((z) => `${z.name} ${z.neu}`).join(" · ")}</p>
      {/if}
      {#if namenVon("bleibt").length}
        <p class="text klein"><b>Bleibt aus dem Plan</b> (auf dem Handy leer): {namenVon("bleibt").map((z) => `${z.name} ${z.alt}`).join(" · ")}</p>
      {/if}
      {#if namenVon("gleich").length}
        <p class="text klein leise">Gleich: {namenVon("gleich").map((z) => z.name).join(", ")}</p>
      {/if}
    {:else if fenster.art === "verwerfen"}
      <p class="text">
        Der Abendbericht von {personName(fenster.e.person_id)} für {abendText(fenster.e)} wird nicht übernommen. Er bleibt unter „Erledigte
        Abendberichte“ und lässt sich dort wieder öffnen.
      </p>
    {:else if fenster.art === "vs-beenden"}
      <p class="text">
        Der Vorschlag für {vsTitel(fenster.v)} verschwindet von den Handy-Seiten, und der Server löscht die Zu- und Absagen dazu. Vorher holt
        Dispo sie noch einmal ab – sie bleiben hier sichtbar. Der Termin bleibt ein Entwurf.
      </p>
    {:else if fenster.art === "vs-entfernen"}
      <p class="text">
        Der beendete Vorschlag für {vsTitel(fenster.v)} wird aus dieser Liste genommen{#if geteilt}{", auf allen Planungsrechnern deines Teams – samt den Zu- und Absagen dazu, auch denen, die nur auf einem anderen stehen"}{:else if Object.keys(fenster.v.antworten ?? {}).length}{" – samt den Zu- und Absagen, die hier noch stehen"}{/if}.
        Der Termin bleibt, wie er ist.
      </p>
    {:else if fenster.art === "beenden"}
      <p class="text">
        Die Anfrage für {anf.zeitraumText(fenster.a)} verschwindet von den Handy-Seiten, und der Server löscht alle Antworten dazu. Vorher holt
        Dispo die Antworten noch einmal ab – sie bleiben hier sichtbar. Was du schon in den Plan übernommen hast, bleibt.
      </p>
      {#if geteilt}
        <p class="leise klein">Auch die anderen Planungsrechner deines Teams sehen sie dann als beendet. Übernehmen lassen sich die Antworten danach nur noch auf dem Computer, der sie zuletzt abgeholt hat – in der Regel auf diesem.</p>
      {/if}
    {:else}
      {@const offenZahl = anf.nochZuUebernehmen(daten, fenster.a).length}
      <p class="text">
        Die beendete Anfrage für {anf.zeitraumText(fenster.a)} wird aus dieser Liste genommen{#if anf.uebersicht(daten, fenster.a, heute).geantwortet.length}
          {" – samt den Antworten, die hier noch stehen"}{/if}. Schon übernommene Sperrtermine bleiben bei den Personen.
      </p>
      {#if geteilt}
        <p class="text">
          Sie verschwindet damit auch auf den anderen Planungsrechnern deines Teams{#if fenster.a.antworten_anderswo}{" – "}<b>samt den Antworten, die dort vielleicht noch niemand übernommen hat</b>. Die letzten Antworten liegen auf einem anderen Computer; frag im Zweifel dort nach{/if}.
        </p>
      {/if}
      {#if offenZahl}
        <p class="hinweis">
          <b>Achtung:</b> Von {offenZahl === 1 ? "einer Person sind die Antworten" : `${offenZahl} Personen sind die Antworten`} noch nicht übernommen.
          Nach dem Entfernen geht das nicht mehr.
        </p>
      {/if}
    {/if}
  </Dialog>
{/if}

<style>
  .text{max-width:720px;line-height:1.5;margin:0 0 12px}
  .abschnitt{margin:0 0 22px}
  .abschnitt > h2{margin:8px 0}
  .abschnitt > h2:focus{outline:none}
  .inhalt{margin:6px 0 0}
  .inhalt summary{cursor:pointer;color:var(--n-text-2);font-size:var(--fs-sm)}
  .inhalt dl{display:grid;grid-template-columns:max-content 1fr;gap:2px 12px;margin:6px 0 0;font-size:var(--fs-sm)}
  .inhalt dt{color:var(--n-text-2)}
  .inhalt dd{margin:0}
  .mehrzeilig{white-space:pre-wrap}
  .wahl{margin:0 0 10px}
  .wahl .haken{align-items:flex-start;margin:2px 0}
  .wahl .haken input{margin-top:4px}
  .hinweis{max-width:720px}
  .klein{font-size:var(--fs-sm)}
  .zeile-kopf{display:flex;align-items:center;justify-content:space-between;gap:12px;max-width:960px;margin:8px 0}
  .zeile-kopf h2{margin:0}
  .liste{list-style:none;margin:8px 0 0;padding:0;max-width:960px;border:1px solid var(--n-rand);border-radius:var(--radius);background:#fff}
  .liste li{padding:10px 14px;border-top:1px solid var(--n-flaeche-3)}
  .liste li:first-child{border-top:0}
  .kopf{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}
  .stand{margin:2px 0 0;font-size:var(--fs-sm);color:var(--n-text-2)}
  .stand.alt{color:var(--sig-warnung-text)}
  .knoepfe{display:flex;flex-wrap:wrap;gap:6px}
  .beendet{margin:14px 0 0;max-width:960px}
  .beendet summary{cursor:pointer;color:var(--n-text-2)}
  .erfolg{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text);border-radius:var(--radius);padding:8px 10px;font-size:var(--fs-sm);margin:0 0 12px;max-width:720px}
  .fehler{margin:0 0 12px;max-width:720px}
  .drei{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:0 12px}
  .schnell{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin:0 0 8px}
  .personen{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:2px 12px;max-height:260px;overflow:auto;padding:4px 2px}
  .haken{display:flex;align-items:center;gap:6px}
  .abholen{display:flex;align-items:center;flex-wrap:wrap;gap:10px;margin:0 0 12px;max-width:960px}
  .antworten{margin:8px 0 0;padding:8px 0 0;border-top:1px dashed var(--n-rand)}
  .personen-antworten{list-style:none;margin:6px 0 0;padding:0}
  .personen-antworten li{padding:6px 8px;border-radius:var(--radius);margin:0 0 4px;background:var(--n-flaeche-2)}
  .personen-antworten li.klaeren{background:var(--sig-warnung-bg);border-left:3px solid var(--sig-warnung-rand)}
  .person-kopf{display:flex;justify-content:space-between;align-items:baseline;gap:10px;flex-wrap:wrap}
  .marke{display:inline-block;margin-left:6px;padding:0 6px;border-radius:999px;font-size:var(--fs-sm);background:var(--sig-warnung-bg);color:var(--sig-warnung-text);border:1px solid var(--sig-warnung-rand)}
  .tage{margin:2px 0 0;font-size:var(--fs-sm);color:var(--n-text-2)}
  .w-nicht{font-weight:600;color:var(--sig-gefahr-text)}
  .antworten:focus{outline:none}
  .antworten:focus-visible{outline:3px solid var(--marke-beere-dunkel);outline-offset:2px}
  .ohne-antworten{margin:6px 0 0}
  .knopfliste{list-style:none;margin:4px 0 0;padding:0}
  .knopfliste li{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 10px;padding:2px 0}
  .uebernahme{display:inline-block;margin-left:6px;font-size:var(--fs-sm);color:var(--n-text-2)}
  .uebernahme.offen{color:var(--sig-warnung-text);font-weight:600}
  .w-vielleicht{font-weight:600;color:var(--sig-warnung-text)}
  .w-komme{font-weight:600;color:var(--sig-erfolg-text)}
  .erinnerung{margin:8px 0 0;max-width:720px}
  .erinnerung textarea{width:100%}
</style>
