// ============================================================
// Buchhaltung: Grunddaten, Stammdaten und Änderungsprotokoll.
//
// Reine Rechenregeln ohne App-Bezug (kein Tauri, kein Svelte), damit
// tests/buchhaltung-test.mjs sie direkt mit Node prüfen kann.
//
// WARUM ein Protokoll schon jetzt: Die GoBD verlangen, dass auch Änderungen
// an Stammdaten und Einstellungen nachvollziehbar bleiben (wer, wann, was,
// mit welcher Programmversion). Wird das Fundament gleich so gebaut, muss
// später nichts nachgerüstet werden.
// ============================================================

export const FORMAT = "papierkram-buchhaltung";
export const FORMAT_VERSION = 1;

export const RECHTSFORMEN = {
  person: { titel: "Selbständig", text: "Du arbeitest freiberuflich auf eigene Rechnung." },
  verein: { titel: "Verein", text: "Ein eingetragener oder nicht eingetragener Verein." },
  gbr: { titel: "Freie Gruppe (GbR)", text: "Mehrere Personen machen gemeinsam ein Projekt oder eine Gruppe." },
};

export const UST_ARTEN = {
  ku: {
    titel: "Kleinunternehmer:in",
    text: "Du schreibst keine Umsatzsteuer auf Rechnungen und meldest keine ans Finanzamt. Das geht, solange die Einnahmen im Vorjahr unter 25.000 € und im laufenden Jahr unter 100.000 € liegen.",
  },
  regel: {
    titel: "Mit Umsatzsteuer",
    text: "Du schlägst Umsatzsteuer auf (meist 7 % oder 19 %) und meldest sie regelmäßig ans Finanzamt. Die Steuer in deinen Einkäufen bekommst du dafür zurück.",
  },
};

export const ZEITRAEUME = {
  monat: "jeden Monat",
  quartal: "alle drei Monate (Quartal)",
  jahr: "einmal im Jahr",
};

export const VERSTEUERUNG = {
  ist: { titel: "Wenn das Geld da ist", text: "Die Steuer fällt an, sobald die Zahlung eingeht („Ist-Versteuerung“). Üblich bei Freiberufler:innen und kleinen Vereinen." },
  soll: { titel: "Wenn die Rechnung geschrieben ist", text: "Die Steuer fällt schon mit der Rechnung an, auch wenn noch nicht bezahlt wurde („Soll-Versteuerung“)." },
};

/** Lesbare Namen der Felder fürs Änderungsprotokoll. */
export const FELDNAMEN = {
  name: "Name",
  rechtsform: "Rechtsform",
  gemeinnuetzig: "Gemeinnützig",
  "ust.art": "Umsatzsteuer",
  "ust.versteuerung": "Steuer fällig",
  "ust.zeitraum": "Meldung",
  "stammdaten.name": "Name auf Rechnungen",
  "stammdaten.strasse": "Straße",
  "stammdaten.plz": "PLZ",
  "stammdaten.ort": "Ort",
  "stammdaten.email": "E-Mail",
  "stammdaten.steuernummer": "Steuernummer",
  "stammdaten.ust_id": "USt-IdNr.",
  "stammdaten.iban": "IBAN",
};

const LEERE_STAMMDATEN = { name: "", strasse: "", plz: "", ort: "", email: "", steuernummer: "", ust_id: "", iban: "" };

/** Eine neue, leere Buchhaltung. `jetzt` als ISO-Text, damit Tests feste Zeiten nutzen können. */
export function neueBuchhaltung({ name, rechtsform = "person" }, jetzt, appVersion) {
  const bh = normalisieren({ format: FORMAT, version: FORMAT_VERSION, name: String(name ?? "").trim(), rechtsform, angelegt_am: jetzt });
  bh.protokoll.push({ wann: jetzt, was: "angelegt", app_version: appVersion });
  return bh;
}

/**
 * Ergänzt fehlende Felder mit Standardwerten (z. B. bei Buchhaltungen aus
 * einer älteren Programmversion). Ändert vorhandene Werte nie.
 */
export function normalisieren(daten) {
  // Kopie über JSON statt structuredClone: Svelte reicht Daten als
  // "Proxy" weiter, die structuredClone nicht kopieren kann. Die
  // Buchhaltung ist ohnehin reines JSON (so liegt sie auch im Tresor).
  const d = JSON.parse(JSON.stringify(daten ?? {}));
  d.format ??= FORMAT;
  d.version ??= FORMAT_VERSION;
  d.name ??= "";
  d.land ??= "DE";
  d.waehrung ??= "EUR";
  if (!RECHTSFORMEN[d.rechtsform]) d.rechtsform = "person";
  d.gemeinnuetzig = d.rechtsform === "verein" ? Boolean(d.gemeinnuetzig) : false;
  d.ust = { art: "ku", versteuerung: "ist", zeitraum: "quartal", ...(d.ust ?? {}) };
  d.stammdaten = { ...LEERE_STAMMDATEN, ...(d.stammdaten ?? {}) };
  d.protokoll ??= [];
  return d;
}

