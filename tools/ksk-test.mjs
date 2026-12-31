// ============================================================
// KSK-Test: prüft die Rechnung für Künstlersozialabgabe und
// Versichertenbeiträge gegen die amtlichen Beispielwerte – ohne die App
// zu starten.
//
// Die Sollwerte für 2026 stammen aus dem KSK-Merkblatt „Aktuelle Werte in
// der Sozialversicherung für 2026“ (Stand 12.2025): Beispiel 10.000 €,
// alle Mindest- und Höchstbeiträge.
//
// Ausfuehren:  npm run ksk   (oder: node tools/ksk-test.mjs)
// ============================================================

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ABGABE_WERTE,
  VERSICHERTE_WERTE,
  kuenstlersozialabgabe,
  vorauszahlung,
  versichertenBeitrag,
  abgabeFristen,
  versichertenFristen,
  abgabeJahre,
  versichertenJahre,
} from "../src/lib/ksk.js";
import {
  kskStand,
  kskAbgleichen,
  kskEinrechnen,
  kskLoesen,
  kskUmschalten,
  kskJahrSetzen,
  kskJahrVorschlag,
  istKskHonorar,
  KSK_TITEL,
} from "../src/lib/kskPlan.js";

let fehler = 0;
function pruefe(bedingung, beschreibung) {
  if (bedingung) {
    console.log(`  ok   ${beschreibung}`);
  } else {
    console.error(`  FEHL ${beschreibung}`);
    fehler++;
  }
}
// Euro-Beträge in Cent vergleichen (keine Kommafehler).
const c = (euro) => Math.round(euro * 100);
const gleich = (ist, soll) => c(ist) === c(soll);

