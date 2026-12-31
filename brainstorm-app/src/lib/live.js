// Gleichzeitig arbeiten (Schritt L2) – der Ablauf ohne Fenster, mit `npm test`
// prüfbar. Die Leitung selbst, das Verschließen und Senden macht leitung.rs.
//
// WAS über die Leitung geht, alles verschlossen mit dem Projekt-Schlüssel:
//   hier       wer ich bin (Name) und welches Blatt ich offen habe
//   aenderung  was ich gerade geändert habe (Yjs), sofort an alle
//   frage      „was fehlt mir auf diesem Blatt?“ an eine Person; Antwort = aenderung
//   zeiger     Mauszeiger auf der Tafel oder gewählte Karte im Moodboard; beim
//              Ziehen dazu `zug`: wohin die Karten gerade gezogen werden. Nur zum
//              Zeigen, gespeichert wird erst beim Loslassen (als aenderung)
//   neu        „es liegt etwas Neues beim Server“ (neues Blatt, neues Bild)
//
// WARUM das nichts kaputt machen kann: Gespeichert und abgeglichen wird weiter
// über die Stände (geteilt.js, alle 10 Sekunden). Geht hier eine Nachricht
// verloren, kommt sie damit nach. Yjs verträgt doppelt und durcheinander.
import * as Y from "yjs";
import { ausText, textSauber, zuText } from "./blattinhalt.js";

/**
 * Schalter nur für das gleichzeitige Arbeiten. Aus heißt: keine Leitung, auch nicht
 * für Gäste. Teilen und Gast-Link gehen dann weiter, nur kommt alles erst mit dem
 * nächsten Abgleich an (alle 10 Sekunden). Eingeschaltet seit 0.3.0, nach dem Einbruchtest.
 */
export const LIVE_FREIGESCHALTET = true;
export const NAME_MAX = 40;
/** Farben für Zeiger und Namen; weiße Schrift darauf hat überall mindestens 4,5 : 1. */
export const LEUTE_FARBEN = ["#5b3cc4", "#216e4e", "#b8420f", "#123a5e", "#8a2a5b", "#6b5200"];
/** Abstand zwischen zwei Nachrichten. Was in der Zeit dazukommt, wird zusammengefasst. (Der Server erlaubt 30 je Sekunde.) */
const ABSTAND = 60;
/** Größeres geht nicht über die Leitung (Grenze 256 KB), sondern mit dem nächsten Stand. */
const TEIL_MAX = 180 * 1024;
const ZEIGER_WEG = 30_000; // so lange ohne Bewegung, dann verschwindet er
/** Höchstens so oft: dieselbe Frage einer Person beantworten; wegen „neu“ abgleichen. Sonst könnte jemand den Computer damit lahmlegen. */
const ANTWORT_ABSTAND = 5000, NEU_ABSTAND = 2000;
/** Wer sich so lange nach dem Verbinden nicht vorstellt, zählt als „sieht zu“: Mitlesen soll niemand heimlich können. */
const STUMM_NACH = 5000;
/** Ein Zug (gezogene Karten) gilt nur so lange ohne neue Nachricht. Wer die Maus stillhält, meldet ihn darum immer wieder. */
const ZUG_WEG = 3000, ZUG_WIEDER = 1000;
/** So viele Karten wandern höchstens live mit. Mehr kommen wie bisher erst beim Loslassen. */
export const ZUG_KARTEN_MAX = 200;
const ORT_MAX = 1e7, GROESSE_MAX = 1e5;
const NOCHMAL = [1000, 2000, 5000, 10_000, 30_000];

/** Kurzer Text neben den Namen, oder "". Ohne Namen: Wer nur ansieht, kann seinen nicht schicken. */
export const zuschauerText = (n) => (!n ? "" : n === 1 ? "jemand sieht zu" : `${n} sehen zu`);

const kennungOk = (id) => typeof id === "string" && /^[a-z0-9]{1,64}$/.test(id);

const zahlOk = (n, von, bis) => Number.isFinite(n) && n >= von && n <= bis;

/**
 * Was jemand auf der Tafel gerade zieht, streng geprüft (kommt von außen):
 *   {ids, x, y}  diese Karten; die erste liegt gerade bei x, y, die übrigen wandern mit
 *   {id, b, h}   diese Karte ist gerade so groß
 * WARUM ein Ziel und kein Versatz: Kommt die gespeicherte Änderung an, bevor
 * der Zug endet, liegt die Karte schon am Ziel und springt nicht noch einmal.
 */
