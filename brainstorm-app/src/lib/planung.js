// Brücke zwischen dem Zeitplan von Brainstorm und den Rechen-Dateien von
// Dispo 3000 – reine Logik, mit `npm test` prüfbar.
//
// WARUM eine Brücke: Serien, Wochenraster und Zeitstrahl rechnet Dispo längst
// richtig (termine.js, plan.js). Diese Dateien benutzen wir unverändert, statt
// sie zu kopieren. Dafür bekommen sie „Daten wie in Dispo“: nur Personen,
// Räume, Termine und Serien, alles andere ist leer. Gespeichert wird weiter
// schlank als Karten (zeitplan.js, leute.js).
//
// In Brainstorm ist jeder Termin ein Entwurf, nie „fest“.
import { leerVorstellung } from "../../../dispo-app/src/lib/publikum.js";
import { tagPlus, vorlageAus, serienTage, beteiligteAufloesen, terminSetzen } from "../../../dispo-app/src/lib/termine.js";
import { konflikte, offene, jeTermin, zuTerminen } from "../../../dispo-app/src/lib/konflikte.js";

// ---- Karte <-> Dispo-Form ----
const kernZuDispo = (k) => ({
  art: k.typ,
  titel: k.text,
  von: k.von,
  bis: k.bis,
  raum_id: k.raum || null,
  beteiligte: k.wer.map((id) => ({ typ: "person", person_id: id })),
  produktion_id: null,
  status: "entwurf",
  hinweis: "",
  notiz: "",
  barrierefrei: leerVorstellung(),
  oeffentlich: true,
  gastspiel_id: null,
  abendspielleitung_id: null,
});
const kernAusDispo = (t) => ({ typ: t.art, text: t.titel, von: t.von, bis: t.bis, raum: t.raum_id ?? "", wer: (t.beteiligte ?? []).filter((e) => e.typ === "person").map((e) => e.person_id) });

export const terminZuDispo = (k) => ({ ...kernZuDispo(k), id: k.id, datum: k.datum, serie: k.serie });
export const terminAusDispo = (t) => ({ art: "termin", ...kernAusDispo(t), datum: t.datum, serie: t.serie ? { id: t.serie.id, tag: t.serie.tag } : null });
export const serieZuDispo = (k) => ({ id: k.id, vorlage: vorlageAus(kernZuDispo(k.vorlage)), muster: k.muster, ausnahmen: k.ausnahmen });
export const serieAusDispo = (s) => ({ art: "serie", text: "", vorlage: kernAusDispo(s.vorlage), muster: s.muster, ausnahmen: s.ausnahmen ?? [] });

// „Nicht da“ bekommt eine Kennung aus Person und Tagen: Daran hängt eine
// Bestätigung „bewusst so“, sie bleibt, solange sich die Tage nicht ändern.
const sperrtermine = (p) => [...new Map(p.weg.map((w) => [`${p.id}-${w.von}-${w.bis}`, { id: `${p.id}-${w.von}-${w.bis}`, von_datum: w.von, bis_datum: w.bis, ganztags: true }])).values()];

/**
 * Alles, was Dispos Rechen-Dateien brauchen. Jeder Raum ist sein eigener Ort, so steht der Name nur einmal da.
 * `v`: Kennung einer Variante; ohne die gewählte (zeitplan.js).
 */
export const datenAus = (plan, leute, v) => ({
  personen: leute.personen().map((p) => ({ id: p.id, rufname: p.text, abteilungen: p.aufgabe ? [p.aufgabe] : [], archiviert: false, sperrtermine: sperrtermine(p) })),
  spielstaetten: leute.raeume().map((r) => ({ id: r.id, name: r.text, raeume: [{ id: r.id, name: r.text }] })),
  produktionen: [],
  raumsperren: [],
  termine: plan.termine(v).map(terminZuDispo),
  serien: plan.serien(v).map(serieZuDispo),
  quittungen: plan.quittungen(v).map(({ schluessel, grund, wert, am }) => ({ schluessel, grund, wert, am })),
});
export const personenVon = (daten, termin) => beteiligteAufloesen(daten, termin.beteiligte).personen;

// ---- Warnungen ----
// Gerechnet wie in Dispo (konflikte.js). Brainstorm lässt die Warnungen weg,
// die an Grenzwerten hängen (Ruhezeit, langer Tag, kein freier Tag; Nutzer
// 20.12.2026): Beim Konzipieren stören sie mehr, als sie nützen, und das
// genaue Durchrechnen der Arbeitszeit gehört in Dispo.
// Gastspiele, Raumsperren und Handy-Buchungen gibt es hier nicht.
const OHNE = new Set(["ruhe", "lang", "frei"]);
export const warnungen = (daten) => konflikte(daten).filter((w) => !OHNE.has(w.art));
/** Warnungen eines noch nicht gespeicherten Termins, so als wäre er gespeichert. */
export const warnungenEntwurf = (daten, termin) => (termin?.id ? zuTerminen(warnungen(terminSetzen(daten, termin)), [termin.id]) : []);
/** Wie viele dieser Termine hätten eine offene Warnung? */
export function mitWarnung(daten, ids) {
  const m = jeTermin(offene(warnungen(daten)));
  return ids.filter((id) => m.has(id)).length;
}

