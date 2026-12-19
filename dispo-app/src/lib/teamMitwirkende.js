// Gemeinsam planen: eigene Regeln fürs Einarbeiten von Links, Briefkasten-
// Schlüsseln, Anfragen, dem Eingang der Abendberichte (D3b-5c), „Zuletzt
// verschickt“ (S4b) und Terminvorschlägen (D3b-5e). Reine Funktionen; teamstand.js ruft sie auf.
//
// WARUM nicht die allgemeinen Regeln (teamstand.js: „beide geändert – meins
// gilt, die andere Fassung steht als Konflikt da“)?
//  - Ein Konflikt zeigt beide Fassungen am Bildschirm. Bei einem Link oder
//    einem Briefkasten-Schlüssel stünde dort ein Geheimnis.
//  - „Team-Fassung nehmen“ könnte einen gesperrten Link wieder öffnen oder
//    eine beendete Anfrage zurückholen.
// Darum entscheidet hier immer eine feste Regel, auf jedem Computer dieselbe:
//   Briefkasten-Schlüssel  kommen nur dazu, keiner geht je verloren.
//   Links                  werden nie gelöscht; gesperrt schlägt gültig.
//   Anfragen               beendet schlägt offen, entfernt schlägt alles.
//                          (Ändern beide eine OFFENE Anfrage, gibt es doch einen
//                          Konflikt: Zeitraum und Personen sind kein Geheimnis.)
//   Vorschläge             wie Anfragen; je Termin läuft höchstens einer. Ob
//                          einer noch läuft, hängt an seinem Termin – darum der
//                          zweite Schritt vorschlaegeOrdnen, wenn alle Termine
//                          eingearbeitet sind.
//   Eingang                derselbe Bericht nur einmal; erledigt schlägt offen;
//                          eine neuere Fassung ersetzt den offenen Bericht.
//   Zuletzt verschickt     „ist verschickt“ schlägt „vorbereitet“ und
//                          „doch nicht verschickt“; die früheste Zeit gilt.
//
// Jede Regel bekommt die drei Stände eines Eintrags (b = zuletzt gemeinsam,
// m = meiner, t = Team; undefined = gibt es dort nicht), nur mit gemeinsamen
// Feldern. WICHTIG: Aus denselben Ständen muss überall dasselbe herauskommen,
// sonst schicken sich zwei Computer ewig gegenseitig ihren Stand.
import { linkGrabstein } from "./bestand.js";
import { stand as linkStand } from "./weblinks.js";
import { stand as anfrageStand } from "./anfragen.js";
import * as vs from "./vorschlaege.js";

export const MITWIRKENDE_LISTEN = new Set(["briefkaesten", "weblinks", "anfragen", "vorschlaege", "berichte_eingang", "versand"]);

/** Von zweien den „kleineren“ – ein fester Entscheid, wenn sonst nichts zählt. */
const kleiner = (a, b, wert) => {
  const [x, y] = [a, b].map((e) => [wert(e), JSON.stringify(Object.entries(e).sort(([p], [q]) => (p < q ? -1 : 1)))].join("|"));
  return x <= y ? a : b;
};

// ---- Briefkasten-Schlüssel -----------------------------------------------------

const schluessel = (b, m, t) => ({ eintrag: m && t ? kleiner(m, t, (x) => x.angelegt_am || "9999") : (m ?? t) });

// ---- Links -------------------------------------------------------------------

