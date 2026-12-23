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
import { Fragebogen, type Frage } from './Fragebogen.tsx';
import { Basissuche, Einkaufsliste, Kopieren, Zwischenstand } from './Fuehrung.tsx';
import { Startwahl, startName, type Preiseingabe } from './Startwahl.tsx';
import { startLink, starts, wege, type Start } from './start.ts';
import { basisLink, einkauf, passt, schrittFuer, truhensuche, type Posten } from './suche.ts';
import {
  alsItem, auftrag, erfuellt, essenzenZu, handelsLink, liesItem, modVon, schwach, startStufe, waehlbar, wenigerZiele, zieleAus,
  type GelesenesItem, type Seite, type Stufe, type Ziel,
} from './logik.ts';
import { ausgang, grund, haeufig, handgriff, kosten, orbName, kostenMitGrenze, kurzname, prozent, SELTENHEIT, type Kurse } from './deutsch.ts';

/** `craft`: dieselbe Basis mit denselben Wünschen, egal ob das Item noch weiß ist. */
interface Plan { readonly signatur: string; readonly craft: string; readonly abWeiss: boolean; readonly markov: EngineMarkovResult; readonly wege: EngineResult; readonly stufe: Stufe }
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
interface Wunsch { von: string; text: string; ziele: Ziel[]; gewuenscht: boolean; kauf?: Kauf; zeit: number }
/** Vom Server kommt ein Charakter so, wie das Spiel ihn nennt, oder schon zerlegt aus einem Code. */
interface Ablage { zeit: number; spiel?: SpielCharakter; fertig?: Charakter }
const CHARAKTERE = 'poe2-crafting.charaktere';
const ansicht = (): string | undefined => (history.state as { auswahl?: string } | null)?.auswahl;
const FRAGE = 'frage-';
/** Welche Frage des Fragebogens der Verlauf gerade zeigt. */
const frageJetzt = (): Frage | null => (ansicht()?.startsWith(FRAGE) ? ansicht()!.slice(FRAGE.length) as Frage : null);
interface Gespeichert { text?: string; ziele?: Ziel[]; gewuenscht?: boolean; kauf?: Kauf; ausgaben?: number[]; basisPreis?: string; entwurf?: string }
const gespeichert = ((): Gespeichert => {
  try { return JSON.parse(localStorage.getItem(SPEICHER) ?? '{}') as Gespeichert; } catch { return {}; }
})();

const zahlAus = (s: string): number | undefined => {
  const n = Number(s.trim().replace(',', '.'));
  return s.trim() !== '' && Number.isFinite(n) && n >= 0 ? n : undefined;
};

const signaturVon = (item: GelesenesItem, ziele: readonly Ziel[], basisPreis: number): string =>
  JSON.stringify([item.baseId, item.level, ziele, item.seltenheit === 'normal' ? basisPreis : 0]);
