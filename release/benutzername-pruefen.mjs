// Prüft, ob der Windows-Benutzername dieses Computers in einem fertigen
// Programm steckt. Trifft er zu, endet das Skript mit Fehler (Code 1) und die
// Veröffentlichung bricht ab.
//
// WARUM: Rust schreibt zu jeder Fehlerstelle den Pfad der Quelldatei ins
// Programm (C:\Users\<Name>\...). neutrale-pfade.ps1 ersetzt diese Pfade beim
// Bau; hier wird nachgesehen, ob das auch wirklich geklappt hat.
//
// Aufruf:
//   node benutzername-pruefen.mjs                 vor dem Verpacken: Programm und
//        Oberfläche aus A3K_PRUEF_EXE und A3K_PRUEF_OBERFLAECHE (Schritt
//        „beforeBundleCommand“, siehe benutzername-pruefen.conf.json)
//   node benutzername-pruefen.mjs <programm.exe> <setup.exe>   danach: das Setup,
//        auch ausgepackt. Das Programm dient als Gegenprobe, dass das Auspacken
//        wirklich alles erwischt hat.
//
// Der Name steht nie hier und nie in der Ausgabe; er wird erst beim Lauf gelesen.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

// So heißen viele Konten – das Wort allein beweist nichts, nur als Teil eines Pfads.
const ALLGEMEIN = new Set("admin administrator antrag antrag3000 benutzer besitzer brainstorm build builder chef computer default desktop dispo familie gast guest laptop local mitarbeiter office owner papierkram programm public runner runneradmin server student studio system theater tauri team tester theatre user users verwaltung windows work zuhause".split(" "));
const MINDESTENS = 5; // kürzere Namen kommen zufällig in Programmen vor

/** Namen dieses Computers: Konto und Ordner unter C:\Users können verschieden heißen. */
export function namenHier() {
  const n = [os.userInfo().username, path.basename(os.homedir())];
  // Windows kürzt lange Ordnernamen manchmal ab (MAXMUS~1), z. B. in TEMP.
  const kurz = /[\\/]Users[\\/]([^\\/]*~\d+)[\\/]/i.exec(os.tmpdir());
  if (kurz) n.push(kurz[1]);
  return [...new Set(n.filter(Boolean).map((x) => x.toLowerCase()))];
}

const klein = (s) => s.toLowerCase();
/** Der Name in allen Schreibweisen, wie er als Bytes in einer Datei stehen kann. */
const alsBytes = (text) => [...new Set(["latin1", "utf8", "utf16le"].map((art) => klein(Buffer.from(text, art).toString("latin1"))))];

/**
 * Sucht die Namen in einem Datenblock (ASCII/UTF-8/UTF-16, Groß/Klein egal).
 * Besondere Namen überall, kurze oder allgemeine nur als „Users\name“.
 * -> Anzahl der Treffer
 */
export function treffer(daten, namen = namenHier()) {
  const heu = klein(daten.toString("latin1"));
  const stellen = new Set();
  const suche = (nadel, ende = null) => {
    for (let i = heu.indexOf(nadel); i >= 0; i = heu.indexOf(nadel, i + 1)) {
      if (ende && ende(heu, i + nadel.length)) continue;
      stellen.add(i + nadel.length);
    }
  };
  for (const name of namen) {
    const besonders = name.length >= MINDESTENS && !ALLGEMEIN.has(name);
    if (besonders) for (const n of alsBytes(name)) suche(n);
    else {
      // „Users\al“ soll nicht bei „Users\alle“ anschlagen: Danach darf kein
      // Buchstabe und keine Ziffer kommen.
      const weiter = (h, i) => /[\p{L}\p{N}]/u.test(h[i] ?? "");
      for (const vor of ["users", "home"]) for (const t of ["\\", "\\\\", "/"]) for (const n of alsBytes(`${vor}${t}${name}`)) suche(n, weiter);
    }
  }
  return stellen.size;
}

/**
 * LZMA auspacken (Verfahren der NSIS-Setups). WARUM selbst: Node und Windows
 * bringen dafür nichts mit, und zum Bauen soll kein weiteres Programm nötig sein.
 * Es wird nur gelesen und geprüft, nichts davon wird gespeichert oder gestartet.
 * Nach der öffentlichen LZMA-Beschreibung von Igor Pawlow.
 */
