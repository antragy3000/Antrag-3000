// Wochenplan und Personenplan (Etappe D1d). Reine Logik ohne Fenster,
// darum mit `npm test` prüfbar.
//
// Ein RASTER hat 7 Spalten (Mo–So) und Zeilen nach Wahl:
//   "raeume"        eine Zeile je Raum (plus "Ohne Raum")
//   "produktionen"  eine Zeile je Produktion (plus "Ohne Produktion")
//   "personen"      eine Zeile je Person – das ist der Personenplan.
//                   Eine leere Zelle heißt dort: an diesem Tag frei.
// In jeder Zelle stehen die Termine dieses Tages, nach Beginn sortiert.
// Geht ein Termin über Mitternacht (20:00–02:00), steht er am Folgetag
// zusätzlich als „Fortsetzung“ (eigene Liste `fortsetzungen`, damit die
// Zellen selbst unverändert nur die am Tag BEGINNENDEN Termine enthalten –
// für Warnungen, Honorare und PDF gehört ein Termin weiter zum Starttag).
import { datumDeutsch, sichtbar } from "./bestand.js";
import { tagNummer, tagPlus, wochentag, sortiert, raumFinden, beteiligteAufloesen, sperrenAm, ueberNacht, zeitGueltig, zeitspanne, WOCHENTAGE } from "./termine.js";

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
 * -> { tage: [7 Daten], zeilen: [{ schluessel, titel, untertitel, zellen: [7 × [Termine]], fortsetzungen: [7 × [Termine vom Vortag]] }] }
 * Archivierte Räume/Produktionen/Personen erscheinen nur, wenn sie in dieser
 * Woche vorkommen (sonst wären Termine unsichtbar).
 */
export function raster(daten, start, modus, { entwuerfe = true, abgesagte = false } = {}) {
  const tage = wocheTage(start);
  // Ab dem Vortag: Ein Termin von Sonntagnacht reicht in den Montag hinein.
  const vortag = tagPlus(tage[0], -1);
  const termine = sortiert(daten.termine).filter(
    (t) => t.datum >= vortag && t.datum <= tage[6] && (entwuerfe || t.status !== "entwurf") && (abgesagte || t.status !== "abgesagt"),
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
    zeilen: zeilen.map(({ passt, ...z }) => ({
      ...z,
      zellen: tage.map((d) => termine.filter((t) => t.datum === d && passt(t))),
      fortsetzungen: tage.map((d) => termine.filter((t) => t.datum === tagPlus(d, -1) && reichtInFolgetag(t) && passt(t))),
    })),
  };
}

/** Endet der Termin am Folgetag NACH Mitternacht? (20:00–00:00 endet genau um Mitternacht: nein) */
export const reichtInFolgetag = (t) => ueberNacht(t) && t.bis !== "00:00";

/**
 * Tastatur-Ziele im Raster: je Spalte von oben nach unten alle Termine
 * (in jeder Zelle erst die Fortsetzungen vom Vortag, dann die eigenen –
 * genau die Reihenfolge auf dem Bildschirm), leere Zellen als eigenes Ziel
 * ("frei"). -> [{ schluessel, z, s, id|null, fortsetzung? }]
 * z = Zeile, s = Spalte. Daraus ergeben sich die Pfeiltasten:
 *  ←/→ Nachbarspalte, gleiche Zeile · ↑/↓ voriges/nächstes Ziel der Spalte.
 */
export function ziele(r) {
  const liste = [];
  for (let s = 0; s < 7; s++) {
    r.zeilen.forEach((zeile, z) => {
      const zelle = zeile.zellen[s];
      const fort = zeile.fortsetzungen?.[s] ?? [];
      for (const t of fort) liste.push({ schluessel: zielSchluessel(t, z, s, true), z, s, id: t.id, fortsetzung: true });
      for (const t of zelle) liste.push({ schluessel: zielSchluessel(t, z, s, false), z, s, id: t.id });
      if (!zelle.length && !fort.length) liste.push({ schluessel: `leer:${z}:${s}`, z, s, id: null });
    });
  }
  return liste;
}

/** Eindeutig je Bildschirm-Stelle: Ein Termin über Nacht steht in derselben Zeile zweimal. */
export const zielSchluessel = (t, z, s, fortsetzung) => (fortsetzung ? `f:${t.id}:${z}:${s}` : `t:${t.id}:${z}`);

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

// ---- Zeitstrahl (Paket 3b) ----
// Oben die 7 Tage, an der Seite die Stunden. Jeder Termin ist ein Block in
// seiner echten Länge. Was sich zeitlich überschneidet, steht nebeneinander
// in „Spuren“ – so sieht man Gleichzeitiges auf einen Blick.
// Ein Termin über Mitternacht wird geteilt: bis 24:00 am Starttag, der Rest
// als Fortsetzung am Folgetag (wie im Raster).

