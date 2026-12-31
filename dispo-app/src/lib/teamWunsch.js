// „Auch mit dem Team verbinden“ beim Koppeln mit Brainstorm 3000 – der Ablauf
// ohne Fenster, mit `npm test` prüfbar (tests/teamWunsch-test.mjs).
//
// WAS: Koppeln und ins Team holen waren zwei Schritte. Mit dem Häkchen im
// Kopplungs-Fenster (vorher gesagt, abwählbar) wird daraus einer (Nutzer
// 30.12.2026). Im Team zu sein teilt noch nichts: Geteilt wird erst, was man in
// Brainstorm ausdrücklich teilt. Antrag 3000 bleibt bei zwei Schritten, weil es
// nach dem Verbinden von selbst mit dem Team abgleicht.
//
// ABLAUF:
//   1. Im verschlossenen Angebot steht, um welches Team es geht (angebotTeam).
//   2. Brainstorm fragt mit einem eigenen Häkchen und bestätigt mit team: true.
//      Ohne diese Bestätigung (ältere Version, Häkchen aus, schon in einem
//      anderen Team) fällt der Wunsch weg, und alles ist wie früher.
//   3. Danach arbeitet schritt() den Wunsch ab: auf dem Gründer-Computer gleich
//      den Code ablegen, sonst EINMAL anfragen und auf die Zustimmung warten.
//
// AUFHÖREN statt nachhaken: Abgelehnt, zurückgezogen, Zustimmung abgelaufen,
// anderes Team, Frist vorbei – dann vergisst Dispo den Wunsch und fragt nie von
// selbst noch einmal. Die Karte sagt, warum (endeText); ihr Knopf bleibt für
// alles Weitere.
//
// DEN ABGELEGTEN CODE NIE VORSCHNELL WEGNEHMEN: Meldet der Server „im Team“, kann
// seine Antwort an Brainstorm verloren gegangen sein. Dann braucht Brainstorm
// dieselbe Datei noch einmal, um seinen Ausweis abzuholen; einen neuen Code gibt
// der Server nicht mehr aus. Nach Erfolg räumt Brainstorm sie selbst weg.
//
// STUFE 1: Der Wunsch steht bei der Kopplung (daten.verbindungen) und verlässt
// den Computer nicht. An den Server geht nur, was auch die Knöpfe senden.
import { STANDARD } from "./team.js";
import * as kt from "./konto.js";
import { brainstormVon, GEKOPPELT, wunschSetzen } from "./verbindungen.js";

/** So lange nach dem Koppeln verfolgt Dispo den Wunsch höchstens. */
export const FRIST_MS = 14 * 24 * 60 * 60 * 1000;
export const TAKT_MS = 60_000;

/**
 * Lässt sich Brainstorm beim Koppeln gleich mit ins Team nehmen?
 * -> { konto_kennung, name, sofort } fürs Angebot oder null (dann nur koppeln).
 * sofort: Der Code kommt gleich; sonst braucht es erst eine Zustimmung.
 * @param {{ konto: any, anfragen: any } | null} stand  aus konto.js standLesen
 */
export function angebotTeam(stand) {
  if (!stand?.konto) return null;
  const { zustand } = kt.serverStand(stand.konto, "brainstorm", stand.anfragen);
  if (zustand === "verbunden" || zustand === "nur-gruender") return null;
  return { konto_kennung: stand.konto.kennung, name: stand.konto.name, sofort: zustand === "anbieten" };
}

/** Der offene Wunsch einer gekoppelten Planung – oder null. */
export function wunschVon(daten) {
  const b = brainstormVon(daten);
  return b?.status === GEKOPPELT && daten?.team?.ausweis_pem ? (b.auch_team ?? null) : null;
}

const ENDE = {
  abgelehnt: "Die Anfrage wurde abgelehnt.",
  abgelaufen: "Die Zustimmung ist abgelaufen, bevor Brainstorm 3000 sich verbunden hat.",
  weg: "Die Anfrage gibt es beim Server nicht mehr. Sie wurde zurückgezogen, oder auf diesem Computer wurde ein Programm gesperrt.",
  datei: "Der Vorschlag liegt nicht mehr in Brainstorms Ordner. Vermutlich wurde er dort abgelehnt.",
  frist: "Seit dem Koppeln sind mehr als 14 Tage vergangen.",
  team: "Dispo gehört inzwischen zu einem anderen Team als beim Koppeln.",
  server: "Der Team-Server kennt Anfragen noch nicht (er braucht ein Update).",
};
/** Warum Dispo Brainstorm nicht mehr von selbst ins Team holt ("" = nichts zu sagen). */
export function endeText(daten, zustand) {
  const grund = brainstormVon(daten)?.team_ende;
  if (!Object.hasOwn(ENDE, grund ?? "") || zustand === "verbunden") return "";
  const satz = "Dispo versucht nicht mehr von selbst, Brainstorm 3000 ins Team zu holen.";
  // „abgelehnt“/„abgelaufen“ sagt schon die Konto-Zeile darüber (kontoStand).
  return zustand === grund ? satz : `${satz} ${ENDE[grund]}`;
}

