// Honorare und Verträge (Etappe D2e-1).
//
// Eine Vereinbarung gilt für EINE Person in EINER Produktion und besteht aus
// Posten, z. B. „Probenpauschale 1.500 €“ plus „je Vorstellung 250 €“. Dazu
// der Stand des Vertrags (kein Vertrag / verschickt / unterschrieben).
//
// Datenstufe 1 – nur dieser Rechner: Honorare und Verträge verlassen den
// Planungsrechner nie (Konzept, Grundregel des Ökosystems). Darum eine
// EIGENE Liste daten.honorare und nichts davon an Person oder Termin:
// Personen und Termine gehen ab D3 teilweise an den Server.
// Bewusst NICHT gespeichert: Vertragstext oder -datei, Bankdaten,
// Steuerangaben – nichts in Dispo braucht sie (Papierkram 3000 kümmert sich
// ums Bezahlen).
//
// Mengen (Tage, Vorstellungen, Stunden) rechnet `mengen()` immer frisch aus
// den Terminen – OHNE die Honorare zu lesen. So kann die Dispoplan-Version
// (D2f) Mengen zeigen, ohne je an Geld zu kommen. Geld in ganzen Cent.
//
// WARUM man die Menge auch selbst eintragen kann: Beteiligte werden erst
// beim Anzeigen aufgelöst. Wird eine Rolle umbesetzt, zählen auch schon
// gespielte Vorstellungen zur neuen Person. Für die Abrechnung ist die
// gezählte Menge darum ein VORSCHLAG; eine eigene Menge hat Vorrang.
import { text, mehrzeilig, datumGueltig, datumDeutsch } from "./bestand.js";
import * as t from "./termine.js";
import { centLesen, euro, eingabeText } from "../../../papierkram-app/src/lib/geld.js";

export { euro, eingabeText };

export const EINHEITEN = [
  { wert: "pauschal", text: "Pauschale", kurz: "pauschal", zaehlt: "einmal" },
  { wert: "vorstellung", text: "je Vorstellung", kurz: "Vorstellungen", zaehlt: "feste Vorstellungen" },
  { wert: "probentag", text: "je Probentag", kurz: "Probentage", zaehlt: "Tage mit fester Probe oder Endprobe" },
  { wert: "tag", text: "je Arbeitstag", kurz: "Arbeitstage", zaehlt: "Tage mit irgendeinem festen Termin (auch Aufbau, Reise …)" },
  { wert: "stunde", text: "je Stunde", kurz: "Stunden", zaehlt: "Stunden aller festen Termine" },
];
export const einheit = (w) => EINHEITEN.find((e) => e.wert === w) ?? EINHEITEN[0];

export const VERTRAG = [
  { wert: "keiner", text: "noch kein Vertrag" },
  { wert: "verschickt", text: "verschickt" },
  { wert: "unterschrieben", text: "unterschrieben" },
];
export const vertragText = (v) => {
  const s = VERTRAG.find((x) => x.wert === v?.status)?.text ?? VERTRAG[0].text;
  return v?.status !== "keiner" && datumGueltig(v?.am) ? `${s} am ${datumDeutsch(v.am)}` : s;
};

export const leerPosten = (id) => ({ id, einheit: "pauschal", satz_cent: 0, menge: null });
export function leerHonorar(id) {
  return { id, person_id: null, produktion_id: null, posten: [], vertrag: { status: "keiner", am: "" }, von: "", bis: "", notiz: "", geaendert_am: "" };
}

// ---- Mengen (ohne Geld) -----------------------------------------------------

const PROBE = new Set(["probe", "endprobe"]);

/**
 * Was eine Person in einer Produktion an Terminen hat.
 * -> { fest: {vorstellung, probentag, tag, minuten, von, bis},
 *      mitEntwuerfen: {…} }   (abgesagte zählen nie)
 * Zwei Termine an einem Tag = EIN Tag; ein Termin über Mitternacht gehört zu
 * dem Tag, an dem er beginnt.
 */
export function mengen(daten, personId, produktionId) {
  const eigene = (daten.termine ?? []).filter(
    (x) =>
      x.produktion_id === produktionId &&
      x.status !== "abgesagt" &&
      datumGueltig(x.datum) &&
      t.beteiligteAufloesen(daten, x.beteiligte).personen.some((p) => p.id === personId),
  );
  const zaehle = (liste) => {
    const tage = new Set(liste.map((x) => x.datum));
    const probentage = new Set(liste.filter((x) => PROBE.has(x.art)).map((x) => x.datum));
    let minuten = 0;
    for (const x of liste) {
      if (!t.zeitGueltig(x.von) || !t.zeitGueltig(x.bis)) continue;
      const z = t.zeitspanne(x);
      minuten += z.ende - z.beginn;
    }
    const sortiert = [...tage].sort();
    return {
      vorstellung: liste.filter((x) => x.art === "vorstellung").length,
      probentag: probentage.size,
      tag: tage.size,
      minuten,
      von: sortiert[0] ?? "",
      bis: sortiert.at(-1) ?? "",
    };
  };
  return { fest: zaehle(eigene.filter((x) => x.status === "fest")), mitEntwuerfen: zaehle(eigene) };
}

