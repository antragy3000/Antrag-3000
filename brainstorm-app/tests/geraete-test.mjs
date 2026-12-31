// „Teilen ohne Einladung“: Schlüssel aus Dispo, Geräteliste und „Bestimmte
// Geräte“, auch mit Angreifern aus dem eigenen Team und einem lügenden Server.
// Die echte Verschlüsselung dazu prüfen teilen.rs, geraeteschluessel.rs und
// tests/teamserver-probe.mjs. Aufruf: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as bs from "../src/lib/brainstorm.js";
import { loesen } from "../src/lib/dispoKopplung.js";
import * as ge from "../src/lib/geraete.js";
import * as gt from "../src/lib/geteilt.js";
import { bekannte, DISPO, geraetNeu, hex, paketFuer, Rechner, ruhe, Server, T, team } from "./team-attrappe.mjs";

const V = ge.VERZEICHNIS;
const id_ = (r) => r.daten.geraet.id;
const oeff = (r) => ({ id: id_(r), oeffentlich: r.daten.geraet.oeffentlich });
/** A teilt ein Projekt mit B („Bestimmte Geräte“); C ist im Team, aber nicht ausgewählt. */
async function ausgewaehlt() {
  const { server, alle: [a, b, c] } = await bekannte("A", "B", "C");
  const id = a.neu("Vertraulich");
  a.schreiben(id, "Anfang");
  await a.teilen(id, [b]);
  await ruhe([a, b, c]);
  return { server, id, a, b, c };
}
/** Jemand mit dem Team-Schlüssel legt von Hand etwas hin; der Server prüft nur, was er sehen kann. */
function hinlegen(server, id, schluessel, wer, nummer, empfaenger, mehr) {
  const paket = paketFuer({ projekt: id, schluessel, fuer: { konto: "K", nummer, ich: wer.daten.geraet, team: DISPO, empfaenger } }, mehr);
  const alt = server.projekte.get(id), selber = alt?.schluessel_id === schluessel.id;
  server.projekte.set(id, { schluessel_id: schluessel.id, schluessel_paket: paket, staende: selber ? alt.staende : new Map(), bilder: selber ? alt.bilder : new Map() });
}
const fehlerZu = (r, id) => r.fehler.filter((f) => f.projekt === id).map((f) => f.text).join();

// ---- Schlüssel aus Dispo ----
const kopplung = { kopplung_id: "1".repeat(32), schluessel: "2".repeat(64) };
/** Postfach auf diesem Computer; merkt sich, ob beim Weglegen schon gespeichert war. */
function postfach(r, konto = "K", schluessel = { id: DISPO.id, wert: DISPO.wert }) {
  const p = { da: { konto_kennung: konto, schluessel }, gespeichert: null };
  p.o = {
    kopplung, lesen: r.o.lesen, speichern: r.o.speichern,
    aufruf: async (cmd, a) => {
      assert.deepEqual([a.kopplungId, a.schluessel], [kopplung.kopplung_id, kopplung.schluessel]);
      if (cmd === "teamschluessel_lesen") return p.da && structuredClone(p.da);
      assert.equal(cmd, "teamschluessel_entfernen");
      p.gespeichert = r.daten.brainstorm_schluessel?.id;
      if (!a.schluesselId || a.schluesselId === p.da?.schluessel.id) p.da = null;
    },
  };
  return p;
}

test("Schlüssel aus Dispo: erst speichern, dann weglegen; noch einmal derselbe geht still durch", async () => {
  const r = new Rechner(new Server(), "A", { brainstorm_schluessel: undefined }), p = postfach(r);
  assert.equal((await ge.postNachsehen(p.o)).lage, "neu");
  assert.deepEqual([r.daten.brainstorm_schluessel, p.gespeichert, p.da], [DISPO, DISPO.id, null]);
  // Dispo legt ihn bei jedem Start neu hin.
  p.da = { konto_kennung: "K", schluessel: { id: DISPO.id, wert: DISPO.wert } };
  const vorher = r.daten;
  assert.deepEqual([(await ge.postNachsehen(p.o)).lage, p.da], ["gleich", null]);
  assert.equal(r.daten, vorher, "nichts neu gespeichert");
  assert.equal((await ge.postNachsehen(p.o)).lage, "keiner");
  // Klappt das Speichern nicht, bleibt die Datei liegen.
  const s = new Rechner(new Server(), "S", { brainstorm_schluessel: undefined }), q = postfach(s);
  await assert.rejects(ge.postNachsehen({ ...q.o, speichern: async () => { throw new Error("Platte voll"); } }), /Platte voll/);
  assert.ok(q.da);
});

