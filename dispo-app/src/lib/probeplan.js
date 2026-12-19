// Probeplan (PP1): der genaue Ablauf einer Probe in Blöcken.
// Reine Logik ohne Fenster und Tresor, darum mit `npm test` prüfbar.
//
// Eine Probe ist in Dispo EIN Termin (z. B. 10:00–14:00, ganze Besetzung).
// Der Probeplan teilt sie in Blöcke: „10:30–12:00 Szene 3 – Ana, Ben, Cem“,
// „12:00–12:45 Pause“ … Daraus rechnet Dispo den ABRUF je Person aus:
// Dora muss erst um 12:45 da sein.
//
// WARUM eine eigene Liste (daten.probeplaene) und kein Feld am Termin:
// - Das Terminfenster baut den Termin beim Speichern Feld für Feld neu
//   (terminPruefen) – ein Zusatzfeld würde dort still verschwinden.
// - Was an einem Termin hängt, wird später teilweise mit dem Server geteilt.
//   Getrennt gespeichert kann ein Ablauf nicht aus Versehen mitreisen.
//   Datenstufe: Stufe 2 (PP6, Nutzer 11.12./13.12.2026) – geht nur
//   team-verschlüsselt zu den anderen Planungsrechnern. Die interne Notiz
//   eines Blocks bleibt Stufe 1. Ein neues Feld muss in stufen.js
//   (PROBEPLAN_2) stehen, sonst kommt es bei den anderen nicht an.
// - Wie bei den Berichten: je Probe höchstens ein Probeplan (über
//   termin_id); wird die Probe gelöscht, verschwindet er mit (termine.js).
//
// Szenen (Nutzer 11.12.2026: eigene Szenen-Liste) stehen an der Produktion
// (bestand.js, produktion.szenen) und zeigen auf Rollen – nach einer
// Umbesetzung stimmt eine Szene also weiter.
import { text, mehrzeilig, datumGueltig } from "./bestand.js";
import { zeitGueltig, zeitspanne, tagNummer, beteiligteAufloesen, beteiligteBereinigen, sperrSpanne, sperreGueltig, terminSetzen, sortiert, ueberNacht } from "./termine.js";

export const BLOCK_ARTEN = [
  { wert: "block", text: "Block" },
  { wert: "pause", text: "Pause" },
];
export const PROBEN_ARTEN = ["probe", "endprobe"];
export const MAX_BLOECKE = 40;
export const INHALT_MAX = 200;
export const HINWEIS_MAX = 300;
export const NOTIZ_MAX = 500;

/**
 * Schickt Dispo freigegebene Abläufe lesbar an den Server? Ja, ab Dispo 0.3.0.
 * Ein Server ohne den Teil PP8 (71190f9) lehnt die GANZE Sendung ab, sobald ein
 * Ablauf darin steht – dann käme gar kein Termin mehr an. Darum: ERST den Server
 * aufspielen, DANN diese Dispo ausliefern (veroeffentlichen.ps1 prüft das).
 * false = Notschalter: Paket wie vor PP7, kein Freigabe-Knopf.
 */
export const ABLAUF_SENDEN = true;

/** Freigabe-Knopf zeigen? Beim Entwickeln (tauri dev) auch bei ausgeschaltetem Senden. */
export const FREIGABE_SICHTBAR = ABLAUF_SENDEN || import.meta.env?.DEV === true;

/** Kann dieser Termin einen Probeplan haben? (Probe oder Endprobe) */
export const istProbe = (t) => PROBEN_ARTEN.includes(t?.art);

/** Probeplan zu einem Termin (oder null). */
export const probeplanFinden = (daten, terminId) => (daten?.probeplaene ?? []).find((p) => p?.termin_id === terminId) ?? null;

