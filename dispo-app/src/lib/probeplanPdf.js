// Probeplan als PDF – ein Aushang-Blatt für alle (PP4, Nutzer 11.12.2026: PP-F7 a).
//
// Wofür: „Probeplan KW 3 – Salz im Wind“ zum Aushängen oder als Mail-Anhang.
// Je Tag jede Probe mit ihrem Ablauf (Blöcke) und dem Abruf: wer wann da
// sein muss.
//
// Wie bei der Tages-/Wochendispo (ausgabe.js) gilt eine POSITIV-LISTE –
// aufs Blatt kommt nur, was hier ausdrücklich steht:
//   Datum, Zeit, Art, Produktion, Titel, Raum · Spielstätte, Hinweis für
//   Mitwirkende (am Termin und am Block), Szenen-Namen, Inhalt eines Blocks,
//   Rufnamen, noch offene Rollen, Abruf (Uhrzeiten), Status als Wort.
// NIE: interne Notiz (am Termin UND am Block), Warnungen/Hinweise der
// Planung, Sperrtermine und ihre Gründe, Kontaktdaten, volle Namen.
//
// Ein Blatt zeigt die GESPEICHERTEN Abläufe. Ob ein Ablauf schon fürs Handy
// freigegeben ist (PP-F6), spielt hier keine Rolle: Wer ein PDF macht, hat
// es ja gerade selbst angeschaut.
//
// Alles steht in Tabellenzeilen – so erkennt versand.fingerabdruck später
// (Vermerk „seitdem geändert“) auch eine Änderung am Ablauf.
import { datumDeutsch } from "./bestand.js";
import * as t from "./termine.js";
import { wocheTage, kalenderwoche, wochenTitel, tagLang } from "./plan.js";
import { termineFuer, OPTIONEN_STANDARD } from "./ausgabe.js";
import * as pp from "./probeplan.js";

// Spaltenbreiten sind Verhältnisse (pdf.rs rechnet sie auf die Seite um).
const SPALTEN = [
  { titel: "Zeit", breite: 16 },
  { titel: "Ablauf", breite: 40 },
  { titel: "Wer", breite: 42 },
  { titel: "Hinweis", breite: 30 },
];

const rufnamen = (liste) => liste.map((p) => p.rufname).join(", ");
const werText = (personen, offen) => [rufnamen(personen), offen.length ? `noch offen: ${offen.join(", ")}` : ""].filter(Boolean).join("\n");

/** Welche Proben aufs Blatt dürfen (Regel wie bei der Dispo, nur Proben, ggf. einer Produktion). */
export function probenFuer(daten, von, bis, produktionId = null, optionen = OPTIONEN_STANDARD) {
  return termineFuer(daten, von, bis, optionen).filter((x) => pp.istProbe(x) && (!produktionId || x.produktion_id === produktionId));
}

// Wochentag vorn in jeder Zeit-Zelle – bricht eine Probe über die Seite um,
// weiß man auch oben auf Seite 2, welcher Tag gemeint ist (wie mitTag in
// ausgabe.js). Achtung: Die Zellen-Texte gehen in versand.fingerabdruck ein
// (Vermerk „seitdem geändert“) – das Format nicht nebenbei ändern.
const tagKurz = (x) => t.WOCHENTAGE[t.wochentag(x.datum) - 1];

// Offene Rollen der eigenen Produktion ohne den (schon genannten) Titel – wie in ausgabe.js.
function ohneEigenenTitel(daten, x, offen) {
  const prod = daten.produktionen.find((p) => p.id === x.produktion_id);
  return prod ? offen.map((o) => o.replace(` („${prod.titel}“)`, "")) : offen;
}

