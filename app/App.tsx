import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { loadEngine, locateItem, priceBasis, routeFor, stepFor, type Engine } from '../kern/src/lib/engine.ts';
import { mainLine } from '../kern/src/lib/policyPath.ts';
import { loadGearTrade, type GearTrade } from '../kern/src/lib/gearTrade.ts';
import { modTextAtTier } from '../kern/src/lib/engineMap.ts';
import type { EngineMarkovResult, EngineMod, EnginePolicyNode, EngineResult } from '../kern/src/lib/engineTypes.ts';
import type { Antwort } from './rechner.worker.ts';
import { Anmerken } from './Anmerken.tsx';
import { Ausruestung } from './Ausruestung.tsx';
import { ausSpiel, type Charakter, type SpielCharakter } from './charakter.ts';
import { Crafts, craftsAblegen, craftsLesen, einsortieren, type Craft } from './Crafts.tsx';
import { Fragebogen, FRAGENSPEICHER, type Frage } from './Fragebogen.tsx';
import { Basissuche, Einkaufsliste, Kopieren, Zwischenstand } from './Fuehrung.tsx';
import { Startseite } from './Startseite.tsx';
import { Startwahl, startName, type Preiseingabe } from './Startwahl.tsx';
import { ARTEN, startLink, starts, wege, type Arten, type Start } from './start.ts';
import { angleichen, eigenText, vonHand } from './eigen.ts';
import { Drauf } from './Drauf.tsx';
import { Wegwahl } from './Wegwahl.tsx';
import { katalysatoren } from './katalysator.ts';
import { fluxAuftrag, fluxFuer, type Flux } from './flux.ts';
import { ZUERST_OHNE } from './loesen.ts';
import { Methoden } from './Methoden.tsx';
import { FESTE_BASIS, basisLink, einkauf, passt, schrittFuer, truhensuche, type Posten } from './suche.ts';
import {
  alsGenau, alsItem, auftrag, erfuellt, essenzenZu, freiePlaetze, handelsLink, liesItem, modVon, schwach, startStufe, waehlbar, wenigerZiele, zieleAus, zuViel, type Genau,
  type GelesenesItem, type Seite, type Stufe, type Ziel,
  hatFesten,
} from './logik.ts';
import { ausgang, grund, haeufig, handgriff, kosten, orbName, kostenMitGrenze, kurzname, prozent, SELTENHEIT, type Kurse } from './deutsch.ts';

/** `craft`: dieselbe Basis mit denselben Wünschen, egal ob das Item noch weiß ist. */
interface Plan { readonly signatur: string; readonly craft: string; readonly abWeiss: boolean; readonly markov: EngineMarkovResult; readonly wege: EngineResult; readonly stufe: Stufe; readonly ohneForgemarks: boolean;
  /** Zum Schluss macht dieser Flux die gewünschte Resistenz. Sein Preis kommt zu den Kosten im Plan dazu. */ readonly flux?: Flux;
  /** Wo der Plan ab Weiß für ein beschriebenes Item beginnt: dort, wo dessen Mods schon drauf sind. */ readonly ab?: string }
type Lauf = { readonly art: 'ruht' } | { readonly art: 'rechnet'; readonly anteil: number; readonly stufe: Stufe } | { readonly art: 'fehler'; readonly text: string };

/** Die öffentliche Fassung läuft ohne eigenen Server: Items kommen nur durch Einfügen herein. */
const OEFFENTLICH = import.meta.env.MODE === 'oeffentlich';
/** Das kleine Fenster über dem Spiel. */
const LEISTE = new URLSearchParams(location.search).get('leiste');
if (LEISTE !== null) { document.title = `PoE2-Crafting Leiste ${LEISTE}`; document.documentElement.classList.add('leiste'); }
const ICH = Math.random().toString(36).slice(2);
const BEISPIEL = `Item Class: Boots
Rarity: Rare
Storm Pace
Bronze Greaves
--------
Item Level: 81
--------
30% increased Movement Speed
+38% to Fire Resistance`;

const SPEICHER = 'poe2-crafting.v1';
/** Der Preis des fertigen Items gilt nur für genau diese Wünsche. */
interface Kauf { fuer: string; wert: string; einheit: 'divine' | 'exalted'; /** Preise der Basen mit fertigen Mods. */ starts?: Record<string, Preiseingabe> }
const LEER: Kauf = { fuer: '', wert: '', einheit: 'divine' };
const kaufFuer = (item: GelesenesItem, ziele: readonly Ziel[]): string => JSON.stringify([item.baseId, ziele]);
interface Wunsch { von: string; text: string; ziele: Ziel[]; gewuenscht: boolean; genau?: Genau; kauf?: Kauf; zeit: number }
/** Vom Server kommt ein Charakter so, wie das Spiel ihn nennt, oder schon zerlegt aus einem Code. */
interface Ablage { zeit: number; spiel?: SpielCharakter; fertig?: Charakter; code?: string; klasse?: string; liest?: boolean }
const CHARAKTERE = 'poe2-crafting.charaktere';
const ansicht = (): string | undefined => (history.state as { auswahl?: string } | null)?.auswahl;
const FRAGE = 'frage-';
/** Welche Frage des Fragebogens der Verlauf gerade zeigt. */
const frageJetzt = (): Frage | null => (ansicht()?.startsWith(FRAGE) ? ansicht()!.slice(FRAGE.length) as Frage : null);
interface Gespeichert { text?: string; ziele?: Ziel[]; gewuenscht?: boolean; genau?: Genau; craftId?: string | null; arten?: Arten; kauf?: Kauf; ausgaben?: number[]; basisPreis?: string; ersatz?: string; entwurf?: string }
const gespeichert = ((): Gespeichert => {
  try { return JSON.parse(localStorage.getItem(SPEICHER) ?? '{}') as Gespeichert; } catch { return {}; }
})();

/** Blau oder selten, aber von Hand beschrieben: ein Klick auf „schon drauf“ ist kein Craft-Schritt. */
const handgemacht = (i: GelesenesItem | null): boolean => i !== null && i.seltenheit !== 'normal' && vonHand(i);
/** Von welcher Ansicht aus das Item geöffnet wurde. Danach heißt der Knopf zurück. */
const herkunft = (): string | null => (history.state as { von?: string } | null)?.von ?? null;
/** Ein loses Item kommt auch im Plan ab Weiß vor, und nur der weiß, wann sich Neuanfangen lohnt. */
const auchAbWeiss = (i: GelesenesItem): boolean => i.seltenheit !== 'normal' && !hatFesten(i);
/** Was „Rückgängig“ nach dem Zurücksetzen wiederbringt. */
interface Vorher { text: string; ziele: readonly Ziel[]; gewuenscht: boolean; genau: Genau; craftId: string | null; kauf: Kauf; ausgaben: readonly number[]; basisPreis: string; ersatz: string; fragen: string | null }

const zahlAus = (s: string): number | undefined => {
  const n = Number(s.trim().replace(',', '.'));
  return s.trim() !== '' && Number.isFinite(n) && n >= 0 ? n : undefined;
};

/** Bei einem festen Mod zählt statt der weißen Basis, was dasselbe Item noch einmal kostet. */
const signaturVon = (item: GelesenesItem, ziele: readonly Ziel[], basisPreis: number, genau: Genau, ersatz?: number): string =>
  JSON.stringify([item.baseId, item.level, genau, ziele, ...(hatFesten(item) ? ['fest', ersatz ?? null] : [basisPreis])]);
const craftVon = (item: GelesenesItem, ziele: readonly Ziel[], genau: Genau): string => JSON.stringify([item.baseId, item.level, genau, ziele]);
/** Ein Plan ab Weiß gilt weiter, wenn aus der weißen Basis ein blaues oder seltenes Item geworden ist. */
const gilt = (plan: Plan | null, item: GelesenesItem, ziele: readonly Ziel[], signatur: string, genau: Genau): boolean =>
  plan !== null && (plan.signatur === signatur || (plan.abWeiss && plan.markov.routes !== undefined && auchAbWeiss(item) && plan.craft === craftVon(item, ziele, genau)));

