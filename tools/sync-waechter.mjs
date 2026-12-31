// ============================================================
// Wächter: beweist, dass beim Synchronisieren KEINE sensiblen Felder
// das Gerät verlassen.
//
// Vorgehen: Ein Tresor wird mit klar markierten, erfundenen SENSIBLEN
// Werten gefüllt. Dann wird daraus mit boardAusTresor() das Sende-Paket
// gebaut. Taucht auch nur einer dieser Werte (oder ein verbotener
// Feldname) im Paket auf, schlägt der Wächter fehl (exit 1).
//
// Ausführen:  npm run waechter   (oder: node tools/sync-waechter.mjs)
// ============================================================

import { boardAusTresor, geteilteFoerdererAusTresor } from "../src/lib/sync.js";

// Unverwechselbare Markierungen für sensible Werte.
const S = {
  iban: "SENSIBEL_IBAN_DE00111122223333444455",
  bic: "SENSIBEL_BIC_XXXX",
  steuer: "SENSIBEL_STEUERNUMMER_12345",
  ustid: "SENSIBEL_USTID_DE999",
  privatMail: "SENSIBEL_PRIVATMAIL@example.invalid",
  privatTel: "SENSIBEL_TELEFON_0170",
  adresse: "SENSIBEL_STRASSE_Geheimweg_1",
  budget: "SENSIBEL_BUDGET_42000",
  beschreibung: "SENSIBEL_PROJEKTBESCHREIBUNG_geheim",
  ziele: "SENSIBEL_ZIELE_geheim",
  notiz: "SENSIBEL_NOTIZ_nur_fuer_mich",
  dateiname: "SENSIBEL_DATEINAME_Lebenslauf.pdf",
  eigenBeschr: "SENSIBEL_EIGENE_FOERDERUNG_BESCHREIBUNG",
  belegEmpf: "SENSIBEL_BELEG_EMPFAENGER_Baumarkt",
  belegBetrag: "SENSIBEL_BELEG_BETRAG_777",
  belegNotiz: "SENSIBEL_BELEG_NOTIZ_nur_fuer_mich",
  belegDatei: "SENSIBEL_BELEG_DATEI_Rechnung42.pdf",
  // Geldquelle mit Nachweis-Frist (Kalender): bleibt trotzdem lokal.
  quelleName: "SENSIBEL_GELDQUELLE_Stiftung_X",
  nachweisFrist: "2099-12-31",
  // Arbeitsdokumente: der CryptPad-Link enthaelt den Schluessel zum Dokument.
  dokLink: "https://cryptpad.fr/pad/#/2/pad/edit/SENSIBEL_CRYPTPAD_SCHLUESSEL/",
  dokTitel: "SENSIBEL_ARBEITSDOKUMENT_TITEL",
  ablageLink: "https://cryptpad.fr/drive/#/SENSIBEL_ABLAGE_SCHLUESSEL",
  // Projektgruppen ordnen nur das eigene Menü, das Team-Board bleibt unverändert.
  gruppenName: "SENSIBEL_PROJEKTGRUPPE_Festival",
  // Bausteine gliedern Kostenplan und Texte, bleiben also wie diese lokal.
  bausteinName: "SENSIBEL_BAUSTEIN_Konzert_Maerz",
  bausteinText: "SENSIBEL_BAUSTEIN_BESCHREIBUNG_Hofkonzert",
  // Organisationen: Name, Ordner und die Namen der ANDEREN Organisationen auf
  // dem Geraet stehen verschluesselt im Tresor und gehen nie ans Team.
  orgName: "SENSIBEL_ORGANISATION_Verein_Blau",
  orgOrdner: "SENSIBEL_ORGANISATION_ORDNER",
  andereOrg: "SENSIBEL_ANDERE_ORGANISATION_Duo_Lichtung",
  // Kopplung mit Papierkram (Postfach): Schlüssel und Buchhaltungsname
  // bleiben im Tresor.
  pkSchluessel: "5e115e15e115e115e115e115e115e115e115e115e115e115e115e115e115e115",
  pkKopplung: "c0ffeec0ffeec0ffeec0ffeec0ffee00",
  pkBuchhaltung: "SENSIBEL_PAPIERKRAM_BUCHHALTUNG",
  // Kopplung mit Dispo 3000 (D5-4): Schlüssel, Name der Planung und
  // Prüfsumme des gesendeten Stands bleiben im Tresor.
  dispoSchluessel: "d15b0d15b0d15b0d15b0d15b0d15b0d15b0d15b0d15b0d15b0d15b0d15b0d15b",
  dispoKopplung: "d15b0c0ffeec0ffeec0ffeec0ffee000",
  dispoOrg: "SENSIBEL_DISPO_PLANUNG_Freie_Buehne",
  dispoStand: "SENSIBEL_DISPO_STAND_abc123",
  // Zugang zum Team: Schlüssel, Ausweis und angefangene Anmeldung bleiben hier.
  teamAusweis: "SENSIBEL_TEAM_AUSWEIS_PRIVATE_KEY",
  teamRuht: "SENSIBEL_TEAM_RUHENDER_AUSWEIS",
  teamSchluessel: "SENSIBEL_TEAM_SCHLUESSEL_ANGEFANGEN",
  teamKonto: "SENSIBEL_TEAM_KONTO_KENNUNG",
  // Zahlen aus Dispo für den Sachbericht (kommen mit D5-8): nie ins Board.
  dispoZahlen: "SENSIBEL_DISPO_ZAHLEN_Zuschauer_412",
};

