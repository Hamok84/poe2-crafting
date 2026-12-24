// Alles, was der Rechenkern auf Englisch benennt, hier auf Deutsch. Die Namen
// der Währung bleiben, wie sie im Spiel stehen, damit man sie dort findet.
import type { EngineMarkovResult, EnginePolicyEdge, EnginePolicyNode } from '../kern/src/lib/engineTypes.ts';
import { changesBetween } from '../kern/src/lib/policyPath.ts';
import { START_OVER } from '../kern/src/lib/stateWords.ts';
import { SORTEN } from './katalysator.ts';

export interface Handgriff {
  readonly orb: string;
  readonly omen: readonly string[];
  /** Was vor dem Schritt aufs Item muss, etwa Qualität. */
  readonly vorher?: string;
  /** Der Katalysator, der dafür verbraucht wird, mit seinem Preisschlüssel. */
  readonly katalysator?: { readonly name: string; readonly schluessel: string };
  /** Was man im Spiel damit macht, in einem Satz. */
  readonly wie: string;
  readonly neuAnfangen?: true;
}

const STAERKE: Record<string, string> = { Greater: 'Greater ', Perfect: 'Perfect ' };

const GRUNDLAGE: Record<string, { orb: string; omen?: string; wie: string }> = {
  Transmute: { orb: 'Orb of Transmutation', wie: 'Macht das weiße Item magisch und gibt ihm einen Mod.' },
  Augment: { orb: 'Orb of Augmentation', wie: 'Gibt dem magischen Item den zweiten Mod.' },
  Regal: { orb: 'Regal Orb', wie: 'Macht das magische Item selten und gibt einen Mod dazu.' },
  Exalt: { orb: 'Exalted Orb', omen: 'Exaltation', wie: 'Setzt einen zufälligen Mod auf einen freien Platz.' },
  Annul: { orb: 'Orb of Annulment', omen: 'Annulment', wie: 'Nimmt einen zufälligen Mod herunter.' },
  Chaos: { orb: 'Chaos Orb', omen: 'Erasure', wie: 'Nimmt einen Mod herunter und setzt einen neuen.' },
  Desecrate: { orb: 'Abyssal Bone', omen: 'Necromancy', wie: 'Danach am Well of Souls einen von drei Mods aussuchen.' },
  'Perfect Essence': { orb: 'Perfect Essence', omen: 'Crystallisation', wie: 'Nimmt einen Mod herunter und setzt den festen Mod der Essence.' },
};

