// Geteilte Projekte abgleichen (Schritt B7d-3) – der Ablauf ohne Fenster, mit
// `npm test` prüfbar. Verschlossen und gesendet wird in Rust (ablage.rs).
//
// GRUNDSATZ (CLAUDE.md, Grundprinzip 6): Ein Projekt geht erst ins Netz, wenn
// die Person es ausdrücklich teilt (projektTeilen). Alles hier fasst nur
// Projekte mit `teilen` an; die übrigen kommen in keinem Aufruf vor.
//
// Gespeichert im Tresor, alles STUFE 1 (teilen.js nimmt nichts davon mit):
//   daten.brainstorm_schluessel  { id, wert }  Schlüssel des Teams, damit öffnet
//                                es Projekte, die „mit dem ganzen Team“ geteilt sind
//   daten.geteilt_weg            Kennungen, die hier nicht wieder auftauchen sollen
//   daten.live_name              Name für die anderen beim gleichzeitigen Arbeiten
//   projekt.teilen { art, schluessel, angaben, seit, stand, zustand, geteilt_am }
//     angaben  gemerktes Angaben-Dokument (abgleich.js)
//     seit     bis zu welcher Nummer die Stände der anderen übernommen sind
//     stand    Fingerabdruck des zuletzt gesendeten eigenen Stands
//     zustand  "beginnt"     geteilt, aber noch nicht beim Server angekommen
//              "laeuft"
//              "beendet"     jemand hat das Teilen beendet, hier bleibt eine Kopie
//              "ausgesperrt" neu verschlossen, ohne neue Einladung geht nichts
//
// EINE RUNDE (runde) je Organisation: Liste holen -> Neues der anderen
// übernehmen -> eigenen Stand senden, wenn er sich geändert hat. Weil jeder
// Stand alles enthält, was ein Rechner kennt, kommt die Sache von selbst zur Ruhe.
import { ProjektAngaben, uebernehmen, zusammenfuehren } from "./abgleich.js";
import { ausText, zuText } from "./blattinhalt.js";
import { mitBildSchluessel, NAME_MAX, nameBereinigen } from "./brainstorm.js";
import { neueId } from "./kennung.js";
import { teamVon } from "./team.js";
import { standLesen, standPaket, TEILEN_ARTEN } from "./teilen.js";

// Feste Wörter aus ablage.rs
const NICHT_GETEILT = "nicht_geteilt";
const ANDERER_SCHLUESSEL = "anderer_schluessel";

/**
 * Schalter: Solange aus, fragt Brainstorm nie nach geteilten Projekten und
 * zeigt nichts davon. Erst einschalten, wenn B7d bis B7f fertig sind.
 */
export const TEILEN_FREIGESCHALTET = false;

export const wort = (e) => e?.message ?? String(e);
const schluesselOk = (s) => /^[0-9a-f]{32}$/.test(s?.id ?? "") && /^[0-9a-f]{64}$/.test(s?.wert ?? "");
export const nurSchluessel = (s) => ({ id: s.id, wert: s.wert });

/** Die Teilen-Angaben eines Projekts – oder null, wenn es nicht geteilt ist. */
export function teilenVon(projekt) {
  const t = projekt?.teilen;
  return t && typeof t === "object" && schluesselOk(t.schluessel) && TEILEN_ARTEN.some((a) => a.wert === t.art) ? t : null;
}
/** Wird das Projekt gerade abgeglichen? */
export const laeuft = (projekt) => ["beginnt", "laeuft"].includes(teilenVon(projekt)?.zustand);

/** Unter diesem Namen sehen einen die anderen beim gleichzeitigen Arbeiten. Ohne eigenen Namen: wie der Computer im Team heißt. */
export const liveName = (daten) => daten.live_name || teamVon(daten)?.geraet_name || "Jemand";

