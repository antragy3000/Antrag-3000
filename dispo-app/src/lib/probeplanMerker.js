// Merker für die Seite „Probeplan“ (PP3).
//
// WARUM: Wer mitten im Planen auf eine andere Seite geht (Seitenleiste,
// andere Organisation, Sprung aus der Übersicht …), soll nichts still
// verlieren. Statt an jedem dieser Wege nachzufragen, merkt sich Dispo je
// Organisation die Ansicht und einen UNGESPEICHERTEN Ablauf – nur im
// Arbeitsspeicher, solange Dispo offen und entsperrt ist. Beim Sperren ist
// alles weg (vergessen()); auf die Festplatte kommt davon nichts.
//
// Dazu der Sprung „Zum Ablauf“ aus dem Terminfenster: App.svelte trägt ein,
// wie es zur Seite wechselt (sprungSetzen), das Fenster ruft zuProbe().

const stand = new Map(); // orgId -> { modus, start, tag, produktionId, gewaehltId, entwurf, basis, wunsch }

export const holen = (orgId) => stand.get(orgId) ?? null;

export function merken(orgId, z) {
  if (orgId) stand.set(orgId, { ...z, wunsch: null });
}

/** Beim Sperren: alles vergessen. */
export const vergessen = () => stand.clear();

/** Nächstes Öffnen der Seite soll diese Probe zeigen. */
export function wuenschen(orgId, terminId) {
  if (orgId) stand.set(orgId, { ...(stand.get(orgId) ?? {}), wunsch: terminId });
}

let springer = null;
/** App.svelte: fn(termin) wechselt zur Seite „Probeplan“ mit dieser Probe. */
export const sprungSetzen = (fn) => {
  springer = fn;
};
export const sprungMoeglich = () => !!springer;
export const zuProbe = (termin) => springer?.(termin);
