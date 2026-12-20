// Gemeinsam planen (D3b-4, lokaler Teil): einen Team-Stand einarbeiten und
// alles aufheben, was dafür nötig ist. Diese Datei rechnet nur – Holen und
// Senden über das Netz kommen erst mit dem Server-Teil dazu.
//
// daten.teamstand (Stufe 1 – bleibt auf diesem Computer; stufen.js kennt
// das Feld nicht, darum steht es in keinem Paket):
//   basis      gemeinsamer Stand, den dieser Computer zuletzt mit dem Team
//              hatte (nach dem Holen oder Senden). Ohne ihn lässt sich nicht
//              sagen, WER etwas geändert hat.
//   version    Nummer des Team-Stands auf dem Server dazu (vom Server, hier
//              nur verglichen).
//   runde      zählt jedes Einarbeiten. Strg+Z geht nicht hinter eine Runde
//              zurück (rueckgaengigErlaubt).
//   geholt_am  wann zuletzt eingearbeitet.
//   hinweise   was sich durchs Team geändert hat (zum Lesen, ausblendbar).
//   konflikte  beide haben denselben Eintrag geändert – meine Fassung gilt,
//              die des Teams steht NUR hier. Darum nie gekürzt, nur vom
//              Menschen ausgeblendet.
//
// WARUM alles in einem Feld von daten: Es wird mit dem Plan zusammen in einem
// Rutsch im Tresor gespeichert. Getrennt gespeichert könnte nach einem
// Absturz die Basis nicht mehr zum Plan passen – dann hielte der nächste
// Abgleich eigene Änderungen fürs Team und umgekehrt.
import { zusammenfuehren, teamFassungNehmen, unbekannterStand, LEER, gleich } from "./teamstand.js";
import { geteilterStand } from "./stufen.js";
import { beteiligtText, raumText, sperrText } from "./termine.js";
import { zeitraumText } from "./anfragen.js";

/** Einfache Hinweise höchstens so viele (ältere fallen weg). */
export const MAX_HINWEISE = 300;

/** daten.teamstand mit allen Feldern (fehlt er, ein leerer). */
export function teamstandVon(daten) {
  const t = daten?.teamstand && typeof daten.teamstand === "object" ? daten.teamstand : {};
  return {
    basis: t.basis && typeof t.basis === "object" ? t.basis : null,
    version: Number.isInteger(t.version) ? t.version : null,
    runde: Number.isInteger(t.runde) ? t.runde : 0,
    geholt_am: typeof t.geholt_am === "string" ? t.geholt_am : null,
    hinweise: Array.isArray(t.hinweise) ? t.hinweise : [],
    konflikte: Array.isArray(t.konflikte) ? t.konflikte : [],
  };
}

/**
 * Neue Verbindung oder getrennt: Basis und Nummer gehören zum ALTEN Plan und
 * müssen weg. WARUM: Jeder Plan zählt auf dem Server von vorn. Mit der hohen
 * alten Nummer hielte dieser Computer jeden Stand des neuen Teams für veraltet,
 * holte ihn nie – und jedes Senden endete als Konflikt. Hinweise, Konflikte
 * und die Runde (Strg+Z) bleiben.
 */
export function teamstandVergessen(daten) {
  if (!daten?.teamstand) return daten;
  return { ...daten, teamstand: { ...teamstandVon(daten), basis: null, version: null } };
}

/**
 * Gehört der gemerkte Stand gar nicht zu diesem Plan? Nach jedem Holen und
 * Senden sind beide Nummern gleich (team.version = Basis fürs Senden,
 * teamstand.version = eingearbeitet). Verschieden = Rest von einem früheren
 * Team (bis Dispo 0.3.0 blieb er beim Neuverbinden stehen).
 */
export function standFremd(daten) {
  const v = daten?.team?.version;
  const ts = teamstandVon(daten).version;
  return Number.isInteger(v) && ts !== null && v !== ts;
}

