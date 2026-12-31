// Geteilte Projekte abgleichen (Schritt B7d-3) – der Ablauf ohne Fenster, mit
// `npm test` prüfbar. Verschlossen und gesendet wird in Rust (ablage.rs).
//
// GRUNDSATZ (CLAUDE.md, Grundprinzip 6): Ein Projekt geht erst ins Netz, wenn
// die Person es ausdrücklich teilt (projektTeilen). Alles hier fasst nur
// Projekte mit `teilen` an; die übrigen kommen in keinem Aufruf vor.
//
// Gespeichert im Tresor, alles STUFE 1 (teilen.js nimmt nichts davon mit):
//   Schlüssel aus Dispo, Schlüsselpaar und bekannte Computer: siehe geraete.js
//   daten.geteilt_weg            Kennungen, die hier nicht wieder auftauchen sollen
//   daten.live_name              Name für die anderen beim gleichzeitigen Arbeiten
//   projekt.teilen { art, schluessel, nummer, absender, geraete, alte, von, neu, pruefen,
//                    angaben, seit, stand, gesendet, zustand, geteilt_am }
//     art      "team" (alle im Team) | "geraete" (nur die in `geraete`, dieser gehört dazu)
//     nummer   steigt mit jeder Änderung daran, wer dabei ist
//     absender Computer, der die geltende Auswahl verschlossen hat
//     alte     Kennungen früherer Projekt-Schlüssel; sie gelten nie wieder
//     von, neu von wem das Projekt kam; neu = hier noch nicht geöffnet
//     pruefen  true: Zwei haben gleichzeitig geändert, wer dabei ist
//     angaben  gemerktes Angaben-Dokument (abgleich.js)
//     seit     bis zu welcher Nummer die Stände der anderen übernommen sind
//     stand    Fingerabdruck des zuletzt gesendeten eigenen Stands
//     deckung  Nummer eines Stands der anderen, in dem alles von hier schon steht;
//              0 = dafür liegt ein eigener Stand beim Server
//     zustand  "beginnt"     geteilt, aber noch nicht beim Server angekommen
//              "laeuft"
//              "beendet"     jemand hat das Teilen beendet, hier bleibt eine Kopie
//              "aendert"     geänderte Auswahl, noch nicht beim Server angekommen
//              "ausgesperrt" neu verschlossen und dieser Computer ist nicht mehr dabei
//     konto    Team, mit dem das Projekt geteilt ist
//     ende     { am, offen, team, gelesen } – das Teilen hat ohne unser Zutun aufgehört.
//              offen = hier stand vielleicht etwas, das noch nicht beim Server war;
//              team = Brainstorm ist inzwischen in einem anderen Team;
//              gelesen = die Meldung dazu ist weggeklickt
//
// EINE RUNDE (runde) je Organisation: Liste holen -> Neues der anderen
// übernehmen -> eigenen Stand senden, wenn er sich geändert hat. Weil jeder
// Stand alles enthält, was ein Rechner kennt, kommt die Sache von selbst zur Ruhe.
// Gesendet wird nur, was beim Server noch in keinem einzelnen Stand vollständig
// steht. WARUM: Sonst schickte jeder Computer jede fremde Änderung noch einmal
// herum, bei 20 Computern 20-mal. Verschwindet der Stand, auf den sich ein
// Computer verlässt (`deckung`), sendet er wieder selbst; so geht nichts verloren.
import { ProjektAngaben, uebernehmen, zusammenfuehren } from "./abgleich.js";
import { ausText, zuText } from "./blattinhalt.js";
import { mitBildSchluessel, NAME_MAX, nameBereinigen } from "./brainstorm.js";
import { ANDERER_PLAN, bekannteVon, bestaetigt, geraetName, geraetVon, GERAETE_MAX, KEIN_SCHLUESSEL, nurSchluessel, ohneGeraete, schluesselOk, teamSchluesselVon, VERZEICHNIS, verzeichnisAbgleichen } from "./geraete.js";
import { neueId } from "./kennung.js";
import { teamVon } from "./team.js";
import { standLesen, standPaket, TEILEN_ARTEN } from "./teilen.js";

// Feste Wörter aus ablage.rs
const NICHT_GETEILT = "nicht_geteilt";
const ANDERER_SCHLUESSEL = "anderer_schluessel";

/**
 * Schalter: Solange aus, fragt Brainstorm nie nach geteilten Projekten und
 * zeigt nichts davon. Eingeschaltet seit 0.3.0, nach den Einbruchtests.
 */
