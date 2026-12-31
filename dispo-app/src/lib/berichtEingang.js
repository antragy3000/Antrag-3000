// Abendberichte vom Handy im Eingang (W5-4).
//
// WAS: Die Abendspielleitung schreibt den Bericht auf dem Handy; er liegt
// verschlossen im Briefkasten des Servers. Dispo holt ihn (abholen), öffnet
// ihn mit dem PRIVATEN Briefkasten-Schlüssel des Teams (Rust:
// bericht_oeffnen) und legt ihn hier ab:
//
//   daten.berichte_eingang = [{ id, termin_id, person_id, link_id, fassung,
//     eingegangen_am, geholt_am, inhalt: {einlass, beginn, pause_von,
//     pause_bis, ende, zuschauer, rollstuhl, keine_vorkommnisse,
//     vorkommnisse, geschrieben_am}, erledigt: ""|"uebernommen"|"verworfen",
//     erledigt_am }]
//
// Stufe 2 (D3b-5c, Nutzer 06.12.2026): Alle Planungsrechner sehen denselben
// Eingang (nur im verschlossenen Block; „geholt_am“ bleibt je Computer). Lesbar
// meldet Dispo dem Server nur „abgeholt“ (Kennungen + Fassung).
//
// Regeln:
// - Abholen darf jeder Planungsrechner (D3b-5d). „Abgeholt“ meldet er erst,
//   wenn der Bericht im TEAM-STAND auf dem Server liegt (imTeamStand). WARUM:
//   „Abgeholt“ löscht den Zeichensalat dort, und das Handy wirft seine Kopie
//   weg. Läge der Bericht dann nur auf diesem einen Computer und der ginge
//   kaputt, wäre er für alle verloren.
// - Solange die Kopie noch beim Server liegt, trägt der Eintrag den Merker
//   beim_server (nur dieser Computer, nie geteilt). Die Automatik (mitlaufen.js)
//   meldet nach dem nächsten geglückten Senden (abgeholtNachmelden).
// - Ein Bericht ist (Abend, Person, eingegangen_am, Fassung). WARUM nicht nur
//   die Fassung: Nach „Plan zurückziehen“ und neu teilen fängt sie wieder bei 1
//   an. WARUM nicht nur der Zeitpunkt: Der ist sekundengenau – zwei Sendungen
//   in derselben Sekunde wären sonst „derselbe“ Bericht.
// - Die Kennung (id) eines Eintrags ist aus genau diesen vier Angaben
//   gerechnet (kennungVon). WARUM nicht zufällig: Holen zwei Planungsrechner
//   denselben Bericht, entsteht auf beiden derselbe Eintrag. Einträge von
//   früher behalten ihre zufällige Kennung.
// - Kommt eine Korrektur, ersetzt sie den noch offenen Bericht derselben
//   Person für denselben Abend.
// - Übernehmen/Verwerfen markiert nur (erledigt) – nie löschen. WARUM: Strg+Z
//   nimmt den übernommenen Bericht zurück; der Eingang geht dabei nicht mit
//   (mitAktuellemEingang), so bleibt der Bericht hier und lässt sich nochmal
//   übernehmen.
// - Was sich nicht öffnen lässt (anderer Planungsrechner, unbekannter Link),
//   wird NIE als abgeholt gemeldet: Es bleibt auf dem Server, bis es geht oder
//   die Frist abläuft.
import { neueId } from "./bestand.js";
import { zeitGueltig, tagPlus } from "./termine.js";
import { berichtFinden, berichtPruefen, berichtSetzen, leerBericht, MAX_ZUSCHAUER } from "./berichte.js";
import { vonB64u } from "./briefkasten.js";
import { aeltester, zumOeffnen } from "./briefkastenListe.js";
import { abgeholtMeldung } from "./stufen.js";
import { ausweis, mitwirkendeErlaubt, sha256Hex } from "./team.js";
import { teamstandVon } from "./teamabgleich.js";
import { eingangSchluessel as schluessel, neuerAls } from "./teamMitwirkende.js";

