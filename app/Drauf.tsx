/** Schalter an einem Mod: noch ein Wunsch, schon drauf, oder schon drauf und unveränderbar (fractured). */
export function Drauf({ name, an, fest, setzen }: { name: string; an: boolean; fest: boolean; setzen: (an: boolean, fest: boolean) => void }) {
  return (
    <div className="draufwahl">
      <button type="button" className="drauf" aria-pressed={an} aria-label={`${name} ist schon drauf`} onClick={() => setzen(!an, false)}>{an ? '✓ schon drauf' : 'schon drauf?'}</button>
      <button type="button" className="drauf fest" aria-pressed={fest} aria-label={`${name} ist fractured`} onClick={() => setzen(true, !fest)}>{fest ? '✓ fractured' : 'fractured?'}</button>
    </div>
  );
}
