// Gemeinsam planen (D3b, Schritt 1): Änderungen vom Team in den eigenen
// Stand einarbeiten. Diese Datei rechnet nur – sie sendet und verschlüsselt
// nichts.
//
// DREI Stände je Eintrag (Termin, Person, …):
//   basis = der gemeinsame Stand, den dieser Rechner zuletzt mit dem Team
//           geteilt hat (nach erfolgreichem Senden oder Holen gemerkt),
//   mein  = wie der Eintrag jetzt hier aussieht,
//   team  = wie er jetzt auf dem Server steht.
// Daraus folgt ohne Raten, WER etwas geändert hat:
//   nur das Team      -> übernehmen,
//   nur ich           -> bleibt (geht beim nächsten Senden raus),
//   beide verschieden -> „wer zuletzt speichert, gewinnt“ (Konzept): Ich
//                        sende gleich danach, also bleibt meins – und ich
//                        sehe beide Fassungen und kann die andere nehmen.
// WARUM je Eintrag und nicht je Feld: So steht ein Termin nie halb in der
// einen und halb in der anderen Fassung (Uhrzeit von A, Raum von B).
//
// Nur gemeinsame Felder (stufen.js, GETEILT) werden verglichen und ersetzt.
// Was nur auf diesem Rechner steht (Notiz am Termin, Honorare,
// Probenberichte …), bleibt immer unberührt.
//
// Löschen: Löscht das Team etwas, woran HIER noch Stufe-1-Angaben hängen
// (Honorar, Gage, Probenbericht), wird es nicht gelöscht, sondern archiviert
// (Termine: abgesagt). Das geht beim nächsten Senden ans Team zurück. WARUM:
// Die anderen Rechner sehen diese Angaben nicht und konnten nicht wissen,
// dass sie verloren gingen.
//
// Links, Briefkasten-Schlüssel, Anfragen, Terminvorschläge, der Eingang der
// Abendberichte und „Zuletzt verschickt“ haben eigene, feste Regeln (teamMitwirkende.js) – dort steht auch, warum.
import { GETEILT, NEUE_FELDER, NEUE_LISTEN, ORG_GETEILT, geteilt, geteilterStand } from "./stufen.js";
import { MITWIRKENDE_LISTEN, listeEinarbeiten, vorschlaegeOrdnen } from "./teamMitwirkende.js";
import { neueOrganisation, normalisieren } from "./dispo.js";
import { linkGrabstein, raumsperrenAufraeumen } from "./bestand.js";

/** Ausgangsstand einer neuen, leeren Organisation (Beitreten, D3b-2). */
export const LEER = Object.freeze({ org: Object.freeze({}), listen: Object.freeze({}) });

/**
 * Ausgangsstand, wenn der gemerkte nicht zu diesem Plan gehört: „wir wissen
 * nicht, wer was geändert hat“. Anders als LEER (frisch beigetreten, das Team
 * gibt die Arbeitszeit-Regeln vor) gilt hier auch für sie: verschieden =
 * Konflikt, beide Fassungen bleiben sichtbar.
 */
export const unbekannterStand = () => ({ org: {}, listen: Object.fromEntries(Object.keys(GETEILT).map((l) => [l, []])) });

const nachId = (liste) => new Map((Array.isArray(liste) ? liste : []).filter((e) => e && typeof e.id === "string").map((e) => [e.id, e]));

