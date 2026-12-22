import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadEngine, locateItem, priceBasis, routeFor, stepFor, type Engine } from '../kern/src/lib/engine.ts';
import { mainLine } from '../kern/src/lib/policyPath.ts';
import { loadGearTrade, type GearTrade } from '../kern/src/lib/gearTrade.ts';
import { modTextAtTier } from '../kern/src/lib/engineMap.ts';
import type { EngineMarkovResult, EngineMod, EnginePolicyNode, EngineResult } from '../kern/src/lib/engineTypes.ts';
import type { Antwort } from './rechner.worker.ts';
import { Anmerken } from './Anmerken.tsx';
import {
  alsItem, auftrag, erfuellt, handelsLink, liesItem, modVon, startStufe, waehlbar, zieleAus,
  type GelesenesItem, type Seite, type Stufe, type Ziel,
} from './logik.ts';
import { ausgang, grund, haeufig, handgriff, knochen, kosten, kostenMitGrenze, kurzname, prozent, SELTENHEIT, type Kurse } from './deutsch.ts';

interface Plan { readonly signatur: string; readonly markov: EngineMarkovResult; readonly wege: EngineResult; readonly stufe: Stufe }
type Lauf = { readonly art: 'ruht' } | { readonly art: 'rechnet'; readonly anteil: number; readonly stufe: Stufe } | { readonly art: 'fehler'; readonly text: string };

/** Die öffentliche Fassung läuft ohne eigenen Server: Items kommen nur durch Einfügen herein. */
const OEFFENTLICH = import.meta.env.MODE === 'oeffentlich';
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
interface Gespeichert { text?: string; ziele?: Ziel[]; basisPreis?: string; entwurf?: string }
const gespeichert = ((): Gespeichert => {
  try { return JSON.parse(localStorage.getItem(SPEICHER) ?? '{}') as Gespeichert; } catch { return {}; }
})();

const zahlAus = (s: string): number | undefined => {
  const n = Number(s.trim().replace(',', '.'));
  return s.trim() !== '' && Number.isFinite(n) && n >= 0 ? n : undefined;
};

const signaturVon = (item: GelesenesItem, ziele: readonly Ziel[], basisPreis: number): string =>
  JSON.stringify([item.baseId, item.level, ziele, item.seltenheit === 'normal' ? basisPreis : 0]);

