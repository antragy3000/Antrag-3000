// ============================================================
// Prüft src/lib/antragStand.js: „Was fehlt noch?", Geld-Auszug und
// Abrechnungs-Karte der Antrags-Seite – ohne die App zu starten.
// Aufruf: npm run antragstand
// ============================================================

import { wasFehlt, geldStand, nachweisStand, naechsteFrist, IN_ARBEIT } from "../src/lib/antragStand.js";
import { termineSammeln } from "../src/lib/termine.js";
import { alsNaechstes } from "../src/lib/uebersicht.js";

let fehler = 0;
function pruefe(ok, was) {
  if (ok) console.log("  ok   " + was);
  else { console.error("  FEHL " + was); fehler++; }
}
const HEUTE = new Date(2026, 10, 23, 15, 0); // 23.11.2026
const arten = (l) => l.map((x) => x.art);

// Kostenplan: 22.000 Kosten, Finanzierung 10.000 Musikfonds + 3.000 Eigenmittel + 7.500 Stiftung
const kfp = {
  kosten: [{ name: "Honorare", posten: [{ bezeichnung: "Musik", betrag: "12000" }, { bezeichnung: "Technik", betrag: "10000" }] }],
  finanzierung: [{ name: "Mittel", posten: [
    { foerderId: "musikfonds", betrag: "10000" },
    { bezeichnung: "Eigenmittel", betrag: "3000" },
    { foerderId: "stiftung", betrag: "7500" },
  ] }],
};
const ausgeglichen = { ...kfp, finanzierung: [{ name: "Mittel", posten: [...kfp.finanzierung[0].posten, { bezeichnung: "Stadt", betrag: "1500" }] }] };

console.log("Was fehlt noch – Status");
const fertig = { status: "in_bearbeitung", offizielleFristen: [], eigeneFristen: [], checkliste: [{ text: "CV", status: "abgeschlossen", datei: "cv.pdf" }] };
pruefe(wasFehlt({ antrag: fertig, kfp: ausgeglichen, foerderId: "musikfonds", heute: HEUTE }).length === 0, "alles beisammen: leere Liste");
for (const s of ["abgeschickt", "zusage", "absage"]) {
  pruefe(wasFehlt({ antrag: { ...fertig, status: s, checkliste: [] }, kfp: null, foerderId: "x", heute: HEUTE }).length === 0, `„${s}“: keine offenen Punkte`);
}
let l0 = wasFehlt({ antrag: { status: "abgeschickt", checkliste: [{ text: "Nachweis Spielort", status: "anfragen" }, { text: "Z", status: "noch_nicht" }] }, kfp: null, foerderId: "x", heute: HEUTE });
pruefe(l0.length === 1 && l0[0].art === "anfragen", "abgeschickt: nur noch „muss angefragt werden“ zählt");
pruefe(IN_ARBEIT.includes("anderer"), "eigener Status zählt als in Arbeit");
let l = wasFehlt({ antrag: { ...fertig, status: "nachbessern" }, kfp: ausgeglichen, foerderId: "musikfonds", heute: HEUTE });
pruefe(arten(l)[0] === "status", "nachbessern steht ganz oben");
pruefe(wasFehlt({ antrag: { checkliste: [] }, kfp: ausgeglichen, foerderId: "musikfonds", heute: HEUTE }).length > 0, "ohne Status-Feld: Standard (in Arbeit)");

console.log("Was fehlt noch – Unterlagen");
l = wasFehlt({ antrag: { ...fertig, checkliste: [] }, kfp: ausgeglichen, foerderId: "musikfonds", heute: HEUTE });
pruefe(l.length === 1 && l[0].text === "Noch keine Unterlagen eingetragen" && l[0].ziel === "unterlagen", "leere Checkliste");
l = wasFehlt({ antrag: { ...fertig, checkliste: [
  { text: "CV", status: "abgeschlossen", datei: "" },
  { text: "Brief", status: "anfragen" },
  { text: "A", status: "noch_nicht" }, { text: "B", status: "in_bearbeitung" }, { text: "C", status: "angefragt" }, { text: "D", status: "anderer" },
] }, kfp: ausgeglichen, foerderId: "musikfonds", heute: HEUTE });
pruefe(l.find((x) => x.art === "anfragen")?.text === "Noch anzufragen: Brief", "„muss angefragt werden“ eigens genannt");
pruefe(l.find((x) => x.art === "unterlagen")?.text === "4 Unterlagen noch nicht fertig: A, B, C und 1 weitere", "offene Unterlagen gezählt, Namen gekürzt");
pruefe(/^1 fertige Unterlage ohne Datei/.test(l.find((x) => x.art === "datei")?.text ?? ""), "fertig, aber ohne Datei");
l = wasFehlt({ antrag: { ...fertig, checkliste: [{ text: "", status: "noch_nicht" }] }, kfp: ausgeglichen, foerderId: "musikfonds", heute: HEUTE });
pruefe(l[0].text === "1 Unterlage noch nicht fertig: (ohne Namen)", "leerer Name bricht nichts");

