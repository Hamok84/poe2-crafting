import { useMemo, useState } from 'react';
import type { Engine } from '../kern/src/lib/engine.ts';
import { kosten, type Kurse } from './deutsch.ts';
import { FESTE_BASIS, basen, basisText, passt, stueck, truhensuche, type Posten } from './suche.ts';

/** Ein Text zum Mitnehmen. Der Knopf sagt selbst, ob es geklappt hat. */
export function Kopieren({ text, name }: { text: string; name: string }) {
  const [stand, setStand] = useState<'' | 'ja' | 'nein'>('');
  const los = async (): Promise<void> => {
    try { await navigator.clipboard.writeText(text); setStand('ja'); setTimeout(() => setStand(''), 2500); } catch { setStand('nein'); }
  };
  return <button type="button" className="klein" onClick={() => void los()}>{stand === 'ja' ? 'Kopiert' : stand === 'nein' ? 'Ging nicht, bitte markieren' : name}</button>;
}

/** Ohne Item anfangen: eine weiße Basis beim Namen oder nach Art suchen. */
export function Basissuche({ eng, waehlen }: { eng: Engine; waehlen: (text: string) => void }) {
  const [suche, setSuche] = useState('');
  const [level, setLevel] = useState('82');
  const alle = useMemo(() => basen(eng), [eng]);
  const treffer = suche.trim() ? alle.filter((b) => passt(suche, `${b.name} ${b.art}`)) : [];
  const stufe = Math.min(100, Math.max(1, Math.round(Number(level)) || 82));
  return (
    <section className="basissuche">
      <div className="kaufzeile">
        <label>Basis suchen<input type="search" id="basis" value={suche} onChange={(e) => setSuche(e.target.value)} placeholder="z. B. Stiefel oder Bronze Greaves" /></label>
        <label className="schmal">Item-Level<input inputMode="numeric" value={level} onChange={(e) => setLevel(e.target.value)} /></label>
      </div>
      {treffer.length > 0 && (
        <ul className="treffer">
          {treffer.slice(0, 60).map((b) => <li key={b.name}><button type="button" onClick={() => waehlen(basisText(b, stufe))}><span>{b.name}</span><small>{b.art}</small></button></li>)}
        </ul>
      )}
      {suche.trim() !== '' && treffer.length === 0 && <p className="leise">Keine Basis mit „{suche}“. Es geht nur Ausrüstung.</p>}
    </section>
  );
}

/** Der geschätzte Preis des ganzen Crafts, Posten für Posten zum Marktpreis. */
export function Einkaufsliste({ gesamt, posten, streuung, kurse, stand }: { gesamt: number; posten: readonly Posten[]; streuung: readonly number[]; kurse: Kurse | undefined; stand: string }) {
  const namen = posten.map((p) => p.name).filter((n) => n !== 'Weiße Basis' && n !== FESTE_BASIS);
  return (
    <section className="einkauf">
      <h2>Geschätzter Preis des Crafts: {kosten(gesamt, kurse)}</h2>
      <p className="leise">{stand}</p>
      <ul>{posten.map((p) => <li key={p.name}><span>{p.name}<small>{stueck(p.anzahl)}</small></span><em>{kosten(p.summe, kurse)}</em></li>)}</ul>
      <p>Die Hälfte der Crafts kostet weniger als {kosten(streuung[50]!, kurse)}, jeder zehnte mehr als {kosten(streuung[90]!, kurse)}. Kauf erst einen Teil, dann bleibt nichts übrig, wenn es schnell klappt.</p>
      {namen.length > 0 && (
        <div className="wege">
          <Kopieren text={truhensuche(namen)} name="Suchtext für die Truhe kopieren" />
          <span className="leise">Im Spiel ins Suchfeld der Truhe einfügen, dann leuchtet auf, was du davon schon hast.</span>
        </div>
      )}
    </section>
  );
}

/** Der Punkt, an dem Aufhören besser ist: Was schon weg ist, zählt nicht mehr, nur noch was es bis zum Ende kostet. */
export function Zwischenstand({ ausgaben, rest, kauf, kurse, neuZaehlen }: {
  ausgaben: readonly number[]; rest: number; kauf: number | undefined; kurse: Kurse | undefined; neuZaehlen: () => void;
}) {
  const summe = ausgaben.reduce((s, x) => s + x, 0);
  const urteil = kauf === undefined ? null
    : kauf <= rest ? { art: 'halt', text: `${ausgaben.length ? 'Hör hier auf und kauf es' : 'Kauf es lieber fertig'}: ${kosten(kauf, kurse)}. ${ausgaben.length ? 'Weitermachen' : 'Craften'} kostet im Schnitt ${ausgaben.length ? 'noch ' : ''}${kosten(rest, kurse)}.` }
      : { art: 'weiter', text: `Weitermachen lohnt sich: im Schnitt noch ${kosten(rest, kurse)}, kaufen kostet ${kosten(kauf, kurse)}.` };
  if (!urteil && ausgaben.length === 0) return null;
  return (
    <div className="zwischenstand">
      {urteil && <p className={urteil.art}>{urteil.text}</p>}
      {ausgaben.length > 0 && <p className="leise">Bisher rund {kosten(summe, kurse)} in {ausgaben.length} {ausgaben.length === 1 ? 'Schritt' : 'Schritten'}. <button type="button" className="textknopf" onClick={neuZaehlen}>Neu zählen</button></p>}
    </div>
  );
}