/** Erledigte Berichte bleiben so lange sichtbar (dann weg; im Plan steht ja der übernommene). */
export const ERLEDIGT_TAGE = 60;
export const VORKOMMNISSE_MAX = 3000;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const B64U = /^[A-Za-z0-9_-]+$/;

const liste = (daten) => (Array.isArray(daten?.berichte_eingang) ? daten.berichte_eingang : []);
export const offene = (daten) => liste(daten).filter((e) => !e.erledigt);
export const erledigte = (daten) => liste(daten).filter((e) => e.erledigt);

/** Kennung eines Eintrags: Fingerabdruck von (Abend, Person, Eingang, Fassung). */
export const kennungVon = async (e) => "be-" + (await sha256Hex(JSON.stringify([e.termin_id, e.person_id, e.eingegangen_am, e.fassung]))).slice(0, 32);

/** Die Bindung – genau wie auf dem Handy (server/mitwirken/briefkasten.js: bindungText). */
export const bindung = (terminId, linkFp) => `abendbericht\n${terminId}\n${linkFp}`;

/** Eine Zeile vom Server – Form prüfen (Inhalt bleibt verschlossen). */
function zeileOk(z) {
  return (
    !!z &&
    typeof z === "object" &&
    [z.termin_id, z.person_id, z.link_id].every((x) => typeof x === "string" && ID.test(x)) &&
    Number.isInteger(z.fassung) &&
    z.fassung > 0 &&
    typeof z.enc === "string" &&
    B64U.test(z.enc) &&
    typeof z.text === "string" &&
    B64U.test(z.text) &&
    z.text.length <= 32 * 1024 &&
    typeof z.eingegangen_am === "string" &&
    z.eingegangen_am.length <= 32
  );
}
const serverZeilen = (antwort) => (Array.isArray(antwort?.berichte) ? antwort.berichte.filter(zeileOk) : []);

function zahl(v) {
  if (v === null || v === undefined || v === "") return null;
  return Number.isInteger(v) && v >= 0 && v <= MAX_ZUSCHAUER ? v : NaN;
}

/**
 * Geöffneter Klartext -> inhalt oder null (kaputt). Nur bekannte Felder; was
 * das Handy schickt, ist fremde Eingabe – nie einfach übernehmen.
 */
export function inhaltLesen(klartext, terminId) {
  let j;
  try {
    j = JSON.parse(klartext);
  } catch {
    return null;
  }
  if (!j || typeof j !== "object" || j.format !== "dispo-abendbericht" || j.version !== 1 || j.termin_id !== terminId) return null;
  const inhalt = {};
  for (const k of ["einlass", "beginn", "pause_von", "pause_bis", "ende"]) {
    const s = j[k] ?? "";
    if (typeof s !== "string" || (s && !zeitGueltig(s))) return null;
    inhalt[k] = s;
  }
  inhalt.zuschauer = zahl(j.zuschauer);
  inhalt.rollstuhl = zahl(j.rollstuhl);
  if (Number.isNaN(inhalt.zuschauer) || Number.isNaN(inhalt.rollstuhl)) return null;
  if (typeof j.keine_vorkommnisse !== "boolean" || typeof (j.vorkommnisse ?? "") !== "string") return null;
  inhalt.keine_vorkommnisse = j.keine_vorkommnisse;
  inhalt.vorkommnisse = j.keine_vorkommnisse ? "" : String(j.vorkommnisse ?? "").slice(0, VORKOMMNISSE_MAX);
  inhalt.geschrieben_am = typeof j.geschrieben_am === "string" ? j.geschrieben_am.slice(0, 40) : "";
  return inhalt;
}

