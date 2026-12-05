// ============================================================
// Übergabe an Papierkram 3000: das MANIFEST bauen (reine Funktion).
//
// Papierkram 3000 ist die Buchhaltungs-App. Per Knopf „An Papierkram
// übergeben“ (Abrechnungs-Modus) bekommt sie die Belege und Geldquellen
// eines Projekts – als EINE verschlüsselte Datei (.a3kuebergabe) mit
// Einmal-Code. Verpackt wird in Rust (src-tauri/src/papierkram.rs, das die
// gemeinsame Datei papierkram-app/src-tauri/src/uebergabe.rs einbindet).
//
// Diese Datei baut nur die Beschreibung (das „Manifest“) als JSON. Das
// Format ist mit Papierkram fest abgesprochen:
//   docs-intern/buchhaltung/Uebergabe-Format.md §3
//
// WARUM eine Liste erlaubter Felder statt „alles vom Beleg nehmen“: Es soll
// nur hinaus, was die Buchhaltung braucht. IBAN, Stammdaten, Sachbericht,
// Anträge, Bankauszüge der Geldquellen bleiben in Antrag 3000.
// Die Datei geht nie übers Netz – nur als Datei, die der Mensch selbst
// weitergibt (Stick, Mail-Anhang).
// ============================================================

import { betragParsen, postenBetrag } from "./kfpRechnen.js";

export const FORMAT = "antrag3000-uebergabe";
export const VERSION = 1;

/** MIME-Typ nach Dateiendung (§3 Hinweis 6). */
const TYPEN = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  xml: "application/xml",
};

export function dateiTyp(name) {
  const ext = String(name ?? "").split(".").pop()?.toLowerCase() ?? "";
  return TYPEN[ext] ?? "application/octet-stream";
}

/**
 * Betrag als ganze Cent. Leer oder unlesbar -> null (nicht 0!), damit
 * Papierkram „nicht angegeben“ von „0 €“ unterscheiden kann.
 */
