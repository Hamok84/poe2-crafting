// Einen Charakter in einzelne Items zerlegen. Heraus kommt je Teil derselbe Text,
// den das Spiel beim Kopieren liefert, damit danach alles denselben Weg geht.
import type { Engine } from '../kern/src/lib/engine.ts';
import { liesItem, modVon, schwach } from './logik.ts';

export interface Teil { readonly platz: string; readonly name: string; readonly basis: string; readonly text: string; readonly seltenheit: string; /** Name des Platzes in Path of Building. */ readonly slot?: string;
  /** Nur aus dem Spiel: das Bild, die Grundwerte und was die Runen geben. */ readonly bild?: string; readonly werte?: readonly (readonly [string, string])[]; readonly runen?: readonly string[] }
/** Flasks und Charms: zu sehen, aber nicht zu verbessern. */
export interface Beiwerk { readonly name: string; readonly bild: string; readonly b: number; readonly h: number }
export interface Charakter { readonly name: string; readonly klasse: string; readonly level: number; readonly liga: string; readonly zeit: number; readonly teile: readonly Teil[]; readonly beiwerk?: readonly Beiwerk[]; /** Der ganze Build, für die Schadensrechnung. */ readonly code?: string; /** Der Server macht den Build gerade fertig. */ readonly liest?: boolean }

/** Reihenfolge und Namen der Plätze. Flasks, Charms und Juwelen fehlen, die kennt der Rechenkern nicht. */
const PLAETZE: readonly (readonly [spiel: string, pob: string, name: string])[] = [
  ['Weapon', 'Weapon 1', 'Waffe'], ['Offhand', 'Weapon 2', 'Nebenhand'],
  ['Weapon2', 'Weapon 1 Swap', 'Waffe, zweites Set'], ['Offhand2', 'Weapon 2 Swap', 'Nebenhand, zweites Set'],
  ['Weapon3', 'Weapon 1 Set 3', 'Waffe, drittes Set'], ['Offhand3', 'Weapon 2 Set 3', 'Nebenhand, drittes Set'],
  ['Helm', 'Helmet', 'Helm'], ['BodyArmour', 'Body Armour', 'Körperrüstung'], ['Gloves', 'Gloves', 'Handschuhe'], ['Boots', 'Boots', 'Stiefel'],
  ['Amulet', 'Amulet', 'Amulett'], ['Ring', 'Ring 1', 'Ring 1'], ['Ring2', 'Ring 2', 'Ring 2'], ['Ring3', 'Ring 3', 'Ring 3'], ['Belt', 'Belt', 'Gürtel'],
];

const STRICH = '--------';
const itemText = (seltenheit: string, namen: readonly string[], level: number, eigen: readonly string[], mods: readonly string[], marken: readonly string[]): string =>
  [`Rarity: ${seltenheit}`, ...namen, STRICH, `Item Level: ${level}`,
    ...(eigen.length ? [STRICH, ...eigen] : []), ...(mods.length ? [STRICH, ...mods] : []), ...marken.flatMap((m) => [STRICH, m])].join('\n');

// ── Antwort der Spielschnittstelle, wie Path of Building sie ablegt ──────────

type SpielMod = string | { readonly description: string; readonly flags?: Readonly<Record<string, boolean>> };
interface SpielItem {
  readonly inventoryId?: string; readonly name?: string; readonly typeLine: string; readonly baseType: string; readonly ilvl?: number;
  readonly rarity?: string; readonly frameType?: number; readonly icon?: string; readonly x?: number; readonly w?: number; readonly h?: number;
  readonly properties?: readonly { readonly name: string; readonly values?: readonly (readonly [string, number])[] }[]; readonly runeMods?: readonly SpielMod[]; readonly identified?: boolean;
  readonly corrupted?: boolean; readonly sanctified?: boolean; readonly duplicated?: boolean; readonly mirrored?: boolean; readonly unmodifiable?: boolean;
  readonly implicitMods?: readonly SpielMod[]; readonly explicitMods?: readonly SpielMod[];
}
export interface SpielCharakter { readonly name: string; readonly class: string; readonly level: number; readonly league?: string; readonly equipment?: readonly SpielItem[] }

/** `[Resistances|Fire Resistance]` zeigt das Spiel als „Fire Resistance“ an, `[Evasion]` als „Evasion“. */
const ohneMarken = (s: string): string => s.replace(/\[(?:[^\]|]*\|)?([^\]]*)\]/g, '$1');

const spielZeilen = (mods: readonly SpielMod[] | undefined, art?: string): string[] => (mods ?? []).flatMap((m) => {
  const marke = [art, ...(typeof m === 'string' ? [] : ['fractured', 'desecrated', 'crafted'].filter((f) => m.flags?.[f]))].filter(Boolean).map((f) => ` (${f})`).join('');
  return ohneMarken(typeof m === 'string' ? m : m.description).split('\n').filter((z) => z.trim()).map((z) => z.trim() + marke);
});