export function App() {
  const [eng, setEng] = useState<Engine | null>(null);
  const [ladefehler, setLadefehler] = useState(false);
  const [handel, setHandel] = useState<GearTrade | null>(null);
  const [text, setText] = useState(gespeichert.text ?? '');
  const [entwurf, setEntwurf] = useState(gespeichert.entwurf ?? '');
  const [item, setItem] = useState<GelesenesItem | null>(null);
  const [ziele, setZiele] = useState<readonly Ziel[]>([]);
  /** Hat jemand etwas gewünscht? Dann heißt „nichts mehr offen“ fertig und nicht „noch nichts gewählt“. */
  const [gewuenscht, setGewuenscht] = useState(gespeichert.gewuenscht ?? false);
  /** „Genau mein Item“ statt des günstigsten Wegs: Auf freien Plätzen bleibt nichts stehen. */
  const [genau, setGenau] = useState<Genau>(alsGenau(gespeichert.genau));
  const [crafts, setCrafts] = useState<readonly Craft[]>(craftsLesen);
  const [geloescht, setGeloescht] = useState<Craft | null>(null);
  /** Der gespeicherte Craft, der gerade offen ist. Er wird mit jedem Schritt fortgeschrieben. */
  const [craftId, setCraftId] = useState<string | null>(gespeichert.craftId ?? null);
  /** Wo ein geöffneter Craft stand. Gilt, sobald sein Plan wieder gerechnet ist. */
  const wiederOrt = useRef<{ signatur: string; ort: readonly string[] } | null>(null);
  const [arten, setArten] = useState<Arten>(gespeichert.arten ?? ARTEN);
  const [kauf, setKauf] = useState<Kauf>(gespeichert.kauf ?? LEER);
  const [ausgaben, setAusgaben] = useState<readonly number[]>(LEISTE === null ? gespeichert.ausgaben ?? [] : []) /* die Leiste zählt je Sitzung, sonst hängt der vorige Craft noch dran */;
  const [streuung, setStreuung] = useState<{ sig: string; posten: Posten[]; prozente: readonly number[] } | null>(null);
  const [meldung, setMeldung] = useState<string | null>(null);
  const [basisPreis, setBasisPreis] = useState(gespeichert.basisPreis ?? '1');
  /** Was dieselbe Basis mit dem festen Mod noch einmal kostet. Leer heißt: Es gibt nur diese eine. */
  const [ersatzText, setErsatzText] = useState(gespeichert.ersatz ?? '');
  /** Was derselbe Wunsch ab einer weißen Basis kostet, wenn auf dem Item ein Mod festsitzt. */
  const [weissKosten, setWeissKosten] = useState<{ sig: string; kosten: number } | null>(null);
  const weisser = useRef<Worker | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  /** Der jeweils andere der beiden Wege, im Hintergrund gerechnet, damit beide Preise dastehen. */
  const [zweit, setZweit] = useState<Plan | null>(null);
  const [ort, setOrt] = useState<readonly string[]>([]);
  const [lauf, setLauf] = useState<Lauf>({ art: 'ruht' });
  /** Die gekaufte Basis, mit der der Craft beginnt, statt mit einer weißen. */
  const [start, setStart] = useState<Start | null>(null);
  const [auswahl, setAuswahl] = useState<Seite | null>(null);
  const [anhang, setAnhang] = useState<string | null>(null);
  const [verbunden, setVerbunden] = useState<'an' | 'aus' | 'ohne-ablage'>('aus');
  /** Die Ausrüstung ist eine eigene Ansicht. Der Verlauf des Browsers merkt sich, woher man kam. */
  const [ausruestung, setAusruestung] = useState(ansicht() === 'charakter');
  /** Ohne Eintrag im Verlauf steht die Startseite da. */
  const [daheim, setDaheim] = useState(LEISTE === null && !ansicht());
  const [hinein, setHinein] = useState(ansicht() === 'item');
  const [frage, setFrage] = useState<Frage | null>(LEISTE === null ? frageJetzt() : null);
  const [charaktere, setCharaktere] = useState<readonly Charakter[]>(() => {
    if (!OEFFENTLICH) return [];
    try { return JSON.parse(localStorage.getItem(CHARAKTERE) ?? '[]') as Charakter[]; } catch { return []; }
  });
  const [pob, setPob] = useState(false);
  const [rechner, setRechner] = useState(false);
  const [pobUpdate, setPobUpdate] = useState(false);
  const [von, setVon] = useState<string | null>(herkunft);
  const [vorher, setVorher] = useState<Vorher | null>(null);
  /** Zählt Änderungen am beschriebenen Item, die die Signatur nicht sieht. */
  const [handstand, setHandstand] = useState(0);
  const arbeiter = useRef<Worker | null>(null);
  const wuerfler = useRef<Worker | null>(null);
  const vergleicher = useRef<Worker | null>(null);
  /** Für welchen Wunsch der andere Weg schon gerechnet wird: Er startet mit der ersten Antwort und kein zweites Mal. */
  const verglichen = useRef('');
  const fluxer = useRef<Worker | null>(null);
  const [mitFlux, setMitFlux] = useState<Plan | null>(null);
  const zuletztGeteilt = useRef('');

  useEffect(() => {
    loadEngine().then(setEng, () => setLadefehler(true));
    loadGearTrade().then(setHandel, () => undefined);
  }, []);

  // ── Ein Item kommt herein, kopiert im Spiel oder von Hand eingefügt ────────
  const jetzt = useRef({ item, ziele, plan, text, ort, basisPreis, ersatzText, start, genau });
  jetzt.current = { item, ziele, plan, text, ort, basisPreis, ersatzText, start, genau };

  /** Ein Schritt ist gemacht: seine Kosten zählen, und der Plan steht beim neuen Zustand. */
  const weiter = useCallback((nach: string | null) => {
    const { plan: p, ort: o, item: i, basisPreis, ersatzText: e } = jetzt.current;
    const b = i && hatFesten(i) ? e : basisPreis;
    if (!eng || !p) return;
    const hier = o.at(-1) ?? p.ab ?? p.markov.nodes.find((n) => n.isStart)?.key;
    const n = hier ? stepFor(eng, p.markov, hier)?.nodes[0] : undefined;
    if (n?.action) setAusgaben((a) => [...a, n.actionCost ?? (handgriff(n.action!).neuAnfangen ? zahlAus(b) ?? 0 : 0)]);
    if (nach !== null) setOrt((x) => [...x, nach]);
  }, [eng]);
  const zurueck = (): void => { if (start && ort.length === 1 && ansicht() === 'start') { history.back(); return; } setOrt((o) => o.slice(0, -1)); setAusgaben((a) => a.slice(0, -1)); };

  const annehmen = useCallback((neu: string, alteZiele?: readonly Ziel[]) => {
    if (!eng) return;
    const l = liesItem(eng, neu);
    if (!l.ok) { setMeldung(l.fehler); return; }
    const vorher = jetzt.current;
    const veraendert = vorher.text.trim() !== neu.trim();
    if (vorher.item && vorher.item.baseId !== l.item.baseId) setCraftId(null);
    setText(neu);
    setItem(l.item);
    setEntwurf('');
    setAuswahl(null);
    if (veraendert && (handgemacht(l.item) || (handgemacht(vorher.item) && l.item.seltenheit === 'normal'))) {
      setAusgaben([]); setPlan(null); setOrt([]); setStart(null); setMeldung(null);
      setZiele(angleichen(eng, l.item, alteZiele ?? (vorher.item?.baseId === l.item.baseId ? vorher.ziele : zieleAus(l.item))));
      setHandstand((n) => n + 1);
      return;
    }
    if (alteZiele) { setZiele(alteZiele); setMeldung(null); return; }
    const gleicheBasis = vorher.item?.baseId === l.item.baseId;
    const hatWunsch = vorher.item !== null && vorher.ziele.some((z) => !erfuellt(vorher.item!, z));
    if (gleicheBasis && (hatWunsch || vorher.plan)) {
      if (!hatWunsch && veraendert) { setAusgaben([]); setCraftId(null); } // das vorige Item war fertig, jetzt kommt das nächste
      // Dasselbe Ziel, neuer Zustand: im fertigen Plan nachschlagen, statt neu zu rechnen.
      // Ein Essence-Mod, den niemand wollte, belegt den einen Essence-Platz. Das kennt der alte Plan nicht.
      const essence = l.item.mods.some((m) => /^(essence|perfect)$/.test(modVon(eng, l.item, m.modId)?.source ?? '') && !vorher.ziele.some((z) => z.modId === m.modId));
      if (vorher.plan && !essence) {
        const wo = locateItem(eng, vorher.plan.markov, alsItem(l.item));
        if (wo.ok && wo.level === undefined) {
          // Genau das beschriebene Item, jetzt aus dem Spiel kopiert: noch kein Schritt.
          if (veraendert && vorher.ort.length === 0 && wo.key === vorher.plan.ab && handgemacht(vorher.item)) { setMeldung(null); return; }
          // Die eben gekaufte Basis zu kopieren ist noch kein Schritt, sie steht nur genauer da als beim Aussuchen.
          if (veraendert && vorher.start && vorher.ort.length === 1 && vorher.item?.seltenheit === 'normal') setOrt([wo.key]);
          else if (veraendert) weiter(wo.key);
          setMeldung(null);
          return;
        }
      }
      if (veraendert) weiter(null);
      setPlan(null);
      setMeldung(null);
      return;
    }
    setCraftId(null);
    setAusgaben([]);
    setPlan(null);
    setGewuenscht(false);
    setZiele(zieleAus(l.item));
    setMeldung(null);
  }, [eng, weiter]);

  // ── Charakter ──────────────────────────────────────────────────────────────
  const charaktereHolen = useCallback(async () => {
    const d = await fetch('/charaktere').then((r) => r.json()) as { pob: boolean; rechner?: boolean; pobUpdate?: boolean; liste: Ablage[] };
    setPob(d.pob);
    setRechner(d.rechner === true);
    setPobUpdate(d.pobUpdate === true);
    setCharaktere(d.liste.flatMap((a) => (a.fertig ? [a.fertig] : a.spiel ? [ausSpiel(a.spiel, a.zeit, a)] : [])));
  }, []);
  const charakterSpeichern = (c: Charakter): void => {
    if (OEFFENTLICH) {
      const neu = [c, ...charaktere.filter((x) => x.name !== c.name)].slice(0, 20);
      setCharaktere(neu);
      try { localStorage.setItem(CHARAKTERE, JSON.stringify(neu)); } catch { /* dann gilt er nur für diesen Besuch */ }
    } else {
      setCharaktere([c, ...charaktere.filter((x) => x.name !== c.name)]);
      fetch('/charakter', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(c) }).catch(() => undefined);
    }
  };
  const zumTeil = (): void => {
    const w = ansicht();
    const von = w === 'charakter' || frageJetzt() ? w : undefined;
    if (von || w === 'item' || (!w && LEISTE === null)) { history.pushState({ auswahl: 'teil', ...(von ? { von } : {}) }, ''); setVon(von ?? null); }
    setAusruestung(false); setFrage(null); setHinein(false); setDaheim(false);
  };
  /** Von der Startseite aus: Das Item geht auf, sobald es lesbar ist. */
  const hereinholen = (t: string): void => { annehmen(t); if (eng && liesItem(eng, t).ok) { zumTeil(); scrollTo(0, 0); } };
  const heim = (): void => { history.pushState({}, ''); setDaheim(true); setMeldung(null); scrollTo(0, 0); };
  /** Ein Teil aus der Ausrüstung ist immer ein neuer Craft, auch wenn die Basis dieselbe ist wie eben. */
  const teilOeffnen = (t: string, wuensche?: readonly Ziel[]): void => {
    const l = eng && liesItem(eng, t);
    if (!l || !l.ok) return;
    setAusgaben([]); setPlan(null); setOrt([]); setGewuenscht(false); setKauf(LEER);
    annehmen(t, wuensche ?? zieleAus(l.item));
    if (wuensche) setGewuenscht(true);
    setCraftId(null);
    zumTeil();
    scrollTo(0, 0);
  };

  const fragen = (f: Frage): void => { history.pushState({ auswahl: FRAGE + f }, ''); setFrage(f); setDaheim(false); scrollTo(0, 0); };
  /** Das Wunsch-Item aus dem Fragebogen: eine weiße Basis, auf der noch alles fehlt. */
  const wunschItem = (t: string, z: readonly Ziel[]): void => {
    if (!eng || !liesItem(eng, t).ok) return;
    setAusgaben([]); setPlan(null); setOrt([]); setStart(null); setKauf(LEER);
    annehmen(t, z);
    setCraftId(null);
    setGewuenscht(true);
    zumTeil();
    scrollTo(0, 0);
  };

  /** „Schon drauf“ an- oder abwählen. Die Stufe gehört dann dem Mod auf dem Item. */
  const draufSetzen = (z: Ziel, drauf: boolean, fest = false): void => {
    if (!eng || !item) return;
    const mods = [...item.mods.filter((m) => m.modId !== z.modId).map((m) => ({ modId: m.modId, tier: m.tier, fest: m.fest })), ...(drauf ? [{ ...z, fest }] : [])];
    annehmen(eigenText(eng, item, mods), ziele.map((x) => (x.modId === z.modId ? z : x)));
    setGewuenscht(true);
  };

  // ── Alles zurücksetzen, und der Weg zurück, falls es ein Versehen war ───────
  const leeren = useCallback(() => {
    arbeiter.current?.terminate();
    arbeiter.current = null;
    wuerfler.current?.terminate();
    vergleicher.current?.terminate();
    verglichen.current = '';
    fluxer.current?.terminate();
    setZweit(null); setGenau(false); setCraftId(null); wiederOrt.current = null;
    zuletztGeteilt.current = '';
    setText(''); setEntwurf(''); setItem(null); setZiele([]); setGewuenscht(false); setKauf(LEER); setAusgaben([]); setBasisPreis('1'); setErsatzText(''); setWeissKosten(null); weisser.current?.terminate();
    setPlan(null); setOrt([]); setStart(null); setLauf({ art: 'ruht' }); setStreuung(null); setMeldung(null); setAuswahl(null); setVon(null);
  }, []);
  const zuruecksetzen = (): void => {
    let fragenStand: string | null = null;
    try { fragenStand = localStorage.getItem(FRAGENSPEICHER); localStorage.removeItem(FRAGENSPEICHER); } catch { /* dann ohne */ }
    setVorher({ text, ziele, gewuenscht, genau, craftId, kauf, ausgaben, basisPreis, ersatz: ersatzText, fragen: fragenStand });
    leeren();
    history.replaceState(null, '');
    setAusruestung(false); setFrage(null); setHinein(false); setDaheim(LEISTE === null);
    if (!OEFFENTLICH) fetch('/wunsch', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ von: ICH, text: '', ziele: [], gewuenscht: false }) }).catch(() => undefined);
    scrollTo(0, 0);
  };
  const wiederholen = (): void => {
    if (!vorher) return;
    if (vorher.fragen !== null) try { localStorage.setItem(FRAGENSPEICHER, vorher.fragen); } catch { /* dann ohne */ }
    annehmen(vorher.text, vorher.ziele);
    setGewuenscht(vorher.gewuenscht); setGenau(vorher.genau); setCraftId(vorher.craftId); setKauf(vorher.kauf); setAusgaben(vorher.ausgaben); setBasisPreis(vorher.basisPreis); setErsatzText(vorher.ersatz);
    setVorher(null);
    zumTeil();
  };

  // ── Dieselben Wünsche auf Handy, Browser und Leiste ─────────────────────────
  const uebernehmen = useCallback((w: Wunsch) => {
    if (w.von === ICH) return;
    if (!w.text) { leeren(); return; }
    zuletztGeteilt.current = JSON.stringify([w.text, w.ziele, w.gewuenscht, w.kauf ?? LEER, alsGenau(w.genau)]);
    setKauf(w.kauf ?? LEER);
    const da = jetzt.current;
    const gleich = JSON.stringify(da.ziele) === JSON.stringify(w.ziele);
    if (w.text !== da.text || !da.item) annehmen(w.text, gleich && da.item ? undefined : w.ziele);
    else if (!gleich) setZiele(w.ziele);
    setGewuenscht(w.gewuenscht);
    if (alsGenau(w.genau) !== da.genau) { setGenau(alsGenau(w.genau)); setOrt([]); }
  }, [annehmen, leeren]);
  useEffect(() => {
    if (OEFFENTLICH || !item) return;
    const neu = JSON.stringify([text, ziele, gewuenscht, kauf, genau]);
    if (neu === zuletztGeteilt.current) return;
    zuletztGeteilt.current = neu;
    fetch('/wunsch', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ von: ICH, text, ziele, gewuenscht, kauf, genau }) }).catch(() => undefined);
  }, [item, text, ziele, gewuenscht, kauf, genau]);

  // Beim Öffnen den letzten Stand wiederherstellen.
  const wiederhergestellt = useRef(false);
  useEffect(() => {
    if (!eng || wiederhergestellt.current) return;
    wiederhergestellt.current = true;
    if (gespeichert.text && LEISTE === null) {
      zuletztGeteilt.current = JSON.stringify([gespeichert.text, gespeichert.ziele ?? [], gespeichert.gewuenscht ?? false, gespeichert.kauf ?? LEER, alsGenau(gespeichert.genau)]);
      annehmen(gespeichert.text, gespeichert.ziele);
    }
  }, [eng, annehmen]);

  useEffect(() => {
    try { localStorage.setItem(SPEICHER, JSON.stringify({ text, ziele, gewuenscht, genau, craftId, arten, kauf, ausgaben, basisPreis, ersatz: ersatzText, entwurf })); } catch { /* voller Speicher: dann eben ohne */ }
  }, [text, ziele, gewuenscht, genau, craftId, arten, kauf, ausgaben, basisPreis, ersatzText, entwurf]);

  useEffect(() => {
    if (!eng || OEFFENTLICH) return;
    const q = new EventSource('/ereignisse');
    q.addEventListener('hallo', (e) => {
      const d = JSON.parse((e as MessageEvent<string>).data) as { ablage: boolean; letztes: { text: string; zeit: number } | null; wunsch: Wunsch | null };
      setVerbunden(d.ablage ? 'an' : 'ohne-ablage');
      if (d.wunsch) uebernehmen(d.wunsch);
      charaktereHolen().catch(() => undefined);
      const l = d.letztes;
      // Kurz warten, damit die Wünsche von eben schon gelten, wenn das Item im Plan gesucht wird.
      if (l && l.zeit > (d.wunsch?.zeit ?? 0) && Date.now() - l.zeit < 120_000) setTimeout(() => { zumTeil(); annehmen(l.text); }, d.wunsch ? 60 : 0);
    });
    q.addEventListener('charaktere', () => { charaktereHolen().catch(() => undefined); });
    q.addEventListener('item', (e) => { setVerbunden('an'); zumTeil(); annehmen((JSON.parse((e as MessageEvent<string>).data) as { text: string }).text); });
    q.addEventListener('wunsch', (e) => uebernehmen(JSON.parse((e as MessageEvent<string>).data) as Wunsch));
    q.onerror = () => setVerbunden('aus');
    return () => q.close();
  }, [eng, annehmen, uebernehmen, charaktereHolen]);

  // Links aus der Leiste gehen im gewohnten Browser auf, nicht in deren eigenem Profil.
  useEffect(() => {
    if (LEISTE === null) return;
    const klick = (e: MouseEvent): void => {
      const a = (e.target as Element).closest?.<HTMLAnchorElement>('a[target=_blank]');
      if (!a) return;
      e.preventDefault();
      void fetch('/oeffnen', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: a.href }) });
    };
    addEventListener('click', klick);
    return () => removeEventListener('click', klick);
  }, []);

  // ── Rechnen, sobald etwas fehlt ────────────────────────────────────────────
  const preis = zahlAus(basisPreis) ?? 0;
  const ersatz = zahlAus(ersatzText);
  const offen = item ? ziele.filter((z) => !erfuellt(item, z)) : [];
  /** Bei „genau mein Item“ ist auch ein überzähliger Mod noch Arbeit. */
  const rest = offen.length + (item && genau && ziele.length > 0 ? zuViel(item, ziele, genau) : 0);
  const signatur = item ? signaturVon(item, ziele, preis, genau, ersatz) : '';

  // ── Gespeicherte Crafts ────────────────────────────────────────────────────
  const craftsSetzen = (l: readonly Craft[]): void => {
    setCrafts(l);
    if (!craftsAblegen(l)) setMeldung('Dieser Browser speichert nichts mehr. Lösch einen alten Craft und versuch es noch einmal.');
    if (craftId && !l.some((c) => c.id === craftId)) setCraftId(null);
  };
  const craftJetzt = (id: string): Craft | null => (!eng || !item ? null : {
    id, name: item.name, mods: ziele.map((z) => `${kurzname(modVon(eng, item, z.modId)?.text ?? z.modId)} T${z.tier}`).join(', '), fertig: ziele.length - offen.length, zeit: Date.now(),
    text, ziele, gewuenscht, genau, kauf, ausgaben, basisPreis, ersatz: ersatzText, signatur, ort: wiederOrt.current?.ort ?? ort,
  });
  const craftSpeichern = (): void => {
    const id = `${Date.now()}`;
    const c = craftJetzt(id);
    if (!c) return;
    craftsSetzen(einsortieren(crafts, c));
    setCraftId(id);
  };
  const craftOeffnen = (c: Craft): void => {
    if (c.id === craftId && item) { zumTeil(); scrollTo(0, 0); return; }
    arbeiter.current?.terminate();
    wiederOrt.current = c.ort.length > 0 ? { signatur: c.signatur, ort: c.ort } : null;
    annehmen(c.text, c.ziele);
    setPlan(null); setZweit(null); setOrt([]); setStart(null); setVorher(null);
    setGewuenscht(c.gewuenscht); setGenau(c.genau); setKauf(c.kauf as Kauf); setAusgaben(c.ausgaben); setBasisPreis(c.basisPreis); setErsatzText(c.ersatz ?? '');
    setCraftId(c.id);
    zumTeil();
    scrollTo(0, 0);
  };
  useEffect(() => {
    const c = craftId && craftJetzt(craftId);
    if (!c) return;
    // Frisch gelesen, damit ein zweiter Reiter nichts verliert. War er dort gelöscht, bleibt er gelöscht.
    const da = craftsLesen();
    const alt = da.find((x) => x.id === craftId);
    if (!alt) { setCrafts(da); setCraftId(null); return; }
    if (JSON.stringify({ ...alt, zeit: 0 }) === JSON.stringify({ ...c, zeit: 0 })) return;
    const neu = einsortieren(da, c);
    craftsAblegen(neu);
    setCrafts(neu);
  }, [craftId, item, text, ziele, gewuenscht, genau, kauf, ausgaben, basisPreis, ersatzText, ort]);

  /** Den fertigen Plan im Hintergrund durchwürfeln: daraus kommen Einkaufsliste und Streuung. */
  const wuerfeln = useCallback((i: GelesenesItem, z: readonly Ziel[], sig: string, g: Genau, flux?: Flux) => {
    if (!eng) return;
    wuerfler.current?.terminate();
    const w = new Worker(new URL('./rechner.worker.ts', import.meta.url), { type: 'module' });
    wuerfler.current = w;
    w.onmessage = (e: MessageEvent<Antwort>) => {
      const a = e.data;
      if (a.art === 'bereit') { w.postMessage({ ...(flux ? fluxAuftrag(eng, i, z, flux, preis, 'normal', g, ersatz) : auftrag(eng, i, z, preis, 'normal', g, ersatz)), playOut: true }); return; }
      if (a.art === 'fortschritt') return;
      w.terminate();
      if (a.art !== 'fertig' || a.ergebnis.kind === 'method') return;
      const r = a.ergebnis.markov.replay;
      if (!r) return;
      const posten = einkauf(eng, i.baseId, r, essenzenZu(eng, i, z), i.seltenheit === 'normal' ? preis : null, hatFesten(i) ? FESTE_BASIS : undefined);
      setStreuung({ sig, posten: flux ? [...posten, { name: flux.name, anzahl: 1, summe: flux.preis }] : posten, prozente: r.costPercentiles.map((p) => p + (flux?.preis ?? 0)) });
    };
  }, [eng, preis, ersatz]);

  /** Rechnet still den anderen der beiden Wege. Findet sich keiner, steht dort kein Preis, und ein Tipp rechnet ihn richtig. */
  const vergleichen2 = useCallback((i: GelesenesItem, z: readonly Ziel[], g: Genau) => {
    vergleicher.current?.terminate();
    const frei = eng && freiePlaetze(eng, i, z);
    if (!eng || !frei || LEISTE !== null || frei.prefixes + frei.suffixes === 0) return;
    const w = new Worker(new URL('./rechner.worker.ts', import.meta.url), { type: 'module' });
    vergleicher.current = w;
    const von: GelesenesItem = auchAbWeiss(i) ? { ...i, seltenheit: 'normal', mods: [] } : i;
    w.onmessage = (e: MessageEvent<Antwort>) => {
      const a = e.data;
      if (a.art === 'bereit') { w.postMessage(auftrag(eng, von, z, preis, 'normal', g, ersatz)); return; }
      if (a.art === 'fortschritt') return;
      w.terminate();
      if (a.art !== 'fertig' || a.ergebnis.kind === 'method' || !a.ergebnis.markov.routes) return;
      const r = a.ergebnis;
      const wo = von === i ? null : locateItem(eng, r.markov, alsItem(i));
      if (wo && !(wo.ok && wo.level === undefined)) return;
      setZweit({ ...(wo?.ok ? { ab: wo.key } : {}), signatur: signaturVon(i, z, preis, g, ersatz), craft: craftVon(i, z, g), abWeiss: von.seltenheit === 'normal', markov: r.markov, wege: r.kind === 'item' ? r.plan : r.result, stufe: 'normal', ohneForgemarks: a.ohneForgemarks });
    };
  }, [eng, preis, ersatz]);

  /** Rechnet still denselben Wunsch mit einem Flux am Ende. Angeboten wird er nur, wenn er billiger ist. */
  const fluxRechnen = useCallback((i: GelesenesItem, z: readonly Ziel[], g: Genau) => {
    fluxer.current?.terminate();
    setMitFlux(null);
    const flux = eng && fluxFuer(eng, i, z);
    if (!eng || !flux || flux.nurNoch || handgemacht(i)) return;
    const w = new Worker(new URL('./rechner.worker.ts', import.meta.url), { type: 'module' });
    fluxer.current = w;
    w.onmessage = (e: MessageEvent<Antwort>) => {
      const a = e.data;
      if (a.art === 'bereit') { w.postMessage(fluxAuftrag(eng, i, z, flux, preis, 'normal', g, ersatz)); return; }
      if (a.art === 'fortschritt') return;
      w.terminate();
      if (a.art !== 'fertig' || a.ergebnis.kind === 'method' || !a.ergebnis.markov.routes || a.ergebnis.markov.bound === 'lower') return;
      const r = a.ergebnis;
      setMitFlux({ flux, signatur: signaturVon(i, z, preis, g, ersatz), craft: craftVon(i, z, g), abWeiss: i.seltenheit === 'normal', markov: r.markov, wege: r.kind === 'item' ? r.plan : r.result, stufe: 'normal', ohneForgemarks: a.ohneForgemarks });
    };
  }, [eng, preis, ersatz]);

  /** Der feste Mod ist nicht immer ein Vorteil: was derselbe Wunsch ab einer weißen Basis kosten würde. */
  const weissRechnen = useCallback((i: GelesenesItem, z: readonly Ziel[], g: Genau, sig: string) => {
    weisser.current?.terminate();
    if (!eng || LEISTE !== null || !hatFesten(i)) return;
    const w = new Worker(new URL('./rechner.worker.ts', import.meta.url), { type: 'module' });
    weisser.current = w;
    w.onmessage = (e: MessageEvent<Antwort>) => {
      const a = e.data;
      if (a.art === 'bereit') { w.postMessage(auftrag(eng, { ...i, seltenheit: 'normal', mods: [] }, z, preis, 'normal', g)); return; }
      if (a.art === 'fortschritt') return;
      w.terminate();
      if (a.art !== 'fertig' || a.ergebnis.kind === 'method' || !a.ergebnis.markov.routes || a.ergebnis.markov.bound === 'lower') return;
      setWeissKosten({ sig, kosten: a.ergebnis.markov.expectedCost + preis });
    };
  }, [eng, preis]);

  const rechnen = useCallback((stufe: Stufe, direkt = false) => {
    const { item: i, ziele: z, genau: g } = jetzt.current;
    if (!eng || !i) return;
    arbeiter.current?.terminate();
    const w = new Worker(new URL('./rechner.worker.ts', import.meta.url), { type: 'module' });
    arbeiter.current = w;
    // Der Plan ab Weiß kennt ein loses Item schon als Zwischenstand. Nur dort darf es aufgegeben werden, wenn eine neue
    // Basis billiger kommt. Kommt es dort nicht vor, oder sitzt ein Mod fest, wird direkt gerechnet.
    const abWeiss = auchAbWeiss(i) && !direkt;
    const von: GelesenesItem = abWeiss ? { ...i, seltenheit: 'normal', mods: [] } : i;
    const sig = signaturVon(i, z, preis, g, ersatz);
    const grob = stufe === 'kurz' && z.length >= 3;
    setLauf({ art: 'rechnet', anteil: 0, stufe });
    const fertig = (l: Lauf): void => { w.terminate(); if (arbeiter.current === w) { arbeiter.current = null; setLauf(l); } };
    w.onerror = () => fertig({ art: 'fehler', text: 'Die Rechnung ist abgebrochen.' });
    w.onmessage = (e: MessageEvent<Antwort>) => {
      const a = e.data;
      if (a.art === 'bereit') { w.postMessage({ ...auftrag(eng, von, z, preis, stufe, g, ersatz), ...(grob ? { excluded: ZUERST_OHNE } : {}) }); return; }
      if (a.art === 'fortschritt') { setLauf({ art: 'rechnet', anteil: a.anteil, stufe }); return; }
      if (a.art === 'fehler' && abWeiss) { fertig({ art: 'ruht' }); rechnen(stufe, true); return; }
      if (a.art === 'fehler') { fertig({ art: 'fehler', text: grund(a.text) }); return; }
      const r = a.ergebnis;
      if (r.kind === 'method') return;
      const m = r.markov;
      const wo = abWeiss && m.routes ? locateItem(eng, m, alsItem(i)) : null;
      const ab = wo?.ok && wo.level === undefined ? wo.key : undefined;
      if (abWeiss && ab === undefined) {
        fertig({ art: 'ruht' });
        if (stufe === 'kurz' && (grob || m.stoppedEarly)) rechnen('normal'); else rechnen(stufe, true);
        return;
      }
      setPlan({ ...(ab === undefined ? {} : { ab }), signatur: sig, craft: craftVon(i, z, g), abWeiss: von.seltenheit === 'normal', markov: m, wege: r.kind === 'item' ? r.plan : r.result, stufe, ohneForgemarks: a.ohneForgemarks });
      const nochmal = stufe === 'kurz' && (grob || m.stoppedEarly || m.withoutBones || m.bound !== 'exact' || a.ohneForgemarks);
      // Ein geöffneter Craft steigt dort wieder ein, wo er stand, sofern der neue Plan den Zustand kennt.
      const w0 = wiederOrt.current;
      // Wer während der genaueren Rechnung schon weitergetippt hat, bleibt ebenfalls stehen.
      const bisher = w0?.signatur === sig ? w0.ort : stufe === 'kurz' ? [] : jetzt.current.ort;
      const da = m.nodes.some((n) => n.key === bisher.at(-1)) ? bisher : [];
      if (!nochmal) wiederOrt.current = null;
      setOrt(da);
      setStart(null);
      fertig({ art: 'ruht' });
      if (m.routes && verglichen.current !== sig) { verglichen.current = sig; vergleichen2(i, z, !g); }
      if (nochmal) rechnen('normal');
      else {
        if (m.routes && !abWeiss) wuerfeln(i, z, sig, g);
        if (verglichen.current !== sig) { verglichen.current = sig; vergleichen2(i, z, !g); }
        fluxRechnen(i, z, g);
        weissRechnen(i, z, g, sig);
      }
    };
  }, [eng, preis, ersatz, wuerfeln, vergleichen2, fluxRechnen, weissRechnen]);

  useEffect(() => {
    if (!item || gilt(plan, item, ziele, signatur, genau)) return;
    arbeiter.current?.terminate();
    arbeiter.current = null;
    setLauf({ art: 'ruht' });
    wuerfler.current?.terminate();
    vergleicher.current?.terminate();
    verglichen.current = '';
    fluxer.current?.terminate();
    weisser.current?.terminate();
    setPlan(null);
    setZweit(null);
    if (rest === 0) return;
    const t = setTimeout(() => rechnen('kurz'), 350);
    return () => clearTimeout(t);
    // Neu rechnen nur, wenn sich Item-Art oder Ziel ändern, nicht bei jedem Craft-Schritt.
  }, [signatur, plan?.signatur, rechnen, item === null, rest === 0, handstand]);

  // Die Zurück-Taste des Geräts schließt die Auswahl.
  const oeffnen = (s: Seite): void => { history.pushState({ auswahl: s }, ''); setAuswahl(s); };
  useEffect(() => {
    const zurueck = (): void => {
      if (jetzt.current.start && ansicht() !== 'start' && jetzt.current.ort.length <= 1) { setStart(null); setOrt([]); setAusgaben([]); }
      if (ansicht() === 'teil' || !ansicht()) setVon(herkunft());
      setAuswahl(null); setAnhang(null); setAusruestung(ansicht() === 'charakter'); setHinein(ansicht() === 'item'); setDaheim(LEISTE === null && !ansicht()); setFrage(LEISTE === null ? frageJetzt() : null); };
    addEventListener('popstate', zurueck);
    return () => removeEventListener('popstate', zurueck);
  }, []);
  const schliessen = (): void => { if ((history.state as { auswahl?: string } | null)?.auswahl) history.back(); else { setAuswahl(null); setAnhang(null); } };

  if (ladefehler) return <main className="leer"><h1>Die Spieldaten laden nicht</h1><p>Der Server auf dem PC antwortet nicht.</p><button className="haupt" onClick={() => location.reload()}>Neu laden</button></main>;
  if (!eng) return <main className="leer"><p>Lädt …</p></main>;

  const basis = priceBasis(eng);
  const kurse = basis.rates;

  // Was eine Anmerkung nachvollziehbar macht: das Item, der Wunsch und was die Seite gerade anzeigt.
  const anmerken = (): void => {
    const zeigt = document.querySelector<HTMLElement>('.schritt h1')?.innerText.replace(/\s+/g, ' ');
    const zahlen = document.querySelector<HTMLElement>('.zahlen')?.innerText.replace(/\s*\n+\s*/g, ' ');
    setAnhang(!item ? '' : [
      `Angezeigt: ${[zeigt, zahlen].filter(Boolean).join(' | ')}`,
      `Gewünscht: ${ziele.map((z) => { const m = modVon(eng, item, z.modId); return m ? `${modTextAtTier(m, z.tier)} (T${z.tier})` : z.modId; }).join(', ') || 'nichts'}`,
      `Preise: ${basis.asOf ?? 'unbekannt'}, ${basis.league ?? 'Liga unbekannt'}`,
      '', text.trim(),
    ].join('\n'));
    history.pushState({ auswahl: 'anmerken' }, '');
  };
  const anmerkblatt = anhang !== null && <Anmerken anhang={anhang} quelltext={QUELLTEXT} schliessen={schliessen} />;

  const kaufWert = item && kauf.fuer === kaufFuer(item, ziele) ? zahlAus(kauf.wert) : undefined;
  const kaufpreis = kaufWert ? kaufWert * (kauf.einheit === 'divine' ? kurse?.divine ?? 0 : 1) || undefined : undefined;
  const kaufen = item && plan && offen.length > 0 && handel && basis.league && (
    <Kaufen {...handelsLink(eng, handel, item, ziele, basis.league)} wert={kauf.fuer === kaufFuer(item, ziele) ? kauf.wert : ''} einheit={kauf.einheit}
      setzen={(wert, einheit) => setKauf({ fuer: kaufFuer(item, ziele), wert, einheit, starts: eingaben })} />
  );
  const preisstand = `Marktpreise von poe.ninja, Stand ${basis.asOf ? new Date(basis.asOf).toLocaleDateString('de-DE') : 'unbekannt'}, ${basis.league ?? 'Liga unbekannt'}. Die weiße Basis zählt mit dem Preis, den du eingetragen hast.`;
  const liste = streuung && streuung.sig === plan?.signatur && offen.length > 0 && !start && <Einkaufsliste gesamt={plan.markov.expectedCost + (plan.flux?.preis ?? 0) + (plan.abWeiss ? preis : 0)} posten={streuung.posten} streuung={streuung.prozente} kurse={kurse} stand={preisstand} />;

  // Lohnt eine Basis mit fertigen Mods? Der Plan ab Weiß kennt die Restkosten für jede davon schon.
  const vergleichen = item?.seltenheit === 'normal' && plan?.abWeiss && !plan.flux && plan.signatur === signatur && plan.markov.routes && lauf.art === 'ruht' && ort.length === 0 && ziele.length > 1;
  const abWeiss = plan ? plan.markov.expectedCost + preis : 0;
  const startliste = vergleichen ? starts(plan.markov.holdings, ziele, abWeiss) : [];
  const eingaben = item && kauf.fuer === kaufFuer(item, ziele) ? kauf.starts ?? {} : {};
  const inExalted = (p: Preiseingabe | undefined): number | undefined => {
    const n = p && zahlAus(p.wert);
    return n ? n * (p.einheit === 'divine' ? kurse?.divine ?? 0 : 1) || undefined : undefined;
  };
  const modText = (id: string): string => (item && modVon(eng, item, id)?.text) ?? id;
  const mitStart = (s: Start): void => {
    const p = inExalted(eingaben[s.id]);
    history.pushState({ auswahl: 'start' }, '');
    setStart(s);
    setOrt([s.ort]);
    setAusgaben(p === undefined ? [] : [p]);
    scrollTo(0, 0);
  };
  const startwahl = item && vergleichen && (
    <Startwahl liste={startliste} abWeiss={abWeiss} wege={wege(abWeiss, startliste, (id) => inExalted(eingaben[id]), kaufpreis)} eingaben={eingaben} kurse={kurse} text={modText} anfangen={mitStart} desecration={plan.markov.nodes.some((n) => n.action?.startsWith('Desecrate'))}
      link={(s) => (handel && basis.league ? startLink(eng, handel, item, ziele, s, basis.league, arten) : null)} arten={arten} setzeArten={setArten}
      setzen={(id, p) => setKauf({ ...(kauf.fuer === kaufFuer(item, ziele) ? kauf : LEER), fuer: kaufFuer(item, ziele), starts: { ...eingaben, [id]: p } })} />
  );
  // Beide Wege stehen zur Wahl, solange noch kein Schritt gemacht ist. Danach gilt der gewählte.
  const frei = item ? freiePlaetze(eng, item, ziele) : { prefixes: 0, suffixes: 0 };
  /** Was der Plan ab diesem Item noch kostet, auch wenn er ab Weiß gerechnet ist. */
  const restVon = (p: Plan): number => (p.ab === undefined ? p.markov.expectedCost : stepFor(eng, p.markov, p.ab)?.nodes[0]?.expectedCost ?? Infinity);
  const preisVon = (g: Genau): number | null => {
    if (!item) return null;
    const p = [plan, zweit].find((x) => x?.markov.routes && x.signatur === signaturVon(item, ziele, preis, g, ersatz));
    if (!p) return null;
    const k = restVon(p) + (p.ab === undefined && p.abWeiss ? preis : 0);
    return Number.isFinite(k) ? k + (p.flux?.preis ?? 0) : null;
  };
  const umstellen = (g: Genau): void => {
    if (!item || g === genau) return;
    if (zweit && zweit.signatur === signaturVon(item, ziele, preis, g, ersatz)) {
      const alt = plan?.flux ? mitFlux : plan;
      arbeiter.current?.terminate(); arbeiter.current = null; setLauf({ art: 'ruht' });
      setPlan(zweit);
      setZweit(alt?.markov.routes ? alt : null);
      if (zweit.ab === undefined) wuerfeln(item, ziele, zweit.signatur, g);
      fluxRechnen(item, ziele, g);
    }
    setGenau(g);
  };
  const wegwahl = item && offen.length > 0 && ort.length === 0 && !start && frei.prefixes + frei.suffixes > 0 && (
    <Wegwahl genau={genau} setzen={umstellen} guenstig={preisVon(false)} passend={preisVon(genau === false ? true : genau)} frei={frei} kurse={kurse} rechnet={lauf.art === 'rechnet'} />
  );
  // Der Flux-Weg lohnt erst, wenn er samt Flux billiger ist.
  const fluxKosten = mitFlux?.flux && mitFlux.signatur === signatur ? mitFlux.markov.expectedCost + mitFlux.flux.preis : Infinity;
  const nurFlux = item && ort.length === 0 && offen.length === 1 && zuViel(item, ziele, genau) === 0 ? fluxFuer(eng, item, ziele) : undefined;
  // Beide Pläne tauschen den Platz, so kommt man mit einem Tipp auch wieder zurück.
  const fluxTauschen = (): void => {
    if (!item || !mitFlux) return;
    setStreuung(null);
    setPlan(mitFlux);
    setMitFlux(plan);
    wuerfeln(item, ziele, mitFlux.signatur, genau, mitFlux.flux);
    scrollTo(0, 0);
  };
  const fluxwahl = nurFlux?.nurNoch && !(plan?.markov.routes && restVon(plan) < nurFlux.preis) ? (
    <div className="fluxwahl">
      <p><b>Es fehlt nur noch {nurFlux.name}, rund {kosten(nurFlux.preis, kurse)}.</b> Er macht aus der anderen Resistenz auf dem Item {nurFlux.art} Resistance. Der Weg darunter ist der ohne Flux.</p>
    </div>
  ) : item && plan?.flux && mitFlux && !mitFlux.flux && mitFlux.signatur === signatur && ort.length === 0 && offen.length > 0 ? (
    <button type="button" className="neben" onClick={fluxTauschen}>Doch ohne {plan.flux.name} craften</button>
  ) : item && plan?.markov.routes && !plan.flux && mitFlux?.flux && lauf.art === 'ruht' && ort.length === 0 && !start && offen.length > 0 && fluxKosten < restVon(plan) * 0.97 && (
    <div className="fluxwahl">
      <p><b>Mit {mitFlux.flux.name} rund {kosten(restVon(plan) - fluxKosten, kurse)} billiger.</b> Unterwegs darf Fire, Cold oder Lightning Resistance kommen, zum Schluss macht der Flux {mitFlux.flux.art} daraus. Zusammen rund {kosten(fluxKosten + (mitFlux.abWeiss ? preis : 0), kurse)}.</p>
      <button type="button" className="neben" onClick={fluxTauschen}>Diesen Weg nehmen</button>
    </div>
  );
  const abWeissBilliger = item && hatFesten(item) && plan?.markov.routes && weissKosten?.sig === signatur && ort.length === 0 && offen.length > 0
    && weissKosten.kosten < restVon(plan) * 0.97 ? weissKosten.kosten : null;
  const weisswahl = item && abWeissBilliger !== null && (
    <div className="fluxwahl">
      <p><b>Mit einer weißen Basis kostet derselbe Wunsch rund {kosten(abWeissBilliger, kurse)}.</b> Das ist weniger als der Weg mit diesem Item.{ersatz === undefined && ' Kannst du so ein Item nachkaufen, trag unten seinen Preis ein, dann darf der Weg es aufgeben.'}</p>
      <button type="button" className="neben" onClick={() => { setAusgaben([]); annehmen(eigenText(eng, item, []), ziele); setGewuenscht(true); scrollTo(0, 0); }}>Weg ab weißer Basis zeigen</button>
    </div>
  );
  const kopfzeile = item && (
    <nav className="kopfzeile" aria-label="Zurück und Zurücksetzen">
      {start ? <button className="klein" onClick={() => history.back()}>Zurück zum Vergleich</button>
        : von && <button className="klein" onClick={() => history.back()}>{von === 'charakter' ? 'Zurück zur Ausrüstung' : 'Zurück zur Auswahl'}</button>}
      {!start && !von && LEISTE === null && <button className="klein" onClick={heim}>Startseite</button>}
      <button className="klein" onClick={zuruecksetzen}>Alles zurücksetzen</button>
      {LEISTE === null && ziele.length > 0 && (craftId
        ? <span className="gesichert" role="status">Gespeichert, läuft mit</span>
        : <button className="klein" onClick={craftSpeichern}>Craft speichern</button>)}
    </nav>
  );
  const gestartet = !start && startwahl && startliste[0] ? (
    <p className="vorab">Vor dem ersten Orb: Eine gekaufte Basis kann den Craft um bis zu {kosten(Math.max(...startliste.map((s) => s.wert)), kurse)} billiger machen.
      {' '}<button type="button" className="textknopf" onClick={() => { const z = document.querySelector('.startwahl'); const d = z?.closest('details'); if (d) d.open = true; z?.scrollIntoView(); }}>Anfänge vergleichen</button>
    </p>
  ) : item && start && ort.length === 1 && item.seltenheit === 'normal' && (
    <p className="gestartet"><b className={start.seltenheit}>{startName(start, modText)}</b> Kauf diese Basis und kopier sie im Spiel mit Strg+Alt+C. Sitzt noch etwas anderes darauf, passt sich der Weg an.</p>
  );
  const ergebnis = item && (
    <Ergebnis eng={eng} item={item} ziele={ziele} genau={genau} offen={rest} hatZiele={ziele.length > 0} gewuenscht={gewuenscht} plan={plan} ort={ort} weiter={weiter} zurueck={zurueck} ausgaben={ausgaben} essenzen={essenzenZu(eng, item, ziele)}
      stand={(rest) => <Zwischenstand ausgaben={ausgaben} rest={rest} kauf={kaufpreis} kurse={kurse} neuZaehlen={() => setAusgaben([])} />} lauf={lauf} kurse={kurse}
      rechnen={rechnen} preis={hatFesten(item) ? ersatz ?? 0 : preis} weniger={wenigerZiele(item, ziele)} setZiele={setZiele}
      kaufLink={handel && basis.league && offen.length > 0 ? handelsLink(eng, handel, item, ziele, basis.league).url : undefined} />
  );
  const auswahlblatt = item && auswahl && (
    <Auswahl eng={eng} item={item} ziele={ziele} seite={auswahl} schliessen={schliessen}
      waehlen={(m) => { setZiele([...ziele, { modId: m.id, tier: startStufe(m, item.level) }]); setGewuenscht(true); schliessen(); }} />
  );

  const zurAusruestung = (
    <button className={item ? 'klein' : 'neben'} onClick={() => { history.pushState({ auswahl: 'charakter' }, ''); setAusruestung(true); scrollTo(0, 0); }}>
      {charaktere[0] ? `Ausrüstung von ${charaktere[0].name}` : 'Charakter importieren'}
    </button>
  );
  const quellen = <>Preise vom {basis.asOf ? new Date(basis.asOf).toLocaleDateString('de-DE') : 'unbekannten Tag'}, {basis.league ?? 'Liga unbekannt'}. Rechenkern: <a href="https://github.com/Dboire9/POE2_HTC" target="_blank" rel="noreferrer">POE2 HTC</a>, AGPL-3.0.{OEFFENTLICH && <> <a href={QUELLTEXT} target="_blank" rel="noreferrer">Quelltext dieser Seite</a>. Gehört nicht zu Grinding Gear Games.</>}</>;
  const gespeicherte = (crafts.length > 0 || geloescht) && <Crafts weg={geloescht} setWeg={setGeloescht} liste={crafts} offen={item ? craftId : null} kurse={kurse} oeffnen={craftOeffnen} setzen={craftsSetzen} />;
  if (ausruestung) return <Ausruestung eng={eng} charaktere={charaktere} pob={pob} pobUpdate={pobUpdate} rechner={rechner} kurse={kurse} handel={handel} liga={basis.league} mitPc={!OEFFENTLICH} speichern={charakterSpeichern} waehlen={teilOeffnen} />;

  if (frage) return <Fragebogen eng={eng} frage={frage} weiter={fragen} fertig={wunschItem} />;

  if (LEISTE !== null) {
    return (
      <main className="leistenblatt">
        {meldung && <p className="warnung" role="alert">{meldung}</p>}
        {!item && !meldung && <><h1>Kopier ein Item</h1><p>Maus über das Item, dann <kbd>Strg</kbd> <kbd>Alt</kbd> <kbd>C</kbd>.</p></>}
        {item && (
          <>
            <section className="schritt" aria-live="polite">{gestartet}{ergebnis}{wegwahl}{fluxwahl}</section>
            {(liste || kaufen || startwahl) && <details className="anderes"><summary>Preis und günstigster Anfang</summary>{startwahl}{liste}{kaufen}</details>}
            {/* Solange nichts gewünscht ist, sind die Wünsche der nächste Handgriff, danach nur noch Beiwerk. */}
            <details className="anderes" key={String(offen.length > 0 || gewuenscht)} open={offen.length === 0 && !gewuenscht}>
              <summary>{item.name}: Wünsche ansehen und ändern</summary>
              <ItemKarte eng={eng} item={item} ziele={ziele} setZiele={setZiele} draufSetzen={draufSetzen} oeffnen={oeffnen} />
            </details>
          </>
        )}
        {kopfzeile}
        {zurAusruestung}
        <p className="fuss"><kbd>Strg</kbd> <kbd>Alt</kbd> <kbd>X</kbd> blendet das Fenster aus und wieder ein.</p>
        {auswahlblatt}
      </main>
    );
  }

  if (hinein) {
    return (
      <main id="hinein" className="leer">
        <h1>Kopier ein Item im Spiel</h1>
        <p>Fahr mit der Maus über das Item und drück <kbd>Strg</kbd> <kbd>Alt</kbd> <kbd>C</kbd>. {verbunden === 'an' ? 'Es geht hier von selbst auf.' : 'Danach hier einfügen.'}</p>
        {meldung && <p className="warnung" role="alert">{meldung}</p>}
        <Einfuegen wert={entwurf} setzen={setEntwurf} annehmen={hereinholen} />
        <h2>Oder such eine weiße Basis</h2>
        <Basissuche eng={eng} waehlen={hereinholen} />
        {OEFFENTLICH && <Anleitung beispiel={() => hereinholen(BEISPIEL)} />}
      </main>
    );
  }

  if (daheim || !item) {
    const zu = (auswahl: string): void => { history.pushState({ auswahl }, ''); setDaheim(false); setMeldung(null); scrollTo(0, 0); };
    return (
      <>
        <Startseite charakter={charaktere[0]} zumCharakter={() => { zu('charakter'); setAusruestung(true); }} zumItem={() => { zu('item'); setHinein(true); }} zumWunsch={() => fragen('art')}
          craft={item && { name: item.name, stand: ziele.length === 0 ? 'Noch nichts gewünscht' : offen.length === 0 ? 'Alle Wünsche sind drauf' : `${ziele.length - offen.length} von ${ziele.length} Mods drauf`, oeffnen: () => { zumTeil(); scrollTo(0, 0); } }}
          meldung={meldung} zurueckholen={vorher && wiederholen}
          unten={<>
            {gespeicherte && <details className="anderes" open={!!geloescht || undefined}><summary>Gespeicherte Crafts ({crafts.length})</summary>{gespeicherte}</details>}
            <Methoden eng={eng} kurse={kurse} />
            <button className="textknopf anmerkknopf" onClick={anmerken}>Fehler oder Wunsch anmerken</button>
            <p className="fuss">{quellen}</p>
          </>} />
        {anmerkblatt}
      </>
    );
  }

  return (
    <>
      <main id="craft" className="flaeche">
        <section className="schritt" aria-live="polite">
          {kopfzeile}
          {meldung && <p className="warnung" role="alert">{meldung}</p>}
          {gestartet}
          {wegwahl}
          {fluxwahl}
          {weisswahl}
          {ergebnis}
          {(startwahl || liste || kaufen) && <details className="anderes preise"><summary>Einkaufsliste, Anfang vergleichen, fertig kaufen</summary>{startwahl}{liste}{kaufen}</details>}
        </section>
        <section className="item">
          <ItemKarte eng={eng} item={item} ziele={ziele} setZiele={setZiele} draufSetzen={draufSetzen} oeffnen={oeffnen} />
          {item.seltenheit === 'normal' && (
            <div className="wege">
              {basis.league && <a href={basisLink(item.basis, basis.league)} target="_blank" rel="noreferrer">Weiße {item.basis} im Handel suchen</a>}
              <Kopieren text={truhensuche([item.basis])} name="Suchtext für die Truhe" />
            </div>
          )}
          {hatFesten(item) ? (
            <label className="zeile">So ein Item mit dem Fractured Mod noch einmal kaufen kostet (leer: du hast nur dieses)
              <span><input inputMode="decimal" value={ersatzText} onChange={(e) => setErsatzText(e.target.value)} /> Exalted</span>
            </label>
          ) : (
            <label className="zeile">Eine weiße Basis kostet dich
              <span><input inputMode="decimal" value={basisPreis} onChange={(e) => setBasisPreis(e.target.value)} /> Exalted</span>
            </label>
          )}
          <button className="klein anmerkknopf" onClick={anmerken}>Fehler oder Wunsch anmerken</button>
          <p className="fuss">
            {OEFFENTLICH ? 'Alles wird in deinem Browser gerechnet, dein Item wird nirgendwohin geschickt.' : verbunden === 'an' ? 'Verbunden: Kopierte Items erscheinen von selbst.' : verbunden === 'ohne-ablage' ? 'Der PC liest gerade keine kopierten Items mit.' : 'Keine Verbindung zum PC. Einfügen geht trotzdem.'}
            {' '}{quellen}
          </p>
        </section>
      </main>
      {auswahlblatt}
      {anmerkblatt}
    </>
  );
}

