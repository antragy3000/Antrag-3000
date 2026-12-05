// ============================================================
// Rechnungen schreiben (P9a) – reine Funktionen, ohne Fenster testbar.
//
// Ablauf: Eine Rechnung beginnt als ENTWURF (frei änderbar und löschbar).
// „Fertigstellen“ prüft die Pflichtangaben, vergibt die nächste Nummer,
// und die Seite erzeugt daraus das PDF und legt es verschlüsselt als Beleg
// ab. Ab dann ist die Rechnung unveränderlich: Sie enthält einen
// Schnappschuss von Absender, Empfänger und Positionen, und angezeigt wird
// immer die versiegelte Datei – nie ein neu erzeugtes PDF. (Spezifikation
// „P9 Rechnungen schreiben“.)
//
// WARUM die Nummer erst beim Fertigstellen: Rechnungsnummern müssen
// fortlaufend sein und dürfen nur einmal vergeben werden (§ 14 Abs. 4 Nr. 4
// UStG). Ein gelöschter Entwurf hinterlässt so keine Lücke. Die Seite ruft
// fertigVorbereiten() und fertigEintragen() in DERSELBEN Speicher-
// Warteschlange auf – zwei Rechnungen bekommen nie dieselbe Nummer, und
// scheitert das PDF, ist keine Nummer verbraucht.
//
// Welche Angaben Pflicht sind, hängt von der Steuerart ab (am Gesetzestext
// geprüft, Werte in werte.js → RECHNUNGEN):
//  - mit Umsatzsteuer: § 14 Abs. 4 UStG,
//  - Kleinunternehmer:innen: § 34a UStDV – und NIE Umsatzsteuer ausweisen,
//    sonst schuldet man sie trotzdem (§ 14c Abs. 2 UStG),
//  - bis 250 € brutto (Kleinbetrag): § 33 UStDV.
//
// Getestet in tests/rechnungen-test.mjs.
// ============================================================

import { normalisieren } from "./buchhaltung.js";
import { RECHNUNGEN } from "./werte.js";
import { euro, datumDE } from "./geld.js";
import { waechter, umsatzJahr } from "./ku.js";

/** Steuerarten einer Rechnung (eine je Rechnung). */
export const STEUERARTEN = {
  "19": { titel: "19 % Umsatzsteuer", satz: 19 },
  "7": { titel: "7 % Umsatzsteuer", satz: 7, hilfe: "Z. B. Konzert, Theater, Lesung vor Publikum oder Nutzungsrechte (§ 12 Abs. 2 Nr. 7 UStG)." },
  frei: { titel: "steuerfrei (§ 4 Nr. 20 UStG)", satz: 0, hilfe: "Nur mit Bescheinigung der Landesbehörde, z. B. für Theater, Orchester, Chöre." },
  ku: { titel: "Kleinunternehmer:in (keine Umsatzsteuer)", satz: 0 },
};

/** Hinweis auf der Rechnung bei Steuerbefreiung (§ 14 Abs. 4 Nr. 8, § 34a Nr. 5). */
export const STEUER_HINWEIS = {
  ku: "Steuerfrei als Kleinunternehmer nach § 19 Abs. 1 UStG – es wird keine Umsatzsteuer berechnet.",
  frei: "Steuerfrei nach § 4 Nr. 20 UStG.",
};

/** An wen geht die Rechnung? (entscheidet über die E-Rechnung) */
export const EMPFAENGER_ARTEN = {
  unternehmen: { titel: "Firma, Theater, Verein o. Ä. in Deutschland" },
  privat: { titel: "Privatperson" },
  oeffentlich: { titel: "Behörde oder öffentliche Stelle" },
  ausland: { titel: "im Ausland" },
};

export const RECHNUNG_WAS = {
  rechnung_fertig: "Rechnung fertiggestellt",
  rechnung_nummer_start: "Startnummer für Rechnungen",
  // seit P9b (zahlungen.js):
  rechnung_rest_erledigt: "Rechnung: Rest erledigt",
  rechnung_wieder_offen: "Rechnung wieder offen",
  // seit P9c:
  rechnung_storniert: "Rechnung storniert",
};

const LEERER_EMPFAENGER = { name: "", zusatz: "", strasse: "", plz: "", ort: "", land: "", art: "unternehmen" };

// ---------- Kleinigkeiten ----------

const zwei = (n) => String(n).padStart(2, "0");
const jahrVon = (iso) => Number(String(iso ?? "").slice(0, 4));
const MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];

/** "1,5" / "2" / "0,25" -> Tausendstel (1500) oder null. Höchstens 3 Nachkommastellen. */
export function mengeLesen(text) {
  const s = String(text ?? "").trim().replace(/\s/g, "");
  if (!/^\d+([.,]\d{1,3})?$/.test(s)) return null;
  const [g, k = ""] = s.replace(",", ".").split(".");
  const m = Number(g) * 1000 + Number((k + "000").slice(0, 3));
  return m > 0 ? m : null;
}

/** 1500 -> "1,5" */
export function mengeText(milli) {
  const g = Math.floor(milli / 1000), k = String(milli % 1000).padStart(3, "0").replace(/0+$/, "");
  return k ? `${g},${k}` : String(g);
}

/** Datum plus Tage (ISO). */
export function plusTage(iso, tage) {
  const [j, m, t] = iso.split("-").map(Number);
  const d = new Date(Date.UTC(j, m - 1, t + Number(tage)));
  return `${d.getUTCFullYear()}-${zwei(d.getUTCMonth() + 1)}-${zwei(d.getUTCDate())}`;
}