export function lzmaAuspacken(ein, groesse = Infinity) {
  let p = ein[0];
  if (p >= 225) throw new Error("kein LZMA");
  const lc = p % 9; p = Math.floor(p / 9);
  const lp = p % 5, pb = Math.floor(p / 5);
  let aus = Buffer.allocUnsafe(Math.max(1 << 22, ein.length * 4)), n = 0;
  const platz = (l) => { if (n + l > aus.length) { const g = Buffer.allocUnsafe(Math.max(aus.length * 2, n + l)); aus.copy(g, 0, 0, n); aus = g; } };
  let bei = 10, code = ein.readUInt32BE(6), breite = 0xffffffff;
  const feld = (l) => new Uint16Array(l).fill(1024);
  const bit = (w, i) => {
    const grenze = (breite >>> 11) * w[i];
    let b;
    if (code < grenze) { breite = grenze; w[i] += (2048 - w[i]) >>> 5; b = 0; }
    else { breite -= grenze; code -= grenze; w[i] -= w[i] >>> 5; b = 1; }
    if (breite < 0x1000000) { if (bei > ein.length + 4) throw new Error("LZMA endet zu früh"); breite = (breite << 8) >>> 0; code = ((code << 8) | (ein[bei++] ?? 0)) >>> 0; }
    return b;
  };
  const direkt = (l) => {
    let r = 0;
    while (l--) {
      breite >>>= 1;
      const b = code >= breite ? 1 : 0;
      if (b) code -= breite;
      r = r * 2 + b;
      if (breite < 0x1000000) { breite = (breite << 8) >>> 0; code = ((code << 8) | (ein[bei++] ?? 0)) >>> 0; }
    }
    return r;
  };
  const baum = (w, ab, bits) => { let m = 1; for (let i = 0; i < bits; i++) m = (m << 1) | bit(w, ab + m); return m - (1 << bits); };
  const rueck = (w, ab, bits) => { let m = 1, r = 0; for (let i = 0; i < bits; i++) { const b = bit(w, ab + m); m = (m << 1) | b; r |= b << i; } return r; };
  const laengen = () => ({ wahl: feld(2), kurz: feld(16 << 3), mittel: feld(16 << 3), lang: feld(256) });
  const laenge = (l, ps) => bit(l.wahl, 0) === 0 ? baum(l.kurz, ps << 3, 3) : bit(l.wahl, 1) === 0 ? 8 + baum(l.mittel, ps << 3, 3) : 16 + baum(l.lang, 0, 8);
  const lit = feld(0x300 << (lc + lp)), match = feld(12 << 4), rep = feld(12), rep0 = feld(12), rep1 = feld(12), rep2 = feld(12), rep0lang = feld(12 << 4);
  const slot = feld(4 << 6), pos = feld(128), align = feld(16), lenM = laengen(), lenR = laengen();
  let z = 0, r0 = 0, r1 = 0, r2 = 0, r3 = 0;
  while (n < groesse) {
    const ps = n & ((1 << pb) - 1);
    if (bit(match, (z << 4) + ps) === 0) {
      platz(1);
      const vor = n ? aus[n - 1] : 0, ab = 0x300 * (((n & ((1 << lp) - 1)) << lc) + (vor >>> (8 - lc)));
      let s = 1;
      if (z >= 7) {
        let m = aus[n - r0 - 1];
        while (s < 0x100) { const mb = (m >>> 7) & 1; m <<= 1; const b = bit(lit, ab + ((1 + mb) << 8) + s); s = (s << 1) | b; if (mb !== b) break; }
      }
      while (s < 0x100) s = (s << 1) | bit(lit, ab + s);
      aus[n++] = s & 0xff;
      z = z < 4 ? 0 : z < 10 ? z - 3 : z - 6;
      continue;
    }
    let l;
    if (bit(rep, z)) {
      if (!n) throw new Error("LZMA beschädigt");
      if (bit(rep0, z) === 0) {
        if (bit(rep0lang, (z << 4) + ps) === 0) { platz(1); aus[n] = aus[n - r0 - 1]; n++; z = z < 7 ? 9 : 11; continue; }
      } else {
        let d;
        if (bit(rep1, z) === 0) d = r1; else { if (bit(rep2, z) === 0) d = r2; else { d = r3; r3 = r2; } r2 = r1; }
        r1 = r0; r0 = d;
      }
      l = laenge(lenR, ps); z = z < 7 ? 8 : 11;
    } else {
      r3 = r2; r2 = r1; r1 = r0;
      l = laenge(lenM, ps); z = z < 7 ? 7 : 10;
      const sl = baum(slot, Math.min(l, 3) << 6, 6);
      if (sl < 4) r0 = sl;
      else {
        const d = (sl >>> 1) - 1;
        r0 = (2 | (sl & 1)) * 2 ** d;
        if (sl < 14) r0 += rueck(pos, r0 - sl, d);
        else r0 += direkt(d - 4) * 16 + rueck(align, 0, 4);
      }
      if (r0 === 0xffffffff) break; // Ende-Zeichen
    }
    l += 2;
    if (r0 >= n) throw new Error("LZMA beschädigt");
    platz(l);
    for (let q = n - r0 - 1; l--; ) aus[n++] = aus[q++];
  }
  return aus.subarray(0, n);
}

