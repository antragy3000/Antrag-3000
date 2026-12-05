// Plan automatisch aktuell halten (nach dem ersten „Plan teilen“).
//
// WARUM: Mitwirkende sehen auf ihrem Link nur, was zuletzt geteilt wurde.
// Von Hand teilen vergisst man leicht. Darum: Sobald ein Plan einmal geteilt
// ist, sendet Dispo von selbst, wenn sich etwas Teilbares ändert – bis
// „Plan zurückziehen“ oder „Verbindung trennen“.
//
// Regeln (siehe Tests in tests/mitlaufen-test.mjs):
//  - Gesendet wird NUR über team.planTeilen: das Stufe-3-Paket offen, das
//    Stufe-2-Paket verschlossen (Team-Schlüssel, seit D3b-3).
//  - „Etwas geändert?“ = Fingerabdruck BEIDER Pakete ≠ zuletzt gesendeter
//    (team.geteilt_stand). Entwürfe und Kontakte (Stufe 2) lösen also auch
//    eine Sendung aus; interne Notizen, Honorare … (Stufe 1) stehen in keinem
//    Paket und lösen nichts aus.
//  - Erst WARTEN_MS nach der letzten Paket-Änderung senden (fünf Änderungen
//    hintereinander = eine Sendung). Der Wecker startet nur neu, wenn sich das
//    Paket wirklich ändert.
//  - Ein Konflikt (ein anderes Gerät hat inzwischen geteilt) wird NIE
//    automatisch überschrieben: Dann hält Dispo an, bis jemand „Jetzt senden“
//    drückt.
//  - Klappt das Senden nicht (offline), wird es mit wachsendem Abstand erneut
//    versucht – nie in einer engen Schleife (der Server erlaubt je Gerät nur
//    30 Schreibvorgänge pro Minute).
//  - Je Organisation läuft höchstens eine Sendung; eine Änderung währenddessen
//    führt danach zu genau einer Nachprüfung.
//  - Links für Mitwirkende und Anfragen meldet diese Datei NICHT (das tun ihre
//    Seiten sofort): Das Abgleichen der Anfragen kann auf dem Server löschen.
import * as tm from "./team.js";

export const WARTEN_MS = 10_000;
/** Abstände nach Fehlversuchen: 1, 2, 5, dann alle 10 Minuten. */
export const NOCHMAL_MS = [60_000, 120_000, 300_000, 600_000];

/**
 * Läuft das automatische Senden für diese Verbindung? Nicht, solange der
 * Computer senden nicht darf (team.js, sendenErlaubt) – dann bleibt es still,
 * statt alle paar Minuten an derselben Sperre zu scheitern.
 */
export const aktiv = (team) => !!team?.ausweis_pem && !!team?.geteilt_am && tm.sendenErlaubt(team);

/**
 * lesen(id) -> aktuelle Daten der offenen Organisation (oder null)
 * speichern(id, fn) -> Promise (fn: Daten -> neue Daten, ohne Strg+Z-Verlauf)
 * aufruf(befehl, args) -> Promise (Rust)
 * heute() -> "JJJJ-MM-TT"
 * melden(id, status) -> Anzeige (status: null | {art, …}, siehe statusText)
 */
