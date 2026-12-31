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
//   daten.team_ruht       wie daten.team, nach „Verbindung trennen“: Der Ausweis
//                         liegt nur noch da und wird nicht benutzt. WARUM nicht
//                         löschen? Der Server führt Brainstorm weiter und gibt
//                         für denselben Computer keinen zweiten Ausweis aus. Mit
//                         dem alten kommt man selbst wieder hinein. Wird der
//                         Eintrag gesperrt, weist der Server auch ihn ab.
//   daten.team_belegt     true: Hier gibt es keinen Ausweis (mehr), aber der
//                         Server führt Brainstorm auf diesem Computer weiter
//                         („Ausweis löschen“, Vorschlag „schon benutzt“). Dann
//                         fehlt in Dispo der Knopf zum Dazuholen.
// Nichts davon kommt in ein geteiltes Projekt (teilen.js kennt es nicht), und
// beim Einlesen einer Sicherung fällt alles weg (ohneTeam): Der Ausweis
// gehört zu DIESEM Computer.
//
// Projekte werden hier nicht geteilt, das kommt mit B7d.

const TEXT_MAX = 200;
const text = (v) => (typeof v === "string" ? [...v].slice(0, TEXT_MAX).join("") : "");
const PROGRAMM_NAME = { antrag: "Antrag 3000", dispo: "Dispo 3000", brainstorm: "Brainstorm 3000" };

/** Die Verbindung zum Team – oder null. */
export const teamVon = (daten) => zugang(daten?.team);
/** Die getrennte Verbindung, zu der man selbst zurückkann – oder null. */
export const ruhendVon = (daten) => (teamVon(daten) ? null : zugang(daten?.team_ruht));

