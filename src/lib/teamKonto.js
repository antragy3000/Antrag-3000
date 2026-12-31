// ============================================================
// Antrag 3000 im selben Team wie Dispo 3000 (K2b, CLAUDE.md Grundprinzip 5) –
// reine Logik ohne Fenster, darum mit `npm run teamkonto` prüfbar.
//
// Ablauf:
//   1. In Dispo „Antrag 3000 auch ins Team holen“. Dispo legt einen
//      Einmal-Code in unser Postfach auf diesem Computer.
//   2. Hier erscheint die Frage „Auch mit dem Team verbinden?“. Bis dahin
//      geht NICHTS ins Netz.
//   3. Nach dem Klick: eigenen Schlüssel erzeugen und ZUERST im Tresor
//      speichern, DANN den Code einlösen, DANN den Ausweis speichern, zuletzt
//      den Vorschlag weglegen. WARUM der Schlüssel zuerst: Geht die Antwort
//      verloren, gibt der Server den Ausweis nur demselben Schlüssel noch
//      einmal. So reicht es, noch einmal auf „Verbinden“ zu klicken.
//
// Gespeichert in der Organisation (im Tresor), alles GEHEIM:
//   daten.sync       der benutzte Zugang (gab es schon). Von hier dazu:
//                    kontoKennung, teamName, vorschlag, server, verbundenAm
//   daten.teamKonto  null oder {
//     anmeldung  { konto_kennung, erstellt_am, schluessel_pem | absage } – nur
//                zwischen „Schlüssel gespeichert“ und „Ausweis gespeichert“
//     ruht       wie daten.sync, nach „Verbindung trennen“: Der Ausweis liegt
//                nur noch da. WARUM nicht löschen? Der Server führt Antrag 3000
//                weiter und gibt für denselben Computer keinen zweiten aus. Mit
//                dem alten kommt man selbst wieder hinein.
//     belegt     true: Hier gibt es keinen Ausweis (mehr), aber der Server
//                führt Antrag 3000 auf diesem Computer weiter. }
// Nie im Team-Board (sync.js: Positivliste), nie in der Weitergabe
// (organisationen.js NICHT_WEITERGEGEBEN); Wächter und Tests prüfen das.
//
// Vorbild: brainstorm-app/src/lib/team.js (gleiche Regeln, gleiche Texte).
// ============================================================

const TEXT_MAX = 200;
/** @param {unknown} v */
const text = (v) => (typeof v === "string" ? [...v].slice(0, TEXT_MAX).join("") : "");
/** @type {Record<string, string>} */
export const PROGRAMM_NAME = { antrag: "Antrag 3000", dispo: "Dispo 3000", brainstorm: "Brainstorm 3000" };

/** @param {any} s */
const istZugang = (s) => !!s && typeof s.ausweisPem === "string" && s.ausweisPem.includes("CERTIFICATE") && !!text(s.adresse);
/** Der benutzte Zugang – oder null. @param {any} daten */
export const zugangVon = (daten) => (istZugang(daten?.sync) ? daten.sync : null);
/** Der getrennte Zugang, zu dem man selbst zurückkann – oder null. @param {any} daten */
export const ruhendVon = (daten) => (!zugangVon(daten) && istZugang(daten?.teamKonto?.ruht) ? daten.teamKonto.ruht : null);
/** Führt der Server hier noch einen Ausweis, den es nicht mehr gibt? @param {any} daten */
export const istBelegt = (daten) => !zugangVon(daten) && !ruhendVon(daten) && daten?.teamKonto?.belegt === true;

/**
 * Zugang aus der Antwort von Rust (ZugangsInfo) setzen. Der EINE Weg für alle
 * Arten (Paket, Einladung, Team gründen, Vorschlag aus Dispo): Was vorher
 * ruhte oder angefangen war, ist damit erledigt.
 * @param {any} d @param {any} info @param {Record<string, string>} [dazu]
 */
export function zugangSetzen(d, info, dazu = {}) {
  d.sync = {
    adresse: info.adresse,
    geraetName: info.geraet_name,
    ausweisPem: info.ausweis_pem,
    caPem: info.ca_pem ?? "",
    letzterAbgleich: null,
    ...dazu,
  };
  d.teamKonto = null;
}

/** „Verbindung trennen“: Der Ausweis ruht, bis man selbst wieder verbindet. @param {any} d */
export function trennen(d) {
  if (!zugangVon(d)) return;
  d.teamKonto = { ruht: d.sync };
  d.sync = null;
}

