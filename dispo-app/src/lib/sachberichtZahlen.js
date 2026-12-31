// Zahlen für den Sachbericht in Antrag 3000 (D5-7, Weg 3) – reine Logik ohne
// Fenster, darum mit `npm test` prüfbar (tests/sachberichtZahlen-test.mjs).
//
// WAS: Am verknüpften Zeitraum zählt Dispo, was in Antrag 3000 in den
// Sachbericht gehört: Vorstellungen, Zuschauer, Orte, Barrierefreiheit,
// Probenzeitraum. Der Mensch sieht vorher eine Vorschau und schickt selbst ab.
// Die Nachricht geht verschlüsselt in das Postfach von Antrag 3000 auf
// DEMSELBEN Computer (postfach.rs) – nie übers Netz (CLAUDE.md Prinzip 1).
//
// POSITIVLISTE (Bauplan §4.2): Im Manifest steht NUR, was `manifestBauen`
// hier ausdrücklich hineinschreibt. Nie dabei: Personen und Namen, Honorare,
// Gagen, Vorkommnisse, Probenberichte, Termin-Notiz/-Titel/-Hinweis,
// Kontakte, Sperrgründe, Adressen, Rollstuhl-Zahlen. Der Test prüft das mit
// GEHEIM-Markern UND mit der genauen Liste der Felder auf jeder Ebene.
//
// ZÄHLREGEL:
//   - nur FESTE Termine (Entwürfe und Abgesagtes nie),
//   - Datum innerhalb von–bis des Zeitraums,
//   - Produktion: die am Zeitraum angehakten (zeitraum.antrag.produktionen).
//     Ist keine angehakt, zählen ALLE Vorstellungen im Zeitraum – das sagt
//     die Vorschau deutlich dazu.
//   - „gespielt“ = vor dem Stand-Tag oder schon mit Abendbericht; sonst
//     „geplant“. Zuschauer nur aus Abendberichten (fehlt = null).

import { antragVon, GEKOPPELT } from "./verbindungen.js";
import { eingangVon } from "./antragEingang.js";
import { raumFinden } from "./termine.js";
import { ANGEBOTE, SPRACHEN } from "./publikum.js";

export const FORMAT = "dispo3000-zahlen";
export const VERSION = 1;

// Längen und Mengen, die Antrag 3000 (D5-8) beim Empfangen streng prüfen
// darf – hier wird vorher gekürzt, damit nie eine Nachricht verworfen wird.
export const MAX = { name: 200, ort: 300, text: 120, liste: 1000 };

const PROBEN = ["probe", "endprobe"];
const kurz = (v, max) => [...String(v ?? "").replace(/\s+/g, " ").trim()].slice(0, max).join("");
const ganz = (n) => Number.isInteger(n) && n >= 0;

/** Die verknüpften Zeiträume (für den Knopf): nicht archiviert, mit Antrag-Projekt. */
export const zeitraumZahlenMoeglich = (daten, z) => !!z?.antrag && !z.archiviert && antragVon(daten)?.status === GEKOPPELT;

/** Welche Produktionen zählen? -> { alle, produktionen: [{id, name}] } (tote Kennungen fallen weg). */
export function zaehlProduktionen(daten, z) {
  const ids = z?.antrag?.produktionen ?? [];
  const produktionen = ids
    .map((id) => (daten.produktionen ?? []).find((p) => p.id === id))
    .filter(Boolean)
    .map((p) => ({ id: p.id, name: kurz(p.titel, MAX.name) }));
  return { alle: produktionen.length === 0, produktionen };
}

/** Einzelne Barrierefreiheits-Texte einer Vorstellung, z. B. ["Audiodeskription", "Übertitel Englisch"]. */
export function angebotTexte(bf) {
  const raus = [];
  for (const k of bf?.angebote ?? []) {
    const a = ANGEBOTE.find((x) => x.k === k);
    if (!a) continue;
    if (k === "uebertitel") {
      const sprachen = (bf.sprachen ?? []).map((s) => SPRACHEN.find((x) => x.k === s)?.text).filter(Boolean);
      if (bf.uebertitel) sprachen.push(bf.uebertitel);
      if (!sprachen.length) raus.push("Übertitel");
      for (const s of sprachen) raus.push(kurz(`Übertitel ${s}`, MAX.text));
    } else {
      // Tastführung ohne Uhrzeit: die gehört nicht in den Sachbericht.
      raus.push(a.text);
    }
  }
  return [...new Set(raus)];
}

