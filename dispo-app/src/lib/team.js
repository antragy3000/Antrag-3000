// Team-Verbindung (D3): Zugang im Tresor + der EINZIGE Weg, auf dem der Plan
// den Rechner verlässt.
//
// Der Zugang (daten.team) liegt verschlüsselt im Tresor der Organisation:
//   { adresse, geraet_name, ausweis_pem, ca_pem, ausweis_am, plan_id,
//     version, geteilt_am, eigentuemer, team_schluessel, plan_urheber,
//     stand_uebernommen_am }
// eigentuemer = dieses Gerät hat das Team gegründet (nur es kann einladen).
// ausweis_pem enthält den PRIVATEN Geräte-Schlüssel, team_schluessel
// ({id, wert}, D3b) den geheimen Schlüssel aller Planungsrechner. Beide
// stehen in keinem Paket (stufen.js kennt die Felder nicht – der
// Wächter-Test prüft das).
// plan_urheber = dieser Computer hat den Plan (plan_id) angelegt.
// stand_uebernommen_am = der Team-Stand wurde schon einmal geholt und
// eingearbeitet (setzt D3b-4). Ohne eins von beiden darf nichts gesendet
// werden (sendenErlaubt).
//
// WARUM ein einziger Sendeweg: planTeilen() baut das Paket selbst mit
// stufe3Paket() aus den Daten. Niemand kann von außen „irgendetwas“ zum
// Senden hineinreichen. tests/team-test.mjs prüft, dass der Rust-Befehl
// plan_teilen nirgends sonst aufgerufen wird.
//
// Die Netz-Aufrufe kommen als Funktion `aufruf(befehl, args)` herein (in der
// App: invoke aus Tauri) – so lässt sich alles ohne Netz testen.
import { stufe3Paket, stufe2Paket, linkMeldung, anfrageMeldung, vorschlagMeldung, ausPaketen } from "./stufen.js";
import * as ta from "./teamabgleich.js";
import { ungemeldet, stand, abgleichAnwenden } from "./weblinks.js";
import * as anf from "./anfragen.js";
import * as vs from "./vorschlaege.js";
import * as bu from "./buchungen.js";

/** Eingebaute Adressen (gehostet). */
export const STANDARD = { teamUrl: "https://sync.antrag3000.de", adresse: "team.antrag3000.de:8443" };

/** Ausweise gelten 90 Tage; ab Tag 45 erneuern wir beim nächsten Teilen. */
export const ERNEUERN_NACH_TAGEN = 45;

const tageZwischen = (von, bis) => Math.round((Date.parse(bis + "T00:00:00Z") - Date.parse(von + "T00:00:00Z")) / 86_400_000);