function links(b, m, t, gleich) {
  // Fehlen heißt nie „gelöscht“: Einen Link gibt es höchstens noch als Grabstein.
  if (!m || !t) return { eintrag: m ?? t };
  const tot = [m, t].filter((l) => l.gesperrt_am);
  if (tot.length) {
    const grab = tot.length === 2 ? kleiner(m, t, (l) => l.gesperrt_am) : tot[0];
    const anderer = grab === m ? t : m;
    // Fingerabdruck und Briefkasten-Kennung braucht ein noch unterwegs befindlicher Bericht.
    const { gemeldet: _, ...eintrag } = linkGrabstein({ ...grab, seite_fp: grab.seite_fp ?? anderer.seite_fp, briefkasten_id: grab.briefkasten_id ?? anderer.briefkasten_id }, grab.gesperrt_am);
    return { eintrag };
  }
  // Beide gültig: Feld für Feld. Haben beide „gültig bis“ geändert, gilt der
  // frühere Tag – lieber einmal neu verlängern als zu lange offen.
  const eintrag = {};
  for (const f of new Set([...Object.keys(m), ...Object.keys(t)])) {
    if (gleich(m[f], t[f]) || !(f in t) || (f in m && b && gleich(t[f], b[f]))) eintrag[f] = f in m ? m[f] : t[f];
    else if (!(f in m) || (b && gleich(m[f], b[f]))) eintrag[f] = t[f];
    else eintrag[f] = [m[f], t[f]].sort()[0];
  }
  return { eintrag };
}

/**
 * Höchstens EIN gültiger Link je Person – davon geht Dispo überall aus. Haben
 * zwei Computer gleichzeitig einen ausgestellt, bleibt einer, der andere wird
 * gesperrt (mit Hinweis). Es bleibt: der beim Server gemeldete, sonst der vom
 * Team, sonst der ältere. WARUM in dieser Reihenfolge: Der gemeldete ist der,
 * der schon funktioniert und vermutlich schon verschickt ist.
 * imTeam = Kennungen der Links, die das Team als gültig kennt.
 */
function einLinkJePerson(liste, imTeam, heute, hinweise) {
  const platz = (l) => `${l.gemeldet ? 0 : 1}${imTeam.has(l.id) ? 0 : 1}|${l.angelegt_am ?? ""}|${l.id}`;
  const bleibt = new Map();
  for (const l of liste) {
    if (l.gesperrt_am) continue;
    const da = bleibt.get(l.person_id);
    if (!da || platz(l) < platz(da)) bleibt.set(l.person_id, l);
  }
  return liste.map((l) => {
    if (l.gesperrt_am || bleibt.get(l.person_id) === l) return l;
    hinweise.push({ art: "link_doppelt", liste: "weblinks", id: l.id });
    return linkGrabstein(l, heute);
  });
}

// ---- Anfragen ------------------------------------------------------------------

const ohneKlaeren = ({ klaeren: _, ...rest }) => rest;

/** „Klären“-Markierungen: was einer setzt oder wegnimmt, gilt. */
function klaerenZusammen(b, m, t) {
  const [B, M, T] = [b, m, t].map((a) => new Set(a?.klaeren ?? []));
  return [...new Set([...M, ...T])].filter((id) => (B.has(id) ? M.has(id) && T.has(id) : true)).sort();
}

/** Auch für Terminvorschläge (ohne „klaeren“). */
function anfrage(b, m, t, gleich) {
  // Entfernen geht nur bei beendeten, auf dem Server schon gelöschten Einträgen.
  // (Ein Vorschlag, der durch seinen Termin wieder läuft: vorschlaegeOrdnen.)
  if (!m || !t) return { eintrag: b ? null : (m ?? t) };
  const [bk, mk, tk] = [b && ohneKlaeren(b), ohneKlaeren(m), ohneKlaeren(t)];
  let kern;
  let konflikt = false;
  if (gleich(mk, tk)) kern = mk;
  else if (m.beendet_am && t.beendet_am) kern = kleiner(mk, tk, (a) => a.beendet_am);
  else if (m.beendet_am || t.beendet_am) kern = m.beendet_am ? mk : tk;
  else if (b && gleich(mk, bk)) kern = tk;
  else {
    kern = mk;
    konflikt = !(b && gleich(tk, bk));
  }
  const klaeren = gleich(m.klaeren, t.klaeren) ? m.klaeren : klaerenZusammen(b, m, t);
  return { eintrag: klaeren === undefined ? kern : { ...kern, klaeren }, konflikt };
}

