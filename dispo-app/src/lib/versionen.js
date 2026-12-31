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
import * as tm from "./termine.js";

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

// ---- Vergleichen und Hin-und-her (D2f-2) ------------------------------------------
// Eine SEITE des Vergleichs ist der gültige Plan ("plan") oder eine Version
// (ihre Kennung). Der gültige Plan ist im Vergleich nur zum Lesen: Termine
// lassen sich von dort in eine Version KOPIEREN, aber nie verschieben –
// sonst änderte sich der Plan schon vor dem Festlegen.

/**
 * Eine Seite -> {wahl, name, version, termine, sicht, zahlen}.
 * Beim Plan: die Plan-Termine im Ausschnitt der Version auf der anderen
 * Seite (gibt es keine, ist die Seite leer).
 */
export function seite(daten, wahl, ausschnitt = null) {
  if (wahl === "plan") {
    const termine = ausschnitt ? planImAusschnitt(daten, ausschnitt) : [];
    return { wahl, name: "Gültiger Plan", version: null, termine, sicht: daten, zahlen: zahlen(daten, termine) };
  }
  const v = versionFinden(daten, wahl);
  if (!v) return null;
  const s = sicht(daten, v.id);
  return { wahl, name: v.name, version: v, termine: v.termine, sicht: s, zahlen: zahlen(s, v.termine) };
}

const LAGE = ["datum", "von", "bis", "raum_id"];
const inhalt = (t) => JSON.stringify({ ...t, serie: null, ...Object.fromEntries(LAGE.map((f) => [f, null])) });

/**
 * Was hat die rechte Seite gegenüber der linken? Verglichen wird über die
 * Kennung (Kopien behalten sie, siehe oben).
 * -> { marken: Map(id -> {art: "neu"|"verschoben"|"geaendert", vorher}),
 *      entfernt: [Termine nur links], zaehler: {neu, verschoben, geaendert, entfernt} }
 * "verschoben" = Tag, Zeit oder Raum anders (auch wenn sonst etwas anders ist);
 * "geaendert" = nur anderes (Titel, Status, Beteiligte …).
 */
export function vergleich(links, rechts) {
  const l = new Map(links.map((t) => [t.id, t]));
  const r = new Set(rechts.map((t) => t.id));
  const marken = new Map();
  for (const t of rechts) {
    const alt = l.get(t.id);
    if (!alt) marken.set(t.id, { art: "neu", vorher: null });
    else if (LAGE.some((f) => (alt[f] ?? null) !== (t[f] ?? null))) marken.set(t.id, { art: "verschoben", vorher: alt });
    else if (inhalt(alt) !== inhalt(t)) marken.set(t.id, { art: "geaendert", vorher: alt });
  }
  const entfernt = links.filter((t) => !r.has(t.id));
  const zaehler = { neu: 0, verschoben: 0, geaendert: 0, entfernt: entfernt.length };
  for (const m of marken.values()) zaehler[m.art]++;
  return { marken, entfernt, zaehler };
}

/** „verschoben von Fr 12.02. 19:30“ – nur, was sich an der Lage geändert hat. */
export function vorherText(daten, alt, neu) {
  const teile = [];
  if (alt.datum !== neu.datum) teile.push(datumDeutsch(alt.datum).slice(0, 6));
  if (alt.von !== neu.von || alt.bis !== neu.bis) teile.push(`${alt.von}–${alt.bis}`);
  if ((alt.raum_id ?? null) !== (neu.raum_id ?? null)) {
    let raum = "ohne Raum";
    for (const s of daten.spielstaetten ?? []) {
      const x = (s.raeume ?? []).find((r) => r.id === alt.raum_id);
      if (x) raum = x.name;
    }
    teile.push(raum);
  }
  return teile.length ? `vorher ${teile.join(", ")}` : "";
}

/**
 * Welche Kennung bekommt ein Termin, der in die Version `ziel` kommt?
 * - Hat die Version schon einen Termin mit dieser Kennung: eine neue
 *   (es ist dann ein ZUSÄTZLICHER Termin) – außer beim Ersetzen.
 * - Gehört die Kennung zum Plan AUSSERHALB des Ausschnitts der Version:
 *   eine neue (sonst gäbe es sie in der Sicht doppelt).
 * - Sonst bleibt sie: So wird ein in der Version entfernter Plan-Termin beim
 *   Zurückkopieren wieder „derselbe“ Termin.
 */
