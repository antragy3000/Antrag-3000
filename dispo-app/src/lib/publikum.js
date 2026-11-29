// Barrierefreiheit für das Publikum (Etappe D2a).
//
// Drei Orte, je einmal erfasst (Konzept, „Barrierefreiheit für das Publikum“):
// - SPIELSTÄTTE: was das ganze Haus bietet (WC, Ruheraum …), Anfahrt und
//   eine Ansprechperson für Fragen.
// - RAUM: was je Saal verschieden sein kann – stufenloser Zugang, Höranlage,
//   Rollstuhl- und Begleitplätze (das Studio im 2. Stock ohne Aufzug ist
//   nicht stufenlos, auch wenn der große Saal es ist).
// - VORSTELLUNG: was es an diesem Abend zusätzlich gibt (Audiodeskription,
//   Gebärdensprache, Übertitel …). Nur bei Termin-Art „Vorstellung“.
// - PRODUKTION: Inhaltshinweise (Stroboskop, Nebel …) mit ungefährem
//   Zeitpunkt – sie gelten für jede Vorstellung des Stücks.
//
// Datenstufe: Alles hier ist für die Öffentlichkeit gedacht (Stufe 3) – es
// erscheint später im öffentlichen Spielplan (D2b) und in pretix (D4). Darum
// steht hier nichts Persönliches außer der Ansprechperson, die man genau
// dafür einträgt.
//
// WARUM eigene Datei ohne Importe: bestand.js und termine.js prüfen damit
// ihre Felder; so entsteht kein Kreis von Importen.

export const MERKMALE = [
  { k: "stufenlos", text: "Stufenlos erreichbar", kurz: "stufenlos", raum: true },
  { k: "wc", text: "Barrierefreies WC", kurz: "barrierefreies WC" },
  { k: "hoeranlage", text: "Induktive Höranlage", kurz: "Höranlage", raum: true },
  { k: "ruheraum", text: "Ruheraum während der Vorstellung", kurz: "Ruheraum" },
  { k: "assistenzhunde", text: "Assistenzhunde willkommen", kurz: "Assistenzhunde willkommen" },
];
/** Gilt fürs ganze Haus (Häkchen an der Spielstätte). */
export const HAUS_MERKMALE = MERKMALE.filter((m) => !m.raum);
/** Kann je Raum verschieden sein (Häkchen je Raum). */
export const RAUM_MERKMALE = MERKMALE.filter((m) => m.raum);

export const ANGEBOTE = [
  { k: "audiodeskription", text: "Audiodeskription", kurz: "AD" },
  { k: "gebaerdensprache", text: "Gebärdensprache (DGS)", kurz: "DGS" },
  { k: "uebertitel", text: "Übertitel", kurz: "Übertitel" },
  { k: "relaxed", text: "Relaxed Performance", kurz: "Relaxed" },
  { k: "tastfuehrung", text: "Tastführung", kurz: "Tastführung" },
  { k: "einfache_sprache", text: "Einfache Sprache", kurz: "Einfache Sprache" },
];

// Übertitel-Sprachen zum Anhaken; seltene Sprachen als Freitext („weitere“).
export const SPRACHEN = [
  { k: "de", text: "Deutsch", kurz: "DE" },
  { k: "en", text: "Englisch", kurz: "EN" },
  { k: "fr", text: "Französisch", kurz: "FR" },
  { k: "it", text: "Italienisch", kurz: "IT" },
  { k: "tr", text: "Türkisch", kurz: "TR" },
  { k: "ar", text: "Arabisch", kurz: "AR" },
  { k: "uk", text: "Ukrainisch", kurz: "UK" },
];

export const HINWEIS_ARTEN = [
  { k: "stroboskop", text: "Stroboskop-Licht" },
  { k: "nebel", text: "Nebel" },
  { k: "laut", text: "Laute Geräusche" },
  { k: "nacktheit", text: "Nacktheit" },
  { k: "thema", text: "Sensible Themen" },
  { k: "sonstiges", text: "Sonstiges" },
];

