// „Teilen ohne Einladung“: der Schlüssel aus Dispo und die Geräteliste des
// Teams – reine Logik ohne Fenster, mit `npm test` prüfbar.
//
// WAS HIER ZUSAMMENKOMMT (CLAUDE.md, Ergänzung „Teilen ohne Einladung“):
// 1. Dispo 3000 berechnet auf jedem Computer aus seinem Team-Schlüssel denselben
//    Schlüssel für Brainstorm und legt ihn in unser Postfach auf diesem Computer
//    (postfach.rs). Damit ist verschlossen, was „Alle im Team“ sehen dürfen.
// 2. Jedes Brainstorm hat ein eigenes Schlüsselpaar (geraeteschluessel.rs).
// 3. Die Geräteliste (Name, öffentlicher Schlüssel) liegt verschlossen beim
//    Server. Daraus wählt man „Bestimmte Geräte“ aus.
//
// Gespeichert im Tresor, alles STUFE 1 (teilen.js nimmt nichts davon mit):
//   daten.brainstorm_schluessel  { id, wert, konto }  Schlüssel aus Dispo; gilt
//                                nur für das Team mit dieser Kennung
//   daten.geraet                 { id, oeffentlich, privat, gemeldet }  dieser Computer
//   daten.geraete_bekannt        { Kennung: { name, oeffentlich, seit, achtung } }
//
// WARUM merken, wen man schon kennt? Wer im Team ist, könnte sich unter dem
// Namen eines anderen Computers eintragen. Taucht ein bekannter Name mit einem
// anderen Schlüssel auf, warnt Brainstorm (`achtung`) und ersetzt nichts.
import { teamVon } from "./team.js";

/** Feste Kennung der Geräteliste auf dem Server (wie teilen.rs). */
export const VERZEICHNIS = "geraeteverzeichnis";
/** Höchstens so viele Computer je Projekt (wie teilen.rs). */
export const GERAETE_MAX = 150;
const BEKANNT_MAX = 500;

export const KEIN_SCHLUESSEL = "Es fehlt noch der Team-Schlüssel. Öffne einmal Dispo 3000 auf diesem Computer, in der neuesten Version und mit Brainstorm gekoppelt.";
export const ANDERER_PLAN = "Dispo arbeitet auf diesem Computer mit einem anderen Plan als der Rest deines Teams. Öffne den gemeinsamen Plan: Lass dich in Dispo von dem Computer einladen, der das Team gegründet hat.";

const HEX32 = /^[0-9a-f]{32}$/;
export const schluesselOk = (s) => HEX32.test(s?.id ?? "") && /^[0-9a-f]{64}$/.test(s?.wert ?? "");
export const nurSchluessel = (s) => ({ id: s.id, wert: s.wert });
const oeffentlichOk = (s) => /^04[0-9a-f]{128}$/.test(s ?? "");

/** Der Schlüssel aus Dispo, sofern er zum verbundenen Team gehört – oder null. */
export function teamSchluesselVon(daten) {
  const s = daten?.brainstorm_schluessel, konto = teamVon(daten)?.konto_kennung;
  return konto && s?.konto === konto && schluesselOk(s) ? nurSchluessel(s) : null;
}

/** Das Schlüsselpaar dieses Computers – oder null. */
export function geraetVon(daten) {
  const g = daten?.geraet;
  return g && HEX32.test(g.id ?? "") && oeffentlichOk(g.oeffentlich) && /^[0-9a-f]{64}$/.test(g.privat ?? "") ? { id: g.id, oeffentlich: g.oeffentlich, privat: g.privat } : null;
}

/** Die anderen Computer, die dieser hier kennt: [{id, name, oeffentlich, seit, achtung}] */
export const bekannteVon = (daten) =>
  Object.entries(daten?.geraete_bekannt ?? {})
    .filter(([id, g]) => HEX32.test(id) && oeffentlichOk(g?.oeffentlich) && typeof g.name === "string")
    .map(([id, g]) => ({ id, name: g.name, oeffentlich: g.oeffentlich, seit: g.seit ?? "", achtung: !!g.achtung }));