// Verbotene Feldnamen (dürfen als Schlüssel nie im Board stehen).
const VERBOTENE_FELDNAMEN = [
  "stammdaten", "formular", "kfp", "fragebogen", "budget",
  "iban", "bic", "steuer", "ustid", "bank", "notiz",
  "beschreibung", "ziele", "datei",
  // Abrechnungs-Modus: nichts davon darf je das Geraet verlassen.
  "abrechnung", "belege", "quellen", "empfaenger", "brutto",
  "mwst_satz", "zahlungsart", "zuordnungen", "dateien", "sachbericht", "nachweisfrist",
  // Arbeitsdokumente / geteilter Ablageort: Links bleiben auf dem Geraet.
  "arbeitsdokumente", "ablageurl",
  // Projektgruppen bleiben auf dem Geraet.
  "projektgruppen", "gruppeid",
  // Der Verweis auf die vorige Ausgabe bleibt ebenfalls auf dem Geraet.
  "vorgaengerid",
  // Bausteine gehören zum Kostenplan und bleiben auf dem Geraet.
  "bausteine", "bausteinid",
  // Teil-Anträge: Abdeckung und Aufteilung der Finanzierung bleiben lokal.
  "abdeckung", "anteile",
  // Organisationen: weder die eigene noch die anderen auf dem Geraet.
  "organisation", "bekannteorganisationen", "ordner", "ordnerumzug", "zuletztgeoeffnet",
  // Kopplung mit Papierkram: nur im Tresor dieses Geraets.
  "papierkram", "schluessel", "kopplung_id",
  // Kopplung mit Dispo 3000 und Zahlen aus Dispo: nur im Tresor dieses Geraets.
  "dispo", "dispozahlen",
  // Zugang zum Team: nur im Tresor dieses Geraets.
  "sync", "teamkonto", "ausweispem", "schluessel_pem", "kontokennung",
];

