// Ein Konto für alle Programme (K2, CLAUDE.md Grundprinzip 5) – reine Logik
// ohne Fenster, darum mit `npm test` prüfbar (tests/verbindungen-test.mjs).
//
// Was hier passiert („Antrag 3000 auch verbinden“, Konto-Konzept §4.1;
// genauso für Brainstorm 3000, sichtbar erst mit BRAINSTORM_FREIGESCHALTET):
//   1. Dispo fragt den Team-Server, zu welchem Konto es gehört und welche
//      Programme auf DIESEM Computer schon verbunden sind (konto_lesen).
//   2. Fehlt Antrag 3000 und hat dieser Computer das Team gegründet, holt Dispo
//      einen Einmal-Code für genau Antrag 3000 (programm_code, 24 Stunden).
//   3. Dispo legt den Code verschlüsselt ins Postfach von Antrag 3000 – mit dem
//      Schlüssel der Kopplung, die es schon gibt (antrag_konto_code_ablegen).
//   4. Antrag 3000 fragt „Auch verbinden?“, macht sich nach dem Klick einen
//      EIGENEN Schlüssel und löst den Code ein (das baut Antrag selbst, K2b).
//
// WAS NIE MITGEHT: Dispos Ausweis, sein Passwort und der Team-Schlüssel des
// Plans. Der Code taugt nur dafür, dass der Server Antrag 3000 einen eigenen
// Ausweis ausstellt – Antrag sieht damit nie Dispo-Daten. Rust prüft das
// Manifest noch einmal (postfach.rs konto_code_pruefen).
//
// STUFE: Nichts hiervon wird gespeichert; die Konto-Angaben werden nur
// angezeigt. Der Code liegt nur verschlüsselt im Postfach-Ordner.

import { ausweis } from "./team.js";
import * as vb from "./verbindungen.js";

export const FORMAT_CODE = "konto-programm-code";
/** Programme, die zu einem Konto gehören können (Papierkram nie). */
export const PROGRAMME = ["antrag", "dispo", "brainstorm"];
export const PROGRAMM_NAME = { antrag: "Antrag 3000", dispo: "Dispo 3000", brainstorm: "Brainstorm 3000" };

const TEXT_MAX = 200;
const text = (v) => (typeof v === "string" ? [...v].slice(0, TEXT_MAX).join("") : "");

/**
 * Antwort von GET /api/konto in gesunder Form – wirft, wenn sie unbrauchbar ist.
 * @param {string} json
 */
export function kontoPruefen(json) {
  let v;
  try {
    v = JSON.parse(json);
  } catch {
    throw new Error("Die Antwort des Servers zum Konto war nicht lesbar.");
  }
  if (!v || typeof v !== "object" || !text(v.kennung)) throw new Error("Die Antwort des Servers zum Konto war nicht lesbar.");
  return {
    kennung: text(v.kennung),
    name: text(v.name),
    computer: text(v.computer),
    gruender: v.gruender === true,
    programme: Array.isArray(v.programme) ? PROGRAMME.filter((p) => v.programme.includes(p)) : [],
    app: PROGRAMME.includes(v.app) ? v.app : "",
  };
}

/** Die Programme, die Dispo dazuholen kann, mit ihrer Kopplung und ihrem Postfach-Befehl. */
const ZIELE = {
  antrag: { kopplung: (d) => vb.antragVon(d), ablegen: "antrag_konto_code_ablegen" },
  brainstorm: { kopplung: (d) => vb.brainstormVon(d), ablegen: "brainstorm_konto_code_ablegen" },
};
function ziel(app) {
  const z = ZIELE[app];
  if (!z) throw new Error("Dieses Programm kann nicht ins Team geholt werden.");
  return z;
}

/**
 * Was die Karte eines Programms über das Team sagt.
 * -> { zustand, text }
 *   zustand: "kein-team" | "nicht-gekoppelt" | "unbekannt" | "verbunden" | "anbieten" | "nur-gruender"
 * @param {any} daten  Planung
 * @param {ReturnType<typeof kontoPruefen> | null} konto  null = (noch) nicht gefragt
 * @param {"antrag" | "brainstorm"} app
 */