/**
 * Letzter Tag der Leistung: Ende des Zeitraums, Monatsende oder der Tag –
 * ohne Angabe das Rechnungsdatum (dann gilt „Leistung am Rechnungsdatum“).
 * Bei Soll-Versteuerung entsteht die Steuer mit Ablauf des Zeitraums, in dem
 * die Leistung fertig ist (§ 13 Abs. 1 Nr. 1 Buchst. a UStG, P9b-2).
 */
export function leistungsEnde(r) {
  const l = r?.leistung ?? {};
  if (/^\d{4}-\d{2}-\d{2}$/.test(l.bis ?? "")) return l.bis;
  if (/^\d{4}-\d{2}$/.test(l.von ?? "")) {
    const [j, m] = l.von.split("-").map(Number);
    return `${l.von}-${zwei(new Date(Date.UTC(j, m, 0)).getUTCDate())}`;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(l.von ?? "")) return l.von;
  return r?.datum ?? "";
}

/** Leistungszeitpunkt als Text: Tag, Zeitraum oder Monat (§ 31 Abs. 4 UStDV). */
export function leistungText(l) {
  if (!l?.von) return "";
  if (/^\d{4}-\d{2}$/.test(l.von)) return `${MONATE[Number(l.von.slice(5)) - 1]} ${l.von.slice(0, 4)}`;
  if (l.bis && l.bis !== l.von) return `${datumDE(l.von)} bis ${datumDE(l.bis)}`;
  return datumDE(l.von);
}

// ---------- Summen ----------

/** Betrag einer Position in Cent (Menge × Einzelpreis, kaufmännisch gerundet). */
export function positionCent(p) {
  return Math.round((p.einzel_cent * p.menge_milli) / 1000);
}

/**
 * Summen. Mit Umsatzsteuer sind die Preise OHNE Steuer (Entgelt); die Steuer
 * wird auf die Summe gerechnet (§ 14 Abs. 4 Nr. 7 und 8). Sonst ist die
 * Summe gleich dem Rechnungsbetrag.
 */
export function summen(r) {
  const netto = (r.positionen ?? []).reduce((s, p) => s + positionCent(p), 0);
  const satz = STEUERARTEN[r.ust_schluessel]?.satz ?? 0;
  const steuer = Math.round((netto * satz) / 100);
  return { netto, steuer, brutto: netto + steuer, satz };
}

// ---------- Nummern ----------

/** Höchster vergebener Zähler eines Jahres (0 = noch keiner). */
function hoechster(bh, jahr) {
  let max = 0;
  for (const r of bh.rechnungen ?? []) {
    const m = /^(\d{4})-(\d+)$/.exec(r.nummer ?? "");
    if (m && Number(m[1]) === jahr) max = Math.max(max, Number(m[2]));
  }
  return max;
}

/** Die nächste Nummer für ein Jahr, z. B. "2026-001". */
export function naechsteNummer(bh, jahr) {
  const start = Number(bh.rechnung_einstellungen?.start?.[jahr]) || 1;
  const n = Math.max(start, hoechster(bh, jahr) + 1);
  return `${jahr}-${String(n).padStart(3, "0")}`;
}

/**
 * Startnummer für ein Jahr setzen (wer dieses Jahr schon woanders Rechnungen
 * geschrieben hat). Nur nach oben über schon vergebene Nummern – sonst gäbe
 * es eine Nummer doppelt. Kommt ins Änderungsprotokoll.
 */
export function startnummerSetzen(bh, jahr, n, jetzt, appVersion) {
  const neu = normalisieren(bh);
  const j = Number(jahr), zahl = Number(n);
  if (!Number.isInteger(zahl) || zahl < 1 || zahl > 99999) fehlerWerfen({ start: "Bitte eine ganze Zahl ab 1." });
  const hoch = hoechster(neu, j);
  if (zahl <= hoch) fehlerWerfen({ start: `Für ${j} ist schon die Nummer ${j}-${String(hoch).padStart(3, "0")} vergeben. Die nächste muss größer sein.` });
  const alt = neu.rechnung_einstellungen.start[j] ?? null;
  if (alt === zahl) return { bh: neu, geaendert: false };
  neu.rechnung_einstellungen = { ...neu.rechnung_einstellungen, start: { ...neu.rechnung_einstellungen.start, [j]: zahl } };
  neu.protokoll.push({ wann: jetzt, was: "rechnung_nummer_start", feld: "rechnungen", alt: alt ? `${j}: ab ${alt}` : null, neu: `${j}: ab ${zahl}`, app_version: appVersion });
  return { bh: neu, geaendert: true };
}

// ---------- Prüfen ----------

function fehlerWerfen(f) {
  const e = new Error("Bitte die markierten Angaben prüfen.");
  e.fehler = f;
  throw e;
}

/**
 * Pflichtangaben prüfen.
 * @param bh   Buchhaltung (Absender aus den Stammdaten, Steuerart, Wächter)
 * @param r    Rechnung (Entwurf)
 * @param heute  ISO-Datum
 * @returns {{ fehler: Record<string,string>, warnungen: string[], profil: "regel"|"ku"|"klein" }}
 *   fehler verhindern das Fertigstellen; warnungen nicht.
 */