test("Zwei Dispo-Pläne im selben Konto: Der zweite Schlüssel ersetzt den ersten nie still, und es wird nichts gesendet", async () => {
  const { server, alle: [a] } = await bekannte("A", "B");
  const anderer = { id: "a1".repeat(16), wert: "b2".repeat(32) };
  // Auf A liegt plötzlich der Schlüssel eines anderen Plans.
  const p = postfach(a, "K", anderer), r = await ge.postNachsehen(p.o);
  assert.deepEqual([r.lage, r.post.schluessel, a.daten.brainstorm_schluessel.id], ["anders", anderer, DISPO.id]);
  assert.ok(p.da, "bleibt liegen");
  assert.equal(ge.ersetzbar(a.daten, r.post, DISPO.id), false, "passt nicht zum Team");
  // Ein Computer, der nur den anderen Plan kennt, hält an, bevor er etwas sendet.
  const x = new Rechner(server, "X", { brainstorm_schluessel: { ...anderer, konto: "K" } });
  const id = x.neu("Meins");
  await assert.rejects(x.runde(), (e) => e.message === ge.ANDERER_PLAN && e.beimServer === DISPO.id);
  await assert.rejects(x.teilen(id), /anderen Plan/);
  assert.deepEqual([...new Set(x.log.map(([c]) => c))].sort(), ["teilen_liste", "teilen_team_lesen"]);
  assert.equal(x.p(id).teilen, undefined);
  // Kommt dort der richtige, darf man ihn nach dem Klick nehmen, aber nur diesen.
  const px = postfach(x), rx = await ge.postNachsehen(px.o);
  assert.equal(rx.lage, "anders");
  await assert.rejects(ge.ersetzen({ ...px.o, post: rx.post, beimServer: anderer.id }), /nicht ersetzen/);
  await ge.ersetzen({ ...px.o, post: rx.post, beimServer: DISPO.id });
  assert.deepEqual([x.daten.brainstorm_schluessel, px.da], [DISPO, null]);
  await x.runde();
  // Solange mit dem alten etwas geteilt ist, gibt es kein Ersetzen.
  await a.teilen(a.neu("Läuft"));
  assert.equal(ge.ersetzbar(a.daten, { konto_kennung: "K", schluessel: anderer }, anderer.id), false);
});

test("Schlüssel eines anderen Teams: wird nicht angenommen, und ein alter gilt im neuen Team nicht", async () => {
  const r = new Rechner(new Server(), "A", { brainstorm_schluessel: undefined }), p = postfach(r, "FREMD");
  assert.equal((await ge.postNachsehen(p.o)).lage, "fremd");
  assert.ok(p.da && !r.daten.brainstorm_schluessel);
  r.daten.brainstorm_schluessel = { ...DISPO, konto: "FRUEHER" };
  assert.equal(ge.teamSchluesselVon(r.daten), null);
  await assert.rejects(r.teilen(r.neu("X")), (e) => e.message === ge.KEIN_SCHLUESSEL);
  assert.equal((await ge.postNachsehen(postfach(r).o)).lage, "neu", "der passende ersetzt ihn");
});

test("Kopplung lösen: ein nicht abgeholter Schlüssel kommt aus dem Postfach", async () => {
  const r = new Rechner(new Server(), "A", { dispo: kopplung }), p = postfach(r, "FREMD");
  await loesen({ daten: r.daten, aufruf: p.o.aufruf, speichern: p.o.speichern });
  assert.deepEqual([p.da, r.daten.dispo], [null, undefined]);
});