const terminFinden = (daten, id) => (daten?.termine ?? []).find((t) => t.id === id) ?? null;
const produktionFinden = (daten, id) => (daten?.produktionen ?? []).find((p) => p.id === id) ?? null;
const personFinden = (daten, id) => (daten?.personen ?? []).find((p) => p.id === id) ?? null;
const min = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
const hhmm = (m) => {
  const x = ((m % 1440) + 1440) % 1440;
  return `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`;
};
const nachRufname = (a, b) => a.rufname.localeCompare(b.rufname, "de");

/** Neuer, leerer Probeplan zu einer Probe. */
// probe_von: Beginn der Probe beim letzten Speichern. Daran erkennt Dispo,
// dass die Probe inzwischen verschoben wurde („Blöcke mitverschieben?“) –
// und verwechselt das nicht mit einem Ablauf, der absichtlich später beginnt.
export function leerProbeplan(id, termin) {
  return { id, termin_id: termin.id, probe_von: termin.von, ganz: [], bloecke: [], freigegeben_am: null, geaendert_am: "" };
}

/**
 * Neuer Block: beginnt dort, wo der letzte aufhört (sonst mit der Probe),
 * und dauert eine Stunde – höchstens bis zum Ende der Probe.
 */
export function neuerBlock(id, termin, plan, art = "block") {
  const bl = plan?.bloecke ?? [];
  const letzter = bl.length ? bl.reduce((a, b) => (blockSpanne(termin, b).ende > blockSpanne(termin, a).ende ? b : a)) : null;
  const t = zeitspanne(termin);
  let beginn = letzter && zeitGueltig(letzter.bis) ? blockSpanne(termin, letzter).ende : t.beginn;
  if (beginn >= t.ende) beginn = t.beginn;
  const ende = Math.min(beginn + (art === "pause" ? 30 : 60), t.ende);
  return { id, art, von: hhmm(beginn), bis: hhmm(ende > beginn ? ende : beginn + 30), szenen: [], inhalt: "", beteiligte: [], hinweis: "", notiz: "" };
}

/**
 * Beginn und Ende eines Blocks in Minuten (wie zeitspanne() in termine.js).
 * Geht die Probe über Mitternacht, gehört ein Block „vor“ ihrem Beginn
 * (z. B. 00:30) zum Folgetag.
 */
export function blockSpanne(termin, b) {
  const tag = tagNummer(termin.datum) * 1440;
  const t = zeitspanne(termin);
  let beginn = tag + min(b.von);
  if (beginn < t.beginn && ueberNacht(termin)) beginn += 1440;
  let ende = tag + min(b.bis);
  while (ende <= beginn) ende += 1440;
  return { beginn, ende };
}

/** "10:30–12:00" */
export const blockZeit = (b) => `${b.von}–${b.bis}`;

// ---- Szenen ------------------------------------------------------------------

/** Szenen einer Produktion in Stück-Reihenfolge (leer ohne Produktion). */
export const szenenVon = (daten, produktionId) => produktionFinden(daten, produktionId)?.szenen ?? [];

/** Name einer Szene (oder "?"). */
export function szeneName(daten, produktionId, szeneId) {
  return szenenVon(daten, produktionId).find((s) => s.id === szeneId)?.name || "?";
}

/** Personen + offene Rollen einer Szene. -> { personen: [Person], offen: ["Rolle"] } */
export function szenePersonen(daten, produktionId, szeneId) {
  const p = produktionFinden(daten, produktionId);
  const s = p?.szenen?.find((x) => x.id === szeneId);
  const ids = new Set();
  const offen = [];
  for (const z of (p?.besetzung ?? []).filter((x) => s?.rollen?.includes(x.id))) {
    if (z.person_id && personFinden(daten, z.person_id)) ids.add(z.person_id);
    else offen.push(z.rolle || "Rolle ohne Namen");
  }
  return { personen: [...ids].map((id) => personFinden(daten, id)).sort(nachRufname), offen };
}

// ---- Wer ist in einem Block? ---------------------------------------------------