export function rechnungPruefen(bh, r, heute) {
  const f = {}, w = [];
  const s = bh.stammdaten ?? {};
  const ku = bh.ust?.art !== "regel";
  const { brutto } = summen(r);
  const klein = brutto > 0 && brutto <= RECHNUNGEN.kleinbetrag_cent;
  const profil = klein ? "klein" : ku ? "ku" : "regel";
  const e = { ...LEERER_EMPFAENGER, ...(r.empfaenger ?? {}) };
  const leer = (x) => !String(x ?? "").trim();

  // Absender (aus den Einstellungen) – immer Name und Anschrift
  if (leer(s.name) || leer(s.strasse) || leer(s.plz) || leer(s.ort))
    f.absender = "Dein Name und deine vollständige Anschrift fehlen – bitte unter „Einstellungen“ eintragen.";
  if (!klein && leer(s.steuernummer) && leer(s.ust_id))
    f.steuernummer = "Deine Steuernummer (oder USt-IdNr.) fehlt – bitte unter „Einstellungen“ eintragen.";

  // Steuerart passt zur Einstellung? Kleinunternehmer:innen dürfen keine Steuer ausweisen (§ 14c).
  if (ku && r.ust_schluessel !== "ku") f.ust_schluessel = "Als Kleinunternehmer:in darfst du keine Umsatzsteuer ausweisen – sonst schuldest du sie trotzdem (§ 14c UStG).";
  if (!ku && !["19", "7", "frei"].includes(r.ust_schluessel)) f.ust_schluessel = "Bitte den Steuersatz wählen.";

  // Empfänger
  if (!EMPFAENGER_ARTEN[e.art]) f["empfaenger.art"] = "Bitte wählen, an wen die Rechnung geht.";
  if (!klein) {
    if (leer(e.name)) f["empfaenger.name"] = "Name der Empfängerin / des Empfängers fehlt.";
    if (leer(e.strasse) || leer(e.plz) || leer(e.ort)) f["empfaenger.anschrift"] = "Die vollständige Anschrift (Straße, PLZ, Ort) fehlt.";
  } else if (leer(e.name)) {
    w.push("Ohne Empfänger:in – bei Beträgen bis 250 € erlaubt (§ 33 UStDV), aber für dich später schwerer zuzuordnen.");
  }
  if (e.art === "unternehmen" || e.art === "privat" || e.art === "oeffentlich") {
    if (!leer(e.plz) && !/^\d{5}$/.test(e.plz.trim())) f["empfaenger.plz"] = "Eine deutsche Postleitzahl hat 5 Ziffern.";
  }
  if (e.art === "ausland") {
    if (!ku) f["empfaenger.art"] = "Rechnungen ins Ausland haben eigene Regeln (z. B. „Steuerschuldnerschaft des Leistungsempfängers“, Zusammenfassende Meldung). Die kennt Papierkram noch nicht – bitte mit der Steuerberatung schreiben.";
    else w.push("Rechnung ins Ausland: Ob die Kleinunternehmer-Regel hier passt, hängt vom Land und von der Leistung ab – frag im Zweifel deine Steuerberatung.");
    if (leer(e.land)) f["empfaenger.land"] = "Bitte das Land angeben.";
  }
  if (e.art === "oeffentlich") w.push("Behörden und öffentliche Stellen verlangen oft eine E-Rechnung (XRechnung). Frag am besten vorher nach, ob ein PDF reicht.");

  // Datum, Leistung
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r.datum ?? "")) f.datum = "Bitte das Rechnungsdatum angeben.";
  else {
    if (heute && r.datum > heute) w.push("Das Rechnungsdatum liegt in der Zukunft.");
    const spaeter = (bh.rechnungen ?? []).filter((x) => x.nummer && x.id !== r.id && jahrVon(x.datum) === jahrVon(r.datum) && x.datum > r.datum);
    if (spaeter.length) w.push(`Es gibt schon eine Rechnung mit späterem Datum (${spaeter.map((x) => x.nummer).join(", ")}). Die Nummern sollten zur Reihenfolge passen.`);
  }
  const l = r.leistung ?? {};
  const lGut = /^\d{4}-\d{2}(-\d{2})?$/.test(l.von ?? "");
  if (!lGut) {
    if (profil === "regel") f.leistung = "Wann war die Leistung? (Tag, Zeitraum oder Monat – Pflicht nach § 14 Abs. 4 Nr. 6 UStG)";
    else w.push("Ohne Leistungsdatum – erlaubt, aber üblich ist es trotzdem.");
  } else if (l.bis && (!/^\d{4}-\d{2}-\d{2}$/.test(l.bis) || l.bis < l.von)) f.leistung = "Das Ende des Zeitraums liegt vor dem Anfang.";

  // Positionen
  const pos = r.positionen ?? [];
  if (!pos.length) f.positionen = "Bitte mindestens eine Position eintragen (was hast du geleistet?).";
  pos.forEach((p, i) => {
    if (leer(p.text)) f[`pos.${i}.text`] = "Bitte beschreiben, was du geleistet hast.";
    if (!(p.menge_milli > 0)) f[`pos.${i}.menge`] = "Bitte eine Menge größer als 0 (z. B. 1).";
    if (!Number.isInteger(p.einzel_cent) || p.einzel_cent < 0) f[`pos.${i}.preis`] = "Bitte einen Preis wie 450,00.";
  });
  if (pos.length && brutto <= 0 && !Object.keys(f).some((k) => k.startsWith("pos."))) f.positionen = "Der Rechnungsbetrag ist 0 €.";

  // E-Rechnung (§ 14 Abs. 2 Nr. 1 mit Übergang § 27 Abs. 38): nur mit Steuer, an Unternehmen im Inland, über 250 €
  const E = RECHNUNGEN.e_rechnung;
  if (!ku && e.art === "unternehmen" && r.ust_schluessel !== "frei" && !klein) {
    const lj = lGut ? jahrVon(l.von) : jahrVon(r.datum);
    // Gesamtumsatz des Vorjahres (§ 19 Abs. 2) – nur für das Übergangsjahr wichtig
    const vorjahrCent = lj === E.uebergang_jahr ? umsatzJahr(bh, lj - 1) : 0;
    if (lj >= E.pflicht_ab_jahr || (lj === E.uebergang_jahr && vorjahrCent > E.uebergang_umsatz_cent))
      f.e_rechnung = `Für Leistungen ab ${lj >= E.pflicht_ab_jahr ? E.pflicht_ab_jahr : lj} an Unternehmen in Deutschland ist eine E-Rechnung Pflicht (§ 14 Abs. 2 UStG). Die kann Papierkram noch nicht ausstellen.`;
    else if (lj === E.uebergang_jahr)
      w.push(`Für Leistungen ${E.uebergang_jahr} darfst du ein PDF nur schicken, wenn die Empfängerin einverstanden ist – sonst auf Papier (§ 27 Abs. 38 UStG). Ab ${E.pflicht_ab_jahr} ist eine E-Rechnung Pflicht.`);
  }

  // Kleinunternehmer-Grenze schon überschritten?
  if (ku && /^\d{4}/.test(r.datum ?? "")) {
    const st = waechter(bh, jahrVon(r.datum)).stufe;
    if (st === "ueberschritten" || st === "vorjahr_zu_hoch")
      w.push("Laut deinen Buchungen bist du über der Kleinunternehmer-Grenze. Dann müsstest du Umsatzsteuer berechnen – bitte mit Finanzamt oder Steuerberatung klären, bevor du die Rechnung schickst.");
  }
  // P9c: Korrektur einer stornierten Rechnung
  const alt = r.ersetzt ? (bh.rechnungen ?? []).find((x) => x.nummer === r.ersetzt) : null;
  if (alt && r.ust_schluessel && alt.ust_schluessel !== r.ust_schluessel)
    w.push(`Rechnung ${alt.nummer} hatte „${STEUERARTEN[alt.ust_schluessel]?.titel ?? alt.ust_schluessel}“. Schon gebuchte Zahlungen behalten die alte Umsatzsteuer – passt das nicht, korrigiere sie unter „Buchungen“.`);
  // Soll-Versteuerung: Die Steuer zählt im Zeitraum der Leistung (P9b-2). Ist der schon gemeldet?
  if (!ku && bh.ust?.versteuerung === "soll" && ["19", "7", "frei"].includes(r.ust_schluessel) && /^\d{4}-\d{2}-\d{2}$/.test(r.datum ?? "")) {
    const tag = leistungsEnde(r);
    const gemeldet = (t) => [...(bh.ust_meldungen ?? [])].reverse().find((x) => x.von <= t && t <= x.bis);
    const m = gemeldet(tag);
    // gleiche Leistungszeit, nicht mehr als vorher: der gemeldete Zeitraum ändert sich nicht (ust.js kettenPosten)
    const wieVorher = alt && alt.ust_schluessel === r.ust_schluessel && leistungsEnde(alt) === tag && summen(r).brutto <= (alt.summen?.brutto ?? 0);
    if (m && !wieVorher) w.push(`Die Leistung fällt in einen Zeitraum, den du schon gemeldet hast (${datumDE(m.von)} bis ${datumDE(m.bis)}). Nach dem Fertigstellen musst du ihn unter „Umsatzsteuer“ neu melden.`);
    const mAlt = alt && alt.ust_schluessel === r.ust_schluessel && leistungsEnde(alt) !== tag ? gemeldet(leistungsEnde(alt)) : null;
    if (mAlt && mAlt !== m) w.push(`Rechnung ${alt.nummer} zählte im Zeitraum ${datumDE(mAlt.von)} bis ${datumDE(mAlt.bis)}, den du schon gemeldet hast. Mit der neuen Leistungszeit musst du auch ihn neu melden.`);
  }
  return { fehler: f, warnungen: w, profil };
}

