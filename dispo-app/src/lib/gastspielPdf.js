// Gastspiel-Mappe als PDF (Etappe D2d-2).
//
// Für wen: das reisende Team und den Gastgeber (Konzept, „Ausgaben“). Darum
// stehen hier – anders als im Aushang – Kontakte, Unterkunft und die
// Absprachen mit dem Spielort drauf. Diese Felder sind in Dispo „nur für
// Planende“; mit der Mappe gebt ihr sie bewusst weiter. Das steht oben auf
// dem Blatt und im Fenster.
//
// Wie bei den anderen Ausgaben zwei Stufen:
// 1. mappeModell wählt aus, was aufs Blatt darf (POSITIV-LISTE).
// 2. mappeDok liest NUR dieses Modell.
//
// Aufs Blatt dürfen: Name, Produktion, Spielort mit Adresse, „Vor Ort“
// (Ansprechperson, Laden und Parken, Technik), Ansprechperson des
// Gastgebers, Unterkunft, Anreise, Rider und Absprachen, der Tagesablauf
// (dieselben Felder wie die Dispo: Zeit, Art, Titel, Ort, Rufnamen, offene
// Rollen, Hinweis für Mitwirkende) und die Rufnamen des reisenden Teams.
// Telefonnummern des Teams NUR, wenn man es ausdrücklich ankreuzt.
// NIE: die interne Notiz des Gastspiels und der Termine, Sperrtermine und
// ihre Gründe, Berichte, Warnungen und „bewusst so“-Begründungen, volle
// Namen und Mailadressen des Teams, Termine anderer Gastspiele.
import { datumDeutsch } from "./bestand.js";
import * as t from "./termine.js";
import * as g from "./gastspiele.js";
import { terminZeile } from "./ausgabe.js";
import { tagLang } from "./plan.js";

export const MAPPE_STANDARD = { entwuerfe: false, abgesagte: true, telefon: false };

const leerZuNull = (o) => (Object.values(o).some(Boolean) ? o : null);

const aufDemBlatt = (x, { entwuerfe, abgesagte }) => x.status === "fest" || (entwuerfe && x.status === "entwurf") || (abgesagte && x.status === "abgesagt");

/** "14.01.2027 – 16.01.2027" – die stattfindenden Termine auf dem Blatt; "" = keine. */
export function mappeZeitraum(daten, gastspielId, optionen = MAPPE_STANDARD) {
  const o = { ...MAPPE_STANDARD, ...optionen };
  const findet = g.gastspielTermine(daten, gastspielId, { abgesagte: false }).filter((x) => aufDemBlatt(x, o));
  return findet.length ? g.spanneText({ von: findet[0].datum, bis: findet.at(-1).datum }) : "";
}

/**
 * Das reisende Team -> [person_id]: alle aus den Terminen auf dem Blatt, die
 * stattfinden, samt Abendspielleitung (steht namentlich im Tagesablauf).
 * Daraus entsteht der Empfänger-Vorschlag für die Mail (versand.js).
 */
export function reiseteamIds(daten, gastspielId, optionen = MAPPE_STANDARD) {
  const o = { ...MAPPE_STANDARD, ...optionen };
  const ids = new Set();
  for (const x of g.gastspielTermine(daten, gastspielId).filter((x) => x.status !== "abgesagt" && aufDemBlatt(x, o))) {
    for (const p of t.beteiligteAufloesen(daten, x.beteiligte).personen) ids.add(p.id);
    if (x.art === "vorstellung" && x.abendspielleitung_id) ids.add(x.abendspielleitung_id);
  }
  return [...ids];
}

/**
 * Was an der Mappe „seitdem geändert“ ausmacht (Fingerabdruck, versand.js):
 * der ganze Inhalt, auch Anreise, Unterkunft und Rider – nicht „Stand“, der
 * Name der Organisation oder die Gestaltung. Fester Vertrag, sobald Vermerke
 * gespeichert sind: nicht nebenbei ändern (sonst neue Kennung in versand.js).
 */