function zielId(daten, ziel, id, ersetzen, neueId) {
  if (ziel.termine.some((t) => t.id === id)) return ersetzen ? id : neueId();
  const imPlan = (daten.termine ?? []).some((t) => t.id === id);
  if (imPlan && !basisIds(ziel).has(id)) return neueId();
  return id;
}

/** Gibt es diese Kennung in der Version schon? (Für das Menü: „ersetzen“ anbieten.) */
export const hatTermin = (daten, versionId, terminId) => !!versionFinden(daten, versionId)?.termine.some((t) => t.id === terminId);

/**
 * Termin von einer Seite in eine Version bringen.
 * { von: "plan" | versionId, nach: versionId, terminId,
 *   verschieben: false, ersetzen: false }
 * Verschieben geht nur aus einer Version (der Plan bleibt unberührt).
 * Verschieben ERSETZT im Ziel einen Termin mit derselben Kennung – es ist ja
 * „derselbe“ Termin; eine Doppelung entsteht nur beim ausdrücklichen
 * „zusätzlich kopieren“.
 */
export function uebertragen(daten, { von, nach, terminId, verschieben = false, ersetzen = false }, neueId) {
  if (von === nach) throw new Error("Quelle und Ziel sind dieselbe Version.");
  const ziel = versionFinden(daten, nach);
  if (!ziel) throw new Error("Diese Version gibt es nicht (mehr).");
  if (ziel.archiviert) throw new Error("Die Ziel-Version ist archiviert.");
  if (verschieben && von === "plan") throw new Error("Aus dem gültigen Plan lässt sich nur kopieren – er ändert sich erst beim Festlegen.");
  const quelle = von === "plan" ? null : versionFinden(daten, von);
  if (von !== "plan" && !quelle) throw new Error("Diese Version gibt es nicht (mehr).");
  if (verschieben && quelle.archiviert) throw new Error("Aus einer archivierten Version lässt sich nur kopieren.");
  const t = (quelle ? quelle.termine : daten.termine ?? []).find((x) => x.id === terminId);
  if (!t) throw new Error("Diesen Termin gibt es nicht (mehr).");
  const id = zielId(daten, ziel, t.id, ersetzen || verschieben, neueId);
  const neu = { ...kopie(t), id, serie: null };
  const termine = ziel.termine.some((x) => x.id === id) ? ziel.termine.map((x) => (x.id === id ? neu : x)) : [...ziel.termine, neu];
  let d = versionSetzen(daten, { ...ziel, termine });
  if (verschieben) d = versionSetzen(d, { ...quelle, termine: quelle.termine.filter((x) => x.id !== terminId) });
  return d;
}

// ---- Festlegen (D2f-3) -------------------------------------------------------------
// Eine Version wird zum gültigen Plan – aber nur im Ausschnitt und nur für
// das, was die VERSION geändert hat. Dafür vergleichen wir je Kennung drei
// Stände: basis (Plan beim Anlegen), Plan jetzt, Version.
//
//   Version ≠ basis, Plan = basis  -> Version übernehmen (ändern/neu/löschen)
//   Version ≠ basis, Plan ≠ basis  -> KONFLIKT: Beide haben geändert -> fragen
//   Version = basis                -> nichts tun (auch wenn der Plan inzwischen
//                                     geändert wurde – das bleibt)
//   Plan-Termine, die erst nach dem Anlegen dazukamen, bleiben unberührt.
//
// Der gültige Plan im Ausschnitt bleibt als eigene Version „Stand vor dem
// Festlegen am …“ erhalten – legt man sie fest, ist der alte Stand zurück. Die festgelegte Version wird
// archiviert (status "festgelegt"). Der Status eines Termins (Entwurf/fest)
// kommt so, wie er in der Version steht.

/** Gleicher Inhalt? (Reihenfolge der Felder, leere Felder und Serie zählen nicht.) */
function kanonisch(x) {
  if (Array.isArray(x)) return x.map(kanonisch);
  if (x && typeof x === "object") {
    const o = {};
    for (const key of Object.keys(x).sort()) if (key !== "serie" && x[key] !== undefined && x[key] !== null) o[key] = kanonisch(x[key]);
    return o;
  }
  return x;
}
export const gleich = (a, b) => JSON.stringify(kanonisch(a)) === JSON.stringify(kanonisch(b));