export const TEILEN_FREIGESCHALTET = true;

export const wort = (e) => e?.message ?? String(e);
export { nurSchluessel };

/** Die Teilen-Angaben eines Projekts – oder null, wenn es nicht geteilt ist. */
export function teilenVon(projekt) {
  const t = projekt?.teilen;
  return t && typeof t === "object" && schluesselOk(t.schluessel) && Number.isSafeInteger(t.nummer) && Array.isArray(t.geraete) && TEILEN_ARTEN.some((a) => a.wert === t.art) ? t : null;
}
/** War es mit einer Fassung geteilt, die noch Einladungsdateien hatte (nur Testfassungen)? Das gilt nicht mehr, das Projekt ist eine eigene Kopie. */
export const altGeteilt = (projekt) => !!projekt?.teilen && !teilenVon(projekt);
/** Wird das Projekt gerade abgeglichen? */
export const laeuft = (projekt) => ["beginnt", "aendert", "laeuft"].includes(teilenVon(projekt)?.zustand);

/**
 * Hat das Teilen aufgehört, ohne dass man es hier selbst beendet hat? -> ende | null
 * WARUM ohne Namen: Wer die Auswahl geändert hat, steht zwar im Paket. Beweisen
 * lässt es sich aber nur für die, die noch dabei sind; jeder im Team könnte
 * einen anderen Namen hineinschreiben. Und dass ein Projekt beim Server ganz
 * fehlt, sagt nichts darüber, wer es war.
 */
export function endeVon(projekt) {
  const t = teilenVon(projekt);
  return t?.ende && !laeuft(projekt) ? t.ende : null;
}
/** Der Satz für die einmalige Meldung. */
export function endeText(projekt) {
  const e = endeVon(projekt);
  if (!e) return "";
  const was = e.team ? `Brainstorm ist jetzt mit einem anderen Team verbunden. „${projekt.name}“ wird darum hier nicht mehr geteilt.` : `„${projekt.name}“ wird nicht mehr mit diesem Computer geteilt.`;
  return `${was} Deine Kopie bleibt hier, Neues kommt nicht mehr an.${e.offen ? " Vielleicht sind deine letzten Änderungen nicht mehr bei den anderen angekommen. In deiner Kopie sind sie." : ""}`;
}
/** Die Meldung ist weggeklickt; der Hinweis am Projekt bleibt. */
export const endeGelesen = (id) => (d) => {
  const e = endeVon(projektVon(d, id));
  return e ? teilenSetzen(id, projektVon(d, id).teilen.schluessel.id, { ende: { ...e, gelesen: true } })(d) : d;
};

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
  const { geteilt_weg: _w, ...rest } = ohneGeraete(daten);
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

async function abdruck(kopf, teile) {
  const summe = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify({ kopf, teile }))));
  return Array.from(summe, (x) => x.toString(16).padStart(2, "0")).join("");
}

/** Paket samt Fingerabdruck. `angaben` ist danach auf dem Stand des Projekts. */
async function packen(projekt, gemerkt) {
  const a = new ProjektAngaben(gemerkt);
  a.ausProjekt(projekt);
  const angaben = a.inhalt();
  const { kopf, teile } = standPaket(projekt, angaben);
  const text = { kopf: JSON.stringify(kopf), teile: teile.map(zuText) };
  return { ...text, angaben, stand: await abdruck(text.kopf, text.teile) };
}

/**
 * Schlüssel aus Dispo und Schlüsselpaar dieses Computers bereitstellen. Maßgeblich
 * ist der Schlüssel im Tresor: Hat das Team beim Server einen anderen
 * festgehalten, wird angehalten und nichts gesendet.
 */
