// Server-Attrappe für das gemeinsame Planen (kein Test, nur Werkzeug für
// gemeinsam-test.mjs und team-test.mjs). Verhält sich wie
// server/api/src/dispo.rs + dispo-app/src-tauri/src/team.rs zusammen:
//   - plan_teilen: Versionsvergleich (Konflikt), Version ohne Plan -> Konflikt,
//     fremder Schlüssel -> Fehler (409), Zähler läuft nach Zurückziehen weiter.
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

  function behandeln(befehl, args) {
    switch (befehl) {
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
      return behandeln(befehl, args);
    };
  }

  const gesendet = (wer) => log.filter((x) => x.befehl === "plan_teilen" && (!wer || x.wer === wer));
  return { rechner, vorDem, altZeile, log, gesendet, zeile: () => zeile };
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
