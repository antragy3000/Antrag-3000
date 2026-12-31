// Wochenplan und Personenplan (Etappe D1d). Reine Logik ohne Fenster,
// darum mit `npm test` prüfbar.
//
// Ein RASTER hat eine Spalte je Tag (Woche: 7, Personenplan: 14) und Zeilen nach Wahl:
//   "raeume"        eine Zeile je Raum (plus "Ohne Raum")
//   "produktionen"  eine Zeile je Produktion (plus "Ohne Produktion")
//   "personen"      eine Zeile je Person – das ist der Personenplan (eigene
//                   Seite, nicht mehr als Ansicht der Woche).
//                   Eine leere Zelle heißt dort: an diesem Tag frei.
// In jeder Zelle stehen die Termine dieses Tages, nach Beginn sortiert.
// Geht ein Termin über Mitternacht (20:00–02:00), steht er am Folgetag
// zusätzlich als „Fortsetzung“ (eigene Liste `fortsetzungen`, damit die
// Zellen selbst unverändert nur die am Tag BEGINNENDEN Termine enthalten –
// für Warnungen, Honorare und PDF gehört ein Termin weiter zum Starttag).
import { datumDeutsch, sichtbar } from "./bestand.js";
import { tagNummer, tagPlus, wochentag, sortiert, raumFinden, beteiligteAufloesen, sperrenAm, sperrenTag, ueberNacht, zeitGueltig, zeitspanne, WOCHENTAGE } from "./termine.js";
import { gebuchte, amTag } from "./buchungen.js";

// Zeilen der Woche. „Personen“ hat seine eigene Seite (Personenplan, Paket 3c).
export const MODI = [
  { wert: "raeume", text: "Räume" },
  { wert: "produktionen", text: "Produktionen" },
];
export const modusText = (modus) => (modus === "personen" ? "Personen" : (MODI.find((m) => m.wert === modus)?.text ?? ""));

/** Wie viele Tage der Personenplan zeigt. */
export const PERSONENPLAN_TAGE = 14;

const MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];

/** Montag der Woche, in der `datum` liegt. */
export const wochenStart = (datum) => tagPlus(datum, 1 - wochentag(datum));

/** Die 7 Tage ab Montag (bzw. `anzahl` Tage ab `start`). */
export const wocheTage = (start, anzahl = 7) => Array.from({ length: anzahl }, (_, i) => tagPlus(start, i));

/** Kalenderwoche nach ISO 8601 (die Woche mit dem ersten Donnerstag ist KW 1). */
export function kalenderwoche(datum) {
  const donnerstag = tagNummer(datum) + (4 - wochentag(datum));
  const jahr = new Date(donnerstag * 86400000).getUTCFullYear();
  return Math.floor((donnerstag - tagNummer(`${jahr}-01-01`)) / 7) + 1;
}

const teile = (d) => ({ j: Number(d.slice(0, 4)), m: Number(d.slice(5, 7)), t: Number(d.slice(8, 10)) });

/** "11.–17. Januar 2027" / "28. Juni – 4. Juli 2027" / "28. Dezember 2026 – 3. Januar 2027" (anzahl = Tage) */
export function wochenTitel(start, anzahl = 7) {
  const a = teile(start);
  const e = teile(tagPlus(start, anzahl - 1));
  if (a.j !== e.j) return `${a.t}. ${MONATE[a.m - 1]} ${a.j} – ${e.t}. ${MONATE[e.m - 1]} ${e.j}`;
  if (a.m !== e.m) return `${a.t}. ${MONATE[a.m - 1]} – ${e.t}. ${MONATE[e.m - 1]} ${e.j}`;
  return `${a.t}.–${e.t}. ${MONATE[a.m - 1]} ${a.j}`;
}

/** Spaltenkopf: "Mo 11.1." */
export const spaltenText = (d) => `${WOCHENTAGE[wochentag(d) - 1]} ${Number(d.slice(8, 10))}.${Number(d.slice(5, 7))}.`;
/** Für Vorleseprogramme: "Montag, 11.01.2027" */
const LANG = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];
export const tagLang = (d) => `${LANG[wochentag(d) - 1]}, ${datumDeutsch(d)}`;

/** "KW 2" bzw. über zwei Wochen "KW 2–3" */
export function kwText(start, anzahl = 7) {
  const a = kalenderwoche(start);
  const e = kalenderwoche(tagPlus(start, anzahl - 1));
  return a === e ? `KW ${a}` : `KW ${a}–${e}`;
}