// ---- Terminvorschläge (D3b-5e) ---------------------------------------------------

/**
 * Zweiter Schritt, nachdem auch die Termine eingearbeitet (und gelöscht) sind.
 *   vorher = eigene Daten vor dem Einarbeiten, daten = danach
 *   T      = Map Kennung -> Vorschlag vom Team (nur gemeinsame Felder)
 * 1. Hier weggeräumt, beim Team läuft er: bleibt. Wegräumen geht nur, wenn er
 *    nicht läuft – inzwischen hat aber jemand den Termin wieder zum Entwurf
 *    gemacht. Ohne Eintrag hier ließe er sich auf den Handys nie mehr beenden.
 *    Sonst verschwindet er überall. WARUM dann noch einmal beim Server löschen
 *    (team.vorschlaege_weg, nur auf diesem Computer): Ein anderer kann ihn
 *    inzwischen noch einmal gemeldet haben – ohne Eintrag wüsste das niemand.
 * 2. Je Termin läuft höchstens einer (davon geht Dispo überall aus). Haben zwei
 *    Computer gleichzeitig gefragt, gilt der vom Team, sonst der ältere; der
 *    andere ist beendet – mit Hinweis. Beim Server war er noch nicht: Dorthin
 *    geht nur, was schon im Team-Stand liegt. Ausnahme ist der Umstieg: Vor
 *    D3b-5e standen Vorschläge des Gründers schon auf den Handys, ohne im
 *    Team-Stand zu sein. So einer hat vielleicht schon Antworten und geht vor.
 * 3. Anderer Stand als vorher: Was der Server kennt, ist wieder offen. WARUM:
 *    Wird später derselbe Stand wie früher daraus, hielte dieser Computer ihn
 *    sonst für gemeldet – der Server hat inzwischen aber einen anderen.
 * -> { vorschlaege, team }; hinweise wird ergänzt.
 */
export function vorschlaegeOrdnen(vorher, daten, { T, heute, hinweise }) {
  let raus = daten.vorschlaege ?? [];
  const da = new Set(raus.map((v) => v?.id));
  const lokal = new Map((vorher.vorschlaege ?? []).map((v) => [v?.id, v]));
  for (const [id, t] of T) {
    const v = { ...t, gemeldet_stand: "" };
    if (da.has(id) || !vs.laeuft(vs.zustand(daten, v, heute))) continue;
    raus = [...raus, v];
    hinweise.push({ art: "vorschlag_laeuft", liste: "vorschlaege", id });
  }
  const hier = new Set(raus.map((v) => v?.id));
  const weg = new Set(vorher.team?.vorschlaege_weg ?? []);
  for (const v of vorher.vorschlaege ?? []) if (v?.gemeldet_stand !== vs.WEG) weg.add(v?.id);
  for (const id of T.keys()) weg.add(id);
  const nochLoeschen = [...weg].filter((id) => id && !hier.has(id));
  const { vorschlaege_weg: _, ...team } = daten.team ?? {};
  const rang = (v) => (T.has(v.id) ? (T.get(v.id).beendet_am ? 2 : 1) : v.gemeldet_stand && v.gemeldet_stand !== vs.WEG ? 0 : 2);
  const platz = (v) => `${rang(v)}|${v.angelegt_am ?? ""}|${v.id}`;
  const bleibt = new Map();
  for (const v of raus) {
    if (!v?.termin_id || v.beendet_am) continue;
    const x = bleibt.get(v.termin_id);
    if (!x || platz(v) < platz(x)) bleibt.set(v.termin_id, v);
  }
  const vorschlaege = raus.map((v) => {
    let x = v;
    if (v?.termin_id && !v.beendet_am && bleibt.get(v.termin_id) !== v) {
      x = { ...v, beendet_am: heute };
      hinweise.push({ art: "vorschlag_doppelt", liste: "vorschlaege", id: v.id });
    }
    const alt = lokal.get(v?.id);
    const gleichGeblieben = alt && vs.stand(vorher, alt, heute) === vs.stand({ ...daten, vorschlaege: raus }, x, heute);
    return gleichGeblieben || !x?.gemeldet_stand ? x : { ...x, gemeldet_stand: "" };
  });
  return { vorschlaege, team: nochLoeschen.length ? { ...team, vorschlaege_weg: nochLoeschen } : daten.team && team };
}

