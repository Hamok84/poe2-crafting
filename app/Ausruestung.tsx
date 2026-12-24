import { useEffect, useMemo, useState } from 'react';
import type { Engine } from '../kern/src/lib/engine.ts';
import { ausPobCode, befund, type Befund, type Charakter, type Teil } from './charakter.ts';
import type { GearTrade } from '../kern/src/lib/gearTrade.ts';
import type { Kurse } from './deutsch.ts';
import type { Ziel } from './logik.ts';
import { Schaden } from './Schaden.tsx';

type MitBefund = Teil & { readonly befund: Befund };
/** Welches Teil offen ist, steht im Verlauf: Zurück schließt es, und aus einem Craft kommt man wieder darauf. */
const platzJetzt = (): string | null => (history.state as { platz?: string } | null)?.platz ?? null;
const WAFFEN = [['Waffe', 'Nebenhand'], ['Waffe, zweites Set', 'Nebenhand, zweites Set'], ['Waffe, drittes Set', 'Nebenhand, drittes Set']] as const;
/** Feld im Raster je Platz, angeordnet wie im Inventar des Spiels. */
const FELD: Record<string, string> = {
  Helm: 'helm', Amulett: 'amulett', 'Körperrüstung': 'brust', 'Ring 1': 'ring1', 'Ring 2': 'ring2', 'Ring 3': 'ring3', 'Gürtel': 'guertel', Handschuhe: 'handschuhe', Stiefel: 'stiefel',
};

/** In die kleinen Felder passt kein Item-Name. */
const KLEIN: Record<string, string> = { Amulett: 'Amu\u00adlett', 'Ring 1': 'Ring', 'Ring 2': 'Ring', 'Ring 3': 'Ring' };

