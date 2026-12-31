// Gäste ohne Programm (B9) – die Seite des Programms, ohne Fenster prüfbar.
//
// WAS: Zu einem geteilten Projekt gehört auf Wunsch ein GASTRAUM auf dem
// Team-Server: ein eigener Platz mit eigenem Schlüssel. Dieser Computer legt
// dort nur die angekreuzten Blätter samt Bildern ab und holt zurück, was die
// Gäste daran ändern. WARUM nicht einfach das Projekt freigeben: In dessen
// Paketen stecken immer alle Blätter und die Personen samt Abwesenheiten.
//
// Technisch ist der Gastraum für den Server ein weiteres verschlossenes
// Projekt; darum laufen Stände und Bilder über dieselben Befehle (ablage.rs).
//
// Gespeichert beim Projekt, alles STUFE 1 (teilen.js nimmt nichts davon mit):
//   projekt.gast { raum, schluessel, blaetter: [Kennung], links, seit, stand, zustand, leeren?, kopie? }
//     links    [{ id, name, recht, bis, link, code, gesperrt }]
//     zustand  "beginnt" | "laeuft" | "zu"  (zu = kein gültiger Link mehr)
//     leeren   true: Beim Server alles wegwerfen und neu hinlegen (ein Blatt wurde abgewählt)
//     kopie    true: Die Sicherheitskopie vor der ersten Änderung von Gästen ist angelegt
import { KERNE, ProjektAngaben, zusammenfuehren } from "./abgleich.js";
import { ausText, ohneGeloeschtes, zuText, kartenAnzahl } from "./blattinhalt.js";
import { NAME_MAX as PROJEKTNAME_MAX, nameBereinigen } from "./brainstorm.js";
import { bilderAbgleichen, laeuft, liveName, nurSchluessel, projektVon, staendeHolen, wort, zugangVon } from "./geteilt.js";
import { fingerabdruck, neuerLink } from "./gastlink.js";
import { neueId } from "./kennung.js";
import { NAME_MAX } from "./live.js";
import { standLesen, standPaket } from "./teilen.js";

/** Schalter für „Gäste ohne Programm“. Eingeschaltet seit 0.3.0, nach dem Einbruchtest. */
export const GAST_FREIGESCHALTET = true;
export const GAST_TAGE = 14;
export const LINKS_MAX = 20;
/** Zeitpläne folgen später: Darin stehen Rufnamen. */
export const GAST_ARTEN = ["tafel", "moodboard"];
export const RECHTE = [
  { wert: "bearbeiten", name: "Bearbeiten", text: "Karten anlegen, ändern und löschen" },
  { wert: "ansehen", name: "Nur ansehen", text: "alles sehen, nichts ändern" },
];

/** Gast-Angaben eines Projekts oder null. */
export const gastVon = (p) => (p?.gast?.raum && p.gast.schluessel ? p.gast : null);
export const gastOffen = (p) => laeuft(p) && ["beginnt", "laeuft"].includes(gastVon(p)?.zustand);
/** Angekreuzte Blätter, auch die gerade zurückgehaltenen. */
export const angekreuzt = (p) => p.blaetter.filter((b) => GAST_ARTEN.includes(b.art) && gastVon(p)?.blaetter.includes(b.id));

const geprueft = new WeakMap(); // Blatt -> Ergebnis; jede Änderung ergibt ein neues Blatt-Objekt
/**
 * Steht auf dem Blatt etwas, das diese Fassung nicht kennt (von jemandem mit
 * einer neueren)? Dann geht es nicht zu Gästen, bis Brainstorm hier aktualisiert
 * ist: Es könnten Aufgaben oder Abwesenheiten darin stehen.
 */
export function zurueckgehalten(b) {
  if (!geprueft.has(b)) {
    let ja = true;
    try {
      ja = !!b.inhalt && new KERNE[b.art](b.inhalt).fremdes();
    } catch {
      // unlesbar: auch nicht weitergeben
    }
    geprueft.set(b, ja);
  }
  return geprueft.get(b);
}
export const freigegeben = (p) => angekreuzt(p).filter((b) => !zurueckgehalten(b));
export const linkGueltig = (l, jetzt) => !l.gesperrt && l.bis > jetzt;