/** „Exalt (Dextral, Greater)“ → Greater Exalted Orb mit Omen of Dextral Exaltation. */
export function handgriff(roh: string): Handgriff {
  // Ist die Seite voll, tauscht der Knochen einen Mod aus: „… · replaces a prefix“.
  const tausch = / · replaces a (prefix|suffix|mod)$/.exec(roh);
  if (tausch) {
    const h = handgriff(roh.slice(0, tausch.index));
    return { ...h, wie: `Ersetzt ${tausch[1] === 'prefix' ? 'ein Präfix' : tausch[1] === 'suffix' ? 'ein Suffix' : 'einen Mod'}, weil kein Platz frei ist. ${h.wie}` };
  }
  const loeser = / · removes the desecrated mod$/.exec(roh);
  if (loeser) return { orb: roh.slice(0, loeser.index), omen: [], wie: 'Nimmt den Mod aus der Desecration herunter, damit das Item wieder einen Knochen annimmt.' };
  const marke = /^(.+) · mark (.+), reveal$/.exec(roh);
  if (marke) {
    const was = marke[2]!.split(' + ').map((x) => {
      const n = /^(any|\d+) unwanted (prefix|suffix)/.exec(x);
      if (n) return n[1] === 'any' ? `ein ${n[2] === 'prefix' ? 'Präfix' : 'Suffix'}, das du nicht brauchst` : `${n[1]} ${n[2] === 'prefix' ? 'Präfixe' : 'Suffixe'}, die du nicht brauchst`;
      if (x === 'the desecrated mod') return 'den Mod aus der Desecration';
      const b = /^(\d+) blocking mods$/.exec(x);
      return b ? `die ${b[1]} Mods, die im Weg sind` : 'den Mod, der im Weg ist';
    });
    return { orb: marke[1]!, omen: [], wie: `Markier ${was.join(' und ')}, dann aufdecken. Das Markierte wird ersetzt, und was neu kommt, sitzt danach fest (fractured).` };
  }
  const fuellt = / · fills the free (prefix|suffix|place)$/.exec(roh);
  if (fuellt) return { orb: roh.slice(0, fuellt.index), omen: [], wie: `Macht das magische Item selten. Der Mod der Essence ist keiner deiner Wünsche, er füllt nur ${fuellt[1] === 'prefix' ? 'das freie Präfix' : fuellt[1] === 'suffix' ? 'das freie Suffix' : 'den freien Platz'}, weil das billiger ist als ein Regal Orb.` };
  const aktion = roh;
  if (aktion === START_OVER) {
    return { orb: 'Neue Basis nehmen', omen: [], wie: 'Weitermachen wäre teurer, als mit einer neuen Basis noch einmal anzufangen.', neuAnfangen: true };
  }
  if (aktion === 'Chaos + Omen of Whittling') {
    return { orb: 'Chaos Orb', omen: ['Omen of Whittling'], wie: 'Tauscht den Mod mit der niedrigsten Stufe aus.' };
  }
  if (aktion === 'Orb of Alchemy') {
    return { orb: aktion, omen: [], wie: 'Macht das Item selten und gibt ihm vier neue Mods. Was vorher drauf war, ist weg.' };
  }
  if (aktion === 'Fracturing Orb') {
    return { orb: aktion, omen: [], wie: 'Setzt einen zufälligen Mod für immer fest (fractured). Dafür braucht das Item mindestens vier Mods, einer aus der Desecration zählt nicht mit.' };
  }
  const m = /^(Transmute|Augment|Regal|Exalt|Annul|Chaos|Desecrate|Perfect Essence)(?: \((.+)\))?$/.exec(aktion);
  if (!m) {
    if (/Essence/.test(aktion)) return { orb: aktion, omen: [], wie: 'Macht das magische Item selten und setzt den festen Mod der Essence.' };
    return { orb: aktion.replace(/ · .*/, ''), omen: [], wie: aktion.includes(' · ') ? `Im Rechenkern: ${aktion.split(' · ').slice(1).join(', ')}` : '' };
  }
  const grund = GRUNDLAGE[m[1]!]!;
  let vorne = '';
  let vorher: string | undefined;
  let katalysator: Handgriff['katalysator'];
  let wie = grund.wie;
  const omen: string[] = [];
  for (const teil of (m[2] ?? '').split(', ').filter(Boolean)) {
    if (teil === 'Sinistral' || teil === 'Dextral') omen.push(`Omen of ${teil} ${grund.omen ?? ''}`.trim());
    else if (teil === 'Ancient') vorne = 'Ancient ';
    else if (STAERKE[teil]) vorne = STAERKE[teil]!;
    else if (teil.startsWith('quality:')) {
      const sorte = SORTEN.find(([merkmal]) => merkmal === teil.slice(8))?.[1] ?? 'dem passenden Catalyst';
      katalysator = { name: sorte, schluessel: `katalysator:${teil.slice(8)}` };
      vorher = `Erst mit ${sorte} auf 20 % Qualität bringen.`;
      wie += ' Die Qualität wird dabei verbraucht und macht passende Mods wahrscheinlicher.';
    } else {
      omen.push(teil);
      if (teil === 'Omen of Greater Exaltation') wie = wie.replace('Setzt einen zufälligen Mod auf einen freien Platz.', 'Setzt zwei zufällige Mods auf freie Plätze.');
    }
  }
  if (m[1] === 'Chaos' && omen.length > 0) wie = `Nimmt ${omen[0]!.includes('Sinistral') ? 'ein Präfix' : 'ein Suffix'} herunter und setzt einen neuen Mod.`;
  return { orb: vorne + grund.orb, omen, wie, ...(vorher ? { vorher } : {}), ...(katalysator ? { katalysator } : {}) };
}

/** Der Name, unter dem man es im Spiel und im Handel findet: Knochen nach Slot, Perfect Essence nach dem gewünschten Mod. */
export function orbName(h: Handgriff, kategorie: string, essenzen: readonly string[]): string {
  if (h.orb.endsWith('Abyssal Bone')) return h.orb.startsWith('Ancient') ? knochen(kategorie).replace('Preserved', 'Ancient') : knochen(kategorie);
  if (h.orb === 'Perfect Essence' && essenzen.length > 0) return essenzen.join(' oder ');
  return h.orb;
}

/** Knochen nach Slot, wie sie im Spiel heißen. */
export function knochen(kategorie: string): string {
  if (/Amulet|Ring|Belt/.test(kategorie)) return 'Preserved Collarbone';
  if (/Armour|Boots|Gloves|Helmet|Shield|Buckler|Foci|Targe/.test(kategorie)) return 'Preserved Rib';
  return 'Preserved Jawbone';
}

const zahl = (n: number, stellen: number): string => n.toLocaleString('de-DE', { maximumFractionDigits: stellen });

export interface Kurse { readonly chaos?: number; readonly divine?: number }

export function kosten(ex: number, kurse?: Kurse): string {
  if (!Number.isFinite(ex)) return 'unbekannt';
  const div = kurse?.divine;
  if (div && ex >= div) return `${zahl(ex / div, ex / div < 10 ? 1 : 0)} Divine`;
  return `${ex < 0.1 && ex > 0 ? 'unter 0,1' : zahl(ex, ex < 10 ? 1 : 0)} Exalted`;
}