/**
 * Was vom Server kam, öffnen. aufruf = invoke (Tauri). Schon im Eingang
 * Liegendes wird nicht noch einmal geöffnet.
 * Geöffnet wird mit dem Schlüssel, den der Link trägt; geht es damit nicht
 * (oder ist keiner gemerkt), der Reihe nach mit den übrigen. WARUM: Ein
 * Bericht, den hier niemand öffnet, läuft auf dem Server irgendwann ab.
 * -> { neu: [Eingang-Einträge], nichtZuOeffnen, kaputt }
 */
export async function oeffnenAlle(daten, antwort, aufruf) {
  const bekannt = new Set(liste(daten).map(schluessel));
  const links = new Map((daten?.weblinks ?? []).map((l) => [l.id, l]));
  const neu = [];
  let nichtZuOeffnen = 0;
  let kaputt = 0;
  for (const z of serverZeilen(antwort)) {
    if (bekannt.has(schluessel(z))) continue;
    // Der Link muss UNSER Link dieser Person sein – sonst kennt dieser
    // Computer den Schlüssel nicht (z. B. Link vom anderen Planungsrechner).
    const link = links.get(z.link_id);
    const schluesselDazu = link?.seite_fp && link.person_id === z.person_id ? zumOeffnen(daten, link) : [];
    let klar = null;
    for (const bk of schluesselDazu) {
      try {
        klar = await aufruf("bericht_oeffnen", {
          privat: Array.from(vonB64u(bk.privat)),
          enc: Array.from(vonB64u(z.enc)),
          text: Array.from(vonB64u(z.text)),
          bindung: bindung(z.termin_id, link.seite_fp),
        });
        break;
      } catch {
        // Nicht dieser Schlüssel – den nächsten versuchen.
      }
    }
    if (klar === null) {
      nichtZuOeffnen++;
      continue;
    }
    const inhalt = inhaltLesen(klar, z.termin_id);
    if (!inhalt) {
      kaputt++;
      continue;
    }
    neu.push({ id: await kennungVon(z), termin_id: z.termin_id, person_id: z.person_id, link_id: z.link_id, fassung: z.fassung, eingegangen_am: z.eingegangen_am, inhalt });
  }
  return { neu, nichtZuOeffnen, kaputt };
}

/**
 * Geöffnete Berichte in den Eingang legen. -> neue daten
 * Eine neuere Fassung ersetzt den noch OFFENEN Bericht derselben Person für
 * denselben Abend; Erledigte bleiben. Alte Erledigte fallen weg.
 */
export function einarbeiten(daten, neu, jetzt) {
  const grenze = new Date(new Date(jetzt).getTime() - ERLEDIGT_TAGE * 86400000).toISOString();
  let eingang = liste(daten).filter((e) => !e.erledigt || (e.erledigt_am ?? "") >= grenze);
  for (const n of neu) {
    if (eingang.some((e) => schluessel(e) === schluessel(n))) continue;
    const ersetzt = eingang.filter((e) => !e.erledigt && e.termin_id === n.termin_id && e.person_id === n.person_id);
    // Ist der offene schon neuer (sollte nicht vorkommen): der bleibt.
    if (ersetzt.some((e) => neuerAls(e, n))) continue;
    eingang = eingang.filter((e) => !ersetzt.includes(e));
    eingang.push({ ...n, geholt_am: jetzt, erledigt: "", erledigt_am: "", beim_server: true });
  }
  return { ...daten, berichte_eingang: eingang };
}

/**
 * Die Berichte, die sicher im Team-Stand auf dem Server liegen: im zuletzt
 * gesendeten oder geholten gemeinsamen Stand (teamstand.basis) – nicht nur
 * hier im Tresor. -> Set von Schlüsseln
 */
function imTeamStand(daten) {
  const l = teamstandVon(daten).basis?.listen?.berichte_eingang;
  return new Set((Array.isArray(l) ? l : []).map(schluessel));
}

