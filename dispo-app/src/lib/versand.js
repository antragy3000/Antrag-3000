// Pläne verschicken (Plan: docs-intern/dispo-plaene-senden-plan.md, S1).
//
// Wofür: Tages- und Wochendispo und den Probeplan (PP4) an die richtigen
// Leute bringen. Dispo
// schickt dabei SELBST NICHTS übers Netz. Es bereitet nur einen
// Mail-Entwurf vor (mit dem PDF im Anhang), den das Mail-Programm des
// Nutzers öffnet. Abschicken tut der Mensch – nachdem er alles gesehen hat.
//
// Diese Datei enthält nur REGELN (keine Oberfläche, kein Rust):
// - wer standardmäßig etwas bekommt (Beteiligte des Tages / der Woche),
// - die Schnellwahl („Ganzes Haus“, nach Abteilung, nach Produktion),
// - welche Mailadressen brauchbar sind,
// - Betreff und Text als Vorschlag, gesäubert gegen eingeschleuste Zeilen,
// - der Mail-Link als Ersatzweg (ohne Anhang, mit Längen-Grenze),
// - der Vermerk „vorbereitet / verschickt“ und „seitdem geändert“.
//
// Datenstufen (CLAUDE.md Punkt 4):
// - Mailadressen sind Kontakte (Stufe 2). Sie gehen NUR an das lokale
//   Mail-Programm bzw. die Zwischenablage – und dort immer in „Bcc“, damit
//   niemand die Adressen der anderen sieht.
// - Betreff und Text sind neu, also Stufe 1.
// - Der Vermerk enthält NIE Adressen, NIE Betreff oder Text – nur Kennungen
//   der Personen, Art, Tag/Woche, Auswahl, Zeitpunkte und einen
//   Fingerabdruck des Blatts (zum Erkennen „seitdem geändert“).
import { datumGueltig, datumDeutsch, neueId } from "./bestand.js";
import { beteiligteAufloesen } from "./termine.js";
import { wochenStart, wocheTage, kalenderwoche, tagLang, wochenTitel } from "./plan.js";
import { termineFuer, OPTIONEN_STANDARD } from "./ausgabe.js";
import { empfaengerIds as probeplanEmpfaenger } from "./probeplanPdf.js";
import { alleGruppen, mitglieder, ueberVerteiler, darfAuf, alsZeile, externeVon } from "./personengruppen.js";
import { mailOk } from "./mailadresse.js";
import { reiseteamIds, mappeInhalt, mappeZeitraum } from "./gastspielPdf.js";

// "probeplan": Probeplan einer Woche (Aushang, PP4). Welche Produktion,
// steht in optionen.produktion_id (null = alle) – sie gehört zum Blatt wie
// „mit Entwürfen“.
// "mappe": Gastspiel-Mappe (H3b). Welches Gastspiel, steht in
// optionen.gastspiel_id; das Datum ist nur der erste Tag (zum Einordnen),
// gefragt wird immer das Gastspiel selbst.
// "spielplan": öffentlicher Spielplan (H3c). Das Datum ist der erste Tag, der
// letzte steht in optionen.bis, abgewählte Produktionen in optionen.ohne.
export const ARTEN = ["tag", "woche", "probeplan", "mappe", "spielplan"];

/**
 * Was beim Verschicken je Blatt gilt – EINE Stelle, damit Fenster und Regeln
 * nie Verschiedenes erlauben. Unbekannte Art = die strengste Regel.
 *   schnellwahl  „Ganzes Haus“, Abteilungen, Gruppen anbieten
 *   vorschlag    Das Blatt nennt Personen – die sind vorgeschlagen
 *   extern       Das Blatt darf aus dem Haus: auch Gruppen mit Presse & Co.
 *   ohneAdresse  Wie kommt der Plan zu Leuten ohne Mailadresse?
 */
const REGELN = {
  blatt: { schnellwahl: true, vorschlag: true, extern: false, ohneAdresse: "über Web-Link oder Aushang" },
  mappe: { schnellwahl: false, vorschlag: true, extern: false, ohneAdresse: "bitte anders geben" },
  spielplan: { schnellwahl: true, vorschlag: false, extern: true, ohneAdresse: "bitte anders geben" },
};
export const regeln = (art) => (["tag", "woche", "probeplan"].includes(art) ? REGELN.blatt : art === "spielplan" ? REGELN.spielplan : REGELN.mappe);
export const WEGE = ["mail", "pdf", "adressen"];

// Ein Mail-Link (mailto:) darf nicht zu lang werden: Auf dem Rechner des
// Nutzers ging er mit 100 Adressen (2 469 Zeichen) nicht mehr auf, mit 30
// (1 068 Zeichen) schon (Probe S0, 06.12.2026). Windows schneidet bei etwa
// 2 083 Zeichen still ab. Darum mit Abstand darunter bleiben.
export const MAILTO_MAX = 1800;