/** Gezählte Menge eines Postens in seiner Einheit (Stunden als Kommazahl). */
export function gezaehlt(m, einheitWert) {
  if (einheitWert === "pauschal") return 1;
  if (einheitWert === "stunde") return m.minuten / 60;
  return m[einheitWert] ?? 0;
}

/** Zahl hübsch: 12 -> "12", 12.5 -> "12,5", 7.333 -> "7,33" */
export const zahlText = (n) => String(Math.round(n * 100) / 100).replace(".", ",");

// ---- Geld --------------------------------------------------------------------

/**
 * Betrag eines Postens in Cent. Stunden werden einmal am Ende gerundet
 * (nicht je Termin), damit sich keine Rundungsfehler aufaddieren.
 * menge: die geltende Menge (eigene, sonst gezählte).
 */
export function postenBetrag(p, menge) {
  if (p.einheit === "pauschal") return p.satz_cent;
  return Math.round(p.satz_cent * menge);
}

/** Geltende Menge eines Postens: eigene Angabe hat Vorrang vor der gezählten. */
export const geltendeMenge = (p, m) => (p.menge === null || p.menge === undefined ? gezaehlt(m, p.einheit) : p.menge);

/**
 * Eine Vereinbarung durchrechnen.
 * -> { posten: [{…p, gezaehlt, entwurf, menge, eigen, betrag}], summe, von, bis, zeitraumEigen }
 */
export function rechnen(daten, h) {
  const m = mengen(daten, h.person_id, h.produktion_id);
  const posten = (h.posten ?? []).map((p) => {
    const menge = geltendeMenge(p, m.fest);
    return { ...p, gezaehlt: gezaehlt(m.fest, p.einheit), entwurf: gezaehlt(m.mitEntwuerfen, p.einheit), menge, eigen: p.menge !== null && p.menge !== undefined, betrag: postenBetrag(p, menge) };
  });
  const zeitraumEigen = !!(h.von || h.bis);
  return {
    posten,
    summe: posten.reduce((s, p) => s + p.betrag, 0),
    von: h.von || m.fest.von,
    bis: h.bis || m.fest.bis,
    zeitraumEigen,
  };
}

/** "Pauschale 1.500,00 € + 12 Vorstellungen × 250,00 €" */
export function postenText(r) {
  return r.posten
    .map((p) => (p.einheit === "pauschal" ? `Pauschale ${euro(p.satz_cent)}` : `${zahlText(p.menge)} ${einheit(p.einheit).kurz} × ${euro(p.satz_cent)}`))
    .join(" + ");
}

// ---- Prüfen und ändern --------------------------------------------------------

/** "12" | "12,5" | "" -> Zahl | null (leer) | NaN (ungültig) */
function mengeLesen(v, ganz) {
  if (v === null || v === undefined) return null;
  const s = String(v).trim().replace(",", ".");
  if (s === "") return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0 || n > 10000 || (ganz && !Number.isInteger(n))) return NaN;
  return Math.round(n * 100) / 100;
}

/**
 * Formular -> {fehler, wert}. Im Formular stehen Satz und Menge als Text
 * (satz, menge); gespeichert werden satz_cent und menge (Zahl oder null).
 */