const setzen = (id, raum, felder) => (d) => ({
  ...d,
  projekte: d.projekte.map((p) => (p.id === id && (!raum || p.gast?.raum === raum) ? { ...p, gast: { ...p.gast, ...felder } } : p)),
});

/** Angaben für die stehende Leitung in den Gastraum (live.js). */
export function gastLiveAngaben(daten, id) {
  const p = projektVon(daten, id);
  if (!gastOffen(p)) throw new Error("Dieser Gastraum ist zu.");
  return { zugang: zugangVon(daten), schluessel: nurSchluessel(p.gast.schluessel), name: liveName(daten) };
}

const auswahlPruefen = (p, blaetter) => {
  const ids = p.blaetter.filter((b) => GAST_ARTEN.includes(b.art) && blaetter.includes(b.id)).map((b) => b.id);
  if (!ids.length) throw new Error("Kreuze zuerst mindestens ein Blatt an.");
  return ids;
};

/**
 * Neuer Link für einen Gast. Beim ersten entsteht der Gastraum.
 * @param {{projektId, name, recht, blaetter: string[], jetzt: () => string}} o  dazu lesen, aufruf, speichern wie in geteilt.js
 * @returns {Promise<object>} der Link-Eintrag samt Code
 */
export async function gastEinladen(o) {
  const { projektId, recht, lesen, aufruf, speichern } = o, name = nameBereinigen(o.name).slice(0, NAME_MAX);
  const p = projektVon(lesen(), projektId), zugang = zugangVon(lesen());
  if (!laeuft(p) || !zugang) throw new Error("Gäste einladen geht nur bei einem Projekt, das du teilst.");
  if (!name) throw new Error("Für wen ist der Link? Bitte trag einen Namen ein.");
  if (!RECHTE.some((r) => r.wert === recht)) throw new Error("Dieses Recht gibt es nicht.");
  const jetzt = o.jetzt();
  if ((gastOffen(p) ? p.gast.links : []).filter((l) => linkGueltig(l, jetzt)).length >= LINKS_MAX) throw new Error(`Mehr als ${LINKS_MAX} gültige Links gehen nicht. Sperre zuerst einen, der nicht mehr gebraucht wird.`);
  if (gastOffen(p)) await blaetterWaehlen(o);
  else {
    const blaetter = auswahlPruefen(p, o.blaetter);
    const gast = { raum: neueId(), schluessel: nurSchluessel(await aufruf("teilen_schluessel_neu")), blaetter, links: [], seit: 0, stand: "", zustand: "beginnt" };
    await speichern((d) => ({ ...d, projekte: d.projekte.map((x) => (x.id === projektId ? { ...x, gast } : x)) }));
  }
  const g = projektVon(lesen(), projektId).gast;
  if (g.zustand === "beginnt") await raumAnmelden(projektId, g, zugang, o);
  const { anker, code, beimServer } = await neuerLink(g.schluessel, name);
  const bis = new Date(Date.parse(jetzt) + GAST_TAGE * 864e5).toISOString();
  const seite = await aufruf("gast_link_setzen", { zugang, raum: g.raum, link: { ...beimServer, recht, bis } });
  const eintrag = { id: beimServer.id, name, recht, bis, link: `${seite}#${anker}`, code, gesperrt: false };
  await speichern((d) => setzen(projektId, g.raum, { links: [...(projektVon(d, projektId).gast?.links ?? []), eintrag] })(d));
  return eintrag;
}
async function raumAnmelden(id, g, zugang, { aufruf, speichern }) {
  await aufruf("gast_raum_setzen", { zugang, raum: g.raum, projekt: id, schluessel: nurSchluessel(g.schluessel) });
  await speichern(setzen(id, g.raum, { zustand: "laeuft" }));
}

/** Andere Blätter freigeben. Wird eins abgewählt, muss der Server alles wegwerfen: Auch die Stände der Gäste enthalten es. */
export async function blaetterWaehlen({ projektId, blaetter, lesen, speichern }) {
  const p = projektVon(lesen(), projektId);
  if (!gastOffen(p)) throw new Error("Zu diesem Projekt gibt es gerade keinen gültigen Link.");
  const ids = auswahlPruefen(p, blaetter);
  const weniger = p.gast.blaetter.some((b) => !ids.includes(b));
  await speichern(setzen(projektId, p.gast.raum, { blaetter: ids, ...(weniger ? { leeren: true } : {}) }));
}

