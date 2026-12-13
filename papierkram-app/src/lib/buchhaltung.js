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
  soll: { titel: "Wenn die Leistung erbracht ist", text: "Die Steuer fällt an, sobald du die Arbeit erledigt hast – auch wenn noch nicht bezahlt wurde („Soll-Versteuerung“). Bei Rechnungen aus Papierkram zählt das Leistungsdatum." },
};

/** Lesbare Namen der Felder fürs Änderungsprotokoll. */
export const FELDNAMEN = {
  name: "Name",
  rechtsform: "Rechtsform",
  gemeinnuetzig: "Gemeinnützig",
  "ust.art": "Umsatzsteuer",
  "ust.versteuerung": "Steuer fällig",
  "ust.zeitraum": "Meldung",
  "ust.dauerfrist": "Dauerfristverlängerung",
  "ust.gruendungsjahr": "Selbständig seit",
  "ust.vorjahr_jahr": "Umsatz im Vorjahr – Jahr",
  "ust.vorjahr_cent": "Umsatz im Vorjahr",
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

/** Konten, die jede neue Buchhaltung bekommt. IDs sind fest (stehen in Buchungen). */
export const KONTO_ARTEN = { bank: "Bankkonto", kasse: "Bargeld", privat: "Privat" };
const STANDARD_KONTEN = [
  { id: "bank", name: "Bankkonto", art: "bank" },
  { id: "kasse", name: "Barkasse", art: "kasse" },
];
/** Für Selbständige und Gruppen: eigenes Geld, das rein- oder rausgeht (Einlage/Entnahme). */
const PRIVAT_KONTO = { id: "privat", name: "Privat (eigenes Geld)", art: "privat" };

/**
 * Ergänzt fehlende Felder mit Standardwerten (z. B. bei Buchhaltungen aus
 * einer älteren Programmversion). Ändert vorhandene Werte nie.
 *
 * Das JOURNAL wird dabei nicht kopiert und nie verändert: Die Buchungen
 * sind versiegelt (Hash-Kette), schon ein ergänztes Feld würde sie
 * ungültig machen. Neue Buchungen entstehen nur über journal.js.
 */
export function normalisieren(daten) {
  // Kopie über JSON statt structuredClone: Svelte reicht Daten als
  // "Proxy" weiter, die structuredClone nicht kopieren kann. Die
  // Buchhaltung ist ohnehin reines JSON (so liegt sie auch im Tresor).
  const { journal, ...rest } = daten ?? {};
  const d = JSON.parse(JSON.stringify(rest));
  d.format ??= FORMAT;
  d.version ??= FORMAT_VERSION;
  d.name ??= "";
  d.land ??= "DE";
  d.waehrung ??= "EUR";
  if (!RECHTSFORMEN[d.rechtsform]) d.rechtsform = "person";
  d.gemeinnuetzig = d.rechtsform === "verein" ? Boolean(d.gemeinnuetzig) : false;
  d.ust = { art: "ku", versteuerung: "ist", zeitraum: "quartal", dauerfrist: false, gruendungsjahr: null, vorjahr_jahr: null, vorjahr_cent: null, ...(d.ust ?? {}) };
  d.stammdaten = { ...LEERE_STAMMDATEN, ...(d.stammdaten ?? {}) };
  d.konten ??= STANDARD_KONTEN.map((k) => ({ ...k }));
  if (d.rechtsform !== "verein" && !d.konten.some((k) => k.id === "privat")) d.konten.push({ ...PRIVAT_KONTO });
  d.protokoll ??= [];
  d.belege ??= []; // seit P3: Liste der verschlüsselt abgelegten Belege
  d.zuordnungen ??= []; // seit P3: Protokoll Beleg <-> Buchung
  d.archive ??= []; // seit P4: Liste der erstellten Archive (wann, wohin, bis Nr.)
  d.bankimporte ??= []; // seit P5: Zeilen aus Kontoauszügen (bank.js)
  d.bankdateien ??= []; // seit P5: welche Auszugs-Dateien wann importiert wurden
  // seit P6: Übergaben aus Antrag 3000 (uebergabe.js)
  d.projekte ??= [];
  d.geldquellen ??= [];
  d.a3k_belege ??= [];
  d.uebergaben ??= [];
  d.kopplungen ??= [];
  d.ust_meldungen ??= []; // seit P7b: abgeschlossene Umsatzsteuer-Meldungen (ust.js), nur anhängen
  d.jahresangaben ??= {}; // seit P8c: Angaben zur EÜR je Jahr (jahresangaben.js)
  d.anlagen ??= []; // seit AfA-Etappe: Anlagenverzeichnis (anlagen.js)
  d.rechnungen ??= []; // seit P9a: geschriebene Rechnungen und Entwürfe (rechnungen.js)
  d.adressbuch ??= []; // seit P9a: Empfänger:innen für Rechnungen
  d.rechnung_abschluesse ??= []; // seit P9b: „Rest erledigt“-Markierungen (nur anhängen)
  d.rechnung_einstellungen = { start: {}, ...(d.rechnung_einstellungen ?? {}) };
  d.personen ??= []; // seit P10b: Personen (Übungsleiter-/Ehrenamtspauschale), nie gelöscht
  d.pauschal_erklaerungen ??= []; // seit P10b: Erklärungen je Person, Jahr und Pauschale (personen.js)
  d.journal = journal ? [...journal] : [];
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
  // Ohne Kopie (wird bei jeder Anzeige aufgerufen; das Journal kann groß sein).
  const fehler = {};
  const fehlt = [];
  if (!String(bh.name ?? "").trim()) fehler.name = "Bitte gib einen Namen ein.";
  const s = { ...LEERE_STAMMDATEN, ...(bh.stammdaten ?? {}) };
  if (s.ust_id && !/^DE\d{9}$/.test(s.ust_id.replace(/\s+/g, "").toUpperCase()))
    fehler["stammdaten.ust_id"] = "Eine deutsche USt-IdNr. hat die Form DE und 9 Ziffern, z. B. DE123456789.";
  // Steuernummer: auf dem Bescheid z. B. 12/345/67890 (10–11 Ziffern),
  // im ELSTER-Format 13 Ziffern. Erlaubt sind nur Ziffern, / und Leerzeichen.
  if (s.steuernummer) {
    const ziffern = s.steuernummer.replace(/\D/g, "").length;
    if (!/^[\d\s/]+$/.test(s.steuernummer) || ziffern < 10 || ziffern > 13)
      fehler["stammdaten.steuernummer"] = "Eine Steuernummer besteht nur aus Ziffern (10 bis 13) und Schrägstrichen, z. B. 12/345/67890.";
  }
  // Kleinunternehmer-Wächter (P7c): Jahr und Vorjahresumsatz, beides freiwillig.
  const u = bh.ust ?? {};
  if (u.gruendungsjahr != null && !(Number.isInteger(u.gruendungsjahr) && u.gruendungsjahr >= 1900 && u.gruendungsjahr <= 2100))
    fehler["ust.gruendungsjahr"] = "Bitte ein Jahr mit vier Ziffern, z. B. 2019.";
  if (u.vorjahr_cent != null && !(Number.isFinite(u.vorjahr_cent) && u.vorjahr_cent >= 0))
    fehler["ust.vorjahr_cent"] = "Das ist kein Betrag. Schreib ihn z. B. so: 18.000 oder 18.000,00";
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
  const teile = [(RECHTSFORMEN[bh.rechtsform] ?? RECHTSFORMEN.person).titel];
  if (bh.rechtsform === "verein" && bh.gemeinnuetzig) teile.push("gemeinnützig");
  teile.push(bh.ust?.art === "regel" ? "mit Umsatzsteuer" : "Kleinunternehmer");
  return teile.join(" · ");
}

/**
 * Neues Konto (z. B. zweites Bankkonto, PayPal). Kommt ins Protokoll.
 * Konten werden nie gelöscht – Buchungen verweisen auf ihre ID.
 */
export function kontoAnlegen(bh, { name, art }, jetzt, appVersion) {
  const neu = normalisieren(bh);
  const titel = String(name ?? "").trim();
  if (!titel) throw new Error("Bitte gib dem Konto einen Namen.");
  if (!KONTO_ARTEN[art]) throw new Error("Bitte wähle die Art des Kontos.");
  if (neu.konten.some((k) => k.name.toLowerCase() === titel.toLowerCase())) throw new Error("Ein Konto mit diesem Namen gibt es schon.");
  let n = neu.konten.length + 1;
  while (neu.konten.some((k) => k.id === "k" + n)) n++;
  const konto = { id: "k" + n, name: titel, art };
  neu.konten.push(konto);
  neu.protokoll.push({ wann: jetzt, was: "konto_angelegt", feld: "konten", neu: `${titel} (${KONTO_ARTEN[art]})`, app_version: appVersion });
  return { bh: neu, konto };
}

/** Konto umbenennen. Die ID bleibt, darum passen alte Buchungen weiter. */
export function kontoUmbenennen(bh, id, name, jetzt, appVersion) {
  const neu = normalisieren(bh);
  const konto = neu.konten.find((k) => k.id === id);
  const titel = String(name ?? "").trim();
  if (!konto) throw new Error("Dieses Konto gibt es nicht.");
  if (!titel) throw new Error("Bitte gib dem Konto einen Namen.");
  if (titel === konto.name) return { bh: neu, geaendert: false };
  if (neu.konten.some((k) => k.id !== id && k.name.toLowerCase() === titel.toLowerCase())) throw new Error("Ein Konto mit diesem Namen gibt es schon.");
  neu.protokoll.push({ wann: jetzt, was: "konto_umbenannt", feld: "konten", alt: konto.name, neu: titel, app_version: appVersion });
  konto.name = titel;
  return { bh: neu, geaendert: true };
}

export function kontoName(bh, id) {
  return bh.konten?.find((k) => k.id === id)?.name ?? id ?? "";
}