/** Der Charakter wie im Spiel: Ausrüstung am Körper, jedes Teil antippbar. Daneben die Vorschläge, darunter alles als Liste. */
export function Ausruestung({ eng, charaktere, pob, pobUpdate, rechner, kurse, handel, liga, mitPc, speichern, waehlen }: {
  eng: Engine; charaktere: readonly Charakter[]; pob: boolean; pobUpdate: boolean; rechner: boolean; kurse: Kurse | undefined; handel: GearTrade | null; liga: string | undefined; mitPc: boolean;
  speichern: (c: Charakter) => void; waehlen: (text: string, ziele?: readonly Ziel[]) => void;
}) {
  const [gewaehlt, setGewaehlt] = useState('');
  // Ein frischer Import steht vorn und soll sofort zu sehen sein.
  const neuester = charaktere[0]?.zeit;
  const [gesehen, setGesehen] = useState(neuester);
  if (gesehen !== neuester) { setGesehen(neuester); setGewaehlt(''); }
  const c = charaktere.find((x) => x.name === gewaehlt) ?? charaktere[0];
  const teile = useMemo<MitBefund[]>(() => c?.teile.map((t) => ({ ...t, seltenheit: t.seltenheit ?? /^Rarity: (\w+)/.exec(t.text)?.[1]?.toLowerCase() ?? 'normal', befund: befund(eng, t) })) ?? [], [eng, c]);
  const [platz, setPlatz] = useState(platzJetzt);
  const [importOffen, setImportOffen] = useState(false);
  useEffect(() => {
    const zurueck = (): void => setPlatz(platzJetzt());
    addEventListener('popstate', zurueck);
    return () => removeEventListener('popstate', zurueck);
  }, []);
  const offen = teile.find((t) => t.platz === platz);
  const oeffnen = (p: string): void => {
    const s = { auswahl: 'charakter', platz: p };
    if (platzJetzt()) history.replaceState(s, ''); else history.pushState(s, '');
    setPlatz(p);
    // Am Handy nimmt das Teil die ganze Seite ein, am Rechner steht es neben der Ausrüstung.
    scrollTo(0, 0);
  };

  if (!c) {
    return (
      <main id="ausruestung" className="leer ausruestung">
        <h1>Hol deinen Charakter herein</h1>
        <p>Danach siehst du deine Ausrüstung wie im Spiel und zu jedem Teil, was es besser macht.</p>
        <Import pob={pob} mitPc={mitPc} speichern={speichern} />
      </main>
    );
  }
  return (
    <main id="ausruestung" className={`held${offen ? ' mit-teil' : ''}`}>
      <header className="heldkopf">
        <div>
          <h1>{c.name}</h1>
          <p className="leise">{c.klasse}, Stufe {c.level}{c.liga && `, ${c.liga}`}. Stand vom {new Date(c.zeit).toLocaleString('de-DE', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })}</p>
        </div>
        <div className="kopfzeile">
          {charaktere.length > 1 && (
            <select aria-label="Charakter" value={c.name} onChange={(e) => { setGewaehlt(e.target.value); if (platzJetzt()) history.back(); }}>{charaktere.map((x) => <option key={x.name}>{x.name}</option>)}</select>
          )}
          <button className="klein" onClick={() => { setImportOffen(true); requestAnimationFrame(() => document.querySelector('#import')?.scrollIntoView()); }}>Neu importieren</button>
        </div>
      </header>
      <div className="heldflaeche">
        <Puppe teile={teile} c={c} offen={offen?.platz} oeffnen={oeffnen} />
        <div className="heldseite">
          {offen
            ? <TeilAnsicht key={offen.platz} teil={offen} selbst={() => waehlen(offen.text)}>
                {offen.befund.geht && offen.slot && rechner && c.code && <Schaden eng={eng} c={c} slot={offen.slot} kurse={kurse} handel={handel} liga={liga} waehlen={waehlen} />}
                {offen.befund.geht && rechner && !c.code && <Fehlt c={c} />}
              </TeilAnsicht>
            : (
              <>
                <p>Tipp ein Teil an, dann siehst du, was es besser macht.</p>
                {rechner && (c.code ? <Schaden eng={eng} c={c} kurse={kurse} handel={handel} liga={liga} waehlen={waehlen} /> : <Fehlt c={c} />)}
                {mitPc && !rechner && (pob
                  ? <p className="leise">Für Vorschläge fehlt der Ordner „python“. Entpack die ZIP-Datei neu.</p>
                  : <p className="leise">Mit <a href="https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/releases/latest" target="_blank" rel="noreferrer">Path of Building für PoE 2</a> auf diesem PC steht hier auch, welcher Mod am meisten Schaden oder Überleben fürs Geld bringt.</p>)}
                {pobUpdate && <p className="leise">Für Path of Building liegt ein Update bereit. Ohne das Update fehlen ihm womöglich neue Skills, und die Vorschläge stimmen nicht.</p>}
              </>
            )}
        </div>
      </div>
      <section className="heldliste">
        <h2>Alle Teile</h2>
        <ul className="teile">
          {teile.map((t) => (
            <li key={t.platz}><button aria-current={t.platz === offen?.platz || undefined} onClick={() => oeffnen(t.platz)}>
              <small>{t.platz}</small><b>{t.name}</b><span className={t.befund.lohnt ? 'lohnt' : ''}>{t.befund.text}</span>
            </button></li>
          ))}
        </ul>
        <p className="leise">Flasks, Charms und Juwelen kann der Rechner nicht verbessern.</p>
        <details id="import" className="anderes" open={importOffen} onToggle={(e) => setImportOffen(e.currentTarget.open)}>
          <summary>Neu importieren oder anderer Charakter</summary>
          <Import pob={pob} mitPc={mitPc} speichern={speichern} />
        </details>
      </section>
    </main>
  );
}

const Fehlt = ({ c }: { c: Charakter }) => (c.liest
  ? <p className="rechnet" role="status">Liest deine Skills und den Baum ein, gleich kommen Vorschläge …</p>
  : <p className="leise">Für Vorschläge fehlen Skills und Baum dieses Charakters. Importier ihn unten noch einmal.</p>);

