// Welcher nächste Mod bringt dem Build am meisten Schaden fürs Geld? Hier entstehen die Versuche und die Rangliste,
// den Schaden rechnet Path of Building auf dem PC (werkzeug/schaden.lua), die Kosten der eigene Rechenkern.
// Ohne React, damit der Prüfer dieselben Funktionen aufruft wie die Seite.
import type { Engine } from '../kern/src/lib/engine.ts';
import { modFamilies } from '../kern/src/lib/engine.ts';
import type { EngineMod } from '../kern/src/lib/engineTypes.ts';
import type { SolveRequest } from '../kern/src/lib/solve.ts';
import type { Charakter } from './charakter.ts';
import { alleMods } from './fragen.ts';
import { ZUERST_OHNE } from './loesen.ts';
import { auftrag, liesItem, startStufe, type GelesenesItem, type ItemMod, type Ziel } from './logik.ts';
import { basisText } from './suche.ts';

export interface Werte { readonly schaden: number; readonly leben: number; readonly schild: number; readonly ehp: number; readonly feuer: number; readonly kaelte: number; readonly blitz: number; readonly chaos: number }
export interface Versuch { readonly nr: number; readonly platz: string; readonly weg: readonly string[]; readonly dazu: readonly string[]; /** Erst alles herunter: ein neues Item auf derselben Basis. */ readonly leer: boolean }
export interface Antwort {
  readonly gruppen: readonly { readonly nr: number; readonly name: string; readonly schaden: number }[];
  readonly gruppe: number;
  readonly jetzt: Werte;
  readonly ergebnisse: readonly (Partial<Werte> & { readonly nr: number; readonly fehler?: string; readonly unbekannt?: boolean })[];
}

/** Wonach geordnet wird: Schaden oder wie viel man aushält (Effective HP). */
export type Messwert = 'schaden' | 'ehp';

/** Weniger als ein Prozent mehr ist im Spiel nicht zu merken. */
const SPUERBAR = 0.01;

export interface Wunsch { readonly mod: EngineMod; readonly tier: number }
export interface Idee {
  readonly nr: number; readonly platz: string; readonly slot: string; readonly text: string; readonly item: GelesenesItem;
  readonly mods: readonly Wunsch[];
  /** Ein neues Item ab weißer Basis statt einer Änderung am alten. */
  readonly neu: boolean;
  /** Der Mod, der dafür geht. Fehlt er, ist auf dem Item noch Platz. */
  readonly statt?: ItemMod;
}
export interface Schritt extends Idee { readonly mehr: number; readonly nachher: Werte }

