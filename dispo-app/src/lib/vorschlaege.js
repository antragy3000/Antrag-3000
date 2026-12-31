// Termin vorschlagen und Zusagen einholen (V1).
//
// Die Disposition legt einen Termin als ENTWURF an (Datum, Uhrzeit, Ort) und
// fragt die Beteiligten: „Kommst du?“ Sie antworten auf ihrer Handy-Seite mit
// „Ich komme“ oder „Ich kann nicht“ (kein Freitext). Dispo zeigt den Rücklauf;
// fest macht den Termin immer die Disposition selbst (Nutzer 05.12.2026: D1).
//
// daten.vorschlaege = [{ id, termin_id, frist, person_ids, ansprech_id,
//                        angelegt_am, beendet_am, gemeldet_stand }]
//   termin_id      – der Entwurf. Datum, Uhrzeit, Ort, Titel … stehen NUR am
//                    Termin; der Vorschlag liest sie beim Senden dort ab. So
//                    gibt es nie zwei Fassungen derselben Angabe.
//   person_ids     – wer gefragt wird. Beim Anlegen aus den Beteiligten
//                    vorbelegt, danach fest (wer später dazukommt, wird
//                    angezeigt, aber nicht von selbst gefragt).
//   antworten      – { [person_id]: { wert, fassung, geaendert_am } }, vom
//                    Server abgeholt (V4, zusagenAnwenden). Bleibt hier (Stufe 1),
//                    auch wenn der Vorschlag auf dem Server schon gelöscht ist.
//   antworten_anderswo – der Server hatte den beendeten Vorschlag schon nicht
//                    mehr, als dieser Computer zuletzt abholen wollte: Was
//                    danach noch kam, hat ein anderer Planungsrechner.
//   abgelehnt_stand – Stand, den der Server abgelehnt hat (z. B. Titel zu
//                    lang). Genau dieser Stand geht nicht noch einmal raus.
//   gemeldet_stand – Fingerabdruck dessen, was der Server zuletzt bestätigt
//                    hat. WARUM ein Fingerabdruck statt „gemeldet: ja/nein“:
//                    Ändert jemand am Termin Datum, Uhrzeit oder Ort (auch per
//                    Strg+Z), muss der Vorschlag neu raus – ohne dass jede
//                    Stelle, die Termine ändert, daran denken muss.
//
// GEMEINSAM PLANEN (D3b-5e): Die Vorschläge selbst sind Stufe 2 (freigegeben
// am 06.12.2026, CLAUDE.md „Mitwirkende fürs ganze Team“) – alle
// Planungsrechner sehen dieselben, jeder meldet und holt selbst. Nur auf
// diesem Computer bleiben die Antworten (antworten, abgeholt_am,
// antworten_anderswo) und die Merker gemeldet_stand und abgelehnt_stand.
// WARUM kein Grabstein auf dem Server wie bei den Anfragen: „Fest machen“
// beendet einen Vorschlag, Strg+Z lässt ihn wieder laufen – beendet ist hier
// also nicht endgültig. Stattdessen geht zum Server nur, was genauso schon im
// gemeinsamen Team-Stand liegt (imTeamStand), und nur mit dem neuesten (team.js).
//
// WAS lesbar an den Server geht, steht in stufen.js (vorschlagMeldung, Wächter-Test
// in tests/vorschlaege-test.mjs) – freigegeben in CLAUDE.md Punkt 4,
// Ergänzung „Zusagen einholen“ (05.12.2026). Die interne Notiz nie.
//
// WARUM Vorschläge nicht mit Strg+Z zurückgehen (mitAktuellenVorschlaegen):
// Ein Vorschlag, der schon auf dem Handy steht, darf nicht still aus Dispo
// verschwinden – sonst ließe er sich hier nicht mehr beenden. (Wie W4.)
import { datumGueltig, datumDeutsch, neueId } from "./bestand.js";
import { beteiligteAufloesen, tagPlus, tagText, terminTitel } from "./termine.js";

/** Höchstens so viele offene Vorschläge (der Server prüft dasselbe). */
export const VORSCHLAEGE_MAX = 100;
export const PERSONEN_MAX = 500;
/** Standard-Frist: in einer Woche – aber spätestens am Tag vor dem Termin. */
export const FRIST_TAGE = 7;

