// ============================================================
// Übergabe aus Antrag 3000 öffnen und übernehmen (P6).
//
// Antrag 3000 packt Belege, Dateien und Geldquellen EINES Projekts in eine
// verschlüsselte .a3kuebergabe (Format: docs-intern/buchhaltung/
// Uebergabe-Format.md). Rust entschlüsselt (uebergabe.rs), hier passiert
// der Rest – als reine Funktionen, damit tests/uebergabe-test.mjs sie ohne
// App prüfen kann.
//
// Abgestimmter Ablauf (§4a):
//  - „Übernehmen“ bucht NICHTS. Neue Belege kommen auf „Noch zu buchen“;
//    gebucht wird einzeln, Kategorie und Zahlungsdatum bestätigt der Mensch.
//  - Gibt es schon eine passende Buchung -> verknüpfen statt doppelt buchen.
//  - Ändert sich ein schon gebuchter Beleg in Antrag 3000 -> nur Hinweis.
//  - In Antrag 3000 gelöscht: ungebucht verschwindet er, gebucht -> Hinweis.
//  - Bewilligte Förderungen = „Geld, das noch kommt“ (erst nur eine Liste).
//
// Gespeichert wird in der Buchhaltung (nie im Journal – das ist versiegelt):
//  projekte      [{ id, name, von, bis, organisation, kostenstellen, aktualisiert_am }]
//  geldquellen   [{ id, projekt_id, typ, name, foerderer_id, bewilligt, soll_cent, nachweis_frist }]
//  a3k_belege    [{ id, projekt_id, stand, dateien:[{beleg, sha256, name}],
//                   lfdnr, weg, neuer_stand, geloescht, geloescht_gesehen, uebernommen_am }]
//  uebergaben    [{ wann, uebergabe_id, projekt_id, projekt, erstellt_am, a3k_version, zahlen, app_version }]
// ============================================================

import { normalisieren } from "./buchhaltung.js";
import { buchen } from "./journal.js";
import { zuordnen, belegeEintragen } from "./belege.js";
import { karten, wirksameNr } from "./bank.js";

export const FORMAT = "antrag3000-uebergabe";

// ---------- Inhalt aus Rust zerlegen ----------

/**
 * Rust liefert den entschlüsselten Inhalt genau so, wie er in der Datei
 * stand: [4 Byte Länge L][Manifest L Byte][Datei 1][Datei 2]…
 * Hier wird er geprüft und auseinandergeschnitten.
 */
export function inhaltZerlegen(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length < 4) throw new Error("Der Inhalt der Übergabe ist fehlerhaft.");
  const l = new DataView(b.buffer, b.byteOffset, 4).getUint32(0, false);
  if (4 + l > b.length) throw new Error("Der Inhalt der Übergabe ist fehlerhaft.");
  let roh;
  try {
    roh = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(b.subarray(4, 4 + l)));
  } catch {
    throw new Error("Die Beleg-Liste in der Übergabe ist nicht lesbar.");
  }
  const m = manifestPruefen(roh);
  let pos = 4 + l;
  const dateien = m.dateien.map((d) => {
    const teil = b.subarray(pos, pos + d.groesse);
    pos += d.groesse;
    return teil;
  });
  if (pos !== b.length) throw new Error("Der Inhalt der Übergabe ist fehlerhaft (Dateigrößen stimmen nicht).");
  return { manifest: m, dateien };
}

// ---------- Manifest prüfen ----------