const QUELLTEXT = 'https://github.com/Hamok84/poe2-crafting';

function Anleitung({ beispiel }: { beispiel: () => void }) {
  return (
    <section className="anleitung">
      <button className="klein" onClick={beispiel}>Erst mit einem Beispiel ausprobieren</button>
      <h2>So geht es</h2>
      <ol className="weg">
        <li><b>Item kopieren und oben einfügen</b><span>Das Spiel muss auf Englisch stehen. Auch eine weiße Basis geht.</span></li>
        <li><b>Antippen, was noch drauf soll</b><span>Was auf dem Item ist, bleibt. Mods, die weg dürfen, stellst du auf „egal“.</span></li>
        <li><b>Den angezeigten Schritt im Spiel machen</b><span>Du siehst Orb, Omen, Chance und die Kosten bis zum fertigen Item.</span></li>
        <li><b>Item wieder kopieren und einfügen</b><span>Dann kommt der nächste Schritt. Du kannst auch antippen, was passiert ist.</span></li>
      </ol>
      <p>Unter Windows geht es ohne Einfügen: <a href={`${QUELLTEXT}/releases/latest/download/PoE2-Crafting-Windows.zip`}>Windows-Version herunterladen</a>, entpacken und „PoE2-Crafting starten“ doppelklicken. Kopierte Items erscheinen dann von selbst.</p>
      <p className="leise">Die Kosten sind Durchschnittswerte, mit Pech wird es deutlich teurer. Es geht nur Ausrüstung, keine Juwelen, Charms, Tablets oder Uniques. Eingesetzte Runen werden nicht mitgerechnet.</p>
      <p className="leise">Rechenkern: <a href="https://github.com/Dboire9/POE2_HTC" target="_blank" rel="noreferrer">POE2 HTC</a>, AGPL-3.0. <a href={QUELLTEXT} target="_blank" rel="noreferrer">Quelltext dieser Seite</a>. Gehört nicht zu Grinding Gear Games.</p>
    </section>
  );
}