/**
 * Was darf dem Server als „abgeholt“ gemeldet werden? Alles, was er gerade
 * geliefert hat UND was im Team-Stand liegt – egal, welcher Computer es geholt
 * hat. -> Listen zu höchstens 200 (stufen.js)
 */
export function abgeholtListen(daten, antwort) {
  const da = imTeamStand(daten);
  const zeilen = serverZeilen(antwort).filter((z) => da.has(schluessel(z)));
  const meldung = abgeholtMeldung(zeilen);
  const teile = [];
  for (let i = 0; i < meldung.length; i += 200) teile.push(meldung.slice(i, i + 200));
  return teile;
}

/** Was noch im Briefkasten liegt. Ändert auf dem Server nichts. Wirft offline. */
async function briefkastenLesen(team, aufruf) {
  const text = await aufruf("berichte_holen", { ...ausweis(team), planId: team.plan_id });
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("Die Antwort des Servers war nicht lesbar.");
  }
}

/** Merker beim_server nachziehen: genau die Einträge, deren Kopie noch dort liegt. */
function beimServerSetzen(daten, noch) {
  if (liste(daten).every((e) => !!e.beim_server === noch.has(schluessel(e)))) return daten;
  return {
    ...daten,
    berichte_eingang: liste(daten).map((e) => {
      const { beim_server: _, ...rest } = e;
      return noch.has(schluessel(e)) ? { ...rest, beim_server: true } : rest;
    }),
  };
}

/**
 * Von dem, was der Server gerade geliefert hat (antwort), alles als „abgeholt“
 * melden, was im Team-Stand liegt; danach die Merker nachziehen.
 * -> { daten, meldeFehler }
 */
async function abgeholtMelden(daten, antwort, aufruf, speichern) {
  const team = daten.team;
  const noch = new Set(serverZeilen(antwort).map(schluessel));
  const jeMeldung = new Map(serverZeilen(antwort).map((z) => [`${z.termin_id}|${z.person_id}|${z.fassung}`, schluessel(z)]));
  let meldeFehler = "";
  for (const teil of abgeholtListen(daten, antwort)) {
    try {
      await aufruf("berichte_abgeholt", { ...ausweis(team), planId: team.plan_id, abgeholtJson: JSON.stringify(teil) });
      for (const x of teil) noch.delete(jeMeldung.get(`${x.termin_id}|${x.person_id}|${x.fassung}`));
    } catch (e) {
      // Nicht schlimm: Der Merker bleibt, die Automatik versucht es wieder.
      meldeFehler = String(e?.message ?? e);
    }
  }
  const nachher = beimServerSetzen(daten, noch) === daten ? daten : await speichern((d) => beimServerSetzen(d, noch));
  return { daten: nachher, meldeFehler };
}

/**
 * Abholen (Netz über Rust, mTLS): holen, öffnen, sicher speichern. „Abgeholt“
 * meldet dieser Aufruf nur, was schon im Team-Stand liegt – was neu ist, erst
 * nach dem nächsten Senden (abgeholtNachmelden, über die Automatik).
 * speichern(fn) = aendern ohne Strg+Z-Verlauf, wartet auf den Tresor.
 * -> null (Plan nicht geteilt) oder { daten, neu, nichtZuOeffnen, kaputt, meldeFehler }
 * Wirft, wenn Holen oder Speichern nicht klappt (dann wurde nichts gemeldet).
 */
export async function abholen(daten, aufruf, speichern, jetzt = new Date().toISOString()) {
  const team = daten?.team;
  if (!mitwirkendeErlaubt(team)) return null;
  const antwort = await briefkastenLesen(team, aufruf);
  const g = await oeffnenAlle(daten, antwort, aufruf);
  const gespeichert = g.neu.length ? await speichern((d) => einarbeiten(d, g.neu, jetzt)) : daten;
  const r = await abgeholtMelden(gespeichert, antwort, aufruf, speichern);
  return { daten: r.daten, neu: g.neu.length, nichtZuOeffnen: g.nichtZuOeffnen, kaputt: g.kaputt, meldeFehler: r.meldeFehler };
}