/** Stunden, die der Zeitstrahl mindestens zeigt (früher/später nur bei Bedarf). */
export const ZEIT_STANDARD = { von: 8, bis: 22 };

/**
 * -> { tage, vonStunde, bisStunde, spalten: [7 × [Block]] }
 * Block: { schluessel, termin, s, beginn, ende (Minuten ab 0:00 des Tages,
 *          ende höchstens 1440), fortsetzung, weiter (geht am Folgetag weiter),
 *          spur, spuren (Anzahl Spuren in seiner Überschneidungs-Gruppe) }
 */
export function zeitstrahl(daten, start, { entwuerfe = true, abgesagte = false } = {}) {
  const tage = wocheTage(start);
  const vortag = tagPlus(tage[0], -1);
  const termine = sortiert(daten.termine).filter(
    (t) => t.datum >= vortag && t.datum <= tage[6] && zeitGueltig(t.von) && zeitGueltig(t.bis) && (entwuerfe || t.status !== "entwurf") && (abgesagte || t.status !== "abgesagt"),
  );
  const spalten = tage.map(() => []);
  const block = (termin, s, beginn, ende, fortsetzung, weiter) => ({ schluessel: `z:${termin.id}:${s}`, termin, s, beginn, ende, fortsetzung, weiter, spur: 0, spuren: 1 });
  for (const t of termine) {
    const s = tage.indexOf(t.datum); // -1 = Vortag (nur seine Fortsetzung zählt)
    const { beginn, ende } = zeitspanne(t);
    const a = beginn - tagNummer(t.datum) * 1440;
    const e = a + (ende - beginn);
    if (s >= 0) spalten[s].push(block(t, s, a, Math.min(e, 1440), false, e > 1440));
    if (e > 1440 && s + 1 <= 6) spalten[s + 1].push(block(t, s + 1, 0, e - 1440, true, false));
  }
  for (const liste of spalten) spurenVerteilen(liste);
  const alle = spalten.flat();
  const vonStunde = Math.min(ZEIT_STANDARD.von, ...alle.map((b) => Math.floor(b.beginn / 60)));
  const bisStunde = Math.max(ZEIT_STANDARD.bis, ...alle.map((b) => Math.ceil(b.ende / 60)));
  return { tage, vonStunde, bisStunde, spalten };
}

// Spuren wie in einem Kalender: Ein Block nimmt die erste Spur, die zu
// seinem Beginn frei ist. Alle Blöcke, die über Überschneidungen
// zusammenhängen, teilen sich die Breite gleichmäßig (spuren).
function spurenVerteilen(liste) {
  liste.sort((x, y) => x.beginn - y.beginn || y.ende - x.ende);
  let gruppe = [];
  let gruppenEnde = -1;
  let spurEnden = [];
  const abschliessen = () => {
    for (const b of gruppe) b.spuren = spurEnden.length;
  };
  for (const b of liste) {
    if (b.beginn >= gruppenEnde) {
      abschliessen();
      gruppe = [];
      spurEnden = [];
    }
    let i = spurEnden.findIndex((e) => e <= b.beginn);
    if (i < 0) i = spurEnden.push(b.ende) - 1;
    else spurEnden[i] = b.ende;
    b.spur = i;
    gruppe.push(b);
    gruppenEnde = Math.max(gruppenEnde, b.ende);
  }
  abschliessen();
}

/** Tastatur im Zeitstrahl: alle Blöcke Tag für Tag, im Tag nach Beginn. */
export const zeitZiele = (z) => z.spalten.flat();

/**
 * Nächster Block für eine Pfeiltaste: ↑/↓ früher/später am selben Tag,
 * ←/→ zum nächsten Tag mit Terminen, dort der Block mit dem ähnlichsten Beginn.
 */
export function zeitNachbar(liste, aktuell, taste) {
  const a = liste.find((x) => x.schluessel === aktuell);
  if (!a) return liste[0] ?? null;
  const gleicherTag = liste.filter((x) => x.s === a.s);
  const i = gleicherTag.indexOf(a);
  if (taste === "ArrowUp") return gleicherTag[i - 1] ?? a;
  if (taste === "ArrowDown") return gleicherTag[i + 1] ?? a;
  const schritt = taste === "ArrowRight" ? 1 : -1;
  for (let s = a.s + schritt; s >= 0 && s <= 6; s += schritt) {
    const dort = liste.filter((x) => x.s === s);
    if (dort.length) return dort.reduce((best, x) => (Math.abs(x.beginn - a.beginn) < Math.abs(best.beginn - a.beginn) ? x : best));
  }
  return a;
}

/** "08:00" für die Stunden-Achse */
export const stundeText = (h) => `${String(h).padStart(2, "0")}:00`;