/**
 * Link sofort sperren. War es der letzte, verschwindet damit der Gastraum. Darum
 * vorher eine gastRunde machen: Sie holt, was die Gäste zuletzt geändert haben.
 */
export async function linkSperren(o) {
  const { projektId, linkId, lesen, aufruf, speichern } = o;
  const zugang = zugangVon(lesen()), p = projektVon(lesen(), projektId);
  if (!zugang || !gastOffen(p)) return;
  const { raum } = p.gast;
  await aufruf("gast_link_sperren", { zugang, raum, linkId });
  await speichern((d) => setzen(projektId, raum, { links: (projektVon(d, projektId).gast?.links ?? []).map((l) => (l.id === linkId ? { ...l, gesperrt: true } : l)) })(d));
}

/** Gastraum löschen (auch bei „Teilen beenden“, VOR dem Löschen des Projekts dort). */
export async function gastBeenden({ projektId, lesen, aufruf, speichern }) {
  const g = gastVon(projektVon(lesen(), projektId)), zugang = zugangVon(lesen());
  if (!g || g.zustand === "zu") return;
  if (zugang) await aufruf("teilen_beenden", { zugang, projekt: g.raum });
  await speichern(setzen(projektId, g.raum, { zustand: "zu", links: g.links.map((l) => ({ ...l, gesperrt: true })) }));
}

/** Was die Gäste sehen: nur die angekreuzten Blätter, ohne Projektnamen, Personen und bereits Gelöschtes. */
export async function gastPaket(p) {
  const blaetter = freigegeben(p).map((b) => ({ id: b.id, art: b.art, name: b.name, inhalt: b.inhalt ? zuText(ohneGeloeschtes(b.inhalt)) : "" }));
  const a = new ProjektAngaben();
  a.ausProjekt({ name: "", blaetter });
  const { kopf, teile } = standPaket({ blaetter }, a.inhalt());
  return { kopf: JSON.stringify(kopf), teile: teile.map(zuText), stand: await fingerabdruck(JSON.stringify(blaetter)) };
}

/** Mehr Karten auf einem Blatt nehmen wir von Gästen nicht an; sonst würde es unbenutzbar langsam. */
export const GAST_KARTEN_MAX = 10_000;

/**
 * Vor der ersten Änderung von außen: eine Kopie ins Archiv, damit nichts verloren
 * gehen kann. Gibt es sie schon, bleibt alles gleich. Auch vor der ersten
 * Änderung über Live rufen: Die steht sonst schon mit in der Kopie.
 */
export function mitKopie(d, id) {
  const q = projektVon(d, id);
  if (!gastOffen(q) || q.gast.kopie) return d;
  const { teilen: _t, gast: _g, ...kopie } = q;
  const projekte = d.projekte.map((x) => (x === q ? { ...q, gast: { ...q.gast, kopie: true } } : x));
  projekte.push({ ...kopie, id: neueId(), name: nameBereinigen(`${q.name.slice(0, PROJEKTNAME_MAX - 22)} (Stand vor den Gästen)`), archiviert: true });
  return { ...d, projekte };
}

