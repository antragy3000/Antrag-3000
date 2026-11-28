// Dispoplan-Versionen (Etappe D2f).
//
// Eine VERSION ist ein Gedankenspiel: „Was wäre, wenn die Premiere eine Woche
// später ist?“ Sie gilt für einen frei gewählten AUSSCHNITT (von–bis, auf
// Wunsch nur bestimmte Produktionen oder Räume) und hat einen Namen.
// Der gültige Plan (daten.termine) bleibt dabei unberührt, bis man eine
// Version festlegt (D2f-3).
//
// So ist eine Version gespeichert (daten.versionen):
//   { id, name, ausschnitt: {von, bis, produktionen: [], raeume: []},
//     grundlage, angelegt_am, status, archiviert,
//     basis:   Kopien der Plan-Termine im Ausschnitt beim Anlegen,
//     termine: die Termine DIESER Version }
//
// WARUM diese Form:
// - Kopierte Termine behalten die KENNUNG des Plan-Termins. Daran sieht man
//   später beim Vergleichen „gleich / verschoben / entfernt“, ohne zu raten.
// - „basis“ ist der Stand beim Anlegen. Nur damit kann das Festlegen später
//   unterscheiden: „in der Version entfernt“ oder „im Plan erst später
//   dazugekommen“ – und merken, wenn sich der Plan inzwischen geändert hat.
// - Kopien haben KEINE Serie (serie: null). In einer Version ist jeder Termin
//   ein einzelner; Serien-Ausnahmen und -Vorlagen bleiben so nur im Plan.
//
// Bearbeiten geht über eine SICHT: der gültige Plan ohne den Ausschnitt plus
// die Termine der Version. Darauf laufen die gewohnten Funktionen (Termin
// speichern, löschen, Warnungen). uebernehmen() holt danach NUR die Termine
// der Version zurück – alles andere aus der Sicht wird verworfen. So kann
// das Bearbeiten einer Version den gültigen Plan nie verändern.
//
// Datenstufe: Versionen sind Planungsstand (später Stufe 2, team-
// verschlüsselt). Ihre Termin-Kopien tragen aber auch die interne Notiz
// (Stufe 1) – das muss D3 beim Teilen beachten.
import { text, datumGueltig, datumDeutsch } from "./bestand.js";
import * as k from "./konflikte.js";

export const GRUNDLAGEN = [
  { wert: "plan", text: "Kopie des gültigen Plans" },
  { wert: "leer", text: "leer – ohne Termine" },
  { wert: "version", text: "Kopie einer anderen Version" },
];

const kopie = (x) => JSON.parse(JSON.stringify(x));
const ohneSerie = (t) => ({ ...kopie(t), serie: null });

/** Liegt ein Termin im Ausschnitt? (leere Listen = alle Produktionen bzw. Räume) */
export function imAusschnitt(a, t) {
  if (!a || !datumGueltig(t.datum) || t.datum < a.von || t.datum > a.bis) return false;
  if (a.produktionen?.length && !a.produktionen.includes(t.produktion_id)) return false;
  if (a.raeume?.length && !a.raeume.includes(t.raum_id)) return false;
  return true;
}

export const planImAusschnitt = (daten, a) => (daten.termine ?? []).filter((t) => imAusschnitt(a, t));

export const versionFinden = (daten, id) => (daten.versionen ?? []).find((v) => v.id === id) ?? null;

/** „1.–28.02.2027 · „Salz im Wind“ · Probebühne 2, Studio“ */
export function ausschnittText(daten, a) {
  if (!a) return "";
  const teile = [a.von === a.bis ? datumDeutsch(a.von) : `${datumDeutsch(a.von)} – ${datumDeutsch(a.bis)}`];
  if (a.produktionen?.length) {
    teile.push(a.produktionen.map((id) => `„${(daten.produktionen ?? []).find((p) => p.id === id)?.titel ?? "?"}“`).join(", "));
  }
  if (a.raeume?.length) {
    const name = (id) => {
      for (const s of daten.spielstaetten ?? []) {
        const r = (s.raeume ?? []).find((x) => x.id === id);
        if (r) return r.name;
      }
      return "?";
    };
    teile.push(a.raeume.map(name).join(", "));
  }
  return teile.join(" · ");
}

/**
 * Formular -> {fehler, wert}. f: {id, name, grundlage, von_version,
 * ausschnitt: {von, bis, produktionen, raeume}}. Die Termine werden hier
 * schon kopiert (so sieht die Vorschau genau, was entsteht).
 */
export function versionPruefen(f, daten, jetzt = "") {
  const fehler = {};
  const name = text(f.name, 80);
  if (!name) fehler.name = "Bitte einen Namen eintragen, z. B. „B: Premiere eine Woche später“.";
  else if ((daten.versionen ?? []).some((v) => v.id !== f.id && !v.archiviert && v.name.toLowerCase() === name.toLowerCase())) fehler.name = "Eine Version mit diesem Namen gibt es schon.";
  const grundlage = GRUNDLAGEN.some((g) => g.wert === f.grundlage) ? f.grundlage : "plan";
  let ausschnitt, basis, termine;
  if (grundlage === "version") {
    const q = versionFinden(daten, f.von_version);
    if (!q) {
      fehler.von_version = "Bitte die Version wählen, die kopiert werden soll.";
    } else {
      ausschnitt = kopie(q.ausschnitt);
      basis = kopie(q.basis);
      termine = kopie(q.termine);
    }
  } else {
    const a = f.ausschnitt ?? {};
    if (!datumGueltig(a.von)) fehler.von = "Bitte den ersten Tag wählen.";
    if (!datumGueltig(a.bis)) fehler.bis = "Bitte den letzten Tag wählen.";
    if (!fehler.von && !fehler.bis && a.bis < a.von) fehler.bis = "Der letzte Tag liegt vor dem ersten.";
    const prodIds = new Set((daten.produktionen ?? []).map((p) => p.id));
    const raumIds = new Set((daten.spielstaetten ?? []).flatMap((s) => (s.raeume ?? []).map((r) => r.id)));
    ausschnitt = {
      von: a.von ?? "",
      bis: a.bis ?? "",
      produktionen: [...new Set(a.produktionen ?? [])].filter((id) => prodIds.has(id)),
      raeume: [...new Set(a.raeume ?? [])].filter((id) => raumIds.has(id)),
    };
    if (!fehler.von && !fehler.bis) {
      basis = planImAusschnitt(daten, ausschnitt).map(kopie);
      termine = grundlage === "plan" ? basis.map(ohneSerie) : [];
    }
  }
  return {
    fehler,
    wert: Object.keys(fehler).length
      ? null
      : { id: f.id, name, ausschnitt, grundlage, angelegt_am: jetzt, status: "offen", archiviert: false, basis, termine },
  };
}