export const mappeInhalt = (m) => [
  m.name,
  m.produktion,
  m.spielort && [m.spielort.name, m.spielort.adresse, m.spielort.laden, m.spielort.technik],
  m.vorOrt && [m.vorOrt.name, m.vorOrt.telefon, m.vorOrt.email],
  m.gastgeber && [m.gastgeber.name, m.gastgeber.rolle, m.gastgeber.telefon, m.gastgeber.email],
  m.unterkunft && [m.unterkunft.name, m.unterkunft.adresse, m.unterkunft.telefon, m.unterkunft.hinweise],
  m.anreise,
  m.rider,
  m.tage.map((d) => [d.datum, d.zeilen.map((z) => z.zellen)]),
  m.team.map((p) => [p.rufname, p.telefon ?? null]),
];

/** Gastspiel -> Modell (oder null, wenn es das Gastspiel nicht gibt). */
export function mappeModell(daten, gastspielId, optionen = MAPPE_STANDARD, { stand }) {
  const gs = (daten.gastspiele ?? []).find((x) => x.id === gastspielId);
  if (!gs) return null;
  const { entwuerfe, abgesagte, telefon } = { ...MAPPE_STANDARD, ...optionen };
  const alle = g.gastspielTermine(daten, gs.id);
  const termine = alle.filter((x) => aufDemBlatt(x, { entwuerfe, abgesagte }));
  const findet = termine.filter((x) => x.status !== "abgesagt");

  // Tagesablauf: je Tag die Zeilen der Dispo (gleiche Positiv-Liste).
  const tage = [];
  for (const x of termine) {
    if (tage.at(-1)?.datum !== x.datum) tage.push({ datum: x.datum, tag: tagLang(x.datum), zeilen: [] });
    tage.at(-1).zeilen.push(terminZeile(daten, x));
  }

  // Reisendes Team: alle, die in einem stattfindenden Termin auf dem Blatt stehen.
  const team = new Map();
  for (const x of findet) for (const p of t.beteiligteAufloesen(daten, x.beteiligte).personen) team.set(p.id, p);
  const teamListe = [...team.values()]
    .map((p) => ({ rufname: p.rufname, ...(telefon ? { telefon: p.kontakt?.telefon ?? "" } : {}) }))
    .sort((a, b) => a.rufname.localeCompare(b.rufname, "de") || (a.telefon ?? "").localeCompare(b.telefon ?? ""));

  const ort = (daten.spielstaetten ?? []).find((s) => s.id === gs.spielstaette_id) ?? null;
  const vo = ort?.vor_ort ?? {};
  const k = gs.kontakt ?? {};
  const u = gs.unterkunft ?? {};
  return {
    organisation: daten.name,
    name: gs.name,
    produktion: (daten.produktionen ?? []).find((p) => p.id === gs.produktion_id)?.titel ?? "",
    zeitraum: mappeZeitraum(daten, gs.id, { entwuerfe, abgesagte }),
    stand: datumDeutsch(stand),
    spielort: ort ? { name: ort.name, adresse: ort.adresse ?? "", laden: vo.laden ?? "", technik: vo.technik ?? "" } : null,
    vorOrt: leerZuNull({ name: vo.name ?? "", telefon: vo.telefon ?? "", email: vo.email ?? "" }),
    gastgeber: leerZuNull({ name: k.name ?? "", rolle: k.rolle ?? "", telefon: k.telefon ?? "", email: k.email ?? "" }),
    unterkunft: leerZuNull({ name: u.name ?? "", adresse: u.adresse ?? "", telefon: u.telefon ?? "", hinweise: u.hinweise ?? "" }),
    anreise: gs.anreise ?? "",
    rider: gs.rider ?? "",
    tage,
    anzahl: termine.length,
    entwuerfeFehlen: entwuerfe ? 0 : alle.filter((x) => x.status === "entwurf").length,
    team: teamListe,
    mitTelefon: !!telefon,
    entwuerfe: !!entwuerfe,
    abgesagte: !!abgesagte,
  };
}

const ABLAUF_SPALTEN = [
  { titel: "Zeit", breite: 15 },
  { titel: "Was", breite: 30 },
  { titel: "Ort", breite: 24 },
  { titel: "Wer", breite: 34 },
  { titel: "Hinweis", breite: 30 },
];