/** Aus „165–179“ wird 172. Gerechnet wird mit der Mitte, nicht mit dem besten Wurf. */
const mitte = (s: string): string => {
  const [a, b] = s.split('–').map(Number);
  if (a === undefined || b === undefined || Number.isNaN(a) || Number.isNaN(b)) return s;
  const m = (a + b) / 2;
  return String(Number.isInteger(a) && Number.isInteger(b) ? Math.floor(m) : Number(m.toFixed(2)));
};
export function zeilen(mod: EngineMod, tier: number): string[] {
  const werte = [...(mod.tiers.find((t) => t.display === tier)?.values ?? [])];
  return mod.text.replace(/\(#\)|#/g, () => mitte(werte.shift() ?? '#')).split('\n');
}

/** Item-Level der weißen Basis, die man für ein neues Item kauft. */
const NEU_LEVEL = 82;

/**
 * Jeder Mod, der auf ein Teil noch passt: auf einen freien Platz, sonst im Tausch gegen jeden losen Mod derselben Seite.
 * Dazu jeder Mod allein auf der leeren Basis (`neu`), daraus stellt `neueItems` die besten Paare und Dreier zusammen.
 */
const GEFERTIGT = new Set<string>(['essence', 'perfect', 'alloy']);

export function ideen(eng: Engine, c: Charakter, nur?: string): { ideen: Idee[]; ausgelassen: string[] } {
  const aus: Idee[] = [];
  const ausgelassen: string[] = [];
  for (const t of c.teile) {
    if (nur && t.slot !== nur) continue;
    const l = liesItem(eng, t.text);
    if (!l.ok || !t.slot) { ausgelassen.push(`${t.platz}: ${l.ok ? 'neu importieren' : l.fehler}`); continue; }
    const { item } = l;
    const alle = alleMods(eng, item.baseId);
    const weissText = basisText({ name: item.basis, art: '' }, NEU_LEVEL);
    const weiss = liesItem(eng, weissText);
    if (weiss.ok) for (const mod of alle) if (mod.tiers.some((x) => x.ilvl <= NEU_LEVEL)) {
      aus.push({ nr: aus.length, platz: t.platz, slot: t.slot, text: weissText, item: weiss.item, neu: true, mods: [{ mod, tier: startStufe(mod, NEU_LEVEL) }] });
    }
    // Mit einem unbekannten Mod lässt sich nicht sagen, welcher Platz frei ist. Neu machen geht trotzdem.
    if (item.hinweise.some((h) => h.startsWith('Nicht erkannt'))) { ausgelassen.push(`${t.platz}: Ein Mod darauf ist dem Rechner unbekannt, deshalb nur als neues Item gerechnet.`); continue; }
    const familien = (id: string): readonly string[] => modFamilies(alle.find((m) => m.id === id));
    const drauf = item.mods.map((m) => ({ m, f: familien(m.modId) }));
    for (const mod of alle) {
      if (mod.source === 'essence' && item.seltenheit === 'rare') continue;
      if (!mod.tiers.some((x) => x.ilvl <= item.level)) continue;
      const tier = startStufe(mod, item.level);
      const idee = (statt?: ItemMod): void => { aus.push({ nr: aus.length, platz: t.platz, slot: t.slot!, text: t.text, item, neu: false, mods: [{ mod, tier }], ...(statt ? { statt } : {}) }); };
      const verwandt = drauf.filter((d) => d.f.some((f) => modFamilies(mod).includes(f)));
      if (verwandt.length > 0) {
        // Dieselbe Familie geht nur einmal. Eine gleich gute oder bessere Stufe bleibt, wo sie ist.
        const v = verwandt[0]!;
        if (verwandt.length === 1 && !v.m.fest && v.m.seite === mod.type && !(v.m.modId === mod.id && v.m.tier <= tier)) idee(v.m);
        continue;
      }
      // Ein Item trägt höchstens einen Desecrated-Mod.
      const dunkel = mod.source === 'desecrated' ? item.mods.find((m) => m.desecrated) : undefined;
      if (dunkel) { if (!dunkel.fest && dunkel.seite === mod.type) idee(dunkel); continue; }
      // Ebenso höchstens einen Mod aus Essence, Perfect Essence oder Alloy.
      const gefertigt = GEFERTIGT.has(mod.source) ? item.mods.find((m) => GEFERTIGT.has(alle.find((x) => x.id === m.modId)?.source ?? '')) : undefined;
      if (gefertigt) { if (!gefertigt.fest && gefertigt.seite === mod.type) idee(gefertigt); continue; }
      const seite = item.mods.filter((m) => m.seite === mod.type);
      if (seite.length < 3) idee(); else for (const m of seite) if (!m.fest) idee(m);
    }
  }
  return { ideen: aus, ausgelassen };
}

export const versuche = (liste: readonly Idee[]): Versuch[] =>
  liste.map((i) => ({ nr: i.nr, platz: i.slot, weg: i.statt ? i.statt.zeile.split(' / ') : [], dazu: i.mods.flatMap((m) => zeilen(m.mod, m.tier)), leer: i.neu }));

/** Aus den Einzelwerten auf der leeren Basis: der beste Mod, die besten zwei und die besten drei zusammen. */
export function neueItems(liste: readonly Idee[], a: Antwort, ab: number, messwert: Messwert = 'schaden'): Idee[] {
  const nach = new Map(a.ergebnisse.map((e) => [e.nr, e]));
  const aus: Idee[] = [];
  for (const slot of new Set(liste.filter((i) => i.neu).map((i) => i.slot))) {
    const hier = liste.filter((i) => i.neu && i.slot === slot).flatMap((i) => {
      const e = nach.get(i.nr);
      const wert = e?.[messwert];
      return e && !e.fehler && !e.unbekannt && wert !== undefined ? [{ i, w: i.mods[0]!, schaden: wert }] : [];
    }).sort((x, y) => y.schaden - x.schaden);
    const leer = hier.at(-1)?.schaden ?? 0;
    const drin: Wunsch[] = [];
    for (const { i, w, schaden } of hier) {
      if (drin.length === 3 || schaden < leer * (1 + SPUERBAR) || !(schaden > 0)) break;
      if (drin.some((x) => x.mod.text === w.mod.text || modFamilies(x.mod).some((f) => modFamilies(w.mod).includes(f)))) continue;
      // Ein Item trägt höchstens einen Desecrated-Mod, und die zweite Perfect Essence nähme die erste oft wieder herunter.
      const art = (x: Wunsch): string => (x.mod.source === 'alloy' ? 'perfect' : x.mod.source);
      if (['desecrated', 'perfect'].includes(art(w)) && drin.some((x) => art(x) === art(w))) continue;
      drin.push(w);
      aus.push({ ...i, nr: ab + aus.length, mods: [...drin] });
    }
  }
  return aus;
}

/** Je Teil und Mod der beste Tausch: der mit dem meisten Gewinn, bei fast gleichem der, der beim anderen Wert am wenigsten kostet. */
export function gewinne(liste: readonly Idee[], a: Antwort, messwert: Messwert = 'schaden'): Schritt[] {
  const anderer = messwert === 'schaden' ? 'ehp' : 'schaden';
  const je = new Map<string, Schritt>();
  const nach = new Map(a.ergebnisse.map((e) => [e.nr, e]));
  const vor = a.jetzt[messwert];
  for (const i of liste) {
    const e = nach.get(i.nr);
    const wert = e?.[messwert];
    if (!e || e.fehler || e.unbekannt || wert === undefined || !(vor > 0)) continue;
    const mehr = wert / vor - 1;
    if (mehr < SPUERBAR) continue;
    const s: Schritt = { ...i, mehr, nachher: e as Werte };
    const k = `${i.slot}:${i.neu}:${i.mods.map((m) => m.mod.id).join('+')}`;
    const alt = je.get(k);
    if (!alt || s.mehr > alt.mehr * 1.1 || (s.mehr > alt.mehr * 0.9 && s.nachher[anderer] > alt.nachher[anderer])) je.set(k, s);
  }
  return [...je.values()].sort((x, y) => y.mehr - x.mehr);
}

/** Alle durchzurechnen dauert zu lange. Je Teil kommen die neuen Items, die zwei besten auf freien Plätzen und der beste Tausch dran. */
export function auswahl(alle: readonly Schritt[], hoechstens = 24): Schritt[] {
  const aus = [...new Set(alle.map((s) => s.slot))].flatMap((slot) => {
    const hier = alle.filter((s) => s.slot === slot);
    return [...hier.filter((s) => s.neu), ...hier.filter((s) => !s.neu && !s.statt).slice(0, 2), ...hier.filter((s) => s.statt).slice(0, 1)];
  });
  return aus.sort((a, b) => b.mehr - a.mehr).slice(0, hoechstens);
}

/** Alles, was drauf ist, bleibt, bis auf den getauschten Mod. */
export const zieleFuer = (s: Idee): Ziel[] =>
  [...s.item.mods.filter((m) => m !== s.statt).map((m) => ({ modId: m.modId, tier: m.tier })), ...s.mods.map((m) => ({ modId: m.mod.id, tier: m.tier }))];

export const kostenAuftrag = (eng: Engine, s: Idee): SolveRequest => ({ ...auftrag(eng, s.item, zieleFuer(s), 1, 'kurz'), excluded: ZUERST_OHNE }) as SolveRequest;

export interface Preis { readonly ex: number; /** Der Kern wurde nicht fertig, billiger als das wird es nicht. */ readonly mindestens: boolean }
export type Bewertet = Schritt & { readonly preis: Preis | null };

/** Mehr Schaden je Exalted Orb. Wo nur eine Untergrenze bekannt ist, kommt der Schritt hinter die sicheren. */
export const rang = (liste: readonly Bewertet[]): Bewertet[] => {
  const wert = (s: Bewertet): number => (s.preis ? s.mehr / Math.max(s.preis.ex, 0.1) : 0);
  const sicher = (s: Bewertet): number => (s.preis && !s.preis.mindestens ? 1 : 0);
  return [...liste].sort((a, b) => sicher(b) - sicher(a) || wert(b) - wert(a));
};

/** Was der Schritt sonst noch ändert, in Worten. Nur spürbare Verluste. */
export function verluste(vor: Werte, nach: Werte, messwert: Messwert = 'schaden'): string[] {
  const aus: string[] = [];
  if (messwert === 'ehp' && vor.schaden > 0 && nach.schaden < vor.schaden * (1 - SPUERBAR)) aus.push(`${Math.round((1 - nach.schaden / vor.schaden) * 100)} % Schaden`);
  const weniger = (name: string, a: number, b: number, ab: number, einheit = ''): void => { if (a - b >= ab) aus.push(`${Math.round(a - b).toLocaleString('de-DE')}${einheit} ${name}`); };
  weniger('Life', vor.leben, nach.leben, 5);
  weniger('Energy Shield', vor.schild, nach.schild, 5);
  weniger('Fire Resistance', vor.feuer, nach.feuer, 1, ' %');
  weniger('Cold Resistance', vor.kaelte, nach.kaelte, 1, ' %');
  weniger('Lightning Resistance', vor.blitz, nach.blitz, 1, ' %');
  weniger('Chaos Resistance', vor.chaos, nach.chaos, 1, ' %');
  return aus;
}
