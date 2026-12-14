// Bestand von Dispo 3000 (Etappe D1a): Zeiträume, Personen, Spielstätten mit
// Räumen, Produktionen mit Besetzung. Reine Logik ohne Fenster und Tresor,
// darum mit `npm test` prüfbar.
//
// Grundregeln:
// - Jeder Eintrag hat eine feste, zufällige Kennung (id). Andere Einträge
//   verweisen nur über diese Kennung, nie über eine Kopie. WARUM: Ändert sich
//   z. B. die Besetzung, ziehen später alle Termine automatisch mit.
// - Nichts wird still gelöscht, auf das noch etwas verweist. Dann gibt es nur
//   "Archivieren" (ausblenden, jederzeit zurückholbar).
// - Alle Funktionen geben NEUE Daten zurück und ändern die alten nicht. So
//   wird erst gespeichert und dann angezeigt (siehe aendern() in App.svelte).
// - Datenstufen (Konzept „Datenebenen“): Rufname ist Stufe 3 (später im
//   Web-Link sichtbar), Kontakt Stufe 2 (später nur team-verschlüsselt).
//   Darum steht der Kontakt in einem eigenen Unterobjekt.
// - Barrierefreiheit (D2a, publikum.js): Spielstätte, Räume (Rollstuhl- und
//   Begleitplätze) und Inhaltshinweise der Produktion – alles öffentlich.
import * as pub from "./publikum.js";
import { verknuepfungPruefen } from "./antragEingang.js";
// Ticketlink (D2b): nur gewöhnliche Web-Adressen – dieselbe Prüfung wie in
// Antrag 3000 (geteilt), weil der Link später in einer Webseite steht.
import { sichereWebUrl } from "../../../src/lib/sicherheit.js";

/** Neue zufällige Kennung (16 Zeichen, a–z0–9). */
export function neueId() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(b, (x) => "abcdefghijklmnopqrstuvwxyz0123456789"[x % 36]).join("");
}

export const ZEITRAUM_ARTEN = [
  { wert: "saison", text: "Saison / Spielzeit" },
  { wert: "projekt", text: "Projekt" },
];

export const ABTEILUNGEN = [
  "Ensemble",
  "Musik",
  "Regie",
  "Dramaturgie",
  "Ausstattung & Kostüm",
  "Technik",
  "Produktion & Leitung",
  "Kasse & Einlass",
];

// ---- Besetzung: Rollen (auf der Bühne) und Aufgaben (Team) ----------------
// Getrennt, weil „Medea“ und „Licht“ nichts miteinander zu tun haben
// (Praxistest, Paket 4). Beide dürfen in Gruppen stehen.
export const BESETZUNG_ARTEN = [
  { k: "rolle", text: "Rollen", eins: "Rolle", person: "gespielt von", beispiel: "z. B. Medea" },
  { k: "aufgabe", text: "Aufgaben", eins: "Aufgabe", person: "übernommen von", beispiel: "z. B. Regie, Licht, Ton" },
];
// Abteilungen, die auf der Bühne stehen.
const BUEHNE = ["Ensemble", "Musik"];

/**
 * Rolle oder Aufgabe? Ältere Daten kennen das Feld noch nicht – dann raten
 * wir aus der Person: steht sie nur in Abteilungen hinter der Bühne
 * (z. B. Technik), ist es eine Aufgabe, sonst eine Rolle.
 */
export function besetzungArt(z, personen = []) {
  if (z?.art === "rolle" || z?.art === "aufgabe") return z.art;
  const abt = personen.find((p) => p.id === z?.person_id)?.abteilungen ?? [];
  return abt.length && !abt.some((a) => BUEHNE.includes(a)) ? "aufgabe" : "rolle";
}

/**
 * Personen-Auswahl nach Abteilung gegliedert. Für Rollen stehen Ensemble und
 * Musik vorn, für Aufgaben die Abteilungen hinter der Bühne (Ensemble und
 * Musik zuletzt). Wer in mehreren Abteilungen ist, steht in jeder.
 * Archivierte nur, wenn schon eingetragen (`aktuell`). -> [{ abteilung, personen }]
 */
