// Der einzige Weg der Gast-Seite ins Netz (B9). Alles, was hinausgeht, wird
// hier verschlossen; der Schlüssel selbst und der Name gehen nie hinaus.
//
// Was der Server je Anfrage bekommt (Kopfzeile, nie in der Adresse, denn die
// stünde in Protokollen):  X-Gast: <Link-Kennung>.<Zugang>.<Code-Wert>
//
// Adressen (Server: server/api/src/brainstorm_gast.rs; tests/gastserver.mjs spielt ihn nach):
//   GET  raum                 {raum, recht, bis, staende: [{nr, eigen, gast}]}
//   GET  staende?seit=N&ohne=M&portion=1  {staende: [{nr, eigen, gast, paket}]}, älteste zuerst, in
//                             Portionen (ohne portion=1 über 16 MB: 413); auch der eigene, außer er hat die Nummer M
//   PUT  stand                {paket, auf: M} -> {nr}; 412, wenn der eigene Stand dort nicht mehr
//                             die Nummer M hat (derselbe Link ist in einem zweiten Tab offen)
//   GET/PUT bilder/<Kennung>  {paket}
//   GET  live                 fortlaufende Antwort; POST live/<Leitung> {paket}
// Fehler: 401 {uebrig} falscher Code (zählt über die ganze Laufzeit des Links), 410 Link gilt nicht (mehr), 409 neuer Schlüssel
import * as pk from "./paket.js";
import { ausText, zuText } from "../src/lib/blattinhalt.js";

const EREIGNIS_MAX = 400 * 1024;
export class NetzFehler extends Error {
  constructor(status, text, uebrig = null) {
    super(text);
    this.status = status;
    this.uebrig = uebrig;
  }
}
const TEXT = {
  401: "Der Code passt nicht zu diesem Link.",
  402: "Dieser Link ist gerade nicht verfügbar. Frag die Person, die ihn dir geschickt hat.",
  403: "Mit diesem Link kannst du nur ansehen.",
  409: "Dieser Link gilt nicht mehr.",
  410: "Dieser Link gilt nicht mehr.",
  412: "Dieser Link ist noch in einem anderen Fenster offen.",
  413: "Das ist zu groß.",
  429: "Der Server ist gerade sehr beschäftigt.",
  503: "Hier sind gerade zu viele gleichzeitig verbunden.",
  507: "Auf dem Server ist gerade kein Platz mehr.",
};

export class GastNetz {
  #kopf;
  #s;
  #holen;
  #leitungen = new Map(); // Nummer -> AbortController
  #nr = 0;
  raum = null;

  /** @param link aus linkLesen  @param {string} codewert  @param {typeof fetch} holen */
  constructor(link, codewert, holen = (...a) => fetch(...a)) {
    this.#kopf = `${link.id}.${link.zugang}.${codewert}`;
    this.#s = link.schluessel;
    this.#holen = holen;
  }

  async #anfrage(art, pfad, paket, mehr = {}, dazu = {}) {
    let r;
    try {
      r = await this.#holen(`api/${pfad}`, {
        method: art,
        headers: { "X-Gast": this.#kopf, ...(paket ? { "content-type": "application/json" } : {}) },
        body: paket ? JSON.stringify({ paket: zuText(paket), ...dazu }) : undefined,
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(60_000),
        ...mehr,
      });
    } catch {
      throw new NetzFehler(0, "Der Server ist gerade nicht erreichbar. Prüfe deine Internetverbindung.");
    }
    if (r.ok) return r;
    if (r.headers.get("X-A3K-Wartung")) throw new NetzFehler(503, "Der Server startet gerade neu.");
    const uebrig = r.status === 401 ? (await r.json().catch(() => null))?.uebrig : null;
    throw new NetzFehler(r.status, TEXT[r.status] ?? `Der Server antwortete mit ${r.status}.`, uebrig);
  }
  #json = async (...a) => (await this.#anfrage(...a)).json();

  async oeffnen() {
    const r = await this.#json("GET", "raum");
    this.raum = r.raum;
    return r;
  }
  /** Ein kaputter Stand hält die übrigen nicht auf. -> [{nr, eigen, gast, kopf, teile} | {nr, eigen, gast, fehler}] */
  async staende(seit, ohne = 0) {
    const { staende } = await this.#json("GET", `staende?seit=${seit}&ohne=${ohne}&portion=1`);
    return Promise.all(staende.map(async ({ nr, eigen, gast, paket }) => ({ nr, eigen, gast, ...(await pk.oeffnen(ausText(paket), this.#s, this.raum, "stand").catch((e) => ({ fehler: e.message }))) })));
  }
  /** auf: Nummer des eigenen Stands, den dieser ersetzt (0 = noch keiner). -> neue Nummer */
  standSenden = async (kopf, teile, auf = 0) => (await this.#json("PUT", "stand", await pk.verschliessen(this.#s, this.raum, "stand", kopf, teile), {}, { auf })).nr;
  bildHolen = async (id) => pk.bildOeffnen(ausText((await this.#json("GET", `bilder/${id}`)).paket), this.#s, this.raum, id);
  bildSenden = async (id, inhalt) => void (await this.#anfrage("PUT", `bilder/${id}`, await pk.bildVerschliessen(this.#s, this.raum, id, inhalt)));

  /** Dieselben drei Befehle wie leitung.rs, damit live.js auch hier läuft. */
  live = async (cmd, a) => {
    if (cmd === "live_trennen") return void (this.#leitungen.get(a.nr)?.abort(), this.#leitungen.delete(a.nr));
    if (cmd === "live_senden") {
      return void (await this.#anfrage("POST", `live/${a.leitung}`, await pk.verschliessen(this.#s, this.raum, "live", JSON.parse(a.kopf), a.teile.map(ausText)), { signal: AbortSignal.timeout(15_000) }));
    }
    const nr = ++this.#nr, ende = new AbortController();
    this.#leitungen.set(nr, ende);
    this.#lesen(a.kanal, ende).catch(() => {}).then(() => this.#leitungen.delete(nr) && a.kanal({ art: "zu" }));
    return nr;
  };

  async #lesen(kanal, ende) {
    // Alle 20 Sekunden kommt ein Lebenszeichen. Bleibt es lange aus, ist die Leitung tot.
    let uhr;
    const lebt = () => (clearTimeout(uhr), (uhr = setTimeout(() => ende.abort(), 60_000)));
    try {
      lebt();
      const strom = (await this.#anfrage("GET", "live", null, { signal: ende.signal })).body.pipeThrough(new TextDecoderStream()).getReader();
      for (let rest = ""; ; ) {
        const { value, done } = await strom.read();
        if (done) return;
        lebt();
        const stuecke = (rest + value).split("\n\n");
        rest = stuecke.pop();
        if (rest.length > EREIGNIS_MAX) return ende.abort();
        for (const s of stuecke) {
          const feld = (n) => s.split("\n").find((z) => z.startsWith(n))?.slice(n.length).trim();
          const art = feld("event:"), daten = feld("data:");
          if (!art || !daten) continue;
          const d = JSON.parse(daten);
          if (art !== "paket") kanal({ ...d, art });
          else {
            const p = await pk.oeffnen(ausText(d.paket), this.#s, this.raum, "live").catch(() => null);
            if (p) kanal({ art: "nachricht", von: d.von, kopf: JSON.stringify(p.kopf), teile: p.teile.map(zuText) });
          }
        }
      }
    } finally {
      clearTimeout(uhr);
    }
  }
}
