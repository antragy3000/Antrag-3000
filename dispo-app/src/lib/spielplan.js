// Öffentlicher Spielplan (Etappe D2b): für Website und Presse – als PDF,
// als Webseite (HTML) und als Tabelle (CSV).
//
// Das ist die ERSTE Ausgabe, die an die Öffentlichkeit geht. Darum zwei Stufen:
// 1. spielplanModell() wählt aus, was öffentlich sein darf (POSITIV-LISTE).
//    Nur Vorstellungen mit Status „fest“ (abgesagte auf Wunsch), die nicht
//    als „nicht öffentlich“ markiert sind. KEINE Personen (auch keine
//    Rufnamen), keine Hinweise für Mitwirkende, keine Notizen, keine Proben.
// 2. alsDok / alsHtml / alsCsv lesen NUR dieses Modell. Ein neues Feld im
//    Termin erscheint also nie „aus Versehen“ in der Presse-Datei.
//
// Was öffentlich ist (alles bewusst so eingetragen):
//   Datum, Uhrzeit, Produktion, Titel der Vorstellung, Raum · Spielstätte,
//   Adresse, Barrierefreiheit (Spielstätte, Raum, Vorstellung),
//   Inhaltshinweise, Dauer, Ticketlink und die öffentliche Ansprechperson
//   der Spielstätte für Fragen zur Barrierefreiheit.
import { datumDeutsch, datumGueltig, dauerText } from "./bestand.js";
import * as t from "./termine.js";
import { tagLang } from "./plan.js";
import * as pub from "./publikum.js";
import { sichereWebUrl } from "../../../src/lib/sicherheit.js";

export const OPTIONEN_STANDARD = { produktionen: null, abgesagte: false };

/** Welche Termine öffentlich gezeigt werden dürfen. */
export function oeffentlicheVorstellungen(daten, von, bis, { produktionen = null, abgesagte = false } = {}) {
  const auswahl = produktionen ? new Set(produktionen) : null;
  return t
    .sortiert(daten.termine)
    .filter((x) => x.art === "vorstellung" && x.oeffentlich !== false)
    .filter((x) => x.status === "fest" || (abgesagte && x.status === "abgesagt"))
    .filter((x) => x.datum >= von && x.datum <= bis)
    .filter((x) => !auswahl || auswahl.has(x.produktion_id));
}

function dauer(p) {
  if (!p?.dauer_min) return "";
  return `${dauerText(p.dauer_min)}${p.pause_min ? `, mit ${p.pause_min} min Pause` : p.pause_min === 0 ? ", ohne Pause" : ""}`;
}

/**
 * Das öffentliche Modell – die EINZIGE Stelle, die Daten auswählt.
 * -> { ueberschrift, zeitraum, stand, vorstellungen, produktionen, spielstaetten }
 */
