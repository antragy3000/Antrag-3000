// Verschlossene Pakete im Browser öffnen und schließen: derselbe Aufbau wie
// src-tauri/src/teilen.rs (dort steht, warum er so ist), mit dem AES-256-GCM,
// das jeder Browser mitbringt. Dass beide Seiten dasselbe lesen, prüfen
// tests/gastpaket-test.mjs und der Rust-Test „pakete_aus_dem_browser“ an denselben Dateien.
//
//   8 Kennung | 1 Art | 16 Schlüssel-Kennung | 12 Nonce | verschlossen: 4 Länge, JSON, Teile | 16 Siegel
import { ableiten, ausHex, zuHex } from "../src/lib/gastlink.js";

const KENNUNG = new TextEncoder().encode("A3KUEB01");
const ART = 2, AAD = 25, KOPF = 37, SIEGEL = 16;
const ZWECK = "brainstorm-projekt", FORMAT = 1;
export const GRENZE = { stand: 4 * 1024 * 1024, bild: 8 * 1024 * 1024, live: 256 * 1024 };

const kaputt = () => new Error("Ein Paket ist beschädigt.");
const aes = (s, wozu) => crypto.subtle.importKey("raw", ausHex(s.wert), "AES-GCM", false, [wozu]);

/** @param {"stand" | "bild" | "live"} art  @param {object} kopf  @param {Uint8Array[]} teile */
export async function verschliessen(s, projekt, art, kopf, teile = []) {
  const json = new TextEncoder().encode(JSON.stringify({ zweck: ZWECK, format: FORMAT, projekt, art, kopf, dateien: teile.map((t) => ({ groesse: t.length })) }));
  const laenge = 4 + json.length + teile.reduce((n, t) => n + t.length, 0);
  if (laenge > GRENZE[art] - 1024) throw new Error(`Das ist zu groß (mehr als ${GRENZE[art] / 1024 / 1024} MB).`);
  const offen = new Uint8Array(laenge);
  new DataView(offen.buffer).setUint32(0, json.length);
  offen.set(json, 4);
  let ab = 4 + json.length;
  for (const t of teile) offen.set(t, ab), (ab += t.length);
  const aus = new Uint8Array(KOPF + laenge + SIEGEL);
  aus.set(KENNUNG);
  aus[8] = ART;
  aus.set(ausHex(s.id), 9);
  crypto.getRandomValues(aus.subarray(AAD, KOPF));
  aus.set(new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: aus.slice(AAD, KOPF), additionalData: aus.slice(0, AAD) }, await aes(s, "encrypt"), offen)), KOPF);
  return aus;
}

/** -> {kopf, teile}; wirft, wenn irgendetwas nicht passt (Schlüssel, Raum, Art, ein Bit). */
export async function oeffnen(paket, s, projekt, art) {
  if (paket.length < KOPF + SIEGEL + 4 || paket.length > GRENZE[art] || KENNUNG.some((b, i) => paket[i] !== b) || paket[8] !== ART || zuHex(paket.subarray(9, AAD)) !== s.id) throw kaputt();
  let offen;
  try {
    offen = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: paket.slice(AAD, KOPF), additionalData: paket.slice(0, AAD) }, await aes(s, "decrypt"), paket.slice(KOPF)));
  } catch {
    throw kaputt();
  }
  const n = new DataView(offen.buffer).getUint32(0);
  if (4 + n > offen.length) throw kaputt();
  const v = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(offen.subarray(4, 4 + n)));
  if (v?.zweck !== ZWECK || v.format !== FORMAT || v.projekt !== projekt || v.art !== art || !v.kopf || typeof v.kopf !== "object" || !Array.isArray(v.dateien)) throw kaputt();
  let ab = 4 + n;
  const teile = v.dateien.map((d) => {
    if (!Number.isInteger(d?.groesse) || d.groesse < 0 || ab + d.groesse > offen.length) throw kaputt();
    return offen.slice(ab, (ab += d.groesse));
  });
  if (ab !== offen.length) throw kaputt();
  return { kopf: v.kopf, teile };
}

// Jedes Bild hat einen eigenen Schlüssel, berechnet aus dem des Raums (teilen.rs, bild_schluessel).
const bildSchluessel = async (s, projekt, bild) => ({ id: s.id, wert: zuHex(await ableiten(s.wert, "brainstorm-bild-1", `${projekt}/${bild}`)) });
const istBild = (b) => /^RIFF....WEBP|^\x89PNG\r\n\x1a\n/s.test(String.fromCharCode(...b.subarray(0, 12)));

export async function bildVerschliessen(s, projekt, bild, inhalt) {
  if (!istBild(inhalt)) throw new Error("Das Bild ist beschädigt und wurde nicht gesendet.");
  return verschliessen(await bildSchluessel(s, projekt, bild), projekt, "bild", { bild }, [inhalt]);
}
export async function bildOeffnen(paket, s, projekt, bild) {
  const { kopf, teile } = await oeffnen(paket, await bildSchluessel(s, projekt, bild), projekt, "bild");
  if (kopf.bild !== bild || teile.length !== 1 || !istBild(teile[0])) throw kaputt();
  return teile[0];
}