/**
 * Den fremden Stand durch „unbekannt“ ersetzen, damit der nächste Abgleich
 * den echten einarbeitet. WARUM nicht mit der alten Basis weiterrechnen: Was
 * darin steht und dem Team fehlt, sähe wie „vom Team gelöscht“ aus und wäre
 * hier weg. So bleibt im Zweifel beides erhalten.
 */
export const teamstandUnbekannt = (daten) => ({ ...daten, teamstand: { ...teamstandVon(daten), basis: unbekannterStand(), version: null } });

const schluessel = (x) => `${x.liste}:${x.id}`;
const datum = (d) => (typeof d === "string" && /^\d{4}-\d\d-\d\d$/.test(d) ? d.split("-").reverse().join(".") : "");

function finde(daten, liste, id) {
  if (liste === "raeume") return (daten?.spielstaetten ?? []).flatMap((s) => s.raeume ?? []).find((r) => r?.id === id);
  return (daten?.[liste] ?? []).find((e) => e?.id === id);
}

/** Wie ein Eintrag in Hinweisen heißt (Termin mit Datum, Person mit Rufnamen …). */
export function bezeichnung(liste, e, daten) {
  if (liste === "org") return "Arbeitszeit-Regeln";
  if (!e) return "(unbekannt)";
  switch (liste) {
    case "termine":
      return `${e.titel || "Termin"} am ${datum(e.datum)}${e.von ? `, ${e.von} Uhr` : ""}`;
    case "personen":
      return e.rufname || e.name || "Person";
    case "produktionen":
      return e.titel || "Produktion";
    case "serien":
      return `Serie „${e.vorlage?.titel || "ohne Titel"}“`;
    case "berichte": {
      const t = finde(daten, "termine", e.termin_id);
      return `Abendbericht${t ? ` zu ${bezeichnung("termine", t)}` : ""}`;
    }
    case "raumsperren":
      return `Sperre ${raumText(daten ?? {}, e.raum_id) || "eines Raums"} ${sperrText(e)}`;
    // Nie einen Schlüssel oder Link zeigen – nur, zu wem er gehört.
    case "weblinks":
      return `Link für ${finde(daten, "personen", e.person_id)?.rufname ?? "gelöschte Person"}`;
    case "anfragen":
      return `Anfrage ${zeitraumText(e)}`;
    case "vorschlaege": {
      const t = finde(daten, "termine", e.termin_id);
      return `Terminvorschlag${t ? ` zu ${bezeichnung("termine", t)}` : ""}`;
    }
    case "berichte_eingang": {
      const t = finde(daten, "termine", e.termin_id);
      return `Abendbericht vom Handy${t ? ` zu ${bezeichnung("termine", t)}` : ""}`;
    }
    case "probeplaene": {
      const t = finde(daten, "termine", e.termin_id);
      return `Probeplan${t ? ` zu ${bezeichnung("termine", t)}` : ""}`;
    }
    case "personengruppen":
      return `Personengruppe „${e.name || "ohne Namen"}“`;
    default:
      return e.name || e.titel || "Eintrag";
  }
}

/** Was ein Hinweis-Art für Menschen heißt. */
export const ART_TEXT = {
  neu: "neu vom Team",
  geaendert: "vom Team geändert",
  geloescht: "vom Team gelöscht",
  archiviert: "vom Team gelöscht – hier archiviert, weil noch etwas daran hängt",
  wiederhergestellt: "hier gelöscht, aber vom Team geändert – wieder da",
  behalten: "vom Team gelöscht – hier behalten, weil noch gebraucht oder geändert",
  doppelt: "zweiter Abendbericht zum selben Abend – nicht übernommen",
  einzeln: "zweimal am selben Serientag – gilt jetzt als einzelner Termin",
  // Links und Anfragen (teamMitwirkende.js)
  gesperrt: "vom Team gesperrt",
  link_doppelt: "zwei Computer hatten gleichzeitig einen Link ausgestellt – einer ist jetzt gesperrt. Falls du ihn schon verschickt hast, schicke bitte den gültigen",
  beendet: "vom Team beendet",
  vorschlag_laeuft: "hier aus der Liste entfernt, aber wieder da: Der Termin ist im Team wieder ein Entwurf, und die Anfrage läuft",
  vorschlag_doppelt: "zwei Computer haben gleichzeitig Zusagen für denselben Termin eingeholt – einer der beiden Vorschläge ist jetzt beendet. Schau im Termin nach, ob alle gefragt sind",
  erster_stand: "gemeinsamer Plan übernommen",
};