// ---------- Entwürfe ----------

/** Nur die gespeicherten Felder eines Entwurfs. */
function entwurfSauber(d) {
  const e = { ...LEERER_EMPFAENGER, ...(d.empfaenger ?? {}) };
  return {
    titel: String(d.titel ?? "").trim().slice(0, 200),
    datum: d.datum ?? "",
    leistung: { von: d.leistung?.von ?? "", bis: d.leistung?.bis ?? "" },
    empfaenger: Object.fromEntries(Object.keys(LEERER_EMPFAENGER).map((k) => [k, String(e[k] ?? "").trim().slice(0, 200)])),
    adresse_id: d.adresse_id ?? null,
    ust_schluessel: d.ust_schluessel ?? "",
    positionen: (d.positionen ?? []).map((p) => ({
      text: String(p.text ?? "").trim().slice(0, 1000), menge_milli: p.menge_milli, einheit: String(p.einheit ?? "").trim().slice(0, 30), einzel_cent: p.einzel_cent,
    })),
    einleitung: String(d.einleitung ?? "").trim().slice(0, 2000),
    schluss: String(d.schluss ?? "").trim().slice(0, 2000),
    zahlungsziel_tage: Number.isInteger(d.zahlungsziel_tage) && d.zahlungsziel_tage >= 0 ? d.zahlungsziel_tage : 14,
    // P9c: dieser Entwurf ersetzt die (stornierte) Rechnung mit dieser Nummer („Korrigieren“)
    ersetzt: /^\d{4}-\d+$/.test(d.ersetzt ?? "") ? d.ersetzt : null,
  };
}

/** Neue Rechnung als Entwurf. @returns {{bh, rechnung}} */
export function entwurfAnlegen(bh, daten, jetzt) {
  const neu = normalisieren(bh);
  const nr = neu.rechnungen.reduce((m, x) => Math.max(m, Number(String(x.id).replace(/\D/g, "")) || 0), 0) + 1;
  const rechnung = { id: `re-${nr}`, nummer: null, angelegt_am: jetzt, ...entwurfSauber(daten) };
  neu.rechnungen = [...neu.rechnungen, rechnung];
  return { bh: neu, rechnung };
}

function finden(bh, id) {
  const r = (bh.rechnungen ?? []).find((x) => x.id === id);
  if (!r) throw new Error("Diese Rechnung gibt es nicht mehr.");
  return r;
}

