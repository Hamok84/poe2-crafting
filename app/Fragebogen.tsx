import { useEffect, useMemo, useRef, useState } from 'react';
import type { Engine } from '../kern/src/lib/engine.ts';
import { modTextAtTier } from '../kern/src/lib/engineMap.ts';
import type { EngineMod } from '../kern/src/lib/engineTypes.ts';
import { alleMods, anderswo, anzahl, ARTEN, basenZu, hindernis, SONSTIGES, THEMEN, themaPasst, varianten, type Art } from './fragen.ts';
import { startStufe, type Ziel } from './logik.ts';
import { Drauf } from './Drauf.tsx';
import { eigenText } from './eigen.ts';
import { passt } from './suche.ts';

export type Frage = 'art' | 'variante' | 'basis' | 'mods';
interface Antworten { art: string; variante: string; basis: string; level: string; ziele: Ziel[]; /** Mods, die auf der Basis schon sitzen. */ drauf: string[]; /** Davon fest, im Spiel „fractured“. */ fest: string[]; suchen: Partial<Record<Frage, string>>; thema: string }
const LEER: Antworten = { art: '', variante: '', basis: '', level: '82', ziele: [], drauf: [], fest: [], suchen: {}, thema: '' };
export const FRAGENSPEICHER = 'poe2-crafting.fragebogen';
const HERKUNFT: Partial<Record<EngineMod['source'], string>> = { essence: 'nur per Essence', perfect: 'nur per Perfect Essence', alloy: 'nur per Alloy', desecrated: 'nur per Desecration' };
const GRUPPEN = [...new Set(ARTEN.map((a) => a.gruppe))];