/** Kopfzeile einer Probe (fett): Zeit, Art · Produktion · Titel · Ort, wer die ganze Zeit da ist, Hinweis. */
function probeZeile(daten, x, plan, mitBloecken) {
  const prod = daten.produktionen.find((p) => p.id === x.produktion_id);
  const marke = x.status === "abgesagt" ? "ABGESAGT – " : x.status === "entwurf" ? "(Entwurf) " : "";
  const ort = t.raumText(daten, x.raum_id);
  const was = [`${marke}${t.artText(x.art)}${prod ? ` · ${prod.titel}` : ""}`, x.titel, ort].filter(Boolean).join("\n");
  let wer;
  if (!mitBloecken) {
    // Ohne Blöcke (oder abgesagt): alle Beteiligten der Probe, wie in der
    // Dispo – dazu, wer bei „die ganze Probe da“ steht.
    const r = t.beteiligteAufloesen(daten, [...(x.beteiligte ?? []), ...(x.status === "abgesagt" ? [] : (plan?.ganz ?? []))]);
    wer = werText(r.personen, ohneEigenenTitel(daten, x, r.offen));
    if (x.status !== "abgesagt" && wer) wer = `ganze Probe: ${wer}`;
  } else {
    const g = pp.ganzPersonen(daten, plan);
    wer = g.personen.length || g.offen.length ? `ganze Probe: ${werText(g.personen, g.offen)}` : "";
  }
  const zeit = `${tagKurz(x)} ${t.zeitText(x)}`;
  // Mit Blöcken steht das „Wer“ in den Blöcken – die Kopfzeile bleibt dann ohne Strich.
  return { zellen: [zeit, was, wer || (mitBloecken ? "" : "–"), x.hinweis || ""], fett: true };
}

/** Eine Zeile je Block – NUR die freigegebenen Felder (nie b.notiz). */
function blockZeile(daten, x, b) {
  const zeit = `${tagKurz(x)} ${pp.blockZeit(b)}`;
  if (b.art === "pause") return { zellen: [zeit, ["Pause", b.inhalt].filter(Boolean).join(" – "), "", b.hinweis || ""] };
  const szenen = (b.szenen ?? []).map((sid) => pp.szeneName(daten, x.produktion_id, sid)).join(", ");
  const r = pp.blockPersonen(daten, x, b);
  return { zellen: [zeit, [szenen, b.inhalt].filter(Boolean).join("\n") || "–", werText(r.personen, ohneEigenenTitel(daten, x, r.offen)) || "–", b.hinweis || ""] };
}

/**
 * Abruf als eine Zeile: Personen mit derselben Zeit zusammen.
 * "10:00–14:00: Ana, Ben\n12:45–14:00: Dora\nin keinem Block: Kim"
 */
function abrufZeile(daten, x, plan) {
  const a = pp.abruf(daten, x, plan);
  const je = new Map();
  for (const z of a.personen) {
    const k = `${z.von}–${z.bis}`;
    je.set(k, [...(je.get(k) ?? []), z.person]);
  }
  const zeilen = [...je].map(([zeit, leute]) => `${zeit}: ${rufnamen(leute)}`);
  if (a.ohne.length) zeilen.push(`in keinem Block: ${rufnamen(a.ohne)}`);
  return { zellen: [`${tagKurz(x)} Abruf`, "wann wer da sein muss", zeilen.join("\n"), ""] };
}

/** Blöcke in zeitlicher Folge (auch über Mitternacht richtig). */
function bloeckeSortiert(x, plan) {
  const gut = (plan?.bloecke ?? []).filter((b) => t.zeitGueltig(b.von) && t.zeitGueltig(b.bis));
  return gut.map((b) => ({ b, s: pp.blockSpanne(x, b) })).sort((m, n) => m.s.beginn - n.s.beginn || m.s.ende - n.s.ende).map((m) => m.b);
}

