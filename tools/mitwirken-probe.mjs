// Probe-Server für die Handy-Seite „Meine Termine“ (Dispo, W3) – NUR zum
// Ausprobieren auf diesem Rechner, nie auf dem Server. Liefert
// server/mitwirken unter /mitwirken/
// und nachgestellte Termine unter /mitwirken/daten, Antworten auf Anfragen
// (W4) unter POST /mitwirken/antwort (nur im Arbeitsspeicher).
//   Start:  node tools/mitwirken-probe.mjs   ->  http://localhost:5620/mitwirken/#s=AAAAAAAAAAAAAAAAAAAAAA&k=BBBBBBBBBBBBBBBBBBBBBB
//   Modus:  /__modus?m=ok | 404 | aus | 429 | haengt | 410  (haengt = Server antwortet nie;
//           410 = Senden einer Antwort: Anfrage beendet)
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { join, extname } from "node:path";
import { fileURLToPath } from "node:url";

const ORDNER = fileURLToPath(new URL("../server/mitwirken/", import.meta.url));
const S = "AAAAAAAAAAAAAAAAAAAAAA";
let modus = "ok";
const TYPEN = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8" };
const heute = new Date().toISOString().slice(0, 10);
const tag = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const DATEN = {
  format: "dispo-mitwirken", version: 1, theater: "Freie Bühne", rufname: "Lea", gueltig_bis: "2027-07-31", stand: "2026-11-29 10:00:00",
  termine: [
    { id: "f", art: "probe", titel: "Szene 2", datum: tag(-3), von: "10:00", bis: "13:00", hinweis: "", produktion: "Die Möwe", ort: null },
    { id: "h", art: "probe", titel: "Szene 4", datum: heute, von: "10:00", bis: "14:00", hinweis: "Bitte Textbuch mitbringen.", produktion: "Die Möwe", ort: { spielstaette: "Haupthaus", raum: "Probebühne", adresse: "Theaterplatz 1\n12345 Stadt" } },
    { id: "v", art: "vorstellung", titel: "", datum: tag(5), von: "19:30", bis: "22:00", hinweis: "Maske 18:00 <b>nicht fett</b>", produktion: "Die Möwe", ort: { spielstaette: "Haupthaus", raum: "Großer Saal", adresse: "Theaterplatz 1" }, abendspielleitung: true, abendspielleitung_name: "Lea" },
    { id: "v2", art: "vorstellung", titel: "", datum: tag(6), von: "19:30", bis: "22:00", hinweis: "", produktion: "Die Möwe", ort: null, abendspielleitung: false, abendspielleitung_name: "Pia" },
    { id: "r", art: "reise", titel: "", datum: tag(9), von: "", bis: "", hinweis: "", produktion: "", ort: null },
    { id: "n", art: "aufbau", titel: "Nachtaufbau", datum: tag(9), von: "22:00", bis: "02:00", hinweis: "", produktion: "", ort: null },
  ],
  anfragen: [
    { id: "an-1", von_datum: tag(3), bis_datum: tag(12), frist: tag(2), halbtage: false, ansprechperson: "Mia (Dispo)", antworten: [], gespeichert_am: "" },
    { id: "an-2", von_datum: tag(20), bis_datum: tag(22), frist: tag(-1), halbtage: true, ansprechperson: "", antworten: [{ tag: tag(20), teil: "v", wert: "kann_nicht" }], gespeichert_am: "2026-11-28 09:15:00" },
  ],
};

createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/__modus") {
    modus = url.searchParams.get("m");
    res.end("modus=" + modus);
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
    return res.end(JSON.stringify(DATEN));
  }
  if (url.pathname.startsWith("/mitwirken/")) {
    const datei = url.pathname.slice("/mitwirken/".length) || "index.html";
    if (!/^[a-z]+\.(html|js|css)$/.test(datei)) {
      res.writeHead(404);
      return res.end();
    }
    try {
      const inhalt = readFileSync(join(ORDNER, datei));
      res.writeHead(200, {
        "content-type": TYPEN[extname(datei)],
        "cache-control": "no-cache",
        "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      });
      return res.end(inhalt);
    } catch {
      res.writeHead(404);
      return res.end();
    }
  }
  res.writeHead(404);
  res.end();
}).listen(5620, "127.0.0.1", () => console.log("Probe-Server auf http://localhost:5620/mitwirken/"));