/** Inhalt eines NSIS-Setups als ein Datenblock. */
export function setupAuspacken(b) {
  const i = b.indexOf(Buffer.from("efbeadde4e756c6c736f6674496e7374", "hex")); // Kennung „NullsoftInst“
  if (i < 0) throw new Error("Das ist kein NSIS-Setup.");
  const d = b.subarray(i + 24);
  if (d[0] !== 0x5d) throw new Error("Das Setup ist anders gepackt als erwartet.");
  return lzmaAuspacken(d);
}

/** Steckt das Programm wirklich im Ausgepackten? Fünf Stücke, vier müssen passen
 *  (beim Verpacken trägt Tauri an EINER Stelle die Art des Setups ein). */
export function enthaelt(ausgepackt, programm) {
  let da = 0;
  for (const teil of [0.1, 0.3, 0.5, 0.7, 0.9]) { const ab = Math.floor(programm.length * teil); if (ausgepackt.includes(programm.subarray(ab, ab + 4096))) da++; }
  return da >= 4;
}

const dateienIn = (ordner) => fs.readdirSync(ordner, { recursive: true, withFileTypes: true }).filter((x) => x.isFile()).map((x) => path.join(x.parentPath, x.name));

function haupt(args) {
  let summe = 0;
  const pruefe = (was, daten) => { const z = treffer(daten); summe += z; console.log(`  ${was}: ${z ? `Benutzername ${z}-mal gefunden` : "sauber"}`); };
  if (args.length === 0) {
    const { A3K_PRUEF_EXE: exe, A3K_PRUEF_OBERFLAECHE: ui } = process.env;
    if (!exe || !ui) throw new Error("A3K_PRUEF_EXE oder A3K_PRUEF_OBERFLAECHE fehlt.");
    pruefe("Programm", fs.readFileSync(exe));
    // Die Oberfläche steckt gepackt im Programm, deshalb hier die Dateien selbst.
    const dateien = dateienIn(ui);
    if (!dateien.length) throw new Error("Die Oberfläche ist leer.");
    pruefe(`Oberfläche (${dateien.length} Dateien)`, Buffer.concat(dateien.flatMap((d) => [Buffer.from(path.relative(ui, d) + "\n"), fs.readFileSync(d), Buffer.from("\n")])));
  } else if (args.length === 2) {
    const [programm, setup] = args.map((f) => fs.readFileSync(f));
    pruefe("Setup", setup);
    const inhalt = setupAuspacken(setup);
    if (!enthaelt(inhalt, programm)) throw new Error("Das Programm wurde im ausgepackten Setup nicht gefunden – so lässt sich nichts beweisen.");
    pruefe("Setup, ausgepackt", inhalt);
  } else throw new Error("Aufruf: node benutzername-pruefen.mjs [<programm.exe> <setup.exe>]");
  if (summe) { console.error("  ABBRUCH: Der Windows-Benutzername steckt im Programm."); process.exitCode = 1; }
}

// Tauri kommt mit Anführungszeichen im Befehl nicht zurecht, der Projektpfad hat aber
// ein Leerzeichen. Deshalb lädt „beforeBundleCommand“ diese Datei über A3K_PRUEFER
// (node -e, dann gibt es kein argv[1]).
const ich = fileURLToPath(import.meta.url).toLowerCase();
const gestartet = process.argv[1] ?? process.env.A3K_PRUEFER;
if (gestartet && path.resolve(gestartet).toLowerCase() === ich) {
  try { haupt(process.argv.slice(2)); } catch (e) { console.error(`  ABBRUCH: ${e.message}`); process.exitCode = 1; }
}