export function spielplanModell(daten, { von, bis, ueberschrift, stand, ...optionen }) {
  const termine = oeffentlicheVorstellungen(daten, von, bis, optionen);
  const prodIds = [...new Set(termine.map((x) => x.produktion_id).filter(Boolean))];
  const raumIds = new Set(termine.map((x) => x.raum_id).filter(Boolean));
  const vorstellungen = termine.map((x) => {
    const p = daten.produktionen.find((q) => q.id === x.produktion_id);
    const ort = t.raumFinden(daten, x.raum_id);
    return {
      datum: x.datum,
      tag: tagLang(x.datum),
      beginn: x.von,
      ende: x.bis,
      zeit: t.zeitText(x),
      produktion: p?.titel ?? "",
      titel: x.titel,
      raum: ort?.raum.name ?? "",
      spielstaette: ort?.spielstaette.name ?? "",
      spielstaette_id: ort?.spielstaette.id ?? null,
      angebote: pub.angeboteText(x.barrierefrei),
      abgesagt: x.status === "abgesagt",
    };
  });
  const produktionen = prodIds
    .map((id) => daten.produktionen.find((p) => p.id === id))
    .filter(Boolean)
    .map((p) => ({
      titel: p.titel,
      dauer: dauer(p),
      inhaltshinweise: (p.inhaltshinweise ?? []).map(pub.inhaltText),
      ticketlink: sichereWebUrl(p.ticketlink) ?? "",
    }));
  const spielstaetten = daten.spielstaetten
    .filter((s) => s.raeume.some((r) => raumIds.has(r.id)))
    // Feste Reihenfolge – die Liste ist auf jedem Planungsrechner anders gereiht.
    .sort((a, b) => a.name.localeCompare(b.name, "de") || (a.id < b.id ? -1 : 1))
    .map((s) => ({
      name: s.name,
      adresse: s.adresse ?? "",
      merkmale: pub.merkmaleText(s.barrierefrei),
      raeume: s.raeume
        .filter((r) => raumIds.has(r.id))
        .map((r) => ({ name: r.name, plaetze: r.kapazitaet ?? null, merkmale: pub.raumMerkmaleText(r), rollstuhl: pub.rollstuhlText(r) })),
      anfahrt: s.barrierefrei?.anfahrt ?? "",
      kontakt: {
        name: s.barrierefrei?.kontakt?.name ?? "",
        telefon: s.barrierefrei?.kontakt?.telefon ?? "",
        email: s.barrierefrei?.kontakt?.email ?? "",
      },
    }));
  return {
    ueberschrift: ueberschrift || daten.name,
    zeitraum: `${datumDeutsch(von)} – ${datumDeutsch(bis)}`,
    stand: datumDeutsch(stand),
    vorstellungen,
    produktionen,
    spielstaetten,
  };
}

// ---- Auswahl (Seite „Spielplan“ und Fenster auf „Pläne & Versand“, H2c) ----
/** Nicht archivierte Zeiträume, der früheste zuerst. */
export const zeitraumListe = (daten) => daten.zeitraeume.filter((z) => !z.archiviert).sort((a, b) => a.von.localeCompare(b.von));

/**
 * Vorschlag: der Zeitraum, in dem heute liegt, sonst der nächste, sonst
 * 90 Tage ab heute. wahl = Kennung des Zeitraums oder "frei" (eigene Daten),
 * ohne = abgewählte Produktionen.
 */
export function auswahlVorschlag(daten, heute) {
  const alle = zeitraumListe(daten);
  const z = alle.find((x) => x.von <= heute && x.bis >= heute) ?? alle.find((x) => x.von > heute) ?? null;
  return { wahl: z?.id ?? "frei", von: z?.von ?? heute, bis: z?.bis ?? t.tagPlus(heute, 90), ueberschrift: daten.name, abgesagte: false, ohne: [] };
}

/**
 * Aus der Auswahl alles ableiten, was Seite und Fenster brauchen.
 * -> { gueltig, kandidaten, modell, fehlt, dateiname }
 *    kandidaten: Produktionen mit öffentlichen Vorstellungen im Zeitraum (zum Abwählen)
 *    fehlt: was im Zeitraum liegt, aber nicht öffentlich ist (nur Anzahlen)
 */
export function auswahlAuswerten(daten, { von, bis, ueberschrift, abgesagte, ohne }, heute) {
  if (!(datumGueltig(von) && datumGueltig(bis) && von <= bis)) return { gueltig: false, kandidaten: [], modell: null, fehlt: { entwurf: 0, intern: 0 }, dateiname: "" };
  const ids = new Set(oeffentlicheVorstellungen(daten, von, bis, { abgesagte }).map((x) => x.produktion_id));
  const kandidaten = daten.produktionen.filter((p) => ids.has(p.id));
  const produktionen = ohne.length ? kandidaten.filter((p) => !ohne.includes(p.id)).map((p) => p.id) : null;
  const modell = spielplanModell(daten, { von, bis, ueberschrift: ueberschrift.trim(), stand: heute, produktionen, abgesagte });
  const im = daten.termine.filter((x) => x.art === "vorstellung" && x.datum >= von && x.datum <= bis);
  const fehlt = { entwurf: im.filter((x) => x.status === "entwurf").length, intern: im.filter((x) => x.status === "fest" && x.oeffentlich === false).length };
  return { gueltig: true, kandidaten, modell, fehlt, dateiname: `Spielplan ${von} bis ${bis} ${modell.ueberschrift}` };
}