async function vorbereiten(zugang, { lesen, aufruf, speichern, gesehen }) {
  const team = teamSchluesselVon(lesen());
  if (!team) throw new Error(KEIN_SCHLUESSEL);
  const marke = `team:${teamVon(lesen()).konto_kennung}:${team.id}`;
  if (!gesehen?.has(marke)) {
    const lies = async () => JSON.parse(await aufruf("teilen_team_lesen", { zugang })).team_schluessel_id;
    let gilt = await lies();
    if (!gilt) {
      // Der erste im Team hält die Kennung fest. War jemand schneller, gilt dessen.
      await aufruf("teilen_team_festhalten", { zugang, schluesselId: team.id }).catch((e) => {
        if (wort(e) !== ANDERER_SCHLUESSEL) throw e;
      });
      gilt = await lies();
    }
    if (gilt !== team.id) throw Object.assign(new Error(ANDERER_PLAN), { grund: "anderer_plan", beimServer: gilt });
    gesehen?.add(marke);
  }
  if (!geraetVon(lesen())) {
    const neu = await aufruf("geraet_neu");
    await speichern((d) => (geraetVon(d) ? d : { ...d, geraet: { id: neu.id, oeffentlich: neu.oeffentlich, privat: neu.privat } }));
  }
  return { team, ich: geraetVon(lesen()) };
}

/** Nur wer in der Geräteliste steht, kann ausgewählt werden. Dieser Computer ist immer dabei. */
function auswahlPruefen(daten, ids) {
  const ich = geraetVon(daten).id, bekannt = new Set(bekannteVon(daten).map((g) => g.id));
  const alle = [...new Set([ich, ...ids])].sort();
  if (alle.some((id) => id !== ich && !bekannt.has(id))) throw new Error("Einer der angekreuzten Computer steht nicht in der Geräteliste. Nimm das Häkchen dort heraus oder versuch es in einer Minute noch einmal.");
  if (alle.length > GERAETE_MAX) throw new Error(`Ein Projekt lässt sich mit höchstens ${GERAETE_MAX} einzelnen Computern teilen.`);
  return alle;
}

/** Steigt immer, auch wenn ein Projekt beendet und neu geteilt wird. Eine falsch gehende Uhr schadet nicht. */
const naechsteNummer = (alt, jetzt) => Math.max((alt ?? 0) + 1, Math.floor(Date.parse(jetzt) / 1000) || 1);

/** Projekt-Schlüssel verschlossen beim Server ablegen: für alle im Team oder je Computer einzeln. */
async function anmelden(p, zugang, { lesen, aufruf }) {
  const daten = lesen(), t = p.teilen, ich = geraetVon(daten);
  const oeffentlich = new Map([ich, ...bekannteVon(daten)].map((g) => [g.id, g.oeffentlich]));
  await aufruf("teilen_projekt_setzen", {
    zugang,
    projekt: p.id,
    schluessel: nurSchluessel(t.schluessel),
    fuer: {
      konto: teamVon(daten).konto_kennung,
      nummer: t.nummer,
      ich,
      team: teamSchluesselVon(daten),
      empfaenger: t.art === "team" ? null : auswahlPruefen(daten, t.geraete).map((id) => ({ id, oeffentlich: oeffentlich.get(id) })),
    },
  });
}

/**
 * „Teilen“ (erst nach dem Klick aufrufen). Klappt das Senden nicht, bleibt das
 * Projekt auf „beginnt“ und die nächste Runde versucht es weiter.
 * @param {object} o
 * @param {() => object} o.lesen  die Organisation, wie sie JETZT gespeichert ist
 * @param {(cmd: string, args?: object) => Promise<any>} o.aufruf  invoke (im Test eine Attrappe)
 * @param {(fn: (daten: object) => object) => Promise<void>} o.speichern
 * @param {"team" | "geraete"} o.art
 * @param {string[]} [o.geraete]  bei „Bestimmte Geräte“: Kennungen der angekreuzten Computer
 * @param {string} o.jetzt
 */
export async function projektTeilen(o) {
  const { projektId, art, lesen, aufruf, speichern, jetzt } = o;
  const zugang = zugangVon(lesen());
  if (!zugang) throw new Error("Zum Teilen muss Brainstorm mit einem Team verbunden sein.");
  if (!TEILEN_ARTEN.some((a) => a.wert === art)) throw new Error("Diese Art zu teilen gibt es nicht.");
  const p = projektVon(lesen(), projektId);
  if (!p) throw new Error("Dieses Projekt gibt es nicht mehr.");
  if (laeuft(p)) throw new Error("Dieses Projekt ist schon geteilt.");
  // Eine alte Kopie darf das laufende Projekt der anderen nicht verdrängen: Ein
  // neuer Schlüssel unter derselben Kennung sperrte sie alle aus.
  if (JSON.parse(await aufruf("teilen_liste", { zugang })).projekte.some((x) => x.projekt === projektId)) {
    throw new Error("Dieses Projekt teilt gerade schon jemand anderes aus deinem Team. Bist du dabei, kannst du es auf der Seite „Verbindungen“ holen.");
  }
  const { ich } = await vorbereiten(zugang, o);
  const geraete = art === "geraete" ? auswahlPruefen(lesen(), o.geraete ?? []) : [];
  const schluessel = nurSchluessel(await aufruf("teilen_schluessel_neu"));
  const teilen = { art, schluessel, nummer: naechsteNummer(teilenVon(p)?.nummer, jetzt), absender: ich.id, geraete, alte: [], angaben: "", seit: 0, stand: "", zustand: "beginnt", konto: teamVon(lesen()).konto_kennung, geteilt_am: jetzt };
  await speichern((d) => ({ ...bestaetigt(d, geraete), projekte: d.projekte.map((x) => (x.id === projektId ? { ...x, teilen } : x)) }));
  await anmelden({ id: projektId, teilen }, zugang, o);
  await speichern(teilenSetzen(projektId, schluessel.id, { zustand: "laeuft" }));
}