/** Modell -> PDF-Beschreibung. Leere Abschnitte fallen weg. */
export function mappeDok(m) {
  const kopf = [m.produktion ? `„${m.produktion}“` : "", m.spielort?.name, m.zeitraum].filter(Boolean).join(" · ");
  const hinweis = [
    `${m.organisation} · Stand ${m.stand}.`,
    "Enthält Kontakte und Unterkunft – nur für das reisende Team und den Gastgeber.",
    m.entwuerfe ? "„(Entwurf)“ = noch nicht fest." : "Nur feste Termine.",
    m.abgesagte ? "ABGESAGT = fällt aus." : "",
    "Änderungen vorbehalten.",
  ]
    .filter(Boolean)
    .join(" ");
  const bloecke = [{ art: "ueberschrift", text: `Gastspiel-Mappe – ${m.name}` }];
  if (kopf) bloecke.push({ art: "text", text: kopf });
  bloecke.push({ art: "klein", text: hinweis }, { art: "abstand" });
  const abschnitt = (titel, ...inhalt) => bloecke.push({ art: "zwischen", text: titel }, ...inhalt, { art: "abstand" });

  if (m.tage.length) {
    const zeilen = m.tage.flatMap((d) => [{ zellen: [d.tag], gruppe: true }, ...d.zeilen]);
    abschnitt("Tagesablauf", { art: "tabelle", spalten: ABLAUF_SPALTEN, zeilen });
  } else {
    abschnitt("Tagesablauf", { art: "text", text: m.entwuerfeFehlen ? "Noch keine festen Termine." : "Noch keine Termine eingetragen." });
  }
  if (m.anreise) abschnitt("Anreise und Abreise", { art: "text", text: m.anreise });
  if (m.unterkunft) {
    const u = m.unterkunft;
    abschnitt("Unterkunft", { art: "text", text: [u.name, u.adresse, u.telefon ? `Telefon ${u.telefon}` : "", u.hinweise].filter(Boolean).join("\n") });
  }
  const kontakte = [];
  if (m.gastgeber) {
    const k = m.gastgeber;
    kontakte.push({ zellen: [k.rolle ? `Gastgeber\n${k.rolle}` : "Gastgeber", k.name || "–", k.telefon || "–", k.email || "–"] });
  }
  if (m.vorOrt) kontakte.push({ zellen: ["Vor Ort (Spielstätte)", m.vorOrt.name || "–", m.vorOrt.telefon || "–", m.vorOrt.email || "–"] });
  if (m.unterkunft?.telefon) kontakte.push({ zellen: ["Unterkunft", m.unterkunft.name || "–", m.unterkunft.telefon, "–"] });
  if (kontakte.length) {
    abschnitt("Kontakte", {
      art: "tabelle",
      spalten: [
        { titel: "Für", breite: 22 },
        { titel: "Name", breite: 26 },
        { titel: "Telefon", breite: 22 },
        { titel: "Mail", breite: 30 },
      ],
      zeilen: kontakte,
    });
  }
  if (m.spielort) {
    const s = m.spielort;
    abschnitt(
      "Spielort",
      { art: "text", text: [s.name, s.adresse].filter(Boolean).join("\n") },
      ...(s.laden ? [{ art: "text", text: `Laden und Parken:\n${s.laden}` }] : []),
      ...(s.technik ? [{ art: "text", text: `Technik vor Ort:\n${s.technik}` }] : []),
    );
  }
  if (m.rider) abschnitt("Technik-Rider und Absprachen", { art: "text", text: m.rider });
  if (m.team.length) {
    abschnitt(
      "Reisendes Team",
      m.mitTelefon
        ? { art: "tabelle", spalten: [{ titel: "Name", breite: 50 }, { titel: "Telefon", breite: 50 }], zeilen: m.team.map((p) => ({ zellen: [p.rufname, p.telefon || "–"] })) }
        : { art: "text", text: m.team.map((p) => p.rufname).join(", ") },
    );
  }
  bloecke.pop(); // letztes „abstand“
  return {
    titel: `Gastspiel-Mappe ${m.name}`,
    kopfzeile: `${m.organisation} · Gastspiel-Mappe ${m.name} · Stand ${m.stand}`,
    quer: false,
    bloecke,
  };
}

/** Vorschlag für den Dateinamen (Rust ersetzt verbotene Zeichen). */
export const mappeDateiname = (m) => `Gastspiel-Mappe ${m.name}`;