/** Ort einer Vorstellung: { spielstaette, raum } – Raum, sonst Spielstätte bzw. Name des Gastspiels. */
function ortVon(daten, t) {
  const r = raumFinden(daten, t.raum_id);
  if (r) return { spielstaette: kurz(r.spielstaette.name, MAX.name), raum: kurz(r.raum.name, MAX.name) };
  const g = (daten.gastspiele ?? []).find((x) => x.id === t.gastspiel_id);
  if (g) {
    const s = (daten.spielstaetten ?? []).find((x) => x.id === g.spielstaette_id);
    return { spielstaette: kurz(s?.name || g.name, MAX.name), raum: "" };
  }
  return { spielstaette: "", raum: "" };
}

const nachDatum = (a, b) => a.datum.localeCompare(b.datum) || (a.von ?? "").localeCompare(b.von ?? "") || a.id.localeCompare(b.id);

/**
 * Alles zählen. -> { regel, vorstellungen, zuschauer, orte, barrierefreiheit,
 * proben, hinweise } – `hinweise` nur für die Vorschau, nie im Manifest.
 */
export function zahlenBerechnen(daten, z, heute) {
  const { alle, produktionen } = zaehlProduktionen(daten, z);
  const ids = new Set(produktionen.map((p) => p.id));
  const imZeitraum = (t) => t.datum >= z.von && t.datum <= z.bis && (alle || ids.has(t.produktion_id));
  const termine = (daten.termine ?? []).filter(imZeitraum);
  const fest = termine.filter((t) => t.status === "fest");
  const vor = fest.filter((t) => t.art === "vorstellung").sort(nachDatum);
  const abend = new Map((daten.berichte ?? []).filter((b) => b.art === "abend").map((b) => [b.termin_id, b]));
  const titel = new Map((daten.produktionen ?? []).map((p) => [p.id, kurz(p.titel, MAX.name)]));

  const liste = [];
  const orte = new Map();
  const bf = new Map();
  let gespielt = 0;
  let summe = 0;
  let mitZahl = 0;
  let ohneOrt = 0;
  for (const t of vor) {
    const b = abend.get(t.id);
    const istGespielt = t.datum < heute || !!b;
    const zahl = b && ganz(b.zuschauer) ? b.zuschauer : null;
    if (istGespielt) {
      gespielt++;
      if (zahl !== null) (mitZahl++, (summe += zahl));
    }
    const o = ortVon(daten, t);
    if (o.spielstaette) {
      const e = orte.get(o.spielstaette) ?? { name: o.spielstaette, raeume: [], vorstellungen: 0 };
      e.vorstellungen++;
      if (o.raum && !e.raeume.includes(o.raum)) e.raeume.push(o.raum);
      orte.set(o.spielstaette, e);
    } else ohneOrt++;
    const angebote = angebotTexte(t.barrierefrei);
    for (const a of angebote) bf.set(a, (bf.get(a) ?? 0) + 1);
    if (liste.length < MAX.liste) {
      liste.push({
        termin_id: t.id,
        datum: t.datum,
        beginn: typeof t.von === "string" ? t.von : "",
        produktion: titel.get(t.produktion_id) ?? "",
        ort: kurz([o.spielstaette, o.raum].filter(Boolean).join(", "), MAX.ort),
        stadt: "",
        zuschauer: zahl,
        angebote,
      });
    }
  }

  const probentage = [...new Set(fest.filter((t) => PROBEN.includes(t.art)).map((t) => t.datum))].sort();
  const entwuerfe = termine.filter((t) => t.art === "vorstellung" && t.status === "entwurf").length;

  const hinweise = [];
  if (alle) hinweise.push("Am Zeitraum ist keine Produktion angehakt – gezählt werden alle Vorstellungen und Proben im Zeitraum.");
  if (gespielt - mitZahl) hinweise.push(`${gespielt - mitZahl} gespielte ${gespielt - mitZahl === 1 ? "Vorstellung hat" : "Vorstellungen haben"} noch keine Zuschauerzahl (Abendbericht).`);
  if (ohneOrt) hinweise.push(`${ohneOrt} ${ohneOrt === 1 ? "Vorstellung hat" : "Vorstellungen haben"} keinen Ort.`);
  if (entwuerfe) hinweise.push(`${entwuerfe} ${entwuerfe === 1 ? "Vorstellung ist" : "Vorstellungen sind"} noch Entwurf und ${entwuerfe === 1 ? "zählt" : "zählen"} nicht mit.`);
  const e = eingangVon(daten);
  if (e && !e.projekte.some((p) => p.id === z.antrag.projekt_id))
    hinweise.push("Das Projekt kommt im letzten Stand aus Antrag 3000 nicht mehr vor (archiviert oder gelöscht?). Antrag 3000 nimmt die Zahlen dann womöglich nicht an.");

  return {
    regel: { alle, produktionen, von: z.von, bis: z.bis },
    vorstellungen: { anzahl: vor.length, gespielt, geplant: vor.length - gespielt, liste },
    zuschauer: { summe: mitZahl ? summe : null, mit_zahl: mitZahl, ohne_zahl: gespielt - mitZahl },
    orte: [...orte.values()].sort((a, b) => b.vorstellungen - a.vorstellungen || a.name.localeCompare(b.name, "de")),
    barrierefreiheit: [...bf.entries()].map(([text, vorstellungen]) => ({ text, vorstellungen })),
    proben: { von: probentage[0] ?? null, bis: probentage.at(-1) ?? null, probentage: probentage.length },
    hinweise,
  };
}