const liste = (daten) => daten?.vorschlaege ?? [];
const personen = (daten) => daten?.personen ?? [];
const person = (daten, id) => personen(daten).find((p) => p.id === id) ?? null;
const termin = (daten, id) => (daten?.termine ?? []).find((t) => t.id === id) ?? null;

export const terminVon = (daten, v) => termin(daten, v?.termin_id);
/** Der laufende (nicht beendete) Vorschlag zu einem Termin – höchstens einer. */
export const zuTermin = (daten, terminId) => liste(daten).find((v) => v.termin_id === terminId && !v.beendet_am) ?? null;
export const offeneVorschlaege = (daten) => liste(daten).filter((v) => !v.beendet_am);

/**
 * Taugt dieser Termin für einen Vorschlag? -> "" oder ein Satz, warum nicht.
 * Nur gespeicherte Entwürfe im gültigen Plan, nicht vorbei, nicht Teil einer
 * Serie (Serien kommen später – eine Serien-Änderung würde sonst still
 * viele Vorschläge gleichzeitig ändern).
 */
export function geeignet(daten, t, heute) {
  if (!t || !termin(daten, t.id)) return "Bitte den Termin zuerst speichern.";
  if (t.status !== "entwurf") return "Zusagen einholen geht nur bei Entwürfen.";
  if (t.serie) return "Für Termine einer Serie geht das noch nicht.";
  if (!datumGueltig(t.datum) || t.datum < heute) return "Der Termin ist schon vorbei.";
  return "";
}

/** Wer laut Beteiligten dabei ist (nicht archiviert) – Vorschlag fürs Fragen. */
export function beteiligteIds(daten, t) {
  try {
    return beteiligteAufloesen(daten, Array.isArray(t?.beteiligte) ? t.beteiligte : [])
      .personen.filter((p) => !p.archiviert)
      .map((p) => p.id);
  } catch {
    return [];
  }
}

/** Beteiligte, die (noch) nicht gefragt sind – z. B. später dazugekommen. */
export const nichtGefragt = (daten, v) => {
  const gefragt = new Set(v?.person_ids ?? []);
  return beteiligteIds(daten, terminVon(daten, v)).filter((id) => !gefragt.has(id));
};

/** Frist-Vorschlag: heute + FRIST_TAGE, aber höchstens der Tag vor dem Termin (nie vor heute). */
export function standardFrist(t, heute) {
  let f = tagPlus(heute, FRIST_TAGE);
  const vorher = tagPlus(t.datum, -1);
  if (f > vorher) f = vorher;
  return f < heute ? heute : f;
}

/**
 * Eingaben prüfen. f = { frist, person_ids, ansprech_id }. alt = bisheriger
 * Stand beim Ändern (eine vergangene Frist darf dann bleiben).
 * -> { fehler: {feld: Satz}, wert }
 */
export function vorschlagPruefen(daten, t, f, heute, alt = null) {
  const fehler = {};
  const gewaehlt = new Set(Array.isArray(f?.person_ids) ? f.person_ids : []);
  const a = person(daten, f?.ansprech_id);
  const wert = {
    frist: String(f?.frist ?? ""),
    // Nur Personen, die es gibt und die nicht archiviert sind (Reihenfolge wie im Bestand).
    person_ids: personen(daten)
      .filter((p) => gewaehlt.has(p.id) && !p.archiviert)
      .map((p) => p.id),
    ansprech_id: a && !a.archiviert ? a.id : "",
  };
  if (!datumGueltig(wert.frist)) fehler.frist = "Bitte eine Frist wählen („bitte bis … antworten“).";
  else if (t && datumGueltig(t.datum) && wert.frist > t.datum) fehler.frist = "Die Frist liegt nach dem Termin.";
  else if (wert.frist < heute && wert.frist !== alt?.frist) fehler.frist = "Die Frist liegt in der Vergangenheit.";
  if (!wert.person_ids.length) fehler.person_ids = "Bitte mindestens eine Person auswählen.";
  else if (wert.person_ids.length > PERSONEN_MAX) fehler.person_ids = `Höchstens ${PERSONEN_MAX} Personen.`;
  return { fehler, wert };
}

function pruefenOderWerfen(daten, t, f, heute, alt) {
  const { fehler, wert } = vorschlagPruefen(daten, t, f, heute, alt);
  const satz = Object.values(fehler)[0];
  if (satz) throw new Error(satz);
  return wert;
}

