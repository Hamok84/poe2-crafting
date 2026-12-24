// Flux am Ende: Will man genau eine der drei Resistenzen Fire, Cold oder Lightning, darf unterwegs jede der drei
// kommen, und zum Schluss macht ein Flux die gewünschte daraus. Der Kern rechnet das als Wunsch mit drei Möglichkeiten.
import { listMods, type Engine } from '../kern/src/lib/engine.ts';
import type { SolveRequest } from '../kern/src/lib/solve.ts';
import { auftrag, erfuellt, type GelesenesItem, type Genau, type Stufe, type Ziel } from './logik.ts';

const ART = /^\+?\(?#%?\)?%? to (Fire|Cold|Lightning) Resistance$/;
const FLUX: Record<string, string> = { Fire: 'Blazing Flux', Cold: 'Chilling Flux', Lightning: 'Crackling Flux' };

export interface Flux { readonly name: string; readonly ziel: Ziel; readonly andere: readonly string[]; readonly preis: number; readonly art: string; /** Alles andere sitzt schon, es fehlt nur noch der Flux. */ readonly nurNoch: boolean }

export function fluxFuer(eng: Engine, item: GelesenesItem, ziele: readonly Ziel[]): Flux | undefined {
  const res = listMods(eng.data, item.baseId).suffixes.filter((m) => m.source === 'normal' && ART.test(m.text));
  const art = (id: string): string | undefined => ART.exec(res.find((m) => m.id === id)?.text ?? '')?.[1];
  const treffer = ziele.filter((z) => art(z.modId));
  const ziel = treffer[0];
  // Bei zwei Wünschen träfe der Flux zufällig auch die Resistenz, die bleiben soll. Eine andere, die schon drauf ist, darf er umwandeln.
  if (!ziel || treffer.length !== 1 || res.length !== 3) return undefined;
  const drauf = item.mods.filter((m) => art(m.modId));
  if (drauf.length > 1 || drauf.some((m) => m.modId === ziel.modId || m.fest)) return undefined;
  // „Equivalent“ heißt nur dann dieselbe Stufe, wenn die drei Tabellen gleich sind.
  const tabelle = (i: number): string => JSON.stringify(res[i]!.tiers.map((t) => [t.display, t.range]));
  if (tabelle(0) !== tabelle(1) || tabelle(1) !== tabelle(2)) return undefined;
  const meine = art(ziel.modId)!;
  const preis = eng.prices.currency[`flux:${meine.toLowerCase()}`];
  if (preis === undefined) return undefined;
  return { name: FLUX[meine]!, ziel, andere: res.filter((m) => m.id !== ziel.modId).map((m) => m.id), preis, art: meine,
    nurNoch: drauf[0] !== undefined && drauf[0].tier <= ziel.tier && ziele.every((z) => z === ziel || erfuellt(item, z)) };
}

/** Derselbe Auftrag, nur darf an der Stelle der Resistenz jede der drei stehen. */
export function fluxAuftrag(eng: Engine, item: GelesenesItem, ziele: readonly Ziel[], flux: Flux, basisPreis: number, stufe: Stufe, genau: Genau, ersatz?: number): SolveRequest {
  const a = auftrag(eng, item, ziele, basisPreis, stufe, genau, ersatz);
  const targets = ziele.flatMap((z, slot) => (z === flux.ziel ? [z.modId, ...flux.andere] : [z.modId]).map((modId) => ({ modId, tierDisplay: z.tier, slot })));
  return { ...a, targets } as SolveRequest;
}