/** Liegt ein Bericht im Team-Stand, dessen Kopie der Server noch hat? Fragt die Automatik nach dem Senden. */
export function abgeholtNoetig(daten) {
  if (!mitwirkendeErlaubt(daten?.team) || !liste(daten).some((e) => e.beim_server)) return false;
  const da = imTeamStand(daten);
  return liste(daten).some((e) => e.beim_server && da.has(schluessel(e)));
}

/**
 * Nach dem Senden: „abgeholt“ melden. WARUM vorher noch einmal nachsehen,
 * statt einfach die gemerkten Fassungen zu melden: Wurde der Plan inzwischen
 * zurückgezogen und neu geteilt, zählt der Server die Fassungen wieder ab 1 –
 * die alte Meldung löschte dann einen NEUEN Bericht, den noch niemand hat.
 * Wirft, wenn es nicht klappt.
 */
export async function abgeholtNachmelden(daten, aufruf, speichern) {
  if (!abgeholtNoetig(daten)) return daten;
  const r = await abgeholtMelden(daten, await briefkastenLesen(daten.team, aufruf), aufruf, speichern);
  if (r.meldeFehler) throw new Error(r.meldeFehler);
  return r.daten;
}

/**
 * Lohnt es sich, von selbst nach Abendberichten zu sehen (Push A2)? Nur mit
 * Briefkasten, und nur, wenn eine feste Vorstellung
 * mit Abendspielleitung in den letzten Tagen war (oder heute ist).
 * WARUM HOLEN_TAGE = 8: Der Server nimmt Berichte bis EINSCHLIESSLICH 7 Tage
 * nach der Vorstellung an (dispo_bericht.rs, EINWURF_TAGE) – einen Tag mehr,
 * damit ein Bericht vom späten Abend des 7. Tages noch ankommt.
 */
export const HOLEN_TAGE = 8;
export function holenNoetig(daten, heute) {
  if (!mitwirkendeErlaubt(daten?.team) || !aeltester(daten)) return false;
  const ab = tagPlus(heute, -HOLEN_TAGE);
  return (daten.termine ?? []).some((t) => t?.art === "vorstellung" && t.status === "fest" && !!t.abendspielleitung_id && t.datum >= ab && t.datum <= heute);
}

/** Strg+Z: Der Eingang geht nicht mit zurück (siehe oben). */
export function mitAktuellemEingang(vorher, jetzt) {
  return { ...vorher, berichte_eingang: liste(jetzt) };
}

// ---- Anzeigen und Übernehmen -------------------------------------------------

export const termin = (daten, e) => (daten?.termine ?? []).find((t) => t.id === e.termin_id) ?? null;

/**
 * Was geht mit diesem Bericht? -> "uebernehmen" | "vorhanden" | "probenbericht" | "ohne_termin"
 * „vorhanden“: Es gibt schon einen Abendbericht – Feld für Feld (zusammenfuehren).
 */
export function moeglich(daten, e) {
  const t = termin(daten, e);
  if (!t) return "ohne_termin";
  const b = berichtFinden(daten, t.id);
  if (!b) return "uebernehmen";
  // Ein Bericht behält seine Art (berichte.js): Probenbericht lässt sich nicht mit einem Abendbericht mischen.
  return b.art === "abend" ? "vorhanden" : "probenbericht";
}

/** Formular-Werte (wie im Bericht-Fenster) aus dem Handy-Inhalt. */
export function alsFormular(daten, e, id = neueId()) {
  const t = termin(daten, e);
  const i = e.inhalt;
  return {
    ...leerBericht(id, t, "abend"),
    einlass: i.einlass,
    beginn: i.beginn,
    pause_von: i.pause_von,
    pause_bis: i.pause_bis,
    ende: i.ende,
    zuschauer: i.zuschauer === null ? "" : String(i.zuschauer),
    rollstuhl: i.rollstuhl === null ? "" : String(i.rollstuhl),
    keine_vorkommnisse: i.keine_vorkommnisse,
    vorkommnisse: i.vorkommnisse,
  };
}

