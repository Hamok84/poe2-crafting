// Suchen ohne React: Basen und Mods mit deutschen Wörtern, Einkaufsliste und
// Suchtext für die Truhe. Der Prüfer ruft dieselben Funktionen in Node auf.
import type { Engine } from '../kern/src/lib/engine.ts';
import type { EngineMarkovResult } from '../kern/src/lib/engineTypes.ts';
import { tradeUrl } from '../kern/src/lib/tradeLink.ts';
import { KATALYSATOREN_JE_EXALT, pricesForBase } from '../kern/packages/optimizer/src/cost.ts';
import { handgriff, orbName, type Handgriff } from './deutsch.ts';

/** Deutsche Wörter, wie man sie tippt, und was im Spiel dafür steht. Längere zuerst, damit „kälteschaden“ ganz trifft. */
const WOERTER: readonly (readonly [string, string])[] = ([
  ['laufgeschwindigkeit', 'movement speed'], ['bewegungsgeschwindigkeit', 'movement speed'], ['bewegungstempo', 'movement speed'], ['lauftempo', 'movement speed'],
  ['angriffsgeschwindigkeit', 'attack speed'], ['angriffstempo', 'attack speed'], ['zaubergeschwindigkeit', 'cast speed'], ['zaubertempo', 'cast speed'],
  ['kälteresistenz', 'cold resistance'], ['feuerresistenz', 'fire resistance'], ['blitzresistenz', 'lightning resistance'], ['chaosresistenz', 'chaos resistance'],
  ['kälteschaden', 'cold damage'], ['feuerschaden', 'fire damage'], ['blitzschaden', 'lightning damage'], ['zauberschaden', 'spell damage'], ['elementarschaden', 'elemental damage'],
  ['kälte', 'cold'], ['feuer', 'fire'], ['blitz', 'lightning'], ['physischer', 'physical'], ['physisch', 'physical'], ['elementar', 'elemental'],
  ['resistenzen', 'resistance'], ['resistenz', 'resistance'], ['widerstand', 'resistance'], ['leben', 'life'], ['energieschild', 'energy shield'],
  ['rüstung', 'armour'], ['ausweichen', 'evasion'], ['ausweichwert', 'evasion'], ['stärke', 'strength'], ['geschicklichkeit', 'dexterity'], ['geschick', 'dexterity'],
  ['intelligenz', 'intelligence'], ['attribute', 'attributes'], ['geist', 'spirit'], ['seltenheit', 'rarity'], ['schaden', 'damage'], ['tempo', 'speed'], ['geschwindigkeit', 'speed'],
  ['kritische', 'critical'], ['kritisch', 'critical'], ['krit', 'critical'], ['zauber', 'spell'], ['angriffe', 'attack'], ['angriff', 'attack'], ['genauigkeit', 'accuracy'],
  ['projektile', 'projectile'], ['projektil', 'projectile'], ['fertigkeiten', 'skills'], ['stufe', 'level'], ['betäubung', 'stun'], ['regeneration', 'regeneration'],
  ['stiefel', 'boots'], ['schuhe', 'boots'], ['handschuhe', 'gloves'], ['helm', 'helmets'], ['helme', 'helmets'], ['brust', 'body armours'], ['rüstungen', 'body armours'],
  ['ring', 'rings'], ['ringe', 'rings'], ['amulett', 'amulets'], ['kette', 'amulets'], ['gürtel', 'belts'], ['schild', 'shield'], ['rundschild', 'bucklers'], ['fokus', 'foci'],
  ['köcher', 'quivers'], ['bogen', 'bows'], ['armbrust', 'crossbows'], ['stab', 'stav'], ['kampfstab', 'quarterstaves'], ['zauberstab', 'wands'], ['zepter', 'sceptres'],
  ['speer', 'spears'], ['dolch', 'daggers'], ['schwert', 'swords'], ['streitkolben', 'maces'], ['keule', 'maces'],
] as [string, string][]).sort((a, b) => b[0].length - a[0].length);

const schlicht = (s: string): string => s.toLowerCase().replaceAll('ae', 'ä').replaceAll('oe', 'ö').replaceAll('ue', 'ü');
const DEUTSCH = new Map(WOERTER.map(([d, e]) => [schlicht(d), e]));

/** Jedes getippte Wort zählt, auf Englisch wie im Spiel oder auf Deutsch. Ein angefangenes deutsches Wort zählt ab drei Buchstaben. */
export function passt(suche: string, text: string): boolean {
  const heu = text.toLowerCase();
  return suche.toLowerCase().split(/\s+/).filter(Boolean).every((w) => {
    if (heu.includes(w)) return true;
    const d = schlicht(w);
    const treffer = DEUTSCH.get(d) ? [DEUTSCH.get(d)!] : d.length < 3 ? [] : WOERTER.filter(([x]) => schlicht(x).startsWith(d)).map(([, e]) => e);
    return treffer.some((e) => e.split(' ').every((t) => heu.includes(t)));
  });
}

export interface Basis { readonly name: string; readonly art: string }
const ART = (k: string): string => k.replace(/^OneHand_/, 'One Hand ').replace(/^TwoHand_/, 'Two Hand ').replaceAll('_', ' ');

/** Alle Basen beim Namen im Spiel. Mehrdeutige Namen fehlen, die könnte der Leser nicht zuordnen. */
export function basen(eng: Engine): Basis[] {
  const zahl = new Map<string, number>();
  const alle: Basis[] = [];
  for (const b of eng.data.bases.values()) {
    if (/Tablet/.test(b.category)) continue;
    for (const name of b.bases ?? []) { zahl.set(name, (zahl.get(name) ?? 0) + 1); alle.push({ name, art: ART(b.category) }); }
  }
  return alle.filter((b) => zahl.get(b.name) === 1).sort((a, b) => a.art.localeCompare(b.art) || a.name.localeCompare(b.name));
}

