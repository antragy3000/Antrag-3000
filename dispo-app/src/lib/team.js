// Team-Verbindung (D3): Zugang im Tresor + der EINZIGE Weg, auf dem der Plan
// den Rechner verlässt.
//
// Der Zugang (daten.team) liegt verschlüsselt im Tresor der Organisation:
//   { adresse, geraet_name, ausweis_pem, ca_pem, ausweis_am, plan_id,
//     version, geteilt_am, eigentuemer }
// eigentuemer = dieses Gerät hat das Team gegründet (nur es kann einladen).
// ausweis_pem enthält den PRIVATEN Geräte-Schlüssel. Er steht in keinem
// Paket (stufen.js kennt das Feld nicht – der Wächter-Test prüft das).
//
// WARUM ein einziger Sendeweg: planTeilen() baut das Paket selbst mit
// stufe3Paket() aus den Daten. Niemand kann von außen „irgendetwas“ zum
// Senden hineinreichen. tests/team-test.mjs prüft, dass der Rust-Befehl
// plan_teilen nirgends sonst aufgerufen wird.
//
// Die Netz-Aufrufe kommen als Funktion `aufruf(befehl, args)` herein (in der
// App: invoke aus Tauri) – so lässt sich alles ohne Netz testen.
import { stufe3Paket, linkMeldung, anfrageMeldung } from "./stufen.js";
import { ungemeldet, stand, abgleichAnwenden } from "./weblinks.js";
import * as anf from "./anfragen.js";

/** Eingebaute Adressen (gehostet). */
export const STANDARD = { teamUrl: "https://sync.antrag3000.de", adresse: "team.antrag3000.de:8443" };

/** Ausweise gelten 90 Tage; ab Tag 45 erneuern wir beim nächsten Teilen. */
export const ERNEUERN_NACH_TAGEN = 45;

const tageZwischen = (von, bis) => Math.round((Date.parse(bis + "T00:00:00Z") - Date.parse(von + "T00:00:00Z")) / 86_400_000);