/** Wert an einem Pfad wie "ust.art" lesen. */
function lesen(obj, pfad) {
  return pfad.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

/** Wert an einem Pfad setzen (in einer Kopie). */
function setzen(obj, pfad, wert) {
  const teile = pfad.split(".");
  let o = obj;
  for (const k of teile.slice(0, -1)) o = o[k] ??= {};
  o[teile.at(-1)] = wert;
}

/** Leerzeichen am Rand weg; Steuer-IDs und IBAN ohne Leerzeichen, in Großbuchstaben. */
function aufbereiten(pfad, wert) {
  if (typeof wert !== "string") return wert;
  if (pfad === "stammdaten.ust_id" || pfad === "stammdaten.iban") return wert.replace(/\s+/g, "").toUpperCase();
  return wert.trim();
}

/**
 * Übernimmt geänderte Stammdaten und schreibt für jedes geänderte Feld
 * einen Protokolleintrag (alt → neu). Gibt die neue Buchhaltung und die
 * Liste der geänderten Felder zurück; das Original bleibt unverändert.
 */
export function stammdatenAendern(bh, entwurf, jetzt, appVersion) {
  const neu = normalisieren(bh);
  const geaendert = [];
  // Gemeinnützig gibt es nur beim Verein.
  const rechtsform = lesen(entwurf, "rechtsform") ?? neu.rechtsform;
  if (rechtsform !== "verein") entwurf = { ...entwurf, gemeinnuetzig: false };
  for (const pfad of Object.keys(FELDNAMEN)) {
    const wert = aufbereiten(pfad, lesen(entwurf, pfad));
    if (wert === undefined) continue;
    const alt = lesen(neu, pfad);
    if (wert === alt) continue;
    setzen(neu, pfad, wert);
    geaendert.push(pfad);
    neu.protokoll.push({ wann: jetzt, was: "geaendert", feld: pfad, alt, neu: wert, app_version: appVersion });
  }
  return { bh: neu, geaendert };
}

/** IBAN-Prüfziffer (ISO 13616, mod 97). Leere IBAN gilt als „nicht angegeben“, nicht als falsch. */
export function ibanGueltig(iban) {
  const s = String(iban ?? "").replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return false;
  const umgestellt = s.slice(4) + s.slice(0, 4);
  let rest = 0;
  for (const z of umgestellt) {
    const zahl = /\d/.test(z) ? z : String(z.charCodeAt(0) - 55);
    for (const ziffer of zahl) rest = (rest * 10 + Number(ziffer)) % 97;
  }
  return rest === 1;
}

/**
 * Hinweise zu den Stammdaten. `fehler` verhindert das Speichern,
 * `fehlt` sind offene Angaben (später auf der Übersicht als Aufgabe).
 */
export function pruefen(bh) {
  const d = normalisieren(bh);
  const fehler = {};
  const fehlt = [];
  if (!d.name.trim()) fehler.name = "Bitte gib einen Namen ein.";
  const s = d.stammdaten;
  if (s.ust_id && !/^DE\d{9}$/.test(s.ust_id.replace(/\s+/g, "").toUpperCase()))
    fehler["stammdaten.ust_id"] = "Eine deutsche USt-IdNr. hat die Form DE und 9 Ziffern, z. B. DE123456789.";
  // Steuernummer: auf dem Bescheid z. B. 12/345/67890 (10–11 Ziffern),
  // im ELSTER-Format 13 Ziffern. Erlaubt sind nur Ziffern, / und Leerzeichen.
  if (s.steuernummer) {
    const ziffern = s.steuernummer.replace(/\D/g, "").length;
    if (!/^[\d\s/]+$/.test(s.steuernummer) || ziffern < 10 || ziffern > 13)
      fehler["stammdaten.steuernummer"] = "Eine Steuernummer besteht nur aus Ziffern (10 bis 13) und Schrägstrichen, z. B. 12/345/67890.";
  }
  if (s.iban && !ibanGueltig(s.iban)) fehler["stammdaten.iban"] = "Diese IBAN stimmt nicht – bitte noch einmal prüfen.";
  if (s.plz && !/^\d{5}$/.test(s.plz.trim())) fehler["stammdaten.plz"] = "Eine deutsche Postleitzahl hat 5 Ziffern.";
  if (s.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.email.trim())) fehler["stammdaten.email"] = "Das sieht nicht wie eine E-Mail-Adresse aus.";
  if (!s.name) fehlt.push("Name für Rechnungen");
  if (!s.strasse || !s.plz || !s.ort) fehlt.push("Anschrift");
  if (!s.steuernummer) fehlt.push("Steuernummer");
  if (!s.iban) fehlt.push("IBAN");
  return { fehler, fehlt, ok: Object.keys(fehler).length === 0 };
}

/** Kurze Beschreibung für Umschalter und Übersicht, z. B. „Verein · gemeinnützig“. */
export function kurzbeschreibung(bh) {
  const d = normalisieren(bh);
  const teile = [RECHTSFORMEN[d.rechtsform].titel];
  if (d.gemeinnuetzig) teile.push("gemeinnützig");
  teile.push(d.ust.art === "ku" ? "Kleinunternehmer" : "mit Umsatzsteuer");
  return teile.join(" · ");
}
