// Proben- und Abendberichte (Etappe D2c).
//
// WARUM eine eigene Liste (daten.berichte) und kein Feld am Termin:
// Termine werden ab Etappe D3 (Team-Abgleich, Web-Link) teilweise mit dem
// Server geteilt. Berichte enthalten dagegen, wer gefehlt hat – das bleibt
// NUR auf diesem Rechner (Datenstufe 1). Getrennt gespeichert kann ein
// Bericht nicht aus Versehen mit einem Termin mitreisen.
//
// Regeln:
// - Zu jedem Termin höchstens ein Bericht (über termin_id).
// - Ein Bericht gehört immer zu einem Termin: Wird der Termin gelöscht,
//   verschwindet der Bericht mit (termine.js räumt auf, das Fenster sagt es vorher).
// - Ein Bericht behält seine Art: Wird aus der Vorstellung später eine
//   Probe, bleibt es ein Abendbericht (was geschrieben ist, bleibt).
// - Fehlen: nur „fehlte“ oder „kam später“ – KEIN Grund. Gründe für
//   Abwesenheit sind laut Konzept besonders geschützt (Stufe 2) und
//   gehören nicht in einen Bericht.
import { text, mehrzeilig, datumGueltig } from "./bestand.js";
import { zeitGueltig, beteiligteAufloesen, sortiert, tagPlus } from "./termine.js";

export const BERICHT_ARTEN = [
  { wert: "probe", text: "Probenbericht" },
  { wert: "abend", text: "Abendbericht" },
];
export const berichtArtText = (w) => BERICHT_ARTEN.find((a) => a.wert === w)?.text ?? "Bericht";

export const ABWESEND = [
  { wert: "fehlte", text: "fehlte" },
  { wert: "spaeter", text: "kam später" },
];

export const MAX_PUNKTE = 50;
export const MAX_ZUSCHAUER = 100000;

/** Welcher Bericht passt zu diesem Termin? "probe" | "abend" | null */
export function berichtArtFuer(termin) {
  if (termin?.art === "vorstellung") return "abend";
  if (termin?.art === "probe" || termin?.art === "endprobe") return "probe";
  return null;
}

/** Bericht zu einem Termin (oder null). */
export const berichtFinden = (daten, terminId) => (daten.berichte ?? []).find((b) => b.termin_id === terminId) ?? null;

/** Neuer, leerer Bericht – Zeiten aus dem Plan vorausgefüllt. */
export function leerBericht(id, termin, art = berichtArtFuer(termin)) {
  const basis = { id, termin_id: termin.id, art, geaendert_am: "" };
  if (art === "abend") {
    return { ...basis, einlass: "", beginn: termin.von ?? "", pause_von: "", pause_bis: "", ende: termin.bis ?? "", zuschauer: "", rollstuhl: "", quelle: "hand", vorkommnisse: "", keine_vorkommnisse: false };
  }
  return { ...basis, von: termin.von ?? "", bis: termin.bis ?? "", geprobt: "", abwesend: [], punkte: [] };
}

// Zahl aus einem Feld: "" -> null, sonst ganze Zahl im Bereich oder NaN.
function zahl(v, max) {
  if (v === "" || v === null || v === undefined) return null;
  const n = Number(String(v).trim());
  return Number.isInteger(n) && n >= 0 && n <= max ? n : NaN;
}

// Uhrzeit: leer erlaubt, sonst HH:MM. Keine Reihenfolge-Prüfung –
// Vorstellungen laufen auch über Mitternacht.
function uhrzeit(v, feld, fehler, name) {
  const s = text(v, 5);
  if (s && !zeitGueltig(s)) fehler[feld] = `Bitte ${name} als Uhrzeit eingeben, z. B. 19:30 – oder leer lassen.`;
  return s;
}

/**
 * Formular -> {fehler, wert}. fehler ist {feld: "Satz für Menschen"}.
 * jetzt = Zeitstempel fürs Feld geaendert_am.
 */