export function mitlaufen({ lesen, speichern, aufruf, heute, melden = () => {}, uhr = globalThis, warten = WARTEN_MS, nochmalMs = NOCHMAL_MS, jetzt = () => new Date().toISOString() }) {
  const je = new Map();
  const staende = new WeakMap(); // Daten-Objekt -> Fingerabdruck (nicht jedes Mal neu rechnen)

  const eintrag = (id) => {
    if (!je.has(id)) je.set(id, { timer: null, geplant: null, laeuft: null, nochmal: false, fehlversuche: 0, pausiert: false, halten: 0 });
    return je.get(id);
  };

  const setzen = (id, status) => melden(id, status);

  function wecker(id, ms, geplant) {
    const e = eintrag(id);
    if (e.timer) uhr.clearTimeout(e.timer);
    e.geplant = geplant;
    e.timer = uhr.setTimeout(() => {
      e.timer = null;
      e.geplant = null;
      starten(id, false).catch(() => {});
    }, ms);
  }

  function weckerAus(id) {
    const e = je.get(id);
    if (e?.timer) uhr.clearTimeout(e.timer);
    if (e) {
      e.timer = null;
      e.geplant = null;
    }
  }

  async function stand(daten) {
    if (!staende.has(daten)) staende.set(daten, await tm.paketStand(daten));
    return staende.get(daten);
  }

  // Laufende Arbeit (Prüfen, Senden) – damit leerlauf() abwarten kann.
  const offen = new Set();
  function verfolgen(p) {
    const still = p.catch(() => {});
    offen.add(still);
    still.then(() => offen.delete(still));
    return still;
  }

  /** Nach jeder Änderung (auch an anderen Dingen) aufrufen. Wirft nie. */
  const pruefen = (id) => verfolgen(pruefenJetzt(id));

  /** Wartet, bis nichts mehr geprüft oder gesendet wird (Wecker zählen nicht). */
  async function leerlauf() {
    while (offen.size) await Promise.all([...offen]);
  }

  async function pruefenJetzt(id) {
    const e = eintrag(id);
    let daten = lesen(id);
    if (!daten || !aktiv(daten.team)) {
      weckerAus(id);
      e.pausiert = false;
      e.fehlversuche = 0;
      setzen(id, null);
      return;
    }
    if (e.halten) {
      weckerAus(id); // festgehalten (Zurückziehen/Trennen läuft): nach dem Freigeben neu prüfen
      return;
    }
    if (e.laeuft) {
      e.nochmal = true;
      return;
    }
    if (e.pausiert) return;
    const s = await stand(daten);
    daten = lesen(id); // nach dem Warten neu lesen: inzwischen getrennt?
    if (!daten || !aktiv(daten.team) || e.laeuft || e.pausiert || e.halten) return;
    if ((await stand(daten)) !== s) return pruefenJetzt(id); // inzwischen wieder geändert
    const noetig = s !== daten.team.geteilt_stand || tm.erneuernNoetig(daten.team, heute());
    if (!noetig) {
      weckerAus(id);
      e.fehlversuche = 0;
      setzen(id, { art: "aktuell", um: daten.team.gesendet_um ?? null });
      return;
    }
    if (e.timer && (e.geplant === s || e.fehlversuche > 0)) return; // derselbe Stand wartet schon / Pause nach Fehler läuft
    wecker(id, warten, s);
    setzen(id, { art: "wartet" });
  }

  function starten(id, ueberschreiben) {
    const e = eintrag(id);
    const lauf = (async () => {
      const daten = lesen(id);
      if (!daten?.team?.ausweis_pem) return null;
      if (!ueberschreiben) {
        if (!aktiv(daten.team) || e.pausiert || e.halten) return null;
        // Inzwischen wieder auf dem gesendeten Stand (z. B. Strg+Z)? Dann nichts senden.
        if ((await stand(daten)) === daten.team.geteilt_stand && !tm.erneuernNoetig(daten.team, heute())) {
          e.fehlversuche = 0;
          setzen(id, { art: "aktuell", um: daten.team.gesendet_um ?? null });
          return null;
        }
      }
      setzen(id, { art: "sendet" });
      const merken = (t) => speichern(id, (d) => tm.teamUebernehmen(d, t));
      try {
        const erg = await tm.planTeilen(daten, aufruf, heute(), merken, { ueberschreiben, jetzt: jetzt() });
        if (erg.konflikt) {
          e.pausiert = true;
          setzen(id, { art: "konflikt" });
          return erg;
        }
        const neu = await speichern(id, (d) => tm.nachTeilen(d, erg.team, { nurWennGeteilt: !ueberschreiben }));
        e.fehlversuche = 0;
        e.pausiert = false;
        setzen(id, { art: "aktuell", um: erg.team.gesendet_um });
        return { ...erg, daten: neu }; // daten = der gespeicherte Stand danach
      } catch (err) {
        e.fehlversuche++;
        const text = err?.message ?? String(err);
        setzen(id, { art: "fehler", text });
        // Automatisch weiter versuchen – nur solange der Plan geteilt bleibt.
        const nun = lesen(id);
        if (aktiv(nun?.team) && !e.halten) wecker(id, nochmalMs[Math.min(e.fehlversuche, nochmalMs.length) - 1], null);
        throw err;
      }
    })();
    e.laeuft = lauf;
    verfolgen(lauf);
    const fertig = () => {
      if (e.laeuft === lauf) e.laeuft = null;
      if (e.nochmal) {
        e.nochmal = false;
        pruefen(id);
      }
    };
    lauf.then(fertig, fertig);
    return lauf;
  }

  /**
   * „Plan teilen“ / „Jetzt senden“ von Hand: sofort, wartet eine laufende
   * Sendung ab, überschreibt bei Konflikt (und meldet das).
   */
  async function teilen(id) {
    const e = eintrag(id);
    weckerAus(id);
    while (e.laeuft) await e.laeuft.catch(() => {});
    e.pausiert = false;
    e.fehlversuche = 0;
    return starten(id, true);
  }

  /**
   * Vor „Plan zurückziehen“/„Trennen“/Entfernen: FESTHALTEN – Wecker aus,
   * laufende Sendung abwarten, und bis zum Freigeben nichts automatisch
   * senden. WARUM festhalten statt nur kurz stoppen: Während des Zurückziehens
   * wird gespeichert (abgeholte Antworten); das würde sonst einen neuen
   * Wecker stellen, und eine Sendung könnte den Plan nach dem Zurückziehen
   * wieder auf den Server bringen.
   * -> freigeben(): danach (auch nach einem Fehler!) aufrufen.
   */
  async function anhalten(id) {
    const e = eintrag(id);
    e.halten++;
    weckerAus(id);
    while (e.laeuft) await e.laeuft.catch(() => {});
    let frei = false;
    return () => {
      if (frei) return;
      frei = true;
      e.halten = Math.max(0, e.halten - 1);
      pruefen(id);
    };
  }

  /** Vor dem Sperren: alles anhalten (ohne Freigabe – danach ist ohnehin alles zu). */
  async function alleAnhalten() {
    await Promise.all([...je.keys()].map(anhalten));
    je.clear();
  }

  return { pruefen, teilen, anhalten, alleAnhalten, leerlauf };
}

