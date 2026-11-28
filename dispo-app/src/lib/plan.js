// Wochenplan und Personenplan (Etappe D1d). Reine Logik ohne Fenster,
// darum mit `npm test` prüfbar.
//
// Ein RASTER hat 7 Spalten (Mo–So) und Zeilen nach Wahl:
//   "raeume"        eine Zeile je Raum (plus "Ohne Raum")
//   "produktionen"  eine Zeile je Produktion (plus "Ohne Produktion")
//   "personen"      eine Zeile je Person – das ist der Personenplan.
//                   Eine leere Zelle heißt dort: an diesem Tag frei.
// In jeder Zelle stehen die Termine dieses Tages, nach Beginn sortiert.
import { datumDeutsch, sichtbar } from "./bestand.js";
import { tagNummer, tagPlus, wochentag, sortiert, raumFinden, beteiligteAufloesen, sperrenAm, WOCHENTAGE } from "./termine.js";

export const MODI = [
  { wert: "raeume", text: "Räume" },
  { wert: "produktionen", text: "Produktionen" },
  { wert: "personen", text: "Personen" },
];

const MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];

/** Montag der Woche, in der `datum` liegt. */
export const wochenStart = (datum) => tagPlus(datum, 1 - wochentag(datum));

/** Die 7 Tage ab Montag. */
export const wocheTage = (start) => Array.from({ length: 7 }, (_, i) => tagPlus(start, i));

/** Kalenderwoche nach ISO 8601 (die Woche mit dem ersten Donnerstag ist KW 1). */
export function kalenderwoche(datum) {
  const donnerstag = tagNummer(datum) + (4 - wochentag(datum));
  const jahr = new Date(donnerstag * 86400000).getUTCFullYear();
  return Math.floor((donnerstag - tagNummer(`${jahr}-01-01`)) / 7) + 1;
}

const teile = (d) => ({ j: Number(d.slice(0, 4)), m: Number(d.slice(5, 7)), t: Number(d.slice(8, 10)) });

/** "11.–17. Januar 2027" / "28. Juni – 4. Juli 2027" / "28. Dezember 2026 – 3. Januar 2027" */
export function wochenTitel(start) {
  const a = teile(start);
  const e = teile(tagPlus(start, 6));
  if (a.j !== e.j) return `${a.t}. ${MONATE[a.m - 1]} ${a.j} – ${e.t}. ${MONATE[e.m - 1]} ${e.j}`;
  if (a.m !== e.m) return `${a.t}. ${MONATE[a.m - 1]} – ${e.t}. ${MONATE[e.m - 1]} ${e.j}`;
  return `${a.t}.–${e.t}. ${MONATE[a.m - 1]} ${a.j}`;
}

/** Spaltenkopf: "Mo 11.1." */
export const spaltenText = (d) => `${WOCHENTAGE[wochentag(d) - 1]} ${Number(d.slice(8, 10))}.${Number(d.slice(5, 7))}.`;
/** Für Vorleseprogramme: "Montag, 11.01.2027" */
const LANG = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];
export const tagLang = (d) => `${LANG[wochentag(d) - 1]}, ${datumDeutsch(d)}`;

/**
 * Das Raster einer Woche.
 * opt: { entwuerfe: true, abgesagte: false }
 * -> { tage: [7 Daten], zeilen: [{ schluessel, titel, untertitel, zellen: [7 × [Termine]] }] }
 * Archivierte Räume/Produktionen/Personen erscheinen nur, wenn sie in dieser
 * Woche vorkommen (sonst wären Termine unsichtbar).
 */