/**
 * Personen eines Blocks: aus den Szenen (deren Rollen) und den eigens
 * gewählten Beteiligten (Person, Gruppe, Abteilung, ganze Besetzung).
 * Eine Pause gilt für alle und hat keine eigenen Personen.
 * -> { personen: [Person], offen: ["Rolle (Szene)"] }
 */
export function blockPersonen(daten, termin, b) {
  if (b.art === "pause") return { personen: [], offen: [] };
  const ids = new Set();
  const offen = [];
  for (const sid of b.szenen ?? []) {
    const r = szenePersonen(daten, termin.produktion_id, sid);
    for (const p of r.personen) ids.add(p.id);
    for (const o of r.offen) offen.push(`${o} („${szeneName(daten, termin.produktion_id, sid)}“)`);
  }
  const eigen = beteiligteAufloesen(daten, b.beteiligte ?? []);
  for (const p of eigen.personen) ids.add(p.id);
  offen.push(...eigen.offen);
  return { personen: [...ids].map((id) => personFinden(daten, id)).sort(nachRufname), offen: [...new Set(offen)] };
}

/**
 * Wer ist die GANZE Probe da (Nutzer 12.12.2026), z. B. Regie, Regieassistenz,
 * Inspizienz? Wie bei Blöcken: Person, Gruppe, Abteilung oder ganze Besetzung.
 * -> { personen: [Person], offen: ["Rolle"] }
 */
export function ganzPersonen(daten, plan) {
  const r = beteiligteAufloesen(daten, plan?.ganz ?? []);
  return { personen: r.personen.slice().sort(nachRufname), offen: r.offen };
}

// ---- Prüfen --------------------------------------------------------------------

/**
 * Formular -> { fehler, wert }. fehler ist { "block-<id>": "Satz", bloecke: "…" }.
 * Blöcke werden nach Beginn sortiert. Szenen nur, wenn es sie in der
 * Produktion der Probe gibt; Beteiligte nur, wenn es sie (noch) gibt.
 */
export function probeplanPruefen(f, daten, termin) {
  const fehler = {};
  const szenenIds = new Set(szenenVon(daten, termin.produktion_id).map((s) => s.id));
  const bloecke = (f.bloecke ?? []).map((b) => {
    const pause = b.art === "pause";
    return {
      id: b.id,
      art: pause ? "pause" : "block",
      von: String(b.von ?? ""),
      bis: String(b.bis ?? ""),
      szenen: pause ? [] : [...new Set(b.szenen ?? [])].filter((id) => szenenIds.has(id)),
      inhalt: text(b.inhalt, INHALT_MAX),
      beteiligte: pause ? [] : beteiligteBereinigen(b.beteiligte, daten),
      hinweis: mehrzeilig(b.hinweis, HINWEIS_MAX),
      notiz: mehrzeilig(b.notiz, NOTIZ_MAX),
    };
  });
  if (bloecke.length > MAX_BLOECKE) fehler.bloecke = `Höchstens ${MAX_BLOECKE} Blöcke je Probe.`;
  bloecke.forEach((b, i) => {
    const nr = `Block ${i + 1}`;
    if (!zeitGueltig(b.von) || !zeitGueltig(b.bis)) fehler[`block-${b.id}`] = `${nr}: Bitte Beginn und Ende als Uhrzeit eingeben, z. B. 10:30.`;
    else if (b.von === b.bis) fehler[`block-${b.id}`] = `${nr}: Beginn und Ende sind gleich.`;
    else if (b.art === "block" && !b.szenen.length && !b.inhalt && !b.beteiligte.length) fehler[`block-${b.id}`] = `${nr}: Bitte eine Szene, einen Inhalt oder Beteiligte angeben (oder den Block entfernen).`;
  });
  const ok = Object.keys(fehler).length === 0;
  const wert = {
    id: f.id,
    termin_id: termin.id,
    probe_von: termin.von,
    ganz: beteiligteBereinigen(f.ganz ?? [], daten),
    // Erst nach dem Prüfen sortieren: kaputte Zeiten lassen sich nicht einordnen.
    bloecke: ok ? bloecke.slice().sort((a, b) => blockSpanne(termin, a).beginn - blockSpanne(termin, b).beginn || blockSpanne(termin, a).ende - blockSpanne(termin, b).ende) : bloecke,
    freigegeben_am: typeof f.freigegeben_am === "string" && f.freigegeben_am ? f.freigegeben_am : null,
    geaendert_am: typeof f.geaendert_am === "string" ? f.geaendert_am : "",
  };
  return { fehler, wert };
}