/** Angaben für die stehende Leitung (live.js), frisch aus den Daten – der Ausweis wird ab und zu erneuert. */
export function liveAngaben(daten, id) {
  const p = projektVon(daten, id);
  if (!laeuft(p)) throw new Error("Dieses Projekt ist nicht geteilt.");
  return { zugang: zugangVon(daten), schluessel: nurSchluessel(p.teilen.schluessel), name: liveName(daten) };
}

/** Beim Einlesen einer Sicherung: Die Kopie ist nicht geteilt, Schlüssel fallen weg. */
export function ohneTeilen(daten) {
  const { brainstorm_schluessel: _s, geteilt_weg: _w, ...rest } = daten;
  return { ...rest, projekte: daten.projekte.map(({ teilen: _t, gast: _g, ...p }) => p) };
}

/** Vor dem Löschen hier: Merken, dass dieses geteilte Projekt nicht von selbst wiederkommen soll. */
export const nichtWieder = (daten, id) =>
  teilenVon(projektVon(daten, id)) ? { ...daten, geteilt_weg: [...new Set([...(daten.geteilt_weg ?? []), id])] } : daten;

export const zugangVon = (daten) => {
  const t = teamVon(daten);
  return t && { adresse: t.adresse, ausweis_pem: t.ausweis_pem };
};
export const projektVon = (daten, id) => daten.projekte.find((p) => p.id === id);

/** Nur `teilen` ändern – und nur, solange es noch dasselbe Teilen ist. */
const teilenSetzen = (id, schluesselId, felder) => (d) => ({
  ...d,
  projekte: d.projekte.map((p) => (p.id === id && p.teilen?.schluessel?.id === schluesselId ? { ...p, teilen: { ...p.teilen, ...felder } } : p)),
});

/**
 * Braucht Teilen ein Passwort für die Organisation? WARUM ja: Ohne Passwort
 * liegen die Schlüssel geteilter Projekte praktisch offen in der Datei, und
 * das betrifft dann auch die Arbeit der anderen. (Entscheidung des Nutzers, 26.12.2026.)
 */
export const PASSWORT_PFLICHT = true;

/** Paket samt Fingerabdruck. `angaben` ist danach auf dem Stand des Projekts. */
async function packen(projekt, gemerkt) {
  const a = new ProjektAngaben(gemerkt);
  a.ausProjekt(projekt);
  const angaben = a.inhalt();
  const { kopf, teile } = standPaket(projekt, angaben);
  const text = { kopf: JSON.stringify(kopf), teile: teile.map(zuText) };
  const summe = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(text))));
  return { ...text, angaben, stand: Array.from(summe, (x) => x.toString(16).padStart(2, "0")).join("") };
}

/** Schlüssel des Teams; der erste Rechner, der fürs ganze Team teilt, legt ihn an. */
async function teamSchluessel({ zugang, lesen, aufruf, speichern }) {
  const EINLADEN = "In deinem Team gibt es schon einen Brainstorm-Schlüssel. Lass dich von jemandem einladen, der ihn hat, dann kannst du mit dem ganzen Team teilen.";
  const beimServer = JSON.parse(await aufruf("teilen_team_lesen", { zugang })).team_schluessel_id;
  let s = lesen().brainstorm_schluessel;
  if (beimServer) {
    if (s?.id !== beimServer) throw new Error(EINLADEN);
    return s;
  }
  if (!schluesselOk(s)) {
    s = nurSchluessel(await aufruf("teilen_schluessel_neu"));
    // Erst merken, dann festhalten: Sonst könnte ihn nach einem Absturz niemand mehr benutzen.
    await speichern((d) => ({ ...d, brainstorm_schluessel: s }));
  }
  try {
    await aufruf("teilen_team_festhalten", { zugang, schluesselId: s.id });
  } catch (e) {
    if (wort(e) !== ANDERER_SCHLUESSEL) throw e;
    // Jemand war in derselben Sekunde schneller. Unser Schlüssel hat noch nichts verschlossen.
    await speichern(({ brainstorm_schluessel: _s, ...d }) => d);
    throw new Error(EINLADEN);
  }
  return s;
}