const gleicheAuswahl = (a, b) => a.art === b.art && (a.art === "team" || [...a.geraete].sort().join() === [...b.geraete].sort().join());

/** Bekommt jemand etwas weggenommen? Dann braucht das Projekt einen neuen Schlüssel. */
export const nimmtWeg = (t, art, geraete) => art === "geraete" && (t.art === "team" || t.geraete.some((id) => !geraete.includes(id)));

/**
 * Ändern, wer dabei ist (nach dem Klick). Kommt nur jemand dazu, bleibt der
 * Schlüssel. Fällt jemand weg, bekommt das Projekt einen neuen, und der Server
 * wirft alles mit dem alten weg.
 * @param {object} o  wie bei runde, dazu:
 * @param {string} o.projektId
 * @param {"team" | "geraete"} o.art
 * @param {string[]} o.geraete
 * @param {{art: string, geraete: string[]}} o.vorher  die Auswahl, die im Fenster stand
 * @param {() => Promise<void>} [o.vorWechsel]  vor einem neuen Schlüssel (Gastraum schließen)
 */
export async function auswahlAendern(o) {
  const { projektId, art, lesen, aufruf, speichern, vorher } = o;
  const zugang = zugangVon(lesen());
  if (!zugang) throw new Error("Brainstorm ist nicht mehr mit dem Team verbunden.");
  if (!laeuft(projektVon(lesen(), projektId))) throw new Error("Dieses Projekt ist nicht geteilt.");
  await vorbereiten(zugang, o);
  o = { ...o, dort: o.dort ?? new Map() };
  // Erst auf den neuesten Stand: Vielleicht hat gerade jemand anderes die Auswahl
  // geändert, und die letzten Änderungen aller sollen nicht verloren gehen.
  await abgleichen(projektId, zugang, JSON.parse(await aufruf("teilen_liste", { zugang })), o);
  const t = teilenVon(projektVon(lesen(), projektId));
  if (!laeuft(projektVon(lesen(), projektId)) || !gleicheAuswahl(t, vorher)) throw new Error("Inzwischen hat jemand anderes geändert, wer dabei ist. Bitte sieh dir die Auswahl noch einmal an.");
  const geraete = art === "geraete" ? auswahlPruefen(lesen(), o.geraete) : [];
  if (gleicheAuswahl(t, { art, geraete })) return;
  const felder = { art, geraete, nummer: naechsteNummer(t.nummer, o.jetzt()), absender: geraetVon(lesen()).id, zustand: "aendert", pruefen: false };
  if (nimmtWeg(t, art, geraete)) {
    await o.vorWechsel?.();
    Object.assign(felder, neuerSchluessel(t, nurSchluessel(await aufruf("teilen_schluessel_neu"))));
  }
  // Erst merken, dann senden: Klappt das Senden nicht, holt es die nächste Runde nach.
  await speichern((d) => teilenSetzen(projektId, t.schluessel.id, felder)(bestaetigt(d, geraete)));
  await anmelden(projektVon(lesen(), projektId), zugang, o);
  await speichern(teilenSetzen(projektId, (felder.schluessel ?? t.schluessel).id, { zustand: "laeuft" }));
}

/** Felder für einen Schlüsselwechsel: alles neu holen und senden, der alte gilt nie wieder. */
const neuerSchluessel = (t, schluessel) => ({ schluessel, alte: [...(t.alte ?? []), t.schluessel.id].slice(-100), seit: 0, stand: "", deckung: 0 });