// ---------- Künstlersozialabgabe ----------
console.log("Künstlersozialabgabe (Auftraggeber)");
{
  const r = kuenstlersozialabgabe({ zahlungsjahr: 2026, entgelte: 12000 });
  pruefe(r.ok && r.satz === 4.9, "2026: Satz 4,9 %");
  pruefe(gleich(r.abgabe, 588), "2026: 4,9 % von 12.000 € = 588,00 €");
  pruefe(!r.unterGrenzbetrag, "2026: 12.000 € liegt über dem Grenzbetrag");
  pruefe(r.fristen.some((f) => f.datum === "2027-03-31"), "Meldung der 2026 gezahlten Honorare bis 31.03.2027");

  const r27 = kuenstlersozialabgabe({ zahlungsjahr: 2027, entgelte: 12000 });
  pruefe(r27.ok && gleich(r27.abgabe, 600), "2027: 5,0 % von 12.000 € = 600,00 € (Zahlungsjahr zählt)");

  pruefe(gleich(kuenstlersozialabgabe({ zahlungsjahr: 2024, entgelte: 12000 }).abgabe, 600), "2024: 5,0 %");
  pruefe(gleich(kuenstlersozialabgabe({ zahlungsjahr: 2025, entgelte: 12000 }).abgabe, 600), "2025: 5,0 %");

  const text = kuenstlersozialabgabe({ zahlungsjahr: 2026, entgelte: "12.345,67" });
  pruefe(text.ok && gleich(text.grundlage, 12345.67), "deutscher Betrag als Text wird gelesen");
  pruefe(gleich(text.abgabe, 604.94), "4,9 % von 12.345,67 € = 604,94 € (kaufmännisch gerundet)");

  pruefe(gleich(kuenstlersozialabgabe({ zahlungsjahr: 2026, entgelte: 0 }).abgabe, 0), "0 € Honorare: 0 € Abgabe");

  // Grenzbetrag: 450 € bis 2024, 700 € 2025, 1.000 € ab 2026 – nur als Hinweis.
  pruefe(ABGABE_WERTE[2024].grenzbetrag === 450, "Grenzbetrag 2024: 450 €");
  pruefe(ABGABE_WERTE[2025].grenzbetrag === 700, "Grenzbetrag 2025: 700 €");
  pruefe(ABGABE_WERTE[2026].grenzbetrag === 1000, "Grenzbetrag 2026: 1.000 €");
  const klein = kuenstlersozialabgabe({ zahlungsjahr: 2026, entgelte: 800 });
  pruefe(klein.unterGrenzbetrag, "800 € im Jahr 2026: unter dem Grenzbetrag");
  pruefe(gleich(klein.abgabe, 39.2), "unter dem Grenzbetrag wird trotzdem gerechnet (typische Verwerter zahlen)");
  pruefe(klein.hinweise.some((h) => h.includes("abgabepflichtig")), "… mit Hinweis, die Pflicht zu prüfen");
  pruefe(!kuenstlersozialabgabe({ zahlungsjahr: 2024, entgelte: 800 }).unterGrenzbetrag, "800 € im Jahr 2024: über 450 €");
  pruefe(kuenstlersozialabgabe({ zahlungsjahr: 2026, entgelte: 1000 }).unterGrenzbetrag, "genau 1.000 €: nicht über der Grenze");

  const unbekannt = kuenstlersozialabgabe({ zahlungsjahr: 2028, entgelte: 1000 });
  pruefe(!unbekannt.ok && unbekannt.fehler.includes("2028"), "2028: klare Meldung statt Rechnung mit altem Satz");
  pruefe(!kuenstlersozialabgabe({ zahlungsjahr: 2026, entgelte: -5 }).ok, "negative Honorare werden abgelehnt");
  pruefe(!kuenstlersozialabgabe({ zahlungsjahr: 2026, entgelte: "" }).ok, "leeres Feld wird abgelehnt");
  pruefe(!kuenstlersozialabgabe({ zahlungsjahr: 2026, entgelte: "abc" }).ok, "Text ohne Zahl wird abgelehnt (nicht still 0 €)");
  pruefe(gleich(kuenstlersozialabgabe({ zahlungsjahr: 2026, entgelte: "12.000 €" }).abgabe, 588), "Betrag mit €-Zeichen wird gelesen");
  const alsText = kuenstlersozialabgabe({ zahlungsjahr: "2026", entgelte: 12000 });
  pruefe(alsText.ok && alsText.fristen.some((f) => f.datum === "2027-03-31"), "Jahr als Text \"2026\": richtige Frist (nicht 20261)");
}

console.log("Vorauszahlung");
{
  const v = vorauszahlung({ jahr: 2026, vorjahresEntgelte: 48000 });
  pruefe(v.ok && gleich(v.monatlich, 196) && v.pflicht, "48.000 € Vorjahr, 2026: 4.000 € × 4,9 % = 196,00 € im Monat");
  const genau40 = vorauszahlung({ jahr: 2027, vorjahresEntgelte: 9600 });
  pruefe(gleich(genau40.monatlich, 40) && !genau40.pflicht, "genau 40,00 € im Monat: keine Vorauszahlung (§ 27 Abs. 3)");
  const knapp = vorauszahlung({ jahr: 2027, vorjahresEntgelte: 9700 });
  pruefe(gleich(knapp.monatlich, 40.42) && knapp.pflicht, "40,42 € im Monat: Vorauszahlung fällig");
  pruefe(v.hinweise.some((h) => h.includes("10.")), "Fälligkeit 10. des Folgemonats wird genannt");
}