const anmelden = (p, zugang, team, aufruf) =>
  aufruf("teilen_projekt_setzen", { zugang, projekt: p.id, schluessel: nurSchluessel(p.teilen.schluessel), teamSchluessel: p.teilen.art === "team" ? nurSchluessel(team) : null });

/**
 * „Teilen“ (erst nach dem Klick aufrufen). Klappt das Senden nicht, bleibt das
 * Projekt auf „beginnt“ und die nächste Runde versucht es weiter.
 * @param {object} o
 * @param {() => object} o.lesen  die Organisation, wie sie JETZT gespeichert ist
 * @param {(cmd: string, args?: object) => Promise<any>} o.aufruf  invoke (im Test eine Attrappe)
 * @param {(fn: (daten: object) => object) => Promise<void>} o.speichern
 */
export async function projektTeilen({ projektId, art, lesen, aufruf, speichern, jetzt }) {
  const zugang = zugangVon(lesen());
  if (!zugang) throw new Error("Zum Teilen muss Brainstorm mit einem Team verbunden sein.");
  if (!TEILEN_ARTEN.some((a) => a.wert === art)) throw new Error("Diese Art zu teilen gibt es nicht.");
  const p = projektVon(lesen(), projektId);
  if (!p) throw new Error("Dieses Projekt gibt es nicht mehr.");
  if (laeuft(p)) throw new Error("Dieses Projekt ist schon geteilt.");
  // Eine alte Kopie darf das laufende Projekt der anderen nicht verdrängen: Ein
  // neuer Schlüssel unter derselben Kennung sperrte sie alle aus.
  if (JSON.parse(await aufruf("teilen_liste", { zugang })).projekte.some((x) => x.projekt === projektId)) {
    throw new Error("Dieses Projekt teilt gerade schon jemand anderes aus deinem Team. Auf der Seite „Verbindungen“ kannst du es holen oder eine Einladung annehmen.");
  }
  const team = art === "team" ? await teamSchluessel({ zugang, lesen, aufruf, speichern }) : null;
  const schluessel = nurSchluessel(await aufruf("teilen_schluessel_neu"));
  const teilen = { art, schluessel, angaben: "", seit: 0, stand: "", zustand: "beginnt", geteilt_am: jetzt };
  await speichern((d) => ({ ...d, projekte: d.projekte.map((x) => (x.id === projektId ? { ...x, teilen } : x)) }));
  await anmelden({ id: projektId, teilen }, zugang, team, aufruf);
  await speichern(teilenSetzen(projektId, schluessel.id, { zustand: "laeuft" }));
}

/** „Teilen beenden“: erst beim Server löschen, dann hier vergessen. Das Projekt selbst bleibt. */
export async function teilenBeenden({ projektId, lesen, aufruf, speichern }) {
  const zugang = zugangVon(lesen());
  if (laeuft(projektVon(lesen(), projektId))) {
    if (!zugang) throw new Error("Brainstorm ist nicht mehr mit dem Team verbunden. Darum lässt sich das Projekt auf dem Server nicht löschen.");
    await aufruf("teilen_beenden", { zugang, projekt: projektId });
  }
  await speichern((d) => ({ ...d, projekte: d.projekte.map((x) => {
    if (x.id !== projektId) return x;
    const { teilen: _t, gast: _g, ...p } = x;
    return p;
  }) }));
}

// ---- Einladungen (verschlossen und als Datei gespeichert in einladung.rs) ----

/** Einladung zu einem Projekt oder (projektId null) zu allem, was mit dem ganzen Team geteilt ist. */
export function einladungFuer(daten, projektId = null) {
  const team = teamVon(daten);
  const p = projektId && projektVon(daten, projektId);
  const schluessel = projektId ? laeuft(p) && teilenVon(p).schluessel : daten.brainstorm_schluessel;
  if (!team || !schluesselOk(schluessel)) throw new Error("Dazu lässt sich gerade keine Einladung erstellen.");
  return { fuer: projektId ? "projekt" : "team", konto: team.konto_kennung, projekt: projektId ?? "", name: projektId ? p.name : daten.name, schluessel: nurSchluessel(schluessel) };
}