/** `feld` „neu“: das Projekt wurde hier geöffnet; „pruefen“: der Hinweis im Fenster „Teilen“ ist gelesen. */
export const gelesen = (id, feld) => (d) => (teilenVon(projektVon(d, id))?.[feld] ? teilenSetzen(id, projektVon(d, id).teilen.schluessel.id, { [feld]: false })(d) : d);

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

/** Projekte des Teams, die hier fehlen (gelöscht oder nur noch als eigene Kopie da), doch wieder holen. */
export const wiederHolen = (ids, speichern) => speichern((d) => ids.reduce((x, id) => (laeuft(projektVon(x, id)) ? x : alsKopie(id)(x)), d));

/** Kurz, wie es um das Teilen steht (Projektseite und Übersicht). */
export function teilenText(projekt) {
  const t = teilenVon(projekt);
  if (altGeteilt(projekt)) return "nur auf diesem Computer, bitte neu teilen";
  if (endeVon(projekt)) return "nicht mehr geteilt, eigene Kopie";
  if (!t || !laeuft(projekt)) return "nur auf diesem Computer";
  if (t.art === "team") return "geteilt mit allen im Team";
  const n = (t.geraete?.length ?? 1) - 1;
  return n < 1 ? "geteilt, noch mit keinem anderen Computer" : n === 1 ? "geteilt mit 1 Computer" : `geteilt mit ${n} Computern`;
}