// ---- Abruf je Person ---------------------------------------------------------------

/**
 * Wann muss wer da sein? Je Person erste bis letzte eigene Blockzeit; wer
 * bei „die ganze Probe da“ steht, die ganze Probe (ganz: true).
 * -> { personen: [{ person, von, bis, bloecke: [blockId], ganz }] (nach Beginn, dann Rufname),
 *      ohne: [Person] (bei der Probe, aber in keinem Block und nicht „ganz“) }
 * Ohne Block und ohne „ganz“ ist alles leer – dann gilt die ganze Probe.
 */
export function abruf(daten, termin, plan) {
  const bl = (plan?.bloecke ?? []).filter((b) => b.art !== "pause" && zeitGueltig(b.von) && zeitGueltig(b.bis));
  const ganz = ganzPersonen(daten, plan).personen;
  if (!bl.length && !ganz.length) return { personen: [], ohne: [] };
  const je = new Map();
  const t = zeitspanne(termin);
  for (const p of ganz) je.set(p.id, { person: p, beginn: t.beginn, ende: t.ende, bloecke: [], ganz: true });
  for (const b of bl) {
    const s = blockSpanne(termin, b);
    for (const p of blockPersonen(daten, termin, b).personen) {
      const x = je.get(p.id) ?? { person: p, beginn: s.beginn, ende: s.ende, bloecke: [], ganz: false };
      x.beginn = Math.min(x.beginn, s.beginn);
      x.ende = Math.max(x.ende, s.ende);
      x.bloecke.push(b.id);
      je.set(p.id, x);
    }
  }
  const personen = [...je.values()]
    .sort((a, b) => a.beginn - b.beginn || nachRufname(a.person, b.person))
    .map((x) => ({ person: x.person, von: hhmm(x.beginn), bis: hhmm(x.ende), bloecke: x.bloecke, ganz: x.ganz }));
  const ohne = beteiligteAufloesen(daten, termin.beteiligte).personen.filter((p) => !je.has(p.id));
  return { personen, ohne };
}

/**
 * Wer die ganze Probe da ist: die bei „die ganze Probe da“ (plan.ganz) und
 * alle Beteiligten, die in keinem Block stehen (Nutzer 12.12.2026). Aushang
 * und Handy nutzen dieselbe Regel. -> { personen: [Person], offen: ["Rolle"] }
 */
export function immerDa(daten, termin, plan) {
  const g = ganzPersonen(daten, plan);
  const ohne = abruf(daten, termin, plan).ohne.filter((p) => !g.personen.some((q) => q.id === p.id));
  return { personen: [...g.personen, ...ohne], offen: g.offen };
}

/** Abruf EINER Person (oder null, wenn sie in keinem Block steht). */
export const abrufVon = (daten, termin, plan, personId) => abruf(daten, termin, plan).personen.find((x) => x.person.id === personId) ?? null;

/** Personen aus Blöcken oder „ganz“, die (noch) nicht bei der Probe sind. -> [Person] */
export function fehlendeBeteiligte(daten, termin, plan) {
  const dabei = new Set(beteiligteAufloesen(daten, termin.beteiligte).personen.map((p) => p.id));
  const ids = new Set();
  for (const p of ganzPersonen(daten, plan).personen) if (!dabei.has(p.id)) ids.add(p.id);
  for (const b of plan?.bloecke ?? []) for (const p of blockPersonen(daten, termin, b).personen) if (!dabei.has(p.id)) ids.add(p.id);
  return [...ids].map((id) => personFinden(daten, id)).sort(nachRufname);
}

