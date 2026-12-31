// Geöffnete Blätter (Tafeln, Moodboards, Zeitpläne) dieser Sitzung und ihr Speichern –
// ohne Fenster prüfbar.
//
// WARUM ein eigener Ort dafür: Ein Blatt speichert von selbst, kurz nach jeder
// Änderung. Wechselt man schnell das Blatt und zurück, darf nie ein älterer
// gespeicherter Stand wieder auftauchen. Darum bleibt ein einmal geöffnetes
// Blatt bis zum Sperren hier liegen, samt Rückgängig-Schritten und Ausschnitt.
import { LEUTE } from "./brainstorm.js";
import { Leute } from "./leute.js";
import { Moodboard } from "./moodboard.js";
import { Tafel } from "./tafel.js";
import { Zeitplan } from "./zeitplan.js";

const KERNE = { tafel: Tafel, moodboard: Moodboard, zeitplan: Zeitplan, leute: Leute };

// Organisation UND Blatt: Eine eingelesene Sicherung hat dieselben Blatt-Kennungen
// wie das Original. Ohne die Organisation teilten sich beide eine Tafel. Das
// Projekt gehört dazu, weil „Personen und Räume“ überall dieselbe Kennung hat.
const schluessel = (ort) => `${ort.org}/${ort.projekt}/${ort.blatt}`;

export class OffeneTafeln {
  #liste = new Map(); // schluessel(ort) -> Eintrag
  #speichern;
  #melden;
  #verzug;
  /** (ort, bytes) => void: bekommt jede eigene Änderung sofort (gleichzeitig arbeiten, live.js) */
  eigene = null;

  /**
   * @param {(ort, stand) => Promise} speichern  ort = {org, projekt, blatt}
   * @param {(fehler: string) => void} melden    "" = alles wieder gut
   */
  constructor(speichern, melden, verzug = 600) {
    this.#speichern = speichern;
    this.#melden = melden;
    this.#verzug = verzug;
  }

  /** Blatt öffnen oder das schon offene zurückgeben. Wirft bei kaputten Daten (dann wird auch nie etwas überschrieben). */
  hole(ort, inhalt, art = "tafel") {
    const da = this.#liste.get(schluessel(ort));
    if (da) return da;
    const e = { ort, doc: new KERNE[art](inhalt), sicht: null, farbe: 0, offen: false, uhr: null, laeuft: null };
    e.doc.beobachten(() => {
      e.offen = true;
      clearTimeout(e.uhr);
      e.uhr = setTimeout(() => this.#sichern(e).catch(() => {}), this.#verzug);
    });
    e.doc.beiEigener((bytes) => this.eigene?.(ort, bytes));
    this.#liste.set(schluessel(ort), e);
    return e;
  }

  /** Inhalt eines Blatts, falls es gerade offen ist. */
  offen = (ort) => this.#liste.get(schluessel(ort))?.doc;

  #sichern(e) {
    clearTimeout(e.uhr);
    // Nacheinander: Läuft schon eins, danach noch einmal nachsehen.
    e.laeuft = (e.laeuft ?? Promise.resolve()).catch(() => {}).then(async () => {
      if (!e.offen || this.#liste.get(schluessel(e.ort)) !== e) return;
      e.offen = false;
      try {
        await this.#speichern(e.ort, { inhalt: e.doc.inhalt(), vorschau: e.doc.vorschau(), bilder: e.doc.bilder() });
      } catch (f) {
        if (this.#liste.get(schluessel(e.ort)) !== e) return; // inzwischen gelöscht
        e.offen = true;
        this.#melden(f?.message ?? String(f));
        throw f;
      }
      if (!this.ungespeichert()) this.#melden("");
    });
    return e.laeuft;
  }

  ungespeichert = () => [...this.#liste.values()].some((e) => e.offen);

  /** Alles sofort speichern (vor Sperren, Schließen, Passwort ändern). Wirft, wenn es nicht klappt. */
  async alleSichern() {
    for (const e of this.#liste.values()) {
      await this.#sichern(e);
      if (e.offen) await this.#sichern(e); // inzwischen weitergeschrieben
    }
  }

  /**
   * Neues der anderen in die offenen Blätter eines geteilten Projekts bringen.
   * WARUM hier und nicht nur im Tresor: Ein offenes Blatt speichert immer
   * seinen ganzen Stand und schriebe das Neue sonst gleich wieder weg.
   * @param {{blaetter: Map<string, Uint8Array>, leute: Uint8Array | null}[]} fremde  aus standLesen (teilen.js)
   */
  einspielen(org, projekt, fremde) {
    for (const { ort, doc } of this.#liste.values()) {
      if (ort.org !== org || ort.projekt !== projekt) continue;
      for (const f of fremde) {
        const neu = ort.blatt === LEUTE ? f.leute : f.blaetter.get(ort.blatt);
        if (neu) doc.dazu(neu);
      }
    }
  }

  /** Vergessen, ohne zu speichern (Blatt, Projekt oder Organisation gelöscht; nach dem Sperren alles). */
  vergessen(passt = () => true) {
    for (const [id, e] of this.#liste) {
      if (!passt(e.ort)) continue;
      clearTimeout(e.uhr);
      this.#liste.delete(id);
    }
  }
}