/** Vorhandenes, nicht (mehr) geteiltes Projekt zur eigenen Kopie machen, damit das geteilte daneben Platz hat. */
const alsKopie = (id) => (d) => ({
  ...d,
  geteilt_weg: (d.geteilt_weg ?? []).filter((x) => x !== id),
  projekte: d.projekte.map((x) => {
    if (x.id !== id) return x;
    const { teilen: _t, gast: _g, ...p } = x;
    return { ...p, id: neueId(), name: nameBereinigen(`${p.name.slice(0, NAME_MAX - 15)} (eigene Kopie)`) };
  }),
});

/**
 * Einladung annehmen (nach dem Klick). -> Name dessen, wozu man jetzt Zugang hat
 * @param {{fuer: string, konto: string, projekt: string, name: string, schluessel: object}} o.einladung  aus einladung.rs, geprüft
 */
export async function einladungAnnehmen({ einladung: e, lesen, aufruf, speichern, jetzt }) {
  const zugang = zugangVon(lesen());
  if (!zugang) throw new Error("Verbinde Brainstorm zuerst mit dem Team, dann kannst du die Einladung annehmen.");
  if (teamVon(lesen()).konto_kennung !== e.konto) throw new Error("Diese Einladung gehört zu einem anderen Team als dem, mit dem Brainstorm hier verbunden ist.");
  if (!schluesselOk(e.schluessel)) throw new Error("Die Einladung ist beschädigt. Bitte lass dir eine neue geben.");
  const ALT = "Diese Einladung gilt nicht mehr. Bitte lass dir eine neue geben.";
  if (e.fuer === "team") {
    if (JSON.parse(await aufruf("teilen_team_lesen", { zugang })).team_schluessel_id !== e.schluessel.id) throw new Error(ALT);
    await speichern((d) => ({ ...d, brainstorm_schluessel: nurSchluessel(e.schluessel) }));
    return e.name;
  }
  const da = projektVon(lesen(), e.projekt);
  if (laeuft(da) && da.teilen.schluessel.id === e.schluessel.id) return e.name;
  const eintrag = JSON.parse(await aufruf("teilen_liste", { zugang })).projekte.find((x) => x.projekt === e.projekt);
  if (eintrag?.schluessel_id !== e.schluessel.id) throw new Error(ALT);
  const projekt = await erstesMal(eintrag, "eingeladen", nurSchluessel(e.schluessel), zugang, { aufruf, jetzt });
  if (!projekt) throw new Error("Dieses Projekt ist noch nicht vollständig beim Server angekommen. Versuch es in einer Minute noch einmal.");
  // Was hier schon liegt, bleibt als eigene Kopie: Privates geht nicht von selbst zu den anderen.
  await speichern((d) => {
    const frei = alsKopie(e.projekt)(d);
    return { ...frei, projekte: [...frei.projekte, projekt] };
  });
  return e.name;
}

/** Projekte des Teams, die hier fehlen (gelöscht oder nur noch als eigene Kopie da), doch wieder holen. */
export const wiederHolen = (ids, speichern) => speichern((d) => ids.reduce((x, id) => (laeuft(projektVon(x, id)) ? x : alsKopie(id)(x)), d));

/**
 * „Neu verschließen“ für „nur Eingeladene“: neuer Schlüssel, der Server vergisst
 * die alten Pakete. Wer weiter dabei sein soll, braucht eine neue Einladung.
 */
