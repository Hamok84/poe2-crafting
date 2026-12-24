// Welcher Katalysator welche Mods auf Ringen und Amuletten verstärkt. Zuordnung nach den Item-Texten
// („Adds quality that enhances … modifiers on a ring or amulet“), poe2db.tw/us/Catalysts, abgerufen am 23.12.2026.
import type { Engine } from '../kern/src/lib/engine.ts';
import type { GelesenesItem, Ziel } from './logik.ts';

export const SORTEN: readonly (readonly [string, string])[] = [
  ['life', 'Flesh Catalyst'], ['mana', 'Neural Catalyst'], ['defences', 'Carapace Catalyst'], ['physical', "Uul-Netol's Catalyst"],
  ['fire', "Xoph's Catalyst"], ['cold', "Tul's Catalyst"], ['lightning', "Esh's Catalyst"], ['chaos', "Chayula's Catalyst"],
  ['attack', 'Reaver Catalyst'], ['caster', 'Sibilant Catalyst'], ['speed', 'Skittering Catalyst'], ['attribute', 'Adaptive Catalyst'], ['minion', 'Necrotic Catalyst'],
];

export interface Katalysator { readonly name: string; readonly mods: readonly string[] }

/**
 * Die passenden Sorten, die mit den meisten Treffern zuerst. Mods aus Essences und Desecration tragen in den
 * Spieldaten keine Merkmale. Bei gewöhnlichen Essences hilft der gleichnamige Mod, bei den übrigen bleibt die Zuordnung offen.
 */
export function katalysatoren(eng: Engine, item: GelesenesItem, ziele: readonly Ziel[]): Katalysator[] {
  if (!/^(Rings|Amulets)$/.test(item.baseId)) return [];
  const merkmale = (id: string): readonly string[] => {
    const eigene = eng.data.mods.get(id)?.tags ?? [];
    return eigene.length ? eigene : eng.data.mods.get(id.replace('/Essence_', '/'))?.tags ?? [];
  };
  return SORTEN.map(([merkmal, name]) => ({ name, mods: ziele.filter((z) => merkmale(z.modId).includes(merkmal)).map((z) => z.modId) }))
    .filter((k) => k.mods.length > 0)
    .sort((a, b) => b.mods.length - a.mods.length);
}