/** Fragt ein Wunsch-Item ab: Art, Variante, Basis, Mods. Die Zurück-Taste führt je eine Frage zurück. */
export function Fragebogen({ eng, frage, weiter, fertig }: {
  eng: Engine; frage: Frage; weiter: (f: Frage) => void; fertig: (text: string, ziele: readonly Ziel[]) => void;
}) {
  const [a, setA] = useState<Antworten>(() => {
    try { return { ...LEER, ...JSON.parse(localStorage.getItem(FRAGENSPEICHER) ?? '{}') as Partial<Antworten> }; } catch { return LEER; }
  });
  useEffect(() => { try { localStorage.setItem(FRAGENSPEICHER, JSON.stringify(a)); } catch { /* dann ohne */ } }, [a]);
  const rolle = useRef<HTMLDivElement>(null);
  const feld = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (matchMedia('(pointer: fine)').matches) feld.current?.focus();
  }, [frage]);

  const art = ARTEN.find((x) => x.name === a.art);
  const arten = useMemo(() => (art ? varianten(eng, art) : []), [eng, art]);
  const variante = arten.find((v) => v.id === a.variante);
  const level = Math.min(100, Math.max(1, Math.round(Number(a.level)) || 82));
  const basen = useMemo(() => (variante ? basenZu(eng, variante.id) : []), [eng, variante]);
  const basis = basen.find((b) => b.name === a.basis);
  const mods = useMemo(() => (variante ? alleMods(eng, variante.id) : []), [eng, variante]);

  // Fehlt eine frühere Antwort, etwa nach geleertem Speicher, steht die erste offene Frage da.
  const jetzt: Frage = !art ? 'art' : frage === 'art' || frage === 'variante' ? frage : !variante ? 'variante' : frage === 'basis' || !basis ? 'basis' : 'mods';

  // Suchwort und Thema gehören zu ihrer Frage und überstehen Zurück und Neuladen.
  const suche = a.suchen[jetzt] ?? '';
  const thema = a.thema;
  const setSuche = (w: string): void => setA({ ...a, suchen: { ...a.suchen, [jetzt]: w } });
  const setThema = (n: string): void => setA({ ...a, thema: n });
  useEffect(() => { rolle.current?.scrollTo(0, 0); }, [jetzt, suche, thema]);

  const artWaehlen = (x: Art): void => {
    const v = varianten(eng, x);
    if (x.name !== a.art) setA({ ...LEER, level: a.level, art: x.name, variante: v.length === 1 ? v[0]!.id : '' });
    weiter(v.length === 1 ? 'basis' : 'variante');
  };
  const bisher = [jetzt !== 'art' && art?.name, (jetzt === 'basis' || jetzt === 'mods') && arten.length > 1 && variante?.name, jetzt === 'mods' && basis?.name].filter(Boolean).join(', ');

  const kopfzeile = (
    <nav className="kopfzeile" aria-label="Zurück und Zurücksetzen">
      <button className="klein" onClick={() => history.back()}>Zurück</button>
      {a.art && <button className="klein" onClick={() => { setA(LEER); if (jetzt !== 'art') weiter('art'); }}>Auswahl leeren</button>}
    </nav>
  );
  const suchfeld = (platz: string, name: string) => (
    <input ref={feld} id="fragensuche" type="search" value={suche} onChange={(e) => setSuche(e.target.value)} placeholder={platz} aria-label={name} />
  );

  if (jetzt === 'art') {
    return (
      <main id={`frage-${jetzt}`} className="fragen"><div className="rolle" ref={rolle}>
        {kopfzeile}
        <h1>Was willst du bauen?</h1>
        {GRUPPEN.map((g) => (
          <section key={g}>
            <h2>{g}</h2>
            <ul className="kacheln">{ARTEN.filter((x) => x.gruppe === g).map((x) => (
              <li key={x.name}><button aria-pressed={x.name === a.art} onClick={() => artWaehlen(x)}><b>{x.name}</b><small>{x.englisch}</small></button></li>
            ))}</ul>
          </section>
        ))}
      </div></main>
    );
  }

  if (jetzt === 'variante') {
    const schaden = /Staves|Wands/.test(art!.kategorien[0]!);
    return (
      <main id={`frage-${jetzt}`} className="fragen"><div className="rolle" ref={rolle}>
        {kopfzeile}
        <p className="leise">{bisher}</p>
        <h1>{schaden ? 'Für welchen Schaden?' : 'Welche Verteidigung soll die Basis haben?'}</h1>
        <ul className="kacheln breit">{arten.map((v) => (
          <li key={v.id}><button aria-pressed={v.id === a.variante} onClick={() => {
            if (v.id !== a.variante) setA({ ...a, variante: v.id, basis: '', ziele: [], drauf: [], fest: [], suchen: {}, thema: '' });
            weiter('basis');
          }}><b>{v.name}</b><small>{v.dazu}</small></button></li>
        ))}</ul>
      </div></main>
    );
  }

  if (jetzt === 'basis') {
    const treffer = basen.filter((b) => passt(suche, `${b.name} ${b.text}`));
    return (
      <main id={`frage-${jetzt}`} className="fragen">
        <div className="rolle" ref={rolle}>
          {kopfzeile}
          <p className="leise">{bisher}</p>
          <h1>Welche Basis genau?</h1>
          <p>Die besten Grundwerte stehen oben. Welche Mods möglich sind, ist bei allen hier gleich.</p>
          <ul className="wahl">
            {treffer.map((b) => (
              <li key={b.name}><button aria-pressed={b.name === a.basis} onClick={() => { setA({ ...a, basis: b.name }); weiter('mods'); }}>
                <span>{b.name}</span><small>{b.text}{b.stufe !== null && `${b.text ? ', ' : ''}ab Stufe ${b.stufe}`}</small>
              </button></li>
            ))}
            {treffer.length === 0 && <li className="nichts">Keine Basis mit „{suche}“.</li>}
          </ul>
        </div>
        <footer>
          <div className="fusszeile">
            {suchfeld('Basis suchen', 'Basis suchen')}
            <label>Item-Level <input inputMode="numeric" value={a.level} onChange={(e) => setA({ ...a, level: e.target.value })} /></label>
          </div>
        </footer>
      </main>
    );
  }

  const treffer = mods.filter((m) => themaPasst(thema, m.text) && passt(suche, m.text));
  const fremd = anderswo(eng, variante!.id, suche);
  const gewaehlt = a.ziele.flatMap((z) => { const m = mods.find((x) => x.id === z.modId); return m ? [{ z, m }] : []; });
  const umschalten = (m: EngineMod): void => setA({
    ...a, drauf: a.drauf.filter((id) => id !== m.id), fest: a.fest.filter((id) => id !== m.id), ziele: a.ziele.some((z) => z.modId === m.id) ? a.ziele.filter((z) => z.modId !== m.id) : [...a.ziele, { modId: m.id, tier: startStufe(m, level) }],
  });
  const beste = (m: EngineMod): number => (m.tiers.find((t) => t.ilvl <= level) ?? m.tiers.at(-1)!).display;
  // Nach einem gesenkten Item-Level kann eine gewählte Stufe unerreichbar sein.
  const unerreichbar = gewaehlt.some(({ z, m }) => !m.tiers.some((t) => t.ilvl <= level && t.display <= z.tier));
  const themen = [...THEMEN.map(([n]) => n), SONSTIGES].filter((n) => mods.some((m) => themaPasst(n, m.text)));

  return (
    <main id={`frage-${jetzt}`} className="fragen">
      <div className="rolle" ref={rolle}>
        {kopfzeile}
        <p className="leise">{bisher}, Item-Level {level}</p>
        <h1>Welche Mods sollen drauf?</h1>
        <p>Hast du schon eine Basis mit Mods? Wähl sie mit aus und tipp dort auf „schon drauf“, oder auf „fractured“, wenn der Mod fest sitzt.</p>
        {gewaehlt.length > 0 && (
          <ul className="mods gewaehlt" aria-label="Gewählte Mods">
            {gewaehlt.map(({ z, m }) => (
              <li key={m.id}>
                <div className="modtext"><span>{modTextAtTier(m, z.tier)}</span><small>{m.type === 'prefix' ? 'Präfix' : 'Suffix'}{HERKUNFT[m.source] && `, ${HERKUNFT[m.source]}`}</small></div>
                <select aria-label={`Mindeststufe für ${m.text}`} value={z.tier} onChange={(e) => setA({ ...a, ziele: a.ziele.map((x) => (x === z ? { ...x, tier: Number(e.target.value) } : x)) })}>
                  {m.tiers.filter((t) => t.ilvl <= level || t.display === z.tier).map((t) => <option key={t.display} value={t.display}>{`T${t.display}${t.display === 1 || a.drauf.includes(m.id) ? '' : '+'}${t.range ? `  ${t.range}` : ''}`}</option>)}
                </select>
                <button className="klein" aria-label={`${m.text} streichen`} onClick={() => umschalten(m)}>weg</button>
                <Drauf name={m.text} an={a.drauf.includes(m.id)} fest={a.fest.includes(m.id)} setzen={(an, fest) => setA({ ...a,
                    drauf: [...a.drauf.filter((id) => id !== m.id), ...(an ? [m.id] : [])], fest: [...a.fest.filter((id) => id !== m.id), ...(fest ? [m.id] : [])] })} />
              </li>
            ))}
          </ul>
        )}
        {unerreichbar && <p className="warnung" role="alert">Eine gewählte Stufe gibt es bei Item-Level {level} nicht. Stell sie niedriger.</p>}
        <div className="themen" role="group" aria-label="Thema">
          <button aria-pressed={thema === ''} onClick={() => setThema('')}>Alle</button>
          {themen.map((n) => <button key={n} aria-pressed={thema === n} onClick={() => setThema(thema === n ? '' : n)}>{n}</button>)}
        </div>
        <p className="leise" role="status">{treffer.length} von {mods.length} Mods, die auf diese Basis passen</p>
        <ul className="wahl">
          {treffer.map((m) => {
            const drin = a.ziele.some((z) => z.modId === m.id);
            const grund = drin ? null : hindernis(mods, a.ziele, m, level);
            return (
              <li key={m.id}><button aria-pressed={drin} disabled={grund !== null} onClick={() => umschalten(m)}>
                <span>{modTextAtTier(m, beste(m))}</span>
                <small>{[m.type === 'prefix' ? 'Präfix' : 'Suffix', HERKUNFT[m.source], drin ? 'gewählt' : grund ?? (beste(m) > 1 ? `bei Item-Level ${level} höchstens T${beste(m)}` : null)].filter(Boolean).join(', ')}</small>
              </button></li>
            );
          })}
          {treffer.length === 0 && <li className="nichts">{suche ? `Kein Mod mit „${suche}“ passt auf diese Basis.` : 'Hier passt kein Mod.'}{thema && suche && ` Gesucht wurde nur unter „${thema}“.`}</li>}
        </ul>
        {fremd.length > 0 && (
          <details key={String(treffer.length === 0)} open={treffer.length === 0}>
            <summary>{fremd.length} weitere gibt es nur auf anderen Items</summary>
            <ul className="fremd">{fremd.map((f) => <li key={f.text}><span>{f.text}</span><small>{f.arten.join(', ')}</small></li>)}</ul>
          </details>
        )}
      </div>
      <footer>
        {suchfeld('Mod suchen, z. B. Resistenz', 'Mod suchen')}
        <div className="fusszeile">
          <p>Präfixe {anzahl(mods, a.ziele, 'prefix')}/3, Suffixe {anzahl(mods, a.ziele, 'suffix')}/3</p>
          <button id="fragenfertig" className="haupt" disabled={gewaehlt.length === 0 || unerreichbar} onClick={() => fertig(eigenText(eng, { baseId: variante!.id, basis: basis!.name, level }, gewaehlt.filter(({ m }) => a.drauf.includes(m.id)).map(({ z }) => ({ ...z, fest: a.fest.includes(z.modId) }))), gewaehlt.map(({ z }) => z))}>Weg zeigen</button>
        </div>
      </footer>
    </main>
  );
}