export function cent(text) {
  if (typeof text === "number") return Number.isFinite(text) ? Math.round(text * 100) : null;
  const s = String(text ?? "").trim();
  if (!s) return null;
  const n = betragParsen(s);
  // betragParsen liefert bei Unlesbarem 0 – das erkennen wir hier.
  if (n === 0 && !/^[\s€0.,+-]+$/.test(s)) return null;
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

/** Datum "JJJJ-MM-TT" oder null. */
function isoOderNull(s) {
  const t = String(s ?? "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : null;
}

/**
 * Projektzeitraum aus dem freien Feld „Zeitraum (von – bis)“ lesen, z. B.
 * „01.03.2026 – 31.12.2026“ oder „2026-03-01 bis 2026-12-31“.
 * Was sich nicht sicher lesen lässt, wird null (Papierkram fragt dann nicht
 * nach, sondern zeigt den Zeitraum einfach nicht).
 */
export function zeitraumLesen(text) {
  const daten = [];
  const re = /(\d{4})-(\d{2})-(\d{2})|(\d{1,2})\.(\d{1,2})\.(\d{4})/g;
  for (const m of String(text ?? "").matchAll(re)) {
    const [j, mo, t] = m[1] ? [m[1], m[2], m[3]] : [m[6], m[5].padStart(2, "0"), m[4].padStart(2, "0")];
    const iso = `${j}-${mo}-${t}`;
    const d = new Date(iso + "T00:00:00Z");
    if (!Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso) daten.push(iso);
  }
  return { von: daten[0] ?? null, bis: daten[1] ?? null };
}

/**
 * Echtes Datum "JJJJ-MM-TT" (kein 31. Februar) oder null.
 * @param {unknown} s
 */
export function echtesDatum(s) {
  const t = isoOderNull(s);
  if (!t) return null;
  const d = new Date(t + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === t ? t : null;
}

/**
 * Projektzeitraum {von, bis} eines Formulars – DIE eine Stelle, an der
 * Papierkram- und Dispo-Übergabe ihn lesen.
 * Vorrang haben die ausgewählten Daten (formular.zeitraumVon/-Bis). Ist
 * keines davon gesetzt, wird wie bisher der freie Text gelesen. Ein „bis“
 * vor dem „von“ gilt als nicht gesetzt (lieber nachfragen als falsch).
 * @param {any} formular
 */
export function zeitraumDaten(formular) {
  const von = echtesDatum(formular?.zeitraumVon);
  const bis = echtesDatum(formular?.zeitraumBis);
  if (von || bis) return { von, bis: von && bis && bis < von ? null : bis };
  return zeitraumLesen(formular?.zeitraum);
}

/**
 * Text für das Feld „Zeitraum“ aus den ausgewählten Daten, z. B.
 * „01.03.2027 – 30.06.2027“, „ab 01.03.2027“, „bis 30.06.2027“ ("" ohne Daten).
 * @param {unknown} von @param {unknown} bis
 */
export function zeitraumText(von, bis) {
  /** @param {unknown} iso */
  const de = (iso) => (echtesDatum(iso) ? String(iso).split("-").reverse().join(".") : "");
  const v = de(von);
  const b = de(bis);
  if (v && b) return `${v} – ${b}`;
  if (v) return `ab ${v}`;
  if (b) return `bis ${b}`;
  return "";
}

/** Kostenstellen-Nummern ("1.2") je Posten-ID, wie in der Abrechnung angezeigt. */
function kostenstellen(kfp) {
  const liste = [];
  (kfp?.kosten ?? []).forEach((k, ki) => {
    (k.posten ?? []).forEach((p, pi) => {
      if (!p?.id) return;
      const plan = postenBetrag(p);
      liste.push({
        id: String(p.id),
        nummer: `${ki + 1}.${pi + 1}`,
        titel: String(p.bezeichnung ?? "").trim(),
        plan_cent: plan ? Math.round(plan * 100) : null,
      });
    });
  });
  return liste;
}

/**
 * Gilt eine Geldquelle als BEWILLIGT (wird in Papierkram „erwartete
 * Einnahme“)? Regel (Absprache §3 Hinweis 5):
 *  - Eigenmittel: nie.
 *  - Förderer mit verknüpftem Antrag: nur bei Status „Zusage erhalten“.
 *  - Förderer ohne Antrag in Antrag 3000 (von Hand angelegt): wenn ein Betrag
 *    im Feld „Soll (bewilligt)“ steht.
 */
export function quelleBewilligt(q, antraege) {
  if (q?.typ !== "foerderung") return false;
  const antrag = q.foerderId ? antraege?.[q.foerderId] : null;
  if (antrag) return antrag.status === "zusage";
  return (cent(q.soll) ?? 0) > 0;
}

/**
 * Baut das Manifest für EIN Projekt.
 *
 * @param {object} p
 * @param {{id:string,name:string}} p.organisation
 * @param {any} p.projekt  Projekt aus dem Tresor (id, name, kfp, abrechnung, antraege, formular)
 * @param {{name:string,version:string}} p.app
 * @param {string} p.jetzt  ISO-Zeitstempel
 * @param {string} p.uebergabeId  neue UUID (bei JEDER Übergabe neu)
 * @param {(beleg:any)=>string} [p.belegLabel]  Anzeige-Nummer eines Belegs (z. B. "3.1.2")
 * @returns {{ manifest: object, dateien: {name:string, beleg:string}[] }}
 *   `dateien` = welche Dateien aus dem Belegordner in welcher Reihenfolge
 *   mitkommen (beleg = Text für Fehlermeldungen, z. B. „Beleg 3.1.2“).
 */
export function uebergabeManifest({ organisation, projekt, app, jetzt, uebergabeId, belegLabel }) {
  if (!projekt?.id) {
    throw new Error("Dieses Projekt hat keine feste Kennung – bitte einmal speichern und noch einmal versuchen.");
  }
  const abr = projekt.abrechnung ?? {};
  const ks = kostenstellen(projekt.kfp);
  const ksIds = new Set(ks.map((k) => k.id));
  const quellenRoh = abr.quellen ?? [];
  const quellenIds = new Set(quellenRoh.map((q) => q.id));
  const { von, bis } = zeitraumDaten(projekt.formular);

  const geldquellen = quellenRoh.map((q) => ({
    id: String(q.id),
    typ: q.typ === "eigenmittel" ? "eigenmittel" : "foerderung",
    name: String(q.name ?? "").trim(),
    foerderer_id: String(q.foerderId ?? ""),
    bewilligt: quelleBewilligt(q, projekt.antraege),
    soll_cent: cent(q.soll),
    nachweis_frist: isoOderNull(q.nachweisFrist),
  }));

  const dateienManifest = [];
  const dateien = [];
  const belege = (abr.belege ?? []).map((b) => {
    const label = belegLabel?.(b) || `#${b.nr}`;
    const indizes = [];
    for (const d of b.dateien ?? []) {
      if (!d?.name) continue;
      indizes.push(dateienManifest.length);
      // groesse kommt hier aus dem Tresor; Rust setzt beim Verpacken die
      // echte Größe der Datei auf der Platte ein.
      dateienManifest.push({ name: String(d.name), groesse: Number(d.groesse) || 0, typ: dateiTyp(d.name) });
      dateien.push({ name: String(d.name), beleg: `Beleg ${label}` });
    }
    return {
      id: String(b.id),
      nr: Number.isFinite(Number(b.nr)) ? Number(b.nr) : null,
      nummer: belegLabel?.(b) ?? "",
      datum: isoOderNull(b.datum),
      empfaenger: String(b.empfaenger ?? "").trim(),
      zweck: String(b.zweck ?? "").trim(),
      brutto_cent: cent(b.brutto),
      mwst_satz: String(b.mwst_satz ?? "").trim(),
      zahlungsart: String(b.zahlungsart ?? ""),
      // Verweis auf eine gelöschte Kostenstelle ergibt null.
      kostenstelle_id: b.kostenstelle && ksIds.has(b.kostenstelle) ? String(b.kostenstelle) : null,
      notiz: String(b.notiz ?? ""),
      // Nur Zuordnungen zu (noch) vorhandenen Geldquellen, ohne leere Beträge.
      zuordnungen: (b.zuordnungen ?? [])
        .filter((z) => quellenIds.has(z.quelleId))
        .map((z) => ({ quelle_id: String(z.quelleId), betrag_cent: cent(z.betrag) }))
        .filter((z) => z.betrag_cent),
      dateien: indizes,
    };
  });

  const manifest = {
    format: FORMAT,
    version: VERSION,
    uebergabe_id: uebergabeId,
    erstellt_am: jetzt,
    app: { name: app?.name ?? "Antrag 3000", version: String(app?.version ?? "") },
    organisation: { id: String(organisation?.id ?? ""), name: String(organisation?.name ?? "") },
    projekt: { id: String(projekt.id), name: String(projekt.name ?? ""), von, bis },
    kostenstellen: ks,
    geldquellen,
    belege,
    dateien: dateienManifest,
  };
  return { manifest, dateien };
}

/**
 * Der „Stand“ einer Übergabe als Text – für die Automatik bei Kopplung
 * (Uebergabe-Format.md §6): alles außer Kennung, Zeitpunkt und App-Version.
 * Gleicher Stand wie beim letzten Senden = für Papierkram nichts Neues ->
 * nicht noch einmal schicken. (Gespeichert wird davon nur eine Prüfsumme.)
 * @param {any} manifest  aus uebergabeManifest
 * @param {any[]} dateien aus uebergabeManifest
 */
export function uebergabeStand(manifest, dateien) {
  const { uebergabe_id: _u, erstellt_am: _e, app: _a, ...rest } = manifest;
  return JSON.stringify([rest, dateien]);
}

/**
 * Dateiname-Vorschlag: „<Projekt-ASCII>_Uebergabe_<JJJJ-MM-TT>.a3kuebergabe“.
 * ASCII, damit die Datei auf jedem Stick/Mailprogramm heil ankommt.
 */
export function uebergabeDateiname(projektName, datumIso) {
  const ascii = String(projektName ?? "")
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue")
    .replace(/Ä/g, "Ae").replace(/Ö/g, "Oe").replace(/Ü/g, "Ue").replace(/ß/g, "ss")
    .normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
  return `${ascii || "Projekt"}_Uebergabe_${String(datumIso).slice(0, 10)}.a3kuebergabe`;
}