const craftVon = (item: GelesenesItem, ziele: readonly Ziel[]): string => JSON.stringify([item.baseId, item.level, ziele]);
/** Ein Plan ab Weiß gilt weiter, wenn aus der weißen Basis ein blaues oder seltenes Item geworden ist. */
const gilt = (plan: Plan | null, item: GelesenesItem, ziele: readonly Ziel[], signatur: string): boolean =>
  plan !== null && (plan.signatur === signatur || (plan.abWeiss && plan.markov.routes !== undefined && item.seltenheit !== 'normal' && plan.craft === craftVon(item, ziele)));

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
  const [kauf, setKauf] = useState<Kauf>(gespeichert.kauf ?? LEER);
  const [ausgaben, setAusgaben] = useState<readonly number[]>(LEISTE === null ? gespeichert.ausgaben ?? [] : []) /* die Leiste zählt je Sitzung, sonst hängt der vorige Craft noch dran */;
  const [streuung, setStreuung] = useState<{ sig: string; posten: Posten[]; prozente: readonly number[] } | null>(null);
  const [meldung, setMeldung] = useState<string | null>(null);
  const [basisPreis, setBasisPreis] = useState(gespeichert.basisPreis ?? '1');
  const [plan, setPlan] = useState<Plan | null>(null);
  const [ort, setOrt] = useState<readonly string[]>([]);
  const [lauf, setLauf] = useState<Lauf>({ art: 'ruht' });
  /** Die gekaufte Basis, mit der der Craft beginnt, statt mit einer weißen. */
  const [start, setStart] = useState<Start | null>(null);
  const [auswahl, setAuswahl] = useState<Seite | null>(null);
  const [anhang, setAnhang] = useState<string | null>(null);
  const [verbunden, setVerbunden] = useState<'an' | 'aus' | 'ohne-ablage'>('aus');
  /** Die Ausrüstung ist eine eigene Ansicht. Der Verlauf des Browsers merkt sich, woher man kam. */
  const [ausruestung, setAusruestung] = useState(ansicht() === 'charakter');
  const [frage, setFrage] = useState<Frage | null>(LEISTE === null ? frageJetzt() : null);
  const [charaktere, setCharaktere] = useState<readonly Charakter[]>(() => {
    if (!OEFFENTLICH) return [];
    try { return JSON.parse(localStorage.getItem(CHARAKTERE) ?? '[]') as Charakter[]; } catch { return []; }
  });
  const [pob, setPob] = useState(false);
  const arbeiter = useRef<Worker | null>(null);
  const wuerfler = useRef<Worker | null>(null);

  useEffect(() => {
    loadEngine().then(setEng, () => setLadefehler(true));
    loadGearTrade().then(setHandel, () => undefined);
  }, []);

  // ── Ein Item kommt herein, kopiert im Spiel oder von Hand eingefügt ────────
  const jetzt = useRef({ item, ziele, plan, text, ort, basisPreis, start });
  jetzt.current = { item, ziele, plan, text, ort, basisPreis, start };

  /** Ein Schritt ist gemacht: seine Kosten zählen, und der Plan steht beim neuen Zustand. */
  const weiter = useCallback((nach: string | null) => {
    const { plan: p, ort: o, basisPreis: b } = jetzt.current;
    if (!eng || !p) return;
    const hier = o.at(-1) ?? p.markov.nodes.find((n) => n.isStart)?.key;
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
    setText(neu);
    setItem(l.item);
    setEntwurf('');
    setAuswahl(null);
    if (alteZiele) { setZiele(alteZiele); setMeldung(null); return; }
    const gleicheBasis = vorher.item?.baseId === l.item.baseId;
    const hatWunsch = vorher.item !== null && vorher.ziele.some((z) => !erfuellt(vorher.item!, z));
    if (gleicheBasis && (hatWunsch || vorher.plan)) {
      if (!hatWunsch && veraendert) setAusgaben([]); // das vorige Item war fertig, jetzt kommt das nächste
      // Dasselbe Ziel, neuer Zustand: im fertigen Plan nachschlagen, statt neu zu rechnen.
      // Ein Essence-Mod, den niemand wollte, belegt den einen Essence-Platz. Das kennt der alte Plan nicht.
      const essence = l.item.mods.some((m) => /^(essence|perfect)$/.test(modVon(eng, l.item, m.modId)?.source ?? '') && !vorher.ziele.some((z) => z.modId === m.modId));
      if (vorher.plan && !essence) {
        const wo = locateItem(eng, vorher.plan.markov, alsItem(l.item));
        if (wo.ok && wo.level === undefined) {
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
    setAusgaben([]);
    setPlan(null);
    setGewuenscht(false);
    setZiele(zieleAus(l.item));
    setMeldung(null);
  }, [eng, weiter]);

  // ── Charakter ──────────────────────────────────────────────────────────────
  const charaktereHolen = useCallback(async () => {
    const d = await fetch('/charaktere').then((r) => r.json()) as { pob: boolean; liste: Ablage[] };
    setPob(d.pob);
    setCharaktere(d.liste.flatMap((a) => (a.fertig ? [a.fertig] : a.spiel ? [ausSpiel(a.spiel, a.zeit)] : [])));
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
  const zumTeil = (): void => { if (ansicht() === 'charakter' || frageJetzt()) history.pushState({ auswahl: 'teil' }, ''); setAusruestung(false); setFrage(null); };
  /** Ein Teil aus der Ausrüstung ist immer ein neuer Craft, auch wenn die Basis dieselbe ist wie eben. */
  const teilOeffnen = (t: string): void => {
    const l = eng && liesItem(eng, t);
    if (!l || !l.ok) return;
    setAusgaben([]); setPlan(null); setOrt([]); setGewuenscht(false); setKauf(LEER);
    annehmen(t, zieleAus(l.item));
    zumTeil();
    scrollTo(0, 0);
  };

  const fragen = (f: Frage): void => { history.pushState({ auswahl: FRAGE + f }, ''); setFrage(f); scrollTo(0, 0); };
  /** Das Wunsch-Item aus dem Fragebogen: eine weiße Basis, auf der noch alles fehlt. */
  const wunschItem = (t: string, z: readonly Ziel[]): void => {
    if (!eng || !liesItem(eng, t).ok) return;
    setAusgaben([]); setPlan(null); setOrt([]); setKauf(LEER);
    annehmen(t, z);
    setGewuenscht(true);
    zumTeil();
    scrollTo(0, 0);
  };

  // ── Dieselben Wünsche auf Handy, Browser und Leiste ─────────────────────────
  const zuletztGeteilt = useRef('');
  const uebernehmen = useCallback((w: Wunsch) => {
    if (w.von === ICH) return;
    zuletztGeteilt.current = JSON.stringify([w.text, w.ziele, w.gewuenscht, w.kauf ?? LEER]);
    setKauf(w.kauf ?? LEER);
    const da = jetzt.current;
    const gleich = JSON.stringify(da.ziele) === JSON.stringify(w.ziele);
    if (w.text !== da.text || !da.item) annehmen(w.text, gleich && da.item ? undefined : w.ziele);
    else if (!gleich) setZiele(w.ziele);
    setGewuenscht(w.gewuenscht);
  }, [annehmen]);
  useEffect(() => {
    if (OEFFENTLICH || !item) return;
    const neu = JSON.stringify([text, ziele, gewuenscht, kauf]);
    if (neu === zuletztGeteilt.current) return;
    zuletztGeteilt.current = neu;
    fetch('/wunsch', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ von: ICH, text, ziele, gewuenscht, kauf }) }).catch(() => undefined);
  }, [item, text, ziele, gewuenscht, kauf]);

  // Beim Öffnen den letzten Stand wiederherstellen.
  const wiederhergestellt = useRef(false);
  useEffect(() => {
    if (!eng || wiederhergestellt.current) return;
    wiederhergestellt.current = true;
    if (gespeichert.text && LEISTE === null) {
      zuletztGeteilt.current = JSON.stringify([gespeichert.text, gespeichert.ziele ?? [], gespeichert.gewuenscht ?? false, gespeichert.kauf ?? LEER]);
      annehmen(gespeichert.text, gespeichert.ziele);
    }
  }, [eng, annehmen]);

  useEffect(() => {
    try { localStorage.setItem(SPEICHER, JSON.stringify({ text, ziele, gewuenscht, kauf, ausgaben, basisPreis, entwurf })); } catch { /* voller Speicher: dann eben ohne */ }
  }, [text, ziele, gewuenscht, kauf, ausgaben, basisPreis, entwurf]);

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
      if (l && l.zeit > (d.wunsch?.zeit ?? 0) && Date.now() - l.zeit < 120_000) setTimeout(() => annehmen(l.text), d.wunsch ? 60 : 0);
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
  const offen = item ? ziele.filter((z) => !erfuellt(item, z)) : [];
  const signatur = item ? signaturVon(item, ziele, preis) : '';

  /** Den fertigen Plan im Hintergrund durchwürfeln: daraus kommen Einkaufsliste und Streuung. */
  const wuerfeln = useCallback((i: GelesenesItem, z: readonly Ziel[], sig: string) => {
    if (!eng) return;
    wuerfler.current?.terminate();
    const w = new Worker(new URL('./rechner.worker.ts', import.meta.url), { type: 'module' });
    wuerfler.current = w;
    w.onmessage = (e: MessageEvent<Antwort>) => {
      const a = e.data;
      if (a.art === 'bereit') { w.postMessage({ ...auftrag(eng, i, z, preis, 'normal'), playOut: true }); return; }
      if (a.art === 'fortschritt') return;
      w.terminate();
      if (a.art !== 'fertig' || a.ergebnis.kind === 'method') return;
      const r = a.ergebnis.markov.replay;
      if (r) setStreuung({ sig, posten: einkauf(eng, i.baseId, r, essenzenZu(eng, i, z), i.seltenheit === 'normal' ? preis : null), prozente: r.costPercentiles });
    };
  }, [eng, preis]);

  const rechnen = useCallback((stufe: Stufe) => {
    const { item: i, ziele: z } = jetzt.current;
    if (!eng || !i) return;
    arbeiter.current?.terminate();
    const w = new Worker(new URL('./rechner.worker.ts', import.meta.url), { type: 'module' });
    arbeiter.current = w;
    const sig = signaturVon(i, z, preis);
    setLauf({ art: 'rechnet', anteil: 0, stufe });
    const fertig = (l: Lauf): void => { w.terminate(); if (arbeiter.current === w) { arbeiter.current = null; setLauf(l); } };
    w.onerror = () => fertig({ art: 'fehler', text: 'Die Rechnung ist abgebrochen.' });
    w.onmessage = (e: MessageEvent<Antwort>) => {
      const a = e.data;
      if (a.art === 'bereit') { w.postMessage(auftrag(eng, i, z, preis, stufe)); return; }
      if (a.art === 'fortschritt') { setLauf({ art: 'rechnet', anteil: a.anteil, stufe }); return; }
      if (a.art === 'fehler') { fertig({ art: 'fehler', text: grund(a.text) }); return; }
      const r = a.ergebnis;
      if (r.kind === 'method') return;
      const m = r.markov;
      setPlan({ signatur: sig, craft: craftVon(i, z), abWeiss: i.seltenheit === 'normal', markov: m, wege: r.kind === 'item' ? r.plan : r.result, stufe });
      setOrt([]);
      setStart(null);
      fertig({ art: 'ruht' });
      if (stufe === 'kurz' && (m.stoppedEarly || m.withoutBones || m.bound !== 'exact')) rechnen('normal');
      else if (m.routes) wuerfeln(i, z, sig);
    };
  }, [eng, preis, wuerfeln]);

  useEffect(() => {
    if (!item || gilt(plan, item, ziele, signatur)) return;
    arbeiter.current?.terminate();
    arbeiter.current = null;
    setLauf({ art: 'ruht' });
    wuerfler.current?.terminate();
    setPlan(null);
    if (offen.length === 0) return;
    const t = setTimeout(() => rechnen('kurz'), 350);
    return () => clearTimeout(t);
    // Neu rechnen nur, wenn sich Item-Art oder Ziel ändern, nicht bei jedem Craft-Schritt.
  }, [signatur, plan?.signatur, rechnen, item === null, offen.length === 0]);

  // Die Zurück-Taste des Geräts schließt die Auswahl.
  const oeffnen = (s: Seite): void => { history.pushState({ auswahl: s }, ''); setAuswahl(s); };
  useEffect(() => {
    const zurueck = (): void => {
      if (jetzt.current.start && ansicht() !== 'start' && jetzt.current.ort.length <= 1) { setStart(null); setOrt([]); setAusgaben([]); }
      setAuswahl(null); setAnhang(null); setAusruestung(ansicht() === 'charakter'); setFrage(LEISTE === null ? frageJetzt() : null); };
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
  const liste = streuung && streuung.sig === plan?.signatur && offen.length > 0 && !start && <Einkaufsliste gesamt={plan.markov.expectedCost + (plan.abWeiss ? preis : 0)} posten={streuung.posten} streuung={streuung.prozente} kurse={kurse} stand={preisstand} />;

  // Lohnt eine Basis mit fertigen Mods? Der Plan ab Weiß kennt die Restkosten für jede davon schon.
  const vergleichen = item?.seltenheit === 'normal' && plan?.abWeiss && plan.signatur === signatur && plan.markov.routes && lauf.art === 'ruht' && ort.length === 0 && ziele.length > 1;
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
    <Startwahl liste={startliste} abWeiss={abWeiss} wege={wege(abWeiss, startliste, (id) => inExalted(eingaben[id]), kaufpreis)} eingaben={eingaben} kurse={kurse} text={modText} anfangen={mitStart}
      link={(s) => (handel && basis.league ? startLink(eng, handel, item, ziele, s, basis.league) : null)}
      setzen={(id, p) => setKauf({ ...(kauf.fuer === kaufFuer(item, ziele) ? kauf : LEER), fuer: kaufFuer(item, ziele), starts: { ...eingaben, [id]: p } })} />
  );
  const gestartet = !start && startwahl && startliste[0] ? (
    <p className="vorab">Vor dem ersten Orb: Eine gekaufte Basis kann den Craft um bis zu {kosten(Math.max(...startliste.map((s) => s.wert)), kurse)} billiger machen.
      {' '}<button type="button" className="textknopf" onClick={() => { const z = document.querySelector('.startwahl'); const d = z?.closest('details'); if (d) d.open = true; z?.scrollIntoView(); }}>Anfänge vergleichen</button>
    </p>
  ) : item && start && ort.length === 1 && item.seltenheit === 'normal' && (
    <p className="gestartet"><b className={start.seltenheit}>{startName(start, modText)}</b> Kauf diese Basis und kopier sie im Spiel mit Strg+Alt+C. Sitzt noch etwas anderes darauf, passt sich der Weg an.</p>
  );
  const ergebnis = item && (
    <Ergebnis eng={eng} item={item} offen={offen.length} hatZiele={ziele.length > 0} gewuenscht={gewuenscht} plan={plan} ort={ort} weiter={weiter} zurueck={zurueck} ausgaben={ausgaben} essenzen={essenzenZu(eng, item, ziele)}
      stand={(rest) => <Zwischenstand ausgaben={ausgaben} rest={rest} kauf={kaufpreis} kurse={kurse} neuZaehlen={() => setAusgaben([])} />} lauf={lauf} kurse={kurse}
      rechnen={rechnen} preis={preis} weniger={wenigerZiele(item, ziele)} setZiele={setZiele}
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
  if (ausruestung) return <Ausruestung eng={eng} charaktere={charaktere} pob={pob} mitPc={!OEFFENTLICH} speichern={charakterSpeichern} waehlen={teilOeffnen} />;

  if (frage) return <Fragebogen eng={eng} frage={frage} weiter={fragen} fertig={wunschItem} />;

  if (LEISTE !== null) {
    return (
      <main className="leistenblatt">
        {meldung && <p className="warnung" role="alert">{meldung}</p>}
        {!item && !meldung && <><h1>Kopier ein Item</h1><p>Maus über das Item, dann <kbd>Strg</kbd> <kbd>Alt</kbd> <kbd>C</kbd>.</p></>}
        {item && (
          <>
            <section className="schritt" aria-live="polite">{gestartet}{ergebnis}</section>
            {(liste || kaufen || startwahl) && <details className="anderes"><summary>Preis und günstigster Anfang</summary>{startwahl}{liste}{kaufen}</details>}
            {/* Solange nichts gewünscht ist, sind die Wünsche der nächste Handgriff, danach nur noch Beiwerk. */}
            <details className="anderes" key={String(offen.length > 0 || gewuenscht)} open={offen.length === 0 && !gewuenscht}>
              <summary>{item.name}: Wünsche ansehen und ändern</summary>
              <ItemKarte eng={eng} item={item} ziele={ziele} setZiele={setZiele} oeffnen={oeffnen} />
            </details>
          </>
        )}
        {zurAusruestung}
        <p className="fuss"><kbd>Strg</kbd> <kbd>Alt</kbd> <kbd>X</kbd> blendet das Fenster aus und wieder ein.</p>
        {auswahlblatt}
      </main>
    );
  }

  if (!item) {
    return (
      <main className="leer">
        <h1>{OEFFENTLICH ? 'Finde den günstigsten Crafting-Weg für dein PoE-2-Item' : 'Kopier ein Item im Spiel'}</h1>
        <p>Fahr in Path of Exile 2 mit der Maus über das Item und drück <kbd>Strg</kbd> <kbd>Alt</kbd> <kbd>C</kbd>. {verbunden === 'an' ? 'Es erscheint hier von selbst.' : 'Danach hier einfügen.'}</p>
        {meldung && <p className="warnung" role="alert">{meldung}</p>}
        <Einfuegen wert={entwurf} setzen={setEntwurf} annehmen={annehmen} />
        <h2>Noch kein Item? Stell dir eins zusammen</h2>
        <button className="haupt" onClick={() => fragen('art')}>Wunsch-Item zusammenstellen</button>
        <h2>Oder verbessere, was du trägst</h2>
        {zurAusruestung}
        <h2>Oder such eine Basis beim Namen</h2>
        <Basissuche eng={eng} waehlen={annehmen} />
        {OEFFENTLICH && <Anleitung beispiel={() => annehmen(BEISPIEL)} />}
        <button className="klein anmerkknopf" onClick={anmerken}>Fehler oder Wunsch anmerken</button>
        {anmerkblatt}
      </main>
    );
  }

  return (
    <>
      <main id="craft" className="flaeche">
        <section className="schritt" aria-live="polite">
          {meldung && <p className="warnung" role="alert">{meldung}</p>}
          {gestartet}
          {ergebnis}
          {startwahl}
          {liste}
          {kaufen}
        </section>
        <section className="item">
          <button className="neben" onClick={() => fragen('art')}>Neues Wunsch-Item zusammenstellen</button>
          <ItemKarte eng={eng} item={item} ziele={ziele} setZiele={setZiele} oeffnen={oeffnen} />
          {item.seltenheit === 'normal' && (
            <div className="wege">
              {basis.league && <a href={basisLink(item.basis, basis.league)} target="_blank" rel="noreferrer">Weiße {item.basis} im Handel suchen</a>}
              <Kopieren text={truhensuche([item.basis])} name="Suchtext für die Truhe" />
            </div>
          )}
          {item.seltenheit === 'normal' && (
            <label className="zeile">Eine weiße Basis kostet dich
              <span><input inputMode="decimal" value={basisPreis} onChange={(e) => setBasisPreis(e.target.value)} /> Exalted</span>
            </label>
          )}
          {zurAusruestung}
          <details className="anderes">
            <summary>Anderes Item einfügen oder Basis suchen</summary>
            <Einfuegen wert={entwurf} setzen={setEntwurf} annehmen={annehmen} />
            <Basissuche eng={eng} waehlen={annehmen} />
          </details>
          <button className="klein anmerkknopf" onClick={anmerken}>Fehler oder Wunsch anmerken</button>
          <p className="fuss">
            {OEFFENTLICH ? 'Alles wird in deinem Browser gerechnet, dein Item wird nirgendwohin geschickt.' : verbunden === 'an' ? 'Verbunden: Kopierte Items erscheinen von selbst.' : verbunden === 'ohne-ablage' ? 'Der PC liest gerade keine kopierten Items mit.' : 'Keine Verbindung zum PC. Einfügen geht trotzdem.'}
            {' '}Preise vom {basis.asOf ? new Date(basis.asOf).toLocaleDateString('de-DE') : 'unbekannten Tag'}, {basis.league ?? 'Liga unbekannt'}. Rechenkern: <a href="https://github.com/Dboire9/POE2_HTC" target="_blank" rel="noreferrer">POE2 HTC</a>, AGPL-3.0.{OEFFENTLICH && <> <a href={QUELLTEXT} target="_blank" rel="noreferrer">Quelltext dieser Seite</a>. Gehört nicht zu Grinding Gear Games.</>}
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

function ItemKarte({ eng, item, ziele, setZiele, oeffnen }: {
  eng: Engine; item: GelesenesItem; ziele: readonly Ziel[]; setZiele: (z: readonly Ziel[]) => void; oeffnen: (s: Seite) => void;
}) {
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
                  <small>{ok ? (da?.fest ? 'fest auf dem Item' : 'auf dem Item, bleibt') : da ? `auf dem Item, aber nur Stufe ${da.tier}` : `fehlt noch${QUELLE[mod.source] ?? ''}`}</small>
                  {ok && da && z.tier === da.tier && schwach(mod, da, item.level) && (
                    <button className="textknopf" onClick={() => setZiele(ziele.map((x) => (x === z ? { ...x, tier: startStufe(mod, item.level) } : x)))}>Schwach, auf T{startStufe(mod, item.level)} anheben</button>
                  )}
                </div>
                <select aria-label={`Mindeststufe für ${kurzname(mod.text)}`} value={z.tier}
                  onChange={(e) => setZiele(ziele.map((x) => (x === z ? { ...x, tier: Number(e.target.value) } : x)))}>
                  {mod.tiers.filter((t) => t.ilvl <= item.level || t.display === z.tier).map((t) => (
                    <option key={t.display} value={t.display}>{`T${t.display}${t.display === 1 ? '' : '+'}${t.range ? `  ${t.range}` : ''}`}</option>
                  ))}
                </select>
                {!da?.fest && (
                  <button className="klein" aria-label={`${kurzname(mod.text)} ${da ? 'ist egal' : 'streichen'}`}
                    onClick={() => setZiele(ziele.filter((x) => x !== z))}>{da ? 'egal' : 'weg'}</button>
                )}
              </li>
            );
          })}
          {egal.map((m) => (
            <li key={m.modId} className="egal">
              <div className="modtext"><span>{m.zeile}</span><small>egal, darf verschwinden</small></div>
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
      {item.hinweise.map((h) => <p key={h} className="warnung">{h}</p>)}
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

function Ergebnis({ eng, item, offen, hatZiele, gewuenscht, plan, ort, weiter, zurueck, ausgaben, essenzen, stand, lauf, kurse, rechnen, preis, kaufLink, weniger, setZiele }: {
  eng: Engine; item: GelesenesItem; offen: number; hatZiele: boolean; gewuenscht: boolean; plan: Plan | null; ort: readonly string[];
  weiter: (nach: string) => void; zurueck: () => void; ausgaben: readonly number[]; essenzen: readonly string[]; stand: (rest: number) => ReactNode; lauf: Lauf; kurse: Kurse | undefined; rechnen: (s: Stufe) => void; preis: number; kaufLink: string | undefined;
  weniger: readonly Ziel[] | null; setZiele: (z: readonly Ziel[]) => void;
}) {
  const m = plan?.markov;
  const start = m?.nodes.find((n) => n.isStart)?.key;
  const hier = ort.at(-1) ?? start;
  const schritt = useMemo(() => (m && hier ? stepFor(eng, m, hier) : null), [eng, m, hier]);
  const weg = useMemo(() => {
    if (!m || !hier) return [];
    const r = hier === start ? m : routeFor(eng, m, hier);
    return r ? mainLine(r).steps : [];
  }, [eng, m, hier, start]);

  const gekostet = ausgaben.length > 0 && <p>Gekostet hat es rund {kosten(ausgaben.reduce((s, x) => s + x, 0), kurse)} in {ausgaben.length} {ausgaben.length === 1 ? 'Schritt' : 'Schritten'}.</p>;
  const balken = lauf.art === 'rechnet' && (
    <p className="rechnet"><progress value={lauf.anteil} max={1} aria-label="Fortschritt der Rechnung" />{lauf.stufe === 'kurz' ? 'Rechnet …' : 'Rechnet genauer. Das dauert bis zu einer Minute …'}</p>
  );

  if (offen === 0 && ort.length === 0 && gewuenscht && hatZiele) return <><h1>Fertig</h1><p>Alle Wünsche sind auf dem Item. Hör hier auf.</p>{gekostet}</>;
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
  if (knoten.isGoal) {
    return <><h1>Fertig</h1><p>Alle Wünsche sind auf dem Item. Hör hier auf.</p>{gekostet}{ort.length > 0 && <button className="klein" onClick={zurueck}>Einen Schritt zurück</button>}</>;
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

  return (
    <>
      <h1><span className="jetzt">{ort.length ? 'Als Nächstes' : 'Zuerst'}</span> {orb}</h1>
      {h.omen.length > 0 && <p className="omen">Vorher aktivieren: {h.omen.join(' und ')}</p>}
      <p>{h.wie}</p>
      <dl className="zahlen">
        <div><dt>Dieser Schritt</dt><dd>{kosten(jeVersuch, kurse)}</dd></div>
        <div><dt>Bringt dich näher</dt><dd>{haeufig(besser)}</dd></div>
        <div><dt>Bis fertig im Schnitt</dt><dd>{kostenMitGrenze({ expectedCost: knoten.expectedCost, bound: m.bound }, kurse)}</dd></div>
      </dl>
      {stand(knoten.expectedCost)}
      {ort.length === 0 && kaufLink && knoten.expectedCost >= (kurse?.divine ?? Infinity) && (
        <p>Das wird teuer. <a href={kaufLink} target="_blank" rel="noreferrer">Sieh vorher nach, was das fertige Item kostet.</a></p>
      )}
      {balken}
      {schlechte.length > 0 && <p>Neu würfeln nur, wenn alle drei Angebote so ausgehen: {schlechte.join('; ')}.</p>}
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
      {m.assumedOdds && <p className="leise">Die Chancen bei Desecration sind geschätzt, das Spiel veröffentlicht sie nicht.</p>}
      {ort.length > 0 && <button className="klein" onClick={zurueck}>Einen Schritt zurück</button>}
      {weg.length > 1 && (
        <details className="ganzerweg">
          <summary>Der ganze Weg, wenn es gut läuft ({weg.length} Schritte)</summary>
          <ol className="weg">
            {weg.map((s, i) => {
              const g = schrittFuer(eng, item.baseId, s.action, s.node.actionCost ?? 0);
              return <li key={i}><b>{orbName(g, kategorie, essenzen)}{g.omen.length ? ` mit ${g.omen.join(' und ')}` : ''}</b><span>{s.changes.gained.length ? `soll bringen: ${s.changes.gained.map(kurzname).join(' und ')}` : 'macht Platz oder bereitet vor'}</span><em>{prozent(s.advance)}</em></li>;
            })}
          </ol>
        </details>
      )}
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
