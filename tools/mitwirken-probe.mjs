// Probe-Server für die Handy-Seite „Meine Termine“ (Dispo, W3) – NUR zum
// Ausprobieren auf diesem Rechner, nie auf dem Server. Liefert
// server/mitwirken unter /mitwirken/
// und nachgestellte Termine unter /mitwirken/daten, Antworten auf Anfragen
// (W4) unter POST /mitwirken/antwort (nur im Arbeitsspeicher) und
// Abendberichte (W5) unter POST /mitwirken/bericht: Der Probe-Server hat einen
// festen TEST-Briefkasten (Startwert 1..32, nie echt), öffnet, was ankommt, und
// zeigt den Klartext hier in der Konsole – so ist der ganze Weg prüfbar.
//   Start:  node tools/mitwirken-probe.mjs   ->  Adresse steht nach dem Start in der Konsole
//   Modus:  /__modus?m=ok | 404 | aus | 429 | haengt | wartung | 410  (haengt = Server antwortet nie;
//           410 = Senden einer Antwort/eines Berichts: beendet bzw. Frist vorbei)
//   /__abholen  = „Dispo hat alle Berichte abgeholt“ (Handy löscht dann seine Kopie)
//   /__verschieben = „Dispo hat den ersten Terminvorschlag verschoben“ (neue Fassung:
//           alte Antwort wird „früher“, Senden mit alter Fassung gibt 409)
//   Terminvorschläge: POST /mitwirken/zusage (Modus 410 = Vorschlag beendet)
//   Räume (R3): GET /mitwirken/raeume und POST /mitwirken/buchung. Modi zum Buchen:
//           belegt | zu_viele (409), 410, 422, 429, stumm (gespeichert, aber die Antwort geht verloren)
//   /__ablauf?an=0|1 = Probenabläufe (PP9) aus der Antwort nehmen / wieder zeigen
//   /__absagen  = „Die Disposition hat die erste Buchung abgesagt“
//   /__raeume?an=0|1 = Theater gibt keine Räume frei / wieder frei
//   Meldungen (Push B2): POST /mitwirken/push – merkt an/aus nur im Arbeitsspeicher
//           und zeigt es in der Konsole (Modus 422 = „Handy nicht unterstützt“).
//           Der Schlüssel ist ein TEST-Schlüssel, der bei jedem Start neu entsteht;
//           echte Meldungen verschickt der Probe-Server nicht.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { join, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash, createECDH } from "node:crypto";
import * as B from "../server/mitwirken/briefkasten.js";

