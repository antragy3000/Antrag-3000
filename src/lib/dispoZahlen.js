// ============================================================
// Zahlen von Dispo 3000 für den Sachbericht (Phase D5-8) – reine Logik
// ohne Fenster, darum mit `npm run dispozahlen` prüfbar.
//
// WAS: Dispo 3000 legt auf Knopfdruck „Zahlen an Antrag 3000“ eine
// verschlüsselte Nachricht `dispo3000-zahlen` in unser Postfach (gleicher
// Computer, nie übers Netz). Sie nennt je Projekt: Vorstellungen (gespielt/
// geplant), Zuschauer, Orte, Barrierefreiheit, Probenzeitraum.
//
// WAS DAMIT PASSIERT: Wir prüfen sie streng (Positivliste – nur bekannte
// Felder werden übernommen) und merken das zuletzt empfangene je Projekt in
// `projekt.dispoZahlen` (Tresor). Im Sachbericht erscheint daraus ein
// VORSCHLAG; in den Text kommt er nur per Klick auf „In den Text einfügen“.
// Nichts wird still überschrieben.
//
// WOHIN NICHT: Nie ins Team-Board (sync.js nimmt nur eine Positivliste –
// der Wächter prüft das), nie in eine neue Ausgabe (ausgaben.js kopiert nur
// genannte Felder). Mit der „Weitergabe“ an ein anderes Gerät reist es mit,
// wie der Sachbericht. WARUM `zahlenVon` beim Anzeigen NOCHMAL prüft: Eine
// präparierte Weitergabe-Datei könnte in dispoZahlen irgendetwas legen –
// angezeigt wird nur, was die Prüfung besteht.
// ============================================================

export const FORMAT = "dispo3000-zahlen";

// Großzügig – der Sender (Dispo, sachberichtZahlen.js) kürzt Namen auf 200,
// Orte auf 300, Angebote auf 120 und die Liste auf 1000 Einträge. Kennungen
// und die Zahl der Orte kürzt er nicht.
const MAX = { id: 200, name: 300, text: 300, liste: 1000, orte: 1000, raeume: 200, angebote: 50, zahl: 10_000_000 };

/** @param {any} v */
const istObjekt = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
/** @param {string} s */
const zeichen = (s) => [...s].length;
/** @param {any} v */
const datumOk = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + "T00:00:00Z"));
/** @param {any} v */
const ganz = (v) => Number.isInteger(v) && v >= 0 && v <= MAX.zahl;

/** @param {string} feld */
function kaputt(feld) {
  return new Error(`Die Zahlen von Dispo 3000 sind fehlerhaft aufgebaut (${feld}).`);
}
/** Text bis max Zeichen (leer erlaubt). @param {any} v @param {number} max @param {string} feld */
function text(v, max, feld) {
  if (typeof v !== "string" || zeichen(v) > max) throw kaputt(feld);
  return v;
}
/** Wie text, aber nicht leer. @param {any} v @param {number} max @param {string} feld */
function pflicht(v, max, feld) {
  const t = text(v, max, feld);
  if (!t) throw kaputt(feld);
  return t;
}
/** @param {any} v @param {string} feld */
function zahl(v, feld) {
  if (!ganz(v)) throw kaputt(feld);
  return v;
}
/** @param {any} v @param {string} feld */
function zahlOderNull(v, feld) {
  return v === null ? null : zahl(v, feld);
}
/** @param {any} v @param {string} feld */
function datum(v, feld) {
  if (!datumOk(v)) throw kaputt(feld);
  return v;
}
/** @param {any} v @param {string} feld */
function datumOderNull(v, feld) {
  return v === null ? null : datum(v, feld);
}
/** @template T @param {any} v @param {number} max @param {string} feld @param {(x: any, i: number) => T} je @returns {T[]} */
function liste(v, max, feld, je) {
  if (!Array.isArray(v) || v.length > max) throw kaputt(feld);
  return v.map(je);
}
/** @param {any} v @param {string} feld */
function objekt(v, feld) {
  if (!istObjekt(v)) throw kaputt(feld);
  return v;
}