export function honorarPruefen(f, daten, jetzt = "") {
  const fehler = {};
  const person = (daten.personen ?? []).some((p) => p.id === f.person_id) ? f.person_id : null;
  const produktion = (daten.produktionen ?? []).some((p) => p.id === f.produktion_id) ? f.produktion_id : null;
  if (!person) fehler.person = "Bitte eine Person wählen.";
  if (!produktion) fehler.produktion = "Bitte eine Produktion wählen.";
  if (person && produktion && (daten.honorare ?? []).some((h) => h.id !== f.id && h.person_id === person && h.produktion_id === produktion)) {
    fehler.person = "Für diese Person gibt es in dieser Produktion schon eine Vereinbarung – bitte dort ergänzen.";
  }
  const posten = [];
  (f.posten ?? []).forEach((p, i) => {
    const e = einheit(p.einheit).wert;
    const satz = typeof p.satz === "string" ? centLesen(p.satz) : Number.isInteger(p.satz_cent) ? p.satz_cent : null;
    if (satz === null) fehler[`satz-${i}`] = "Bitte einen Betrag wie 250 oder 1.250,50 eintragen.";
    const menge = e === "pauschal" ? null : mengeLesen(p.menge, e !== "stunde");
    if (Number.isNaN(menge)) fehler[`menge-${i}`] = e === "stunde" ? "Bitte eine Zahl wie 12 oder 12,5 – oder leer lassen." : "Bitte eine ganze Zahl – oder leer lassen.";
    posten.push({ id: p.id, einheit: e, satz_cent: satz ?? 0, menge: Number.isNaN(menge) ? null : menge });
  });
  if (!posten.length) fehler.posten = "Bitte mindestens einen Posten anlegen (z. B. eine Pauschale).";
  const v = f.vertrag ?? {};
  const status = VERTRAG.some((x) => x.wert === v.status) ? v.status : "keiner";
  const am = status === "keiner" ? "" : String(v.am ?? "");
  if (am && !datumGueltig(am)) fehler["vertrag-am"] = "Bitte ein gültiges Datum wählen – oder leer lassen.";
  const von = String(f.von ?? "");
  const bis = String(f.bis ?? "");
  if (von && !datumGueltig(von)) fehler.von = "Bitte ein gültiges Datum wählen – oder leer lassen.";
  if (bis && !datumGueltig(bis)) fehler.bis = "Bitte ein gültiges Datum wählen – oder leer lassen.";
  if (von && bis && datumGueltig(von) && datumGueltig(bis) && bis < von) fehler.bis = "Das Ende liegt vor dem Anfang.";
  return {
    fehler,
    wert: {
      id: f.id,
      person_id: person,
      produktion_id: produktion,
      posten,
      vertrag: { status, am: datumGueltig(am) ? am : "" },
      von: datumGueltig(von) ? von : "",
      bis: datumGueltig(bis) ? bis : "",
      notiz: mehrzeilig(f.notiz, 1000),
      geaendert_am: jetzt,
    },
  };
}

/** Gespeicherte Vereinbarung -> Formular (Beträge als Text). */
export function zumFormular(h) {
  return {
    ...leerHonorar(h.id),
    ...JSON.parse(JSON.stringify(h)),
    posten: (h.posten ?? []).map((p) => ({ id: p.id, einheit: p.einheit, satz: p.satz_cent ? eingabeText(p.satz_cent) : "", menge: p.menge === null || p.menge === undefined ? "" : zahlText(p.menge) })),
  };
}

/** Hinzufügen oder ersetzen (gleiche id). */
export function honorarSetzen(daten, h) {
  if (!h?.id) throw new Error("Vereinbarung ohne Kennung.");
  const alt = daten.honorare ?? [];
  const honorare = alt.some((x) => x.id === h.id) ? alt.map((x) => (x.id === h.id ? h : x)) : [...alt, h];
  return { ...daten, honorare };
}

export function honorarLoeschen(daten, id) {
  return { ...daten, honorare: (daten.honorare ?? []).filter((x) => x.id !== id) };
}

// ---- Anzeigen -------------------------------------------------------------------

/**
 * Übersicht je Produktion: Vereinbarungen mit Rechnung, Summe, und wer
 * eingeplant ist, aber noch keine Vereinbarung hat.
 * -> [{ produktion, zeilen: [{h, person, r, vertragFehlt}], summe, ohne: [{id, rufname}] }]
 */
export function uebersicht(daten, { produktionId = null, mitArchiv = false } = {}) {
  const prods = (daten.produktionen ?? []).filter((p) => (produktionId ? p.id === produktionId : mitArchiv || !p.archiviert || (daten.honorare ?? []).some((h) => h.produktion_id === p.id)));
  return prods
    .map((p) => {
      const zeilen = (daten.honorare ?? [])
        .filter((h) => h.produktion_id === p.id)
        .map((h) => {
          const person = (daten.personen ?? []).find((x) => x.id === h.person_id) ?? null;
          const r = rechnen(daten, h);
          const m = mengen(daten, h.person_id, p.id);
          return { h, person, r, vertragFehlt: h.vertrag?.status !== "unterschrieben" && m.fest.tag > 0 };
        })
        .sort((a, b) => (a.person?.rufname ?? "").localeCompare(b.person?.rufname ?? "", "de"));
      const mit = new Set(zeilen.map((z) => z.h.person_id));
      const beteiligt = new Map();
      for (const x of daten.termine ?? []) {
        if (x.produktion_id !== p.id || x.status === "abgesagt") continue;
        for (const q of t.beteiligteAufloesen(daten, x.beteiligte).personen) if (!mit.has(q.id)) beteiligt.set(q.id, q.rufname);
      }
      for (const b of p.besetzung ?? []) {
        const q = (daten.personen ?? []).find((x) => x.id === b.person_id);
        if (q && !mit.has(q.id)) beteiligt.set(q.id, q.rufname);
      }
      return {
        produktion: p,
        zeilen,
        summe: zeilen.reduce((s, z) => s + z.r.summe, 0),
        ohne: [...beteiligt].map(([id, rufname]) => ({ id, rufname })).sort((a, b) => a.rufname.localeCompare(b.rufname, "de")),
      };
    })
    .filter((g) => g.zeilen.length || g.ohne.length);
}
