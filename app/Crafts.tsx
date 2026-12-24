import { kosten, type Kurse } from './deutsch.ts';
import type { Genau, Ziel } from './logik.ts';

/** Ein gespeicherter Craft, vollständig genug, um beim selben Schritt weiterzumachen. */
export interface Craft {
  readonly id: string; readonly name: string; readonly mods: string; readonly fertig: number; readonly zeit: number;
  readonly text: string; readonly ziele: readonly Ziel[]; readonly gewuenscht: boolean; readonly genau: Genau; readonly kauf: unknown;
  readonly ausgaben: readonly number[]; readonly basisPreis: string; readonly ersatz?: string; readonly signatur: string; readonly ort: readonly string[];
}

const ABLAGE = 'poe2-crafting.crafts';
export const HOECHSTENS = 30;
export const craftsLesen = (): readonly Craft[] => {
  try { const x = JSON.parse(localStorage.getItem(ABLAGE) ?? '[]') as unknown; return Array.isArray(x) ? x as Craft[] : []; } catch { return []; }
};
/** Falsch, wenn der Browser nichts mehr ablegt. */
export const craftsAblegen = (liste: readonly Craft[]): boolean => {
  try { localStorage.setItem(ABLAGE, JSON.stringify(liste)); return true; } catch { return false; }
};
/** Der Craft kommt nach oben. Über die Höchstzahl hinaus fällt der älteste weg. */
export const einsortieren = (liste: readonly Craft[], c: Craft): readonly Craft[] => [c, ...liste.filter((x) => x.id !== c.id)].slice(0, HOECHSTENS);

export function Crafts({ liste, offen, kurse, oeffnen, setzen, weg, setWeg }: {
  liste: readonly Craft[]; offen: string | null; kurse: Kurse | undefined; oeffnen: (c: Craft) => void; setzen: (l: readonly Craft[]) => void;
  /** Der eben gelöschte, solange er sich zurückholen lässt. */ weg: Craft | null; setWeg: (c: Craft | null) => void;
}) {
  return (
    <div className="crafts">
      {weg && <p role="status">{weg.name} gelöscht. <button type="button" className="textknopf" onClick={() => { setzen(einsortieren(liste, weg)); setWeg(null); }}>Rückgängig</button></p>}
      <ul>
        {liste.map((c) => {
          const aus = c.ausgaben.reduce((s, x) => s + x, 0);
          return (
            <li key={c.id}>
              <button type="button" className="craft" aria-current={c.id === offen || undefined} onClick={() => oeffnen(c)}>
                <b>{c.name}</b>
                <span>{c.mods}</span>
                <small>{c.fertig} von {c.ziele.length} drauf{c.ausgaben.length > 0 ? `, ${c.ausgaben.length} ${c.ausgaben.length === 1 ? 'Schritt' : 'Schritte'} für ${kosten(aus, kurse)}` : ''}, {new Date(c.zeit).toLocaleString('de-DE', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })}{c.id === offen ? ', gerade offen' : ''}</small>
              </button>
              <button type="button" className="klein" aria-label={`${c.name} löschen`} onClick={() => { setWeg(c); setzen(liste.filter((x) => x.id !== c.id)); }}>Löschen</button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