function zugLesen(z) {
  if (Array.isArray(z?.ids)) {
    if (!z.ids.length || z.ids.length > ZUG_KARTEN_MAX || !z.ids.every(kennungOk)) return null;
    return zahlOk(z.x, -ORT_MAX, ORT_MAX) && zahlOk(z.y, -ORT_MAX, ORT_MAX) ? { ids: [...new Set(z.ids)], x: z.x, y: z.y } : null;
  }
  return kennungOk(z?.id) && zahlOk(z.b, 1, GROESSE_MAX) && zahlOk(z.h, 1, GROESSE_MAX) ? { id: z.id, b: z.b, h: z.h } : null;
}

/** Zeiger prüfen: {x, y, zug?} auf der Tafel, {karte, zug?} im Moodboard, sonst null. */
function zeigerLesen(z) {
  if (Number.isFinite(z?.x) && Number.isFinite(z?.y)) {
    const zug = zugLesen(z.zug);
    return { x: z.x, y: z.y, ...(zug && { zug }) };
  }
  if (!kennungOk(z?.karte)) return null;
  const zug = kennungOk(z.zug?.an) && ["davor", "danach"].includes(z.zug.seite) ? { an: z.zug.an, seite: z.zug.seite } : null;
  return { karte: z.karte, ...(zug && { zug }) };
}

/**
 * Merkt sich je Projekt, ob seit dem letzten Abgleich nur Fremdes über die
 * Leitung kam. WARUM: Dann muss nicht jeder, der es mitbekommen hat, es auch
 * noch zum Server schicken. Das macht der Computer, an dem es entstand. Bleibt
 * das aus (er ging gleich danach offline), senden wir es nach kurzem Warten doch.
 */
export class LiveHerkunft {
  static WARTEN = 30_000; // so lange nach dem letzten Lebenszeichen
  static HOECHSTENS = 120_000;
  #fremd = new Map(); // Projekt -> {seit, zuletzt}
  #eigen = new Set();
  #uhr;
  constructor(uhr = Date.now) {
    this.#uhr = uhr;
  }
  fremd(id) {
    if (!this.#fremd.has(id)) this.#fremd.set(id, { seit: this.#uhr(), zuletzt: this.#uhr() });
  }
  /** Hier entstanden, oder von einem Gast: Gäste haben kein Programm, das für sie sendet. */
  eigen(id) {
    this.#eigen.add(id);
  }
  /** Beim Server kam gerade etwas von den anderen an: Sie sind noch da und senden. */
  lebt(id) {
    const f = this.#fremd.get(id);
    if (f) f.zuletzt = this.#uhr();
  }
  warten(id) {
    const f = this.#fremd.get(id), jetzt = this.#uhr();
    return !!f && !this.#eigen.has(id) && jetzt - f.zuletzt < LiveHerkunft.WARTEN && jetzt - f.seit < LiveHerkunft.HOECHSTENS;
  }
  fertig(id) {
    this.#fremd.delete(id);
    this.#eigen.delete(id);
  }
}

export class Live {
  #o;
  #blatt = null;
  #nr = null; // Nummer der Leitung in leitung.rs
  #leitung = null; // unsere Nummer beim Server; null = nicht verbunden
  #lauf = 0; // zählt Verbindungen, damit Nachzügler einer alten nichts anrichten
  #versuch = 0;
  #zu = false;
  #leute = new Map(); // Nummer -> {name, blatt, zeiger, zeit, seit, zuschauer}
  #gefragt = new Set(); // "Nummer/Blatt"
  #beantwortet = new Map(); // "Nummer/Blatt" -> Zeit
  #neuUhr = false; // ein Abgleich wegen „neu“ ist schon vorgemerkt
  #neuZeit = 0;
  #uhren = new Set();
  // Was noch hinaus muss
  #hier = false;
  #neu = false;
  #zeiger; // undefined = nichts zu senden
  #zug = null; // unser letzter Zeiger, solange wir ziehen: {z, zeit}
  #zugUhr = false;
  #zugWegUhr = false;
  #aenderungen = new Map(); // Blatt -> [Yjs-Änderung]
  #post = []; // Fragen und Antworten: {kopf, teile}
  #sendet = false;