/**
 * Das Manifest – genau diese Felder, nichts sonst (Positivliste).
 * organisation = {id, name} der Dispo-Organisation; app = {name, version}.
 */
export function manifestBauen(daten, z, { heute, jetzt, uebergabeId, organisation, app }) {
  const r = zahlenBerechnen(daten, z, heute);
  return {
    format: FORMAT,
    version: VERSION,
    uebergabe_id: uebergabeId,
    erstellt_am: jetzt,
    app: { name: "Dispo 3000", version: kurz(app?.version, 40) },
    organisation: { id: kurz(organisation?.id, MAX.name), name: kurz(organisation?.name, MAX.name) },
    projekt_id: z.antrag.projekt_id,
    zeitraum: { id: z.id, name: kurz(z.name, MAX.name), von: z.von, bis: z.bis },
    produktionen: r.regel.produktionen,
    stand: heute,
    vorstellungen: r.vorstellungen,
    zuschauer: r.zuschauer,
    orte: r.orte,
    barrierefreiheit: r.barrierefreiheit,
    proben: r.proben,
    dateien: [],
  };
}

/**
 * Senden: Manifest bauen und über Rust ins Postfach von Antrag 3000 legen.
 * aufruf = invoke (im Test eine Attrappe). -> Dateiname
 */
export async function senden(daten, zeitraumId, { aufruf, ...rest }) {
  const k = antragVon(daten);
  if (k?.status !== GEKOPPELT) throw new Error("Dispo ist nicht mit Antrag 3000 gekoppelt (Einstellungen › Verbindungen).");
  const z = (daten.zeitraeume ?? []).find((x) => x.id === zeitraumId);
  if (!z?.antrag) throw new Error("Dieser Zeitraum ist mit keinem Projekt aus Antrag 3000 verknüpft.");
  const manifest = manifestBauen(daten, z, rest);
  return aufruf("antrag_zahlen_senden", { kopplungId: k.kopplung_id, schluessel: k.schluessel, manifest: JSON.stringify(manifest) });
}
