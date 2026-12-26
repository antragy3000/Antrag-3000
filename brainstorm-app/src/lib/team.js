// Brainstorm im Team (Schritt B7c) – reine Logik ohne Fenster, mit `npm test`
// prüfbar.
//
// Ablauf:
//   1. In Dispo „Brainstorm 3000 auch ins Team holen“. Dispo legt einen
//      Einmal-Code in unser Postfach auf diesem Computer.
//   2. Hier erscheint die Frage „Auch mit dem Team verbinden?“. Bis dahin geht
//      NICHTS ins Netz.
//   3. Nach dem Klick: eigenen Schlüssel erzeugen und ZUERST im Tresor
//      speichern, DANN den Code einlösen, DANN den Ausweis speichern, zuletzt
//      den Vorschlag weglegen. WARUM der Schlüssel zuerst: Geht die Antwort
//      verloren, gibt der Server den Ausweis nur demselben Schlüssel noch
//      einmal. So reicht es, noch einmal auf „Verbinden“ zu klicken.
//
// Gespeichert in der Organisation (im Tresor), beides STUFE 1:
//   daten.team_anmeldung  { konto_kennung, erstellt_am, schluessel_pem }  – nur
//                         zwischen Schritt „Schlüssel“ und „Ausweis“
//   daten.team            { adresse, geraet_name, ausweis_pem, konto_kennung,
//                           team_name, vorschlag, verbunden_am, server, ausweis_am }
// Nichts davon kommt in ein geteiltes Projekt (teilen.js kennt es nicht), und
// beim Einlesen einer Sicherung fällt beides weg (ohneTeam): Der Ausweis
// gehört zu DIESEM Computer.
//
// Projekte werden hier nicht geteilt, das kommt mit B7d.

const TEXT_MAX = 200;
const text = (v) => (typeof v === "string" ? [...v].slice(0, TEXT_MAX).join("") : "");
const PROGRAMM_NAME = { antrag: "Antrag 3000", dispo: "Dispo 3000", brainstorm: "Brainstorm 3000" };

/** Die Verbindung zum Team – oder null. */
export function teamVon(daten) {
  const t = daten?.team;
  if (!t || typeof t.ausweis_pem !== "string" || !t.ausweis_pem.includes("BEGIN CERTIFICATE") || !text(t.adresse) || !text(t.konto_kennung)) return null;
  return {
    adresse: text(t.adresse),
    geraet_name: text(t.geraet_name),
    ausweis_pem: t.ausweis_pem,
    konto_kennung: text(t.konto_kennung),
    team_name: text(t.team_name),
    vorschlag: text(t.vorschlag),
    verbunden_am: text(t.verbunden_am),
    server: text(t.server),
    ausweis_am: text(t.ausweis_am) || text(t.verbunden_am),
  };
}

/** Team-Verbindung vergessen – und beim Einlesen einer Sicherung. */
export function ohneTeam(daten) {
  if (!daten || !("team" in daten || "team_anmeldung" in daten)) return daten;
  const { team: _t, team_anmeldung: _a, ...rest } = daten;
  return rest;
}

/** Schlüssel einer angefangenen Anmeldung zu genau diesem Vorschlag, sonst "". */
function angefangen(daten, v) {
  const a = daten?.team_anmeldung;
  return a && a.konto_kennung === v.konto_kennung && a.erstellt_am === v.erstellt_am && typeof a.schluessel_pem === "string" ? a.schluessel_pem : "";
}

/** Zeit vom Server („JJJJ-MM-TT hh:mm:ss“, UTC) -> Date, unlesbar = null. */
export function ablaufZeit(s) {
  const d = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(s ?? "") ? new Date(`${s.replace(" ", "T")}Z`) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
}

/**
 * Was ist mit dem Vorschlag aus Dispo?
 *   null           keiner da
 *   "erledigt"     schon eingelöst, die Datei kann weg
 *   "unterbrochen" Anmeldung begonnen, Ausweis fehlt noch: noch einmal versuchen
 *                  (geht auch nach Ablauf, wenn der Server den Code schon kannte)
 *   "abgelaufen"   zu spät
 *   "offen"        fragen
 */