/**
 * Der Inhalt (ohne Format-Kopf) – für die Nachricht UND fürs Gespeicherte.
 * Baut ein neues Objekt nur aus bekannten Feldern; wirft bei Abweichung.
 * @param {any} v
 */
function inhaltPruefen(v) {
  objekt(v, "Inhalt");
  const org = objekt(v.organisation, "organisation");
  const zr = objekt(v.zeitraum, "zeitraum");
  const vs = objekt(v.vorstellungen, "vorstellungen");
  const zu = objekt(v.zuschauer, "zuschauer");
  const pr = objekt(v.proben, "proben");
  const raus = {
    uebergabe_id: pflicht(v.uebergabe_id, MAX.id, "uebergabe_id"),
    erstellt_am: text(v.erstellt_am, 40, "erstellt_am"),
    organisation: { id: text(org.id, MAX.id, "organisation.id"), name: text(org.name, MAX.name, "organisation.name") },
    zeitraum: { id: text(zr.id, MAX.id, "zeitraum.id"), name: text(zr.name, MAX.name, "zeitraum.name"), von: datum(zr.von, "zeitraum.von"), bis: datum(zr.bis, "zeitraum.bis") },
    produktionen: liste(v.produktionen, MAX.liste, "produktionen", (p) => {
      objekt(p, "produktionen");
      return { id: text(p.id, MAX.id, "produktionen.id"), name: text(p.name, MAX.name, "produktionen.name") };
    }),
    stand: datum(v.stand, "stand"),
    vorstellungen: {
      anzahl: zahl(vs.anzahl, "vorstellungen.anzahl"),
      gespielt: zahl(vs.gespielt, "vorstellungen.gespielt"),
      geplant: zahl(vs.geplant, "vorstellungen.geplant"),
      liste: liste(vs.liste, MAX.liste, "vorstellungen.liste", (e) => {
        objekt(e, "vorstellungen.liste");
        const beginn = text(e.beginn, 5, "vorstellungen.liste.beginn");
        if (beginn && !/^([01]\d|2[0-3]):[0-5]\d$/.test(beginn)) throw kaputt("vorstellungen.liste.beginn");
        return {
          termin_id: text(e.termin_id, MAX.id, "vorstellungen.liste.termin_id"),
          datum: datum(e.datum, "vorstellungen.liste.datum"),
          beginn,
          produktion: text(e.produktion, MAX.name, "vorstellungen.liste.produktion"),
          ort: text(e.ort, MAX.name, "vorstellungen.liste.ort"),
          stadt: text(e.stadt, MAX.name, "vorstellungen.liste.stadt"),
          zuschauer: zahlOderNull(e.zuschauer, "vorstellungen.liste.zuschauer"),
          angebote: liste(e.angebote, MAX.angebote, "vorstellungen.liste.angebote", (a) => text(a, MAX.text, "vorstellungen.liste.angebote")),
        };
      }),
    },
    zuschauer: { summe: zahlOderNull(zu.summe, "zuschauer.summe"), mit_zahl: zahl(zu.mit_zahl, "zuschauer.mit_zahl"), ohne_zahl: zahl(zu.ohne_zahl, "zuschauer.ohne_zahl") },
    orte: liste(v.orte, MAX.orte, "orte", (o) => {
      objekt(o, "orte");
      return {
        name: pflicht(o.name, MAX.name, "orte.name"),
        raeume: liste(o.raeume, MAX.raeume, "orte.raeume", (r) => text(r, MAX.name, "orte.raeume")),
        vorstellungen: zahl(o.vorstellungen, "orte.vorstellungen"),
      };
    }),
    barrierefreiheit: liste(v.barrierefreiheit, MAX.orte, "barrierefreiheit", (b) => {
      objekt(b, "barrierefreiheit");
      return { text: pflicht(b.text, MAX.text, "barrierefreiheit.text"), vorstellungen: zahl(b.vorstellungen, "barrierefreiheit.vorstellungen") };
    }),
    proben: { von: datumOderNull(pr.von, "proben.von"), bis: datumOderNull(pr.bis, "proben.bis"), probentage: zahl(pr.probentage, "proben.probentage") },
  };
  // Zusammenhang: sonst stimmen die Sätze im Vorschlag nicht.
  const s = raus.vorstellungen;
  if (s.gespielt + s.geplant !== s.anzahl || s.liste.length > s.anzahl) throw kaputt("vorstellungen");
  if (raus.zuschauer.mit_zahl + raus.zuschauer.ohne_zahl !== s.gespielt) throw kaputt("zuschauer");
  if ((raus.zuschauer.summe === null) !== (raus.zuschauer.mit_zahl === 0)) throw kaputt("zuschauer.summe");
  if (raus.zeitraum.bis < raus.zeitraum.von) throw kaputt("zeitraum");
  return raus;
}

