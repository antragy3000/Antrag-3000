// Tresor-Format: reine Hilfsfunktionen rund um die Struktur des lokalen
// Datentresors – frische Vorlagen anlegen und ältere Stände auf die
// aktuelle Struktur bringen ("Migration").
//
// Bewusst OHNE eigene Oberfläche/Reaktivität: Ein-/Ausgabe-Funktionen, die
// sich leicht testen lassen. Aus +page.svelte hierher ausgelagert, damit die
// Haupt-Datei kleiner und übersichtlicher wird (Verhalten unverändert).

import { leeresFormular } from "./antrag";
import { leererKfp, neuePostenId } from "./kfp";
import { leereAbrechnung } from "./abrechnung";
import { offizielleFristenAus } from "./begriffe";
import { katalog } from "./katalog.svelte.js";
import { gruppenUmstellen } from "./projektgruppen";
import { bausteineUmstellen } from "./bausteine";
import { abdeckungAufraeumen } from "./teilantrag";
import { orgFelderErgaenzen } from "./organisationen.js";
import { sicherungVorbereiten, heuteIso } from "./sicherungsAlter.js";

// offizielleFristenAus() liegt in begriffe.js (bei den anderen Frist-Helfern,
// ohne Svelte-Abhängigkeit testbar) und wird hier weitergereicht.
export { offizielleFristenAus };

// Eindeutige Kennung für neue Projekte.
export function neueId() {
  return crypto.randomUUID
    ? crypto.randomUUID()
    : "p-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
}

export function neuesProjekt(name) {
  return {
    id: neueId(),
    name,
    erstellt: new Date().toISOString().slice(0, 10),
    // Zugehörige Projektgruppe – id aus daten.projektgruppen oder null.
    gruppeId: null,
    // Vorige Ausgabe dieses Projekts (siehe ausgaben.js) – Projekt-id oder null.
    vorgaengerId: null,
    // Archiviert = abgeschlossen, aus der Hauptliste ausgeblendet und
    // schreibgeschützt (nur ansehen), bis es aus dem Archiv geholt wird.
    archiviert: false,
    // Teile des Projekts (siehe bausteine.js): [{id, name}]; leer = wie bisher.
    bausteine: [],
    fragebogen: null,
    merkliste: [],
    formular: leeresFormular(),
    kfp: leererKfp(),
    kfpHinweisAusblenden: false,
    abrechnung: leereAbrechnung(),
    antraege: {},
    eigeneFoerderungen: [],
    interneFristen: [],
    katalogGhosts: [],
    katalogAktualisiert: [],
    // Links zu gemeinsam geschriebenen Texten (z. B. CryptPad) und zum
    // geteilten Ablageort – nur auf diesem Gerät, nie im Team-Board
    // (siehe arbeitsdokumente.js).
    arbeitsdokumente: [],
    ablageUrl: "",
    // true = Hinweis vor „In CryptPad öffnen" bei diesem Projekt nicht mehr zeigen.
    cryptpadHinweisAus: false,
  };
}

// Leere Stammdaten-Struktur (alles Tresor-Inhalt, hochsensibel).
export function leereStammdaten() {
  return {
    person: { vorname: "", nachname: "", kuenstlername: "", organisation: "" },
    kontakt: { strasse: "", plz: "", ort: "", land: "", email: "", telefon: "", webseite: "" },
    bank: { kontoinhaber: "", iban: "", bic: "", bank: "" },
    steuer: { steuernummer: "", ustid: "", finanzamt: "" },
    // Logo als Data-URL (z. B. "data:image/png;base64,…"); erscheint als
    // Briefkopf in PDF und Word. Bleibt verschlüsselt im Tresor.
    logo: "",
  };
}

// Eingebackene Server-Adressen des gehosteten Modells. Zentral an EINER Stelle,
// damit die App die Anbindung von selbst kennt (der Nutzer muss nichts
// eintippen). Self-Hoster koennen den Wert im Tresor per „Erweitert"-Override
// aendern; darum sind es Standardwerte, keine harten Konstanten im Aufruf.
export const STANDARD_SERVER = "https://sync.antrag3000.de";  // oeffentlich (Katalog/Update/Enroll)
export const STANDARD_TEAM_SYNC = "team.antrag3000.de:8443";  // mTLS-Sync-Adresse (Team)