/**
 * Team-Stand einarbeiten.
 *   team    = gemeinsamer Stand vom Server (stufen.ausPaketen)
 *   version = seine Nummer auf dem Server (oder null)
 * -> { daten, senden, neu, konflikte, veraltet }
 *   veraltet: true = nicht neuer als der zuletzt eingearbeitete – nichts getan
 *             (z. B. eine Antwort, die unterwegs von einer neueren überholt wurde).
 *   senden:   true = der eigene Stand weicht jetzt vom Team ab (eigene
 *             Änderungen, oder meine Fassung bei Konflikten) – danach senden.
 *
 * Fehlt die Basis (gerade beigetreten, oder erster Abgleich nach dem
 * Gründen), gilt LEER: Dann ist alles, was nur hier steht, „von mir neu“ und
 * bleibt. WARUM nie der eigene Stand als Basis: Dann sähe alles, was dem Team
 * fehlt, wie „vom Team gelöscht“ aus – und wäre weg.
 *
 * Erst hier gilt ein Computer als „hat den Team-Stand“ (team.js,
 * sendenErlaubt). Ein Server OHNE gemeinsamen Stand ist kein Team-Stand –
 * dafür darf der Aufrufer diese Funktion nicht aufrufen.
 */
export function einarbeiten(daten, team, { version = null, jetzt = new Date().toISOString(), heute } = {}) {
  const ts = teamstandVon(daten);
  if (version !== null && (!Number.isInteger(version) || (ts.version !== null && version <= ts.version))) {
    return { daten, senden: false, neu: 0, konflikte: 0, veraltet: true };
  }
  const erster = !ts.basis;
  const r = zusammenfuehren(daten, ts.basis ?? LEER, team, heute ? { heute } : {});

  // Namen jetzt festhalten: Gelöschtes steht danach nirgends mehr.
  const benennen = (h) => {
    const e = h.inhalt ?? finde(r.daten, h.liste, h.id) ?? finde(daten, h.liste, h.id);
    return { ...h, titel: bezeichnung(h.liste, e, r.daten), am: jetzt };
  };
  let hinweise = r.hinweise.map(benennen);
  if (erster) {
    // Beim ersten Mal wäre jeder Eintrag „neu“ – eine Zeile reicht.
    const neuGezaehlt = hinweise.filter((h) => h.art === "neu").length;
    hinweise = hinweise.filter((h) => h.art !== "neu");
    if (neuGezaehlt) hinweise.unshift({ art: "erster_stand", liste: "", id: "", titel: `${neuGezaehlt} ${neuGezaehlt === 1 ? "Eintrag" : "Einträge"}`, am: jetzt });
  }
  const alle = [...hinweise, ...ts.hinweise];
  // Kürzen nur bei einfachen Hinweisen – „doppelt“ trägt den einzigen
  // Abendbericht, der bleibt immer.
  let einfache = 0;
  const behalten = alle.filter((h) => h.inhalt || ++einfache <= MAX_HINWEISE);

  const neueK = r.konflikte.map((k) => ({ ...k, titel: bezeichnung(k.liste, k.mein ?? k.team, r.daten), am: jetzt }));
  const ersetzt = new Set(neueK.map(schluessel));
  const konflikte = [...neueK, ...ts.konflikte.filter((k) => !ersetzt.has(schluessel(k)))];

  const teamstand = { basis: r.basis, version: version ?? ts.version, runde: ts.runde + 1, geholt_am: jetzt, hinweise: behalten, konflikte };
  const neu = { ...r.daten, teamstand };
  if (neu.team) neu.team = { ...neu.team, stand_uebernommen_am: neu.team.stand_uebernommen_am || jetzt };
  return { daten: neu, senden: r.senden, neu: r.hinweise.length, konflikte: r.konflikte.length, veraltet: false };
}