/**
 * Eine geöffnete Nachricht prüfen. -> { projekt_id, zahlen } oder Fehler.
 * @param {string} json
 */
export function zahlenPruefen(json) {
  /** @type {any} */
  let v;
  try {
    v = JSON.parse(json);
  } catch {
    throw kaputt("kein JSON");
  }
  objekt(v, "Nachricht");
  if (v.format !== FORMAT) throw new Error("Diese Nachricht ist nicht von Dispo 3000 (unbekanntes Format).");
  if (typeof v.version === "number" && v.version > 1) throw new Error("Diese Nachricht stammt aus einer neueren Dispo-Version. Bitte beide Programme aktualisieren.");
  if (v.version !== 1) throw kaputt("version");
  if (!Array.isArray(v.dateien) || v.dateien.length) throw kaputt("dateien");
  return { projekt_id: pflicht(v.projekt_id, MAX.id, "projekt_id"), zahlen: inhaltPruefen(v) };
}

/**
 * Die gespeicherten Zahlen eines Projekts – nur, wenn sie die Prüfung
 * bestehen (sonst null). Mit `empfangen_am` und `neu`.
 * @param {any} projekt
 */
export function zahlenVon(projekt) {
  const g = projekt?.dispoZahlen;
  if (!istObjekt(g)) return null;
  try {
    return { ...inhaltPruefen(g), empfangen_am: typeof g.empfangen_am === "string" ? g.empfangen_am.slice(0, 40) : "", neu: g.neu === true };
  } catch {
    return null;
  }
}

/**
 * Postfach durchsehen. Ändert NICHTS – sagt nur, was zu tun ist:
 *   neu:       [{ projektId, name, eintrag }]  -> eintragen, speichern, dann Datei weg
 *   entfernen: [name]   Dateien, die sofort weg können (schon bekannt, kaputt,
 *                       Projekt gibt es nicht mehr)
 *   fehler:    [Satz]   für die Karte „Dispo 3000“
 * Dateien, die Rust nicht öffnen mag (z. B. neuere Dispo-Version), bleiben
 * liegen – nach einem Update gehen sie.
 * @param {{ daten: any, kopplung: {kopplung_id: string, schluessel: string} | null, aufruf: (befehl: string, args?: any) => Promise<any>, jetzt: string }} p
 */