// Erkennt die ABGESCHALTETEN NAS-/Tailscale-Adressen (vor dem Netcup-Umzug),
// damit ältere Tresore automatisch auf den eingebackenen Dienst umziehen statt
// ins Leere zu laufen ("Vom Server nicht ladbar …ts.net").
function istAbgeschalteteAdresse(adr) {
  return typeof adr === "string" && /nas-yh|tail73a506|\.ts\.net/i.test(adr);
}

// Struktur eines frischen Tresors (wächst in späteren Schritten).
// Bewusst ohne Projekt: Die App fordert zum Erstellen auf.
export function frischerTresor() {
  return {
    version: 2,
    stammdaten: leereStammdaten(),
    projekte: [],
    // Projektgruppen, die Projekte im Menü ordnen: [{id,name}].
    projektgruppen: [],
    aktivesProjektId: null,
    modus: "einzel", // "einzel" (ohne Team) oder "team"
    modusHinweisAus: false, // true = Hinweis beim Umstellen der Betriebsart nicht mehr zeigen
    // Datenschutz (Paket 5): "auto" = beim Start nach Updates/Förder-Datenbank
    // sehen, "knopf" = nur auf Knopfdruck, null = noch nicht gewählt (dann
    // fragt die App nach dem Entsperren, bevor sie sich verbindet).
    netzModus: null,
    einzelServer: STANDARD_SERVER, // Update-/Katalog-Server (Einzelplatz), eingebacken
    sync: null,
    // Team: angefangene Anmeldung, getrennter Ausweis („Wieder verbinden“) –
    // oder null. Geheim wie sync, siehe $lib/teamKonto.js.
    teamKonto: null,
    teamCa: null,
    katalogMeldungen: [],
    katalogStand: {},
    katalogFeldDiff: {},
    // Organisationen (B+): eigener Name dieser Organisation ("" = aus den
    // Stammdaten ableiten) und die Namen der anderen Organisationen auf
    // diesem Gerät [{id,name}], damit gesperrte im Umschalter erkennbar sind.
    organisation: { name: "" },
    bekannteOrganisationen: [],
    // Letzte Sicherung ("" = noch nie) und seit wann die App mitzählt.
    sicherung: { zuletzt: "", beobachtetSeit: heuteIso() },
    // Kopplung mit Papierkram 3000 auf diesem Computer (Postfach):
    // {kopplung_id, schluessel, buchhaltung, gekoppelt_am} oder null.
    // Der Schlüssel ist geheim – er steht nur hier im Tresor.
    papierkram: null,
    // Kopplung mit Dispo 3000 auf diesem Computer (Postfach, Phase D5):
    // {kopplung_id, schluessel, organisation, gekoppelt_am, gesendet,
    // gesendet_am} oder null – siehe $lib/dispoKopplung.js. Auch dieser
    // Schlüssel ist geheim und steht nur hier im Tresor.
    dispo: null,
  };
}

