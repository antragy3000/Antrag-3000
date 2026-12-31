// ============================================================
// Personen und steuerfreie Pauschalen eines gemeinnützigen Vereins (P10b).
//
// WARUM: Ein gemeinnütziger Verein darf Menschen, die nebenbei für ihn
// arbeiten, im Jahr bis zu einem festen Betrag steuerfrei bezahlen:
//  - Übungsleiterpauschale (§ 3 Nr. 26 EStG, 2026: 3.300 €) – z. B. Chor-
//    oder Kursleitung, Ausbildung, Betreuung, nebenberuflich künstlerisch;
//  - Ehrenamtspauschale (§ 3 Nr. 26a EStG, 2026: 960 €) – andere Tätigkeiten,
//    z. B. Kasse, Technik, Einlass.
// Beide sind JAHRESBETRÄGE JE PERSON. Darum zählt Papierkram je Person,
// Pauschale und Jahr zusammen und warnt, wenn es mehr wird. Buchen bleibt
// erlaubt (Nutzer-Entscheidung 12.12.2026): Der Teil darüber ist dann eben
// nicht steuerfrei – das klärt der Verein mit seiner Steuerberatung.
//
// Die Person muss bestätigen, dass sie die Pauschale nicht schon woanders
// nutzt (R 3.26 Abs. 10 LStR; BMF-Schreiben 21.11.2014 zu § 3 Nr. 26a,
// Nr. 11). Pflicht ist das, wenn sie beim Verein angestellt ist; sonst ist
// es dringend zu empfehlen. Papierkram merkt sich je Person, Jahr und
// Pauschale, OB die Erklärung vorliegt, welchen Betrag der Verein danach
// nutzen darf (die Person kann den Betrag auf mehrere Vereine aufteilen)
// und optional den Beleg (Scan der unterschriebenen Erklärung).
//
// Gespeichert wird an der Buchung nur: `pauschale` ("uebungsleiter" |
// "ehrenamt") und `person` (ID wie "p3"). Die IDs sind darum FEST; Personen
// werden nie gelöscht, nur umbenannt.
// ============================================================

import { VEREIN } from "./werte.js";
import { mitSphaeren } from "./sphaeren.js";

export const PAUSCHALEN = {
  uebungsleiter: {
    titel: "Übungsleiterpauschale",
    paragraf: "§ 3 Nr. 26 EStG",
    feld: "uebungsleiter_cent",
    hilfe: "Für nebenberufliches Anleiten, Ausbilden, Betreuen oder künstlerisches Arbeiten im Verein – z. B. Chor-, Kurs- oder Workshopleitung. Nicht für Vorstand, Kasse oder Gerätewart (dafür gibt es die Ehrenamtspauschale).",
  },
  ehrenamt: {
    titel: "Ehrenamtspauschale",
    paragraf: "§ 3 Nr. 26a EStG",
    feld: "ehrenamt_cent",
    hilfe: "Für andere nebenberufliche Tätigkeiten im Verein – z. B. Kasse, Technik, Einlass, Vorstand. Nicht für dieselbe Tätigkeit, für die die Person schon die Übungsleiterpauschale bekommt. Den Vorstand darf der Verein nur bezahlen, wenn die Satzung das ausdrücklich erlaubt (§ 27 Abs. 3 BGB).",
  },
};

/** Bei dieser Kategorie fragt Papierkram nach einer Pauschale. */
export const PAUSCHAL_KATEGORIE = "honorar_aus";

/** Wert in der Personen-Auswahl für „+ neue Person“. */
export const NEUE_PERSON = "__neu";

/**
 * Gibt es die Pauschalen bei dieser Buchhaltung? Nur bei gemeinnützigen
 * Vereinen: Das Gesetz begünstigt nur Arbeit für gemeinnützige Einrichtungen
 * und öffentliche Stellen. (Eigener Name, damit Personen später – KSK,
 * § 50a – auch anderen Buchhaltungen offenstehen können.)
 */
export const mitPauschalen = (bh) => mitSphaeren(bh);

/** Kann diese Buchung (Entwurf) eine Pauschale sein? */
export const pauschaleMoeglich = (bh, e) =>
  mitPauschalen(bh) && e?.richtung === "ausgabe" && e?.kategorie === PAUSCHAL_KATEGORIE;