/** Uhrzeit (und Datum, wenn nicht heute) für die Anzeige. */
export function zeitText(iso, heute) {
  const z = iso ? new Date(iso) : null;
  if (!z || Number.isNaN(z.getTime())) return "";
  const zwei = (n) => String(n).padStart(2, "0");
  const tag = `${z.getFullYear()}-${zwei(z.getMonth() + 1)}-${zwei(z.getDate())}`;
  const uhr = `${zwei(z.getHours())}:${zwei(z.getMinutes())} Uhr`;
  return tag === heute ? `um ${uhr}` : `am ${zwei(z.getDate())}.${zwei(z.getMonth() + 1)}. um ${uhr}`;
}

/** Ein Satz für die Team-Karte (nur bei geteiltem Plan, sonst ""). */
export function statusText(status, team, heute) {
  if (!aktiv(team)) return "";
  const zuletzt = team.gesendet_um ? `zuletzt gesendet ${zeitText(team.gesendet_um, heute)}` : `zuletzt geteilt am ${team.geteilt_am.split("-").reverse().join(".")}`;
  switch (status?.art) {
    case "wartet":
      return "Änderungen werden in wenigen Sekunden gesendet …";
    case "sendet":
      return "Wird gesendet …";
    case "konflikt":
      return "Angehalten: Ein anderes Gerät hat inzwischen einen anderen Stand geteilt. „Jetzt senden“ ersetzt ihn durch den Stand dieses Computers.";
    case "fehler":
      return `Noch nicht gesendet (${status.text}). Dispo versucht es von selbst wieder – ${zuletzt}.`;
    default:
      return `Plan ${zuletzt}.`;
  }
}