// ---- Eingang der Abendberichte ---------------------------------------------------

/** Woran man denselben Bericht erkennt (nicht an der Kennung: ältere haben eine zufällige). */
export const eingangSchluessel = (e) => `${e.termin_id}|${e.person_id}|${e.eingegangen_am}|${e.fassung}`;
/** Neuer als? Erst nach Eingang (die Fassung beginnt nach Neu-Teilen wieder bei 1), in derselben Sekunde nach Fassung. */
export const neuerAls = (a, b) => a.eingegangen_am > b.eingegangen_am || (a.eingegangen_am === b.eingegangen_am && a.fassung > b.fassung);

const RANG = { uebernommen: 0, verworfen: 1 };
const rang = (e) => RANG[e.erledigt] ?? 2;

function eingang(b, m, t, gleich) {
  if (!m || !t) {
    const da = m ?? t;
    // Einer hat ihn weggeräumt: Das gilt, außer der andere hat inzwischen etwas damit getan.
    return { eintrag: b && gleich(da, b) ? null : da };
  }
  if (b && gleich(m, b)) return { eintrag: t };
  if (b && gleich(t, b)) return { eintrag: m };
  return { eintrag: kleiner(m, t, (e) => `${rang(e)}|${e.erledigt_am ?? ""}`) };
}

/**
 * Nach dem Einarbeiten: derselbe Bericht nur einmal, und kein offener Bericht,
 * zu dem es von derselben Person für denselben Abend eine neuere Fassung gibt.
 */
export function eingangOrdnen(liste) {
  const je = new Map();
  for (const e of liste) {
    const k = eingangSchluessel(e);
    const da = je.get(k);
    const platz = (x) => `${rang(x)}|${x.id}`;
    if (!da || platz(e) < platz(da)) je.set(k, e);
  }
  const einmal = liste.filter((e) => je.get(eingangSchluessel(e)) === e);
  return einmal.filter((e) => e.erledigt || !einmal.some((x) => x.termin_id === e.termin_id && x.person_id === e.person_id && neuerAls(x, e)));
}

// ---- Zuletzt verschickt (S4b) ---------------------------------------------------

/**
 * Ein Vermerk ändert sich nur einmal: wenn jemand „ist verschickt“ klickt.
 * Fehlt er auf einer Seite, hat ihn dort jemand entfernt („doch nicht
 * verschickt“, oder er war älter als ein Jahr) – das gilt, außer auf der
 * anderen Seite wurde er inzwischen als verschickt markiert: Was rausging,
 * darf nicht verschwinden.
 */
function vermerk(b, m, t, gleich) {
  if (!m || !t) {
    const da = m ?? t;
    return { eintrag: b && gleich(da, b) ? null : da };
  }
  return { eintrag: kleiner(m, t, (x) => x.verschickt_am || "~") }; // "~" steht hinter jeder Zeit
}

// ---- Alles zusammen --------------------------------------------------------------

const REGEL = { briefkaesten: schluessel, weblinks: links, anfragen: anfrage, vorschlaege: anfrage, berichte_eingang: eingang, versand: vermerk };