/** "2 Vorstellungen sind noch Entwurf; 1 Vorstellung ist als nicht öffentlich markiert" oder "". */
export function fehltText({ entwurf, intern }) {
  const zahl = (n) => (n === 1 ? "1 Vorstellung ist" : `${n} Vorstellungen sind`);
  return [entwurf ? `${zahl(entwurf)} noch Entwurf` : "", intern ? `${zahl(intern)} als nicht öffentlich markiert` : ""].filter(Boolean).join("; ");
}

const wasText = (v) => [`${v.abgesagt ? "ABGESAGT – " : ""}${v.produktion || "Vorstellung"}`, v.titel].filter(Boolean).join(" · ");
const kontaktText = (k) => [k.name, k.telefon, k.email].filter(Boolean).join(" · ");

/** Je Raum mit Angaben eine Zeile: "Studiobühne: stufenlos, 4 Rollstuhlplätze". */
export const raumZeilen = (s) =>
  s.raeume
    .map((r) => ({ name: r.name, was: [r.merkmale, r.rollstuhl].filter(Boolean).join(", ") }))
    .filter((r) => r.was)
    .map((r) => `${r.name}: ${r.was}`);

// ---- PDF ------------------------------------------------------------------
// Die Texte in den TABELLENZELLEN sind auch die Grundlage für „seitdem
// geändert“ (versand.fingerabdruck): Wer sie umformuliert, lässt alte
// Vermerke als geändert erscheinen. Alles Inhaltliche gehört in eine Tabelle.
/** Beschreibung für pdf.rs (wie die Dispo-PDFs). */
export function alsDok(m) {
  const bloecke = [
    { art: "ueberschrift", text: `Spielplan – ${m.ueberschrift}` },
    { art: "text", text: m.zeitraum },
    { art: "klein", text: `Stand: ${m.stand}. Änderungen vorbehalten.` },
    { art: "abstand" },
  ];
  if (!m.vorstellungen.length) bloecke.push({ art: "text", text: "In diesem Zeitraum sind keine öffentlichen Vorstellungen geplant." });
  else
    bloecke.push({
      art: "tabelle",
      spalten: [
        { titel: "Wann", breite: 22 },
        { titel: "Was", breite: 30 },
        { titel: "Wo", breite: 26 },
        { titel: "Barrierefrei", breite: 24 },
      ],
      zeilen: m.vorstellungen.map((v) => ({
        zellen: [`${v.tag}\n${v.zeit}`, wasText(v), [v.raum, v.spielstaette].filter(Boolean).join(" · ") || "–", v.angebote],
      })),
    });
  // Stücke und Spielstätten als Tabellen: normale Schrift (nicht die blasse
  // Kleinschrift) – Barrierefreiheit und Inhaltshinweise sind Hauptsache.
  if (m.produktionen.length) {
    bloecke.push({ art: "abstand" }, { art: "zwischen", text: "Die Stücke" });
    bloecke.push({
      art: "tabelle",
      spalten: [
        { titel: "Stück", breite: 24 },
        { titel: "Dauer", breite: 18 },
        { titel: "Inhaltshinweise", breite: 34 },
        { titel: "Tickets", breite: 24 },
      ],
      zeilen: m.produktionen.map((p) => ({ zellen: [p.titel, p.dauer || "–", p.inhaltshinweise.join("\n") || "keine", p.ticketlink || "–"] })),
    });
  }
  if (m.spielstaetten.length) {
    bloecke.push({ art: "abstand" }, { art: "zwischen", text: "Spielstätten und Barrierefreiheit" });
    bloecke.push({
      art: "tabelle",
      spalten: [
        { titel: "Spielstätte", breite: 26 },
        { titel: "Barrierefreiheit", breite: 30 },
        { titel: "Anfahrt", breite: 24 },
        { titel: "Fragen dazu", breite: 20 },
      ],
      zeilen: m.spielstaetten.map((s) => ({
        zellen: [
          [s.name, s.adresse].filter(Boolean).join("\n"),
          [s.merkmale, ...raumZeilen(s)].filter(Boolean).join("\n") || "keine Angaben",
          s.anfahrt || "–",
          [s.kontakt.name, s.kontakt.telefon, s.kontakt.email].filter(Boolean).join("\n") || "–",
        ],
      })),
    });
  }
  return { titel: `Spielplan ${m.ueberschrift}`, kopfzeile: `${m.ueberschrift} · Spielplan ${m.zeitraum} · Stand ${m.stand}`, quer: false, bloecke };
}

