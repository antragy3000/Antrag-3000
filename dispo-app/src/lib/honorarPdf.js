// Honorare und Gagen als PDF (Etappe D2e-2) – für die Leitung.
//
// Wie bei den anderen Ausgaben zwei Stufen:
// 1. geldModell wählt aus, was aufs Blatt darf (POSITIV-LISTE).
// 2. geldDok liest NUR dieses Modell.
//
// Aufs Blatt dürfen: Rufname, die Posten (Art, Menge, Satz), Zeitraum,
// Vertragsstand, Beträge und Summen, „abgerechnet am“ (D5-9: dann gelten
// Betrag, Zeitraum und Posten-Text der eingefrorenen Abrechnung); bei Gagen Gastspiel, Zeitraum,
// Richtung (bekommen / zahlen), Reisekosten, Vertragsstand.
// NIE: die Notizen zu Honorar und Gage, volle Namen, Kontakte, Termine im
// Einzelnen, Sperrgründe. Oben steht „vertraulich – nur für die Leitung“.
import { datumDeutsch } from "./bestand.js";
import * as h from "./honorare.js";
import * as ga from "./gagen.js";
import * as g from "./gastspiele.js";

const zeitraumText = (von, bis) => (von && bis ? (von === bis ? datumDeutsch(von) : `${datumDeutsch(von)} – ${datumDeutsch(bis)}`) : "–");

/** -> Modell. produktionId = null: alle Produktionen. */
export function geldModell(daten, { produktionId = null, stand }) {
  const prod = produktionId ? (daten.produktionen ?? []).find((p) => p.id === produktionId) : null;
  const gruppen = h.uebersicht(daten, { produktionId }).filter((x) => x.zeilen.length).map((x) => ({
    titel: x.produktion.titel,
    zeilen: x.zeilen.map((z) => ({
      rufname: z.person?.rufname ?? "?",
      vereinbarung: z.text + (z.eigeneMenge ? " *" : ""),
      zeitraum: zeitraumText(z.von, z.bis),
      vertrag: h.vertragText(z.h.vertrag),
      vertragFehlt: z.vertragFehlt,
      abgerechnet: z.a ? datumDeutsch(z.a.am) : "",
      betrag: z.betrag,
    })),
    summe: x.summe,
  }));
  const gagen = (daten.gagen ?? [])
    .map((x) => ({ x, gs: (daten.gastspiele ?? []).find((s) => s.id === x.gastspiel_id) }))
    .filter(({ gs }) => gs && (!produktionId || gs.produktion_id === produktionId))
    .map(({ x, gs }) => {
      const sp = g.gastspielSpanne(daten, gs.id);
      return {
        gastspiel: gs.name,
        zeitraum: sp ? zeitraumText(sp.von, sp.bis) : "–",
        sortierung: sp?.von ?? "9999",
        richtung: ga.richtung(daten, x),
        gage: x.betrag_cent,
        reise: ga.reisekostenText(x.reisekosten),
        vertrag: h.vertragText(x.vertrag),
        gesamt: ga.gesamt(x),
      };
    })
    .sort((a, b) => a.sortierung.localeCompare(b.sortierung) || a.gastspiel.localeCompare(b.gastspiel, "de"));
  return {
    organisation: daten.name,
    umfang: prod ? `„${prod.titel}“` : "alle Produktionen",
    stand: datumDeutsch(stand),
    gruppen,
    gagen,
    summen: {
      honorare: gruppen.reduce((s, x) => s + x.summe, 0),
      einnahmen: gagen.filter((x) => x.richtung === "einnahme").reduce((s, x) => s + x.gesamt, 0),
      ausgaben: gagen.filter((x) => x.richtung === "ausgabe").reduce((s, x) => s + x.gesamt, 0),
    },
    eigeneMenge: gruppen.some((x) => x.zeilen.some((z) => z.vereinbarung.endsWith(" *"))),
    abgerechnet: gruppen.some((x) => x.zeilen.some((z) => z.abgerechnet)),
  };
}