const markieren = (daten, id, erledigt, jetzt) => ({
  ...daten,
  berichte_eingang: liste(daten).map((e) => (e.id === id ? { ...e, erledigt, erledigt_am: jetzt } : e)),
});

/** Als Abendbericht übernehmen (nur, wenn es noch keinen gibt). -> neue daten */
export function uebernehmen(daten, id, jetzt) {
  const e = liste(daten).find((x) => x.id === id);
  if (!e) throw new Error("Diesen Bericht gibt es im Eingang nicht (mehr).");
  const m = moeglich(daten, e);
  if (m === "ohne_termin") throw new Error("Den Termin zu diesem Bericht gibt es nicht mehr. Du kannst ihn nur verwerfen.");
  if (m !== "uebernehmen") throw new Error("Zu diesem Termin gibt es schon einen Bericht.");
  const { fehler, wert } = berichtPruefen(alsFormular(daten, e), daten, jetzt);
  if (Object.keys(fehler).length) throw new Error(`Der Bericht vom Handy passt nicht: ${Object.values(fehler)[0]}`);
  return markieren(berichtSetzen(daten, wert), id, "uebernommen", jetzt);
}

// ---- Schon ein Bericht da: Feld für Feld (W5-4b) -----------------------------
//
// Die Regel (so steht sie auch im Fenster):
//  - Gleich: nichts zu tun.
//  - Nur eine Seite hat etwas: das wird genommen („ergänzt“ bzw. „bleibt“).
//  - Beide haben etwas Verschiedenes: Du wählst – Dispo wählt NICHT still vor.
// Pause (Anfang + Ende) und Vorkommnisse (Haken + Text) sind je EIN Feld:
// halbe Pausen oder „keine Vorkommnisse“ mit Text gäbe es sonst.

export const VERGLEICH_FELDER = [
  { feld: "einlass", name: "Einlass" },
  { feld: "beginn", name: "Beginn" },
  { feld: "pause", name: "Pause" },
  { feld: "ende", name: "Ende" },
  { feld: "zuschauer", name: "Zuschauer:innen" },
  { feld: "rollstuhl", name: "Rollstuhl-Plätze" },
  { feld: "vorkommnisse", name: "Vorkommnisse" },
];

/** Wert eines Feldes als Text (leer = ""). quelle = Bericht oder Handy-Inhalt. */
function feldText(q, feld) {
  if (feld === "pause") return q.pause_von || q.pause_bis ? `${q.pause_von}–${q.pause_bis}` : "";
  if (feld === "zuschauer" || feld === "rollstuhl") return Number.isInteger(q[feld]) ? String(q[feld]) : "";
  if (feld === "vorkommnisse") return q.keine_vorkommnisse ? "keine" : (q.vorkommnisse ?? "").trim();
  return q[feld] ?? "";
}

/**
 * Bericht im Plan und Bericht vom Handy nebeneinander.
 * -> null (kein Abendbericht im Plan) oder
 *    [{ feld, name, alt, neu, art: "gleich"|"ergaenzt"|"bleibt"|"waehlen" }]
 */
export function vergleich(daten, e) {
  const t = termin(daten, e);
  const b = t && berichtFinden(daten, t.id);
  if (!b || b.art !== "abend") return null;
  return VERGLEICH_FELDER.map(({ feld, name }) => {
    const alt = feldText(b, feld);
    const neu = feldText(e.inhalt, feld);
    const art = alt === neu ? "gleich" : !alt ? "ergaenzt" : !neu ? "bleibt" : "waehlen";
    return { feld, name, alt, neu, art };
  });
}