// ---- Hinweise (keine Sperre – Planen bleibt Sache der Menschen) --------------------

/**
 * -> [{ art, text, block_id?, person_id? }]
 *   ausserhalb   Block liegt (teils) außerhalb der Probe
 *   doppelt      dieselbe Person steht gleichzeitig in zwei Blöcken
 *   dazu         Person steht in einem Block oder bei „ganz“, ist aber nicht bei der Probe
 *                (wird beim Speichern dazugenommen, Nutzer 11.12.2026)
 *   offen        Rolle einer Szene ist noch nicht besetzt
 *   sperre       Person hat in der Blockzeit einen Sperrtermin (ohne Grund!)
 *   ohne         bei der Probe, aber in keinem Block und nicht bei „ganz“
 * Gründe von Sperrterminen erscheinen NIE (besonders geschützt).
 */
export function hinweise(daten, termin, plan) {
  const raus = [];
  const bl = (plan?.bloecke ?? []).filter((b) => zeitGueltig(b.von) && zeitGueltig(b.bis) && b.von !== b.bis);
  const t = zeitspanne(termin);
  const spannen = new Map(bl.map((b) => [b.id, blockSpanne(termin, b)]));
  for (const b of bl) {
    const s = spannen.get(b.id);
    if (s.beginn < t.beginn || s.ende > t.ende) raus.push({ art: "ausserhalb", block_id: b.id, text: `${b.art === "pause" ? "Pause" : "Block"} ${blockZeit(b)} liegt außerhalb der Probe (${termin.von}–${termin.bis}).` });
  }
  const leute = new Map(bl.map((b) => [b.id, blockPersonen(daten, termin, b)]));
  // Doppelt: je Person ihre Blöcke paarweise vergleichen.
  const jePerson = new Map();
  for (const b of bl) for (const p of leute.get(b.id).personen) jePerson.set(p.id, [...(jePerson.get(p.id) ?? []), b]);
  for (const [pid, liste] of jePerson) {
    for (let i = 0; i < liste.length; i++)
      for (let j = i + 1; j < liste.length; j++) {
        const a = spannen.get(liste[i].id);
        const c = spannen.get(liste[j].id);
        if (a.beginn < c.ende && c.beginn < a.ende)
          raus.push({ art: "doppelt", person_id: pid, block_id: liste[j].id, text: `${personFinden(daten, pid).rufname} steht gleichzeitig in zwei Blöcken (${blockZeit(liste[i])} und ${blockZeit(liste[j])}).` });
      }
  }
  for (const p of fehlendeBeteiligte(daten, termin, plan)) raus.push({ art: "dazu", person_id: p.id, text: `${p.rufname} ist noch nicht bei der Probe – wird beim Speichern dazugenommen.` });
  const offen = new Set();
  for (const b of bl) for (const o of leute.get(b.id).offen) offen.add(o);
  for (const o of ganzPersonen(daten, plan).offen) offen.add(`${o} (ganze Probe)`);
  for (const o of offen) raus.push({ art: "offen", text: `Noch nicht besetzt: ${o}.` });
  for (const [pid, liste] of jePerson) {
    const p = personFinden(daten, pid);
    for (const sp of p.sperrtermine ?? []) {
      if (!sperreGueltig(sp)) continue;
      const z = sperrSpanne(sp);
      const treffer = liste.filter((b) => z.beginn < spannen.get(b.id).ende && spannen.get(b.id).beginn < z.ende);
      if (treffer.length) raus.push({ art: "sperre", person_id: pid, block_id: treffer[0].id, text: `${p.rufname} kann ${sp.weich ? "vielleicht " : ""}nicht während ${treffer.map(blockZeit).join(", ")} (Sperrtermin).` });
    }
  }
  if (bl.some((b) => b.art !== "pause")) for (const p of abruf(daten, termin, plan).ohne) raus.push({ art: "ohne", person_id: p.id, text: `${p.rufname} ist bei der Probe, aber in keinem Block.` });
  return raus;
}