export const BETREFF_MAX = 200;
export const TEXT_MAX = 5000;

// ---- Zeitraum ---------------------------------------------------------------

/** Tag (und Mappe, Spielplan): genau dieser Tag. Woche und Probeplan: Montag bis Sonntag der Woche des Datums. */
export function zeitraum(art, datum) {
  if (!ARTEN.includes(art)) throw new Error("Unbekannte Art – nur Tag, Woche, Probeplan, Mappe oder Spielplan.");
  if (!datumGueltig(datum)) throw new Error("Bitte ein gültiges Datum wählen.");
  if (["tag", "mappe", "spielplan"].includes(art)) return { von: datum, bis: datum, schluessel: datum };
  const tage = wocheTage(wochenStart(datum));
  return { von: tage[0], bis: tage[6], schluessel: tage[0] };
}

// ---- Wer bekommt etwas? -----------------------------------------------------

const aktiv = (daten) => (daten.personen ?? []).filter((p) => !p.archiviert);
const nachRufname = (liste) => [...liste].sort((a, b) => (a.rufname ?? "").localeCompare(b.rufname ?? "", "de"));
/** Nur Kennungen aktiver Personen, ohne Doppelte, nach Rufname sortiert. */
function aktiveIds(daten, ids) {
  const gewollt = new Set(ids);
  return nachRufname(aktiv(daten).filter((p) => gewollt.has(p.id))).map((p) => p.id);
}

/**
 * Vorschlag: alle, die in einem Termin auf DIESEM Blatt stehen – dieselbe
 * Auswahl wie fürs PDF (termineFuer), auch Abgesagte, wenn sie aufs Blatt
 * kommen (wer dabei gewesen wäre, soll erfahren, dass es ausfällt).
 * Archivierte Personen nie. -> [person_id]
 */
export function vorschlag(daten, art, datum, optionen = OPTIONEN_STANDARD) {
  const { von, bis } = zeitraum(art, datum);
  // Spielplan: Darauf steht niemand von uns – also auch kein Vorschlag.
  if (art === "spielplan") return [];
  // Mappe: nur das reisende Team – sie enthält Kontakte und Unterkunft.
  if (art === "mappe") return aktiveIds(daten, reiseteamIds(daten, optionen.gastspiel_id, optionen));
  // Probeplan: die Beteiligten der Proben und alle aus Blöcken / „ganze Probe“.
  if (art === "probeplan") return aktiveIds(daten, probeplanEmpfaenger(daten, von, bis, optionen.produktion_id ?? null, optionen));
  const ids = new Set();
  for (const t of termineFuer(daten, von, bis, optionen)) {
    for (const p of beteiligteAufloesen(daten, t.beteiligte).personen) ids.add(p.id);
    // Die Abendspielleitung steht namentlich auf dem Blatt – sie bekommt es
    // auch, falls sie (z. B. in alten Daten) nicht unter „Beteiligte“ steht.
    if (t.art === "vorstellung" && t.abendspielleitung_id) ids.add(t.abendspielleitung_id);
  }
  return aktiveIds(daten, ids);
}

/** Was die Schnellwahl anbietet: nur Gruppen, Abteilungen und Produktionen, in denen jemand Aktives ist. */
export function schnellwahlOptionen(daten, art = "woche") {
  const { extern } = regeln(art);
  const leute = aktiv(daten);
  const abteilungen = [...new Set(leute.flatMap((p) => p.abteilungen ?? []))].sort((a, b) => a.localeCompare(b, "de"));
  const produktionen = (daten.produktionen ?? [])
    .filter((p) => !p.archiviert && produktionPersonen(daten, p.id).length)
    .map((p) => ({ id: p.id, titel: p.titel }))
    .sort((a, b) => (a.titel ?? "").localeCompare(b.titel ?? "", "de"));
  const gruppen = alleGruppen(daten).filter((g) => darfAuf(g, extern) && (alsZeile(g, extern) || mitglieder(daten, g).length)).map((g) => ({ id: g.id, name: g.name }));
  return { gruppen, abteilungen, produktionen };
}

const produktionPersonen = (daten, id) => aktiveIds(daten, beteiligteAufloesen(daten, [{ typ: "besetzung", produktion_id: id }]).personen.map((p) => p.id));

/**
 * Schnellwahl -> [person_id].
 *   { art: "haus" }                       alle aktiven Personen („Ganzes Haus“)
 *   { art: "gruppe", wert: <id> }         eigene Personengruppe (Seite „Personen“)
 *   { art: "abteilung", wert: "Technik" } alle aktiven dieser Abteilung
 *   { art: "produktion", wert: <id> }     die Besetzung (Rollen + Aufgaben)
 */