export function berichtPruefen(f, daten, jetzt = "") {
  const fehler = {};
  const termin = (daten.termine ?? []).find((t) => t.id === f.termin_id);
  if (!termin) throw new Error("Den Termin zu diesem Bericht gibt es nicht (mehr).");
  const art = f.art === "abend" || f.art === "probe" ? f.art : berichtArtFuer(termin) ?? "probe";
  const basis = { id: f.id, termin_id: termin.id, art, geaendert_am: jetzt };

  if (art === "abend") {
    const zuschauer = zahl(f.zuschauer, MAX_ZUSCHAUER);
    const rollstuhl = zahl(f.rollstuhl, MAX_ZUSCHAUER);
    const wert = {
      ...basis,
      einlass: uhrzeit(f.einlass, "einlass", fehler, "den Einlass"),
      beginn: uhrzeit(f.beginn, "beginn", fehler, "den Beginn"),
      pause_von: uhrzeit(f.pause_von, "pause_von", fehler, "den Anfang der Pause"),
      pause_bis: uhrzeit(f.pause_bis, "pause_bis", fehler, "das Ende der Pause"),
      ende: uhrzeit(f.ende, "ende", fehler, "das Ende"),
      zuschauer,
      rollstuhl,
      // Woher die Zahl kommt: jetzt immer von Hand, ab D4 auch aus dem pretix-Einlass.
      quelle: f.quelle === "pretix" ? "pretix" : "hand",
      // „Keine Vorkommnisse“ angehakt (Praxistest J2): klar von „nichts eingetragen“ unterschieden.
      keine_vorkommnisse: !!f.keine_vorkommnisse,
      vorkommnisse: f.keine_vorkommnisse ? "" : mehrzeilig(f.vorkommnisse, 3000),
    };
    if (!fehler.pause_von && !fehler.pause_bis && !!wert.pause_von !== !!wert.pause_bis) {
      fehler[wert.pause_von ? "pause_bis" : "pause_von"] = "Für die Pause bitte Anfang und Ende eintragen – oder beides leer lassen.";
    }
    if (Number.isNaN(zuschauer)) fehler.zuschauer = "Bitte eine ganze Zahl eintragen (0 oder mehr) – oder leer lassen.";
    if (Number.isNaN(rollstuhl)) fehler.rollstuhl = "Bitte eine ganze Zahl eintragen (0 oder mehr) – oder leer lassen.";
    else if (rollstuhl !== null && Number.isInteger(zuschauer) && rollstuhl > zuschauer) fehler.rollstuhl = "Es können nicht mehr Rollstuhl-Plätze genutzt sein, als Zuschauer:innen da waren.";
    return { fehler, wert };
  }

  // Probenbericht
  const da = new Set((daten.personen ?? []).map((p) => p.id));
  const gesehen = new Set();
  const abwesend = [];
  for (const a of Array.isArray(f.abwesend) ? f.abwesend : []) {
    if (!da.has(a?.person_id) || gesehen.has(a.person_id)) continue;
    gesehen.add(a.person_id);
    abwesend.push({ person_id: a.person_id, wie: a.wie === "spaeter" ? "spaeter" : "fehlte" });
  }
  const punkte = (Array.isArray(f.punkte) ? f.punkte : [])
    .map((p) => ({ id: String(p?.id ?? ""), text: mehrzeilig(p?.text, 300), erledigt: p?.erledigt === true }))
    .filter((p) => p.id && p.text);
  if (punkte.length > MAX_PUNKTE) fehler.punkte = `Höchstens ${MAX_PUNKTE} offene Punkte je Bericht.`;
  const wert = {
    ...basis,
    von: uhrzeit(f.von, "von", fehler, "den Beginn"),
    bis: uhrzeit(f.bis, "bis", fehler, "das Ende"),
    geprobt: mehrzeilig(f.geprobt, 3000),
    abwesend,
    punkte: punkte.slice(0, MAX_PUNKTE),
  };
  return { fehler, wert };
}

// ---- Ändern: geben neue Daten zurück ---------------------------------------

/** Bericht speichern (ersetzt den vorhandenen Bericht desselben Termins). */
export function berichtSetzen(daten, bericht) {
  if (!bericht?.id || !bericht.termin_id) throw new Error("Bericht ohne Kennung.");
  if (!(daten.termine ?? []).some((t) => t.id === bericht.termin_id)) throw new Error("Den Termin zu diesem Bericht gibt es nicht (mehr).");
  const rest = (daten.berichte ?? []).filter((b) => b.termin_id !== bericht.termin_id);
  return { ...daten, berichte: [...rest, bericht] };
}

/** Bericht eines Termins löschen. */
export function berichtLoeschen(daten, terminId) {
  return { ...daten, berichte: (daten.berichte ?? []).filter((b) => b.termin_id !== terminId) };
}

// ---- Anzeigen ---------------------------------------------------------------

/**
 * Wer war zu diesem Termin eingeplant? (Für die Haken „fehlte / kam später“.)
 * Personen, die schon im Bericht stehen, bleiben dabei – auch wenn sie
 * inzwischen nicht mehr eingeplant sind.
 */
