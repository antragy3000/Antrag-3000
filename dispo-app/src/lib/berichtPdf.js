// Berichte als PDF (Etappe D2c-2): ein einzelner Proben- oder Abendbericht
// und die Zuschauer-Übersicht eines Zeitraums.
//
// Wie bei Dispo und Spielplan zwei Stufen:
// 1. Die Modell-Funktionen wählen aus, was aufs Blatt darf (POSITIV-LISTE).
// 2. Die Dok-Funktionen lesen NUR dieses Modell.
//
// Aufs Blatt dürfen: Datum, Uhrzeit, Termin-Titel, Produktion, Raum, die
// Berichts-Angaben selbst und Rufnamen (wer fehlte / später kam).
// NIE: volle Namen, Kontakte, Sperrtermine und ihre Gründe, die interne
// Notiz und den Hinweis des Termins, Warnungen und ihre Begründungen.
// Die Blätter sind für die Leitung gedacht – darum steht das oben drauf.
import { datumDeutsch, datumGueltig } from "./bestand.js";
import * as t from "./termine.js";
import { tagLang } from "./plan.js";
import * as r from "./berichte.js";
import * as pub from "./publikum.js";

const geaendertText = (iso) => (datumGueltig(String(iso ?? "").slice(0, 10)) ? datumDeutsch(iso.slice(0, 10)) : "");
const spanne = (von, bis) => (von && bis ? `${von}–${bis}` : von ? `ab ${von}` : bis ? `bis ${bis}` : "");

/** Ein Bericht -> Modell (oder null, wenn es ihn nicht gibt). */
export function berichtModell(daten, terminId, { stand }) {
  const termin = (daten.termine ?? []).find((x) => x.id === terminId);
  const b = r.berichtFinden(daten, terminId);
  if (!termin || !b) return null;
  const rufname = (id) => (daten.personen ?? []).find((p) => p.id === id)?.rufname ?? "";
  const kopf = {
    art: b.art,
    artText: r.berichtArtText(b.art),
    organisation: daten.name,
    stand: datumDeutsch(stand),
    geaendert: geaendertText(b.geaendert_am),
    tag: tagLang(termin.datum),
    datum: termin.datum,
    titel: t.terminTitel(daten, termin),
    geplant: t.zeitText(termin),
    raum: t.raumText(daten, termin.raum_id),
    status: termin.status === "fest" ? "" : t.statusText(termin.status),
  };
  if (b.art === "abend") {
    return {
      ...kopf,
      ablauf: [
        ["Einlass", b.einlass],
        ["Beginn", b.beginn],
        ["Pause", spanne(b.pause_von, b.pause_bis)],
        ["Ende", b.ende],
      ].filter(([, w]) => w),
      zuschauer: Number.isInteger(b.zuschauer) ? b.zuschauer : null,
      rollstuhl: Number.isInteger(b.rollstuhl) ? b.rollstuhl : null,
      vorkommnisse: b.vorkommnisse,
    };
  }
  return {
    ...kopf,
    zeit: spanne(b.von, b.bis),
    geprobt: b.geprobt,
    fehlten: b.abwesend.filter((a) => a.wie === "fehlte").map((a) => rufname(a.person_id)).filter(Boolean),
    spaeter: b.abwesend.filter((a) => a.wie === "spaeter").map((a) => rufname(a.person_id)).filter(Boolean),
    punkte: b.punkte.map((p) => ({ text: p.text, erledigt: p.erledigt })),
  };
}

const ZWEI_SPALTEN = [
  { titel: "", breite: 30 },
  { titel: "", breite: 70 },
];

/** Modell eines Berichts -> PDF-Beschreibung. */
export function berichtDok(m) {
  const ort = [m.titel, `geplant ${m.geplant}`, m.raum].filter(Boolean).join(" · ");
  const bloecke = [
    { art: "ueberschrift", text: `${m.artText} – ${m.tag}` },
    { art: "text", text: ort + (m.status ? ` (Termin ${m.status})` : "") },
    { art: "klein", text: `${m.organisation} · intern, nur für die Leitung${m.geaendert ? ` · zuletzt geändert ${m.geaendert}` : ""} · Stand ${m.stand}` },
    { art: "abstand" },
  ];
  if (m.art === "abend") {
    const zeilen = m.ablauf.map(([was, wert]) => ({ zellen: [was, wert] }));
    zeilen.push({ zellen: ["Zuschauer:innen", m.zuschauer === null ? "nicht eingetragen" : String(m.zuschauer)] });
    if (m.rollstuhl !== null) zeilen.push({ zellen: ["davon auf Rollstuhlplätzen", String(m.rollstuhl)] });
    bloecke.push({ art: "tabelle", spalten: [{ titel: "Ablauf", breite: 30 }, { titel: "", breite: 70 }], zeilen });
    bloecke.push({ art: "abstand" }, { art: "zwischen", text: "Vorkommnisse" }, { art: "text", text: m.vorkommnisse || "keine" });
    return { titel: `${m.artText} ${datumDeutsch(m.datum)}`, kopfzeile: `${m.organisation} · ${m.artText} ${datumDeutsch(m.datum)}`, quer: false, bloecke };
  }
  bloecke.push({
    art: "tabelle",
    spalten: ZWEI_SPALTEN.map((s, i) => ({ ...s, titel: i === 0 ? "Probe" : "" })),
    zeilen: [
      { zellen: ["Tatsächlich", m.zeit || "nicht eingetragen"] },
      { zellen: ["Fehlten", m.fehlten.join(", ") || "niemand"] },
      { zellen: ["Kamen später", m.spaeter.join(", ") || "niemand"] },
    ],
  });
  bloecke.push({ art: "abstand" }, { art: "zwischen", text: "Was wurde geprobt?" }, { art: "text", text: m.geprobt || "nicht eingetragen" });
  bloecke.push({ art: "abstand" }, { art: "zwischen", text: "Offene Punkte" });
  if (m.punkte.length) {
    bloecke.push({
      art: "tabelle",
      spalten: [{ titel: "Punkt", breite: 80 }, { titel: "Stand", breite: 20 }],
      zeilen: m.punkte.map((p) => ({ zellen: [p.text, p.erledigt ? "erledigt" : "offen"] })),
    });
  } else {
    bloecke.push({ art: "text", text: "keine" });
  }
  return { titel: `${m.artText} ${datumDeutsch(m.datum)}`, kopfzeile: `${m.organisation} · ${m.artText} ${datumDeutsch(m.datum)}`, quer: false, bloecke };
}

