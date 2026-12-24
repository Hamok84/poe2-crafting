// Item lesen, Ziel führen, Rechenauftrag bauen. Ohne React, damit der Prüfer
// dieselben Funktionen in Node aufrufen kann wie die Seite im Browser.
import { readPastedItem, NO_CHOICES, type PasteReading } from '../kern/src/lib/pasteItem.ts';
import { listMods, listPerfectEssences, listDesecrated, modFamilies, type Engine } from '../kern/src/lib/engine.ts';
import { toEngineMod } from '../kern/src/lib/engineMap.ts';
import { gearSearch, slotsOfTargets, type GearTrade } from '../kern/src/lib/gearTrade.ts';
import { tradeUrl } from '../kern/src/lib/tradeLink.ts';
import type { EngineMod, ExistingItem, TargetInput } from '../kern/src/lib/engineTypes.ts';
import type { SolveRequest } from '../kern/src/lib/solve.ts';

export type Seite = 'prefix' | 'suffix';

export interface ItemMod {
  readonly modId: string;
  readonly zeile: string;
  readonly seite: Seite;
  readonly tier: number;
  readonly fest: boolean;
  readonly desecrated: boolean;
}

export interface GelesenesItem {
  readonly baseId: string;
  readonly name: string;
  readonly basis: string;
  readonly level: number;
  readonly seltenheit: 'normal' | 'magic' | 'rare';
  readonly mods: readonly ItemMod[];
  readonly hinweise: readonly string[];
}

export interface Ziel { readonly modId: string; readonly tier: number }

export type Lesung = { readonly ok: true; readonly item: GelesenesItem } | { readonly ok: false; readonly fehler: string };

const SPERREN: readonly (readonly [RegExp, string])[] = [
  [/^Unique/, 'Ein Unique lässt sich nicht craften.'],
  [/Corrupted/, 'Das Item ist corrupted. Daran lässt sich nichts mehr ändern.'],
  [/Mirrored/, 'Das Item ist gespiegelt. Daran lässt sich nichts mehr ändern.'],
  [/Sanctified/, 'Das Item ist sanctified. Daran lässt sich nichts mehr ändern.'],
  [/Unmodifiable/, 'Das Item ist als nicht veränderbar markiert.'],
  [/Unidentified/, 'Das Item ist nicht identifiziert. Erst identifizieren, dann noch einmal kopieren.'],
  [/Tablet/, 'Tablets kann dieses Werkzeug noch nicht, nur Ausrüstung.'],
  [/not a base/, 'Diese Basis kennt der Rechner nicht. Juwelen, Charms und Flasks gehen nicht.'],
  [/could be/, 'Die Basis ist nicht eindeutig. Kopier das Item mit Strg+Alt+C.'],
];

export function liesItem(eng: Engine, text: string): Lesung {
  if (/^\s*Gegenstandsklasse:/.test(text)) {
    return { ok: false, fehler: 'Das Item ist auf Deutsch kopiert. Stell das Spiel auf Englisch, dann klappt es.' };
  }
  let r: PasteReading | null = readPastedItem(eng.data, text.trim());
  if (!r) return { ok: false, fehler: 'Das ist kein Item. Fahr im Spiel über das Item und drück Strg+Alt+C.' };
  const weiss = /^Rarity: Normal\s*$/m.test(text);
  for (const p of r.problems) {
    if (weiss && /white item/.test(p)) continue;
    return { ok: false, fehler: SPERREN.find(([m]) => m.test(p))?.[1] ?? p };
  }
  if (!r.baseId) return { ok: false, fehler: 'Diese Basis kennt der Rechner nicht.' };

  // Was der Text offen lässt, wird vorsichtig entschieden: erster passender Mod, niedrigste passende Stufe.
  const hinweise: string[] = [];
  const modWahl = new Map<string, string>();
  for (const z of r.rows) if (z.modId === undefined && z.modIds[0]) modWahl.set(z.key, z.modIds[0]);
  if (modWahl.size) r = readPastedItem(eng.data, text.trim(), { ...NO_CHOICES, modId: modWahl })!;
  const mods: ItemMod[] = [];
  let geschaetzt = modWahl.size > 0;
  for (const z of r.rows) {
    const tier = z.tierDisplay ?? z.tiers.at(-1)?.display;
    if (z.modId === undefined || z.side === undefined || tier === undefined) { hinweise.push(`Nicht erkannt: ${z.lines.join(', ')}`); continue; }
    if (z.tierDisplay === undefined) geschaetzt = true;
    mods.push({ modId: z.modId, zeile: z.lines.join(' / '), seite: z.side, tier, fest: z.fractured, desecrated: z.desecrated });
  }
  for (const u of r.unresolved) hinweise.push(`Nicht erkannt: ${u}`);
  if (geschaetzt) hinweise.push('Eine Stufe ist geschätzt. Mit Strg+Alt+C kopiert ist sie genau.');

  const namen = text.split('\n').map((z) => z.trim());
  const ab = namen.findIndex((z) => z.startsWith('Rarity:'));
  return {
    ok: true,
    item: {
      baseId: r.baseId!, name: namen[ab + 1] ?? r.baseName, basis: r.baseName, level: r.level ?? 1,
      seltenheit: weiss ? 'normal' : r.rarity ?? 'rare', mods, hinweise,
    },
  };
}