const ORDNER = fileURLToPath(new URL("../server/mitwirken/", import.meta.url));
const S = "AAAAAAAAAAAAAAAAAAAAAA";
let modus = "ok";
const TYPEN = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".png": "image/png" };
const heute = new Date().toISOString().slice(0, 10);
const tag = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const DATEN = {
  format: "dispo-mitwirken", version: 1, theater: "Freie Bühne", rufname: "Lea", gueltig_bis: "2027-07-31", stand: "2026-11-29 10:00:00",
  termine: [
    { id: "gestern", art: "vorstellung", titel: "", datum: tag(-1), von: "19:30", bis: "21:45", hinweis: "", produktion: "Die Möwe", ort: null, abendspielleitung: true, abendspielleitung_name: "Lea" },
    { id: "f", art: "probe", titel: "Szene 2", datum: tag(-3), von: "10:00", bis: "13:00", hinweis: "", produktion: "Die Möwe", ort: null },
    { id: "h", art: "probe", titel: "Szene 4", datum: heute, von: "10:00", bis: "14:00", hinweis: "Bitte Textbuch mitbringen.", produktion: "Die Möwe", ort: { spielstaette: "Haupthaus", raum: "Probebühne", adresse: "Theaterplatz 1\n12345 Stadt" } },
    // Probenabläufe (PP9): eigene Blöcke, ganze Probe, nach Mitternacht.
    { id: "pa", art: "probe", titel: "Szene 4 und 5", datum: tag(1), von: "10:00", bis: "14:00", hinweis: "Bitte Textbuch mitbringen.", produktion: "Die Möwe", ort: { spielstaette: "Haupthaus", raum: "Probebühne", adresse: "Theaterplatz 1" },
      ablauf: { von: "12:45", bis: "14:00", folgetag: false, ganz: false, bloecke: [
        { art: "block", von: "12:45", bis: "13:15", szenen: ["Am Hafen", "Der Brief"], inhalt: "Stellen, langsam <b>nicht fett</b>", hinweis: "Kostüm und Stiefel" },
        { art: "pause", von: "13:15", bis: "13:30", szenen: [], inhalt: "", hinweis: "" },
        { art: "block", von: "13:30", bis: "14:00", szenen: [], inhalt: "Lied", hinweis: "" }] } },
    { id: "pf", art: "besprechung", titel: "Kostüm", datum: tag(1), von: "11:00", bis: "11:30", hinweis: "", produktion: "", ort: null },
    { id: "pg", art: "probe", titel: "Durchlauf", datum: tag(2), von: "10:00", bis: "14:00", hinweis: "", produktion: "Die Möwe", ort: null,
      ablauf: { von: "10:00", bis: "14:00", folgetag: false, ganz: true, bloecke: [{ art: "pause", von: "11:30", bis: "11:45", szenen: [], inhalt: "", hinweis: "" }] } },
    { id: "pn", art: "endprobe", titel: "Nachtprobe", datum: tag(4), von: "22:00", bis: "02:00", hinweis: "", produktion: "Die Möwe", ort: null,
      ablauf: { von: "00:30", bis: "02:00", folgetag: true, ganz: false, bloecke: [{ art: "block", von: "00:30", bis: "02:00", szenen: ["Schluss"], inhalt: "", hinweis: "" }] } },
    { id: "v", art: "vorstellung", titel: "", datum: tag(5), von: "19:30", bis: "22:00", hinweis: "Maske 18:00 <b>nicht fett</b>", produktion: "Die Möwe", ort: { spielstaette: "Haupthaus", raum: "Großer Saal", adresse: "Theaterplatz 1" }, abendspielleitung: true, abendspielleitung_name: "Lea" },
    { id: "v2", art: "vorstellung", titel: "", datum: tag(6), von: "19:30", bis: "22:00", hinweis: "", produktion: "Die Möwe", ort: null, abendspielleitung: false, abendspielleitung_name: "Pia" },
    { id: "r", art: "reise", titel: "", datum: tag(9), von: "", bis: "", hinweis: "", produktion: "", ort: null },
    { id: "n", art: "aufbau", titel: "Nachtaufbau", datum: tag(9), von: "22:00", bis: "02:00", hinweis: "", produktion: "", ort: null },
  ],
  anfragen: [
    { id: "an-1", von_datum: tag(3), bis_datum: tag(12), frist: tag(2), halbtage: false, ansprechperson: "Mia (Dispo)", antworten: [], gespeichert_am: "" },
    { id: "an-2", von_datum: tag(20), bis_datum: tag(22), frist: tag(-1), halbtage: true, ansprechperson: "", antworten: [{ tag: tag(20), teil: "v", wert: "kann_nicht" }], gespeichert_am: "2026-11-28 09:15:00" },
  ],
  berichte: [],
  vorschlaege: [
    { id: "vs-1", termin_id: "tv-1", art: "probe", titel: "Szene 5", datum: tag(8), von: "10:00", bis: "14:00", hinweis: "Bitte Textbuch mitbringen.", produktion: "Die Möwe", ort: { spielstaette: "Haupthaus", raum: "Probebühne", adresse: "Theaterplatz 1" }, frist: tag(3), ansprechperson: "Mia", fassung: `${tag(8)}|10:00|14:00|r1`, antwort: "", frueher: "", gespeichert_am: "" },
    { id: "vs-2", termin_id: "tv-2", art: "besprechung", titel: "", datum: tag(10), von: "", bis: "", hinweis: "", produktion: "", ort: null, frist: tag(-1), ansprechperson: "", fassung: `${tag(10)}|||`, antwort: "kann_nicht", frueher: "", gespeichert_am: "2026-12-04 08:00:00" },
  ],
};

let ablaufAn = true;