/**
 * Nach erfolgreichem Senden: Was gesendet wurde, ist jetzt der gemeinsame
 * Stand. `gesendet` = der Stand, aus dem die gesendeten Pakete gebaut
 * wurden – VOR dem Senden festgehalten, nicht danach aus daten gelesen
 * (in der Zwischenzeit kann hier schon wieder etwas geändert worden sein).
 */
export function nachSenden(daten, gesendet, version) {
  const ts = teamstandVon(daten);
  if (!gesendet?.listen || (Number.isInteger(ts.version) && Number.isInteger(version) && version <= ts.version)) return daten;
  return { ...daten, teamstand: { ...ts, basis: gesendet, version: Number.isInteger(version) ? version : ts.version } };
}

/** Der Stand, der gesendet würde (für nachSenden vorher festhalten). */
export const sendeStand = (daten) => geteilterStand(daten);

/** Der gemeinsame Teil eines Eintrags, wie er JETZT hier steht (oder undefined). */
function jetzigeFassung(daten, k) {
  const stand = geteilterStand(daten);
  return k.liste === "org" ? stand.org : stand.listen[k.liste]?.find((e) => e.id === k.id);
}

/**
 * Welche Fassung gilt bei einem Konflikt gerade? Aus dem Eintrag abgeleitet,
 * nicht gespeichert – so stimmt es auch nach Strg+Z oder späteren Änderungen.
 * -> "mein" | "team" | "weiter" (seitdem hier weiter geändert) | "weg" (gelöscht)
 */
export function konfliktZustand(daten, k) {
  const jetzt = jetzigeFassung(daten, k);
  if (!jetzt) return "weg";
  if (gleich(jetzt, k.team)) return "team";
  if (gleich(jetzt, k.mein)) return "mein";
  return "weiter";
}

/**
 * Bei einem Konflikt eine Fassung setzen: "team" oder "mein". Eine ganz
 * normale Änderung am Plan (mit Strg+Z rückgängig). Der Konflikt bleibt in
 * der Liste, bis er ausgeblendet wird – so lässt sich die Wahl umkehren.
 * Wurde der Eintrag hier inzwischen gelöscht, wird er NICHT neu angelegt.
 */
export function fassungWaehlen(daten, key, welche) {
  const ts = teamstandVon(daten);
  const k = ts.konflikte.find((x) => schluessel(x) === key);
  if (!k) throw new Error("Diesen Konflikt gibt es nicht mehr.");
  if (welche !== "team" && welche !== "mein") throw new Error("Unbekannte Fassung.");
  if (konfliktZustand(daten, k) === "weg") throw new Error("Diesen Eintrag gibt es hier nicht mehr.");
  const fassung = welche === "team" ? k.team : k.mein;
  if (!fassung) throw new Error("Diese Fassung gibt es nicht.");
  const neu = teamFassungNehmen(daten, { ...k, team: fassung });
  return k.liste === "probeplaene" ? blockNotizenMerken(daten, neu, key) : neu;
}

/**
 * Interne Block-Notizen stehen in keiner der beiden Fassungen (Stufe 1). Beim
 * Wechseln fielen sie darum mit ihren Blöcken weg – und „Doch meine Fassung“
 * brächte sie nicht zurück. Also merkt sie sich der Konflikt (nur auf diesem
 * Computer, daten.teamstand) und setzt sie wieder ein, sobald der Block da ist.
 */