  /**
   * @param {object} o
   * @param {(cmd: string, args?: object) => Promise<any>} o.aufruf  invoke
   * @param {(fn: (e: object) => void) => object} o.kanal  neuer Kanal von Rust hierher
   * @param {() => {zugang: object, schluessel: object, name: string}} o.angaben  wie sie JETZT gelten
   * @param {string} o.projekt
   * @param {(blatt: string) => object | undefined} o.offen  geöffnetes Blatt (blattinhalt.js)
   * @param {(stand: {verbunden: boolean, leute: object[], zuschauer: number}) => void} o.melden  zuschauer: so viele sehen nur zu (ohne Namen)
   * @param {boolean} [o.stumm]  nur zuhören (Gäste, die nur ansehen dürfen)
   * @param {() => void} o.abgleichen  gleich eine Runde Abgleich machen
   */
  constructor(o) {
    this.#o = o;
    this.#spaeter(() => this.#alteZeigerWeg(), 5000);
    this.#verbinden();
  }

  #spaeter(fn, ms) {
    const uhr = setTimeout(() => (this.#uhren.delete(uhr), this.#zu || fn()), ms);
    this.#uhren.add(uhr);
  }

  async #verbinden() {
    const lauf = ++this.#lauf;
    this.#getrennt();
    try {
      const { zugang, schluessel } = this.#o.angaben();
      const kanal = this.#o.kanal((e) => lauf === this.#lauf && !this.#zu && this.#ereignis(e));
      const nr = await this.#o.aufruf("live_verbinden", { zugang, projekt: this.#o.projekt, schluessel, kanal });
      if (lauf !== this.#lauf || this.#zu) return void this.#o.aufruf("live_trennen", { nr }).catch(() => {});
      this.#nr = nr;
      this.#pumpen();
    } catch {
      if (lauf === this.#lauf && !this.#zu) this.#nochmal();
    }
  }

  #getrennt() {
    this.#leitung = this.#nr = null;
    this.#leute.clear();
    this.#gefragt.clear();
    this.#beantwortet.clear();
    this.#aenderungen.clear(); // steht alles auch im nächsten Stand
    this.#post = [];
    this.#zeiger = undefined;
    this.#zug = null;
    this.#zeigen();
  }

  #nochmal() {
    this.#lauf++;
    this.#getrennt();
    // Etwas Zufall, damit nach einem Neustart des Servers nicht alle zugleich kommen.
    this.#spaeter(() => this.#verbinden(), NOCHMAL[Math.min(this.#versuch++, NOCHMAL.length - 1)] * (0.8 + Math.random() * 0.4));
  }

  #zeigen() {
    const leute = [...this.#leute].filter(([, p]) => p.name).map(([nr, p]) => ({ nr, name: p.name, blatt: p.blatt, zeiger: p.zeiger, farbe: LEUTE_FARBEN[nr % LEUTE_FARBEN.length] }));
    this.#o.melden({ verbunden: this.#leitung !== null, leute, zuschauer: this.#zuschauer() });
  }

  #neuePerson = (zuschauer) => ({ name: "", blatt: null, zeiger: null, zeit: 0, seit: Date.now(), zuschauer });
  #zuschauer = () => [...this.#leute.values()].filter((p) => p.zuschauer || (!p.name && Date.now() - p.seit >= STUMM_NACH)).length;

  #alteZeigerWeg() {
    const alt = [...this.#leute.values()].filter((p) => p.zeiger?.x !== undefined && Date.now() - p.zeit > ZEIGER_WEG);
    for (const p of alt) p.zeiger = null;
    if (alt.length) this.#zeigen();
    this.#spaeter(() => this.#alteZeigerWeg(), 5000);
  }

  /** Bricht die Verbindung mitten im Ziehen ab, geht die Karte zurück an ihren gespeicherten Platz. */
  #alteZuegeWeg() {
    this.#zugWegUhr = false;
    let weg = false, bleibt = false;
    for (const p of this.#leute.values()) {
      if (!p.zeiger?.zug) continue;
      if (Date.now() - p.zeit < ZUG_WEG) {
        bleibt = true;
        continue;
      }
      const { zug: _zug, ...ohne } = p.zeiger;
      p.zeiger = ohne;
      weg = true;
    }
    if (weg) this.#zeigen();
    if (bleibt) this.#zuegePruefen();
  }
  #zuegePruefen() {
    if (this.#zugWegUhr) return;
    this.#zugWegUhr = true;
    this.#spaeter(() => this.#alteZuegeWeg(), ZUG_WEG / 6);
  }