// ---- Geräteliste ----
test("Geräteliste: Alle finden einander, einmal eingetragen reicht, danach ist Ruhe", async () => {
  const { alle } = await bekannte("A", "B", "C");
  for (const r of alle) {
    assert.deepEqual(ge.auswahlVon(r.daten).map((g) => g.name).sort(), ["Laptop A", "Laptop B", "Laptop C"]);
    assert.ok(ge.auswahlVon(r.daten)[0].ich);
    r.log.length = 0;
    await r.runde();
    assert.deepEqual(r.log.map(([c]) => c), ["teilen_liste"]);
  }
  assert.match(ge.pruefcode(id_(alle[0])), /^[0-9a-f]{4}( [0-9a-f]{4}){4}$/);
  // Der private Teil geht nirgends hin außer in die eigene Verschlüsselung auf diesem Computer.
  const alles = JSON.stringify([...alle[0].o.lesen().projekte, alle[1].daten, alle[2].daten]);
  assert.ok(!alles.includes(alle[0].daten.geraet.privat));
});

test("Vertauschter Geräteschlüssel: Der bekannte bleibt, der neue wird gemeldet und nie von selbst genommen", async () => {
  const { server, alle: [a, b, c] } = await bekannte("A", "B", "C");
  const echt = a.daten.geraete_bekannt[id_(b)];
  // C trägt sich zusätzlich als „laptop  b“ ein.
  const falsch = geraetNeu();
  server.projekte.get(V).staende.set("C2", { nr: ++server.nr, wert: DISPO.wert, geraet: { id: falsch.id, name: "laptop  B", oeffentlich: falsch.oeffentlich } });
  // Und tauscht unter Bs Kennung den Schlüssel aus: Die Kennung passt dann nicht mehr dazu.
  server.projekte.get(V).staende.set("C3", { nr: ++server.nr, wert: DISPO.wert, geraet: { id: id_(b), name: "Laptop B", oeffentlich: falsch.oeffentlich } });
  await a.runde();
  assert.deepEqual(a.daten.geraete_bekannt[id_(b)], echt);
  assert.equal(a.daten.geraete_bekannt[falsch.id].achtung, true);
  assert.equal(a.daten.geraete_bekannt[id_(c)].achtung, false);
  // Selbst wenn Rust so etwas durchließe, ersetzt das Merken nichts.
  assert.equal(ge.bekanntmachen(a.daten, [{ id: id_(b), name: "Anders", oeffentlich: falsch.oeffentlich }], T), a.daten);
  // Bewusst angekreuzt gilt er, die Warnung ist dann erledigt.
  await a.teilen(a.neu("X"), [{ daten: { geraet: falsch } }]);
  assert.equal(a.daten.geraete_bekannt[falsch.id].achtung, false);
});

test("Neuinstallation: neues Schlüsselpaar mit Warnung bei den anderen, Geteiltes erst nach neuer Auswahl", async () => {
  const { server, id, a, b } = await ausgewaehlt();
  const neu = new Rechner(server, "B-neu", { team: b.daten.team });
  await neu.runde();
  await neu.runde();
  assert.equal(neu.p(id), undefined, "der alte Schlüssel ist weg, also auch der Zugang");
  await a.runde();
  assert.equal(a.daten.geraete_bekannt[id_(neu)].achtung, true);
  await a.aendern(id, [neu]);
  await ruhe([a, neu]);
  assert.deepEqual(neu.texte(id), ["Anfang"]);
  assert.match(gt.neuVon(neu.daten, neu.p(id)), /^Neu geteilt von Laptop A$/);
});

// ---- Wer darf öffnen? ----
test("Nicht ausgewähltes Gerät: bekommt nichts zu öffnen und fragt nicht ständig nach", async () => {
  const { id, a, b, c } = await ausgewaehlt();
  assert.deepEqual([b.texte(id), c.p(id)], [["Anfang"], undefined]);
  assert.ok(!JSON.stringify(c.daten).includes(a.t(id).schluessel.wert));
  c.log.length = 0;
  assert.deepEqual((await c.runde()).fehler, []);
  assert.deepEqual(c.log.map(([x]) => x), ["teilen_liste"]);
  assert.deepEqual([gt.teilenText(a.p(id)), gt.teilenText({ teilen: { ...a.t(id), geraete: [id_(a)] } })], ["geteilt mit 1 Computer", "geteilt, noch mit keinem anderen Computer"]);
});