/** Neuer Vorschlag für einen gespeicherten Entwurf. -> neue daten */
export function vorschlagAnlegen(daten, terminId, f, heute, id = "vs" + neueId()) {
  const t = termin(daten, terminId);
  const warum = geeignet(daten, t, heute);
  if (warum) throw new Error(warum);
  if (zuTermin(daten, terminId)) throw new Error("Für diesen Termin werden schon Zusagen eingeholt.");
  if (offeneVorschlaege(daten).length >= VORSCHLAEGE_MAX) throw new Error(`Höchstens ${VORSCHLAEGE_MAX} offene Vorschläge – bitte erst alte beenden.`);
  const wert = pruefenOderWerfen(daten, t, f, heute, null);
  const neu = { id, termin_id: terminId, ...wert, angelegt_am: heute, beendet_am: null, gemeldet_stand: "" };
  return { ...daten, vorschlaege: [...liste(daten), neu] };
}

/** Frist, Gefragte oder Ansprechperson ändern. -> neue daten */
export function vorschlagAendern(daten, id, f, heute) {
  const alt = liste(daten).find((v) => v.id === id && !v.beendet_am);
  if (!alt) throw new Error("Diesen Vorschlag gibt es nicht (mehr) oder er ist beendet.");
  const wert = pruefenOderWerfen(daten, terminVon(daten, alt), f, heute, alt);
  return { ...daten, vorschlaege: liste(daten).map((v) => (v.id === id ? { ...v, ...wert } : v)) };
}

/** Vorschlag beenden: verschwindet von den Handy-Seiten (der Termin bleibt, wie er ist). */
export function vorschlagBeenden(daten, id, heute) {
  if (!liste(daten).some((v) => v.id === id && !v.beendet_am)) throw new Error("Diesen Vorschlag gibt es nicht (mehr) oder er ist schon beendet.");
  return { ...daten, vorschlaege: liste(daten).map((v) => (v.id === id ? { ...v, beendet_am: heute } : v)) };
}

/**
 * „offen“ | „frist_vorbei“ – läuft (steht am Handy)
 * „beendet“ | „fest“ | „abgesagt“ | „termin_weg“ | „vorbei“ – läuft nicht mehr.
 * WARUM abgeleitet statt gespeichert: Macht jemand den Termin im
 * Termin-Fenster fest, sagt ihn ab oder löscht ihn, endet der Vorschlag von
 * selbst – ohne dass das Termin-Fenster davon wissen muss.
 */
export function zustand(daten, v, heute) {
  if (v.beendet_am) return "beendet";
  const t = terminVon(daten, v);
  if (!t) return "termin_weg";
  if (t.status === "fest") return "fest";
  if (t.status === "abgesagt") return "abgesagt";
  if (t.datum < heute) return "vorbei";
  if (v.frist < heute) return "frist_vorbei";
  return "offen";
}
export const laeuft = (z) => z === "offen" || z === "frist_vorbei";

export function zustandText(daten, v, heute) {
  switch (zustand(daten, v, heute)) {
    case "offen":
      return `Bitte bis ${datumDeutsch(v.frist)} antworten`;
    case "frist_vorbei":
      return `Frist war am ${datumDeutsch(v.frist)} – Antworten gehen noch`;
    case "fest":
      return "Termin ist fest – Anfrage beendet";
    case "abgesagt":
      return "Termin abgesagt – Anfrage beendet";
    case "termin_weg":
      return "Termin gelöscht – Anfrage beendet";
    case "vorbei":
      return "Termin ist vorbei – Anfrage beendet";
    default:
      return `Beendet am ${datumDeutsch(v.beendet_am)}`;
  }
}

/**
 * Beendeten Vorschlag aus der Liste nehmen – erst, wenn der Server ihn
 * gelöscht hat oder Dispo mit keinem Team verbunden ist.
 */
export function vorschlagEntfernen(daten, id, verbunden, heute) {
  const v = liste(daten).find((x) => x.id === id);
  if (!v) throw new Error("Diesen Vorschlag gibt es nicht (mehr).");
  if (laeuft(zustand(daten, v, heute))) throw new Error("Der Vorschlag läuft noch – bitte erst beenden.");
  if (verbunden && v.gemeldet_stand !== WEG) throw new Error("Der Vorschlag ist noch nicht beim Server gelöscht. Bitte erst „Jetzt melden“.");
  return { ...daten, vorschlaege: liste(daten).filter((x) => x.id !== id) };
}