/** Beim Einlesen einer Sicherung: Der Wunsch galt dem Computer von damals. */
export function ohneWunsch(daten) {
  const b = brainstormVon(daten);
  return b ? wunschSetzen(daten, b.kopplung_id, null) : daten;
}

/** Was die Karte sagt, solange der Wunsch läuft ("" = nichts). */
export function wunschText(daten, zustand) {
  const w = wunschVon(daten);
  if (!w || zustand === "verbunden") return "";
  if (w.ablauf) return "Der Rest läuft von selbst: Öffne Brainstorm 3000 auf diesem Computer, dort verbindet es sich mit dem Team.";
  if (w.angefragt) return "Sobald zugestimmt ist, holt Dispo Brainstorm 3000 von selbst ins Team. Du musst hier nichts mehr tun.";
  return "Dispo holt Brainstorm 3000 gerade ins Team. Ohne Internet geht es weiter, sobald du wieder online bist.";
}

// Ablauf vom Server („2026-12-31 10:00:00“, UTC) -> Zeitpunkt, unlesbar = NaN.
const zeitpunkt = (ablauf) => new Date(`${String(ablauf).replace(" ", "T")}Z`).getTime();
const alsAblauf = (ms) => new Date(ms).toISOString().slice(0, 19).replace("T", " ");

/**
 * Einen Schritt weiter. Wirft offline (dann bleibt alles, wie es ist).
 * @param {{ lesen: () => any, aendern: (fn: (d: any) => any) => Promise<any>, aufruf: (befehl: string, args?: any) => Promise<any>, jetzt: number }} o
 *   lesen: die Planung, wie sie JETZT gespeichert ist (null = gesperrt)
 * @returns {Promise<"nichts" | "wartet" | "angefragt" | "abgelegt" | "im_team" | "beendet">}
 */
export async function schritt({ lesen, aendern, aufruf, jetzt }) {
  const daten = lesen();
  const w = wunschVon(daten);
  if (!w) return "nichts";
  const kopplung = brainstormVon(daten);
  const kid = kopplung.kopplung_id;
  const beenden = async (grund) => {
    await aendern((d) => wunschSetzen(d, kid, null, grund));
    return "beendet";
  };
  const merken = (mehr) =>
    aendern((d) => {
      const alt = brainstormVon(d)?.auch_team;
      return alt ? wunschSetzen(d, kid, { ...alt, ...mehr }) : d;
    });
  // Noch dieselbe Kopplung im selben Team? Gelöst oder gesperrt: nein.
  const nochGut = () => {
    const d = lesen();
    return !!wunschVon(d) && brainstormVon(d).kopplung_id === kid && d.team.ausweis_pem === daten.team.ausweis_pem;
  };

  // Ein unlesbares Datum zählt auch als vorbei.
  const alter = jetzt - new Date(kopplung.gekoppelt_am).getTime();
  if (!(alter < FRIST_MS)) return beenden("frist");

  const { konto, anfragen } = await kt.standLesen(daten, aufruf);
  if (!nochGut()) return "nichts";
  if (konto.kennung !== w.konto_kennung) return beenden("team");
  const stand = kt.serverStand(konto, "brainstorm", anfragen);

  switch (stand.zustand) {
    case "verbunden":
      // Ein abgelegter Code bleibt liegen (siehe oben).
      await aendern((d) => wunschSetzen(d, kid, null));
      return "im_team";
    case "anbieten": {
      if (w.ablauf) {
        // Fehlt der Code, wurde er eingelöst oder abgelehnt: nicht nachlegen.
        if (!(await aufruf("brainstorm_konto_code_liegt", { kopplungId: kid }))) return beenden("datei");
        if (zeitpunkt(w.ablauf) > jetzt) return "wartet";
      }
      const erg = await kt.dazuholen({ daten, aufruf, server: STANDARD.teamUrl, jetzt: new Date(jetzt).toISOString(), app: "brainstorm", nochGut });
      if (!erg) return "nichts";
      // Unlesbar? Dann 24 Stunden annehmen, sonst käme jede Minute ein neuer.
      await merken({ ablauf: Number.isNaN(zeitpunkt(erg.ablauf)) ? alsAblauf(jetzt + 24 * 60 * 60 * 1000) : erg.ablauf });
      return "abgelegt";
    }
    case "angefragt":
      if (!w.angefragt) await merken({ angefragt: true });
      return "wartet";
    case "anfragen":
    case "abgelehnt":
    case "abgelaufen": {
      // Nur einmal, für den Klick beim Koppeln. War schon gefragt, heißt das:
      // abgelehnt, zurückgezogen oder zu spät.
      if (w.angefragt || w.ablauf) return beenden(stand.zustand === "anfragen" ? "weg" : stand.zustand);
      const danach = await kt.anfragen({ daten, aufruf, app: "brainstorm" });
      const jetztDa = lesen();
      if (jetztDa && brainstormVon(jetztDa)?.kopplung_id !== kid) {
        // Während der Anfrage gelöst: gleich wieder zurückziehen.
        await anfrageWeg({ daten, aufruf, stand: danach });
        return "nichts";
      }
      if (jetztDa) await merken({ angefragt: true });
      return "angefragt";
    }
    default:
      return beenden("server");
  }
}