export function schnellwahl(daten, { art, wert } = {}, blattArt = "woche") {
  if (art === "haus") return aktiveIds(daten, aktiv(daten).map((p) => p.id));
  if (art === "gruppe") {
    // Gruppe inzwischen gelöscht (z. B. Strg+Z): niemand, kein Fehler. Steht sie
    // als eine Zeile da (Verteileradresse, Externe), wird die Zeile angekreuzt
    // (gruppenFuer), nicht ihre Leute – sonst blieben die beim Abwählen stehen.
    const g = alleGruppen(daten).find((x) => x.id === wert);
    return !g || ueberVerteiler(g) || alsZeile(g, regeln(blattArt).extern) ? [] : mitglieder(daten, g).map((p) => p.id);
  }
  if (art === "abteilung") return aktiveIds(daten, aktiv(daten).filter((p) => (p.abteilungen ?? []).includes(wert)).map((p) => p.id));
  if (art === "produktion") return produktionPersonen(daten, wert);
  throw new Error("Unbekannte Schnellwahl.");
}

// ---- Mailadressen ------------------------------------------------------------

export { mailOk };

/**
 * Aus einer Auswahl die Empfänger mit brauchbarer Adresse und die ohne.
 * -> { mit: [{id, rufname, email}], ohne: [{id, rufname, grund}] }
 * „ohne“ bekommen den Plan über Web-Link oder Aushang.
 */
export function empfaenger(daten, ids) {
  const mit = [];
  const ohne = [];
  for (const id of aktiveIds(daten, ids)) {
    const p = (daten.personen ?? []).find((x) => x.id === id);
    const email = (p.kontakt?.email ?? "").trim();
    if (!email) ohne.push({ id, rufname: p.rufname, grund: "keine Mailadresse" });
    else if (!mailOk(email)) ohne.push({ id, rufname: p.rufname, grund: "Mailadresse unvollständig oder mit Sonderzeichen" });
    else mit.push({ id, rufname: p.rufname, email });
  }
  return { mit, ohne };
}

/**
 * Empfänger samt Gruppen mit Verteileradresse. Wer zu einer angekreuzten
 * Verteiler-Gruppe gehört, bekommt den Plan darüber – nicht noch einmal an
 * die eigene Adresse.
 *
 * Gruppen mit Leuten von außerhalb gibt es NUR beim Spielplan. Die Sperre
 * steht hier, wo die Adressen entstehen: Selbst wenn die Oberfläche eine
 * solche Gruppe bei der Dispo ankreuzte, käme keine Adresse heraus.
 * -> { verteiler: [{id, name, email}],
 *      externe: [{id, name, adressen: [{name, email}]}],
 *      mit, ohne (wie oben, samt den eigenen Leuten aus Gruppen mit Externen),
 *      ueber: Map(person_id -> Gruppenname), bekommt den Plan über den Verteiler
 *      durchGruppe: Map(person_id -> Gruppenname), einzeln, weil die Gruppe angekreuzt ist }
 */
export function empfaengerMitGruppen(daten, ids, gruppenIds = [], art = "woche") {
  const { extern, schnellwahl: mitGruppen } = regeln(art);
  // Die Mappe geht an gar keine Gruppe: Dispo sähe nicht, wer auf dem Verteiler steht.
  const gruppen = mitGruppen ? alleGruppen(daten).filter((g) => gruppenIds.includes(g.id) && alsZeile(g, extern)) : [];
  const verteiler = gruppen.filter(ueberVerteiler);
  const namen = (liste) => new Map(liste.flatMap((g) => mitglieder(daten, g).map((p) => [p.id, g.name])));
  const ueber = namen(verteiler);
  const durchGruppe = namen(gruppen.filter((g) => !ueberVerteiler(g)));
  return {
    verteiler: verteiler.map((g) => ({ id: g.id, name: g.name, email: g.verteiler })),
    externe: gruppen.filter((g) => externeVon(g).length).map((g) => ({ id: g.id, name: g.name, adressen: externeVon(g) })),
    ueber,
    durchGruppe,
    ...empfaenger(daten, [...ids, ...durchGruppe.keys()].filter((id) => !ueber.has(id))),
  };
}

/**
 * Ansprechperson des Gastgebers (steht im Gastspiel, nicht in der
 * Personenliste). Die Adresse wird hier noch einmal streng geprüft.
 * -> { name, email } oder { name, grund } ohne brauchbare Adresse; null ohne Gastspiel
 */
export function gastgeberFuer(daten, optionen) {
  const gs = (daten.gastspiele ?? []).find((x) => x.id === optionen?.gastspiel_id);
  if (!gs) return null;
  const email = (gs.kontakt?.email ?? "").trim();
  const name = gs.kontakt?.name ?? "";
  if (!email) return { name, grund: "keine Mailadresse – einzutragen auf der Seite „Gastspiele“" };
  return mailOk(email) ? { name, email } : { name, grund: "Mailadresse unvollständig oder mit Sonderzeichen" };
}

