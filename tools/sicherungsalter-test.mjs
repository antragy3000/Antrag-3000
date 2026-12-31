// Prüft src/lib/sicherungsAlter.js: Text und Erinnerung in der Seitenleiste.
// Aufruf: npm run sicherungsalter
import { sicherungsAlter, sicherungVorbereiten, heuteIso, ERINNERN_AB_TAGEN } from "../src/lib/sicherungsAlter.js";

let fehler = 0;
function pruefe(ok, was) {
  if (ok) console.log("  ok  " + was);
  else { console.log("  FEHLER  " + was); fehler++; }
}
const tag = (s) => { const [j, m, t] = s.split("-").map(Number); return new Date(j, m - 1, t, 15, 30); };
const heute = tag("2026-11-23");

console.log("Sicherungs-Alter");
pruefe(ERINNERN_AB_TAGEN === 30, "Grenze ist 30 Tage");
pruefe(heuteIso(heute) === "2026-11-23", "heuteIso in Ortszeit");

let a = sicherungsAlter({ zuletzt: "2026-11-23", beobachtetSeit: "2026-01-01" }, heute);
pruefe(a.text === "heute gesichert" && !a.faellig && a.tage === 0, "heute gesichert");
a = sicherungsAlter({ zuletzt: "2026-11-22" }, heute);
pruefe(a.text === "zuletzt gestern" && !a.faellig, "gestern");
a = sicherungsAlter({ zuletzt: "2026-10-31" }, heute);
pruefe(a.text === "zuletzt vor 23 Tagen" && !a.faellig && a.tage === 23, "23 Tage: noch nicht fällig");
a = sicherungsAlter({ zuletzt: "2026-10-24" }, heute);
pruefe(a.tage === 30 && a.faellig, "genau 30 Tage: fällig");
a = sicherungsAlter({ zuletzt: "2026-12-01" }, heute);
pruefe(a.tage === 0 && !a.faellig, "Datum in der Zukunft (Uhr verstellt) zählt als heute");

a = sicherungsAlter({ zuletzt: "", beobachtetSeit: "2026-11-20" }, heute);
pruefe(a.text === "noch keine Sicherung" && !a.faellig && a.tage === null, "nie gesichert, erst seit 3 Tagen beobachtet: noch keine Warnung");
a = sicherungsAlter({ zuletzt: "", beobachtetSeit: "2026-10-01" }, heute);
pruefe(a.faellig, "nie gesichert, seit 53 Tagen beobachtet: fällig");
a = sicherungsAlter(undefined, heute);
pruefe(a.text === "noch keine Sicherung" && !a.faellig, "fehlende Angabe: keine Fehlwarnung");
a = sicherungsAlter({ zuletzt: "Quatsch", beobachtetSeit: 7 }, heute);
pruefe(a.tage === null && !a.faellig, "kaputte Werte: kein Absturz, keine Fehlwarnung");

// Über den Jahreswechsel und die Zeitumstellung (29.03.2026) hinweg
a = sicherungsAlter({ zuletzt: "2026-03-28" }, tag("2026-03-30"));
pruefe(a.tage === 2, "Zeitumstellung: 2 Tage bleiben 2 Tage");
a = sicherungsAlter({ zuletzt: "2025-12-31" }, tag("2026-01-02"));
pruefe(a.tage === 2, "Jahreswechsel");

console.log("Vorbereiten älterer Tresore");
let d = { projekte: [] };
pruefe(sicherungVorbereiten(d, heute) === true, "ohne Angabe: ergänzt");
pruefe(d.sicherung.zuletzt === "" && d.sicherung.beobachtetSeit === "2026-11-23", "zählt ab heute");
pruefe(sicherungVorbereiten(d, tag("2026-12-30")) === false, "zweiter Aufruf ändert nichts");
pruefe(d.sicherung.beobachtetSeit === "2026-11-23", "Beobachtungs-Beginn bleibt");
d = { sicherung: { zuletzt: "2026-11-01", beobachtetSeit: "2026-10-01" } };
pruefe(sicherungVorbereiten(d, heute) === false && d.sicherung.zuletzt === "2026-11-01", "gültige Werte bleiben unverändert");
d = { sicherung: { zuletzt: 5 } };
pruefe(sicherungVorbereiten(d, heute) === true && d.sicherung.zuletzt === "" && d.sicherung.beobachtetSeit === "2026-11-23", "kaputte Werte werden repariert");
d = { sicherung: [] };
pruefe(sicherungVorbereiten(d, heute) === true && typeof d.sicherung === "object" && !Array.isArray(d.sicherung), "Liste statt Objekt wird ersetzt");
pruefe(sicherungVorbereiten(null, heute) === false, "ohne Tresor: nichts tun");

if (fehler) { console.log(`\n${fehler} Fehler`); process.exit(1); }
console.log("\nAlles in Ordnung.");