function blockNotizenMerken(vorher, neu, key) {
  const ts = teamstandVon(neu);
  const k = ts.konflikte.find((x) => schluessel(x) === key);
  const bloecke = (vorher.probeplaene ?? []).find((p) => p?.id === k.id)?.bloecke ?? [];
  const notizen = { ...k.notizen, ...Object.fromEntries(bloecke.filter((b) => b.notiz).map((b) => [b.id, b.notiz])) };
  return {
    ...neu,
    probeplaene: neu.probeplaene.map((p) => (p?.id === k.id ? { ...p, bloecke: (p.bloecke ?? []).map((b) => ({ ...b, notiz: b.notiz || notizen[b.id] || "" })) } : p)),
    teamstand: { ...ts, konflikte: ts.konflikte.map((x) => (x === k ? { ...k, notizen } : x)) },
  };
}

/** Konflikt ausblenden (die nicht gewählte Fassung ist danach weg). */
export function konfliktAusblenden(daten, key) {
  const ts = teamstandVon(daten);
  return { ...daten, teamstand: { ...ts, konflikte: ts.konflikte.filter((x) => schluessel(x) !== key) } };
}

/** Alle einfachen Hinweise ausblenden; doppelte Abendberichte nur einzeln. */
export function hinweiseAusblenden(daten, key = null) {
  const ts = teamstandVon(daten);
  const weg = key === null ? (h) => !h.inhalt : (h) => schluessel(h) === key;
  return { ...daten, teamstand: { ...ts, hinweise: ts.hinweise.filter((h) => !weg(h)) } };
}

export const konfliktSchluessel = schluessel;

/**
 * Strg+Z: Der Plan geht zurück, der Team-Stand (Basis, Hinweise, Konflikte)
 * bleibt aktuell – sonst hielte der nächste Abgleich alte Team-Änderungen
 * für eigene.
 */
export function mitAktuellemTeamstand(vorher, jetzt) {
  const neu = { ...vorher };
  if (jetzt?.teamstand) neu.teamstand = jetzt.teamstand;
  else delete neu.teamstand;
  return neu;
}

/**
 * Darf Strg+Z diesen alten Stand zurückholen? Nicht über ein Einarbeiten
 * hinweg: Sonst wären die Änderungen des Teams hier weg – und gingen beim
 * nächsten Senden für alle verloren.
 */
export const rueckgaengigErlaubt = (vorher, jetzt) => teamstandVon(vorher).runde === teamstandVon(jetzt).runde;

export const RUECKGAENGIG_GESPERRT = "Weiter zurück geht es nicht: Dazwischen kamen Änderungen vom Team.";

// ---- Anzeige eines Konflikts: was ist an den beiden Fassungen anders? ----

const FELD_NAME = {
  titel: "Titel",
  datum: "Datum",
  von: "Beginn",
  bis: "Ende",
  raum_id: "Raum",
  produktion_id: "Produktion",
  status: "Status",
  art: "Art",
  hinweis: "Hinweis",
  beteiligte: "Wer ist dabei",
  rufname: "Rufname",
  name: "Name",
  archiviert: "Archiviert",
  ruhezeit_h: "Ruhezeit (Std.)",
  langer_tag_h: "Langer Tag (Std.)",
  tage_am_stueck: "Tage am Stück",
  reise_puffer_min: "Reise-Puffer (Min.)",
  von_datum: "Erster Tag",
  bis_datum: "Letzter Tag",
  ganztags: "Ganztägig",
  grund: "Grund",
  frist: "Frist",
  halbtage: "Halbe Tage",
  person_ids: "Gefragt",
  ansprech_id: "Ansprechperson",
  klaeren: "Zu klären",
  szenen: "Szenen",
  bloecke: "Ablauf",
  ganz: "Die ganze Probe da",
  probe_von: "Beginn der Probe",
  freigegeben_am: "Ablauf freigegeben",
  // Personengruppen (S4b)
  personen: "Personen",
  versand: "Mail geht",
  verteiler: "Verteileradresse",
  fuer: "Wofür",
  externe: "Von außerhalb",
};
const GRUPPE_WERT = { versand: { einzeln: "an jede Person einzeln", verteiler: "an die Verteileradresse" }, fuer: { spielplan: "nur für den Spielplan" } };

