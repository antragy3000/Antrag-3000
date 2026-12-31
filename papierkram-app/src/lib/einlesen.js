// ============================================================
// Archiv einlesen: aus einem Archivordner wieder eine Buchhaltung machen
// (Spezifikation §5, „Umzug auf ein neues Gerät“).
// ============================================================
//
// Grundsatz: ERST ALLES PRÜFEN, DANN ANLEGEN.
//  1. Jede Datei aus pruefsummen.sha256 lesen und nachrechnen.
//  2. papierkram.json lesen – NUR daraus wird eingelesen, nie aus den CSV.
//     WARUM: Die Buchungen müssen Byte für Byte gleich bleiben, sonst bricht
//     die Hash-Kette (jede Buchung ist versiegelt).
//  3. Die Hash-Kette der Buchungen prüfen.
//  4. Jeder Beleg: Datei vorhanden, Prüfsumme = die beim Ablegen notierte.
// Erst wenn alles stimmt, wird eine neue Buchhaltung angelegt. Die Belege
// behalten ihre Kennung (das Zuordnungs-Protokoll verweist darauf) und
// werden mit einem NEUEN Beleg-Schlüssel verschlüsselt.
//
// Abbruch mittendrin (z. B. Stick gezogen): Die Buchhaltung trägt dann die
// Markierung `einlesen_offen`. Die App zeigt das an, und ein erneutes
// Einlesen desselben Archivs ergänzt nur die fehlenden Belege.
// ============================================================

import { ARCHIV_FORMAT, ARCHIV_VERSION } from "./archiv.js";
import { normalisieren } from "./buchhaltung.js";
import { kettePruefen } from "./journal.js";
import { sha256Hex } from "./belege.js";

const dec = new TextDecoder("utf-8");
const ZEILE = /^([0-9a-f]{64}) {2}(.+)$/;

/** pruefsummen.sha256 -> Map pfad -> prüfsumme. Wirft bei kaputtem Aufbau. */
export function pruefsummenLesen(text) {
  const karte = new Map();
  for (const roh of String(text).split(/\r?\n/)) {
    if (!roh.trim()) continue;
    const m = ZEILE.exec(roh);
    if (!m) throw new Error("Die Datei pruefsummen.sha256 ist beschädigt.");
    if (karte.has(m[2])) throw new Error(`In pruefsummen.sha256 steht ${m[2]} doppelt.`);
    karte.set(m[2], m[1]);
  }
  if (!karte.has("daten/papierkram.json")) throw new Error("Im Archiv fehlt daten/papierkram.json – ist das ein Papierkram-Archiv?");
  return karte;
}

/**
 * Prüft ein Archiv vollständig. `lesen(pfad)` liefert die Bytes einer Datei
 * (Rust). Gibt {bh, info} zurück oder wirft mit einer verständlichen Meldung.
 */
export async function archivPruefen({ lesen, fortschritt = () => {} }) {
  fortschritt("Prüfsummen lesen …");
  const summenBytes = await lesen("pruefsummen.sha256").catch(() => {
    throw new Error("In diesem Ordner liegt kein Papierkram-Archiv (pruefsummen.sha256 fehlt). Wähle den Ordner, der mit „Papierkram-Archiv_“ beginnt.");
  });
  const summen = pruefsummenLesen(dec.decode(summenBytes));

  // 1. Jede Datei nachrechnen
  const fehler = [];
  let i = 0;
  for (const [pfad, soll] of summen) {
    fortschritt(`Datei ${++i} von ${summen.size} prüfen …`);
    let bytes;
    try { bytes = await lesen(pfad); } catch { fehler.push(`${pfad} fehlt`); continue; }
    if ((await sha256Hex(bytes)) !== soll) fehler.push(`${pfad} wurde verändert`);
  }
  if (fehler.length)
    throw new Error(`Das Archiv ist nicht mehr vollständig oder wurde verändert: ${fehler.slice(0, 5).join(", ")}${fehler.length > 5 ? ` (und ${fehler.length - 5} weitere)` : ""}. Es wird nichts eingelesen.`);

  // 2. papierkram.json
  let json;
  try { json = JSON.parse(dec.decode(await lesen("daten/papierkram.json"))); }
  catch { throw new Error("daten/papierkram.json lässt sich nicht lesen."); }
  if (json?.format !== ARCHIV_FORMAT || !json.buchhaltung) throw new Error("Das ist kein Papierkram-Archiv.");
  if (!(json.version <= ARCHIV_VERSION))
    throw new Error("Dieses Archiv stammt aus einer neueren Papierkram-Version. Bitte aktualisiere Papierkram zuerst.");
  const bh = json.buchhaltung;

  // 3. Hash-Kette
  fortschritt("Buchungen prüfen …");
  const kette = await kettePruefen(bh.journal ?? []);
  if (!kette.ok) throw new Error(`Die Buchungen im Archiv stimmen nicht: ${kette.grund} Es wird nichts eingelesen.`);

  // 4. Belege
  const dateien = json.beleg_dateien ?? {};
  for (const b of bh.belege ?? []) {
    const pfad = dateien[b.id];
    if (!pfad || !summen.has(pfad)) throw new Error(`Der Beleg „${b.name}“ fehlt im Archiv.`);
    if (summen.get(pfad) !== b.sha256) throw new Error(`Der Beleg „${b.name}“ ist nicht mehr derselbe wie beim Ablegen.`);
  }

  return {
    bh,
    dateien,
    info: {
      name: bh.name,
      erstellt_am: json.erstellt_am,
      app_version: json.app_version,
      buchungen: (bh.journal ?? []).length,
      belege: (bh.belege ?? []).length,
      angelegt_am: bh.angelegt_am,
      pruefsumme: await sha256Hex(summenBytes),
    },
  };
}