/**
 * „Ausweis löschen“. Kam er über Dispo, führt der Server Antrag 3000 auf
 * diesem Computer weiter und gibt keinen zweiten aus. Nach einer Einladung
 * oder einem Paket gilt das nicht: Die nächste zählt als neuer Computer.
 * @param {any} d
 */
export function ausweisLoeschen(d) {
  d.teamKonto = ruhendVon(d)?.vorschlag ? { belegt: true } : null;
}

// ---- Absagen des Servers ----
// Diese drei sind endgültig: Derselbe Vorschlag klappt nie mehr. Alles andere
// (offline, Server überlastet) darf man einfach noch einmal versuchen.
const HOLEN = "Klicke in Dispo unter „Einstellungen“ → „Verbindungen“ auf „Antrag 3000 auch ins Team holen“. Das geht auf dem Computer, der das Team gegründet hat.";
const NEU_HOLEN = `Hol dir einen neuen: ${HOLEN} Danach erscheint die Frage hier wieder.`;
/** Wer den alten Eintrag sperren kann. Dazuholen geht nur auf dem Computer der
 *  Gründung; das Antrag 3000, das dort sperren könnte, ist also genau dieses. */
export const SPERREN = "Den alten Eintrag sperren kann zurzeit nur, wer den Team-Server betreibt. In Dispo geht das noch nicht.";
export const NOCH_GEFUEHRT = `Der Team-Server führt Antrag 3000 auf diesem Computer noch als verbunden. Ein neuer Ausweis geht erst, wenn der alte Eintrag gesperrt ist. ${SPERREN} Danach: ${HOLEN}`;
/** @type {Record<string, { titel: string, text: string }>} */
const ABSAGE = {
  abgelaufen: { titel: "ist abgelaufen.", text: `Ein Vorschlag gilt 24 Stunden. ${NEU_HOLEN}` },
  ungueltig: { titel: "gilt nicht mehr.", text: `Vielleicht hat Dispo inzwischen einen neueren geschickt. ${NEU_HOLEN}` },
  belegt: { titel: "wurde schon benutzt.", text: "Der Team-Server führt Antrag 3000 auf diesem Computer schon als verbunden, zum Beispiel über eine andere Organisation oder von früher." },
};
/** Text zu einem Stand, der eine Absage ist -> {titel, text}, sonst null. @param {string | null | undefined} stand */
export const absage = (stand) => (Object.hasOwn(ABSAGE, stand ?? "") ? ABSAGE[/** @type {string} */ (stand)] : null);

/** @param {string} grund */
function absagen(grund) {
  return Object.assign(new Error(`Der Vorschlag ${ABSAGE[grund].titel} ${ABSAGE[grund].text}`), { grund });
}

/** Zeit vom Server („JJJJ-MM-TT hh:mm:ss“, UTC) -> Date, unlesbar = null. @param {unknown} s */
export function ablaufZeit(s) {
  const d = typeof s === "string" && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(s) ? new Date(`${s.replace(" ", "T")}Z`) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
}

/** Angefangene Anmeldung zu genau diesem Vorschlag – oder null. @param {any} daten @param {any} v */
function anmeldungZu(daten, v) {
  const a = daten?.teamKonto?.anmeldung;
  return a && a.konto_kennung === v.konto_kennung && a.erstellt_am === v.erstellt_am ? a : null;
}

/**
 * Was ist mit dem Vorschlag aus Dispo?
 *   null           keiner da
 *   "erledigt"     schon eingelöst, die Datei kann weg
 *   "verbunden"    diese Organisation hat schon einen Zugang: nur Hinweis,
 *                  überschrieben wird nichts
 *   "unterbrochen" Anmeldung begonnen, Ausweis fehlt noch: noch einmal versuchen
 *                  (geht auch nach Ablauf, wenn der Server den Code schon kannte)
 *   "abgelaufen" | "ungueltig" | "belegt"   endgültig, siehe ABSAGE
 *   "offen"        fragen
 * @param {any} daten @param {any} v @param {Date} [jetzt]
 */
export function vorschlagStand(daten, v, jetzt = new Date()) {
  if (!v) return null;
  const z = zugangVon(daten) ?? ruhendVon(daten);
  if (z && z.vorschlag === v.erstellt_am && z.kontoKennung === v.konto_kennung) return "erledigt";
  if (zugangVon(daten)) return "verbunden";
  const a = anmeldungZu(daten, v);
  if (a && absage(a.absage)) return a.absage;
  if (a?.schluessel_pem) return "unterbrochen";
  const bis = ablaufZeit(v.ablauf);
  return !bis || bis <= jetzt ? "abgelaufen" : "offen";
}