function zugang(t) {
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

/** Alles vom Team vergessen, auch den Ausweis – und beim Einlesen einer Sicherung. */
export function ohneTeam(daten) {
  if (!daten || !("team" in daten || "team_anmeldung" in daten || "team_ruht" in daten || "team_belegt" in daten)) return daten;
  const { team: _t, team_anmeldung: _a, team_ruht: _r, team_belegt: _b, ...rest } = daten;
  return rest;
}

/** „Verbindung trennen“: Der Ausweis ruht, bis man selbst wieder verbindet. */
export const getrennt = (daten) => (teamVon(daten) ? { ...ohneTeam(daten), team_ruht: daten.team } : daten);

/** „Ausweis löschen“: Er ist weg, der Server führt Brainstorm aber weiter. */
export const ausweisGeloescht = (daten) => ({ ...ohneTeam(daten), team_belegt: true });

/** Schlüssel einer angefangenen Anmeldung zu genau diesem Vorschlag, sonst "". */
function angefangen(daten, v) {
  const a = daten?.team_anmeldung;
  return a && a.konto_kennung === v.konto_kennung && a.erstellt_am === v.erstellt_am && typeof a.schluessel_pem === "string" ? a.schluessel_pem : "";
}

// ---- Absagen des Servers ----
// Diese drei sind endgültig: Derselbe Vorschlag klappt nie mehr. Alles andere
// (offline, Server überlastet) darf man einfach noch einmal versuchen.
const NEU_HOLEN = "Hol dir einen neuen: Klicke in Dispo unter „Einstellungen“ → „Verbindungen“ auf „Brainstorm 3000 auch ins Team holen“. Das geht auf dem Computer, der das Team gegründet hat. Danach erscheint die Frage hier wieder.";
export const SPERREN = "Den alten Eintrag sperren kann nur, wer das Team gegründet hat: in Antrag 3000 unter „Team-Synchronisation“ → „Mitglieder verwalten“, wenn Antrag 3000 dort im selben Team ist. In Dispo geht das noch nicht.";
/** Wie es weitergeht, wenn der alte Eintrag im Weg ist (daten.team_belegt). */
export const NOCH_GEFUEHRT = `Der Team-Server führt Brainstorm auf diesem Computer noch als verbunden. Ein neuer Ausweis geht erst, wenn der alte Eintrag gesperrt ist; bis dahin fehlt in Dispo auch der Knopf zum Dazuholen. ${SPERREN} Danach klickst du in Dispo unter „Einstellungen“ → „Verbindungen“ auf „Brainstorm 3000 auch ins Team holen“.`;
const ABSAGE = {
  abgelaufen: { titel: "ist abgelaufen.", text: `Ein Vorschlag gilt 24 Stunden. ${NEU_HOLEN}` },
  ungueltig: { titel: "gilt nicht mehr.", text: `Vielleicht hat Dispo inzwischen einen neueren geschickt. ${NEU_HOLEN}` },
  belegt: { titel: "wurde schon benutzt.", text: "Der Team-Server führt Brainstorm auf diesem Computer schon als verbunden, zum Beispiel über eine andere Organisation oder von früher." },
};
/** Text zu einem Stand, der eine Absage ist -> {titel, text}, sonst null. */
export const absage = (stand) => (Object.hasOwn(ABSAGE, stand ?? "") ? ABSAGE[stand] : null);

function absagen(grund) {
  const e = new Error(`Der Vorschlag ${ABSAGE[grund].titel} ${ABSAGE[grund].text}`);
  e.grund = grund;
  return e;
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
 *   "abgelaufen"   zu spät (nach der Uhr hier oder nach Auskunft des Servers)
 *   "ungueltig"    der Server kennt den Code nicht (mehr)
 *   "belegt"       der Code ist verbraucht oder Brainstorm hier schon verbunden
 *   "offen"        fragen
 */
export function vorschlagStand(daten, v, jetzt = new Date()) {
  if (!v) return null;
  const t = teamVon(daten) ?? ruhendVon(daten);
  if (t && t.vorschlag === v.erstellt_am && t.konto_kennung === v.konto_kennung) return "erledigt";
  const a = daten?.team_anmeldung;
  if (a?.konto_kennung === v.konto_kennung && a.erstellt_am === v.erstellt_am && absage(a.absage)) return a.absage;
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
 * Wirft bei einer endgültigen Absage einen Fehler mit `grund` (siehe ABSAGE).
 */
export async function verbinden({ vorschlag: v, kopplung, daten, aufruf, speichern, jetzt }) {
  // Lag das Fenster lange offen? Einen abgelaufenen Code gar nicht erst senden.
  const vorher = vorschlagStand(daten, v, new Date(jetzt));
  if (absage(vorher)) throw absagen(vorher);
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
  }).catch(async (e) => {
    if (!absage(e?.grund)) throw e;
    // Merken, sonst sähe es nach „unterbrochen, versuch es noch einmal“ aus.
    // Der Schlüssel ist damit wertlos und fällt weg.
    await speichern((d) => ({ ...d, team_anmeldung: { konto_kennung: v.konto_kennung, erstellt_am: v.erstellt_am, absage: e.grund } }));
    throw absagen(e.grund);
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
  if (!daten.team_anmeldung) return;
  await speichern((d) => {
    const { team_anmeldung: a, ...rest } = d;
    return a?.absage === "belegt" && !teamVon(d) && !ruhendVon(d) ? { ...rest, team_belegt: true } : rest;
  });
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
  if (k.kennung !== t.konto_kennung || k.app !== "brainstorm") throw new Error("Der Server ordnet Brainstorm einem anderen Konto zu als dem, mit dem es verbunden wurde.");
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
    // (Getrennt heißt: Der neue Ausweis ruht wie der alte.)
    const feld = ["team", "team_ruht"].find((f) => d[f]?.ausweis_pem === t.ausweis_pem);
    if (!feld) return d;
    gespeichert = true;
    return { ...d, [feld]: { ...d[feld], ausweis_pem: neu, ausweis_am: jetzt.toISOString() } };
  });
  return gespeichert;
}

/** Bis wann man nach dem Trennen selbst zurückkann -> Date, unbekannt = null. */
export function rueckwegBis(t) {
  const d = new Date(new Date(t?.ausweis_am).getTime() + (NACHHOLEN_BIS_TAG - 1) * 86400000);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * „Wieder verbinden“ mit dem ruhenden Ausweis, ohne Hilfe von anderen. Der
 * Server entscheidet: Erst wenn er den Ausweis anerkennt, gilt die Verbindung
 * wieder. Ein gesperrter Computer kommt so nicht zurück.
 * -> Satz für die Oberfläche; wirft, wenn es nicht geht (der Ausweis ruht weiter).
 */
export async function wiederVerbinden({ daten, aufruf, speichern, jetzt = new Date() }) {
  if (!ruhendVon(daten)) throw new Error("Hier gibt es keine getrennte Verbindung.");
  let versuch = { team: daten.team_ruht };
  const stand = ausweisStand(versuch, jetzt);
  if (stand === "zu spät") throw new Error(ZU_SPAET);
  if (stand === "nachholen") {
    // Abgelaufen: Ohne neuen Ausweis lässt uns der Server gar nicht erst herein.
    await ausweisErneuern({
      daten: versuch,
      aufruf,
      jetzt,
      speichern: (fn) =>
        speichern((d) => {
          const neu = fn(d);
          if (neu.team_ruht) versuch = { team: neu.team_ruht };
          return neu;
        }),
    });
  }
  const satz = await pruefen({ daten: versuch, aufruf });
  let wieder = false;
  await speichern((d) => {
    // Inzwischen anders entschieden (gelöscht, neu verbunden)? Dann bleibt es dabei.
    if (teamVon(d) || d.team_ruht?.ausweis_pem !== versuch.team.ausweis_pem) return d;
    wieder = true;
    const { team_ruht, ...rest } = d;
    return { ...rest, team: team_ruht };
  });
  if (!wieder) throw new Error("Die Verbindung hat sich inzwischen geändert. Bitte sieh noch einmal nach.");
  return satz;
}

const ZU_SPAET = `Der Ausweis für den Team-Server ist zu lange abgelaufen. Damit Brainstorm einen neuen bekommt, muss erst der alte Eintrag gesperrt werden. ${SPERREN} Danach holst du Brainstorm in Dispo noch einmal ins Team.`;

/** Hinweis für die Seite „Verbindungen“, wenn das Erneuern überfällig ist, sonst "". */
export function ausweisHinweis(daten, jetzt = new Date()) {
  const stand = ausweisStand(daten, jetzt);
  if (stand === "zu spät") return ZU_SPAET;
  if (stand === "nachholen") return "Der Ausweis für den Team-Server ist abgelaufen. Brainstorm holt einen neuen, sobald es den Server erreicht.";
  return "";
}

const datum = (iso) => (/^\d{4}-\d{2}-\d{2}/.test(iso ?? "") ? iso.slice(0, 10).split("-").reverse().join(".") : "");

/** Ein Satz für die Seite „Verbindungen“. */
export function statusText(daten) {
  const t = teamVon(daten);
  const ruht = ruhendVon(daten);
  if (ruht) return `Vom Team${ruht.team_name ? ` „${ruht.team_name}“` : ""} getrennt.`;
  if (!t) return "Nicht mit einem Team verbunden.";
  const seit = datum(t.verbunden_am);
  return `Verbunden mit dem Team${t.team_name ? ` „${t.team_name}“` : ""}${seit ? ` seit ${seit}` : ""}.`;
}