// ---------- Versichertenbeiträge 2026 (Sollwerte aus dem KSK-Merkblatt) ----------
console.log("Versichertenbeitrag 2026 – Beispiel 10.000 € aus dem Merkblatt");
{
  const ohneKind = versichertenBeitrag({ jahr: 2026, einkommen: 10000, zusatzbeitrag: 0 });
  pruefe(ohneKind.ok && ohneKind.status === "versichert", "10.000 €: versichert");
  pruefe(gleich(ohneKind.monatlich.rente, 77.5), "Rente 9,3 %: 77,50 €");
  pruefe(gleich(ohneKind.monatlich.kranken, 60.83), "Kranken 7,3 %: 60,83 €");
  pruefe(gleich(ohneKind.monatlich.pflege, 20), "Pflege ohne Kind 2,4 %: 20,00 €");
  pruefe(gleich(ohneKind.monatlich.summe, 158.33), "Summe ohne Kind (ohne Zusatzbeitrag): 158,33 €");

  const mitKind = versichertenBeitrag({ jahr: 2026, einkommen: 10000, zusatzbeitrag: 0, eltern: true, kinderUnter25: 1 });
  pruefe(gleich(mitKind.monatlich.pflege, 15), "Pflege mit Kind 1,8 %: 15,00 €");
  pruefe(gleich(mitKind.monatlich.summe, 153.33), "Summe mit Kind (ohne Zusatzbeitrag): 153,33 €");

  const durchschnitt = versichertenBeitrag({ jahr: 2026, einkommen: 10000 });
  pruefe(gleich(durchschnitt.monatlich.zusatz, 12.08), "ohne Angabe: halber Durchschnitts-Zusatzbeitrag 1,45 % = 12,08 €");
  pruefe(durchschnitt.hinweise.some((h) => h.includes("durchschnittlichen Zusatzbeitrag")), "… mit Hinweis auf den Durchschnitt");
  const eigeneKasse = versichertenBeitrag({ jahr: 2026, einkommen: 10000, zusatzbeitrag: "2,69" });
  pruefe(gleich(eigeneKasse.monatlich.zusatz, 11.21), "eigene Kasse 2,69 %: halb = 1,345 % = 11,21 €");
  pruefe(!eigeneKasse.hinweise.some((h) => h.includes("durchschnittlichen Zusatzbeitrag")), "… dann kein Durchschnitts-Hinweis");
  pruefe(
    gleich(eigeneKasse.jaehrlich.summe, eigeneKasse.monatlich.summe * 12),
    "Jahressumme = 12 × Monatssumme"
  );
}

console.log("Versichertenbeitrag 2026 – Mindest- und Höchstbeiträge aus dem Merkblatt");
{
  // Mindestbeiträge: Berufsanfänger:in mit sehr kleinem Einkommen.
  const min = versichertenBeitrag({ jahr: 2026, einkommen: 1000, zusatzbeitrag: 0, trotzdemVersichert: true });
  pruefe(min.status === "mindestbeitrag", "1.000 € als Berufsanfänger:in: Mindestbeitrag");
  pruefe(gleich(min.monatlich.rente, 30.23), "Mindestbeitrag Rente: 30,23 €");
  pruefe(gleich(min.monatlich.kranken, 48.12), "Mindestbeitrag Kranken: 48,12 €");
  pruefe(gleich(min.monatlich.pflege, 15.82), "Mindestbeitrag Pflege ohne Kind: 15,82 €");
  // Das Merkblatt nennt hier 11,86 €. Genau gerechnet sind es 11,865 €; die
  // KSK rundet diesen halben Cent ab, an anderen Stellen (30,225 → 30,23;
  // 104,625 → 104,63) aber auf. Wir runden durchgehend kaufmännisch und
  // lassen hier bewusst 1 Cent Abweichung zu.
  const minKind = versichertenBeitrag({ jahr: 2026, einkommen: 1000, zusatzbeitrag: 0, eltern: true, trotzdemVersichert: true });
  pruefe(Math.abs(c(minKind.monatlich.pflege) - 1186) <= 1, "Mindestbeitrag Pflege mit Kind: 11,86 € (± 1 Cent)");
  pruefe(min.hinweise.some((h) => h.includes("Mindestbeitrag")), "Hinweis auf den Mindestbeitrag");

  const max = versichertenBeitrag({ jahr: 2026, einkommen: 200000, zusatzbeitrag: 0 });
  pruefe(gleich(max.monatlich.rente, 785.85), "Höchstbeitrag Rente: 785,85 €");
  pruefe(gleich(max.monatlich.kranken, 424.31), "Höchstbeitrag Kranken: 424,31 €");
  pruefe(gleich(max.monatlich.pflege, 139.5), "Höchstbeitrag Pflege ohne Kind: 139,50 €");
  const maxKind = versichertenBeitrag({ jahr: 2026, einkommen: 200000, zusatzbeitrag: 0, eltern: true });
  pruefe(gleich(maxKind.monatlich.pflege, 104.63), "Höchstbeitrag Pflege mit Kind: 104,63 €");
}