/**
 * Zusammenführen. wahl = { [feld]: "alt"|"neu" } für jedes Feld mit
 * art "waehlen". -> neue daten (Bericht ersetzt, Eingang „übernommen“)
 */
export function zusammenfuehren(daten, id, wahl, jetzt) {
  const e = liste(daten).find((x) => x.id === id && !x.erledigt);
  if (!e) throw new Error("Diesen Bericht gibt es im Eingang nicht (mehr).");
  const v = vergleich(daten, e);
  if (!v) throw new Error("Zu diesem Termin gibt es keinen Abendbericht zum Vergleichen.");
  const offen = v.filter((z) => z.art === "waehlen" && wahl?.[z.feld] !== "alt" && wahl?.[z.feld] !== "neu");
  if (offen.length) throw new Error(`Bitte wählen: ${offen.map((z) => z.name).join(", ")}.`);
  const b = berichtFinden(daten, e.termin_id);
  const h = alsFormular(daten, e, b.id);
  const f = { ...b, zuschauer: b.zuschauer ?? "", rollstuhl: b.rollstuhl ?? "" };
  const vomHandy = (feld) => {
    const z = v.find((x) => x.feld === feld);
    return z.art === "ergaenzt" || (z.art === "waehlen" && wahl[feld] === "neu");
  };
  for (const feld of ["einlass", "beginn", "ende", "zuschauer", "rollstuhl"]) if (vomHandy(feld)) f[feld] = h[feld];
  if (vomHandy("pause")) [f.pause_von, f.pause_bis] = [h.pause_von, h.pause_bis];
  if (vomHandy("vorkommnisse")) [f.keine_vorkommnisse, f.vorkommnisse] = [h.keine_vorkommnisse, h.vorkommnisse];
  // Zahl vom Handy ist von Hand gezählt (nicht aus dem Ticket-Einlass).
  if (vomHandy("zuschauer")) f.quelle = "hand";
  const { fehler, wert } = berichtPruefen(f, daten, jetzt);
  if (Object.keys(fehler).length) throw new Error(`So passt es nicht zusammen: ${Object.values(fehler)[0]}`);
  return markieren(berichtSetzen(daten, wert), id, "uebernommen", jetzt);
}

/** Verwerfen (bleibt als „verworfen“ sichtbar, bis er nach ERLEDIGT_TAGE wegfällt). */
export function verwerfen(daten, id, jetzt) {
  if (!liste(daten).some((x) => x.id === id && !x.erledigt)) throw new Error("Diesen Bericht gibt es im Eingang nicht (mehr).");
  return markieren(daten, id, "verworfen", jetzt);
}

/** Erledigten Bericht wieder öffnen (z. B. nach Strg+Z des Übernehmens). */
export function wiederOeffnen(daten, id) {
  const e = liste(daten).find((x) => x.id === id);
  if (!e?.erledigt) throw new Error("Diesen Bericht gibt es im Eingang nicht (mehr).");
  // Gibt es inzwischen einen neueren offenen Bericht derselben Person, geht das nicht.
  if (offene(daten).some((x) => x.termin_id === e.termin_id && x.person_id === e.person_id)) throw new Error("Es gibt schon einen neueren Bericht dieser Person für diesen Abend.");
  return { ...daten, berichte_eingang: liste(daten).map((x) => (x.id === id ? { ...x, erledigt: "", erledigt_am: "" } : x)) };
}

/** Kurz für die Liste: "98 Zuschauer:innen · Vorkommnisse" */
export function kurz(e) {
  const i = e.inhalt;
  const teile = [];
  if (Number.isInteger(i.zuschauer)) teile.push(`${i.zuschauer} ${i.zuschauer === 1 ? "Zuschauer:in" : "Zuschauer:innen"}`);
  if (i.keine_vorkommnisse) teile.push("keine Vorkommnisse");
  else if (i.vorkommnisse) teile.push("Vorkommnisse");
  return teile.join(" · ") || "ohne Zahlen";
}