/** Neuer zufälliger Beleg-Schlüssel (64 Hexzeichen) aus dem Zufallsgenerator der Web-Krypto. */
export function neuerSchluessel() {
  const z = crypto.getRandomValues(new Uint8Array(32));
  return [...z].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Die Daten für die neue Buchhaltung. Das Journal bleibt unverändert; neu
 * sind nur Beleg-Schlüssel, ein Protokolleintrag und die Markierung
 * „Einlesen läuft“ (wird nach dem letzten Beleg entfernt).
 */
export function wiederherstellen({ bh, info }, { jetzt, appVersion, schluessel, ordner = "" }) {
  const d = normalisieren(bh);
  d.beleg_schluessel = schluessel;
  // Eingelesen = ungekoppelt (ein Archiv enthält keinen Kopplungs-Schlüssel).
  d.kopplungen = [];
  d.protokoll = [...d.protokoll, { wann: jetzt, was: "aus_archiv", neu: `Archiv vom ${String(info.erstellt_am ?? "").slice(0, 10)}`, app_version: appVersion }];
  // Das eingelesene Archiv selbst ist eine gültige Sicherung genau dieses
  // Stands – also in „Bisherige Archive“ eintragen. Sonst würde die App
  // direkt nach dem Einlesen „Noch kein Archiv“ melden.
  d.archive = [...(d.archive ?? []), {
    wann: info.erstellt_am, bis_lfdnr: info.buchungen, belege: info.belege, pruefsumme: info.pruefsumme,
    ort: ordner.split(/[\\/]/).slice(0, -1).join("\\"), pfad: ordner, eingelesen: true,
  }];
  d.einlesen_offen = { archiv_pruefsumme: info.pruefsumme, seit: jetzt, belege: info.belege };
  return d;
}

/** Nach dem letzten Beleg: Markierung entfernen. */
export function einlesenFertig(bh) {
  const { einlesen_offen: _weg, ...rest } = bh;
  return rest;
}

/**
 * Belege aus dem Archiv neu verschlüsselt ablegen – mit ihrer alten Kennung.
 * Schon vorhandene (beim Fortsetzen) werden übersprungen. Jeder Beleg wird
 * vor dem Ablegen noch einmal nachgerechnet.
 */
export async function belegeUebernehmen({ bh, dateien }, { lesen, ablegen, fortschritt = () => {} }) {
  const belege = bh.belege ?? [];
  let neu = 0;
  for (let i = 0; i < belege.length; i++) {
    const b = belege[i];
    fortschritt(`Beleg ${i + 1} von ${belege.length} …`);
    const bytes = await lesen(dateien[b.id]);
    if ((await sha256Hex(bytes)) !== b.sha256) throw new Error(`Der Beleg „${b.name}“ hat sich während des Einlesens verändert.`);
    if (await ablegen(b.id, bytes)) neu++;
  }
  return neu;
}

/** Gibt es schon eine offene Buchhaltung, die aus genau diesem Archiv stammt oder gleich heißt? */
export function schonDa(offen, info) {
  const fortsetzen = offen.find((o) => o.daten.einlesen_offen?.archiv_pruefsumme === info.pruefsumme);
  const gleich = offen.find((o) => o.daten.name === info.name && o.daten.angelegt_am === info.angelegt_am);
  return { fortsetzen, gleich };
}
