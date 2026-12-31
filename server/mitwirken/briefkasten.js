// Briefkasten (W5): Den Abendbericht verschließen, BEVOR er das Handy verlässt.
//
// WIE: Standardverfahren HPKE (RFC 9180) mit P-256, HKDF-SHA256 und
// AES-256-GCM (Bibliothek hpke.js, siehe dort). Der Link trägt nur den
// ÖFFENTLICHEN Teil des Briefkasten-Schlüssels – damit kann man Berichte
// einwerfen, aber nicht lesen. Lesen kann nur der Planungsrechner (Dispo,
// briefkasten.rs), der den privaten Teil hat. Der Server sieht Zeichensalat.
//
// „bindung“ (zusätzliche Daten, mit versiegelt, nicht verschlüsselt): Abend
// und Link. Verschiebt jemand den Bericht auf dem Server zu einem anderen
// Abend oder einer anderen Person, lässt er sich nicht mehr öffnen.
import { CipherSuite, DhkemP256HkdfSha256, HkdfSha256, Aes256Gcm } from "./hpke.js";

/** Kennzeichen des Verfahrens – gleich in briefkasten.rs. */
export const INFO = "Dispo 3000 Abendbericht v1";
/** Öffentlicher Schlüssel P-256 (unkomprimiert): genau 65 Byte. */
export const OEFFENTLICH_BYTES = 65;

const utf8 = (s) => new TextEncoder().encode(s);

export const suite = () => new CipherSuite({ kem: new DhkemP256HkdfSha256(), kdf: new HkdfSha256(), aead: new Aes256Gcm() });

/** Bytes -> base64url ohne „=“. */
export function zuB64u(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** base64url -> Bytes (null bei Unsinn). */
export function ausB64u(text) {
  if (typeof text !== "string" || !/^[A-Za-z0-9_-]*$/.test(text)) return null;
  try {
    const s = atob(text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4));
    return Uint8Array.from(s, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

/** Abend + Link (Fingerabdruck des Seiten-Schlüssels) – gleich in Dispo. */
export const bindungText = (terminId, linkFingerabdruck) => `abendbericht\n${terminId}\n${linkFingerabdruck}`;

/** Passt der Text aus dem Link als öffentlicher Briefkasten-Schlüssel? */
export function oeffentlichGueltig(text) {
  const b = ausB64u(text);
  return !!b && b.length === OEFFENTLICH_BYTES && b[0] === 4;
}

/**
 * Inhalt (beliebiges JSON) verschließen.
 * -> { enc, text } (beide base64url): enc = Einmal-Schlüssel des Absenders,
 *    text = versiegelter Inhalt. Wirft bei kaputtem Schlüssel.
 */
export async function verschliessen(oeffentlich, inhalt, bindung) {
  if (!oeffentlichGueltig(oeffentlich)) throw new Error("Der Briefkasten-Schlüssel im Link ist unvollständig.");
  const s = suite();
  const empfaenger = await s.kem.deserializePublicKey(ausB64u(oeffentlich));
  const absender = await s.createSenderContext({ recipientPublicKey: empfaenger, info: utf8(INFO) });
  const text = await absender.seal(utf8(JSON.stringify(inhalt)), utf8(bindung));
  return { enc: zuB64u(absender.enc), text: zuB64u(text) };
}
