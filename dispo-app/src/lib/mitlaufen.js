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
//  - Jede Sendung läuft über team.abgleichen (D3b-4): erst den Stand des
//    Teams holen und einarbeiten, dann senden. Hat ein anderer Rechner
//    dazwischen gesendet (Konflikt), wird neu geholt – höchstens
//    team.RUNDEN_MAX-mal, dann später wieder (wie offline). Überschrieben
//    wird NIE, auch nicht mit „Senden und holen“.
//  - Holen ohne eigene Änderung: abfragen(id), alle ABFRAGEN_MS von außen
//    (App.svelte) und beim Öffnen. Es fragt nur die Nummer des Server-Stands
//    ab (klein); den ganzen Stand (bis 4 MB) holt es nur, wenn er neuer ist.
//    WARUM der Takt nicht hier drin: So bleibt die Uhr dieser Datei nur für
//    das Senden zuständig (und in den Tests vorspulbar).
//  - Ist der Plan auf dem Server weg (zurückgezogen), hört dieser Computer
//    auf zu senden.
//  - Klappt das Senden nicht (offline), wird es mit wachsendem Abstand erneut
//    versucht – nie in einer engen Schleife (der Server erlaubt je Gerät nur
//    30 Schreibvorgänge pro Minute).
//  - Je Organisation läuft höchstens eine Sendung; eine Änderung währenddessen
//    führt danach zu genau einer Nachprüfung.
//  - Nach jedem GEGLÜCKTEN Abgleich wird nachgemeldet, was den Mitwirkenden
//    noch fehlt (nachziehen): „abgeholt“ für Abendberichte, Links, Anfragen,
//    Terminvorschläge. WARUM erst danach: Dann kennt dieser Computer den
//    neuesten Team-Stand (eine veraltete Anfrage könnte auf dem Server
//    Antworten löschen, ein veralteter Vorschlag käme zurück aufs Handy), und die Berichte liegen sicher im Team-Stand, bevor
//    der Server seine Kopie löscht (D3b-5d). Links und Anfragen melden ihre
//    Seiten außerdem sofort; hier kommt an, was offline war, was ein anderer
//    Planungsrechner angelegt oder was das Zusammenführen geändert hat.
//  - Terminvorschläge ändern sich mit ihrem Termin – und der an vielen Stellen
//    ohne eigenes Fenster (Wochenplan ziehen, Strg+Z, ein anderer
//    Planungsrechner verschiebt den Entwurf, Festmachen). Jeder
//    Planungsrechner meldet sie (D3b-5e): Dasselbe noch einmal zu melden
//    ändert beim Server nichts und löst keine Meldung am Handy aus.
//  - Löschen auf dem Server ist abgesichert: vorher werden Antworten bzw. Zu-
//    und Absagen abgeholt. Was der Server ablehnt, geht nicht von selbst noch
//    einmal raus (sonst liefe es alle 10 Sekunden); klappt es nicht (offline),
//    wird mit wachsendem Abstand neu versucht, wie beim Plan.
//    Der Takt (abfragen) holt außerdem die Zu- und Absagen ab, solange ein
//    Vorschlag läuft – damit eine Absage als Warnung erscheint (V4b) – und
//    die Raumbuchungen, sobald ein Raum buchbar ist oder war (R4).
import * as tm from "./team.js";
import { teamstandVon, standFremd } from "./teamabgleich.js";
import * as bn from "./benachrichtigung.js";
import * as eingang from "./berichtEingang.js";

export const WARTEN_MS = 10_000;
/** So oft fragt Dispo nach, ob andere Planungsrechner etwas geändert haben. */
export const ABFRAGEN_MS = 120_000;
/** Abstände nach Fehlversuchen: 1, 2, 5, dann alle 10 Minuten. */
export const NOCHMAL_MS = [60_000, 120_000, 300_000, 600_000];

/**
 * Läuft das automatische Senden für diese Verbindung? Nicht, solange der
 * Computer senden nicht darf (team.js, sendenErlaubt) – dann bleibt es still,
 * statt alle paar Minuten an derselben Sperre zu scheitern.
 */
export const aktiv = (team) => !!team?.ausweis_pem && !!team?.geteilt_am && tm.sendenErlaubt(team);

/**
 * Soll Dispo beim Team nachfragen? Bei geteiltem Plan immer. Ein
 * beigetretener Computer fragt auch ohne – so bekommt er den ersten Stand
 * (und merkt, wenn der Gründer-Rechner den Plan wieder teilt).
 */