export function personenNachAbteilung(personen, art, aktuell = null) {
  const da = sichtbar(personen.filter((p) => !p.archiviert || p.id === aktuell), true, "rufname");
  const hinten = ABTEILUNGEN.filter((a) => !BUEHNE.includes(a));
  const reihe = art === "aufgabe" ? [...hinten, ...BUEHNE] : [...BUEHNE, ...hinten];
  const gruppen = reihe.map((abteilung) => ({ abteilung, personen: da.filter((p) => (p.abteilungen ?? []).includes(abteilung)) }));
  gruppen.push({ abteilung: "Ohne Abteilung", personen: da.filter((p) => !(p.abteilungen ?? []).some((a) => ABTEILUNGEN.includes(a))) });
  return gruppen.filter((g) => g.personen.length);
}

// ---- kleine Helfer ------------------------------------------------------

/** Text bereinigen: Leerraum zusammenfassen, Länge begrenzen. */
export const text = (v, max = 120) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** Mehrzeiliger Text (Adresse, Hinweis): Zeilen behalten, sonst wie text(). */
export const mehrzeilig = (v, max = 400) =>
  String(v ?? "")
    .split(/\r?\n/)
    .map((z) => z.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n")
    .slice(0, max);

/** Kalendertag als "JJJJ-MM-TT" – und den Tag muss es wirklich geben. */
export function datumGueltig(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Ganze Zahl aus einem Feld: "" -> null, ungültig -> NaN. */
function ganzzahl(v, min, max) {
  if (v === "" || v === null || v === undefined) return null;
  const n = Number(String(v).trim());
  return Number.isInteger(n) && n >= min && n <= max ? n : NaN;
}

// ---- Prüfen: Formular-Felder -> {fehler, wert} -----------------------------
// fehler ist ein Objekt {feld: "Satz für Menschen"}; leer = alles gut.

export function zeitraumPruefen(f) {
  const fehler = {};
  const wert = {
    id: f.id,
    name: text(f.name),
    art: ZEITRAUM_ARTEN.some((a) => a.wert === f.art) ? f.art : "saison",
    von: f.von ?? "",
    bis: f.bis ?? "",
    archiviert: !!f.archiviert,
  };
  // Verknüpfung mit einem Projekt aus Antrag 3000 (D5-5, Stufe 1). WARUM
  // hier: Diese Prüfung baut den Zeitraum neu – ohne diese Zeile wäre die
  // Verknüpfung nach dem nächsten Speichern still weg.
  const antrag = verknuepfungPruefen(f.antrag);
  if (antrag) wert.antrag = antrag;
  if (!wert.name) fehler.name = "Bitte gib dem Zeitraum einen Namen, z. B. „Spielzeit 2026/27“.";
  if (!datumGueltig(wert.von)) fehler.von = "Bitte ein Anfangsdatum wählen.";
  if (!datumGueltig(wert.bis)) fehler.bis = "Bitte ein Enddatum wählen.";
  if (!fehler.von && !fehler.bis && wert.bis < wert.von) fehler.bis = "Das Ende liegt vor dem Anfang.";
  return { fehler, wert };
}

// Sperrtermine: wann eine Person NICHT kann (Urlaub, anderes Engagement …).
// - ganztägig: ganze Tage vom ersten bis zum letzten Tag;
// - sonst: ab Uhrzeit am ersten Tag bis Uhrzeit am letzten Tag (am Stück).
// Der Grund ist ein Abwesenheitsgrund: nur für Planende. Laut Konzept
// Datenstufe 2 – später höchstens verschlüsselt im Team, nie lesbar auf
// einem Server; Mitwirkende sehen nur „nicht verfügbar“.
// Aus einer Verfügbarkeits-Anfrage übernommene Sperren (W4b-2) tragen
// zusätzlich quelle = "anfrage:<Kennung>" und weich (true = „vielleicht“:
// nur eine weiche Warnung). WARUM hier mitnehmen: Diese Prüfung baut jede
// Sperre neu – ohne die beiden Felder würde beim nächsten Speichern der
// Person aus „vielleicht“ still ein hartes „kann nicht“.
const zeitOk = (s) => typeof s === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
export const QUELLE_ANFRAGE = "anfrage:";
/** was: Zeilenname in Fehlertexten („Sperrtermin“ bei Personen, „Sperre“ bei Räumen). */
export function sperrenPruefen(liste, fehler, was = "Sperrtermin") {
  return (Array.isArray(liste) ? liste : []).map((s, i) => {
    const ganztags = s?.ganztags !== false;
    const quelle = typeof s?.quelle === "string" && s.quelle.startsWith(QUELLE_ANFRAGE) ? s.quelle.slice(0, 80) : "";
    const w = {
      id: s?.id || neueId(),
      von_datum: s?.von_datum ?? "",
      bis_datum: s?.bis_datum || s?.von_datum || "",
      ganztags,
      von: ganztags ? "" : (s?.von ?? ""),
      bis: ganztags ? "" : (s?.bis ?? ""),
      grund: text(s?.grund, 120),
      // Nur bei übernommenen Sperren – eigene Sperren bleiben wie bisher.
      ...(quelle ? { quelle, weich: s.weich === true } : {}),
    };
    const nr = `${was} ${i + 1}`;
    if (!datumGueltig(w.von_datum)) fehler[`sperre-${i}`] = `${nr}: Bitte den ersten Tag wählen.`;
    else if (!datumGueltig(w.bis_datum) || w.bis_datum < w.von_datum) fehler[`sperre-${i}`] = `${nr}: Der letzte Tag liegt vor dem ersten.`;
    else if (!ganztags && (!zeitOk(w.von) || !zeitOk(w.bis))) fehler[`sperre-${i}`] = `${nr}: Bitte beide Uhrzeiten eingeben – oder „ganztägig“ wählen.`;
    else if (!ganztags && w.von_datum === w.bis_datum && w.bis <= w.von) fehler[`sperre-${i}`] = `${nr}: Das Ende liegt vor dem Beginn.`;
    return w;
  });
}

export function personPruefen(f) {
  const fehler = {};
  const wert = {
    id: f.id,
    rufname: text(f.rufname, 40),
    name: text(f.name),
    abteilungen: ABTEILUNGEN.filter((a) => (f.abteilungen ?? []).includes(a)),
    kontakt: { email: text(f.kontakt?.email), telefon: text(f.kontakt?.telefon, 40) },
    sperrtermine: sperrenPruefen(f.sperrtermine, fehler),
    archiviert: !!f.archiviert,
  };
  if (!wert.rufname) fehler.rufname = "Bitte einen Rufnamen eingeben – so erscheint die Person im Plan.";
  if (wert.kontakt.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(wert.kontakt.email))
    fehler.email = "Diese E-Mail-Adresse sieht nicht vollständig aus.";
  return { fehler, wert };
}

/**
 * „Vor Ort“ (D2d): was man braucht, wenn man dort gastiert – Ansprechperson
 * der Spielstätte, Technik, Laden und Parken. Nur für Planende (anders als
 * die Ansprechperson für Barrierefreiheit, die öffentlich ist).
 */
export const leerVorOrt = () => ({ name: "", telefon: "", email: "", technik: "", laden: "" });

// ---- Raum-Arten (RL1, 13.12.2026) ----
// Jeder Raum gehört zu einer Spielstätte; die Art sagt, wofür er da ist.
// WARUM am Raum und nicht am Haus: Ein Theater hat oft alles unter einem
// Dach – Bühne, Probebühne und Sitzungszimmer.
export const RAUM_ARTEN = [
  { k: "buehne", text: "Bühne oder Saal", mehrzahl: "Bühnen und Säle" },
  { k: "probe", text: "Proberaum", mehrzahl: "Proberäume" },
  { k: "besprechung", text: "Besprechungsraum", mehrzahl: "Besprechungsräume" },
];

/**
 * Die Art eines Raums. Räume aus älteren Daten haben noch keine: Dann gilt
 * ein Vorschlag nach dem Namen, bis jemand den Raum speichert.
 * WARUM nicht beim Öffnen fest eintragen: Dann sähe es für den Team-Abgleich
 * aus, als hätte dieser Computer jeden Raum geändert – und eine Wahl, die
 * jemand anderes im Team getroffen hat, käme als Konflikt zurück.
 */
export function raumArt(r) {
  if (RAUM_ARTEN.some((a) => a.k === r?.art)) return r.art;
  if (r?.rollstuhl || r?.begleitung) return "buehne"; // Plätze fürs Publikum
  const name = String(r?.name ?? "");
  if (/prob/i.test(name)) return "probe";
  if (/besprech|sitzung|konferenz|büro/i.test(name)) return "besprechung";
  return "buehne";
}

/**
 * Ein Probe- oder Besprechungsraum an einem eigenen Ort: gespeichert als
 * Spielstätte mit genau diesem einen Raum, beide mit demselben Namen. So
 * braucht es für Adresse, Termine und Handy-Seite keinen zweiten Weg.
 * Stehen dort schon Anfahrt, Ansprechperson oder „Vor Ort“, gilt der Ort als
 * Haus: Das kurze Raum-Fenster hat dafür keine Felder, die Angaben wären
 * sonst nicht mehr zu erreichen.
 */
export const istEigenerOrt = (s) =>
  s?.raeume?.length === 1 && s.raeume[0].name === s.name && raumArt(s.raeume[0]) !== "buehne" && !hatInhalt(s.barrierefrei) && !hatInhalt(s.vor_ort);
const hatInhalt = (o) => (Array.isArray(o) ? o.length > 0 : o && typeof o === "object" ? Object.values(o).some(hatInhalt) : !!o);

export function spielstaettePruefen(f) {
  const fehler = {};
  const raeume = (f.raeume ?? []).map((r) => ({
    id: r.id,
    name: text(r.name),
    art: raumArt(r),
    // „Buchbar“ (Raumbuchung) hat hier noch kein Feld zum Anklicken, kann aber
    // vom Team kommen. WARUM erhalten: Sonst löschte jedes Speichern des Hauses
    // das Häkchen für alle. Fehlt es, bleibt es weg (siehe paketVersion).
    ...(Object.hasOwn(r, "buchbar") ? { buchbar: r.buchbar === true } : {}),
    kapazitaet: ganzzahl(r.kapazitaet, 0, 100000),
    rollstuhl: ganzzahl(r.rollstuhl, 0, 10000),
    begleitung: ganzzahl(r.begleitung, 0, 10000),
    merkmale: pub.raumMerkmale(r.merkmale),
    archiviert: !!r.archiviert,
  }));
  const bf = pub.spielstaetteBf(f.barrierefrei);
  Object.assign(fehler, bf.fehler);
  const v = f.vor_ort ?? {};
  const vor_ort = { name: text(v.name, 80), telefon: text(v.telefon, 40), email: text(v.email), technik: mehrzeilig(v.technik, 2000), laden: mehrzeilig(v.laden, 1000) };
  const wert = { id: f.id, name: text(f.name), adresse: mehrzeilig(f.adresse), raeume, barrierefrei: bf.wert, vor_ort, archiviert: !!f.archiviert };
  if (!wert.name) fehler.name = "Bitte gib der Spielstätte einen Namen.";
  if (vor_ort.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(vor_ort.email)) fehler["vo-email"] = "Die Mailadresse sieht unvollständig aus.";
  raeume.forEach((r, i) => {
    if (!r.name) fehler[`raum-${i}`] = `Raum ${i + 1}: Bitte einen Namen eingeben (oder den Raum entfernen).`;
    else if (Number.isNaN(r.kapazitaet)) fehler[`raum-${i}`] = `Raum „${r.name}“: Die Plätze bitte als ganze Zahl angeben.`;
    else if (pub.raumPlaetzeFehler(r, i)) fehler[`raum-${i}`] = pub.raumPlaetzeFehler(r, i);
  });
  const namen = raeume.map((r) => r.name.toLowerCase()).filter(Boolean);
  if (new Set(namen).size !== namen.length) fehler.raeume = "Zwei Räume heißen gleich – bitte unterscheidbar benennen.";
  return { fehler, wert };
}

/** So viele Szenen darf eine Produktion haben. */
export const MAX_SZENEN = 200;

export function produktionPruefen(f, personen = []) {
  const fehler = {};
  const besetzung = (f.besetzung ?? []).map((b) => ({
    id: b.id,
    art: besetzungArt(b, personen),
    rolle: text(b.rolle),
    person_id: personen.some((p) => p.id === b.person_id) ? b.person_id : null,
  }));
  // Gruppen (z. B. „Szene 3“) zeigen auf Rollen dieser Besetzung, nicht auf
  // Personen – so stimmt die Gruppe auch nach einer Umbesetzung.
  const rollenIds = new Set(besetzung.map((z) => z.id));
  const gruppen = (f.gruppen ?? []).map((g) => ({
    id: g.id,
    name: text(g.name, 60),
    rollen: [...new Set(g.rollen ?? [])].filter((id) => rollenIds.has(id)),
  }));
  // Szenen (Probeplan, Nutzer 11.12.2026): eigene Liste in Stück-Reihenfolge,
  // zeigen wie Gruppen auf Rollen. Seiten frei („12–18“), Dauer in Minuten.
  const szenen = (f.szenen ?? []).map((z) => ({
    id: z.id,
    name: text(z.name, 80),
    seiten: text(z.seiten, 20),
    dauer_min: ganzzahl(z.dauer_min, 1, 600),
    rollen: [...new Set(z.rollen ?? [])].filter((id) => rollenIds.has(id)),
  }));
  const inhalt = pub.inhaltshinweise(f.inhaltshinweise);
  const wert = {
    id: f.id,
    titel: text(f.titel),
    dauer_min: ganzzahl(f.dauer_min, 1, 24 * 60),
    pause_min: ganzzahl(f.pause_min, 0, 240),
    besetzung,
    gruppen,
    szenen,
    inhaltshinweise: inhalt.wert,
    ticketlink: text(f.ticketlink, 300) ? sichereWebUrl(text(f.ticketlink, 300)) ?? "" : "",
    archiviert: !!f.archiviert,
  };
  Object.assign(fehler, inhalt.fehler);
  if (text(f.ticketlink, 300) && !wert.ticketlink) fehler.ticketlink = "Das ist keine gültige Web-Adresse (sie sollte mit https:// beginnen).";
  if (!wert.titel) fehler.titel = "Bitte einen Titel eingeben.";
  if (Number.isNaN(wert.dauer_min)) fehler.dauer_min = "Die Dauer bitte in ganzen Minuten angeben (1 bis 1440).";
  if (Number.isNaN(wert.pause_min)) fehler.pause_min = "Die Pause bitte in ganzen Minuten angeben (0 bis 240).";
  besetzung.forEach((b, i) => {
    const nr = besetzung.slice(0, i + 1).filter((x) => x.art === b.art).length;
    const eins = BESETZUNG_ARTEN.find((a) => a.k === b.art).eins;
    if (!b.rolle && !b.person_id) fehler[`besetzung-${i}`] = `${eins} ${nr} ist leer – ausfüllen oder entfernen.`;
  });
  gruppen.forEach((g, i) => {
    if (!g.name) fehler[`gruppe-${i}`] = `Gruppe ${i + 1}: Bitte einen Namen eingeben, z. B. „Szene 3“ (oder die Gruppe entfernen).`;
  });
  const gNamen = gruppen.map((g) => g.name.toLowerCase()).filter(Boolean);
  if (new Set(gNamen).size !== gNamen.length) fehler.gruppen = "Zwei Gruppen heißen gleich – bitte unterscheidbar benennen.";
  if (szenen.length > MAX_SZENEN) fehler.szenen = `Höchstens ${MAX_SZENEN} Szenen je Produktion.`;
  szenen.forEach((z, i) => {
    if (!z.name) fehler[`szene-${i}`] = `Szene ${i + 1}: Bitte einen Namen eingeben, z. B. „Szene 3 – Am Hafen“ (oder die Szene entfernen).`;
    else if (Number.isNaN(z.dauer_min)) fehler[`szene-${i}`] = `Szene „${z.name}“: Die Dauer bitte in ganzen Minuten angeben (1 bis 600).`;
  });
  const sNamen = szenen.map((z) => z.name.toLowerCase()).filter(Boolean);
  if (new Set(sNamen).size !== sNamen.length) fehler.szenen = "Zwei Szenen heißen gleich – bitte unterscheidbar benennen.";
  return { fehler, wert };
}

// ---- Ändern: geben neue Daten zurück ---------------------------------------

/** Die Listen, die es gibt (Räume hängen an ihrer Spielstätte). */
export const LISTEN = ["zeitraeume", "personen", "spielstaetten", "produktionen"];

function listePruefen(liste) {
  if (!LISTEN.includes(liste)) throw new Error(`Unbekannte Liste: ${liste}`);
}

/**
 * Raumsperren (RL2) ohne Raum entfernen. WARUM sie mitgehen, statt das Löschen
 * zu verhindern: Eine Sperre sagt nur etwas über den Raum selbst – ohne ihn
 * ist sie sinnlos (anders als ein Termin, der dann ohne Ort dastünde).
 */
export function raumsperrenAufraeumen(daten) {
  const raeume = new Set((daten.spielstaetten ?? []).flatMap((s) => (s.raeume ?? []).map((r) => r.id)));
  const alle = daten.raumsperren ?? [];
  return alle.every((s) => raeume.has(s.raum_id)) ? daten : { ...daten, raumsperren: alle.filter((s) => raeume.has(s.raum_id)) };
}

/** Neuen Eintrag hinzufügen oder vorhandenen (gleiche id) ersetzen. */
export function eintragSetzen(daten, liste, eintrag) {
  listePruefen(liste);
  if (!eintrag?.id) throw new Error("Eintrag ohne Kennung.");
  const alt = daten[liste] ?? [];
  if (liste === "spielstaetten") entfernteRaeumePruefen(daten, alt.find((s) => s.id === eintrag.id), eintrag);
  if (liste === "produktionen") entfernteGruppenPruefen(daten, alt.find((p) => p.id === eintrag.id), eintrag);
  if (liste === "produktionen") entfernteSzenenPruefen(daten, alt.find((p) => p.id === eintrag.id), eintrag);
  const neu = alt.some((e) => e.id === eintrag.id) ? alt.map((e) => (e.id === eintrag.id ? eintrag : e)) : [...alt, eintrag];
  const raus = { ...daten, [liste]: neu };
  return liste === "spielstaetten" ? raumsperrenAufraeumen(raus) : raus;
}

/** Aus- oder wieder einblenden. */
export function archivieren(daten, liste, id, archiviert = true) {
  listePruefen(liste);
  if (!(daten[liste] ?? []).some((e) => e.id === id)) throw new Error("Diesen Eintrag gibt es nicht (mehr).");
  return { ...daten, [liste]: daten[liste].map((e) => (e.id === id ? { ...e, archiviert } : e)) };
}

// Termine und Serien liest diese Datei nur roh (termine.js baut auf
// bestand.js auf, nicht umgekehrt). -> "3 Termine (ab 12.01.2027)" und ggf.
// "Vorlage der Terminserie ab 11.01.2027" – die Vorlage zählt mit, weil aus
// ihr beim Ändern der Serie neue Termine entstehen.
function terminStelle(daten, passt) {
  const stellen = [];
  const treffer = (daten.termine ?? []).filter(passt).map((t) => t.datum).sort();
  const n = treffer.length;
  if (n) stellen.push(`${n} ${n === 1 ? "Termin" : "Termine"} (${n === 1 ? "am" : "ab"} ${datumDeutsch(treffer[0])})`);
  for (const s of daten.serien ?? []) {
    if (s.vorlage && passt(s.vorlage)) stellen.push(`Vorlage der Terminserie${s.vorlage.titel ? ` „${s.vorlage.titel}“` : ""} ab ${datumDeutsch(s.muster?.von_datum)}`);
  }
  stellen.push(...versionStellen(daten, passt));
  return stellen;
}

/**
 * Termine in Dispoplan-Versionen (D2f) zählen beim Löschschutz mit: Sonst
 * könnte man etwas löschen, das beim Festlegen wieder im Plan stünde.
 * -> ["Version „B“ (2 Termine)"]
 */
export function versionStellen(daten, passt) {
  const stellen = [];
  for (const v of daten.versionen ?? []) {
    const n = (v.termine ?? []).filter(passt).length;
    if (n) stellen.push(`Version „${v.name}“ (${n} ${n === 1 ? "Termin" : "Termine"})`);
  }
  return stellen;
}
// Gastspiele (D2d), ebenfalls roh gelesen.
function gastspielStelle(daten, passt) {
  const namen = (daten.gastspiele ?? []).filter(passt).map((g) => `„${g.name}“`);
  return namen.length ? [`${namen.length === 1 ? "Gastspiel" : "Gastspiele"} ${namen.join(", ")}`] : [];
}
// Honorar-Vereinbarungen (D2e). Nennt nur, DASS es eine gibt – nie Beträge.
function honorarStelle(daten, passt, name) {
  const namen = (daten.honorare ?? []).filter(passt).map((h) => `„${name(h) ?? "?"}“`);
  return namen.length ? [`Honorar-${namen.length === 1 ? "Vereinbarung" : "Vereinbarungen"} ${namen.join(", ")}`] : [];
}
const beteiligt = (t, pruefe) => (t.beteiligte ?? []).some(pruefe);

/**
 * Wo wird dieser Eintrag noch gebraucht? -> Liste lesbarer Stellen.
 * Leer = darf gelöscht werden.
 */
export function verweise(daten, liste, id) {
  listePruefen(liste);
  const stellen = [];
  if (liste === "personen") {
    for (const p of daten.produktionen ?? []) {
      const rollen = p.besetzung.filter((b) => b.person_id === id).map((b) => b.rolle || "ohne Rolle");
      if (rollen.length) stellen.push(`Besetzung „${p.titel}“ (${rollen.join(", ")})`);
    }
    // Auch als Abendspielleitung (ohne bei den Beteiligten zu stehen) zählt.
    stellen.push(...terminStelle(daten, (t) => t.abendspielleitung_id === id || beteiligt(t, (e) => e.typ === "person" && e.person_id === id)));
    // Proben-Berichte, in denen die Person als fehlend/später steht (D2c).
    const tage = (daten.berichte ?? [])
      .filter((x) => (x.abwesend ?? []).some((a) => a.person_id === id))
      .map((x) => (daten.termine ?? []).find((t) => t.id === x.termin_id)?.datum)
      .filter(Boolean)
      .sort();
    if (tage.length) stellen.push(`${tage.length} ${tage.length === 1 ? "Probenbericht" : "Probenberichte"} (${tage.length === 1 ? "am" : "ab"} ${datumDeutsch(tage[0])})`);
    stellen.push(...honorarStelle(daten, (h) => h.person_id === id, (h) => (daten.produktionen ?? []).find((p) => p.id === h.produktion_id)?.titel));
  }
  if (liste === "produktionen") {
    stellen.push(...terminStelle(daten, (t) => t.produktion_id === id || beteiligt(t, (e) => e.produktion_id === id)));
    stellen.push(...gastspielStelle(daten, (g) => g.produktion_id === id));
    stellen.push(...honorarStelle(daten, (h) => h.produktion_id === id, (h) => (daten.personen ?? []).find((p) => p.id === h.person_id)?.rufname));
  }
  if (liste === "spielstaetten") {
    const s = (daten.spielstaetten ?? []).find((x) => x.id === id);
    const raeume = new Set((s?.raeume ?? []).map((r) => r.id));
    stellen.push(...terminStelle(daten, (t) => raeume.has(t.raum_id)));
    stellen.push(...gastspielStelle(daten, (g) => g.spielstaette_id === id));
  }
  return stellen;
}

/** Verweise auf einen einzelnen Raum: Termine, die dort stattfinden. */
export function raumVerweise(daten, raumId) {
  return terminStelle(daten, (t) => t.raum_id === raumId);
}

/** Verweise auf eine Gruppe einer Produktion (z. B. „Szene 3“). */
export function gruppeVerweise(daten, produktionId, gruppeId) {
  return terminStelle(daten, (t) => beteiligt(t, (e) => e.typ === "gruppe" && e.produktion_id === produktionId && e.gruppe_id === gruppeId));
}

/**
 * Gesperrter Link für Mitwirkende (weblinks.js): Schlüssel weg, Kennung und
 * Datum bleiben als „Grabstein“. Steht hier, weil auch das Löschen einer
 * Person ihre Links sperrt.
 */
export function linkGrabstein(l, heute) {
  // seite_fp bleibt (kein Geheimnis): Berichte, die vor dem Sperren mit
  // diesem Link geschickt wurden, lassen sich so noch öffnen (W5, briefkasten.js).
  // Ebenso briefkasten_id: mit welchem Schlüssel (D3b-5, briefkastenListe.js).
  const grab = { id: l.id, person_id: l.person_id, angelegt_am: l.angelegt_am, gueltig_bis: l.gueltig_bis, gesperrt_am: heute, gemeldet: false };
  for (const feld of ["seite_fp", "briefkasten_id"]) if (l[feld]) grab[feld] = l[feld];
  return grab;
}

const heuteLokal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Löschen – nur, wenn nichts mehr darauf verweist. Sonst Fehler mit Begründung. */
export function loeschen(daten, liste, id, heute = heuteLokal()) {
  const stellen = verweise(daten, liste, id);
  if (stellen.length) {
    throw new Error(`Wird noch gebraucht: ${stellen.join("; ")}. Du kannst den Eintrag stattdessen archivieren.`);
  }
  const neu = { ...daten, [liste]: (daten[liste] ?? []).filter((e) => e.id !== id) };
  // Eine gelöschte Person behält keinen gültigen Link.
  if (liste === "personen" && daten.weblinks?.length) {
    neu.weblinks = daten.weblinks.map((l) => (l.person_id === id && !l.gesperrt_am ? linkGrabstein(l, heute) : l));
  }
  if (liste === "spielstaetten") return raumsperrenAufraeumen(neu);
  return neu;
}

/** Beim Bearbeiten einer Spielstätte dürfen gebrauchte Räume nicht verschwinden. */
function entfernteRaeumePruefen(daten, alt, neu) {
  if (!alt) return;
  for (const r of alt.raeume) {
    if (neu.raeume.some((n) => n.id === r.id)) continue;
    const stellen = raumVerweise(daten, r.id);
    if (stellen.length) throw new Error(`Raum „${r.name}“ wird noch gebraucht: ${stellen.join("; ")}. Bitte archivieren statt entfernen.`);
  }
}

/** Beim Bearbeiten einer Produktion dürfen gebrauchte Gruppen nicht verschwinden. */
function entfernteGruppenPruefen(daten, alt, neu) {
  for (const g of alt?.gruppen ?? []) {
    if ((neu.gruppen ?? []).some((n) => n.id === g.id)) continue;
    const stellen = gruppeVerweise(daten, alt.id, g.id);
    if (stellen.length) throw new Error(`Gruppe „${g.name}“ wird noch gebraucht: ${stellen.join("; ")}. Bitte dort zuerst entfernen.`);
  }
}

/**
 * Wo steht eine Szene in einem Probeplan? -> ["Probeplan am 12.01.2027", …]
 * Probepläne liest diese Datei nur roh (probeplan.js baut auf bestand.js auf).
 */
export function szeneVerweise(daten, produktionId, szeneId) {
  const tage = new Set();
  for (const pp of daten.probeplaene ?? []) {
    const t = (daten.termine ?? []).find((x) => x.id === pp.termin_id);
    if (t?.produktion_id !== produktionId) continue;
    if ((pp.bloecke ?? []).some((b) => (b.szenen ?? []).includes(szeneId))) tage.add(t.datum);
  }
  return [...tage].sort().map((d) => `Probeplan am ${datumDeutsch(d)}`);
}

/** Beim Bearbeiten einer Produktion dürfen Szenen aus Probeplänen nicht verschwinden. */
function entfernteSzenenPruefen(daten, alt, neu) {
  for (const z of alt?.szenen ?? []) {
    if ((neu.szenen ?? []).some((n) => n.id === z.id)) continue;
    const stellen = szeneVerweise(daten, alt.id, z.id);
    if (stellen.length) throw new Error(`Szene „${z.name}“ wird noch gebraucht: ${stellen.join("; ")}. Bitte dort zuerst entfernen.`);
  }
}

// ---- Anzeigen ---------------------------------------------------------------

/** Nach Name sortiert, archivierte nur auf Wunsch. */
export function sichtbar(eintraege, mitArchiv, feld = "name") {
  return (eintraege ?? [])
    .filter((e) => mitArchiv || !e.archiviert)
    .slice()
    .sort((a, b) => String(a[feld]).localeCompare(String(b[feld]), "de"));
}

/** "28.11.2026" aus "2026-11-28". */
export const datumDeutsch = (s) => (datumGueltig(s) ? `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)}` : "");

/** Nur Ziffern -> "1 h 45 min". */
export function dauerText(min) {
  if (!Number.isInteger(min)) return "";
  const h = Math.floor(min / 60);
  const m = min % 60;
  return [h ? `${h} h` : "", m ? `${m} min` : ""].filter(Boolean).join(" ") || "0 min";
}