// ---- HTML -----------------------------------------------------------------
/** Text sicher in HTML einsetzen (auch in Attribute). */
export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const zeilen = (s) => esc(s).replace(/\n/g, "<br>");

/**
 * Eigenständige Webseite: keine Skripte, keine fremden Dateien, Farben fest
 * (Kontrast über 4,5 : 1), echte Überschriften und Tabellen-Köpfe – so ist
 * sie auch mit Vorleseprogramm gut zu lesen und lässt sich in eine Website
 * übernehmen.
 */
export function alsHtml(m) {
  // Sichtbar steht nur „Tickets“; Vorleseprogramme hören, für welches Stück.
  const link = (u, titel) => {
    const sicher = sichereWebUrl(u);
    return sicher ? `<a href="${esc(sicher)}" aria-label="${esc(`Tickets für ${titel}`)}">Tickets</a>` : "";
  };
  const tickets = new Map(m.produktionen.map((p) => [p.titel, p.ticketlink]));
  const reihen = m.vorstellungen
    .map(
      (v) => `      <tr${v.abgesagt ? ' class="abgesagt"' : ""}>
        <td>${esc(v.tag)}<br>${esc(v.zeit)}</td>
        <td>${v.abgesagt ? "<strong>Abgesagt:</strong> " : ""}${esc(v.produktion || "Vorstellung")}${v.titel ? `<br><span class="leise">${esc(v.titel)}</span>` : ""}</td>
        <td>${esc([v.raum, v.spielstaette].filter(Boolean).join(" · "))}</td>
        <td>${esc(v.angebote)}</td>
        <td>${v.abgesagt ? "" : link(tickets.get(v.produktion), v.produktion)}</td>
      </tr>`,
    )
    .join("\n");
  const stuecke = m.produktionen
    .map(
      (p) => `    <section>
      <h3>${esc(p.titel)}</h3>
      ${p.dauer ? `<p>Dauer: ${esc(p.dauer)}</p>` : ""}
      ${p.inhaltshinweise.length ? `<p><strong>Inhaltshinweise:</strong> ${esc(p.inhaltshinweise.join(" · "))}</p>` : ""}
      ${p.ticketlink ? `<p>${link(p.ticketlink, p.titel)}</p>` : ""}
    </section>`,
    )
    .join("\n");
  const orte = m.spielstaetten
    .map(
      (s) => `    <section>
      <h3>${esc(s.name)}</h3>
      ${s.adresse ? `<p>${zeilen(s.adresse)}</p>` : ""}
      <ul>
        ${s.merkmale ? `<li>${esc(s.merkmale)}</li>` : ""}
        ${raumZeilen(s)
          .map((z) => `<li>${esc(z)}</li>`)
          .join("")}
        ${s.anfahrt ? `<li>Anfahrt: ${esc(s.anfahrt.replace(/\n/g, " "))}</li>` : ""}
        ${kontaktText(s.kontakt) ? `<li>Fragen zur Barrierefreiheit: ${esc(kontaktText(s.kontakt))}</li>` : ""}
      </ul>
    </section>`,
    )
    .join("\n");
  return `<!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Spielplan – ${esc(m.ueberschrift)}</title>
  <style>
    body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#1d2430;background:#fff;margin:0 auto;max-width:960px;padding:16px;line-height:1.45}
    h1{font-size:1.7rem;margin:0 0 4px}
    h2{font-size:1.25rem;margin:28px 0 8px}
    h3{font-size:1.05rem;margin:16px 0 4px}
    .leise{color:#4a5363}
    table{border-collapse:collapse;width:100%}
    caption{text-align:left;color:#4a5363;padding-bottom:6px}
    th,td{text-align:left;vertical-align:top;padding:8px 6px;border-bottom:1px solid #c9ced6}
    th{border-bottom:2px solid #1d2430}
    .abgesagt td{text-decoration:line-through}
    .abgesagt td strong{text-decoration:none}
    a{color:#0b5f8a}
    @media (max-width:640px){table,thead,tbody,tr,th,td{display:block}thead{position:absolute;left:-9999px}tr{border-bottom:1px solid #c9ced6;padding:6px 0}td{border:0;padding:2px 0}}
  </style>
</head>
<body>
  <h1>Spielplan – ${esc(m.ueberschrift)}</h1>
  <p class="leise">${esc(m.zeitraum)} · Stand ${esc(m.stand)} · Änderungen vorbehalten</p>
  <h2>Vorstellungen</h2>
${
  m.vorstellungen.length
    ? `  <table>
    <caption>Alle Vorstellungen ${esc(m.zeitraum)}</caption>
    <thead><tr><th scope="col">Wann</th><th scope="col">Was</th><th scope="col">Wo</th><th scope="col">Barrierefrei</th><th scope="col">Tickets</th></tr></thead>
    <tbody>
${reihen}
    </tbody>
  </table>`
    : "  <p>In diesem Zeitraum sind keine öffentlichen Vorstellungen geplant.</p>"
}
${m.produktionen.length ? `  <h2>Die Stücke</h2>\n${stuecke}` : ""}
${m.spielstaetten.length ? `  <h2>Spielstätten und Barrierefreiheit</h2>\n${orte}` : ""}
</body>
</html>
`;
}