test("Fremdes Team: ohne den Schlüssel aus Dispo ist nichts lesbar, weder Projekt noch Geräteliste", async () => {
  const { server, id } = await team("A", "B");
  const x = new Rechner(server, "X", { brainstorm_schluessel: { id: hex(16), wert: hex(32), konto: "K" } });
  await assert.rejects(x.runde(), /anderen Plan/);
  // Auch wenn der Server ihn zum Weitermachen verleitet:
  server.team = x.daten.brainstorm_schluessel.id;
  const r = await x.runde();
  assert.equal(x.p(id), undefined);
  assert.deepEqual(x.daten.geraete_bekannt ?? {}, {});
  assert.ok(r.fehler.length);
});

test("Gesperrtes Gerät: Der Server antwortet nicht mehr, und nach dem Herausnehmen nützt auch der alte Schlüssel nichts", async () => {
  const { server, id, a, b } = await ausgewaehlt();
  const alt = b.t(id).schluessel;
  b.o.aufruf = async (cmd) => { if (cmd.startsWith("teilen_") || cmd.startsWith("geraet")) throw "Dieser Ausweis ist gesperrt."; };
  a.schreiben(id, "nach dem Sperren");
  await a.runde();
  await assert.rejects(b.runde(), (e) => /gesperrt/.test(String(e)));
  await a.aendern(id, []);
  await a.runde();
  for (const s of server.projekte.get(id).staende.values()) assert.notEqual(s.wert, alt.wert);
  assert.ok(!JSON.stringify(b.daten).includes("nach dem Sperren"));
});

test("Herausnehmen: neuer Schlüssel, der Rest arbeitet weiter, der Herausgenommene behält nur seine Kopie", async () => {
  const { server, alle: [a, b, c] } = await bekannte("A", "B", "C");
  const id = a.neu("Sturm");
  a.schreiben(id, "Anfang");
  await a.teilen(id, [b, c]);
  await ruhe([a, b, c]);
  c.schreiben(id, "von C");
  const alt = a.t(id).schluessel, gerufen = [];
  await a.aendern(id, [c], { vorWechsel: async () => void gerufen.push(a.t(id).schluessel.id) });
  assert.deepEqual(gerufen, [alt.id], "Gastraum wird vor dem Wechsel geschlossen");
  assert.notEqual(a.t(id).schluessel.id, alt.id);
  a.schreiben(id, "ohne B");
  await ruhe([a, b, c]);
  assert.deepEqual([a.texte(id), c.texte(id)], [["Anfang", "ohne B", "von C"], ["Anfang", "ohne B", "von C"]]);
  assert.deepEqual([b.t(id).zustand, b.texte(id)], ["ausgesperrt", ["Anfang"]]);
  for (const s of server.projekte.get(id).staende.values()) assert.notEqual(s.wert, alt.wert);
  assert.ok(!JSON.stringify(b.daten).includes(a.t(id).schluessel.wert));
  // Was B danach schreibt, bleibt bei B. Wieder dazugenommen, holt B es neben seine Kopie.
  b.schreiben(id, "privat");
  await a.aendern(id, [b, c]);
  await ruhe([a, b, c]);
  assert.ok(!a.texte(id).includes("privat"));
  const r = await b.runde();
  assert.deepEqual([r.neu, r.fehlen], [[], [id]]);
  await gt.wiederHolen(r.fehlen, b.o.speichern);
  await b.runde();
  assert.deepEqual(b.texte(id), ["Anfang", "ohne B", "von C"]);
});

test("Dazunehmen: gleicher Schlüssel; „Alle im Team“ und zurück", async () => {
  const { id, a, b, c } = await ausgewaehlt(), schluessel = a.t(id).schluessel.id;
  await b.aendern(id, [a, b, c]); // auch wer eingeladen ist, darf ändern
  await ruhe([a, b, c]);
  assert.deepEqual([c.texte(id), a.t(id).schluessel.id, a.t(id).geraete.length], [["Anfang"], schluessel, 3]);
  await a.aendern(id);
  await ruhe([a, b, c]);
  assert.deepEqual([a, b, c].map((r) => [r.t(id).art, r.t(id).schluessel.id]), Array(3).fill(["team", schluessel]));
  await a.aendern(id, [b]);
  await ruhe([a, b, c]);
  assert.deepEqual([b.t(id).art, c.t(id).zustand, b.t(id).schluessel.id === schluessel], ["geraete", "ausgesperrt", false]);
});

