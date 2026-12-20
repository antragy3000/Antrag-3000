// Tage für den Zeitplan. Datum immer als "2027-04-05".
import { datumGueltig } from "../../../dispo-app/src/lib/bestand.js";

/** Gültiger Tag in einem Zeitraum, den man planen kann (beim Tippen im Datumsfeld entstehen Jahre wie 0002). */
export const tagOk = (d) => datumGueltig(d) && d >= "2000-01-01" && d <= "2100-12-31";
export const heuteTag = () => new Date().toLocaleDateString("sv"); // "2026-12-20" nach der Uhr dieses Computers