/** Kurzer Prüfcode zum freiwilligen Vergleichen am Telefon (Fingerabdruck des Schlüssels). */
export const pruefcode = (id) => id.slice(0, 20).match(/.{4}/g).join(" ");

/** Name eines Computers für die Anzeige. */
export function geraetName(daten, id) {
  if (id && id === geraetVon(daten)?.id) return teamVon(daten)?.geraet_name || "dieser Computer";
  return bekannteVon(daten).find((g) => g.id === id)?.name ?? "Unbekannter Computer";
}

/** Zur Auswahl im Fenster „Teilen“: dieser Computer zuerst, dann die anderen nach Namen. */
export function auswahlVon(daten) {
  const ich = geraetVon(daten);
  const andere = bekannteVon(daten).filter((g) => g.id !== ich?.id).sort((a, b) => a.name.localeCompare(b.name, "de") || (a.id < b.id ? -1 : 1));
  return [...(ich ? [{ id: ich.id, name: geraetName(daten, ich.id), ich: true, achtung: false, seit: "" }] : []), ...andere.map(({ oeffentlich: _o, ...g }) => ({ ...g, ich: false }))];
}

// ---- Schlüssel aus Dispo ----

/**
 * Was tun mit dem Schlüssel, den Dispo ins Postfach gelegt hat?
 *   "keiner"  nichts da
 *   "fremd"   gehört nicht zu dem Team, mit dem Brainstorm verbunden ist: liegen lassen
 *   "neu"     annehmen
 *   "gleich"  haben wir schon: weglegen
 *   "anders"  NIE still ersetzen, liegen lassen und melden
 */
export function postLage(daten, post) {
  if (!post || !schluesselOk(post.schluessel)) return "keiner";
  if (!post.konto_kennung || teamVon(daten)?.konto_kennung !== post.konto_kennung) return "fremd";
  const da = teamSchluesselVon(daten);
  if (!da) return "neu";
  return da.id === post.schluessel.id && da.wert === post.schluessel.wert ? "gleich" : "anders";
}

const merken = (post) => (d) => ({ ...d, brainstorm_schluessel: { ...nurSchluessel(post.schluessel), konto: post.konto_kennung } });

/**
 * Nachsehen, ob Dispo einen Schlüssel bereitgelegt hat. Erst im Tresor
 * speichern, dann die Datei weglegen: So geht er bei einem Absturz nie verloren.
 * @returns {Promise<{lage: string, post: object | null}>}
 */
export async function postNachsehen({ kopplung, lesen, aufruf, speichern }) {
  const zugriff = { kopplungId: kopplung.kopplung_id, schluessel: kopplung.schluessel };
  const post = await aufruf("teamschluessel_lesen", zugriff);
  const lage = postLage(lesen(), post);
  if (lage === "neu") {
    // Inzwischen anders entschieden (Team gewechselt)? Dann bleibt alles, wie es ist.
    await speichern((d) => (postLage(d, post) === "neu" ? merken(post)(d) : d));
    if (postLage(lesen(), post) !== "gleich") return { lage: postLage(lesen(), post), post };
  }
  if (lage === "neu" || lage === "gleich") await aufruf("teamschluessel_entfernen", { ...zugriff, schluesselId: post.schluessel.id });
  return { lage, post: lage === "anders" ? post : null };
}

/**
 * Darf „Schlüssel ersetzen …“ angeboten werden? Nur, wenn der neue zu dem passt,
 * den das Team beim Server festgehalten hat, und mit dem alten nichts geteilt ist.
 */
export const ersetzbar = (daten, post, beimServer) =>
  postLage(daten, post) === "anders" && post.schluessel.id === beimServer && !daten.projekte.some((p) => ["beginnt", "aendert", "laeuft"].includes(p.teilen?.zustand));

/** „Schlüssel ersetzen“ (nur nach dem Klick). */
export async function ersetzen({ kopplung, post, beimServer, lesen, aufruf, speichern }) {
  if (!ersetzbar(lesen(), post, beimServer)) throw new Error("Der Schlüssel lässt sich gerade nicht ersetzen. Beende zuerst das Teilen deiner Projekte und versuch es dann noch einmal.");
  await speichern((d) => (ersetzbar(d, post, beimServer) ? merken(post)(d) : d));
  await aufruf("teamschluessel_entfernen", { kopplungId: kopplung.kopplung_id, schluessel: kopplung.schluessel, schluesselId: post.schluessel.id });
}

