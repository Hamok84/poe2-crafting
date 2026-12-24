// Der Knopf „Im Handel suchen“ an jedem Vorschlag: Gesucht wird das bessere Item, wie der Vorschlag es beschreibt.
// Die Seite fragt den Handel nie selbst, sie baut nur die Adresse. Ohne React, damit der Prüfer dieselbe Funktion aufruft.
import type { Engine } from '../kern/src/lib/engine.ts';
import { gearSearch, slotsOfTargets, TRADE_CATEGORY, type GearTrade } from '../kern/src/lib/gearTrade.ts';
import { tradeUrl, type TradeSearch } from '../kern/src/lib/tradeLink.ts';
import type { Teil } from './charakter.ts';
import { alsZiele, liesItem, modVon, startStufe, type Ziel } from './logik.ts';
import type { Idee, Messwert } from './schaden.ts';

const mitte = (bereich: string): number => {
  const [a = NaN, b = a] = bereich.split('-').map(Number);
  return (a + b) / 2;
};

/** Schaden je Sekunde, den die Waffe selbst anzeigt. Ohne Grundwerte aus dem Spiel ist er unbekannt. */
export function waffenDps(werte: Teil['werte']): number | null {
  const tempo = Number(werte?.find(([n]) => n === 'Attacks per Second')?.[1]);
  const treffer = (werte ?? []).filter(([n]) => / Damage$/.test(n)).flatMap(([, w]) => w.split(', ').map(mitte)).reduce((a, b) => a + b, 0);
  return tempo > 0 && treffer > 0 ? Math.floor(treffer * tempo) : null;
}

const ABWEHR = { Armour: 'ar', 'Evasion Rating': 'ev', 'Energy Shield': 'es' } as const;
/** Der größte Grundwert einer Rüstung und wie ihn die Handelsseite nennt. */
function abwehr(werte: Teil['werte']): readonly [string, number] | null {
  const alle = (werte ?? []).flatMap(([n, w]) => (n in ABWEHR && Number(w) > 0 ? [[ABWEHR[n as keyof typeof ABWEHR], Number(w)] as const] : []));
  return alle.sort((a, b) => b[1] - a[1])[0] ?? null;
}

/** Die Filter für Stufe und Grundwert kennt der Kern nicht, die Handelsseite schon. */
function adresse(suche: Omit<TradeSearch, 'league' | 'rarity'>, liga: string, level: number, wert: readonly [string, number] | null): string {
  const url = new URL(tradeUrl({ league: liga, rarity: 'nonunique', ...suche }));
  const q = JSON.parse(url.searchParams.get('q')!) as { query: { filters: Record<string, { filters: Record<string, unknown> }> } };
  q.query.filters.req_filters = { filters: { lvl: { max: level } } };
  if (wert) q.query.filters.equipment_filters = { filters: { [wert[0]]: { min: wert[1] } } };
  return `${url.origin}${url.pathname}?q=${encodeURIComponent(JSON.stringify(q))}`;
}

/** Findet der Rechner keinen Craft für eine Waffe, bleibt der Handel: dieselbe Art mit mehr Schaden je Sekunde. */
export function waffenLink(eng: Engine, teil: Teil | undefined, level: number, liga: string): string | null {
  const dps = waffenDps(teil?.werte);
  const l = teil && liesItem(eng, teil.text);
  const category = l && l.ok ? TRADE_CATEGORY[eng.data.bases.get(l.item.baseId)?.category ?? ''] : undefined;
  return dps !== null && category ? adresse({ category, stats: [] }, liga, level, ['dps', dps + 1]) : null;
}

/** Diese Mods stecken bei einer Waffe schon in ihrem Schaden je Sekunde. */
const IM_DPS = /increased Physical Damage$|^Adds .* Damage$|increased Attack Speed$/;

/**
 * Verlangt werden die neuen Mods, die starken alten, höchstens die Stufe des Charakters und bei Waffen mindestens der
 * Schaden von jetzt (beim Überleben: der Rüstungswert von jetzt). Schwache alte Mods fallen weg, mit ihnen fände sich nichts.
 */
export function besserLink(eng: Engine, handel: GearTrade, s: Idee, teil: Teil | undefined, level: number, liga: string, messwert: Messwert): { url: string; ungenau: boolean } | null {
  const dps = waffenDps(teil?.werte);
  const behalten = s.neu ? [] : s.item.mods.filter((m) => {
    const mod = modVon(eng, s.item, m.modId);
    return m !== s.statt && mod && m.tier < startStufe(mod, s.item.level) + 2 && !(dps !== null && IM_DPS.test(mod.text));
  });
  const ziele: Ziel[] = [...behalten.map((m) => ({ modId: m.modId, tier: m.tier })), ...s.mods.map((m) => ({ modId: m.mod.id, tier: m.tier }))];
  const { search, loose } = gearSearch(handel, eng.data, s.item.baseId, slotsOfTargets(alsZiele(ziele)));
  if (!search.category || (search.stats.length === 0 && dps === null)) return null;
  const wert = dps !== null ? ['dps', dps] as const : messwert === 'ehp' ? abwehr(teil?.werte) : null;
  return { url: adresse(search, liga, level, wert), ungenau: loose };
}