/** Steuerfreier Höchstbetrag einer Pauschale in einem Jahr (Cent) – null, wenn für das Jahr nicht geprüft. */
export function pauschalGrenze(art, jahr) {
  if (!PAUSCHALEN[art] || !(jahr >= VEREIN.ab && jahr <= VEREIN.geprueft_bis)) return null;
  return VEREIN[PAUSCHALEN[art].feld] ?? null;
}

const nameSauber = (s) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
const gleicherName = (a, b) => nameSauber(a).toLocaleLowerCase("de") === nameSauber(b).toLocaleLowerCase("de");

export const personFinden = (bh, id) => (bh.personen ?? []).find((p) => p.id === id) ?? null;
export const personName = (bh, id) => personFinden(bh, id)?.name ?? (id ? `unbekannte Person (${id})` : "");

/** Personen alphabetisch. */
export const personenSortiert = (bh) => [...(bh.personen ?? [])].sort((a, b) => a.name.localeCompare(b.name, "de"));

function naechsteId(bh) {
  const nr = Math.max(0, ...(bh.personen ?? []).map((p) => Number(String(p.id).replace(/^p/, "")) || 0));
  return `p${nr + 1}`;
}

/**
 * Neue Person. Gibt { bh, id } zurück. Gibt es den Namen schon, wird – mit
 * `vorhandeneNehmen` – diese Person genommen, sonst ein Fehler geworfen.
 */
export function personAnlegen(bh, name, jetzt, appVersion, { vorhandeneNehmen = false } = {}) {
  const n = nameSauber(name);
  if (!n) throw new Error("Bitte gib einen Namen ein.");
  const da = (bh.personen ?? []).find((p) => gleicherName(p.name, n));
  if (da) {
    if (vorhandeneNehmen) return { bh, id: da.id };
    throw new Error(`„${da.name}“ gibt es schon.`);
  }
  const id = naechsteId(bh);
  return {
    id,
    bh: {
      ...bh,
      personen: [...(bh.personen ?? []), { id, name: n, angelegt_am: jetzt }],
      protokoll: [...(bh.protokoll ?? []), { wann: jetzt, was: "person_angelegt", neu: n, person: id, app_version: appVersion }],
    },
  };
}

/** Person umbenennen (die ID in den Buchungen bleibt). */
export function personUmbenennen(bh, id, name, jetzt, appVersion) {
  const p = personFinden(bh, id);
  if (!p) throw new Error("Diese Person gibt es nicht.");
  const n = nameSauber(name);
  if (!n) throw new Error("Bitte gib einen Namen ein.");
  if (n === p.name) return bh;
  if ((bh.personen ?? []).some((x) => x.id !== id && gleicherName(x.name, n))) throw new Error(`„${n}“ gibt es schon.`);
  return {
    ...bh,
    personen: bh.personen.map((x) => (x.id === id ? { ...x, name: n } : x)),
    protokoll: [...(bh.protokoll ?? []), { wann: jetzt, was: "person_umbenannt", alt: p.name, neu: n, person: id, app_version: appVersion }],
  };
}

/**
 * „+ neue Person“ aus dem Buchungsformular einlösen: legt die Person an
 * (oder nimmt die mit gleichem Namen) und setzt ihre ID in den Entwurf.
 * Wird beim Buchen aufgerufen – so entsteht die Person nur, wenn die Buchung klappt.
 */
export function personNeuEinloesen(bh, e, jetzt, appVersion) {
  if (e.person !== NEUE_PERSON) return { bh, e };
  const { person_neu: name, ...rest } = e;
  const r = personAnlegen(bh, name, jetzt, appVersion, { vorhandeneNehmen: true });
  return { bh: r.bh, e: { ...rest, person: r.id } };
}

/** Prüft Pauschale und Person eines Entwurfs (für journal.js). {feld: Meldung} */
export function pauschalePruefen(e, bh) {
  const f = {};
  if (e.pauschale) {
    if (!PAUSCHALEN[e.pauschale] || !pauschaleMoeglich(bh, e))
      f.pauschale = "Eine Pauschale gibt es nur bei „Honorare an andere“ eines gemeinnützigen Vereins.";
  }
  if (e.pauschale || e.person) {
    const ok = e.person === NEUE_PERSON ? Boolean(nameSauber(e.person_neu)) : Boolean(personFinden(bh, e.person));
    if (!ok) f.person = e.person === NEUE_PERSON ? "Bitte gib den Namen der neuen Person ein." : "Bitte wähle die Person.";
  }
  return f;
}