/** „Neu geteilt von …“ für die Übersicht, sonst "". */
export function neuVon(daten, projekt) {
  const t = teilenVon(projekt);
  if (!t?.neu || !laeuft(projekt)) return "";
  const achtung = bekannteVon(daten).find((g) => g.id === t.von)?.achtung;
  return `Neu geteilt von ${geraetName(daten, t.von)}${achtung ? " (Achtung, neuer Schlüssel: siehe „Verbindungen“)" : ""}`;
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
async function holen(p, zugang, eintrag, { lesen, aufruf, speichern, einspielen, gesehen, dort, herkunft, jetzt }) {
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
      dort.set(`${p.id}/${await abdruck(s.kopf, s.teile)}`, s.nr);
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
  if (gute.length) herkunft?.lebt(p.id);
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
async function schicken(id, zugang, eintrag, { lesen, aufruf, speichern, dort, herkunft }) {
  const p = projektVon(lesen(), id);
  if (!laeuft(p)) return false;
  const t = p.teilen;
  const paket = await packen(p, t.angaben);
  if (paket.stand === t.stand) return herkunft?.fertig(id), false;
  // Steht genau das schon in einem Stand der anderen, müssen wir es nicht auch noch senden.
  const deckung = dort.get(`${id}/${paket.stand}`);
  if (deckung && eintrag.staende.some((s) => s.nr === deckung)) {
    await speichern(teilenSetzen(id, t.schluessel.id, { angaben: paket.angaben, stand: paket.stand, deckung }));
    herkunft?.fertig(id);
    return false;
  }
  // Kam es nur über die stehende Leitung, sendet es gleich der Computer, an dem es entstand.
  if (herkunft?.warten(id)) return false;
  // Angaben zuerst merken: Sie müssen bei uns dieselben sein wie beim Server.
  if (paket.angaben !== t.angaben) await speichern(teilenSetzen(id, t.schluessel.id, { angaben: paket.angaben }));
  await aufruf("teilen_stand_senden", { zugang, projekt: id, schluessel: nurSchluessel(t.schluessel), kopf: paket.kopf, teile: paket.teile });
  await speichern(teilenSetzen(id, t.schluessel.id, { stand: paket.stand, deckung: 0 }));
  herkunft?.fertig(id);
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

// ---- Wer ist dabei? ----

/** Den verschlossenen Projekt-Schlüssel vom Server öffnen (teilen.rs: Offen). */
const paketOeffnen = (eintrag, { lesen, aufruf }) => {
  const daten = lesen();
  return aufruf("teilen_schluessel_oeffnen", {
    paket: eintrag.schluessel_paket,
    projekt: eintrag.projekt,
    leser: { konto: teamVon(daten).konto_kennung, ich: geraetVon(daten), team: teamSchluesselVon(daten), bekannt: bekannteVon(daten).map(({ id, oeffentlich }) => ({ id, oeffentlich })) },
  });
};

const ALT = "Der Server zeigt für dieses Projekt einen veralteten Schlüssel. Brainstorm sendet nichts, bis das geklärt ist.";
const FREMD = "Ein Computer, der bei diesem Projekt nicht dabei ist, hat den Schlüssel ausgetauscht. Brainstorm übernimmt ihn nicht und sendet nichts.";
const UNBEKANNT = "Der Schlüssel für dieses Projekt kommt von einem Computer, der nicht in der Geräteliste steht. Brainstorm übernimmt ihn nicht.";
const KAPUTT = "Die Angaben des Servers zu diesem Projekt passen nicht zusammen.";

/**
 * Darf gelten, was der Server als Auswahl zeigt? Der Server könnte einen alten
 * Stand zurückspielen, und jeder im Team könnte etwas hinlegen. Darum:
 *   - Ein früherer Schlüssel gilt nie wieder, eine kleinere Nummer auch nicht.
 *   - Bei „Bestimmte Geräte“ zählt nur, was von jemandem kommt, der schon dabei war.
 * @param {object} t  projekt.teilen
 * @param {object} offen  aus paketOeffnen
 * @returns {{ja?: object, raus?: true, weiter?: true, nein?: string}}
 *   ja: diese Felder übernehmen; weiter: alles bleibt; raus: nicht mehr dabei; nein: anhalten
 */
export function bewerten(t, offen, schluesselId) {
  if (offen.schluessel_id !== schluesselId) return { nein: KAPUTT };
  if (t.alte?.includes(offen.schluessel_id)) return { nein: ALT };
  const selberSchluessel = offen.schluessel_id === t.schluessel.id;
  if (selberSchluessel && offen.schluessel && offen.schluessel.wert !== t.schluessel.wert) return { nein: KAPUTT };
  // Älter, aber derselbe Schlüssel: Es fehlt höchstens die letzte Änderung der Auswahl.
  if (offen.nummer < t.nummer) return selberSchluessel ? { weiter: true } : { nein: ALT };
  const { nummer, absender } = offen;
  const wechsel = () => (selberSchluessel ? {} : neuerSchluessel(t, nurSchluessel(offen.schluessel)));
  if (offen.art === "team") {
    if (t.art === "team") return selberSchluessel || nummer > t.nummer ? { ja: { nummer, absender, ...wechsel() } } : { nein: ALT };
    // „Bestimmte Geräte“ -> „Alle im Team“: Den Schlüssel kennt nur, wer dabei ist.
    // Steckt ein anderer darin, ist es ein neues Teilen, und das hier bleibt eine Kopie.
    if (!selberSchluessel) return { raus: true };
    return nummer > t.nummer ? { ja: { art: "team", geraete: [], nummer, absender } } : { weiter: true };
  }
  if (t.art === "geraete" && !t.geraete.includes(absender)) return { nein: FREMD };
  if (offen.grund === "nicht_dabei") return { raus: true };
  if (!offen.schluessel) return { nein: UNBEKANNT };
  const neu = { art: "geraete", geraete: offen.geraete, nummer, absender };
  if (nummer === t.nummer) {
    if (selberSchluessel && absender === t.absender && gleicheAuswahl(t, neu)) return { weiter: true };
    // Zwei haben im selben Augenblick geändert: Es gilt, was beim Server liegt.
    neu.pruefen = true;
  }
  return { ja: { ...neu, ...wechsel() } };
}

/**
 * Felder, wenn das Teilen für diesen Computer vorbei ist. Dahin kommt es nur
 * nach einer Antwort des Servers: Ohne Netz, ohne Schlüssel oder gesperrt wirft
 * die Runde schon vorher, und es bleibt beim Fehler.
 */
async function geendet(p, zustand, { lesen, jetzt }) {
  const t = p.teilen;
  const offen = (await packen(p, t.angaben)).stand !== t.stand;
  return { zustand, neu: false, ende: { am: jetzt(), offen, team: !!t.konto && t.konto !== teamVon(lesen()).konto_kennung, gelesen: false } };
}

/** Ein eigenes geteiltes Projekt abgleichen. */
async function abgleichen(id, zugang, liste, o) {
  const nichts = { geholt: false, fehler: [] };
  let t = projektVon(o.lesen(), id).teilen;
  let eintrag = liste.projekte.find((x) => x.projekt === id);
  const setzen = async (felder) => {
    await o.speichern(teilenSetzen(id, t.schluessel.id, felder));
    t = projektVon(o.lesen(), id).teilen;
  };
  if (!eintrag && t.zustand !== "beginnt") return await setzen(await geendet(projektVon(o.lesen(), id), "beendet", o)), nichts;
  // Seit „beginnt“ hat jemand anderes dieselbe Kennung geteilt: nicht verdrängen.
  if (t.zustand === "beginnt" && eintrag && eintrag.schluessel_id !== t.schluessel.id) return await setzen({ zustand: "ausgesperrt" }), nichts;
  let senden = t.zustand !== "laeuft";
  const marke = eintrag?.schluessel_paket?.slice(-24); // enthält das Siegel, ändert sich also mit jedem Paket
  if (eintrag && (senden || !marke || t.paket !== marke)) {
    const ich = geraetVon(o.lesen()).id;
    let offen = null, unlesbar = KAPUTT;
    if (marke) offen = await paketOeffnen(eintrag, o).catch((e) => ((unlesbar = wort(e)), null));
    const angekommen = offen?.absender === ich && offen.nummer === t.nummer && offen.schluessel_id === t.schluessel.id;
    const b = angekommen ? { weiter: true } : offen ? bewerten(t, offen, eintrag.schluessel_id) : { nein: unlesbar };
    if (b.raus) return await setzen(await geendet(projektVon(o.lesen(), id), "ausgesperrt", o)), nichts;
    if (b.ja) {
      await setzen({ ...b.ja, zustand: "laeuft", paket: marke, ...(senden ? { pruefen: true } : {}) });
      senden = false;
    } else if (angekommen) {
      await setzen({ zustand: "laeuft", paket: marke });
      senden = false;
    } else if (b.nein && t.absender !== ich) throw new Error(b.nein);
    // Die geltende Auswahl kommt von hier, wurde aber überschrieben: noch einmal hinlegen.
    else if (senden || b.nein) {
      senden = true;
      if (offen?.nummer >= t.nummer) await setzen({ nummer: offen.nummer + 1 });
    } else await setzen({ paket: marke });
  }
  if (senden) {
    await anmelden(projektVon(o.lesen(), id), zugang, o);
    const selber = eintrag?.schluessel_id === t.schluessel.id;
    await setzen({ zustand: "laeuft", ...(selber ? {} : { seit: 0, stand: "", deckung: 0 }) });
    eintrag = { schluessel_id: t.schluessel.id, staende: selber ? eintrag.staende : [] };
  }
  // Liegt der Stand noch beim Server, in dem unser Inhalt steht (eigener oder `deckung`)? Sonst neu senden.
  if (t.stand && !eintrag.staende.some((s) => (t.deckung ? s.nr === t.deckung : s.eigen))) await setzen({ stand: "", deckung: 0 });
  const p = projektVon(o.lesen(), id);
  const r = await holen(p, zugang, eintrag, o);
  // Bilder vor dem Stand: So liegt ein neues Bild meist schon beim Server, wenn
  // die anderen es auf dem Blatt sehen. Klappt es nicht, geht der Stand trotzdem.
  const q = projektVon(o.lesen(), id);
  const bilder = !laeuft(q) ? { neu: [], offen: 0, fehler: "" } : await bilderAbgleichen({ id, schluessel: nurSchluessel(q.teilen.schluessel), bilder: [...q.blaetter, ...(q.unbekannt ?? [])].flatMap((b) => b.bilder ?? []) }, zugang, o).catch((e) => ({ neu: [], offen: 0, fehler: wort(e) }));
  await schicken(id, zugang, eintrag, o);
  return { ...r, bilder };
}

/** Ein geteiltes Projekt zum ersten Mal holen. -> Projekt samt `teilen`, oder null, solange nichts da ist */
async function erstesMal(eintrag, offen, zugang, { lesen, aufruf, jetzt }) {
  const id = eintrag.projekt, schluessel = nurSchluessel(offen.schluessel);
  const antwort = await staendeHolen(eintrag, id, schluessel, zugang, aufruf);
  const gute = antwort.filter((s) => !s.fehler).map((s) => standLesen(JSON.parse(s.kopf), s.teile.map(ausText)));
  if (!gute.length) return null;
  const u = uebernehmen(id, gute, jetzt());
  const paket = await packen(u.projekt, u.angaben);
  // Steht alles in EINEM der Stände, ist nichts zu senden; sonst in der nächsten Runde das Zusammengeführte.
  let deckung = 0;
  for (const s of antwort) if (!s.fehler && (await abdruck(s.kopf, s.teile)) === paket.stand) deckung = s.nr;
  return { ...u.projekt, teilen: { art: offen.art, schluessel, nummer: offen.nummer, absender: offen.absender, geraete: offen.geraete, alte: [], konto: teamVon(lesen()).konto_kennung, von: offen.absender, neu: true, angaben: paket.angaben, seit: Math.max(...antwort.map((s) => s.nr)), stand: deckung ? paket.stand : "", deckung, zustand: "laeuft", geteilt_am: jetzt() } };
}

/** Ein Projekt, das jemand mit diesem Computer teilt, von selbst dazunehmen. */
async function dazu(eintrag, offen, zugang, o) {
  const id = eintrag.projekt;
  const projekt = await erstesMal(eintrag, offen, zugang, o);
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
 * @param {Map<string, number>} [o.dort]  Fingerabdruck geholter Stände -> Nummer, gemerkt bis zum Neustart
 * @param {LiveHerkunft} [o.herkunft]  was nur über die stehende Leitung kam (live.js)
 * @returns {Promise<{geholt: string[], neu: string[], fehlen: string[], fehler: {projekt: string, text: string}[], bilder: {neu: string[], offen: Record<string, number>}}>}  wirft, wenn der Server nicht erreichbar ist
 */
export async function runde(o) {
  o = { ...o, dort: o.dort ?? new Map() };
  const erg = { geholt: [], neu: [], fehlen: [], fehler: [], bilder: { neu: [], offen: {} } };
  const daten = o.lesen();
  const zugang = zugangVon(daten);
  const meine = daten.projekte.filter(laeuft).map((p) => p.id);
  // Nichts geteilt und kein Schlüssel aus Dispo: Dann gibt es auch nichts zu fragen.
  if (!zugang || (!meine.length && !teamSchluesselVon(daten))) return erg;
  const { team } = await vorbereiten(zugang, o);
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
  // Zuerst die Geräteliste: Wer etwas teilt, soll hier schon bekannt sein.
  await versuchen("", () => verzeichnisAbgleichen({ ...o, zugang, team, eintrag: liste.projekte.find((e) => e.projekt === VERZEICHNIS) }));
  for (const id of meine) {
    const r = await versuchen(id, () => abgleichen(id, zugang, liste, o));
    if (r?.geholt) erg.geholt.push(id);
    for (const text of r?.fehler ?? []) erg.fehler.push({ projekt: id, text });
    if (!r?.bilder) continue;
    erg.bilder.neu.push(...r.bilder.neu);
    if (r.bilder.offen) erg.bilder.offen[id] = r.bilder.offen;
    if (r.bilder.fehler && ![NICHT_GETEILT, ANDERER_SCHLUESSEL].includes(r.bilder.fehler)) erg.fehler.push({ projekt: id, text: r.bilder.fehler });
  }
  const nummern = new Set(liste.projekte.flatMap((e) => e.staende.map((s) => s.nr)));
  for (const [abdruck, nr] of o.dort) if (!nummern.has(nr)) o.dort.delete(abdruck);
  for (const e of liste.projekte) {
    if (!e.schluessel_paket || e.projekt === VERZEICHNIS || laeuft(projektVon(o.lesen(), e.projekt))) continue;
    const marke = `nicht:${e.projekt}:${e.schluessel_paket.slice(-24)}`;
    if (o.gesehen.has(marke)) continue;
    const offen = await versuchen(e.projekt, () => paketOeffnen(e, o));
    if (!offen) continue;
    if (offen.grund === "nicht_dabei") {
      o.gesehen.add(marke); // geht uns nichts an, bis sich die Auswahl ändert
      continue;
    }
    if (!offen.schluessel || offen.schluessel_id !== e.schluessel_id) {
      erg.fehler.push({ projekt: e.projekt, text: offen.schluessel ? KAPUTT : UNBEKANNT });
      continue;
    }
    // Liegt hier schon ein Projekt mit dieser Kennung (eigene Kopie, Sicherung),
    // bleibt es in Ruhe: Sonst ginge eine private Kopie von selbst ins Netz.
    if (projektVon(o.lesen(), e.projekt) || o.lesen().geteilt_weg?.includes(e.projekt)) erg.fehlen.push(e.projekt);
    else if (await versuchen(e.projekt, () => dazu(e, offen, zugang, o))) erg.neu.push(e.projekt);
  }
  return erg;
}
