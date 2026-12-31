// Zusammenarbeits-Link für Gäste ohne Programm (B9) – Link und Code. Reine
// Logik ohne Netz; das Programm und die Gast-Seite im Browser benutzen dieselbe.
//
// Ein Link gehört EINEM Gast und sieht so aus:  <Seite>#<Block>[.<Name>]
// Alles hinter dem „#“ schickt ein Browser nie an den Server. Im Block stehen:
//   Kennung des Links   kennt der Server
//   Zugang              Zufall, damit weist sich der Link aus; gespeichert wird
//                       beim Server nur der Fingerabdruck davon
//   Schlüssel           nur für den Gastraum; er geht NIE an den Server.
//                       Nie der Projekt- oder Team-Schlüssel (Grundprinzip 6)
//
// CODE: 6 Zeichen, am Telefon gesagt. Der Browser schickt nicht den Code,
// sondern einen Wert, in den auch der Schlüssel eingeht. WARUM: So kann nicht
// einmal der Server selbst die möglichen Codes durchprobieren.
import { NAME_MAX } from "./live.js";
import { textSauber } from "./blattinhalt.js";

/** Ohne I, L, O, U, 0, 1: die verwechselt man am Telefon. */
const ZEICHEN = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
const CODE_LAENGE = 6;
/** So stehen die Zeichen in der Anzeige: K7Q-F3M (für codeFeld.js). */
export const GAST_CODE = [3, 3];
const AUFBAU = 1;
const TEILE = [8, 32, 16, 32]; // Link-Kennung, Zugang, Schlüssel-Kennung, Schlüssel-Wert
const LAENGE = 1 + TEILE.reduce((a, b) => a + b);

const utf8 = (t) => new TextEncoder().encode(t);
export const zuHex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
export const ausHex = (t) => Uint8Array.from(t.match(/../g) ?? [], (x) => parseInt(x, 16));
const zufall = (n) => crypto.getRandomValues(new Uint8Array(n));
const zuB64 = (b) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const ausB64 = (t) => Uint8Array.from(atob(t.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

export const fingerabdruck = async (hex) => zuHex(new Uint8Array(await crypto.subtle.digest("SHA-256", utf8(hex))));

/** HKDF-SHA256 -> 32 Bytes (Standardverfahren, im Browser und in Rust gleich). */
export async function ableiten(wertHex, salz, info) {
  const k = await crypto.subtle.importKey("raw", ausHex(wertHex), "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: utf8(salz), info: utf8(info) }, k, 256));
}

export function neuerCode() {
  let c = "";
  // 240 = 8 · 30: Höheres verwerfen, damit jedes Zeichen gleich wahrscheinlich ist.
  while (c.length < CODE_LAENGE) c += [...zufall(16)].filter((x) => x < 240).map((x) => ZEICHEN[x % 30]).join("");
  return `${c.slice(0, 3)}-${c.slice(3, CODE_LAENGE)}`;
}
/** Klein, mit Leerzeichen oder Strich getippt ist auch richtig. -> 6 Zeichen oder "" */
export function codeLesen(text) {
  const c = String(text).toUpperCase().replace(/[\s-]/g, "");
  return c.length === CODE_LAENGE && [...c].every((x) => ZEICHEN.includes(x)) ? c : "";
}
export const codeWert = async (schluessel, linkId, code) => zuHex(await ableiten(schluessel.wert, "brainstorm-gast-code-1", `${linkId}/${codeLesen(code)}`));

/**
 * Neuer Link samt Code.
 * @param {{id: string, wert: string}} schluessel  des Gastraums
 * @returns {Promise<{anker: string, code: string, beimServer: {id, fingerabdruck, pruefwert}}>}  nur `beimServer` verlässt den Computer
 */
export async function neuerLink(schluessel, name) {
  const id = zufall(TEILE[0]), zugang = zufall(TEILE[1]), code = neuerCode();
  const anker = zuB64([AUFBAU, ...id, ...zugang, ...ausHex(schluessel.id), ...ausHex(schluessel.wert)]) + (name ? `.${zuB64(utf8(name))}` : "");
  const pruefwert = await fingerabdruck(await codeWert(schluessel, zuHex(id), code));
  return { anker, code, beimServer: { id: zuHex(id), fingerabdruck: await fingerabdruck(zuHex(zugang)), pruefwert } };
}

/** Teil hinter dem „#“ lesen. -> {id, zugang, schluessel, name} oder null */
export function linkLesen(anker) {
  try {
    const [block, name = ""] = String(anker).replace(/^#/, "").split(".");
    const b = ausB64(block);
    if (b.length !== LAENGE || b[0] !== AUFBAU) return null;
    let ab = 1;
    const [id, zugang, sid, wert] = TEILE.map((n) => zuHex(b.slice(ab, (ab += n))));
    return { id, zugang, schluessel: { id: sid, wert }, name: textSauber(new TextDecoder().decode(ausB64(name)), NAME_MAX).trim() };
  } catch {
    return null;
  }
}