/** Zufällige Plan-Kennung (wie der Server sie erlaubt). */
export function neuePlanId(zufall = (n) => crypto.getRandomValues(new Uint8Array(n))) {
  return "plan-" + Array.from(zufall(12), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Antwort von team_gruenden/einladung_annehmen -> daten.team */
export function zugangAus(info, heute, planId = neuePlanId(), eigentuemer = false) {
  if (!info?.ausweis_pem?.includes("BEGIN CERTIFICATE")) throw new Error("Der Server hat keinen gültigen Ausweis geliefert.");
  return {
    adresse: String(info.adresse ?? ""),
    geraet_name: String(info.geraet_name ?? ""),
    ausweis_pem: info.ausweis_pem,
    ca_pem: String(info.ca_pem ?? ""),
    ausweis_am: heute,
    plan_id: planId,
    version: null,
    geteilt_am: null,
    eigentuemer: !!eigentuemer,
  };
}

export const verbunden = (daten) => !!daten?.team?.ausweis_pem;

/** Die Netz-Angaben für jeden Aufruf mit Ausweis. */
export const ausweis = (team) => ({ zugangAdresse: team.adresse, ausweisPem: team.ausweis_pem, caPem: team.ca_pem ?? "" });

export const erneuernNoetig = (team, heute) => !team?.ausweis_am || tageZwischen(team.ausweis_am, heute) >= ERNEUERN_NACH_TAGEN;

/**
 * Rückgängig (Strg+Z) und andere „alter Stand zurück“: Der Plan geht zurück,
 * die Team-Verbindung NICHT. Sonst wäre nach einem Strg+Z der neue Ausweis
 * (privater Schlüssel) weg oder der Versionszähler falsch.
 */
export function mitAktuellemTeam(vorher, jetzt) {
  const neu = { ...vorher };
  if (jetzt?.team) neu.team = jetzt.team;
  else delete neu.team;
  return neu;
}

/**
 * Den gültigen Plan teilen (nur Stufe 3). Erneuert vorher den Ausweis, wenn
 * er alt wird. „Letzter gewinnt“: Hat ein anderes Dispo-Gerät inzwischen
 * geteilt, wird überschrieben und das gemeldet.
 * `merken(team)` speichert einen erneuerten Ausweis SOFORT im Tresor – noch
 * bevor geteilt wird. WARUM: Der Server lässt den alten Ausweis nur kurz
 * weiter gelten; scheitert danach das Teilen, darf der neue nicht verloren
 * gehen.
 *
 * `ueberschreiben: false` (automatisches Senden, mitlaufen.js): Bei einem
 * Konflikt NICHT überschreiben, sondern { konflikt: true } liefern. WARUM:
 * Sonst würde ein zweiter Rechner (oder eine alte Sicherung) bei jeder
 * kleinen Änderung still den ganzen Plan der anderen ersetzen.
 *
 * Das gelieferte team trägt zusätzlich `geteilt_stand` (Fingerabdruck genau
 * des gesendeten Texts) und `gesendet_um` (Zeitpunkt) – daran erkennt
 * mitlaufen.js, ob es etwas Neues zu senden gibt.
 * -> { team: neuer Zugang, ueberschrieben: bool } oder { konflikt: true, team }
 */
export async function planTeilen(daten, aufruf, heute, merken = async () => {}, { ueberschreiben = true, jetzt = new Date().toISOString() } = {}) {
  let team = daten?.team;
  if (!team?.ausweis_pem) throw new Error("Diese Planung ist mit keinem Team verbunden.");
  if (erneuernNoetig(team, heute)) {
    const neuerAusweis = await aufruf("ausweis_erneuern", ausweis(team));
    team = { ...team, ausweis_pem: neuerAusweis, ausweis_am: heute };
    await merken(team);
  }
  const paketJson = paketText(daten);
  const stand = await sha256Hex(paketJson);
  const senden = (basis) => aufruf("plan_teilen", { ...ausweis(team), planId: team.plan_id, paketJson, basisVersion: basis });
  let antwort = JSON.parse(await senden(team.version ?? null));
  let ueberschrieben = false;
  if (antwort.konflikt && Number.isInteger(antwort.version) && gleicherInhalt(antwort.aktuell, paketJson)) {
    // Der Server hat schon genau diesen Stand (z. B. ging unsere letzte
    // Antwort unterwegs verloren): kein echter Konflikt – nur die Nummer übernehmen.
    antwort = { version: antwort.version, konflikt: false };
  }
  if (antwort.konflikt) {
    if (!ueberschreiben) return { konflikt: true, team };
    ueberschrieben = true;
    antwort = JSON.parse(await senden(antwort.version));
  }
  if (antwort.konflikt || !Number.isInteger(antwort.version)) throw new Error("Der Server hat den Plan nicht angenommen. Bitte gleich nochmal versuchen.");
  return { team: { ...team, version: antwort.version, geteilt_am: heute, geteilt_stand: stand, gesendet_um: jetzt }, ueberschrieben };
}

/**
 * Gleicher Inhalt, egal in welcher Reihenfolge die Felder stehen (der Server
 * speichert das Paket neu geordnet).
 */
function gleicherInhalt(serverStand, paketJson) {
  if (!serverStand || typeof serverStand !== "object") return false;
  const geordnet = (v) =>
    Array.isArray(v) ? v.map(geordnet) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, geordnet(v[k])])) : v;
  try {
    return JSON.stringify(geordnet(serverStand)) === JSON.stringify(geordnet(JSON.parse(paketJson)));
  } catch {
    return false;
  }
}

/** Genau der Text, den planTeilen sendet (Stufe-3-Paket). */
export const paketText = (daten) => JSON.stringify(stufe3Paket(daten));

/** Fingerabdruck des Pakets, wie es jetzt gesendet würde. */
export const paketStand = (daten) => sha256Hex(paketText(daten));

/**
 * Nach dem Teilen NUR die Felder des Teilens in den aktuellen Stand
 * übernehmen – und gar nichts, wenn sich die Verbindung inzwischen geändert
 * hat (getrennt, anderer Plan, anderer Ausweis) oder der Plan inzwischen
 * zurückgezogen wurde (nurWennGeteilt, beim automatischen Senden).
 */
