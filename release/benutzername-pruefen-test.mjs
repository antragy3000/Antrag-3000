// Prüft die Suche nach dem Benutzernamen: node release/benutzername-pruefen-test.mjs
// (Erfundene Namen. Das Auspacken der Setups prüft jeder Bau selbst, siehe enthaelt().)
import assert from "node:assert/strict";
import { enthaelt, setupAuspacken, treffer } from "./benutzername-pruefen.mjs";
const t = (text, name, art = "latin1") => treffer(Buffer.concat([Buffer.from([1, 200]), Buffer.from(text, art), Buffer.from([0])]), [name]);

// Besonderer Name: überall, Groß/Klein egal, auch UTF-16 an ungerader Stelle.
assert.equal(t("C:\\Users\\Mirabella\\.cargo", "mirabella"), 1);
assert.equal(t("von MIRABELLA gebaut, mirabella", "mirabella"), 2);
assert.equal(t("C:\\Users\\Mirabella\\x", "mirabella", "utf16le"), 1);
assert.equal(treffer(Buffer.concat([Buffer.from([7]), Buffer.from("Mirabella", "utf16le")]), ["mirabella"]), 1);
assert.equal(t("cargo\\registry\\src", "mirabella"), 0);
// Umlaute in allen drei Schreibweisen.
for (const art of ["latin1", "utf8", "utf16le"]) assert.equal(t("/Users/Jürgen-T/a", "jürgen-t", art), 1, art);
// Kurze und allgemeine Namen nur als Ordner unter Users.
for (const name of ["al", "user", "admin"]) {
  assert.equal(t(`normal, manual, user, admin, ${name}`, name), 0, name);
  for (const pfad of [`C:\\Users\\${name}\\x`, `C:\\\\Users\\\\${name}\\\\x`, `/users/${name}/x`, `C:\\Users\\${name}`]) for (const art of ["latin1", "utf16le"]) assert.equal(t(pfad, name, art), 1, pfad);
}
assert.equal(t("C:\\Users\\Alle\\x", "al"), 0);
// Unlesbares führt zum Abbruch, nie zu „sauber“.
assert.throws(() => setupAuspacken(Buffer.from("kein Setup")));
assert.equal(enthaelt(Buffer.alloc(99999), Buffer.alloc(99999, 7)), false);
console.log("Benutzername-Prüfung: alles in Ordnung.");