export async function abholen({ daten, kopplung, aufruf, jetzt }) {
  /** @type {{ projektId: string, name: string, eintrag: any }[]} */
  const neu = [];
  /** @type {string[]} */
  const entfernen = [];
  /** @type {string[]} */
  const fehler = [];
  if (!kopplung) return { neu, entfernen, fehler };
  /** @type {{name: string, geaendert: number}[]} */
  const post = await aufruf("dispo_postfach_liste", { kopplungId: kopplung.kopplung_id });
  // Älteste zuerst: Bei zwei Dateien für dasselbe Projekt gewinnt die neueste.
  const sortiert = [...(Array.isArray(post) ? post : [])].sort((a, b) => (a.geaendert ?? 0) - (b.geaendert ?? 0));
  /** @type {Map<string, number>} */
  const jeProjekt = new Map();
  for (const p of sortiert) {
    let json;
    try {
      json = await aufruf("dispo_postfach_oeffnen", { kopplungId: kopplung.kopplung_id, schluessel: kopplung.schluessel, name: p.name });
    } catch (e) {
      fehler.push(String(/** @type {any} */ (e)?.message ?? e));
      continue;
    }
    let r;
    try {
      r = zahlenPruefen(json);
    } catch (e) {
      fehler.push(String(/** @type {any} */ (e)?.message ?? e));
      // Neuere Version: liegen lassen. Sonst wird sie nie lesbar – weg damit.
      if (!/neueren Dispo-Version/.test(String(/** @type {any} */ (e)?.message))) entfernen.push(p.name);
      continue;
    }
    const projekt = (daten?.projekte ?? []).find((/** @type {any} */ x) => String(x.id) === r.projekt_id);
    if (!projekt) {
      fehler.push("Dispo 3000 hat Zahlen für ein Projekt geschickt, das es hier nicht (mehr) gibt.");
      entfernen.push(p.name);
      continue;
    }
    if (zahlenVon(projekt)?.uebergabe_id === r.zahlen.uebergabe_id) {
      entfernen.push(p.name); // schon übernommen – nur aufräumen, NICHT speichern
      continue;
    }
    const eintrag = { ...r.zahlen, empfangen_am: jetzt, neu: true };
    const schon = jeProjekt.get(r.projekt_id);
    if (schon !== undefined) {
      entfernen.push(neu[schon].name);
      neu[schon] = { projektId: r.projekt_id, name: p.name, eintrag };
    } else {
      jeProjekt.set(r.projekt_id, neu.length);
      neu.push({ projektId: r.projekt_id, name: p.name, eintrag });
    }
  }
  return { neu, entfernen, fehler };
}

/**
 * Neue Zahlen in die Projekte eintragen (ändert `daten`).
 * @param {any} daten @param {{ projektId: string, eintrag: any }[]} neu
 */
export function eintragen(daten, neu) {
  for (const n of neu) {
    const p = (daten?.projekte ?? []).find((/** @type {any} */ x) => String(x.id) === n.projektId);
    if (p) p.dispoZahlen = n.eintrag;
  }
}

// ---- Vorschlagstext -----------------------------------------------------------