// ---------- Erklärungen ----------

/** Texte fürs Änderungsprotokoll (Einstellungen, Archiv). */
export const PERSON_WAS = {
  person_angelegt: "Person angelegt",
  person_umbenannt: "Person umbenannt",
  erklaerung_eingetragen: "Erklärung zur Pauschale eingetragen",
  erklaerung_geaendert: "Erklärung zur Pauschale geändert",
  erklaerung_entfernt: "Erklärung zur Pauschale entfernt",
};

const euroText = (c) => (c / 100).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
const erklaerungText = (bh, x) => `${personName(bh, x.person)} · ${PAUSCHALEN[x.art]?.titel ?? x.art} ${x.jahr} · bis ${euroText(x.rahmen_cent)}${x.beleg ? " · mit Beleg" : ""}`;

const schluessel = (x) => `${x.person}|${x.jahr}|${x.art}`;

/** Eingetragene Erklärung einer Person für ein Jahr und eine Pauschale (oder null). */
export function erklaerung(bh, person, jahr, art) {
  return (bh.pauschal_erklaerungen ?? []).find((x) => x.person === person && x.jahr === jahr && x.art === art) ?? null;
}

/**
 * Erklärung eintragen oder ändern.
 * rahmen_cent: welchen Betrag der Verein laut Erklärung nutzen darf
 * (höchstens die Pauschale des Jahres). beleg: ID eines Belegs oder null.
 */
export function erklaerungSetzen(bh, { person, jahr, art, rahmen_cent, beleg = null }, jetzt, appVersion) {
  if (!personFinden(bh, person)) throw new Error("Diese Person gibt es nicht.");
  if (!PAUSCHALEN[art]) throw new Error("Unbekannte Pauschale.");
  if (!Number.isInteger(jahr) || jahr < 2000 || jahr > 2100) throw new Error("Unbekanntes Jahr.");
  const grenze = pauschalGrenze(art, jahr);
  if (!Number.isSafeInteger(rahmen_cent) || rahmen_cent <= 0) throw new Error("Bitte gib einen Betrag größer als 0 ein.");
  if (grenze !== null && rahmen_cent > grenze) throw new Error(`Höchstens ${grenze / 100} € – mehr ist ${jahr} nicht steuerfrei.`);
  if (beleg && !(bh.belege ?? []).some((b) => b.id === beleg)) throw new Error("Unbekannter Beleg.");
  const neu = { person, jahr, art, rahmen_cent, beleg: beleg || null, eingetragen_am: jetzt };
  const alt = erklaerung(bh, person, jahr, art);
  const liste = (bh.pauschal_erklaerungen ?? []).filter((x) => schluessel(x) !== schluessel(neu));
  return {
    ...bh,
    pauschal_erklaerungen: [...liste, neu],
    protokoll: [...(bh.protokoll ?? []), {
      wann: jetzt, was: alt ? "erklaerung_geaendert" : "erklaerung_eingetragen", person, jahr, art,
      ...(alt ? { alt: erklaerungText(bh, alt) } : {}), neu: erklaerungText(bh, neu), app_version: appVersion,
    }],
  };
}

/** Erklärung austragen (z. B. versehentlich eingetragen). Ein Beleg bleibt gespeichert. */
export function erklaerungEntfernen(bh, person, jahr, art, jetzt, appVersion) {
  const alt = erklaerung(bh, person, jahr, art);
  if (!alt) return bh;
  return {
    ...bh,
    pauschal_erklaerungen: (bh.pauschal_erklaerungen ?? []).filter((x) => x !== alt),
    protokoll: [...(bh.protokoll ?? []), { wann: jetzt, was: "erklaerung_entfernt", person, jahr, art, alt: erklaerungText(bh, alt), app_version: appVersion }],
  };
}

// ---------- Summen ----------

const imJahr = (b, jahr) => String(b.zahlungsdatum ?? "").startsWith(`${jahr}-`);

function zeileFertig(bh, z) {
  const grenze = pauschalGrenze(z.art, z.jahr);
  const erkl = erklaerung(bh, z.person, z.jahr, z.art);
  const schwelle = erkl ? (grenze === null ? erkl.rahmen_cent : Math.min(erkl.rahmen_cent, grenze)) : grenze;
  return {
    ...z,
    name: personName(bh, z.person),
    grenze_cent: grenze,
    erklaerung: erkl,
    schwelle_cent: schwelle,
    ueber: schwelle !== null && z.summe_cent > schwelle,
    fehlt_erklaerung: z.summe_cent > 0 && !erkl,
  };
}