// ---- Helfer (bewusst hier, siehe oben) ----
const text = (v, max = 120) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const mehrzeilig = (v, max = 400) =>
  String(v ?? "")
    .split(/\r?\n/)
    .map((z) => z.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n")
    .slice(0, max);
const nurBekannte = (liste, erlaubt) => {
  const set = new Set(Array.isArray(liste) ? liste : []);
  return erlaubt.filter((x) => set.has(x.k)).map((x) => x.k); // feste Reihenfolge, keine Doppelten
};
const uhrzeitOk = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

// ---- Spielstätte ----
export const leerSpielstaette = () => ({ merkmale: [], anfahrt: "", kontakt: { name: "", telefon: "", email: "" } });

/** -> {fehler, wert}; Fehler-Schlüssel beginnen mit "bf-". */
export function spielstaetteBf(f) {
  const fehler = {};
  const wert = {
    merkmale: nurBekannte(f?.merkmale, HAUS_MERKMALE),
    anfahrt: mehrzeilig(f?.anfahrt, 600),
    kontakt: { name: text(f?.kontakt?.name, 80), telefon: text(f?.kontakt?.telefon, 40), email: text(f?.kontakt?.email) },
  };
  if (wert.kontakt.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(wert.kontakt.email)) fehler["bf-email"] = "Die Mailadresse sieht unvollständig aus.";
  return { fehler, wert };
}

/** Merkmale eines Raums (stufenlos, Höranlage) – nur bekannte, feste Reihenfolge. */
export const raumMerkmale = (liste) => nurBekannte(liste, RAUM_MERKMALE);

/**
 * Ältere Daten: „stufenlos“ und „Höranlage“ waren fürs ganze Haus angehakt.
 * Dann galten sie für jeden Raum – also dorthin übertragen. Gibt die
 * Spielstätte unverändert zurück, wenn nichts zu tun ist.
 */
export function raumMerkmaleUebertragen(s) {
  const haus = Array.isArray(s.barrierefrei?.merkmale) ? s.barrierefrei.merkmale : [];
  const alt = haus.filter((k) => RAUM_MERKMALE.some((m) => m.k === k));
  if (!alt.length) return s;
  return {
    ...s,
    raeume: s.raeume.map((r) => ({ ...r, merkmale: raumMerkmale([...(r.merkmale ?? []), ...alt]) })),
    barrierefrei: { ...s.barrierefrei, merkmale: haus.filter((k) => !alt.includes(k)) },
  };
}

/** Rollstuhl- und Begleitplätze eines Raums prüfen (Teil von spielstaettePruefen). */
export function raumPlaetzeFehler(r, i) {
  const name = r.name ? `Raum „${r.name}“` : `Raum ${i + 1}`;
  if (Number.isNaN(r.rollstuhl) || Number.isNaN(r.begleitung)) return `${name}: Rollstuhl- und Begleitplätze bitte als ganze Zahl angeben.`;
  if (r.kapazitaet != null && !Number.isNaN(r.kapazitaet) && (r.rollstuhl ?? 0) + (r.begleitung ?? 0) > r.kapazitaet)
    return `${name}: Mehr Rollstuhl- und Begleitplätze als Plätze insgesamt.`;
  return "";
}

// ---- Vorstellung ----
// sprachen = angehakte Übertitel-Sprachen (ab Praxistest), uebertitel = weitere als Text.
export const leerVorstellung = () => ({ angebote: [], sprachen: [], uebertitel: "", tastfuehrung: "" });

/** Immer gleiche Form (ältere Termine haben kein „sprachen“) – für Vergleiche. */
export const vorstellungKanon = (bf) => ({
  angebote: Array.isArray(bf?.angebote) ? bf.angebote : [],
  sprachen: Array.isArray(bf?.sprachen) ? bf.sprachen : [],
  uebertitel: bf?.uebertitel ?? "",
  tastfuehrung: bf?.tastfuehrung ?? "",
});

/** -> {fehler, wert}. Nur Vorstellungen tragen Angebote; sonst bleibt es leer. */
export function vorstellungBf(f, art) {
  const fehler = {};
  if (art !== "vorstellung") return { fehler, wert: leerVorstellung() };
  const angebote = nurBekannte(f?.angebote, ANGEBOTE);
  const wert = {
    angebote,
    // Zusatzangaben nur, wenn das Angebot gewählt ist – sonst bliebe Altes stehen.
    sprachen: angebote.includes("uebertitel") ? nurBekannte(f?.sprachen, SPRACHEN) : [],
    uebertitel: angebote.includes("uebertitel") ? text(f?.uebertitel, 40) : "",
    tastfuehrung: angebote.includes("tastfuehrung") ? text(f?.tastfuehrung, 5) : "",
  };
  if (wert.tastfuehrung && !uhrzeitOk(wert.tastfuehrung)) fehler["bf-tast"] = "Die Uhrzeit der Tastführung bitte wie 19:00 angeben (oder leer lassen).";
  return { fehler, wert };
}

// ---- Produktion ----
/** Inhaltshinweise prüfen. -> {fehler, wert: [...]}; Fehler "inhalt-i". */
export function inhaltshinweise(liste) {
  const fehler = {};
  const wert = (Array.isArray(liste) ? liste : []).map((h) => ({
    id: h.id,
    art: HINWEIS_ARTEN.some((a) => a.k === h.art) ? h.art : "sonstiges",
    text: text(h.text, 120),
    zeitpunkt: text(h.zeitpunkt, 60),
  }));
  wert.forEach((h, i) => {
    if ((h.art === "sonstiges" || h.art === "thema") && !h.text)
      fehler[`inhalt-${i}`] = `Hinweis ${i + 1}: Bitte kurz beschreiben, worum es geht (z. B. „Gewalt“, „Suizid“).`;
  });
  return { fehler, wert };
}

// ---- Texte zum Anzeigen ----
const artText = (k) => HINWEIS_ARTEN.find((a) => a.k === k)?.text ?? k;

/** "Stroboskop-Licht, ca. Minute 40" bzw. "Sensible Themen: Gewalt". */
export function inhaltText(h) {
  const kopf = h.art === "sonstiges" ? h.text : `${artText(h.art)}${h.text ? `: ${h.text}` : ""}`;
  return [kopf, h.zeitpunkt].filter(Boolean).join(", ");
}

/** "stufenlos, barrierefreies WC, Höranlage" – leer, wenn nichts angegeben. */
export const merkmaleText = (bf) => (bf?.merkmale ?? []).map((k) => MERKMALE.find((m) => m.k === k)?.kurz ?? k).join(", ");

/** Sprachen der Übertitel: "Deutsch, Englisch, Polnisch" bzw. kurz "DE/EN/Polnisch". */
export function uebertitelText(bf, kurz = false) {
  const l = (bf?.sprachen ?? []).map((k) => SPRACHEN.find((s) => s.k === k)).filter(Boolean).map((s) => (kurz ? s.kurz : s.text));
  if (bf?.uebertitel) l.push(bf.uebertitel);
  return l.join(kurz ? "/" : ", ");
}

/** "Audiodeskription, Übertitel (DE/EN), Tastführung 19:00" (lang) bzw. mit Kurzformen. */
export function angeboteText(bf, kurz = false) {
  return (bf?.angebote ?? [])
    .map((k) => {
      const a = ANGEBOTE.find((x) => x.k === k);
      const name = a ? (kurz ? a.kurz : a.text) : k;
      if (k === "uebertitel" && uebertitelText(bf, kurz)) return `${name} (${uebertitelText(bf, kurz)})`;
      if (k === "tastfuehrung" && bf.tastfuehrung) return `${name} ${bf.tastfuehrung}`;
      return name;
    })
    .join(", ");
}

/** Raum-Merkmale als Text, z. B. "stufenlos, Höranlage". */
export const raumMerkmaleText = (r) => raumMerkmale(r?.merkmale).map((k) => MERKMALE.find((m) => m.k === k).kurz).join(", ");

/** "4 Rollstuhl- und 4 Begleitplätze" – leer, wenn keine angegeben. */
export function rollstuhlText(r) {
  const a = r?.rollstuhl || 0;
  const b = r?.begleitung || 0;
  if (a && b) return `${a} Rollstuhl- und ${b} Begleitplätze`;
  if (a) return `${a} Rollstuhlplätze`;
  if (b) return `${b} Begleitplätze`;
  return "";
}