test("Auswahl: unbekannte Computer gehen nicht, und eine veraltete Ansicht überschreibt nichts", async () => {
  const { id, a, b, c } = await ausgewaehlt();
  await assert.rejects(a.teilen(a.neu("Y"), [{ daten: { geraet: geraetNeu() } }]), /steht nicht in der Geräteliste/);
  const vorher = { art: b.t(id).art, geraete: b.t(id).geraete };
  await a.aendern(id, [b, c]);
  await assert.rejects(b.aendern(id, [], { vorher }), /Inzwischen hat jemand anderes/);
  assert.equal(b.t(id).geraete.length, 3);
});

test("Ändern ohne Netz: bleibt vorgemerkt und kommt später an", async () => {
  const { id, a, b, c } = await ausgewaehlt(), aufruf = a.o.aufruf;
  a.o.aufruf = async (cmd, x) => { if (cmd === "teilen_projekt_setzen") throw "nicht erreichbar"; return aufruf(cmd, x); };
  await assert.rejects(a.aendern(id, [c]), (e) => /nicht erreichbar/.test(String(e)));
  assert.equal(a.t(id).zustand, "aendert");
  a.o.aufruf = aufruf;
  await ruhe([a, b, c]);
  assert.deepEqual([a.t(id).zustand, b.t(id).zustand, c.texte(id)], ["laeuft", "ausgesperrt", ["Anfang"]]);
});

test("Zwei ändern gleichzeitig: Alle landen bei derselben Auswahl, und es gibt einen Hinweis", async () => {
  const { id, a, b, c } = await ausgewaehlt();
  const liste = a.o.aufruf, stand = await liste("teilen_liste", { zugang: gt.zugangVon(a.daten) });
  await b.aendern(id, [a, b, c]);
  let alt = true; // A sieht noch die Liste von vorher
  a.o.aufruf = async (cmd, x) => (cmd === "teilen_liste" && alt ? ((alt = false), stand) : liste(cmd, x));
  await a.aendern(id, [b]).catch(() => {}); // unverändert
  await a.runde();
  await ruhe([a, b, c]);
  assert.equal(new Set([a, b, c].map((r) => JSON.stringify([r.t(id).geraete, r.t(id).schluessel.id]))).size, 1);
  const offen = { art: "geraete", schluessel_id: a.t(id).schluessel.id, nummer: a.t(id).nummer, absender: id_(b), geraete: [id_(a), id_(b)].sort(), schluessel: a.t(id).schluessel, grund: "" };
  assert.equal(gt.bewerten({ ...a.t(id), absender: id_(a) }, offen, offen.schluessel_id).ja.pruefen, true);
});

// ---- Angriffe ----
test("Gefälschter Eintrag: C gibt sich als A aus und legt einen eigenen Schlüssel hin", async () => {
  const { server, id, a, b, c } = await ausgewaehlt();
  const boese = { id: hex(16), wert: hex(32) }, alle = [oeff(a), oeff(b), oeff(c)];
  b.schreiben(id, "nur für A");
  // 1. unter eigenem Namen: C war nicht dabei
  hinlegen(server, id, boese, c, a.t(id).nummer + 5, alle);
  assert.match(fehlerZu(await b.runde(), id), /nicht dabei ist/);
  // 2. als A ausgegeben: Das Päckchen geht nicht auf
  hinlegen(server, id, boese, c, a.t(id).nummer + 5, alle, { absender: id_(a) });
  assert.match(fehlerZu(await b.runde(), id), /stammt nicht von dem Computer/);
  assert.equal(b.t(id).schluessel.id, a.t(id).schluessel.id);
  assert.equal(server.projekte.get(id).staende.size, 0, "mit dem fremden Schlüssel wurde nichts gesendet");
  // A bemerkt es und stellt den geltenden Stand wieder her.
  await ruhe([a, b, c]);
  assert.equal(server.projekte.get(id).schluessel_id, a.t(id).schluessel.id);
  assert.deepEqual(a.texte(id), ["Anfang", "nur für A"]);
  assert.equal(c.p(id), undefined);
});

test("C macht daraus „Alle im Team“ mit eigenem Schlüssel: Nichts vom Vertraulichen geht hinaus", async () => {
  const { server, id, a, b, c } = await ausgewaehlt();
  hinlegen(server, id, { id: hex(16), wert: hex(32) }, c, a.t(id).nummer + 5, null);
  for (const r of [a, b]) {
    r.schreiben(id, "geheim");
    r.log.length = 0;
    await r.runde();
    assert.equal(r.gesendet(), 0);
    assert.equal(r.t(id).zustand, "ausgesperrt");
  }
});