/** Entwurf ändern (nur solange er keine Nummer hat). */
export function entwurfAendern(bh, id, daten) {
  const neu = normalisieren(bh);
  const r = finden(neu, id);
  if (r.nummer) throw new Error(`Rechnung ${r.nummer} ist fertig und lässt sich nicht mehr ändern.`);
  neu.rechnungen = neu.rechnungen.map((x) => (x.id === id ? { ...x, ...entwurfSauber({ ...x, ...daten }) } : x));
  return { bh: neu };
}

/** Entwurf löschen (fertige Rechnungen nie). */
export function entwurfLoeschen(bh, id) {
  const neu = normalisieren(bh);
  const r = finden(neu, id);
  if (r.nummer) throw new Error(`Rechnung ${r.nummer} ist fertig und lässt sich nicht löschen.`);
  neu.rechnungen = neu.rechnungen.filter((x) => x.id !== id);
  return { bh: neu };
}

/** Neue Rechnung als Kopie einer anderen (ohne Nummer, Datum heute). */
export function alsVorlage(r, heute) {
  const { id, nummer, fertig_am, beleg_id, absender, summen: _s, angelegt_am, ersetzt: _e, storno_zu: _z, ...rest } = r;
  return { ...entwurfSauber(rest), datum: heute, leistung: { von: "", bis: "" }, ersetzt: null };
}

// ---------- Fertigstellen ----------

/**
 * Schritt 1 (in der Speicher-Warteschlange): prüfen, Nummer bestimmen und
 * die PDF-Beschreibung bauen. Wirft bei fehlenden Pflichtangaben.
 * @returns {{ nummer, schnappschuss, dok, dateiname }}
 */
export function fertigVorbereiten(bh, id, heute) {
  const d = normalisieren(bh);
  const r = finden(d, id);
  if (r.nummer) throw new Error(`Rechnung ${r.nummer} ist schon fertig.`);
  const p = rechnungPruefen(d, r, heute);
  if (Object.keys(p.fehler).length) fehlerWerfen(p.fehler);
  const nummer = naechsteNummer(d, jahrVon(r.datum));
  const s = d.stammdaten;
  const schnappschuss = {
    ...entwurfSauber(r),
    nummer,
    absender: { name: s.name, strasse: s.strasse, plz: s.plz, ort: s.ort, email: s.email, steuernummer: s.steuernummer, ust_id: s.ust_id, iban: s.iban },
    summen: summen(r),
    profil: p.profil,
  };
  const dateiname = `Rechnung_${nummer}.pdf`;
  return { nummer, schnappschuss, dok: rechnungDok(schnappschuss), dateiname };
}

/**
 * Schritt 2: das versiegelte PDF eintragen. `beleg` = {id, name, art, typ,
 * groesse, sha256} der abgelegten Datei. Prüft noch einmal, dass die Nummer
 * frei ist (Schutz, falls jemand Schritt 1 außerhalb der Warteschlange ruft).
 */
export function fertigEintragen(bh, id, { nummer, schnappschuss }, beleg, jetzt, appVersion) {
  const d = normalisieren(bh);
  const r = finden(d, id);
  if (r.nummer) throw new Error(`Rechnung ${r.nummer} ist schon fertig.`);
  if (naechsteNummer(d, jahrVon(schnappschuss.datum)) !== nummer) throw new Error(`Die Nummer ${nummer} ist inzwischen vergeben – bitte noch einmal fertigstellen.`);
  if (!beleg?.id || !beleg?.sha256) throw new Error("Ohne versiegeltes PDF wird keine Rechnung fertig.");
  const fertig = { id, angelegt_am: r.angelegt_am, ...schnappschuss, fertig_am: jetzt, beleg_id: beleg.id };
  d.rechnungen = d.rechnungen.map((x) => (x.id === id ? fertig : x));
  d.belege = [...d.belege, {
    id: beleg.id, name: beleg.name, art: beleg.art, typ: beleg.typ, groesse: beleg.groesse, sha256: beleg.sha256,
    erechnung: false, erfasst_am: jetzt, app_version: appVersion, rechnung: nummer,
  }];
  d.protokoll.push({
    wann: jetzt, was: "rechnung_fertig", feld: "rechnungen", alt: null,
    neu: `${nummer} vom ${datumDE(fertig.datum)} an ${fertig.empfaenger.name || "(ohne Namen)"}, ${euro(fertig.summen.brutto)}`,
    app_version: appVersion,
  });
  return { bh: d, rechnung: fertig };
}

// ---------- Storno und Korrektur (P9c) ----------
//
// Eine fertige Rechnung ist versiegelt. Berichtigt wird sie mit einem eigenen
// Dokument, das eindeutig auf sie verweist (§ 31 Abs. 5 UStDV): der Storno-
// Rechnung (nächste normale Nummer, dieselben Positionen mit Minus). Bei
// „Korrigieren“ kommt ein neuer Entwurf mit den alten Angaben dazu (Feld
// `ersetzt`). Rechnung, Storno und Ersatz bilden eine Kette (ketten()); Geld
// und Umsatzsteuer werden für die ganze Kette gerechnet (zahlungen.js, ust.js).

/** Rechnungen einer Kette, in der Reihenfolge der Nummern. */
export function ketten(bh) {
  const fertig = (bh.rechnungen ?? []).filter((r) => r.nummer);
  const nach = new Map(fertig.map((r) => [r.nummer, r]));
  const wurzel = (r) => {
    let x = r;
    for (let i = 0; i < 50; i++) {
      const vor = nach.get(x.storno_zu ?? x.ersetzt ?? "");
      if (!vor) break;
      x = vor;
    }
    return x.nummer;
  };
  const gruppen = new Map();
  for (const r of fertig) {
    const w = wurzel(r);
    if (!gruppen.has(w)) gruppen.set(w, []);
    gruppen.get(w).push(r);
  }
  const je = new Map();
  for (const glieder of gruppen.values()) {
    glieder.sort((a, b) => a.nummer.localeCompare(b.nummer));
    const storniert = new Set(glieder.filter((r) => r.storno_zu).map((r) => r.storno_zu));
    const rechnungen = glieder.filter((r) => !r.storno_zu);
    const offen = rechnungen.filter((r) => !storniert.has(r.nummer));
    const kette = { glieder, aktuell: offen.at(-1) ?? null, storniert, mit_storno: storniert.size > 0 };
    for (const r of glieder) je.set(r.nummer, kette);
  }
  return je;
}

