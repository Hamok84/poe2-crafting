// Womit anfangen: weiße Basis, eine Basis mit fertigen Wunsch-Mods oder das fertige Item.
// Ohne React, damit der Prüfer dieselben Funktionen aufruft wie die Seite.
import type { Engine } from '../kern/src/lib/engine.ts';
import type { EngineHolding } from '../kern/src/lib/engineTypes.ts';
import { gearSearch, slotsOfTargets, type GearTrade } from '../kern/src/lib/gearTrade.ts';
import { tradeUrl } from '../kern/src/lib/tradeLink.ts';
import { alsZiele, modVon, type GelesenesItem, type Ziel } from './logik.ts';

export interface Start {
  /** Bleibt über neue Rechnungen gleich, daran hängt der eingetragene Preis. */
  readonly id: string;
  /** Der Zustand im fertigen Plan, von dem aus es weitergeht. */
  readonly ort: string;
  readonly seltenheit: 'magic' | 'rare';
  readonly ziele: readonly Ziel[];
  /** Was es ab hier im Schnitt noch kostet. */
  readonly rest: number;
  /** Mehr darf die Basis nicht kosten, sonst ist Weiß billiger. */
  readonly wert: number;
}

/**
 * Die gekauften Basen, die sich gegenüber Weiß lohnen können. `abWeiss` ist der ganze Craft samt weißer Basis.
 * Seltene erst ab drei Wünschen: Die Rechnung setzt voraus, dass sonst nichts drauf ist, und eine
 * seltene Basis mit nur zwei Mods gibt es im Handel praktisch nicht.
 */
export function starts(holdings: readonly EngineHolding[] | undefined, ziele: readonly Ziel[], abWeiss: number): Start[] {
  const alle = (holdings ?? []).flatMap((h): Start[] => {
    const drauf = h.positions.map((ids) => ziele.find((z) => ids.includes(z.modId)));
    // Dieselben Mods per Essence stehen im Kern als eigene Zeile. Gewünscht ist nur, was der Nutzer gewählt hat.
    if (drauf.length === 0 || drauf.length >= ziele.length || drauf.some((z) => !z)) return [];
    if (h.rarity === 'rare' && drauf.length < 3) return [];
    const wert = abWeiss - h.cost;
    if (!(wert >= Math.max(1, abWeiss * 0.01))) return [];
    const z = drauf as Ziel[];
    return [{ id: `${h.rarity}:${z.map((x) => `${x.modId}@${x.tier}`).sort().join('+')}`, ort: h.key, seltenheit: h.rarity, ziele: z, rest: h.cost, wert }];
  }).sort((a, b) => a.rest - b.rest);
  return [...alle.filter((s) => s.seltenheit === 'magic').slice(0, 4), ...alle.filter((s) => s.seltenheit === 'rare').slice(0, 3)];
}

export interface Weg { readonly art: 'weiss' | 'fertig' | 'start'; readonly gesamt: number; readonly start?: Start }

/** Alle Wege, deren Preis bekannt ist, der billigste zuerst. */
export function wege(abWeiss: number, liste: readonly Start[], preisVon: (id: string) => number | undefined, fertig: number | undefined): Weg[] {
  return [
    { art: 'weiss' as const, gesamt: abWeiss },
    ...(fertig === undefined ? [] : [{ art: 'fertig' as const, gesamt: fertig }]),
    ...liste.flatMap((start) => { const p = preisVon(start.id); return p === undefined ? [] : [{ art: 'start' as const, gesamt: p + start.rest, start }]; }),
  ].sort((a, b) => a.gesamt - b.gesamt);
}

/** So hoch muss das Item-Level der gekauften Basis sein, damit die fehlenden Mods noch kommen können. */
export function noetigesLevel(eng: Engine, item: GelesenesItem, ziele: readonly Ziel[], start: Start): number {
  const fehlt = ziele.filter((z) => !start.ziele.some((s) => s.modId === z.modId));
  return Math.max(1, ...fehlt.map((z) => modVon(eng, item, z.modId)?.tiers.find((t) => t.display === z.tier)?.ilvl ?? 1));
}

/** Welche besonderen Mods auf der gekauften Basis sitzen dürfen. */
export interface Arten { readonly desecrated: boolean; readonly fractured: boolean }
export const ARTEN: Arten = { desecrated: false, fractured: true };

/** Handelssuche nach genau dieser Basis mit diesen Mods. */
export function startLink(eng: Engine, handel: GearTrade, item: GelesenesItem, ziele: readonly Ziel[], start: Start, liga: string, arten: Arten = ARTEN): { url: string; ungenau: boolean } {
  const { search, loose } = gearSearch(handel, eng.data, item.baseId, slotsOfTargets(alsZiele(start.ziele)));
  // Ein Item trägt höchstens einen Desecrated-Mod. Säße einer der Wünsche als solcher drauf, wäre der Platz
  // vergeben, mit dem der Plan noch rechnet. Deshalb fehlen sie, bis jemand sie einschaltet oder sich einen wünscht.
  const stats = start.ziele.flatMap((z) => {
    const einzeln = gearSearch(handel, eng.data, item.baseId, slotsOfTargets(alsZiele([z]))).search.stats;
    const dunkel = arten.desecrated || modVon(eng, item, z.modId)?.source === 'desecrated';
    return einzeln.map((s) => ({ ...s, ids: s.ids.filter((id) => (dunkel || !id.startsWith('desecrated.')) && (arten.fractured || !id.startsWith('fractured.'))) }));
  });
  const url = new URL(tradeUrl({ league: liga, rarity: start.seltenheit, ...search, stats, baseName: item.basis }));
  // Den Filter fürs Item-Level kennt der Kern nicht, die Handelsseite schon.
  const q = JSON.parse(url.searchParams.get('q')!) as { query: { filters: { type_filters: { filters: Record<string, unknown> }; misc_filters?: unknown } } };
  q.query.filters.type_filters.filters.ilvl = { min: noetigesLevel(eng, item, ziele, start) };
  if (!arten.fractured) q.query.filters.misc_filters = { filters: { fractured_item: { option: 'false' } } };
  return { url: `${url.origin}${url.pathname}?q=${encodeURIComponent(JSON.stringify(q))}`, ungenau: loose };
}