export async function neuVerschliessen({ projektId, lesen, aufruf, speichern }) {
  const t = teilenVon(projektVon(lesen(), projektId));
  if (!laeuft(projektVon(lesen(), projektId)) || t.art !== "eingeladen") throw new Error("Das geht nur bei einem Projekt, das du mit Eingeladenen teilst.");
  const zugang = zugangVon(lesen());
  if (!zugang) throw new Error("Brainstorm ist nicht mehr mit dem Team verbunden.");
  const neu = nurSchluessel(await aufruf("teilen_schluessel_neu"));
  await speichern(teilenSetzen(projektId, t.schluessel.id, { schluessel: neu, seit: 0, stand: "", zustand: "beginnt" }));
  await anmelden(projektVon(lesen(), projektId), zugang, null, aufruf);
  await speichern(teilenSetzen(projektId, neu.id, { zustand: "laeuft" }));
}

/** Kurz, wie es um das Teilen steht (Projektseite und Übersicht). */
export function teilenText(projekt) {
  const t = teilenVon(projekt);
  if (!t || t.zustand === "beendet" || t.zustand === "ausgesperrt") return "nur auf diesem Computer";
  return t.art === "team" ? "geteilt mit dem ganzen Team" : "geteilt mit Eingeladenen";
}

/**
 * Stände der anderen ab Nummer `seit`. Der Server darf sie in Portionen schicken
 * (älteste zuerst), darum weiterfragen, bis alles aus der Liste da ist.
 */
export async function staendeHolen(eintrag, projekt, schluessel, zugang, aufruf, seit = 0) {
  const bis = Math.max(0, ...eintrag.staende.filter((s) => !s.eigen).map((s) => s.nr));
  const alle = [];
  while (seit < bis) {
    const teil = await aufruf("teilen_staende_holen", { zugang, projekt, schluessel, seit });
    const weiter = Math.max(seit, ...teil.map((s) => s.nr));
    if (weiter === seit) break; // nichts (mehr) da, z. B. inzwischen gelöscht
    alle.push(...teil);
    seit = weiter;
  }
  return alle;
}

/** Neues der anderen holen und übernehmen. */
async function holen(p, zugang, eintrag, { lesen, aufruf, speichern, einspielen, gesehen, jetzt }) {
  const t = p.teilen;
  const neue = eintrag.staende.filter((s) => !s.eigen && s.nr > t.seit && !gesehen.has(`${p.id}:${s.nr}`));
  if (!neue.length) return { geholt: false, fehler: [] };
  const antwort = await staendeHolen(eintrag, p.id, nurSchluessel(t.schluessel), zugang, aufruf, t.seit);
  const gute = [], fehler = [];
  let seit = t.seit, luecke = false;
  for (const s of antwort) {
    const marke = `${p.id}:${s.nr}`;
    if (gesehen.has(marke)) {
      luecke = true;
      continue;
    }
    try {
      if (s.fehler) throw new Error(s.fehler);
      const f = standLesen(JSON.parse(s.kopf), s.teile.map(ausText));
      // Zur Probe zusammenführen: Ein kaputter Stand darf die guten nicht aufhalten.
      zusammenfuehren(p, t.angaben, [f], jetzt());
      gute.push(f);
    } catch (e) {
      // Bis zum Neustart nicht noch einmal holen. Danach schon: Vielleicht
      // versteht ihn eine neuere Brainstorm-Version.
      fehler.push(wort(e));
      luecke = true;
    }
    // Hinter einem kaputten Stand bleibt `seit` stehen; was danach kam, ist bis
    // zum Neustart hier vermerkt.
    if (luecke) gesehen.add(marke);
    else seit = s.nr;
  }
  // Offene Blätter zuerst, sonst überschriebe ihr nächstes Speichern das Neue.
  if (gute.length) einspielen(p.id, gute);
  await speichern((d) => {
    const q = projektVon(d, p.id);
    if (!laeuft(q) || q.teilen.schluessel.id !== t.schluessel.id) return d;
    const r = gute.length ? zusammenfuehren(q, q.teilen.angaben, gute, jetzt()) : { projekt: q, angaben: q.teilen.angaben };
    return { ...d, projekte: d.projekte.map((x) => (x === q ? { ...r.projekt, teilen: { ...q.teilen, angaben: r.angaben, seit } } : x)) };
  });
  // Noch einmal für Blätter, die während des Speicherns aufgegangen sind.
  // Doppelt schadet nicht: Schon Bekanntes ändert nichts.
  if (gute.length) einspielen(p.id, gute);
  return { geholt: gute.length > 0, fehler };
}