/** „Recovers {0} Life over {1} Seconds“ nennt seine Werte im Satz, „Evasion Rating“ dahinter. Der Kopf („Boots“) hat keinen. */
const grundwerte = (e: SpielItem): (readonly [string, string])[] => (e.properties ?? []).flatMap((p) => (p.values?.length ? [[ohneMarken(p.name), p.values.map((v) => v[0]).join(', ')] as const] : []));
const bildVon = (e: SpielItem): string | undefined => (e.icon?.startsWith('https://web.poecdn.com/') ? e.icon : undefined);

/** `dazu` kommt vom Server: der ganze Build als Code und die Ascendancy, sobald Path of Building sie gelesen hat. */
export function ausSpiel(c: SpielCharakter, zeit: number, dazu: { readonly code?: string | undefined; readonly klasse?: string | undefined; readonly liest?: boolean | undefined } = {}): Charakter {
  const teile = PLAETZE.flatMap(([id, slot, platz]) => (c.equipment ?? []).filter((e) => e.inventoryId === id).map((e): Teil => {
    const name = ohneMarken(e.name ?? '');
    const basis = ohneMarken(e.baseType || e.typeLine);
    const seltenheit = e.rarity ?? ['Normal', 'Magic', 'Rare', 'Unique'][e.frameType ?? 0] ?? 'Unique';
    const marken = [e.corrupted && 'Corrupted', (e.duplicated || e.mirrored) && 'Mirrored', e.sanctified && 'Sanctified', e.unmodifiable && 'Unmodifiable', e.identified === false && 'Unidentified'].filter((m): m is string => !!m);
    const text = itemText(seltenheit, name ? [name, basis] : [seltenheit === 'Magic' ? ohneMarken(e.typeLine) : basis], e.ilvl ?? 1, spielZeilen(e.implicitMods, 'implicit'), spielZeilen(e.explicitMods), marken);
    const bild = bildVon(e);
    return { platz, name: name || basis, basis, text, slot, seltenheit: seltenheit.toLowerCase(), werte: grundwerte(e), runen: spielZeilen(e.runeMods).filter((z) => !z.startsWith('Bonded')), ...(bild ? { bild } : {}) };
  }));
  const beiwerk = (c.equipment ?? []).filter((e) => e.inventoryId === 'Flask').sort((a, b) => (a.x ?? 0) - (b.x ?? 0)).flatMap((e): Beiwerk[] => {
    const bild = bildVon(e);
    return bild ? [{ name: ohneMarken(e.name || e.typeLine), bild, b: e.w ?? 1, h: e.h ?? 1 }] : [];
  });
  return { name: c.name, klasse: dazu.klasse || c.class.replace(/\d+$/, ''), level: c.level, liga: c.league ?? '', zeit, teile, beiwerk, ...(dazu.code ? { code: dazu.code } : {}), ...(dazu.liest ? { liest: true } : {}) };
}

// ── Path-of-Building-Code ────────────────────────────────────────────────────

const klartext = (s: string): string => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');
const wert = (tag: string, name: string): string => klartext(new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? '');

/** `{range:0.5}+(20-30)% to Fire Resistance` meint den Wert auf halbem Weg. */
function ohnePobMarken(zeile: string): string {
  const anteil = Number(/\{range:([\d.]+)/.exec(zeile)?.[1] ?? 0.5);
  const marke = ['fractured', 'desecrated', 'crafted'].filter((f) => zeile.includes(`{${f}}`)).map((f) => ` (${f})`).join('');
  return zeile.replace(/\{[^}]*\}/g, '').replace(/\((-?[\d.]+)-(-?[\d.]+)\)/g, (_, a: string, b: string) => {
    const w = Number(a) + (Number(b) - Number(a)) * anteil;
    return String(/\./.test(a + b) ? Math.round(w * 100) / 100 : Math.round(w));
  }).trim() + marke;
}