export function nachTeilen(daten, gesendet, { nurWennGeteilt = false } = {}) {
  const t = daten?.team;
  if (!t || t.plan_id !== gesendet.plan_id || t.ausweis_pem !== gesendet.ausweis_pem) return daten;
  if (nurWennGeteilt && !t.geteilt_am) return daten;
  const { version, geteilt_am, geteilt_stand, gesendet_um, ausweis_am } = gesendet;
  return { ...daten, team: { ...t, version, geteilt_am, geteilt_stand, gesendet_um, ausweis_am } };
}

/** Einen erneuerten Ausweis sofort übernehmen (nur in dieselbe Verbindung). */
export function ausweisUebernehmen(daten, neu) {
  const t = daten?.team;
  if (!t || t.plan_id !== neu.plan_id) return daten;
  return { ...daten, team: { ...t, ausweis_pem: neu.ausweis_pem, ausweis_am: neu.ausweis_am } };
}

/** Plan vom Server nehmen (Team-Verbindung bleibt). */
export async function planZurueckziehen(daten, aufruf) {
  const team = daten?.team;
  if (!team?.ausweis_pem) throw new Error("Diese Planung ist mit keinem Team verbunden.");
  await aufruf("plan_zurueckziehen", { ...ausweis(team), planId: team.plan_id });
  return { ...team, version: null, geteilt_am: null };
}

/** SHA-256 als Hex-Text (Fingerabdruck eines Link-Schlüssels). */
export async function sha256Hex(text) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(h), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Links für Mitwirkende beim Server an- und abmelden (W2): alle Einträge, die
 * dem Server noch fehlen, in EINEM Aufruf. An den Server gehen nur
 * Fingerabdrücke der Schlüssel, nie die Schlüssel selbst.
 * -> null (nichts zu tun) oder { gesendet: [{id, stand}], ergebnisse }
 *    (anwenden mit weblinks.abgleichAnwenden).
 */
export async function linksMelden(daten, aufruf) {
  const team = daten?.team;
  if (!team?.ausweis_pem) return null;
  const offen = ungemeldet(daten).slice(0, 500);
  if (!offen.length) return null;
  const { melden, sperren } = await linkMeldung(offen, sha256Hex); // gebaut in stufen.js (Wächter)
  const text = await aufruf("links_abgleichen", { ...ausweis(team), planId: team.plan_id, meldenJson: JSON.stringify(melden), sperren });
  const antwort = JSON.parse(text);
  return { gesendet: offen.map((l) => ({ id: l.id, stand: stand(l) })), ergebnisse: Array.isArray(antwort?.ergebnisse) ? antwort.ergebnisse : [] };
}

/**
 * Melden UND das Ergebnis speichern. speichern = (fn) -> neue Daten
 * (z. B. aendern mit verlauf:false). -> Daten danach (oder daten, wenn
 * nichts zu tun war). Wirft, wenn der Server nicht erreichbar ist.
 */
export async function linksAbgleichen(daten, aufruf, heute, speichern) {
  const r = await linksMelden(daten, aufruf);
  if (!r) return daten;
  return speichern((d) => abgleichAnwenden(d, r.gesendet, r.ergebnisse, heute));
}

/**
 * Verfügbarkeits-Anfragen (W4) beim Server an- und abmelden: alle, die dem
 * Server noch fehlen, in EINEM Aufruf (gebaut in stufen.js: anfrageMeldung).
 * -> null (nichts zu tun) oder { gesendet: [{id, stand}], ergebnisse }
 */
export async function anfragenMelden(daten, aufruf, { mitEntfernen = true } = {}) {
  const team = daten?.team;
  if (!team?.ausweis_pem) return null;
  // Erst nach „Plan teilen“: sonst kämen Anfragen nach „Plan zurückziehen“
  // gleich wieder auf den Server. teilen() meldet sie danach selbst.
  if (!team.geteilt_am) return null;
  const offen = anf
    .ungemeldet(daten)
    .filter((a) => mitEntfernen || !a.beendet_am)
    .slice(0, 100);
  if (!offen.length) return null;
  const { melden, entfernen } = anfrageMeldung(offen);
  const text = await aufruf("anfragen_abgleichen", { ...ausweis(team), planId: team.plan_id, meldenJson: JSON.stringify(melden), entfernen });
  const antwort = JSON.parse(text);
  return { gesendet: offen.map((a) => ({ id: a.id, stand: anf.stand(a) })), ergebnisse: Array.isArray(antwort?.ergebnisse) ? antwort.ergebnisse : [] };
}