console.log("Versichertenbeitrag – Sonderfälle");
{
  // Zwischen 3.900 € und 7.910 €: Rente nach echtem Einkommen, Kranken/Pflege nach Minimum.
  const mitte = versichertenBeitrag({ jahr: 2026, einkommen: 6000, zusatzbeitrag: 0 });
  pruefe(mitte.status === "mindestbeitrag", "6.000 €: Kranken/Pflege auf Mindestbeitrag");
  pruefe(gleich(mitte.monatlich.rente, 46.5), "6.000 €: Rente nach echtem Einkommen (46,50 €)");
  pruefe(gleich(mitte.monatlich.kranken, 48.12), "6.000 €: Kranken nach Minimum (48,12 €)");

  const frei = versichertenBeitrag({ jahr: 2026, einkommen: 3500 });
  pruefe(frei.ok && frei.status === "versicherungsfrei" && frei.monatlich === null, "3.500 €: in der Regel versicherungsfrei, keine Zahlen");
  pruefe(frei.hinweise.some((h) => h.includes("drei Jahren")), "… mit Hinweis auf Berufsanfänger-Regel");
  pruefe(versichertenBeitrag({ jahr: 2026, einkommen: 3900 }).status === "versicherungsfrei", "genau 3.900 €: noch versicherungsfrei");
  pruefe(versichertenBeitrag({ jahr: 2026, einkommen: 3900.01 }).status !== "versicherungsfrei", "3.900,01 €: versichert");

  const fuenf = versichertenBeitrag({ jahr: 2026, einkommen: 10000, zusatzbeitrag: 0, kinderUnter25: 5 });
  pruefe(fuenf.saetze.pflege === 0.8, "5 Kinder unter 25: Pflege-Anteil 0,8 % (Merkblatt)");
  const sechs = versichertenBeitrag({ jahr: 2026, einkommen: 10000, zusatzbeitrag: 0, kinderUnter25: 6 });
  pruefe(sechs.saetze.pflege === 0.8, "6 Kinder: höchstens 4 Abschläge, bleibt 0,8 %");
  const zwei = versichertenBeitrag({ jahr: 2026, einkommen: 10000, zusatzbeitrag: 0, kinderUnter25: 2 });
  pruefe(zwei.saetze.pflege === 1.55, "2 Kinder unter 25: 1,8 − 0,25 = 1,55 %");
  const aelter = versichertenBeitrag({ jahr: 2026, einkommen: 10000, zusatzbeitrag: 0, eltern: true, kinderUnter25: 0 });
  pruefe(aelter.saetze.pflege === 1.8, "Kinder schon über 25: kein Zuschlag, kein Abschlag (1,8 %)");
  const jung = versichertenBeitrag({ jahr: 2026, einkommen: 10000, zusatzbeitrag: 0, ab23: false });
  pruefe(jung.saetze.pflege === 1.8, "kinderlos, aber noch nicht 23: kein Zuschlag (1,8 %)");

  const unbekannt = versichertenBeitrag({ jahr: 2025, einkommen: 10000 });
  pruefe(!unbekannt.ok && unbekannt.fehler.includes("2025"), "2025: keine Werte hinterlegt → klare Meldung");
  pruefe(!versichertenBeitrag({ jahr: 2026, einkommen: "" }).ok, "leeres Einkommen wird abgelehnt");
  pruefe(!versichertenBeitrag({ jahr: 2026, einkommen: 10000, zusatzbeitrag: -1 }).ok, "negativer Zusatzbeitrag wird abgelehnt");
  pruefe(!versichertenBeitrag({ jahr: 2026, einkommen: "abc" }).ok, "Einkommen \"abc\" wird abgelehnt (nicht „versicherungsfrei“)");
  pruefe(!versichertenBeitrag({ jahr: 2026, einkommen: 10000, zusatzbeitrag: "viel" }).ok, "Zusatzbeitrag \"viel\" wird abgelehnt (nicht still 0 %)");
  const mitProzent = versichertenBeitrag({ jahr: 2026, einkommen: 10000, zusatzbeitrag: "2,9 %" });
  pruefe(mitProzent.ok && gleich(mitProzent.monatlich.zusatz, 12.08), "Zusatzbeitrag \"2,9 %\" mit Prozentzeichen wird gelesen");
  const jahrText = versichertenBeitrag({ jahr: "2026", einkommen: "10.000,00", zusatzbeitrag: 0 });
  pruefe(jahrText.ok && gleich(jahrText.monatlich.summe, 158.33), "Jahr und Einkommen als Text: gleiche Rechnung");
  pruefe(versichertenFristen("2026").some((x) => x.datum === "2026-12-01"), "Fristen mit Jahr als Text: 01.12.2026");
}