/**
 * Zuschauer-Übersicht: alle festen Vorstellungen im Zeitraum bis heute –
 * mit Zahl aus dem Abendbericht, sonst „fehlt“. Für Leitung und später
 * den Sachbericht (Antrag 3000).
 */
export function uebersichtModell(daten, { von, bis, heute, stand }) {
  const vorstellungen = t
    .sortiert(daten.termine)
    .filter((x) => x.art === "vorstellung" && x.status === "fest" && x.datum >= von && x.datum <= bis && x.datum <= heute)
    .map((x) => {
      const b = r.berichtFinden(daten, x.id);
      const abend = b?.art === "abend" ? b : null;
      return {
        tag: tagLang(x.datum),
        zeit: x.von,
        titel: t.terminTitel(daten, x),
        raum: t.raumText(daten, x.raum_id),
        angebote: pub.angeboteText(x.barrierefrei),
        bericht: !!abend,
        zuschauer: Number.isInteger(abend?.zuschauer) ? abend.zuschauer : null,
        rollstuhl: Number.isInteger(abend?.rollstuhl) ? abend.rollstuhl : null,
      };
    });
  const mitZahl = vorstellungen.filter((v) => v.zuschauer !== null);
  return {
    organisation: daten.name,
    zeitraum: `${datumDeutsch(von)} – ${datumDeutsch(bis)}`,
    stand: datumDeutsch(stand),
    vorstellungen,
    summe: {
      vorstellungen: vorstellungen.length,
      mitZahl: mitZahl.length,
      zuschauer: mitZahl.reduce((s, v) => s + v.zuschauer, 0),
      rollstuhl: mitZahl.reduce((s, v) => s + (v.rollstuhl ?? 0), 0),
      mitAngebot: vorstellungen.filter((v) => v.angebote).length,
    },
  };
}

/** Modell der Übersicht -> PDF-Beschreibung. */
export function uebersichtDok(m) {
  const s = m.summe;
  const fehlen = s.vorstellungen - s.mitZahl;
  const bloecke = [
    { art: "ueberschrift", text: "Zuschauer-Übersicht" },
    { art: "text", text: `${m.organisation} · ${m.zeitraum}` },
    { art: "klein", text: `Feste Vorstellungen bis zum Stand ${m.stand}, Zahlen aus den Abendberichten.${fehlen ? ` Bei ${fehlen} ${fehlen === 1 ? "Vorstellung fehlt" : "Vorstellungen fehlt"} die Zahl noch.` : ""}` },
    { art: "abstand" },
  ];
  if (!m.vorstellungen.length) {
    bloecke.push({ art: "text", text: "In diesem Zeitraum gab es keine festen Vorstellungen." });
  } else {
    bloecke.push({
      art: "tabelle",
      spalten: [
        { titel: "Wann", breite: 22 },
        { titel: "Vorstellung", breite: 28 },
        { titel: "Wo", breite: 18 },
        { titel: "Barrierefrei", breite: 18 },
        { titel: "Zuschauer", breite: 14 },
      ],
      zeilen: [
        ...m.vorstellungen.map((v) => ({
          zellen: [
            `${v.tag}\n${v.zeit}`,
            v.titel,
            v.raum || "–",
            v.angebote || "–",
            v.zuschauer === null ? (v.bericht ? "ohne Zahl" : "fehlt") : `${v.zuschauer}${v.rollstuhl ? `\ndavon ${v.rollstuhl} Rollstuhl` : ""}`,
          ],
        })),
        { zellen: ["Zusammen", `${s.vorstellungen} ${s.vorstellungen === 1 ? "Vorstellung" : "Vorstellungen"}`, "", `${s.mitAngebot} mit Angebot`, `${s.zuschauer}${s.rollstuhl ? `\ndavon ${s.rollstuhl} Rollstuhl` : ""}`], fett: true },
      ],
    });
  }
  return { titel: `Zuschauer-Übersicht ${m.zeitraum}`, kopfzeile: `${m.organisation} · Zuschauer-Übersicht ${m.zeitraum} · Stand ${m.stand}`, quer: false, bloecke };
}