console.log("Was fehlt noch – Fristen");
const mitFristen = { ...fertig, offizielleFristen: ["2026-10-01", "2026-12-02", "", "2027-03-01"], eigeneFristen: [{ datum: "2026-11-28", titel: "Entwurf an Team" }, "2026-11-20"] };
const nf = naechsteFrist(mitFristen, HEUTE);
pruefe(nf?.titel === "Entwurf an Team" && nf.tage === 5, "nächste Frist: eigene vor offizieller, vergangene übersprungen");
l = wasFehlt({ antrag: mitFristen, kfp: ausgeglichen, foerderId: "musikfonds", heute: HEUTE });
pruefe(l.find((x) => x.art === "frist")?.text === "Entwurf an Team in 5 Tagen (28.11.2026)", "Frist-Zeile mit Datum");
l = wasFehlt({ antrag: { ...mitFristen, status: "anderer" }, kfp: ausgeglichen, foerderId: "musikfonds", heute: HEUTE });
pruefe(!arten(l).includes("frist"), "eigener Status: Frist wie auf der Übersicht nicht als Aufgabe");
pruefe(naechsteFrist({ offizielleFristen: ["2026-01-01"] }, HEUTE) === null, "nur vergangene Fristen: keine");

console.log("Was fehlt noch – Kostenplan");
l = wasFehlt({ antrag: fertig, kfp: null, foerderId: "musikfonds", heute: HEUTE });
pruefe(l.length === 1 && l[0].text === "Noch kein Kostenplan angelegt", "ohne Kostenplan");
l = wasFehlt({ antrag: fertig, kfp, foerderId: "musikfonds", heute: HEUTE });
pruefe(l.length === 1 && l[0].text === "Kostenplan nicht ausgeglichen: 1.500 € Fehlbedarf", "Fehlbedarf");
l = wasFehlt({ antrag: fertig, kfp: ausgeglichen, foerderId: "neu", heute: HEUTE });
pruefe(l.length === 1 && l[0].text === "Im Kostenplan steht noch keine Zeile für diesen Förderer", "Förderer fehlt im Kostenplan");

console.log("Geld-Auszug");
let g = geldStand({ kfp, foerderId: "musikfonds", antrag: fertig });
pruefe(g.beantragt === 10000 && g.kosten === 22000 && g.verknuepft, "beantragt aus der Zeile des Förderers");
pruefe(Math.abs(g.anteil - 10000 / 22000) < 1e-9 && g.bilanz === -1500, "Anteil und Bilanz");
g = geldStand({ kfp, foerderId: "neu", antrag: fertig });
pruefe(!g.verknuepft && g.beantragt === 1500, "ohne Zeile: Fehlbetrag wie im Antrags-PDF");
g = geldStand({ kfp: null, foerderId: "x" });
pruefe(g.leer && g.anteil === null && g.bilanz === null, "ohne Kostenplan: leer");
g = geldStand({ kfp: { kosten: [], finanzierung: [] }, foerderId: "x" });
pruefe(g.leer, "leerer Kostenplan gilt als leer");

console.log("Abrechnungs-Karte nach Zusage");
const abrechnung = {
  quellen: [{ id: "q1", foerderId: "stadt", name: "Stadtteilfonds", soll: "1.500", nachweisFrist: "2027-01-22" }],
  belege: [{ zuordnungen: [{ quelleId: "q1", betrag: "200" }, { quelleId: "q2", betrag: "50" }] }, { zuordnungen: [{ quelleId: "q1", betrag: "38" }] }],
};
const n = nachweisStand({ abrechnung, foerderId: "stadt", heute: HEUTE });
pruefe(n?.soll === 1500 && n.zugeordnet === 238, "Soll und zugeordnete Belege");
pruefe(n?.fristText === "22.01.2027 (in 60 Tagen)", "Nachweis-Frist mit Resttagen");
pruefe(nachweisStand({ abrechnung, foerderId: "anders", heute: HEUTE }) === null, "ohne Geldquelle: null");
pruefe(nachweisStand({ foerderId: "x" }) === null, "ohne Abrechnung: null");

console.log("Gegenprobe mit der Übersicht");
// Alles, was „Als Nächstes" zu einem Antrag meldet, muss auch hier stehen.
const gemerkte = [
  { id: "a", name: "A", fristen: [] },
  { id: "b", name: "B", fristen: [] },
  { id: "c", name: "C", fristen: [] },
];
const antraege = {
  a: { status: "in_bearbeitung", offizielleFristen: ["2026-12-02"], eigeneFristen: [], checkliste: [{ text: "X", status: "anfragen" }] },
  b: { status: "nachbessern", offizielleFristen: [], eigeneFristen: [{ datum: "2026-12-05", titel: "Jury" }], checkliste: [] },
  c: { status: "abgeschickt", offizielleFristen: ["2026-12-10"], eigeneFristen: [], checkliste: [{ text: "Y", status: "anfragen" }] },
};
const termine = termineSammeln({ gemerkte, antraege, heute: HEUTE });
const { eintraege } = alsNaechstes({ termine, gemerkte, antraege, anzahl: 99, heute: HEUTE });
const ART = { frist: "frist", status: "status", check: "anfragen" };
let alleGedeckt = true;
for (const e of eintraege) {
  const id = e.ziel?.foerderungId;
  if (!id) continue;
  const hier = arten(wasFehlt({ antrag: antraege[id], kfp: ausgeglichen, foerderId: id, heute: HEUTE }));
  if (!hier.includes(ART[e.art])) { alleGedeckt = false; console.error(`       fehlt: ${id} / ${e.art}`); }
}
pruefe(eintraege.length >= 3 && alleGedeckt, "jeder Punkt der Übersicht steht auch in „Was fehlt noch?“");

if (fehler) { console.error(`\n${fehler} Fehler`); process.exit(1); }
console.log("\nAlles in Ordnung.");
