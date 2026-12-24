import type { ReactNode } from 'react';
import { Bild } from './Ausruestung.tsx';
import type { Charakter } from './charakter.ts';

/** Was man hier machen kann, und sonst nichts. Alles Weitere steht hinter dem Knopf, zu dem es gehört. */
export function Startseite({ charakter, zumCharakter, zumItem, zumWunsch, craft, meldung, zurueckholen, unten }: {
  charakter: Charakter | undefined; zumCharakter: () => void; zumItem: () => void; zumWunsch: () => void;
  /** Das Item, das zuletzt offen war. */ craft: { readonly name: string; readonly stand: string; readonly oeffnen: () => void } | null;
  meldung: string | null; zurueckholen: (() => void) | null; unten: ReactNode;
}) {
  const bilder = charakter?.teile.filter((t) => t.bild && !t.platz.includes('Set')).slice(0, 10) ?? [];
  return (
    <main id="start" className="start">
      <h1>Was willst du machen?</h1>
      {meldung && <p className="warnung" role="alert">{meldung}</p>}
      {zurueckholen && <button className="neben" onClick={zurueckholen}>Zurücksetzen rückgängig machen</button>}
      <button className="starthaupt" onClick={zumCharakter}>
        <b>{charakter ? 'Meinen Charakter verbessern' : 'Charakter importieren'}</b>
        <span>{charakter ? `${charakter.name}, ${charakter.klasse}, Stufe ${charakter.level}` : 'Ausrüstung ansehen wie im Spiel und Vorschläge bekommen'}</span>
        {bilder.length > 3 && <span className="startbilder" aria-hidden="true">{bilder.map((t) => <Bild key={t.platz} teil={t} />)}</span>}
      </button>
      <nav className="startliste" aria-label="Craften">
        {craft && <button onClick={craft.oeffnen}><b>Weitercraften: {craft.name}</b><span>{craft.stand}</span></button>}
        <button onClick={zumItem}><b>Item aus dem Spiel craften</b><span>Item kopieren, dann den günstigsten Weg sehen</span></button>
        <button onClick={zumWunsch}><b>Wunsch-Item zusammenstellen</b><span>Ohne Item anfangen und Mods aussuchen</span></button>
      </nav>
      <div className="startfuss">{unten}</div>
    </main>
  );
}