export function raster(daten, start, modus, { entwuerfe = true, abgesagte = false } = {}) {
  const tage = wocheTage(start);
  const termine = sortiert(daten.termine).filter(
    (t) => t.datum >= tage[0] && t.datum <= tage[6] && (entwuerfe || t.status !== "entwurf") && (abgesagte || t.status !== "abgesagt"),
  );
  const zeilen = [];
  if (modus === "personen") {
    // Wer ist bei welchem Termin dabei? Einmal ausrechnen, dann je Zeile filtern.
    const wer = new Map(termine.map((t) => [t.id, new Set(beteiligteAufloesen(daten, t.beteiligte).personen.map((p) => p.id))]));
    const benutzt = new Set([...wer.values()].flatMap((s) => [...s]));
    for (const p of sichtbar(daten.personen.filter((x) => !x.archiviert || benutzt.has(x.id)), true, "rufname")) {
      zeilen.push({
        schluessel: p.id,
        titel: p.rufname,
        untertitel: (p.abteilungen ?? []).join(", "),
        passt: (t) => wer.get(t.id).has(p.id),
        // Sperrtermine je Tag: ["ganztägig", "ab 14:00", …]
        sperren: tage.map((d) => sperrenAm(p, d).map((x) => x.text)),
      });
    }
  } else if (modus === "produktionen") {
    for (const p of sichtbar(daten.produktionen.filter((x) => !x.archiviert || termine.some((t) => t.produktion_id === x.id)), true, "titel")) {
      zeilen.push({ schluessel: p.id, titel: p.titel, untertitel: "", passt: (t) => t.produktion_id === p.id });
    }
    const ids = new Set(daten.produktionen.map((p) => p.id));
    zeilen.push({ schluessel: "", titel: "Ohne Produktion", untertitel: "", passt: (t) => !ids.has(t.produktion_id) });
  } else {
    for (const s of sichtbar(daten.spielstaetten, true)) {
      for (const r of s.raeume) {
        const aktiv = !r.archiviert && !s.archiviert;
        if (!aktiv && !termine.some((t) => t.raum_id === r.id)) continue;
        const plaetze = Number.isInteger(r.kapazitaet) ? ` · ${r.kapazitaet} Plätze` : "";
        zeilen.push({ schluessel: r.id, titel: r.name, untertitel: `${s.name}${plaetze}`, passt: (t) => t.raum_id === r.id });
      }
    }
    zeilen.push({ schluessel: "", titel: "Ohne Raum", untertitel: "z. B. unterwegs", passt: (t) => !raumFinden(daten, t.raum_id) });
  }
  return {
    tage,
    zeilen: zeilen.map(({ passt, ...z }) => ({ ...z, zellen: tage.map((d) => termine.filter((t) => t.datum === d && passt(t))) })),
  };
}

/**
 * Tastatur-Ziele im Raster: je Spalte von oben nach unten alle Termine,
 * leere Zellen als eigenes Ziel ("frei"). -> [{ schluessel, z, s, id|null }]
 * z = Zeile, s = Spalte. Daraus ergeben sich die Pfeiltasten:
 *  ←/→ Nachbarspalte, gleiche Zeile · ↑/↓ voriges/nächstes Ziel der Spalte.
 */
export function ziele(r) {
  const liste = [];
  for (let s = 0; s < 7; s++) {
    r.zeilen.forEach((zeile, z) => {
      const zelle = zeile.zellen[s];
      if (zelle.length) for (const t of zelle) liste.push({ schluessel: `t:${t.id}:${z}`, z, s, id: t.id });
      else liste.push({ schluessel: `leer:${z}:${s}`, z, s, id: null });
    });
  }
  return liste;
}

/** Nächstes Ziel für eine Pfeiltaste. */
export function nachbar(liste, aktuell, taste) {
  const i = liste.findIndex((x) => x.schluessel === aktuell);
  if (i < 0) return liste[0] ?? null;
  const a = liste[i];
  if (taste === "ArrowDown") return liste.slice(i + 1).find((x) => x.s === a.s) ?? a;
  if (taste === "ArrowUp") return liste.slice(0, i).reverse().find((x) => x.s === a.s) ?? a;
  const s = a.s + (taste === "ArrowRight" ? 1 : -1);
  if (s < 0 || s > 6) return a;
  return liste.find((x) => x.s === s && x.z === a.z) ?? a;
}