/**
 * Was passiert beim Festlegen? -> {
 *   schritte: [{ id, art: "neu"|"aendern"|"loeschen", alt, neu, konflikt: null|"geaendert"|"geloescht",
 *               lage: bool (Tag/Zeit/Raum anders), bericht: bool, probeplan: bool }],
 *   spaeter: Zahl der Plan-Termine im Ausschnitt, die erst nach dem Anlegen kamen,
 *   personen: [Person] (bei alt ODER neu beteiligt) }
 * Bei konflikt "geloescht": Der Plan hat den Termin inzwischen gelöscht; „Version“
 * heißt dann: wieder anlegen.
 */
export function festlegenPlan(daten, id) {
  const v = versionFinden(daten, id);
  if (!v) throw new Error("Diese Version gibt es nicht (mehr).");
  const plan = new Map((daten.termine ?? []).map((t) => [t.id, t]));
  const basis = new Map((v.basis ?? []).map((t) => [t.id, t]));
  const inVersion = new Set(v.termine.map((t) => t.id));
  const lageAnders = (a, b) => !a || !b || LAGE.some((f) => (a[f] ?? null) !== (b[f] ?? null));
  const schritte = [];
  for (const t of v.termine) {
    const b = basis.get(t.id);
    const p = plan.get(t.id);
    if (!b) {
      // In der Version neu (oder aus einem Plan-Termin außerhalb kopiert – dann mit neuer Kennung).
      if (!p) schritte.push({ id: t.id, art: "neu", alt: null, neu: t, konflikt: null, lage: true, bericht: false });
      // Steht schon im Plan (z. B. eine andere Version mit demselben neuen
      // Termin wurde zuerst festgelegt): Es gibt keinen gemeinsamen Stand –
      // darum fragen, statt still etwas zu verlieren.
      else if (!gleich(p, t)) schritte.push({ id: t.id, art: "aendern", alt: p, neu: t, konflikt: "geaendert", lage: lageAnders(p, t), bericht: false });
      continue;
    }
    if (gleich(t, b)) continue; // Version hat nichts geändert
    if (!p) schritte.push({ id: t.id, art: "neu", alt: b, neu: t, konflikt: "geloescht", lage: true, bericht: false });
    else if (gleich(p, t)) continue; // steht schon so im Plan
    else schritte.push({ id: t.id, art: "aendern", alt: p, neu: t, konflikt: gleich(p, b) ? null : "geaendert", lage: lageAnders(p, t), bericht: false });
  }
  for (const b of v.basis ?? []) {
    if (inVersion.has(b.id)) continue;
    const p = plan.get(b.id);
    if (!p) continue; // im Plan schon weg
    schritte.push({ id: b.id, art: "loeschen", alt: p, neu: null, konflikt: gleich(p, b) ? null : "geaendert", lage: true, bericht: (daten.berichte ?? []).some((x) => x.termin_id === b.id), probeplan: tm.hatProbeplan(daten, b.id) });
  }
  schritte.sort((a, c) => (a.neu ?? a.alt).datum.localeCompare((c.neu ?? c.alt).datum) || (a.neu ?? a.alt).von.localeCompare((c.neu ?? c.alt).von));
  const spaeter = planImAusschnitt(daten, v.ausschnitt).filter((t) => !basis.has(t.id) && !inVersion.has(t.id)).length;
  const ids = new Set();
  for (const s of schritte) {
    for (const t of [s.alt, s.neu]) if (t) for (const p of tm.beteiligteAufloesen(daten, t.beteiligte).personen) ids.add(p.id);
  }
  const personen = (daten.personen ?? []).filter((p) => ids.has(p.id)).sort((a, c) => a.rufname.localeCompare(c.rufname, "de"));
  return { schritte, spaeter, personen };
}