export const holenAktiv = (team) => !!team?.ausweis_pem && tm.schluesselOk(team.team_schluessel) && (!!team.geteilt_am || !tm.gruender(team));

/** Hinweise, die auch ohne laufendes Mitlaufen stehen bleiben. */
const BLEIBEN = new Set(["zurueckgezogen", "alter_stand", "nicht_zu_oeffnen"]);

/**
 * lesen(id) -> aktuelle Daten der offenen Organisation (oder null)
 * speichern(id, fn) -> Promise (fn: Daten -> neue Daten, ohne Strg+Z-Verlauf)
 * aufruf(befehl, args) -> Promise (Rust)
 * heute() -> "JJJJ-MM-TT"
 * melden(id, status) -> Anzeige (status: null | {art, …}, siehe statusText)
 */
export function mitlaufen({ lesen, speichern, aufruf, heute, melden = () => {}, neues = () => {}, uhr = globalThis, warten = WARTEN_MS, nochmalMs = NOCHMAL_MS, jetzt = () => new Date().toISOString() }) {
  const je = new Map();
  const staende = new WeakMap(); // Daten-Objekt -> Fingerabdruck (nicht jedes Mal neu rechnen)

  const eintrag = (id) => {
    if (!je.has(id)) je.set(id, { timer: null, geplant: null, laeuft: null, nochmal: false, fehlversuche: 0, pausiert: false, halten: 0, hinweis: null, fehlVersion: null, nachFehlversuche: 0, abgelehnt: new Set() });
    return je.get(id);
  };

  // hinweis = ein Zustand vom Holen, der stehen bleibt (zurückgezogen …),
  // bis ein Abgleich wieder klappt.
  const setzen = (id, status) => {
    const e = eintrag(id);
    if (status && BLEIBEN.has(status.art)) e.hinweis = status;
    else if (status?.art === "aktuell") e.hinweis = null;
    melden(id, status ?? e.hinweis);
  };

  function wecker(id, ms, geplant) {
    const e = eintrag(id);
    if (e.timer) uhr.clearTimeout(e.timer);
    e.geplant = geplant;
    e.timer = uhr.setTimeout(() => {
      e.timer = null;
      e.geplant = null;
      starten(id, "auto").catch(() => {});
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

  // Was nach einem geglückten Abgleich nachgemeldet wird, der Reihe nach.
  // e.abgelehnt: Stände von Links und Anfragen, die der Server nicht
  // angenommen hat – nur im Arbeitsspeicher, „Senden und holen“ leert es.
  const NACH = [
    { noetig: (d) => eingang.abgeholtNoetig(d), tun: (d, e, sp) => eingang.abgeholtNachmelden(d, aufruf, sp) },
    { noetig: (d, e) => tm.linksNoetig(d, e.abgelehnt), tun: (d, e, sp) => tm.linksAbgleichen(d, aufruf, heute(), sp, { abgelehnt: e.abgelehnt }) },
    { noetig: (d, e) => tm.anfragenNoetig(d, e.abgelehnt), tun: (d, e, sp) => tm.anfragenAbgleichen(d, aufruf, sp, jetzt(), { abgelehnt: e.abgelehnt }) },
    { noetig: (d) => tm.vorschlaegeNoetig(d, heute()), tun: (d, e, sp) => tm.vorschlaegeAbgleichen(d, aufruf, sp, heute(), jetzt()) },
  ];
  const nachNoetig = (d, e) => NACH.some((s) => s.noetig(d, e));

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
      if (!daten?.team?.ausweis_pem) e.hinweis = null;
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
    const noetig = s !== daten.team.geteilt_stand || tm.erneuernNoetig(daten.team, heute()) || nachNoetig(daten, e);
    if (!noetig) {
      weckerAus(id);
      e.fehlversuche = 0;
      setzen(id, { art: "aktuell", um: daten.team.gesendet_um ?? null });
      return;
    }
    // derselbe Stand wartet schon / Pause nach Fehler läuft (nach einem Fehler
    // beim Nachmelden nur, solange am Plan selbst nichts Neues ist)
    if (e.timer && (e.geplant === s || e.fehlversuche > 0 || (e.nachFehlversuche > 0 && s === daten.team.geteilt_stand))) return;
    wecker(id, warten, s);
    setzen(id, { art: "wartet" });
  }

  /**
   * Ein Abgleich (team.abgleichen) in der Warteschlange dieser Organisation.
   * art: "auto" (Wecker nach einer Änderung), "hand" („Plan teilen“/„Senden
   * und holen“), "holen" (abfragen hat einen neueren Stand gesehen).
   */
  function starten(id, art = "auto") {
    const e = eintrag(id);
    const lauf = (async () => {
      const daten = lesen(id);
      if (!daten?.team?.ausweis_pem) return null;
      if (art === "auto") {
        if (!aktiv(daten.team) || e.pausiert || e.halten) return null;
        // Inzwischen wieder auf dem gesendeten Stand (z. B. Strg+Z)? Dann nichts senden.
        if ((await stand(daten)) === daten.team.geteilt_stand && !tm.erneuernNoetig(daten.team, heute()) && !nachNoetig(daten, e)) {
          e.fehlversuche = 0;
          setzen(id, { art: "aktuell", um: daten.team.gesendet_um ?? null });
          return null;
        }
      }
      if (art === "holen" && (e.halten || !holenAktiv(daten.team))) return null;
      setzen(id, { art: art === "holen" || !aktiv(daten.team) ? "holt" : "sendet" });
      const merken = (t) => speichern(id, (d) => tm.teamUebernehmen(d, t));
      try {
        const r = await tm.abgleichen({ lesen: () => lesen(id), speichern: (fn) => speichern(id, fn), aufruf, heute: heute(), jetzt, merken, teilen: art === "hand" });
        const nun = lesen(id);
        switch (r.art) {
          case "gesendet":
          case "aktuell":
            e.fehlVersion = null;
            e.fehlversuche = 0;
            e.pausiert = false;
            setzen(id, aktiv(nun?.team) ? { art: "aktuell", um: nun.team.gesendet_um ?? null } : null);
            break;
          case "konflikt":
            // Andere senden gerade dauernd: später noch einmal, wie offline.
            e.fehlversuche++;
            setzen(id, { art: "konflikt" });
            if (aktiv(nun?.team) && !e.halten) wecker(id, nochmalMs[Math.min(e.fehlversuche, nochmalMs.length) - 1], null);
            break;
          case "zurueckgezogen":
            weckerAus(id);
            e.fehlversuche = 0;
            setzen(id, { art: "zurueckgezogen" });
            break;
          case "alter_stand":
          case "nicht_zu_oeffnen":
            // Nicht von selbst weiter senden – erst, wenn auf dem Server ein
            // neuer Stand liegt (abfragen) oder jemand „Senden und holen“ drückt.
            weckerAus(id);
            e.pausiert = true;
            e.fehlVersion = r.version ?? null; // dieselbe Nummer nicht immer wieder ganz holen
            setzen(id, { art: r.art, text: r.grund ?? "" });
            break;
          default: // getrennt, kein_plan, ohne_schluessel
            setzen(id, null);
        }
        if (r.art === "gesendet" || r.art === "aktuell") {
          await nachziehen(id, e);
          if (r.daten) r.daten = lesen(id) ?? r.daten; // samt dem, was dabei gespeichert wurde
        }
        return r;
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
   * Nach einem geglückten Abgleich nachmelden (siehe Kopf der Datei). Ein
   * Fehler hier stört weder die Anzeige des Plans noch die übrigen Schritte;
   * er stellt nur einen Wecker mit wachsendem Abstand. Wirft nie.
   */
  async function nachziehen(id, e) {
    let fehler = false;
    for (const schritt of NACH) {
      const daten = lesen(id); // jedes Mal neu: der Schritt davor hat vielleicht gespeichert
      if (e.halten || !aktiv(daten?.team)) break;
      if (!schritt.noetig(daten, e)) continue;
      try {
        await schritt.tun(daten, e, (fn) => speichern(id, fn));
      } catch {
        fehler = true;
      }
    }
    if (!fehler) {
      e.nachFehlversuche = 0;
      return;
    }
    e.nachFehlversuche++;
    if (aktiv(lesen(id)?.team) && !e.halten) wecker(id, nochmalMs[Math.min(e.nachFehlversuche, nochmalMs.length) - 1], null);
  }

  /**
   * „Plan teilen“ / „Senden und holen“ von Hand: sofort (wartet eine laufende
   * Sendung ab). Holt vorher den Stand des Teams und arbeitet ihn ein – es
   * wird nichts überschrieben. -> Ergebnis von team.abgleichen (mit daten)
   */
  async function teilen(id) {
    const e = eintrag(id);
    weckerAus(id);
    while (e.laeuft) await e.laeuft.catch(() => {});
    e.pausiert = false;
    e.fehlversuche = 0;
    e.abgelehnt.clear(); // von Hand: alles noch einmal versuchen
    return starten(id, "hand");
  }

  /**
   * „Nach Plan suchen“ von Hand (beigetretener Computer ohne Plan): sofort
   * holen, statt auf den nächsten Takt zu warten. WARUM nicht teilen(): Dieser
   * Computer darf einen zurückgezogenen Plan nicht selbst wieder anlegen – er
   * schaut nur nach. -> Ergebnis von team.abgleichen; „kein_plan“ = nichts da
   */
  async function suchen(id) {
    const e = eintrag(id);
    weckerAus(id);
    while (e.laeuft) await e.laeuft.catch(() => {});
    e.pausiert = false;
    e.fehlVersion = null;
    return starten(id, "holen");
  }

  /**
   * Beim Team nachfragen (Takt von außen, beim Öffnen). Erst nur die Nummer
   * des Server-Stands; ist sie neuer als die zuletzt eingearbeitete (oder der
   * Plan weg), folgt ein ganzer Abgleich in derselben Warteschlange. Wirft
   * nie – offline wird es beim nächsten Takt wieder versucht.
   */
  const abfragen = (id) =>
    verfolgen(
      (async () => {
        await zusagenHolen(id);
        await berichteHolen(id);
        return abfragenJetzt(id);
      })(),
    );

  // Speichern mit Zählen (Push A2): Was neu ist, wird INNERHALB desselben
  // Speicherns verglichen (vorher/nachher). Gemeldet wird erst danach – und
  // ein Fehler beim Melden darf den Takt nie stören.
  function zaehlendSpeichern(id, zaehlung) {
    return (fn) =>
      speichern(id, (d) => {
        const n = fn(d);
        zaehlung.wert = bn.neuesZaehlen(d, n);
        return n;
      });
  }
  function neuesMelden(id, zaehlung) {
    const z = zaehlung.wert;
    if (!z || !(z.zusagen || z.anfragen || z.berichte)) return;
    try {
      const r = neues(id, z);
      if (r && typeof r.catch === "function") r.catch(() => {});
    } catch {
      // Meldung ging nicht – die Antworten sind trotzdem gespeichert.
    }
  }

  /**
   * Zu- und Absagen abholen, solange ein Vorschlag läuft (V4b) – und
   * Antworten auf Anfragen, wenn die Meldung dafür an ist (Push A2) – und
   * Raumbuchungen (R4). Alles kommt in EINER Antwort des Servers. Wirft nie.
   */
  async function zusagenHolen(id) {
    const e = eintrag(id);
    const daten = lesen(id);
    if (e.halten || e.laeuft || !daten) return;
    const h = heute();
    if (!tm.zusagenHolenNoetig(daten, h) && !(bn.an(daten, "anfragen") && tm.anfrageAntwortenNoetig(daten, h))) {
      // Nur Raumbuchungen: speichert nur, wenn sich etwas geändert hat.
      if (tm.buchungenHolenNoetig(daten)) await tm.buchungenAbholen(daten, aufruf, (fn) => speichern(id, fn)).catch(() => {}); // offline: beim nächsten Takt
      return;
    }
    const zaehlung = { wert: null };
    try {
      await tm.meldungenAbholen(daten, aufruf, zaehlendSpeichern(id, zaehlung), jetzt());
    } catch {
      // offline: beim nächsten Takt
    }
    neuesMelden(id, zaehlung);
  }

  /**
   * Abendberichte abholen (Push A2), wenn die Meldung dafür an ist und eine
   * Vorstellung in den letzten Tagen war. Wie das Abholen im Eingang: danach
   * liegen sie im Eingang; der Server löscht seine Kopie nach dem Senden
   * (nachziehen). Wirft nie.
   */
  async function berichteHolen(id) {
    const e = eintrag(id);
    const daten = lesen(id);
    if (e.halten || e.laeuft || !daten || !bn.an(daten, "berichte") || !eingang.holenNoetig(daten, heute())) return;
    const zaehlung = { wert: null };
    try {
      await eingang.abholen(daten, aufruf, zaehlendSpeichern(id, zaehlung), jetzt());
    } catch {
      // offline: beim nächsten Takt
    }
    neuesMelden(id, zaehlung);
  }
  async function abfragenJetzt(id) {
    const e = eintrag(id);
    const daten = lesen(id);
    const team = daten?.team;
    if (!holenAktiv(team) || e.halten || e.laeuft) return;
    let version;
    try {
      version = await tm.planVersion(daten, aufruf);
    } catch {
      return; // offline: beim nächsten Takt
    }
    const nun = lesen(id);
    if (!holenAktiv(nun?.team) || nun.team.plan_id !== team.plan_id || e.halten || e.laeuft) return;
    const bekannt = teamstandVon(nun).version;
    const war = Number.isInteger(nun.team.version) || !!nun.team.geteilt_am;
    // Auch eine KLEINERE Nummer ist neu: Dann ist der gemerkte Stand von einem
    // früheren Team (teamabgleich.standFremd) – der Abgleich bringt das in Ordnung.
    const neuer = version === null ? war : bekannt === null || version !== bekannt || standFremd(nun);
    if (!neuer || (e.fehlVersion !== null && version === e.fehlVersion)) return;
    e.pausiert = false;
    weckerAus(id); // der Abgleich sendet eigene Änderungen gleich mit
    return starten(id, "holen");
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

  return { pruefen, teilen, suchen, abfragen, anhalten, alleAnhalten, leerlauf };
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
  if (!team?.ausweis_pem) return "";
  switch (status?.art) {
    case "zurueckgezogen":
      return "Der Plan wurde zurückgezogen und liegt nicht mehr auf dem Server. Dieser Computer sendet nichts mehr – teilt der Computer, der das Team gegründet hat, ihn wieder, holt Dispo ihn von selbst.";
    case "alter_stand":
      return tm.gruender(team)
        ? "Auf dem Server liegt noch ein Plan aus einer älteren Dispo-Version. „Senden und holen“ ersetzt ihn durch den Stand dieses Computers."
        : "Auf dem Server liegt noch ein Plan aus einer älteren Dispo-Version. Der Computer, der das Team gegründet hat, muss ihn einmal neu senden – bis dahin sendet dieser Computer nichts.";
    case "nicht_zu_oeffnen":
      return `Angehalten: ${status.text || "Der Stand des Teams lässt sich nicht öffnen."} Bis das geklärt ist, sendet dieser Computer nichts.`;
    case "holt":
      return "Holt den Stand des Teams …";
  }
  if (!aktiv(team)) return "";
  const zuletzt = team.gesendet_um ? `zuletzt gesendet ${zeitText(team.gesendet_um, heute)}` : `zuletzt geteilt am ${team.geteilt_am.split("-").reverse().join(".")}`;
  switch (status?.art) {
    case "wartet":
      return "Änderungen werden in wenigen Sekunden gesendet …";
    case "sendet":
      return "Wird gesendet …";
    case "konflikt":
      return `Andere Planungsrechner haben gerade mehrmals gleichzeitig gesendet. Dispo holt ihren Stand und versucht es von selbst wieder – überschrieben wird nichts. ${zuletzt[0].toUpperCase()}${zuletzt.slice(1)}.`;
    case "fehler":
      return `Noch nicht gesendet (${status.text}). Dispo versucht es von selbst wieder – ${zuletzt}.`;
    default:
      return `Plan ${zuletzt}.`;
  }
}

/**
 * Kurze Anzeige für die Kopfleiste (Punkt + Wort, wie in Antrag 3000):
 * { klasse, kurz, text } oder null (nicht mit einem Team verbunden).
 * text = der ausführliche Satz aus statusText (Tooltip, Vorleseprogramm).
 */
export function kopfStatus(status, team, heute) {
  if (!team?.ausweis_pem) return null;
  const text = statusText(status, team, heute);
  const s = (klasse, kurz) => ({ klasse, kurz, text: text || kurz });
  switch (status?.art) {
    case "zurueckgezogen":
    case "nicht_zu_oeffnen":
      return s("rot", "Angehalten");
    case "alter_stand":
    case "konflikt":
    case "fehler":
      return s("orange", "Noch nicht gesendet");
    case "holt":
      return s("blau", "Holt …");
    case "wartet":
    case "sendet":
      return s("blau", "Sendet …");
  }
  if (!aktiv(team)) return { klasse: "grau", kurz: "Team verbunden", text: "Mit dem Team verbunden. Der Plan ist noch nicht geteilt." };
  return s("gruen", "Plan geteilt");
}