async function holen(p, zugang, eintrag, { lesen, aufruf, speichern, einspielen, gesehen, jetzt }) {
  const g = p.gast, fehler = [], gute = [];
  if (!eintrag.staende.some((s) => !s.eigen && s.nr > g.seit)) return fehler;
  const erlaubt = new Set(angekreuzt(p).map((b) => b.id)), leer = ausText(new ProjektAngaben().inhalt());
  let seit = g.seit;
  for (const s of await staendeHolen(eintrag, g.raum, nurSchluessel(g.schluessel), zugang, aufruf, g.seit)) {
    seit = Math.max(seit, s.nr);
    try {
      if (s.fehler) throw new Error(s.fehler);
      const { blaetter } = standLesen(JSON.parse(s.kopf), s.teile.map(ausText));
      // Nur Inhalte angekreuzter Blätter, auch gerade zurückgehaltener: Sonst ginge verloren, was Gäste dort noch geändert haben. Namen, neue Blätter oder Personen von Gästen gelten nicht.
      const f = { angaben: leer, blaetter: new Map([...blaetter].filter(([id]) => erlaubt.has(id))), leute: null };
      const probe = zusammenfuehren(p, p.teilen.angaben, [f], jetzt()).projekt;
      if (probe.blaetter.some((b) => f.blaetter.has(b.id) && b.inhalt && kartenAnzahl(b.inhalt) > GAST_KARTEN_MAX)) throw new Error("Zu viele Karten auf einem Blatt.");
      gute.push(f);
    } catch (e) {
      const marke = `${g.raum}:${s.nr}`;
      if (!gesehen.has(marke)) fehler.push(`Von einem Gast kam etwas Unlesbares: ${wort(e)}`);
      gesehen.add(marke);
    }
  }
  const neues = gute.length && zusammenfuehren(p, p.teilen.angaben, gute, jetzt()).geaendert;
  await speichern((alt) => {
    if (!gastOffen(projektVon(alt, p.id)) || projektVon(alt, p.id).gast.raum !== g.raum) return alt;
    const d = neues ? mitKopie(alt, p.id) : alt, q = projektVon(d, p.id);
    const r = neues ? zusammenfuehren(q, q.teilen.angaben, gute, jetzt()).projekt : q;
    const projekte = d.projekte.map((x) => (x === q ? { ...r, gast: { ...q.gast, seit } } : x));
    return { ...d, projekte };
  });
  if (neues) einspielen(p.id, gute); // offene Blätter; doppelt schadet nicht
  return fehler;
}

/**
 * Eine Runde für alle Projekte mit Gastraum, nach der Runde aus geteilt.js.
 * @returns {Promise<{fehler: {projekt: string, text: string}[], neueBilder: string[]}>}
 */
export async function gastRunde(o) {
  const { lesen, aufruf, speichern, bilderStand } = o, erg = { fehler: [], neueBilder: [] };
  const zugang = zugangVon(lesen());
  const mit = lesen().projekte.filter((p) => gastVon(p) && p.gast.zustand !== "zu").map((p) => p.id);
  if (!zugang || !mit.length) return erg;
  const liste = JSON.parse(await aufruf("teilen_liste", { zugang })).projekte;
  for (const id of mit) {
    try {
      let p = projektVon(lesen(), id);
      const g = p.gast, eintrag = liste.find((e) => e.projekt === g.raum);
      if (!laeuft(p)) {
        await gastBeenden({ ...o, projektId: id });
        continue;
      }
      if (g.zustand === "beginnt") await raumAnmelden(id, g, zugang, o);
      else if (!eintrag) {
        // Beim Server ist kein gültiger Link mehr übrig.
        await speichern(setzen(id, g.raum, { zustand: "zu" }));
        continue;
      }
      if (eintrag) for (const text of await holen(p, zugang, eintrag, o)) erg.fehler.push({ projekt: id, text });
      p = projektVon(lesen(), id);
      if (p.gast.links.length && !p.gast.links.some((l) => linkGueltig(l, o.jetzt()))) {
        await gastBeenden({ ...o, projektId: id });
        continue;
      }
      if (p.gast.leeren) {
        await aufruf("gast_leeren", { zugang, raum: g.raum });
        for (const k of [...bilderStand.keys()]) if (k.startsWith(`${g.schluessel.id}/`)) bilderStand.delete(k);
        await speichern(setzen(id, g.raum, { leeren: false, stand: "" }));
      }
      const b = await bilderAbgleichen({ id: g.raum, schluessel: nurSchluessel(g.schluessel), bilder: freigegeben(p).flatMap((x) => x.bilder ?? []) }, zugang, o);
      erg.neueBilder.push(...b.neu);
      if (b.fehler) erg.fehler.push({ projekt: id, text: b.fehler });
      const paket = await gastPaket(p);
      if (paket.stand === projektVon(lesen(), id).gast.stand) continue;
      await aufruf("teilen_stand_senden", { zugang, projekt: g.raum, schluessel: nurSchluessel(g.schluessel), kopf: paket.kopf, teile: paket.teile });
      await speichern(setzen(id, g.raum, { stand: paket.stand }));
    } catch (e) {
      if (wort(e) !== "nicht_geteilt") erg.fehler.push({ projekt: id, text: wort(e) }); // sonst klärt es die nächste Runde
    }
  }
  return erg;
}