console.log("Versichertenbeitrag 2027 (teils vorläufig)");
{
  const r = versichertenBeitrag({ jahr: 2027, einkommen: 10000 });
  pruefe(r.ok && gleich(r.monatlich.rente, 77.5), "2027: Rente weiter 9,3 %");
  pruefe(r.hinweise.some((h) => h.includes("Schätzerkreis")), "2027: Zusatzbeitrag als vorläufig gekennzeichnet");
  pruefe(r.hinweise.some((h) => h.includes("0,9")), "2027 kinderlos: geplanter höherer Zuschlag wird genannt");
  const mitKind = versichertenBeitrag({ jahr: 2027, einkommen: 10000, zusatzbeitrag: 2.5, eltern: true });
  pruefe(!mitKind.hinweise.some((h) => h.includes("0,9") || h.includes("Schätzerkreis")), "2027 mit Kind + eigener Kasse: keine unnötigen Vorläufig-Hinweise");
  const max = versichertenBeitrag({ jahr: 2027, einkommen: 200000, zusatzbeitrag: 0 });
  pruefe(gleich(max.monatlich.rente, 823.05), "2027: Höchstbeitrag Rente 106.200 € × 9,3 % / 12 = 823,05 €");
  pruefe(gleich(max.monatlich.kranken, 465.38), "2027: Höchstbeitrag Kranken 76.500 € × 7,3 % / 12 = 465,38 €");
  pruefe(gleich(max.monatlich.pflege, 145.8), "2027: Pflege eigene Grenze 72.900 € × 2,4 % / 12 = 145,80 €");
  pruefe(max.hinweise.some((h) => h.includes("§ 55 Abs. 2 SGB XI")), "… mit Hinweis, dass die Pflege-Grenze 2027 abgeleitet ist");
  pruefe(!r.hinweise.some((h) => h.includes("§ 55 Abs. 2 SGB XI")), "unter der Grenze: kein Hinweis zur Pflege-Grenze");
  const min = versichertenBeitrag({ jahr: 2027, einkommen: 5000, zusatzbeitrag: 0 });
  pruefe(gleich(min.monatlich.kranken, 50.25), "2027: Mindestbeitrag Kranken 8.260 € × 7,3 % / 12 = 50,25 €");
  pruefe(min.hinweise.some((h) => h.includes("abgeleitet")), "… mit Hinweis, dass das Minimum 2027 abgeleitet ist");
}