/**
 * Pauschalen eines Jahres je Person und Art (Tag der Zahlung). Storno-Paare
 * heben sich auf (der Storno trägt dieselben Felder mit Minus-Betrag).
 * Auch Erklärungen ohne Zahlung stehen drin (summe 0).
 * ohneLfdnr: diese Buchung nicht mitzählen (beim Korrigieren).
 * @returns {Array<{person, name, art, jahr, summe_cent, wgb_cent, grenze_cent, erklaerung, schwelle_cent, ueber, fehlt_erklaerung}>}
 */
export function pauschalenJahr(bh, jahr, { ohneLfdnr = null } = {}) {
  const karte = new Map();
  const zeile = (person, art) => {
    const k = `${person}|${art}`;
    if (!karte.has(k)) karte.set(k, { person, art, jahr, summe_cent: 0, wgb_cent: 0 });
    return karte.get(k);
  };
  for (const b of bh.journal ?? []) {
    if (!PAUSCHALEN[b.pauschale] || !b.person || !imJahr(b, jahr)) continue;
    if (ohneLfdnr && (b.lfdnr === ohneLfdnr || b.storno_von === ohneLfdnr)) continue;
    const z = zeile(b.person, b.pauschale);
    z.summe_cent += b.betrag_cent;
    if (b.sphaere === "wgb") z.wgb_cent += b.betrag_cent;
  }
  for (const x of bh.pauschal_erklaerungen ?? []) if (x.jahr === jahr) zeile(x.person, x.art);
  return [...karte.values()].map((z) => zeileFertig(bh, z))
    .sort((a, b) => a.name.localeCompare(b.name, "de") || a.art.localeCompare(b.art));
}

/** Jahre, in denen es Pauschalen oder Erklärungen gibt (neueste zuerst). */
export function pauschalenJahre(bh) {
  const j = new Set();
  for (const b of bh.journal ?? []) if (PAUSCHALEN[b.pauschale]) j.add(Number(String(b.zahlungsdatum).slice(0, 4)));
  for (const x of bh.pauschal_erklaerungen ?? []) j.add(x.jahr);
  return [...j].filter(Boolean).sort((a, b) => b - a);
}

/**
 * Stand für das Buchungsformular: Was hat die Person in dem Jahr schon
 * bekommen, und was wäre es mit dieser Buchung?
 */
export function pauschaleStand(bh, { person, art, jahr, betrag_cent = 0, ohneLfdnr = null }) {
  const da = person && person !== NEUE_PERSON
    ? pauschalenJahr(bh, jahr, { ohneLfdnr }).find((z) => z.person === person && z.art === art) : null;
  const bisher = da?.summe_cent ?? 0;
  const grenze = pauschalGrenze(art, jahr);
  const erkl = da?.erklaerung ?? null;
  const schwelle = erkl ? (grenze === null ? erkl.rahmen_cent : Math.min(erkl.rahmen_cent, grenze)) : grenze;
  const mit = bisher + Math.max(0, betrag_cent);
  return { bisher_cent: bisher, mit_cent: mit, grenze_cent: grenze, schwelle_cent: schwelle, erklaerung: erkl, ueber: schwelle !== null && mit > schwelle };
}

/** Aufgaben für „Was ist zu tun?“ in einem Jahr. */
export function pauschalAufgaben(bh, jahr) {
  if (!mitPauschalen(bh)) return [];
  const eu = (c) => (c / 100).toLocaleString("de-DE", { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 }) + " €";
  const a = [];
  for (const z of pauschalenJahr(bh, jahr)) {
    const p = PAUSCHALEN[z.art].titel;
    if (z.ueber)
      a.push(`${z.name} hat ${jahr} ${eu(z.summe_cent)} als ${p} bekommen – mehr als ${eu(z.schwelle_cent)}${z.erklaerung && z.erklaerung.rahmen_cent < (z.grenze_cent ?? Infinity) ? " laut Erklärung" : ""}. Der Teil darüber ist nicht steuerfrei – bitte mit einer Steuerberatung klären.`);
    if (z.fehlt_erklaerung)
      a.push(`Von ${z.name} fehlt für ${jahr} die Erklärung zur ${p}, dass sie nicht schon woanders genutzt wird.`);
  }
  return a;
}