const text = (v, max = 500) => (typeof v === "string" ? v.slice(0, max) : v == null ? "" : String(v).slice(0, max));
const id = (v) => {
  const s = text(v, 200).trim();
  if (!s) throw new Error("In der Übergabe fehlt eine Kennung.");
  return s;
};
const centOderNull = (v) => {
  if (v === null || v === undefined) return null;
  if (!Number.isSafeInteger(v) || Math.abs(v) > 100_000_000_000) throw new Error("In der Übergabe steht ein ungültiger Betrag.");
  return v;
};
const datumOderNull = (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

/**
 * Prüft das Manifest streng und gibt eine bereinigte Kopie zurück.
 * WARUM so streng: Die Datei kommt von außen (Stick, Mail). Was nicht
 * zum Format passt, soll eine klare Meldung geben statt seltsamer Daten.
 */
export function manifestPruefen(m) {
  if (!m || typeof m !== "object") throw new Error("Das ist keine Übergabe aus Antrag 3000.");
  if (m.format !== FORMAT) throw new Error("Das ist keine Übergabe aus Antrag 3000.");
  if (m.version !== 1) throw new Error("Diese Übergabe stammt aus einer neueren Version von Antrag 3000. Bitte Papierkram 3000 aktualisieren.");
  if (!m.projekt || typeof m.projekt !== "object") throw new Error("In der Übergabe fehlt das Projekt.");
  const liste = (x, name) => {
    if (!Array.isArray(x)) throw new Error(`In der Übergabe fehlt die Liste „${name}“.`);
    if (x.length > 100_000) throw new Error("Die Übergabe ist zu groß.");
    return x;
  };

  const dateien = liste(m.dateien, "dateien").map((d) => {
    if (!Number.isSafeInteger(d?.groesse) || d.groesse < 0) throw new Error("Eine Datei in der Übergabe hat keine gültige Größe.");
    return { name: text(d.name, 200) || "Datei", groesse: d.groesse, typ: text(d.typ, 100) };
  });

  const quellen = liste(m.geldquellen, "geldquellen").map((q) => ({
    id: id(q?.id),
    typ: q.typ === "eigenmittel" ? "eigenmittel" : "foerderung",
    name: text(q.name, 200),
    foerderer_id: text(q.foerderer_id, 200),
    bewilligt: q.bewilligt === true,
    soll_cent: centOderNull(q.soll_cent),
    nachweis_frist: datumOderNull(q.nachweis_frist),
  }));
  const quellIds = new Set(quellen.map((q) => q.id));

  const ks = liste(m.kostenstellen, "kostenstellen").map((k) => ({
    id: id(k?.id), nummer: text(k.nummer, 20), titel: text(k.titel, 200), plan_cent: centOderNull(k.plan_cent),
  }));

  const gesehen = new Set();
  const belegt = new Set();
  const belege = liste(m.belege, "belege").map((b) => {
    const bid = id(b?.id);
    if (gesehen.has(bid)) throw new Error("In der Übergabe kommt ein Beleg doppelt vor.");
    gesehen.add(bid);
    const idx = liste(b.dateien ?? [], "dateien").map((i) => {
      if (!Number.isSafeInteger(i) || i < 0 || i >= dateien.length || belegt.has(i)) throw new Error("Ein Beleg verweist auf eine Datei, die es nicht gibt.");
      belegt.add(i);
      return i;
    });
    return {
      id: bid,
      nr: Number.isSafeInteger(b.nr) ? b.nr : null,
      nummer: text(b.nummer, 30),
      datum: datumOderNull(b.datum),
      empfaenger: text(b.empfaenger, 200),
      zweck: text(b.zweck, 300),
      brutto_cent: centOderNull(b.brutto_cent),
      mwst_satz: text(b.mwst_satz, 10),
      zahlungsart: text(b.zahlungsart, 30),
      kostenstelle_id: b.kostenstelle_id == null ? null : text(b.kostenstelle_id, 200),
      notiz: text(b.notiz, 2000),
      zuordnungen: liste(b.zuordnungen ?? [], "zuordnungen")
        .filter((z) => quellIds.has(text(z?.quelle_id, 200)))
        .map((z) => ({ quelle_id: text(z.quelle_id, 200), betrag_cent: centOderNull(z.betrag_cent) })),
      dateien: idx,
    };
  });

  return {
    format: FORMAT,
    version: 1,
    uebergabe_id: text(m.uebergabe_id, 100),
    erstellt_am: text(m.erstellt_am, 40),
    app: { name: text(m.app?.name, 50), version: text(m.app?.version, 30) },
    organisation: { id: text(m.organisation?.id, 200), name: text(m.organisation?.name, 200) },
    projekt: { id: id(m.projekt.id), name: text(m.projekt.name, 200), von: datumOderNull(m.projekt.von), bis: datumOderNull(m.projekt.bis) },
    kostenstellen: ks,
    geldquellen: quellen,
    belege,
    dateien,
  };
}

// ---------- Vergleich: neu / geändert / unverändert / gelöscht ----------

/** Die Angaben eines Belegs, die wir uns merken und vergleichen (ohne Dateien). */
export function standVon(b) {
  const { dateien: _d, id: _i, ...stand } = b;
  return stand;
}

const FELDER = {
  datum: "Datum", empfaenger: "Empfänger", zweck: "Zweck", brutto_cent: "Betrag", mwst_satz: "MwSt-Satz",
  zahlungsart: "Zahlungsart", kostenstelle_id: "Kostenstelle", notiz: "Notiz", nummer: "Nummer", zuordnungen: "Aufteilung auf Geldquellen",
};

/** Unterschiede zwischen zwei Ständen: [{feld, titel, alt, neu}]. */
export function unterschiede(alt, neu) {
  const u = [];
  for (const [feld, titel] of Object.entries(FELDER)) {
    const a = JSON.stringify(alt?.[feld] ?? null);
    const n = JSON.stringify(neu?.[feld] ?? null);
    if (a !== n) u.push({ feld, titel, alt: alt?.[feld] ?? null, neu: neu?.[feld] ?? null });
  }
  return u;
}

/** Ist der übernommene Beleg schon gebucht? -> wirksame Buchungs-Nr. oder null. */
export function gebuchtNr(bh, e, k = karten(bh)) {
  return e?.lfdnr ? wirksameNr(k, e.lfdnr) : null;
}

/**
 * Vorschau für eine geöffnete Übergabe. `shas[i]` = SHA-256 der i-ten Datei.
 * Liefert, was beim Übernehmen passieren würde – ohne etwas zu ändern.
 */
export function vorschau(bh, m, shas) {
  const d = normalisieren(bh);
  const k = karten(d);
  const vorhanden = new Map(d.a3k_belege.filter((e) => e.projekt_id === m.projekt.id).map((e) => [e.id, e]));
  const neu = [], geaendert = [], unveraendert = [], geloescht = [];
  let neueDateien = 0;
  for (const b of m.belege) {
    const e = vorhanden.get(b.id);
    const stand = standVon(b);
    const fehlend = b.dateien.filter((i) => !(e?.dateien ?? []).some((x) => x.sha256 === shas[i]));
    neueDateien += fehlend.length;
    if (!e) { neu.push({ beleg: b, dateien: fehlend.length }); continue; }
    const nr = gebuchtNr(d, e, k);
    // Vergleich mit dem, was der Mensch zuletzt gesehen hat.
    const u = unterschiede(e.neuer_stand ?? e.stand, stand);
    const wiederDa = e.geloescht;
    if (u.length || fehlend.length || wiederDa) geaendert.push({ beleg: b, unterschiede: u, dateien: fehlend.length, gebucht: nr, wiederDa });
    else unveraendert.push({ beleg: b, gebucht: nr });
  }
  const jetztIds = new Set(m.belege.map((b) => b.id));
  for (const e of vorhanden.values()) {
    if (!jetztIds.has(e.id) && !e.geloescht) geloescht.push({ eintrag: e, gebucht: gebuchtNr(d, e, k) });
  }
  const foerderungen = m.geldquellen.filter((q) => q.bewilligt);
  const projektNeu = !d.projekte.some((p) => p.id === m.projekt.id);
  // Eine ÄLTERE Übergabe nach einer neueren würde Änderungen zurückdrehen
  // und Belege fälschlich als gelöscht melden -> nicht übernehmen.
  const frueher = d.uebergaben.filter((u) => u.projekt_id === m.projekt.id).map((u) => String(u.erstellt_am ?? "")).sort();
  const veraltet = frueher.length > 0 && String(m.erstellt_am) < frueher[frueher.length - 1];
  const schonUebernommen = d.uebergaben.some((u) => u.uebergabe_id === m.uebergabe_id);
  return { projekt: m.projekt, organisation: m.organisation, projektNeu, neu, geaendert, unveraendert, geloescht, neueDateien, foerderungen, veraltet, schonUebernommen };
}

/**
 * Welche Dateien müssen beim Übernehmen abgelegt werden? (Indizes)
 * Dateien, die an „ihrem“ Beleg schon liegen (gleiche Prüfsumme), nicht.
 */
export function abzulegendeDateien(bh, m, shas) {
  const d = normalisieren(bh);
  const vorhanden = new Map(d.a3k_belege.filter((e) => e.projekt_id === m.projekt.id).map((e) => [e.id, e]));
  const idx = [];
  for (const b of m.belege) {
    const e = vorhanden.get(b.id);
    for (const i of b.dateien) if (!(e?.dateien ?? []).some((x) => x.sha256 === shas[i])) idx.push(i);
  }
  return idx;
}

// ---------- Übernehmen ----------

/**
 * Übernimmt eine Übergabe. `abgelegt` = Map Datei-Index -> Eintrag aus
 * bh.belege (die Datei ist schon versiegelt abgelegt und eingetragen).
 * Bucht nichts. Gebuchtes wird nie verändert – nur Hinweise gesetzt;
 * neue Dateien eines schon gebuchten Belegs kommen an dessen Buchung.
 */
export function uebernehmen(bh, m, abgelegt, jetzt, appVersion) {
  let d = normalisieren(bh);
  const k = karten(d);
  const pid = m.projekt.id;

  // Projekt (nur Beschreibung, kein Gebuchtes -> darf aktualisiert werden).
  const projekt = { id: pid, name: m.projekt.name, von: m.projekt.von, bis: m.projekt.bis, organisation: m.organisation, kostenstellen: m.kostenstellen, aktualisiert_am: jetzt };
  d.projekte = [...d.projekte.filter((p) => p.id !== pid), projekt];
  // Geldquellen dieses Projekts: Stand aus Antrag 3000 übernehmen.
  d.geldquellen = [...d.geldquellen.filter((q) => q.projekt_id !== pid), ...m.geldquellen.map((q) => ({ ...q, projekt_id: pid }))];

  const zahlen = { neu: 0, geaendert: 0, unveraendert: 0, geloescht: 0, dateien: abgelegt.size };
  const alt = new Map(d.a3k_belege.filter((e) => e.projekt_id === pid).map((e) => [e.id, e]));
  const andere = d.a3k_belege.filter((e) => e.projekt_id !== pid);
  const ergebnis = [];
  const zuordnungen = []; // [beleg-ids, lfdnr]

  for (const b of m.belege) {
    const stand = standVon(b);
    const e = alt.get(b.id);
    const neueDateien = b.dateien.filter((i) => abgelegt.has(i)).map((i) => {
      const x = abgelegt.get(i);
      return { beleg: x.id, sha256: x.sha256, name: x.name };
    });
    if (!e) {
      ergebnis.push({ id: b.id, projekt_id: pid, stand, dateien: neueDateien, lfdnr: null, weg: null, neuer_stand: null, geloescht: false, geloescht_gesehen: false, uebernommen_am: jetzt });
      zahlen.neu++;
      continue;
    }
    alt.delete(b.id);
    const nr = gebuchtNr(d, e, k);
    const x = { ...e, dateien: [...e.dateien, ...neueDateien], geloescht: false, geloescht_gesehen: false };
    const geaendert = unterschiede(e.neuer_stand ?? e.stand, stand).length > 0;
    if (nr) {
      // Schon gebucht: Stand bleibt, Änderung nur als Hinweis.
      x.neuer_stand = unterschiede(e.stand, stand).length ? stand : null;
      if (neueDateien.length) zuordnungen.push([neueDateien.map((f) => f.beleg), nr]);
    } else {
      x.stand = stand;
      x.neuer_stand = null;
    }
    if (geaendert || neueDateien.length || e.geloescht) zahlen.geaendert++;
    else zahlen.unveraendert++;
    ergebnis.push(x);
  }
  // In Antrag 3000 nicht mehr vorhanden: nichts löschen, nur vermerken.
  for (const e of alt.values()) {
    if (!e.geloescht) zahlen.geloescht++;
    ergebnis.push({ ...e, geloescht: true });
  }
  d.a3k_belege = [...andere, ...ergebnis];

  for (const [ids, nr] of zuordnungen) d = zuordnen(d, ids, nr, jetzt, appVersion);

  d.uebergaben = [...d.uebergaben, { wann: jetzt, uebergabe_id: m.uebergabe_id, projekt_id: pid, projekt: m.projekt.name, erstellt_am: m.erstellt_am, a3k_version: m.app.version, zahlen, app_version: appVersion }];
  d.protokoll = [...d.protokoll, { wann: jetzt, was: "uebergabe", feld: "uebergabe", neu: `${m.projekt.name}: ${zahlen.neu} neu, ${zahlen.geaendert} geändert, ${zahlen.geloescht} gelöscht`, app_version: appVersion }];
  return { bh: d, zahlen };
}

/**
 * Übernehmen samt neu abgelegter Dateien – für den Knopf „Übernehmen“ und
 * die Automatik bei Kopplung (App.svelte). `idx` = abzulegendeDateien,
 * `metas` = die dafür abgelegten Beleg-Einträge (gleiche Reihenfolge).
 */
export function mitDateienUebernehmen(bh, m, idx, metas, jetzt, appVersion) {
  const mitDateien = metas.length ? belegeEintragen(bh, metas, jetzt, appVersion) : bh;
  return uebernehmen(mitDateien, m, new Map(idx.map((i, n) => [i, metas[n]])), jetzt, appVersion);
}

// ---------- Liste „Noch zu buchen“ und Hinweise ----------

/**
 * Zustand eines übernommenen Belegs:
 *  offen    – noch zu buchen (oder die Buchung wurde storniert)
 *  gebucht  – gebucht bzw. mit einer Buchung verknüpft (nr)
 *  weg      – in Antrag 3000 gelöscht und nie gebucht (nicht mehr anzeigen)
 */
export function belegZustand(bh, e, k = karten(bh)) {
  const nr = gebuchtNr(bh, e, k);
  if (nr) return { status: "gebucht", nr };
  return { status: e.geloescht ? "weg" : "offen", nr: null };
}

/** Übernommene Belege, die noch gebucht werden müssen. */
export function nochZuBuchen(bh) {
  const d = normalisieren(bh);
  const k = karten(d);
  return d.a3k_belege.filter((e) => belegZustand(d, e, k).status === "offen");
}

/** Gebuchte Belege mit einem offenen Hinweis (geändert oder gelöscht in Antrag 3000). */
export function hinweise(bh) {
  const d = normalisieren(bh);
  const k = karten(d);
  const h = [];
  for (const e of d.a3k_belege) {
    const nr = gebuchtNr(d, e, k);
    if (!nr) continue;
    if (e.neuer_stand) h.push({ art: "geaendert", eintrag: e, nr, unterschiede: unterschiede(e.stand, e.neuer_stand) });
    else if (e.geloescht && !e.geloescht_gesehen) h.push({ art: "geloescht", eintrag: e, nr });
  }
  return h;
}

/** „Zur Kenntnis genommen“: Der neue Stand gilt ab jetzt als gesehen. */
export function hinweisErledigt(bh, belegId, projektId, jetzt, appVersion) {
  const d = normalisieren(bh);
  const e = d.a3k_belege.find((x) => x.id === belegId && x.projekt_id === projektId);
  if (!e) throw new Error("Diesen Beleg gibt es nicht.");
  d.a3k_belege = d.a3k_belege.map((x) => (x === e ? { ...x, stand: x.neuer_stand ?? x.stand, neuer_stand: null, geloescht_gesehen: x.geloescht ? true : x.geloescht_gesehen } : x));
  d.protokoll.push({ wann: jetzt, was: "uebergabe_hinweis", feld: "uebergabe", neu: `${belegTitel(e.stand)}: zur Kenntnis genommen`, app_version: appVersion });
  return d;
}

export function belegTitel(s) {
  return [s?.empfaenger, s?.zweck].filter(Boolean).join(" – ") || "Beleg";
}

/** Buchungs-Entwurf für das Formular. Zahlungsdatum bleibt LEER (bestätigt der Mensch). */
export function buchungsEntwurf(bh, e) {
  const s = e.stand;
  const regel = bh.ust?.art === "regel";
  const betrag = s.brutto_cent ?? 0;
  return {
    richtung: betrag < 0 ? "einnahme" : "ausgabe",
    betrag_cent: Math.abs(betrag),
    zahlungsdatum: "",
    belegdatum: s.datum ?? "",
    text: belegTitel(s).slice(0, 200),
    kategorie: "",
    ust_schluessel: regel ? (["19", "7", "0"].includes(s.mwst_satz) ? s.mwst_satz : "") : "ku",
    konto: s.zahlungsart === "bar" ? "kasse" : "bank",
    gegenkonto: "",
    herkunft: "uebergabe",
  };
}

const tage = (a, b) => Math.round((Date.parse(a + "T00:00:00Z") - Date.parse(b + "T00:00:00Z")) / 86400000);

/** Nummern der Buchungen, die schon an einem übernommenen Beleg hängen. */
function vergebeneNummern(d, k) {
  const s = new Set();
  for (const e of d.a3k_belege) {
    const n = gebuchtNr(d, e, k);
    if (n) s.add(n);
  }
  return s;
}

/**
 * Schon passende Buchungen (gegen doppeltes Buchen): gleicher Betrag, gleiche
 * Richtung, bezahlt zwischen 5 Tage vor und 45 Tage nach dem Belegdatum
 * (Rechnungen werden oft später bezahlt), noch an keinem übernommenen Beleg.
 */
export function passendeBuchungen(bh, e) {
  const d = normalisieren(bh);
  const k = karten(d);
  const s = e.stand;
  if (!s.brutto_cent) return [];
  const richtung = s.brutto_cent < 0 ? "einnahme" : "ausgabe";
  const vergeben = vergebeneNummern(d, k);
  const treffer = [];
  for (const b of k.journal) {
    if (b.storno_von || k.storno[b.lfdnr] || vergeben.has(b.lfdnr)) continue;
    if (b.richtung !== richtung || b.betrag_cent !== Math.abs(s.brutto_cent)) continue;
    if (s.datum) {
      const t = tage(b.zahlungsdatum, s.datum);
      if (t < -5 || t > 45) continue;
    }
    treffer.push({ nr: b.lfdnr, datum: b.zahlungsdatum, text: b.text, abstand: s.datum ? Math.abs(tage(b.zahlungsdatum, s.datum)) : 0 });
  }
  treffer.sort((a, b) => a.abstand - b.abstand || b.nr - a.nr);
  return treffer.slice(0, 3);
}

function eintragHolen(d, belegId, projektId) {
  const e = d.a3k_belege.find((x) => x.id === belegId && x.projekt_id === projektId);
  if (!e) throw new Error("Diesen übernommenen Beleg gibt es nicht.");
  return e;
}

function vermerken(d, e, nr, weg, jetzt, appVersion) {
  d.a3k_belege = d.a3k_belege.map((x) => (x === e ? { ...x, lfdnr: nr, weg } : x));
  const ids = e.dateien.map((f) => f.beleg);
  return ids.length ? zuordnen(d, ids, nr, jetzt, appVersion) : d;
}

/** Übernommenen Beleg buchen (Entwurf aus dem Formular). Dateien hängen danach an der Buchung. */
export async function belegBuchen(bh, belegId, projektId, entwurf, jetzt, appVersion) {
  const d = normalisieren(bh);
  const e = eintragHolen(d, belegId, projektId);
  if (belegZustand(d, e).status !== "offen") throw new Error("Dieser Beleg ist schon gebucht.");
  const x = await buchen(d, { ...entwurf, herkunft: "uebergabe" }, jetzt, appVersion);
  return vermerken(x, eintragHolen(x, belegId, projektId), x.journal.length, "gebucht", jetzt, appVersion);
}

/** Mit einer schon vorhandenen Buchung verknüpfen (statt doppelt zu buchen). */
export function belegVerknuepfen(bh, belegId, projektId, nr, jetzt, appVersion) {
  const d = normalisieren(bh);
  const e = eintragHolen(d, belegId, projektId);
  const k = karten(d);
  if (belegZustand(d, e, k).status !== "offen") throw new Error("Dieser Beleg ist schon gebucht.");
  const b = k.journal[nr - 1];
  if (!b || b.storno_von || k.storno[nr]) throw new Error(`Buchung Nr. ${nr} gibt es nicht (mehr).`);
  if (vergebeneNummern(d, k).has(nr)) throw new Error(`Buchung Nr. ${nr} gehört schon zu einem anderen übernommenen Beleg.`);
  const x = vermerken(d, e, nr, "verknuepft", jetzt, appVersion);
  x.protokoll.push({ wann: jetzt, was: "uebergabe_verknuepft", feld: "uebergabe", neu: `${belegTitel(e.stand)} → Nr. ${nr}`, app_version: appVersion });
  return x;
}

/** Bewilligte Förderungen (Geld, das noch kommt), mit Projektnamen. */
export function erwarteteEinnahmen(bh) {
  const d = normalisieren(bh);
  const namen = new Map(d.projekte.map((p) => [p.id, p.name]));
  return d.geldquellen.filter((q) => q.bewilligt).map((q) => ({ ...q, projekt: namen.get(q.projekt_id) ?? "" }));
}