/**
 * Das Raster einer Woche.
 * opt: { entwuerfe: true, abgesagte: false, tage: 7,
 *        buchungen: true – bei "raeume": je Zeile zusätzlich buchungen
 *             [7 × [Raumbuchungen vom Handy]] (R4), nur zum Ansehen,
 *        wer: null | ein Beteiligten-Eintrag (nur Personenplan: z. B.
 *             {typ:"besetzung", produktion_id} – nur diese Personen zeigen) }
 * -> { tage: [7 Daten], zeilen: [{ schluessel, titel, untertitel, zellen: [7 × [Termine]], fortsetzungen: [7 × [Termine vom Vortag]] }] }
 * Archivierte Räume/Produktionen/Personen erscheinen nur, wenn sie in dieser
 * Woche vorkommen (sonst wären Termine unsichtbar).
 */
export function raster(daten, start, modus, { entwuerfe = true, abgesagte = false, tage: anzahl = 7, wer: auswahl = null, buchungen: mitBuchungen = true } = {}) {
  const tage = wocheTage(start, anzahl);
  const letzter = tage[tage.length - 1];
  // Ab dem Vortag: Ein Termin von Sonntagnacht reicht in den Montag hinein.
  const vortag = tagPlus(tage[0], -1);
  const termine = sortiert(daten.termine).filter(
    (t) => t.datum >= vortag && t.datum <= letzter && (entwuerfe || t.status !== "entwurf") && (abgesagte || t.status !== "abgesagt"),
  );
  const zeilen = [];
  if (modus === "personen") {
    // Wer ist bei welchem Termin dabei? Einmal ausrechnen, dann je Zeile filtern.
    const dabei = new Map(termine.map((t) => [t.id, new Set(beteiligteAufloesen(daten, t.beteiligte).personen.map((p) => p.id))]));
    const benutzt = new Set([...dabei.values()].flatMap((s) => [...s]));
    const nur = auswahl ? new Set(beteiligteAufloesen(daten, [auswahl]).personen.map((p) => p.id)) : null;
    for (const p of sichtbar(daten.personen.filter((x) => (!x.archiviert || benutzt.has(x.id)) && (!nur || nur.has(x.id))), true, "rufname")) {
      zeilen.push({
        schluessel: p.id,
        titel: p.rufname,
        untertitel: (p.abteilungen ?? []).join(", "),
        passt: (t) => dabei.get(t.id).has(p.id),
        // Sperrtermine je Tag: ["ganztägig", "ab 14:00", …] – vielleicht = übernommenes
        // „vielleicht“ aus einer Anfrage (W4b-2), getrennt, weil es nur weich ist.
        sperren: tage.map((d) => sperrenAm(p, d).filter((x) => !x.weich).map((x) => x.text)),
        vielleicht: tage.map((d) => sperrenAm(p, d).filter((x) => x.weich).map((x) => x.text)),
      });
    }
  } else if (modus === "produktionen") {
    for (const p of sichtbar(daten.produktionen.filter((x) => !x.archiviert || termine.some((t) => t.produktion_id === x.id)), true, "titel")) {
      zeilen.push({ schluessel: p.id, titel: p.titel, untertitel: "", passt: (t) => t.produktion_id === p.id });
    }
    const ids = new Set(daten.produktionen.map((p) => p.id));
    zeilen.push({ schluessel: "", titel: "Ohne Produktion", untertitel: "", passt: (t) => !ids.has(t.produktion_id) });
  } else {
    const gesperrt = new Map();
    const gebucht = mitBuchungen ? gebuchte(daten).filter((b) => b.datum >= tage[0] && b.datum <= letzter) : [];
    for (const s of daten.raumsperren ?? []) gesperrt.set(s.raum_id, [...(gesperrt.get(s.raum_id) ?? []), s]);
    for (const s of sichtbar(daten.spielstaetten, true)) {
      for (const r of s.raeume) {
        const aktiv = !r.archiviert && !s.archiviert;
        if (!aktiv && !termine.some((t) => t.raum_id === r.id) && !gebucht.some((b) => b.raum_id === r.id)) continue;
        const plaetze = Number.isInteger(r.kapazitaet) ? ` · ${r.kapazitaet} Plätze` : "";
        zeilen.push({ schluessel: r.id, titel: r.name, untertitel: r.name === s.name ? plaetze.replace(" · ", "") : `${s.name}${plaetze}`, passt: (t) => t.raum_id === r.id,
          // Raumsperren je Tag (RL2), dieselbe Form wie Sperrtermine im Personenplan –
          // dazu die Gründe (nur für Planende; der Wochenplan ist nur für sie).
          sperren: tage.map((d) => sperrenTag(gesperrt.get(r.id), d).map((x) => x.text)),
          gruende: tage.map((d) => [...new Set(sperrenTag(gesperrt.get(r.id), d).map((x) => x.sperre.grund).filter(Boolean))]),
          buchungen: tage.map((d) => amTag(gebucht, d, r.id)),
        });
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
  for (let s = 0; s < r.tage.length; s++) {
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
  if (s < 0 || !liste.some((x) => x.s === s)) return a;
  return liste.find((x) => x.s === s && x.z === a.z) ?? a;
}

/**
 * Personenplan: Wie viele der gezeigten Personen sind an jedem Tag frei?
 * Frei = kein Termin (abgesagte zählen nie, Entwürfe nur, wenn sie gezeigt
 * werden), auch keine Fortsetzung vom Vortag, und kein Sperrtermin – auch
 * kein stundenweiser. -> [{ frei, von }] je Tag
 */
export function freiJeTag(r) {
  const belegt = (liste) => (liste ?? []).some((t) => t.status !== "abgesagt");
  return r.tage.map((_, s) => ({
    frei: r.zeilen.filter((z) => !belegt(z.zellen[s]) && !belegt(z.fortsetzungen?.[s]) && !(z.sperren?.[s] ?? []).length).length,
    von: r.zeilen.length,
  }));
}

// ---- Übersicht (Paket 3d) ----

/**
 * Was läuft an einem Tag? Am Tag beginnende Termine und Fortsetzungen vom
 * Vortag (über Nacht) – nach Zeit geordnet, Fortsetzungen zuerst.
 * Abgesagte zählen nicht. -> [{ termin, fortsetzung }]
 */
export function termineAm(daten, datum) {
  const vortag = tagPlus(datum, -1);
  const alle = sortiert(daten.termine).filter((t) => t.status !== "abgesagt");
  return [
    ...alle.filter((t) => t.datum === vortag && reichtInFolgetag(t)).map((termin) => ({ termin, fortsetzung: true })),
    ...alle.filter((t) => t.datum === datum).map((termin) => ({ termin, fortsetzung: false })),
  ];
}

/** Die nächsten Vorstellungen ab heute (heute eingeschlossen, nicht abgesagt). */
export const naechsteVorstellungen = (daten, heute, anzahl = 5) =>
  sortiert(daten.termine)
    .filter((t) => t.art === "vorstellung" && t.status !== "abgesagt" && t.datum >= heute)
    .slice(0, anzahl);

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

// ---- Uhrzeit durch Ziehen ändern (Zeitstrahl) ----
/** Raster beim Ziehen und bei Alt+↑/↓: Viertelstunden. */
export const ZEIT_RASTER = 15;
const zeitMin = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
const zeitAus = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/**
 * Neuer Beginn (Minuten ab 0:00 des Tages), die Dauer bleibt gleich.
 * Gerundet auf 15 Minuten, nicht vor 0:00 und nicht nach 23:45 – ein
 * Termin wechselt so nie unbemerkt den Tag (dafür gibt es Alt+←/→).
 * Endet er nach Mitternacht, gilt „bis“ wie immer als Folgetag.
 * -> { von, bis }
 */
export function zeitVerschoben(termin, minuten) {
  const dauer = (zeitMin(termin.bis) - zeitMin(termin.von) + 1440) % 1440;
  const von = Math.min(1440 - ZEIT_RASTER, Math.max(0, Math.round(minuten / ZEIT_RASTER) * ZEIT_RASTER));
  return { von: zeitAus(von), bis: zeitAus((von + dauer) % 1440) };
}

/** Beginn eines Termins in Minuten ab 0:00. */
export const beginnMinuten = (termin) => zeitMin(termin.von);

/** Ende in Minuten ab 0:00 des Starttags (über Nacht also über 1440). */
export const endeMinuten = (termin) => zeitMin(termin.von) + ((zeitMin(termin.bis) - zeitMin(termin.von) + 1440) % 1440);

/**
 * Länge ändern (unteren Rand ziehen, Umschalt+Alt+↑/↓): neues Ende in
 * Minuten ab 0:00 des Starttags, der Beginn bleibt. Gerundet auf 15 Minuten,
 * mindestens 15 Minuten lang, höchstens bis 15 Minuten vor dem Beginn am
 * Folgetag. -> { von, bis }
 */
export function dauerGeaendert(termin, ende) {
  const von = zeitMin(termin.von);
  const e = Math.min(von + 1440 - ZEIT_RASTER, Math.max(von + ZEIT_RASTER, Math.round(ende / ZEIT_RASTER) * ZEIT_RASTER));
  return { von: termin.von, bis: zeitAus(e % 1440) };
}

/**
 * Neuer Termin durch Ziehen über eine leere Stelle: zwei Minutenwerte ab
 * 0:00, gleich in welcher Richtung gezogen wurde. Gerundet auf 15 Minuten,
 * mindestens 15 Minuten lang, bleibt am selben Tag (Ende höchstens 24 Uhr).
 * -> { von, bis }
 */
export function zeitGezogen(a, b) {
  const rund = (m) => Math.min(1440, Math.max(0, Math.round(m / ZEIT_RASTER) * ZEIT_RASTER));
  const von = Math.min(rund(Math.min(a, b)), 1440 - ZEIT_RASTER);
  return { von: zeitAus(von), bis: zeitAus(Math.max(von + ZEIT_RASTER, rund(Math.max(a, b))) % 1440) };
}
