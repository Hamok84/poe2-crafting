import { useMemo, useState } from 'react';
import type { Engine } from '../kern/src/lib/engine.ts';
import { ausPobCode, befund, type Charakter } from './charakter.ts';

/** Die Ausrüstung eines Charakters: jedes Teil, das sich craften lässt, ist ein Knopf. */
export function Ausruestung({ eng, charaktere, pob, mitPc, speichern, waehlen }: {
  eng: Engine; charaktere: readonly Charakter[]; pob: boolean; mitPc: boolean;
  speichern: (c: Charakter) => void; waehlen: (text: string) => void;
}) {
  const [gewaehlt, setGewaehlt] = useState('');
  // Ein frischer Import steht vorn und soll sofort zu sehen sein.
  const neuester = charaktere[0]?.zeit;
  const [gesehen, setGesehen] = useState(neuester);
  if (gesehen !== neuester) { setGesehen(neuester); setGewaehlt(''); }
  const c = charaktere.find((x) => x.name === gewaehlt) ?? charaktere[0];
  const teile = useMemo(() => c?.teile.map((t) => ({ ...t, befund: befund(eng, t) })) ?? [], [eng, c]);
  return (
    <main id="ausruestung" className="leer ausruestung">
      <h1>{c ? 'Welches Teil willst du verbessern?' : 'Hol deinen Charakter herein'}</h1>
      {c && (
        <>
          {charaktere.length > 1 && (
            <label className="zeile">Charakter
              <select value={c.name} onChange={(e) => setGewaehlt(e.target.value)}>{charaktere.map((x) => <option key={x.name}>{x.name}</option>)}</select>
            </label>
          )}
          <p className="leise">{charaktere.length > 1 ? '' : `${c.name}, `}{c.klasse}, Stufe {c.level}{c.liga && `, ${c.liga}`}. Stand vom {new Date(c.zeit).toLocaleString('de-DE', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })}.</p>
          <ul className="teile">
            {teile.map((t) => {
              const inhalt = <><small>{t.platz}</small><b>{t.name}</b><span className={t.befund.lohnt ? 'lohnt' : ''}>{t.befund.text}</span></>;
              return <li key={t.platz}>{t.befund.geht ? <button onClick={() => waehlen(t.text)}>{inhalt}</button> : <div>{inhalt}</div>}</li>;
            })}
          </ul>
          <p className="leise">Flasks, Charms und Juwelen fehlen hier, die kann der Rechner nicht.</p>
        </>
      )}
      <details className="anderes" key={String(!c)} open={!c}>
        <summary>{c ? 'Neu importieren oder anderer Charakter' : 'So geht es'}</summary>
        <Import pob={pob} mitPc={mitPc} speichern={speichern} />
      </details>
    </main>
  );
}

function Import({ pob, mitPc, speichern }: { pob: boolean; mitPc: boolean; speichern: (c: Charakter) => void }) {
  const [code, setCode] = useState('');
  const [fehler, setFehler] = useState('');
  const [gestartet, setGestartet] = useState('');
  const lesen = async (text: string): Promise<void> => {
    try { speichern(await ausPobCode(text, Date.now())); setCode(''); setFehler(''); } catch (e) { setFehler((e as Error).message); }
  };
  const starten = async (): Promise<void> => {
    const r = await fetch('/pob', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).catch(() => null);
    setGestartet(r?.ok ? 'Path of Building ist auf dem PC offen.' : 'Path of Building ließ sich nicht öffnen.');
  };
  return (
    <>
      {mitPc && (
        <section className="importweg">
          <h2>Mit Path of Building auf dem PC</h2>
          {pob
            ? <button className="haupt" onClick={() => void starten()}>Path of Building öffnen</button>
            : <p><a href="https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/releases/latest" target="_blank" rel="noreferrer">Path of Building für PoE 2 installieren</a>, dann diese Seite neu laden.</p>}
          {gestartet && <p role="status">{gestartet}</p>}
          <ol className="weg">
            <li><b>Oben links auf „Import/Export Build“</b><span>Beim ersten Mal auf „Authorize with Path of Exile“ und im Browser zustimmen.</span></li>
            <li><b>Charakter auswählen</b><span>Dann auf „Items and Skills“.</span></li>
            <li><b>Fertig</b><span>Die Ausrüstung erscheint hier von selbst.</span></li>
          </ol>
        </section>
      )}
      <form className="einfuegen importweg" onSubmit={(e) => { e.preventDefault(); void lesen(code); }}>
        <h2>{mitPc ? 'Oder mit einem Path-of-Building-Code' : 'Mit einem Path-of-Building-Code'}</h2>
        <p>Den gibt es in Path of Building unter „Generate“ oder auf der Seite deines Charakters bei poe.ninja.</p>
        <label htmlFor="pobcode">Code</label>
        <textarea id="pobcode" rows={3} value={code} spellCheck={false} onChange={(e) => setCode(e.target.value)} placeholder="eN…" />
        {fehler && <p className="warnung" role="alert">{fehler}</p>}
        <button className={mitPc ? 'neben' : 'haupt'} disabled={!code.trim()}>Charakter lesen</button>
      </form>
    </>
  );
}