// Bringt ältere Tresor-Stände auf die aktuelle Struktur.
// Liefert true, wenn etwas geändert wurde (dann neu speichern).
export function normalisieren(d) {
  let veraendert = false;
  if (!Array.isArray(d.projekte)) {
    d.projekte = [];
    veraendert = true;
  }
  // Schritt-3-Stand: ein einzelner Fragebogen ohne Projekt.
  if (d.fragebogen) {
    const p = neuesProjekt("Mein Projekt");
    p.fragebogen = d.fragebogen;
    d.projekte.push(p);
    delete d.fragebogen;
    veraendert = true;
  }
  // Programmreihen älterer Stände werden zu Projektgruppen.
  if (gruppenUmstellen(d)) veraendert = true;
  // Stammdaten aus aelteren Staenden um fehlende Felder ergaenzen.
  const vorlage = leereStammdaten();
  if (!d.stammdaten || typeof d.stammdaten !== "object") {
    d.stammdaten = vorlage;
    veraendert = true;
  } else {
    for (const [gruppe, felder] of Object.entries(vorlage)) {
      // Skalare Felder (z. B. logo) separat behandeln – nur ergänzen,
      // niemals einen vorhandenen Wert überschreiben.
      if (typeof felder !== "object" || felder === null) {
        if (typeof d.stammdaten[gruppe] !== "string") {
          d.stammdaten[gruppe] = felder;
          veraendert = true;
        }
        continue;
      }
      if (!d.stammdaten[gruppe] || typeof d.stammdaten[gruppe] !== "object") {
        d.stammdaten[gruppe] = felder;
        veraendert = true;
      } else {
        for (const feld of Object.keys(felder)) {
          if (typeof d.stammdaten[gruppe][feld] !== "string") {
            d.stammdaten[gruppe][feld] = "";
            veraendert = true;
          }
        }
      }
    }
  }

  // Projekte aus aelteren Staenden bekommen eine leere Merkliste
  // und ein leeres Sammel-Formular.
  const projektIds = new Set(d.projekte.map((p) => p.id));
  for (const p of d.projekte) {
    // Verweis auf die vorige Ausgabe: fehlt in älteren Ständen, und ist die
    // vorige Ausgabe gelöscht, gibt es nichts mehr anzuzeigen.
    if (p.vorgaengerId === undefined || (p.vorgaengerId !== null && !projektIds.has(p.vorgaengerId))) {
      p.vorgaengerId = null;
      veraendert = true;
    }
    // Archiv-Status aus älteren Ständen ergänzen.
    if (typeof p.archiviert !== "boolean") {
      p.archiviert = false;
      veraendert = true;
    }
    if (!Array.isArray(p.merkliste)) {
      p.merkliste = [];
      veraendert = true;
    }
    const formularVorlage = leeresFormular();
    if (!p.formular || typeof p.formular !== "object") {
      p.formular = formularVorlage;
      veraendert = true;
    } else {
      for (const feld of Object.keys(formularVorlage)) {
        if (feld.startsWith("_")) continue; // Sonderfelder (Listen) nicht zu "" machen
        if (typeof p.formular[feld] !== "string") {
          p.formular[feld] = "";
          veraendert = true;
        }
      }
    }
    // Benutzerdefinierte Zusatzfelder (Liste) sicherstellen.
    if (!Array.isArray(p.formular._eigeneFelder)) {
      p.formular._eigeneFelder = [];
      veraendert = true;
    }
    // Kostenfinanzplan ergaenzen; Texte aus den frueheren Feldern
    // "Kostenueberblick"/"Finanzierungsueberblick" hinueberretten.
    if (
      !p.kfp ||
      typeof p.kfp !== "object" ||
      !Array.isArray(p.kfp.kosten) ||
      !Array.isArray(p.kfp.finanzierung)
    ) {
      p.kfp = leererKfp();
      veraendert = true;
    }
    // Finanzierung ist jetzt eine flache Förderer-Liste (keine Kategorien mehr).
    // Frühere Stände mit mehreren Finanzierungs-Kategorien in EINE Sammel-Ebene
    // zusammenführen (die Positionen/Förderer-Verknüpfungen bleiben erhalten).
    if (Array.isArray(p.kfp?.finanzierung) && p.kfp.finanzierung.length > 1) {
      const allePosten = p.kfp.finanzierung.flatMap((k) => k?.posten ?? []);
      p.kfp.finanzierung = [{ name: "", posten: allePosten }];
      veraendert = true;
    }
    if (typeof p.formular.kosten === "string") {
      if (p.formular.kosten.trim()) {
        p.kfp.kosten.push({
          name: "Aus dem Formular übernommen",
          posten: [{ bezeichnung: p.formular.kosten.trim(), erlaeuterung: "", betrag: "" }],
        });
      }
      delete p.formular.kosten;
      veraendert = true;
    }
    if (typeof p.formular.finanzierung === "string") {
      if (p.formular.finanzierung.trim()) {
        p.kfp.finanzierung.push({
          name: "Aus dem Formular übernommen",
          posten: [{ bezeichnung: p.formular.finanzierung.trim(), betrag: "" }],
        });
      }
      delete p.formular.finanzierung;
      veraendert = true;
    }
    // Frueher hatten Finanzierungs-Positionen ein Status-Feld; der
    // Status gehoert zur Foerderoption (Schritt 8), nicht in den KFP.
    // Ausserdem: foerderId fuer die Verknuepfung mit der Merkliste.
    if (Array.isArray(p.kfp?.finanzierung)) {
      for (const k of p.kfp.finanzierung) {
        for (const po of k.posten ?? []) {
          if ("status" in po) {
            delete po.status;
            veraendert = true;
          }
          if (typeof po.foerderId !== "string") {
            po.foerderId = "";
            veraendert = true;
          }
        }
      }
    }
    // Kosten-Posten brauchen eine stabile ID (Kostenstelle fuer die
    // Abrechnung); aelteren Staenden nachtragen.
    if (Array.isArray(p.kfp?.kosten)) {
      for (const k of p.kfp.kosten) {
        for (const po of k.posten ?? []) {
          if (typeof po.id !== "string" || !po.id) {
            po.id = neuePostenId();
            veraendert = true;
          }
        }
      }
    }
    // Bausteine ergänzen, Verweise auf entfernte Bausteine werden gemeinsam.
    if (bausteineUmstellen(p)) veraendert = true;
    // Abdeckung der Anträge und Anteile der Finanzierung zu den Bausteinen passend.
    if (abdeckungAufraeumen(p)) veraendert = true;
    if (typeof p.kfpHinweisAusblenden !== "boolean") {
      p.kfpHinweisAusblenden = false;
      veraendert = true;
    }
    if (!Array.isArray(p.arbeitsdokumente)) {
      p.arbeitsdokumente = [];
      veraendert = true;
    }
    for (const d of p.arbeitsdokumente) {
      if (!Array.isArray(d.foerderungen)) {
        d.foerderungen = [];
        veraendert = true;
      }
    }
    if (typeof p.ablageUrl !== "string") {
      p.ablageUrl = "";
      veraendert = true;
    }
    if (typeof p.cryptpadHinweisAus !== "boolean") {
      p.cryptpadHinweisAus = false;
      veraendert = true;
    }
    if (!p.antraege || typeof p.antraege !== "object" || Array.isArray(p.antraege)) {
      p.antraege = {};
      veraendert = true;
    }
    if (!Array.isArray(p.eigeneFoerderungen)) {
      p.eigeneFoerderungen = [];
      veraendert = true;
    }
    if (!Array.isArray(p.interneFristen)) {
      p.interneFristen = [];
      veraendert = true;
    }
    if (!Array.isArray(p.katalogGhosts)) {
      p.katalogGhosts = [];
      veraendert = true;
    }
    if (!Array.isArray(p.katalogAktualisiert)) {
      p.katalogAktualisiert = [];
      veraendert = true;
    }
    // Abrechnungs-Block (Belege + Geldquellen) ergaenzen, falls aus einem
    // aelteren Stand (vor dem Abrechnungs-Modus) fehlend.
    if (!p.abrechnung || typeof p.abrechnung !== "object") {
      p.abrechnung = leereAbrechnung();
      veraendert = true;
    } else {
      if (!Array.isArray(p.abrechnung.belege)) {
        p.abrechnung.belege = [];
        veraendert = true;
      }
      if (!Array.isArray(p.abrechnung.quellen)) {
        p.abrechnung.quellen = [];
        veraendert = true;
      }
      // Geldquellen älterer Stände um das Nachweis-/Bankauszug-Dateifeld ergänzen.
      for (const q of p.abrechnung.quellen) {
        if (q && !Array.isArray(q.dateien)) {
          q.dateien = [];
          veraendert = true;
        }
        // Eigener Sachbericht je Geldquelle: Ältere Stände haben keinen, für
        // sie gilt weiter der gemeinsame Text als Vorlage.
        if (q && typeof q.sachbericht !== "string") {
          q.sachbericht = "";
          veraendert = true;
        }
      }
      if (typeof p.abrechnung.sachbericht !== "string") {
        p.abrechnung.sachbericht = "";
        veraendert = true;
      }
      // Frühere Beleg-Dateien lagen verschlüsselt (Verweis mit `ref` auf eine
      // .enc-Datei). Seit der lesbaren Belegordner-Ablage gibt es diese Dateien
      // nicht mehr entschlüsselbar; solche Alt-Verweise entfernen, damit keine
      // toten „ansehen"-Links bleiben (betrifft nur sehr frühe Pilot-Stände).
      for (const b of p.abrechnung.belege) {
        if (Array.isArray(b?.dateien) && b.dateien.some((d) => d && "ref" in d)) {
          b.dateien = b.dateien.filter((d) => d && !("ref" in d));
          veraendert = true;
        }
      }
    }
    // Antrag-Einträge älterer Stände um eigene Fristen ergänzen.
    const alleFoerd = [
      ...katalog.daten.foerderungen,
      ...(p.eigeneFoerderungen ?? []),
      ...(p.katalogGhosts ?? []),
    ];
    for (const [id, a] of Object.entries(p.antraege)) {
      if (!a) continue;
      if (!Array.isArray(a.eigeneFristen)) {
        a.eigeneFristen = [];
        veraendert = true;
      }
      // Eigene Fristen: alte reine Datums-Strings -> {datum, titel}.
      let umgewandelt = false;
      a.eigeneFristen = a.eigeneFristen.map((x) => {
        if (typeof x === "string") {
          umgewandelt = true;
          return { datum: x, titel: "" };
        }
        return x;
      });
      if (umgewandelt) veraendert = true;
      // Offizielle Frist(en) aus der Förderung übernehmen, falls fehlend.
      if (!Array.isArray(a.offizielleFristen)) {
        const f = alleFoerd.find((x) => x.id === id);
        a.offizielleFristen = offizielleFristenAus(f);
        veraendert = true;
      }
      if (!a.kontakt || typeof a.kontakt !== "object") {
        a.kontakt = { ansprechpartner: "", email: "", telefon: "", notiz: "" };
        veraendert = true;
      }
      // Checklisten-Punkte um das Feld "datei" (hochgeladenes Dokument)
      // ergänzen.
      if (Array.isArray(a.checkliste)) {
        for (const punkt of a.checkliste) {
          if (punkt && typeof punkt.datei !== "string") {
            punkt.datei = "";
            veraendert = true;
          }
        }
      }
    }
  }
  // Beim Auto-Wählen ein nicht-archiviertes Projekt bevorzugen (das Archiv
  // ist schreibgeschützt und soll nicht ungewollt aktiv sein).
  const ersterAktiv = () =>
    (d.projekte.find((p) => !p.archiviert) ?? d.projekte[0])?.id ?? null;
  if (d.aktivesProjektId && !d.projekte.some((p) => p.id === d.aktivesProjektId)) {
    d.aktivesProjektId = ersterAktiv();
    veraendert = true;
  }
  if (!d.aktivesProjektId && d.projekte.length > 0) {
    d.aktivesProjektId = ersterAktiv();
    veraendert = true;
  }
  if (d.sync === undefined) {
    d.sync = null;
    veraendert = true;
  }
  if (d.teamKonto === undefined) {
    d.teamKonto = null;
    veraendert = true;
  }
  if (d.teamCa === undefined) {
    d.teamCa = null;
    veraendert = true;
  }
  // Betriebsmodus: bestehende Tresore mit Team-Paket bleiben im Team-
  // Modus, alle anderen starten als Einzelplatz.
  if (d.modus !== "team" && d.modus !== "einzel") {
    d.modus = d.sync ? "team" : "einzel";
    veraendert = true;
  }
  if (typeof d.modusHinweisAus !== "boolean") {
    d.modusHinweisAus = false;
    veraendert = true;
  }
  // Ältere Tresore kennen keine Wahl → null: die App fragt einmal nach.
  if (d.netzModus !== "auto" && d.netzModus !== "knopf" && d.netzModus !== null) {
    d.netzModus = null;
    veraendert = true;
  }
  if (typeof d.einzelServer !== "string") {
    d.einzelServer = STANDARD_SERVER;
    veraendert = true;
  } else if (istAbgeschalteteAdresse(d.einzelServer)) {
    // Alte NAS/Tailscale-Adresse -> auf den eingebackenen Dienst umziehen.
    d.einzelServer = STANDARD_SERVER;
    veraendert = true;
  }
  // Team-Sync-Adresse ebenso von der alten NAS auf den Dienst umziehen.
  if (d.sync && istAbgeschalteteAdresse(d.sync.adresse)) {
    d.sync.adresse = STANDARD_TEAM_SYNC;
    veraendert = true;
  }
  if (!Array.isArray(d.katalogMeldungen)) {
    d.katalogMeldungen = [];
    veraendert = true;
  }
  if (!d.katalogStand || typeof d.katalogStand !== "object" || Array.isArray(d.katalogStand)) {
    d.katalogStand = {};
    veraendert = true;
  }
  if (!d.katalogFeldDiff || typeof d.katalogFeldDiff !== "object" || Array.isArray(d.katalogFeldDiff)) {
    d.katalogFeldDiff = {};
    veraendert = true;
  }
  // Organisationen (B+): ältere Tresore haben noch keinen eigenen Namen.
  if (orgFelderErgaenzen(d)) veraendert = true;
  // Wann zuletzt gesichert? Ältere Tresore wissen es nicht – dann zählt die
  // App ab heute mit, statt sofort zu warnen (siehe sicherungsAlter.js).
  if (sicherungVorbereiten(d)) veraendert = true;
  if (d.version !== 2) {
    d.version = 2;
    veraendert = true;
  }
  return veraendert;
}
