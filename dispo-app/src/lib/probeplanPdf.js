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

// Offene Rollen der eigenen Produktion ohne den (schon genannten) Titel – wie in ausgabe.js.
function ohneEigenenTitel(daten, x, offen) {
  const prod = daten.produktionen.find((p) => p.id === x.produktion_id);
  return prod ? offen.map((o) => o.replace(` („${prod.titel}“)`, "")) : offen;
}

// Aufbau je Probe (Nutzer 12.12.2026): Die Probe selbst ist eine Überschrift
// über die ganze Breite (Tag, Zeit, Ort) – nicht eine Tabellenzeile wie die
// Blöcke, sonst sähe „10:00–16:00“ aus wie ein weiterer Block. In der
// Zeit-Spalte stehen nur die Zeiten der Blöcke.
// Achtung: Die Zellen-Texte gehen in versand.fingerabdruck ein (Vermerk
// „seitdem geändert“) – das Format nicht nebenbei ändern.

/**
 * Überschrift einer Probe, mit dem Hinweis zur Probe am Ende:
 * "Montag, 18.01.2027 · Probe 10:00–16:00 · Der Sturm · Probebühne 1 · Haus am Fluss · Hinweis: Bitte pünktlich"
 */
function probeUeberschrift(daten, x, mitProduktion) {
  const prod = mitProduktion ? daten.produktionen.find((p) => p.id === x.produktion_id) : null;
  const marke = x.status === "abgesagt" ? "ABGESAGT – " : x.status === "entwurf" ? "(Entwurf) " : "";
  const hinweis = (x.hinweis ?? "").replace(/\s+/g, " ").trim();
  const teile = [tagLang(x.datum), `${marke}${t.artText(x.art)} ${t.zeitText(x)}`, prod?.titel, x.titel, t.raumText(daten, x.raum_id), hinweis && `Hinweis: ${hinweis}`];
  return { zellen: [teile.filter(Boolean).join(" · ")], gruppe: true };
}

/**
 * Wer die ganze Probe da ist: die bei „die ganze Probe da“ (plan.ganz) und
 * alle Beteiligten, die in keinem Block stehen. Sie stehen in JEDEM Block
 * mit – eine eigene Zeile „die ganze Probe da“ gibt es nicht (Nutzer 12.12.2026).
 */
function immerDa(daten, x, plan) {
  const g = pp.ganzPersonen(daten, plan);
  const ohne = pp.abruf(daten, x, plan).ohne.filter((p) => !g.personen.some((q) => q.id === p.id));
  return { personen: [...g.personen, ...ohne], offen: g.offen };
}

const nachRufname = (p, q) => p.rufname.localeCompare(q.rufname, "de");

/** Eine Zeile je Block – NUR die freigegebenen Felder (nie b.notiz). Dazu alle, die immer da sind. */
function blockZeile(daten, x, b, immer) {
  const zeit = pp.blockZeit(b);
  if (b.art === "pause") return { zellen: [zeit, ["Pause", b.inhalt].filter(Boolean).join(" – "), "", b.hinweis || ""] };
  const szenen = (b.szenen ?? []).map((sid) => pp.szeneName(daten, x.produktion_id, sid)).join(", ");
  const r = pp.blockPersonen(daten, x, b);
  const personen = [...r.personen, ...immer.personen.filter((p) => !r.personen.some((q) => q.id === p.id))].sort(nachRufname);
  const offen = [...new Set([...ohneEigenenTitel(daten, x, r.offen), ...immer.offen])];
  return { zellen: [zeit, [szenen, b.inhalt].filter(Boolean).join("\n") || "–", werText(personen, offen) || "–", b.hinweis || ""] };
}

/**
 * Anwesenheitszeiten (im Code „Abruf“) als eine Zeile: Personen mit
 * derselben Zeit zusammen. Wer bei der Probe ist, aber in keinem Block
 * steht, ist die ganze Probe da (Nutzer 12.12.2026):
 * "10:00–14:00 (ganze Probe): Ana, Kim\n10:30–12:00: Ben\n12:45–14:00: Dora"
 * Niemand da: null.
 */