/** Modell -> PDF-Beschreibung (Querformat: die Posten brauchen Platz). */
export function geldDok(m) {
  const bloecke = [
    { art: "ueberschrift", text: "Honorare und Gagen" },
    { art: "text", text: `${m.organisation} · ${m.umfang}` },
    {
      art: "klein",
      text: `Vertraulich – nur für die Leitung. Stand ${m.stand}. Mengen aus festen Terminen${m.abgerechnet ? "; abgerechnete Honorare mit dem Betrag vom Tag der Abrechnung" : ""}${m.eigeneMenge ? "; * = eigene Menge statt der gezählten" : ""}. Reisekosten nach Beleg sind in den Summen nicht enthalten.`,
    },
  ];
  // Summen OBEN: dort sieht man sie zuerst, und sie rutschen nicht allein
  // auf eine neue Seite.
  const su = m.summen;
  const summen = [
    m.gruppen.length ? `Honorare zusammen: ${h.euro(su.honorare)}` : "",
    su.einnahmen ? `Gagen, die ihr bekommt: ${h.euro(su.einnahmen)}` : "",
    su.ausgaben ? `Gagen, die ihr zahlt: ${h.euro(su.ausgaben)}` : "",
  ].filter(Boolean);
  if (summen.length) bloecke.push({ art: "text", text: summen.join("   ·   ") + (su.einnahmen || su.ausgaben ? " (Gagen mit Reisekosten-Pauschalen)" : "") });
  bloecke.push({ art: "abstand" });
  if (!m.gruppen.length && !m.gagen.length) {
    bloecke.push({ art: "text", text: "Noch keine Honorare oder Gagen eingetragen." });
  }
  for (const x of m.gruppen) {
    bloecke.push(
      { art: "zwischen", text: `Honorare „${x.titel}“` },
      {
        art: "tabelle",
        spalten: [
          { titel: "Person", breite: 14 },
          { titel: "Vereinbarung", breite: 31 },
          { titel: "Zeitraum", breite: 17 },
          { titel: "Vertrag", breite: 17 },
          { titel: "Abgerechnet", breite: 11 },
          { titel: "Betrag", breite: 12 },
        ],
        zeilen: [
          ...x.zeilen.map((z) => ({ zellen: [z.rufname, z.vereinbarung || "–", z.zeitraum, z.vertragFehlt ? `${z.vertrag} – FEHLT` : z.vertrag, z.abgerechnet || "–", h.euro(z.betrag)] })),
          { zellen: ["Zusammen", "", "", "", "", h.euro(x.summe)], fett: true },
        ],
      },
      { art: "abstand" },
    );
  }
  if (m.gagen.length) {
    bloecke.push(
      { art: "zwischen", text: "Gagen aus Gastspielen" },
      {
        art: "tabelle",
        spalten: [
          { titel: "Gastspiel", breite: 20 },
          { titel: "Zeitraum", breite: 18 },
          { titel: "Richtung", breite: 12 },
          { titel: "Gage", breite: 12 },
          { titel: "Reisekosten", breite: 22 },
          { titel: "Vertrag", breite: 18 },
        ],
        zeilen: m.gagen.map((x) => ({ zellen: [x.gastspiel, x.zeitraum, ga.richtungText(x.richtung), h.euro(x.gage), x.reise, x.vertrag] })),
      },
    );
  }
  if (bloecke.at(-1).art === "abstand") bloecke.pop();
  return { titel: "Honorare und Gagen", kopfzeile: `${m.organisation} · Honorare und Gagen (${m.umfang}) · vertraulich · Stand ${m.stand}`, quer: true, bloecke };
}

export const geldDateiname = (m, datum) => `Honorare und Gagen ${datum} ${m.umfang.replace(/[„“]/g, "")}`;