/** Eigenen Stand senden, wenn er sich seit dem letzten Mal geändert hat. */
async function schicken(id, zugang, { lesen, aufruf, speichern }) {
  const p = projektVon(lesen(), id);
  if (!laeuft(p)) return false;
  const t = p.teilen;
  const paket = await packen(p, t.angaben);
  if (paket.stand === t.stand) return false;
  // Angaben zuerst merken: Sie müssen bei uns dieselben sein wie beim Server.
  if (paket.angaben !== t.angaben) await speichern(teilenSetzen(id, t.schluessel.id, { angaben: paket.angaben }));
  await aufruf("teilen_stand_senden", { zugang, projekt: id, schluessel: nurSchluessel(t.schluessel), kopf: paket.kopf, teile: paket.teile });
  await speichern(teilenSetzen(id, t.schluessel.id, { stand: paket.stand }));
  return true;
}

// ---- Bilder (B7e) ----
// Auf den Blättern steht nur die Kennung eines Bildes. Das Bild selbst reist als
// eigenes Paket, einmal hin und nie wieder. Je Runde nur wenige, damit der
// Abgleich flott bleibt und der Server nicht bremst (30 Sendungen je Minute).
export const BILDER_HOCH = 4;
export const BILDER_RUNTER = 10;

/**
 * Fehlende Bilder eines Projekts (oder Gastraums) holen, eigene senden. Gesendet
 * wird nur, was in `ziel.bilder` steht: was auf einem Blatt DIESES Projekts liegt.
 * @param {{id: string, schluessel: object, bilder: string[]}} ziel
 * @returns {Promise<{neu: string[], offen: number, fehler: string}>}  neu: hier angekommen; offen: noch unterwegs
 */
export async function bilderAbgleichen({ id, schluessel, bilder }, zugang, { lesen, aufruf, speichern, org, bilderStand }) {
  const erg = { neu: [], offen: 0, fehler: "" };
  // bilderStand: "Schlüssel/Bild" -> true (liegt hier und beim Server) | Zahl der Fehlversuche
  const marke = (b) => `${schluessel.id}/${b}`;
  const alle = [...new Set(bilder)].filter((b) => /^[0-9a-f]{16}$/.test(b) && bilderStand.get(marke(b)) !== true);
  if (!alle.length) return erg;
  // Was schon öfter nicht ging, kommt zuletzt dran und hält die übrigen nicht auf.
  alle.sort((a, b) => (bilderStand.get(marke(a)) ?? 0) - (bilderStand.get(marke(b)) ?? 0));
  const da = new Set(await aufruf("bilder_da", { org, ids: alle }));
  const dort = new Set(await aufruf("teilen_bilder_liste", { zugang, projekt: id }));
  if (!lesen().bildschluessel) await speichern(mitBildSchluessel);
  const a = { zugang, projekt: id, schluessel, org, bildschluessel: lesen().bildschluessel };
  let hoch = BILDER_HOCH, runter = BILDER_RUNTER;
  for (const bild of alle) {
    const hier = da.has(bild), beimServer = dort.has(bild);
    if (hier && beimServer) {
      bilderStand.set(marke(bild), true);
      continue;
    }
    erg.offen++;
    // Fehlt es überall, kommt es, sobald der Computer wieder da ist, der es hat.
    if ((!hier && !beimServer) || (hier ? hoch-- : runter--) <= 0) continue;
    try {
      await aufruf(hier ? "teilen_bild_senden" : "teilen_bild_holen", { ...a, bild });
      bilderStand.set(marke(bild), true);
      erg.offen--;
      if (!hier) erg.neu.push(bild);
    } catch (e) {
      if (wort(e) === ANDERER_SCHLUESSEL) throw e;
      bilderStand.set(marke(bild), (bilderStand.get(marke(bild)) ?? 0) + 1);
      if (wort(e) !== NICHT_GETEILT) erg.fehler ||= wort(e);
    }
  }
  return erg;
}