/** Zufällige Plan-Kennung (wie der Server sie erlaubt). */
export function neuePlanId(zufall = (n) => crypto.getRandomValues(new Uint8Array(n))) {
  return "plan-" + Array.from(zufall(12), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Team-Schlüssel in der Form, wie er im Tresor liegt? */
export const schluesselOk = (k) => /^[0-9a-f]{32}$/.test(k?.id ?? "") && /^[0-9a-f]{64}$/.test(k?.wert ?? "");

/**
 * Antwort von team_gruenden/einladung_annehmen -> daten.team
 * extra.team_schluessel: aus der Einladung (beitreten) oder neu (gründen).
 * extra.plan_urheber: dieser Computer legt den Plan an (gründen).
 */
export function zugangAus(info, heute, planId = neuePlanId(), eigentuemer = false, { team_schluessel = null, plan_urheber = false } = {}) {
  if (!info?.ausweis_pem?.includes("BEGIN CERTIFICATE")) throw new Error("Der Server hat keinen gültigen Ausweis geliefert.");
  if (team_schluessel && !schluesselOk(team_schluessel)) throw new Error("Der Team-Schlüssel ist ungültig.");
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
    team_schluessel: team_schluessel ? { id: team_schluessel.id, wert: team_schluessel.wert } : null,
    plan_urheber: !!plan_urheber,
    stand_uebernommen_am: null,
  };
}

/**
 * Darf dieser Computer den Plan senden? Nur, wer den Plan angelegt hat
 * (gegründet; ältere Verbindungen: der Eigentümer) oder den Team-Stand schon
 * einmal geholt und eingearbeitet hat.
 * WARUM so streng (und als „darf“, nicht als „darf nicht“): Ein Computer, der
 * gerade beigetreten ist, hat eine LEERE Planung. Sendete er sie, wäre der
 * gemeinsame Plan aller weg. Fehlt eine Angabe (z. B. alte Sicherung), bleibt
 * es lieber gesperrt als offen.
 */
export const sendenErlaubt = (team) => !!team && (team.plan_urheber === true || team.eigentuemer === true || !!team.stand_uebernommen_am);

/**
 * Gründer-Rechner = hat den Plan angelegt (oder ältere Verbindung: das Team
 * gegründet). Nur er zieht den Plan zurück oder legt ihn (neu) an – das
 * bleibt so (Nutzer 05.12.2026). Alles für Mitwirkende darf jeder
 * Planungsrechner (mitwirkendeErlaubt).
 */
export const gruender = (team) => !!team && (team.plan_urheber === true || team.eigentuemer === true);

export const NUR_GRUENDER = "Das geht nur auf dem Computer, der das Team gegründet hat.";

/**
 * Darf dieser Computer mit dem Server über Mitwirkende sprechen (D3b-5d):
 * Links anmelden, Anfragen und Terminvorschläge melden, Antworten und
 * Abendberichte abholen?
 * Jeder Planungsrechner – sobald der Plan geteilt ist und er den Team-Stand
 * einmal bekommen hat (sendenErlaubt). WARUM das Zweite: Ein gerade
 * beigetretener Computer kennt die Links und Anfragen der anderen noch nicht.
 */
export const mitwirkendeErlaubt = (team) => !!team?.ausweis_pem && !!team.geteilt_am && sendenErlaubt(team);

/**
 * Kennt dieser Computer den neuesten Team-Stand? Fragt nur die Nummer ab.
 * Plan weg (zurückgezogen) = nein. Wirft offline.
 */
async function standNeuester(daten, aufruf) {
  const version = await planVersion(daten, aufruf);
  return version !== null && version === ta.teamstandVon(daten).version && !ta.standFremd(daten);
}

/** Schlüssel für „genau diesen Stand hat der Server nicht angenommen“. */
const standKey = (g) => `${g.id}|${g.stand}`;
/** Was der Server nicht angenommen (oder gar nicht beantwortet) hat, in `abgelehnt` (Set) merken. */
function abgelehntMerken(abgelehnt, r, feld, angenommen) {
  if (!abgelehnt) return;
  const gut = new Set(r.ergebnisse.filter((e) => angenommen.includes(e?.ergebnis)).map((e) => e[feld]));
  for (const g of r.gesendet) if (!gut.has(g.id)) abgelehnt.add(standKey(g));
}

export const NOCH_NICHT_SENDEN = "Dieser Computer ist neu im Team und hat den gemeinsamen Plan noch nicht bekommen. Bis dahin sendet er nichts – sonst würde er den Plan aller mit einer leeren Planung überschreiben.";

/**
 * Team-Schlüssel sicherstellen (nur, wer den Plan angelegt hat – sonst käme
 * ein zweiter, fremder Schlüssel ins Team). Ältere Verbindungen haben noch
 * keinen: Er entsteht hier und wird SOFORT im Tresor gespeichert (merken),
 * bevor er in eine Einladung geht. WARUM vorher: Stürzt Dispo danach ab, gäbe
 * es sonst eine Einladung mit einem Schlüssel, den hier niemand mehr hat.
 * -> team (mit Schlüssel)
 */
export async function schluesselSicherstellen(team, aufruf, merken) {
  if (schluesselOk(team?.team_schluessel)) return team;
  if (!(team?.plan_urheber === true || team?.eigentuemer === true)) {
    throw new Error("Diesem Computer fehlt der Team-Schlüssel. Lass dich vom Gerät, das das Team gegründet hat, neu einladen.");
  }
  const k = await aufruf("team_schluessel_neu", {});
  if (!schluesselOk(k)) throw new Error("Der Team-Schlüssel ließ sich nicht anlegen.");
  const neu = { ...team, team_schluessel: { id: k.id, wert: k.wert } };
  await merken(neu);
  return neu;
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
 * Den gültigen Plan teilen: Stufe 3 offen, Stufe 2 NUR verschlossen (der
 * Rust-Teil verschließt sie mit dem Team-Schlüssel, D3b-3). Erneuert vorher den Ausweis, wenn
 * er alt wird. NUR über abgleichen() aufrufen (erst holen und einarbeiten).
 * `merken(team)` speichert einen erneuerten Ausweis SOFORT im Tresor – noch
 * bevor geteilt wird. WARUM: Der Server lässt den alten Ausweis nur kurz
 * weiter gelten; scheitert danach das Teilen, darf der neue nicht verloren
 * gehen.
 *
 * Konflikt (ein anderer Rechner hat inzwischen gesendet): NIE überschreiben,
 * sondern { konflikt: true } liefern – abgleichen() holt dann neu. WARUM:
 * Sonst würde ein zweiter Rechner (oder eine alte Sicherung) still den ganzen
 * Plan der anderen ersetzen. (Bis D3b-4 überschrieb der Knopf, damals „Jetzt senden“.)
 *
 * Das gelieferte team trägt zusätzlich `geteilt_stand` (Fingerabdruck genau
 * des gesendeten Texts) und `gesendet_um` (Zeitpunkt) – daran erkennt
 * mitlaufen.js, ob es etwas Neues zu senden gibt. `gesendet` ist der
 * gemeinsame Stand, aus DENSELBEN Daten wie die Pakete gebaut: Er wird nach
 * dem Senden die Basis fürs nächste Einarbeiten (nachTeilen).
 * `basis`: Version, auf der die Sendung beruht (Standard: team.version).
 * -> { team: neuer Zugang, gesendet } oder { konflikt: true, team }
 */
export async function planTeilen(daten, aufruf, heute, merken = async () => {}, { jetzt = new Date().toISOString(), basis } = {}) {
  let team = daten?.team;
  if (!team?.ausweis_pem) throw new Error("Diese Planung ist mit keinem Team verbunden.");
  if (!sendenErlaubt(team)) throw new Error(NOCH_NICHT_SENDEN);
  if (erneuernNoetig(team, heute)) {
    const neuerAusweis = await aufruf("ausweis_erneuern", ausweis(team));
    team = { ...team, ausweis_pem: neuerAusweis, ausweis_am: heute };
    await merken(team);
  }
  // Stufe 2 geht nur verschlossen mit (D3b-3). Fehlt einem Gründer-Rechner
  // der Schlüssel noch (Verbindung von vor D3b), legt Dispo ihn an und
  // SPEICHERT ihn, bevor etwas gesendet wird – sonst läge auf dem Server ein
  // Block, den nach einem Absturz niemand mehr öffnen kann.
  team = await schluesselSicherstellen(team, aufruf, merken);
  const paketJson = paketText(daten);
  const stufe2Json = stufe2Text(daten);
  const gesendet = ta.sendeStand(daten);
  const stand = await sha256Hex(standAus(paketJson, stufe2Json));
  const senden = (basis) =>
    aufruf("plan_teilen", { ...ausweis(team), planId: team.plan_id, paketJson, stufe2Json, teamSchluessel: team.team_schluessel, basisVersion: basis });
  const antwort = JSON.parse(await senden(basis === undefined ? (team.version ?? null) : basis));
  // Ein Konflikt ist immer ein Konflikt (auch bei gleicher Stufe 3: der
  // verschlossene Block lässt sich nicht vergleichen).
  if (antwort.konflikt) return { konflikt: true, team };
  if (!Number.isInteger(antwort.version) || antwort.version < 1) throw new Error("Der Server hat den Plan nicht angenommen. Bitte gleich nochmal versuchen.");
  return { team: { ...team, version: antwort.version, geteilt_am: heute, geteilt_stand: stand, gesendet_um: jetzt }, gesendet };
}

/** Genau der Text, den planTeilen offen sendet (Stufe-3-Paket). */
export const paketText = (daten) => JSON.stringify(stufe3Paket(daten));

/** Der Text, den planTeilen VERSCHLOSSEN mitsendet (Stufe-2-Paket). */
export const stufe2Text = (daten) => JSON.stringify(stufe2Paket(daten));

// Trenner: Zeilenumbruch – JSON.stringify schreibt nie einen echten, also eindeutig.
const standAus = (paketJson, stufe2Json) => `${paketJson}\n${stufe2Json}`;

/**
 * Fingerabdruck dessen, was jetzt gesendet würde – BEIDE Pakete. WARUM
 * beide: Sonst merkte die Automatik (mitlaufen.js) nicht, wenn sich nur ein
 * Entwurf oder eine Serie ändert, und schickte das nie ans Team.
 */
export const paketStand = (daten) => sha256Hex(standAus(paketText(daten), stufe2Text(daten)));

/**
 * Nach dem Teilen NUR die Felder des Teilens in den aktuellen Stand
 * übernehmen – und gar nichts, wenn sich die Verbindung inzwischen geändert
 * hat (getrennt, anderer Plan, anderer Ausweis) oder der Plan inzwischen
 * zurückgezogen wurde (nurWennGeteilt, beim automatischen Senden).
 * erg = Ergebnis von planTeilen. Was gesendet wurde, ist jetzt der
 * gemeinsame Stand (teamstand.basis, teamabgleich.nachSenden). WARUM das
 * wichtig ist: Ohne diese Basis hielte das nächste Einarbeiten alles, was
 * ein anderer Rechner gelöscht hat, für „von mir neu“ – und es käme zurück.
 */
export function nachTeilen(daten, erg, { nurWennGeteilt = false } = {}) {
  const gesendet = erg?.team;
  const t = daten?.team;
  if (!gesendet || !t || t.plan_id !== gesendet.plan_id || t.ausweis_pem !== gesendet.ausweis_pem) return daten;
  if (nurWennGeteilt && !t.geteilt_am) return daten;
  const { version, geteilt_am, geteilt_stand, gesendet_um, ausweis_am } = gesendet;
  const neu = { ...daten, team: { ...t, version, geteilt_am, geteilt_stand, gesendet_um, ausweis_am } };
  return ta.nachSenden(neu, erg.gesendet, version);
}

// ---- Gemeinsam planen: holen, einarbeiten, senden (D3b-4) ------------------

/**
 * Den Team-Stand vom Server holen (Rust öffnet den Block mit dem
 * Team-Schlüssel). Genau vier Ausgänge – nur „geoeffnet“ ist ein Team-Stand,
 * der eingearbeitet werden darf:
 *   { art: "nichts" }                       kein Plan auf dem Server
 *   { art: "ohne_block", version }          Plan von vor D3b (nur Stufe 3)
 *   { art: "geoeffnet", version, team }     team = gemeinsamer Stand (stufen.ausPaketen)
 *   { art: "nicht_zu_oeffnen", version, grund }
 * Wirft, wenn der Server nicht erreichbar ist oder ablehnt.
 * Der Klartext von Stufe 2 geht hier direkt in ausPaketen (Positivliste) und
 * sonst nirgends hin (Wächter in tests/team-test.mjs).
 */
export async function planHolen(daten, aufruf) {
  const team = daten?.team;
  if (!team?.ausweis_pem) throw new Error("Diese Planung ist mit keinem Team verbunden.");
  if (!schluesselOk(team.team_schluessel)) throw new Error("Diesem Computer fehlt der Team-Schlüssel. Lass dich vom Gerät, das das Team gegründet hat, neu einladen.");
  const h = await aufruf("plan_holen", { ...ausweis(team), planId: team.plan_id, teamSchluessel: team.team_schluessel });
  const versionOk = Number.isInteger(h?.version) && h.version > 0;
  switch (h?.art) {
    case "nichts":
      return { art: "nichts" };
    case "ohne_block":
      if (versionOk) return { art: "ohne_block", version: h.version };
      break;
    case "nicht_zu_oeffnen":
      if (versionOk) return { art: "nicht_zu_oeffnen", version: h.version, grund: String(h.grund ?? "Der Team-Stand lässt sich nicht öffnen.") };
      break;
    case "geoeffnet":
      if (!versionOk) break;
      try {
        return { art: "geoeffnet", version: h.version, team: ausPaketen(h.stufe3, h.stufe2) };
      } catch (e) {
        // z. B. aus einer neueren Dispo-Version: lieber gar nicht übernehmen.
        return { art: "nicht_zu_oeffnen", version: h.version, grund: e?.message ?? String(e) };
      }
  }
  throw new Error("Die Antwort des Servers war nicht lesbar.");
}

/**
 * Nur die Nummer des Stands auf dem Server (klein, für den Takt in
 * mitlaufen.js). -> Zahl oder null (kein Plan da). Wirft offline.
 */
export async function planVersion(daten, aufruf) {
  const team = daten?.team;
  if (!team?.ausweis_pem) throw new Error("Diese Planung ist mit keinem Team verbunden.");
  const v = await aufruf("plan_abfragen", { ...ausweis(team), planId: team.plan_id });
  if (v === null || v === undefined) return null;
  if (!Number.isInteger(v)) throw new Error("Die Antwort des Servers war nicht lesbar.");
  return v;
}

/** Statt eines Fingerabdrucks in team.geteilt_stand: passt zu keinem Paket, also ist zu senden. */
const SENDEN_OFFEN = "offen";

/** Wie oft hintereinander höchstens holen + senden, wenn andere dazwischen senden. */
export const RUNDEN_MAX = 3;

/** Ist das noch dieselbe Verbindung (derselbe Plan, dasselbe Team)? */
const dieselbe = (a, b) => !!a?.ausweis_pem && !!b?.ausweis_pem && a.plan_id === b.plan_id && a.adresse === b.adresse && a.team_schluessel?.id === b.team_schluessel?.id;

/**
 * Plan auf dem Server ist weg (zurückgezogen): hier „nicht geteilt“ merken.
 * teamstand (Basis, Version) bleibt – teilt der Gründer neu, zählt der Server
 * weiter, und das Einarbeiten erkennt wieder richtig, wer was geändert hat.
 */
export function zurueckgezogenMerken(daten) {
  const t = daten?.team;
  if (!t) return daten;
  // Die Raumbuchungen hat der Server mit dem Plan gelöscht: Kopie auch weg.
  return { ...bu.leeren(daten), team: { ...t, version: null, geteilt_am: null } };
}

/**
 * EIN Ablauf für jedes Senden (automatisch und von Hand) und fürs Holen:
 *   holen -> einarbeiten (im selben Speichern) -> neu lesen -> senden.
 * Hat inzwischen ein anderer Rechner gesendet (Konflikt), beginnt die Runde
 * von vorn – höchstens RUNDEN_MAX-mal. WARUM nie „einfach überschreiben“: Dann
 * wären die Änderungen der anderen für alle weg.
 *
 * lesen() -> aktuelle Daten; speichern(fn) -> Daten danach (fn darf async sein,
 * läuft auf dem dann aktuellen Stand – nie auf einer alten Kopie).
 * Optionen:
 *   teilen: true = „Plan teilen“/„Senden und holen“ von Hand. Nur damit legt der
 *           Gründer-Rechner einen Plan neu an, wo noch keiner ist.
 *   nurHolen: true = nur holen und einarbeiten, nichts senden.
 * -> { art, daten?, team?, neu, konflikte, grund? }
 *   art: "getrennt" | "ohne_schluessel" | "kein_plan" | "zurueckgezogen" |
 *        "alter_stand" (Plan von vor D3b, nur Gründer kann ihn ersetzen) |
 *        "nicht_zu_oeffnen" | "konflikt" (nach RUNDEN_MAX Runden) |
 *        "aktuell" (nichts zu senden) | "gesendet"
 *   neu/konflikte: wie viele Änderungen bzw. Konflikte vom Team eingearbeitet wurden.
 */
export async function abgleichen({ lesen, speichern, aufruf, heute, jetzt = () => new Date().toISOString(), merken = async () => {}, teilen = false, nurHolen = false }) {
  const zaehler = { neu: 0, konflikte: 0 };
  const ende = (art, mehr = {}) => ({ art, ...zaehler, ...mehr });
  for (let runde = 1; runde <= RUNDEN_MAX; runde++) {
    let daten = lesen();
    let team = daten?.team;
    if (!team?.ausweis_pem || !team.plan_id) return ende("getrennt");
    if (!schluesselOk(team.team_schluessel)) {
      // Gründer-Rechner von vor D3b: Schlüssel anlegen und SOFORT speichern.
      if (!gruender(team) || nurHolen) return ende("ohne_schluessel");
      await schluesselSicherstellen(team, aufruf, merken);
      daten = lesen();
      team = daten?.team;
      if (!schluesselOk(team?.team_schluessel)) return ende("getrennt");
    }
    const vorher = ta.teamstandVon(daten).version;
    const h = await planHolen(daten, aufruf);
    daten = lesen(); // nach dem Warten: inzwischen getrennt?
    if (!dieselbe(daten?.team, team)) return ende("getrennt");
    team = daten.team;
    let basis = team.version ?? null;

    if (h.art === "nichts") {
      // Der Plan war schon geteilt und ist jetzt weg -> zurückgezogen.
      if (Number.isInteger(team.version) || team.geteilt_am) {
        const nachher = await speichern((d) => (dieselbe(d?.team, team) ? zurueckgezogenMerken(d) : d));
        return ende("zurueckgezogen", { daten: nachher });
      }
      // Noch nie geteilt: Nur der Gründer legt ihn an, und nur von Hand.
      // WARUM nie ein anderer: Er sendet sonst ohne Basis (null) – damit
      // ließe sich ein zurückgezogener Plan still wiederbeleben.
      if (!teilen || nurHolen) return ende("kein_plan");
      if (!gruender(team)) throw new Error(NUR_GRUENDER);
      basis = null;
    } else if (h.art === "ohne_block") {
      // Plan von vor D3b: Darin fehlt der gemeinsame Teil (Stufe 2). Nur der
      // Gründer-Rechner ersetzt ihn – es ist sein eigener alter Stand.
      if (!gruender(team)) return ende("alter_stand", { version: h.version });
      if (nurHolen) return ende("aktuell", { daten });
      basis = h.version;
    } else if (h.art === "nicht_zu_oeffnen") {
      return ende("nicht_zu_oeffnen", { grund: h.grund, version: h.version });
    } else {
      // geöffnet: einarbeiten, wenn neuer als der zuletzt eingearbeitete.
      // Oder wenn der gemerkte Stand gar nicht zu diesem Plan gehört: Der
      // Server zählt je Plan nur aufwärts – eine kleinere Nummer als VOR dem
      // Holen bekannt gibt es sonst nie. WARUM hier nicht einfach die Nummer
      // des Servers als Basis fürs Senden nehmen: Dann überschriebe dieser
      // Computer Änderungen der anderen, die er nie eingearbeitet hat.
      const fremd = (d) => ta.standFremd(d) || (vorher !== null && h.version < vorher && ta.teamstandVon(d).version === vorher);
      const ts = ta.teamstandVon(daten);
      if (ts.version === null || h.version > ts.version || fremd(daten)) {
        let r = null;
        daten = await speichern(async (d) => {
          r = null;
          if (!dieselbe(d?.team, team)) return d;
          // War hier alles gesendet? Nur dann gilt nach dem Einarbeiten
          // „nichts zu senden“ als neuer Sendestand. WARUM: Im Paket stehen
          // auch Dinge, die nicht eingearbeitet werden (Name der
          // Organisation). Sonst ginge eine eigene Änderung daran verloren –
          // oder zwei Rechner schickten sich ihren Namen ewig hin und her.
          const sauber = !d.team.geteilt_stand || (await paketStand(d)) === d.team.geteilt_stand;
          const e = ta.einarbeiten(fremd(d) ? ta.teamstandUnbekannt(d) : d, h.team, { version: h.version, jetzt: jetzt(), heute });
          if (e.veraltet) return d;
          r = e;
          const neu = { ...e.daten, team: { ...e.daten.team, version: h.version, geteilt_am: e.daten.team.geteilt_am || heute } };
          if (!e.senden && sauber) neu.team.geteilt_stand = await paketStand(neu);
          // Weicht das Ergebnis vom Team ab, MUSS gesendet werden – auch wenn
          // es genau dem entspricht, was dieser Computer zuletzt gesendet hat.
          // WARUM: Hat das Team z. B. einen Link verloren, behält ihn dieser
          // Computer, steht also wieder auf seinem alten Stand. „Schon
          // gesendet“ wäre dann falsch: Beim Team fehlt der Link ja.
          else if (e.senden) neu.team.geteilt_stand = SENDEN_OFFEN;
          return neu;
        });
        if (r) {
          zaehler.neu += r.neu;
          zaehler.konflikte += r.konflikte;
        }
        if (!dieselbe(daten?.team, team)) return ende("getrennt");
      }
      daten = lesen();
      if (!dieselbe(daten?.team, team)) return ende("getrennt");
      team = daten.team;
      basis = team.version ?? null;
      if (nurHolen || !sendenErlaubt(team)) return ende("aktuell", { daten });
      // Erst senden, wenn es etwas gibt (oder der Ausweis erneuert werden muss).
      const noetig = (await paketStand(daten)) !== team.geteilt_stand || erneuernNoetig(team, heute);
      if (!noetig) return ende("aktuell", { daten });
    }

    // Ohne Basis sendet nur der Gründer-Rechner (Plan neu anlegen).
    if (basis === null && !gruender(team)) throw new Error(NUR_GRUENDER);
    const warGeteilt = !!team.geteilt_am;
    const erg = await planTeilen(daten, aufruf, heute, merken, { jetzt: jetzt(), basis });
    if (erg.konflikt) continue; // ein anderer war schneller: neu holen und einarbeiten
    const nachher = await speichern((d) => nachTeilen(d, erg, { nurWennGeteilt: warGeteilt }));
    return ende("gesendet", { daten: nachher, team: erg.team });
  }
  return ende("konflikt");
}

/**
 * Einen eben angelegten Team-Schlüssel sofort übernehmen – nur in dieselbe
 * Verbindung und nie über einen schon vorhandenen (sonst gäbe es zwei).
 */
export function schluesselUebernehmen(daten, neu) {
  const t = daten?.team;
  if (!t || t.plan_id !== neu.plan_id || schluesselOk(t.team_schluessel) || !schluesselOk(neu.team_schluessel)) return daten;
  return { ...daten, team: { ...t, team_schluessel: { ...neu.team_schluessel } } };
}

/**
 * Was planTeilen unterwegs dauerhaft merken lässt (merken-Rückruf): einen
 * erneuerten Ausweis UND einen eben angelegten Team-Schlüssel.
 */
export const teamUebernehmen = (daten, neu) => schluesselUebernehmen(ausweisUebernehmen(daten, neu), neu);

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
  // Zurückziehen löscht den Plan ALLER (samt Anfragen und Berichten) – das
  // darf nur der Gründer-Rechner (Nutzer 05.12.2026, endgültig).
  if (!gruender(team)) throw new Error(NUR_GRUENDER);
  await aufruf("plan_zurueckziehen", { ...ausweis(team), planId: team.plan_id });
  return { ...team, version: null, geteilt_am: null };
}

/** SHA-256 als Hex-Text (Fingerabdruck eines Link-Schlüssels). */
export async function sha256Hex(text) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(h), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Welche Links fehlen dem Server (soweit dieser Computer weiß)? Neue meldet
 * jeder Planungsrechner, der den Team-Stand kennt. SPERREN geht immer: Ein
 * gesperrter Link soll sofort nicht mehr gelten. WARUM Links auch mit
 * veraltetem Team-Stand gemeldet werden dürfen: Gesperrt bleibt auf dem
 * Server gesperrt, Schlüssel ersetzt er nie, und ein altes „gültig bis“
 * berichtigt der nächste Abgleich (das Einarbeiten setzt „gemeldet“ zurück).
 * abgelehnt = Stände, die der Server schon nicht angenommen hat (nur die
 * Automatik merkt sich das; von Hand wird immer neu versucht).
 */
const linksOffen = (daten, abgelehnt = null) => {
  const erlaubt = sendenErlaubt(daten?.team);
  return ungemeldet(daten).filter((l) => (erlaubt || l.gesperrt_am) && !abgelehnt?.has(standKey({ id: l.id, stand: stand(l) })));
};

/** Muss die Automatik (mitlaufen.js) Links melden? */
export const linksNoetig = (daten, abgelehnt = null) => mitwirkendeErlaubt(daten?.team) && linksOffen(daten, abgelehnt).length > 0;

/**
 * Links für Mitwirkende beim Server an- und abmelden (W2): alle Einträge, die
 * dem Server noch fehlen, in EINEM Aufruf. An den Server gehen nur
 * Fingerabdrücke der Schlüssel, nie die Schlüssel selbst.
 * -> null (nichts zu tun) oder { gesendet: [{id, stand}], ergebnisse }
 *    (anwenden mit weblinks.abgleichAnwenden).
 */
export async function linksMelden(daten, aufruf, { abgelehnt = null } = {}) {
  const team = daten?.team;
  if (!team?.ausweis_pem) return null;
  const offen = linksOffen(daten, abgelehnt).slice(0, 500);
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
export async function linksAbgleichen(daten, aufruf, heute, speichern, { abgelehnt = null } = {}) {
  const r = await linksMelden(daten, aufruf, { abgelehnt });
  if (!r) return daten;
  abgelehntMerken(abgelehnt, r, "link_id", ["ok", "gesperrt"]);
  return speichern((d) => abgleichAnwenden(d, r.gesendet, r.ergebnisse, heute));
}

const anfragenOffen = (daten, abgelehnt = null) => anf.ungemeldet(daten).filter((a) => !abgelehnt?.has(standKey({ id: a.id, stand: anf.stand(a) })));

/** Muss die Automatik (mitlaufen.js) Anfragen melden? */
export const anfragenNoetig = (daten, abgelehnt = null) => mitwirkendeErlaubt(daten?.team) && anfragenOffen(daten, abgelehnt).length > 0;

/**
 * Verfügbarkeits-Anfragen (W4) beim Server an- und abmelden: alle, die dem
 * Server noch fehlen, in EINEM Aufruf (gebaut in stufen.js: anfrageMeldung).
 * -> null (nichts zu tun) oder { gesendet: [{id, stand}], ergebnisse }
 */
export async function anfragenMelden(daten, aufruf, { mitEntfernen = true, mitMelden = true, abgelehnt = null } = {}) {
  const team = daten?.team;
  // Erst nach „Plan teilen“: sonst kämen Anfragen nach „Plan zurückziehen“
  // gleich wieder auf den Server. Nach dem Teilen meldet sie die Automatik.
  if (!mitwirkendeErlaubt(team)) return null;
  const offen = anfragenOffen(daten, abgelehnt)
    .filter((a) => (a.beendet_am ? mitEntfernen : mitMelden))
    .slice(0, 100);
  if (!offen.length) return null;
  const { melden, entfernen } = anfrageMeldung(offen);
  const text = await aufruf("anfragen_abgleichen", { ...ausweis(team), planId: team.plan_id, meldenJson: JSON.stringify(melden), entfernen });
  const antwort = JSON.parse(text);
  return { gesendet: offen.map((a) => ({ id: a.id, stand: anf.stand(a) })), ergebnisse: Array.isArray(antwort?.ergebnisse) ? antwort.ergebnisse : [] };
}

/**
 * Wie linksAbgleichen, für die Anfragen. -> Daten danach. Wirft offline –
 * und (nachdem der Rest erledigt ist), wenn etwas warten muss:
 * - ANTWORTEN_WARTEN: Beim Beenden löscht der Server alle Antworten. Was seit
 *   dem letzten Abholen dazukam, wäre sonst weg, ohne dass es je hier ankam.
 *   Darum erst abholen; klappt das nicht, wartet das Beenden.
 * - ERST_HOLEN: Eine ANGELEGTE oder GEÄNDERTE Anfrage geht nur mit dem
 *   neuesten Team-Stand raus. WARUM: Der Server wirft Antworten weg, die nicht
 *   zum gemeldeten Zeitraum passen. Hätte ein anderer Computer den Zeitraum
 *   inzwischen verlängert, löschte ein alter Stand von hier echte Antworten.
 *   Beenden darf immer (beendet ist endgültig).
 */
export async function anfragenAbgleichen(daten, aufruf, speichern, jetzt = new Date().toISOString(), { abgelehnt = null } = {}) {
  if (!anfragenNoetig(daten, abgelehnt)) return daten;
  let stand = daten;
  let mitEntfernen = true;
  if (anfragenOffen(daten, abgelehnt).some((a) => a.beendet_am)) {
    try {
      stand = await meldungenAbholen(daten, aufruf, (fn) => speichern((d) => anf.vollstaendigMerken(fn(d), jetzt)), jetzt);
    } catch {
      mitEntfernen = false;
    }
  }
  let mitMelden = true;
  let fehler = null; // offline beim Nachfragen: Das Beenden geht trotzdem raus
  if (anfragenOffen(stand, abgelehnt).some((a) => !a.beendet_am)) {
    mitMelden = await standNeuester(stand, aufruf).catch((e) => ((fehler = e), false));
  }
  const r = await anfragenMelden(stand, aufruf, { mitEntfernen, mitMelden, abgelehnt });
  if (r) {
    abgelehntMerken(abgelehnt, r, "anfrage_id", ["ok", "beendet"]);
    stand = await speichern((d) => anf.abgleichAnwenden(d, r.gesendet, r.ergebnisse, ortsDatum(jetzt)));
  }
  if (!mitEntfernen) throw new Error(ANTWORTEN_WARTEN);
  if (!mitMelden) throw fehler ?? new Error(ERST_HOLEN);
  return stand;
}

export const ANTWORTEN_WARTEN = "Beendete Anfragen sind noch nicht beim Server gelöscht: Vorher müssen die Antworten abgeholt werden, und das hat nicht geklappt.";
export const ERST_HOLEN = "Ein anderer Planungsrechner hat inzwischen etwas geändert. Dispo holt das zuerst und meldet dann von selbst.";

/** Antworten der Mitwirkenden vom Server holen (W4b). -> null (nicht geteilt) oder Server-Antwort. */
export async function meldungenHolen(daten, aufruf) {
  const team = daten?.team;
  if (!mitwirkendeErlaubt(team)) return null;
  const text = await aufruf("meldungen_holen", { ...ausweis(team), planId: team.plan_id });
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("Die Antwort des Servers war nicht lesbar.");
  }
}

/** „heute“ nach Ortszeit (nicht UTC – kurz nach Mitternacht wäre das sonst gestern). */
function ortsDatum(jetzt) {
  const z = new Date(jetzt);
  return `${z.getFullYear()}-${String(z.getMonth() + 1).padStart(2, "0")}-${String(z.getDate()).padStart(2, "0")}`;
}

/**
 * Abholen und einarbeiten: Antworten auf Anfragen (anfragen.meldungenAnwenden)
 * Zu-/Absagen auf Terminvorschläge (vorschlaege.zusagenAnwenden) und
 * Raumbuchungen (buchungen.anwenden) in EINEM Speichern. -> Daten danach.
 * Wirft offline.
 */
export async function meldungenAbholen(daten, aufruf, speichern, jetzt = new Date().toISOString()) {
  const r = await meldungenHolen(daten, aufruf);
  if (!r) return daten;
  const heute = ortsDatum(jetzt);
  return speichern((d) => bu.anwenden(vs.zusagenAnwenden(anf.meldungenAnwenden(d, r, jetzt, heute), r, jetzt, heute), r));
}

// ---- Raumbuchungen vom Handy (R4, buchungen.js) --------------------------------

/**
 * Lohnt es sich, Raumbuchungen abzuholen? Plan geteilt und das Häkchen
 * „buchbar“ war an einem Raum schon einmal gesetzt. Fragt der Takt der
 * Automatik (mitlaufen.js) – sonst käme die Warnung „Raum gebucht“ erst, wenn
 * jemand den Eingang öffnet.
 */
export const buchungenHolenNoetig = (daten) => mitwirkendeErlaubt(daten?.team) && bu.moeglich(daten);

/**
 * Nur die Raumbuchungen abholen. Gespeichert wird nur, wenn sich etwas
 * geändert hat. WARUM: Buchbar ist ein Raum oft monatelang – sonst schriebe
 * der Takt alle zwei Minuten den ganzen Tresor neu, für nichts.
 * -> Daten danach. Wirft offline.
 */
export async function buchungenAbholen(daten, aufruf, speichern) {
  const r = await meldungenHolen(daten, aufruf);
  if (!r || bu.anwenden(daten, r) === daten) return daten;
  return speichern((d) => bu.anwenden(d, r));
}

/**
 * Eine Raumbuchung absagen. Erst der Server, dann die eigene Kopie – nie
 * umgekehrt (siehe Kopf von buchungen.js). -> { daten, ergebnis }: "ok" oder
 * "fehlt" (gibt es beim Server nicht mehr, meist hat die Person selbst
 * abgesagt). Wirft offline; dann ist nichts abgesagt.
 */
export async function buchungAbsagen(daten, aufruf, id, speichern) {
  const team = daten?.team;
  if (!mitwirkendeErlaubt(team)) throw new Error("Der Plan ist gerade nicht geteilt – es gibt nichts abzusagen.");
  let text;
  try {
    text = await aufruf("buchungen_absagen", { ...ausweis(team), planId: team.plan_id, absagen: [id] });
  } catch (e) {
    throw new Error(`Nicht abgesagt, die Buchung gilt weiter: ${e?.message ?? e}`);
  }
  let ergebnis = null;
  try {
    ergebnis = JSON.parse(text)?.ergebnisse?.find((e) => e?.buchung_id === id)?.ergebnis ?? null;
  } catch {
    // unten: unklar
  }
  if (ergebnis !== "ok" && ergebnis !== "fehlt") throw new Error("Die Antwort des Servers war nicht lesbar. Bitte im Eingang neu abholen und nachsehen, ob die Buchung abgesagt ist.");
  return { daten: await speichern((d) => bu.absageAnwenden(d, id, ergebnis)), ergebnis };
}

// ---- Terminvorschläge (Zusagen einholen, V4) ----------------------------------

/**
 * Was jetzt zum Server kann: ungemeldet, nicht genau so schon abgelehnt – und
 * genau so schon im gemeinsamen Team-Stand (vs.imTeamStand, dort steht warum).
 * Alles Übrige sendet die Automatik erst ans Team, dann kommt es hier dran.
 * Dazu die aus der Liste verschwundenen, die beim Server noch einmal zu löschen
 * sind (team.vorschlaege_weg, teamMitwirkende.vorschlaegeOrdnen).
 */
export const vorschlaegeOffen = (daten, heute) => {
  if (!mitwirkendeErlaubt(daten?.team)) return [];
  const offen = vs.zuMelden(daten, heute);
  const weg = daten.team.vorschlaege_weg ?? [];
  if (!offen.length && !weg.length) return [];
  const basis = ta.teamstandVon(daten).basis;
  const beimTeam = new Set((basis?.listen?.vorschlaege ?? []).map((v) => v.id));
  return [...offen.filter((v) => vs.imTeamStand(basis, daten, v, heute)), ...weg.filter((id) => !beimTeam.has(id)).map((id) => ({ id, termin_id: "", beendet_am: heute }))];
};

/** Müssen Terminvorschläge zum Server? Fragt auch die Automatik (mitlaufen.js). */
export const vorschlaegeNoetig = (daten, heute) => vorschlaegeOffen(daten, heute).length > 0;

/**
 * Lohnt es sich, Zu- und Absagen abzuholen? Nur, solange ein Vorschlag läuft
 * und beim Server angemeldet ist. Fragt der Takt der Automatik (mitlaufen.js,
 * abfragen) – so erscheint eine Absage als Warnung, ohne dass jemand den
 * Eingang öffnet. Jeder Planungsrechner holt selbst. Abgelehnte zählen mit: Der
 * Server kennt dann meist noch den Stand davor, samt Antworten.
 */
export const zusagenHolenNoetig = (daten, heute) =>
  mitwirkendeErlaubt(daten?.team) &&
  (daten.vorschlaege ?? []).some((v) => ((!!v.gemeldet_stand && v.gemeldet_stand !== vs.WEG) || !!v.abgelehnt_stand) && vs.laeuft(vs.zustand(daten, v, heute)));

/**
 * Lohnt es sich, Antworten auf Verfügbarkeitsanfragen abzuholen (Push A2)?
 * Plan geteilt, und eine Anfrage ist beim Server angemeldet und noch nicht
 * vorbei. Jeder Planungsrechner holt selbst (die Antworten bleiben lokal). (Ob die Meldung dafür an ist, fragt
 * mitlaufen.js – ohne Meldung holt erst der Eingang.)
 */
export const anfrageAntwortenNoetig = (daten, heute) => mitwirkendeErlaubt(daten?.team) && anf.offeneAnfragen(daten).some((a) => a.gemeldet && anf.zustand(a, heute) !== "vorbei");

/**
 * Terminvorschläge an- und abmelden (gebaut in stufen.js: vorschlagMeldung).
 * -> null (nichts zu tun) oder { gesendet: [{id, stand}], ergebnisse }
 */
export async function vorschlaegeMelden(daten, aufruf, heute, { mitEntfernen = true } = {}) {
  const team = daten?.team;
  const offen = vorschlaegeOffen(daten, heute)
    .filter((v) => mitEntfernen || vs.stand(daten, v, heute) !== vs.WEG)
    .slice(0, 100);
  if (!offen.length) return null;
  const { melden, entfernen } = vorschlagMeldung(daten, offen, heute);
  const text = await aufruf("vorschlaege_abgleichen", { ...ausweis(team), planId: team.plan_id, meldenJson: JSON.stringify(melden), entfernen });
  const antwort = JSON.parse(text);
  return { gesendet: offen.map((v) => ({ id: v.id, stand: vs.stand(daten, v, heute) })), ergebnisse: Array.isArray(antwort?.ergebnisse) ? antwort.ergebnisse : [] };
}

/**
 * Melden UND das Ergebnis speichern. -> Daten danach. Wirft offline.
 * WARUM nur mit dem neuesten Team-Stand (ERST_HOLEN): Ein anderer Computer kann
 * den Termin inzwischen verschoben, festgemacht oder wieder zum Entwurf gemacht
 * haben. Ein alter Stand von hier brächte den Vorschlag zurück aufs Handy oder
 * löschte einen, der läuft.
 * WARUM vor dem Entfernen erst abholen: Entfernen löscht auf dem Server alle
 * Zu- und Absagen. Was seit dem letzten Abholen dazukam, wäre sonst weg. Klappt
 * das Abholen nicht, wartet das Entfernen (wie bei den Anfragen). Auch, wenn
 * dieser Computer den Vorschlag nie gemeldet hat: Ein anderer hat es vielleicht.
 */
export async function vorschlaegeAbgleichen(daten, aufruf, speichern, heute, jetzt = new Date().toISOString()) {
  if (!vorschlaegeNoetig(daten, heute)) return daten;
  let stand = daten;
  let mitEntfernen = true;
  if (vorschlaegeOffen(daten, heute).some((v) => vs.stand(daten, v, heute) === vs.WEG)) {
    try {
      stand = await meldungenAbholen(daten, aufruf, speichern, jetzt);
    } catch {
      mitEntfernen = false;
    }
  }
  if (vorschlaegeOffen(stand, heute).some((v) => mitEntfernen || vs.stand(stand, v, heute) !== vs.WEG) && !(await standNeuester(stand, aufruf))) throw new Error(ERST_HOLEN);
  const r = await vorschlaegeMelden(stand, aufruf, heute, { mitEntfernen });
  const nachher = r ? await speichern((d) => vs.abgleichAnwenden(d, r.gesendet, r.ergebnisse, heute)) : stand;
  // Als Fehler melden, damit die Automatik mit wachsendem Abstand neu versucht
  // (statt alle paar Sekunden) und der Eingang es zeigt.
  if (!mitEntfernen) throw new Error(VORSCHLAG_WARTET);
  return nachher;
}

export const VORSCHLAG_WARTET = "Beendete Vorschläge sind noch nicht beim Server gelöscht: Vorher müssen die Zu- und Absagen abgeholt werden, und das hat nicht geklappt.";

/**
 * Gerät einladen (nur Eigentümer). ziel = Dateipfad. -> { ablauf, code }
 * Die Einladung nennt die Plan-Kennung (so teilt das neue Gerät denselben
 * Plan) und trägt den Team-Schlüssel – darum ist sie mit dem Code
 * verschlossen. Den Code zeigt die Oberfläche einmal an.
 * merken(team) speichert einen eben angelegten Team-Schlüssel sofort.
 */
export async function einladen(daten, aufruf, geraetName, ziel, merken) {
  let team = daten?.team;
  if (!team?.ausweis_pem) throw new Error("Diese Planung ist mit keinem Team verbunden.");
  team = await schluesselSicherstellen(team, aufruf, merken);
  return aufruf("einladung_erstellen", {
    ...ausweis(team),
    enrollUrl: STANDARD.teamUrl,
    geraetName,
    planId: team.plan_id,
    orgName: String(daten.name ?? ""),
    teamSchluessel: team.team_schluessel,
    ziel,
  });
}

/**
 * Alte Klartext-Einladung (.a3keinladung) in die OFFENE Planung: Nur noch für
 * Einladungen aus Antrag 3000 (ohne Plan-Kennung) – dieser Computer legt dann
 * einen eigenen Plan im selben Team an (mit eigenem Schlüssel).
 * Alte Dispo-Einladungen nennen einen Plan, bringen aber keinen Schlüssel
 * mit: Damit ließe sich nicht gemeinsam planen.
 */
export function klartextEinladungPruefen(einladung) {
  if (einladung?.plan_id) throw new Error("Diese Einladung stammt aus einer älteren Dispo-Version und enthält keinen Team-Schlüssel. Bitte lass dir eine neue Einladung erstellen.");
}

/**
 * Neue Organisation aus einer verschlossenen Einladung (Beitreten legt immer
 * eine NEUE Organisation an; vorhandene Planungen bleiben unberührt).
 * versiegelt = Antwort von einladung_entsiegeln, info = von einladung_annehmen.
 * Der Plan selbst kommt erst mit dem Team-Stand (später); bis dahin sendet
 * dieser Computer nichts (sendenErlaubt).
 */
export function beigetreteneOrganisation(leer, versiegelt, info, heute) {
  return { ...leer, team: zugangAus(info, heute, versiegelt.einladung.plan_id, false, { team_schluessel: versiegelt.team_schluessel }) };
}

/** Für die Anzeige: was über die Verbindung zu sagen ist. */
export function zustandText(team, heute) {
  if (!team?.ausweis_pem) return "Nicht mit einem Team verbunden.";
  if (!sendenErlaubt(team)) {
    // Ältere Verbindung ohne Team-Schlüssel: Der Plan kann hier nie ankommen.
    if (!schluesselOk(team.team_schluessel)) return `Verbunden als „${team.geraet_name}“, aber ohne Team-Schlüssel – dieser Computer kann nicht mitplanen und sendet nichts. Lass dich vom Gerät, das das Team gegründet hat, neu einladen (das legt eine neue Organisation an).`;
    return `Verbunden als „${team.geraet_name}“. Der gemeinsame Plan kommt, sobald Dispo ihn vom Team holen kann. Bis dahin sendet dieser Computer nichts.`;
  }
  // Ein beigetretener Computer ohne Plan: Der Gründer hat ihn (noch) nicht
  // geteilt oder zurückgezogen – „noch nicht“ wäre dann falsch.
  const geteilt = team.geteilt_am ? "Der Plan wird automatisch aktuell gehalten." : gruender(team) ? "Plan noch nicht geteilt." : "Gerade ist kein Plan geteilt.";
  const alt = team.ausweis_am ? tageZwischen(team.ausweis_am, heute) : 0;
  const ablauf = alt >= 80 ? " Der Geräte-Ausweis läuft bald ab. Dispo erneuert ihn beim nächsten Senden – dafür muss dieser Computer online sein." : "";
  return `Verbunden als „${team.geraet_name}“. ${geteilt}${ablauf}`;
}
