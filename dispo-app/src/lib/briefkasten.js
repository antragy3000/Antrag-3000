// Briefkasten (W5): Schlüsselpaar für Abendberichte vom Handy – je Planung.
//
// WAS: Die Abendspielleitung schreibt den Abendbericht auf dem Handy. Das
// Handy verschließt ihn mit dem ÖFFENTLICHEN Teil dieses Schlüssels (er steht
// im Link, „&b=…“). Öffnen kann ihn nur, wer den PRIVATEN Teil hat: dieser
// Computer. Der private Teil ist Stufe 1 – er liegt im Tresor (und in der
// Sicherung) und verlässt das Gerät nie; im Stufen-Paket steht er nie, weil
// „briefkasten“ in keiner Positivliste steht (stufen.js, Wächter-Test).
//
// Gespeichert: daten.briefkasten = { privat, oeffentlich, angelegt_am }
// (base64url). Angelegt wird er von selbst, sobald eine Planung offen ist
// (App.svelte, nachruesten) – mit dem Rust-Befehl briefkasten_neu.
//
// Jeder Link merkt sich außerdem seinen Fingerabdruck (seite_fp = SHA-256 des
// Seiten-Schlüssels, wie ihn auch der Server kennt), und behält ihn, wenn er
// gesperrt oder erneuert wird. WARUM: Der Bericht ist an „Abend + Link“
// gebunden. Kommt er später an, rechnet Dispo diese Bindung aus SEINEN
// Unterlagen nach – nicht aus dem, was der Server behauptet.
import { sha256Hex } from "./team.js";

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

// 32 Byte privat = 43 Zeichen; 65 Byte öffentlich (beginnt mit 0x04) = 87 Zeichen, erstes „B“.
const PRIVAT = /^[A-Za-z0-9_-]{43}$/;
const OEFFENTLICH = /^B[A-Za-z0-9_-]{86}$/;

/** Ist ein brauchbarer Briefkasten da? */
export const gueltig = (bk) => !!bk && typeof bk === "object" && PRIVAT.test(bk.privat ?? "") && OEFFENTLICH.test(bk.oeffentlich ?? "");

const fpFehlt = (l) => typeof l?.seite_schluessel === "string" && l.seite_schluessel && !l.seite_fp;

/** Muss nachgerüstet werden (Schlüssel fehlt oder ein Link ohne Fingerabdruck)? */
export const noetig = (daten) => !!daten && (!gueltig(daten.briefkasten) || (daten.weblinks ?? []).some(fpFehlt));

/**
 * Fehlendes ergänzen. aufruf = invoke (Tauri). -> neue daten
 * Ein vorhandener Schlüssel wird NIE ersetzt (sonst gingen Berichte verloren,
 * die mit dem alten verschlossen wurden).
 */
export async function nachruesten(daten, aufruf, heute) {
  let neu = daten;
  if (!gueltig(daten.briefkasten)) {
    const paar = await aufruf("briefkasten_neu");
    const bk = { privat: zuB64u(paar?.privat ?? []), oeffentlich: zuB64u(paar?.oeffentlich ?? []), angelegt_am: heute };
    if (!gueltig(bk)) throw new Error("Der Briefkasten-Schlüssel konnte nicht angelegt werden.");
    neu = { ...neu, briefkasten: bk };
  }
  const links = neu.weblinks ?? [];
  if (links.some(fpFehlt)) {
    neu = { ...neu, weblinks: await Promise.all(links.map(async (l) => (fpFehlt(l) ? { ...l, seite_fp: await sha256Hex(l.seite_schluessel) } : l))) };
  }
  return neu;
}

/** Der öffentliche Teil für die Links – oder null (noch nicht angelegt). */
export const oeffentlich = (daten) => (gueltig(daten?.briefkasten) ? daten.briefkasten.oeffentlich : null);

/**
 * Für Strg+Z: Der Briefkasten geht NICHT mit zurück (wie Team und Links).
 * WARUM: Sonst wäre nach Strg+Z ein neuer Schlüssel weg, der schon in Links
 * steht – Berichte damit ließen sich nie mehr öffnen.
 */
export function mitAktuellemBriefkasten(vorher, jetzt) {
  const { briefkasten: _alt, ...rest } = vorher;
  return jetzt?.briefkasten ? { ...rest, briefkasten: jetzt.briefkasten } : rest;
}