export function kostenMitGrenze(m: Pick<EngineMarkovResult, 'expectedCost' | 'bound'>, kurse?: Kurse): string {
  const vor = m.bound === 'upper' ? 'höchstens ' : m.bound === 'lower' ? 'mindestens ' : '';
  return vor + kosten(m.expectedCost, kurse);
}

export function prozent(p: number): string {
  const x = p * 100;
  if (x > 99.95) return '100 %';
  if (x < 0.1) return 'unter 0,1 %';
  return `${zahl(x, x < 10 ? 1 : 0)} %`;
}

/** „etwa jedes 5. Mal“, weil sich das leichter vorstellen lässt als 19,7 %. */
export function haeufig(p: number): string {
  if (p > 0.995) return 'klappt immer';
  if (p >= 0.45) return `klappt in ${prozent(p)} der Fälle`;
  if (p <= 0) return 'bringt dich noch nicht ans Ziel';
  return `klappt etwa jedes ${zahl(1 / p, 0)}. Mal`;
}

/** „+#% to Cold Resistance“ → „Cold Resistance“. Die Zahl steht schon an der Stufe. */
export const kurzname = (text: string): string =>
  text.replace(/^Adds # to # /, '').replace(/^\+?#%? (?:to |increased )?/, '').replace(/^./, (c) => c.toUpperCase());

const namen = (l: readonly string[]): string => l.map((x) => x.split(' or ').map(kurzname).join(' oder ')).join(' und ');

const seite = (n: number, art: 'Präfix' | 'Suffix'): string => (n === 1 ? `ein ${art}` : `${n} ${art}e`);

/** Was ein Ausgang mit dem Item macht. */
export function ausgang(von: EnginePolicyNode, nach: EnginePolicyNode | undefined, kante: EnginePolicyEdge): string {
  if (!nach) return 'Etwas anderes';
  if (nach.key === von.key) return 'Nichts ändert sich';
  if (nach.fractured && !von.fractured) {
    if (nach.fractured.brick) return 'Ein gewünschter Mod sitzt zu niedrig fest, dann neu anfangen';
    const neu = nach.fractured.mods.filter((m) => !von.present.some((p) => p.text === m));
    // Beim Fracturing Orb war der Mod schon drauf, beim Forgemark kommt er neu.
    const satz = neu.length ? `${namen(neu)} sitzt fest drauf` : nach.fractured.mods.length ? `${namen(nach.fractured.mods)} sitzt jetzt fest` : 'Ein Mod, den du nicht brauchst, sitzt fest';
    return nach.isGoal ? `Fertig: ${satz}` : satz;
  }
  const w = changesBetween(von, nach, kante);
  const teile: string[] = [];
  if (w.gained.length) teile.push(`${namen(w.gained)} ist drauf`);
  if (w.lost.length) teile.push(`${namen(w.lost)} ist weg`);
  if (w.blocked.length) teile.push(`${namen(w.blocked)} kommt zu niedrig und blockiert`);
  const { prefixes: p, suffixes: s } = w.junk;
  const dazu = [p > 0 ? seite(p, 'Präfix') : '', s > 0 ? seite(s, 'Suffix') : ''].filter(Boolean);
  const weg = [p < 0 ? seite(-p, 'Präfix') : '', s < 0 ? seite(-s, 'Suffix') : ''].filter(Boolean);
  if (dazu.length) teile.push(`${dazu.join(' und ')} kommt dazu, das du nicht brauchst`);
  if (weg.length) teile.push(`${weg.join(' und ')}, das du nicht brauchst, ist weg`);
  if (nach.isGoal) return teile.length ? `Fertig: ${teile.join(', ')}` : 'Fertig';
  const satz = teile.join(', ');
  return satz.charAt(0).toUpperCase() + satz.slice(1) || 'Ein anderer Mod, der nichts ändert';
}

const GRUENDE: readonly (readonly [RegExp, string])[] = [
  [/ran out|clock|time|settle/i, 'Dieses Ziel ist zu groß für die kurze Rechnung.'],
  [/item level|ilvl|can't roll|cannot roll|can’t roll/i, 'Ein gewünschter Mod kann auf diesem Item-Level nicht in dieser Stufe kommen. Wähl eine niedrigere Stufe.'],
  [/regular essence|magic item first|needs a magic/i, 'Diese Essence geht nur auf ein magisches Item, deins ist schon selten.'],
  [/fractur/i, 'Ein festgeschriebener (fractured) Mod steht dem Ziel im Weg.'],
  [/desecrat/i, 'Mit Desecration ist dieses Ziel so nicht erreichbar.'],
];

export function grund(text: string | undefined): string {
  if (!text) return 'Für dieses Ziel findet der Rechner keinen Weg.';
  return GRUENDE.find(([muster]) => muster.test(text))?.[1] ?? 'Für dieses Ziel findet der Rechner keinen Weg.';
}

export const SELTENHEIT = { normal: 'Weiß', magic: 'Magisch', rare: 'Selten' } as const;
