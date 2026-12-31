// Der Team-Server, soweit ihn Gäste und das Programm für den Gastraum brauchen,
// nur im Arbeitsspeicher: Attrappe für die Tests (echt: server/api/src/brainstorm_gast.rs).
// Er bekommt wie der echte nur verschlossene Pakete und Prüfwerte zu sehen;
// `gesehen` sammelt alles davon, damit die Tests nach Klartext suchen können.
import { fingerabdruck } from "../src/lib/gastlink.js";
import * as pk from "../gast/paket.js";

const b64 = (b) => Buffer.from(b).toString("base64");
const aus = (t) => new Uint8Array(Buffer.from(t, "base64"));

export class GastServer {
  nr = 0;
  projekte = new Map(); // Kennung -> {schluessel_id, zu, staende: Map(wer -> {nr, gast, paket}), bilder: Map, links: Map, leitungen: Map}
  gesehen = [];
  portion = Infinity; // so viele Stände höchstens je Antwort; ohne `portion=1` dann 413 wie beim echten
  voll = null; // "bilder" oder "alles": 507 für Gäste
  jetzt = () => new Date().toISOString();
  leitung = 0;
  #offen = new Map();

  #p(id) {
    const p = this.projekte.get(id);
    if (!p) throw "nicht_geteilt";
    return p;
  }
  #gueltig = (l) => !l.gesperrt && l.fehl < 10 && l.bis > this.jetzt();
  #aufraeumen() {
    for (const [id, p] of this.projekte) if (p.zu && p.links.size && ![...p.links.values()].some(this.#gueltig)) this.#weg(id);
  }
  #weg(id) {
    for (const l of this.projekte.get(id)?.leitungen.values() ?? []) l.ende();
    this.projekte.delete(id);
    for (const [k, p] of this.projekte) if (p.zu === id) this.#weg(k);
  }
  #an(p, von, art, daten) {
    for (const [nr, l] of p.leitungen) if (nr !== von) l.an(art, daten);
  }
  #auf(p, wer, link, an, ende) {
    const nr = ++this.leitung;
    an("hallo", { leitung: nr, andere: [...p.leitungen.keys()], zuschauer: [...p.leitungen].filter(([, l]) => l.zuschauer).map(([n]) => n) });
    const zuschauer = !!link && p.links.get(link).recht !== "bearbeiten";
    this.#an(p, null, "da", { leitung: nr, zuschauer });
    p.leitungen.set(nr, { an, ende, link, wer, zuschauer });
    return nr;
  }
  #zu(p, nr) {
    if (p.leitungen.delete(nr)) this.#an(p, null, "weg", { leitung: nr });
  }
  #seit(p, wer, seit) {
    return [...p.staende].filter(([w, s]) => w !== wer && s.nr > seit).map(([, s]) => s).sort((a, b) => a.nr - b.nr).slice(0, this.portion);
  }

  /** Was Rust (ablage.rs, gast.rs, leitung.rs) und der Server für EINEN Rechner täten. platte: Map Bild -> Bytes */
  rechner(wer, platte = new Map(), log = []) {
    return async (cmd, a = {}) => {
      log.push([cmd, a]);
      this.#aufraeumen();
      const id = a.raum ?? a.projekt;
      const merken = (x) => (this.gesehen.push(x), x);
      switch (cmd) {
        case "teilen_schluessel_neu": return { id: pkHex(16), wert: pkHex(32) };
        case "geraet_neu": return { id: "ab".repeat(16), oeffentlich: `04${"ab".repeat(64)}`, privat: "cd".repeat(32) };
        case "geraet_melden": return null; // Geräteliste und Auswahl: geraete-test.mjs
        case "teilen_team_lesen": return JSON.stringify({ team_schluessel_id: a.zugang && "e0".repeat(16) });
        case "teilen_schluessel_oeffnen": return this.#offen.get(a.paket);
        case "bilder_da": return a.ids.filter((b) => platte.has(b));
        case "teilen_liste": return JSON.stringify({ projekte: [...this.projekte].map(([projekt, p]) => ({ projekt, schluessel_id: p.schluessel_id, schluessel_paket: p.paket ?? null, staende: [...p.staende].map(([w, s]) => ({ nr: s.nr, eigen: w === wer })) })) });
        case "teilen_projekt_setzen": case "gast_raum_setzen": {
          merken(JSON.stringify([id, a.schluessel.id, a.raum ? a.projekt : null]));
          if (this.projekte.get(id)?.schluessel_id !== a.schluessel.id) this.projekte.set(id, { schluessel_id: a.schluessel.id, zu: a.raum ? a.projekt : null, staende: new Map(), bilder: new Map(), links: new Map(), leitungen: new Map() });
          if (a.fuer) {
            // Steht für den verschlossenen Schlüssel: Der Server hätte nur Zeichensalat.
            const paket = merken(pkHex(40));
            this.projekte.get(id).paket = paket;
            this.#offen.set(paket, { art: a.fuer.empfaenger ? "geraete" : "team", schluessel_id: a.schluessel.id, nummer: a.fuer.nummer, absender: a.fuer.ich.id, geraete: (a.fuer.empfaenger ?? []).map((g) => g.id), schluessel: a.schluessel, grund: "" });
          }
          return null;
        }
        case "teilen_beenden": return void this.#weg(id);
        case "teilen_stand_senden": {
          const paket = await pk.verschliessen(a.schluessel, id, "stand", JSON.parse(a.kopf), a.teile.map(aus));
          this.#p(id).staende.set(wer, { nr: ++this.nr, gast: false, paket: merken(b64(paket)) });
          return null;
        }
        case "teilen_staende_holen":
          return Promise.all(this.#seit(this.#p(id), wer, a.seit).map(async ({ nr, paket }) => {
            const o = await pk.oeffnen(aus(paket), a.schluessel, id, "stand").catch(() => null);
            return o ? { nr, kopf: JSON.stringify(o.kopf), teile: o.teile.map(b64), fehler: "" } : { nr, kopf: "", teile: [], fehler: "beschädigt" };
          }));
        case "teilen_bilder_liste": return [...this.#p(id).bilder.keys()];
        case "teilen_bild_senden": return void this.#p(id).bilder.set(a.bild, merken(b64(await pk.bildVerschliessen(a.schluessel, id, a.bild, platte.get(a.bild)))));
        case "teilen_bild_holen": return void platte.set(a.bild, await pk.bildOeffnen(aus(this.#p(id).bilder.get(a.bild)), a.schluessel, id, a.bild));
        case "gast_link_setzen": {
          merken(JSON.stringify(a.link));
          this.#p(id).links.set(a.link.id, { ...a.link, gesperrt: false, fehl: 0, zuletzt: "" });
          return this.seite ?? "https://beispiel.test/gast/";
        }
        case "gast_links": return JSON.stringify({ links: [...this.#p(id).links.values()].map((l) => ({ id: l.id, gesperrt: l.gesperrt || l.fehl >= 10, fehlversuche: l.fehl, zuletzt: l.zuletzt })) });
        case "gast_link_sperren": {
          const p = this.#p(id);
          p.links.get(a.linkId).gesperrt = true;
          for (const l of [...p.leitungen.values()]) if (l.link === a.linkId) l.ende();
          return void this.#aufraeumen();
        }
        case "gast_leeren": return void (this.#p(id).staende.clear(), this.#p(id).bilder.clear());
        case "live_verbinden": {
          const p = this.#p(id);
          const nr = this.#auf(p, wer, null, async (art, d) => {
            if (art !== "paket") return a.kanal({ ...d, art });
            const o = await pk.oeffnen(aus(d.paket), a.schluessel, id, "live").catch(() => null);
            if (o) a.kanal({ art: "nachricht", von: d.von, kopf: JSON.stringify(o.kopf), teile: o.teile.map(b64) });
          }, () => (this.#zu(p, nr), a.kanal({ art: "zu" })));
          this.#rechner.set(nr, { p, schluessel: a.schluessel, id });
          return nr;
        }
        case "live_trennen": return void this.#zu(this.#rechner.get(a.nr).p, a.nr);
        case "live_senden": {
          const r = this.#rechner.get(a.nr);
          return void this.#an(r.p, a.leitung, "paket", { von: a.leitung, paket: merken(b64(await pk.verschliessen(r.schluessel, r.id, "live", JSON.parse(a.kopf), a.teile.map(aus)))) });
        }
      }
      throw new Error(`unbekannter Befehl ${cmd}`);
    };
  }
  #rechner = new Map();

  /** Öffentlicher Eingang für Gäste; benutzbar wie fetch(). */
  holen = async (adresse, { method, headers, body, signal }) => {
    if (signal?.aborted) throw signal.reason;
    this.#aufraeumen();
    const ab = (status, v = {}) => new Response(JSON.stringify(v), { status });
    const kopf = headers["X-Gast"], [linkId, zugang, codewert] = kopf.split(".");
    this.gesehen.push(JSON.stringify([adresse, body ?? ""]), kopf);
    const [raum, p] = [...this.projekte].find(([, x]) => x.links.has(linkId)) ?? [];
    const l = p?.links.get(linkId);
    // Unbekannt, gesperrt, abgelaufen: dieselbe Antwort.
    if (!l || !this.#gueltig(l) || (await fingerabdruck(zugang)) !== l.fingerabdruck) return ab(410);
    if ((await fingerabdruck(codewert)) !== l.pruefwert) {
      l.fehl++;
      this.#aufraeumen();
      return l.fehl >= 10 ? ab(410) : ab(401, { uebrig: 10 - l.fehl });
    }
    // Bewusst nicht auf 0 zurück: Sonst könnte jemand weiterraten, solange der echte Gast arbeitet.
    l.zuletzt = this.jetzt();
    const u = new URL(adresse, "http://x/"), pfad = u.pathname.replace(/^\/(gast\/)?api\//, ""), paket = () => JSON.parse(body).paket;
    if (method !== "GET" && l.recht !== "bearbeiten") return ab(403);
    if (pfad === "raum") return ab(200, { raum, recht: l.recht, bis: l.bis, staende: [...p.staende].map(([w, s]) => ({ nr: s.nr, eigen: w === linkId, gast: s.gast })) });
    if (pfad === "staende" && u.searchParams.get("portion") !== "1" && p.staende.size > this.portion) return ab(413);
    if (method === "PUT" && (this.voll === "alles" || (this.voll === "bilder" && pfad.startsWith("bilder/")))) return ab(507);
    if (pfad === "staende") return ab(200, { staende: this.#seit(p, null, Number(u.searchParams.get("seit"))).filter((s) => s.nr !== Number(u.searchParams.get("ohne"))).map((s) => ({ ...s, eigen: s === p.staende.get(linkId) })) });
    if (pfad === "stand") {
      if (JSON.parse(body).auf !== (p.staende.get(linkId)?.nr ?? 0)) return ab(412);
      return p.staende.set(linkId, { nr: ++this.nr, gast: true, paket: paket() }), ab(200, { nr: this.nr });
    }
    const [was, x] = pfad.split("/");
    if (was === "bilder" && method === "PUT") return p.bilder.has(x) || p.bilder.set(x, paket()), ab(200);
    if (was === "bilder") return p.bilder.has(x) ? ab(200, { paket: p.bilder.get(x) }) : ab(404);
    if (was === "live" && method === "POST") {
      if (p.leitungen.get(Number(x))?.link !== linkId) return ab(410);
      return this.#an(p, Number(x), "paket", { von: Number(x), paket: paket() }), ab(200);
    }
    if (was === "live") {
      let nr;
      const strom = new ReadableStream({
        start: (c) => {
          const ende = () => (this.#zu(p, nr), attempt(() => c.close()));
          nr = this.#auf(p, linkId, linkId, (art, d) => attempt(() => c.enqueue(new TextEncoder().encode(`event: ${art}\ndata: ${JSON.stringify(d)}\n\n`))), ende);
          signal?.addEventListener("abort", ende);
          if (signal?.aborted) ende();
        },
        cancel: () => this.#zu(p, nr),
      });
      return new Response(strom, { headers: { "content-type": "text/event-stream" } });
    }
    return ab(404);
  };
}
const attempt = (fn) => {
  try {
    fn();
  } catch {
    // Leitung ist schon zu
  }
};
const pkHex = (n) => Buffer.from(crypto.getRandomValues(new Uint8Array(n))).toString("hex");