/** Ist die Rechnung storniert? Dann die Storno-Rechnung, sonst null. */
export function stornoVon(bh, nummer) {
  return (bh.rechnungen ?? []).find((r) => r.nummer && r.storno_zu === nummer) ?? null;
}

/** Warum diese Rechnung nicht storniert werden kann – oder "". */
export function stornoGeht(bh, r) {
  if (!r?.nummer) return "Ein Entwurf hat noch keine Nummer – du kannst ihn einfach ändern oder löschen.";
  if (r.storno_zu) return "Eine Storno-Rechnung kann nicht noch einmal storniert werden.";
  const s = stornoVon(bh, r.nummer);
  if (s) return `Rechnung ${r.nummer} ist schon storniert (Storno-Rechnung ${s.nummer}).`;
  let erledigt = false;
  for (const a of bh.rechnung_abschluesse ?? []) if (a.nummer === r.nummer) erledigt = a.was === "rest_erledigt";
  if (erledigt) return `Rechnung ${r.nummer} ist als erledigt markiert. Bitte erst „Wieder offen“ wählen.`;
  if ((bh.rechnungen ?? []).some((x) => !x.nummer && x.ersetzt === r.nummer)) return `Für Rechnung ${r.nummer} gibt es schon einen Korrektur-Entwurf.`;
  return "";
}

/**
 * Storno-Rechnung vorbereiten (in der Speicher-Warteschlange, wie fertigVorbereiten).
 * grund: freiwilliger Text; korrektur: true bei „Korrigieren“ (dann kommt ein Entwurf dazu).
 * @returns {{ nummer, schnappschuss, dok, dateiname }}
 */
export function stornoVorbereiten(bh, rechnungId, heute, { grund = "", korrektur = false } = {}) {
  const d = normalisieren(bh);
  const a = finden(d, rechnungId);
  const nein = stornoGeht(d, a);
  if (nein) throw new Error(nein);
  if (heute < a.datum) throw new Error("Das Storno kann nicht vor der Rechnung liegen.");
  const nummer = naechsteNummer(d, jahrVon(heute));
  const s = d.stammdaten;
  const text = String(grund ?? "").trim().slice(0, 500);
  const schnappschuss = {
    ...entwurfSauber({ ...a, ersetzt: null }),
    titel: `Storno zu Rechnung ${a.nummer}`,
    datum: heute,
    einleitung: `Hiermit stornieren wir unsere Rechnung ${a.nummer} vom ${datumDE(a.datum)}.${text ? ` Grund: ${text}` : ""}`,
    schluss: "",
    zahlungsziel_tage: 0,
    nummer,
    storno_zu: a.nummer,
    storno_datum: a.datum,
    storno_grund: text,
    korrektur: Boolean(korrektur),
    absender: { name: s.name, strasse: s.strasse, plz: s.plz, ort: s.ort, email: s.email, steuernummer: s.steuernummer, ust_id: s.ust_id, iban: s.iban },
    // genau die umgekehrten Summen der Rechnung (nicht neu gerundet)
    summen: { netto: -a.summen.netto, steuer: -a.summen.steuer, brutto: -a.summen.brutto, satz: a.summen.satz },
    profil: a.profil,
  };
  return { nummer, schnappschuss, dok: rechnungDok(schnappschuss), dateiname: `Storno_${nummer}_zu_${a.nummer}.pdf` };
}

/**
 * Storno eintragen: neue (fertige) Storno-Rechnung + versiegeltes PDF als Beleg.
 * Bei korrektur zusätzlich ein Entwurf mit den alten Angaben (ersetzt = alte Nummer).
 * @returns {{ bh, storno, entwurf }}
 */
export function stornoEintragen(bh, rechnungId, { nummer, schnappschuss }, beleg, jetzt, appVersion, heute) {
  const d = normalisieren(bh);
  const a = finden(d, rechnungId);
  const nein = stornoGeht(d, a);
  if (nein) throw new Error(nein);
  if (naechsteNummer(d, jahrVon(schnappschuss.datum)) !== nummer) throw new Error(`Die Nummer ${nummer} ist inzwischen vergeben – bitte noch einmal stornieren.`);
  if (!beleg?.id || !beleg?.sha256) throw new Error("Ohne versiegeltes PDF wird keine Storno-Rechnung fertig.");
  const id = `re-${d.rechnungen.reduce((m, x) => Math.max(m, Number(String(x.id).replace(/\D/g, "")) || 0), 0) + 1}`;
  const storno = { id, angelegt_am: jetzt, ...schnappschuss, fertig_am: jetzt, beleg_id: beleg.id };
  d.rechnungen = [...d.rechnungen, storno];
  d.belege = [...d.belege, {
    id: beleg.id, name: beleg.name, art: beleg.art, typ: beleg.typ, groesse: beleg.groesse, sha256: beleg.sha256,
    erechnung: false, erfasst_am: jetzt, app_version: appVersion, rechnung: nummer,
  }];
  d.protokoll.push({
    wann: jetzt, was: "rechnung_storniert", feld: "rechnungen", alt: `${a.nummer} über ${euro(a.summen.brutto)}`,
    neu: `Storno-Rechnung ${nummer}${schnappschuss.korrektur ? " (Korrektur folgt)" : ""}${schnappschuss.storno_grund ? ` – ${schnappschuss.storno_grund}` : ""}`,
    app_version: appVersion,
  });
  let entwurf = null;
  if (schnappschuss.korrektur) {
    const x = entwurfAnlegen(d, { ...alsVorlage(a, heute ?? schnappschuss.datum), leistung: a.leistung, ersetzt: a.nummer }, jetzt);
    entwurf = x.rechnung;
    return { bh: x.bh, storno, entwurf };
  }
  return { bh: d, storno, entwurf };
}