// ---- CSV ------------------------------------------------------------------
// Für Tabellenprogramme und Website-Baukästen: eine Zeile je Vorstellung.
// Semikolon (deutsches Excel), jede Zelle in Anführungszeichen, Zeilenende
// CRLF, BOM am Anfang (sonst zeigt Excel Umlaute falsch).
// Zellen, die mit = + - @ beginnen, bekommen ein ' davor: Sonst könnte ein
// Tabellenprogramm sie als Formel ausführen („CSV-Injection“). Deshalb steht
// auch die Ansprechperson (Telefon „+49 …“) nicht in der CSV, sondern im PDF
// und in der Webseite.
const zelle = (v) => {
  let s = String(v ?? "").replace(/\r?\n/g, " ");
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
};

export const CSV_SPALTEN = [
  "Datum", "Wochentag", "Beginn", "Ende", "Produktion", "Titel", "Raum", "Spielstätte", "Adresse",
  "Barrierefreiheit der Vorstellung", "Barrierefreiheit der Spielstätte", "Rollstuhlplätze", "Inhaltshinweise", "Dauer", "Tickets", "Status",
];

export function alsCsv(m) {
  const prod = new Map(m.produktionen.map((p) => [p.titel, p]));
  const ort = new Map(m.spielstaetten.map((s) => [s.name, s]));
  const reihen = m.vorstellungen.map((v) => {
    const p = prod.get(v.produktion);
    const s = ort.get(v.spielstaette);
    const r = s?.raeume.find((x) => x.name === v.raum);
    return [
      datumDeutsch(v.datum), v.tag.split(",")[0], v.beginn, v.ende, v.produktion, v.titel, v.raum, v.spielstaette, (s?.adresse ?? "").replace(/\n/g, ", "),
      v.angebote, [s?.merkmale, r?.merkmale].filter(Boolean).join(", "), r?.rollstuhl ?? "", (p?.inhaltshinweise ?? []).join(" · "), p?.dauer ?? "", p?.ticketlink ?? "", v.abgesagt ? "abgesagt" : "",
    ];
  });
  return "﻿" + [CSV_SPALTEN, ...reihen].map((z) => z.map(zelle).join(";")).join("\r\n") + "\r\n";
}