function Puppe({ teile, c, offen, oeffnen }: { teile: readonly MitBefund[]; c: Charakter; offen: string | undefined; oeffnen: (p: string) => void }) {
  const [satz, setSatz] = useState(0);
  const auf = (p: string): MitBefund | undefined => teile.find((t) => t.platz === p);
  const saetze = WAFFEN.map((w, i) => i).filter((i) => i === 0 || WAFFEN[i]!.some(auf));
  const feld = (p: string, ort: string) => {
    const t = auf(p);
    if (!t) return <div key={ort} className={`feld ${ort} frei`}><span>{KLEIN[p] ?? p.replace(/,.*/, '')}</span></div>;
    return (
      <button key={ort} className={`feld ${ort} ${t.seltenheit}`} aria-pressed={offen === p} aria-label={`${p}: ${t.name}, ${t.befund.text}`} title={`${t.name}\n${t.befund.text}`} onClick={() => oeffnen(p)}>
        <Bild teil={t} statt={KLEIN[p]} />
      </button>
    );
  };
  return (
    <section className="puppe" aria-label="Ausrüstung">
      {saetze.length > 1 && (
        <div className="satz" role="group" aria-label="Waffenset">
          {saetze.map((i) => <button key={i} aria-pressed={i === satz} aria-label={`Waffenset ${i + 1}`} onClick={() => setSatz(i)}>{['I', 'II', 'III'][i]}</button>)}
        </div>
      )}
      <div className="raster">
        {feld(WAFFEN[satz]![0], 'waffe')}
        {feld(WAFFEN[satz]![1], 'nebenhand')}
        {Object.entries(FELD).filter(([p]) => p !== 'Ring 3' || auf(p)).map(([p, o]) => feld(p, o))}
      </div>
      {(c.beiwerk?.length ?? 0) > 0 && (
        <ul className="beiwerk" aria-label="Flasks und Charms">
          {c.beiwerk!.map((b, i) => <li key={i} title={b.name} style={{ aspectRatio: `${b.b} / ${b.h}` }}><img src={b.bild} alt={b.name} referrerPolicy="no-referrer" loading="lazy" /></li>)}
        </ul>
      )}
    </section>
  );
}

/** Das Bild aus dem Spiel. Aus einem Path-of-Building-Code kommt keins, dann steht der Name da. */
export function Bild({ teil, statt }: { teil: Teil; statt?: string | undefined }) {
  const [weg, setWeg] = useState(false);
  return teil.bild && !weg ? <img src={teil.bild} alt="" referrerPolicy="no-referrer" onError={() => setWeg(true)} /> : <span>{statt ?? teil.name}</span>;
}

/** Ein Teil, beschriftet wie im Spiel, darunter was man damit macht. */
function TeilAnsicht({ teil: t, selbst, children }: { teil: MitBefund; selbst: () => void; children: React.ReactNode }) {
  const block = t.text.split('--------').map((x) => x.trim().split('\n'));
  const zeilen = block.slice(2).flat().filter(Boolean);
  const fest = zeilen.filter((z) => z.endsWith(' (implicit)')).map((z) => z.replace(' (implicit)', ''));
  const marken = zeilen.filter((z) => /^(Corrupted|Twice Corrupted|Mirrored|Sanctified|Unmodifiable|Unidentified|Split)$/.test(z));
  const mods = zeilen.filter((z) => !z.endsWith(' (implicit)') && !marken.includes(z));
  return (
    <article className="teilansicht">
      <div className={`spielitem ${t.seltenheit}`}>
        <header><h2>{t.name}</h2>{t.basis !== t.name && <p>{t.basis}</p>}</header>
        {t.bild && <div className="spielbild"><Bild teil={t} /></div>}
        {(t.werte?.length ?? 0) > 0 && <ul className="werte">{t.werte!.map(([n, w]) => <li key={n}>{n}: <b>{w}</b></li>)}</ul>}
        {(t.runen?.length ?? 0) > 0 && <ul className="runen">{t.runen!.map((z, i) => <li key={i}>{z}</li>)}</ul>}
        {fest.length > 0 && <ul>{fest.map((z, i) => <li key={i}>{z}</li>)}</ul>}
        {mods.length > 0 && <ul>{mods.map((z, i) => { const m = /^(.*?)((?: \((?:fractured|desecrated|crafted)\))+)$/.exec(z); return <li key={i} className={m ? m[2]!.replace(/[()]/g, '').trim() : ''}>{m ? m[1] : z}</li>; })}</ul>}
        {marken.length > 0 && <ul className="marken">{marken.map((z) => <li key={z}>{z}</li>)}</ul>}
      </div>
      <div className="teilrat">
        <p className={t.befund.lohnt ? 'lohnt' : ''}>{t.befund.geht ? `${t.platz}: ${t.befund.text}` : t.befund.text}</p>
        {children}
        {t.befund.geht && <button className="neben" onClick={selbst}>Mods selbst aussuchen</button>}
      </div>
    </article>
  );
}