const personText = (id, daten) => (daten?.personen ?? []).find((p) => p.id === id)?.rufname ?? "gelöschte Person";
const szeneText = (id, daten) => (daten?.produktionen ?? []).flatMap((p) => p.szenen ?? []).find((s) => s.id === id)?.name ?? "?";
const beteiligteText = (liste, daten) => liste.map((e) => beteiligtText(daten, e)).join(", ");
const hatDaten = (daten) => !!daten && Array.isArray(daten.produktionen) && Array.isArray(daten.personen);

/** Ein Block des Probeplans in einer Zeile: „10:00–11:30 Am Hafen, Auftritt (Lea) – Schuhe mitbringen“ */
function blockText(b, daten) {
  const was = b.art === "pause" ? "Pause" : [...(b.szenen ?? []).map((id) => szeneText(id, daten)), b.inhalt].filter(Boolean).join(", ");
  const wer = beteiligteText(b.beteiligte ?? [], daten);
  return `${b.von}–${b.bis} ${was}${wer ? ` (${wer})` : ""}${b.hinweis ? ` – ${b.hinweis}` : ""}`.trim();
}

function wertText(feld, v, daten) {
  if (v === undefined || v === null || v === "") return "–";
  if (typeof v === "boolean") return v ? "ja" : "nein";
  if (feld === "raum_id") return (daten?.spielstaetten ?? []).flatMap((s) => s.raeume ?? []).find((r) => r.id === v)?.name ?? "anderer Raum";
  if (feld === "produktion_id") return (daten?.produktionen ?? []).find((p) => p.id === v)?.titel ?? "andere Produktion";
  if (feld === "datum" || feld === "von_datum" || feld === "bis_datum" || feld === "frist") return datum(v) || String(v);
  if (feld === "freigegeben_am") return "ja";
  if (feld === "ansprech_id") return personText(v, daten);
  if (GRUPPE_WERT[feld]?.[v]) return GRUPPE_WERT[feld][v];
  if (feld === "externe" && Array.isArray(v)) return v.map((x) => (x?.name ? `${x.name} <${x.email}>` : x?.email)).join(", ") || "–";
  if ((feld === "person_ids" || feld === "personen") && Array.isArray(v)) return v.map((id) => personText(id, daten)).join(", ") || "–";
  if (feld === "bloecke" && Array.isArray(v) && hatDaten(daten)) return v.map((b) => blockText(b, daten)).join(" · ") || "–";
  if (feld === "ganz" && Array.isArray(v) && hatDaten(daten)) return beteiligteText(v, daten) || "–";
  if (typeof v === "string" || typeof v === "number") return String(v);
  return null; // Listen/Gruppen: nur „anders“
}

/** -> [{ feld, name, mein, team }] (Texte; null = „anders“, ohne Einzelheiten) */
export function unterschiede(mein, team, daten) {
  const a = mein && typeof mein === "object" ? mein : {};
  const b = team && typeof team === "object" ? team : {};
  const quelle = a.regeln || b.regeln ? [a.regeln ?? {}, b.regeln ?? {}] : [a, b];
  const [x, y] = quelle;
  // „geaendert_am“ ist nur ein Merker – als Unterschied sagt er niemandem etwas.
  const felder = [...new Set([...Object.keys(x), ...Object.keys(y)])].filter((f) => f !== "id" && f !== "geaendert_am");
  return felder
    .filter((f) => !gleich(x[f] ?? null, y[f] ?? null))
    .map((f) => ({ feld: f, name: FELD_NAME[f] ?? f.replaceAll("_", " "), mein: wertText(f, x[f], daten), team: wertText(f, y[f], daten) }));
}