// ---- Speichern --------------------------------------------------------------------

/**
 * Geprüften Probeplan speichern. Personen aus Blöcken, die nicht bei der
 * Probe sind, kommen als einzelne Personen zu den Beteiligten der Probe
 * (Nutzer 11.12.2026). Ein leerer, nie freigegebener Plan wird entfernt.
 * Ob der Ablauf freigegeben ist, gilt immer so, wie es GESPEICHERT ist – nie
 * wie im Entwurf auf dem Bildschirm. WARUM: Gibt jemand anderes im Team
 * inzwischen frei oder zieht zurück, würde der ältere Entwurf das sonst still
 * rückgängig machen. Ändern geht nur über freigabeSetzen().
 * -> { daten, dazu: [Person] }
 */
export function speichern(daten, entwurf, jetzt) {
  const termin = terminFinden(daten, entwurf.termin_id);
  if (!termin) throw new Error("Diese Probe gibt es nicht (mehr).");
  const plan = { ...entwurf, freigegeben_am: probeplanFinden(daten, entwurf.termin_id)?.freigegeben_am || null };
  const andere = (daten.probeplaene ?? []).filter((p) => p.termin_id !== plan.termin_id);
  if (!plan.bloecke.length && !(plan.ganz ?? []).length && !plan.freigegeben_am) return { daten: { ...daten, probeplaene: andere }, dazu: [] };
  const dazu = fehlendeBeteiligte(daten, termin, plan);
  let neu = { ...daten, probeplaene: [...andere, { ...plan, geaendert_am: jetzt }] };
  if (dazu.length) neu = terminSetzen(neu, { ...termin, beteiligte: [...termin.beteiligte, ...dazu.map((p) => ({ typ: "person", person_id: p.id }))] });
  return { daten: neu, dazu };
}

/** Probeplan einer Probe entfernen. */
export const entfernen = (daten, terminId) => ({ ...daten, probeplaene: (daten.probeplaene ?? []).filter((p) => p.termin_id !== terminId) });

// ---- Freigabe für Mitwirkende (PP7) ----------------------------------------------

const echteBloecke = (plan) => (plan?.bloecke ?? []).filter((b) => b && b.art !== "pause" && zeitGueltig(b.von) && zeitGueltig(b.bis));

/** Freigeben lohnt erst mit einem Block – ohne sagt der Termin selbst schon alles. */
export const freigabeMoeglich = (plan) => echteBloecke(plan).length > 0;

/**
 * Gespeicherten Ablauf freigeben (an = true) oder die Freigabe zurückziehen.
 * Einmal freigegeben, gehen spätere Änderungen beim Speichern automatisch mit
 * (Nutzer 11.12.2026). Das erste Datum bleibt stehen.
 */
export function freigabeSetzen(daten, terminId, an, jetzt) {
  const plan = probeplanFinden(daten, terminId);
  if (!plan) throw new Error("Diese Probe hat noch keinen gespeicherten Ablauf.");
  if (an && !freigabeMoeglich(plan)) throw new Error("Zum Freigeben braucht der Ablauf mindestens einen Block.");
  // Ein leerer Plan bestand nur noch wegen der Freigabe.
  if (!an && !plan.bloecke.length && !(plan.ganz ?? []).length) return entfernen(daten, terminId);
  return { ...daten, probeplaene: daten.probeplaene.map((p) => (p === plan ? { ...p, freigegeben_am: an ? p.freigegeben_am || jetzt : null } : p)) };
}