// ---- Geräteliste ----

const vergleichbar = (name) => name.normalize("NFKC").toLocaleLowerCase("de").replace(/\s+/g, " ").trim();

/**
 * Einträge der Geräteliste merken. Bekannte bleiben, wie sie sind; ein neuer
 * Schlüssel unter einem schon bekannten Namen bekommt `achtung`.
 * @param {{id: string, name: string, oeffentlich: string}[]} eintraege  aus Rust, geprüft (Kennung = Fingerabdruck)
 * @returns dieselben Daten, wenn nichts Neues dabei ist
 */
export function bekanntmachen(daten, eintraege, jetzt) {
  const ich = geraetVon(daten)?.id;
  const da = { ...(daten.geraete_bekannt ?? {}) };
  let neu = false;
  for (const e of eintraege) {
    if (!HEX32.test(e.id) || !oeffentlichOk(e.oeffentlich) || !e.name || e.id === ich || Object.hasOwn(da, e.id) || Object.keys(da).length >= BEKANNT_MAX) continue;
    const namen = [teamVon(daten)?.geraet_name ?? "", ...Object.values(da).map((g) => g.name)].map(vergleichbar);
    da[e.id] = { name: e.name, oeffentlich: e.oeffentlich, seit: jetzt, achtung: namen.includes(vergleichbar(e.name)) };
    neu = true;
  }
  return neu ? { ...daten, geraete_bekannt: da } : daten;
}

/** Jemand hat diese Computer trotz Warnung bewusst angekreuzt: Dann gilt der neue Schlüssel. */
export function bestaetigt(daten, ids) {
  if (!ids.some((id) => daten.geraete_bekannt?.[id]?.achtung)) return daten;
  return { ...daten, geraete_bekannt: Object.fromEntries(Object.entries(daten.geraete_bekannt).map(([id, g]) => [id, ids.includes(id) ? { ...g, achtung: false } : g])) };
}

/** Beim Einlesen einer Sicherung: Schlüsselpaar und Schlüssel gehören zu dem Computer, nicht zur Datei. */
export function ohneGeraete(daten) {
  const { brainstorm_schluessel: _s, geraet: _g, geraete_bekannt: _b, ...rest } = daten;
  return rest;
}

/**
 * Diesen Computer eintragen, wenn er noch fehlt, und Neue der anderen merken.
 * @param {object | undefined} eintrag  die Geräteliste aus der Projektliste des Servers
 */
export async function verzeichnisAbgleichen({ zugang, team, eintrag, lesen, aufruf, speichern, gesehen, jetzt }) {
  if (eintrag && eintrag.schluessel_id !== team.id) throw new Error("Die Geräteliste deines Teams ist mit einem anderen Schlüssel verschlossen.");
  const ich = geraetVon(lesen()), name = teamVon(lesen()).geraet_name || "Brainstorm-Computer";
  const gemeldet = `${team.id}/${ich.id}/${name}`;
  if (!eintrag?.staende.some((s) => s.eigen) || lesen().geraet.gemeldet !== gemeldet) {
    await aufruf("geraet_melden", { zugang, team, ich, name, anlegen: !eintrag });
    await speichern((d) => (d.geraet?.id === ich.id ? { ...d, geraet: { ...d.geraet, gemeldet } } : d));
  }
  const fremde = eintrag?.staende.filter((s) => !s.eigen).map((s) => s.nr) ?? [];
  const marke = `${VERZEICHNIS}:${team.id}:${fremde.join()}`;
  if (!fremde.length || gesehen.has(marke)) return;
  const eintraege = await aufruf("geraete_holen", { zugang, team });
  if (bekanntmachen(lesen(), eintraege, jetzt()) !== lesen()) await speichern((d) => bekanntmachen(d, eintraege, jetzt()));
  gesehen.add(marke);
}