// ---- Fassung und Abgleich mit dem Server ------------------------------------

/**
 * Die „Fassung“ eines Vorschlags: Datum, Uhrzeit und Ort. Jede Antwort gilt
 * für genau eine Fassung – ändert sich eine davon, verfallen die alten
 * Antworten („geändert – bitte neu antworten“). Titel, Hinweis oder Frist zu
 * ändern lässt die Antworten stehen.
 */
export const fassung = (t) => [t?.datum ?? "", t?.von ?? "", t?.bis ?? "", t?.raum_id ?? ""].join("|");

/** Stand „vom Server gelöscht“. */
export const WEG = "weg";

/** Fingerabdruck dessen, was an den Server gehen muss (WEG = entfernen). */
export function stand(daten, v, heute) {
  if (!laeuft(zustand(daten, v, heute))) return WEG;
  const t = terminVon(daten, v);
  return [fassung(t), t.art, t.titel ?? "", t.produktion_id ?? "", t.hinweis ?? "", v.frist, (v.person_ids ?? []).join(","), v.ansprech_id ?? ""].join("¦");
}

/** Vorschläge, deren Stand der Server noch nicht kennt. */
export const ungemeldet = (daten, heute) => liste(daten).filter((v) => v.gemeldet_stand !== stand(daten, v, heute));

/**
 * Hat der Server genau diesen Stand abgelehnt? Dann geht er nicht noch einmal
 * raus. WARUM: Sonst schickte die Automatik denselben abgelehnten Vorschlag
 * immer wieder (der Server erlaubt je Gerät nur 30 Schreibvorgänge pro
 * Minute – die braucht auch der Plan). Erst eine Änderung schickt neu.
 */
export const abgelehnt = (daten, v, heute) => !!v.abgelehnt_stand && v.abgelehnt_stand === stand(daten, v, heute);

/** Was jetzt an den Server gehen soll: ungemeldet und nicht so schon abgelehnt. */
export const zuMelden = (daten, heute) => ungemeldet(daten, heute).filter((v) => !abgelehnt(daten, v, heute));

/**
 * Liegt der Vorschlag mitsamt seinem Termin genau so im gemeinsamen Stand
 * (basis = teamstand.basis)? Erst dann darf er zum Server – melden wie
 * entfernen. WARUM: Verschwindet ein beendeter Vorschlag beim Server, bevor
 * die anderen Planungsrechner davon wissen, halten sie ihn für verloren
 * gegangen und schicken ihn gleich wieder auf die Handys.
 */
export function imTeamStand(basis, daten, v, heute) {
  const dort = { termine: basis?.listen?.termine ?? [], vorschlaege: basis?.listen?.vorschlaege ?? [] };
  const w = liste(dort).find((x) => x?.id === v.id);
  return !!w && stand(dort, w, heute) === stand(daten, v, heute);
}

/** Neue Team-Verbindung, getrennt oder Sicherung eingelesen: alles neu melden. */
export const alleUngemeldet = (daten) => ({ ...daten, vorschlaege: liste(daten).map((v) => ({ ...v, gemeldet_stand: "", abgelehnt_stand: "" })) });

/**
 * Antwort des Servers übernehmen. gesendet = [{id, stand}] (was beim Senden
 * galt), ergebnisse = [{vorschlag_id, ergebnis}]. Nur wenn der Stand
 * „unterwegs“ gleich geblieben ist, gilt er als gemeldet.
 */
export function abgleichAnwenden(daten, gesendet, ergebnisse, heute) {
  const soll = new Map(gesendet.map((g) => [g.id, g.stand]));
  const mit = (wert) => new Set((Array.isArray(ergebnisse) ? ergebnisse : []).filter((e) => e?.ergebnis === wert).map((e) => e.vorschlag_id));
  const ok = mit("ok");
  const fehler = mit("fehler");
  // Weggeräumte, die nur noch beim Server zu löschen waren (team.vorschlaege_weg).
  const team = daten?.team?.vorschlaege_weg ? { ...daten.team, vorschlaege_weg: daten.team.vorschlaege_weg.filter((id) => !(soll.has(id) && ok.has(id))) } : daten?.team;
  if (team?.vorschlaege_weg && !team.vorschlaege_weg.length) delete team.vorschlaege_weg;
  return {
    ...daten,
    ...(team ? { team } : {}),
    vorschlaege: liste(daten).map((v) => {
      const jetzt = stand(daten, v, heute);
      if (soll.get(v.id) !== jetzt) return v; // unterwegs geändert: zählt nicht
      if (ok.has(v.id)) return { ...v, gemeldet_stand: jetzt, abgelehnt_stand: "" };
      if (fehler.has(v.id)) return { ...v, abgelehnt_stand: jetzt };
      return v;
    }),
  };
}

