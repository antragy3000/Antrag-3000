// Briefkasten (W5): Schlüsselpaar für Abendberichte vom Handy – je Planung.
//
// WAS: Die Abendspielleitung schreibt den Abendbericht auf dem Handy. Das
// Handy verschließt ihn mit dem ÖFFENTLICHEN Teil dieses Schlüssels (er steht
// im Link, „&b=…“). Öffnen kann ihn nur, wer den PRIVATEN Teil hat: die
// Planungsrechner des Teams. Der private Teil ist Stufe 2 (D3b-5c, Nutzer
// 06.12.2026) – er liegt im Tresor (und in der Sicherung) und geht nur im
// verschlossenen Block zu den anderen Planungsrechnern. Nie lesbar an den
// Server, nie in einen Link (stufen.js, Wächter-Test).
//
// Gespeichert: daten.briefkaesten = [{ id, privat, oeffentlich, angelegt_am }]
// (base64url) – eine Liste, siehe briefkastenListe.js. Der erste wird von
// selbst angelegt, sobald eine Planung offen ist (App.svelte, nachruesten) –
// mit dem Rust-Befehl briefkasten_neu.
//
// Jeder Link merkt sich außerdem seinen Fingerabdruck (seite_fp = SHA-256 des
// Seiten-Schlüssels, wie ihn auch der Server kennt), und behält ihn, wenn er
// gesperrt oder erneuert wird. WARUM: Der Bericht ist an „Abend + Link“
// gebunden. Kommt er später an, rechnet Dispo diese Bindung aus SEINEN
// Unterlagen nach – nicht aus dem, was der Server behauptet.
import { sha256Hex } from "./team.js";
import { aeltester, dazulegen, fuerLink, gueltig, linksStempeln } from "./briefkastenListe.js";

/** Bytes (Array oder Uint8Array) -> base64url ohne „=“. */
export function zuB64u(bytes) {
  let s = "";
  for (const x of bytes) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** base64url (mit oder ohne „=“) -> Uint8Array. Wirft bei Unsinn. */
export function vonB64u(text) {
  if (typeof text !== "string" || !/^[A-Za-z0-9_-]*=*$/.test(text)) throw new Error("Kein base64url-Text.");
  const s = atob(text.replace(/=+$/, "").replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.replace(/=+$/, "").length + 3) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

const fpFehlt = (l) => typeof l?.seite_schluessel === "string" && l.seite_schluessel && !l.seite_fp;

/** Muss nachgerüstet werden (Schlüssel fehlt oder ein Link ohne Fingerabdruck)? */
export const noetig = (daten) => !!daten && (!aeltester(daten) || (daten.weblinks ?? []).some(fpFehlt));

/**
 * Fehlendes ergänzen. aufruf = invoke (Tauri). -> neue daten
 * Ein vorhandener Schlüssel wird NIE ersetzt (sonst gingen Berichte verloren,
 * die mit dem alten verschlossen wurden). Links, die schon vor dem ersten
 * Schlüssel da waren, merken ihn sich.
 */
export async function nachruesten(daten, aufruf, heute) {
  let neu = daten;
  if (!aeltester(daten)) {
    const paar = await aufruf("briefkasten_neu");
    const bk = { privat: zuB64u(paar?.privat ?? []), oeffentlich: zuB64u(paar?.oeffentlich ?? []), angelegt_am: heute };
    if (!gueltig(bk)) throw new Error("Der Briefkasten-Schlüssel konnte nicht angelegt werden.");
    neu = dazulegen(neu, bk);
    neu = linksStempeln(neu, aeltester(neu).id);
  }
  const links = neu.weblinks ?? [];
  if (links.some(fpFehlt)) {
    neu = { ...neu, weblinks: await Promise.all(links.map(async (l) => (fpFehlt(l) ? { ...l, seite_fp: await sha256Hex(l.seite_schluessel) } : l))) };
  }
  return neu;
}

/**
 * Der öffentliche Teil, den DIESER Link trägt – oder null (noch nicht
 * angelegt). Ohne link: der für neue Links.
 */
export const oeffentlich = (daten, link = null) => fuerLink(daten, link)?.oeffentlich ?? null;

/**
 * Für Strg+Z: Die Schlüssel gehen NICHT mit zurück (wie Team und Links).
 * WARUM: Sonst wäre nach Strg+Z ein neuer Schlüssel weg, der schon in Links
 * steht – Berichte damit ließen sich nie mehr öffnen.
 */
export function mitAktuellemBriefkasten(vorher, jetzt) {
  return { ...vorher, briefkaesten: jetzt?.briefkaesten ?? [] };
}