console.log("Fristen");
{
  const f = versichertenFristen(2026);
  pruefe(f.some((x) => x.datum === "2026-12-01"), "Einkommensschätzung für 2027 bis 01.12.2026");
  pruefe(f.some((x) => x.wann.includes("5.")), "Monatsbeitrag am 5. des Folgemonats");
  pruefe(abgabeFristen(2027).some((x) => x.datum === "2028-03-31"), "Abgabe 2027: Meldung bis 31.03.2028");
}

// ---------- Helfer im Kostenplan ----------
console.log("Kostenplan-Helfer");
{
  const plan = () => ({
    kosten: [
      { name: "Honorare / Gagen Gäste", posten: [
        { id: "h1", bezeichnung: "Band", erlaeuterung: "", betrag: "4 × 1.500", ksk: true },
        { id: "h2", bezeichnung: "Grafik", erlaeuterung: "", betrag: "6.000", ksk: true },
        { id: "h3", bezeichnung: "Technik-Firma GmbH", erlaeuterung: "", betrag: "3.000" },
      ] },
      { name: "Versicherungen, Rechte & Abgaben (GEMA, KSK …)", posten: [
        { id: "g1", bezeichnung: "GEMA", erlaeuterung: "", betrag: "400" },
      ] },
    ],
    finanzierung: [],
  });

  // Ohne Abgabe-Position passiert nichts.
  const ohne = plan();
  pruefe(!kskStand(ohne).vorhanden && kskStand(ohne).anzahl === 2, "ohne Abgabe-Position: nichts gerechnet, 2 Honorare markiert");
  pruefe(!kskAbgleichen(ohne), "ohne Abgabe-Position: Abgleich ändert nichts");

  // Einrechnen legt die Position in der Abgaben-Kategorie an.
  const p = plan();
  pruefe(kskEinrechnen(p, { id: "ksk1", jahr: 2027 }), "Einrechnen legt die Position an");
  pruefe(!kskEinrechnen(p, { id: "ksk2", jahr: 2027 }), "zweites Einrechnen legt keine zweite an");
  const neuePos = p.kosten[1].posten[1];
  pruefe(neuePos?.bezeichnung === KSK_TITEL && neuePos.id === "ksk1" && !neuePos.bausteinId, "… in „Versicherungen, Rechte & Abgaben“, gemeinsam, mit Kennung");
  pruefe(kskAbgleichen(p), "Abgleich trägt den Betrag ein");
  pruefe(neuePos.betrag === "600,00", "5,0 % auf 12.000 € (4 × 1.500 + 6.000) = 600,00 € (GmbH nicht markiert)");
  pruefe(neuePos.erlaeuterung === "5,0 % auf 12.000,00 € Honorare (Satz 2027)", "Erläuterung nennt Satz, Grundlage und Jahr");
  const nachher = JSON.stringify(p);
  pruefe(!kskAbgleichen(p) && JSON.stringify(p) === nachher, "zweiter Abgleich ändert nichts (kein Kreislauf, kein falsches „ungespeichert“)");

  // Markierung an/aus: zurück zum alten Stand (Feld fehlt, nicht false).
  const vorUmschalten = JSON.stringify(p);
  kskUmschalten(p.kosten[0].posten[2]);
  pruefe(istKskHonorar(p.kosten[0].posten[2]), "GmbH-Zeile markiert");
  kskAbgleichen(p);
  pruefe(neuePos.betrag === "750,00", "… dann 5,0 % auf 15.000 € = 750,00 €");
  kskUmschalten(p.kosten[0].posten[2]);
  kskAbgleichen(p);
  pruefe(JSON.stringify(p) === vorUmschalten, "An und wieder Aus ergibt genau den alten Stand");
  pruefe(!("ksk" in p.kosten[0].posten[2]), "… das Feld fehlt wieder ganz (nicht ksk: false)");

  // Die Abgabe selbst zählt nie als Honorar.
  neuePos.ksk = true;
  kskUmschalten(neuePos);
  kskAbgleichen(p);
  pruefe(neuePos.betrag === "600,00", "Abgabe-Position zählt nie als Honorar, auch nicht mit ksk: true");
  delete neuePos.ksk;

  // Nur ksk === true zählt (fremde Daten).
  p.kosten[0].posten[2].ksk = "ja";
  kskAbgleichen(p);
  pruefe(neuePos.betrag === "600,00", "ksk: \"ja\" (fremde Datei) zählt nicht");
  delete p.kosten[0].posten[2].ksk;

  // Jahr wechseln: Satz des Zahlungsjahres.
  kskJahrSetzen(neuePos, "2026");
  kskAbgleichen(p);
  pruefe(neuePos.kskAbgabe.jahr === 2026 && neuePos.betrag === "588,00", "Jahr 2026 gewählt: 4,9 % = 588,00 €");

  // Jahr offen: nichts rechnen, Betrag bleibt, klarer Hinweis.
  kskJahrSetzen(neuePos, "");
  pruefe(neuePos.kskAbgabe.jahr === null, "Jahr kann wieder offen sein");
  pruefe(!kskAbgleichen(p) && neuePos.betrag === "588,00", "Jahr offen: Betrag bleibt stehen");
  pruefe(kskStand(p).fehler?.includes("Jahr"), "… mit Bitte, das Jahr zu wählen");

  // Unbekanntes Jahr (z. B. aus fremder Datei): nicht rechnen.
  neuePos.kskAbgabe.jahr = 2031;
  pruefe(!kskAbgleichen(p) && kskStand(p).fehler?.includes("2031"), "Jahr ohne Werte: Betrag bleibt, Meldung nennt das Jahr");
  neuePos.kskAbgabe.jahr = "2027";
  pruefe(kskAbgleichen(p) && neuePos.betrag === "600,00", "Jahr als Text \"2027\" wird gelesen");

  // Fehlerhafte Rechnung in einem Honorar: nicht mit halber Zahl rechnen.
  p.kosten[0].posten[0].betrag = "4 × (1.500";
  pruefe(!kskAbgleichen(p) && neuePos.betrag === "600,00", "Rechenfehler in einem Honorar: Betrag bleibt stehen");
  pruefe(kskStand(p).fehler?.includes("1.1"), "… und die Meldung nennt die Position 1.1");
  p.kosten[0].posten[0].betrag = "4 × 1.500";

  // Doppelte Abgabe: nur die erste rechnet, die zweite und „KSK“-Zeilen werden gemeldet.
  p.kosten[1].posten.push({ id: "alt", bezeichnung: "KSK-Abgabe (alt)", erlaeuterung: "", betrag: "500", kskAbgabe: { jahr: 2027 } });
  kskAbgleichen(p);
  pruefe(p.kosten[1].posten[2].betrag === "500", "zweite Abgabe-Position wird nicht automatisch überschrieben");
  pruefe(kskStand(p).aehnlich.includes("2.3"), "… und als mögliche Doppelung gemeldet");
  p.kosten[1].posten.pop();
  p.kosten[1].posten[0].bezeichnung = "GEMA und KSK";
  pruefe(kskStand(p).aehnlich.includes("2.1"), "Zeile, die „KSK“ erwähnt, wird als mögliche Doppelung gemeldet");
  p.kosten[1].posten[0].bezeichnung = "GEMA";
  pruefe(kskStand(p).aehnlich.length === 0, "ohne solche Zeilen keine Doppel-Warnung");

  // Nichts markiert: 0,00 €.
  const leer = plan();
  for (const x of leer.kosten[0].posten) delete x.ksk;
  kskEinrechnen(leer, { id: "k", jahr: 2026 });
  kskAbgleichen(leer);
  pruefe(kskStand(leer).anzahl === 0 && leer.kosten[1].posten[1].betrag === "0,00", "nichts markiert: Abgabe 0,00 €");

  // Ohne passende Kategorie: neue Kategorie „Abgaben“.
  const ohneKat = { kosten: [{ name: "Gagen", posten: [{ id: "a", bezeichnung: "Band", erlaeuterung: "", betrag: "1000", ksk: true }] }], finanzierung: [] };
  kskEinrechnen(ohneKat, { id: "k" });
  pruefe(ohneKat.kosten[1]?.name === "Abgaben" && ohneKat.kosten[1].posten[0].kskAbgabe.jahr === null, "ohne Abgaben-Kategorie: neue Kategorie „Abgaben“, Jahr offen");

  // Von Hand weiterführen: Position und Kennung bleiben, Rechnung hört auf.
  kskLoesen(neuePos);
  p.kosten[0].posten[1].betrag = "9.000";
  pruefe(!kskAbgleichen(p) && neuePos.betrag === "600,00" && neuePos.id === "ksk1", "von Hand weitergeführt: Betrag und Kennung bleiben, keine Automatik mehr");
  pruefe(!kskStand(p).vorhanden, "… und es gibt keine automatische Abgabe mehr");

  // Jahres-Vorschlag aus dem Zeitraum.
  pruefe(kskJahrVorschlag("März bis Mai 2027") === 2027, "Zeitraum „März bis Mai 2027“: 2027 vorgeschlagen");
  pruefe(kskJahrVorschlag("01.03.2027 – 31.05.2027") === 2027, "zweimal dasselbe Jahr: 2027");
  pruefe(kskJahrVorschlag("Nov. 2026 – Feb. 2027") === null, "zwei Jahre: kein Vorschlag, selbst wählen");
  pruefe(kskJahrVorschlag("2031") === null, "Jahr ohne Werte: kein Vorschlag");
  pruefe(kskJahrVorschlag("") === null && kskJahrVorschlag(undefined) === null, "kein Zeitraum: kein Vorschlag");

  // Kaputte Pläne brechen nicht ab.
  pruefe(!kskStand(null).vorhanden && !kskStand({ kosten: [null, { posten: [null, 5] }] }).vorhanden, "kaputter Plan: kein Absturz");
}