/** Derselbe Text, den das Spiel für eine weiße Basis kopiert. So geht alles Weitere den gewohnten Weg. */
export const basisText = (b: Basis, level: number): string =>
  `Item Class: ${b.art}\nRarity: Normal\n${b.name}\n--------\nItem Level: ${level}`;

export const basisLink = (name: string, liga: string): string => tradeUrl({ league: liga, baseName: name, rarity: 'normal', stats: [] });

const ECHOES = 'Omen of Abyssal Echoes';

/**
 * Wie oft der zweite Wurf je Desecration wirklich gebraucht wird. Der Plan nennt das Omen auch dann, wenn
 * es nur für den seltensten Fall bereitliegt, und es kostet ein Vielfaches des Knochens. Der Anteil steckt
 * in den Kosten des Schritts: was über Knochen und feste Omen hinausgeht, ist verbrauchtes Echoes.
 */
export function echoesAnteil(eng: Engine, baseId: string, label: string, jeMal: number): number {
  const basis = eng.data.bases.get(baseId);
  if (!label.includes(ECHOES) || !basis) return 0;
  const p = pricesForBase(eng.prices, basis);
  const preis = p.omens['OmenofAbyssalEchoes'];
  const knochen = p.currency[/\(Ancient\b/.test(label) ? 'desecrate_ancient' : 'desecrate'];
  if (!preis || knochen === undefined) return 1;
  const fest = handgriff(label).omen.filter((o) => o !== ECHOES).reduce((s, o) => s + (p.omens[o.replaceAll(' ', '')] ?? 0), 0);
  return Math.min(1, Math.max(0, (jeMal - knochen - fest) / preis));
}

/** Der Handgriff ohne ein Omen, das in weniger als jedem zwanzigsten Fall gebraucht würde. */
export function schrittFuer(eng: Engine, baseId: string, label: string, jeMal: number): Handgriff {
  const h = handgriff(label);
  return h.omen.includes(ECHOES) && echoesAnteil(eng, baseId, label, jeMal) < 0.05 ? { ...h, omen: h.omen.filter((o) => o !== ECHOES) } : h;
}

/** `summe`: was dieser Posten je Craft kostet, in Exalted zum Marktpreis. */
export interface Posten { readonly name: string; readonly anzahl: number; readonly summe: number }

/** So heißt eine nachgekaufte Basis mit festem Mod in der Einkaufsliste. */
export const FESTE_BASIS = 'Basis mit Fractured Mod';

/** Was ein ganzer Craft im Schnitt verbraucht, aus den durchgewürfelten Crafts zusammengezählt. */
export function einkauf(eng: Engine, baseId: string, replay: NonNullable<EngineMarkovResult['replay']>, essenzen: readonly string[], basisPreis: number | null, basisName = 'Weiße Basis'): Posten[] {
  const basis = eng.data.bases.get(baseId);
  const kategorie = basis?.category ?? '';
  const preise = basis ? pricesForBase(eng.prices, basis) : eng.prices;
  const omenPreise = preise.omens;
  const posten = new Map<string, { anzahl: number; summe: number }>();
  const dazu = (name: string, n: number, geld: number): void => {
    const p = posten.get(name) ?? { anzahl: 0, summe: 0 };
    posten.set(name, { anzahl: p.anzahl + n, summe: p.summe + geld });
  };
  if (basisPreis !== null) dazu(basisName, 1, basisPreis);
  for (const z of replay.spendByMove) {
    const h = handgriff(z.label);
    if (h.neuAnfangen) { dazu(basisName, z.count, z.spent); continue; }
    // Der Kern nennt je Handgriff eine Summe. Die Omen gehen zum Marktpreis ab, der Rest ist der Orb.
    let rest = z.spent;
    for (const o of h.omen) {
      const n = o === ECHOES ? z.count * echoesAnteil(eng, baseId, z.label, z.spent / z.count) : z.count;
      const geld = Math.min(rest, n * (omenPreise[o.replaceAll(' ', '')] ?? 0));
      rest -= geld;
      dazu(o, n, geld);
    }
    if (h.katalysator) {
      const n = z.count * KATALYSATOREN_JE_EXALT;
      const geld = Math.min(rest, n * (preise.currency[h.katalysator.schluessel] ?? 0));
      rest -= geld;
      dazu(h.katalysator.name, n, geld);
    }
    dazu(orbName(h, kategorie, essenzen), z.count, rest);
  }
  return [...posten].map(([name, p]) => ({ name, ...p })).filter((p) => p.anzahl >= 0.05).sort((a, b) => b.summe - a.summe);
}

/** „etwa 4“, unter eins ehrlich als Vielleicht. */
export const stueck = (n: number): string => (n < 0.5 ? 'vielleicht 1' : `etwa ${Math.max(1, Math.round(n)).toLocaleString('de-DE')}`);

/**
 * Suchtext für die Truhe: in Anführungszeichen liest das Spiel ihn als Muster, „|“ heißt oder.
 * Das Suchfeld nimmt nur begrenzt viele Zeichen, deshalb fällt das Seltenste zuerst weg.
 */
export function truhensuche(namen: readonly string[]): string {
  let muster = '';
  for (const n of namen) {
    const s = n.toLowerCase().replace(/^omen of (the )?/, '').replace(/[^a-z' ]/g, '.');
    const neu = muster ? `${muster}|${s}` : s;
    if (neu.length > 240) break;
    muster = neu;
  }
  return `"${muster}"`;
}