/** Was steht hier Neues? -> Art des Hinweises oder null (nichts Erwähnenswertes) */
function hinweisArt(liste, alt, neu) {
  if (liste === "briefkaesten") return null; // reine Technik
  if (liste === "versand") return null; // steht auf „Pläne & Versand“; als Meldung wäre es bei jeder Mail Lärm
  if (!alt) return liste === "berichte_eingang" && neu.erledigt ? null : liste === "weblinks" && neu.gesperrt_am ? null : neu.beendet_am ? null : "neu"; // beendete Anfrage oder beendeter Vorschlag
  if (liste === "weblinks") return linkStand(alt) === linkStand(neu) ? null : neu.gesperrt_am ? "gesperrt" : "geaendert";
  if (liste === "anfragen") return anfrageStand(alt) === anfrageStand(neu) ? null : neu.beendet_am ? "beendet" : "geaendert";
  if (liste === "vorschlaege") return neu.beendet_am && !alt.beendet_am ? "beendet" : neu.beendet_am ? null : "geaendert";
  return null; // Eingang: „übernommen“ sieht man dort
}

/**
 * Eine dieser Listen einarbeiten.
 *   lokal = Einträge hier (mit den Merkern dieses Computers)
 *   B, M, T = Map Kennung -> Eintrag (nur gemeinsame Felder)
 *   einsetzen(lokal, neu) = gemeinsame Felder ersetzen, Merker behalten
 * -> neue Einträge; hinweise und konflikte werden ergänzt.
 */
export function listeEinarbeiten(liste, { lokal, B, M, T, einsetzen, gleich, heute, hinweise, konflikte }) {
  const raus = [];
  const fertig = new Map();
  for (const id of new Set([...B.keys(), ...M.keys(), ...T.keys()])) {
    const [b, m, t] = [B.get(id), M.get(id), T.get(id)];
    if (!m && !t) continue;
    const { eintrag, konflikt } = REGEL[liste](b, m, t, gleich);
    if (eintrag && konflikt) konflikte.push({ liste, id, mein: eintrag, team: t });
    fertig.set(id, eintrag);
  }
  const mitMerkern = (alt, id) => {
    const neu = fertig.get(id);
    const m = M.get(id);
    if (m && gleich(m, neu)) return alt;
    const art = hinweisArt(liste, m, neu);
    if (art) hinweise.push({ art, liste, id });
    const x = einsetzen(alt, neu);
    // Anderer Stand als vorher: Ob der Server ihn kennt, weiß dieser Computer
    // nicht. Nochmal melden schadet nicht (dort bleibt gesperrt gesperrt und
    // beendet beendet) – „schon gemeldet“ anzunehmen könnte eine Sperre verlieren.
    const st = { weblinks: linkStand, anfragen: anfrageStand }[liste];
    if (st && (!m || st(m) !== st(neu))) x.gemeldet = false;
    // Beendet hat es jemand anders: Hier fehlen vielleicht Antworten. Löscht
    // dann doch dieser Computer beim Server, fällt der Merker weg (anfragen.js).
    if (liste === "anfragen" && neu.beendet_am && !m?.beendet_am) x.antworten_anderswo = true;
    if (liste === "berichte_eingang" && !alt) x.geholt_am = "";
    if (liste === "vorschlaege" && !alt) x.gemeldet_stand = "";
    return x;
  };
  for (const alt of lokal) {
    if (!fertig.has(alt?.id)) raus.push(alt); // unbrauchbarer Eintrag (ohne Kennung): nicht anfassen
    else if (fertig.get(alt.id)) raus.push(mitMerkern(alt, alt.id));
    else if (liste === "anfragen" && !alt.beendet_am) hinweise.push({ art: "geloescht", liste, id: alt.id });
  }
  for (const [id, neu] of fertig) if (neu && !M.has(id)) raus.push(mitMerkern(undefined, id));
  if (liste === "weblinks") return einLinkJePerson(raus, new Set([...T.values()].filter((l) => !l.gesperrt_am).map((l) => l.id)), heute, hinweise);
  if (liste === "berichte_eingang") return eingangOrdnen(raus);
  return raus;
}