/** Ein eigenes geteiltes Projekt abgleichen. */
async function abgleichen(id, zugang, liste, o) {
  let p = projektVon(o.lesen(), id);
  const team = o.lesen().brainstorm_schluessel;
  let eintrag = liste.projekte.find((x) => x.projekt === id);
  if (p.teilen.zustand === "beginnt") {
    await anmelden(p, zugang, team, o.aufruf);
    await o.speichern(teilenSetzen(id, p.teilen.schluessel.id, { zustand: "laeuft" }));
    eintrag = { schluessel_id: p.teilen.schluessel.id, staende: [] };
  } else if (!eintrag) {
    await o.speichern(teilenSetzen(id, p.teilen.schluessel.id, { zustand: "beendet" }));
    return { geholt: false, fehler: [] };
  } else if (eintrag.schluessel_id !== p.teilen.schluessel.id) {
    // Neu verschlossen. Fürs ganze Team liegt der neue Schlüssel beim Server.
    if (p.teilen.art !== "team" || !eintrag.schluessel_paket || !schluesselOk(team)) {
      await o.speichern(teilenSetzen(id, p.teilen.schluessel.id, { zustand: "ausgesperrt" }));
      return { geholt: false, fehler: [] };
    }
    const neu = nurSchluessel(await o.aufruf("teilen_schluessel_oeffnen", { paket: eintrag.schluessel_paket, teamSchluessel: nurSchluessel(team), projekt: id }));
    await o.speichern(teilenSetzen(id, p.teilen.schluessel.id, { schluessel: neu, seit: 0, stand: "" }));
  }
  p = projektVon(o.lesen(), id);
  const r = await holen(p, zugang, eintrag, o);
  // Bilder vor dem Stand: So liegt ein neues Bild meist schon beim Server, wenn
  // die anderen es auf dem Blatt sehen. Klappt es nicht, geht der Stand trotzdem.
  const q = projektVon(o.lesen(), id);
  const bilder = !laeuft(q) ? { neu: [], offen: 0, fehler: "" } : await bilderAbgleichen({ id, schluessel: nurSchluessel(q.teilen.schluessel), bilder: q.blaetter.flatMap((b) => b.bilder ?? []) }, zugang, o).catch((e) => ({ neu: [], offen: 0, fehler: wort(e) }));
  await schicken(id, zugang, o);
  return { ...r, bilder };
}

/** Ein geteiltes Projekt zum ersten Mal holen. -> Projekt samt `teilen`, oder null, solange nichts da ist */
async function erstesMal(eintrag, art, schluessel, zugang, { aufruf, jetzt }) {
  const id = eintrag.projekt;
  const antwort = await staendeHolen(eintrag, id, schluessel, zugang, aufruf);
  const gute = antwort.filter((s) => !s.fehler).map((s) => standLesen(JSON.parse(s.kopf), s.teile.map(ausText)));
  if (!gute.length) return null;
  const u = uebernehmen(id, gute, jetzt());
  const paket = await packen(u.projekt, u.angaben);
  return { ...u.projekt, teilen: { art, schluessel, angaben: paket.angaben, seit: Math.max(...antwort.map((s) => s.nr)), stand: paket.stand, zustand: "laeuft", geteilt_am: jetzt() } };
}