export const zieleAus = (item: GelesenesItem): Ziel[] => item.mods.map((m) => ({ modId: m.modId, tier: m.tier }));

export const erfuellt = (item: GelesenesItem, z: Ziel): boolean =>
  item.mods.some((m) => m.modId === z.modId && m.tier <= z.tier);

export function modVon(eng: Engine, item: GelesenesItem, modId: string): EngineMod | null {
  const besonders = [...listPerfectEssences(eng.data, item.baseId), ...listDesecrated(eng.data, item.baseId)].find((m) => m.id === modId);
  if (besonders) return besonders;
  const pools = listMods(eng.data, item.baseId);
  const normal = [...pools.prefixes, ...pools.suffixes].find((m) => m.id === modId);
  if (normal) return normal;
  const seite = item.mods.find((m) => m.modId === modId)?.seite;
  return seite ? toEngineMod(eng.data, modId, seite) : null;
}

/** Die Mods, die auf dieser Seite noch zum Ziel passen: Stufe erreichbar, keine doppelte Familie. */
export function waehlbar(eng: Engine, item: GelesenesItem, ziele: readonly Ziel[], seite: Seite): EngineMod[] {
  const pools = listMods(eng.data, item.baseId);
  const alle = [
    ...(seite === 'prefix' ? pools.prefixes : pools.suffixes),
    ...[...listPerfectEssences(eng.data, item.baseId), ...listDesecrated(eng.data, item.baseId)].filter((m) => m.type === seite),
  ];
  const belegt = new Set(ziele.flatMap((z) => modFamilies(modVon(eng, item, z.modId) ?? undefined)));
  return alle.filter((m) => !(m.source === 'essence' && item.seltenheit === 'rare')
    && !ziele.some((z) => z.modId === m.id)
    && !modFamilies(m).some((f) => belegt.has(f))
    && m.tiers.some((t) => t.ilvl <= item.level));
}

/** Voreinstellung: Stufe 3, oder die beste, die das Item-Level hergibt. */
export function startStufe(mod: EngineMod, level: number): number {
  const beste = mod.tiers.find((t) => t.ilvl <= level)?.display ?? mod.tiers.length;
  return Math.min(mod.tiers.length, Math.max(3, beste));
}

/** Weniger verlangen: alles Fehlende, dazu nur die zwei besten Mods, die schon da sind. Null, wenn das nichts spart. */
export function wenigerZiele(item: GelesenesItem, ziele: readonly Ziel[]): Ziel[] | null {
  const da = ziele.filter((z) => erfuellt(item, z));
  const fest = (z: Ziel): number => (item.mods.find((m) => m.modId === z.modId)?.fest ? 0 : 1);
  const beste = [...da].sort((a, b) => fest(a) - fest(b) || a.tier - b.tier).slice(0, 2);
  return da.length > 2 && da.length < ziele.length ? ziele.filter((z) => !da.includes(z) || beste.includes(z)) : null;
}

/** Zwei Stufen unter dem, was für dieses Item-Level üblich ist: da lohnt Anheben. */
export const schwach = (mod: EngineMod, m: ItemMod, level: number): boolean => !m.fest && m.tier >= startStufe(mod, level) + 2;

export function alsItem(item: GelesenesItem): ExistingItem {
  const seite = (s: Seite) => item.mods.filter((m) => m.seite === s).map((m) => ({
    modId: m.modId, tierDisplay: m.tier, ...(m.fest ? { fractured: true } : {}), ...(m.desecrated ? { desecrated: true } : {}),
  }));
  return { baseId: item.baseId, level: item.level, rarity: item.seltenheit, prefixes: seite('prefix'), suffixes: seite('suffix') };
}