/**
 * Änderung an daten.sync / daten.teamKonto, die auch gespeichert ist. Klappt
 * das Speichern nicht, gilt wieder der Stand davor: Sonst hielte die App einen
 * Schlüssel für sicher, der nur im Arbeitsspeicher steht.
 * @param {(fn: (d: any) => void) => Promise<boolean>} schreiben  inOrgSchreiben für diese Organisation
 * @returns {(fn: (d: any) => void) => Promise<void>}
 */
export const sicherSpeichern = (schreiben) => async (fn) => {
  /** @type {any} */
  let d = null;
  let vorher = { sync: null, teamKonto: null, modus: "einzel" };
  try {
    const offen = await schreiben((x) => {
      d = x;
      vorher = { sync: x.sync ?? null, teamKonto: x.teamKonto ?? null, modus: x.modus };
      fn(x);
    });
    if (!offen) throw new Error("Die Organisation ist nicht mehr geöffnet. Bitte öffne sie und versuche es noch einmal.");
  } catch (e) {
    if (d) Object.assign(d, vorher);
    throw e;
  }
};

/**
 * „Verbinden“ (erst nach dem Klick aufrufen).
 * Wirft bei einer endgültigen Absage einen Fehler mit `grund` (siehe ABSAGE).
 * @param {object} o
 * @param {any} o.vorschlag  so, wie er angezeigt wurde
 * @param {{kopplung_id: string, schluessel: string}} o.kopplung
 * @param {any} o.daten  die Organisation
 * @param {(cmd: string, args?: any) => Promise<any>} o.aufruf  invoke (nichts davon geht ins Netz)
 * @param {(cmd: string, args?: any) => Promise<any>} o.netz    netzAufruf (steht im Verbindungsprotokoll)
 * @param {(fn: (d: any) => void) => Promise<void>} o.speichern  sicherSpeichern(…)
 * @param {string} o.jetzt
 */
export async function verbinden({ vorschlag: v, kopplung, daten, aufruf, netz, speichern, jetzt }) {
  // Lag das Fenster lange offen? Einen abgelaufenen Code gar nicht erst senden.
  const stand = vorschlagStand(daten, v, new Date(jetzt));
  if (absage(stand)) throw absagen(/** @type {string} */ (stand));
  if (stand !== "offen" && stand !== "unterbrochen") throw new Error("Diese Organisation ist inzwischen schon mit einem Team verbunden.");
  const merken = (/** @type {any} */ dazu) => (/** @type {any} */ d) => {
    d.teamKonto = { ...(d.teamKonto ?? {}), anmeldung: { konto_kennung: v.konto_kennung, erstellt_am: v.erstellt_am, ...dazu } };
  };
  let schluessel = anmeldungZu(daten, v)?.schluessel_pem;
  if (!schluessel) {
    schluessel = await aufruf("team_schluessel_neu");
    await speichern(merken({ schluessel_pem: schluessel }));
  }
  let info;
  try {
    info = await netz("team_beitreten", {
      kopplungId: kopplung.kopplung_id,
      schluessel: kopplung.schluessel,
      enrollUrl: v.server,
      kontoKennung: v.konto_kennung,
      erstelltAm: v.erstellt_am,
      schluesselPem: schluessel,
    });
  } catch (e) {
    const grund = /** @type {any} */ (e)?.grund;
    if (!absage(grund)) throw e;
    // Merken, sonst sähe es nach „unterbrochen, versuch es noch einmal“ aus.
    // Der Schlüssel ist damit wertlos und fällt weg.
    await speichern(merken({ absage: grund }));
    throw absagen(grund);
  }
  if (!istZugang({ adresse: info?.adresse, ausweisPem: info?.ausweis_pem })) throw new Error("Der Team-Server hat keinen gültigen Ausweis geliefert.");
  await speichern((d) => {
    // Hat jemand inzwischen anders verbunden (Einladung)? Nichts überschreiben.
    if (zugangVon(d)) throw new Error("Diese Organisation ist inzwischen schon mit einem Team verbunden.");
    zugangSetzen(d, info, {
      kontoKennung: v.konto_kennung,
      teamName: text(v.team_name),
      vorschlag: v.erstellt_am,
      server: text(v.server),
      verbundenAm: jetzt,
      ausweisErneuertAm: jetzt,
    });
    d.modus = "team"; // steht im Fenster vor dem Klick
  });
  // Klappt das Weglegen nicht, gilt der Vorschlag trotzdem als „erledigt“.
  await aufruf("team_vorschlag_entfernen", { kopplungId: kopplung.kopplung_id }).catch(() => {});
}