function Einfuegen({ wert, setzen, annehmen }: { wert: string; setzen: (s: string) => void; annehmen: (s: string) => void }) {
  return (
    <form className="einfuegen" onSubmit={(e) => { e.preventDefault(); annehmen(wert); }}>
      <label htmlFor="text">Item-Text</label>
      <textarea id="text" rows={5} value={wert} placeholder="Item Class: Boots …" spellCheck={false}
        onChange={(e) => setzen(e.target.value)}
        onPaste={(e) => {
          const t = e.clipboardData.getData('text');
          if (/^\s*(Item Class|Gegenstandsklasse):/.test(t)) { e.preventDefault(); setzen(t); annehmen(t); }
        }} />
      <button className="haupt" disabled={!wert.trim()}>Item lesen</button>
    </form>
  );
}

function ItemKarte({ eng, item, ziele, setZiele, draufSetzen, oeffnen }: {
  eng: Engine; item: GelesenesItem; ziele: readonly Ziel[]; setZiele: (z: readonly Ziel[]) => void; draufSetzen: (z: Ziel, drauf: boolean, fest?: boolean) => void; oeffnen: (s: Seite) => void;
}) {
  // Ein im Spiel kopiertes Item weiß selbst, was drauf ist. Nur ein beschriebenes fragt danach.
  const hand = vonHand(item);
  const mods = useMemo(() => new Map([...ziele, ...item.mods].map((z) => [z.modId, modVon(eng, item, z.modId)])), [eng, item, ziele]);
  const gruppe = (s: Seite, name: string) => {
    const drin = ziele.filter((z) => mods.get(z.modId)?.type === s);
    const egal = item.mods.filter((m) => m.seite === s && !ziele.some((z) => z.modId === m.modId));
    return (
      <section>
        <h3>{name}</h3>
        <ul className="mods">
          {drin.map((z) => {
            const mod = mods.get(z.modId)!;
            const da = item.mods.find((m) => m.modId === z.modId);
            const ok = erfuellt(item, z);
            return (
              <li key={z.modId} className={ok ? 'da' : 'fehlt'}>
                <div className="modtext">
                  <span>{da ? da.zeile : modTextAtTier(mod, z.tier)}</span>
                  <small>{ok && da?.fest ? 'fractured, sitzt für immer fest' : ok && hand ? 'schon drauf, bleibt' : ok ? 'auf dem Item, bleibt' : da ? `auf dem Item, aber nur Stufe ${da.tier}` : `fehlt noch${QUELLE[mod.source] ?? ''}`}</small>
                  {ok && da && z.tier === da.tier && schwach(mod, da, item.level) && (
                    <button className="textknopf" onClick={() => setZiele(ziele.map((x) => (x === z ? { ...x, tier: startStufe(mod, item.level) } : x)))}>Schwach, auf T{startStufe(mod, item.level)} anheben</button>
                  )}
                </div>
                <select aria-label={`Mindeststufe für ${kurzname(mod.text)}`} value={z.tier}
                  onChange={(e) => (hand && da ? draufSetzen({ ...z, tier: Number(e.target.value) }, true, da.fest) : setZiele(ziele.map((x) => (x === z ? { ...x, tier: Number(e.target.value) } : x))))}>
                  {mod.tiers.filter((t) => t.ilvl <= item.level || t.display === z.tier).map((t) => (
                    <option key={t.display} value={t.display}>{`T${t.display}${t.display === 1 || (hand && da) ? '' : '+'}${t.range ? `  ${t.range}` : ''}`}</option>
                  ))}
                </select>
                {!da?.fest && (
                  <button className="klein" aria-label={`${kurzname(mod.text)} ${da ? 'ist egal' : 'streichen'}`}
                    onClick={() => setZiele(ziele.filter((x) => x !== z))}>{da ? 'egal' : 'weg'}</button>
                )}
                {hand && <Drauf name={kurzname(mod.text)} an={!!da} fest={da?.fest === true} setzen={(an, fest) => draufSetzen(z, an, fest)} />}
              </li>
            );
          })}
          {egal.map((m) => (
            <li key={m.modId} className={m.fest ? 'egal bleibt' : 'egal'}>
              <div className="modtext"><span>{m.zeile}</span><small>{m.fest ? 'fractured, geht nicht mehr herunter' : 'egal, darf verschwinden'}</small></div>
              {drin.length < 3 && <button className="klein" onClick={() => setZiele([...ziele, { modId: m.modId, tier: m.tier }])}>behalten</button>}
            </li>
          ))}
        </ul>
        {drin.length < 3
          ? <button className="dazu" onClick={() => oeffnen(s)}>{name} dazu wünschen</button>
          : <p className="voll">Alle drei Plätze vergeben. Stell einen auf „egal“, um etwas anderes zu wünschen.</p>}
      </section>
    );
  };
  return (
    <div className={`karte ${item.seltenheit}`}>
      <header>
        <h2>{item.name}</h2>
        <p>{item.name === item.basis ? '' : `${item.basis}, `}{SELTENHEIT[item.seltenheit]}, Item-Level {item.level}</p>
      </header>
      {/* Bei einem beschriebenen Item steht die Stufe fest, da gibt es nichts zu schätzen. */}
      {!handgemacht(item) && item.hinweise.map((h) => <p key={h} className="warnung">{h}</p>)}
      {gruppe('prefix', 'Präfix')}
      {gruppe('suffix', 'Suffix')}
    </div>
  );
}