/** Ein Projekt, das jemand mit dem ganzen Team teilt, von selbst dazunehmen. */
async function dazu(eintrag, zugang, o) {
  const id = eintrag.projekt;
  const schluessel = nurSchluessel(await o.aufruf("teilen_schluessel_oeffnen", { paket: eintrag.schluessel_paket, teamSchluessel: nurSchluessel(o.lesen().brainstorm_schluessel), projekt: id }));
  const projekt = await erstesMal(eintrag, "team", schluessel, zugang, o);
  if (projekt) await o.speichern((d) => (projektVon(d, id) ? d : { ...d, projekte: [...d.projekte, projekt] }));
  return !!projekt;
}

/**
 * Eine Runde Abgleich für eine Organisation. Immer nur eine zur selben Zeit.
 * @param {object} o  lesen, aufruf, speichern wie bei projektTeilen, dazu:
 * @param {(projektId: string, fremde: object[]) => void} o.einspielen  Neues in offene Blätter bringen (offeneTafeln.js)
 * @param {Set<string>} o.gesehen  gemerkt bis zum Neustart (am Anfang leer)
 * @param {() => string} o.jetzt
 * @param {string} o.org  Kennung der Organisation (Ordner der Bilddateien)
 * @param {Map<string, true | number>} o.bilderStand  gemerkt bis zum Neustart (am Anfang leer)
 * @returns {Promise<{geholt: string[], neu: string[], fehlen: string[], fehler: {projekt: string, text: string}[], bilder: {neu: string[], offen: Record<string, number>}}>}  wirft, wenn der Server nicht erreichbar ist
 */
export async function runde(o) {
  const erg = { geholt: [], neu: [], fehlen: [], fehler: [], bilder: { neu: [], offen: {} } };
  const daten = o.lesen();
  const zugang = zugangVon(daten);
  const meine = daten.projekte.filter(laeuft).map((p) => p.id);
  // Nichts geteilt und kein Team-Schlüssel: Dann gibt es auch nichts zu fragen.
  if (!zugang || (!meine.length && !schluesselOk(daten.brainstorm_schluessel))) return erg;
  const liste = JSON.parse(await o.aufruf("teilen_liste", { zugang }));
  const versuchen = async (id, fn) => {
    try {
      return await fn();
    } catch (e) {
      // Zwischen Liste und Aufruf beendet oder neu verschlossen: nächste Runde klärt es.
      if (![NICHT_GETEILT, ANDERER_SCHLUESSEL].includes(wort(e))) erg.fehler.push({ projekt: id, text: wort(e) });
      return null;
    }
  };
  for (const id of meine) {
    const r = await versuchen(id, () => abgleichen(id, zugang, liste, o));
    if (r?.geholt) erg.geholt.push(id);
    for (const text of r?.fehler ?? []) erg.fehler.push({ projekt: id, text });
    if (!r?.bilder) continue;
    erg.bilder.neu.push(...r.bilder.neu);
    if (r.bilder.offen) erg.bilder.offen[id] = r.bilder.offen;
    if (r.bilder.fehler && ![NICHT_GETEILT, ANDERER_SCHLUESSEL].includes(r.bilder.fehler)) erg.fehler.push({ projekt: id, text: r.bilder.fehler });
  }
  if (schluesselOk(o.lesen().brainstorm_schluessel)) {
    for (const e of liste.projekte) {
      // Liegt hier schon ein Projekt mit dieser Kennung (eigene Kopie, Sicherung),
      // bleibt es in Ruhe: Sonst ginge eine private Kopie von selbst ins Netz.
      const hier = projektVon(o.lesen(), e.projekt);
      if (!e.schluessel_paket || laeuft(hier)) continue;
      if (hier || o.lesen().geteilt_weg?.includes(e.projekt)) {
        erg.fehlen.push(e.projekt);
        continue;
      }
      if (await versuchen(e.projekt, () => dazu(e, zugang, o))) erg.neu.push(e.projekt);
    }
  }
  return erg;
}