/**
 * „Nicht jetzt“ / „Weglegen“: Vorschlag weg. Eine bestehende Verbindung bleibt.
 * @param {{ kopplung: any, daten: any, aufruf: (cmd: string, args?: any) => Promise<any>, speichern: (fn: (d: any) => void) => Promise<void> }} o
 */
export async function ablehnen({ kopplung, daten, aufruf, speichern }) {
  await aufruf("team_vorschlag_entfernen", { kopplungId: kopplung.kopplung_id });
  if (!daten.teamKonto?.anmeldung) return;
  await speichern((d) => {
    const { anmeldung, ...rest } = d.teamKonto ?? {};
    if (anmeldung?.absage === "belegt" && !rest.ruht && !zugangVon(d)) rest.belegt = true;
    d.teamKonto = Object.keys(rest).length ? rest : null;
  });
}

/** @param {any} z */
const ausweisArgs = (z) => ({ adresse: z.adresse, ausweisPem: z.ausweisPem, caPem: z.caPem ?? "" });

/**
 * Fragt den Server, zu welchem Konto dieser Zugang gehört.
 * -> { kennung, name, programme } oder null (eigener, älterer Server kennt die
 *    Frage noch nicht)
 * @param {any} z @param {(cmd: string, args?: any) => Promise<any>} netz
 */
async function kontoFragen(z, netz) {
  const json = await netz("konto_lesen", ausweisArgs(z));
  if (json === "") return null;
  /** @type {any} */
  let k = null;
  try {
    k = JSON.parse(json);
  } catch {
    // gleich unten gemeldet
  }
  if (!text(k?.kennung)) throw new Error("Die Antwort des Servers zum Konto war nicht lesbar.");
  if (k.app !== "antrag") throw new Error("Der Server hält diesen Ausweis für den eines anderen Programms.");
  return {
    kennung: text(k.kennung),
    name: text(k.name),
    programme: Object.keys(PROGRAMM_NAME).filter((p) => Array.isArray(k.programme) && k.programme.includes(p)).map((p) => PROGRAMM_NAME[p]),
  };
}

/**
 * „Gleiches Konto?“ – vergleicht den Zugang mit dem erwarteten Konto (aus dem
 * Vorschlag oder von der Verbindung über Dispo).
 * -> { gleich: true | false | null, text }  (null = nichts zum Vergleichen)
 * @param {{ daten: any, erwartet?: string, netz: (cmd: string, args?: any) => Promise<any> }} o
 */
export async function pruefen({ daten, erwartet = "", netz }) {
  const z = zugangVon(daten);
  if (!z) throw new Error("Antrag 3000 ist nicht mit einem Team verbunden.");
  const k = await kontoFragen(z, netz);
  if (!k) return { gleich: null, text: "Verbunden. Dieser Team-Server kennt das gemeinsame Konto noch nicht." };
  const soll = erwartet || text(z.kontoKennung);
  const team = k.name ? `Team „${k.name}“.` : "";
  const da = k.programme.length ? `Auf diesem Computer verbunden: ${k.programme.join(", ")}.` : "";
  if (!soll) return { gleich: null, text: ["Verbunden ✓", team, da].filter(Boolean).join(" ") };
  if (k.kennung !== soll) return { gleich: false, text: `Antrag 3000 gehört hier zu einem anderen Team${k.name ? `: „${k.name}“` : ""}. Es bleibt alles, wie es ist.` };
  return { gleich: true, text: ["Gleiches Konto ✓", team, da].filter(Boolean).join(" ") };
}

// ---- Wieder verbinden ----
// Ausweise gelten 90 Tage, danach nimmt der Server sie noch 90 Tage zum
// Nachholen an (Rechner war länger aus). Die Zahlen stehen im Server fest.
const GUELTIG_TAGE = 90;
const NACHHOLEN_BIS_TAG = 180;
const ZU_SPAET = "Der Ausweis ist zu lange abgelaufen und lässt sich nicht mehr erneuern.";