// ---- Phasen und ihre Termine ----
// Welche Termin-Arten eine Phase am ehesten meint, die typischste zuerst.
const PASST = { probe: ["probe"], endprobe: ["endprobe", "probe", "aufbau", "technik"], vorstellung: ["vorstellung"], konzept: ["besprechung"], anderes: [] };

/**
 * Zu welcher Phase gehört ein Termin? Zu einer, in deren Zeitraum er liegt.
 * Überschneiden sich mehrere, gewinnt die passende Art, dann die kürzere.
 * Vorstellungen gehören nie zu einer Probenphase: Wer Proben verschiebt, soll
 * nicht nebenbei die Premiere verlegen.
 */
export function phaseVon(phasen, art, datum) {
  const da = phasen.filter((p) => p.von <= datum && datum <= p.bis && (art !== "vorstellung" || ["vorstellung", "anderes"].includes(p.typ)));
  const laenge = (p) => Date.parse(p.bis) - Date.parse(p.von);
  const rang = (p) => (PASST[p.typ]?.indexOf(art) + 1 || 99);
  return da.sort((a, b) => rang(a) - rang(b) || laenge(a) - laenge(b) || (a.id < b.id ? -1 : 1))[0] ?? null;
}

/**
 * Termine um ganze Tage verschieben, samt ihrer Serien. Wandert nur ein Teil
 * einer Serie mit, wird er eine eigene Serie; der Rest bleibt, wie er war.
 * @param {{termine: object[], serien: object[]}} daten in Dispo-Form
 */
export function termineSchieben(daten, ids, tage, neueId) {
  const mit = new Set(ids), neueSerie = new Map(); // alte Serie -> Kennung der wandernden Termine
  const bleibt = new Set(daten.termine.filter((t) => t.serie && !mit.has(t.id)).map((t) => t.serie.id));
  const serieVon = (id) => {
    if (!neueSerie.has(id)) neueSerie.set(id, bleibt.has(id) ? neueId() : id);
    return neueSerie.get(id);
  };
  const termine = daten.termine.map((t) =>
    mit.has(t.id) ? { ...t, datum: tagPlus(t.datum, tage), serie: t.serie && { id: serieVon(t.serie.id), tag: tagPlus(t.serie.tag, tage) } } : t,
  );
  const tageVon = (id) => termine.filter((t) => t.serie?.id === id).map((t) => t.serie.tag).sort();
  // Was das Muster ergäbe, aber nicht (mehr) da ist, merkt sich die Serie als Ausnahme.
  const mitAusnahmen = (s) => ({ ...s, ausnahmen: serienTage(s.muster).filter((d) => !tageVon(s.id).includes(d)) });
  const serien = daten.serien.flatMap((s) => {
    const id = neueSerie.get(s.id);
    if (!id) return [s];
    const da = tageVon(id), teil = id !== s.id;
    const muster = {
      wochentage: s.muster.wochentage.map((w) => ((((w - 1 + tage) % 7) + 7) % 7) + 1).sort(),
      von_datum: teil ? da[0] : tagPlus(s.muster.von_datum, tage),
      bis_datum: teil ? da.at(-1) : tagPlus(s.muster.bis_datum, tage),
    };
    return [...(teil ? [mitAusnahmen(s)] : []), mitAusnahmen({ ...s, id, muster })];
  });
  return { ...daten, termine, serien };
}

// ---- Varianten vergleichen ----
const PROBEN = new Set(["probe", "endprobe"]);
/**
 * Das Wichtigste einer Variante auf einen Blick.
 * -> {von, bis, premiere, probentage, vorstellungen, termine, warnungen} (von/bis/premiere: Tag oder "")
 */
export function kennzahlen(plan, leute, v) {
  const phasen = plan.phasen(v), termine = plan.termine(v);
  const tage = [...phasen.flatMap((p) => [p.von, p.bis]), ...termine.map((t) => t.datum)].sort();
  const vorstellungen = termine.filter((t) => t.typ === "vorstellung");
  return {
    von: tage[0] ?? "",
    bis: tage.at(-1) ?? "",
    premiere: vorstellungen.map((t) => t.datum).sort()[0] ?? "",
    probentage: new Set(termine.filter((t) => PROBEN.has(t.typ)).map((t) => t.datum)).size,
    vorstellungen: vorstellungen.length,
    termine: termine.length,
    warnungen: offene(warnungen(datenAus(plan, leute, v))).length,
  };
}
