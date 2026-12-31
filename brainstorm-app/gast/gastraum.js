// Der Gastraum im Browser (B9) – der Ablauf ohne Fenster, mit `npm test` prüfbar.
//
// Der Gast hält alles nur im offenen Tab: holt die Stände aus dem Gastraum,
// führt sie mit Yjs zusammen und legt seinen eigenen Stand verschlossen dazu.
// Welche Blätter es gibt, bestimmt allein der Stand vom Programm (nie der eines
// anderen Gasts). Live läuft wie im Programm (live.js).
import { ProjektAngaben } from "../src/lib/abgleich.js";
import { ausText } from "../src/lib/blattinhalt.js";
import { Live } from "../src/lib/live.js";
import { OffeneTafeln } from "../src/lib/offeneTafeln.js";
import { standLesen } from "../src/lib/teilen.js";
import { zuHex } from "../src/lib/gastlink.js";

/** Zeitpläne kommen später: Darin stehen Rufnamen, das braucht einen eigenen Schritt. */
export const GAST_ARTEN = ["tafel", "moodboard"];
const RUNDE = 10_000, SENDEN = 2_500;

export class Gastraum {
  #o;
  #docs;
  #seit = 0;
  #stand = null; // jüngster Stand vom Programm: {nr, angaben, blaetter}
  #offen = false; // eigene Änderungen, die noch nicht beim Server liegen
  // Nummer des eigenen Stands beim Server, den dieser Tab kennt (0 = keiner). Eine andere
  // Nummer dort heißt: von vor dem Neuladen oder aus einem zweiten Tab, also erst holen.
  #eigen = 0;
  #bilder = new Map(); // Kennung -> Promise<Adresse>
  #bilderOffen = new Map(); // Kennung -> Bytes, noch nicht beim Server
  #schlange = Promise.resolve();
  #uhr = null;
  #uhrSenden = null;
  #live = null;
  #zu = false;
  stand = { blaetter: [], recht: "ansehen", bis: "", leute: [], zuschauer: 0, fehler: "", zu: "", offen: false };