function pobTeil(platz: string, roh: string): Teil {
  const zeilen = klartext(roh.replace(/<[^>]*>/g, '')).split('\n').map((z) => z.trim()).filter(Boolean);
  const seltenheit = (/^Rarity:\s*(\w+)/i.exec(zeilen[0] ?? '')?.[1] ?? 'Normal').toLowerCase();
  const rang = seltenheit === 'relic' ? 'Unique' : seltenheit[0]!.toUpperCase() + seltenheit.slice(1);
  const ab = zeilen.findIndex((z) => /^Implicits:/.test(z));
  const namen: string[] = [];
  for (const z of zeilen.slice(1)) { if (/^[A-Z][\w ]*:/.test(z) || namen.length === 2) break; namen.push(z.replace(/\{[^}]*\}/g, '')); }
  const danach = ab < 0 ? [] : zeilen.slice(ab + 1);
  const eigene = Number(/\d+/.exec(zeilen[ab] ?? '')?.[0] ?? 0);
  const istMarke = (z: string): boolean => /^(Twice )?Corrupted$|^(Mirrored|Sanctified|Unmodifiable|Split)$/.test(z);
  const mods = danach.slice(eigene).filter((z) => !istMarke(z)).map(ohnePobMarken);
  const level = Number(/^Item Level:\s*(\d+)/m.exec(zeilen.join('\n'))?.[1] ?? 1);
  const text = itemText(rang, namen, level, danach.slice(0, eigene).map((z) => `${ohnePobMarken(z)} (implicit)`), mods, zeilen.filter(istMarke));
  return { platz, name: namen[0] ?? '', basis: namen.at(-1) ?? '', text, seltenheit: rang.toLowerCase() };
}

export function ausPobXml(xml: string, zeit: number): Charakter {
  if (!/<PathOfBuilding2[\s>]/.test(xml)) throw new Error('Das ist ein Build für Path of Exile 1. Gebraucht wird einer aus Path of Exile 2.');
  const kopf = /<Build\b[^>]*>/.exec(xml)?.[0] ?? '';
  const kiste = /<Items\b[^>]*>/.exec(xml)?.[0] ?? '';
  const items = new Map([...xml.matchAll(/<Item\b([^>]*)>([\s\S]*?)<\/Item>/g)].map((m) => [wert(m[1]!, 'id'), m[2]!]));
  const saetze = [...xml.matchAll(/<ItemSet\b([^>]*)>([\s\S]*?)<\/ItemSet>/g)];
  const satz = (saetze.find((s) => wert(s[1]!, 'id') === wert(kiste, 'activeItemSet')) ?? saetze[0])?.[2] ?? xml;
  const belegt = new Map([...satz.matchAll(/<Slot\b[^>]*>/g)].map((m) => [wert(m[0], 'name'), wert(m[0], 'itemId')]));
  const teile = PLAETZE.flatMap(([, id, platz]) => { const roh = items.get(belegt.get(id) ?? ''); return roh ? [{ ...pobTeil(platz, roh), slot: id }] : []; });
  if (!teile.length) throw new Error('In diesem Build steckt keine Ausrüstung.');
  const klasse = [wert(kopf, 'ascendClassName'), wert(kopf, 'className')].find((k) => k && k !== 'None') ?? 'Charakter';
  return { name: `${klasse} aus Path of Building`, klasse, level: Number(wert(kopf, 'level')) || 1, liga: '', zeit, teile };
}

export async function ausPobCode(code: string, zeit: number): Promise<Charakter> {
  const c = code.trim();
  if (/^https?:/.test(c)) throw new Error('Das ist ein Link. Kopier auf der Seite den Code selbst, meist über „Copy“ oder „Path of Building“.');
  let xml: string;
  try {
    const bytes = Uint8Array.from(atob(c.replace(/\s/g, '').replaceAll('-', '+').replaceAll('_', '/')), (z) => z.charCodeAt(0));
    xml = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))).text();
  } catch { throw new Error('Das ist kein vollständiger Path-of-Building-Code. Kopier ihn noch einmal ganz.'); }
  return { ...ausPobXml(xml, zeit), code: c.replace(/\s/g, '') };
}

// ── Was sich an einem Teil verbessern lässt ──────────────────────────────────

export interface Befund { readonly geht: boolean; readonly text: string; readonly lohnt: boolean }

export function befund(eng: Engine, teil: Teil): Befund {
  const l = liesItem(eng, teil.text);
  if (!l.ok) return { geht: false, text: l.fehler, lohnt: false };
  const { item } = l;
  if (item.seltenheit === 'normal') return { geht: true, text: 'Weiß, alle Plätze frei', lohnt: true };
  const fremd = item.hinweise.filter((h) => h.startsWith('Nicht erkannt')).length;
  const frei = Math.max(0, 6 - item.mods.length - fremd);
  const matt = item.mods.filter((m) => { const mod = modVon(eng, item, m.modId); return mod && schwach(mod, m, item.level); }).length;
  const teile = [
    item.seltenheit === 'magic' ? 'Nur magisch' : '',
    frei ? `${frei} ${frei === 1 ? 'Platz' : 'Plätze'} frei` : '',
    matt ? `${matt} ${matt === 1 ? 'schwacher Mod' : 'schwache Mods'}` : '',
    fremd ? `${fremd} ${fremd === 1 ? 'Mod' : 'Mods'} nicht erkannt` : '',
  ].filter(Boolean);
  return { geht: true, text: teile.join(', ') || 'Voll und gut gerollt', lohnt: frei > 0 || matt > 0 };
}