// Räume (R3): nachgestellt, Regeln grob wie server/api/src/dispo_buchung.rs.
const HAUS = { spielstaette: "Haupthaus", adresse: "Theaterplatz 1" };
DATEN.raum_buchen = true;
DATEN.buchungen = [];
const RAEUME = [
  { id: "sz", ort: { ...HAUS, raum: "Sitzungszimmer" }, art: "besprechung", belegt: [
    { datum: heute, von: "08:00", bis: "09:30", rufname: "", eigene: false },
    { datum: tag(1), von: "10:00", bis: "12:00", rufname: "", eigene: false },
    { datum: tag(1), von: "14:00", bis: "15:30", rufname: "Max <b>x</b>", eigene: false },
    { datum: tag(2), von: "08:00", bis: "22:00", rufname: "", eigene: false },
  ] },
  { id: "halle", ort: { spielstaette: "Halle Nord", adresse: "Industriestr. 5", raum: "" }, art: "probe", belegt: [] },
];
const raeumeAntwort = () => ({
  format: "dispo-raeume", version: 1, erster_tag: heute, letzter_tag: tag(56), von: "08:00", bis: "22:00", schritt_min: 15, dauer_max_min: 240,
  offen: DATEN.buchungen.filter((b) => b.zustand === "gebucht").length, offen_max: 3, anlaesse: ["besprechung", "einzelprobe", "vorsprechen", "sonstiges"],
  raeume: RAEUME.map((r) => ({ ...r, belegt: [...r.belegt, ...DATEN.buchungen.filter((b) => b.raum_id === r.id && b.zustand === "gebucht").map((b) => ({ datum: b.datum, von: b.von, bis: b.bis, rufname: "Lea", eigene: true }))] })),
});
function buchungBearbeiten(b) {
  if (b.aktion === "absagen") {
    const i = DATEN.buchungen.findIndex((x) => x.id === b.buchung_id && x.zustand === "gebucht");
    if (i < 0) return [410];
    DATEN.buchungen.splice(i, 1);
    return [200, {}];
  }
  if (Object.keys(b).sort().join() !== "aktion,anlass,bis,datum,raum_id,von" || b.aktion !== "buchen") return [422];
  const raum = RAEUME.find((r) => r.id === b.raum_id);
  if (!raum) return [410];
  const schon = DATEN.buchungen.find((x) => x.zustand === "gebucht" && ["raum_id", "datum", "von", "bis"].every((k) => x[k] === b[k]));
  if (schon) return [200, { id: schon.id }];
  const r = raeumeAntwort();
  if (r.offen >= 3) return [409, { grund: "zu_viele" }];
  if (r.raeume.find((x) => x.id === b.raum_id).belegt.some((x) => x.datum === b.datum && x.von < b.bis && b.von < x.bis)) return [409, { grund: "belegt" }];
  const id = createHash("md5").update(JSON.stringify(b) + Date.now()).digest("hex");
  DATEN.buchungen.push({ id, raum_id: b.raum_id, ort: raum.ort, datum: b.datum, von: b.von, bis: b.bis, anlass: b.anlass, zustand: "gebucht" });
  console.log("Gebucht:", b);
  return [200, { id }];
}

// Test-Briefkasten (wie tools/briefkasten-vektor.mjs): NUR für diesen Probe-Server.
const suite = B.suite();
const testPaar = await suite.kem.deriveKeyPair(Uint8Array.from({ length: 32 }, (_, i) => i + 1).buffer);
const TEST_OEFFENTLICH = B.zuB64u(await suite.kem.serializePublicKey(testPaar.publicKey));
const fp = createHash("sha256").update(S).digest("hex");
// Test-Schlüssel für Meldungen (nur Probe, bei jedem Start neu).
const probeVapid = createECDH("prime256v1");
probeVapid.generateKeys();
DATEN.push_schluessel = probeVapid.getPublicKey().toString("base64url");
const pushAn = new Set();
const jetztText = () => new Date().toISOString().slice(0, 19).replace("T", " ");

async function berichtOeffnen(b) {
  const ctx = await suite.createRecipientContext({ recipientKey: testPaar.privateKey, enc: B.ausB64u(b.enc), info: new TextEncoder().encode(B.INFO) });
  const klar = await ctx.open(B.ausB64u(b.text), new TextEncoder().encode(B.bindungText(b.termin_id, fp)));
  return JSON.parse(new TextDecoder().decode(klar));
}

createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  // Kurze Wartung: genau die Antwort, die Caddy gibt, wenn die api weg ist (Caddyfile.netcup).
  if (modus === "wartung" && /^\/mitwirken\/(daten|antwort|bericht|zusage|push|raeume|buchung)$/.test(url.pathname)) {
    res.writeHead(503, { "X-A3K-Wartung": "1", "Retry-After": "30", "Cache-Control": "no-store", "Content-Type": "application/json" });
    return res.end('{"wartung":true}');
  }
  if (url.pathname === "/__modus") {
    modus = url.searchParams.get("m");
    res.end("modus=" + modus);
    return;
  }
  if (url.pathname === "/__abholen") {
    for (const b of DATEN.berichte) b.abgeholt_am = jetztText();
    res.end("abgeholt: " + DATEN.berichte.length);
    return;
  }
  if (url.pathname === "/__verschieben") {
    const v = DATEN.vorschlaege[0];
    v.von = v.von === "10:00" ? "11:00" : "10:00";
    v.fassung = `${v.datum}|${v.von}|${v.bis}|r1`;
    if (v.antwort) [v.frueher, v.antwort] = [v.antwort, ""];
    res.end("verschoben: " + v.fassung);
    return;
  }
  if (url.pathname === "/__ablauf") {
    ablaufAn = url.searchParams.get("an") !== "0";
    res.end("ablauf=" + ablaufAn);
    return;
  }
  if (url.pathname === "/__absagen") {
    if (DATEN.buchungen[0]) DATEN.buchungen[0].zustand = "abgesagt";
    res.end("abgesagt");
    return;
  }
  if (url.pathname === "/__raeume") {
    DATEN.raum_buchen = url.searchParams.get("an") !== "0";
    res.end("raum_buchen=" + DATEN.raum_buchen);
    return;
  }
  if (url.pathname === "/mitwirken/raeume" || (url.pathname === "/mitwirken/buchung" && req.method === "POST")) {
    console.log(req.method, url.pathname);
    if (modus === "aus") return req.socket.destroy();
    if (modus === "haengt") return;
    if (modus === "404" || req.headers["x-dispo-link"] !== S) {
      res.writeHead(404, { "cache-control": "no-store" });
      return res.end();
    }
    const json = (status, wert) => {
      res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      res.end(wert ? JSON.stringify(wert) : "");
    };
    if (modus === "429") return json(429);
    if (req.method === "GET") return json(200, { ...raeumeAntwort(), raeume: DATEN.raum_buchen ? raeumeAntwort().raeume : [] });
    let roh = "";
    req.on("data", (c) => (roh += c));
    req.on("end", () => {
      if (modus === "belegt" || modus === "zu_viele") return json(409, { grund: modus });
      if (modus === "410" || modus === "422") return json(Number(modus));
      const [status, wert] = buchungBearbeiten(JSON.parse(roh));
      if (modus === "stumm") return req.socket.destroy();
      json(status, wert);
    });
    return;
  }
  if (url.pathname === "/mitwirken/zusage" && req.method === "POST") {
    if (modus === "aus") return req.socket.destroy();
    if (modus === "haengt") return;
    if (modus === "404" || req.headers["x-dispo-link"] !== S) {
      res.writeHead(404, { "cache-control": "no-store" });
      return res.end();
    }
    if (modus === "429" || modus === "410") {
      res.writeHead(Number(modus));
      return res.end();
    }
    let roh = "";
    req.on("data", (c) => (roh += c));
    req.on("end", () => {
      try {
        const b = JSON.parse(roh);
        const v = DATEN.vorschlaege.find((x) => x.id === b.vorschlag_id);
        if (!["", "komme", "kann_nicht"].includes(b.wert)) throw new Error("wert");
        if (!v) {
          res.writeHead(410);
          return res.end();
        }
        if (b.fassung !== v.fassung) {
          res.writeHead(409);
          return res.end();
        }
        v.antwort = b.wert;
        v.frueher = "";
        v.gespeichert_am = b.wert ? jetztText() : "";
        console.log("Zusage:", v.id, b.wert || "(zurückgenommen)");
        res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
        res.end(JSON.stringify({ gespeichert_am: v.gespeichert_am }));
      } catch {
        res.writeHead(422);
        res.end();
      }
    });
    return;
  }
  if (url.pathname === "/mitwirken/push" && req.method === "POST") {
    if (modus === "aus") return req.socket.destroy();
    if (modus === "haengt") return;
    if (modus === "404" || req.headers["x-dispo-link"] !== S) {
      res.writeHead(404, { "cache-control": "no-store" });
      return res.end();
    }
    if (modus === "429" || modus === "422") {
      res.writeHead(Number(modus));
      return res.end();
    }
    let roh = "";
    req.on("data", (c) => (roh += c));
    req.on("end", () => {
      try {
        const b = JSON.parse(roh);
        if (typeof b.an !== "boolean" || !/^https:\/\//.test(b.adresse ?? "") || (b.an && (!b.p256dh || !b.auth || /=/.test(b.p256dh + b.auth)))) throw new Error("form");
        if (b.an) pushAn.add(b.adresse);
        else pushAn.delete(b.adresse);
        console.log(`Meldungen ${b.an ? "AN" : "aus"}: ${new URL(b.adresse).host} (${pushAn.size} Adresse(n) gemerkt)`);
        res.writeHead(204, { "cache-control": "no-store" });
        res.end();
      } catch {
        res.writeHead(422);
        res.end();
      }
    });
    return;
  }
  if (url.pathname === "/mitwirken/bericht" && req.method === "POST") {
    if (modus === "aus") return req.socket.destroy();
    if (modus === "haengt") return;
    if (modus === "404" || req.headers["x-dispo-link"] !== S) {
      res.writeHead(404, { "cache-control": "no-store" });
      return res.end();
    }
    if (modus === "429" || modus === "410") {
      res.writeHead(Number(modus));
      return res.end();
    }
    let roh = "";
    req.on("data", (c) => (roh += c));
    req.on("end", async () => {
      try {
        const b = JSON.parse(roh);
        const t = DATEN.termine.find((x) => x.id === b.termin_id && x.abendspielleitung === true && x.art === "vorstellung");
        if (!t || t.datum > heute) {
          res.writeHead(410);
          return res.end();
        }
        const klar = await berichtOeffnen(b); // wirft, wenn es nicht passt
        console.log("Abendbericht angekommen und geöffnet:", klar);
        const alt = DATEN.berichte.find((x) => x.termin_id === b.termin_id);
        const eintrag = { termin_id: b.termin_id, fassung: (alt?.fassung ?? 0) + 1, eingegangen_am: jetztText(), abgeholt_am: "" };
        DATEN.berichte = [...DATEN.berichte.filter((x) => x !== alt), eintrag];
        res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
        res.end(JSON.stringify({ fassung: eintrag.fassung, eingegangen_am: eintrag.eingegangen_am }));
      } catch (e) {
        console.log("Bericht abgelehnt:", e?.message ?? e);
        res.writeHead(422);
        res.end();
      }
    });
    return;
  }
  if (url.pathname === "/mitwirken/antwort" && req.method === "POST") {
    if (modus === "aus") return req.socket.destroy();
    if (modus === "haengt") return;
    if (modus === "404" || req.headers["x-dispo-link"] !== S) {
      res.writeHead(404, { "cache-control": "no-store" });
      return res.end();
    }
    if (modus === "429" || modus === "410") {
      res.writeHead(Number(modus));
      return res.end();
    }
    let roh = "";
    req.on("data", (c) => (roh += c));
    req.on("end", () => {
      try {
        const b = JSON.parse(roh);
        const a = DATEN.anfragen.find((x) => x.id === b.anfrage_id);
        if (!a) {
          res.writeHead(410);
          return res.end();
        }
        a.antworten = b.antworten;
        a.gespeichert_am = new Date().toISOString().slice(0, 19).replace("T", " ");
        res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
        res.end(JSON.stringify({ gespeichert_am: a.gespeichert_am }));
      } catch {
        res.writeHead(422);
        res.end();
      }
    });
    return;
  }
  if (url.pathname === "/mitwirken/daten") {
    if (modus === "aus") return req.socket.destroy();
    if (modus === "haengt") return; // nie antworten
    if (modus === "404" || req.headers["x-dispo-link"] !== S) {
      res.writeHead(404, { "cache-control": "no-store" });
      return res.end();
    }
    if (modus === "429") {
      res.writeHead(429);
      return res.end();
    }
    res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
    return res.end(JSON.stringify(ablaufAn ? DATEN : { ...DATEN, termine: DATEN.termine.map(({ ablauf, ...t }) => t) }));
  }
  if (url.pathname.startsWith("/mitwirken/")) {
    const datei = url.pathname.slice("/mitwirken/".length) || "index.html";
    if (!/^[a-z0-9-]+\.(html|js|css|json|png)$/.test(datei)) {
      res.writeHead(404);
      return res.end();
    }
    try {
      const inhalt = readFileSync(join(ORDNER, datei));
      res.writeHead(200, {
        "content-type": TYPEN[extname(datei)],
        "cache-control": "no-cache",
        "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      });
      return res.end(inhalt);
    } catch {
      res.writeHead(404);
      return res.end();
    }
  }
  res.writeHead(404);
  res.end();
}).listen(5620, "127.0.0.1", () =>
  console.log(`Probe-Server: http://localhost:5620/mitwirken/#s=${S}&k=BBBBBBBBBBBBBBBBBBBBBB&b=${TEST_OEFFENTLICH}`),
);