  /** @param {{netz, name: string, melden: (stand: object) => void, takt?: number}} o */
  constructor(o) {
    this.#o = o;
    this.#docs = new OffeneTafeln(async () => {}, () => {}, 0);
    this.#docs.eigene = (ort, bytes) => {
      this.#offen = true;
      this.#live?.geaendert(ort.blatt, bytes);
      this.#uhrSenden ??= setTimeout(() => ((this.#uhrSenden = null), this.runde()), SENDEN);
      this.#zeigen({ offen: true });
    };
  }

  #zeigen(neu) {
    this.stand = { ...this.stand, ...neu };
    this.#o.melden(this.stand);
  }
  #ort = (blatt) => ({ org: "gast", projekt: "gast", blatt });
  get darf() {
    return this.stand.recht === "bearbeiten";
  }

  /** Beitreten. Wirft bei falschem Code, abgelaufenem Link oder ohne Netz. */
  async start() {
    await this.#runde();
    if (this.#o.live !== false) this.#live = new Live({
      aufruf: this.#o.netz.live,
      kanal: (fn) => fn,
      angaben: () => ({ name: this.#o.name }),
      projekt: this.#o.netz.raum,
      stumm: !this.darf, // nur ansehen: Der Server nimmt nichts an, also auch nichts versuchen
      offen: (b) => this.blatt(b)?.doc,
      melden: (s) => this.#zeigen({ leute: s.leute, zuschauer: s.zuschauer }),
      abgleichen: () => this.runde(),
    });
    const takt = () => (this.#uhr = setTimeout(() => this.runde().then(() => this.#zu || takt()), this.#o.takt ?? RUNDE));
    takt();
  }

  /** Geöffnetes Blatt oder undefined, wenn es nicht (mehr) freigegeben ist. */
  blatt = (id) => (this.stand.blaetter.some((b) => b.id === id) ? this.#docs.hole(this.#ort(id)) : undefined);
  blattSetzen = (id) => this.#live?.blattSetzen(id);
  zeiger = (z) => this.#live?.zeiger(z);

  /** Eine Runde Abgleich; nie zwei zugleich. Fehler landen in `stand`. */
  runde() {
    return (this.#schlange = this.#schlange.then(async () => {
      if (this.#zu) return;
      try {
        await this.#runde();
        if (this.stand.fehler) this.#zeigen({ fehler: "" });
      } catch (e) {
        if ([401, 404, 409, 410].includes(e.status)) this.schliessen("Dieser Link gilt nicht mehr.");
        else this.#zeigen({ fehler: e?.message ?? String(e) });
      }
    }));
  }

  async #runde() {
    const { netz } = this.#o;
    const r = await netz.oeffnen();
    if (r.recht !== this.stand.recht || r.bis !== this.stand.bis) this.#zeigen({ recht: r.recht, bis: r.bis });
    await this.#holen(r.staende);
    if (!this.darf || !r.staende.some((s) => !s.gast)) return; // ohne Stand vom Programm nichts hineinlegen
    const weg = this.#eigen > 0 && !r.staende.some((s) => s.eigen); // der Gastraum wurde geleert
    if (weg) this.#eigen = 0;
    if (!this.#offen && !weg && !this.#bilderOffen.size) return;
    let bilderNeu = 0, bildFehler = null;
    for (const [id, bytes] of this.#bilderOffen) {
      try {
        await netz.bildSenden(id, bytes);
      } catch (e) {
        // Kein Platz oder zu groß: Das Bild bleibt hier liegen, darf aber den Text nicht aufhalten.
        if (![413, 507].includes(e.status)) throw e;
        bildFehler = e.status === 507 ? "Ein Bild. Dafür ist auf dem Server gerade kein Platz mehr, alles andere ist gespeichert." : "Ein Bild. Es ist zu groß, alles andere ist gespeichert.";
        continue;
      }
      this.#bilderOffen.delete(id);
      bilderNeu++;
    }
    if (this.#offen || weg) await this.#standSenden();
    if (bilderNeu) this.#live?.neuBeimServer(); // Änderungen sind über die Leitung schon da, Bilder nicht
    this.#zeigen({ offen: this.#offen || this.#bilderOffen.size > 0 });
    if (bildFehler && !this.#offen) throw new Error(bildFehler);
  }

  async #standSenden() {
    this.#offen = false;
    try {
      const teile = [this.#stand.angaben], blaetter = [];
      for (const b of this.stand.blaetter) blaetter.push({ id: b.id, teil: teile.push(ausText(this.blatt(b.id).doc.inhalt())) - 1 });
      this.#eigen = await this.#o.netz.standSenden({ angaben: 0, blaetter, leute: null }, teile, this.#eigen);
    } catch (e) {
      this.#offen = true;
      if (e.status !== 412) throw e;
      // Ein zweiter Tab war schneller: dessen Stand in der nächsten Runde holen, dann noch einmal.
      this.#uhrSenden ??= setTimeout(() => ((this.#uhrSenden = null), this.runde()), SENDEN);
    }
  }

  async #holen(liste) {
    const bis = Math.max(0, ...liste.filter((s) => !(s.eigen && s.nr === this.#eigen)).map((s) => s.nr)), neue = [];
    while (this.#seit < bis) {
      const teil = await this.#o.netz.staende(this.#seit, this.#eigen);
      const weiter = Math.max(this.#seit, ...teil.map((s) => s.nr));
      if (weiter === this.#seit) break;
      this.#seit = weiter;
      for (const s of teil) {
        if (s.eigen) this.#eigen = s.nr;
        if (s.fehler) continue; // Ein kaputter Stand hält die übrigen nicht auf.
        try {
          neue.push({ nr: s.nr, gast: s.gast, ...standLesen(s.kopf, s.teile) });
        } catch {
          // wie oben
        }
      }
    }
    for (const s of neue) if (!s.gast && s.nr > (this.#stand?.nr ?? 0)) this.#stand = s;
    if (!neue.length || !this.#stand) return;
    const a = new ProjektAngaben();
    a.dazu(this.#stand.angaben);
    const blaetter = a.liste().filter((b) => GAST_ARTEN.includes(b.art));
    for (const b of blaetter) {
      const { doc } = this.#docs.hole(this.#ort(b.id), undefined, b.art);
      doc.nurLesen = !this.darf;
      for (const s of neue) {
        try {
          if (s.blaetter.has(b.id)) doc.dazu(s.blaetter.get(b.id));
        } catch {
          // unlesbares Blatt eines anderen: übergehen
        }
      }
    }
    // Nicht mehr freigegeben: auch aus diesem Tab entfernen.
    this.#docs.vergessen((ort) => !blaetter.some((b) => b.id === ort.blatt));
    this.#zeigen({ blaetter });
  }

  // ---- Bilder ----
  /** Adresse fürs <img>; ein fehlendes Bild wird beim nächsten Fragen neu versucht. */
  bildAdresse = (id) => {
    let p = this.#bilder.get(id);
    if (!p) {
      p = this.#o.netz.bildHolen(id).then((b) => URL.createObjectURL(new Blob([b])));
      p.catch(() => this.#bilder.delete(id));
      this.#bilder.set(id, p);
    }
    return p;
  };
  bildAblegen = async (blob) => {
    const id = zuHex(crypto.getRandomValues(new Uint8Array(8)));
    this.#bilderOffen.set(id, new Uint8Array(await blob.arrayBuffer()));
    this.#bilder.set(id, Promise.resolve(URL.createObjectURL(blob)));
    return id;
  };

  schliessen(grund = "") {
    if (this.#zu) return;
    this.#zu = true;
    clearTimeout(this.#uhr);
    clearTimeout(this.#uhrSenden);
    this.#live?.schliessen();
    this.#docs.vergessen();
    for (const p of this.#bilder.values()) p.then(URL.revokeObjectURL, () => {});
    this.#zeigen({ zu: grund || "geschlossen", blaetter: [], leute: [], zuschauer: 0 });
  }
}