const QUELLE: Partial<Record<EngineMod['source'], string>> = {
  essence: ', nur per Essence', perfect: ', nur per Perfect Essence', alloy: ', nur per Alloy', desecrated: ', nur per Desecration',
};

function Auswahl({ eng, item, ziele, seite, waehlen, schliessen }: {
  eng: Engine; item: GelesenesItem; ziele: readonly Ziel[]; seite: Seite; waehlen: (m: EngineMod) => void; schliessen: () => void;
}) {
  const [suche, setSuche] = useState('');
  const alle = useMemo(() => waehlbar(eng, item, ziele, seite), [eng, item, ziele, seite]);
  const treffer = alle.filter((m) => passt(suche, m.text));
  const feld = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (matchMedia('(pointer: fine)').matches) feld.current?.focus();
    const taste = (e: KeyboardEvent): void => { if (e.key === 'Escape') schliessen(); };
    addEventListener('keydown', taste);
    return () => removeEventListener('keydown', taste);
  }, []);
  return (
    <div className="auswahl" role="dialog" aria-modal="true" aria-label={seite === 'prefix' ? 'Präfix wählen' : 'Suffix wählen'}
      onClick={(e) => { if (e.target === e.currentTarget) schliessen(); }}>
      <div className="blatt">
        <h2>Welches {seite === 'prefix' ? 'Präfix' : 'Suffix'} soll drauf?</h2>
        <ul>
          {treffer.map((m) => (
            <li key={m.id}><button onClick={() => waehlen(m)}>
              <span>{kurzname(m.text)}</span>
              <small>{m.tiers.length > 1 ? `${m.tiers.length} Stufen` : 'eine Stufe'}{QUELLE[m.source] ?? ''}</small>
            </button></li>
          ))}
          {treffer.length === 0 && <li className="nichts">Kein Mod mit „{suche}“ passt hier. Versuch es mit „kälte“ oder wie im Spiel mit „cold resistance“.</li>}
        </ul>
        <input ref={feld} type="search" value={suche} onChange={(e) => setSuche(e.target.value)} placeholder="Suchen, z. B. Kälteresistenz" aria-label="Mod suchen" />
      </div>
    </div>
  );
}