/** Eine wartende oder schon genehmigte Anfrage für Brainstorm zurückziehen. */
async function anfrageWeg({ daten, aufruf, stand }) {
  const a = stand.anfragen?.eigene.find((x) => x.app === "brainstorm" && (x.zustand === "offen" || x.zustand === "zugestimmt"));
  if (a) await kt.anfrageZurueckziehen({ daten, aufruf, id: a.id });
}

/** Liegt in Brainstorms Ordner noch ein Code dieser Kopplung? (Warnung beim Lösen) */
export async function codeLiegt({ daten, aufruf }) {
  const b = brainstormVon(daten);
  if (b?.status !== GEKOPPELT) return false;
  return (await aufruf("brainstorm_konto_code_liegt", { kopplungId: b.kopplung_id }).catch(() => false)) === true;
}

/**
 * Beim Lösen der Kopplung (NACH dem Speichern, mit den Daten von vorher): die
 * wartende Anfrage zurückziehen und den Code aus Brainstorms Ordner nehmen –
 * ihn aber nur, wenn der Server sicher sagt, dass Brainstorm NICHT im Team ist.
 * -> { anfrageUnklar, codeBleibt }  für den Hinweis auf der Karte
 */
export async function aufraeumen({ daten, aufruf }) {
  const b = brainstormVon(daten);
  const erg = { anfrageUnklar: false, codeBleibt: false };
  if (b?.status !== GEKOPPELT) return erg;
  let nichtImTeam = false;
  if (daten?.team?.ausweis_pem) {
    try {
      const stand = await kt.standLesen(daten, aufruf);
      await anfrageWeg({ daten, aufruf, stand });
      nichtImTeam = !stand.konto.programme.includes("brainstorm");
    } catch {
      erg.anfrageUnklar = daten.team.eigentuemer !== true;
    }
  }
  if (nichtImTeam) await aufruf("brainstorm_konto_code_entfernen", { kopplungId: b.kopplung_id }).catch(() => {});
  erg.codeBleibt = await codeLiegt({ daten, aufruf });
  return erg;
}

/**
 * Läuft im Hintergrund für alle offenen Planungen (App.svelte): jede Minute und
 * sofort, wenn gerade gekoppelt wurde oder das Fenster wieder nach vorn kommt.
 * fehler: was beim letzten Versuch nicht klappte ("" = alles gut), für die Karte.
 * @param {{ fehler?: (id: string, text: string) => void, lesen: (id: string) => any, aendern: (id: string, fn: (d: any) => any) => Promise<any>, aufruf: any, erwarten: (id: string) => void, imTeam: (id: string) => void, uhr?: () => number }} o
 */
export function wunschLaeufer({ lesen, aendern, aufruf, erwarten, imTeam, fehler = () => {}, uhr = Date.now }) {
  const zuletzt = new Map();
  const laeuft = new Set();
  const wartet = new Map(); // Planung -> Kopplung, für die der Teil-Schlüssel schon erwartet wird

  async function jetzt(id) {
    const d = lesen(id);
    const w = wunschVon(d);
    if (!w || laeuft.has(id)) return;
    laeuft.add(id);
    zuletzt.set(id, uhr());
    try {
      const r = await schritt({ lesen: () => lesen(id), aendern: (fn) => aendern(id, fn), aufruf, jetzt: uhr() });
      fehler(id, "");
      // Auch nach einem Neustart von Dispo: Liegt ein Code, kommt Brainstorm
      // vermutlich bald ins Team und braucht dann den Schlüssel fürs Teilen.
      const kid = brainstormVon(d).kopplung_id;
      if (r === "abgelegt" || (r === "wartet" && w.ablauf && wartet.get(id) !== kid)) {
        wartet.set(id, kid);
        erwarten(id);
      } else if (r === "im_team") imTeam(id);
    } catch (e) {
      // Offline, Server überlastet oder dieser Computer gesperrt: beim nächsten Mal.
      if (lesen(id)) fehler(id, e?.message ?? String(e));
    } finally {
      laeuft.delete(id);
    }
  }
  return {
    jetzt,
    takt: (id) => (uhr() - (zuletzt.get(id) ?? -Infinity) >= TAKT_MS ? jetzt(id) : Promise.resolve()),
  };
}