/**
 * Die Adressen für den Mail-Kopf: jede nur einmal (Groß/klein egal). Zwei
 * Personen mit derselben Adresse (z. B. eine Familie) bekommen EINE Mail –
 * beide zählen trotzdem als Empfänger im Vermerk.
 */
export function adressen(mit) {
  const gesehen = new Set();
  const raus = [];
  for (const e of mit) {
    const k = e.email.toLowerCase();
    if (!mailOk(e.email) || gesehen.has(k)) continue;
    gesehen.add(k);
    raus.push(e.email);
  }
  return raus;
}

/** Für „Adressen kopieren“: eine Zeile, durch Komma getrennt (das verstehen alle Mail-Programme). */
export const adressenText = (mit) => adressen(mit).join(", ");

// ---- Betreff und Text --------------------------------------------------------

/** Betreff: eine Zeile, ohne Steuerzeichen (sonst könnte ein Zeilenumbruch eine neue Kopfzeile beginnen). */
export function betreffSauber(s) {
  return String(s ?? "")
    .replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, BETREFF_MAX);
}

/** Text: Zeilenumbrüche bleiben (als \n), andere Steuerzeichen fliegen raus. */
export function textSauber(s) {
  return String(s ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u2028\u2029]/g, "\n")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")
    .slice(0, TEXT_MAX)
    .trimEnd();
}

const spielplanWann = (datum, optionen) => `${datumDeutsch(datum)} bis ${datumDeutsch(optionen.bis)}`;
const gastspielName = (daten, optionen) => (daten.gastspiele ?? []).find((x) => x.id === optionen?.gastspiel_id)?.name ?? "";
const produktionTitel = (daten, optionen) => (optionen?.produktion_id ? (daten.produktionen ?? []).find((p) => p.id === optionen.produktion_id)?.titel ?? "" : "");

/**
 * "Wochendispo KW 50 (7.–13. Dezember 2026) – Freie Bühne" / "Tagesdispo Montag, 07.12.2026 – Freie Bühne" /
 * "Probeplan KW 50 (7.–13. Dezember 2026) · Salz im Wind – Freie Bühne"
 */
export function betreffVorschlag(daten, art, datum, optionen = OPTIONEN_STANDARD) {
  const z = zeitraum(art, datum);
  const prod = produktionTitel(daten, optionen);
  const was =
    art === "spielplan"
      ? `Spielplan ${spielplanWann(datum, optionen)}`
      : art === "mappe"
      ? `Gastspiel-Mappe ${gastspielName(daten, optionen)}`.trim()
      : art === "tag"
      ? `Tagesdispo ${tagLang(z.von)}`
      : art === "probeplan"
        ? `Probeplan KW ${kalenderwoche(z.von)} (${wochenTitel(z.von)})${prod ? ` · ${prod}` : ""}`
        : `Wochendispo KW ${kalenderwoche(z.von)} (${wochenTitel(z.von)})`;
  return betreffSauber(`${was}${daten.name ? ` – ${daten.name}` : ""}`);
}

/** Text-Vorschlag. Mit Entwürfen ein deutlicher Satz, damit niemand sie für fest hält. */
export function textVorschlag(daten, art, datum, optionen = OPTIONEN_STANDARD) {
  if (art === "mappe") return mappeText(daten, optionen);
  if (art === "spielplan") return spielplanText(daten, datum, optionen);
  const z = zeitraum(art, datum);
  const prod = produktionTitel(daten, optionen);
  const was =
    art === "tag"
      ? `die Tagesdispo für ${tagLang(z.von)}`
      : art === "probeplan"
        ? `der Probeplan für KW ${kalenderwoche(z.von)} (${wochenTitel(z.von)})${prod ? ` – ${prod}` : ""}`
        : `die Wochendispo für KW ${kalenderwoche(z.von)} (${wochenTitel(z.von)})`;
  return [
    "Hallo zusammen,",
    "",
    `anbei ${was}.`,
    art === "probeplan" ? "Unter „Anwesenheitszeiten“ steht, wer wann da sein muss." : null,
    optionen.entwuerfe ? `${art === "probeplan" ? "Proben" : "Termine"} mit „(Entwurf)“ sind noch nicht fest.` : null,
    // Den Ablauf zeigt der persönliche Link erst später (PP9) – darum beim
    // Probeplan kein Verweis darauf.
    art === "probeplan" ? "Änderungen vorbehalten." : "Änderungen vorbehalten – den aktuellen Stand seht ihr auch über euren Link.",
    "",
    "Viele Grüße",
    daten.name || null,
  ]
    .filter((z) => z !== null)
    .join("\n");
}

