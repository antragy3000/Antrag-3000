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

// Bewusst NICHT im Leer-Honorar: `abrechnung` (D5-9) – fehlt sie, ist die
// Vereinbarung offen.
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
  // Abgerechnet (D5-9): Die Abrechnung kommt NIE aus dem Formular, sondern
  // aus dem gespeicherten Stand – und solange sie besteht, ist die
  // Vereinbarung schreibgeschützt.
  const gespeichert = (daten.honorare ?? []).find((x) => x.id === f.id);
  const abrechnung = abrechnungPruefen(gespeichert?.abrechnung);
  if (abrechnung) fehler.abgerechnet = "Diese Vereinbarung ist abgerechnet. Zum Ändern erst die Abrechnung zurücknehmen.";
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
      ...(abrechnung ? { abrechnung } : {}),
    },
  };
}

/**
 * Gespeicherte Vereinbarung -> Formular (Beträge als Text). Die Abrechnung
 * steht nicht im Formular – honorarPruefen holt sie aus dem gespeicherten Stand.
 */
export function zumFormular(h) {
  const rest = { ...h };
  delete rest.abrechnung;
  return {
    ...leerHonorar(h.id),
    ...JSON.parse(JSON.stringify(rest)),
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
  if (abgerechnet((daten.honorare ?? []).find((x) => x.id === id))) throw new Error("Diese Vereinbarung ist abgerechnet. Zum Löschen erst die Abrechnung zurücknehmen.");
  return { ...daten, honorare: (daten.honorare ?? []).filter((x) => x.id !== id) };
}

// ---- Abrechnen (D5-9) ------------------------------------------------------
//
// Entscheidung 6A (Bauplan docs-intern/dispo-d5-bauplan.md): EINE Abrechnung
// je Vereinbarung, der ganze Betrag. „Abrechnen“ friert ein, was in diesem
// Moment herauskommt: Betrag, Leistungszeitraum, Zweck (aus den Posten) und
// das Projekt aus Antrag 3000.
//
// WARUM einfrieren: Mengen werden sonst immer frisch aus den Terminen
// gezählt. Sagt man nach der Abrechnung eine Vorstellung ab, stünde in Dispo
// plötzlich ein anderer Betrag als auf der Rechnung. Darum gilt ab jetzt der
// eingefrorene Stand – und die Vereinbarung ist schreibgeschützt, bis man
// die Abrechnung zurücknimmt.
//
// honorar.abrechnung = { id, am, betrag_cent, von, bis, zweck, projekt_id,
//   projekt_name }. projekt_name steht mit drin (über den Bauplan hinaus),
// damit der Name bleibt, auch wenn Antrag 3000 das Projekt später nicht mehr
// meldet. STUFE 1 wie alle Honorare: verlässt den Rechner nie (der Wächter
// tests/stufen-test.mjs prüft das). Ab D5-10 geht sie verschlüsselt an
// Papierkram 3000 auf DIESEM Computer.

export const ZWECK_MAX = 300;
const ID_MAX = 200;
const kuerzen = (s, max) => ([...s].length > max ? [...s].slice(0, max - 1).join("") + "…" : s);
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** Gespeicherte Abrechnung streng prüfen und neu aufbauen – sonst null. */
export function abrechnungPruefen(a) {
  if (!istObjekt(a)) return null;
  const id = typeof a.id === "string" ? a.id : "";
  if (!id || id.length > ID_MAX) return null;
  if (!datumGueltig(a.am) || !datumGueltig(a.von) || !datumGueltig(a.bis) || a.bis < a.von) return null;
  if (!Number.isSafeInteger(a.betrag_cent) || a.betrag_cent <= 0) return null;
  const projekt = typeof a.projekt_id === "string" && a.projekt_id && a.projekt_id.length <= ID_MAX ? a.projekt_id : null;
  return {
    id,
    am: a.am,
    betrag_cent: a.betrag_cent,
    von: a.von,
    bis: a.bis,
    zweck: kuerzen(text(a.zweck, 1000), ZWECK_MAX),
    projekt_id: projekt,
    projekt_name: projekt ? text(a.projekt_name, 200) : "",
  };
}

export const abgerechnet = (h) => !!abrechnungPruefen(h?.abrechnung);

/**
 * Projekte aus Antrag 3000, die man wählen kann: die zuletzt gemeldeten
 * (D5-5) und die mit einem Zeitraum verknüpften. -> [{id, name}]
 */
export function projektAuswahl(daten) {
  const liste = new Map();
  const dazu = (id, name) => {
    if (typeof id === "string" && id && id.length <= ID_MAX && !liste.has(id)) liste.set(id, text(name, 200) || "Projekt ohne Namen");
  };
  for (const z of daten.zeitraeume ?? []) if (istObjekt(z?.antrag)) dazu(z.antrag.projekt_id, z.antrag.name || z.name);
  const e = istObjekt(daten.antrag_eingang) ? daten.antrag_eingang : null;
  for (const p of Array.isArray(e?.projekte) ? e.projekte : []) dazu(p?.id, (p?.titel || "").trim() || p?.name);
  return [...liste].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "de"));
}

/**
 * Vorschlag: das Projekt eines Zeitraums, an dem die Produktion der
 * Vereinbarung angehakt ist. Bei mehreren gewinnt der, der den
 * Leistungszeitraum am meisten überdeckt. -> projekt_id | null
 */