// ---- Antworten abholen (V4) ---------------------------------------------------
//
// Dispo holt die Zu- und Absagen über /meldungen (team.meldungenAbholen) –
// zusammen mit den Antworten auf die Verfügbarkeits-Anfragen. Was vom Server
// kommt, ist fremde Eingabe: Jedes Feld wird neu gebaut und geprüft.

export const ZUSAGE_WERTE = ["komme", "kann_nicht"];
export const ZUSAGE_TEXT = { komme: "kommt", kann_nicht: "kann nicht" };
const kurz = (x, n) => (typeof x === "string" ? x.slice(0, n) : "");

/**
 * Server-Antwort ({vorschlaege: [kennung], zusagen: [...]}) einarbeiten.
 * - Kennt der Server einen Vorschlag: Antworten ersetzen (eine
 *   zurückgenommene verschwindet so auch hier).
 * - Kennt er ihn nicht (gelöscht, Plan von anderswo zurückgezogen): Die
 *   Antworten hier bleiben; ein laufender wird neu gemeldet. Ein beendeter,
 *   den dieser Computer noch nicht gelöscht hat: Das war ein anderer – hier
 *   fehlen vielleicht die letzten Antworten (antworten_anderswo).
 * - Kennt er einen, den dieser Computer schon gelöscht hat (ein anderer hat
 *   ihn im selben Moment noch einmal gemeldet): noch einmal löschen.
 * - Fehlt das Feld ganz (Server von vor V2): nichts anfassen.
 */
export function zusagenAnwenden(daten, antwort, jetzt, heute) {
  if (!Array.isArray(antwort?.vorschlaege)) return daten;
  const bekannt = new Set(antwort.vorschlaege.filter((x) => typeof x === "string"));
  const neu = new Map();
  for (const z of Array.isArray(antwort.zusagen) ? antwort.zusagen : []) {
    if (typeof z?.vorschlag_id !== "string" || typeof z?.person_id !== "string" || !bekannt.has(z.vorschlag_id)) continue;
    if (!ZUSAGE_WERTE.includes(z.wert) || typeof z.fassung !== "string") continue;
    if (!neu.has(z.vorschlag_id)) neu.set(z.vorschlag_id, new Map());
    neu.get(z.vorschlag_id).set(z.person_id, { wert: z.wert, fassung: kurz(z.fassung, 200), geaendert_am: kurz(z.geaendert_am, 30) });
  }
  return {
    ...daten,
    vorschlaege: liste(daten).map((v) => {
      const z0 = zustand(daten, v, heute);
      if (!bekannt.has(v.id)) {
        if (v.gemeldet_stand === WEG) return v;
        if (laeuft(z0)) return v.gemeldet_stand ? { ...v, gemeldet_stand: "" } : v;
        return { ...v, antworten_anderswo: true };
      }
      const antworten = {};
      for (const [pid, z] of neu.get(v.id) ?? []) if ((v.person_ids ?? []).includes(pid)) antworten[pid] = z;
      const { antworten_anderswo: _, ...rest } = v;
      // „vorbei“ nicht: Kurz nach Mitternacht gehen zwei Uhren vielleicht verschieden.
      const nochDa = v.gemeldet_stand === WEG && !laeuft(z0) && z0 !== "vorbei";
      return { ...rest, antworten, abgeholt_am: jetzt, ...(nochDa ? { gemeldet_stand: "" } : {}) };
    }),
  };
}

/**
 * Rücklauf eines Vorschlags: wer kommt, wer nicht, wer fehlt noch – und wer
 * nur zu einer ALTEN Fassung (vor dem Verschieben) geantwortet hat.
 * -> { komme: [id], kann_nicht: [id], fehlt: [id], alt: [{id, wert}] }
 */