/**
 * Vorschau eines Entwurfs als PDF-Beschreibung (ohne Prüfung, mit
 * „ENTWURF“ statt Nummer, nicht streng) – zum Ansehen vor dem Fertigstellen.
 */
export function vorschauDok(bh, r) {
  const d = normalisieren(bh);
  const s = d.stammdaten;
  const dok = rechnungDok({
    ...entwurfSauber(r), nummer: "ENTWURF", datum: r.datum || new Date().toISOString().slice(0, 10),
    absender: { name: s.name, strasse: s.strasse, plz: s.plz, ort: s.ort, email: s.email, steuernummer: s.steuernummer, ust_id: s.ust_id, iban: s.iban },
    summen: summen(r),
  });
  return { ...dok, titel: "Entwurf", kopfzeile: "ENTWURF – keine gültige Rechnung", streng: false };
}

/** Fehlertext aus pdf.rs lesbar machen (Zeichen, die die Schrift nicht kann). */
export function pdfFehlerText(e) {
  const t = String(e?.message ?? e ?? "");
  const m = /FEHLENDE_ZEICHEN:(.*)$/s.exec(t);
  if (m) return `Diese Zeichen kann das PDF nicht darstellen: ${[...m[1]].map((c) => `„${c}“`).join(" ")}. Bitte im Entwurf ersetzen (z. B. Emoji weglassen) – sonst stünde dort ein Fragezeichen.`;
  return "Das PDF konnte nicht erzeugt werden: " + t;
}

// ---------- PDF-Beschreibung ----------

/** Rechnung -> Beschreibung für pdf.rs (wird nur beim Fertigstellen gebaut). */
export function rechnungDok(r) {
  const a = r.absender, e = r.empfaenger, S = r.summen;
  const storno = Boolean(r.storno_zu);
  const vz = storno ? -1 : 1; // Storno: dieselben Positionen mit Minus (P9c)
  const zeile = (...teile) => teile.filter((x) => String(x ?? "").trim()).join(" ");
  const anschrift = (x) => [x.name, x.zusatz, x.strasse, zeile(x.plz, x.ort), x.art === "ausland" ? x.land : ""].filter((y) => String(y ?? "").trim());
  const rechts = [[storno ? "Storno-Nr." : "Rechnung Nr.", r.nummer], ["Datum", datumDE(r.datum)]];
  if (storno) rechts.push(["zu Rechnung", `${r.storno_zu} vom ${datumDE(r.storno_datum)}`]);
  if (r.ersetzt) rechts.push(["ersetzt Rechnung", r.ersetzt]);
  const lt = leistungText(r.leistung);
  if (lt) rechts.push([/^\d{4}-\d{2}$/.test(r.leistung.von) ? "Leistungsmonat" : r.leistung.bis && r.leistung.bis !== r.leistung.von ? "Leistungszeitraum" : "Leistungsdatum", lt]);
  if (a.ust_id) rechts.push(["USt-IdNr.", a.ust_id]);
  if (a.steuernummer) rechts.push(["Steuernummer", a.steuernummer]);

  const bloecke = [
    { art: "adresse", absender: zeile(a.name, "·", a.strasse, "·", zeile(a.plz, a.ort)), links: e.name ? anschrift(e) : [], rechts },
    { art: "ueberschrift", text: storno ? `Storno-Rechnung zu Rechnung ${r.storno_zu}` : r.titel ? `Rechnung: ${r.titel}` : "Rechnung" },
  ];
  if (r.einleitung) bloecke.push({ art: "text", text: r.einleitung });

  const mitSteuer = S.satz > 0;
  const spalten = [
    { titel: "Pos.", breite: 8, rechts: true }, { titel: "Leistung", breite: 70 },
    { titel: "Menge", breite: 16, rechts: true }, { titel: mitSteuer ? "Einzelpreis netto" : "Einzelpreis", breite: 22, rechts: true },
    { titel: mitSteuer ? "Betrag netto" : "Betrag", breite: 22, rechts: true },
  ];
  const zeilen = r.positionen.map((p, i) => ({
    zellen: [String(i + 1), p.text, zeile(mengeText(p.menge_milli), p.einheit), euro(vz * p.einzel_cent), euro(vz * positionCent(p))],
  }));
  if (mitSteuer) {
    zeilen.push({ zellen: ["", "Summe netto", "", "", euro(S.netto)] });
    zeilen.push({ zellen: ["", `Umsatzsteuer ${S.satz} %`, "", "", euro(S.steuer)] });
  }
  zeilen.push({ zellen: ["", storno ? "Storno-Betrag" : "Rechnungsbetrag", "", "", euro(S.brutto)], fett: true });
  bloecke.push({ art: "abstand" }, { art: "tabelle", spalten, zeilen });
  if (STEUER_HINWEIS[r.ust_schluessel]) bloecke.push({ art: "text", text: STEUER_HINWEIS[r.ust_schluessel] });

  const faellig = plusTage(r.datum, r.zahlungsziel_tage ?? 14);
  const zahlung = storno
    ? `Diese Storno-Rechnung hebt die Rechnung ${r.storno_zu} vollständig auf.${r.korrektur ? " Die berichtigte Rechnung erhalten Sie gesondert." : ""} Bereits gezahlte Beträge werden verrechnet oder erstattet.`
    : a.iban
    ? `Bitte überweisen Sie den Betrag ${r.zahlungsziel_tage ? `bis zum ${datumDE(faellig)} ` : ""}auf das Konto ${ibanLesbar(a.iban)} (${a.name}), Verwendungszweck: Rechnung ${r.nummer}.`
    : `Bitte zahlen Sie den Betrag ${r.zahlungsziel_tage ? `bis zum ${datumDE(faellig)}` : "sofort"}.`;
  bloecke.push({ art: "abstand" }, { art: "text", text: zahlung });
  if (r.schluss) bloecke.push({ art: "text", text: r.schluss });
  bloecke.push({ art: "abstand" }, { art: "klein", text: [zeile(a.name, "·", a.strasse, "·", zeile(a.plz, a.ort)), a.email, a.iban ? `IBAN ${ibanLesbar(a.iban)}` : "", a.steuernummer ? `Steuernummer ${a.steuernummer}` : "", a.ust_id ? `USt-IdNr. ${a.ust_id}` : ""].filter(Boolean).join(" · ") });
  const name = storno ? "Storno-Rechnung" : "Rechnung";
  return { titel: `${name} ${r.nummer}`, kopfzeile: `${name} ${r.nummer} · ${a.name}`, streng: true, bloecke };
}