export function erwartete(daten, termin, bericht = null) {
  const { personen } = beteiligteAufloesen(daten, termin.beteiligte);
  const ids = new Set(personen.map((p) => p.id));
  const extra = (bericht?.abwesend ?? [])
    .filter((a) => !ids.has(a.person_id))
    .map((a) => (daten.personen ?? []).find((p) => p.id === a.person_id))
    .filter(Boolean);
  return [...personen, ...extra];
}

/**
 * Termine für die Seite „Berichte“: vergangene (bis heute) feste Proben,
 * Endproben und Vorstellungen im Zeitraum – plus jeder Termin, zu dem es
 * schon einen Bericht gibt (auch wenn er inzwischen abgesagt ist).
 * Neueste zuerst. -> [{ termin, bericht, art }]
 */
export function berichtListe(daten, { von, bis, heute, art = "alle", nurFehlende = false }) {
  const berichte = new Map((daten.berichte ?? []).map((b) => [b.termin_id, b]));
  const zeilen = [];
  for (const t of sortiert(daten.termine).reverse()) {
    if (!datumGueltig(t.datum) || (von && t.datum < von) || (bis && t.datum > bis)) continue;
    const bericht = berichte.get(t.id) ?? null;
    const passend = berichtArtFuer(t);
    if (!bericht && (!passend || t.status !== "fest" || t.datum > heute)) continue;
    const a = bericht?.art ?? passend;
    if (art !== "alle" && a !== art) continue;
    if (nurFehlende && bericht) continue;
    zeilen.push({ termin: t, bericht, art: a });
  }
  return zeilen;
}

/** Kurzinfo für die Liste, z. B. "112 Zuschauer:innen" oder "2 fehlten · 1 offener Punkt". */
export function berichtKurz(b) {
  if (!b) return "";
  if (b.art === "abend") {
    const teile = [];
    if (Number.isInteger(b.zuschauer)) teile.push(`${b.zuschauer} ${b.zuschauer === 1 ? "Zuschauer:in" : "Zuschauer:innen"}`);
    if (b.vorkommnisse) teile.push("Vorkommnisse");
    return teile.join(" · ") || "ohne Zahlen";
  }
  const fehlten = b.abwesend.filter((a) => a.wie === "fehlte").length;
  const spaeter = b.abwesend.length - fehlten;
  const offen = b.punkte.filter((p) => !p.erledigt).length;
  const teile = [];
  if (fehlten) teile.push(`${fehlten} fehlte${fehlten === 1 ? "" : "n"}`);
  if (spaeter) teile.push(`${spaeter} kam${spaeter === 1 ? "" : "en"} später`);
  if (offen) teile.push(`${offen} ${offen === 1 ? "offener Punkt" : "offene Punkte"}`);
  return teile.join(" · ") || "alle da";
}

/** Zeiträume zur Auswahl: ohne Archivierte, der Zeit nach. */
export const berichtZeitraeume = (daten) => (daten.zeitraeume ?? []).filter((z) => !z.archiviert).toSorted((a, b) => (a.von < b.von ? -1 : 1));

/**
 * Vorschlag für Seite „Berichte“ und Zuschauer-Übersicht: der Zeitraum, in dem
 * heute liegt, sonst der zuletzt begonnene, sonst die letzten 3 Monate.
 * -> { wahl: Kennung | "frei", von, bis }
 */
export function zeitraumVorschlag(daten, heute) {
  const liste = berichtZeitraeume(daten);
  const z = liste.find((x) => x.von <= heute && x.bis >= heute) ?? liste.findLast((x) => x.von <= heute);
  return z ? { wahl: z.id, von: z.von, bis: z.bis } : { wahl: "frei", von: tagPlus(heute, -90), bis: heute };
}

/**
 * Zuschauerzahlen im Zeitraum (für Leitung und später den Sachbericht).
 * Zählt Abendberichte von Terminen, die (noch) nicht abgesagt sind.
 * -> { berichte, mitZahl, zuschauer }
 */
export function zuschauerSumme(daten, von, bis) {
  const termine = new Map((daten.termine ?? []).map((t) => [t.id, t]));
  let berichte = 0;
  let mitZahl = 0;
  let zuschauer = 0;
  for (const b of daten.berichte ?? []) {
    const t = termine.get(b.termin_id);
    if (b.art !== "abend" || !t || t.status === "abgesagt" || t.datum < von || t.datum > bis) continue;
    berichte++;
    if (Number.isInteger(b.zuschauer)) {
      mitZahl++;
      zuschauer += b.zuschauer;
    }
  }
  return { berichte, mitZahl, zuschauer };
}