export function rueckmeldung(daten, v) {
  const t = terminVon(daten, v);
  const jetzt = t ? fassung(t) : null;
  const r = { komme: [], kann_nicht: [], fehlt: [], alt: [] };
  for (const pid of v?.person_ids ?? []) {
    const a = v.antworten?.[pid];
    if (!a || !ZUSAGE_WERTE.includes(a.wert)) r.fehlt.push(pid);
    else if (jetzt !== null && a.fassung !== jetzt) r.alt.push({ id: pid, wert: a.wert });
    else r[a.wert].push(pid);
  }
  return r;
}

/**
 * Kurz-Zählung für die Terminliste (V6b): Läuft zu diesem Termin eine Anfrage?
 * -> null oder { gesendet, komme, kann_nicht, offen }
 *   gesendet – der Server kennt den aktuellen Stand
 *   offen    – noch keine Antwort oder nur zur alten Zeit geantwortet
 */
export function kurzZaehlung(daten, terminId, heute) {
  const v = zuTermin(daten, terminId);
  if (!v || !laeuft(zustand(daten, v, heute))) return null;
  const r = rueckmeldung(daten, v);
  return {
    gesendet: !!v.gemeldet_stand && v.gemeldet_stand === stand(daten, v, heute),
    komme: r.komme.length,
    kann_nicht: r.kann_nicht.length,
    offen: r.fehlt.length + r.alt.length,
  };
}

// ---- Fest machen und erinnern (V4b) ------------------------------------------

/**
 * Personen aus den Beteiligten nehmen (z. B. die, die abgesagt haben).
 * Einzeln eingetragene fallen weg. Steckt jemand in einer Besetzung, Gruppe
 * oder Abteilung, wird NUR dieser Eintrag in einzelne Personen aufgelöst
 * (ohne die Herausgenommenen) – die übrigen Einträge bleiben, wie sie sind.
 * -> { beteiligte, aufgeloest: [Text des aufgelösten Eintrags …] }
 */
export function ohnePersonen(daten, beteiligte, ids) {
  const raus = new Set(ids);
  const liste = Array.isArray(beteiligte) ? beteiligte : [];
  const neu = [];
  const aufgeloest = [];
  const schon = new Set();
  const person = (id) => {
    if (raus.has(id) || schon.has(id)) return;
    schon.add(id);
    neu.push({ typ: "person", person_id: id });
  };
  for (const e of liste) {
    if (e?.typ === "person") {
      person(e.person_id);
      continue;
    }
    const drin = beteiligteAufloesen(daten, [e]).personen;
    if (!drin.some((p) => raus.has(p.id))) {
      neu.push(e);
      continue;
    }
    aufgeloest.push(e);
    for (const p of drin) person(p.id);
  }
  // Einzelne, die ohnehin über einen behaltenen Eintrag dabei sind, nicht doppelt.
  const ueberGruppe = new Set(beteiligteAufloesen(daten, neu.filter((e) => e.typ !== "person")).personen.map((p) => p.id));
  const einzeln = new Set(liste.filter((b) => b?.typ === "person").map((b) => b.person_id));
  return { beteiligte: neu.filter((e) => e.typ !== "person" || einzeln.has(e.person_id) || !ueberGruppe.has(e.person_id)), aufgeloest };
}

/**
 * Erinnerungs-Satz zum Kopieren (Messenger, Mail). Ohne Namen – er geht
 * meist in eine Gruppe; wer fehlt, zeigt Dispo daneben.
 */
export function erinnerungText(daten, v, heute) {
  const t = terminVon(daten, v);
  if (!t) return "";
  const zeit = t.von && t.bis ? `, ${t.von}–${t.bis} Uhr` : t.von ? `, ab ${t.von} Uhr` : "";
  const bis = v.frist >= heute ? `bis ${datumDeutsch(v.frist)} ` : "";
  return `Kurze Erinnerung: Bitte sag auf deiner Dispo-Seite ${bis}zu oder ab – ${terminTitel(daten, t)} am ${tagText(t.datum)}${zeit}. Danke!`;
}

/** Für Strg+Z: Vorschläge gehen nicht mit zurück (siehe Kopf der Datei). */
export function mitAktuellenVorschlaegen(vorher, jetzt) {
  return { ...vorher, vorschlaege: liste(jetzt) };
}
