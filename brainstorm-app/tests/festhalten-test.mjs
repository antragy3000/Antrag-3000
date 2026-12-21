// Prüft Papiergröße, Maßstab und Bildnachweise beim Festhalten (B5b). Aufruf: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { RAND_MM, VERGROESSERN_MAX, dateiname, nachweise, seite } from "../src/lib/festhalten.js";

const PX_JE_MM = 96 / 25.4;
test("Seite: Hoch oder quer nach dem Blatt, alles passt mit Rand darauf", () => {
  const quer = seite("a4", 3000, 1500);
  assert.deepEqual([quer.b, quer.h], [297, 210]);
  assert.ok(3000 * quer.s <= (297 - 2 * RAND_MM) * PX_JE_MM + 1e-9);
  assert.ok(1500 * quer.s <= (210 - 2 * RAND_MM) * PX_JE_MM + 1e-9);
  const hoch = seite("a3", 1000, 4000);
  assert.deepEqual([hoch.b, hoch.h], [297, 420]);
  assert.ok(4000 * hoch.s <= (420 - 2 * RAND_MM) * PX_JE_MM + 1e-9);
  assert.equal(seite("a4", 100, 50).s, VERGROESSERN_MAX); // kleine Blätter nur maßvoll größer
  assert.deepEqual(seite("unsinn", 10, 10).b, 297);
});

test("Bildnachweise: nur Bilder mit Quelle oder Rechten, fortlaufend nummeriert", () => {
  const m = nachweise([
    { id: "a", art: "zettel", text: "Idee", quelle: "x" },
    { id: "b", art: "bild", text: "Wald\nzweite Zeile", quelle: " Foto: Ana ", rechte: "fremd" },
    { id: "c", art: "bild", text: "", quelle: "", rechte: "" },
    { id: "d", art: "bild", text: "", quelle: "", rechte: "eigen" },
  ]);
  assert.deepEqual([...m.keys()], ["b", "d"]);
  assert.deepEqual(m.get("b"), { nr: 1, text: "„Wald“: Foto: Ana · fremdes Bild, nur als Anregung" });
  assert.deepEqual(m.get("d"), { nr: 2, text: "eigenes Bild" });
});

test("Dateiname aus Blatt und Projekt", () => {
  assert.equal(dateiname("Ideen", "Die Möwe"), "Ideen Die Möwe");
  assert.equal(dateiname(" ", ""), "Brainstorm");
});
