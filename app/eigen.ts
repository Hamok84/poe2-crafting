// Ein Item von Hand beschreiben: „Life und Strength sind schon drauf“. Heraus kommt derselbe Text,
// den das Spiel beim Kopieren liefert, damit Speichern, Teilen und Rechnen den gewohnten Weg gehen.
import type { Engine } from '../kern/src/lib/engine.ts';
import { modVon, type GelesenesItem, type Ziel } from './logik.ts';

const EIGEN = 'Eigenes Item';

/** Von Hand beschrieben? Ein blaues Item aus dem Spiel trägt immer ein Affix im Namen, hier steht nur die Basis. */
export const vonHand = (item: GelesenesItem): boolean =>
  item.seltenheit === 'normal' || (item.seltenheit === 'magic' ? item.name === item.basis : item.name === EIGEN);

const ART: Partial<Record<string, string>> = { essence: 'Crafted ', perfect: 'Crafted ', alloy: 'Crafted ', desecrated: 'Desecrated ' };

/**
 * `drauf`: was schon auf der Basis sitzt. Höchstens ein gewöhnliches Präfix und Suffix heißt blau,
 * alles andere gibt es nur auf seltenen Items, auch einen festen Mod (`fest`, im Spiel „fractured“). Der niedrigste Wurf der Stufe genügt, gerechnet wird mit Stufen.
 */
export function eigenText(eng: Engine, basis: Pick<GelesenesItem, 'baseId' | 'basis' | 'level'>, drauf: readonly (Ziel & { readonly fest?: boolean })[]): string {
  const leer: GelesenesItem = { ...basis, name: basis.basis, seltenheit: 'normal', mods: [], hinweise: [] };
  const mods = drauf.flatMap((z) => { const mod = modVon(eng, leer, z.modId); return mod ? [{ z, mod }] : []; });
  const je = (s: string): number => mods.filter((m) => m.mod.type === s).length;
  const blau = je('prefix') <= 1 && je('suffix') <= 1 && mods.every((m) => m.mod.source === 'normal' && !m.z.fest);
  const kopf = mods.length === 0 ? ['Rarity: Normal', basis.basis] : blau ? ['Rarity: Magic', basis.basis] : ['Rarity: Rare', EIGEN, basis.basis];
  const zeilen = mods.flatMap(({ z, mod }) => {
    const stufe = mod.tiers.find((t) => t.display === z.tier) ?? mod.tiers.at(-1)!;
    let i = 0;
    const text = mod.text.replace(/#/g, () => /-?\d+(?:\.\d+)?/.exec(stufe.values[i++] ?? '')?.[0] ?? '#').replace(/\+-/g, '-');
    return [`{ ${ART[mod.source] ?? ''}${mod.type === 'prefix' ? 'Prefix' : 'Suffix'} Modifier "${stufe.name}" (Tier: ${stufe.display}) }`, ...text.split('\n').map((x) => (z.fest ? `${x} (fractured)` : x))];
  });
  return [...kopf, '--------', `Item Level: ${basis.level}`, ...(zeilen.length ? ['--------', ...zeilen] : [])].join('\n');
}

/**
 * Ein paar Mods stehen in den Spieldaten zweimal mit demselben Wortlaut. Der Leser nimmt dann den ersten.
 * Damit der Wunsch als erfüllt gilt, zeigt er danach auf denselben Mod wie das Item.
 */
const ohneZahl = (s: string): string => s.replace(/[\d.]+/g, '#');
export function angleichen(eng: Engine, item: GelesenesItem, ziele: readonly Ziel[]): Ziel[] {
  const frei = item.mods.filter((m) => !ziele.some((z) => z.modId === m.modId));
  return ziele.map((z) => {
    if (item.mods.some((m) => m.modId === z.modId)) return z;
    const mod = modVon(eng, item, z.modId);
    const zwilling = frei.find((m) => { const x = modVon(eng, item, m.modId); return x !== null && x.type === mod?.type && ohneZahl(x.text) === ohneZahl(mod.text); })
      // Mehr als einen Desecrated-Mod trägt kein Item, der auf derselben Seite muss es also sein.
      ?? (mod?.source === 'desecrated' ? frei.find((m) => m.desecrated && m.seite === mod.type) : undefined);
    return zwilling ? { modId: zwilling.modId, tier: zwilling.tier } : z;
  });
}