export function vorschlagStand(daten, v, jetzt = new Date()) {
  if (!v) return null;
  const t = teamVon(daten);
  if (t && t.vorschlag === v.erstellt_am && t.konto_kennung === v.konto_kennung) return "erledigt";
  if (angefangen(daten, v)) return "unterbrochen";
  const bis = ablaufZeit(v.ablauf);
  return !bis || bis <= jetzt ? "abgelaufen" : "offen";
}

/**
 * „Verbinden“ (erst nach dem Klick aufrufen).
 * @param {object} o
 * @param {{konto_kennung: string, erstellt_am: string, team_name: string}} o.vorschlag  so, wie er angezeigt wurde
 * @param {{kopplung_id: string, schluessel: string}} o.kopplung
 * @param {object} o.daten  die offene Organisation
 * @param {(cmd: string, args?: object) => Promise<any>} o.aufruf  invoke (im Test eine Attrappe)
 * @param {(fn: (daten: object) => object) => Promise<void>} o.speichern
 * @param {string} o.jetzt
 */
export async function verbinden({ vorschlag: v, kopplung, daten, aufruf, speichern, jetzt }) {
  let schluessel = angefangen(daten, v);
  if (!schluessel) {
    schluessel = await aufruf("team_schluessel_neu");
    await speichern((d) => ({ ...d, team_anmeldung: { konto_kennung: v.konto_kennung, erstellt_am: v.erstellt_am, schluessel_pem: schluessel } }));
  }
  const z = await aufruf("team_beitreten", {
    kopplungId: kopplung.kopplung_id,
    schluessel: kopplung.schluessel,
    kontoKennung: v.konto_kennung,
    erstelltAm: v.erstellt_am,
    schluesselPem: schluessel,
  });
  const team = teamVon({ team: { ...z, konto_kennung: v.konto_kennung, team_name: v.team_name, vorschlag: v.erstellt_am, verbunden_am: jetzt, ausweis_am: jetzt } });
  if (!team) throw new Error("Der Team-Server hat keinen gültigen Ausweis geliefert.");
  await speichern((d) => ({ ...ohneTeam(d), team }));
  // Klappt das Weglegen nicht, gilt der Vorschlag trotzdem als „erledigt“.
  await aufruf("team_vorschlag_entfernen", { kopplungId: kopplung.kopplung_id }).catch(() => {});
}

/** „Nicht verbinden“: Vorschlag weglegen. Eine bestehende Verbindung bleibt. */
export async function ablehnen({ kopplung, daten, aufruf, speichern }) {
  await aufruf("team_vorschlag_entfernen", { kopplungId: kopplung.kopplung_id });
  if (daten.team_anmeldung) await speichern(({ team_anmeldung: _weg, ...rest }) => rest);
}

/**
 * „Verbindung prüfen“: fragt den Server, in welchem Konto wir sind.
 * -> Satz für die Oberfläche; wirft, wenn etwas nicht stimmt.
 */
export async function pruefen({ daten, aufruf }) {
  const t = teamVon(daten);
  if (!t) throw new Error("Brainstorm ist nicht mit einem Team verbunden.");
  const json = await aufruf("konto_lesen", { adresse: t.adresse, ausweisPem: t.ausweis_pem });
  let k = null;
  try {
    k = JSON.parse(json);
  } catch {
    // gleich unten gemeldet
  }
  if (!text(k?.kennung)) throw new Error("Die Antwort des Servers zum Konto war nicht lesbar.");
  if (k.kennung !== t.konto_kennung || k.app !== "brainstorm") throw new Error("Der Server ordnet Brainstorm einem anderen Konto zu als Dispo. Trenne die Verbindung und hol Brainstorm in Dispo noch einmal ins Team.");
  const programme = Object.keys(PROGRAMM_NAME).filter((p) => Array.isArray(k.programme) && k.programme.includes(p)).map((p) => PROGRAMM_NAME[p]);
  return `Gleiches Konto ✓${text(k.name) ? ` Team „${text(k.name)}“.` : ""}${programme.length ? ` Auf diesem Computer verbunden: ${programme.join(", ")}.` : ""}`;
}

