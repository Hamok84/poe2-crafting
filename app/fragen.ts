// Der Fragebogen ohne React: Item-Arten, Varianten, Basen und Mods nach Themen.
// Welche Mods auf eine Basis passen, steht in den Spieldaten je Variante, hier wird nichts geraten.
import type { Engine } from '../kern/src/lib/engine.ts';
import { listDesecrated, listMods, listPerfectEssences, modFamilies } from '../kern/src/lib/engine.ts';
import type { EngineMod } from '../kern/src/lib/engineTypes.ts';
import type { Seite, Ziel } from './logik.ts';
import { basen, passt, type Basis } from './suche.ts';
import werte from './grundwerte.json';

export interface Art { readonly name: string; readonly gruppe: string; readonly englisch: string; readonly kategorien: readonly string[] }
const art = (gruppe: string, name: string, englisch: string, ...kategorien: string[]): Art => ({ name, gruppe, englisch, kategorien });

export const ARTEN: readonly Art[] = [
  art('Rüstung', 'Helm', 'Helmet', 'Helmets'), art('Rüstung', 'Brust', 'Body Armour', 'Body_Armours'),
  art('Rüstung', 'Handschuhe', 'Gloves', 'Gloves'), art('Rüstung', 'Stiefel', 'Boots', 'Boots'),
  art('Schmuck', 'Ring', 'Ring', 'Rings'), art('Schmuck', 'Amulett', 'Amulet', 'Amulets'), art('Schmuck', 'Gürtel', 'Belt', 'Belts'),
  art('Waffen', 'Bogen', 'Bow', 'Bows'), art('Waffen', 'Armbrust', 'Crossbow', 'Crossbows'), art('Waffen', 'Kampfstab', 'Quarterstaff', 'Quarterstaves'),
  art('Waffen', 'Speer', 'Spear', 'Spears'), art('Waffen', 'Dolch', 'Dagger', 'Daggers'),
  art('Waffen', 'Einhandschwert', 'One Hand Sword', 'OneHand_Swords'), art('Waffen', 'Zweihandschwert', 'Two Hand Sword', 'TwoHand_Swords'),
  art('Waffen', 'Einhandkeule', 'One Hand Mace', 'OneHand_Maces'), art('Waffen', 'Zweihandkeule', 'Two Hand Mace', 'TwoHand_Maces'),
  art('Waffen', 'Zauberstab', 'Wand', 'Wands'), art('Waffen', 'Stab', 'Staff', 'Staves'), art('Waffen', 'Zepter', 'Sceptre', 'Sceptres'),
  art('Nebenhand', 'Schild', 'Shield', 'Tower_Shields', 'Targes', 'Crest_Shields'), art('Nebenhand', 'Rundschild', 'Buckler', 'Bucklers'),
  art('Nebenhand', 'Fokus', 'Focus', 'Foci'), art('Nebenhand', 'Köcher', 'Quiver', 'Quivers'),
];

export interface Variante { readonly id: string; readonly name: string; readonly dazu: string }
const VARIANTEN: readonly (readonly [RegExp, string, string])[] = [
  [/_str_dex$|^Targes$/, 'Armour und Evasion', 'braucht Stärke und Geschick'],
  [/_str_int$|^Crest_Shields$/, 'Armour und Energy Shield', 'braucht Stärke und Intelligenz'],
  [/_dex_int$/, 'Evasion und Energy Shield', 'braucht Geschick und Intelligenz'],
  [/_str$|^Tower_Shields$/, 'Armour', 'braucht Stärke'], [/_dex$/, 'Evasion', 'braucht Geschick'], [/_int$/, 'Energy Shield', 'braucht Intelligenz'],
  [/_fire$/, 'Feuer', 'nur Zauberschaden mit Feuer'], [/_cold$/, 'Kälte', 'nur Zauberschaden mit Kälte'], [/_lightning$/, 'Blitz', 'nur Zauberschaden mit Blitz'],
  [/_physical$/, 'Physisch', 'nur physischer Zauberschaden'], [/_chaos$/, 'Chaos', 'nur Zauberschaden mit Chaos'],
  [/^(Wands|Staves)$/, 'Alle Schadensarten', 'die gewöhnlichen Basen'],
];
/** Reine Werte zuerst, dann die gemischten. */
const REIHE = ['Armour', 'Evasion', 'Energy Shield', 'Armour und Evasion', 'Armour und Energy Shield', 'Evasion und Energy Shield', 'Alle Schadensarten'];
const rang = (n: string): number => (REIHE.indexOf(n) + REIHE.length + 1) % (REIHE.length + 1) + (REIHE.includes(n) ? 0 : 99);