// Geht an Presse und Freundeskreis: förmlicher, ohne „euren Link“.
const spielplanText = (daten, datum, optionen) =>
  ["Guten Tag,", "", `anbei unser Spielplan vom ${spielplanWann(datum, optionen)}. Er darf gern veröffentlicht und weitergegeben werden.`, "Änderungen vorbehalten.", "", "Viele Grüße", daten.name || null]
    .filter((z) => z !== null)
    .join("\n");

function mappeText(daten, optionen) {
  const wann = mappeZeitraum(daten, optionen.gastspiel_id, optionen);
  return [
    "Hallo zusammen,",
    "",
    `anbei die Mappe für unser Gastspiel „${gastspielName(daten, optionen)}“${wann ? ` (${wann})` : ""}: Tagesablauf, Anreise, Unterkunft und Kontakte.`,
    "Bitte nicht weitergeben – sie ist nur für das reisende Team und den Gastgeber.",
    optionen.entwuerfe ? "Termine mit „(Entwurf)“ sind noch nicht fest." : null,
    "Änderungen vorbehalten.",
    "",
    "Viele Grüße",
    daten.name || null,
  ]
    .filter((z) => z !== null)
    .join("\n");
}

/** Warnung im Fenster, wenn Entwürfe mitgehen sollen. "" = keine Warnung. */
export const entwurfWarnung = (optionen) =>
  optionen?.entwuerfe ? "Entwürfe sind noch nicht fest – sie gehen dann an alle Empfänger und stehen als „(Entwurf)“ auf dem Blatt." : "";

// ---- Welcher Weg passt zum Mail-Programm? ----------------------------------------

export const MAIL_WEGE = ["entwurf", "ersatz"];

/**
 * Aus dem, was Rust über das Mail-Programm herausfindet (mail_programm:
 * { system, eml, mailto } – die Windows-Kennungen der Programme), den Weg
 * wählen:
 *   "entwurf"  fertiger Mail-Entwurf MIT PDF (Thunderbird, Outlook klassisch,
 *              Apple Mail)
 *   "ersatz"   Mail-Fenster ohne Anhang + Ordner mit markiertem PDF (neues
 *              Outlook, Windows-Mail-Apps, Webmail, unbekannt)
 * `gemerkt` = was der Nutzer auf diesem Rechner nach „Ist das PDF in der
 * Mail?“ gewählt hat – das gilt vor jeder Vermutung.
 * -> { weg, programm, getestet }
 */
export function mailWeg(info, gemerkt = null) {
  const eml = String(info?.eml ?? "");
  let programm = "unbekannt";
  let weg = "ersatz";
  let getestet = false;
  if (info?.system === "macos") {
    programm = "Apple Mail";
    weg = "entwurf";
  } else if (/thunderbird/i.test(eml)) {
    programm = "Thunderbird";
    weg = "entwurf";
    getestet = true; // Probe S0, 06.12.2026
  } else if (/^outlook\./i.test(eml)) {
    programm = "Outlook (klassisch)";
    weg = "entwurf";
  } else if (/^appx/i.test(eml)) {
    // Apps aus dem Microsoft Store (z. B. das neue Outlook) öffnen
    // Mail-Entwürfe laut Berichten oft ohne Text oder Anhang.
    programm = "eine Windows-App (z. B. das neue Outlook)";
  }
  if (MAIL_WEGE.includes(gemerkt)) weg = gemerkt;
  return { weg, programm, getestet };
}

// Der gewählte Weg wird NUR auf diesem Rechner gemerkt (im App-Fenster, wie
// „zuletzt offen“) – nicht in den Daten der Organisation, nicht im Team.
// Gespeichert werden nur der Weg und die Kennung des Mail-Programms – nie
// Adressen, Betreff oder Text. Wechselt das Mail-Programm (z. B. auf das
// neue Outlook), gilt das Gemerkte nicht mehr und Dispo fragt neu.
export const WEG_SPEICHER = "dispo.mailweg";

/** -> { weg, eml } oder null (nichts gemerkt oder unlesbar) */
export function wegLesen(speicher) {
  try {
    const x = JSON.parse(speicher?.getItem(WEG_SPEICHER) ?? "null");
    if (x && MAIL_WEGE.includes(x.weg) && typeof x.eml === "string") return { weg: x.weg, eml: x.eml };
  } catch {
    // unlesbar = nichts gemerkt
  }
  return null;
}

export function wegMerken(speicher, weg, info) {
  if (!MAIL_WEGE.includes(weg)) throw new Error("Unbekannter Mail-Weg.");
  try {
    speicher?.setItem(WEG_SPEICHER, JSON.stringify({ weg, eml: String(info?.eml ?? "") }));
  } catch {
    // Speicher voll oder gesperrt: dann fragt Dispo eben beim nächsten Mal wieder
  }
}