export function projektVorschlag(daten, h, von = "", bis = "") {
  const tage = (z) => {
    if (!von || !bis || !datumGueltig(z.von) || !datumGueltig(z.bis)) return 0;
    const a = z.von > von ? z.von : von;
    const e = z.bis < bis ? z.bis : bis;
    return e < a ? 0 : (Date.parse(e) - Date.parse(a)) / 86400000 + 1;
  };
  const passend = (daten.zeitraeume ?? []).filter((z) => istObjekt(z?.antrag) && !z.archiviert && (z.antrag.produktionen ?? []).includes(h.produktion_id));
  passend.sort((x, y) => tage(y) - tage(x));
  return passend[0]?.antrag.projekt_id ?? null;
}

/**
 * Was beim Abrechnen eingefroren würde – auch als Vorschau fürs Fenster.
 * -> { betrag_cent, von, bis, zweck, fehler }  (fehler: Satz oder "")
 */
export function abrechnungVorschau(daten, h) {
  const r = rechnen(daten, h);
  const fehler = !r.summe
    ? "Der Betrag ist 0 € – es gibt nichts abzurechnen."
    : !r.von || !r.bis
      ? "Es gibt noch keinen Leistungszeitraum (keine festen Termine). Bitte oben unter „Leistungszeitraum“ „Von“ und „Bis“ eintragen."
      : "";
  return { betrag_cent: r.summe, von: r.von, bis: r.bis, zweck: kuerzen(postenText(r), ZWECK_MAX), fehler };
}

/**
 * Als abgerechnet markieren: friert den Stand aus `daten` ein (das Fenster
 * ruft es im selben Schritt wie das Speichern auf, siehe HonorarFenster).
 * w = { id (neu je Abrechnung), am, projekt_id | null }. Wirft bei Fehlern.
 */
export function abrechnen(daten, honorarId, w) {
  const h = (daten.honorare ?? []).find((x) => x.id === honorarId);
  if (!h) throw new Error("Diese Vereinbarung gibt es nicht mehr.");
  if (abgerechnet(h)) throw new Error("Diese Vereinbarung ist schon abgerechnet.");
  if (!datumGueltig(w?.am)) throw new Error("Bitte ein gültiges Datum für „abgerechnet am“ wählen.");
  const v = abrechnungVorschau(daten, h);
  if (v.fehler) throw new Error(v.fehler);
  let projekt = null;
  if (w.projekt_id) {
    projekt = projektAuswahl(daten).find((p) => p.id === w.projekt_id);
    if (!projekt) throw new Error("Dieses Projekt aus Antrag 3000 gibt es nicht mehr. Bitte neu wählen.");
  }
  const abrechnung = abrechnungPruefen({ id: w.id, am: w.am, betrag_cent: v.betrag_cent, von: v.von, bis: v.bis, zweck: v.zweck, projekt_id: projekt?.id ?? null, projekt_name: projekt?.name ?? "" });
  if (!abrechnung) throw new Error("Die Abrechnung ließ sich nicht anlegen.");
  return honorarSetzen(daten, { ...h, abrechnung });
}

/** Abrechnung zurücknehmen: Die Vereinbarung ist wieder bearbeitbar und rechnet frisch. */
export function abrechnungZuruecknehmen(daten, honorarId, jetzt = "") {
  const h = (daten.honorare ?? []).find((x) => x.id === honorarId);
  if (!h) throw new Error("Diese Vereinbarung gibt es nicht mehr.");
  const ohne = { ...h, geaendert_am: jetzt || h.geaendert_am };
  delete ohne.abrechnung;
  return honorarSetzen(daten, ohne);
}

// ---- Anzeigen -------------------------------------------------------------------

/**
 * Übersicht je Produktion: Vereinbarungen mit Rechnung, Summe, und wer
 * eingeplant ist, aber noch keine Vereinbarung hat.
 * -> [{ produktion, zeilen: [{h, person, r, a, betrag, von, bis, text,
 *       eigeneMenge, vertragFehlt}], summe, ohne: [{id, rufname}] }]
 * HIER (und nur hier) wird entschieden, was gilt: Ist eine Vereinbarung
 * abgerechnet (a), gelten Betrag, Zeitraum und Text der Abrechnung – sonst
 * die frische Rechnung r. Seite, Summen und PDF lesen nur betrag/von/bis/text,
 * damit Zeile und Summe nie auseinanderlaufen.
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
          const a = abrechnungPruefen(h.abrechnung);
          return {
            h,
            person,
            r,
            a,
            betrag: a ? a.betrag_cent : r.summe,
            von: a ? a.von : r.von,
            bis: a ? a.bis : r.bis,
            text: a ? a.zweck : postenText(r),
            eigeneMenge: !a && r.posten.some((x) => x.eigen),
            vertragFehlt: h.vertrag?.status !== "unterschrieben" && m.fest.tag > 0,
          };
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
        summe: zeilen.reduce((s, z) => s + z.betrag, 0),
        ohne: [...beteiligt].map(([id, rufname]) => ({ id, rufname })).sort((a, b) => a.rufname.localeCompare(b.rufname, "de")),
      };
    })
    .filter((g) => g.zeilen.length || g.ohne.length);
}