/**
 * Was der Server vom Ablauf EINER Probe sehen darf (Stufe 3, CLAUDE.md
 * Punkt 4 „Probeplan“) – oder null. Nur: Probe fest, Ablauf freigegeben,
 * mindestens ein Block. Feld für Feld gebaut; die interne Notiz fehlt immer.
 * Personen sind schon aufgelöst (nur Kennungen) und nur solche, die auch bei
 * der Probe stehen – alle anderen bekämen die Probe ohnehin nicht zu sehen.
 *
 * Wurde die Probe verschoben und stehen die Blöcke noch auf der alten Zeit,
 * geht nichts hinaus: Lieber sieht jemand nur die Probe als eine falsche
 * Anwesenheitszeit. Nach „Blöcke mitverschieben“ ist der Ablauf wieder da.
 */
export function ablaufFuerServer(daten, termin) {
  if (!istProbe(termin) || termin.status !== "fest") return null;
  if (!datumGueltig(termin.datum) || !zeitGueltig(termin.von) || !zeitGueltig(termin.bis)) return null;
  const plan = probeplanFinden(daten, termin.id);
  if (!plan?.freigegeben_am || !freigabeMoeglich(plan) || versatz(termin, plan)) return null;
  const dabei = new Set(beteiligteAufloesen(daten, termin.beteiligte ?? []).personen.map((p) => p.id));
  const ids = (personen) => [...new Set(personen.map((p) => p.id))].filter((id) => dabei.has(id));
  const szenen = szenenVon(daten, termin.produktion_id);
  return {
    ganz: ids(immerDa(daten, termin, plan).personen),
    bloecke: plan.bloecke
      .filter((b) => b && zeitGueltig(b.von) && zeitGueltig(b.bis))
      .map((b) => ({ b, s: blockSpanne(termin, b) }))
      .sort((x, y) => x.s.beginn - y.s.beginn || x.s.ende - y.s.ende)
      .map(({ b }) => ({
        id: b.id,
        art: b.art === "pause" ? "pause" : "block",
        von: b.von,
        bis: b.bis,
        szenen: (b.szenen ?? []).map((id) => szenen.find((s) => s.id === id)).filter(Boolean).map((s) => ({ id: s.id, name: s.name })),
        inhalt: b.inhalt ?? "",
        hinweis: b.hinweis ?? "",
        personen: ids(blockPersonen(daten, termin, b).personen),
      })),
  };
}

// ---- Verschieben und Übernehmen -------------------------------------------------------

/** Alle Blöcke um n Minuten verschieben (negativ = früher). */
export function verschieben(plan, n) {
  const um = (s) => (zeitGueltig(s) ? hhmm(min(s) + n) : s);
  return { ...plan, bloecke: plan.bloecke.map((b) => ({ ...b, von: um(b.von), bis: um(b.bis) })) };
}

/** Abstand zweier Uhrzeiten in Minuten, kürzester Weg (−720 … 720). */
function abstand(von, nach) {
  let d = min(nach) - min(von);
  if (d > 720) d -= 1440;
  if (d < -720) d += 1440;
  return d;
}

/**
 * Wurde die Probe seit dem Speichern des Ablaufs verschoben? -> Minuten
 * (0 = nein; null = kein Ablauf oder unbekannt). Dann bietet die Ansicht
 * „Blöcke mitverschieben“ an.
 */
export function versatz(termin, plan) {
  if (!(plan?.bloecke ?? []).length || !zeitGueltig(plan.probe_von) || !zeitGueltig(termin.von)) return null;
  return abstand(plan.probe_von, termin.von);
}

/**
 * Ablauf einer anderen Probe übernehmen (Nutzer 11.12.2026). Abstand zum
 * Beginn bleibt gleich; die Blöcke bekommen neue Kennungen. Szenen nur, wenn
 * beide Proben zur selben Produktion gehören.
 */