export function wegVergessen(speicher) {
  try {
    speicher?.removeItem(WEG_SPEICHER);
  } catch {
    // nichts zu tun
  }
}

/** Das Gemerkte gilt nur für dasselbe Mail-Programm. -> "entwurf" | "ersatz" | null */
export const gemerkterWeg = (gemerkt, info) => (gemerkt && gemerkt.eml === String(info?.eml ?? "") ? gemerkt.weg : null);

// ---- Auswahl im Fenster ----------------------------------------------------------

/**
 * Was die Schnellwahl im Fenster anbietet. „Nur diese ankreuzen“ ersetzt die
 * Häkchen, „Dazu ankreuzen“ ergänzt sie (quelleDazu); danach kann man
 * einzeln an- oder abhaken.
 * -> [{ schluessel, text, quelle }]
 */
export function schnellwahlListe(daten, art = "woche") {
  const { gruppen, abteilungen, produktionen } = schnellwahlOptionen(daten, art);
  return [
    ...(regeln(art).vorschlag ? [{ schluessel: "vorschlag", text: "Alle, die auf diesem Blatt stehen (Vorschlag)", quelle: { art: "vorschlag" } }] : []),
    ...gruppen.map((g) => ({ schluessel: `gruppe:${g.id}`, text: `Gruppe: ${g.name}`, quelle: { art: "gruppe", wert: g.id } })),
    { schluessel: "haus", text: "Ganzes Haus (alle aktiven Personen)", quelle: { art: "haus" } },
    ...abteilungen.map((a) => ({ schluessel: `abteilung:${a}`, text: `Abteilung: ${a}`, quelle: { art: "abteilung", wert: a } })),
    ...produktionen.map((p) => ({ schluessel: `produktion:${p.id}`, text: `Produktion: ${p.titel}`, quelle: { art: "produktion", wert: p.id } })),
    { schluessel: "niemand", text: "Niemand (selbst ankreuzen)", quelle: { art: "niemand" } },
  ];
}

/** Dieselbe Schnellwahl, aber die Gruppen darin, die als eine Zeile stehen (Verteileradresse, Externe) -> [gruppe_id] */
export function gruppenFuer(daten, quelle, art = "woche") {
  if (quelle?.art === "mehrere") return [...new Set(quelle.teile.flatMap((q) => gruppenFuer(daten, q, art)))];
  if (quelle?.art !== "gruppe") return [];
  return alleGruppen(daten).filter((g) => g.id === quelle.wert && alsZeile(g, regeln(art).extern)).map((g) => g.id);
}

/**
 * „Dazu ankreuzen“: Die Auswahl merkt sich alle Teile – wechselt das Blatt,
 * gilt „Vorschlag + Leitung“ weiter. Von Hand gesetzte Häkchen (null) bleiben
 * Handarbeit.
 */
export function quelleDazu(quelle, dazu) {
  if (!quelle) return null;
  const teile = quelle.art === "mehrere" ? quelle.teile : quelle.art === "niemand" ? [] : [quelle];
  return { art: "mehrere", teile: [...teile, dazu] };
}

/** Die Kennungen zu einer Schnellwahl (`quelle` wie in schnellwahlListe). */
export function auswahlFuer(daten, quelle, art, datum, optionen = OPTIONEN_STANDARD) {
  if (!quelle || quelle.art === "vorschlag") return vorschlag(daten, art, datum, optionen);
  if (quelle.art === "niemand") return [];
  if (quelle.art === "mehrere") return aktiveIds(daten, quelle.teile.flatMap((q) => auswahlFuer(daten, q, art, datum, optionen)));
  return schnellwahl(daten, quelle, art);
}

/**
 * Das Blatt hat gewechselt (Tag/Woche, Datum, Entwürfe, Abgesagte). Eine
 * Schnellwahl gilt weiter (neu berechnet). Von Hand gesetzte Häkchen
 * (`quelle` = null) passen meist nicht zum neuen Blatt – dann zurück zum
 * Vorschlag, mit einem Satz dazu, damit es niemand übersieht.
 * -> { ids, quelle, hinweis }
 */
export function auswahlNachWechsel(daten, quelle, art, datum, optionen = OPTIONEN_STANDARD) {
  if (quelle) return { ids: auswahlFuer(daten, quelle, art, datum, optionen), quelle, hinweis: "" };
  return {
    ids: vorschlag(daten, art, datum, optionen),
    quelle: { art: "vorschlag" },
    hinweis: "Das Blatt hat gewechselt – die Empfänger sind neu vorgeschlagen. Deine Häkchen von vorher gelten nicht mehr.",
  };
}

// ---- Mail-Link (Ersatzweg, ohne Anhang) --------------------------------------