/** "2027-05-04" -> "04.05.2027" @param {string | null} s */
export const datumDeutsch = (s) => (s && datumOk(s) ? `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)}` : "");
/** @param {number} n */
const zahlText = (n) => n.toLocaleString("de-DE");
/** @param {number} n @param {string} eins @param {string} viele */
const mal = (n, eins, viele) => `${zahlText(n)} ${n === 1 ? eins : viele}`;
/** "A", "A und B", "A, B und C" @param {string[]} l */
const aufzaehlen = (l) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} und ${l.at(-1)}`);

/**
 * Was in Dispo gezählt wurde – für die Zeile über dem Vorschlag.
 * @param {ReturnType<typeof zahlenVon>} z
 */
export function regelText(z) {
  if (!z) return "";
  const was = z.produktionen.length ? `Produktion${z.produktionen.length === 1 ? "" : "en"} ${aufzaehlen(z.produktionen.map((p) => `„${p.name}“`))}` : "alle Produktionen";
  return `Gezählt in Dispo: ${was} im Zeitraum „${z.zeitraum.name}“ (${datumDeutsch(z.zeitraum.von)} bis ${datumDeutsch(z.zeitraum.bis)}), Stand ${datumDeutsch(z.stand)}.`;
}

/**
 * Der Vorschlag für den Sachbericht – nüchtern, zum Weiterschreiben.
 * WARUM so vorsichtig formuliert: Der Text geht an Förderer. Fehlen
 * Zuschauerzahlen, heißt die Summe nie „insgesamt“.
 * @param {ReturnType<typeof zahlenVon>} z
 */
export function vorschlagText(z) {
  if (!z) return "";
  const v = z.vorstellungen;
  const saetze = [];
  if (v.gespielt) {
    // Zeitspanne nur, wenn die Liste eindeutig die gespielten Vorstellungen zeigt.
    const bisher = v.liste.filter((e) => e.datum <= z.stand).map((e) => e.datum).sort();
    const spanne = v.liste.length === v.anzahl && bisher.length === v.gespielt ? bisher : [];
    const wann = spanne.length > 1 && spanne[0] !== spanne.at(-1) ? ` zwischen dem ${datumDeutsch(spanne[0])} und dem ${datumDeutsch(spanne.at(-1) ?? "")}` : spanne.length ? ` am ${datumDeutsch(spanne[0])}` : "";
    saetze.push(`Im Projektzeitraum ${v.gespielt === 1 ? "fand" : "fanden"}${wann} ${mal(v.gespielt, "Vorstellung", "Vorstellungen")} statt.`);
    const zu = z.zuschauer;
    if (zu.summe === null) saetze.push("Zuschauerzahlen liegen noch nicht vor.");
    else if (!zu.ohne_zahl) saetze.push(`Insgesamt ${zu.summe === 1 ? "kam" : "kamen"} ${mal(zu.summe, "Zuschauer*in", "Zuschauer*innen")}.`);
    else saetze.push(`Für ${mal(zu.mit_zahl, "dieser Vorstellungen", "dieser Vorstellungen")} sind ${mal(zu.summe, "Zuschauer*in", "Zuschauer*innen")} erfasst; für ${zahlText(zu.ohne_zahl)} liegt noch keine Zahl vor.`);
  }
  if (v.geplant) {
    const stand = `(Stand ${datumDeutsch(z.stand)})`;
    saetze.push(v.gespielt ? `${mal(v.geplant, "weitere Vorstellung ist", "weitere Vorstellungen sind")} geplant ${stand}.` : `Geplant ${v.geplant === 1 ? "ist" : "sind"} ${mal(v.geplant, "Vorstellung", "Vorstellungen")} ${stand}.`);
  }
  if (!v.anzahl) saetze.push("Laut Disposition fanden im Zeitraum keine Vorstellungen statt.");
  if (z.orte.length) {
    const orte = z.orte.map((o) => (o.raeume.length ? `${o.name} (${o.raeume.join(", ")})` : o.name));
    saetze.push(`${z.orte.length === 1 ? "Spielort" : "Spielorte"}: ${aufzaehlen(orte)}.`);
  }
  if (z.barrierefreiheit.length) {
    saetze.push(`Barrierefreie Angebote: ${z.barrierefreiheit.map((b) => `${b.text} (${mal(b.vorstellungen, "Vorstellung", "Vorstellungen")})`).join(", ")}.`);
  }
  if (z.proben.probentage && z.proben.von) {
    saetze.push(
      z.proben.probentage === 1
        ? `Probentag: ${datumDeutsch(z.proben.von)}.`
        : `Probenzeitraum: ${datumDeutsch(z.proben.von)} bis ${datumDeutsch(z.proben.bis)} (${mal(z.proben.probentage, "Probentag", "Probentage")}).`,
    );
  }
  return saetze.join(" ");
}

/**
 * Vorschlag an einen Text anhängen (nie ersetzen).
 * @param {string} text @param {string} vorschlag
 */
export const anhaengen = (text, vorschlag) => (text.trim() ? `${text.replace(/\s+$/, "")}\n\n${vorschlag}` : vorschlag);
