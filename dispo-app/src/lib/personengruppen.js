// Personengruppen: eigene Auswahl-Listen aus der Personenliste, z. B.
// „Leitung“ oder „Technik-Kern“ (Plan: docs-intern/dispo-plaene-senden-plan.md,
// H3a, Nutzer 13.12.2026). Eingerichtet auf der Seite „Personen“, gebraucht
// beim Verschicken (Schnellwahl im Versand-Fenster).
//
//   daten.personengruppen: [{ id, name, personen: [person_id], versand, verteiler }]
//
// versand "einzeln" (fehlt = einzeln): jede Person an ihre eigene Adresse.
// versand "verteiler": EINE Mail an die Verteileradresse des Hauses (z. B.
// leitung@…). Wer darauf steht, weiß nur der Mailserver. Die Personen sind
// dann freiwillig – sie sagen Dispo, wer den Plan so schon bekommt.
//
// fuer "spielplan" (H3c, fehlt = alle Pläne): Die Gruppe steht NUR beim
// öffentlichen Spielplan zur Wahl. Nur solche Gruppen dürfen Leute von
// außerhalb enthalten (externe: [{ name, email }], z. B. Presse) – so kann
// eine interne Dispo nie versehentlich an die Presse gehen. Die Sperre steckt
// in darfAuf() und gilt auch dort, wo die Adressen entstehen (versand.js),
// nicht nur in der Oberfläche.
//
// Nicht zu verwechseln mit den Gruppen einer PRODUKTION („Szene 3“): Die
// zeigen auf Rollen und gehören zu Terminen.
//
// WARUM nur Kennungen, keine Namen oder Adressen: So stimmt die Gruppe auch,
// wenn jemand den Rufnamen oder die Mailadresse wechselt. Wer gelöscht ist,
// fällt still heraus; eine Gruppe verhindert das Löschen einer Person nicht.
//
// Datenstufe (CLAUDE.md Punkt 4, „Pläne verschicken“, 18.12.2026): Stufe 2 –
// verlässt das Gerät nur team-verschlüsselt, für die Planungsrechner des Teams.
// Ändern zwei dieselbe Gruppe, gilt beim Einarbeiten immer die ganze Gruppe
// der einen oder der anderen – „fuer“ und „externe“ bleiben so zusammen.
import { nameBereinigen } from "./dispo.js";
import { mailOk } from "./mailadresse.js";

const brauchbar = (g) => !!g && typeof g === "object" && typeof g.id === "string" && typeof g.name === "string" && Array.isArray(g.personen);

/** Alle Gruppen, nach Name sortiert. Ein kaputter Eintrag stört die anderen nie. */
export const alleGruppen = (daten) => (Array.isArray(daten?.personengruppen) ? daten.personengruppen.filter(brauchbar) : []).toSorted((a, b) => a.name.localeCompare(b.name, "de"));

/**
 * Namen, die mehrfach vorkommen: Zwei Planungsrechner haben dieselbe Gruppe
 * angelegt. Dispo legt sie nie still zusammen – es könnten verschiedene Leute
 * darin stehen. -> [name]
 */
export function doppelteNamen(daten) {
  const namen = alleGruppen(daten).map((g) => g.name);
  const klein = namen.map((x) => x.toLowerCase());
  return namen.filter((x, i) => klein.indexOf(klein[i]) === i && klein.lastIndexOf(klein[i]) > i);
}

/** Geht die Mail an die Verteileradresse statt an jede einzelne Person? */
export const ueberVerteiler = (gruppe) => gruppe?.versand === "verteiler" && mailOk(gruppe.verteiler);

/** Leute von außerhalb mit brauchbarer Adresse -> [{ name, email }] */
export const externeVon = (gruppe) => (Array.isArray(gruppe?.externe) ? gruppe.externe.filter((x) => mailOk(x?.email)) : []);

/** Nur für den öffentlichen Spielplan? Wer Externe enthält, ist es immer – egal, was in „fuer“ steht. */
export const nurSpielplan = (gruppe) => gruppe?.fuer === "spielplan" || (Array.isArray(gruppe?.externe) && gruppe.externe.length > 0);

/** Darf die Gruppe ein Blatt bekommen? extern = das Blatt darf aus dem Haus (nur der Spielplan). */
export const darfAuf = (gruppe, extern = false) => extern || !nurSpielplan(gruppe);

/** Steht die Gruppe als EINE Zeile in der Empfängerliste (Verteileradresse oder Externe)? Sonst kreuzt sie ihre Personen an. */
export const alsZeile = (gruppe, extern = false) => darfAuf(gruppe, extern) && (ueberVerteiler(gruppe) || externeVon(gruppe).length > 0);

/** Die Externen als Text fürs Eingabefeld: je Zeile eine Person. */
export const externeText = (gruppe) => externeVon(gruppe).map((x) => (x.name ? `${x.name} <${x.email}>` : x.email)).join("\n");

/**
 * Eingabefeld lesen: je Zeile eine Person – „Name <mail>“, „Name, mail“ oder
 * nur die Adresse. Auch eine kopierte Zeile „A <a@…>, B <b@…>“ geht.
 * Dieselbe Adresse zählt einmal.
 * -> { externe: [{ name, email }], falsch: ["Zeile 3: …"] }
 */
