// Server-Attrappe für das gemeinsame Planen (kein Test, nur Werkzeug für
// gemeinsam-test.mjs und team-test.mjs). Verhält sich wie
// server/api/src/dispo.rs + dispo-app/src-tauri/src/team.rs zusammen:
//   - plan_teilen: Versionsvergleich (Konflikt), Version ohne Plan -> Konflikt,
//     fremder Schlüssel -> Fehler (409), Zähler läuft nach Zurückziehen weiter.
//   - Mitwirkende (D3b-5d): links_abgleichen (gesperrt = endgültig),
//     anfragen_abgleichen (Grabsteine, Beenden löscht Antworten),
//     vorschlaege_abgleichen (D3b-5e, KEINE Grabsteine: neu gemeldet = wieder da),
//     meldungen_holen (samt Zusagen und Raumbuchungen, R4), buchungen_absagen, berichte_holen/_abgeholt (löscht die Kopie).
//   - plan_holen: die vier Ausgänge (nichts / ohne_block / geoeffnet / nicht_zu_oeffnen).
// „Verschlossen“ wird hier nicht – geprüft wird nur, ob der Schlüssel passt
// (die echte Verschlüsselung testet cargo test).
//
// rechner(name) liefert die aufruf-Funktion EINES Computers. Mit
// vorDem(name, befehl, fn) lässt sich vor einem Aufruf etwas dazwischen
// schieben (z. B. ein anderer Rechner sendet gerade).

const kopie = (x) => JSON.parse(JSON.stringify(x));