/**
 * mailto:-Adresse mit Bcc, Betreff und Text. Alles kodiert, damit kein
 * Zeichen ein weiteres Feld einschleust. Ist sie mit allen Adressen zu lang,
 * kommt sie OHNE Adressen (die gibt es dann über „Adressen kopieren“). Ist
 * sie selbst dann noch zu lang (sehr langer Text), wird der Text gekürzt –
 * die Oberfläche sagt dann „Text bitte im Mail-Programm einfügen“.
 * -> { url, mitAdressen, textGekuerzt }
 */
export function mailLink(mit, betreff, text) {
  const kodiert = (s) => encodeURIComponent(s);
  const kopf = `subject=${kodiert(betreffSauber(betreff))}`;
  const koerper = (t) => (t ? `&body=${kodiert(t.replace(/\n/g, "\r\n"))}` : "");
  const sauber = textSauber(text);
  const liste = adressen(mit);
  if (liste.length) {
    const voll = `mailto:?bcc=${liste.map(kodiert).join(",")}&${kopf}${koerper(sauber)}`;
    if (voll.length <= MAILTO_MAX) return { url: voll, mitAdressen: true, textGekuerzt: false };
  }
  // Ohne Adressen; Text so weit kürzen, bis es passt (Zeichen für Zeichen
  // – nie mitten in einem kodierten Umlaut, weil vor dem Kodieren gekürzt wird).
  let t = sauber;
  const ohne = () => `mailto:?${kopf}${koerper(t)}`;
  if (ohne().length <= MAILTO_MAX) return { url: ohne(), mitAdressen: false, textGekuerzt: false };
  const zeichen = [...t];
  let unten = 0;
  let oben = zeichen.length;
  while (unten < oben) {
    const mitte = Math.ceil((unten + oben) / 2);
    t = zeichen.slice(0, mitte).join("");
    if (ohne().length <= MAILTO_MAX) unten = mitte;
    else oben = mitte - 1;
  }
  t = zeichen.slice(0, unten).join("");
  return { url: ohne(), mitAdressen: false, textGekuerzt: true };
}

// ---- Vermerk „vorbereitet / verschickt“ ---------------------------------------

/**
 * Fingerabdruck des Blatts (SHA-256, hex) – NUR über den Inhalt der
 * Tabellenzeilen (die Zellen-Texte). Nicht über „Stand: …“, Kopfzeile,
 * Spaltentitel oder -breiten: Sonst wäre jedes Blatt von morgen oder nach
 * einer Gestaltungs-Änderung „geändert“, obwohl sich kein Termin bewegt hat.
 * Diese Regel ist ein fester Vertrag, sobald Vermerke gespeichert sind (S4)
 * und zwischen Rechnern verglichen werden (S4b) – nicht nebenbei ändern.
 * Erwartet das Ergebnis von tagesDispo/wochenDispo.
 */
export async function fingerabdruck(ergebnis) {
  const zeilen = (ergebnis?.dok?.bloecke ?? []).filter((b) => b.art === "tabelle").flatMap((b) => (b.zeilen ?? []).map((z) => z.zellen ?? []));
  return sha256(JSON.stringify(["dispo-blatt-1", zeilen]));
}

/** Fingerabdruck der Gastspiel-Mappe – über den ganzen Inhalt (gastspielPdf.mappeInhalt). */
export const fingerabdruckMappe = (modell) => sha256(JSON.stringify(["dispo-mappe-1", mappeInhalt(modell)]));