function abrufZeile(daten, x, plan) {
  const a = pp.abruf(daten, x, plan);
  const ganzeZeit = `${x.von}–${x.bis}`;
  const je = new Map([[ganzeZeit, []]]); // die ganze Probe zuerst – sie beginnt am frühesten
  for (const z of a.personen) {
    const k = `${z.von}–${z.bis}`;
    je.set(k, [...(je.get(k) ?? []), z.person]);
  }
  je.get(ganzeZeit).push(...a.ohne);
  const zeilen = [...je]
    .filter(([, leute]) => leute.length)
    .map(([zeit, leute]) => {
      const namen = rufnamen([...leute].sort(nachRufname));
      return zeit === ganzeZeit ? `${zeit} (ganze Probe): ${namen}` : `${zeit}: ${namen}`;
    });
  return zeilen.length ? { zellen: ["", "Anwesenheitszeiten", zeilen.join("\n"), ""] } : null;
}

/** Blöcke in zeitlicher Folge (auch über Mitternacht richtig). */
function bloeckeSortiert(x, plan) {
  const gut = (plan?.bloecke ?? []).filter((b) => t.zeitGueltig(b.von) && t.zeitGueltig(b.bis));
  return gut.map((b) => ({ b, s: pp.blockSpanne(x, b) })).sort((m, n) => m.s.beginn - n.s.beginn || m.s.ende - n.s.ende).map((m) => m.b);
}

/**
 * Alle Zeilen einer Probe: Überschrift (mit Hinweis zur Probe), Blöcke,
 * Anwesenheitszeiten. Ohne Blöcke bzw. abgesagt: eine Zeile mit allen
 * Beteiligten. mitProduktion: Titel der Produktion in der Überschrift (nur
 * beim Blatt für alle Produktionen nötig).
 */
export function probeZeilen(daten, x, mitProduktion = true) {
  const plan = pp.probeplanFinden(daten, x.id);
  const zeilen = [probeUeberschrift(daten, x, mitProduktion)];
  const alle = () => {
    const r = t.beteiligteAufloesen(daten, [...(x.beteiligte ?? []), ...(x.status === "abgesagt" ? [] : (plan?.ganz ?? []))]);
    return werText(r.personen, ohneEigenenTitel(daten, x, r.offen)) || "–";
  };
  // Abgesagt: der Ablauf fällt mit aus.
  if (x.status === "abgesagt") return [...zeilen, { zellen: ["", "Fällt aus", alle(), ""] }];
  const bloecke = bloeckeSortiert(x, plan);
  if (!bloecke.some((b) => b.art !== "pause")) zeilen.push({ zellen: ["", "Noch kein Ablauf in Blöcken –\nalle die ganze Probe da", alle(), ""] });
  const immer = immerDa(daten, x, plan);
  zeilen.push(...bloecke.map((b) => blockZeile(daten, x, b, immer)));
  // Anwesenheitszeiten nur, wenn es Blöcke gibt – sonst sagt die Zeile oben alles.
  const anw = bloecke.some((b) => b.art !== "pause") ? abrufZeile(daten, x, plan) : null;
  if (anw) zeilen.push(anw);
  return zeilen;
}


const hinweisZeile = ({ entwuerfe, abgesagte }, stand) =>
  [
    `Stand: ${datumDeutsch(stand)}.`,
    entwuerfe ? "Feste Proben und Entwürfe („(Entwurf)“ = noch nicht fest)." : "Nur feste Proben.",
    abgesagte ? "ABGESAGT = fällt aus." : "",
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
  // Tage ohne Probe lässt das Blatt weg; jede Probe hat ihre eigene Überschrift (mit Tag).
  for (const x of proben) zeilen.push(...probeZeilen(daten, x, !produktionId));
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