console.log("Werte-Tabelle vollständig und sicher");
{
  pruefe(abgabeJahre().join() === "2024,2025,2026,2027", "Abgabe-Werte für 2024–2027");
  pruefe(versichertenJahre().join() === "2026,2027", "Versicherten-Werte für 2026–2027");
  const felder = ["rv", "kv", "zusatzDurchschnitt", "pv", "pvZuschlagKinderlos", "pvAbschlagJeKind", "geringfuegig", "rvMindestJahr", "kvMindestJahr", "rvGrenzeJahr", "kvGrenzeJahr", "pvGrenzeJahr"];
  for (const [jahr, w] of Object.entries(VERSICHERTE_WERTE)) {
    pruefe(felder.every((f) => typeof w[f] === "number" && w[f] >= 0), `${jahr}: alle Werte sind Zahlen`);
    pruefe(Object.keys(w.vorlaeufig).every((f) => felder.includes(f)), `${jahr}: Vorläufig-Hinweise gehören zu echten Werten`);
    pruefe(typeof w.quelle === "string" && w.quelle.length > 20, `${jahr}: Quelle angegeben`);
  }
  // Grundprinzip 1: Das Modul geht nie ins Netz und speichert nichts.
  const hier = path.dirname(fileURLToPath(import.meta.url));
  const quelltext = fs.readFileSync(path.join(hier, "..", "src", "lib", "ksk.js"), "utf8");
  pruefe(!/fetch\(|invoke\(|localStorage|XMLHttpRequest/.test(quelltext), "ksk.js ruft nichts aus dem Netz ab und speichert nichts");
}

if (fehler > 0) {
  console.error(`\n❌ KSK-Test: ${fehler} Fehler.`);
  process.exit(1);
}
console.log("\n✅ KSK-Test bestanden.");