export function teamServer() {
  let zeile = null; // { version, stufe3, stufe2, schluessel }
  let zaehler = 0;
  const log = [];
  const haken = new Map();

  function vorDem(wer, befehl, fn) {
    const k = `${wer}:${befehl}`;
    if (!haken.has(k)) haken.set(k, []);
    haken.get(k).push(fn);
  }

  /** Ein Plan von vor D3b: nur Stufe 3, kein Block. */
  function altZeile(version, stufe3) {
    zeile = { version, stufe3: kopie(stufe3), stufe2: null, schluessel: null };
  }

  // Mitwirkende. beobachten.* = Rückrufe, bevor etwas gelöscht/geändert wird.
  const links = new Map(); // id -> { gesperrt, gueltig_bis }
  const anfragen = new Map(); // id -> { meldung, antworten: Map(person -> Text) }
  const grab = new Set();
  const vorschlaege = new Map(); // id -> { meldung, antworten: Map(person -> { wert, fassung, geaendert_am }) }
  const buchungen = new Map(); // buchung_id -> Zeile wie dispo_buchung.rs (BuchungAus)
  const berichte = new Map(); // "termin|person" -> Zeile (text fehlt, wenn abgeholt)
  const beobachten = {};

  function behandeln(befehl, args, wer) {
    switch (befehl) {
      case "links_abgleichen": {
        const ergebnisse = [];
        for (const id of args.sperren) {
          links.set(id, { ...links.get(id), gesperrt: true });
          ergebnisse.push({ link_id: id, ergebnis: "ok" });
        }
        for (const m of JSON.parse(args.meldenJson)) {
          const weg = links.get(m.link_id)?.gesperrt;
          if (!weg) links.set(m.link_id, { gesperrt: false, gueltig_bis: m.gueltig_bis });
          ergebnisse.push({ link_id: m.link_id, ergebnis: weg ? "gesperrt" : "ok" });
        }
        return JSON.stringify({ ergebnisse });
      }
      case "anfragen_abgleichen": {
        if (!zeile) throw new Error("404");
        const ergebnisse = [];
        for (const id of args.entfernen) {
          beobachten.beenden?.(wer, id, anfragen.get(id)?.antworten ?? new Map());
          grab.add(id);
          anfragen.delete(id);
          ergebnisse.push({ anfrage_id: id, ergebnis: "ok" });
        }
        for (const m of JSON.parse(args.meldenJson)) {
          if (!grab.has(m.anfrage_id)) {
            beobachten.anfrage?.(wer, m);
            anfragen.set(m.anfrage_id, { meldung: m, antworten: anfragen.get(m.anfrage_id)?.antworten ?? new Map() });
          }
          ergebnisse.push({ anfrage_id: m.anfrage_id, ergebnis: grab.has(m.anfrage_id) ? "beendet" : "ok" });
        }
        return JSON.stringify({ ergebnisse });
      }
      case "vorschlaege_abgleichen": {
        if (!zeile) throw new Error("404");
        const ergebnisse = [];
        for (const id of args.entfernen) {
          beobachten.vorschlagWeg?.(wer, id, vorschlaege.get(id)?.antworten ?? new Map());
          vorschlaege.delete(id);
          ergebnisse.push({ vorschlag_id: id, ergebnis: "ok" });
        }
        for (const m of JSON.parse(args.meldenJson)) {
          beobachten.vorschlag?.(wer, m);
          const antworten = new Map([...(vorschlaege.get(m.vorschlag_id)?.antworten ?? [])].filter(([p]) => m.personen.includes(p)));
          vorschlaege.set(m.vorschlag_id, { meldung: m, antworten });
          ergebnisse.push({ vorschlag_id: m.vorschlag_id, ergebnis: "ok" });
        }
        return JSON.stringify({ ergebnisse });
      }
      case "meldungen_holen":
        return JSON.stringify({
          anfragen: [...anfragen.keys()],
          meldungen: [...anfragen].flatMap(([anfrage_id, a]) => [...a.antworten].map(([person_id, x]) => ({ anfrage_id, person_id, ...x }))),
          anfragen_beendet: [...grab],
          vorschlaege: [...vorschlaege.keys()],
          zusagen: [...vorschlaege].flatMap(([vorschlag_id, v]) => [...v.antworten].map(([person_id, x]) => ({ vorschlag_id, person_id, ...x }))),
          buchungen: [...buchungen.values()],
        });
      case "buchungen_absagen": {
        if (!zeile) throw new Error("404");
        const ergebnisse = args.absagen.map((id) => {
          const b = buchungen.get(id);
          if (b) buchungen.set(id, { ...b, zustand: "abgesagt" });
          return { buchung_id: id, ergebnis: b ? "ok" : "fehlt" };
        });
        return JSON.stringify({ ergebnisse });
      }
      case "berichte_holen":
        return JSON.stringify({ berichte: [...berichte.values()].filter((b) => b.text) });
      case "berichte_abgeholt":
        for (const x of JSON.parse(args.abgeholtJson)) {
          const b = berichte.get(`${x.termin_id}|${x.person_id}`);
          if (b?.fassung !== x.fassung || !b.text) continue;
          beobachten.abgeholt?.(wer, b);
          berichte.set(`${x.termin_id}|${x.person_id}`, { ...b, text: null });
        }
        return JSON.stringify({ ergebnisse: [] });
      case "bericht_oeffnen": // „verschlossen“ ist hier nur verpackt
        return new TextDecoder().decode(Uint8Array.from(args.text));
      case "plan_holen": {
        if (!zeile) return { art: "nichts" };
        if (!zeile.stufe2) return { art: "ohne_block", version: zeile.version };
        if (args.teamSchluessel?.id !== zeile.schluessel) return { art: "nicht_zu_oeffnen", version: zeile.version, grund: "Der Team-Stand auf dem Server ist mit einem anderen Team-Schlüssel verschlossen. Bitte lass dich neu einladen." };
        return { art: "geoeffnet", version: zeile.version, stufe3: kopie(zeile.stufe3), stufe2: kopie(zeile.stufe2) };
      }
      case "plan_teilen": {
        const id = args.teamSchluessel?.id;
        if (zeile?.schluessel && zeile.schluessel !== id) throw new Error("Der Plan auf dem Team-Server ist mit einem anderen Team-Schlüssel verschlossen.");
        const basis = args.basisVersion ?? null;
        if (basis !== null && zeile && basis !== zeile.version) return JSON.stringify({ version: zeile.version, konflikt: true, aktuell: zeile.stufe3, stufe2: true });
        if (basis !== null && !zeile) return JSON.stringify({ version: 0, konflikt: true, aktuell: null, stufe2: true });
        const version = zeile ? zeile.version + 1 : zaehler + 1;
        zeile = { version, stufe3: JSON.parse(args.paketJson), stufe2: JSON.parse(args.stufe2Json), schluessel: id };
        return JSON.stringify({ version, konflikt: false, aktuell: null, stufe2: true });
      }
      case "plan_zurueckziehen":
        if (zeile) zaehler = Math.max(zaehler, zeile.version);
        zeile = null;
        buchungen.clear();
        vorschlaege.clear();
        return null;
      case "plan_abfragen":
        return zeile ? zeile.version : null;
      case "ausweis_erneuern":
        return "-----BEGIN CERTIFICATE-----\nNEU\n-----END CERTIFICATE-----\n";
      default:
        throw new Error("unerwartet: " + befehl);
    }
  }

  /** aufruf-Funktion eines Computers (sonst = Antworten für weitere Befehle). */
  function rechner(wer, sonst = {}) {
    return async (befehl, args) => {
      const liste = haken.get(`${wer}:${befehl}`);
      if (liste?.length) await liste.shift()();
      log.push({ wer, befehl, args });
      if (befehl in sonst) {
        const a = sonst[befehl];
        if (a instanceof Error) throw a;
        return typeof a === "function" ? a(args) : a;
      }
      return behandeln(befehl, args, wer);
    };
  }

  const gesendet = (wer) => log.filter((x) => x.befehl === "plan_teilen" && (!wer || x.wer === wer));
  return { rechner, vorDem, altZeile, log, gesendet, zeile: () => zeile, links, anfragen, vorschlaege, grab, berichte, buchungen, beobachten };
}

/**
 * Ein Computer mit eigenen Daten (wie eine offene Organisation in der App).
 * speichern(fn) wartet fn ab (darf async sein) und läuft auf dem dann
 * aktuellen Stand – wie aendern() in App.svelte.
 */
export function computer(server, wer, daten, { heute = "2027-01-02", jetzt = "2027-01-02T10:00:00.000Z", sonst } = {}) {
  const c = { daten, aufruf: server.rechner(wer, sonst) };
  c.lesen = () => c.daten;
  c.speichern = async (fn) => {
    c.daten = await fn(c.daten);
    return c.daten;
  };
  c.abgleichen = async (opts = {}) => {
    const { abgleichen, teamUebernehmen } = await import("../src/lib/team.js");
    return abgleichen({ lesen: c.lesen, speichern: c.speichern, aufruf: c.aufruf, heute, jetzt: () => jetzt, merken: (t) => c.speichern((d) => teamUebernehmen(d, t)), ...opts });
  };
  return c;
}