const ibanLesbar = (iban) => String(iban).replace(/\s+/g, "").replace(/(.{4})/g, "$1 ").trim();

// ---------- Stand für die Liste ----------

/** Für die Liste: Entwürfe zuerst, dann fertige Rechnungen (neueste oben). */
export function rechnungsListe(bh) {
  const alle = bh.rechnungen ?? [];
  const entwuerfe = alle.filter((r) => !r.nummer).sort((a, b) => (b.angelegt_am ?? "").localeCompare(a.angelegt_am ?? ""));
  const fertig = alle.filter((r) => r.nummer).sort((a, b) => b.nummer.localeCompare(a.nummer));
  return { entwuerfe, fertig };
}

// ---------- Adressbuch ----------

const ADRESS_FELDER = ["name", "zusatz", "strasse", "plz", "ort", "land", "art", "email"];

export function adressePruefen(a) {
  const f = {};
  if (!String(a.name ?? "").trim()) f.name = "Bitte einen Namen eintragen.";
  if (!EMPFAENGER_ARTEN[a.art]) f.art = "Bitte wählen, wer das ist.";
  if (a.art !== "ausland" && a.plz && !/^\d{5}$/.test(String(a.plz).trim())) f.plz = "Eine deutsche Postleitzahl hat 5 Ziffern.";
  if (a.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(a.email).trim())) f.email = "Das sieht nicht wie eine E-Mail-Adresse aus.";
  return f;
}

const adresseSauber = (a) => Object.fromEntries(ADRESS_FELDER.map((k) => [k, String(a[k] ?? (k === "art" ? "unternehmen" : "")).trim().slice(0, 200)]));

export function adresseAnlegen(bh, daten) {
  const neu = normalisieren(bh);
  const f = adressePruefen(daten);
  if (Object.keys(f).length) fehlerWerfen(f);
  const nr = neu.adressbuch.reduce((m, x) => Math.max(m, Number(String(x.id).replace(/\D/g, "")) || 0), 0) + 1;
  const adresse = { id: `adr-${nr}`, ...adresseSauber(daten) };
  neu.adressbuch = [...neu.adressbuch, adresse];
  return { bh: neu, adresse };
}

export function adresseAendern(bh, id, daten) {
  const neu = normalisieren(bh);
  const alt = neu.adressbuch.find((x) => x.id === id);
  if (!alt) throw new Error("Diesen Eintrag gibt es nicht mehr.");
  const a = { id, ...adresseSauber({ ...alt, ...daten }) };
  const f = adressePruefen(a);
  if (Object.keys(f).length) fehlerWerfen(f);
  neu.adressbuch = neu.adressbuch.map((x) => (x.id === id ? a : x));
  return { bh: neu, adresse: a };
}

/** Löschen ändert keine fertige Rechnung (die hat ihre eigene Kopie der Anschrift). */
export function adresseLoeschen(bh, id) {
  const neu = normalisieren(bh);
  neu.adressbuch = neu.adressbuch.filter((x) => x.id !== id);
  return { bh: neu };
}

/** Adressbuch-Eintrag -> Empfänger einer Rechnung. */
export function alsEmpfaenger(a) {
  return { name: a.name, zusatz: a.zusatz, strasse: a.strasse, plz: a.plz, ort: a.ort, land: a.land, art: a.art };
}

const schluessel = (x) => ["name", "strasse", "plz", "ort"].map((k) => String(x?.[k] ?? "").trim().toLowerCase()).join("|");

/**
 * Steht der Empfänger einer fertigen Rechnung noch nicht (genau so) im
 * Adressbuch? Dann schlägt die Seite vor, ihn aufzunehmen.
 */
export function neuFuersAdressbuch(bh, r) {
  if (!String(r.empfaenger?.name ?? "").trim()) return false;
  const k = schluessel(r.empfaenger);
  return !(bh.adressbuch ?? []).some((a) => schluessel(a) === k);
}

/** Suche fürs Empfänger-Feld: Name oder Ort enthält den Text. */
export function adressenSuchen(bh, text) {
  const t = String(text ?? "").trim().toLowerCase();
  const alle = [...(bh.adressbuch ?? [])].sort((a, b) => a.name.localeCompare(b.name, "de"));
  return t ? alle.filter((a) => a.name.toLowerCase().includes(t) || a.ort.toLowerCase().includes(t)) : alle;
}