// ---- Ausweis erneuern (B7d-2) ----
// Ausweise gelten 90 Tage, danach nimmt der Server sie noch 90 Tage zum
// Nachholen an (Rechner war länger aus). Die Zahlen stehen im Server fest.
export const ERNEUERN_AB_TAG = 45; // wie Dispo
const GUELTIG_TAGE = 90;
const NACHHOLEN_BIS_TAG = 180;

/** -> null (nichts zu tun) | "erneuern" | "nachholen" | "zu spät" */
export function ausweisStand(daten, jetzt = new Date()) {
  const t = teamVon(daten);
  if (!t) return null;
  const tage = (jetzt - new Date(t.ausweis_am)) / 86400000;
  // Datum unlesbar oder in der Zukunft (Uhr verstellt): lieber erneuern.
  if (!(tage >= 0)) return "erneuern";
  if (tage < ERNEUERN_AB_TAG) return null;
  // Am letzten Tag schon nachholen: Der alte Ausweis kann jede Stunde ablaufen.
  return tage < GUELTIG_TAGE - 1 ? "erneuern" : tage < NACHHOLEN_BIS_TAG ? "nachholen" : "zu spät";
}

/**
 * Ausweis erneuern, falls es Zeit ist. Läuft von selbst, solange Brainstorm mit
 * einem Team verbunden ist. Gesendet wird nur ein neuer öffentlicher Schlüssel
 * (beim Nachholen dazu der alte Ausweis und eine Unterschrift).
 * -> true, wenn ein neuer Ausweis gespeichert wurde
 */
export async function ausweisErneuern({ daten, aufruf, speichern, jetzt = new Date() }) {
  const stand = ausweisStand(daten, jetzt);
  if (stand !== "erneuern" && stand !== "nachholen") return false;
  const t = teamVon(daten);
  const neu = await aufruf("ausweis_erneuern", { adresse: t.adresse, server: t.server, ausweisPem: t.ausweis_pem, nachholen: stand === "nachholen" });
  if (typeof neu !== "string" || !neu.includes("BEGIN CERTIFICATE")) throw new Error("Der Team-Server hat keinen gültigen Ausweis geliefert.");
  let gespeichert = false;
  await speichern((d) => {
    // Inzwischen getrennt oder neu verbunden? Dann gilt, was jetzt dort steht.
    if (d.team?.ausweis_pem !== t.ausweis_pem) return d;
    gespeichert = true;
    return { ...d, team: { ...d.team, ausweis_pem: neu, ausweis_am: jetzt.toISOString() } };
  });
  return gespeichert;
}

/** Hinweis für die Seite „Verbindungen“, wenn das Erneuern überfällig ist, sonst "". */
export function ausweisHinweis(daten, jetzt = new Date()) {
  const stand = ausweisStand(daten, jetzt);
  if (stand === "zu spät") return "Der Ausweis für den Team-Server ist schon zu lange abgelaufen. Trenne die Verbindung und hol Brainstorm in Dispo noch einmal ins Team.";
  if (stand === "nachholen") return "Der Ausweis für den Team-Server ist abgelaufen. Brainstorm holt einen neuen, sobald es den Server erreicht.";
  return "";
}

const datum = (iso) => (/^\d{4}-\d{2}-\d{2}/.test(iso ?? "") ? iso.slice(0, 10).split("-").reverse().join(".") : "");

/** Ein Satz für die Seite „Verbindungen“. */
export function statusText(daten) {
  const t = teamVon(daten);
  if (!t) return "Nicht mit einem Team verbunden.";
  const seit = datum(t.verbunden_am);
  return `Verbunden mit dem Team${t.team_name ? ` „${t.team_name}“` : ""}${seit ? ` seit ${seit}` : ""}.`;
}