/** Alter des Ausweises in Tagen, unbekannt = null. @param {any} z @param {Date} jetzt */
function alter(z, jetzt) {
  const t = (jetzt.getTime() - Date.parse(z?.ausweisErneuertAm ?? "")) / 86400000;
  return t >= 0 ? t : null;
}

/** Bis wann man nach dem Trennen selbst zurückkann -> Date, unbekannt = null. @param {any} z */
export function rueckwegBis(z) {
  const t = Date.parse(z?.ausweisErneuertAm ?? "");
  return Number.isNaN(t) ? null : new Date(t + (NACHHOLEN_BIS_TAG - 1) * 86400000);
}

/**
 * „Wieder verbinden“ mit dem ruhenden Ausweis, ohne Hilfe von anderen. Der
 * Server entscheidet: Erst wenn er den Ausweis anerkennt, gilt die Verbindung
 * wieder. Ein gesperrter Computer kommt so nicht zurück.
 * -> Satz für die Oberfläche; wirft, wenn es nicht geht (der Ausweis ruht weiter).
 * @param {{ daten: any, netz: (cmd: string, args?: any) => Promise<any>, speichern: (fn: (d: any) => void) => Promise<void>, publicUrl: string, jetzt?: Date }} o
 */
export async function wiederVerbinden({ daten, netz, speichern, publicUrl, jetzt = new Date() }) {
  const ruht = ruhendVon(daten);
  if (!ruht) throw new Error("Hier gibt es keine getrennte Verbindung.");
  let z = { ...ruht };
  const tage = alter(z, jetzt);
  if (tage !== null && tage >= NACHHOLEN_BIS_TAG) throw new Error(`${ZU_SPAET} ${z.vorschlag ? SPERREN : "Lass dir eine neue Einladung geben."}`);
  const nachholen = async () => {
    const neu = await netz("ausweis_grace_erneuern", { publicUrl: z.server || publicUrl, ausweisPem: z.ausweisPem, caPem: z.caPem ?? "" });
    if (typeof neu !== "string" || !neu.includes("CERTIFICATE")) throw new Error("Der Team-Server hat keinen gültigen Ausweis geliefert.");
    const alt = z.ausweisPem;
    z = { ...z, ausweisPem: neu, ausweisErneuertAm: jetzt.toISOString() };
    // Gleich speichern, noch ruhend: Er darf nicht verloren gehen.
    await speichern((d) => {
      if (d.teamKonto?.ruht?.ausweisPem === alt) d.teamKonto = { ...d.teamKonto, ruht: z };
    });
  };
  // Am letzten Tag schon nachholen: Der alte Ausweis kann jede Stunde ablaufen.
  if (tage !== null && tage >= GUELTIG_TAGE - 1) await nachholen();
  /** @type {{ gleich: boolean | null, text: string }} */
  let r;
  try {
    r = await pruefen({ daten: { sync: z }, netz });
  } catch (e) {
    // Alter unbekannt (Zugang von früher): Vielleicht ist er nur abgelaufen.
    if (tage !== null) throw e;
    await nachholen().catch(() => {
      throw e;
    });
    r = await pruefen({ daten: { sync: z }, netz });
  }
  if (r.gleich === false) throw new Error("Der Server ordnet Antrag 3000 inzwischen einem anderen Konto zu als dem, mit dem es verbunden war.");
  let wieder = false;
  await speichern((d) => {
    // Inzwischen anders entschieden (gelöscht, neu verbunden)? Dann bleibt es dabei.
    if (zugangVon(d) || d.teamKonto?.ruht?.ausweisPem !== z.ausweisPem) return;
    d.sync = z;
    d.teamKonto = null;
    wieder = true;
  });
  if (!wieder) throw new Error("Die Verbindung hat sich inzwischen geändert. Bitte sieh noch einmal nach.");
  return r.text;
}

/**
 * Neuen Ausweis dort eintragen, wo der alte liegt: benutzt oder ruhend.
 * (Wird während des Erneuerns getrennt, wäre der neue sonst verloren.)
 * @param {any} d @param {string} alt @param {string} neu @param {string} jetzt
 */
export function ausweisErsetzen(d, alt, neu, jetzt) {
  const z = d.sync?.ausweisPem === alt ? d.sync : d.teamKonto?.ruht?.ausweisPem === alt ? d.teamKonto.ruht : null;
  if (!z) return;
  z.ausweisPem = neu;
  z.ausweisErneuertAm = jetzt;
}
