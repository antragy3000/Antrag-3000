// Schreibt den gemeinsamen Prüffall Handy -> Dispo (Start: node tools/briefkasten-vektor.mjs):
// src-tauri/testdaten/briefkasten_vektor.json
//
// WARUM: Das Handy verschließt mit einer JavaScript-Bibliothek, Dispo öffnet
// mit einer Rust-Bibliothek. Beide setzen denselben Standard um – ob sie
// wirklich zusammenpassen, beweist erst ein echter Bericht, den die eine
// Seite verschließt und die andere öffnet. Der Rust-Test (briefkasten.rs)
// liest diese Datei.
//
// Der Schlüssel ist NUR für diesen Test (fester Startwert 1..32) – nie echt.
import { writeFileSync, mkdirSync } from "node:fs";
import * as B from "../../server/mitwirken/briefkasten.js";

const hex = (b) => Buffer.from(b).toString("hex");
const ikm = Uint8Array.from({ length: 32 }, (_, i) => i + 1);
const s = B.suite();
const kp = await s.kem.deriveKeyPair(ikm.buffer);
const oeffentlich = B.zuB64u(await s.kem.serializePublicKey(kp.publicKey));
const inhalt = { beginn: "19:32", zuschauer: 87, vorkommnisse: "Lichtpult kurz aus – „Ä Ö Ü ß“ 🎭" };
const bindung = B.bindungText("vorstellung-1", "ab12cd");
const v = await B.verschliessen(oeffentlich, inhalt, bindung);

const ordner = new URL("../src-tauri/testdaten/", import.meta.url);
mkdirSync(ordner, { recursive: true });
writeFileSync(
  new URL("briefkasten_vektor.json", ordner),
  JSON.stringify({ hinweis: "Prüffall, erzeugt von tools/briefkasten-vektor.mjs – Schlüssel nur zum Testen", ikm_hex: hex(ikm), oeffentlich_hex: hex(B.ausB64u(oeffentlich)), enc_hex: hex(B.ausB64u(v.enc)), text_hex: hex(B.ausB64u(v.text)), bindung, inhalt: JSON.stringify(inhalt) }, null, 1) + "\n",
);
console.log("Neu geschrieben: src-tauri/testdaten/briefkasten_vektor.json");