/** Die Varianten einer Item-Art. Eine einzige heißt: diese Frage entfällt. */
export function varianten(eng: Engine, a: Art): Variante[] {
  return [...eng.data.bases.values()].filter((b) => a.kategorien.includes(b.category)).map((b) => {
    const v = VARIANTEN.find(([m]) => m.test(b.id));
    return { id: b.id, name: v?.[1] ?? a.name, dazu: v?.[2] ?? '' };
  }).sort((x, y) => rang(x.name) - rang(y.name));
}

export interface BasisMitWert extends Basis { readonly stufe: number | null; readonly text: string }
const WERTE = werte as Record<string, { stufe: number; wert: number; text: string }>;

/** Die Basen einer Variante, beste Grundwerte zuerst. Ohne bekannte Werte ans Ende. */
export function basenZu(eng: Engine, baseId: string): BasisMitWert[] {
  const namen = new Set(eng.data.bases.get(baseId)?.bases ?? []);
  return basen(eng).filter((b) => namen.has(b.name))
    .map((b) => ({ ...b, stufe: WERTE[b.name]?.stufe ?? null, text: WERTE[b.name]?.text ?? 'Grundwerte unbekannt' }))
    .sort((a, b) => (WERTE[b.name]?.wert ?? -1) - (WERTE[a.name]?.wert ?? -1) || (b.stufe ?? -1) - (a.stufe ?? -1) || a.name.localeCompare(b.name));
}

export const THEMEN: readonly (readonly [string, RegExp])[] = [
  ['Resistenzen', /resistance/i],
  ['Leben, Mana, Spirit', /\b(life|mana|spirit)\b/i],
  ['Verteidigung', /armour|evasion|energy shield|deflection|block|ward|stun threshold|ailment threshold/i],
  ['Attribute', /strength|dexterity|intelligence|attribute/i],
  ['Schaden', /damage|penetrat/i],
  ['Kritisch', /critical/i],
  ['Tempo', /speed/i],
  ['Skill-Stufen', /level of/i],
];
export const SONSTIGES = 'Sonstiges';
export const themaPasst = (thema: string, text: string): boolean =>
  thema === '' || (thema === SONSTIGES ? !THEMEN.some(([, m]) => m.test(text)) : THEMEN.find(([n]) => n === thema)?.[1].test(text) ?? false);

const HERKUNFT: Record<string, number> = { normal: 0, essence: 1, perfect: 2, alloy: 3, desecrated: 4 };

/** Wirklich alle Mods, die auf diese Basis passen, gewöhnliche zuerst. */
export function alleMods(eng: Engine, baseId: string): EngineMod[] {
  const p = listMods(eng.data, baseId);
  return [...p.prefixes, ...p.suffixes, ...listPerfectEssences(eng.data, baseId), ...listDesecrated(eng.data, baseId)]
    .sort((a, b) => (HERKUNFT[a.source] ?? 9) - (HERKUNFT[b.source] ?? 9) || a.type.localeCompare(b.type) || a.text.localeCompare(b.text));
}

/** Warum ein Mod gerade nicht mehr dazu passt. Null heißt: wählbar. */
export function hindernis(mods: readonly EngineMod[], ziele: readonly Ziel[], m: EngineMod, level: number): string | null {
  const drin = ziele.flatMap((z) => mods.find((x) => x.id === z.modId) ?? []);
  if (!m.tiers.some((t) => t.ilvl <= level)) return `erst ab Item-Level ${Math.min(...m.tiers.map((t) => t.ilvl))}`;
  if (drin.some((x) => modFamilies(x).some((f) => modFamilies(m).includes(f)))) return 'schließt sich mit einem gewählten Mod aus';
  if (drin.filter((x) => x.type === m.type).length >= 3) return `alle drei ${m.type === 'prefix' ? 'Präfixe' : 'Suffixe'} sind vergeben`;
  return null;
}

export const anzahl = (mods: readonly EngineMod[], ziele: readonly Ziel[], seite: Seite): number =>
  ziele.filter((z) => mods.find((m) => m.id === z.modId)?.type === seite).length;

/** Mods, die es im Spiel gibt, aber nicht auf dieser Basis, mit den Item-Arten, auf denen sie vorkommen. */
export function anderswo(eng: Engine, baseId: string, suche: string): { text: string; arten: string[] }[] {
  if (suche.trim().length < 3) return [];
  const hier = new Set(alleMods(eng, baseId).map((m) => m.text));
  const wo = new Map<string, Set<string>>();
  for (const b of eng.data.bases.values()) {
    const a = ARTEN.find((x) => x.kategorien.includes(b.category));
    if (!a) continue;
    for (const p of [b.pools.normal, b.pools.essence, b.pools.desecrated]) for (const id of [...p.prefixes, ...p.suffixes]) {
      const text = eng.data.mods.get(id)?.text;
      if (!text || hier.has(text) || !passt(suche, text)) continue;
      wo.set(text, (wo.get(text) ?? new Set()).add(a.name));
    }
  }
  return [...wo].map(([text, arten]) => ({ text, arten: [...arten] })).sort((a, b) => a.text.localeCompare(b.text));
}