async function sha256(inhalt) {
  const roh = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(inhalt));
  return [...new Uint8Array(roh)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Neuer Vermerk. Enthält NIE Adressen, Betreff oder Text – nur Kennungen.
 * rechner = Name dieses Planungsrechners im Team ("" ohne Team): Seit S4b
 * sehen alle Planungsrechner die Liste, so weiß man, wen man fragen kann.
 * `verschickt_am` bleibt leer, bis der Mensch „ist verschickt“ klickt: Dispo
 * kann nicht wissen, ob die Mail im Mail-Programm wirklich rausging.
 */
export function vermerk({ art, datum, optionen = OPTIONEN_STANDARD, fingerabdruck: fp, empfaenger: ids, ohne = [], gruppen = [], externe = [], gastgeber = false, weg, rechner = "", jetzt, id = neueId() }) {
  const z = zeitraum(art, datum);
  if (!WEGE.includes(weg)) throw new Error("Unbekannter Weg.");
  if (!/^[0-9a-f]{64}$/.test(fp ?? "")) throw new Error("Fingerabdruck fehlt.");
  return {
    id,
    art,
    datum: z.schluessel,
    optionen: { entwuerfe: !!optionen.entwuerfe, abgesagte: !!optionen.abgesagte, ...(art === "probeplan" ? { produktion_id: optionen.produktion_id ?? null } : {}), ...(art === "mappe" ? { gastspiel_id: optionen.gastspiel_id, telefon: !!optionen.telefon } : {}), ...(art === "spielplan" ? { bis: optionen.bis, ohne: [...(optionen.ohne ?? [])] } : {}) },
    fingerabdruck: fp,
    empfaenger: [...new Set(ids)].filter((x) => typeof x === "string"),
    ohne_adresse: [...new Set(ohne)].filter((x) => typeof x === "string"),
    gruppen: [...new Set(gruppen)].filter((x) => typeof x === "string"), // über ihre Verteileradresse (nur Kennungen)
    ...(art === "spielplan" ? { externe: externe.map((x) => ({ gruppe_id: x.gruppe_id, zahl: x.zahl })) } : {}), // Leute von außerhalb: nur Gruppe und Anzahl, nie Namen oder Adressen
    ...(art === "mappe" ? { gastgeber: !!gastgeber } : {}), // ging auch an die Ansprechperson (ohne Namen und Adresse)
    weg,
    ...(rechner ? { rechner: String(rechner) } : {}),
    vorbereitet_am: jetzt,
    verschickt_am: null,
  };
}

/** „Ist verschickt“: nur einmal setzen; ein zweiter Klick ändert die Zeit nicht. */
export const alsVerschickt = (v, jetzt) => (v.verschickt_am ? v : { ...v, verschickt_am: jetzt });

/**
 * Der jüngste Vermerk für dasselbe Blatt (Art + Tag bzw. Wochen-Montag;
 * beim Probeplan auch dieselbe Produktion, null = alle) oder null.
 */
export function letzterVermerk(liste, art, datum, produktionId = null) {
  const { schluessel } = zeitraum(art, datum);
  return (
    (liste ?? [])
      .filter((v) => v.art === art && v.datum === schluessel && (art !== "probeplan" || (v.optionen?.produktion_id ?? null) === produktionId))
      .sort((a, b) => String(b.vorbereitet_am).localeCompare(String(a.vorbereitet_am)))[0] ?? null
  );
}

/**
 * Wie steht es um ein Blatt? -> { zustand, text }
 *   "nie"          noch nie vorbereitet
 *   "vorbereitet"  Mail-Entwurf geöffnet, „ist verschickt“ noch nicht geklickt
 *   "verschickt"   verschickt, Blatt unverändert
 *   "geaendert"    verschickt oder vorbereitet, aber das Blatt sieht heute anders aus
 * WICHTIG: den aktuellen Fingerabdruck mit den Optionen DES VERMERKS
 * berechnen (v.optionen) – sonst sähe schon ein Häkchen „Entwürfe“ im
 * Fenster wie eine Änderung aus.
 */
export function vermerkZustand(v, aktuellerFingerabdruck) {
  if (!v) return { zustand: "nie", text: "Noch nicht verschickt." };
  const wann = (iso) => zeitText(iso);
  const an = `an ${empfaengerZahl(v)}`;
  const von = v.rechner ? ` (Computer „${v.rechner}“)` : "";
  const basis = v.verschickt_am ? `Verschickt am ${wann(v.verschickt_am)} ${an}${von}` : `Mail vorbereitet am ${wann(v.vorbereitet_am)} ${an}${von} – noch nicht als verschickt markiert`;
  if (aktuellerFingerabdruck && aktuellerFingerabdruck !== v.fingerabdruck) return { zustand: "geaendert", text: `${basis}. Seitdem geändert.` };
  return { zustand: v.verschickt_am ? "verschickt" : "vorbereitet", text: `${basis}.` };
}

/** "2026-12-08T14:05:00.000Z" -> "08.12.2026, 15:05" (Ortszeit). */
export function zeitText(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const zwei = (n) => String(n).padStart(2, "0");
  const tag = `${d.getFullYear()}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}`;
  return `${datumDeutsch(tag)}, ${zwei(d.getHours())}:${zwei(d.getMinutes())}`;
}

/** "2 Personen und 1 Verteiler" / "den Gastgeber und 6 Personen" (nach „an …“) */
export function empfaengerZahl(v) {
  const p = v.empfaenger.length;
  const g = v.gruppen?.length ?? 0;
  const e = (v.externe ?? []).reduce((n, x) => n + x.zahl, 0);
  const teile = [
    v.gastgeber ? "den Gastgeber" : "",
    p || (!g && !e && !v.gastgeber) ? (p === 1 ? "1 Person" : `${p} Personen`) : "",
    e ? `${e === 1 ? "1 Adresse" : `${e} Adressen`} von außerhalb` : "",
    g ? `${g} Verteiler` : "",
  ].filter(Boolean);
  return teile.length < 2 ? teile.join("") : `${teile.slice(0, -1).join(", ")} und ${teile.at(-1)}`;
}