/**
 * Wie linksAbgleichen, für die Anfragen. -> Daten danach. Wirft offline.
 * WARUM vor dem Beenden erst abholen: Beim Beenden löscht der Server alle
 * Antworten. Was seit dem letzten Abholen dazukam, wäre sonst weg, ohne dass
 * es je hier ankam. Klappt das Abholen nicht, wartet das Beenden.
 */
export async function anfragenAbgleichen(daten, aufruf, speichern, jetzt = new Date().toISOString()) {
  let stand = daten;
  let mitEntfernen = true;
  if (anf.ungemeldet(daten).some((a) => a.beendet_am)) {
    try {
      stand = await meldungenAbholen(daten, aufruf, speichern, jetzt);
    } catch {
      mitEntfernen = false;
    }
  }
  const r = await anfragenMelden(stand, aufruf, { mitEntfernen });
  if (!r) return stand;
  return speichern((d) => anf.abgleichAnwenden(d, r.gesendet, r.ergebnisse));
}

/** Antworten der Mitwirkenden vom Server holen (W4b). -> null (nicht geteilt) oder Server-Antwort. */
export async function meldungenHolen(daten, aufruf) {
  const team = daten?.team;
  if (!team?.ausweis_pem || !team.geteilt_am) return null;
  const text = await aufruf("meldungen_holen", { ...ausweis(team), planId: team.plan_id });
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("Die Antwort des Servers war nicht lesbar.");
  }
}

/** Abholen und einarbeiten (anfragen.meldungenAnwenden). -> Daten danach. Wirft offline. */
export async function meldungenAbholen(daten, aufruf, speichern, jetzt = new Date().toISOString()) {
  const r = await meldungenHolen(daten, aufruf);
  if (!r) return daten;
  // „heute“ nach Ortszeit (nicht UTC – kurz nach Mitternacht wäre das sonst gestern).
  const z = new Date(jetzt);
  const heute = `${z.getFullYear()}-${String(z.getMonth() + 1).padStart(2, "0")}-${String(z.getDate()).padStart(2, "0")}`;
  return speichern((d) => anf.meldungenAnwenden(d, r, jetzt, heute));
}

/**
 * Gerät einladen (nur Eigentümer). ziel = Dateipfad. -> { ablauf }
 * Die Einladung nennt die Plan-Kennung: So teilt das neue Gerät denselben
 * Plan, statt einen zweiten anzulegen.
 */
export async function einladen(daten, aufruf, geraetName, ziel) {
  const team = daten?.team;
  if (!team?.ausweis_pem) throw new Error("Diese Planung ist mit keinem Team verbunden.");
  return aufruf("einladung_erstellen", { ...ausweis(team), enrollUrl: STANDARD.teamUrl, geraetName, planId: team.plan_id, ziel });
}

/** Plan-Kennung für ein Gerät, das per Einladung beitritt. */
export const planIdAusEinladung = (einladung) => (/^[A-Za-z0-9_-]{1,64}$/.test(einladung?.plan_id ?? "") ? einladung.plan_id : neuePlanId());

/** Für die Anzeige: was über die Verbindung zu sagen ist. */
export function zustandText(team, heute) {
  if (!team?.ausweis_pem) return "Nicht mit einem Team verbunden.";
  const geteilt = team.geteilt_am ? "Der Plan wird automatisch aktuell gehalten." : "Plan noch nicht geteilt.";
  const alt = team.ausweis_am ? tageZwischen(team.ausweis_am, heute) : 0;
  const ablauf = alt >= 80 ? " Der Geräte-Ausweis läuft bald ab. Dispo erneuert ihn beim nächsten Senden – dafür muss dieser Computer online sein." : "";
  return `Verbunden als „${team.geraet_name}“. ${geteilt}${ablauf}`;
}