test("Abgewählt: Meldung ohne Namen. Gefälscht von C: kein falscher Name, nichts geht verloren oder hinaus", async () => {
  const { server, id, a, b, c } = await ausgewaehlt();
  // C war nie dabei und meldet unter eigenem Namen, B sei draußen: glaubt B nicht.
  const gut = server.projekte.get(id);
  hinlegen(server, id, { id: hex(16), wert: hex(32) }, c, a.t(id).nummer + 5, [oeff(c)]);
  assert.match(fehlerZu(await b.runde(), id), /nicht dabei ist/);
  assert.deepEqual([gt.laeuft(b.p(id)), gt.endeVon(b.p(id))], [true, null]);
  // C schreibt A als Absender hinein. Das kann B nicht prüfen, darum steht nirgends ein Name.
  hinlegen(server, id, { id: hex(16), wert: hex(32) }, c, a.t(id).nummer + 6, [oeff(c)], { absender: id_(a) });
  b.schreiben(id, "von B");
  b.log.length = 0;
  await b.runde();
  const text = gt.endeText(b.p(id));
  assert.match(text, /^„Vertraulich“ wird nicht mehr mit diesem Computer geteilt\./);
  assert.doesNotMatch(text + JSON.stringify(gt.endeVon(b.p(id))), new RegExp(`Laptop|${id_(a)}|${id_(c)}`));
  assert.deepEqual([b.texte(id), b.gesendet()], [["Anfang", "von B"], 0]);
  // A stellt die echte Auswahl wieder her: B kann das Projekt holen und behält seine Kopie.
  server.projekte.set(id, gut);
  await a.runde();
  const r = await b.runde();
  assert.deepEqual(r.fehlen, [id]);
  await gt.wiederHolen(r.fehlen, b.o.speichern);
  await b.runde();
  assert.ok(gt.laeuft(b.p(id)));
  assert.equal(b.daten.projekte.length, 2);
  // Echt abgewählt
  await a.aendern(id, [c]);
  await ruhe([a, b, c]);
  assert.equal(gt.endeVon(b.p(id)).gelesen, false);
  assert.equal(gt.endeVon(c.p(id)), null);
});

test("Der Server spielt alte Stände zurück: Ein früherer Schlüssel gilt nie wieder", async () => {
  const { server, id, a, b, c } = await ausgewaehlt();
  const damals = structuredClone(server.projekte.get(id)), alt = a.t(id).schluessel.id;
  await a.aendern(id, [b, c]);
  await ruhe([a, b, c]);
  await a.aendern(id, [c]); // B ist draußen
  await ruhe([a, b, c]);
  const neu = a.t(id).schluessel.id;
  assert.notEqual(neu, alt);
  server.projekte.set(id, damals);
  c.schreiben(id, "nach B");
  c.log.length = 0;
  assert.match(fehlerZu(await c.runde(), id), /veralteten Schlüssel/);
  assert.equal(c.gesendet(), 0);
  assert.equal(c.t(id).schluessel.id, neu);
  // Der Computer, von dem die geltende Auswahl stammt, legt sie wieder hin; niemand sendet mit dem alten.
  await ruhe([a, c]);
  assert.equal(server.projekte.get(id).schluessel_id, neu);
  assert.ok(a.texte(id).includes("nach B"));
});

test("Unpassende Angaben und unbekannte Absender: anhalten statt übernehmen", async () => {
  const { server, id, a, b } = await ausgewaehlt();
  const t = b.t(id), offen = { art: "geraete", schluessel_id: hex(16), nummer: t.nummer + 1, absender: id_(a), geraete: t.geraete, schluessel: null, grund: "absender_unbekannt" };
  assert.ok(gt.bewerten(t, offen, offen.schluessel_id).nein);
  assert.ok(gt.bewerten(t, offen, hex(16)).nein, "innen und außen verschiedene Schlüssel-Kennung");
  assert.ok(gt.bewerten(t, { ...offen, schluessel_id: t.schluessel.id, schluessel: { id: t.schluessel.id, wert: hex(32) } }, t.schluessel.id).nein);
  // Ein ganz neues Projekt von jemandem, den dieser Computer nicht kennt.
  const fremd = { daten: { geraet: geraetNeu() } };
  hinlegen(server, "fremdesprojekt00", { id: hex(16), wert: hex(32) }, fremd, 5, [oeff(b), { id: fremd.daten.geraet.id, oeffentlich: fremd.daten.geraet.oeffentlich }]);
  assert.match(fehlerZu(await b.runde(), "fremdesprojekt00"), /nicht in der Geräteliste/);
  assert.equal(b.p("fremdesprojekt00"), undefined);
});