/** Zähler für den Satz „5 Termine ändern sich (1 entfernt, 1 neu, 3 verschoben)“. */
export function festlegenZaehler(schritte) {
  const z = { neu: 0, verschoben: 0, geaendert: 0, entfernt: 0 };
  for (const s of schritte) {
    if (s.art === "neu") z.neu++;
    else if (s.art === "loeschen") z.entfernt++;
    else if (s.lage) z.verschoben++;
    else z.geaendert++;
  }
  return z;
}

/**
 * Festlegen. entscheidungen: {terminId: "version" | "plan"} – nötig für jeden
 * Schritt mit Konflikt. -> neue Daten.
 * jetzt = Zeitstempel (ISO), heute = "JJJJ-MM-TT" (für den Namen der Sicherung).
 */
/**
 * Name der Sicherung beim Festlegen (Praxistest N12: „… (2)“ war verwirrend):
 * „Stand vor „B: später“ (29.11.2026)“; legt man eine Sicherung fest, heißt
 * die neue „Stand vor dem Zurückholen (29.11.2026)“.
 */
export function sicherungsName(daten, version, heute) {
  const basis = version.sicherung ? `Stand vor dem Zurückholen (${datumDeutsch(heute)})` : `Stand vor „${version.name}“ (${datumDeutsch(heute)})`;
  const namen = new Set((daten.versionen ?? []).map((x) => x.name.toLowerCase()));
  let name = basis;
  for (let i = 2; namen.has(name.toLowerCase()); i++) name = `${basis}, ${i}. Mal`;
  return name;
}

export function festlegen(daten, id, entscheidungen, { jetzt, heute, neueId }) {
  const v = versionFinden(daten, id);
  if (!v) throw new Error("Diese Version gibt es nicht (mehr).");
  if (v.archiviert) throw new Error("Diese Version ist archiviert und lässt sich nicht festlegen.");
  const { schritte } = festlegenPlan(daten, id);
  const offen = schritte.filter((s) => s.konflikt && !["version", "plan"].includes(entscheidungen?.[s.id]));
  if (offen.length) throw new Error(`Bitte bei ${offen.length === 1 ? "1 Termin" : `${offen.length} Terminen`} wählen, was gelten soll.`);

  // 1. Der gültige Plan im Ausschnitt, wie er JETZT ist (für die Sicherung).
  const vorher = planImAusschnitt(daten, v.ausschnitt).map(kopie);
  let d = daten;

  // 2. Änderungen – mit den gewohnten Funktionen (Löschen räumt Serien-
  //    Ausnahmen und Berichte mit auf).
  for (const s of schritte) {
    if (s.konflikt && entscheidungen[s.id] === "plan") continue;
    if (s.art === "loeschen") {
      d = tm.terminLoeschen(d, s.id);
    } else {
      const alt = (d.termine ?? []).find((x) => x.id === s.id);
      // Serie: Gehörte der Termin im Plan zu einer Serie, bleibt er dabei
      // (die Abweichung zeigt „eigens geändert“, wie beim Ändern eines Tages).
      d = tm.terminSetzen(d, { ...kopie(s.neu), serie: alt?.serie ?? null });
    }
  }

  // 3. Sicherung „Stand vor dem Festlegen am …“: Ihre Termine sind der alte
  //    Stand; ihr Ausgangsstand (basis) ist der Plan NACH dem Festlegen – auch
  //    mit Terminen, die aus dem Ausschnitt hinaus verschoben wurden. So macht
  //    das Festlegen der Sicherung die Änderungen wieder rückgängig.
  const zurueck = new Set([...vorher.map((x) => x.id), ...schritte.map((s) => s.id), ...planImAusschnitt(d, v.ausschnitt).map((x) => x.id)]);
  d = versionSetzen(d, {
    id: neueId(),
    name: sicherungsName(d, v, heute),
    sicherung: true,
    ausschnitt: kopie(v.ausschnitt),
    grundlage: "plan",
    angelegt_am: jetzt,
    status: "offen",
    archiviert: false,
    basis: (d.termine ?? []).filter((x) => zurueck.has(x.id)).map(kopie),
    termine: vorher.map(ohneSerie),
  });

  // 4. Die Version gilt jetzt – archiviert, nur noch zum Nachsehen.
  d = versionSetzen(d, { ...versionFinden(d, id), status: "festgelegt", festgelegt_am: jetzt, archiviert: true });
  return d;
}
