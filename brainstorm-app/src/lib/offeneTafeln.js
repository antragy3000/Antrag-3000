// Geöffnete Tafeln dieser Sitzung und ihr Speichern – ohne Fenster prüfbar.
//
// WARUM ein eigener Ort dafür: Die Tafel speichert von selbst, kurz nach jeder
// Änderung. Wechselt man schnell das Blatt und zurück, darf nie ein älterer
// gespeicherter Stand wieder auftauchen. Darum bleibt eine einmal geöffnete
// Tafel bis zum Sperren hier liegen, samt Rückgängig-Schritten und Ausschnitt.
import { Tafel, vorschau } from "./tafel.js";

// Organisation UND Blatt: Eine eingelesene Sicherung hat dieselben Blatt-Kennungen
// wie das Original. Ohne die Organisation teilten sich beide eine Tafel.
const schluessel = (ort) => `${ort.org}/${ort.blatt}`;

export class OffeneTafeln {
  #liste = new Map(); // schluessel(ort) -> Eintrag
  #speichern;
  #melden;
  #verzug;

  /**
   * @param {(ort, stand) => Promise} speichern  ort = {org, projekt, blatt}
   * @param {(fehler: string) => void} melden    "" = alles wieder gut
   */
  constructor(speichern, melden, verzug = 600) {
    this.#speichern = speichern;
    this.#melden = melden;
    this.#verzug = verzug;
  }

  /** Tafel öffnen oder die schon offene zurückgeben. Wirft bei kaputten Daten (dann wird auch nie etwas überschrieben). */
  hole(ort, inhalt) {
    const da = this.#liste.get(schluessel(ort));
    if (da) return da;
    const e = { ort, tafel: new Tafel(inhalt), sicht: null, farbe: 0, offen: false, uhr: null, laeuft: null };
    e.tafel.beobachten(() => {
      e.offen = true;
      clearTimeout(e.uhr);
      e.uhr = setTimeout(() => this.#sichern(e).catch(() => {}), this.#verzug);
    });
    this.#liste.set(schluessel(ort), e);
    return e;
  }

  #sichern(e) {
    clearTimeout(e.uhr);
    // Nacheinander: Läuft schon eins, danach noch einmal nachsehen.
    e.laeuft = (e.laeuft ?? Promise.resolve()).catch(() => {}).then(async () => {
      if (!e.offen || this.#liste.get(schluessel(e.ort)) !== e) return;
      e.offen = false;
      try {
        await this.#speichern(e.ort, { inhalt: e.tafel.inhalt(), vorschau: vorschau(e.tafel.karten()), bilder: e.tafel.bilder() });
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

  /** Vergessen, ohne zu speichern (Blatt, Projekt oder Organisation gelöscht; nach dem Sperren alles). */
  vergessen(passt = () => true) {
    for (const [id, e] of this.#liste) {
      if (!passt(e.ort)) continue;
      clearTimeout(e.uhr);
      this.#liste.delete(id);
    }
  }
}