export function versionSetzen(daten, v) {
  if (!v?.id) throw new Error("Version ohne Kennung.");
  const alt = daten.versionen ?? [];
  const versionen = alt.some((x) => x.id === v.id) ? alt.map((x) => (x.id === v.id ? v : x)) : [...alt, v];
  return { ...daten, versionen };
}

/** Nur Name und Archiv – der Ausschnitt bleibt, wie er beim Anlegen war. */
export function versionAendern(daten, id, { name, archiviert }) {
  const v = versionFinden(daten, id);
  if (!v) throw new Error("Diese Version gibt es nicht (mehr).");
  const n = name === undefined ? v.name : text(name, 80);
  if (!n) throw new Error("Bitte einen Namen eintragen.");
  return versionSetzen(daten, { ...v, name: n, archiviert: archiviert === undefined ? v.archiviert : !!archiviert });
}

// ---- Sicht zum Bearbeiten ------------------------------------------------------------

/** Kennungen des Plans, die die Version „übernommen“ hat (Ausschnitt beim Anlegen). */
const basisIds = (v) => new Set((v.basis ?? []).map((t) => t.id));

/**
 * Daten, wie sie mit dieser Version aussähen: Plan-Termine außerhalb des
 * Ausschnitts + Termine der Version. Berichte sind leer – sie gehören zu
 * echten Terminen des Plans, nicht zu Gedankenspielen.
 */
export function sicht(daten, id) {
  const v = versionFinden(daten, id);
  if (!v) throw new Error("Diese Version gibt es nicht (mehr).");
  const raus = basisIds(v);
  const eigene = new Set(v.termine.map((t) => t.id));
  const rest = (daten.termine ?? []).filter((t) => !raus.has(t.id) && !eigene.has(t.id));
  return { ...daten, termine: [...rest, ...kopie(v.termine)], berichte: [] };
}

/**
 * Ergebnis einer Änderung an der Sicht -> Daten. Zurück kommen nur Termine,
 * die schon zur Version gehörten oder neu sind; alles andere bleibt, wie es
 * im gültigen Plan war.
 */
export function uebernehmen(daten, id, ergebnis) {
  const v = versionFinden(daten, id);
  if (!v) throw new Error("Diese Version gibt es nicht (mehr).");
  const eigene = new Set(v.termine.map((t) => t.id));
  const raus = basisIds(v);
  const plan = new Set((daten.termine ?? []).filter((t) => !raus.has(t.id)).map((t) => t.id));
  const termine = (ergebnis.termine ?? []).filter((t) => eigene.has(t.id) || !plan.has(t.id)).map(ohneSerie);
  return versionSetzen(daten, { ...v, termine });
}

/** Eine Änderung (d -> d) auf die Sicht anwenden und zurückholen. */
export const inVersion = (id, fn) => (daten) => uebernehmen(daten, id, fn(sicht(daten, id)));

// ---- Zahlen für den Kopf -------------------------------------------------------------

/**
 * Warnungen, Probentage und Vorstellungen einer Termin-Auswahl (ohne
 * abgesagte, Entwürfe zählen mit – es geht um Gedankenspiele).
 * Bewusst NUR Mengen: Honorare oder Beträge gehören nicht hierher.
 */
export function zahlen(sichtDaten, termine) {
  const aktiv = termine.filter((t) => t.status !== "abgesagt");
  const ids = termine.map((t) => t.id);
  const warnungen = k.zuTerminen(k.offene(k.konflikte(sichtDaten)), ids);
  return {
    warnungen: warnungen.length,
    probentage: new Set(aktiv.filter((t) => t.art === "probe").map((t) => t.datum)).size,
    vorstellungen: aktiv.filter((t) => t.art === "vorstellung").length,
    termine: termine.length,
  };
}

/** Zahlen einer Version (gegen den Rest des Plans geprüft). */
export function versionZahlen(daten, id) {
  const s = sicht(daten, id);
  return zahlen(s, versionFinden(daten, id).termine);
}

/** Dieselben Zahlen für den gültigen Plan im selben Ausschnitt (zum Vergleich). */
export function planZahlen(daten, a) {
  return zahlen(daten, planImAusschnitt(daten, a));
}

/** Warnungen der Version (gegen den Rest des Plans), nur zum Lesen. */
export function versionWarnungen(daten, id) {
  const v = versionFinden(daten, id);
  return k.zuTerminen(k.konflikte(sicht(daten, id)), v.termine.map((t) => t.id));
}

// Löschschutz: siehe versionStellen in bestand.js (Termine der Versionen
// zählen dort mit, damit nichts gelöscht wird, das beim Festlegen wieder
// im Plan stünde).