/** Alle Zeilen einer Probe: Kopf, Blöcke, Abruf. */
export function probeZeilen(daten, x) {
  const plan = pp.probeplanFinden(daten, x.id);
  // Abgesagt: nur die Kopfzeile – der Ablauf fällt mit aus.
  const bloecke = x.status === "abgesagt" ? [] : bloeckeSortiert(x, plan);
  const mitBloecken = bloecke.some((b) => b.art !== "pause");
  const zeilen = [probeZeile(daten, x, plan, mitBloecken)];
  zeilen.push(...bloecke.map((b) => blockZeile(daten, x, b)));
  if (mitBloecken) zeilen.push(abrufZeile(daten, x, plan));
  else if (x.status !== "abgesagt") zeilen.push({ zellen: ["", "noch kein Ablauf in Blöcken – alle zur ganzen Probe", "", ""] });
  return zeilen;
}

const hinweisZeile = ({ entwuerfe, abgesagte }, stand) =>
  [
    `Stand: ${datumDeutsch(stand)}.`,
    entwuerfe ? "Feste Proben und Entwürfe („(Entwurf)“ = noch nicht fest)." : "Nur feste Proben.",
    abgesagte ? "ABGESAGT = fällt aus." : "",
    "Abruf = wann wer da sein muss.",
    "Änderungen vorbehalten.",
  ]
    .filter(Boolean)
    .join(" ");

/**
 * Probeplan einer Woche (Montag `start`), optional nur einer Produktion
 * (produktionId null = alle Produktionen). Querformat.
 * -> { dok, name, anzahl }
 */
export function probeplanBlatt(daten, start, produktionId = null, optionen = OPTIONEN_STANDARD, { stand }) {
  const tage = wocheTage(start);
  const proben = probenFuer(daten, tage[0], tage[6], produktionId, optionen);
  const prod = produktionId ? daten.produktionen.find((p) => p.id === produktionId) : null;
  const fuer = prod ? prod.titel : "alle Produktionen";
  const kw = kalenderwoche(start);
  const zeilen = [];
  for (const d of tage) {
    const amTag = proben.filter((x) => x.datum === d);
    if (!amTag.length) continue; // Tage ohne Probe lässt das Blatt weg.
    zeilen.push({ zellen: [tagLang(d)], gruppe: true });
    for (const x of amTag) zeilen.push(...probeZeilen(daten, x));
  }
  const kwJahr = t.tagPlus(start, 3).slice(0, 4);
  const bloecke = [
    { art: "ueberschrift", text: `Probeplan KW ${kw} – ${fuer}` },
    { art: "text", text: `${daten.name} · ${wochenTitel(start)}` },
    { art: "klein", text: hinweisZeile(optionen, stand) },
    { art: "abstand" },
  ];
  if (zeilen.length) bloecke.push({ art: "tabelle", spalten: SPALTEN, zeilen });
  else bloecke.push({ art: "text", text: "In dieser Woche ist keine Probe geplant." });
  return {
    dok: { titel: `Probeplan KW ${kw}`, kopfzeile: `${daten.name} · Probeplan KW ${kw} (${wochenTitel(start)}) – ${fuer} · Stand ${datumDeutsch(stand)}`, quer: true, bloecke },
    name: `Probeplan ${kwJahr}-KW${String(kw).padStart(2, "0")} ${fuer} ${daten.name}`,
    anzahl: proben.length,
  };
}

/**
 * Wer soll das Blatt bekommen? Alle Beteiligten der Proben auf dem Blatt –
 * dazu alle aus Blöcken und „ganze Probe“ (nach einer Umbesetzung steht
 * jemand aus einer Szene evtl. noch nicht bei der Probe). -> Set von person_id
 */
export function empfaengerIds(daten, von, bis, produktionId = null, optionen = OPTIONEN_STANDARD) {
  const ids = new Set();
  for (const x of probenFuer(daten, von, bis, produktionId, optionen)) {
    for (const p of t.beteiligteAufloesen(daten, x.beteiligte).personen) ids.add(p.id);
    if (x.status === "abgesagt") continue;
    const plan = pp.probeplanFinden(daten, x.id);
    for (const z of pp.abruf(daten, x, plan).personen) ids.add(z.person.id);
  }
  return ids;
}