export function kontoStand(daten, konto, app = "antrag") {
  const name = PROGRAMM_NAME[app];
  if (!daten?.team?.ausweis_pem) return { zustand: "kein-team", text: "" };
  if (ziel(app).kopplung(daten)?.status !== vb.GEKOPPELT) return { zustand: "nicht-gekoppelt", text: "" };
  if (!konto) return { zustand: "unbekannt", text: "" };
  const team = konto.name ? `„${konto.name}“` : "dieses Teams";
  if (konto.programme.includes(app)) {
    return { zustand: "verbunden", text: `Gleiches Konto ✓ – ${name} ist auf diesem Computer im Team ${team}.` };
  }
  if (!konto.gruender) {
    return {
      zustand: "nur-gruender",
      text: `${name} ist noch nicht im Team ${team}. Dazuholen geht nur auf dem Computer, der das Team gegründet hat.`,
    };
  }
  return { zustand: "anbieten", text: `${name} ist noch nicht im Team ${team}.` };
}

/** Für die Karte „Antrag 3000“ (K2a). */
export const antragKontoStand = (daten, konto) => kontoStand(daten, konto, "antrag");

/**
 * Manifest für das Postfach des anderen Programms (genau diese Felder; Rust
 * prüft dieselbe Liste).
 * @param {{ code: any, konto: ReturnType<typeof kontoPruefen>, team: any, server: string, jetzt: string, app?: "antrag" | "brainstorm" }} p
 */
export function codeManifest({ code, konto, team, server, jetzt, app = "antrag" }) {
  ziel(app);
  if (!code || typeof code.token !== "string" || !/^[A-Za-z0-9]{1,200}$/.test(code.token)) {
    throw new Error("Der Server hat keinen gültigen Code geliefert.");
  }
  if (typeof code.service_ca_pem !== "string" || !code.service_ca_pem.includes("BEGIN CERTIFICATE")) {
    throw new Error("Der Server hat keinen gültigen Code geliefert.");
  }
  return {
    format: FORMAT_CODE,
    version: 1,
    fuer_app: app,
    von_app: "dispo",
    token: code.token,
    ablauf: text(code.ablauf),
    service_ca_pem: code.service_ca_pem,
    server: text(server),
    adresse: text(team.adresse),
    konto_kennung: konto.kennung,
    team_name: konto.name,
    geraet_name: text(team.geraet_name),
    erstellt_am: text(jetzt),
    dateien: [],
  };
}

/**
 * Konto beim Server nachfragen. Wirft offline.
 * @param {any} daten
 * @param {(befehl: string, args?: any) => Promise<any>} aufruf
 */
export async function kontoLesen(daten, aufruf) {
  const team = daten?.team;
  if (!team?.ausweis_pem) throw new Error("Diese Planung ist mit keinem Team verbunden.");
  return kontoPruefen(await aufruf("konto_lesen", ausweis(team)));
}

/**
 * „… auch verbinden“: Code holen und ins Postfach des Programms legen.
 * -> { konto, ablauf }  (ablauf = bis wann der Code gilt)
 * @param {{ daten: any, aufruf: (befehl: string, args?: any) => Promise<any>, server: string, jetzt: string, app?: "antrag" | "brainstorm" }} p
 */
export async function dazuholen({ daten, aufruf, server, jetzt, app = "antrag" }) {
  const z = ziel(app);
  const name = PROGRAMM_NAME[app];
  const kopplung = z.kopplung(daten);
  if (kopplung?.status !== vb.GEKOPPELT) throw new Error(`Koppel diese Planung zuerst mit ${name}.`);
  const konto = await kontoLesen(daten, aufruf);
  const stand = kontoStand(daten, konto, app);
  if (stand.zustand === "verbunden") throw new Error(`${name} ist auf diesem Computer schon mit dem Team verbunden.`);
  if (stand.zustand === "nur-gruender") throw new Error("Ein Programm dazuholen geht nur auf dem Computer, der das Team gegründet hat.");
  let code;
  try {
    code = JSON.parse(await aufruf("programm_code", { ...ausweis(daten.team), app }));
  } catch (e) {
    if (e instanceof SyntaxError) throw new Error("Der Server hat keinen gültigen Code geliefert.");
    throw e;
  }
  const manifest = codeManifest({ code, konto, team: daten.team, server, jetzt, app });
  await aufruf(z.ablegen, {
    kopplungId: kopplung.kopplung_id,
    schluessel: kopplung.schluessel,
    manifest: JSON.stringify(manifest),
  });
  return { konto, ablauf: manifest.ablauf };
}

/** Für die Karte „Antrag 3000“ (K2a). */
export const antragDazuholen = (p) => dazuholen({ ...p, app: "antrag" });
