// Ein Rechenauftrag samt Rückfall. Ohne React und ohne Worker, damit der Prüfer dieselbe Rechnung aufruft wie die Seite.
import type { Engine } from '../kern/src/lib/engine.ts';
import { forgemarkMaterialFor } from '../kern/packages/engine/src/probability.ts';
import { runSolve, type SolveProgress, type SolveRequest, type SolveResult } from '../kern/src/lib/solve.ts';

/** Alles, was Mods festsetzt: Jeder feste Mod bekommt im Kern seinen eigenen Satz Zustände. */
const FORGEMARKS = ['forgemark', 'forgemark_greater', 'forgemark_perfect', 'fracturing'];

/**
 * Diese Methoden geben jedem Zustand viele zusätzliche Handgriffe. Ab drei Wünschen kommt die erste Antwort deshalb ohne sie,
 * und die Seite rechnet gleich danach mit allen weiter.
 */
export const ZUERST_OHNE = ['OmenofCatalysingExaltation', 'OmenofGreaterExaltation', 'OmenofSinistralErasure', 'OmenofDextralErasure', 'alchemy', 'fracturing', 'chaos_greater', 'chaos_perfect'];

export interface Loesung { readonly ergebnis: SolveResult; /** Gerechnet ohne Forgemarks, weil es mit ihnen nicht fertig wurde. */ readonly ohneForgemarks: boolean }

/**
 * Forgemarks vervielfachen die Zustände. Bei Amuletten mit vier Wünschen findet der Kern mit ihnen gar keinen Weg,
 * ohne sie in wenigen Sekunden. Ein Weg, der vielleicht etwas teurer ist, hilft mehr als keiner.
 */
export function loese(eng: Engine, auftrag: SolveRequest, melden?: (p: SolveProgress) => void): Loesung {
  const ergebnis = runSolve(eng, auftrag, melden);
  if (ergebnis.kind === 'method' || ergebnis.markov.routes || !ergebnis.markov.stoppedEarly && !/stopped before/.test(ergebnis.markov.reason ?? '')) return { ergebnis, ohneForgemarks: false };
  const basis = auftrag.kind === 'item' ? auftrag.item.baseId : 'item' in auftrag.from ? auftrag.from.item.baseId : auftrag.from.baseId;
  if (forgemarkMaterialFor(eng.data.bases.get(basis)?.category ?? '') === undefined) return { ergebnis, ohneForgemarks: false };
  const ohne = runSolve(eng, { ...auftrag, excluded: [...(auftrag.excluded ?? []), ...FORGEMARKS] });
  return ohne.kind !== 'method' && ohne.markov.routes ? { ergebnis: ohne, ohneForgemarks: true } : { ergebnis, ohneForgemarks: false };
}