/** Gleicher Inhalt? (Reihenfolge der Felder egal, Reihenfolge in Listen nicht.) */
function kanon(x) {
  if (Array.isArray(x)) return `[${x.map(kanon).join(",")}]`;
  if (x && typeof x === "object") {
    return `{${Object.keys(x)
      .filter((k) => x[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${kanon(x[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(x ?? null);
}
export const gleich = (a, b) => kanon(a) === kanon(b);

/**
 * Ein gemeinsamer Stand als ein fester Text – unabhängig von der Reihenfolge
 * der Einträge. Gleicher Text = gleicher Stand (für „schon gesendet?“ und den
 * Fingerabdruck, der in D3b-3 dazukommt).
 */
export function standText(stand) {
  const listen = {};
  for (const liste of Object.keys(GETEILT)) {
    listen[liste] = [...nachId(stand?.listen?.[liste]).values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }
  return kanon({ org: stand?.org ?? {}, listen });
}

// ---- Einsetzen: gemeinsame Felder vom Team, eigene Felder bleiben ------------

function einsetzen(lokal, team, schema) {
  const raus = lokal && typeof lokal === "object" && !Array.isArray(lokal) ? { ...lokal } : {};
  for (const [feld, regel] of Object.entries(schema)) {
    if (!team || !Object.hasOwn(team, feld)) {
      delete raus[feld]; // gemeinsames Feld, das das Team nicht (mehr) hat
      continue;
    }
    const v = team[feld];
    if (regel === true) raus[feld] = Array.isArray(v) ? [...v] : v;
    else if (Array.isArray(regel)) raus[feld] = listeEinsetzen(raus[feld], v, regel[0]);
    else raus[feld] = einsetzen(raus[feld], v, regel);
  }
  return raus;
}

/** Listen in einem Eintrag (Räume, Sperrtermine …): je Kennung die eigenen Felder behalten. */
function listeEinsetzen(lokal, team, schema) {
  const alt = nachId(lokal);
  return (Array.isArray(team) ? team : []).map((t) => einsetzen(t && typeof t.id === "string" ? alt.get(t.id) : undefined, t, schema));
}

// ---- Listen in einem Eintrag, bei denen beide etwas ergänzen dürfen ----------
//
// Ändern beide Rechner dieselbe Person, soll der neue Sperrtermin des einen
// nicht verloren gehen, nur weil der andere die Telefonnummer korrigiert hat.
// Ebenso Termine in einer Version. Dort wird je Kennung wie oben entschieden.
const UNTERLISTEN = { personen: ["sperrtermine"], versionen: ["termine"] };

function dreiWege(b, m, t) {
  const B = nachId(b);
  const M = nachId(m);
  const T = nachId(t);
  const raus = [];
  // Reihenfolge: meine, dann neue vom Team.
  for (const [id, x] of M) {
    const bx = B.get(id);
    const tx = T.get(id);
    if (gleich(x, bx) && !tx) continue; // vom Team entfernt, hier unverändert
    raus.push(gleich(x, bx) && tx ? tx : x);
  }
  for (const [id, x] of T) if (!M.has(id) && !B.has(id)) raus.push(x); // neu vom Team
  return raus;
}

/** Beide haben den Eintrag geändert: meins, aber Unterlisten zusammengeführt. */
function beideGeaendert(liste, b, m, t) {
  let raus = m;
  for (const feld of UNTERLISTEN[liste] ?? []) {
    if (Array.isArray(m?.[feld]) || Array.isArray(t?.[feld])) raus = { ...raus, [feld]: dreiWege(b?.[feld], m?.[feld], t?.[feld]) };
  }
  return raus;
}

// ---- Was noch gebraucht wird --------------------------------------------------

const ARCHIVIERBAR = new Set(["zeitraeume", "personen", "spielstaetten", "produktionen", "gastspiele", "versionen"]);
// Wer verweist auf wen? Gelöscht wird in dieser Reihenfolge – zuerst, was
// auf andere zeigt (Berichte auf Termine, Termine auf Personen …).
// Jede Liste aus GETEILT ohne eigene Regeln MUSS hier stehen – sonst käme eine
// Löschung nie an und der Eintrag ginge immer wieder ans Team zurück.
export const LOESCH_REIHENFOLGE = ["personengruppen", "raumsperren", "berichte", "probeplaene", "versionen", "termine", "serien", "gastspiele", "produktionen", "spielstaetten", "personen", "zeitraeume"];

/**
 * Zeigt der gemeinsame Stand noch auf diesen Eintrag? -> lesbare Gründe
 * planGeaendert(id): Wurde dieser Probeplan hier geändert (oder neu angelegt)?
 */
function nochVerwendet(daten, liste, id, planGeaendert) {
  const termine = daten.termine ?? [];
  const zahl = (n, eins, mehr) => (n ? [`${n} ${n === 1 ? eins : mehr}`] : []);
  const inTermin = (pruefe) => zahl(termine.filter(pruefe).length, "Termin", "Termine");
  const beteiligt = (t, pruefe) => (t.beteiligte ?? []).some(pruefe);
  if (liste === "personen") {
    return [
      ...inTermin((t) => t.abendspielleitung_id === id || beteiligt(t, (e) => e?.person_id === id)),
      ...zahl((daten.produktionen ?? []).filter((p) => (p.besetzung ?? []).some((z) => z?.person_id === id)).length, "Besetzung", "Besetzungen"),
    ];
  }
  if (liste === "produktionen") {
    return [
      ...inTermin((t) => t.produktion_id === id || beteiligt(t, (e) => e?.produktion_id === id)),
      ...zahl((daten.gastspiele ?? []).filter((g) => g?.produktion_id === id).length, "Gastspiel", "Gastspiele"),
    ];
  }
  if (liste === "spielstaetten") {
    const raeume = new Set(((daten.spielstaetten ?? []).find((s) => s.id === id)?.raeume ?? []).map((r) => r.id));
    return [...inTermin((t) => raeume.has(t.raum_id)), ...zahl((daten.gastspiele ?? []).filter((g) => g?.spielstaette_id === id).length, "Gastspiel", "Gastspiele")];
  }
  if (liste === "gastspiele") return inTermin((t) => t.gastspiel_id === id);
  if (liste === "serien") return inTermin((t) => t.serie?.id === id);
  // Ein Probeplan hält seine Probe nur fest, wenn hier gerade jemand daran
  // gearbeitet hat. Ein unveränderter geht mit ihr – wie beim Löschen hier.
  if (liste === "termine") {
    return [
      ...zahl((daten.berichte ?? []).filter((b) => b?.art === "abend" && b.termin_id === id).length, "Abendbericht", "Abendberichte"),
      ...zahl((daten.probeplaene ?? []).filter((p) => p?.termin_id === id && planGeaendert(p.id)).length, "Probeplan", "Probepläne"),
    ];
  }
  return [];
}

/** Hängen hier Stufe-1-Angaben an diesem Eintrag? -> lesbare Gründe (leer = nein) */
export function hierGebraucht(daten, liste, id) {
  const gruende = [];
  const zahl = (n, eins, mehr) => (n ? [`${n} ${n === 1 ? eins : mehr}`] : []);
  const probe = (daten.berichte ?? []).filter((b) => b?.art !== "abend");
  if (liste === "personen") {
    gruende.push(...zahl((daten.honorare ?? []).filter((h) => h?.person_id === id).length, "Honorar", "Honorare"));
    gruende.push(...zahl(probe.filter((b) => (b.abwesend ?? []).some((a) => a?.person_id === id)).length, "Probenbericht", "Probenberichte"));
  }
  if (liste === "produktionen") gruende.push(...zahl((daten.honorare ?? []).filter((h) => h?.produktion_id === id).length, "Honorar", "Honorare"));
  if (liste === "gastspiele") gruende.push(...zahl((daten.gagen ?? []).filter((g) => g?.gastspiel_id === id).length, "Gage", "Gagen"));
  if (liste === "termine") gruende.push(...zahl(probe.filter((b) => b.termin_id === id).length, "Probenbericht", "Probenberichte"));
  return gruende;
}

// ---- Eindeutigkeit: was es je Abend / Serientag nur einmal geben darf ----------
//
// Zwei Rechner können gleichzeitig einen Abendbericht zum selben Abend
// anlegen. Beide Rechner müssen sich OHNE Absprache gleich entscheiden – sonst
// schicken sie sich ewig gegenseitig ihren Stand. Regel: Es bleibt der mit der
// kleineren Kennung; der andere wird als Hinweis mit vollem Inhalt gezeigt.
// Bei Serien: Zwei Termine für denselben Serientag -> der zweite wird ein
// einzelner Termin (nichts geht verloren).
function eindeutig(daten, hinweise) {
  const kleiner = (a, b) => (a.id < b.id ? a : b);
  const abend = new Map();
  for (const b of daten.berichte ?? []) {
    if (b?.art !== "abend") continue;
    const da = abend.get(b.termin_id);
    abend.set(b.termin_id, da ? kleiner(da, b) : b);
  }
  const weg = (daten.berichte ?? []).filter((b) => b?.art === "abend" && abend.get(b.termin_id) !== b);
  for (const b of weg) hinweise.push({ art: "doppelt", liste: "berichte", id: b.id, bleibt: abend.get(b.termin_id).id, inhalt: b });
  const tage = new Map();
  for (const t of daten.termine ?? []) {
    if (!t?.serie?.id) continue;
    const k = `${t.serie.id}|${t.serie.tag}`;
    const da = tage.get(k);
    tage.set(k, da ? kleiner(da, t) : t);
  }
  const einzeln = new Set();
  for (const t of daten.termine ?? []) {
    if (t?.serie?.id && tage.get(`${t.serie.id}|${t.serie.tag}`) !== t) {
      einzeln.add(t.id);
      hinweise.push({ art: "einzeln", liste: "termine", id: t.id });
    }
  }
  return {
    ...daten,
    berichte: (daten.berichte ?? []).filter((b) => !weg.includes(b)),
    termine: einzeln.size ? daten.termine.map((t) => (einzeln.has(t.id) ? { ...t, serie: null } : t)) : daten.termine,
  };
}

/**
 * Zwei Abläufe zu derselben Probe (zwei Rechner haben gleichzeitig einen
 * angelegt): Es bleibt einer, unter der kleineren Kennung – und meine Fassung
 * gilt, die des Teams steht als Konflikt daneben (wie bei jedem Eintrag, den
 * beide geändert haben). WARUM kein Hinweis „doppelt“ wie beim Abendbericht:
 * So lässt sich der andere Ablauf mit einem Klick nehmen statt abtippen.
 */
function einProbeplanJeProbe(daten, mein, team, konflikte, hinweise) {
  const je = new Map();
  for (const p of daten.probeplaene ?? []) if (p?.termin_id) je.set(p.termin_id, [...(je.get(p.termin_id) ?? []), p]);
  if (![...je.values()].some((x) => x.length > 1)) return daten;
  const meine = nachId(mein.listen.probeplaene);
  const vomTeam = nachId(team.listen.probeplaene);
  const ersatz = new Map(); // alte Kennung -> Eintrag oder null (fällt weg)
  for (const plaene of je.values()) {
    if (plaene.length < 2) continue;
    const id = plaene.map((p) => p.id).sort()[0];
    const gilt = plaene.find((p) => meine.has(p.id)) ?? plaene.find((p) => p.id === id);
    const anderer = plaene.find((p) => p !== gilt && vomTeam.has(p.id));
    const [fassung] = geteilterStand({ probeplaene: [{ ...gilt, id }] }).listen.probeplaene;
    if (anderer) {
      const dort = { ...vomTeam.get(anderer.id), id };
      const ohneZeit = ({ geaendert_am: _, ...rest }) => rest;
      if (!gleich(ohneZeit(fassung), ohneZeit(dort))) konflikte.push({ liste: "probeplaene", id, mein: fassung, team: dort });
    }
    for (const p of plaene) ersatz.set(p.id, p === gilt ? { ...gilt, id } : null);
  }
  // „Neu vom Team“ stimmt für diese Abläufe nicht mehr – der Konflikt sagt alles.
  const uebrig = hinweise.filter((h) => !(h.liste === "probeplaene" && ersatz.has(h.id)));
  hinweise.splice(0, hinweise.length, ...uebrig);
  return { ...daten, probeplaene: daten.probeplaene.flatMap((p) => (ersatz.has(p?.id) ? (ersatz.get(p.id) ?? []) : p)) };
}

// ---- Zusammenführen ------------------------------------------------------------

/** Ist das ein vollständiger gemeinsamer Stand? (Fehlt eine Liste, hieße das „alles gelöscht“.) */
function vollstaendig(stand) {
  return !!stand && typeof stand === "object" && !!stand.listen && Object.keys(GETEILT).every((l) => Array.isArray(stand.listen[l]));
}

/**
 * Ein früher gemerkter gemeinsamer Stand kennt neuere Listen noch nicht: Dort
 * stand damals nichts Gemeinsames, also leer. Ohne das müsste sich jedes Team
 * nach einer Aktualisierung neu verbinden.
 */
function neueListenErgaenzen(stand) {
  if (!stand?.listen) return stand;
  const listen = { ...Object.fromEntries(NEUE_LISTEN.map((l) => [l, []])), ...stand.listen };
  // Ebenso neue Felder (Szenen): Ohne das sähe hier jede Produktion „von mir
  // geändert“ aus – und eine leere Szenen-Liste könnte die des Teams verdrängen.
  for (const [l, felder] of Object.entries(NEUE_FELDER)) {
    if (Array.isArray(listen[l])) listen[l] = listen[l].map((e) => ({ ...Object.fromEntries(felder.map((f) => [f, []])), ...e }));
  }
  return { ...stand, listen };
}

/**
 * Wo das Paket des Teams gar nichts sagt (team.ohne, ältere Dispo), darf auch
 * nichts verglichen werden – „nicht angegeben“ ist weder geändert noch gelöscht.
 *  - Ganze Liste: Das Team gilt als unverändert.
 *  - Neues Feld (Szenen): In allen drei Ständen steht, was hier steht. So kommt
 *    ein geänderter Titel trotzdem an, ohne dass die Szenen einen Konflikt machen.
 * -> { B, T }
 */
function vergleichbar(team, liste, B, M) {
  if (team.ohne?.includes(liste)) return { B, T: B };
  const T = nachId(team.listen[liste]);
  const felder = (NEUE_FELDER[liste] ?? []).filter((f) => team.ohne?.includes(`${liste}.${f}`));
  if (!felder.length) return { B, T };
  const hier = (stand) => new Map([...stand].map(([id, x]) => [id, { ...x, ...Object.fromEntries(felder.map((f) => [f, (M.get(id) ?? B.get(id))?.[f] ?? []])) }]));
  return { B: hier(B), T: hier(T) };
}

/**
 * Änderungen vom Team einarbeiten.
 *   daten = eigener Stand (alles, auch Stufe 1)
 *   basis = zuletzt gemeinsamer Stand (geteilterStand-Form; LEER bei einer
 *           neuen Organisation beim Beitreten)
 *   team  = gemeinsamer Stand vom Server (stufen.ausPaketen)
 * -> { daten, basis (= team, ab jetzt der gemeinsame Ausgangsstand),
 *      konflikte: [{liste, id, mein, team}]  – beide geändert, meins gilt,
 *      hinweise:  [{art, liste, id, gruende?}] – was sich durchs Team änderte,
 *      senden: true, wenn der eigene Stand jetzt vom Team abweicht }
 * art: "neu" | "geaendert" | "geloescht" | "archiviert" (gelöscht, aber hier
 *      gebraucht) | "wiederhergestellt" (ich hatte gelöscht, das Team
 *      geändert) | "behalten" (das Team hatte gelöscht, ich geändert oder
 *      noch verwendet) | "doppelt" (zweiter Abendbericht zum selben Abend,
 *      mit inhalt) | "einzeln" (zweiter Termin für denselben Serientag)
 * Die Hinweise und Konflikte muss der Aufrufer selbst aufheben: Nach dem
 * nächsten Senden steht die andere Fassung nirgends mehr.
 */
export function zusammenfuehren(daten, basis, team, { heute = heuteLokal() } = {}) {
  if (basis !== LEER) basis = neueListenErgaenzen(basis);
  if (basis !== LEER && !vollstaendig(basis)) throw new Error("Es fehlt der gemeinsame Ausgangsstand – bitte zuerst neu mit dem Team verbinden.");
  if (!vollstaendig(team)) throw new Error("Der Team-Stand ist unvollständig – nichts übernommen.");
  const mein = geteilterStand(daten);
  let neu = { ...daten };
  const konflikte = [];
  const hinweise = [];
  const loeschen = []; // [liste, id] – erst am Ende, wenn klar ist, wer noch worauf zeigt

  // Die Organisation selbst (Name, Regeln) – wie ein Eintrag.
  const [bo, mo, to] = [basis.org, mein.org, team.org];
  if (!gleich(mo, to)) {
    if (basis === LEER || gleich(mo, bo)) {
      neu = einsetzen(neu, to, ORG_GETEILT);
      hinweise.push({ art: "geaendert", liste: "org", id: "" });
    } else if (!gleich(to, bo)) {
      konflikte.push({ liste: "org", id: "", mein: mo, team: to });
    }
  }

  for (const [liste, schema] of Object.entries(GETEILT)) {
    const M = nachId(mein.listen[liste]);
    const { B, T } = vergleichbar(team, liste, nachId(basis.listen?.[liste]), M);
    if (MITWIRKENDE_LISTEN.has(liste)) {
      neu[liste] = listeEinarbeiten(liste, { lokal: Array.isArray(neu[liste]) ? neu[liste] : [], B, M, T, einsetzen: (alt, x) => einsetzen(alt, x, schema), gleich, heute, hinweise, konflikte });
      continue;
    }
    const eintraege = Array.isArray(neu[liste]) ? [...neu[liste]] : [];
    const stelle = (id) => eintraege.findIndex((e) => geteilt(liste, e) && e.id === id);
    const setzen = (id, t) => {
      const i = stelle(id);
      if (i >= 0) eintraege[i] = einsetzen(eintraege[i], t, schema);
      else eintraege.push(einsetzen(undefined, t, schema));
    };
    for (const id of new Set([...B.keys(), ...M.keys(), ...T.keys()])) {
      const b = B.get(id);
      const m = M.get(id);
      const t = T.get(id);
      if (gleich(m, t)) continue;
      if (gleich(m, b)) {
        // Nur das Team hat geändert.
        if (t) {
          setzen(id, t);
          hinweise.push({ art: m ? "geaendert" : "neu", liste, id });
        } else loeschen.push([liste, id]);
        continue;
      }
      if (gleich(t, b)) continue; // Nur ich habe geändert – geht beim Senden raus.
      // Beide haben geändert.
      if (!m) {
        setzen(id, t); // Ich hatte gelöscht, das Team geändert: Die Änderung gewinnt.
        hinweise.push({ art: "wiederhergestellt", liste, id });
      } else if (!t) {
        hinweise.push({ art: "behalten", liste, id }); // Das Team hatte gelöscht, ich geändert.
      } else {
        const gemischt = beideGeaendert(liste, b, m, t);
        if (gemischt !== m) setzen(id, gemischt);
        if (!gleich(gemischt, t)) konflikte.push({ liste, id, mein: gemischt, team: t });
        else hinweise.push({ art: "geaendert", liste, id });
      }
    }
    neu[liste] = eintraege;
  }

  // Löschen vom Team – in fester Reihenfolge, damit nichts ins Leere zeigt.
  const [planBasis, planMein] = [nachId(basis.listen?.probeplaene), nachId(mein.listen.probeplaene)];
  const planGeaendert = (id) => planMein.has(id) && !gleich(planMein.get(id), planBasis.get(id));
  for (const liste of LOESCH_REIHENFOLGE) {
    for (const [l, id] of loeschen) {
      if (l !== liste) continue;
      const passt = (e) => geteilt(liste, e) && e.id === id;
      const verwendet = nochVerwendet(neu, liste, id, planGeaendert);
      if (verwendet.length) {
        // Hier inzwischen woanders eingetragen: bleibt (und geht so wieder ans Team).
        hinweise.push({ art: "behalten", liste, id, gruende: verwendet });
        continue;
      }
      const gruende = hierGebraucht(neu, liste, id);
      if (gruende.length && (ARCHIVIERBAR.has(liste) || liste === "termine")) {
        neu[liste] = neu[liste].map((e) => (passt(e) ? (liste === "termine" ? { ...e, status: "abgesagt" } : { ...e, archiviert: true }) : e));
        hinweise.push({ art: "archiviert", liste, id, gruende });
        continue;
      }
      neu[liste] = neu[liste].filter((e) => !passt(e));
      hinweise.push({ art: "geloescht", liste, id });
      // Eine gelöschte Person behält keinen gültigen Link (wie bestand.loeschen).
      if (liste === "personen" && neu.weblinks?.length) {
        neu.weblinks = neu.weblinks.map((l) => (l.person_id === id && !l.gesperrt_am ? linkGrabstein(l, heute) : l));
      }
    }
  }

  // Ein Ablauf ohne seine Probe geht mit – wie beim Löschen hier (termine.js).
  // Und jeder Block hat eine (leere) interne Notiz: Vom Team kommt sie nie mit.
  if (neu.probeplaene?.length) {
    const da = new Set((neu.termine ?? []).map((t) => t?.id));
    neu.probeplaene = neu.probeplaene
      .filter((p) => da.has(p?.termin_id))
      .map((p) => ((p.bloecke ?? []).every((b) => "notiz" in b) ? p : { ...p, bloecke: p.bloecke.map((b) => ({ ...b, notiz: b.notiz ?? "" })) }));
    neu = einProbeplanJeProbe(neu, mein, team, konflikte, hinweise);
  }
  // Erst Räume zurückholen, dann Sperren ohne Raum entfernen (bestand.js).
  neu = normalisieren(raumsperrenAufraeumen(raeumeZurueck(eindeutig(neu, hinweise), mein, hinweise)));
  // Ob ein Terminvorschlag läuft, hängt an seinem Termin – darum ganz am Ende.
  if (!team.ohne?.includes("vorschlaege")) Object.assign(neu, vorschlaegeOrdnen(daten, neu, { T: nachId(team.listen.vorschlaege), heute, hinweise }));
  return { daten: neu, basis: team.ohne ? { org: team.org, listen: team.listen } : team, konflikte, hinweise, senden: standText(geteilterStand(neu)) !== standText(team) };
}

/**
 * Räume: Hat das Team einen Raum aus einer Spielstätte entfernt, in dem hier
 * noch Termine liegen, kommt er (archiviert) zurück – sonst zeigten die
 * Termine ins Leere. Geht so auch wieder ans Team.
 */
function raeumeZurueck(daten, mein, hinweise) {
  const genutzt = new Set((daten.termine ?? []).map((t) => t?.raum_id).filter(Boolean));
  const da = new Set((daten.spielstaetten ?? []).flatMap((s) => (s.raeume ?? []).map((r) => r.id)));
  const fehlt = [...genutzt].filter((r) => !da.has(r));
  if (!fehlt.length) return daten;
  const vorher = new Map(mein.listen.spielstaetten.flatMap((s) => (s.raeume ?? []).map((r) => [r.id, s.id])));
  const alt = new Map((mein.listen.spielstaetten ?? []).flatMap((s) => (s.raeume ?? []).map((r) => [r.id, r])));
  const spielstaetten = (daten.spielstaetten ?? []).map((s) => {
    const zurueck = fehlt.filter((r) => vorher.get(r) === s.id && alt.has(r));
    if (!zurueck.length) return s;
    for (const r of zurueck) hinweise.push({ art: "behalten", liste: "raeume", id: r, gruende: ["Termine"] });
    return { ...s, raeume: [...(s.raeume ?? []), ...zurueck.map((r) => ({ ...alt.get(r), archiviert: true }))] };
  });
  return { ...daten, spielstaetten };
}

/**
 * „Die andere Fassung nehmen“ bei einem Konflikt: den Eintrag auf die
 * Team-Fassung setzen (eigene Stufe-1-Felder bleiben).
 */
export function teamFassungNehmen(daten, konflikt) {
  if (konflikt.liste === "org") return normalisieren(einsetzen(daten, konflikt.team, ORG_GETEILT));
  const schema = GETEILT[konflikt.liste];
  if (!schema) throw new Error("Unbekannte Liste.");
  const eintraege = [...(daten[konflikt.liste] ?? [])];
  const i = eintraege.findIndex((e) => geteilt(konflikt.liste, e) && e.id === konflikt.id);
  if (MITWIRKENDE_LISTEN.has(konflikt.liste)) {
    // Von diesen Listen gibt es nur bei offenen Anfragen und Vorschlägen
    // Konflikte. Beendet bleibt beendet, und der Server muss die andere Fassung
    // erst bekommen.
    const offen = { anfragen: ["Diese Anfrage", { gemeldet: false }], vorschlaege: ["Dieser Terminvorschlag", { gemeldet_stand: "" }] }[konflikt.liste];
    if (!offen) throw new Error("Hier gibt es keine Wahl zwischen zwei Fassungen.");
    if (i < 0 || eintraege[i].beendet_am || konflikt.team?.beendet_am) throw new Error(`${offen[0]} ist inzwischen beendet.`);
    eintraege[i] = { ...einsetzen(eintraege[i], konflikt.team, schema), ...offen[1] };
    return normalisieren({ ...daten, [konflikt.liste]: eintraege });
  }
  if (i >= 0) eintraege[i] = einsetzen(eintraege[i], konflikt.team, schema);
  else eintraege.push(einsetzen(undefined, konflikt.team, schema));
  return normalisieren({ ...daten, [konflikt.liste]: eintraege });
}

/** Beitreten (2a): eine NEUE Organisation nur aus dem Team-Stand. */
export function ausTeam(team, jetzt, appVersion, name = "Team") {
  const leer = neueOrganisation(name, jetzt, appVersion);
  return zusammenfuehren(leer, LEER, team);
}

function heuteLokal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