function Import({ pob, mitPc, speichern }: { pob: boolean; mitPc: boolean; speichern: (c: Charakter) => void }) {
  const [code, setCode] = useState('');
  const [fehler, setFehler] = useState('');
  const [gestartet, setGestartet] = useState('');
  const lesen = async (text: string): Promise<void> => {
    try {
      let ganz = text;
      if (mitPc && /^https?:/.test(text.trim())) {
        const r = await fetch('/pobcode', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ link: text.trim() }) });
        const d = await r.json().catch(() => null) as { code?: string; fehler?: string } | null;
        if (!d?.code) throw new Error(d?.fehler ?? 'Der PC antwortet nicht.');
        ganz = d.code;
      }
      speichern(await ausPobCode(ganz, Date.now())); setCode(''); setFehler(''); scrollTo(0, 0);
    } catch (e) { setFehler((e as Error).message); }
  };
  const starten = async (): Promise<void> => {
    const r = await fetch('/pob', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).catch(() => null);
    setGestartet(r?.ok ? 'Path of Building ist auf dem PC offen.' : 'Path of Building ließ sich nicht öffnen.');
  };
  const einfuegen = (
    <form className="einfuegen importweg" onSubmit={(e) => { e.preventDefault(); void lesen(code); }}>
      {!mitPc && <h2>Mit einem Path-of-Building-Code</h2>}
      <p>Den gibt es in Path of Building unter „Generate“ oder auf der Seite deines Charakters bei poe.ninja.</p>
      <label htmlFor="pobcode">{mitPc ? 'Code oder Link von pobb.in, poe.ninja oder poe2db.tw' : 'Code'}</label>
      <textarea id="pobcode" rows={3} value={code} spellCheck={false} onChange={(e) => setCode(e.target.value)} placeholder={mitPc ? 'eN… oder https://pobb.in/…' : 'eN…'} />
      {fehler && <p className="warnung" role="alert">{fehler}</p>}
      <button className={mitPc ? 'neben' : 'haupt'} disabled={!code.trim()}>Charakter lesen</button>
    </form>
  );
  if (!mitPc) return einfuegen;
  return (
    <>
      <section className="importweg">
        {pob
          ? <button className="haupt" onClick={() => void starten()}>Path of Building öffnen</button>
          : <p><a href="https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/releases/latest" target="_blank" rel="noreferrer">Path of Building für PoE 2 installieren</a>, dann diese Seite neu laden.</p>}
        {gestartet && <p role="status">{gestartet}</p>}
        <ol className="weg">
          <li><b>Oben links auf „Import/Export Build“</b><span>Beim ersten Mal auf „Authorize with Path of Exile“ und im Browser zustimmen.</span></li>
          <li><b>Charakter auswählen</b><span>Dann auf „Items and Skills“.</span></li>
          <li><b>Fertig</b><span>Der Charakter erscheint hier von selbst.</span></li>
        </ol>
      </section>
      <details className="anderes"><summary>Stattdessen Code oder Link einfügen</summary>{einfuegen}</details>
    </>
  );
}