export const alsZiele = (ziele: readonly Ziel[]): TargetInput[] => ziele.map((z) => ({ modId: z.modId, tierDisplay: z.tier }));

export const STUFEN = {
  kurz: { maxMillis: 2_000, withBonesMillis: 2_000, maxNodes: 100, maxSweeps: 25_000, solver: 'policy' },
  normal: { maxMillis: 15_000, withBonesMillis: 30_000, maxNodes: 200, maxSweeps: 100_000, solver: 'policy' },
  lang: { maxMillis: 300_000, withBonesMillis: 300_000, maxNodes: 4_000, maxSweeps: 20_000_000, solver: 'policy' },
} as const;
export type Stufe = keyof typeof STUFEN;

/** Namen der Perfect Essences und Alloys, die zu den Wünschen gehören. */
export const essenzenZu = (eng: Engine, item: GelesenesItem, ziele: readonly Ziel[]): string[] =>
  ziele.map((z) => modVon(eng, item, z.modId)).filter((m) => m?.source === 'perfect' || m?.source === 'alloy').map((m) => m!.tiers[0]!.name);

/** Plätze ohne Wunsch, je Seite. */
export function freiePlaetze(eng: Engine, item: GelesenesItem, ziele: readonly Ziel[]): { prefixes: number; suffixes: number } {
  const je = (s: Seite): number => ziele.filter((z) => modVon(eng, item, z.modId)?.type === s).length;
  return { prefixes: Math.max(0, 3 - je('prefix')), suffixes: Math.max(0, 3 - je('suffix')) };
}

/** Was am Ende frei bleibt: nichts Bestimmtes (falsch), beide Seiten (wahr) oder nur eine davon. */
export type Genau = boolean | Seite;
export const alsGenau = (x: unknown): Genau => (x === true || x === 'prefix' || x === 'suffix' ? x : false);

/** Mods, die bei „genau mein Item“ noch herunter müssen. Ein fester Mod geht nie ab. */
export const zuViel = (item: GelesenesItem, ziele: readonly Ziel[], genau: Genau = true): number =>
  item.mods.filter((m) => genau !== false && (genau === true || m.seite === genau) && !m.fest && !ziele.some((z) => z.modId === m.modId)).length;

/** Sitzt ein Mod unveränderbar fest? So ein Item entsteht nie aus dem Plan ab Weiß. */
export const hatFesten = (item: GelesenesItem): boolean => item.mods.some((m) => m.fest);

/**
 * `genau`: Am Ende steht nichts drauf, was niemand gewünscht hat. Sonst darf auf freien Plätzen stehen, was will.
 * `ersatz`: Was dasselbe Item noch einmal kostet. Ohne Angabe ist es das einzige und wird nie aufgegeben.
 */
export function auftrag(eng: Engine, item: GelesenesItem, ziele: readonly Ziel[], basisPreis: number, stufe: Stufe, genau: Genau = false, ersatz?: number): SolveRequest {
  const fest = (s: Seite): number => item.mods.filter((m) => m.fest && m.seite === s && !ziele.some((z) => z.modId === m.modId)).length;
  const frei = freiePlaetze(eng, item, ziele);
  const spare = {
    prefixes: genau === true || genau === 'prefix' ? fest('prefix') : frei.prefixes,
    suffixes: genau === true || genau === 'suffix' ? fest('suffix') : frei.suffixes,
  };
  const gemeinsam = { targets: alsZiele(ziele), spare, effort: STUFEN[stufe] };
  return item.seltenheit === 'normal'
    ? { kind: 'lab', from: { baseId: item.baseId, level: item.level }, baseCost: basisPreis, ...gemeinsam }
    : { kind: 'item', item: alsItem(item), ...(ersatz === undefined ? {} : { another: ersatz }), ...gemeinsam };
}

/** Handelssuche nach dem fertigen Item: die Gegenprobe, ob Kaufen billiger ist. */
export function handelsLink(eng: Engine, handel: GearTrade, item: GelesenesItem, ziele: readonly Ziel[], liga: string): { url: string; ungenau: boolean } {
  const { search, loose } = gearSearch(handel, eng.data, item.baseId, slotsOfTargets(alsZiele(ziele)));
  return { url: tradeUrl({ league: liga, rarity: 'nonunique', ...search }), ungenau: loose };
}