export function externeLesen(text) {
  const externe = [];
  const falsch = [];
  const gesehen = new Set();
  const namen = (s) => nameBereinigen(s.replace(/["<>]/g, " ").replace(/^[\s,;]+|[\s,;]+$/g, ""));
  const dazu = (name, email) => {
    if (gesehen.has(email.toLowerCase())) return;
    gesehen.add(email.toLowerCase());
    externe.push({ name, email });
  };
  String(text ?? "").split(/\r\n?|\n/).forEach((zeile, i) => {
    if (!zeile.trim()) return;
    const schlecht = (was) => falsch.push(`Zeile ${i + 1}: „${was.trim().slice(0, 60)}“`);
    // Mit spitzen Klammern: nach jeder Klammer beginnt die nächste Person.
    const teile = zeile.includes("<") ? zeile.replace(/>/g, ">\n").split("\n") : zeile.split("@").length > 2 ? zeile.split(/[,;]/) : [zeile];
    for (const teil of teile) {
      if (!/[^\s,;]/.test(teil)) continue;
      const klammer = teil.match(/^(.*)<\s*([^<>]*?)\s*>$/);
      if (klammer) {
        if (mailOk(klammer[2])) dazu(namen(klammer[1]), klammer[2]);
        else schlecht(teil);
        continue;
      }
      const stuecke = teil.split(/[\s,;]+/).filter(Boolean);
      const mails = stuecke.filter((x) => x.includes("@"));
      if (mails.length === 1 && mailOk(mails[0])) dazu(namen(teil.replace(mails[0], " ")), mails[0]);
      else schlecht(teil);
    }
  });
  return { externe, falsch };
}

/** Die aktiven Personen einer Gruppe, nach Rufname sortiert (Archivierte und Gelöschte fehlen). */
export const mitglieder = (daten, gruppe) =>
  (daten.personen ?? []).filter((p) => !p.archiviert && gruppe?.personen.includes(p.id)).sort((a, b) => (a.rufname ?? "").localeCompare(b.rufname ?? "", "de"));

/** Formular prüfen (Externe als Text: f.externeText) -> { fehler: {name?, fuer?, verteiler?, externe?, personen?}, wert } */
export function gruppePruefen(daten, f) {
  const da = new Set((daten.personen ?? []).map((p) => p.id));
  const wert = { id: f.id, name: nameBereinigen(f.name), personen: [...new Set(f.personen ?? [])].filter((id) => da.has(id)), versand: f.versand === "verteiler" ? "verteiler" : "einzeln", verteiler: String(f.verteiler ?? "").trim() };
  const fehler = {};
  const { externe, falsch } = externeLesen(f.externeText);
  if (f.fuer === "spielplan") {
    wert.fuer = "spielplan";
    wert.externe = externe;
    if (falsch.length) fehler.externe = `Hier fehlt eine brauchbare Mailadresse – ${falsch.slice(0, 3).join(", ")}${falsch.length > 3 ? ` und ${falsch.length - 3} weitere` : ""}.`;
  } else if (externe.length || falsch.length) {
    // Nie still wegwerfen: Vielleicht war nur der Punkt verrutscht.
    fehler.fuer = "In der Gruppe stehen Leute von außerhalb – die bekommen nur den Spielplan. Wähle „Nur für den Spielplan“ oder leere die Liste unten.";
  }
  if (!wert.name) fehler.name = "Bitte einen Namen eingeben, z. B. „Leitung“.";
  else if (alleGruppen(daten).some((g) => g.id !== wert.id && g.name.toLowerCase() === wert.name.toLowerCase())) fehler.name = "So heißt schon eine andere Gruppe.";
  if (wert.versand === "verteiler") {
    if (!mailOk(wert.verteiler)) fehler.verteiler = wert.verteiler ? "Das sieht nicht nach einer einzelnen Mailadresse aus, z. B. leitung@theater.de." : "Bitte die Verteileradresse eingeben.";
  } else {
    wert.verteiler = ""; // nichts Unsichtbares aufheben
    if (!wert.personen.length && !wert.externe?.length && !fehler.externe) fehler.personen = wert.fuer ? "Bitte mindestens eine Person ankreuzen oder eine Adresse von außerhalb eintragen." : "Bitte mindestens eine Person ankreuzen.";
  }
  return { fehler, wert };
}

/** Neue Gruppe anlegen oder vorhandene (gleiche id) ersetzen. */
export function gruppeSetzen(daten, gruppe) {
  if (!gruppe?.id) throw new Error("Gruppe ohne Kennung.");
  const alt = alleGruppen(daten);
  const neu = alt.some((g) => g.id === gruppe.id) ? alt.map((g) => (g.id === gruppe.id ? gruppe : g)) : [...alt, gruppe];
  return { ...daten, personengruppen: neu };
}

export const gruppeLoeschen = (daten, id) => ({ ...daten, personengruppen: alleGruppen(daten).filter((g) => g.id !== id) });
