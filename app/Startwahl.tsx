import { kosten, kurzname, type Kurse } from './deutsch.ts';
import type { Arten, Start, Weg } from './start.ts';

export type Einheit = 'divine' | 'exalted';
export interface Preiseingabe { readonly wert: string; readonly einheit: Einheit }

/** „Blau mit Maximum Life T3+ und Fire Resistance T3+“ */
export const startName = (s: Start, text: (modId: string) => string): string =>
  `${s.seltenheit === 'magic' ? 'Blau' : 'Selten'} mit ${s.ziele.map((z) => `${kurzname(text(z.modId))} T${z.tier}${z.tier === 1 ? '' : '+'}`).join(' und ')}`;

/** Vergleicht die Anfänge: weiße Basis, gekaufte Basis mit fertigen Mods, fertiges Item. */
export function Startwahl({ liste, abWeiss, wege, eingaben, setzen, anfangen, link, text, kurse, desecration, arten, setzeArten }: {
  liste: readonly Start[]; abWeiss: number; wege: readonly Weg[]; eingaben: Readonly<Record<string, Preiseingabe>>;
  setzen: (id: string, p: Preiseingabe) => void; anfangen: (s: Start) => void;
  link: (s: Start) => { url: string; ungenau: boolean } | null; text: (modId: string) => string; kurse: Kurse | undefined; /** Der Weg braucht den einen Desecration-Platz selbst. */ desecration: boolean;
  arten: Arten; setzeArten: (a: Arten) => void;
}) {
  const erste = liste[0];
  if (!erste) {
    return (
      <section className="startwahl">
        <h2>Nimm eine weiße Basis</h2>
        <p>Eine Basis, auf der schon Wunsch-Mods sitzen, spart hier so gut wie nichts. Zahl dafür keinen Aufpreis.</p>
      </section>
    );
  }
  const bester = wege.length > 1 ? wege[0]! : null;
  const vorsprung = bester ? wege[1]!.gesamt - bester.gesamt : 0;
  return (
    <section className="startwahl">
      <h2>{bester ? 'Der günstigste Anfang' : 'Kauf vielleicht eine Basis, auf der schon etwas sitzt'}</h2>
      {bester
        ? <p className="urteil" role="status">
            {bester.art === 'weiss' ? 'Weiße Basis' : bester.art === 'fertig' ? 'Das fertige Item kaufen' : startName(bester.start!, text)}: zusammen rund {kosten(bester.gesamt, kurse)}, {kosten(vorsprung, kurse)} weniger als der zweitbeste Weg.
          </p>
        : <p>Ab weißer Basis kostet der Craft im Schnitt {kosten(abWeiss, kurse)}. Such eine dieser Basen im Handel und trag ihren Preis ein, dann steht hier der günstigste Weg.</p>}
      <fieldset className="arten">
        <legend>Im Handel auch Basen zeigen mit</legend>
        <label><input type="checkbox" checked={arten.desecrated} onChange={(e) => setzeArten({ ...arten, desecrated: e.target.checked })} />Desecrated-Mods</label>
        <label><input type="checkbox" checked={arten.fractured} onChange={(e) => setzeArten({ ...arten, fractured: e.target.checked })} />Fractured-Mods</label>
      </fieldset>
      <ul>
        {liste.map((s) => {
          const e = eingaben[s.id] ?? { wert: '', einheit: 'exalted' as const };
          const weg = wege.find((w) => w.start?.id === s.id);
          const suche = link(s);
          const name = startName(s, text);
          return (
            <li key={s.id} className={bester?.start?.id === s.id ? 'bester' : ''}>
              <b className={s.seltenheit}>{name}</b>
              <p>Lohnt bis {kosten(s.wert, kurse)}, danach noch rund {kosten(s.rest, kurse)}.
                {weg && <strong className={weg.gesamt < abWeiss ? 'gut' : 'schlecht'}> Zusammen {kosten(weg.gesamt, kurse)}, {weg.gesamt < abWeiss ? `${kosten(abWeiss - weg.gesamt, kurse)} billiger als ab Weiß` : 'ab Weiß ist billiger'}.</strong>}
              </p>
              <div className="kaufzeile">
                {suche && <a className="neben" href={suche.url} target="_blank" rel="noreferrer">Im Handel suchen</a>}
                <input inputMode="decimal" value={e.wert} placeholder="Preis" aria-label={`Preis für ${name}`} onChange={(x) => setzen(s.id, { ...e, wert: x.target.value })} />
                <select value={e.einheit} aria-label={`Währung für ${name}`} onChange={(x) => setzen(s.id, { ...e, einheit: x.target.value as Einheit })}>
                  <option value="exalted">Exalted</option><option value="divine">Divine</option>
                </select>
                <button type="button" className={bester?.start?.id === s.id ? 'haupt' : 'klein'} onClick={() => anfangen(s)}>Damit anfangen</button>
              </div>
              {desecration && s.seltenheit === 'rare' && <p className="leise">{arten.desecrated ? 'Achtung bei Basen mit Desecrated-Mod: Es geht nur einer, und den Platz braucht dieser Weg selbst.' : 'Nimm keine, auf der schon ein Desecrated-Mod sitzt. Es geht nur einer, und den braucht der Weg selbst.'}</p>}
              {suche?.ungenau && <p className="leise">Ein Mod lässt sich nicht genau suchen, sieh dir die Treffer an.</p>}
            </li>
          );
        })}
      </ul>
      <p className="leise">Gerechnet ist mit Basen, auf denen sonst nichts sitzt. Nimm einen Preis aus der Mitte der Liste, die billigsten Angebote sind oft Lockpreise.</p>
    </section>
  );
}