function Ergebnis({ eng, item, ziele, genau, offen, hatZiele, gewuenscht, plan, ort, weiter, zurueck, ausgaben, essenzen, stand, lauf, kurse, rechnen, preis, kaufLink, weniger, setZiele }: {
  eng: Engine; item: GelesenesItem; ziele: readonly Ziel[]; genau: Genau; offen: number; hatZiele: boolean; gewuenscht: boolean; plan: Plan | null; ort: readonly string[];
  weiter: (nach: string) => void; zurueck: () => void; ausgaben: readonly number[]; essenzen: readonly string[]; stand: (rest: number) => ReactNode; lauf: Lauf; kurse: Kurse | undefined; rechnen: (s: Stufe) => void; preis: number; kaufLink: string | undefined;
  weniger: readonly Ziel[] | null; setZiele: (z: readonly Ziel[]) => void;
}) {
  const m = plan?.markov;
  const start = m?.nodes.find((n) => n.isStart)?.key;
  const hier = ort.at(-1) ?? plan?.ab ?? start;
  const schritt = useMemo(() => (m && hier ? stepFor(eng, m, hier) : null), [eng, m, hier]);
  const weg = useMemo(() => {
    if (!m || !hier) return [];
    const r = hier === start ? m : routeFor(eng, m, hier);
    return r ? mainLine(r).steps : [];
  }, [eng, m, hier, start]);

  const gekostet = ausgaben.length > 0 && <p>Gekostet hat es rund {kosten(ausgaben.reduce((s, x) => s + x, 0), kurse)} in {ausgaben.length} {ausgaben.length === 1 ? 'Schritt' : 'Schritten'}.</p>;
  // Qualität auf Ringen und Amuletten verstärkt Mods einer Sorte. In den Craft-Kosten steckt sie nicht.
  const sorten = katalysatoren(eng, item, ziele);
  const beste = sorten.filter((k) => k.mods.length === sorten[0]!.mods.length);
  const modName = (id: string): string => kurzname(modVon(eng, item, id)?.text ?? id);
  const veredeln = beste.length > 0 && (
    <p className="veredeln">Zum Schluss Qualität drauf, bis 20 %: {beste.slice(0, 3).map((k) => `${k.name} verstärkt ${k.mods.map(modName).join(' und ')}`).join('. Oder: ')}. Es geht nur eine Sorte, eine andere ersetzt sie.</p>
  );
  const balken = lauf.art === 'rechnet' && (
    <p className="rechnet"><progress value={lauf.anteil} max={1} aria-label="Fortschritt der Rechnung" />{lauf.stufe === 'kurz' ? 'Rechnet …' : 'Rechnet genauer. Das dauert bis zu einer Minute …'}</p>
  );

  if (offen === 0 && ort.length === 0 && gewuenscht && hatZiele) return <><h1>Fertig</h1><p>Alle Wünsche sind auf dem Item. Hör hier auf.</p>{gekostet}{veredeln}</>;
  if (offen === 0 && ort.length === 0) {
    return hatZiele || item.mods.length === 0
      ? <><h1>Was soll auf das Item?</h1><p>{item.mods.length > 0 ? 'Alles, was drauf ist, bleibt. Stell Mods auf „egal“, die weg dürfen, und wünsch dir, was fehlt.' : 'Wünsch dir ein Präfix oder Suffix.'} Der Weg erscheint dann hier.</p></>
      : <><h1>Was soll auf das Item?</h1><p>Bisher ist alles egal. Wünsch dir mindestens einen Mod.</p></>;
  }
  if (lauf.art === 'fehler') return <><h1>Kein Weg gefunden</h1><p>{lauf.text}</p></>;
  if (!plan || !m) return <><h1>Suche den günstigsten Weg</h1>{balken || <p>Gleich …</p>}</>;

  if (!schritt) {
    // Ohne fertigen Plan bleibt der einfache feste Ablauf aus dem zweiten Rechner.
    const ablauf = plan.wege.frontier[0];
    const fest = ablauf?.steps.length ? ablauf : undefined; // ein leerer Ablauf ist keiner, auch wenn er „100 %“ meldet
    const mindestens = !fest && m.bound === 'lower' && m.expectedCost > 0 ? m.expectedCost : undefined;
    const zuGross = m.stoppedEarly || (m.applicable && m.feasible);
    return (
      <>
        <h1>{fest ? 'Ein fester Ablauf, noch nicht der beste' : balken ? 'Suche den günstigsten Weg' : mindestens ? `Das kostet mindestens ${kosten(mindestens, kurse)}` : zuGross ? 'Noch keine Antwort' : 'Kein Weg gefunden'}</h1>
        {balken || (zuGross
          ? <>
              <p>{mindestens ? 'Je mehr gute Mods bleiben sollen, desto öfter geht unterwegs einer verloren. Kaufen oder weniger behalten ist hier meist günstiger.' : 'Das Ziel ist zu groß für die kurze Rechnung.'}</p>
              {weniger && <button className="haupt" onClick={() => setZiele(weniger)}>Nur die zwei besten Mods behalten</button>}
              {plan.stufe !== 'lang' && <button className={weniger ? 'neben' : 'haupt'} onClick={() => rechnen('lang')}>Länger rechnen, bis zu 10 Minuten</button>}
            </>
          : <p>{grund(m.reason)}</p>)}
        {fest && (
          <>
            <p>Klappt in {prozent(fest.probability)} der Versuche, ein Versuch kostet rund {kosten(fest.perAttempt, kurse)}.</p>
            <ol className="weg">{fest.steps.map((s) => <li key={s.n}><b>{s.label}</b><span>{s.target}</span><em>{prozent(s.prob)}</em></li>)}</ol>
          </>
        )}
      </>
    );
  }

  const knoten = schritt.nodes[0]!;
  if (knoten.isGoal && plan.flux && offen > 0) {
    const f = plan.flux;
    return <><h1><span className="jetzt">Als Letztes</span> {f.name}</h1><p>Er macht aus der anderen Resistenz {f.art} Resistance. Ist {f.art} in deiner Stufe schon drauf, brauchst du ihn nicht und bist fertig. Sitzen zwei andere Resistenzen drauf, trifft er zufällig eine davon.</p>{gekostet}{veredeln}{ort.length > 0 && <button className="klein" onClick={zurueck}>Einen Schritt zurück</button>}</>;
  }
  if (knoten.isGoal) {
    return <><h1>Fertig</h1><p>Alle Wünsche sind auf dem Item. Hör hier auf.</p>{gekostet}{veredeln}{ort.length > 0 && <button className="klein" onClick={zurueck}>Einen Schritt zurück</button>}</>;
  }
  const h = schrittFuer(eng, item.baseId, knoten.action ?? '', knoten.actionCost ?? 0);
  const kategorie = eng.data.bases.get(item.baseId)?.category ?? '';
  const orb = orbName(h, kategorie, essenzen);
  const nach = new Map<string, EnginePolicyNode>(schritt.nodes.map((n) => [n.key, n]));
  const kanten = [...schritt.edges].sort((a, b) => (knoten.keepsOne
    ? (nach.get(a.to)?.expectedCost ?? Infinity) - (nach.get(b.to)?.expectedCost ?? Infinity)
    : b.prob - a.prob));
  const besser = schritt.edges.filter((k) => {
    const z = nach.get(k.to);
    return z !== undefined && z.key !== knoten.key && (z.isGoal || z.expectedCost < knoten.expectedCost - 1e-9);
  }).reduce((s, k) => s + k.prob, 0);
  // Mit Echoes: Angebote, die schlechter sind als ein bezahlter neuer Wurf.
  const schwelle = h.omen.includes('Omen of Abyssal Echoes') ? knoten.rerollAbove : undefined;
  const schlechte = schwelle === undefined ? [] : kanten.filter((k) => (nach.get(k.to)?.expectedCost ?? 0) > schwelle).slice(0, 3).map((k) => ausgang(knoten, nach.get(k.to), k));
  // Teure Schritte über dem Preis der Basis sind der Moment, in dem man vorher nachdenken will.
  const jeVersuch = knoten.actionCost ?? (h.neuAnfangen ? preis : 0);
  // Vor dem ersten Orb will man den Plan sehen, mitten im Craft den nächsten Schritt.
  const danachPerfect = h.orb.includes('Regal') && weg.some((s) => s.action.startsWith('Perfect Essence'));
  const namen = m.nodes.map((n) => n.action ?? '');
  const geschaetzt = [
    m.assumedOdds && 'Desecration', namen.some((n) => n.includes('Catalysing')) && 'Omen of Catalysing Exaltation',
    namen.includes('Fracturing Orb') && 'Fracturing Orb', namen.includes('Orb of Alchemy') && 'Orb of Alchemy',
  ].filter((x) => x !== false && x !== undefined);
  const ganzerWeg = weg.length > 1 && (
    <details className="ganzerweg" key={String(ort.length === 0)} open={ort.length === 0 && LEISTE === null}>
      <summary>Alle Schritte, wenn es gut läuft ({weg.length})</summary>
      <ol className="weg">
        {weg.map((s, i) => {
          const g = schrittFuer(eng, item.baseId, s.action, s.node.actionCost ?? 0);
          return <li key={i}><b>{orbName(g, kategorie, essenzen)}{g.omen.length || g.katalysator ? ` mit ${[...g.omen, ...(g.katalysator ? [`20 % Qualität (${g.katalysator.name})`] : [])].join(' und ')}` : ''}</b><span>{s.changes.gained.length ? `soll bringen: ${s.changes.gained.map(kurzname).join(' und ')}` : 'macht Platz oder bereitet vor'}</span><em>{prozent(s.advance)}</em></li>;
        })}
      </ol>
      {veredeln}
    </details>
  );

  return (
    <>
      <h1><span className="jetzt">{ort.length ? 'Als Nächstes' : 'Zuerst'}</span> {orb}</h1>
      {h.vorher && <p className="omen">{h.vorher}</p>}
      {h.omen.length > 0 && <p className="omen">Vorher aktivieren: {h.omen.join(' und ')}</p>}
      <p>{h.wie}{danachPerfect ? ' Den braucht es hier: Die Perfect Essence danach geht nur auf ein seltenes Item, nicht auf ein blaues.' : ''}</p>
      <dl className="zahlen">
        <div><dt>Dieser Schritt</dt><dd>{kosten(jeVersuch, kurse)}</dd></div>
        <div><dt>Bringt dich näher</dt><dd>{haeufig(besser)}</dd></div>
        <div><dt>Bis fertig im Schnitt</dt><dd>{kostenMitGrenze({ expectedCost: knoten.expectedCost + (plan.flux?.preis ?? 0), bound: m.bound }, kurse)}</dd></div>
      </dl>
      {stand(knoten.expectedCost + (plan.flux?.preis ?? 0))}
      {ort.length === 0 && kaufLink && knoten.expectedCost >= (kurse?.divine ?? Infinity) && (
        <p>Das wird teuer. <a href={kaufLink} target="_blank" rel="noreferrer">Sieh vorher nach, was das fertige Item kostet.</a></p>
      )}
      {balken}
      {schlechte.length > 0 && <p>Neu würfeln nur, wenn alle drei Angebote so ausgehen: {schlechte.join('; ')}.</p>}
      {ganzerWeg}
      <h2>{knoten.keepsOne ? 'Nimm von den drei Angeboten das, was hier am weitesten oben steht' : 'Danach'}</h2>
      <ul className="ausgaenge">
        {kanten.slice(0, 7).map((k) => {
          const z = nach.get(k.to);
          return (
            <li key={k.to}><button className={z?.isGoal ? 'ziel' : k.regress ? 'schlecht' : ''} onClick={() => weiter(k.to)}>
              <span>{h.neuAnfangen ? 'Neue Basis liegt bereit' : ausgang(knoten, z, k)}</span><em>{prozent(k.prob)}</em>
            </button></li>
          );
        })}
      </ul>
      <p className="leise">{h.neuAnfangen ? 'Kopier die neue Basis' : 'Kopier das Item wieder'} mit Strg+Alt+C, oder tipp oben an, was passiert ist.</p>
      {plan.ohneForgemarks && !balken && <p className="leise">Gerechnet ohne Forgemarks und Fracturing Orb, mit ihnen wird die Rechnung nicht fertig. Vielleicht geht es damit noch günstiger.{plan.stufe !== 'lang' && ort.length === 0 && <> <button type="button" className="textknopf" onClick={() => rechnen('lang')}>Mit beiden länger rechnen, bis zu 10 Minuten</button></>}</p>}
      {genau && ort.length > 0 && <p className="leise">Weg: genau dein Item, {genau === 'prefix' ? 'freie Präfixe bleiben leer' : genau === 'suffix' ? 'freie Suffixe bleiben leer' : 'freie Plätze bleiben leer'}.</p>}
      {geschaetzt.length > 0 && <p className="leise">Geschätzt sind die Chancen bei {geschaetzt.join(', ')}. Das Spiel veröffentlicht sie nicht.</p>}
      {plan.flux && <p className="leise">Zum Schluss macht {plan.flux.name} für {kosten(plan.flux.preis, kurse)} aus Fire, Cold oder Lightning die gewünschte Resistenz. Der Preis ist oben mitgezählt.</p>}
      {ort.length > 0 && <button className="klein" onClick={zurueck}>Einen Schritt zurück</button>}
    </>
  );
}

function Kaufen({ url, ungenau, wert, einheit, setzen }: { url: string; ungenau: boolean; wert: string; einheit: Kauf['einheit']; setzen: (wert: string, einheit: Kauf['einheit']) => void }) {
  return (
    <section className="kaufen">
      <h2>Erst prüfen, ob es das fertig zu kaufen gibt</h2>
      <p>Nimm einen Preis aus der Mitte der Liste. Die billigsten Angebote sind oft Lockpreise.{ungenau ? ' Ein Mod lässt sich nicht genau suchen, sieh dir die Treffer an.' : ''}</p>
      <div className="kaufzeile">
        <a className="neben" href={url} target="_blank" rel="noreferrer">Fertiges Item suchen</a>
        <input inputMode="decimal" value={wert} onChange={(e) => setzen(e.target.value, einheit)} placeholder="Preis" aria-label="Preis des fertigen Items" />
        <select value={einheit} onChange={(e) => setzen(wert, e.target.value as Kauf['einheit'])} aria-label="Währung">
          <option value="divine">Divine</option><option value="exalted">Exalted</option>
        </select>
      </div>
      <p>Trag den Preis ein, dann sagt dir jeder Schritt, ob Weitermachen noch lohnt.</p>
    </section>
  );
}