test("Sicherung: Schlüsselpaar, Team-Schlüssel und Geräteliste reisen nicht mit", async () => {
  const { a, id } = await ausgewaehlt(), d = gt.ohneTeilen(a.daten), text = JSON.stringify(d);
  for (const x of [DISPO.wert, a.daten.geraet.privat, id_(a), a.t(id).schluessel.wert, "Laptop B"]) assert.ok(!text.includes(x), x);
  assert.deepEqual([d.geraet, d.geraete_bekannt, d.brainstorm_schluessel], [undefined, undefined, undefined]);
});

test("Wächter: Schlüsselpaar und Team-Schlüssel stehen in keinem gesendeten Inhalt", async () => {
  const { a, b, id } = await ausgewaehlt();
  for (const r of [a, b]) {
    const inhalte = JSON.stringify(r.log.filter(([c]) => c === "teilen_stand_senden").map(([, x]) => [x.kopf, x.teile.map((t) => Buffer.from(t, "base64").toString("latin1"))]));
    for (const x of [r.daten.geraet.privat, r.daten.geraet.id, DISPO.wert, r.t(id).schluessel.wert]) assert.ok(!inhalte.includes(x));
  }
  // Einladungsdateien gibt es nicht mehr.
  const src = new URL("../src/", import.meta.url), rust = fs.readFileSync(new URL("../src-tauri/src/main.rs", import.meta.url), "utf8");
  assert.ok(!fs.existsSync(new URL("lib/EinladungFertig.svelte", src)) && !/einladung/i.test(rust));
  const app = fs.readFileSync(new URL("App.svelte", src), "utf8");
  assert.match(app, /if \(!TEILEN \|\| schluesselLaeuft\.has\(orgId\)\) return;/);
  assert.match(app, /vorWechsel: \(\) => gg\.gastBeenden/);
});

test("Neues Projekt mit Hinweis „Neu geteilt“, bis es geöffnet wurde", async () => {
  const { id, b } = await ausgewaehlt();
  assert.equal(gt.neuVon(b.daten, b.p(id)), "Neu geteilt von Laptop A");
  await b.o.speichern(gt.gelesen(id, "neu"));
  assert.equal(gt.neuVon(b.daten, b.p(id)), "");
  assert.equal(bs.projektListe(b.daten, false).length, 1);
});

test("Mit der ersten Testfassung geteilt (noch mit Einladungsdatei): Inhalt bleibt, nichts wird gesendet, neu teilen geht", async () => {
  const server = new Server(), a = new Rechner(server, "A", { brainstorm_schluessel: { id: hex(16), wert: hex(32) } });
  const id = a.neu("Alt");
  a.schreiben(id, "alter Inhalt");
  // Genau diese Felder hatte die erste Testfassung: ohne nummer und geraete.
  a.p(id).teilen = { art: "team", schluessel: { id: hex(16), wert: hex(32) }, angaben: "", seit: 3, stand: "x", zustand: "laeuft", geteilt_am: T };
  assert.deepEqual([gt.laeuft(a.p(id)), gt.altGeteilt(a.p(id)), gt.teilenText(a.p(id))], [false, true, "nur auf diesem Computer, bitte neu teilen"]);
  await a.runde();
  assert.deepEqual(a.log, []);
  assert.equal(ge.postLage(a.daten, { konto_kennung: "K", schluessel: DISPO }), "neu", "der alte Team-Schlüssel steht nicht im Weg");
  a.daten.brainstorm_schluessel = DISPO;
  await a.teilen(id);
  await a.runde();
  const b = new Rechner(server, "B");
  await b.runde();
  assert.deepEqual([a.texte(id), b.texte(id), gt.altGeteilt(a.p(id))], [["alter Inhalt"], ["alter Inhalt"], false]);
});