export function uebernehmen(daten, quelleTermin, quellePlan, zielTermin, neueId) {
  const n = zeitGueltig(quelleTermin.von) && zeitGueltig(zielTermin.von) ? abstand(quelleTermin.von, zielTermin.von) : 0;
  const gleicheProduktion = quelleTermin.produktion_id && quelleTermin.produktion_id === zielTermin.produktion_id;
  const kopie = verschieben(quellePlan, n);
  // Andere Produktion: „ganze Besetzung“ und Gruppen von DORT passen hier
  // nicht (sonst käme beim Speichern das fremde Ensemble zur Probe).
  const passend = (liste) => JSON.parse(JSON.stringify(liste ?? [])).filter((e) => gleicheProduktion || !e?.produktion_id || e.produktion_id === zielTermin.produktion_id);
  return {
    ...leerProbeplan(neueId(), zielTermin),
    ...(probeplanFinden(daten, zielTermin.id) ? { id: probeplanFinden(daten, zielTermin.id).id, freigegeben_am: probeplanFinden(daten, zielTermin.id).freigegeben_am } : {}),
    ganz: passend(quellePlan.ganz),
    bloecke: kopie.bloecke.map((b) => ({ ...JSON.parse(JSON.stringify(b)), id: neueId(), szenen: gleicheProduktion ? [...b.szenen] : [], beteiligte: passend(b.beteiligte) })),
  };
}

/**
 * Woher lässt sich ein Ablauf übernehmen? Andere Proben mit gespeichertem
 * Ablauf (Blöcke oder „ganze Probe“). Erst dieselbe Produktion, dann die
 * zeitlich nächsten. -> [{ termin, plan }] (höchstens max)
 */
export function quellenFuer(daten, termin, max = 40) {
  const tage = (x) => Math.abs(tagNummer(x.datum) - tagNummer(termin.datum));
  const gleich = (x) => (x.produktion_id && x.produktion_id === termin.produktion_id ? 0 : 1);
  return (daten?.probeplaene ?? [])
    .filter((p) => p.termin_id !== termin.id && ((p.bloecke ?? []).length || (p.ganz ?? []).length))
    .map((plan) => ({ termin: terminFinden(daten, plan.termin_id), plan }))
    .filter((q) => q.termin && datumGueltig(q.termin.datum))
    .sort((x, y) => gleich(x.termin) - gleich(y.termin) || tage(x.termin) - tage(y.termin) || x.termin.datum.localeCompare(y.termin.datum))
    .slice(0, max);
}

// ---- Listen für die Ansicht -------------------------------------------------------------

/**
 * Proben (und Endproben) in einem Zeitraum, optional nur einer Produktion.
 * Abgesagte bleiben drin (die Ansicht zeigt sie durchgestrichen).
 */
export function probenIm(daten, { von, bis, produktionId = null }) {
  if (!datumGueltig(von) || !datumGueltig(bis)) return [];
  return sortiert((daten?.termine ?? []).filter((t) => istProbe(t) && t.datum >= von && t.datum <= bis && (!produktionId || t.produktion_id === produktionId)));
}

/** Produktionen, für die es Proben gibt oder die nicht archiviert sind (für die Auswahl). */
export function produktionenZurWahl(daten) {
  const mitProbe = new Set((daten?.termine ?? []).filter(istProbe).map((t) => t.produktion_id));
  return (daten?.produktionen ?? []).filter((p) => !p.archiviert || mitProbe.has(p.id)).slice().sort((a, b) => a.titel.localeCompare(b.titel, "de"));
}

/** Kurz für die Liste: "4 Blöcke" · "ganze Probe festgelegt" · "noch kein Ablauf" */
export function planKurz(plan) {
  const n = (plan?.bloecke ?? []).filter((b) => b.art !== "pause").length;
  if (n) return `${n} ${n === 1 ? "Block" : "Blöcke"}`;
  return (plan?.ganz ?? []).length ? "nur „ganze Probe“" : "noch kein Ablauf";
}
