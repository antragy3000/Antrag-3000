// Prüft Link, Code und die Pakete im Browser (B9). Aufruf: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as gl from "../src/lib/gastlink.js";
import * as pk from "../gast/paket.js";

const S = { id: "11".repeat(16), wert: "a7".repeat(32) };
const v = JSON.parse(fs.readFileSync(new URL("./gastpakete.json", import.meta.url)));
const b = (t) => new Uint8Array(Buffer.from(t, "base64"));

test("Link: hin und zurück, kaputte werden abgelehnt", async () => {
  const { anker, code, beimServer } = await gl.neuerLink(S, "Zoë Müller");
  const l = gl.linkLesen(`#${anker}`);
  assert.deepEqual([l.schluessel, l.name, l.id], [S, "Zoë Müller", beimServer.id]);
  assert.equal(await gl.fingerabdruck(l.zugang), beimServer.fingerabdruck);
  assert.equal(await gl.fingerabdruck(await gl.codeWert(l.schluessel, l.id, code.toLowerCase().replace("-", " "))), beimServer.pruefwert);
  assert.notEqual(await gl.fingerabdruck(await gl.codeWert(l.schluessel, l.id, "222222")), beimServer.pruefwert);
  for (const x of ["", "#", "#abc", anker.slice(0, 90), `B${anker.slice(1)}`, "#%%%", null]) assert.equal(gl.linkLesen(x), null, String(x));
  // Beim Server kommt weder Schlüssel noch Code, Zugang oder Name an.
  const dort = JSON.stringify(beimServer);
  for (const g of [S.wert, S.id, l.zugang, code, code.replace("-", ""), "Zoë"]) assert.ok(!dort.includes(g), g);
});

test("Code: sechs Zeichen ohne Verwechselbare, jedes Mal ein anderer", () => {
  const alle = Array.from({ length: 300 }, gl.neuerCode);
  for (const c of alle) assert.match(c, /^[2-9A-HJKMNP-TV-Z]{3}-[2-9A-HJKMNP-TV-Z]{3}$/);
  assert.ok(new Set(alle).size > 298);
  assert.deepEqual(["k7q f3m", "K7Q-F3M", "K7QF3", "K7QF3O", ""].map(gl.codeLesen), ["K7QF3M", "K7QF3M", "", "", ""]);
});

test("Browser öffnet Pakete aus dem Programm (Rust)", async () => {
  for (const art of ["stand", "live"]) {
    const { kopf, teile } = await pk.oeffnen(b(v.rust[art]), v.schluessel, v.raum, art);
    assert.deepEqual([kopf, teile.map((t) => [...t])], [{ was: "Grüße" }, [[1, 2, 3], [], [255]]]);
  }
  assert.equal(Buffer.from(await pk.bildOeffnen(b(v.rust.bild), v.schluessel, v.raum, v.bild)).toString("latin1"), "\x89PNG\r\n\x1a\nbild");
});

test("Pakete: jedes veränderte Bit, falscher Raum, falsche Art und falscher Schlüssel fallen auf", async () => {
  const p = await pk.verschliessen(S, "raum1", "live", { was: "x" }, [new Uint8Array([9])]);
  assert.deepEqual((await pk.oeffnen(p, S, "raum1", "live")).kopf, { was: "x" });
  for (let i = 0; i < p.length; i++) {
    const q = p.slice();
    q[i] ^= 1;
    await assert.rejects(pk.oeffnen(q, S, "raum1", "live"), undefined, `Byte ${i}`);
  }
  await assert.rejects(pk.oeffnen(p, S, "raum2", "live"));
  await assert.rejects(pk.oeffnen(p, S, "raum1", "stand"));
  await assert.rejects(pk.oeffnen(p, { ...S, wert: "a8".repeat(32) }, "raum1", "live"));
  assert.ok(!Buffer.from(p).toString("latin1").includes("raum1"));
  const png = new Uint8Array(Buffer.from("\x89PNG\r\n\x1a\nx", "latin1"));
  const bild = await pk.bildVerschliessen(S, "raum1", "aa", png);
  await assert.rejects(pk.bildOeffnen(bild, S, "raum1", "bb"), undefined, "Bild lässt sich nicht vertauschen");
  await assert.rejects(pk.bildVerschliessen(S, "raum1", "aa", new Uint8Array([1, 2])));
  await assert.rejects(pk.verschliessen(S, "raum1", "live", {}, [new Uint8Array(pk.GRENZE.live)]), /zu groß/);
});