export function App() {
  const [eng, setEng] = useState<Engine | null>(null);
  const [ladefehler, setLadefehler] = useState(false);
  const [handel, setHandel] = useState<GearTrade | null>(null);
  const [text, setText] = useState(gespeichert.text ?? '');
  const [entwurf, setEntwurf] = useState(gespeichert.entwurf ?? '');
  const [item, setItem] = useState<GelesenesItem | null>(null);
  const [ziele, setZiele] = useState<readonly Ziel[]>([]);
  const [meldung, setMeldung] = useState<string | null>(null);
  const [basisPreis, setBasisPreis] = useState(gespeichert.basisPreis ?? '1');
  const [plan, setPlan] = useState<Plan | null>(null);
  const [ort, setOrt] = useState<readonly string[]>([]);
  const [lauf, setLauf] = useState<Lauf>({ art: 'ruht' });
  const [auswahl, setAuswahl] = useState<Seite | null>(null);
  const [anhang, setAnhang] = useState<string | null>(null);
  const [verbunden, setVerbunden] = useState<'an' | 'aus' | 'ohne-ablage'>('aus');
  const arbeiter = useRef<Worker | null>(null);

  useEffect(() => {
    loadEngine().then(setEng, () => setLadefehler(true));
    loadGearTrade().then(setHandel, () => undefined);
  }, []);

  // ── Ein Item kommt herein, kopiert im Spiel oder von Hand eingefügt ────────
  const jetzt = useRef({ item, ziele, plan });
  jetzt.current = { item, ziele, plan };

  const annehmen = useCallback((neu: string, alteZiele?: readonly Ziel[]) => {
    if (!eng) return;
    const l = liesItem(eng, neu);
    if (!l.ok) { setMeldung(l.fehler); return; }
    const vorher = jetzt.current;
    setText(neu);
    setItem(l.item);
    setEntwurf('');
    setAuswahl(null);
    if (alteZiele) { setZiele(alteZiele); setMeldung(null); return; }
    const gleicheBasis = vorher.item?.baseId === l.item.baseId;
    const hatWunsch = vorher.item !== null && vorher.ziele.some((z) => !erfuellt(vorher.item!, z));
    if (gleicheBasis && (hatWunsch || vorher.plan)) {
      // Dasselbe Ziel, neuer Zustand: im fertigen Plan nachschlagen, statt neu zu rechnen.
      if (vorher.plan) {
        const wo = locateItem(eng, vorher.plan.markov, alsItem(l.item));
        if (wo.ok && wo.level === undefined) {
          setOrt((o) => (o.at(-1) === wo.key ? o : [...o, wo.key]));
          setMeldung(null);
          return;
        }
      }
      setPlan(null);
      setMeldung(null);
      return;
    }
    setPlan(null);
    setZiele(zieleAus(l.item));
    setMeldung(null);
  }, [eng]);

  // Beim Öffnen den letzten Stand wiederherstellen.
  const wiederhergestellt = useRef(false);
  useEffect(() => {
    if (!eng || wiederhergestellt.current) return;
    wiederhergestellt.current = true;
    if (gespeichert.text) annehmen(gespeichert.text, gespeichert.ziele);
  }, [eng, annehmen]);

  useEffect(() => {
    try { localStorage.setItem(SPEICHER, JSON.stringify({ text, ziele, basisPreis, entwurf })); } catch { /* voller Speicher: dann eben ohne */ }
  }, [text, ziele, basisPreis, entwurf]);

  useEffect(() => {
    if (!eng || OEFFENTLICH) return;
    const q = new EventSource('/ereignisse');
    q.addEventListener('hallo', (e) => {
      const d = JSON.parse((e as MessageEvent<string>).data) as { ablage: boolean; letztes: { text: string; zeit: number } | null };
      setVerbunden(d.ablage ? 'an' : 'ohne-ablage');
      if (d.letztes && Date.now() - d.letztes.zeit < 120_000) annehmen(d.letztes.text);
    });
    q.addEventListener('item', (e) => { setVerbunden('an'); annehmen((JSON.parse((e as MessageEvent<string>).data) as { text: string }).text); });
    q.onerror = () => setVerbunden('aus');
    return () => q.close();
  }, [eng, annehmen]);

  // ── Rechnen, sobald etwas fehlt ────────────────────────────────────────────
  const preis = zahlAus(basisPreis) ?? 0;
  const offen = item ? ziele.filter((z) => !erfuellt(item, z)) : [];
  const signatur = item ? signaturVon(item, ziele, preis) : '';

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
      setPlan({ signatur: sig, markov: m, wege: r.kind === 'item' ? r.plan : r.result, stufe });
      setOrt([]);
      fertig({ art: 'ruht' });
      if (stufe === 'kurz' && (m.stoppedEarly || m.withoutBones || m.bound !== 'exact')) rechnen('normal');
    };
  }, [eng, preis]);

  useEffect(() => {
    if (!item || plan?.signatur === signatur) return;
    arbeiter.current?.terminate();
    arbeiter.current = null;
    setLauf({ art: 'ruht' });
    setPlan(null);
    if (offen.length === 0) return;
    const t = setTimeout(() => rechnen('kurz'), 350);
    return () => clearTimeout(t);
    // Neu rechnen nur, wenn sich Item-Art oder Ziel ändern, nicht bei jedem Craft-Schritt.
  }, [signatur, plan?.signatur, rechnen, item === null, offen.length === 0]);

  // Die Zurück-Taste des Geräts schließt die Auswahl.
  const oeffnen = (s: Seite): void => { history.pushState({ auswahl: s }, ''); setAuswahl(s); };
  useEffect(() => {
    const zurueck = (): void => { setAuswahl(null); setAnhang(null); };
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

  if (!item) {
    return (
      <main className="leer">
        <h1>{OEFFENTLICH ? 'Finde den günstigsten Crafting-Weg für dein PoE-2-Item' : 'Kopier ein Item im Spiel'}</h1>
        <p>Fahr in Path of Exile 2 mit der Maus über das Item und drück <kbd>Strg</kbd> <kbd>Alt</kbd> <kbd>C</kbd>. {verbunden === 'an' ? 'Es erscheint hier von selbst.' : 'Danach hier einfügen.'}</p>
        {meldung && <p className="warnung" role="alert">{meldung}</p>}
        <Einfuegen wert={entwurf} setzen={setEntwurf} annehmen={annehmen} />
        {OEFFENTLICH && <Anleitung beispiel={() => annehmen(BEISPIEL)} />}
        <button className="klein anmerkknopf" onClick={anmerken}>Fehler oder Wunsch anmerken</button>
        {anmerkblatt}
      </main>
    );
  }

  return (
    <>
      <main className="flaeche">
        <section className="schritt" aria-live="polite">
          {meldung && <p className="warnung" role="alert">{meldung}</p>}
          <Ergebnis eng={eng} item={item} offen={offen.length} hatZiele={ziele.length > 0} plan={plan} ort={ort} setOrt={setOrt} lauf={lauf} kurse={kurse}
            rechnen={rechnen} preis={preis}
            kaufLink={handel && basis.league && offen.length > 0 ? handelsLink(eng, handel, item, ziele, basis.league).url : undefined} />
          {plan && offen.length > 0 && handel && basis.league && (
            <Kaufen {...handelsLink(eng, handel, item, ziele, basis.league)} markov={plan.markov} kurse={kurse} />
          )}
        </section>
        <section className="item">
          <ItemKarte eng={eng} item={item} ziele={ziele} setZiele={setZiele} oeffnen={oeffnen} />
          {item.seltenheit === 'normal' && (
            <label className="zeile">Eine weiße Basis kostet dich
              <span><input inputMode="decimal" value={basisPreis} onChange={(e) => setBasisPreis(e.target.value)} /> Exalted</span>
            </label>
          )}
          <details className="anderes">
            <summary>Anderes Item einfügen</summary>
            <Einfuegen wert={entwurf} setzen={setEntwurf} annehmen={annehmen} />
          </details>
          <button className="klein anmerkknopf" onClick={anmerken}>Fehler oder Wunsch anmerken</button>
          <p className="fuss">
            {OEFFENTLICH ? 'Alles wird in deinem Browser gerechnet, dein Item wird nirgendwohin geschickt.' : verbunden === 'an' ? 'Verbunden: Kopierte Items erscheinen von selbst.' : verbunden === 'ohne-ablage' ? 'Der PC liest gerade keine kopierten Items mit.' : 'Keine Verbindung zum PC. Einfügen geht trotzdem.'}
            {' '}Preise vom {basis.asOf ? new Date(basis.asOf).toLocaleDateString('de-DE') : 'unbekannten Tag'}, {basis.league ?? 'Liga unbekannt'}. Rechenkern: <a href="https://github.com/Dboire9/POE2_HTC" target="_blank" rel="noreferrer">POE2 HTC</a>, AGPL-3.0.{OEFFENTLICH && <> <a href={QUELLTEXT} target="_blank" rel="noreferrer">Quelltext dieser Seite</a>. Gehört nicht zu Grinding Gear Games.</>}
          </p>
        </section>
      </main>
      {auswahl && (
        <Auswahl eng={eng} item={item} ziele={ziele} seite={auswahl} schliessen={schliessen}
          waehlen={(m) => { setZiele([...ziele, { modId: m.id, tier: startStufe(m, item.level) }]); schliessen(); }} />
      )}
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
  const worte = suche.toLowerCase().split(/\s+/).filter(Boolean);
  const treffer = alle.filter((m) => worte.every((w) => m.text.toLowerCase().includes(w)));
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
          {treffer.length === 0 && <li className="nichts">Kein Mod mit „{suche}“ passt hier. Die Namen sind englisch wie im Spiel, zum Beispiel „cold resistance“.</li>}
        </ul>
        <input ref={feld} type="search" value={suche} onChange={(e) => setSuche(e.target.value)} placeholder="Suchen, z. B. cold resistance" aria-label="Mod suchen" />
      </div>
    </div>
  );
}

function Ergebnis({ eng, item, offen, hatZiele, plan, ort, setOrt, lauf, kurse, rechnen, preis, kaufLink }: {
  eng: Engine; item: GelesenesItem; offen: number; hatZiele: boolean; plan: Plan | null; ort: readonly string[];
  setOrt: (f: (o: readonly string[]) => readonly string[]) => void; lauf: Lauf; kurse: Kurse | undefined; rechnen: (s: Stufe) => void; preis: number; kaufLink: string | undefined;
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

  const balken = lauf.art === 'rechnet' && (
    <p className="rechnet"><progress value={lauf.anteil} max={1} aria-label="Fortschritt der Rechnung" />{lauf.stufe === 'kurz' ? 'Rechnet …' : 'Rechnet genauer. Das dauert bis zu einer Minute …'}</p>
  );

  if (offen === 0 && ort.length === 0) {
    return hatZiele || item.mods.length === 0
      ? <><h1>Was soll auf das Item?</h1><p>{item.mods.length > 0 ? 'Alles, was drauf ist, bleibt. Stell Mods auf „egal“, die weg dürfen, und wünsch dir, was fehlt.' : 'Wünsch dir ein Präfix oder Suffix.'} Der Weg erscheint dann hier.</p></>
      : <><h1>Was soll auf das Item?</h1><p>Bisher ist alles egal. Wünsch dir mindestens einen Mod.</p></>;
  }
  if (lauf.art === 'fehler') return <><h1>Kein Weg gefunden</h1><p>{lauf.text}</p></>;
  if (!plan || !m) return <><h1>Suche den günstigsten Weg</h1>{balken || <p>Gleich …</p>}</>;

  if (!schritt) {
    // Ohne fertigen Plan bleibt der einfache feste Ablauf aus dem zweiten Rechner.
    const fest = plan.wege.frontier[0];
    const zuGross = m.stoppedEarly || (m.applicable && m.feasible);
    return (
      <>
        <h1>{fest ? 'Ein fester Ablauf, noch nicht der beste' : zuGross ? 'Noch keine Antwort' : 'Kein Weg gefunden'}</h1>
        {balken || (zuGross
          ? <><p>Das Ziel ist zu groß für die kurze Rechnung.</p>{plan.stufe !== 'lang' && <button className="haupt" onClick={() => rechnen('lang')}>Länger rechnen, bis zu 10 Minuten</button>}</>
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
    return <><h1>Fertig</h1><p>Alle Wünsche sind auf dem Item. Hör hier auf.</p>{ort.length > 0 && <button className="klein" onClick={() => setOrt((o) => o.slice(0, -1))}>Einen Schritt zurück</button>}</>;
  }
  const h = handgriff(knoten.action ?? '');
  const benannt = (o: string): string => {
    if (!o.endsWith('Abyssal Bone')) return o;
    const k = knochen(eng.data.bases.get(item.baseId)?.category ?? '');
    return o.startsWith('Ancient') ? k.replace('Preserved', 'Ancient') : k;
  };
  const orb = benannt(h.orb);
  const nach = new Map<string, EnginePolicyNode>(schritt.nodes.map((n) => [n.key, n]));
  const kanten = [...schritt.edges].sort((a, b) => (knoten.keepsOne
    ? (nach.get(a.to)?.expectedCost ?? Infinity) - (nach.get(b.to)?.expectedCost ?? Infinity)
    : b.prob - a.prob));
  const besser = schritt.edges.filter((k) => {
    const z = nach.get(k.to);
    return z !== undefined && z.key !== knoten.key && (z.isGoal || z.expectedCost < knoten.expectedCost - 1e-9);
  }).reduce((s, k) => s + k.prob, 0);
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
      {ort.length === 0 && kaufLink && knoten.expectedCost >= (kurse?.divine ?? Infinity) && (
        <p>Das wird teuer. <a href={kaufLink} target="_blank" rel="noreferrer">Sieh vorher nach, was das fertige Item kostet.</a></p>
      )}
      {balken}
      {m.assumedOdds && <p className="leise">Die Chancen bei Desecration sind geschätzt, das Spiel veröffentlicht sie nicht.</p>}
      <h2>{knoten.keepsOne ? 'Nimm von den drei Angeboten das, was hier am weitesten oben steht' : 'Danach'}</h2>
      <p className="leise">{h.neuAnfangen ? 'Kopier die neue Basis' : 'Kopier das Item wieder'} mit Strg+Alt+C, oder tipp an, was passiert ist.</p>
      <ul className="ausgaenge">
        {kanten.slice(0, 7).map((k) => {
          const z = nach.get(k.to);
          return (
            <li key={k.to}><button className={z?.isGoal ? 'ziel' : k.regress ? 'schlecht' : ''} onClick={() => setOrt((o) => [...o, k.to])}>
              <span>{h.neuAnfangen ? 'Neue Basis liegt bereit' : ausgang(knoten, z, k)}</span><em>{prozent(k.prob)}</em>
            </button></li>
          );
        })}
      </ul>
      {ort.length > 0 && <button className="klein" onClick={() => setOrt((o) => o.slice(0, -1))}>Einen Schritt zurück</button>}
      {weg.length > 1 && (
        <details className="ganzerweg">
          <summary>Der ganze Weg, wenn es gut läuft ({weg.length} Schritte)</summary>
          <ol className="weg">
            {weg.map((s, i) => {
              const g = handgriff(s.action);
              return <li key={i}><b>{benannt(g.orb)}{g.omen.length ? ` mit ${g.omen.join(' und ')}` : ''}</b><span>{s.changes.gained.length ? `soll bringen: ${s.changes.gained.map(kurzname).join(' und ')}` : 'macht Platz oder bereitet vor'}</span><em>{prozent(s.advance)}</em></li>;
            })}
          </ol>
        </details>
      )}
    </>
  );
}

function Kaufen({ url, ungenau, markov, kurse }: { url: string; ungenau: boolean; markov: EngineMarkovResult; kurse: Kurse | undefined }) {
  const [wert, setWert] = useState('');
  const [einheit, setEinheit] = useState<'divine' | 'exalted'>('divine');
  const zahl = zahlAus(wert);
  const kauf = zahl === undefined ? undefined : zahl * (einheit === 'divine' ? kurse?.divine ?? 0 : 1);
  const craft = markov.expectedCost;
  const urteil = kauf === undefined || kauf === 0 || !Number.isFinite(craft) ? null
    : kauf <= craft ? `Kaufen ist günstiger: ${kosten(kauf, kurse)} statt im Schnitt ${kosten(craft, kurse)}.`
      : `Craften ist im Schnitt günstiger: ${kosten(craft, kurse)} statt ${kosten(kauf, kurse)}. Mit Pech wird es deutlich teurer.`;
  return (
    <section className="kaufen">
      <h2>Erst prüfen, ob es das fertig zu kaufen gibt</h2>
      <p>Nimm einen Preis aus der Mitte der Liste. Die billigsten Angebote sind oft Lockpreise.{ungenau ? ' Ein Mod lässt sich nicht genau suchen, sieh dir die Treffer an.' : ''}</p>
      <div className="kaufzeile">
        <a className="neben" href={url} target="_blank" rel="noreferrer">Fertiges Item suchen</a>
        <input inputMode="decimal" value={wert} onChange={(e) => setWert(e.target.value)} placeholder="Preis" aria-label="Preis des fertigen Items" />
        <select value={einheit} onChange={(e) => setEinheit(e.target.value as 'divine' | 'exalted')} aria-label="Währung">
          <option value="divine">Divine</option><option value="exalted">Exalted</option>
        </select>
      </div>
      {urteil && <p className="urteil">{urteil}</p>}
    </section>
  );
}