  #ereignis(e) {
    if (e.art === "zu") return this.#nochmal();
    if (e.art === "hallo") {
      this.#leitung = e.leitung;
      this.#versuch = 0;
      for (const nr of e.andere) this.#leute.set(nr, this.#neuePerson(!!e.zuschauer?.includes(nr)));
      this.#spaeter(() => this.#zeigen(), STUMM_NACH);
      this.#hier = true;
      this.#zeigen();
    } else if (e.art === "da") {
      this.#leute.set(e.leitung, this.#neuePerson(e.zuschauer === true));
      if (e.zuschauer === true) this.#zeigen();
      else this.#spaeter(() => this.#zeigen(), STUMM_NACH);
      this.#hier = true; // damit die neue Person uns kennt
    } else if (e.art === "weg") {
      this.#leute.delete(e.leitung);
      this.#zeigen();
    } else if (e.art === "nachricht") {
      try {
        this.#nachricht(e.von, JSON.parse(e.kopf), e.teile);
      } catch {
        // Unlesbar: übergehen, der nächste Stand bringt es.
      }
    }
    this.#pumpen();
  }

  #nachricht(von, k, teile) {
    const p = this.#leute.get(von);
    if (!p) return;
    if (k.was === "hier") {
      p.name = textSauber(k.name, NAME_MAX).trim() || "Jemand";
      const blatt = kennungOk(k.blatt) ? k.blatt : null;
      if (blatt !== p.blatt) p.zeiger = null;
      p.blatt = blatt;
      this.#fragen(von);
      this.#zeigen();
    } else if (k.was === "zeiger") {
      if (p.zuschauer) return; // darf nur ansehen; der Server nimmt es auch nicht an
      p.zeiger = k.blatt === p.blatt ? zeigerLesen(k) : null;
      p.zeit = Date.now();
      if (p.zeiger?.zug) this.#zuegePruefen();
      this.#zeigen();
    } else if (k.was === "aenderung" && kennungOk(k.blatt) && teile.length === 1) {
      this.#o.offen(k.blatt)?.dazu(ausText(teile[0]));
    } else if (k.was === "frage" && k.an === this.#leitung && kennungOk(k.blatt) && teile.length === 1) {
      const doc = this.#o.offen(k.blatt), marke = `${von}/${k.blatt}`;
      if (!doc || Date.now() - (this.#beantwortet.get(marke) ?? 0) < ANTWORT_ABSTAND) return;
      this.#beantwortet.set(marke, Date.now());
      const fehlt = doc.seit(ausText(teile[0]));
      if (fehlt && fehlt.length > 2 && fehlt.length <= TEIL_MAX) this.#post.push({ kopf: { was: "aenderung", blatt: k.blatt }, teile: [fehlt] }); // 2 Bytes = nichts Neues
    } else if (k.was === "neu") {
      this.#abgleichenBald();
    }
  }

  /** Beim ersten Mal sofort, danach höchstens alle zwei Sekunden; das letzte „neu“ geht nie verloren. */
  #abgleichenBald() {
    if (this.#neuUhr) return;
    const los = () => ((this.#neuUhr = false), (this.#neuZeit = Date.now()), this.#o.abgleichen());
    const warten = this.#neuZeit + NEU_ABSTAND - Date.now();
    if (warten <= 0) return los();
    this.#neuUhr = true;
    this.#spaeter(los, warten);
  }

  /** Hat die Person dasselbe Blatt offen, fragen, was uns fehlt. Sie fragt umgekehrt genauso. */
  #fragen(nr) {
    const blatt = this.#blatt, marke = `${nr}/${blatt}`;
    const doc = blatt && this.#leute.get(nr)?.blatt === blatt && !this.#gefragt.has(marke) && this.#o.offen(blatt);
    if (!doc) return;
    this.#gefragt.add(marke);
    this.#post.push({ kopf: { was: "frage", an: nr, blatt }, teile: [doc.zustand()] });
  }

  // ---- Von hier ----
  /** Welches Blatt gerade offen ist. */
  blattSetzen(blatt) {
    if (blatt === this.#blatt) return;
    this.#blatt = blatt;
    this.#zeiger = undefined;
    this.#zug = null;
    this.#hier = true;
    for (const nr of this.#leute.keys()) this.#fragen(nr);
    this.#pumpen();
  }
  /** Eigener Name hat sich geändert. */
  nameNeu() {
    this.#hier = true;
    this.#pumpen();
  }
  /** Eigene Änderung an einem Blatt (offeneTafeln.js). */
  geaendert(blatt, bytes) {
    if (!this.#leute.size) return;
    this.#aenderungen.set(blatt, [...(this.#aenderungen.get(blatt) ?? []), bytes]);
    this.#pumpen();
  }
  /** Mauszeiger {x, y}, gewählte Karte {karte} oder null; beim Ziehen mit `zug`, siehe zugLesen. */
  zeiger(z) {
    this.#zug = z?.zug ? { z, zeit: Date.now() } : null;
    if (this.#zug) this.#zugHalten();
    if (![...this.#leute.values()].some((p) => p.blatt === this.#blatt)) return;
    this.#zeiger = z;
    this.#pumpen();
  }
  /** Solange gezogen wird, immer wieder melden, auch wenn die Maus stillhält. */
  #zugHalten() {
    if (this.#zugUhr) return;
    this.#zugUhr = true;
    this.#spaeter(() => {
      this.#zugUhr = false;
      if (!this.#zug) return;
      if (Date.now() - this.#zug.zeit >= ZUG_WIEDER / 2) this.zeiger(this.#zug.z);
      else this.#zugHalten();
    }, ZUG_WIEDER);
  }
  /** Beim Server liegt etwas, das die anderen gleich holen sollen. */
  neuBeimServer() {
    this.#neu = true;
    this.#pumpen();
  }

  #naechste() {
    if (this.#hier) {
      this.#hier = false;
      return { kopf: { was: "hier", name: this.#o.angaben().name, blatt: this.#blatt }, teile: [] };
    }
    if (this.#post.length) return this.#post.shift();
    for (const [blatt, liste] of this.#aenderungen) {
      this.#aenderungen.delete(blatt);
      const alles = liste.length === 1 ? liste[0] : Y.mergeUpdates(liste);
      if (alles.length <= TEIL_MAX) return { kopf: { was: "aenderung", blatt }, teile: [alles] };
      this.#neu = true; // zu groß: gleich als Stand abgleichen
      this.#o.abgleichen();
    }
    if (this.#neu) {
      this.#neu = false;
      return { kopf: { was: "neu" }, teile: [] };
    }
    if (this.#zeiger !== undefined) {
      const z = this.#zeiger;
      this.#zeiger = undefined;
      return { kopf: { was: "zeiger", blatt: this.#blatt, ...z }, teile: [] };
    }
    return null;
  }

  /** Immer nur eine Nachricht unterwegs: So bleibt die Reihenfolge, und bei langsamem Netz staut sich nichts. */
  async #pumpen() {
    if (this.#sendet) return;
    this.#sendet = true;
    try {
      while (!this.#zu && this.#leitung !== null && this.#nr !== null) {
        // Allein im Projekt: Es gibt niemanden, der etwas wissen will.
        if (!this.#leute.size || this.#o.stumm) {
          this.#hier = this.#neu = false;
          this.#post = [];
          this.#aenderungen.clear();
          this.#zeiger = undefined;
          break;
        }
        const n = this.#naechste();
        if (!n) break;
        const lauf = this.#lauf;
        try {
          await this.#o.aufruf("live_senden", { nr: this.#nr, leitung: this.#leitung, kopf: JSON.stringify(n.kopf), teile: n.teile.map(zuText) });
        } catch {
          // Leitung weg oder Server überlastet: neu verbinden, danach fragen alle nach.
          if (lauf === this.#lauf && !this.#zu) this.#nochmal();
          break;
        }
        await new Promise((r) => setTimeout(r, ABSTAND));
      }
    } finally {
      this.#sendet = false;
    }
  }

  schliessen() {
    if (this.#zu) return;
    this.#zu = true;
    this.#uhren.forEach(clearTimeout);
    if (this.#nr !== null) this.#o.aufruf("live_trennen", { nr: this.#nr }).catch(() => {});
  }
}
