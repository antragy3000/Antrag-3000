// Schlüssel fürs Teilen an Brainstorm 3000 („Teilen ohne Einladung“) – der
// Ablauf ohne Fenster, mit `npm test` prüfbar.
//
// WAS: Sind Dispo und Brainstorm auf DIESEM Computer im selben Team, rechnet
// Dispo aus dem Team-Schlüssel einen eigenen Schlüssel für Brainstorm aus und
// legt ihn verschlossen in Brainstorms Postfach (ein Ordner auf diesem
// Computer, nichts geht übers Netz). Damit teilt Brainstorm Projekte im Team,
// ohne dass jemand eine Einladungsdatei herumreicht.
//
// WAS NIE MITGEHT: der Team-Schlüssel selbst. Er lässt sich aus dem
// ausgerechneten Schlüssel auch nicht zurückrechnen. Gerechnet und verpackt
// wird in Rust (postfach.rs); den neuen Schlüssel bekommt das Fenster nie.
import { ausweis, schluesselOk } from "./team.js";
import { kontoLesen } from "./konto.js";
import { brainstormVon, GEKOPPELT } from "./verbindungen.js";

/**
 * Kann diese Planung den Schlüssel überhaupt ablegen? -> Merkmal der Verbindung
 * (nur Kennungen, kein Geheimnis) oder null. Ändert es sich (neu gekoppelt,
 * anderes Team), muss die Datei neu entstehen.
 */
export function merkmal(daten) {
  const k = brainstormVon(daten);
  const t = daten?.team;
  if (k?.status !== GEKOPPELT || !t?.ausweis_pem || !schluesselOk(t.team_schluessel)) return null;
  return `${k.kopplung_id}|${t.plan_id}|${t.team_schluessel.id}`;
}

/**
 * Beim Server nachsehen und den Schlüssel ablegen. Wirft offline.
 * @param {{ lesen: () => any, aufruf: (befehl: string, args?: any) => Promise<any>, jetzt: string }} o
 *   lesen: die Planung, wie sie JETZT gespeichert ist
 * @returns {Promise<"abgelegt" | "nicht_bereit" | "nicht_im_team">}
 */
export async function ablegen({ lesen, aufruf, jetzt }) {
  const vorher = merkmal(lesen());
  if (!vorher) return "nicht_bereit";
  const konto = await kontoLesen(lesen(), aufruf);
  // Nur Brainstorm auf diesem Computer UND in genau diesem Konto zählt.
  if (!konto.programme.includes("brainstorm")) return "nicht_im_team";
  // Während der Frage gelöst, getrennt oder gesperrt? Dann nichts ablegen.
  const daten = lesen();
  if (merkmal(daten) !== vorher) return "nicht_bereit";
  const k = brainstormVon(daten);
  await aufruf("brainstorm_teamschluessel_ablegen", {
    kopplungId: k.kopplung_id,
    schluessel: k.schluessel,
    teamSchluessel: daten.team.team_schluessel,
    kontoKennung: konto.kennung,
    jetzt,
  });
  return "abgelegt";
}

/** So lange gilt ein Vorschlag „Auch mit dem Team verbinden?“ höchstens. */
export const WARTEN_MS = 24 * 60 * 60 * 1000;

/**
 * Wann abgelegt wird: je Verbindung einmal nach dem Entsperren und – wenn
 * Brainstorm gerade erst ins Team kommt – sobald der Server es meldet. Klappt
 * es nicht (offline), bleibt es still; beim nächsten Programmstart wieder.
 * Gemerkt wird nur hier im Speicher.
 * @param {{ lesen: (id: string) => any, aufruf: (befehl: string, args?: any) => Promise<any>, uhr?: () => number }} o
 */
export function zusteller({ lesen, aufruf, uhr = Date.now }) {
  const versucht = new Map(); // Planung -> Merkmal, für das der Versuch beim Start lief
  const fertig = new Map(); // Planung -> Merkmal, für das die Datei liegt
  const wartet = new Map(); // Planung -> bis wann auf Brainstorm gewartet wird
  const laeuft = new Set();

  async function versuchen(id) {
    const m = merkmal(lesen(id));
    if (!m || laeuft.has(id) || fertig.get(id) === m) return;
    laeuft.add(id);
    try {
      if ((await ablegen({ lesen: () => lesen(id), aufruf, jetzt: new Date(uhr()).toISOString() })) === "abgelegt") {
        fertig.set(id, m);
        wartet.delete(id);
      }
    } catch {
      // offline oder Ordner fehlt: still, siehe oben
    } finally {
      laeuft.delete(id);
    }
  }

  return {
    /** Nach dem Entsperren und nach jeder Änderung: tut nur beim ersten Mal je Verbindung etwas. */
    async start(id) {
      const m = merkmal(lesen(id));
      if (!m || versucht.get(id) === m) return;
      versucht.set(id, m);
      await versuchen(id);
    },
    /** Brainstorm ist laut Server im Team (Karte unter „Verbindungen“). */
    verbunden: versuchen,
    /** Brainstorm hat gerade einen Vorschlag bekommen und kommt vermutlich gleich ins Team. */
    erwarten: (id) => void wartet.set(id, uhr() + WARTEN_MS),
    /** Regelmäßig: nur für Planungen, die gerade warten. */
    async takt() {
      for (const [id, bis] of [...wartet]) {
        if (uhr() > bis || !merkmal(lesen(id))) wartet.delete(id);
        else await versuchen(id);
      }
    },
  };
}