// Tresor mit erfundenen sensiblen Daten.
const daten = {
  version: 2,
  stammdaten: {
    person: { vorname: "Max", nachname: "Muster", kuenstlername: "", organisation: "" },
    kontakt: { strasse: S.adresse, plz: "12345", ort: "Stadt", land: "DE", email: S.privatMail, telefon: S.privatTel, webseite: "" },
    bank: { kontoinhaber: "Max Muster", iban: S.iban, bic: S.bic, bank: "Geheimbank" },
    steuer: { steuernummer: S.steuer, ustid: S.ustid, finanzamt: "FA Stadt" },
  },
  projektgruppen: [{ id: "g1", name: S.gruppenName }],
  projekte: [
    {
      id: "p1",
      name: "Klangraum Festival",
      gruppeId: "g1",
      vorgaengerId: "p0",
      bausteine: [{ id: "bs1", name: S.bausteinName, beschreibung: S.bausteinText, ort: S.bausteinText }],
      fragebogen: { budget: S.budget, sparten: ["musik"] },
      merkliste: ["de-musikfonds", "eigen-1"],
      formular: {
        projekttitel: "Klangraum", kurzbeschreibung: S.beschreibung,
        beschreibung: S.beschreibung, ziele: S.ziele, zeitraum: "", ort: "", beteiligte: "",
      },
      kfp: {
        kosten: [{ name: "Personal", posten: [{ id: "k1", bezeichnung: "Honorar", erlaeuterung: "", betrag: S.budget, bausteinId: "bs1" }] }],
        finanzierung: [{ name: "", posten: [{ foerderId: "de-musikfonds", bezeichnung: "", betrag: S.budget, anteile: { bs1: S.budget } }] }],
      },
      kfpHinweisAusblenden: false,
      antraege: {
        "de-musikfonds": {
          status: "abgeschickt",
          abdeckung: ["bs1"],
          statusFrei: "",
          offizielleFristen: ["2026-09-15"],
          eigeneFristen: [{ datum: "2026-09-01", titel: "Teamabgabe Entwurf" }],
          kontakt: { ansprechpartner: "Frau Dr. Berg", email: "berg@musikfonds.example", telefon: "030 123456", notiz: S.notiz },
          checkliste: [
            { text: "Lebenslauf", status: "abgeschlossen", statusFrei: "", datei: S.dateiname },
          ],
        },
      },
      eigeneFoerderungen: [
        { id: "eigen-1", name: "Lokaler Kulturtopf", foerdergeber: "Stadt Musterstadt", beschreibung: S.eigenBeschr, fristen: ["2026-10-01"] },
      ],
      interneFristen: [{ id: "i1", datum: "2026-08-01", titel: "Kickoff-Treffen" }],
      // Abrechnungs-Modus (Phase A1): Belege sind hochsensibel und duerfen
      // NICHT synchronisiert werden.
      abrechnung: {
        belege: [
          {
            id: "b1", nr: 1, datum: "2026-05-01",
            empfaenger: S.belegEmpf, zweck: "Mietscheinwerfer",
            brutto: S.belegBetrag, mwst_satz: "19", zahlungsart: "karte",
            // Kostenstelle eines Bausteins: Die Abrechnung kennt so den Baustein.
            kostenstelle: "k1", status: "erfasst",
            dateien: [{ name: S.belegDatei, ref: "x" }],
            zuordnungen: [], notiz: S.belegNotiz,
          },
        ],
        quellen: [
          { id: "q1", typ: "foerderung", foerderId: "de-musikfonds", name: S.quelleName, soll: "5000", nachweisFrist: S.nachweisFrist, dateien: [] },
        ],
      },
      // Links zu gemeinsam geschriebenen Texten – auch einer Foerderung
      // zugeordnet, die im Board steht. Duerfen trotzdem NIE ins Board.
      arbeitsdokumente: [
        { id: "dok-1", titel: S.dokTitel, url: S.dokLink, foerderungen: ["de-musikfonds"] },
      ],
      ablageUrl: S.ablageLink,
      // Ein Feld, das projektFuerBoard nicht kennt, darf nicht durchrutschen.
      dispoZahlen: { stand: S.dispoStand, text: S.dispoZahlen },
    },
  ],
  aktivesProjektId: "p1",
  organisation: { name: S.orgName, ordner: S.orgOrdner, ordnerUmzug: true },
  bekannteOrganisationen: [{ id: "cccccccccccccccc", name: S.andereOrg }],
  zuletztGeoeffnet: "2026-11-15T10:00:00.000Z",
  papierkram: { kopplung_id: S.pkKopplung, schluessel: S.pkSchluessel, buchhaltung: S.pkBuchhaltung, gekoppelt_am: "2026-11-23T10:00:00.000Z" },
  dispo: { kopplung_id: S.dispoKopplung, schluessel: S.dispoSchluessel, organisation: S.dispoOrg, gekoppelt_am: "2026-12-05T10:00:00.000Z", gesendet: S.dispoStand, gesendet_am: "2026-12-05T10:00:01.000Z" },
  sync: { adresse: "team.example:8443", geraetName: "Testgerät", ausweisPem: S.teamAusweis, caPem: "", kontoKennung: S.teamKonto, teamName: "Team" },
  teamKonto: { anmeldung: { schluessel_pem: S.teamSchluessel }, ruht: { ausweisPem: S.teamRuht, kontoKennung: S.teamKonto } },
};

const board = boardAusTresor(daten);
// Auch das Paket der team-geteilten EIGENEN Foerderer wird geprueft –
// die freie Beschreibung (S.eigenBeschr) darf darin NICHT auftauchen.
const geteilt = geteilteFoerdererAusTresor(daten);
const json = JSON.stringify(board) + "\n" + JSON.stringify(geteilt);
const jsonKlein = json.toLowerCase();

let leck = false;

// 1) Kein sensibler WERT darf im Paket auftauchen.
for (const [name, wert] of Object.entries(S)) {
  if (json.includes(wert)) {
    console.error(`  ✗ LECK: sensibler Wert "${name}" (${wert}) steht im Sende-Paket.`);
    leck = true;
  }
}

// 2) Kein verbotener FELDNAME darf als Schlüssel vorkommen.
for (const feld of VERBOTENE_FELDNAMEN) {
  if (jsonKlein.includes(`"${feld}"`)) {
    console.error(`  ✗ LECK: verbotener Feldname "${feld}" steht im Sende-Paket.`);
    leck = true;
  }
}

// 3) Erwartete unkritische Inhalte SOLLTEN vorhanden sein (Gegenprobe,
//    damit der Test nicht versehentlich „leer" durchläuft).
const erwartet = ["Klangraum Festival", "de-musikfonds", "abgeschickt", "Frau Dr. Berg", "Kickoff-Treffen", "Lokaler Kulturtopf"];
for (const e of erwartet) {
  if (!json.includes(e)) {
    console.error(`  ✗ FEHLT: erwarteter unkritischer Wert "${e}" ist NICHT im Paket – Test unzuverlässig.`);
    leck = true;
  }
}

if (leck) {
  console.error("\nWächter FEHLGESCHLAGEN: Es würden sensible Daten synchronisiert.\n");
  process.exit(1);
}

console.log("✓ Wächter OK: keine sensiblen Werte und keine verbotenen Felder im Sende-Paket.");
console.log("  (Die erwarteten unkritischen Board-Daten sind enthalten.)\n");
console.log("Zur Kontrolle – so sehen die Sende-Pakete aus:\n");
console.log("Board:\n" + JSON.stringify(board, null, 2));
console.log("\nGeteilte eigene Förderer (ohne Beschreibung):\n" + JSON.stringify(geteilt, null, 2));
process.exit(0);
