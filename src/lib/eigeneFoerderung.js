// Selbst eingetragene Förderungen („eigene Förderung"): aus dem Formular
// anlegen, zum Bearbeiten wieder ins Formular laden und geänderte Angaben
// übernehmen.
//
// Bewusst ohne Oberfläche: reine Ein-/Ausgabe-Funktionen, damit sie sich
// ohne laufende App prüfen lassen (npm run eigenefoerderung). Die Daten
// liegen wie bisher nur im verschlüsselten Tresor des Projekts.

import { offizielleFristenAus } from "./begriffe.js";

/**
 * Die Felder, die man im Formular pflegt – gleich für Anlegen und Ändern.
 * @param {any} e Formular-Eingabe
 */
function felderAus(e) {
  const t = (/** @type {any} */ x) => String(x ?? "").trim();
  return {
    name: t(e.name),
    foerdergeber: t(e.foerdergeber),
    land: e.land || "ANDERES",
    beschreibung: t(e.beschreibung),
    webseite: t(e.webseite),
    foerderhoehe_text: t(e.foerderhoehe) || "—",
    max_anteil_prozent: e.maxAnteil === "" || e.maxAnteil == null ? null : Number(e.maxAnteil),
    anteil_ausnahme: !!e.anteilAusnahme,
    einreichung_online: !!e.einreichOnline,
    einreich_url: e.einreichOnline ? t(e.einreichUrl) : "",
    frist_hinweis: t(e.fristHinweis),
    fristen: e.zeitpunkt !== "laufend" && t(e.frist) ? [t(e.frist)] : [],
  };
}

/**
 * Neue eigene Förderung aus der Formular-Eingabe.
 * @param {any} eingabe
 * @param {string} id
 */
export function neueEigeneFoerderung(eingabe, id) {
  return {
    id,
    eigen: true,
    ...felderAus(eingabe),
    unvertraeglich_mit: [],
    checkliste_vorschlag: (eingabe.dokumente ?? [])
      .map((/** @type {string} */ s) => s.trim())
      .filter(Boolean),
    harte_kriterien: {
      wohnsitz: [],
      durchfuehrungsort: [],
      traegerschaft: ["einzelperson", "gruppe", "organisation"],
      studentisch_erlaubt: true,
    },
    weiche_kriterien: {
      sparten: [],
      projektarten: [],
      budget_min: null,
      budget_max: null,
      waehrung: "EUR",
      zeitpunkt: eingabe.zeitpunkt ?? "fristen",
    },
  };
}

/**
 * Umgekehrt: eine vorhandene eigene Förderung als Formular-Startwerte.
 * @param {any} f
 */
export function eingabeAus(f) {
  const frist = (f?.fristen ?? [])[0];
  return {
    name: f?.name ?? "",
    foerdergeber: f?.foerdergeber ?? "",
    land: f?.land || "ANDERES",
    webseite: f?.webseite ?? "",
    foerderhoehe: f?.foerderhoehe_text === "—" ? "" : (f?.foerderhoehe_text ?? ""),
    maxAnteil: f?.max_anteil_prozent == null ? "" : String(f.max_anteil_prozent),
    anteilAusnahme: !!f?.anteil_ausnahme,
    beschreibung: f?.beschreibung ?? "",
    zeitpunkt: f?.weiche_kriterien?.zeitpunkt ?? "fristen",
    frist: typeof frist === "object" && frist ? (frist.datum ?? "") : (frist ?? ""),
    einreichOnline: !!f?.einreichung_online,
    einreichUrl: f?.einreich_url ?? "",
    fristHinweis: f?.frist_hinweis ?? "",
  };
}

/** @param {string[]} a @param {string[]} b */
function gleicheListe(a, b) {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/**
 * Steht beim Antrag noch die Einreichfrist aus der Förderung – oder hat man
 * sie auf der Antrags-Seite selbst geändert?
 * @param {any} f @param {any} antrag
 */
export function fristSelbstGeaendert(f, antrag) {
  if (!Array.isArray(antrag?.offizielleFristen)) return false;
  return !gleicheListe(antrag.offizielleFristen, offizielleFristenAus(f));
}

/**
 * Geänderte Angaben übernehmen (gleiche id, Antrag bleibt erhalten).
 * Unterlagen-Liste, Kontakt und eigene Fristen des Antrags bleiben
 * unangetastet. Die Einreichfrist des Antrags folgt nur dann mit, wenn man
 * sie dort nicht schon selbst geändert hatte. Ebenso der Name einer
 * Geldquelle (Abrechnung), die noch genau den alten Namen trägt – eine dort
 * selbst vergebene Bezeichnung bleibt.
 * @param {any} projekt @param {string} id @param {any} eingabe
 * @returns {{ ok: true } | { ok: false, fehler: string }}
 */
export function eigeneFoerderungAendern(projekt, id, eingabe) {
  const f = (projekt?.eigeneFoerderungen ?? []).find((/** @type {any} */ x) => x.id === id);
  if (!f) return { ok: false, fehler: "Diese Förderung wurde nicht gefunden." };
  if (!String(eingabe?.name ?? "").trim()) return { ok: false, fehler: "Bitte gib einen Namen an." };

  const antrag = projekt.antraege?.[id];
  const fristFolgt = antrag && !fristSelbstGeaendert(f, antrag);
  const alterName = f.name;

  Object.assign(f, felderAus(eingabe));
  f.weiche_kriterien = { ...(f.weiche_kriterien ?? {}), zeitpunkt: eingabe.zeitpunkt ?? "fristen" };

  if (fristFolgt) antrag.offizielleFristen = offizielleFristenAus(f);
  for (const q of projekt.abrechnung?.quellen ?? []) {
    if (q.foerderId === id && q.name === alterName) q.name = f.name;
  }
  return { ok: true };
}
